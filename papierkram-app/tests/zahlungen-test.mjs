// Prüft Zahlungen zu Rechnungen (src/lib/zahlungen.js): bezahlt buchen,
// Raten, Storno/Korrektur, falsche Umsatzsteuer, Kontoauszug-Vorschlag,
// verbinden, „Rest erledigt“, überfällig. Aufruf: npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, korrigieren } from "../src/lib/journal.js";
import { belegeMitnehmen, loesen, sha256Hex } from "../src/lib/belege.js";
import { archivErstellen } from "../src/lib/archiv.js";
import { archivPruefen, wiederherstellen, neuerSchluessel } from "../src/lib/einlesen.js";
import { zustand, karten as bankKarten } from "../src/lib/bank.js";
import { entwurfAnlegen, fertigVorbereiten, fertigEintragen } from "../src/lib/rechnungen.js";
import {
  rechnungStand, zahlungEntwurf, zahlungBuchen, zahlungPasstNicht, zeileAlsZahlung, verbindbareBuchungen,
  mitBuchungVerbinden, rechnungenFuerZeile, nummerImText, restErledigtSetzen, wiederOffen, ueberfaellige, rechnungZuBuchung,
  ustWechselHinweis,
} from "../src/lib/zahlungen.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-28T10:00:00.000Z";
const HEUTE = "2026-11-28";
const ICH = { name: "Mira Muster", strasse: "Atelierweg 5", plz: "10115", ort: "Berlin", steuernummer: "12/345/67890", iban: "DE02120300000000202051" };
const THEATER = { name: "Theater Beispiel gGmbH", zusatz: "", strasse: "Bühnenweg 2", plz: "54321", ort: "Beispielstadt", art: "unternehmen" };

function bhMit(art = "regel") {
  const bh = neueBuchhaltung({ name: "Atelier Muster" }, T, "0.1.0");
  return normalisieren({ ...bh, ust: { ...bh.ust, art }, stammdaten: { ...bh.stammdaten, ...ICH } });
}
/** Fertige Rechnung über netto (7 %, bzw. ku), Datum 2026-11-10, Ziel 14 Tage. */
function mitRechnung(bh, netto = 50000, d = {}) {
  const e = entwurfAnlegen(bh, {
    titel: "Lesung", datum: "2026-11-10", leistung: { von: "2026-11-09" }, empfaenger: THEATER,
    ust_schluessel: bh.ust.art === "regel" ? "7" : "ku", positionen: [{ text: "Lesung", menge_milli: 1000, einheit: "", einzel_cent: netto }], ...d,
  }, T);
  const v = fertigVorbereiten(e.bh, e.rechnung.id, HEUTE);
  const id = `b-${e.rechnung.id}`;
  const x = fertigEintragen(e.bh, e.rechnung.id, v, { id, name: "R.pdf", art: "pdf", typ: "application/pdf", groesse: 1, sha256: "ab".repeat(32) }, T, "0.1.0");
  return { bh: x.bh, r: x.rechnung };
}
const mitKat = (e) => ({ ...e, kategorie: "honorar_ein" });

await test("Zahlung buchen: offener Betrag vorgeschlagen, Rechnungs-PDF wird Beleg, Status bezahlt", async () => {
  let { bh, r } = mitRechnung(bhMit()); // 500,00 + 7 % = 535,00
  let st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "offen");
  assert.equal(st.offen, 53500);
  assert.equal(st.faellig_am, "2026-11-24");
  assert.equal(st.ueberfaellig, 4);
  const e = zahlungEntwurf(bh, r, HEUTE);
  assert.equal(e.betrag_cent, 53500);
  assert.equal(e.belegdatum, "2026-11-10");
  assert.equal(e.ust_schluessel, "7");
  assert.equal(e.text, "Rechnung 2026-001 – Theater Beispiel gGmbH");
  assert.equal(e.kategorie, ""); // noch keine frühere Zahlung -> selbst wählen
  bh = await zahlungBuchen(bh, r.id, mitKat(e), HEUTE, T, "0.1.0");
  assert.equal(bh.journal[0].herkunft, "rechnung");
  assert.equal(rechnungZuBuchung(bh, 1)?.nummer, "2026-001");
  st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "bezahlt");
  assert.equal(st.offen, 0);
  assert.equal(st.ueberfaellig, 0);
  // Nächste Rechnung: Kategorie wird von der letzten Zahlung vorgeschlagen
  const zwei = mitRechnung(bh, 10000);
  assert.equal(zahlungEntwurf(zwei.bh, zwei.r, HEUTE).kategorie, "honorar_ein");
  // Doppelt bezahlen geht nicht
  await assert.rejects(zahlungBuchen(bh, r.id, mitKat(e), HEUTE, T, "0.1.0"), /schon bezahlt/);
});

await test("Raten: zwei Teilzahlungen, Rest offen; mehr als offen wird abgelehnt", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE));
  bh = await zahlungBuchen(bh, r.id, { ...e, betrag_cent: 20000 }, HEUTE, T, "0.1.0");
  let st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "teilweise");
  assert.equal(st.offen, 33500);
  assert.equal(zahlungEntwurf(bh, r, HEUTE).betrag_cent, 33500);
  await assert.rejects(zahlungBuchen(bh, r.id, { ...e, betrag_cent: 40000 }, HEUTE, T, "0.1.0"), /nur noch 335,00 €/);
  bh = await zahlungBuchen(bh, r.id, { ...e, betrag_cent: 33500 }, HEUTE, T, "0.1.0");
  st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "bezahlt");
  assert.deepEqual(st.zahlungen.map((z) => z.cent), [20000, 33500]);
});

await test("Storno macht die Rechnung wieder offen; Korrektur nimmt die Verbindung mit", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE));
  bh = await zahlungBuchen(bh, r.id, e, HEUTE, T, "0.1.0");
  const storniert = await stornieren(bh, 1, T);
  assert.equal(rechnungStand(storniert, r, HEUTE).status, "offen");
  // Korrektur mit kleinerem Betrag (z. B. vertippt): Zahlung zählt mit neuem Betrag
  let k = await korrigieren(bh, 1, { ...e, betrag_cent: 50000 }, T);
  k = belegeMitnehmen(k, 1, k.journal.length, T, "0.1.0");
  let st = rechnungStand(k, r, HEUTE);
  assert.equal(st.status, "teilweise");
  assert.equal(st.offen, 3500);
  assert.deepEqual(st.zahlungen.map((z) => z.nr), [3]);
  // Korrektur mit zu hohem Betrag -> „zu viel bezahlt“ mit Hinweis
  k = await korrigieren(bh, 1, { ...e, betrag_cent: 60000 }, T);
  k = belegeMitnehmen(k, 1, k.journal.length, T, "0.1.0");
  st = rechnungStand(k, r, HEUTE);
  assert.equal(st.status, "zu_viel");
  assert.match(st.hinweise.join(" "), /65,00 € mehr/);
  // Korrektur auf andere Umsatzsteuer -> Hinweis, zählt aber (Einnahme)
  k = await korrigieren(bh, 1, { ...e, ust_schluessel: "19" }, T);
  k = belegeMitnehmen(k, 1, k.journal.length, T, "0.1.0");
  assert.match(rechnungStand(k, r, HEUTE).hinweise.join(" "), /andere Umsatzsteuer/);
  // Beleg von der Buchung lösen -> Rechnung wieder offen
  const gel = loesen(bh, r.beleg_id, 1, T, "0.1.0");
  assert.equal(rechnungStand(gel, r, HEUTE).status, "offen");
});

await test("Falsche Umsatzsteuer oder Ausgabe wird abgelehnt", async () => {
  const { bh, r } = mitRechnung(bhMit());
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE));
  assert.match(zahlungPasstNicht(bh, r, { ...e, ust_schluessel: "19" }, HEUTE), /„7 %“ – die Zahlung braucht dieselbe Umsatzsteuer/);
  assert.match(zahlungPasstNicht(bh, r, { ...e, richtung: "ausgabe" }, HEUTE), /Einnahme/);
  await assert.rejects(zahlungBuchen(bh, r.id, { ...e, ust_schluessel: "19" }, HEUTE, T, "0.1.0"), /dieselbe Umsatzsteuer/);
  // Kleinunternehmer:in: Rechnung und Zahlung „ku“
  const ku = mitRechnung(bhMit("ku"));
  assert.equal(ku.r.ust_schluessel, "ku");
  const eku = mitKat(zahlungEntwurf(ku.bh, ku.r, HEUTE));
  const x = await zahlungBuchen(ku.bh, ku.r.id, eku, HEUTE, T, "0.1.0");
  assert.equal(rechnungStand(x, ku.r, HEUTE).status, "bezahlt");
  // Entwurf kann nicht bezahlt werden
  const ent = entwurfAnlegen(bh, { titel: "x" }, T);
  await assert.rejects(zahlungBuchen(ent.bh, ent.rechnung.id, e, HEUTE, T, "0.1.0"), /erst fertigstellen/);
});

await test("Kontoauszug: Rechnung per Nummer im Verwendungszweck oder genauem Betrag; Zeile als Zahlung buchen", async () => {
  assert.ok(nummerImText("2026-001", "RE 2026-001 Lesung"));
  assert.ok(nummerImText("2026-001", "Rechnung 2026001"));
  assert.ok(nummerImText("2026-001", "Rg. 2026/001"));
  assert.ok(!nummerImText("2026-001", "2026-0012"));
  assert.ok(!nummerImText("2026-001", "12026-001"));
  let { bh, r } = mitRechnung(bhMit());
  const zwei = mitRechnung(bh, 10000); bh = zwei.bh; // 2026-002 über 107,00
  const zeile = (id, betrag_cent, zweck) => ({ id, datei: "f1", konto: "bank", datum: "2026-11-20", valuta: "2026-11-20", betrag_cent, name: "Theater Beispiel", iban: "", zweck, art: "", fp: id, lfdnr: null, weg: null });
  bh = { ...bh, bankimporte: [zeile("z1", 20000, "Rechnung 2026-001 Anzahlung"), zeile("z2", 10700, "Honorar"), zeile("z3", -10700, "Rückbuchung"), zeile("z4", 99999, "2026-002")] };
  assert.deepEqual(rechnungenFuerZeile(bh, bh.bankimporte[0], HEUTE).map((t) => [t.r.nummer, t.grund]), [["2026-001", "nummer"]]);
  assert.deepEqual(rechnungenFuerZeile(bh, bh.bankimporte[1], HEUTE).map((t) => [t.r.nummer, t.grund]), [["2026-002", "betrag"]]);
  assert.deepEqual(rechnungenFuerZeile(bh, bh.bankimporte[2], HEUTE), []); // Abgang
  assert.deepEqual(rechnungenFuerZeile(bh, bh.bankimporte[3], HEUTE), []); // mehr als offen
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE, bh.bankimporte[0]));
  assert.equal(e.betrag_cent, 20000);
  assert.equal(e.zahlungsdatum, "2026-11-20");
  bh = await zeileAlsZahlung(bh, "z1", r.id, e, HEUTE, T, "0.1.0");
  assert.equal(bh.journal[0].herkunft, "bank");
  assert.equal(zustand(bankKarten(bh), bh.bankimporte[0]).status, "gebucht");
  assert.equal(rechnungStand(bh, r, HEUTE).offen, 33500);
  // Zeile mit falschem Betrag zur Zeile wird von bank.js abgelehnt
  await assert.rejects(zeileAlsZahlung(bh, "z2", zwei.r.id, mitKat({ ...zahlungEntwurf(bh, zwei.r, HEUTE, bh.bankimporte[1]), betrag_cent: 5000 }), HEUTE, T, "0.1.0"), /genau 107,00 €/);
});

await test("Vorhandene Buchung verbinden: nur passende, nie zwei Rechnungen an einer Buchung", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const zwei = mitRechnung(bh, 50000); bh = zwei.bh;
  const ein = (betrag_cent, ust_schluessel = "7", zahlungsdatum = "2026-11-20") => ({ richtung: "einnahme", betrag_cent, zahlungsdatum, text: "Eingang", kategorie: "honorar_ein", ust_schluessel, konto: "bank" });
  bh = await buchen(bh, ein(53500), T);            // 1: passt genau
  bh = await buchen(bh, ein(53500, "19"), T);      // 2: andere Steuer
  bh = await buchen(bh, ein(60000), T);            // 3: zu viel
  bh = await buchen(bh, ein(10000, "7", "2026-08-01"), T); // 4: zu früh
  bh = await buchen(bh, ein(10000), T);            // 5: Teil
  assert.deepEqual(verbindbareBuchungen(bh, r, HEUTE).map((x) => [x.nr, x.genau]), [[1, true], [5, false]]);
  bh = mitBuchungVerbinden(bh, r.id, 1, HEUTE, T, "0.1.0");
  assert.equal(rechnungStand(bh, r, HEUTE).status, "bezahlt");
  assert.throws(() => mitBuchungVerbinden(bh, zwei.r.id, 1, HEUTE, T, "0.1.0"), /gehört schon zu Rechnung 2026-001/);
  assert.throws(() => mitBuchungVerbinden(bh, zwei.r.id, 2, HEUTE, T, "0.1.0"), /dieselbe Umsatzsteuer/);
  assert.deepEqual(verbindbareBuchungen(bh, zwei.r, HEUTE).map((x) => x.nr), [5]);
});

await test("Rest erledigt (mit Protokoll), wieder offen; überfällig nach Zahlungsziel", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE));
  bh = await zahlungBuchen(bh, r.id, { ...e, betrag_cent: 52430 }, HEUTE, T, "0.1.0"); // 2 % Skonto
  assert.deepEqual(ueberfaellige(bh, HEUTE).map((x) => x.r.nummer), ["2026-001"]);
  assert.deepEqual(ueberfaellige(bh, "2026-11-24"), []); // am Fälligkeitstag noch nicht
  assert.throws(() => restErledigtSetzen(bh, r.id, "", "", HEUTE, T, "0.1.0"), /warum/);
  bh = restErledigtSetzen(bh, r.id, "skonto", "2 %", HEUTE, T, "0.1.0");
  let st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "erledigt");
  assert.equal(st.offen, 0);
  assert.equal(st.rest.cent, 1070);
  assert.deepEqual(ueberfaellige(bh, HEUTE), []);
  assert.equal(bh.protokoll.at(-1).neu, "2026-001: 10,70 € am 28.11.2026 – Skonto oder Rabatt abgezogen (2 %)");
  assert.match(zahlungPasstNicht(bh, r, { ...e, betrag_cent: 1070 }, HEUTE), /Wieder offen/);
  bh = wiederOffen(bh, r.id, T, "0.1.0");
  st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "teilweise");
  assert.equal(st.offen, 1070);
  assert.equal(bh.protokoll.at(-1).was, "rechnung_wieder_offen");
  assert.throws(() => wiederOffen(bh, r.id, T, "0.1.0"), /nicht als erledigt/);
  // Nichts offen -> kein „Rest erledigt“
  bh = await zahlungBuchen(bh, r.id, { ...e, betrag_cent: 1070 }, HEUTE, T, "0.1.0");
  assert.throws(() => restErledigtSetzen(bh, r.id, "skonto", "", HEUTE, T, "0.1.0"), /nichts mehr offen/);
});

await test("Wechsel Kleinunternehmer:in -> Regel: alte Rechnung bleibt bezahlbar (mit Hinweis)", async () => {
  let { bh, r } = mitRechnung(bhMit("ku"));
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel" } });
  assert.match(ustWechselHinweis(bh, r), /Steuerberatung/);
  const e = { ...mitKat(zahlungEntwurf(bh, r, HEUTE)), ust_schluessel: "0" }; // „ku“ gibt es jetzt nicht mehr
  assert.equal(zahlungPasstNicht(bh, r, e, HEUTE), "");
  bh = await zahlungBuchen(bh, r.id, e, HEUTE, T, "0.1.0");
  const st = rechnungStand(bh, r, HEUTE);
  assert.equal(st.status, "bezahlt");
  assert.deepEqual(st.hinweise, []);
  assert.equal(ustWechselHinweis(bhMit("ku"), r), "");
});

await test("Kontoauszug: schon von Hand gebuchte Rate wird nicht noch einmal als Rechnung vorgeschlagen", async () => {
  let { bh, r } = mitRechnung(bhMit());
  bh = await zahlungBuchen(bh, r.id, { ...mitKat(zahlungEntwurf(bh, r, HEUTE)), betrag_cent: 20000, zahlungsdatum: "2026-11-20" }, HEUTE, T, "0.1.0");
  const z = { id: "z1", konto: "bank", datum: "2026-11-20", betrag_cent: 20000, name: "Theater", zweck: "RE 2026-001 Rate 1", lfdnr: null, weg: null };
  assert.deepEqual(rechnungenFuerZeile(bh, z, HEUTE).map((t) => t.r.nummer), ["2026-001"]); // ohne Wissen um „schon gebucht“
  assert.deepEqual(rechnungenFuerZeile(bh, z, HEUTE, undefined, [1]), []); // Nr. 1 ist schon die Rate
});

await test("Archiv hin und zurück: Raten und „Rest erledigt“ bleiben gleich", async () => {
  let { bh, r } = mitRechnung(bhMit());
  const pdf = new TextEncoder().encode("%PDF Rechnung 2026-001");
  bh.belege = await Promise.all(bh.belege.map(async (b) => (b.id === r.beleg_id ? { ...b, groesse: pdf.length, sha256: await sha256Hex(pdf) } : b)));
  const e = mitKat(zahlungEntwurf(bh, r, HEUTE));
  bh = await zahlungBuchen(bh, r.id, { ...e, betrag_cent: 20000 }, HEUTE, T, "0.1.0");
  bh = await zahlungBuchen(bh, r.id, { ...e, betrag_cent: 30000 }, HEUTE, T, "0.1.0");
  bh = restErledigtSetzen(bh, r.id, "skonto", "", HEUTE, T, "0.1.0");
  bh.beleg_schluessel = "f".repeat(64);
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, b) => dateien.set(p, b), belegLesen: async () => pdf, pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const belegeCsv = new TextDecoder().decode([...dateien].find(([p]) => p.endsWith("belege.csv"))[1]);
  assert.match(belegeCsv, /;"1 2";/); // ein Beleg, zwei Buchungen
  const g = await archivPruefen({ lesen: async (p) => { if (!dateien.has(p)) throw new Error("fehlt " + p); return dateien.get(p); } });
  const neu = wiederherstellen(g, { jetzt: "2026-12-01T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/A" });
  const vorher = rechnungStand(bh, r, HEUTE);
  const nachher = rechnungStand(neu, neu.rechnungen[0], HEUTE);
  assert.equal(nachher.status, "erledigt");
  assert.deepEqual(nachher, vorher);
});

console.log(`zahlungen-test: ${n} Tests bestanden`);
