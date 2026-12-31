// Finger auf der Tafel am Handy (Gast-Seite). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Finger } from "../src/lib/finger.js";
import * as geo from "../src/lib/geometrie.js";

const S = { x: 10, y: 20, z: 0.5 };
const welt = (s, x, y) => [(x - s.x) / s.z, (y - s.y) / s.z];
const nah = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-6, `${a} statt ${b}`));

test("Ein Finger schiebt, Zittern beim Tippen nicht", () => {
  const f = new Finger();
  f.runter(1, 100, 100, 0);
  assert.equal(f.bewegen(1, 105, 104, S), S);
  assert.deepEqual(f.bewegen(1, 150, 130, S), { x: 60, y: 50, z: 0.5 }, "kein Ruck: auch der Weg des Zitterns zählt mit");
  assert.equal(f.hoch(1, 100), null, "wer schiebt, tippt nicht");
  assert.equal(f.bewegen(1, 300, 300, S), S, "ohne Finger bewegt sich nichts");
});

test("Zwei Finger zoomen, und was unter ihnen liegt, bleibt dort", () => {
  const f = new Finger();
  f.runter(1, 100, 200, 0);
  f.runter(2, 200, 200, 10);
  let s = S;
  const vorher = [welt(s, 100, 200), welt(s, 200, 200)];
  s = f.bewegen(1, 60, 230, s);
  s = f.bewegen(2, 260, 230, s);
  assert.equal(s.z, 1);
  nah(welt(s, 60, 230), vorher[0]);
  nah(welt(s, 260, 230), vorher[1]);
  // Einer geht weg: weiter schieben, ohne Sprung.
  assert.equal(f.hoch(1, 50), null);
  const t = f.bewegen(2, 270, 235, s);
  assert.deepEqual([t.x - s.x, t.y - s.y, t.z], [10, 5, 1]);
  // Ein dritter Finger und Finger an derselben Stelle machen nichts kaputt.
  f.runter(3, 270, 235, 60);
  f.runter(4, 5, 5, 61);
  const u = f.bewegen(3, 270, 236, t);
  assert.ok([u.x, u.y, u.z].every(Number.isFinite));
});

test("Tippen, doppelt tippen, zu langsam, zu weit weg, abgebrochen", () => {
  const f = new Finger(), tipp = (x, zeit, dauer = 80) => (f.runter(1, x, 50, zeit), f.hoch(1, zeit + dauer));
  assert.deepEqual([tipp(50, 0), tipp(55, 200)], ["tipp", "doppelt"]);
  assert.equal(tipp(55, 400), "tipp", "dreimal ist nicht zweimal doppelt");
  assert.equal(tipp(55, 2000), "tipp");
  assert.equal(tipp(200, 2200), "tipp");
  assert.equal(tipp(200, 4000, 900), null, "lange halten ist kein Tippen");
  f.runter(1, 50, 50, 5000);
  f.weg(1);
  assert.equal(f.hoch(1, 5050), null);
});

test("Auch eine sehr große Tafel passt aufs Handy; am Computer bleibt die Grenze", () => {
  const g = { x: -500, y: 0, b: 12000, h: 9000 }, rand = { links: 12, oben: 26, rechts: 12, unten: 12 };
  const s = geo.allesZeigen(g, 360, 670, rand, geo.ZOOM_MIN_HANDY);
  assert.ok(g.x * s.z + s.x >= 11.9 && (g.x + g.b) * s.z + s.x <= 348.1);
  assert.equal(geo.allesZeigen(g, 360, 670, rand).z, geo.ZOOM_MIN);
  assert.equal(geo.zoomen(S, 1e-9, 0, 0).z, geo.ZOOM_MIN);
});

test("Am Handy nur ansehen, die Inhalts-Regeln der Seite bleiben, das Programm merkt nichts davon", () => {
  const lies = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
  const gast = lies("../gast/Gast.svelte"), tafel = lies("../src/lib/Tafel.svelte");
  assert.match(gast, /let klein = \$derived\(breite < 720 \|\| handy\);/);
  assert.match(gast, /let nurLesen = \$derived\(s\?\.recht !== "bearbeiten" \|\| klein\);/);
  assert.match(tafel, /handy = false/);
  assert.doesNotMatch(lies("../src/lib/SeiteProjekt.svelte"), /handy/);
  assert.ok(lies("../gast/index.html").includes("default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; font-src 'self'; base-uri 'none'; form-action 'none'"));
});
