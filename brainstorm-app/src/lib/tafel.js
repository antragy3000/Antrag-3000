// Inhalt einer Tafel – reine Logik ohne Fenster, mit `npm test` prüfbar.
// Speichern, Rückgängig und Textänderungen erledigt blattinhalt.js (Yjs).
//
// Aufbau im Yjs-Dokument (Datenstufe 1, bleibt auf dem Computer):
//   karten: Kennung -> {art, x, y, b, h, z, text, f, form, dicke, punkte, bild, quelle, rechte}
//   (bild = Kennung der Bilddatei; text ist dort die Beschreibung)
//   pfeile: Kennung -> {von, nach}
// Ein gezeichneter Strich ist auch eine Karte: So lässt er sich genauso
// auswählen, verschieben, kopieren und löschen.
import * as Y from "yjs";
import { Blattinhalt, bildAngaben, textSauber, zahl } from "./blattinhalt.js";
import { neueId } from "./kennung.js";
import { grenzen, mitInhalt } from "./geometrie.js";

/** Arten von Karten mit Anfangsgröße. Andere (aus neueren Versionen) bleiben erhalten, werden aber nicht gezeigt. */
export const ARTEN = {
  zettel: { name: "Zettel", b: 200, h: 130 },
  text: { name: "Text", b: 320, h: 40 },
  form: { name: "Form", b: 180, h: 180 },
  bild: { name: "Bild", b: 320, h: 240 },
  rahmen: { name: "Rahmen", b: 520, h: 340 },
  strich: { name: "Zeichnung", b: 10, h: 10 },
};
export const FARBEN = [["gelb", "#fff0a8"], ["lachs", "#ffd9c7"], ["blau", "#d3e9fb"], ["grün", "#d9efcd"], ["flieder", "#ecdcf3"], ["weiß", "#ffffff"]];
export const STRICHFARBEN = [["ziegel", "#b8420f"], ["dunkelblau", "#123a5e"], ["grün", "#216e4e"], ["violett", "#5b3cc4"]];
export const FORMEN = [["kreis", "Kreis"], ["rechteck", "Rechteck"], ["raute", "Raute"]];
export const MIN_B = 60;
export const MIN_H = 40;
const PUNKTE_MAX = 40000;

/** Angaben einer Karte prüfen und begrenzen. Unbekannte Art -> null. */
export function sauber(k) {
  const a = Object.hasOwn(ARTEN, k?.art ?? "") ? ARTEN[k.art] : null;
  if (!a) return null;
  const r = { art: k.art, x: zahl(k.x, 0), y: zahl(k.y, 0), b: zahl(k.b, a.b, 1, 20000), h: zahl(k.h, a.h, 1, 20000), z: zahl(k.z, 0, 0, 1e9), text: textSauber(k.text) };
  if (k.art === "zettel" || k.art === "form") r.f = zahl(k.f, k.art === "form" ? FARBEN.length - 1 : 0, 0, FARBEN.length - 1) | 0;
  if (k.art === "form") r.form = FORMEN.some(([w]) => w === k.form) ? k.form : "kreis";
  if (k.art === "bild") {
    const angaben = bildAngaben(k);
    if (!angaben) return null;
    Object.assign(r, angaben);
  }
  if (k.art === "strich") {
    if (!Array.isArray(k.punkte) || k.punkte.length < 2 || !k.punkte.every(Number.isFinite)) return null;
    r.punkte = k.punkte.slice(0, PUNKTE_MAX);
    r.f = zahl(k.f, 0, 0, STRICHFARBEN.length - 1) | 0;
    r.dicke = zahl(k.dicke, 5, 1, 40);
  }
  return r;
}

export class Tafel extends Blattinhalt {
  #pfeile = this._doc.getMap("pfeile");

  constructor(inhalt) {
    super(inhalt, sauber, ["pfeile"]);
  }

  /** Alle Karten, unterste zuerst; Rahmen liegen immer ganz unten. */
  karten = () => [...this._fertig.values()].sort((a, b) => (b.art === "rahmen") - (a.art === "rahmen") || a.z - b.z || (a.id < b.id ? -1 : 1));
  /** Aus einem geteilten Blatt kann auch Kaputtes kommen; das zählt nicht. */
  #echtePfeile = () => [...this.#pfeile.entries()].filter(([, p]) => p instanceof Y.Map);
  /** Pfeile, deren beide Karten es gibt. */
  pfeile = () => this.#echtePfeile().map(([id, p]) => ({ id, von: p.get("von"), nach: p.get("nach") })).filter((p) => this._fertig.has(p.von) && this._fertig.has(p.nach));

  #oben = () => Math.max(0, ...[...this._fertig.values()].map((k) => k.z)) + 1;

  /** Neue Karte, (x, y) ist die linke obere Ecke. -> Kennung */
  anlegen(art, x, y, mehr = {}, weiter = false) {
    return this._neu({ art, x: Math.round(x), y: Math.round(y), ...mehr, z: this.#oben() }, weiter);
  }

  verschieben(ids, dx, dy, weiter = false) {
    const je = {};
    for (const id of ids) {
      const k = this._fertig.get(id);
      if (k) je[id] = { x: Math.round(k.x + dx), y: Math.round(k.y + dy) };
    }
    this.aendern(je, weiter);
  }

  /** Karten löschen, samt der Pfeile daran. */
  loeschen(ids, weiter = false) {
    const weg = new Set(ids);
    this._handlung(() => {
      for (const [id, p] of this.#echtePfeile()) if (weg.has(p.get("von")) || weg.has(p.get("nach"))) this.#pfeile.delete(id);
      for (const id of weg) this._karten.delete(id);
    }, weiter);
  }

  nachVorn(ids) {
    const oben = this.#oben();
    const je = {};
    this.karten().filter((k) => ids.has(k.id)).forEach((k, i) => (je[k.id] = { z: oben + i }));
    this.aendern(je);
  }

  /** Pfeil ziehen. Gibt es ihn schon oder führt er zu sich selbst, passiert nichts. -> Kennung | null */
  verbinden(von, nach) {
    if (von === nach || !this._fertig.has(von) || !this._fertig.has(nach)) return null;
    if (this.pfeile().some((p) => p.von === von && p.nach === nach)) return null;
    const id = neueId();
    this._handlung(() => this.#pfeil(id, von, nach));
    return id;
  }
  #pfeil(id, von, nach) {
    const m = new Y.Map();
    m.set("von", von);
    m.set("nach", nach);
    this.#pfeile.set(id, m);
  }
  pfeilLoeschen(id) {
    this._handlung(() => this.#pfeile.delete(id));
  }
  pfeilUmdrehen(id) {
    const p = this.#pfeile.get(id);
    if (p instanceof Y.Map) this._handlung(() => this.#pfeil(id, p.get("nach"), p.get("von")));
  }

  /** Ausgewählte Karten (Rahmen mit Inhalt) samt Pfeilen dazwischen zum Kopieren. */
  ausschnitt(ids) {
    const alle = mitInhalt(this.karten(), ids);
    return { karten: this.karten().filter((k) => alle.has(k.id)), pfeile: this.pfeile().filter((p) => alle.has(p.von) && alle.has(p.nach)).map(({ von, nach }) => ({ von, nach })) };
  }

  /**
   * Ausschnitt einfügen, jede Karte bekommt eine neue Kennung. `ort`: neue linke
   * obere Ecke, sonst leicht versetzt. Was nicht passt, wird ausgelassen (der
   * Ausschnitt kommt aus der Zwischenablage, also von außen). -> Set der neuen Kennungen
   */
  einfuegen(stueck, ort = null) {
    const roh = (Array.isArray(stueck?.karten) ? stueck.karten : []).slice(0, 2000).map((k) => [String(k?.id), sauber(k)]).filter(([, k]) => k);
    const g = grenzen(roh.map(([, k]) => k));
    if (!g) return new Set();
    const dx = Math.round(ort ? ort.x - g.x : 30), dy = Math.round(ort ? ort.y - g.y : 30);
    const neu = new Map(roh.map(([id]) => [id, neueId()]));
    let z = this.#oben();
    this._handlung(() => {
      for (const [id, k] of roh) this._setzen(neu.get(id), { ...k, x: k.x + dx, y: k.y + dy, z: z++ });
      for (const p of (Array.isArray(stueck.pfeile) ? stueck.pfeile : []).slice(0, 4000)) {
        if (neu.has(p?.von) && neu.has(p?.nach) && p.von !== p.nach) this.#pfeil(neueId(), neu.get(p.von), neu.get(p.nach));
      }
    });
    return new Set(neu.values());
  }

  vorschau = () => vorschau(this.karten());
}

/** Inhalt einer neuen Tafel mit leeren Rahmen nebeneinander (für Vorlagen). */
export function tafelMitRahmen(namen) {
  const t = new Tafel();
  namen.forEach((text, i) => t.anlegen("rahmen", i * (ARTEN.rahmen.b + 60), 0, { text }));
  return { inhalt: t.inhalt(), vorschau: t.vorschau() };
}

const VORSCHAU_WEIT = 20_000;
/**
 * Winziges Abbild für die Projektübersicht: nur Kästen und Farben, kein Text.
 * Wird mitgespeichert, damit die Übersicht nicht jede Tafel öffnen muss.
 * -> {b, h, k: [[art, x, y, b, h, f], …]} oder null
 */
export function vorschau(karten, b = 250, h = 104) {
  // Einzelne Karten weit draußen weglassen, sonst schrumpft der Rest auf einen Punkt.
  const mitte = (feld) => karten.map((k) => k[feld]).sort((p, q) => p - q)[karten.length >> 1];
  const mx = mitte("x"), my = mitte("y"), nah = karten.filter((k) => Math.abs(k.x - mx) <= VORSCHAU_WEIT && Math.abs(k.y - my) <= VORSCHAU_WEIT);
  if (nah.length) karten = nah;
  const g = grenzen(karten);
  if (!g) return null;
  const q = Math.min(0.4, (b - 20) / Math.max(1, g.b), (h - 16) / Math.max(1, g.h));
  const r = (n) => Math.round(n * 10) / 10;
  const x0 = (b - g.b * q) / 2 - g.x * q, y0 = (h - g.h * q) / 2 - g.y * q;
  return { b, h, k: karten.slice(0, 150).map((k) => [k.art === "form" ? k.form : k.art, r(k.x * q + x0), r(k.y * q + y0), r(k.b * q), r(k.h * q), k.f ?? 0]) };
}
