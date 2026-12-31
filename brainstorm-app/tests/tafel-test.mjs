// Prüft den Inhalt der Tafel und das Rechnen darauf. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { zuText, ausText, TEXT_MAX } from "../src/lib/blattinhalt.js";
import { Tafel, sauber, vorschau, tafelMitRahmen } from "../src/lib/tafel.js";
import * as geo from "../src/lib/geometrie.js";

const ids = (...a) => new Set(a);

test("anlegen, speichern, laden: alles ist wieder da", () => {
  const t = new Tafel();
  const a = t.anlegen("zettel", 10.4, 20, { text: "Wald statt Bühne 🌲", f: 2 });
  const b = t.anlegen("form", 300, 20, { form: "raute" });
  const s = t.anlegen("strich", 0, 0, { punkte: [1, 2, 3.5, 4], b: 9, h: 9, dicke: 8 });
  t.verbinden(a, b);
  const n = new Tafel(t.inhalt());
  assert.deepEqual(n.karten(), t.karten());
  assert.deepEqual(n.pfeile().map((p) => [p.von, p.nach]), [[a, b]]);
  assert.deepEqual([n.karte(a).x, n.karte(a).text, n.karte(b).form, n.karte(s).punkte.length], [10, "Wald statt Bühne 🌲", "raute", 4]);
  assert.equal(n.kannZurueck(), false, "Laden ist kein Schritt zum Rückgängigmachen");
});

test("Base64 hält auch große Daten aus; Kaputtes wirft", () => {
  const b = Uint8Array.from({ length: 100000 }, (_, i) => i % 256);
  assert.deepEqual(ausText(zuText(b)), b);
  assert.throws(() => new Tafel("%%%"));
  assert.throws(() => new Tafel(btoa("quatsch, kein Yjs")));
});

test("Rückgängig und Wiederholen, ein Schritt je Handlung", () => {
  const t = new Tafel();
  const a = t.anlegen("zettel", 0, 0), b = t.anlegen("zettel", 300, 0);
  t.verbinden(a, b);
  t.verschieben(ids(a, b), 5, 5);
  t.loeschen([a]);
  assert.deepEqual([t.karten().length, t.pfeile().length], [1, 0]);
  t.zurueck();
  assert.deepEqual([t.karten().length, t.pfeile().length, t.karte(a).x], [2, 1, 5]);
  t.zurueck();
  assert.deepEqual([t.karte(a).x, t.karte(b).x], [0, 300]);
  t.zurueck();
  assert.equal(t.pfeile().length, 0);
  t.vor();
  t.vor();
  assert.deepEqual([t.pfeile().length, t.karte(a).x], [1, 5]);
  for (let i = 0; i < 4; i++) t.zurueck();
  assert.deepEqual([t.karten().length, t.kannZurueck(), t.kannVor()], [0, false, true]);
});

test("Text tippen ist ein einziger Schritt und ersetzt nur den geänderten Teil", () => {
  const t = new Tafel();
  const a = t.anlegen("zettel", 0, 0);
  ["W", "Wa", "Wald", "Wald am See"].forEach((s, i) => t.text(a, s, i > 0));
  t.text(a, "Wald beim See");
  assert.equal(t.karte(a).text, "Wald beim See");
  t.zurueck();
  assert.equal(t.karte(a).text, "Wald am See");
  t.zurueck();
  assert.equal(t.karte(a).text, "");
  t.text(a, "x".repeat(TEXT_MAX + 50));
  assert.equal(t.karte(a).text.length, TEXT_MAX);
  t.text(a, "aaa");
  t.text(a, "aa");
  assert.equal(t.karte(a).text, "aa");
});

test("zwei Stände lassen sich verlustfrei zusammenführen (Grundlage fürs Teilen)", () => {
  const start = new Tafel();
  const a = start.anlegen("zettel", 0, 0, { text: "Licht" });
  const eins = new Tafel(start.inhalt()), zwei = new Tafel(start.inhalt());
  eins.text(a, "Kaltes Licht");
  zwei.text(a, "Licht aus Taschenlampen");
  zwei.verschieben(ids(a), 50, 0);
  const d = new Y.Doc();
  Y.applyUpdate(d, ausText(eins.inhalt()));
  Y.applyUpdate(d, ausText(zwei.inhalt()));
  const z = new Tafel(zuText(Y.encodeStateAsUpdate(d)));
  assert.deepEqual([z.karte(a).text, z.karte(a).x], ["Kaltes Licht aus Taschenlampen", 50]);
});

test("Pfeile: nicht doppelt, nicht zu sich selbst, umdrehbar", () => {
  const t = new Tafel();
  const a = t.anlegen("zettel", 0, 0), b = t.anlegen("zettel", 300, 0);
  const p = t.verbinden(a, b);
  assert.equal(t.verbinden(a, b), null);
  assert.equal(t.verbinden(a, a), null);
  assert.equal(t.verbinden(a, "weg"), null);
  t.pfeilUmdrehen(p);
  assert.deepEqual(t.pfeile(), [{ id: p, von: b, nach: a }]);
  t.pfeilLoeschen(p);
  assert.equal(t.pfeile().length, 0);
});

test("Bilder: Kennung wird geprüft, verdoppelte zählen einmal, gelöschte nicht", () => {
  const t = new Tafel(), B = "0123456789abcdef";
  const a = t.anlegen("bild", 0, 0, { bild: B, b: 360, h: 240, text: "Waldrand" });
  t.einfuegen(t.ausschnitt(ids(a)));
  assert.deepEqual([t.karten().length, t.bilder()], [2, [B]]);
  assert.deepEqual(new Tafel(t.inhalt()).karte(a), t.karte(a));
  for (const bild of [undefined, "", "../../geheim", B.toUpperCase(), B + "0"]) assert.throws(() => t.anlegen("bild", 0, 0, { bild }));
  t.loeschen(t.karten().map((k) => k.id));
  assert.deepEqual(t.bilder(), []);
  t.zurueck();
  assert.deepEqual(t.bilder(), [B]);
});

test("Reihenfolge: Rahmen unten, Neues oben, nach vorn holen", () => {
  const t = new Tafel();
  const a = t.anlegen("zettel", 0, 0), b = t.anlegen("zettel", 0, 0), r = t.anlegen("rahmen", 0, 0);
  assert.deepEqual(t.karten().map((k) => k.id), [r, a, b]);
  t.nachVorn(ids(a));
  assert.deepEqual(t.karten().map((k) => k.id), [r, b, a]);
});

test("Rahmen nehmen ihren Inhalt mit, auch verschachtelt beim Kopieren", () => {
  const t = new Tafel();
  const r = t.anlegen("rahmen", 0, 0), a = t.anlegen("zettel", 20, 20), b = t.anlegen("zettel", 900, 0);
  t.verbinden(a, b);
  t.verbinden(r, a);
  assert.deepEqual(geo.mitInhalt(t.karten(), ids(r)), ids(r, a));
  const neu = t.einfuegen(t.ausschnitt(ids(r)), { x: 1000, y: 1000 });
  assert.equal(neu.size, 2);
  assert.deepEqual(t.karten().filter((k) => neu.has(k.id)).map((k) => [k.art, k.x, k.y]), [["rahmen", 1000, 1000], ["zettel", 1020, 1020]]);
  assert.equal(t.pfeile().length, 3, "nur der Pfeil innerhalb kommt mit");
  t.zurueck();
  assert.equal(t.karten().length, 3);
});

test("Einfügen aus der Zwischenablage: Fremdes wird geprüft und begrenzt", () => {
  const t = new Tafel();
  assert.equal(t.einfuegen(null).size, 0);
  assert.equal(t.einfuegen({ karten: "x" }).size, 0);
  const n = t.einfuegen({ karten: [{ id: "1", art: "zettel", x: 1e99, y: NaN, b: -5, h: 1e9, text: { a: 1 }, f: 99, boese: "<img>" }, { id: "2", art: "gibtsnicht" }, { id: "3", art: "strich", punkte: ["a"] }], pfeile: [{ von: "1", nach: "2" }, null] });
  assert.equal(n.size, 1);
  const k = t.karte([...n][0]);
  assert.equal("boese" in k, false);
  assert.deepEqual([k.b, k.h, k.f, typeof k.text, Number.isFinite(k.x + k.y)], [1, 20000, 5, "string", true]);
  assert.equal(sauber({ art: "constructor" }), null);
});

test("Karten aus neueren Versionen bleiben erhalten, auch wenn sie nicht gezeigt werden", () => {
  const d = new Y.Doc(), m = new Y.Map();
  m.set("art", "hologramm");
  d.getMap("karten").set("h1", m);
  const t = new Tafel(zuText(Y.encodeStateAsUpdate(d)));
  t.anlegen("zettel", 0, 0);
  assert.equal(t.karten().length, 1);
  const e = new Y.Doc();
  Y.applyUpdate(e, ausText(t.inhalt()));
  assert.equal(e.getMap("karten").get("h1").get("art"), "hologramm");
});

test("2000 Karten: laden, verschieben, speichern in unter zwei Sekunden", () => {
  const t = new Tafel();
  t.einfuegen({ karten: Array.from({ length: 2000 }, (_, i) => ({ id: String(i), art: "zettel", x: i * 10, y: i, text: `Idee ${i}` })) }, { x: 0, y: 0 });
  const s = performance.now(), n = new Tafel(t.inhalt());
  n.verschieben(new Set(n.karten().map((k) => k.id)), 5, 5);
  assert.equal(n.karten().length, 2000);
  assert.ok(n.inhalt().length < 1e6, `Größe ${n.inhalt().length}`);
  assert.ok(performance.now() - s < 2000);
});

test("Zoomen hält den Punkt unter der Maus fest und bleibt in den Grenzen", () => {
  const v = { x: 30, y: -20, z: 1 }, n = geo.zoomen(v, 1.7, 400, 300);
  for (const s of [v, n]) assert.ok(Math.abs((400 - s.x) / s.z - 370) < 1e-9);
  assert.equal(geo.zoomen(v, 1000, 0, 0).z, geo.ZOOM_MAX);
  assert.equal(geo.zoomen(v, 1e-9, 0, 0).z, geo.ZOOM_MIN);
  const a = geo.allesZeigen({ x: 0, y: 0, b: 2000, h: 100 }, 1200, 800, { links: 100, oben: 60, rechts: 20, unten: 20 });
  assert.ok(Math.abs(a.x - 100) < 1 && Math.abs(a.x + 2000 * a.z - 1180) < 1);
});

test("Ausrichten", () => {
  const k = [{ id: "a", x: 0, y: 5, b: 100, h: 50 }, { id: "b", x: 150, y: 0, b: 50, h: 50 }, { id: "c", x: 400, y: 9, b: 100, h: 50 }];
  assert.deepEqual(Object.values(geo.ausrichten(k, "links")).map((o) => o.x), [0, 0, 0]);
  assert.deepEqual(Object.values(geo.ausrichten(k, "oben")).map((o) => o.y), [0, 0, 0]);
  assert.deepEqual(Object.values(geo.ausrichten(k, "verteilen")).map((o) => o.x), [0, 225, 400]);
  assert.deepEqual(geo.ausrichten([], "links"), {});
});

test("Ausrichten: Rahmen nehmen ihren Inhalt mit, der Inhalt bleibt an seinem Platz darin", () => {
  const k = [{ id: "r", art: "rahmen", x: 50, y: 0, b: 300, h: 300 }, { id: "i", art: "zettel", x: 60, y: 20, b: 50, h: 50 }, { id: "z", art: "zettel", x: 10, y: 400, b: 50, h: 50 }];
  const soll = { r: { x: 10, y: 0 }, i: { x: 20, y: 20 }, z: { x: 10, y: 400 } };
  assert.deepEqual(geo.ausrichtenMitInhalt(k, ids("r", "z"), "links"), soll);
  assert.deepEqual(geo.ausrichtenMitInhalt(k, ids("r", "i", "z"), "links"), soll);
});

test("Striche: Ort, Größe und Form", () => {
  const s = geo.strichKarte([100, 100, 150, 120, 200, 90], 6);
  assert.deepEqual([s.x, s.y, s.b, s.h], [94, 84, 112, 42]);
  assert.deepEqual(s.punkte, [6, 16, 56, 36, 106, 6]);
  assert.match(geo.strichPfad(s.punkte, 6), /^M[\d.-]+ [\d.-]+Q.*Z$/);
  assert.match(geo.strichPfad([5, 5], 6), /^M/, "ein Tupfer ist auch ein Strich");
});

test("Vorschau: klein, ohne Text, leere Tafel ohne Vorschau", () => {
  assert.equal(vorschau([]), null);
  const v = tafelMitRahmen(["Geheim"]).vorschau;
  assert.ok(!JSON.stringify(v).includes("Geheim"));
  const [, x, y, b, h] = v.k[0];
  assert.ok(x >= 0 && y >= 0 && x + b <= v.b && y + h <= v.h);
});

test("Kaputtes von außen: Das Blatt bleibt zu öffnen und zu bearbeiten", () => {
  const GIFT = { toString: 1, valueOf: 1 }; // lässt sich nicht in Text umwandeln
  const t = new Tafel(), eigen = t.anlegen("zettel", 0, 0, { text: "Eigenes" });
  const d = new Y.Doc(), karte = (f) => Object.entries(f).reduce((m, [k, v]) => (m.set(k, v), m), new Y.Map());
  Y.applyUpdate(d, ausText(t.inhalt()));
  d.getMap("pfeile").set("p", "kein Eintrag");
  const k = d.getMap("karten");
  k.set("a", karte({ art: "zettel", text: GIFT }));
  k.set("b", karte({ art: "bild", bild: "0123456789abcdef", quelle: GIFT, rechte: GIFT }));
  k.set("c", karte({ art: GIFT }));
  k.set("d", karte({ art: "zettel", text: "nur ein Wort" }));
  k.set("e", karte({ art: "bild", bild: GIFT }));
  t.dazu(Y.encodeStateAsUpdate(d)); // so kommt es live in ein offenes Blatt
  for (const x of [t, new Tafel(t.inhalt())]) {
    assert.deepEqual(x.karten().map((y) => y.id).sort(), ["a", "b", "d", eigen].sort());
    assert.deepEqual(x.pfeile(), []);
    x.text("d", "geändert");
    x.verbinden("d", eigen);
    assert.equal(x.karte("d").text, "geändert");
    x.loeschen(["a", "b", "d"]);
    assert.deepEqual(x.karten().map((y) => y.text), ["Eigenes"]);
  }
});

test("Vorschau: eine Karte weit draußen macht den Rest nicht unsichtbar", () => {
  const t = new Tafel();
  for (let i = 0; i < 3; i++) t.anlegen("zettel", i * 260, 0, { text: "x" });
  const vorher = t.vorschau();
  t.anlegen("zettel", 1e6, -1e6, { text: "weit weg" });
  assert.deepEqual(t.vorschau(), vorher);
  const zwei = new Tafel();
  zwei.anlegen("zettel", 0, 0, { text: "x" });
  zwei.anlegen("zettel", 1e6, 0, { text: "x" });
  assert.ok(zwei.vorschau().k.length >= 1);
});

test("Unlesbare Karten: werden gezählt, bleiben gespeichert, ihr Bild bleibt, und Karten anderer verschwinden nicht", () => {
  const t = new Tafel(), a = t.anlegen("zettel", 0, 0, { text: "Von Mira" }), b = t.anlegen("bild", 0, 0, { bild: "0123456789abcdef", text: "Von Jo" });
  assert.equal(t.unlesbar(), 0);
  const d = new Y.Doc();
  Y.applyUpdate(d, ausText(t.inhalt()));
  d.getMap("karten").get(b).set("art", { toString: 1 }); // beschädigt eine gültige Bildkarte
  d.getMap("karten").set("neu", new Y.Map([["art", "gibt es erst später"]]));
  t.dazu(Y.encodeStateAsUpdate(d));
  const neu = new Tafel(t.inhalt());
  for (const x of [t, neu]) {
    assert.equal(x.unlesbar(), 2);
    assert.deepEqual(x.karten().map((k) => k.id), [a]);
    assert.deepEqual(x.bilder(), ["0123456789abcdef"], "die Bilddatei wird nicht weggeräumt");
  }
  // Wird die Karte wieder heil, ist sie mit allem wieder da.
  d.getMap("karten").get(b).set("art", "bild");
  t.dazu(Y.encodeStateAsUpdate(d));
  assert.deepEqual([t.unlesbar(), t.karte(b).text, t.karten().length], [1, "Von Jo", 2]);
  t.loeschen(["neu"]);
  assert.equal(t.unlesbar(), 0);
});
