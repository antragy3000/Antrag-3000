// Zusammenführen geteilter Projekte (src/lib/abgleich.js): zwei Rechner,
// gleichzeitig geändert, nichts geht verloren. Ohne Netz. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as bs from "../src/lib/brainstorm.js";
import { ProjektAngaben, uebernehmen, zusammenfuehren } from "../src/lib/abgleich.js";
import { Leute } from "../src/lib/leute.js";
import { Tafel } from "../src/lib/tafel.js";
import { standPaket, standLesen } from "../src/lib/teilen.js";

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
