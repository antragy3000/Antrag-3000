// Prüft den Kleinunternehmer-Wächter (src/lib/ku.js).
// Aufruf (im Ordner papierkram-app): npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, entwurfPruefen } from "../src/lib/journal.js";
import { umsatzJahr, vorjahr, waechter, einnahmePruefen, zaehltZumUmsatz, hat13b } from "../src/lib/ku.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-24T10:00:00.000Z";
const ku = (ust = {}) => normalisieren({ ...neueBuchhaltung({ name: "Test" }, T, "0.1.0"), ust: { art: "ku", ...ust } });
const ein = (betrag_cent, zahlungsdatum, kategorie = "honorar_ein") =>
  ({ richtung: "einnahme", betrag_cent, ust_schluessel: "ku", zahlungsdatum, belegdatum: null, text: "Einnahme", kategorie, konto: "bank" });
const aus = (betrag_cent, ust_schluessel, zahlungsdatum) =>
  ({ richtung: "ausgabe", betrag_cent, ust_schluessel, zahlungsdatum, belegdatum: null, text: "Ausgabe", kategorie: "software", konto: "bank" });
async function mit(bh, ...entwuerfe) { for (const e of entwuerfe) bh = await buchen(bh, e, T); return bh; }

await test("Umsatz: Förderung, Preis, Spende zählen nicht; Storno hebt auf", async () => {
  let bh = await mit(ku(), ein(1_000_000, "2026-03-01"), ein(500_000, "2026-04-01", "zuschuss"), ein(100_000, "2026-05-01", "preis"),
    ein(200_000, "2026-06-01", "werkverkauf"), aus(5_000, "ku", "2026-06-02"));
  assert.equal(umsatzJahr(bh, 2026), 1_200_000);
  bh = await stornieren(bh, bh.journal.find((b) => b.betrag_cent === 200_000).lfdnr, T);
  assert.equal(umsatzJahr(bh, 2026), 1_000_000);
  assert.equal(zaehltZumUmsatz({ richtung: "einnahme", kategorie: "eintritt", ust_schluessel: "frei" }), false, "§ 4 Nr. 20 zählt nicht");
});

await test("Vorjahr: eingetragen, aus Buchungen, Gründungsjahr, unbekannt", async () => {
  assert.deepEqual(vorjahr(ku({ vorjahr_jahr: 2025, vorjahr_cent: 1_800_000 }), 2026), { cent: 1_800_000, quelle: "eingetragen" });
  assert.deepEqual(vorjahr(ku({ vorjahr_jahr: 2024, vorjahr_cent: 1_800_000 }), 2026), { cent: null, quelle: null }, "eingetragen fürs falsche Jahr");
  assert.equal(vorjahr(ku({ gruendungsjahr: 2026 }), 2026).quelle, "gruendung");
  const bh = await mit(ku(), ein(300_000, "2025-01-10"), ein(400_000, "2025-08-01"));
  assert.deepEqual(vorjahr(bh, 2026), { cent: 700_000, quelle: "buchungen" });
  const spaet = await mit(ku(), ein(300_000, "2025-06-10"));
  assert.equal(vorjahr(spaet, 2026).quelle, null, "Vorjahr erst ab Juni gebucht: nicht vollständig");
});

await test("Laufende Grenze 100.000 €: die Buchung, mit der sie überschritten wird", async () => {
  let bh = await mit(ku({ vorjahr_jahr: 2025, vorjahr_cent: 2_000_000 }), ein(6_000_000, "2026-03-01"), ein(3_500_000, "2026-06-01"));
  let w = waechter(bh, 2026);
  assert.equal(w.stufe, "nahe"); // 95.000 €
  assert.equal(w.naechstes_jahr, "ueber");
  bh = await mit(bh, ein(600_000, "2026-09-01"), ein(100_000, "2026-10-01"));
  w = waechter(bh, 2026);
  assert.equal(w.stufe, "ueberschritten");
  assert.equal(w.umsatz_cent, 10_200_000);
  assert.equal(w.ueber.datum, "2026-09-01", "schon die Einnahme vom 01.09. liegt drüber");
  // genau 100.000 € ist noch erlaubt
  const genau = await mit(ku({ vorjahr_jahr: 2025, vorjahr_cent: 0 }), ein(10_000_000, "2026-03-01"));
  assert.equal(waechter(genau, 2026).stufe, "nahe");
});

await test("Gründungsjahr: Grenze 25.000 €; Vorjahr über 25.000 €", async () => {
  const g = await mit(ku({ gruendungsjahr: 2026 }), ein(2_000_000, "2026-02-01"), ein(600_000, "2026-05-01"));
  const w = waechter(g, 2026);
  assert.equal(w.grenze_cent, 2_500_000);
  assert.equal(w.stufe, "ueberschritten");
  assert.equal(w.ueber.datum, "2026-05-01");
  const v = waechter(ku({ vorjahr_jahr: 2025, vorjahr_cent: 2_600_000 }), 2026);
  assert.equal(v.stufe, "vorjahr_zu_hoch");
});

await test("Vor dem Buchen warnen: Grenze und nächstes Jahr", async () => {
  const bh = await mit(ku({ vorjahr_jahr: 2025, vorjahr_cent: 1_000_000 }), ein(2_400_000, "2026-03-01"));
  assert.equal(einnahmePruefen(bh, ein(200_000, "2026-04-01")).art, "naechstes_jahr");
  assert.match(einnahmePruefen(bh, ein(200_000, "2026-04-01")).text, /1\. Januar 2027/);
  assert.equal(einnahmePruefen(bh, ein(50_000, "2026-04-01")), null);
  assert.equal(einnahmePruefen(bh, ein(5_000_000, "2026-04-01", "zuschuss")), null, "Förderung zählt nicht");
  const voll = await mit(bh, ein(7_500_000, "2026-05-01"));
  const x = einnahmePruefen(voll, ein(200_000, "2026-06-01"));
  assert.equal(x.art, "grenze");
  assert.match(x.text, /100\.000 €/);
  const regel = { ...voll, ust: { ...voll.ust, art: "regel" } };
  assert.equal(einnahmePruefen(regel, ein(200_000, "2026-06-01")), null, "Regelbesteuerte brauchen den Wächter nicht");
});

await test("§ 13b für Kleinunternehmer:innen: nur bei Ausgaben wählbar", async () => {
  const bh = ku();
  assert.deepEqual(entwurfPruefen(aus(1_000, "13b_eu", "2026-10-01"), bh), {});
  assert.ok(entwurfPruefen({ ...ein(1_000, "2026-10-01"), ust_schluessel: "13b" }, bh).ust_schluessel, "bei Einnahmen nicht");
  assert.equal(hat13b(bh), false);
  assert.equal(hat13b(await mit(bh, aus(1_000, "13b", "2026-10-01"))), true);
});

console.log(`\n${n} Tests bestanden.`);
