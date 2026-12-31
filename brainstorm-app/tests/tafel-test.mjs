// Prüft den Inhalt der Tafel und das Rechnen darauf. Aufruf: npm test
import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { zuText, ausText, TEXT_MAX } from "../src/lib/blattinhalt.js";
import { Tafel, sauber, vorschau, tafelMitRahmen } from "../src/lib/tafel.js";
import * as tafelModul from "../src/lib/tafel.js";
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

// ---- Pfeile zeichnen ----
const punkte = (s) => [...s.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
const kasten = (x, y, b = 200, h = 130, mehr = {}) => ({ x, y, b, h, ...mehr });
/** Linie und Spitze müssen in dieselbe Richtung zeigen und genau aneinander stoßen. */
function pfeilPruefen(p, was) {
  assert.doesNotMatch(p.d + p.spitze, /NaN|Infinity|undefined/, was);
  const l = punkte(p.d), [e1, ziel, e2] = punkte(p.spitze), fuss = l.at(-1), vor = l.at(-2);
  const nah = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(nah(fuss, [(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2]) < 0.2, `${was}: Linie endet am Fuß der Spitze`);
  const a = Math.atan2(fuss[1] - vor[1], fuss[0] - vor[0]), b = Math.atan2(ziel[1] - fuss[1], ziel[0] - fuss[0]);
  if (nah(fuss, vor) > 3) assert.ok(Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.12, `${was}: gleiche Richtung`);
  assert.ok(nah(ziel, fuss) > 1, `${was}: Spitze ist zu sehen`);
}

test("Pfeile: Linie und Spitze passen zusammen, rundum und in jedem Abstand", () => {
  for (const form of [undefined, "kreis", "raute"]) {
    for (let grad = 0; grad < 360; grad += 7) {
      for (const weit of [0, 40, 120, 160, 215, 240, 300, 600, 5000]) {
        const w = (grad * Math.PI) / 180;
        pfeilPruefen(geo.kante(kasten(0, 0, 200, 130, { form }), kasten(Math.cos(w) * weit, Math.sin(w) * weit, 150, 90, { form })), `${form} ${grad}° ${weit}`);
      }
    }
  }
});

test("Pfeile: eng gerade, weit mit Bogen, zur Maus genau auf die Maus", () => {
  assert.doesNotMatch(geo.kante(kasten(0, 0), kasten(170, 180)).d, /C/, "versetzt und eng: gerade");
  assert.match(geo.kante(kasten(0, 0), kasten(400, 60)).d, /C/, "nebeneinander mit Platz: Bogen");
  assert.deepEqual(geo.kante(kasten(0, 0), { x: 500, y: 300, b: 0, h: 0 }).ziel, [500, 300]);
});

test("Pfeile: überdeckte Karten und Karten im Rahmen", () => {
  const a = kasten(0, 0), b = kasten(90, 70), p = geo.kante(a, b);
  for (const [x, y] of [p.von, p.ziel]) assert.ok(![a, b].some((k) => x > k.x && x < k.x + k.b && y > k.y && y < k.y + k.h), "beide Enden sind zu sehen");
  const r = kasten(0, 0, 500, 400, { art: "rahmen" }), k = kasten(60, 100);
  const hin = geo.kante(r, k), weg = geo.kante(k, r);
  assert.deepEqual([hin.von, hin.ziel], [[500, 165], [268, 165]]);
  assert.deepEqual([weg.von, weg.ziel], [[266, 165], [498, 165]]);
});

// ---- Ansatzpunkte von Hand (30.12.2026) ----
test("Ansatzpunkte: setzen, automatisch, ein Schritt zurück, umdrehen, kopieren", () => {
  const t = new Tafel(), a = t.anlegen("zettel", 0, 0), b = t.anlegen("zettel", 600, 0), c = t.anlegen("zettel", 0, 600);
  const id = t.verbinden(a, b, 0.5), p = () => t.pfeile().find((x) => x.id === id);
  assert.deepEqual(p(), { id, von: a, nach: b, vonAn: 0.5 });
  t.pfeilAnsatz(id, "nach", 2.25);
  assert.equal(p().nachAn, 2.25);
  t.zurueck();
  assert.deepEqual(p(), { id, von: a, nach: b, vonAn: 0.5 });
  t.vor();
  t.pfeilUmdrehen(id);
  assert.deepEqual(p(), { id, von: b, nach: a, vonAn: 2.25, nachAn: 0.5 });
  t.pfeilAnsatz(id, "von", null);
  assert.equal("vonAn" in p(), false);
  const ohne = t.verbinden(b, c);
  assert.equal("vonAn" in t.pfeile().find((x) => x.id === ohne), false, "ohne Angabe steht auch nichts da");
  const neu = t.einfuegen(t.ausschnitt([a, b]), [2000, 2000]);
  assert.equal(t.pfeile().filter((x) => neu.has(x.von)).length, 1);
  assert.equal(t.pfeile().find((x) => neu.has(x.von)).nachAn, 0.5);
  assert.deepEqual(new Tafel(t.inhalt()).pfeile(), t.pfeile());
});

test("Ansatzpunkte von außen: Unbrauchbares heißt automatisch", () => {
  const t = new Tafel(), a = t.anlegen("zettel", 0, 0), b = t.anlegen("zettel", 600, 0), id = t.verbinden(a, b);
  for (const v of [-0.1, 4, NaN, Infinity, "1", {}, [1], true]) {
    t.pfeilAnsatz(id, "von", v);
    assert.equal("vonAn" in t.pfeile()[0], false, String(v));
  }
  const neu = t.einfuegen({ karten: t.karten(), pfeile: [{ von: a, nach: b, vonAn: "0.5", nachAn: 99 }] });
  assert.deepEqual(Object.keys(t.pfeile().find((p) => neu.has(p.von))).sort(), ["id", "nach", "von"]);
});

test("Ansatzpunkte: Der Pfeil beginnt und endet genau dort, die Linie läuft gerade in die Spitze", () => {
  const formen = [{}, { form: "kreis" }, { form: "raute" }];
  const zahlen = (d) => d.match(/-?[\d.]+/g).map(Number);
  for (const fa of formen) for (const fb of formen) for (const [x, y] of [[500, 0], [-500, 40], [30, 400], [220, 180], [60, 40]]) {
    const a = { x: 0, y: 0, b: 200, h: 120, ...fa }, b = { x, y, b: 160, h: 160, ...fb };
    for (const [n, la] of geo.ANSAETZE) for (const lb of [null, 0.5, 1.2, 2.5, 3.8]) {
      const k = geo.kante(a, b, la, lb), wo = `${n} -> ${lb} bei ${x},${y}`;
      assert.ok(!/NaN|Infinity/.test(k.d + k.spitze), wo);
      const s = geo.randstelle(a, la).p;
      assert.ok(Math.hypot(k.von[0] - s[0], k.von[1] - s[1]) <= 6.01, `Anfang ${wo}`);
      if (lb !== null) {
        const z = geo.randstelle(b, lb).p;
        assert.ok(Math.hypot(k.ziel[0] - z[0], k.ziel[1] - z[1]) <= 10.01, `Ende ${wo}`);
      }
      // Letztes Stück der Linie und Spitze in derselben Richtung.
      const d = zahlen(k.d), [x1, y1, x2, y2] = d.slice(-4), r1 = Math.atan2(y2 - y1, x2 - x1), r2 = Math.atan2(k.ziel[1] - y2, k.ziel[0] - x2);
      assert.ok(Math.abs(Math.atan2(Math.sin(r1 - r2), Math.cos(r1 - r2))) < 0.1, `Richtung ${wo}: ${k.d}`);
    }
  }
});

test("Ansatzpunkt unter der Maus: rastet ein, sonst jede Stelle am Rand, innen automatisch; wandert mit", () => {
  const k = { x: 100, y: 100, b: 200, h: 200 };
  assert.equal(geo.lageBei(k, 203, 98, 1, false), 0.5);
  assert.equal(geo.lageBei(k, 140, 98, 1, true), 0.2);
  assert.equal(geo.lageBei(k, 170, 99, 1, false), null, "beim Anklicken nur an den Punkten");
  assert.equal(geo.lageBei(k, 170, 99, 1, true), 0.35);
  assert.equal(geo.lageBei(k, 200, 200, 1, true), null);
  assert.equal(geo.lageBei(k, 900, 200, 1, true), 1.5);
  for (const form of [undefined, "kreis", "raute"]) for (let l = 0; l < 4; l += 0.07) {
    const karte = { ...k, form }, { p } = geo.randstelle(karte, l), zurueck = geo.randstelle(karte, geo.lageBei(karte, ...p, 8, true)).p;
    assert.ok(Math.hypot(p[0] - zurueck[0], p[1] - zurueck[1]) < 4, `${form} ${l}`);
  }
  const g = geo.randstelle({ x: 0, y: 0, b: 400, h: 100 }, 0.2).p;
  assert.deepEqual(g.map(Math.round), [80, 0], "anteilig");
});

// ---- Schriftfarbe (30.12.2026) ----
test("Schriftfarbe: viele auf einmal, ein Schritt zurück, automatisch lässt nichts stehen, kopieren", () => {
  const t = new Tafel(), a = t.anlegen("zettel", 0, 0, { text: "a" }), b = t.anlegen("text", 0, 300, { text: "b" }), s = t.anlegen("strich", 0, 0, { punkte: [0, 0, 5, 5] });
  t.schriftFaerben(new Set([a, b, s, "gibtesnicht"]), 3);
  assert.deepEqual([a, b, s].map((id) => t.karte(id).schrift), [3, 3, undefined]);
  t.zurueck();
  assert.deepEqual([a, b].map((id) => "schrift" in t.karte(id)), [false, false]);
  t.vor();
  const [neu] = t.einfuegen(t.ausschnitt([a]));
  assert.equal(t.karte(neu).schrift, 3);
  t.aendern({ [a]: { f: 2 } });
  assert.equal(new Tafel(t.inhalt()).karte(a).schrift, 3, "andere Änderungen lassen sie stehen");
  t.schriftFaerben([a], 0);
  assert.equal("schrift" in t.karte(a), false);
  assert.equal(t.fremdes(), false, "darf zu Gästen");
});

test("Schriftfarbe von außen: nur Plätze aus der Liste", () => {
  for (const schrift of [0, -1, 99, 1.5, "2", "red;background:url(x)", null, {}, NaN]) assert.equal("schrift" in tafelModul.sauber({ art: "zettel", schrift }), false, String(schrift));
  assert.equal(tafelModul.sauber({ art: "form", schrift: 2 }).schrift, 2);
  assert.equal("schrift" in tafelModul.sauber({ art: "strich", punkte: [0, 0], schrift: 2 }), false);
  const t = new Tafel(), a = t.anlegen("zettel", 0, 0);
  t.schriftFaerben([a], 99);
  assert.equal("schrift" in t.karte(a), false);
});

test("Schriftfarbe: automatisch ist überall gut lesbar, Schlechtes wird gemeldet (alle Paare)", () => {
  const { FARBEN, HELLE, SCHRIFTFARBEN, schlechtLesbar, schriftVon } = tafelModul;
  const auf = (von, bis, i) => FARBEN.map(([g], f) => [g, f]).slice(von, bis).filter(([, f]) => schlechtLesbar({ art: "zettel", f, schrift: i || undefined })).map(([g]) => g).join(" ");
  const hell = SCHRIFTFARBEN.map(([n], i) => `${n}: ${auf(0, HELLE, i)}${schlechtLesbar({ art: "text", schrift: i || undefined }) ? " Tafel" : ""}`);
  const alle = FARBEN.slice(0, HELLE).map(([g]) => g).join(" ") + " Tafel";
  assert.deepEqual(hell, [
    "automatisch: ", "schwarz: ", "ziegel: lachs blau grün flieder", "dunkelgrün: ", "violett: ", "rot: lachs", "orange: " + alle, "gelb: " + alle,
    "grün: gelb lachs blau grün flieder", "türkis: gelb lachs blau grün flieder", "blau: ", "pink: lachs blau grün flieder", "weiß: " + alle, "grau: ",
  ]);
  const dunkel = SCHRIFTFARBEN.filter((_, i) => !auf(HELLE, undefined, i)).map(([n]) => n);
  assert.deepEqual(dunkel, ["automatisch", "orange", "gelb", "weiß"], "auf allen dunklen Karten gut lesbar");
  for (const [i, [n]] of SCHRIFTFARBEN.entries()) if (!dunkel.includes(n)) assert.equal(auf(HELLE, undefined, i).split(" ").length, FARBEN.length - HELLE, `${n}: Hinweis auf jeder dunklen Karte`);
  assert.deepEqual([0, HELLE].map((f) => schriftVon({ f })), [SCHRIFTFARBEN[0][1], "#ffffff"]);
  assert.equal(SCHRIFTFARBEN[0][1], /--n-text: (#\w+)/.exec(fs.readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8"))[1], "automatisch = Haupttext");
});

// ---- Text ausrichten (31.12.2026) ----
test("Ausrichten: viele auf einmal, ein Schritt zurück, das Übliche lässt nichts stehen, kopieren", () => {
  const t = new Tafel(), z = t.anlegen("zettel", 0, 0, { text: "a" }), f = t.anlegen("form", 300, 0, { text: "b" }), s = t.anlegen("strich", 0, 0, { punkte: [0, 0, 5, 5] });
  const wie = () => [z, f, s].map((id) => t.karte(id).seite);
  assert.deepEqual([z, f].map((id) => tafelModul.seiteVon(t.karte(id))), [1, 2], "Zettel links, Form mittig");
  t.textAusrichten(new Set([z, f, s, "gibtesnicht"]), 3);
  assert.deepEqual(wie(), [3, 3, undefined]);
  t.zurueck();
  assert.deepEqual(wie(), [undefined, undefined, undefined]);
  t.textAusrichten([z, f], 2);
  assert.deepEqual(wie(), [2, undefined, undefined], "bei der Form ist mittig üblich");
  const [neu] = t.einfuegen(t.ausschnitt([z]));
  assert.equal(t.karte(neu).seite, 2);
  t.textAusrichten([z, f], 1);
  assert.deepEqual(wie(), [undefined, 1, undefined]);
  assert.equal(new Tafel(t.inhalt()).karte(f).seite, 1);
  for (const n of [0, 4, -1, 1.5, "2"]) t.textAusrichten([z], n);
  assert.equal("seite" in t.karte(z), false);
  assert.equal(t.fremdes(), false, "darf zu Gästen");
});

test("Ausrichten von außen: nur Plätze aus der Liste", () => {
  for (const seite of [0, -1, 4, 1.5, "2", "left;background:url(x)", null, {}, NaN]) assert.equal("seite" in tafelModul.sauber({ art: "zettel", seite }), false, String(seite));
  assert.equal(tafelModul.sauber({ art: "rahmen", seite: 3 }).seite, 3);
  assert.equal("seite" in tafelModul.sauber({ art: "bild", bild: "0123456789abcdef", seite: 3 }), false);
});

test("Schriftfarben: alte Plätze behalten ihren Farbton", () => {
  assert.deepEqual(tafelModul.SCHRIFTFARBEN.slice(0, 5).map(([, f]) => f), ["#123a5e", "#1a1a1a", "#b8420f", "#216e4e", "#5b3cc4"]);
  assert.equal(new Set(tafelModul.SCHRIFTFARBEN.map(([n]) => n)).size, tafelModul.SCHRIFTFARBEN.length);
});

// ---- Dunkle Kartenfarben (31.12.2026) ----
test("Kartenfarben: alte Plätze bleiben, neue Formen sind weiter weiß", () => {
  const { FARBEN, HELLE, sauber } = tafelModul;
  assert.deepEqual(FARBEN.slice(0, HELLE).map(([, f]) => f), ["#fff0a8", "#ffd9c7", "#d3e9fb", "#d9efcd", "#ecdcf3", "#ffffff"]);
  assert.equal(sauber({ art: "form" }).f, 5);
  assert.equal(sauber({ art: "zettel" }).f, 0);
  assert.equal(sauber({ art: "zettel", f: 999 }).f, 5);
  const t = new Tafel(), a = t.anlegen("zettel", 0, 0, { f: 8 });
  assert.equal(new Tafel(t.inhalt()).karte(a).f, 8);
});

test("Schriftfarbe: Text ohne Hintergrund wird mit der Karte darunter verglichen", () => {
  const t = new Tafel(), dunkel = t.anlegen("zettel", 0, 0, { f: 6 }), text = t.anlegen("text", 20, 20, { text: "Titel" });
  const schlecht = () => tafelModul.schlechtLesbar(t.karte(text), t.karten());
  assert.equal(schlecht(), true, "dunkle Schrift auf dunkler Karte");
  t.schriftFaerben([text], 12);
  assert.equal(schlecht(), false, "weiß ist dort gut");
  t.aendern({ [dunkel]: { f: 0 } });
  assert.equal(schlecht(), true, "weiß auf Gelb");
  t.schriftFaerben([text], 0);
  t.aendern({ [dunkel]: { f: 6 } });
  t.nachVorn(new Set([dunkel]));
  assert.equal(schlecht(), false, "die Karte liegt darüber, nicht darunter");
  t.verschieben(new Set([text]), 2000, 0);
  assert.equal(schlecht(), false, "leere Tafel");
});
