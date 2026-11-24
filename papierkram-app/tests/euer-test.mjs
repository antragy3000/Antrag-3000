// Prüft die Einnahmenüberschussrechnung / Ausfüllhilfe Anlage EÜR
// (src/lib/euer.js, src/lib/werte.js) gegen eine HANDRECHNUNG.
// Aufruf (im Ordner papierkram-app): npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, summen } from "../src/lib/journal.js";
import { euer, elsterBetrag } from "../src/lib/euer.js";
import { ANLAGE_EUER, euerVordruckFuer } from "../src/lib/werte.js";
import { KATEGORIEN, kategorienFuer, kategorie } from "../src/lib/kategorien.js";
import { kennzahlen, zeitraeume } from "../src/lib/ust.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-24T10:00:00.000Z";
const b = (richtung, betrag_cent, ust_schluessel, zahlungsdatum, kategorie) =>
  ({ richtung, betrag_cent, ust_schluessel, zahlungsdatum, belegdatum: null, text: kategorie, kategorie, konto: "bank" });
const zeileVon = (e, s) => [...e.einnahmen, ...e.ausgaben, ...e.gewinn].find((z) => z.schluessel === s);
const cent = (e, s) => zeileVon(e, s)?.cent ?? null;

/**
 * Ein Jahr mit Umstellung: bis Mai Kleinunternehmer:in, ab Juni mit Umsatzsteuer.
 * Handrechnung steht bei jeder Buchung.
 */
async function gemischtesJahr(rechtsform = "person") {
  let bh = neueBuchhaltung({ name: "Test", rechtsform }, T, "0.1.0"); // Kleinunternehmer:in
  for (const e of [
    b("ausgabe", 12000, "ku", "2026-01-05", "ust_zahlung"), // Zeile 59: 120,00 – und 10-Tage-Hinweis (Vorjahr?)
    b("einnahme", 50000, "ku", "2026-01-15", "honorar_ein"), // Zeile 12: 500,00
    b("einnahme", 300000, "ku", "2026-02-01", "zuschuss"), // Zeile 12 + „davon“ Zeile 13: 3.000,00
    b("ausgabe", 11900, "ku", "2026-02-03", "material"), // Zeile 29 brutto: 119,00
    b("ausgabe", 90000, "ku", "2026-02-10", "technik"), // 900 € brutto, netto ~756 € -> Zeile 37 + „bitte prüfen“
    b("ausgabe", 120000, "ku", "2026-02-11", "technik"), // netto ~1.008 € -> Anlagegut, nicht in der Summe
    b("einnahme", 99900, "ku", "2025-12-30", "honorar_ein"), // 2025 – zählt nicht
  ]) bh = await buchen(bh, e, T);
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel" } }); // Umstellung
  for (const e of [
    b("einnahme", 119000, "19", "2026-06-01", "honorar_ein"), // Zeile 15: 1.000,00 + Zeile 17: 190,00
    b("einnahme", 10700, "7", "2026-06-02", "werkverkauf"), // Zeile 15: 100,00 + Zeile 17: 7,00
    b("einnahme", 80000, "frei", "2026-06-03", "eintritt"), // Zeile 16: 800,00
    b("einnahme", 500000, "nicht_steuerbar", "2026-06-04", "zuschuss"), // Zeile 16: 5.000,00
    b("einnahme", 5000, "0", "2026-07-01", "ust_erstattung"), // Zeile 18: 50,00
    b("ausgabe", 59500, "19", "2026-06-10", "honorar_aus"), // Zeile 30: 500,00 + Vorsteuer 95,00
    b("ausgabe", 11900, "19", "2026-06-11", "bewirtung"), // netto 100,00 -> 70,00 / 30,00 + Vorsteuer 19,00
    b("ausgabe", 10000, "13b_eu", "2026-06-12", "software"), // Zeile 51: 100,00, KEINE Vorsteuer
    b("ausgabe", 20000, "0", "2026-07-10", "ust_zahlung"), // Zeile 59: 200,00
    b("ausgabe", 5350, "7", "2026-06-15", "reise"), // Zeile 71: 50,00 + Vorsteuer 3,50 (+ Hinweis Übernachtung)
    b("ausgabe", 107100, "19", "2026-06-20", "technik"), // netto 900,00 > 800 -> Anlagegut; Vorsteuer 171,00 zählt
    b("ausgabe", 30000, "19", "2026-06-21", "raum"), // wird storniert -> nichts
    b("ausgabe", 15000, "0", "2027-01-08", "ust_zahlung"), // 2027 – Hinweis „gehört evtl. noch zu 2026“
  ]) bh = await buchen(bh, e, T);
  bh = await stornieren(bh, bh.journal.find((x) => x.kategorie === "raum").lfdnr, T);
  // Umbuchung (zählt nie in der EÜR) – über den normalen Weg
  bh = await buchen(bh, { richtung: "umbuchung", betrag_cent: 70000, zahlungsdatum: "2026-08-01", belegdatum: null, text: "Abhebung", konto: "bank", gegenkonto: "kasse" }, T);
  return bh;
}

await test("Handrechnung: Einnahmen-Zeilen eines Jahres mit Umstellung", async () => {
  const e = euer(await gemischtesJahr(), 2026);
  assert.equal(cent(e, "ku_einnahmen"), 350000); // Zeile 12
  assert.equal(cent(e, "ku_nicht_steuerbar"), 300000); // Zeile 13 (davon)
  assert.equal(cent(e, "ust_pflichtig"), 110000); // Zeile 15
  assert.equal(cent(e, "ust_frei"), 580000); // Zeile 16
  assert.equal(cent(e, "ust_vereinnahmt"), 19700); // Zeile 17
  assert.equal(cent(e, "ust_erstattet"), 5000); // Zeile 18
  assert.equal(cent(e, "summe_einnahmen"), 1064700); // Zeile 23 – ohne Zeile 13
  assert.equal(zeileVon(e, "summe_einnahmen").kz, "159");
});

await test("Handrechnung: Ausgaben-Zeilen, Bewirtung 70/30, § 13b ohne Vorsteuer", async () => {
  const e = euer(await gemischtesJahr(), 2026);
  assert.equal(cent(e, "waren"), 11900); // Zeile 29 (Kleinunternehmer: brutto)
  assert.equal(cent(e, "fremdleistungen"), 50000); // Zeile 30
  assert.equal(cent(e, "gwg"), 90000); // Zeile 37
  assert.equal(cent(e, "edv"), 10000); // Zeile 51
  assert.equal(cent(e, "vorsteuer"), 28850); // Zeile 58: 95 + 19 + 3,50 + 171
  assert.equal(cent(e, "ust_gezahlt"), 32000); // Zeile 59
  assert.equal(cent(e, "fahrtkosten"), 5000); // Zeile 71
  const bew = zeileVon(e, "bewirtung");
  assert.deepEqual([bew.cent, bew.nicht_cent, bew.kz, bew.kz_nicht], [7000, 3000, "175", "165"]);
  assert.equal(zeileVon(e, "miete"), undefined, "storniert -> keine Zeile");
  assert.equal(cent(e, "summe_ausgaben"), 234750); // Zeile 76
  assert.equal(e.nicht_abziehbar_cent, 3000);
});

await test("Handrechnung: Gewinn und Zeilen 77–98", async () => {
  const e = euer(await gemischtesJahr(), 2026);
  assert.equal(e.gewinn_cent, 829950); // 10.647,00 − 2.347,50
  assert.deepEqual(e.gewinn.map((z) => z.zeile), [77, 78, 91, 93, 96, 98]);
  assert.equal(cent(e, "gewinn"), 829950);
  assert.equal(zeileVon(e, "gewinn").kz, "219");
});

await test("Geräte über 800 € netto: eigene Liste, nicht in der Summe; Kleinunternehmer-Grenzfall „prüfen“", async () => {
  const e = euer(await gemischtesJahr(), 2026);
  assert.equal(e.anlage.cent, 210000); // 1.200,00 (brutto, KU) + 900,00 (netto)
  assert.deepEqual(e.anlage.buchungen.map((x) => x.cent), [120000, 90000]);
  assert.deepEqual(e.gwg_pruefen.map((x) => x.cent), [90000]);
});

await test("Abgleich: Zeilen ergeben genau die Summen der Buchungen", async () => {
  const bh = await gemischtesJahr();
  for (const jahr of [2025, 2026, 2027]) {
    const e = euer(bh, jahr);
    const s = summen(bh.journal, jahr);
    assert.equal(e.summe_einnahmen_cent, s.einnahmen, `Einnahmen ${jahr}`);
    assert.equal(e.summe_ausgaben_cent + e.nicht_abziehbar_cent + e.anlage.cent, s.ausgaben, `Ausgaben ${jahr}`);
  }
});

await test("Hinweise: 10-Tage-Regel und Zuordnungen zum Prüfen", async () => {
  const e = euer(await gemischtesJahr(), 2026);
  assert.deepEqual(e.zehn_tage.map((x) => [x.datum, x.gehoert]), [["2026-01-05", "vorjahr"], ["2027-01-08", "dieses_jahr"]]);
  assert.deepEqual(e.pruefen.map((p) => [p.titel, p.zeile, p.cent]), [["Reisen und Fahrten (alt)", 71, 5000]]);
});

await test("Verein: nur bis Zeile 76, kein Gewinn-Teil; GbR: Zeile 99", async () => {
  const v = euer(await gemischtesJahr("verein"), 2026);
  assert.equal(v.koerperschaft, true);
  assert.deepEqual(v.gewinn, []);
  const g = euer(await gemischtesJahr("gbr"), 2026);
  assert.equal(g.gewinn.at(-1).zeile, 99);
  assert.equal(g.gewinn.at(-1).cent, 829950);
});

await test("Leeres Jahr: nur Summen mit 0", async () => {
  const e = euer(neueBuchhaltung({ name: "Leer" }, T, "0.1.0"), 2026);
  assert.deepEqual(e.einnahmen.map((z) => [z.zeile, z.cent]), [[23, 0]]);
  assert.deepEqual(e.ausgaben.map((z) => [z.zeile, z.cent]), [[76, 0]]);
  assert.equal(e.gewinn_cent, 0);
});

await test("Vordruck: 2026 geprüft; anderes Jahr mit Hinweis, nie still", async () => {
  assert.equal(euerVordruckFuer(2026).amtlich, true);
  assert.equal(euerVordruckFuer(2026).hinweis, "");
  const v27 = euerVordruckFuer(2027);
  assert.equal(v27.amtlich, false);
  assert.equal(v27.jahr, 2026);
  assert.match(v27.hinweis, /Vordruck 2026/);
  assert.equal(euerVordruckFuer(2025).amtlich, false);
  assert.equal(euer(neueBuchhaltung({ name: "x" }, T, "0.1.0"), 2027).vordruck.amtlich, false);
});

await test("Jede Ausgaben-Kategorie hat eine Zeile, die es im Vordruck gibt", () => {
  const zeilen = ANLAGE_EUER[2026].zeilen;
  for (const k of KATEGORIEN.filter((k) => k.richtung === "ausgabe")) {
    assert.ok(k.euer, `Kategorie ${k.id} ohne Zeile`);
    assert.ok(zeilen[k.euer], `Kategorie ${k.id}: Zeile „${k.euer}“ fehlt im Vordruck`);
  }
  // Kennzahlen kommen je Vordruck nur einmal vor
  const kz = Object.values(zeilen).flatMap((z) => [z.kz, z.kz_nicht]).filter(Boolean);
  assert.equal(new Set(kz).size, kz.length);
});

await test("ELSTER-Schreibweise: Komma, Cent, keine Punkte", () => {
  assert.equal(elsterBetrag(123456789), "1234567,89");
  assert.equal(elsterBetrag(5), "0,05");
  assert.equal(elsterBetrag(-5), "-0,05");
  assert.equal(elsterBetrag(0), "0,00");
});

// ---------- P8b: neue Kategorien Fahrten, Übernachtung, Steuerberatung, Geschenke ----------
async function p8bJahr() {
  let bh = normalisieren({ ...neueBuchhaltung({ name: "Test" }, T, "0.1.0"), ust: { art: "regel", versteuerung: "ist", zeitraum: "quartal" } });
  for (const e of [
    b("ausgabe", 11900, "19", "2026-03-02", "fahrten"), // Zeile 71: 100,00 + Vorsteuer 19,00
    b("ausgabe", 10700, "7", "2026-03-03", "uebernachtung"), // Zeile 45: 100,00 + Vorsteuer 7,00
    b("ausgabe", 59500, "19", "2026-03-04", "steuerberatung"), // Zeile 47: 500,00 + Vorsteuer 95,00
    b("ausgabe", 5950, "19", "2026-03-05", "geschenke"), // netto genau 50,00 -> abziehbar (Kz 174) + Vorsteuer 9,50
    b("ausgabe", 7140, "19", "2026-03-06", "geschenke"), // netto 60,00 -> ALLES nicht abziehbar: 71,40 in Kz 164, keine Vorsteuer
    b("ausgabe", 23800, "19", "2026-03-07", "geschenke"), // netto 200,00 -> wird storniert
  ]) bh = await buchen(bh, e, T);
  bh = await stornieren(bh, bh.journal.find((x) => x.betrag_cent === 23800).lfdnr, T);
  return bh;
}

await test("P8b Handrechnung: Fahrten Zeile 71, Übernachtung Zeile 45, Steuerberatung Zeile 47", async () => {
  const e = euer(await p8bJahr(), 2026);
  assert.equal(cent(e, "fahrtkosten"), 10000);
  assert.equal(cent(e, "reisenebenkosten"), 10000);
  assert.equal(zeileVon(e, "reisenebenkosten").zeile, 45);
  assert.equal(cent(e, "beratung"), 50000);
  assert.equal(zeileVon(e, "beratung").kz, "194");
});

await test("P8b Geschenke: bis 50 € abziehbar, darüber alles nicht abziehbar und ohne Vorsteuer", async () => {
  const e = euer(await p8bJahr(), 2026);
  const g = zeileVon(e, "geschenke");
  assert.deepEqual([g.zeile, g.kz, g.cent, g.kz_nicht, g.nicht_cent], [63, "174", 5000, "164", 7140]);
  assert.equal(cent(e, "vorsteuer"), 13050); // 19,00 + 7,00 + 95,00 + 9,50 – NICHT die 11,40 vom 60-€-Geschenk
  assert.equal(e.summe_ausgaben_cent, 88050); // 100 + 100 + 500 + 50 + 130,50
  assert.equal(e.nicht_abziehbar_cent, 7140);
  assert.equal(e.summe_ausgaben_cent + e.nicht_abziehbar_cent, summen((await p8bJahr()).journal, 2026).ausgaben, "Abgleich mit den Buchungen");
  // Hinweis: mehrere Geschenke an dieselbe Person zählen zusammen
  assert.deepEqual(e.pruefen.map((p) => [p.titel, p.zeile, p.cent]), [["Geschenke an Geschäftspartner", 63, 12140]]);
});

await test("P8b Geschenke in der Umsatzsteuer-Voranmeldung: keine Vorsteuer über 50 €", async () => {
  const k = kennzahlen(await p8bJahr(), zeitraeume(2026, "quartal")[0]);
  assert.equal(k.felder.find((f) => f.kz === "66").wert_cent, 13050);
});

await test("P8b Geschenke als Kleinunternehmer:in: Grenze gilt für den vollen Betrag", async () => {
  let bh = neueBuchhaltung({ name: "KU" }, T, "0.1.0");
  for (const e of [b("ausgabe", 5000, "ku", "2026-04-01", "geschenke"), b("ausgabe", 5001, "ku", "2026-04-02", "geschenke")]) bh = await buchen(bh, e, T);
  const g = zeileVon(euer(bh, 2026), "geschenke");
  assert.deepEqual([g.cent, g.nicht_cent], [5000, 5001]);
});

await test("P8b „Reisen und Fahrten“ nur noch für alte Buchungen", () => {
  const neu = kategorienFuer("ausgabe", "person").map((k) => k.id);
  assert.ok(!neu.includes("reise"));
  for (const id of ["fahrten", "uebernachtung", "steuerberatung", "geschenke"]) assert.ok(neu.includes(id), id);
  assert.equal(kategorie("reise").euer, "fahrtkosten", "alte Buchungen werden weiter zugeordnet");
});

console.log(`euer-test: ${n} Tests bestanden.`);
