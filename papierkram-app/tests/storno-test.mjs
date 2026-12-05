// Prüft Storno und Korrektur von Rechnungen (P9c-1, src/lib/rechnungen.js
// stornoVorbereiten/stornoEintragen/ketten, zahlungen.js rechnungStand für
// Ketten, ust.js sollPosten/kettenPosten).
// Aufruf: npm test. Alle Daten erfunden. Zahlen von Hand nachgerechnet:
// Rechnung 500,00 netto + 7 % = 535,00 brutto, Leistung Oktober 2026,
// Rechnungsdatum 10.11.2026, Storno am 05.12.2026 (heute).
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { sha256Hex } from "../src/lib/belege.js";
import { archivErstellen } from "../src/lib/archiv.js";
import { archivPruefen, wiederherstellen, neuerSchluessel } from "../src/lib/einlesen.js";
import {
  entwurfAnlegen, entwurfAendern, fertigVorbereiten, rechnungPruefen, fertigEintragen, stornoVorbereiten, stornoEintragen, stornoGeht, ketten, alsVorlage,
} from "../src/lib/rechnungen.js";
import { kennzahlen, meldungsWerte, zeitraeume, abschliessen } from "../src/lib/ust.js";
import {
  zahlungEntwurf, zahlungBuchen, restErledigtSetzen, wiederOffen, rechnungStand, zahlungPasstNicht, rechnungenFuerZeile, ueberfaellige, verbindbareBuchungen,
  rueckzahlungEntwurf, rueckzahlungBuchen, zeileAlsRueckzahlung, rueckzahlungenFuerZeile, mitBuchungVerbinden,
} from "../src/lib/zahlungen.js";
import { stornieren as buchungStornieren, korrigieren as buchungKorrigieren, istRueckzahlung, rueckzahlungBuchen as rueckzahlungAnhaengen, summen as journalSummen } from "../src/lib/journal.js";
import { belegeMitnehmen } from "../src/lib/belege.js";
import { zustand, karten as bankKarten } from "../src/lib/bank.js";
import { euer } from "../src/lib/euer.js";
import { umsatzJahr } from "../src/lib/ku.js";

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
const beleg = (id) => ({ id: `b-${id}`, name: "R.pdf", art: "pdf", typ: "application/pdf", groesse: 1, sha256: "ab".repeat(32) });
const pos = (netto) => [{ text: "Lesung", menge_milli: 1000, einheit: "", einzel_cent: netto }];
/** Fertige Rechnung über netto (7 %, bzw. ku), Datum 10.11., Leistung Oktober. */
function mitRechnung(bh, netto = 50000, d = {}) {
  const e = entwurfAnlegen(bh, {
    titel: "Lesung", datum: "2026-11-10", leistung: { von: "2026-10" }, empfaenger: THEATER,
    ust_schluessel: bh.ust.art === "regel" ? "7" : "ku", positionen: pos(netto), ...d,
  }, T);
  return fertig(e.bh, e.rechnung.id);
}
function fertig(bh, id) {
  const v = fertigVorbereiten(bh, id, HEUTE);
  const x = fertigEintragen(bh, id, v, beleg(id), T, "0.1.0");
  return { bh: x.bh, r: x.rechnung };
}
function storno(bh, r, opts = {}) {
  const v = stornoVorbereiten(bh, r.id, HEUTE, opts);
  const x = stornoEintragen(bh, r.id, v, beleg(`s-${r.id}`), T, "0.1.0", HEUTE);
  return { ...x, v };
}
/** Korrigieren: Storno + Entwurf, Entwurf ändern (daten) und fertigstellen. */
function korrigieren(bh, r, daten = {}) {
  const s = storno(bh, r, { korrektur: true });
  const a = entwurfAendern(s.bh, s.entwurf.id, daten);
  return { ...fertig(a.bh, s.entwurf.id), storno: s.storno };
}
const zr = (id) => zeitraeume(id.slice(0, 4), "monat").find((z) => z.id === id);
const werte = (bh, id) => meldungsWerte(kennzahlen(bh, zr(id)));
const zahlen = async (bh, r, cent, datum) => zahlungBuchen(bh, r.id, { ...zahlungEntwurf(bh, r, HEUTE), kategorie: "honorar_ein", betrag_cent: cent, zahlungsdatum: datum }, HEUTE, T, "0.1.0");
const NULL = { "83": 0 };
const OKT = { "86": 50000, "83": 3500 };
const gleich = (bh, erwartet) => { for (const [id, w] of Object.entries(erwartet)) assert.deepEqual(werte(bh, id), w, id); };

await test("Storno-Rechnung: nächste normale Nummer, umgekehrte Summen, eindeutiger Bezug, Protokoll", async () => {
  const { bh, r } = mitRechnung(bhMit());
  const { bh: x, storno: s, entwurf, v } = storno(bh, r, { grund: "Termin abgesagt" });
  assert.equal(s.nummer, "2026-002");
  assert.equal(v.dateiname, "Storno_2026-002_zu_2026-001.pdf");
  assert.equal(entwurf, null);
  assert.equal(s.storno_zu, "2026-001");
  assert.equal(s.storno_datum, "2026-11-10");
  assert.equal(s.datum, HEUTE);
  assert.deepEqual(s.summen, { netto: -50000, steuer: -3500, brutto: -53500, satz: r.summen.satz });
  assert.equal(x.belege.find((b) => b.id === s.beleg_id).rechnung, "2026-002");
  assert.equal(x.protokoll.at(-1).was, "rechnung_storniert");
  assert.match(x.protokoll.at(-1).neu, /2026-002 – Termin abgesagt/);
  const text = JSON.stringify(v.dok);
  assert.match(text, /Storno-Rechnung zu Rechnung 2026-001/);
  assert.match(text, /Termin abgesagt/);
  assert.match(text, /−535,00 €/); // Betrag mit Minus (typografisches Minus)
  assert.match(text, /hebt die Rechnung 2026-001 vollständig auf/);
  assert.doesNotMatch(text, /gesondert/); // keine Korrektur angekündigt
  // nächste normale Rechnung bekommt 2026-003
  const e = entwurfAnlegen(x, { ...alsVorlage(r, HEUTE), leistung: { von: "2026-11" } }, T);
  assert.equal(fertigVorbereiten(e.bh, e.rechnung.id, HEUTE).nummer, "2026-003");
  // Nummer inzwischen vergeben (andere Rechnung dazwischen) -> Fehler statt Doppelnummer
  const v2 = stornoVorbereiten(bh, r.id, HEUTE);
  const e2 = entwurfAnlegen(bh, { ...alsVorlage(r, HEUTE), leistung: { von: "2026-11" } }, T);
  const f = fertig(e2.bh, e2.rechnung.id);
  assert.equal(f.r.nummer, "2026-002");
  assert.throws(() => stornoEintragen(f.bh, r.id, v2, beleg("s2"), T, "0.1.0", HEUTE), /inzwischen vergeben/);
});

await test("Was nicht geht: Entwurf, doppelt, Storno vom Storno, erledigt, offener Korrektur-Entwurf", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const e = entwurfAnlegen(bh, { ...alsVorlage(r, HEUTE) }, T);
  assert.match(stornoGeht(e.bh, e.rechnung), /Entwurf/);
  const s = storno(bh, r);
  assert.match(stornoGeht(s.bh, r), /schon storniert \(Storno-Rechnung 2026-002\)/);
  assert.match(stornoGeht(s.bh, s.storno), /nicht noch einmal/);
  assert.throws(() => stornoVorbereiten(s.bh, r.id, HEUTE), /schon storniert/);
  // Rest erledigt: erst „wieder offen“
  bh = restErledigtSetzen(bh, r.id, "ausfall", "", HEUTE, T, "0.1.0", HEUTE);
  assert.match(stornoGeht(bh, r), /erledigt/);
  bh = wiederOffen(bh, r.id, T, "0.1.0");
  assert.equal(stornoGeht(bh, r), "");
  // Korrektur-Entwurf liegt schon da (Storno ist dann auch schon da)
  const k = storno(bh, r, { korrektur: true });
  assert.equal(k.entwurf.ersetzt, "2026-001");
  assert.equal(k.entwurf.nummer, null);
  assert.equal(k.entwurf.leistung.von, "2026-10"); // alte Leistungszeit bleibt
  assert.equal(k.entwurf.datum, HEUTE);
  assert.match(JSON.stringify(k.v.dok), /gesondert/);
});

await test("Soll, Korrektur nur der Form (gleicher Betrag, gleiche Leistung), unbezahlt: keine Voranmeldung ändert sich", async () => {
  const { bh, r } = mitRechnung(bhMit());
  gleich(bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": NULL });
  // nur storniert (Korrektur noch Entwurf): Dezember mindert um die ganze Rechnung
  const s = storno(bh, r, { korrektur: true });
  gleich(s.bh, { "2026-10": OKT, "2026-12": { "86": -50000, "83": -3500 } });
  // Korrektur fertig: Oktober bleibt, Dezember wieder 0 (nichts doppelt)
  const b = fertig(entwurfAendern(s.bh, s.entwurf.id, { empfaenger: { ...THEATER, name: "Theater Beispiel gGmbH (Kasse)" } }).bh, s.entwurf.id);
  assert.equal(b.r.nummer, "2026-003");
  assert.equal(b.r.ersetzt, "2026-001");
  gleich(b.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": NULL });
  // Stand: alte Rechnung storniert, Storno ist Storno, neue offen über 535
  assert.equal(rechnungStand(b.bh, r, HEUTE).status, "storniert");
  assert.equal(rechnungStand(b.bh, s.storno, HEUTE).status, "storno");
  const st = rechnungStand(b.bh, b.r, HEUTE);
  assert.equal(st.status, "offen");
  assert.equal(st.offen, 53500);
  assert.equal(ketten(b.bh).get("2026-001").aktuell.nummer, "2026-003");
  // Zahlung zur alten Nummer im Kontoauszug -> Vorschlag ist die neue Rechnung
  const t = rechnungenFuerZeile(b.bh, { betrag_cent: 53500, zweck: "Rechnung 2026-001", name: "Theater" }, HEUTE);
  assert.deepEqual(t.map((x) => [x.r.nummer, x.grund]), [["2026-003", "nummer"]]);
  assert.match(zahlungPasstNicht(b.bh, r, { ...zahlungEntwurf(b.bh, b.r, HEUTE) }, HEUTE), /storniert – die Zahlung gehört zu Rechnung 2026-003/);
  // überfällig (Ziel 14 Tage nach 10.11.) ist nur die neue? die neue ist vom 05.12. -> noch nicht
  assert.deepEqual(ueberfaellige(b.bh, "2026-12-30").map((x) => x.r.nummer), ["2026-003"]);
});

await test("Soll, Korrektur nach Bezahlung: Geld gehört zur Kette, keine Voranmeldung ändert sich", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  const b = korrigieren(bh, r);
  gleich(b.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": NULL });
  const st = rechnungStand(b.bh, b.r, HEUTE);
  assert.equal(st.status, "bezahlt");
  assert.equal(st.bezahlt, 53500);
  assert.equal(st.zahlungen.length, 1);
  assert.deepEqual(verbindbareBuchungen(b.bh, b.r, HEUTE), []);
});

await test("Soll, ganz storniert: unbezahlt mindert am Tag des Stornos, bezahlt erst mit der Rückzahlung", async () => {
  // unbezahlt
  let { bh, r } = mitRechnung(bhMit());
  let s = storno(bh, r);
  gleich(s.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": { "86": -50000, "83": -3500 } });
  assert.equal(rechnungStand(s.bh, r, HEUTE).guthaben, 0);
  assert.deepEqual(ueberfaellige(s.bh, "2026-12-30"), []);
  // ganz bezahlt: nichts mindert (Geld ist noch da), Guthaben 535
  ({ bh, r } = mitRechnung(bhMit()));
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  s = storno(bh, r);
  gleich(s.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": NULL });
  const st = rechnungStand(s.bh, r, HEUTE);
  assert.equal(st.status, "storniert");
  assert.equal(st.guthaben, 53500);
  assert.match(st.hinweise[0], /535,00 € gezahlt, die noch nicht zurückgezahlt sind/);
  // teilweise bezahlt (214,00): 321,00 brutto unbezahlt -> 300 € weniger im Dezember
  ({ bh, r } = mitRechnung(bhMit()));
  bh = await zahlen(bh, r, 21400, "2026-11-20");
  s = storno(bh, r);
  gleich(s.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": { "86": -30000, "83": -2100 } });
  assert.equal(rechnungStand(s.bh, r, HEUTE).guthaben, 21400);
});

await test("Soll, niedriger korrigiert (400 statt 500): unbezahlter Unterschied mindert am Tag des Stornos", async () => {
  let { bh, r } = mitRechnung(bhMit());
  let b = korrigieren(bh, r, { positionen: pos(40000) }); // 428,00
  gleich(b.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": { "86": -10000, "83": -700 } });
  assert.equal(rechnungStand(b.bh, b.r, HEUTE).offen, 42800);
  // schon ganz bezahlt: Unterschied ist bezahlt -> mindert erst bei Rückzahlung, 107,00 zu viel
  ({ bh, r } = mitRechnung(bhMit()));
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  b = korrigieren(bh, r, { positionen: pos(40000) });
  gleich(b.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": NULL });
  const st = rechnungStand(b.bh, b.r, HEUTE);
  assert.equal(st.status, "zu_viel");
  assert.equal(st.guthaben, 10700);
  assert.match(st.hinweise.at(-1), /2026-001 und 2026-003 wurden zusammen 107,00 € mehr gezahlt/);
});

await test("Soll, höher korrigiert und andere Leistungszeit: zählt im Monat der Leistung der neuen Rechnung", async () => {
  let { bh, r } = mitRechnung(bhMit());
  let b = korrigieren(bh, r, { positionen: pos(60000) }); // 642,00
  gleich(b.bh, { "2026-10": { "86": 60000, "83": 4200 }, "2026-12": NULL });
  // Leistung war in Wahrheit im November
  ({ bh, r } = mitRechnung(bhMit()));
  b = korrigieren(bh, r, { leistung: { von: "2026-11" } });
  gleich(b.bh, { "2026-10": NULL, "2026-11": OKT, "2026-12": NULL });
});

await test("Korrektur-Entwurf: Hinweis auf gemeldete Zeiträume nur, wenn sie sich ändern; andere Umsatzsteuer", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = abschliessen(bh, zr("2026-10"), { heute: HEUTE, jetzt: T, appVersion: "0.1.0" });
  const s = storno(bh, r, { korrektur: true });
  const w = (daten) => rechnungPruefen(s.bh, { ...s.entwurf, ...daten }, HEUTE).warnungen.join(" | ");
  assert.doesNotMatch(w({}), /gemeldet/); // gleich: Oktober bleibt
  assert.doesNotMatch(w({ positionen: pos(40000) }), /gemeldet/); // weniger: Oktober bleibt, Minderung im Dezember
  assert.match(w({ positionen: pos(60000) }), /schon gemeldet hast \(01\.10\.2026 bis 31\.10\.2026\)/); // mehr: Oktober ändert sich
  assert.match(w({ leistung: { von: "2026-11" } }), /Rechnung 2026-001 zählte im Zeitraum 01\.10\.2026 bis 31\.10\.2026/);
  assert.match(w({ ust_schluessel: "19" }), /Rechnung 2026-001 hatte „7 % Umsatzsteuer“/);
});

await test("Anzahlung vor der Leistung bleibt bei Korrektur und Storno in ihrem Monat (§ 13 Abs. 1 Nr. 1a Satz 4)", async () => {
  // Rechnung 01.10., Leistung 15.12., Anzahlung 200,00 am 20.10. (186,92 netto)
  const anz = async () => {
    let { bh, r } = mitRechnung(bhMit(), 50000, { datum: "2026-10-01", leistung: { von: "2026-12-15" } });
    bh = await zahlen(bh, r, 20000, "2026-10-20");
    return { bh, r };
  };
  const OKT_ANZ = { "86": 18600, "83": 1302 };
  const DEZ_REST = { "86": 31300, "83": 2191 };
  let { bh, r } = await anz();
  gleich(bh, { "2026-10": OKT_ANZ, "2026-12": DEZ_REST });
  // Korrektur nur der Form: nichts verschiebt sich
  let b = korrigieren(bh, r);
  gleich(b.bh, { "2026-10": OKT_ANZ, "2026-11": NULL, "2026-12": DEZ_REST });
  // ganz storniert: Anzahlung bleibt (Geld ist da), der Rest (313,08) fällt am 15.12. weg
  ({ bh, r } = await anz());
  const s = storno(bh, r);
  gleich(s.bh, { "2026-10": OKT_ANZ, "2026-11": NULL, "2026-12": NULL });
  // niedriger (400): Oktober bleibt, Dezember 400 - 186,92 = 213,08
  ({ bh, r } = await anz());
  b = korrigieren(bh, r, { positionen: pos(40000) });
  gleich(b.bh, { "2026-10": OKT_ANZ, "2026-12": { "86": 21300, "83": 1491 } });
});

await test("Kette über zwei Korrekturen und Zahlungen dazwischen", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 10700, "2026-11-20"); // 100 netto
  const b = korrigieren(bh, r, { positionen: pos(40000) }); // 428
  let x = await zahlen(b.bh, b.r, 10700, "2026-11-28"); // zur neuen Rechnung
  const c = korrigieren(x, b.r, { positionen: pos(30000) }); // 321
  assert.equal(c.r.nummer, "2026-005");
  const k = ketten(c.bh).get("2026-001");
  assert.deepEqual(k.glieder.map((g) => g.nummer), ["2026-001", "2026-002", "2026-003", "2026-004", "2026-005"]);
  assert.equal(k.aktuell.nummer, "2026-005");
  const st = rechnungStand(c.bh, c.r, HEUTE);
  assert.equal(st.bezahlt, 21400);
  assert.equal(st.offen, 32100 - 21400);
  // H = 535, F = 321, bezahlt 214: D = 214, davon nicht bezahlt 214 → 200 € weniger im Dezember
  gleich(c.bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": { "86": -20000, "83": -1400 } });
});

await test("Ist-Versteuerung und Kleinunternehmer:in: Storno ändert an den Zahlen nichts", async () => {
  let { bh, r } = mitRechnung(bhMit("regel", "ist"));
  bh = await zahlen(bh, r, 53500, "2026-12-02");
  const s = storno(bh, r);
  gleich(s.bh, { "2026-10": NULL, "2026-12": OKT });
  let ku = mitRechnung(bhMit("ku", "soll"));
  const k = storno(ku.bh, ku.r);
  assert.equal(k.storno.summen.brutto, -50000);
  assert.deepEqual(kennzahlen(k.bh, zr("2026-12")).felder, []);
});

await test("Archiv hin und zurück: Kette und Zahlen bleiben gleich", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 21400, "2026-11-20");
  const b = korrigieren(bh, r, { positionen: pos(40000) });
  bh = b.bh;
  const pdf = new TextEncoder().encode("%PDF Rechnung");
  const sha = await sha256Hex(pdf);
  bh.belege = bh.belege.map((x) => ({ ...x, groesse: pdf.length, sha256: sha }));
  bh.beleg_schluessel = "f".repeat(64);
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, d) => dateien.set(p, d), belegLesen: async () => pdf, pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const g = await archivPruefen({ lesen: async (p) => { if (!dateien.has(p)) throw new Error("fehlt " + p); return dateien.get(p); } });
  const neu = wiederherstellen(g, { jetzt: "2026-12-06T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/A" });
  for (const id of ["2026-10", "2026-11", "2026-12"]) assert.deepEqual(werte(neu, id), werte(bh, id), id);
  assert.equal(ketten(neu).get("2026-002").aktuell.nummer, "2026-003");
  assert.equal(rechnungStand(neu, b.r, HEUTE).offen, 42800 - 21400);
  // Tabelle rechnungen.csv für Finanzamt / Excel
  const lies = (ende) => { const [, d] = [...dateien].find(([p]) => p.endsWith(ende)); return typeof d === "string" ? d : new TextDecoder().decode(d); };
  const csv = lies("daten/rechnungen.csv").split(/\r?\n/);
  assert.match(csv[0], /"Rechnungsnummer";"Datum";"Art"/);
  assert.match(csv[1], /^"2026-001";10\.11\.2026;"Rechnung";"Oktober 2026";"Theater Beispiel gGmbH";"7 % Umsatzsteuer";500,00;35,00;535,00;"";"";"B0001";/);
  assert.match(csv[2], /^"2026-002";05\.12\.2026;"Storno-Rechnung";"Oktober 2026";.*;-500,00;-35,00;-535,00;"2026-001";"";"B0002";/);
  assert.match(csv[3], /^"2026-003";05\.12\.2026;"Rechnung";.*;400,00;28,00;428,00;"";"2026-001";"B0003";/);
  assert.match(lies("daten/index.xml"), /<URL>rechnungen\.csv<\/URL>/);
  assert.match(lies("LIESMICH.txt"), /rechnungen\.csv/);
});

// ---------- P9c-2 Rückzahlung ----------
const SPAETER = "2027-01-31"; // „heute“ für Rückzahlungen nach dem 05.12.
const zurueck = (bh, r, cent, datum, heute = SPAETER) => rueckzahlungBuchen(bh, r.id, { ...rueckzahlungEntwurf(bh, r, heute), betrag_cent: -cent, zahlungsdatum: datum, belegdatum: datum }, heute, T, "0.1.0");
const DEZ_MINUS = { "86": -50000, "83": -3500 };
const euerZeile = (bh, s) => [...euer(bh, 2026).einnahmen].find((z) => z.schluessel === s)?.cent ?? 0; // leere Zeilen fehlen

await test("Rückzahlung nach Storno: mindert am Tag der Rückzahlung, Guthaben weg, Beleg = Storno-PDF", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  const s = storno(bh, r);
  bh = s.bh;
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 53500);
  const e = rueckzahlungEntwurf(bh, r, HEUTE);
  assert.equal(e.betrag_cent, -53500);
  assert.equal(e.kategorie, "honorar_ein"); // wie die Zahlung
  assert.equal(e.ust_schluessel, "7");
  await assert.rejects(zurueck(bh, r, 60000, "2026-12-20"), /höchstens 535,00 €/);
  await assert.rejects(zurueck(bh, r, 1000, "2026-11-01"), /nicht vor der Rechnung/);
  await assert.rejects(zurueck(bh, r, 1000, "2026-12-20", HEUTE), /Zukunft/);
  await assert.rejects(rueckzahlungBuchen(bh, s.storno.id, e, HEUTE, T, "0.1.0"), /nicht bei der Storno-Rechnung/);
  bh = await zurueck(bh, r, 53500, "2026-12-20");
  const b = bh.journal.at(-1);
  assert.ok(istRueckzahlung(b));
  assert.equal(b.betrag_cent, -53500);
  assert.equal(b.herkunft, "rechnung");
  assert.deepEqual(bh.zuordnungen.filter((z) => z.lfdnr === b.lfdnr).map((z) => z.beleg), [s.storno.beleg_id]);
  const st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.guthaben, 0);
  assert.equal(st.bezahlt, 0);
  assert.equal(st.hinweise.length, 0);
  gleich(bh, { "2026-10": OKT, "2026-11": NULL, "2026-12": DEZ_MINUS }); // Soll: Oktober bleibt, Dezember mindert
  await assert.rejects(zurueck(bh, r, 100, "2026-12-21"), /nichts zurückzuzahlen/);
  // EÜR: Einnahme und Rückzahlung heben sich auf
  assert.equal(euerZeile(bh, "ust_pflichtig"), 0);
  assert.equal(euerZeile(bh, "ust_vereinnahmt"), 0);
  // Rückzahlung aufheben -> Guthaben wieder da, Dezember wieder 0
  const nr = bh.journal.length;
  await assert.rejects(buchungKorrigieren(bh, nr, { ...bh.journal[nr - 1], betrag_cent: 100 }, T), /nicht korrigieren/);
  const x = await buchungStornieren(bh, nr, T);
  assert.equal(rechnungStand(x, r, HEUTE).guthaben, 53500);
  gleich(x, { "2026-12": NULL });
});

await test("Rückzahlung bei Ist-Versteuerung und als Kleinunternehmer:in", async () => {
  let { bh, r } = mitRechnung(bhMit("regel", "ist"));
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  bh = storno(bh, r).bh;
  bh = await zurueck(bh, r, 53500, "2027-01-05");
  gleich(bh, { "2026-11": OKT, "2026-12": NULL, "2027-01": DEZ_MINUS });
  let ku = mitRechnung(bhMit("ku", "soll")); // 500,00 ohne Steuer
  ku.bh = await zahlen(ku.bh, ku.r, 50000, "2026-11-20");
  ku.bh = storno(ku.bh, ku.r).bh;
  assert.equal(umsatzJahr(ku.bh, 2026), 50000);
  ku.bh = await zurueck(ku.bh, ku.r, 20000, "2026-12-10"); // Teil-Rückzahlung
  assert.equal(umsatzJahr(ku.bh, 2026), 30000); // mindert den Umsatz für die Grenze
  assert.equal(rechnungStand(ku.bh, ku.r, HEUTE).guthaben, 30000);
  assert.equal(ku.bh.journal.at(-1).ust_schluessel, "ku");
});

await test("Zu viel gezahlt (niedriger korrigiert) und ohne Storno: Rückzahlung mindert an ihrem Tag", async () => {
  // Korrektur 400 statt 500 nach voller Zahlung: 107,00 zurück an die neue Rechnung
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  const b = korrigieren(bh, r, { positionen: pos(40000) });
  bh = await zurueck(b.bh, b.r, 10700, "2026-12-20");
  assert.equal(rechnungStand(bh, b.r, HEUTE).status, "bezahlt");
  assert.equal(bh.zuordnungen.at(-1).beleg, b.r.beleg_id); // Beleg = die gültige Rechnung
  gleich(bh, { "2026-10": OKT, "2026-12": { "86": -10000, "83": -700 } });
  // ohne Storno: Zahlung per Korrektur auf 600,00 erhöht -> 65,00 zu viel
  ({ bh, r } = mitRechnung(bhMit()));
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  bh = belegeMitnehmen(await buchungKorrigieren(bh, 1, { ...bh.journal[0], betrag_cent: 60000 }, T), 1, 3, T, "0.1.0");
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 6500);
  gleich(bh, { "2026-10": OKT, "2026-11": { "86": 6000, "83": 420 } }); // 60,75 netto zu viel am Tag der Zahlung
  bh = await zurueck(bh, r, 6500, "2026-12-20");
  assert.equal(rechnungStand(bh, r, HEUTE).status, "bezahlt");
  gleich(bh, { "2026-10": OKT, "2026-11": { "86": 6000, "83": 420 }, "2026-12": { "86": -6000, "83": -420 } }); // genau spiegelbildlich
});

await test("Rückzahlung ist keine Zahlung: nicht verbindbar, nicht als Zahlung buchbar, nur über eine Funktion", async () => {
  let { bh, r } = mitRechnung(bhMit());
  await assert.rejects(rueckzahlungAnhaengen(bh, { ...zahlungEntwurf(bh, r, HEUTE), kategorie: "honorar_ein" }, T), /negativ/);
  await assert.rejects(rueckzahlungAnhaengen(bh, { ...zahlungEntwurf(bh, r, HEUTE), kategorie: "honorar_ein", betrag_cent: -100, richtung: "ausgabe" }, T), /Einnahme/);
  // eine Rückzahlung zu einer anderen Rechnung wird hier nicht als Zahlung angeboten
  const zwei = mitRechnung(bh, 10000, { titel: "Zweite" });
  bh = await zahlen(zwei.bh, zwei.r, 10700, "2026-11-20");
  bh = storno(bh, zwei.r).bh;
  bh = await zurueck(bh, zwei.r, 10700, "2026-12-01");
  const nr = bh.journal.length;
  assert.deepEqual(verbindbareBuchungen(bh, r, HEUTE).map((x) => x.nr).includes(nr), false);
  assert.match(zahlungPasstNicht(bh, r, bh.journal[nr - 1], HEUTE), /Rückzahlung/);
  assert.throws(() => mitBuchungVerbinden(bh, r.id, nr, HEUTE, T, "0.1.0"), /gehört schon zu Rechnung|Rückzahlung/);
});

await test("Bank: abgehendes Geld wird als Rückzahlung vorgeschlagen und gebucht", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  bh = storno(bh, r, { korrektur: true }).bh; // Korrektur-Entwurf liegt, aber noch nicht fertig -> Guthaben 535
  const zeile = (id, betrag_cent, zweck) => ({ id, datei: "f1", konto: bh.konten[0].id, datum: "2026-12-10", valuta: "2026-12-10", betrag_cent, name: "Theater Beispiel", iban: "", zweck, art: "", fp: id, lfdnr: null, weg: null });
  bh = { ...bh, bankimporte: [zeile("z1", -20000, "Erstattung zu Rechnung 2026-001"), zeile("z2", -53500, "Erstattung"), zeile("z3", 53500, "Eingang"), zeile("z4", -99900, "2026-001")] };
  assert.deepEqual(rueckzahlungenFuerZeile(bh, bh.bankimporte[0], HEUTE).map((t) => [t.r.nummer, t.grund]), [["2026-001", "nummer"]]);
  assert.deepEqual(rueckzahlungenFuerZeile(bh, bh.bankimporte[1], HEUTE).map((t) => [t.r.nummer, t.grund]), [["2026-001", "betrag"]]);
  assert.deepEqual(rueckzahlungenFuerZeile(bh, bh.bankimporte[2], HEUTE), []); // Eingang
  assert.deepEqual(rueckzahlungenFuerZeile(bh, bh.bankimporte[3], HEUTE), []); // mehr als das Guthaben
  bh = await zeileAlsRueckzahlung(bh, "z1", r.id, SPAETER, T, "0.1.0");
  const b = bh.journal.at(-1);
  assert.equal(b.betrag_cent, -20000);
  assert.equal(b.herkunft, "bank");
  assert.equal(b.zahlungsdatum, "2026-12-10");
  assert.equal(zustand(bankKarten(bh), bh.bankimporte[0]).status, "gebucht");
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 33500);
  await assert.rejects(zeileAlsRueckzahlung(bh, "z3", r.id, SPAETER, T, "0.1.0"), /vom Konto abgeht/);
  await assert.rejects(zeileAlsRueckzahlung(bh, "z4", r.id, SPAETER, T, "0.1.0"), /höchstens 335,00 €/);
});

await test("Archiv hin und zurück mit Rückzahlung", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  bh = storno(bh, r).bh;
  bh = await zurueck(bh, r, 21400, "2026-12-20");
  const pdf = new TextEncoder().encode("%PDF Rechnung");
  const sha = await sha256Hex(pdf);
  bh.belege = bh.belege.map((x) => ({ ...x, groesse: pdf.length, sha256: sha }));
  bh.beleg_schluessel = "f".repeat(64);
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, d) => dateien.set(p, d), belegLesen: async () => pdf, pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const g = await archivPruefen({ lesen: async (p) => { if (!dateien.has(p)) throw new Error("fehlt " + p); return dateien.get(p); } });
  const neu = wiederherstellen(g, { jetzt: "2026-12-06T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/A" });
  for (const id of ["2026-10", "2026-11", "2026-12"]) assert.deepEqual(werte(neu, id), werte(bh, id), id);
  assert.equal(rechnungStand(neu, r, HEUTE).guthaben, 53500 - 21400);
  assert.deepEqual(journalSummen(neu.journal), journalSummen(bh.journal));
});

const summe86 = (bh) => ["2026-10", "2026-11", "2026-12", "2027-01"].reduce((s, id) => s + (werte(bh, id)["86"] ?? 0), 0);
const zahlenSpaeter = async (bh, r, cent, datum) => zahlungBuchen(bh, r.id, { ...zahlungEntwurf(bh, r, SPAETER), kategorie: "honorar_ein", betrag_cent: cent, zahlungsdatum: datum }, SPAETER, T, "0.1.0");
const GEMELDET = ["2026-10", "2026-11", "2026-12"];

await test("Erst Rückzahlung, dann neue Rechnung: zählt im Monat der neuen Rechnung (§ 17 Abs. 1 Satz 8), Gemeldetes bleibt", async () => {
  // [netto neu, Rückzahlung, Kz 86 im Januar (ganze Euro), danach offen]
  for (const [netto, rueck, jan, offen] of [[50000, 53500, 50000, 53500], [40000, 53500, 40000, 42800], [50000, 20000, 18600, 20000]]) {
    let { bh, r } = mitRechnung(bhMit());
    bh = await zahlen(bh, r, 53500, "2026-11-20");
    bh = storno(bh, r).bh;
    bh = await zurueck(bh, r, rueck, "2026-12-05");
    bh = abschliessen(bh, zr("2026-10"), { heute: HEUTE, jetzt: T, appVersion: "0.1.0" });
    const vorher = GEMELDET.map((id) => werte(bh, id));
    const e = entwurfAnlegen(bh, { ...alsVorlage(r, "2027-01-10"), leistung: r.leistung, ersetzt: r.nummer, positionen: pos(netto) }, T);
    const hinweise = rechnungPruefen(e.bh, e.rechnung, SPAETER).warnungen ?? [];
    assert.equal(hinweise.some((w) => /schon gemeldet/.test(w)), false, `${netto}/${rueck}: ${hinweise}`);
    const v = fertigVorbereiten(e.bh, e.rechnung.id, SPAETER);
    const x = fertigEintragen(e.bh, e.rechnung.id, v, beleg(e.rechnung.id), T, "0.1.0");
    assert.deepEqual(GEMELDET.map((id) => werte(x.bh, id)), vorher, `${netto}/${rueck}: Okt–Dez bleiben`);
    assert.equal(werte(x.bh, "2027-01")["86"], jan);
    assert.ok(Math.abs(summe86(x.bh) - netto) <= 100, "Summe = neue Rechnung (bis auf ganze Euro je Monat)");
    assert.equal(rechnungStand(x.bh, x.rechnung, SPAETER).offen, offen);
    const nachher = await zahlenSpaeter(x.bh, x.rechnung, offen, "2027-01-20");
    assert.deepEqual([...GEMELDET, "2027-01"].map((id) => werte(nachher, id)), [...vorher, werte(x.bh, "2027-01")], "Zahlung ändert nichts");
    assert.equal(rechnungStand(nachher, x.rechnung, SPAETER).status, "bezahlt");
  }
  // Korrigieren: Rückzahlung, während die neue Rechnung noch Entwurf ist (alles am 05.12.)
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  const s = storno(bh, r, { korrektur: true });
  bh = await zurueck(s.bh, r, 20000, "2026-12-05");
  const vorher = ["2026-10", "2026-11"].map((id) => werte(bh, id));
  const b = fertig(bh, s.entwurf.id);
  assert.deepEqual(["2026-10", "2026-11"].map((id) => werte(b.bh, id)), vorher);
  assert.equal(summe86(b.bh), 50000);
  assert.equal(rechnungStand(b.bh, b.r, SPAETER).offen, 20000);
});

await test("Rückzahlung aufheben: Guthaben und Zahlen wie vorher, die Gegenbuchung ist keine Zahlung", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 53500, "2026-11-20");
  bh = storno(bh, r).bh;
  const vorher = GEMELDET.map((id) => werte(bh, id));
  bh = await zurueck(bh, r, 53500, "2026-12-05");
  const nr = bh.journal.length;
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 0);
  assert.notDeepEqual(werte(bh, "2026-12"), vorher[2]);
  bh = await buchungStornieren(bh, nr, T);
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 53500);
  assert.deepEqual(GEMELDET.map((id) => werte(bh, id)), vorher);
  assert.equal(rechnungStand(bh, r, HEUTE).zahlungen.some((z) => z.nr >= nr), false);
  assert.equal(verbindbareBuchungen(bh, r, HEUTE).some((x) => x.nr >= nr), false);
  bh = await zurueck(bh, r, 53500, "2026-12-05"); // neu buchen geht
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 0);
});

await test("Rückzahlung höchstens so viel, wie an dem Tag schon gezahlt war", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlen(bh, r, 20000, "2026-11-20");
  bh = await zahlen(bh, r, 33500, "2026-12-01");
  bh = storno(bh, r).bh;
  await assert.rejects(zurueck(bh, r, 53500, "2026-11-25"), /erst 200,00 € zu viel/);
  await assert.rejects(zurueck(bh, r, 100, "2026-11-15"), /noch gar nicht eingegangen/);
  bh = await zurueck(bh, r, 33500, "2026-12-02"); // erst die spätere …
  bh = await zurueck(bh, r, 20000, "2026-11-25"); // … dann die frühere: geht, die 200 € waren da
  assert.equal(rechnungStand(bh, r, HEUTE).guthaben, 0);
  assert.ok(Math.abs(summe86(bh)) <= 100, "bis auf ganze Euro je Monat (186,92 + 313,08)");
});

console.log(`\nStorno und Korrektur von Rechnungen: alle ${n} Tests bestanden.`);
