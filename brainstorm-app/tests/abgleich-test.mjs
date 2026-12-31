// Zusammenführen geteilter Projekte (src/lib/abgleich.js): zwei Rechner,
// gleichzeitig geändert, nichts geht verloren. Ohne Netz. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as bs from "../src/lib/brainstorm.js";
import * as Y from "yjs";
import { KERNE, ProjektAngaben, uebernehmen, zusammenfuehren } from "../src/lib/abgleich.js";
import { ausText, zuText } from "../src/lib/blattinhalt.js";
import { Leute } from "../src/lib/leute.js";
import { Moodboard } from "../src/lib/moodboard.js";
import { Tafel } from "../src/lib/tafel.js";
import { BLAETTER_MAX, standPaket, standLesen } from "../src/lib/teilen.js";

const T = "2026-12-26T10:00:00.000Z";
const SPAETER = "2026-12-26T11:00:00.000Z";

/** Ein Rechner: sein Projekt und sein gemerktes Angaben-Dokument. */
class Rechner {
  constructor(projekt, angaben) {
    this.projekt = projekt;
    this.angaben = angaben;
  }
  /** Was dieser Rechner auf den Server legen würde (einmal durch JSON, wie beim Verschließen). */
  stand() {
    const a = new ProjektAngaben(this.angaben);
    a.ausProjekt(this.projekt);
    this.angaben = a.inhalt();
    const { kopf, teile } = standPaket(this.projekt, this.angaben);
    return standLesen(JSON.parse(JSON.stringify(kopf)), teile);
  }
  holen(...staende) {
    const r = zusammenfuehren(this.projekt, this.angaben, staende, SPAETER);
    this.projekt = r.projekt;
    this.angaben = r.angaben;
    return r.geaendert;
  }
  tafel = (i = 0) => new Tafel(this.projekt.blaetter[i].inhalt);
  aendern(i, tun) {
    const t = this.tafel(i);
    tun(t);
    this.projekt = { ...this.projekt, blaetter: this.projekt.blaetter.map((b, j) => (j === i ? { ...b, inhalt: t.inhalt() } : b)) };
  }
  blaetter = (fn) => (this.projekt = { ...this.projekt, blaetter: fn(this.projekt.blaetter) });
  sicht = () => ({ name: this.projekt.name, blaetter: this.projekt.blaetter.map(({ id, art, name, inhalt }) => ({ id, art, name, texte: art === "tafel" ? new Tafel(inhalt).karten().map((k) => k.text).sort() : [] })) });
}

/** A teilt ein Projekt, B hat es übernommen. */
function zwei() {
  const d = bs.projektAnlegen(bs.neueOrganisation("Kollektiv", T, "0.1.0"), "Sturm", "buehne", T).daten;
  const a = new Rechner(d.projekte[0]);
  const i = a.projekt.blaetter.findIndex((b) => b.art === "tafel");
  a.blaetter((l) => [l[i], ...l.filter((_, j) => j !== i)]);
  a.aendern(0, (t) => t.anlegen("zettel", 0, 0, { text: "Anfang" }));
  const s = a.stand();
  const u = uebernehmen(a.projekt.id, [s], T);
  return { a, b: new Rechner(u.projekt, u.angaben) };
}
function abgleichen(a, b) {
  const [sa, sb] = [a.stand(), b.stand()];
  a.holen(sb);
  b.holen(sa);
  assert.deepEqual(a.sicht(), b.sicht(), "beide sehen dasselbe");
}

test("ein neuer Rechner übernimmt das ganze Projekt", () => {
  const { a, b } = zwei();
  assert.deepEqual(b.sicht(), a.sicht());
  assert.equal(b.projekt.name, "Sturm");
  assert.ok(b.projekt.blaetter[0].vorschau, "die Vorschau rechnet jeder Rechner selbst");
});

test("Übernehmen ändert bei den anderen nichts, auch nicht den Namen (50 Versuche, Yjs würfelt)", () => {
  for (let i = 0; i < 50; i++) {
    const { a, b } = zwei();
    const vorher = a.sicht();
    a.holen(b.stand());
    assert.deepEqual(a.sicht(), vorher);
  }
});

test("leere oder kaputte Projekte werden nicht übernommen", () => {
  const leer = { angaben: new Uint8Array([0, 0]), blaetter: new Map(), leute: null };
  assert.throws(() => uebernehmen("abc", [leer], T), /leer oder beschädigt/);
  assert.throws(() => uebernehmen("abc", [], T), /leer oder beschädigt/);
  assert.throws(() => uebernehmen("../x", [zwei().a.stand()], T), /leer oder beschädigt/);
});

test("beide schreiben gleichzeitig auf dieselbe Tafel: beides bleibt", () => {
  const { a, b } = zwei();
  a.aendern(0, (t) => t.anlegen("zettel", 10, 10, { text: "von A" }));
  b.aendern(0, (t) => t.anlegen("zettel", 20, 20, { text: "von B" }));
  abgleichen(a, b);
  for (const w of ["Anfang", "von A", "von B"]) assert.ok(a.sicht().blaetter[0].texte.includes(w), w);
});

test("gelöschte Karten kommen nicht zurück", () => {
  const { a, b } = zwei();
  a.aendern(0, (t) => t.loeschen([t.karten().find((k) => k.text === "Anfang").id]));
  abgleichen(a, b);
  abgleichen(a, b);
  assert.ok(!b.sicht().blaetter[0].texte.includes("Anfang"));
});

test("A benennt um, B löscht ein anderes Blatt und legt eins an: alles kommt an", () => {
  const { a, b } = zwei();
  const weg = b.projekt.blaetter[1].id;
  a.projekt = { ...a.projekt, name: "Der Sturm" };
  a.blaetter((l) => l.map((x, i) => (i === 0 ? { ...x, name: "Ideen A" } : x)));
  b.blaetter((l) => [...l.filter((x) => x.id !== weg), { id: "neublatt", art: "moodboard", name: "Farben" }]);
  abgleichen(a, b);
  assert.equal(b.projekt.name, "Der Sturm");
  assert.equal(b.projekt.blaetter[0].name, "Ideen A");
  assert.ok(!a.projekt.blaetter.some((x) => x.id === weg));
  assert.ok(a.projekt.blaetter.some((x) => x.id === "neublatt"));
});

test("Löschen gewinnt gegen gleichzeitiges Ändern", () => {
  const { a, b } = zwei();
  const weg = a.projekt.blaetter[0].id;
  a.blaetter((l) => l.slice(1));
  b.aendern(0, (t) => t.anlegen("zettel", 5, 5, { text: "zu spät" }));
  abgleichen(a, b);
  assert.ok(!b.projekt.blaetter.some((x) => x.id === weg));
});

test("löschen beide verschiedene Blätter, bleibt trotzdem eins übrig und beide einigen sich", () => {
  const { a, b } = zwei();
  a.blaetter((l) => l.slice(0, 2));
  abgleichen(a, b);
  a.blaetter((l) => l.slice(0, 1));
  b.blaetter((l) => l.slice(1));
  const [sa, sb] = [a.stand(), b.stand()];
  a.holen(sb);
  b.holen(sa);
  assert.ok(a.projekt.blaetter.length >= 1 && b.projekt.blaetter.length >= 1);
  abgleichen(a, b);
});

test("Personen und Räume laufen zusammen", () => {
  const { a, b } = zwei();
  for (const [r, name] of [[a, "Ada"], [b, "Ben"]]) {
    const l = new Leute(r.projekt.leute?.inhalt);
    l.anlegen("person", name);
    r.projekt = { ...r.projekt, leute: { inhalt: l.inhalt() } };
  }
  abgleichen(a, b);
  for (const r of [a, b]) assert.deepEqual(new Leute(r.projekt.leute.inhalt).personen().map((p) => p.text).sort(), ["Ada", "Ben"]);
});

test("nichts Neues heißt: nichts geändert, auch nicht das Datum", () => {
  const { a, b } = zwei();
  abgleichen(a, b);
  const vorher = b.projekt;
  assert.equal(b.holen(a.stand()), false);
  assert.equal(b.projekt.geaendert_am, vorher.geaendert_am);
});

test("die Reihenfolge der Stände ist egal, dreimal dasselbe schadet nicht", () => {
  const { a, b } = zwei();
  const c = new Rechner(structuredClone(a.projekt), a.angaben);
  a.aendern(0, (t) => t.anlegen("zettel", 1, 1, { text: "A" }));
  b.aendern(0, (t) => t.anlegen("zettel", 2, 2, { text: "B" }));
  const [sa, sb] = [a.stand(), b.stand()];
  const d = new Rechner(structuredClone(c.projekt), c.angaben);
  c.holen(sa, sb);
  d.holen(sb);
  d.holen(sa, sb, sa);
  assert.deepEqual(c.sicht(), d.sicht());
});

test("Eigenes bleibt eigen: Archiv und Teilen-Einstellung kommen nicht von anderen", () => {
  const { a, b } = zwei();
  b.projekt = { ...b.projekt, archiviert: true, teilen: { art: "team" } };
  a.projekt = { ...a.projekt, name: "Neu" };
  abgleichen(a, b);
  assert.equal(b.projekt.archiviert, true);
  assert.deepEqual(b.projekt.teilen, { art: "team" });
  assert.equal("teilen" in a.projekt, false);
});

test("kaputte fremde Daten: Fehler, und das eigene Projekt bleibt, wie es war", () => {
  const { a, b } = zwei();
  const vorher = structuredClone(b.projekt);
  const s = a.stand();
  assert.throws(() => b.holen({ ...s, angaben: new Uint8Array([9, 9, 9, 9]) }));
  assert.throws(() => b.holen({ ...s, blaetter: new Map([[b.projekt.blaetter[0].id, new Uint8Array([255, 1, 2, 3])]]) }));
  assert.deepEqual(b.projekt, vorher);
});

// ---- Blätter aus einer neueren Fassung (30.12.2026) ----
// Die „neue“ Fassung kennt eine Blatt-Art mehr. Nachgespielt, indem die Art nur
// für ihre eigenen Schritte eingetragen ist.
class Neu extends Moodboard {}
const alsNeu = (fn) => {
  bs.BLATT_ARTEN.storyboard = "Storyboard";
  KERNE.storyboard = Neu;
  try {
    return fn();
  } finally {
    delete bs.BLATT_ARTEN.storyboard;
    delete KERNE.storyboard;
  }
};
const BILD = "0123456789abcdef";
const mitBild = (inhalt, text) => {
  const m = new Neu(inhalt);
  m.anlegen("bild", { bild: BILD, b: 4, h: 3, text });
  return { inhalt: m.inhalt(), bilder: m.bilder() };
};
const storyTexte = (b) => new Neu(b.inhalt).karten().map((k) => k.text).sort();
/** A hat die neue Fassung und legt an zweiter Stelle ein Storyboard an, B hat die alte. */
function neuUndAlt() {
  const { a, b } = zwei();
  alsNeu(() => a.blaetter((l) => [l[0], { id: "story", art: "storyboard", name: "Bilder 1", ...mitBild(undefined, "eins") }, ...l.slice(1)]));
  return { a, b };
}
function hinUndHer(a, b) {
  const sa = alsNeu(() => a.stand()), sb = b.stand();
  alsNeu(() => a.holen(sb));
  b.holen(sa);
}
const ids = (r) => r.projekt.blaetter.map((b) => b.id);

test("neuere Fassung: Ein unbekanntes Blatt überlebt viele Abgleiche, samt Platz, Namen und Inhalt", () => {
  const { a, b } = neuUndAlt(), reihe = ids(a);
  for (let i = 0; i < 6; i++) {
    b.aendern(0, (t) => t.anlegen("zettel", i, i, { text: `B${i}` }));
    b.projekt = { ...b.projekt, name: `Sturm ${i}` };
    if (i === 2) alsNeu(() => a.blaetter((l) => l.map((x) => (x.id === "story" ? { ...x, name: "Bilder 2", ...mitBild(x.inhalt, "zwei") } : x))));
    hinUndHer(a, b);
    assert.deepEqual(ids(a), reihe);
    assert.ok(!ids(b).includes("story"), "wird nicht als Blatt gezeigt");
    assert.deepEqual(b.projekt.unbekannt.map((u) => u.id), ["story"]);
  }
  hinUndHer(a, b);
  const u = b.projekt.unbekannt[0];
  assert.deepEqual([u.name, u.nach, u.bilder, storyTexte(u)], ["Bilder 2", reihe[0], [BILD], ["eins", "zwei"]]);
  assert.deepEqual(storyTexte(a.projekt.blaetter[1]), ["eins", "zwei"]);
  assert.ok(a.tafel(0).karten().some((k) => k.text === "B5"));
  // Danach ist Ruhe.
  const sb = b.stand();
  assert.equal(alsNeu(() => a.holen(sb)), false);
  assert.equal(b.holen(alsNeu(() => a.stand())), false);
});

test("neuere Fassung: Die alte löscht, ordnet und legt Bekanntes an, das Unbekannte bleibt", () => {
  const { a, b } = neuUndAlt();
  hinUndHer(a, b);
  b.blaetter((l) => [...l.slice(1), { id: "dazu", art: "tafel", name: "Neu" }]); // auch das Blatt davor ist weg
  hinUndHer(a, b);
  hinUndHer(a, b);
  assert.ok(ids(a).includes("story") && ids(a).includes("dazu"));
  assert.equal(ids(a).length, b.projekt.blaetter.length + 1);
});

test("neuere Fassung: Löscht sie ihr Blatt selbst, ist es auch bei der alten weg und kommt nicht wieder", () => {
  const { a, b } = neuUndAlt();
  hinUndHer(a, b);
  alsNeu(() => a.blaetter((l) => l.filter((x) => x.id !== "story")));
  for (let i = 0; i < 3; i++) hinUndHer(a, b);
  assert.equal("unbekannt" in b.projekt, false);
  assert.ok(!ids(a).includes("story"));
});

test("neuere Fassung: Kennt nur die alte noch den Inhalt, gibt sie ihn weiter – auch an Dritte und mit neuen Angaben", () => {
  const { a, b } = neuUndAlt();
  hinUndHer(a, b);
  const sb = b.stand(), ganzNeu = new Rechner(b.projekt).stand();
  const c = alsNeu(() => uebernehmen(b.projekt.id, [sb], T)).projekt;
  assert.deepEqual(c.blaetter.map((x) => x.id), ids(a));
  assert.deepEqual(storyTexte(c.blaetter[1]), ["eins"]);
  // Neu geteilt (zum Beispiel als eigene Kopie): Das Angaben-Dokument entsteht neu.
  const d = alsNeu(() => uebernehmen(b.projekt.id, [ganzNeu], T)).projekt;
  assert.deepEqual(d.blaetter.map((x) => x.id), ids(a));
});

test("neuere Fassung: Nach dem Update steht das Blatt an seinem Platz, auch aus einer Sicherung", () => {
  const { a, b } = neuUndAlt();
  hinUndHer(a, b);
  const datei = JSON.stringify({ ...bs.neueOrganisation("K", T, "0"), projekte: [b.projekt] });
  assert.ok(bs.normalisieren(JSON.parse(datei)).projekte[0].unbekannt, "ohne Update bleibt es aufbewahrt");
  assert.ok(bs.bilderIn(JSON.parse(datei)).has(BILD), "sein Bild wird nicht weggeräumt");
  const p = alsNeu(() => bs.normalisieren(JSON.parse(datei))).projekte[0];
  assert.equal("unbekannt" in p, false);
  assert.deepEqual(p.blaetter.map((x) => x.id), ids(a));
  b.projekt = p;
  assert.equal(alsNeu(() => b.holen(a.stand())), false, "nichts geht hin und her");
  assert.equal(alsNeu(() => a.holen(b.stand())), false);
});

test("neuere Fassung: Ein Projekt nur mit Unbekanntem lässt sich holen und bleibt heil", () => {
  const a = neuUndAlt().a;
  alsNeu(() => a.blaetter((l) => l.filter((x) => x.id === "story")));
  const u = uebernehmen(a.projekt.id, [alsNeu(() => a.stand())], T), b = new Rechner(u.projekt, u.angaben);
  assert.deepEqual([b.projekt.blaetter.length, b.projekt.unbekannt.length], [0, 1]);
  for (let i = 0; i < 3; i++) hinUndHer(a, b);
  assert.deepEqual(ids(a), ["story"]);
});

test("neuere Fassung: unbekannte Karten und Zusatzfelder überleben, was die alte Fassung ändert", () => {
  const { a, b } = zwei();
  const auf = (r, fn) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, ausText(r.projekt.blaetter[0].inhalt));
    fn(doc);
    r.blaetter((l) => l.map((x, i) => (i ? x : { ...x, inhalt: zuText(Y.encodeStateAsUpdate(doc)) })));
  };
  const id = a.tafel().karten()[0].id;
  auf(a, (d) => {
    d.getMap("karten").get(id).set("spaeter", "x");
    const m = new Y.Map();
    m.set("art", "hologramm");
    d.getMap("karten").set("holo", m);
    d.getMap("schichten").set("s", 1);
  });
  abgleichen(a, b);
  for (let i = 0; i < 3; i++) {
    b.aendern(0, (t) => t.anlegen("zettel", i, 0, { text: "B" }));
    b.aendern(0, (t) => t.text(id, `Text ${i}`));
    a.holen(b.stand());
    b.holen(a.stand());
  }
  auf(a, (d) => assert.deepEqual([d.getMap("karten").get(id).get("spaeter"), d.getMap("karten").get("holo").get("art"), d.getMap("schichten").get("s")], ["x", "hologramm", 1]));
  assert.ok(a.tafel().fremdes() && b.tafel().fremdes());
  assert.equal(zwei().a.tafel().fremdes(), false);
});

test("neuere Fassung: Auch für Unbekanntes gelten Grenzen", () => {
  const { a, b } = zwei();
  alsNeu(() => a.blaetter((l) => [...l, ...Array.from({ length: BLAETTER_MAX }, (_, i) => ({ id: `s${i}`, art: "storyboard", name: `S${i}` }))]));
  assert.throws(() => b.holen(alsNeu(() => a.stand())), /beschädigt|zu viele/);
  const { a: c, b: d } = neuUndAlt(), s = alsNeu(() => c.stand());
  assert.throws(() => d.holen({ ...s, blaetter: new Map([["story", new Uint8Array([255, 1, 2, 3])]]) }), undefined, "kaputter Inhalt");
});
