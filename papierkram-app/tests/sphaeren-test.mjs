// Prüft die Bereiche (Sphären) eines gemeinnützigen Vereins (P10a,
// src/lib/sphaeren.js, journal.js, zahlungen.js).
// Aufruf: npm test. Alle Daten erfunden, Zahlen von Hand nachgerechnet.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, korrigieren, kettePruefen } from "../src/lib/journal.js";
import { mitSphaeren, sphaereVorschlag, sphaerenJahr, vereinGrenzen, SPHAEREN } from "../src/lib/sphaeren.js";
import { entwurfAnlegen, fertigVorbereiten, fertigEintragen, stornoVorbereiten, stornoEintragen } from "../src/lib/rechnungen.js";
import { zahlungEntwurf, zahlungBuchen, rueckzahlungEntwurf, rueckzahlungBuchen, rueckzahlungBereich } from "../src/lib/zahlungen.js";
import { umsatzJahr } from "../src/lib/ku.js";
import { entwurfAus } from "../src/lib/bank.js";
import { KATEGORIEN } from "../src/lib/kategorien.js";
import { archivErstellen, tabellen, csvText, liesmich } from "../src/lib/archiv.js";
import { archivPruefen, wiederherstellen, neuerSchluessel } from "../src/lib/einlesen.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-12-05T10:00:00.000Z";
const HEUTE = "2026-12-05";
const VEREIN = { name: "Kulturverein Beispiel e. V.", strasse: "Probenweg 3", plz: "10115", ort: "Berlin", steuernummer: "12/345/67890", iban: "DE02120300000000202051" };
const GAST = { name: "Erika Beispiel", zusatz: "", strasse: "Hofweg 1", plz: "54321", ort: "Beispielstadt", art: "privat" };

function verein(gemeinnuetzig = true) {
  const bh = neueBuchhaltung({ name: "Kulturverein", rechtsform: "verein" }, T, "0.1.0");
  return normalisieren({ ...bh, gemeinnuetzig, stammdaten: { ...bh.stammdaten, ...VEREIN } });
}
const e = (d) => ({ richtung: "einnahme", betrag_cent: 10000, zahlungsdatum: "2026-03-01", text: "Test", kategorie: "eintritt", ust_schluessel: "ku", konto: "bank", ...d });

await test("Bereiche nur bei gemeinnützigen Vereinen", () => {
  assert.equal(mitSphaeren(verein(true)), true);
  assert.equal(mitSphaeren(verein(false)), false);
  assert.equal(mitSphaeren(neueBuchhaltung({ name: "Ich" }, T, "0.1.0")), false);
  // normalisieren setzt gemeinnuetzig bei Nicht-Vereinen zurück
  assert.equal(mitSphaeren(normalisieren({ ...neueBuchhaltung({ name: "Ich" }, T, "0.1.0"), gemeinnuetzig: true })), false);
});

await test("Jeder Vorschlag ist ein gültiger Bereich und gehört zu einer Kategorie", () => {
  for (const k of KATEGORIEN) {
    const v = sphaereVorschlag(k.id);
    if (v) assert.ok(SPHAEREN[v], k.id);
  }
  assert.equal(sphaereVorschlag("getraenke"), "wgb");
  assert.equal(sphaereVorschlag("mitgliedsbeitrag"), "ideell");
  assert.equal(sphaereVorschlag("honorar_aus"), ""); // Ausgaben: bitte selbst wählen
});

await test("Gemeinnütziger Verein: ohne Bereich wird nicht gebucht, mit Bereich gespeichert", async () => {
  const bh = verein();
  await assert.rejects(buchen(bh, e({}), T), (x) => x.felder?.sphaere === "Bitte wähle den Bereich.");
  await assert.rejects(buchen(bh, e({ sphaere: "quatsch" }), T), (x) => Boolean(x.felder?.sphaere));
  const x = await buchen(bh, e({ sphaere: "zweck" }), T);
  assert.equal(x.journal[0].sphaere, "zweck");
  assert.equal((await kettePruefen(x.journal)).ok, true);
});

await test("Andere Buchhaltungen: kein Feld sphaere, auch wenn der Entwurf eins hat", async () => {
  for (const bh of [verein(false), neueBuchhaltung({ name: "Ich" }, T, "0.1.0")]) {
    const x = await buchen(bh, e({ kategorie: "honorar_ein", sphaere: "wgb" }), T);
    assert.equal("sphaere" in x.journal[0], false);
  }
});

await test("Umbuchung braucht keinen Bereich und speichert keinen", async () => {
  const x = await buchen(verein(), { richtung: "umbuchung", betrag_cent: 5000, zahlungsdatum: "2026-03-02", text: "Bargeld", konto: "bank", gegenkonto: "kasse", sphaere: "wgb" }, T);
  assert.equal("sphaere" in x.journal[0], false);
});

await test("Auswertung je Bereich; Storno hebt sich auf, Korrektur verschiebt", async () => {
  let bh = verein();
  bh = await buchen(bh, e({ sphaere: "ideell", kategorie: "mitgliedsbeitrag", betrag_cent: 120000 }), T);
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "getraenke", betrag_cent: 30000 }), T);
  bh = await buchen(bh, e({ richtung: "ausgabe", sphaere: "zweck", kategorie: "honorar_aus", betrag_cent: 40000 }), T);
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "getraenke", betrag_cent: 999 }), T);
  bh = await stornieren(bh, 4, T);
  // Nr. 2 war eigentlich Eintritt (Zweckbetrieb)
  bh = await korrigieren(bh, 2, e({ sphaere: "zweck", kategorie: "eintritt", betrag_cent: 30000 }), T);
  bh = await buchen(bh, e({ sphaere: "ideell", kategorie: "spende", betrag_cent: 5000, zahlungsdatum: "2025-12-31" }), T); // anderes Jahr
  const s = sphaerenJahr(bh, 2026);
  assert.deepEqual(s.je.ideell, { ein: 120000, aus: 0, anzahl: 1 });
  assert.deepEqual(s.je.wgb, { ein: 0, aus: 0, anzahl: 0 });
  assert.deepEqual(s.je.zweck, { ein: 30000, aus: 40000, anzahl: 2 });
  assert.deepEqual(s.ohne, { ein: 0, aus: 0, anzahl: 0 });
  assert.equal(s.einnahmen_cent, 150000);
  assert.equal(s.wgb_einnahmen_cent, 0);
});

await test("50.000-€-Grenze: nur leistungsbezogene Einnahmen des wirtschaftlichen Geschäftsbetriebs", async () => {
  let bh = verein();
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "getraenke", betrag_cent: 3_000_000 }), T);
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "sponsoring", betrag_cent: 1_500_000 }), T);
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "anlage_verkauf", betrag_cent: 2_500_000 }), T); // AEAO zu § 64 Abs. 3: zählt nicht
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "zuschuss", betrag_cent: 1_000_000 }), T); // Betriebskostenzuschuss: zählt nicht
  bh = await buchen(bh, e({ sphaere: "zweck", kategorie: "eintritt", betrag_cent: 4_000_000 }), T); // Zweckbetrieb: zählt nicht
  const s = sphaerenJahr(bh, 2026);
  assert.equal(s.wgb_einnahmen_cent, 4_500_000);
  assert.equal(s.einnahmen_cent, 12_000_000); // § 55: alle Einnahmen
  assert.deepEqual(s.grenzen, { wgb_cent: 5_000_000, mittel_cent: 10_000_000 });
});

await test("Grenzen nur für geprüfte Jahre", () => {
  assert.equal(vereinGrenzen(2025), null); // 2025 galten noch 45.000 € – nicht hinterlegt
  assert.ok(vereinGrenzen(2026));
  assert.equal(vereinGrenzen(2027), null); // erst nach Prüfung freigeben
});

await test("Zinsen zählen nicht zum Kleinunternehmer-Umsatz", async () => {
  const bh = await buchen(verein(), e({ sphaere: "vermoegen", kategorie: "zinsen", betrag_cent: 1234 }), T);
  assert.equal(umsatzJahr(bh, 2026), 0);
});

// ---- Rechnungen: Zahlung und Rückzahlung behalten den Bereich ----
const beleg = (id) => ({ id: `b-${id}`, name: "R.pdf", art: "pdf", typ: "application/pdf", groesse: 1, sha256: "ab".repeat(32) });
function rechnung(bh, netto = 50000) {
  const x = entwurfAnlegen(bh, {
    titel: "Workshop", datum: "2026-11-10", leistung: { von: "2026-10" }, empfaenger: GAST,
    ust_schluessel: "ku", positionen: [{ text: "Workshop", menge_milli: 1000, einheit: "", einzel_cent: netto }],
  }, T);
  const v = fertigVorbereiten(x.bh, x.rechnung.id, HEUTE);
  const f = fertigEintragen(x.bh, x.rechnung.id, v, beleg(x.rechnung.id), T, "0.1.0");
  return { bh: f.bh, r: f.rechnung };
}
function stornoRechnung(bh, r) {
  const v = stornoVorbereiten(bh, r.id, HEUTE, {});
  return stornoEintragen(bh, r.id, v, beleg(`s-${r.id}`), T, "0.1.0", HEUTE).bh;
}

await test("Zweite Teilzahlung übernimmt den Bereich der ersten", async () => {
  let { bh, r } = rechnung(verein());
  const e1 = zahlungEntwurf(bh, r, HEUTE);
  assert.equal("sphaere" in e1, false); // noch keine Zahlung: das Formular schlägt vor
  bh = await zahlungBuchen(bh, r.id, { ...e1, kategorie: "honorar_ein", sphaere: "zweck", betrag_cent: 20000, zahlungsdatum: "2026-11-20" }, HEUTE, T, "0.1.0");
  assert.equal(zahlungEntwurf(bh, r, HEUTE).sphaere, "zweck");
});

await test("Rückzahlung mindert den Bereich der Zahlung", async () => {
  let { bh, r } = rechnung(verein());
  bh = await zahlungBuchen(bh, r.id, { ...zahlungEntwurf(bh, r, HEUTE), kategorie: "honorar_ein", sphaere: "wgb", zahlungsdatum: "2026-11-20" }, HEUTE, T, "0.1.0");
  bh = stornoRechnung(bh, r);
  const ent = rueckzahlungEntwurf(bh, r, HEUTE);
  assert.equal(ent.sphaere, "wgb");
  bh = await rueckzahlungBuchen(bh, r.id, ent, HEUTE, T, "0.1.0");
  assert.equal(bh.journal.at(-1).sphaere, "wgb");
  const s = sphaerenJahr(bh, 2026);
  assert.equal(s.je.wgb.ein, 0);
  assert.equal(s.wgb_einnahmen_cent, 0);
});

await test("Rückzahlung zu einer Zahlung ohne Bereich (vor P10a gebucht)", async () => {
  // Zahlung gebucht, als der Verein noch nicht als gemeinnützig eingetragen war
  let { bh, r } = rechnung(verein(false));
  bh = await zahlungBuchen(bh, r.id, { ...zahlungEntwurf(bh, r, HEUTE), kategorie: "honorar_ein", zahlungsdatum: "2026-11-20" }, HEUTE, T, "0.1.0");
  assert.equal("sphaere" in bh.journal[0], false);
  bh = stornoRechnung(normalisieren({ ...bh, gemeinnuetzig: true }), r);
  assert.equal(rueckzahlungBereich(bh, r, HEUTE), ""); // „Honorare“ entscheidet den Bereich nicht
  const ent = rueckzahlungEntwurf(bh, r, HEUTE);
  await assert.rejects(rueckzahlungBuchen(bh, r.id, ent, HEUTE, T, "0.1.0"), /Bereich/);
  bh = await rueckzahlungBuchen(bh, r.id, { ...ent, sphaere: "zweck" }, HEUTE, T, "0.1.0");
  assert.equal(bh.journal.at(-1).sphaere, "zweck");
  const s = sphaerenJahr(bh, 2026);
  assert.equal(s.ohne.ein, 50000);
  assert.equal(s.je.zweck.ein, -50000);
});

await test("Archiv: Spalte Bereich, Hinweis im LIESMICH, Einlesen behält den Bereich", async () => {
  let bh = verein();
  bh = await buchen(bh, e({ sphaere: "wgb", kategorie: "getraenke", betrag_cent: 2500 }), T);
  bh = await buchen(bh, { richtung: "umbuchung", betrag_cent: 500, zahlungsdatum: "2026-03-02", text: "Wechselgeld", konto: "bank", gegenkonto: "kasse" }, T);
  const t = tabellen(bh).find((x) => x.datei === "buchungen.csv");
  const i = t.spalten.findIndex((x) => x.name === "Bereich");
  assert.equal(t.spalten[i - 1].name, "Kategorie");
  assert.equal(t.zeilen[0][i], "Wirtschaftlicher Geschäftsbetrieb");
  assert.equal(t.zeilen[1][i], "");
  assert.ok(csvText(t).includes('"Wirtschaftlicher Geschäftsbetrieb"'));
  assert.ok(liesmich(bh, { jetzt: T, appVersion: "0.1.0", anzahlBelege: 0, ordner: "A" }).includes("Spalte „Bereich“"));
  assert.ok(!liesmich(verein(false), { jetzt: T, appVersion: "0.1.0", anzahlBelege: 0, ordner: "A" }).includes("Spalte „Bereich“"));
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, d) => dateien.set(p, d), belegLesen: async () => new Uint8Array(), pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const g = await archivPruefen({ lesen: async (p) => { if (!dateien.has(p)) throw new Error("fehlt " + p); return dateien.get(p); } });
  const zurueck = wiederherstellen(g, { jetzt: "2026-12-06T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/A" });
  assert.equal(zurueck.journal[0].sphaere, "wgb");
  assert.equal((await kettePruefen(zurueck.journal)).ok, true);
  assert.deepEqual(sphaerenJahr(zurueck, 2026), sphaerenJahr(bh, 2026));
});
await test("Kontoauszug „wie letztes Mal“ übernimmt auch den Bereich", () => {
  const z = { id: "z1", konto: "bank", datum: "2026-04-01", betrag_cent: -45000, name: "Raumvermietung Beispiel", zweck: "Miete April" };
  const vorlage = { nr: 3, datum: "2026-03-01", richtung: "ausgabe", kategorie: "raum", ust_schluessel: "ku", sphaere: "zweck", gegen: null };
  assert.equal(entwurfAus(z, vorlage).sphaere, "zweck");
  assert.equal("sphaere" in entwurfAus(z, { ...vorlage, sphaere: "" }), false);
  assert.equal("sphaere" in entwurfAus(z), false);
});
console.log(`\n${n} Tests zu den Bereichen eines gemeinnützigen Vereins bestanden.`);
