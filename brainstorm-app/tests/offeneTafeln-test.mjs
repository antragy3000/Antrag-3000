// Prüft das Speichern von selbst. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { Tafel } from "../src/lib/tafel.js";

const ort = { org: "o", projekt: "p", blatt: "b" };
const W = (ms) => new Promise((r) => setTimeout(r, ms));

test("viele schnelle Änderungen werden einmal gespeichert, Öffnen allein nie", async () => {
  const rufe = [];
  const o = new OffeneTafeln(async (...a) => rufe.push(a), () => {}, 20);
  const e = o.hole(ort);
  await W(40);
  assert.equal(rufe.length, 0);
  for (let i = 0; i < 5; i++) e.tafel.anlegen("zettel", i, 0);
  assert.equal(o.ungespeichert(), true);
  await W(60);
  assert.equal(rufe.length, 1);
  assert.deepEqual(rufe[0][0], ort);
  assert.equal(new Tafel(rufe[0][1].inhalt).karten().length, 5);
  assert.deepEqual(rufe[0][1].bilder, [], "die Bild-Kennungen gehen immer mit, sonst würden Bilder weggeräumt");
  assert.equal(o.ungespeichert(), false);
});

test("nochmal öffnen liefert dieselbe Tafel, nie den älteren gespeicherten Stand", () => {
  const o = new OffeneTafeln(async () => {}, () => {}, 1e6);
  const e = o.hole(ort);
  e.tafel.anlegen("zettel", 0, 0);
  assert.equal(o.hole(ort, undefined), e);
  o.vergessen();
  assert.notEqual(o.hole(ort), e);
  o.vergessen();
});

test("Fehler wird gemeldet, nichts geht verloren, danach klappt es wieder", async () => {
  let kaputt = true;
  const meldungen = [], rufe = [];
  const o = new OffeneTafeln(async (_, s) => { if (kaputt) throw new Error("Platte voll"); rufe.push(s); }, (m) => meldungen.push(m), 1e6);
  o.hole(ort).tafel.anlegen("zettel", 0, 0);
  await assert.rejects(o.alleSichern(), /Platte voll/);
  assert.equal(o.ungespeichert(), true);
  kaputt = false;
  await o.alleSichern();
  assert.deepEqual([meldungen, rufe.length, o.ungespeichert()], [["Platte voll", ""], 1, false]);
});

test("Änderung während des Speicherns kommt auch noch mit", async () => {
  const rufe = [];
  let e;
  const o = new OffeneTafeln(async (_, s) => { rufe.push(new Tafel(s.inhalt).karten().length); if (rufe.length === 1) e.tafel.anlegen("zettel", 1, 1); await W(5); }, () => {}, 1e6);
  e = o.hole(ort);
  e.tafel.anlegen("zettel", 0, 0);
  await o.alleSichern();
  assert.deepEqual([rufe, o.ungespeichert()], [[1, 2], false]);
  o.vergessen();
});

test("gelöschtes Blatt wird nicht mehr gespeichert und meldet keinen Fehler", async () => {
  const rufe = [], meldungen = [];
  const o = new OffeneTafeln(async (...a) => rufe.push(a), (m) => meldungen.push(m), 10);
  o.hole(ort).tafel.anlegen("zettel", 0, 0);
  o.vergessen((x) => x.projekt === "p");
  await W(30);
  assert.deepEqual([rufe, meldungen], [[], []]);
});

test("kaputter Inhalt: wirft, und es wird nie etwas überschrieben", () => {
  const o = new OffeneTafeln(async () => assert.fail("darf nicht speichern"), () => {}, 1);
  assert.throws(() => o.hole(ort, "%%%"));
  assert.equal(o.ungespeichert(), false);
});

test("gleiche Blatt-Kennung in zwei Organisationen (eingelesene Sicherung) bleibt getrennt", async () => {
  const rufe = [];
  const o = new OffeneTafeln(async (ort, s) => rufe.push([ort.org, new Tafel(s.inhalt).karten().length]), () => {}, 1e6);
  const a = o.hole(ort), b = o.hole({ ...ort, org: "sicherung" });
  assert.notEqual(a, b);
  a.tafel.anlegen("zettel", 0, 0);
  b.tafel.anlegen("zettel", 0, 0);
  b.tafel.anlegen("zettel", 9, 9);
  await o.alleSichern();
  assert.deepEqual(rufe, [["o", 1], ["sicherung", 2]]);
  o.vergessen((x) => x.org === "o");
  assert.equal(o.hole({ ...ort, org: "sicherung" }), b);
});
