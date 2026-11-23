// Tests für die Beleg-Liste und die Zuordnung zu Buchungen (node tests/belege-test.mjs).
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, korrigieren, kettePruefen } from "../src/lib/journal.js";
import { belegArt, sha256Hex, belegeEintragen, zuordnen, loesen, belegeZu, belegeMitnehmen, ohneBuchung, groesse } from "../src/lib/belege.js";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const bytes = (s) => new TextEncoder().encode(s);
const entwurf = (betrag) => ({ richtung: "ausgabe", betrag_cent: betrag, zahlungsdatum: "2026-11-20", belegdatum: null, text: "Farben", kategorie: "material", konto: "bank", gegenkonto: "", ust_schluessel: "ku" });
const meta = (id) => ({ id, name: `${id}.pdf`, art: "pdf", typ: "application/pdf", groesse: 10, sha256: "a".repeat(64) });

await test("Dateiart wird an den Bytes erkannt, nicht am Namen", () => {
  assert.equal(belegArt(bytes("%PDF-1.7 ..."), "foto.jpg").art, "pdf");
  assert.equal(belegArt(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "x.pdf").typ, "image/jpeg");
  assert.equal(belegArt(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10]), "").typ, "image/png");
  assert.equal(belegArt(bytes("﻿  <?xml version='1.0'?><Invoice/>"), "r").art, "xml");
  assert.equal(belegArt(bytes("Hallo"), "notiz.txt").art, "datei");
});

await test("SHA-256 stimmt mit bekanntem Wert überein", async () => {
  assert.equal(await sha256Hex(bytes("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

await test("Alte Buchhaltung (P2) bekommt leere Beleg-Listen, Journal unberührt", async () => {
  let bh = neueBuchhaltung({ name: "A", rechtsform: "person" }, T, "0.1.0");
  bh = await buchen(bh, entwurf(500), T);
  const { belege, zuordnungen, ...alt } = bh;
  const n = normalisieren(JSON.parse(JSON.stringify(alt)));
  assert.deepEqual(n.belege, []);
  assert.deepEqual(n.zuordnungen, []);
  assert.deepEqual(n.journal, bh.journal);
});

await test("Zuordnen, lösen, ohne Buchung", async () => {
  let bh = neueBuchhaltung({ name: "A", rechtsform: "person" }, T, "0.1.0");
  bh = await buchen(bh, entwurf(500), T);
  bh = belegeEintragen(bh, [meta("1111111111111111"), meta("2222222222222222")], T, "0.1.0");
  assert.equal(ohneBuchung(bh).length, 2);
  bh = zuordnen(bh, ["1111111111111111", "2222222222222222"], 1, T, "0.1.0");
  assert.deepEqual(belegeZu(bh, 1).map((b) => b.id), ["1111111111111111", "2222222222222222"]);
  assert.equal(ohneBuchung(bh).length, 0);
  bh = loesen(bh, "2222222222222222", 1, T, "0.1.0");
  assert.deepEqual(belegeZu(bh, 1).map((b) => b.id), ["1111111111111111"]);
  assert.deepEqual(ohneBuchung(bh).map((b) => b.id), ["2222222222222222"]);
  assert.equal(bh.zuordnungen.length, 3, "Lösen hängt an, löscht nichts");
  assert.equal(bh.belege.length, 2, "Beleg bleibt gespeichert");
  assert.throws(() => zuordnen(bh, ["ffffffffffffffff"], 1, T, "x"), /Unbekannter Beleg/);
  assert.throws(() => zuordnen(bh, ["1111111111111111"], 9, T, "x"), /gibt es nicht/);
  assert.throws(() => loesen(bh, "2222222222222222", 1, T, "x"), /gehört nicht/);
});

await test("Korrigieren: Belege ziehen zur neuen Buchung mit, Kette bleibt intakt", async () => {
  let bh = neueBuchhaltung({ name: "A", rechtsform: "person" }, T, "0.1.0");
  bh = await buchen(bh, entwurf(500), T);
  bh = belegeEintragen(bh, [meta("1111111111111111")], T, "0.1.0");
  bh = zuordnen(bh, ["1111111111111111"], 1, T, "0.1.0");
  bh = await korrigieren(bh, 1, entwurf(700), T);
  bh = belegeMitnehmen(bh, 1, bh.journal.length, T, "0.1.0");
  assert.equal(bh.journal.length, 3);
  assert.deepEqual(belegeZu(bh, 3).map((b) => b.id), ["1111111111111111"]);
  assert.equal(belegeZu(bh, 1).length, 1, "alte Buchung behält ihren Beleg (Nachvollziehbarkeit)");
  assert.equal((await kettePruefen(bh.journal)).ok, true);
  // Belege stehen NICHT in den versiegelten Buchungen
  for (const b of bh.journal) assert.ok(!("beleg" in b) && !("belege" in b));
});

await test("Größe lesbar", () => {
  assert.equal(groesse(500), "500 Byte");
  assert.equal(groesse(2048), "2 KB");
  assert.equal(groesse(3.5 * 1024 * 1024), "3,5 MB");
});

console.log(`\n${ok} Tests bestanden.`);
