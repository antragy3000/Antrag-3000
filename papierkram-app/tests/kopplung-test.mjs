// Tests für die Kopplung mit Antrag 3000 (src/lib/kopplung.js).
// Aufruf: node tests/kopplung-test.mjs  (läuft auch in npm test)
// Alle Daten erfunden.

import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { archivJson } from "../src/lib/archiv.js";
import { wiederherstellen } from "../src/lib/einlesen.js";
import {
  kopplungAnbieten, kopplungBestaetigen, kopplungLoesen, postfachAuswerten, okManifestPruefen, manifestLesen, FORMAT_OK,
} from "../src/lib/kopplung.js";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.stack ?? e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const T2 = "2026-11-23T10:05:00.000Z";
const V = "0.1.0";
const ID = "0123456789abcdef0123456789abcdef";
const ID2 = "fedcba9876543210fedcba9876543210";
const KEY = "ab".repeat(32);
const KEY2 = "cd".repeat(32);
const neu = () => neueBuchhaltung({ name: "Test", rechtsform: "verein" }, T, V);
const ok_m = (id = ID) => ({ format: FORMAT_OK, version: 1, kopplung_id: id, organisation: { id: "org-1", name: "Freie Bühne Nord e. V." }, app: { name: "Antrag 3000", version: "0.6.0" }, erstellt_am: T2, dateien: [] });

await test("Anbieten: Kopplung steht als „angeboten“ im Tresor, Protokoll ohne Schlüssel", () => {
  const { bh, zurueckziehen } = kopplungAnbieten(neu(), { id: ID, schluessel: KEY }, T, V);
  assert.deepEqual(zurueckziehen, []);
  assert.equal(bh.kopplungen.length, 1);
  assert.equal(bh.kopplungen[0].status, "angeboten");
  assert.equal(bh.kopplungen[0].schluessel, KEY);
  assert.ok(!JSON.stringify(bh.protokoll).includes(KEY), "Schlüssel nie im Protokoll");
  assert.equal(bh.protokoll.at(-1).was, "kopplung_angeboten");
  assert.throws(() => kopplungAnbieten(neu(), { id: "kurz", schluessel: KEY }, T, V));
  assert.throws(() => kopplungAnbieten(neu(), { id: ID, schluessel: "x" }, T, V));
});

await test("Neues Angebot ersetzt das alte, gekoppelte bleiben", () => {
  let { bh } = kopplungAnbieten(neu(), { id: ID, schluessel: KEY }, T, V);
  bh = kopplungBestaetigen(bh, ID, ok_m(), T2, V);
  let r = kopplungAnbieten(bh, { id: ID2, schluessel: KEY2 }, T2, V);
  assert.deepEqual(r.zurueckziehen, []);
  const ID3 = "11".repeat(16);
  r = kopplungAnbieten(r.bh, { id: ID3, schluessel: KEY2 }, T2, V);
  assert.deepEqual(r.zurueckziehen, [ID2], "altes Angebot zurückziehen");
  assert.deepEqual(r.bh.kopplungen.map((k) => [k.id, k.status]), [[ID, "gekoppelt"], [ID3, "angeboten"]]);
});

await test("Bestätigen: Organisation übernommen, nur passende Kopplung", () => {
  let { bh } = kopplungAnbieten(neu(), { id: ID, schluessel: KEY }, T, V);
  assert.throws(() => kopplungBestaetigen(bh, ID, ok_m(ID2), T2, V), /anderen Kopplung/);
  assert.throws(() => kopplungBestaetigen(bh, ID, { ...ok_m(), format: "antrag3000-uebergabe" }, T2, V), /nicht lesbar/);
  assert.throws(() => kopplungBestaetigen(bh, ID2, ok_m(ID2), T2, V), /gibt es/);
  bh = kopplungBestaetigen(bh, ID, ok_m(), T2, V);
  assert.equal(bh.kopplungen[0].status, "gekoppelt");
  assert.equal(bh.kopplungen[0].organisation.name, "Freie Bühne Nord e. V.");
  assert.equal(bh.kopplungen[0].gekoppelt_am, T2);
  // Überlange Texte werden gekürzt.
  assert.equal(okManifestPruefen({ ...ok_m(), organisation: { id: "x", name: "a".repeat(999) } }, ID).organisation.name.length, 200);
});

await test("Lösen vergisst den Schlüssel", () => {
  let { bh } = kopplungAnbieten(neu(), { id: ID, schluessel: KEY }, T, V);
  bh = kopplungBestaetigen(bh, ID, ok_m(), T2, V);
  bh = kopplungLoesen(bh, ID, T2, V);
  assert.equal(bh.kopplungen.length, 0);
  assert.ok(!JSON.stringify(bh).includes(KEY));
  assert.match(bh.protokoll.at(-1).neu, /gelöst/);
  assert.equal(kopplungLoesen(bh, ID, T2, V).kopplungen.length, 0, "zweimal lösen schadet nicht");
});

await test("Postfach auswerten: Bestätigung, Übergaben, fremde Dateien bleiben liegen", () => {
  let { bh } = kopplungAnbieten(neu(), { id: ID, schluessel: KEY }, T, V);
  const fremd = { name: `${ID2}-p1.a3kpost`, kopplung_id: ID2, teil: "p1", groesse: 9, geaendert: 1 };
  // Angebot liegt noch -> offen.
  let a = postfachAuswerten(bh, { angebote: [ID], nachrichten: [fremd] });
  assert.deepEqual(a.angebotOffen, [ID]);
  assert.deepEqual([a.bestaetigungen.length, a.uebergaben.length, a.angebotWeg.length], [0, 0, 0]);
  // Angebot angenommen: Bestätigung liegt da, Angebot weg.
  const okN = { name: `${ID}-ok.a3kpost`, kopplung_id: ID, teil: "ok", groesse: 9, geaendert: 2 };
  const uebN = { name: `${ID}-proj-1.a3kpost`, kopplung_id: ID, teil: "proj-1", groesse: 9, geaendert: 3 };
  a = postfachAuswerten(bh, { angebote: [], nachrichten: [okN, uebN, fremd] });
  assert.equal(a.bestaetigungen.length, 1);
  assert.equal(a.uebergaben.length, 0, "erst nach der Bestätigung gelten Übergaben");
  assert.deepEqual(a.angebotWeg, []);
  bh = kopplungBestaetigen(bh, ID, ok_m(), T2, V);
  a = postfachAuswerten(bh, { angebote: [], nachrichten: [uebN, fremd] });
  assert.deepEqual(a.uebergaben.map((u) => u.nachricht.name), [uebN.name]);
  assert.equal(a.uebergaben[0].projekt, null, "Projekt noch unbekannt");
  // Angebot von Hand gelöscht, keine Bestätigung -> angebotWeg.
  const r = kopplungAnbieten(neu(), { id: ID2, schluessel: KEY2 }, T, V);
  assert.deepEqual(postfachAuswerten(r.bh, { angebote: [], nachrichten: [] }).angebotWeg, [ID2]);
});

await test("Archiv enthält keine Kopplung; eingelesene Buchhaltung ist ungekoppelt", () => {
  let { bh } = kopplungAnbieten(neu(), { id: ID, schluessel: KEY }, T, V);
  bh = kopplungBestaetigen(bh, ID, ok_m(), T2, V);
  const json = archivJson({ ...bh, beleg_schluessel: "geheim" }, { jetzt: T2, appVersion: V, belegDateien: [] });
  assert.ok(!json.includes(KEY), "Kopplungs-Schlüssel nicht im Archiv");
  assert.ok(!json.includes('"kopplungen"'));
  assert.ok(!json.includes("geheim"));
  const zurueck = wiederherstellen({ bh: { ...JSON.parse(json).buchhaltung, kopplungen: [{ id: ID, schluessel: KEY }] }, info: { erstellt_am: T2 } }, { jetzt: T2, appVersion: V, schluessel: "neu" });
  assert.deepEqual(zurueck.kopplungen, [], "auch wenn ein Archiv doch eine enthielte");
  assert.deepEqual(normalisieren({ name: "Alt", journal: [] }).kopplungen, []);
});

await test("Bestätigungs-Manifest aus Rohbytes lesen", () => {
  const json = new TextEncoder().encode(JSON.stringify(ok_m()));
  const b = new Uint8Array(4 + json.length);
  new DataView(b.buffer).setUint32(0, json.length, false);
  b.set(json, 4);
  assert.equal(manifestLesen(b).kopplung_id, ID);
  assert.throws(() => manifestLesen(b.subarray(0, 10)));
  assert.throws(() => manifestLesen(new Uint8Array([0, 0, 0, 2, 0xff, 0xfe])));
});

console.log(`\n${ok} Tests bestanden.`);
