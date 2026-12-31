// Prüft Buchen, Storno, Korrigieren und die Hash-Kette (src/lib/journal.js)
// sowie Geldbeträge (src/lib/geld.js). Aufruf (im Ordner papierkram-app): npm test
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren, kontoAnlegen, kontoUmbenennen } from "../src/lib/buchhaltung.js";
import {
  buchen, stornieren, korrigieren, kettePruefen, hashBerechnen, summen, stornoKarte, korrekturKarte, entwurfPruefen, START_HASH,
} from "../src/lib/journal.js";
import { centLesen, euro } from "../src/lib/geld.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-23T10:00:00.000Z";
// Einmal berechnet (auch unabhängig mit Python nachgerechnet). Ändert sich
// diese Zahl, wären alle schon gespeicherten Buchungen plötzlich "verändert".
const GOLDEN = "73b2a36add2f39cb417a7819de0e18ca49f9ed663da51b7538bdc6f35dbd1641";
const bhKU = () => neueBuchhaltung({ name: "Test" }, T, "0.1.0");
const entwurf = (x = {}) => ({
  richtung: "ausgabe", betrag_cent: 18640, zahlungsdatum: "2026-11-21", text: "Holz für Bühnenbild „Hafenklang“",
  kategorie: "material", konto: "bank", ust_schluessel: "ku", ...x,
});

// ---------- Geld ----------
await test("Beträge lesen (deutsche Schreibweise, streng)", () => {
  const faelle = { "1.200": 120000, "1.200,5": 120050, "1.234,56": 123456, "1234,56": 123456, "80.5": 8050, "49,90 €": 4990, "0": 0, "0,01": 1, "2.500.000": 250000000 };
  for (const [t, c] of Object.entries(faelle)) assert.equal(centLesen(t), c, t);
  for (const t of ["", "12,345", "-5", "abc", "1,2,3", "1.20,00", "12.3456"]) assert.equal(centLesen(t), null, t);
});

await test("Beträge anzeigen", () => {
  assert.equal(euro(123456), "1.234,56 €");
  assert.equal(euro(-9210), "−92,10 €");
  assert.equal(euro(64000, true), "+640,00 €");
});

// ---------- Buchen ----------
await test("Buchung bekommt Nummer, Zeitstempel und Prüfsumme", async () => {
  const bh = await buchen(bhKU(), entwurf(), T);
  const b = bh.journal[0];
  assert.equal(b.lfdnr, 1);
  assert.equal(b.erfasst_am, T);
  assert.equal(b.vorg_hash, START_HASH);
  assert.match(b.hash, /^[0-9a-f]{64}$/);
  assert.equal(b.schema, 1);
  assert.equal(b.storno_von, null);
});

await test("Feste Vergleichs-Prüfsumme (darf sich nie ändern)", async () => {
  const b = {
    schema: 1, lfdnr: 1, erfasst_am: T, richtung: "ausgabe", betrag_cent: 18640, zahlungsdatum: "2026-11-21",
    belegdatum: null, text: "Holz für Bühnenbild „Hafenklang“", kategorie: "material", ust_schluessel: "ku",
    konto: "bank", gegenkonto: null, herkunft: "hand", storno_von: null, korrektur_von: null, vorg_hash: START_HASH,
  };
  // Reihenfolge der Felder spielt keine Rolle:
  const umgedreht = Object.fromEntries(Object.entries(b).reverse());
  assert.equal(await hashBerechnen(b), await hashBerechnen(umgedreht));
  assert.equal(await hashBerechnen(b), GOLDEN);
});

await test("Original bleibt beim Buchen unverändert", async () => {
  const alt = bhKU();
  await buchen(alt, entwurf(), T);
  assert.equal(alt.journal.length, 0);
});

await test("Ungültige Entwürfe werden abgelehnt", async () => {
  const bh = bhKU();
  const f = entwurfPruefen(entwurf({ betrag_cent: 0, text: " ", kategorie: "honorar_ein", zahlungsdatum: "2026-02-30" }), bh);
  assert.deepEqual(Object.keys(f).sort(), ["betrag_cent", "kategorie", "text", "zahlungsdatum"]);
  // Kleinunternehmer: nur Schlüssel "ku"
  assert.ok(entwurfPruefen(entwurf({ ust_schluessel: "19" }), bh).ust_schluessel);
  // Umbuchung braucht zwei verschiedene Konten
  assert.ok(entwurfPruefen(entwurf({ richtung: "umbuchung", gegenkonto: "bank" }), bh).gegenkonto);
  assert.deepEqual(entwurfPruefen(entwurf({ richtung: "umbuchung", gegenkonto: "kasse" }), bh), {});
  await assert.rejects(buchen(bh, entwurf({ betrag_cent: -5 }), T), /Betrag/);
});

await test("Regelbesteuert: 19 %, 7 % und ohne erlaubt, ku nicht", () => {
  const bh = normalisieren({ ...bhKU(), ust: { art: "regel" } });
  for (const k of ["19", "7", "0"]) assert.deepEqual(entwurfPruefen(entwurf({ ust_schluessel: k }), bh), {});
  assert.ok(entwurfPruefen(entwurf({ ust_schluessel: "ku" }), bh).ust_schluessel);
});

// ---------- Storno und Korrigieren ----------
async function dreiBuchungen() {
  let bh = bhKU();
  bh = await buchen(bh, entwurf(), T);
  bh = await buchen(bh, entwurf({ richtung: "einnahme", betrag_cent: 64000, kategorie: "eintritt", text: "Abendkasse" }), T);
  bh = await buchen(bh, entwurf({ betrag_cent: 9210, kategorie: "bewirtung", text: "Getränke" }), T);
  return bh;
}

await test("Storno kopiert alle Felder mit umgekehrtem Betrag – Summen heben sich auf", async () => {
  let bh = await dreiBuchungen();
  const vorher = summen(bh.journal, 2026);
  bh = await stornieren(bh, 3, T);
  const s = bh.journal[3];
  assert.equal(s.lfdnr, 4);
  assert.equal(s.storno_von, 3);
  assert.equal(s.betrag_cent, -9210);
  assert.equal(s.kategorie, "bewirtung");
  assert.equal(s.konto, "bank");
  assert.equal(s.zahlungsdatum, "2026-11-21");
  assert.equal(summen(bh.journal, 2026).ausgaben, vorher.ausgaben - 9210);
  assert.deepEqual(stornoKarte(bh.journal), { 3: 4 });
  await assert.rejects(stornieren(bh, 3, T), /schon storniert/);
  await assert.rejects(stornieren(bh, 4, T), /Storno kann nicht/);
  await assert.rejects(stornieren(bh, 9, T), /gibt es nicht/);
});

await test("Korrigieren = Storno + neue Buchung in einem Schritt", async () => {
  let bh = await dreiBuchungen();
  bh = await korrigieren(bh, 3, entwurf({ betrag_cent: 9210, kategorie: "sonstige_aus", text: "Getränke (Bar)" }), T);
  assert.equal(bh.journal.length, 5);
  assert.equal(bh.journal[3].storno_von, 3);
  assert.equal(bh.journal[4].korrektur_von, 3);
  assert.equal(bh.journal[4].kategorie, "sonstige_aus");
  assert.deepEqual(korrekturKarte(bh.journal), { 3: 5 });
  assert.equal(summen(bh.journal, 2026).ausgaben, 18640 + 9210);
  // Ungültiger Entwurf: es wird gar nichts gebucht (auch kein Storno)
  const alt = await dreiBuchungen();
  await assert.rejects(korrigieren(alt, 3, entwurf({ text: "" }), T));
  assert.equal(alt.journal.length, 3);
});

// ---------- Hash-Kette ----------
await test("Intakte Kette", async () => {
  const bh = await stornieren(await dreiBuchungen(), 1, T);
  assert.deepEqual(await kettePruefen(bh.journal), { ok: true, anzahl: 4, fehler_bei: null, grund: "" });
  assert.equal((await kettePruefen([])).ok, true);
});

await test("Manipulation: geänderter Betrag wird an der richtigen Nummer erkannt", async () => {
  const bh = await dreiBuchungen();
  const j = bh.journal.map((b) => ({ ...b }));
  j[1].betrag_cent = 6400;
  const p = await kettePruefen(j);
  assert.equal(p.ok, false);
  assert.equal(p.fehler_bei, 2);
  assert.match(p.grund, /verändert/);
});

await test("Manipulation: geänderter Betrag MIT neu berechneter Prüfsumme bricht die Kette dahinter", async () => {
  const bh = await dreiBuchungen();
  const j = bh.journal.map((b) => ({ ...b }));
  j[1].betrag_cent = 6400;
  j[1].hash = await hashBerechnen(j[1]);
  const p = await kettePruefen(j);
  assert.equal(p.fehler_bei, 3);
  assert.match(p.grund, /passt nicht/);
});

await test("Manipulation: entfernte und vertauschte Buchungen", async () => {
  const bh = await dreiBuchungen();
  const ohne = [bh.journal[0], bh.journal[2]];
  assert.equal((await kettePruefen(ohne)).fehler_bei, 2);
  const getauscht = [bh.journal[1], bh.journal[0], bh.journal[2]];
  assert.equal((await kettePruefen(getauscht)).fehler_bei, 1);
  const letzteWeg = bh.journal.slice(0, 2); // fällt allein nicht auf – dafür gibt es später das Archiv
  assert.equal((await kettePruefen(letzteWeg)).ok, true);
});

await test("Speichern und Laden (JSON wie im Tresor) lässt die Kette intakt", async () => {
  const bh = await korrigieren(await dreiBuchungen(), 2, entwurf({ richtung: "einnahme", kategorie: "eintritt", betrag_cent: 64050, text: "Abendkasse" }), T);
  const geladen = normalisieren(JSON.parse(JSON.stringify(bh)));
  assert.equal((await kettePruefen(geladen.journal)).ok, true);
  // normalisieren fasst Buchungen nicht an
  assert.deepEqual(geladen.journal, bh.journal);
});

await test("Umbuchung zählt nicht als Einnahme oder Ausgabe", async () => {
  let bh = await dreiBuchungen();
  bh = await buchen(bh, entwurf({ richtung: "umbuchung", konto: "bank", gegenkonto: "kasse", text: "Bargeld abgehoben" }), T);
  const s = summen(bh.journal, 2026);
  assert.equal(s.einnahmen, 64000);
  assert.equal(s.ausgaben, 18640 + 9210);
  assert.equal(bh.journal[3].kategorie, null);
  assert.equal(bh.journal[3].ust_schluessel, null);
});

// ---------- Konten ----------
await test("Standardkonten je Rechtsform", () => {
  assert.deepEqual(bhKU().konten.map((k) => k.id), ["bank", "kasse", "privat"]);
  assert.deepEqual(neueBuchhaltung({ name: "V", rechtsform: "verein" }, T, "0.1.0").konten.map((k) => k.id), ["bank", "kasse"]);
});

await test("Konto anlegen und umbenennen kommt ins Protokoll", () => {
  let { bh, konto } = kontoAnlegen(bhKU(), { name: "PayPal", art: "bank" }, T, "0.1.0");
  assert.equal(konto.id, "k4");
  assert.equal(bh.protokoll.at(-1).was, "konto_angelegt");
  assert.throws(() => kontoAnlegen(bh, { name: "paypal", art: "bank" }, T, "0.1.0"), /gibt es schon/);
  const r = kontoUmbenennen(bh, "bank", "GLS Vereinskonto", T, "0.1.0");
  assert.equal(r.bh.konten[0].name, "GLS Vereinskonto");
  assert.equal(r.bh.konten[0].id, "bank");
  assert.deepEqual([r.bh.protokoll.at(-1).alt, r.bh.protokoll.at(-1).neu], ["Bankkonto", "GLS Vereinskonto"]);
  assert.equal(kontoUmbenennen(r.bh, "bank", "GLS Vereinskonto", T, "0.1.0").geaendert, false);
});

console.log(`\n${n} Tests bestanden.`);
