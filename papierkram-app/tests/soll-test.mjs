// Prüft die Soll-Versteuerung mit Rechnungen (P9b-2, src/lib/ust.js sollPosten):
// Rechnung zählt im Zeitraum der Leistung, Zahlungen nicht noch einmal,
// Anzahlungen, „Rest erledigt“ (§ 17), Wechsel von Kleinunternehmer:in.
// Aufruf: npm test. Alle Daten erfunden. Zahlen von Hand nachgerechnet.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, korrigieren } from "../src/lib/journal.js";
import { belegeMitnehmen, sha256Hex } from "../src/lib/belege.js";
import { archivErstellen } from "../src/lib/archiv.js";
import { archivPruefen, wiederherstellen, neuerSchluessel } from "../src/lib/einlesen.js";
import { entwurfAnlegen, fertigVorbereiten, fertigEintragen, leistungsEnde, rechnungPruefen } from "../src/lib/rechnungen.js";
import { kennzahlen, meldungsWerte, zeitraeume, aufgaben, abschliessen, stand, zahlungSteuerDatum, doppeltVerdacht, wechselHinweis } from "../src/lib/ust.js";
import {
  zahlungEntwurf, zahlungBuchen, restErledigtSetzen, mitBuchungVerbinden, wiederOffen, berichtigungsDatum, restDatumVorschlag, rechnungStand, kuNachWechsel,
} from "../src/lib/zahlungen.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-12-05T10:00:00.000Z";
const HEUTE = "2026-12-05";
const ICH = { name: "Mira Muster", strasse: "Atelierweg 5", plz: "10115", ort: "Berlin", steuernummer: "12/345/67890", iban: "DE02120300000000202051" };
const THEATER = { name: "Theater Beispiel gGmbH", zusatz: "", strasse: "Bühnenweg 2", plz: "54321", ort: "Beispielstadt", art: "unternehmen" };

function bhMit(art = "regel", versteuerung = "soll") {
  const bh = neueBuchhaltung({ name: "Atelier Muster" }, T, "0.1.0");
  return normalisieren({ ...bh, ust: { ...bh.ust, art, versteuerung, zeitraum: "monat" }, stammdaten: { ...bh.stammdaten, ...ICH } });
}
/** Fertige Rechnung über netto (7 %, bzw. ku), Datum 2026-11-10, Leistung 2026-11-09. */
function mitRechnung(bh, netto = 50000, d = {}) {
  const e = entwurfAnlegen(bh, {
    titel: "Lesung", datum: "2026-11-10", leistung: { von: "2026-11-09" }, empfaenger: THEATER,
    ust_schluessel: bh.ust.art === "regel" ? "7" : "ku", positionen: [{ text: "Lesung", menge_milli: 1000, einheit: "", einzel_cent: netto }], ...d,
  }, T);
  const v = fertigVorbereiten(e.bh, e.rechnung.id, HEUTE);
  const x = fertigEintragen(e.bh, e.rechnung.id, v, { id: `b-${e.rechnung.id}`, name: "R.pdf", art: "pdf", typ: "application/pdf", groesse: 1, sha256: "ab".repeat(32) }, T, "0.1.0");
  return { bh: x.bh, r: x.rechnung };
}
const mitKat = (e) => ({ ...e, kategorie: "honorar_ein" });
const zr = (id) => zeitraeume(id.slice(0, 4), "monat").find((z) => z.id === id);
const werte = (bh, id) => meldungsWerte(kennzahlen(bh, zr(id)));
const zahlen = async (bh, r, cent, datum) => zahlungBuchen(bh, r.id, { ...mitKat(zahlungEntwurf(bh, r, HEUTE)), betrag_cent: cent, zahlungsdatum: datum }, HEUTE, T, "0.1.0");

await test("Tag der Leistung: Tag, Monat (Monatsende), Zeitraum (Ende), ohne Angabe das Rechnungsdatum", async () => {
  assert.equal(leistungsEnde({ datum: "2026-11-10", leistung: { von: "2026-11-09", bis: "" } }), "2026-11-09");
  assert.equal(leistungsEnde({ datum: "2026-11-10", leistung: { von: "2026-02" } }), "2026-02-28");
  assert.equal(leistungsEnde({ datum: "2026-11-10", leistung: { von: "2026-10-20", bis: "2026-12-03" } }), "2026-12-03");
  assert.equal(leistungsEnde({ datum: "2026-11-10", leistung: { von: "", bis: "" } }), "2026-11-10");
  assert.equal(leistungsEnde({ datum: "2026-11-10" }), "2026-11-10");
});

await test("Soll: Rechnung zählt im Monat der Leistung – Zahlung, Raten, Storno und Korrektur ändern nichts", async () => {
  let { bh, r } = mitRechnung(bhMit(), 50000, { leistung: { von: "2026-10" } }); // 500,00 + 7 % = 535,00, Leistung Oktober
  const okt = { "86": 50000, "83": 3500 }; // 500 € x 7 % = 35,00 €
  const null_ = { "83": 0 };
  assert.deepEqual(werte(bh, "2026-10"), okt);
  assert.deepEqual(werte(bh, "2026-11"), null_); // Rechnungsdatum November zählt NICHT
  const k = kennzahlen(bh, zr("2026-10"));
  assert.equal(k.anzahl, 1);
  assert.equal(k.aus_rechnungen, 1);
  // Rate im November, Rest im Dezember
  bh = await zahlen(bh, r, 20000, "2026-11-20");
  bh = await zahlen(bh, r, 33500, "2026-12-02");
  assert.equal(rechnungStand(bh, r, HEUTE).status, "bezahlt");
  for (const [id, w] of [["2026-10", okt], ["2026-11", null_], ["2026-12", null_]]) assert.deepEqual(werte(bh, id), w, id);
  // Storno der Rate: weiter gleich (Buchung und Storno heben sich auf)
  let x = await stornieren(bh, 1, T);
  for (const [id, w] of [["2026-10", okt], ["2026-11", null_], ["2026-12", null_]]) assert.deepEqual(werte(x, id), w, id);
  // Korrektur mit Beleg-Mitnahme: weiter gleich
  x = await korrigieren(bh, 2, { ...bh.journal[1], betrag_cent: 30000 }, T);
  x = belegeMitnehmen(x, 2, x.journal.length, T, "0.1.0");
  for (const [id, w] of [["2026-10", okt], ["2026-11", null_], ["2026-12", null_]]) assert.deepEqual(werte(x, id), w, id);
});

await test("Ist-Versteuerung und Kleinunternehmer:in: genau wie ohne Rechnungen", async () => {
  let { bh, r } = mitRechnung(bhMit("regel", "ist"), 50000, { leistung: { von: "2026-10" } });
  assert.deepEqual(werte(bh, "2026-10"), { "83": 0 });
  bh = await zahlen(bh, r, 53500, "2026-12-02");
  assert.deepEqual(werte(bh, "2026-12"), { "86": 50000, "83": 3500 }); // Ist: bei Zahlung
  assert.equal(kennzahlen(bh, zr("2026-12")).aus_rechnungen, 0);
  assert.equal(zahlungSteuerDatum(bh, r, { ...bh.journal[0] }), "2026-12-02");
  // Kleinunternehmer:in (auch mit „soll“ eingestellt): keine Felder
  let ku = mitRechnung(bhMit("ku", "soll"));
  assert.deepEqual(kennzahlen(ku.bh, zr("2026-11")).felder, []);
  ku.bh = await zahlen(ku.bh, ku.r, 50000, "2026-11-20");
  assert.deepEqual(kennzahlen(ku.bh, zr("2026-11")).felder, []);
});

await test("Anzahlung vor der Leistung zählt bei Zahlung, der Rest beim Ende der Leistung (§ 13 Abs. 1 Nr. 1a Satz 4)", async () => {
  let { bh, r } = mitRechnung(bhMit(), 50000, { datum: "2026-10-01", leistung: { von: "2026-12-15" } });
  bh = await zahlen(bh, r, 20000, "2026-10-20");
  // 200,00 brutto mit 7 %: 200 / 1,07 = 186,92 -> 186 €; Rest 500,00 - 186,92 = 313,08 -> 313 €
  assert.deepEqual(werte(bh, "2026-10"), { "86": 18600, "83": 1302 });
  assert.deepEqual(werte(bh, "2026-12"), { "86": 31300, "83": 2191 });
  assert.equal(zahlungSteuerDatum(bh, r, { ...zahlungEntwurf(bh, r, HEUTE), zahlungsdatum: "2026-11-02" }), "2026-11-02"); // vor der Leistung
  assert.equal(zahlungSteuerDatum(bh, r, { ...zahlungEntwurf(bh, r, HEUTE), zahlungsdatum: "2026-12-20" }), null); // danach: zählt nicht selbst
  // Bezahlt nach der Leistung: Oktober bleibt, Dezember bleibt
  bh = await zahlen(bh, r, 33500, "2026-12-20");
  assert.deepEqual(werte(bh, "2026-10"), { "86": 18600, "83": 1302 });
  assert.deepEqual(werte(bh, "2026-12"), { "86": 31300, "83": 2191 });
});

await test("Rest erledigt: Skonto mindert im Monat des Datums, Gebühr nicht, „wieder offen“ macht es rückgängig", async () => {
  let { bh, r } = mitRechnung(bhMit()); // Leistung 9.11.
  bh = await zahlen(bh, r, 52430, "2026-11-20"); // 2 % Skonto, offen 10,70
  assert.equal(restDatumVorschlag(rechnungStand(bh, r, HEUTE), HEUTE), "2026-11-20");
  assert.throws(() => restErledigtSetzen(bh, r.id, "skonto", "", HEUTE, T, "0.1.0", "2026-11-01"), /vor dem Rechnungsdatum/);
  assert.throws(() => restErledigtSetzen(bh, r.id, "skonto", "", HEUTE, T, "0.1.0", "2026-12-06"), /Zukunft/);
  let s = restErledigtSetzen(bh, r.id, "skonto", "2 %", HEUTE, T, "0.1.0", "2026-12-02");
  assert.equal(s.rechnung_abschluesse.at(-1).datum, "2026-12-02");
  assert.deepEqual(werte(s, "2026-11"), { "86": 50000, "83": 3500 });
  // 10,70 brutto -> 10,00 ohne Steuer -> -10 € und -0,70 € Steuer
  assert.deepEqual(werte(s, "2026-12"), { "86": -1000, "83": -70 });
  // „wieder offen“ im Januar: Dezember bleibt gemindert, Januar zählt wieder dazu
  const w = wiederOffen(s, r.id, T, "0.1.0", "2027-01-10");
  assert.deepEqual(werte(w, "2026-12"), { "86": -1000, "83": -70 });
  assert.deepEqual(werte(w, "2027-01"), { "86": 1000, "83": 70 });
  // im selben Monat: hebt sich auf
  assert.deepEqual(werte(wiederOffen(s, r.id, T, "0.1.0", "2026-12-04"), "2026-12"), { "83": 0 });
  // Bankgebühr: keine Berichtigung
  const g = restErledigtSetzen(bh, r.id, "gebuehr", "", HEUTE, T, "0.1.0", "2026-12-02");
  assert.deepEqual(werte(g, "2026-12"), { "83": 0 });
  // Ältere Markierung ohne Datum: zählt am Tag des Eintrags
  const alt = { ...s, rechnung_abschluesse: s.rechnung_abschluesse.map(({ datum, ...a }) => a) };
  assert.deepEqual(werte(alt, "2026-12"), { "86": -1000, "83": -70 });
});

await test("Zahlungsausfall: ganze Rechnung, Berichtigung frühestens am Ende der Leistung", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const a = restErledigtSetzen(bh, r.id, "ausfall", "insolvent", HEUTE, T, "0.1.0", "2026-12-01");
  assert.deepEqual(werte(a, "2026-11"), { "86": 50000, "83": 3500 });
  assert.deepEqual(werte(a, "2026-12"), { "86": -50000, "83": -3500 });
  const spaet = { ...r, leistung: { von: "2026-12-15" } };
  assert.equal(berichtigungsDatum(spaet, "2026-11-30"), "2026-12-15");
  assert.equal(berichtigungsDatum(spaet, "2026-12-20"), "2026-12-20");
});

await test("Rechnung als Kleinunternehmer:in, bezahlt nach dem Wechsel: Grenze überschritten -> Steuer am Zahlungstag", async () => {
  let { bh, r } = mitRechnung(bhMit("ku")); // 500,00 ohne Steuer, Rechnung 10.11.
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel", versteuerung: "soll" } });
  assert.equal(kuNachWechsel(bh, r), true);
  assert.equal(zahlungEntwurf(bh, r, HEUTE).ust_schluessel, "0"); // Grenze nicht überschritten
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE, null, { grenze: true }));
  assert.equal(e.ust_schluessel, "19");
  assert.equal(zahlungSteuerDatum(bh, r, { ...e, zahlungsdatum: "2026-12-03" }), "2026-12-03");
  bh = await zahlungBuchen(bh, r.id, { ...e, zahlungsdatum: "2026-12-03" }, HEUTE, T, "0.1.0");
  // 500,00 enthält 19 %: 500 / 1,19 = 420,17 -> 420 €, Steuer 79,80 €
  assert.deepEqual(werte(bh, "2026-11"), { "83": 0 }); // nicht am Belegdatum
  assert.deepEqual(werte(bh, "2026-12"), { "81": 42000, "83": 7980 });
  assert.equal(kuNachWechsel(bhMit("ku"), r), false);
});

await test("Übersicht und Fertigstellen: Zeitraum nur mit Rechnung wird angemahnt, gemeldeter Zeitraum gewarnt", async () => {
  let { bh } = mitRechnung(bhMit(), 50000, { leistung: { von: "2026-10" } });
  assert.ok(aufgaben(bh, "2026-12-20").some((a) => a.zr.id === "2026-10" && a.art === "ueberfaellig"));
  assert.ok(!aufgaben(bhMit(), "2026-12-20").some((a) => a.zr.id === "2026-10"));
  // September gemeldet (leer), dann Rechnung für eine Leistung im September
  let g = abschliessen(bhMit(), zr("2026-09"), { heute: HEUTE, jetzt: T, appVersion: "0.1.0" });
  const e = entwurfAnlegen(g, { titel: "Nachtrag", datum: "2026-12-01", leistung: { von: "2026-09-12" }, empfaenger: THEATER, ust_schluessel: "7", positionen: [{ text: "Lesung", menge_milli: 1000, einheit: "", einzel_cent: 10000 }] }, T);
  assert.ok(rechnungPruefen(e.bh, e.rechnung, HEUTE).warnungen.some((w) => /schon gemeldet/.test(w)));
  assert.ok(!rechnungPruefen({ ...e.bh, ust: { ...e.bh.ust, versteuerung: "ist" } }, e.rechnung, HEUTE).warnungen.some((w) => /schon gemeldet/.test(w)));
  const v = fertigVorbereiten(e.bh, e.rechnung.id, HEUTE);
  g = fertigEintragen(e.bh, e.rechnung.id, v, { id: "b-x", name: "R.pdf", art: "pdf", typ: "application/pdf", groesse: 1, sha256: "cd".repeat(32) }, T, "0.1.0").bh;
  assert.equal(stand(g, zr("2026-09"), HEUTE).status, "neu_melden");
});

await test("19 % und steuerfrei (Feld 81 und 48)", async () => {
  let a = mitRechnung(bhMit(), 100000, { ust_schluessel: "19" }); // 1.000,00 + 19 %
  let b = mitRechnung(a.bh, 30000, { ust_schluessel: "frei" }); // 300,00 steuerfrei
  assert.deepEqual(werte(b.bh, "2026-11"), { "81": 100000, "48": 30000, "83": 19000 });
  const k = kennzahlen(b.bh, zr("2026-11"));
  assert.equal(k.aus_rechnungen, 2);
  assert.equal(k.felder.find((f) => f.kz === "48").rechnungen, 1);
});

await test("Zu viel bezahlt: der Überschuss zählt am Tag der letzten Zahlung; Zahlung mit anderer Steuer zählt selbst", async () => {
  let { bh, r } = mitRechnung(bhMit()); // 535,00
  bh = await zahlen(bh, r, 53500, "2026-12-01");
  let x = await korrigieren(bh, 1, { ...bh.journal[0], betrag_cent: 60000 }, T); // 65,00 zu viel
  x = belegeMitnehmen(x, 1, x.journal.length, T, "0.1.0");
  assert.equal(rechnungStand(x, r, HEUTE).status, "zu_viel");
  // November: 500,00; Dezember: 65,00 / 1,07 = 60,75 -> 60 €
  assert.deepEqual(werte(x, "2026-11"), { "86": 50000, "83": 3500 });
  assert.deepEqual(werte(x, "2026-12"), { "86": 6000, "83": 420 });
  // Korrektur auf 19 %: passt nicht zur Rechnung -> zählt als normale Buchung (am Rechnungsdatum), mit Hinweis
  let y = await korrigieren(bh, 1, { ...bh.journal[0], ust_schluessel: "19" }, T);
  y = belegeMitnehmen(y, 1, y.journal.length, T, "0.1.0");
  assert.equal(rechnungStand(y, r, HEUTE).hinweise.length, 1);
  // 535,00 / 1,19 = 449,58 -> 449 € (Steuer 85,31 €) + Rechnung 500 € (35,00 €)
  assert.deepEqual(werte(y, "2026-11"), { "81": 44900, "86": 50000, "83": 12031 });
});

await test("Zahlungsausfall wird für das Zusatzfeld der Meldung gesammelt; Skonto nicht", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const a = restErledigtSetzen(bh, r.id, "ausfall", "", HEUTE, T, "0.1.0", "2026-12-01");
  assert.deepEqual(kennzahlen(a, zr("2026-12")).ausfall, [{ nummer: "2026-001", basis_cent: 50000 }]);
  assert.deepEqual(kennzahlen(a, zr("2026-11")).ausfall, []);
  const s = restErledigtSetzen(bh, r.id, "skonto", "", HEUTE, T, "0.1.0", "2026-12-01");
  assert.deepEqual(kennzahlen(s, zr("2026-12")).ausfall, []);
  // Ausfall, wieder offen, wieder Ausfall – alles im Dezember: nur einmal
  let w = wiederOffen(a, r.id, T, "0.1.0", "2026-12-03");
  assert.deepEqual(kennzahlen(w, zr("2026-12")).ausfall, []);
  w = restErledigtSetzen(w, r.id, "ausfall", "", HEUTE, T, "0.1.0", "2026-12-04");
  assert.deepEqual(kennzahlen(w, zr("2026-12")).ausfall, [{ nummer: "2026-001", basis_cent: 50000 }]);
});

await test("Nicht verbundene Einnahme über genau den offenen Betrag: Warnung, nach dem Verbinden weg", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await buchen(bh, { ...mitKat(zahlungEntwurf(bh, r, HEUTE)), zahlungsdatum: "2026-11-20" }, T); // nicht verbunden
  assert.deepEqual(doppeltVerdacht(bh, HEUTE), [{ nummer: "2026-001", nr: 1, cent: 53500, datum: "2026-11-20" }]);
  assert.deepEqual(werte(bh, "2026-11"), { "86": 100000, "83": 7000 }); // doppelt!
  bh = mitBuchungVerbinden(bh, r.id, 1, HEUTE, T, "0.1.0");
  assert.deepEqual(doppeltVerdacht(bh, HEUTE), []);
  assert.deepEqual(werte(bh, "2026-11"), { "86": 50000, "83": 3500 });
});

await test("Feld 70 (Wechsel im Jahr): Soll-Rechnung zählt am Tag der Leistung", async () => {
  let bh = bhMit("ku");
  bh = await buchen(bh, { richtung: "einnahme", betrag_cent: 40000, zahlungsdatum: "2026-03-02", belegdatum: "", text: "Lesung", kategorie: "honorar_ein", ust_schluessel: "ku", konto: "bank", gegenkonto: "" }, T);
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel", versteuerung: "soll" } });
  const { bh: mit } = mitRechnung(bh); // 7 %, Leistung 9.11., noch nicht bezahlt
  assert.deepEqual(wechselHinweis(mit, zr("2026-11")), { art: "im_jahr", datum: "2026-11-09" });
  assert.equal(wechselHinweis(mit, zr("2026-10")), null);
});

await test("Archiv hin und zurück: Datum von „Rest erledigt“ und „wieder offen“ bleibt", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const pdf = new TextEncoder().encode("%PDF Rechnung 2026-001");
  bh.belege = await Promise.all(bh.belege.map(async (b) => (b.id === r.beleg_id ? { ...b, groesse: pdf.length, sha256: await sha256Hex(pdf) } : b)));
  bh = await zahlen(bh, r, 52430, "2026-11-20");
  bh = restErledigtSetzen(bh, r.id, "skonto", "", HEUTE, T, "0.1.0", "2026-11-25"); // Datum November, Eintrag Dezember
  bh = wiederOffen(bh, r.id, T, "0.1.0", "2027-01-10");
  bh.beleg_schluessel = "f".repeat(64);
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, b) => dateien.set(p, b), belegLesen: async () => pdf, pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const g = await archivPruefen({ lesen: async (p) => { if (!dateien.has(p)) throw new Error("fehlt " + p); return dateien.get(p); } });
  const neu = wiederherstellen(g, { jetzt: "2026-12-06T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/A" });
  for (const id of ["2026-11", "2026-12", "2027-01"]) assert.deepEqual(werte(neu, id), werte(bh, id), id);
  assert.deepEqual(werte(neu, "2026-11"), { "86": 49000, "83": 3430 }); // 500 - 10 = 490 €
  assert.deepEqual(werte(neu, "2027-01"), { "86": 1000, "83": 70 });
});

console.log(`\nSoll-Versteuerung mit Rechnungen: alle ${n} Tests bestanden.`);
