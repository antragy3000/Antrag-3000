// Inhalt einer Tafel – reine Logik ohne Fenster, mit `npm test` prüfbar.
//
// WARUM Yjs: Es merkt sich jede Änderung so, dass später zwei Leute
// gleichzeitig an einer Tafel arbeiten können, ohne dass einer den anderen
// überschreibt (Schritt B7/B8). Nachträglich müsste man das ganze
// Speicherformat umbauen, darum ist es von Anfang an drin. Heute liefert es
// uns schon Rückgängig und Wiederholen. Yjs selbst spricht mit keinem Server.
//
// Aufbau im Yjs-Dokument (Datenstufe 1, bleibt auf dem Computer):
//   karten: Kennung -> {art, x, y, b, h, z, text, f, form, dicke, punkte, bild}
//   (bild = Kennung der Bilddatei; text ist dort die Beschreibung)
//   pfeile: Kennung -> {von, nach}
// Ein gezeichneter Strich ist auch eine Karte: So lässt er sich genauso
// auswählen, verschieben, kopieren und löschen.
import * as Y from "yjs";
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
export const TEXT_MAX = 5000;
export const MIN_B = 60;
export const MIN_H = 40;
const PUNKTE_MAX = 40000;

const LOKAL = "hier"; // Herkunft der eigenen Änderungen; nur die macht Strg+Z rückgängig

// ---- Speicherformat: Yjs-Daten als Text (Base64), damit sie in die JSON-Datei passen ----
export function zuText(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
export const ausText = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const zahl = (v, sonst, min = -1e6, max = 1e6) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : sonst);

/** Angaben einer Karte prüfen und begrenzen. Unbekannte Art -> null. */
export function sauber(k) {
  const a = Object.hasOwn(ARTEN, k?.art ?? "") ? ARTEN[k.art] : null;
  if (!a) return null;
  const r = { art: k.art, x: zahl(k.x, 0), y: zahl(k.y, 0), b: zahl(k.b, a.b, 1, 20000), h: zahl(k.h, a.h, 1, 20000), z: zahl(k.z, 0, 0, 1e9), text: String(k.text ?? "").slice(0, TEXT_MAX) };
  if (k.art === "zettel" || k.art === "form") r.f = zahl(k.f, k.art === "form" ? FARBEN.length - 1 : 0, 0, FARBEN.length - 1) | 0;
  if (k.art === "form") r.form = FORMEN.some(([w]) => w === k.form) ? k.form : "kreis";
  if (k.art === "bild") {
    if (!/^[0-9a-f]{16}$/.test(k.bild)) return null;
    r.bild = k.bild;
  }
  if (k.art === "strich") {
    if (!Array.isArray(k.punkte) || k.punkte.length < 2 || !k.punkte.every(Number.isFinite)) return null;
    r.punkte = k.punkte.slice(0, PUNKTE_MAX);
    r.f = zahl(k.f, 0, 0, STRICHFARBEN.length - 1) | 0;
    r.dicke = zahl(k.dicke, 5, 1, 40);
  }
  return r;
}

export class Tafel {
  #doc = new Y.Doc();
  #karten;
  #pfeile;
  #undo;
  #bild = new Map(); // Kennung -> einfache, fertig geprüfte Karte
  #hoerer = new Set();

  /** @param {string} [inhalt] gespeicherter Inhalt; fehlt er, ist die Tafel leer. Wirft bei kaputten Daten. */
  constructor(inhalt) {
    this.#karten = this.#doc.getMap("karten");
    this.#pfeile = this.#doc.getMap("pfeile");
    if (inhalt) Y.applyUpdate(this.#doc, ausText(inhalt), "laden");
    for (const id of this.#karten.keys()) this.#lesen(id);
    // Schritte fürs Rückgängig trennt handlung() selbst, nicht die Uhr.
    this.#undo = new Y.UndoManager([this.#karten, this.#pfeile], { trackedOrigins: new Set([LOKAL]), captureTimeout: 1e12 });
    this.#karten.observeDeep((ereignisse) => {
      for (const e of ereignisse) {
        if (e.path.length) this.#lesen(String(e.path[0]));
        else for (const id of e.keys.keys()) this.#lesen(id);
      }
    });
    this.#doc.on("afterTransaction", (t) => t.changed.size && this.#hoerer.forEach((fn) => fn()));
  }

  #lesen(id) {
    const m = this.#karten.get(id);
    const k = m instanceof Y.Map ? sauber({ ...Object.fromEntries(m.entries()), text: m.get("text")?.toString() }) : null;
    if (k) this.#bild.set(id, { id, ...k });
    else this.#bild.delete(id);
  }

  /** Bei jeder Änderung rufen. -> Funktion zum Abmelden */
  beobachten(fn) {
    this.#hoerer.add(fn);
    return () => this.#hoerer.delete(fn);
  }

  inhalt = () => zuText(Y.encodeStateAsUpdate(this.#doc));
  karte = (id) => this.#bild.get(id);
  /** Alle Karten, unterste zuerst; Rahmen liegen immer ganz unten. */
  karten = () => [...this.#bild.values()].sort((a, b) => (b.art === "rahmen") - (a.art === "rahmen") || a.z - b.z || (a.id < b.id ? -1 : 1));
  /** Pfeile, deren beide Karten es gibt. */
  pfeile = () => [...this.#pfeile.entries()].map(([id, p]) => ({ id, von: p.get("von"), nach: p.get("nach") })).filter((p) => this.#bild.has(p.von) && this.#bild.has(p.nach));

  /**
   * Eine Handlung des Menschen = ein Schritt fürs Rückgängig. `weiter`: gehört
   * noch zum vorigen Schritt (z. B. der nächste Buchstabe).
   */
  #handlung(fn, weiter = false) {
    if (!weiter) this.#undo.stopCapturing();
    this.#doc.transact(fn, LOKAL);
  }

  #oben = () => Math.max(0, ...[...this.#bild.values()].map((k) => k.z)) + 1;

  #setzen(id, k) {
    const m = new Y.Map();
    for (const [f, w] of Object.entries(k)) m.set(f, f === "text" ? new Y.Text(w) : w);
    this.#karten.set(id, m);
  }

  #aendern(id, felder) {
    const m = this.#karten.get(id), alt = this.#bild.get(id);
    if (!m || !alt) return;
    const neu = sauber({ ...alt, ...felder });
    for (const f of Object.keys(felder)) if (f !== "text" && neu[f] !== alt[f]) m.set(f, neu[f]);
  }

  /** Neue Karte, (x, y) ist die linke obere Ecke. -> Kennung */
  anlegen(art, x, y, mehr = {}, weiter = false) {
    const k = sauber({ art, x: Math.round(x), y: Math.round(y), ...mehr, z: this.#oben() });
    if (!k) throw new Error("Diese Art von Karte gibt es nicht.");
    const id = neueId();
    this.#handlung(() => this.#setzen(id, k), weiter);
    return id;
  }

  /** Felder mehrerer Karten ändern: {Kennung: {x, y, …}} */
  aendern(je, weiter = false) {
    this.#handlung(() => Object.entries(je).forEach(([id, f]) => this.#aendern(id, f)), weiter);
  }

  verschieben(ids, dx, dy, weiter = false) {
    const je = {};
    for (const id of ids) {
      const k = this.#bild.get(id);
      if (k) je[id] = { x: Math.round(k.x + dx), y: Math.round(k.y + dy) };
    }
    this.aendern(je, weiter);
  }

  /** Text ändern. Nur der geänderte Teil wird ersetzt, damit sich später zwei Schreibende nicht überschreiben. */
  text(id, neu, weiter = false) {
    const t = this.#karten.get(id)?.get("text");
    if (!t) return;
    const alt = t.toString(), ziel = String(neu).slice(0, TEXT_MAX);
    if (alt === ziel) return;
    let a = 0, e = 0;
    while (a < alt.length && a < ziel.length && alt[a] === ziel[a]) a++;
    while (e < alt.length - a && e < ziel.length - a && alt[alt.length - 1 - e] === ziel[ziel.length - 1 - e]) e++;
    this.#handlung(() => {
      if (alt.length - a - e) t.delete(a, alt.length - a - e);
      if (ziel.length - a - e) t.insert(a, ziel.slice(a, ziel.length - e));
    }, weiter);
  }

  /** Karten löschen, samt der Pfeile daran. */
  loeschen(ids, weiter = false) {
    const weg = new Set(ids);
    this.#handlung(() => {
      for (const [id, p] of [...this.#pfeile.entries()]) if (weg.has(p.get("von")) || weg.has(p.get("nach"))) this.#pfeile.delete(id);
      for (const id of weg) this.#karten.delete(id);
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
    if (von === nach || !this.#bild.has(von) || !this.#bild.has(nach)) return null;
    if (this.pfeile().some((p) => p.von === von && p.nach === nach)) return null;
    const id = neueId();
    this.#handlung(() => this.#pfeil(id, von, nach));
    return id;
  }
  #pfeil(id, von, nach) {
    const m = new Y.Map();
    m.set("von", von);
    m.set("nach", nach);
    this.#pfeile.set(id, m);
  }
  pfeilLoeschen(id) {
    this.#handlung(() => this.#pfeile.delete(id));
  }
  pfeilUmdrehen(id) {
    const p = this.#pfeile.get(id);
    if (p) this.#handlung(() => this.#pfeil(id, p.get("nach"), p.get("von")));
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
    this.#handlung(() => {
      for (const [id, k] of roh) this.#setzen(neu.get(id), { ...k, x: k.x + dx, y: k.y + dy, z: z++ });
      for (const p of (Array.isArray(stueck.pfeile) ? stueck.pfeile : []).slice(0, 4000)) {
        if (neu.has(p?.von) && neu.has(p?.nach) && p.von !== p.nach) this.#pfeil(neueId(), neu.get(p.von), neu.get(p.nach));
      }
    });
    return new Set(neu.values());
  }

  /** Kennungen aller Bilder, jede einmal (auch von verdoppelten Karten). */
  bilder = () => [...new Set([...this.#bild.values()].filter((k) => k.art === "bild").map((k) => k.bild))];

  kannZurueck = () => this.#undo.undoStack.length > 0;
  kannVor = () => this.#undo.redoStack.length > 0;
  zurueck = () => !!this.#undo.undo();
  vor = () => !!this.#undo.redo();
}

/** Inhalt einer neuen Tafel mit leeren Rahmen nebeneinander (für Vorlagen). */
export function tafelMitRahmen(namen) {
  const t = new Tafel();
  namen.forEach((text, i) => t.anlegen("rahmen", i * (ARTEN.rahmen.b + 60), 0, { text }));
  return { inhalt: t.inhalt(), vorschau: vorschau(t.karten()) };
}

/**
 * Winziges Abbild für die Projektübersicht: nur Kästen und Farben, kein Text.
 * Wird mitgespeichert, damit die Übersicht nicht jede Tafel öffnen muss.
 * -> {b, h, k: [[art, x, y, b, h, f], …]} oder null
 */
export function vorschau(karten, b = 250, h = 104) {
  const g = grenzen(karten);
  if (!g) return null;
  const q = Math.min(0.4, (b - 20) / Math.max(1, g.b), (h - 16) / Math.max(1, g.h));
  const r = (n) => Math.round(n * 10) / 10;
  const x0 = (b - g.b * q) / 2 - g.x * q, y0 = (h - g.h * q) / 2 - g.y * q;
  return { b, h, k: karten.slice(0, 150).map((k) => [k.art === "form" ? k.form : k.art, r(k.x * q + x0), r(k.y * q + y0), r(k.b * q), r(k.h * q), k.f ?? 0]) };
}
