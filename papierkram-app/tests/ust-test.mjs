// Prüft die Umsatzsteuer-Voranmeldung (src/lib/ust.js, src/lib/werte.js)
// gegen eine HANDRECHNUNG. Aufruf (im Ordner papierkram-app): npm test
// Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, entwurfPruefen } from "../src/lib/journal.js";
import { kennzahlen, zeitraeume, faelligkeit, netto, naechsterWerktag, feiertage, stand, abschliessen, aufgaben, gemeldetAm, meldungsWerte } from "../src/lib/ust.js";
import { vordruckFuer, neugruenderMonatlich } from "../src/lib/werte.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-24T10:00:00.000Z";
const regel = (versteuerung = "ist") => normalisieren({ ...neueBuchhaltung({ name: "Test" }, T, "0.1.0"), ust: { art: "regel", versteuerung, zeitraum: "quartal" } });
const ein = (betrag_cent, ust_schluessel, zahlungsdatum, belegdatum = null) =>
  ({ richtung: "einnahme", betrag_cent, ust_schluessel, zahlungsdatum, belegdatum, text: "Einnahme", kategorie: "honorar_ein", konto: "bank" });
const aus = (betrag_cent, ust_schluessel, zahlungsdatum, belegdatum = null) =>
  ({ richtung: "ausgabe", betrag_cent, ust_schluessel, zahlungsdatum, belegdatum, text: "Ausgabe", kategorie: "material", konto: "bank" });

async function quartalsDaten(versteuerung) {
  let bh = regel(versteuerung);
  for (const e of [
    ein(119000, "19", "2026-10-05"), // netto 1.000,00
    ein(59550, "19", "2026-11-02"), // netto 500,42 (595,50 / 1,19 = 500,420…)
    ein(107000, "7", "2026-12-01"), // netto 1.000,00
    ein(32100, "7", "2026-12-20", "2026-09-30"), // netto 300,00 – bezahlt Q4, Rechnung Q3
    ein(80000, "frei", "2026-10-15"), // Feld 48
    ein(500000, "nicht_steuerbar", "2026-10-20"), // Förderung: nicht in der Meldung
    ein(11900, "19", "2026-09-30"), // Q3 – zählt nicht
    aus(23800, "19", "2026-10-12", "2026-10-10"), // Vorsteuer 38,00
    aus(10700, "7", "2026-10-03", "2026-09-28"), // Rechnung Q3 -> Vorsteuer NICHT in Q4
    aus(11900, "19", "2026-12-31"), // ohne Rechnungsdatum -> Zahlung -> 19,00
    aus(10000, "13b_eu", "2026-11-15"), // Feld 46 = 100, Feld 47 = 19,00, Feld 67 = 19,00
    aus(5000, "0", "2026-11-16"), // ohne Steuer: nichts
  ]) bh = await buchen(bh, e, T);
  return bh;
}
const Q4 = zeitraeume(2026, "quartal")[3];
const feld = (k, kz) => k.felder.find((f) => f.kz === kz);

// ---------- Handrechnung ----------
await test("Netto aus Brutto, gerundet ohne Schieflage", () => {
  assert.equal(netto(119000, 19), 100000);
  assert.equal(netto(59550, 19), 50042);
  assert.equal(netto(-59550, 19), -50042);
  assert.equal(netto(107000, 7), 100000);
});

await test("Quartal (Ist-Versteuerung) stimmt mit der Handrechnung", async () => {
  const k = kennzahlen(await quartalsDaten("ist"), Q4);
  // 81: 1.000,00 + 500,42 = 1.500,42 -> 1.500 € -> Steuer 285,00
  assert.equal(feld(k, "81").wert_cent, 150000);
  assert.equal(feld(k, "81").steuer_cent, 28500);
  // 86: 1.000,00 + 300,00 = 1.300 € -> Steuer 91,00
  assert.equal(feld(k, "86").wert_cent, 130000);
  assert.equal(feld(k, "86").steuer_cent, 9100);
  assert.equal(feld(k, "48").wert_cent, 80000);
  assert.equal(feld(k, "46").wert_cent, 10000);
  assert.equal(feld(k, "46").steuer_cent, 1900);
  // 66: 38,00 + 19,00 (die 7-%-Rechnung vom September zählt in Q3)
  assert.equal(feld(k, "66").wert_cent, 5700);
  assert.equal(feld(k, "67").wert_cent, 1900);
  // Steuer 285 + 91 + 19 = 395,00; Vorsteuer 57 + 19 = 76,00 -> 319,00
  assert.equal(k.steuer_cent, 39500);
  assert.equal(k.vorsteuer_cent, 7600);
  assert.equal(k.zahllast_cent, 31900);
  assert.equal(feld(k, "84"), undefined, "leere Auslands-Felder werden nicht gezeigt");
});

await test("Soll-Versteuerung: Einnahme zählt nach Rechnungsdatum", async () => {
  const k = kennzahlen(await quartalsDaten("soll"), Q4);
  assert.equal(feld(k, "86").wert_cent, 100000, "die 300 € mit Rechnung im September fallen raus");
  assert.equal(k.zahllast_cent, 31900 - 2100);
});

await test("Storno hebt die Buchung genau auf", async () => {
  let bh = await quartalsDaten("ist");
  const nr = bh.journal.find((b) => b.betrag_cent === 59550).lfdnr;
  bh = await stornieren(bh, nr, T);
  const k = kennzahlen(bh, Q4);
  assert.equal(feld(k, "81").wert_cent, 100000);
  assert.equal(k.zahllast_cent, 31900 - 9500);
});

await test("Vorquartal Q3: nur die September-Buchungen", async () => {
  const k = kennzahlen(await quartalsDaten("ist"), zeitraeume(2026, "quartal")[2]);
  assert.equal(feld(k, "81").wert_cent, 10000);
  assert.equal(feld(k, "66").wert_cent, 700, "Vorsteuer der 7-%-Rechnung vom 28.09.");
});

await test("Neue Steuerarten: je Richtung nur die passenden", () => {
  const bh = regel();
  assert.deepEqual(entwurfPruefen(ein(1000, "frei", "2026-10-01"), bh), {});
  assert.deepEqual(entwurfPruefen(ein(1000, "nicht_steuerbar", "2026-10-01"), bh), {});
  assert.ok(entwurfPruefen(ein(1000, "13b", "2026-10-01"), bh).ust_schluessel);
  assert.deepEqual(entwurfPruefen(aus(1000, "13b_eu", "2026-10-01"), bh), {});
  assert.ok(entwurfPruefen(aus(1000, "frei", "2026-10-01"), bh).ust_schluessel);
});

await test("Buchungen aus der Kleinunternehmer-Zeit werden gezählt, aber nicht gerechnet", async () => {
  let bh = await quartalsDaten("ist");
  bh = { ...bh, journal: [...bh.journal, { ...bh.journal[0], lfdnr: 999, ust_schluessel: "ku" }] };
  const k = kennzahlen(bh, Q4);
  assert.equal(k.ohne_steuerart, 1);
  assert.equal(k.zahllast_cent, 31900, "die ku-Buchung ändert die Zahlen nicht");
});

// ---------- Abschließen (P7b) ----------
const opt = (heute) => ({ heute, jetzt: heute + "T12:00:00.000Z", appVersion: "0.1.0" });

await test("Abschließen: erst nach Ende des Zeitraums, dann gemeldet", async () => {
  let bh = await quartalsDaten("ist");
  assert.equal(stand(bh, Q4, "2026-12-15").status, "laeuft");
  assert.throws(() => abschliessen(bh, Q4, opt("2026-12-15")), /noch nicht vorbei/);
  assert.equal(stand(bh, Q4, "2027-01-05").status, "offen");
  bh = abschliessen(bh, Q4, opt("2027-01-05"));
  const m = bh.ust_meldungen[0];
  assert.equal(m.zeitraum, "2026-Q4");
  assert.equal(m.berichtigung, 0);
  assert.equal(m.zahllast_cent, 31900);
  assert.deepEqual(m.werte, { "81": 150000, "86": 130000, "48": 80000, "46": 10000, "47": 1900, "66": 5700, "67": 1900, "83": 31900 });
  assert.equal(m.bis_lfdnr, 12);
  assert.equal(stand(bh, Q4, "2027-01-05").status, "gemeldet");
  assert.throws(() => abschliessen(bh, Q4, opt("2027-01-05")), /schon gemeldet/);
  assert.equal(gemeldetAm(bh, "2026-11-30")?.zeitraum, "2026-Q4");
  assert.equal(gemeldetAm(bh, "2027-01-01"), null);
});

await test("Nachtrag mit altem Datum -> neu melden, mit Unterschieden; Berichtigung abschließen", async () => {
  let bh = abschliessen(await quartalsDaten("ist"), Q4, opt("2027-01-05"));
  bh = await buchen(bh, ein(11900, "19", "2026-12-30"), T); // netto 100 -> Feld 81 = 1.600 €
  const s = stand(bh, Q4, "2027-01-20");
  assert.equal(s.status, "neu_melden");
  assert.deepEqual(s.aenderungen.map((a) => [a.kz, a.alt_cent, a.neu_cent]), [["81", 150000, 160000], ["83", 31900, 33800]]);
  const a = aufgaben(bh, "2027-01-20").find((x) => x.zr.id === "2026-Q4");
  assert.equal(a.art, "neu_melden");
  assert.equal(a.differenz_cent, 1900);
  bh = abschliessen(bh, Q4, opt("2027-01-20"));
  assert.equal(bh.ust_meldungen[1].berichtigung, 1);
  assert.equal(stand(bh, Q4, "2027-01-20").status, "gemeldet");
});

await test("Storno und gleiche Neubuchung: nichts neu zu melden", async () => {
  let bh = abschliessen(await quartalsDaten("ist"), Q4, opt("2027-01-05"));
  const alt = bh.journal.find((b) => b.betrag_cent === 23800);
  bh = await stornieren(bh, alt.lfdnr, T);
  bh = await buchen(bh, aus(23800, "19", "2026-10-12", "2026-10-10"), T);
  assert.equal(stand(bh, Q4, "2027-01-05").status, "gemeldet");
});

await test("Aufgaben: fällig, überfällig, alte Zeiträume ohne Steuer-Buchungen nicht", async () => {
  const bh = await quartalsDaten("ist");
  // 05.01.2027: Q4 fällig bis 11.01.; Q3 2026 hat Buchungen, Frist vorbei -> überfällig
  const a = aufgaben(bh, "2027-01-05").map((x) => [x.zr.id, x.art]);
  assert.deepEqual(a, [["2026-Q3", "ueberfaellig"], ["2026-Q4", "faellig"]]);
  // Als Kleinunternehmer:in zählt nur die EU-Leistung (§ 13b) im 4. Quartal:
  // 19,00 € Steuer, kein Abzug (Feld 67 fehlt).
  const ku = { ...bh, ust: { ...bh.ust, art: "ku" } };
  assert.deepEqual(aufgaben(ku, "2027-01-05").map((x) => [x.zr.id, x.art, x.zahllast_cent]), [["2026-Q4", "faellig", 1900]]);
  const kk = kennzahlen(ku, Q4);
  assert.deepEqual(kk.felder.map((f) => f.kz), ["46"]);
  assert.equal(kk.vorsteuer_cent, 0);
  assert.equal(stand(ku, zeitraeume(2026, "quartal")[2], "2027-01-05").status, "nichts", "Q3 ohne Auslands-Leistung: nichts zu melden");
  // leerer, gerade fälliger Zeitraum: trotzdem melden (Nullmeldung)
  assert.deepEqual(aufgaben(regel(), "2026-04-02").map((x) => [x.zr.id, x.art]), [["2026-Q1", "faellig"]]);
});

await test("Meldungswerte: leere Felder fehlen, Ergebnis immer", () => {
  assert.deepEqual(meldungsWerte(kennzahlen(regel(), Q4)), { "83": 0 });
});

// ---------- Fristen ----------
await test("Fälligkeit: 10. des Folgemonats, Wochenende und Feiertag verschieben", () => {
  const okt = zeitraeume(2026, "monat")[9];
  assert.equal(faelligkeit(okt), "2026-11-10"); // Dienstag
  assert.equal(faelligkeit(Q4), "2027-01-11"); // 10.01.2027 ist ein Sonntag
  assert.equal(faelligkeit(Q4, true), "2027-02-10"); // Dauerfristverlängerung: einen Monat später
  assert.equal(faelligkeit(zeitraeume(2026, "monat")[11], true), "2027-02-10");
  assert.equal(faelligkeit(zeitraeume(2026, "jahr")[0]), null);
  // Ostermontag 2023 war der 10.04. -> Dienstag 11.04.
  assert.ok(feiertage(2023).has("2023-04-10"));
  assert.equal(faelligkeit(zeitraeume(2023, "monat")[2]), "2023-04-11");
  assert.equal(naechsterWerktag("2026-10-03"), "2026-10-05"); // Tag der Deutschen Einheit (Samstag) -> Montag
});

await test("Zeiträume: Monate, Quartale, Jahr", () => {
  const m = zeitraeume(2028, "monat");
  assert.equal(m.length, 12);
  assert.equal(m[1].bis, "2028-02-29"); // Schaltjahr
  assert.equal(zeitraeume(2026, "quartal")[0].titel, "1. Quartal 2026 (Januar–März)");
});

// ---------- Werte ----------
await test("Werte: Vordruck 2027 fehlt -> ehrlicher Hinweis; Neugründer ab 2027 wieder monatlich", () => {
  assert.equal(vordruckFuer(2026).amtlich, true);
  const v = vordruckFuer(2027);
  assert.equal(v.amtlich, false);
  assert.equal(v.jahr, 2026);
  assert.match(v.hinweis, /noch nicht veröffentlicht/);
  assert.equal(neugruenderMonatlich(2026, 2026), false, "2021–2026 ausgesetzt");
  assert.equal(neugruenderMonatlich(2027, 2026), true, "Folgejahr 2027: Aussetzung vorbei");
  assert.equal(neugruenderMonatlich(2028, 2026), false);
});

console.log(`\n${n} Tests bestanden.`);
