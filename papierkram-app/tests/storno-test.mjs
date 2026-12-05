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

console.log(`\nStorno und Korrektur von Rechnungen: alle ${n} Tests bestanden.`);
