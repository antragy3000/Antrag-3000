// Prüft Inhalt und Farben des Moodboards. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { zuText } from "../src/lib/blattinhalt.js";
import { Moodboard, sauber, alsTafelkarte, ausTafelkarten, FARBEN_MAX } from "../src/lib/moodboard.js";
import { Tafel } from "../src/lib/tafel.js";
import { farbname, wichtigste, mittel } from "../src/lib/farben.js";

const B = "0123456789abcdef";
const notizen = (...t) => {
  const m = new Moodboard();
  return [m, ...t.map((text) => m.anlegen("notiz", { text }))];
};
const reihe = (m) => m.karten().map((k) => k.text).join("");

test("anlegen, speichern, wieder öffnen: alles gleich", () => {
  const m = new Moodboard();
  const a = m.anlegen("bild", { bild: B, b: 2048, h: 1365, text: "Birken", quelle: "Foto Lea", rechte: "eigen" });
  m.anlegen("farben", { farben: ["#8fa79a", "#1d262d"], text: "Licht" });
  m.anlegen("notiz", { text: "Alles leuchtet", f: 3 });
  const n = new Moodboard(m.inhalt());
  assert.deepEqual(n.karten(), m.karten());
  assert.equal(n.karte(a).quelle, "Foto Lea");
  assert.deepEqual(n.bilder(), [B]);
});

test("Prüfung: fremde Angaben werden begrenzt, Unbrauchbares fällt weg", () => {
  assert.equal(sauber({ art: "constructor" }), null);
  assert.equal(sauber({ art: "bild", bild: "../x" }), null);
  assert.equal(sauber({ art: "farben", farben: ["red", "#FFF", "url(x)"] }), null);
  assert.deepEqual(sauber({ art: "farben", farben: ["#aabbcc", "javascript:", ...Array(20).fill("#000000")] }).farben.length, FARBEN_MAX);
  const k = sauber({ art: "bild", bild: B, b: -5, h: NaN, quelle: "x".repeat(999), rechte: "alles" });
  assert.deepEqual([k.b, k.h, k.quelle.length, k.rechte], [1, 3, 300, ""]);
  assert.equal(sauber({ art: "notiz", f: 99 }).f, 5);
});

test("unbekannte Arten aus neueren Versionen bleiben gespeichert, werden aber nicht gezeigt", () => {
  const d = new Y.Doc(), k = new Y.Map();
  k.set("art", "video");
  d.getMap("karten").set("neu1", k);
  const m = new Moodboard(zuText(Y.encodeStateAsUpdate(d)));
  m.anlegen("notiz", { text: "a" });
  assert.equal(m.karten().length, 1);
  const e = new Y.Doc();
  Y.applyUpdate(e, Uint8Array.from(atob(m.inhalt()), (c) => c.charCodeAt(0)));
  assert.equal(e.getMap("karten").get("neu1").get("art"), "video");
});

test("Reihenfolge: verschieben, rücken, dazwischen anlegen, jedes ein Schritt zurück", () => {
  const [m, a, b, c] = notizen("a", "b", "c");
  m.verschieben(c, a);
  assert.equal(reihe(m), "cab");
  m.verschieben(c, null);
  assert.equal(reihe(m), "abc");
  assert.deepEqual([m.ruecken(a, 1), reihe(m)], [2, "bac"]);
  assert.deepEqual([m.ruecken(a, 1), m.ruecken(a, 1), reihe(m)], [3, 0, "bca"]);
  assert.deepEqual([m.ruecken(a, -1), reihe(m)], [2, "bac"]);
  m.anlegen("notiz", { text: "x" }, false, c);
  assert.equal(reihe(m), "baxc");
  m.zurueck();
  assert.equal(reihe(m), "bac");
  m.zurueck();
  assert.equal(reihe(m), "bca");
  m.verschieben(b, b);
  m.verschieben("gibtsnicht", a);
  assert.equal(reihe(m), "bca");
});

test("Reihenfolge: auch nach hundert Malen an derselben Stelle noch richtig", () => {
  const [m, a, b, c] = notizen("a", "b", "c");
  for (let i = 0; i < 120; i++) m.verschieben(i % 2 ? b : c, i % 2 ? c : b);
  assert.equal(m.karten()[0].id, a);
  assert.equal(new Set(m.karten().map((k) => k.o)).size, 3);
  let letzte = null;
  for (let i = 0; i < 90; i++) letzte = m.anlegen("notiz", { text: "." }, false, b);
  assert.equal(m.karten()[m.karten().findIndex((k) => k.id === b) - 1].id, letzte);
});

test("Tippen und Farben sind Schritte fürs Rückgängig", () => {
  const m = new Moodboard();
  const f = m.anlegen("farben", { farben: ["#000000"] });
  m.text(f, "L");
  m.text(f, "Licht", true);
  assert.equal(m.farbenDazu(f, ["#000000", "#ffffff", "quatsch"]), 1);
  assert.deepEqual(m.karte(f).farben, ["#000000", "#ffffff"]);
  m.zurueck();
  assert.deepEqual([m.karte(f).farben.length, m.karte(f).text], [1, "Licht"]);
  m.zurueck();
  assert.equal(m.karte(f).text, "");
  m.aendern({ [f]: { farben: [] } });
  assert.deepEqual(m.karte(f).farben, ["#000000"], "eine Farbreihe ist nie leer");
});

test("Hin und her mit der Tafel: Bild behält Quelle, Rechte und Seitenverhältnis", () => {
  const bild = sauber({ art: "bild", bild: B, b: 2000, h: 1000, text: "See", quelle: "Postkarte", rechte: "fremd" });
  const t = new Tafel(), { art, ...mehr } = alsTafelkarte(bild);
  const id = t.anlegen(art, 0, 0, mehr);
  assert.deepEqual([t.karte(id).b, t.karte(id).h, t.karte(id).quelle, t.karte(id).rechte], [360, 180, "Postkarte", "fremd"]);
  t.anlegen("zettel", 0, 0, { text: "Idee", f: 2 });
  t.anlegen("zettel", 0, 0);
  t.anlegen("rahmen", 0, 0, { text: "R" });
  assert.deepEqual(ausTafelkarten(t.karten()).map((k) => [k.art, k.text, k.quelle ?? k.f]), [["bild", "See", "Postkarte"], ["notiz", "Idee", 2]]);
  assert.equal(alsTafelkarte({ art: "farben" }), null);
  assert.deepEqual(ausTafelkarten("quatsch"), []);
});

test("Vorschau: passt ins Feld, leer ist null", () => {
  assert.equal(new Moodboard().vorschau(), null);
  const m = new Moodboard();
  for (let i = 0; i < 9; i++) m.anlegen("bild", { bild: B, b: 300, h: 200 + i * 40 });
  m.anlegen("farben", { farben: ["#112233", "#445566"] });
  const v = m.vorschau();
  assert.equal(v.k.length, 11);
  assert.ok(v.k.every(([, x, y, b, h]) => x >= 0 && y >= 0 && x + b <= v.b + 0.2 && y + h <= v.h + 0.2));
  assert.deepEqual(v.k.filter(([a]) => a === "farbe").map((k) => k[5]), ["#112233", "#445566"]);
});

test("Farbnamen und Farben aus einem Bild", () => {
  const n = { "#000000": "Schwarz", "#ffffff": "Weiß", "#808080": "Grau", "#34462a": "dunkles Grün", "#123a5e": "dunkles Blau", "#ffcf7d": "helles Orange", "#5c3a1e": "dunkles Braun", "#e02020": "Rot", "#b8420f": "Orange", "#8b4513": "dunkles Braun", "#e9d9c4": "helles Beige" };
  for (const [f, name] of Object.entries(n)) assert.equal(farbname(f), name, f);
  assert.equal(farbname("quatsch"), "unbekannte Farbe");
  const p = new Uint8ClampedArray(400 * 4);
  for (let i = 0; i < 400; i++) p.set(i < 200 ? [20, 60, 30, 255] : i < 300 ? [250, 240, 200, 255] : i < 390 ? [200 + (i % 3), 30, 30, 255] : [0, 0, 255, 0], i * 4);
  assert.deepEqual(wichtigste(p), ["#faf0c8", "#c91e1e", "#143c1e"]);
  assert.deepEqual(wichtigste(new Uint8ClampedArray(16)), []);
  assert.equal(mittel(new Uint8ClampedArray([0, 0, 0, 255, 100, 200, 50, 255, 9, 9, 9, 0])), "#326419");
  assert.equal(mittel(new Uint8ClampedArray(4)), null);
});
