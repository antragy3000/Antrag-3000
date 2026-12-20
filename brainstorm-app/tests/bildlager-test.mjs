// Prüft das Bereithalten der Bilder. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Bildlager, masse } from "../src/lib/bildlager.js";

const bau = (lesen) => {
  const frei = [], gelesen = [];
  const l = new Bildlager(
    async (org, id) => { gelesen.push(`${org}/${id}`); return lesen(org, id); },
    async (org, bytes) => `neu${bytes.length}`,
    { adresse: (b) => `blob:${b.byteLength ?? b}`, freigeben: (u) => frei.push(u) },
  );
  return { l, frei, gelesen };
};

test("jedes Bild wird nur einmal gelesen, je Organisation getrennt", async () => {
  const { l, gelesen } = bau(async (o, i) => o + i);
  assert.equal(l.adresse("a", "1"), l.adresse("a", "1"), "dasselbe Versprechen, damit nichts flackert");
  assert.deepEqual([await l.adresse("a", "1"), await l.adresse("b", "1")], ["blob:a1", "blob:b1"]);
  assert.deepEqual(gelesen, ["a/1", "b/1"]);
});

test("Fehler bleibt nicht hängen: beim nächsten Mal wird neu gelesen", async () => {
  let kaputt = true;
  const { l } = bau(async () => { if (kaputt) throw new Error("fehlt"); return 7; });
  await assert.rejects(l.adresse("a", "1"), /fehlt/);
  kaputt = false;
  assert.equal(await l.adresse("a", "1"), "blob:7");
});

test("frisch abgelegt: sofort da, ohne noch einmal zu lesen", async () => {
  const { l, gelesen } = bau(async () => 1);
  const id = await l.ablegen("a", new Blob(["12345"]));
  assert.deepEqual([id, await l.adresse("a", id), gelesen], ["neu5", "blob:5", []]);
});

test("Sperren und Entfernen geben den Speicher frei", async () => {
  const { l, frei, gelesen } = bau(async (o, i) => o + i);
  await Promise.all([l.adresse("a", "1"), l.adresse("b", "2")]);
  l.vergessen("a");
  await null;
  assert.deepEqual(frei, ["blob:a1"]);
  l.vergessen();
  await null;
  assert.deepEqual(frei, ["blob:a1", "blob:b2"]);
  await l.adresse("a", "1");
  assert.equal(gelesen.length, 3);
});

test("Verkleinern: lange Seite begrenzt, Verhältnis bleibt, kleine bleiben", () => {
  assert.deepEqual(masse(4096, 3072), { b: 2048, h: 1536 });
  assert.deepEqual(masse(300, 200), { b: 300, h: 200 });
  assert.deepEqual(masse(20000, 3), { b: 2048, h: 1 });
});
