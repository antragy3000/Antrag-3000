// Gemeinsame Grundlage für den Inhalt eines Blatts: Tafel (tafel.js),
// Moodboard (moodboard.js), Zeitplan (zeitplan.js), Personen und Räume (leute.js). Reine Logik ohne Fenster, mit `npm test` prüfbar.
//
// WARUM Yjs: Es merkt sich jede Änderung so, dass später zwei Leute
// gleichzeitig an einem Blatt arbeiten können, ohne dass einer den anderen
// überschreibt (Schritt B7/B8). Nachträglich müsste man das ganze
// Speicherformat umbauen, darum ist es von Anfang an drin. Heute liefert es
// uns schon Rückgängig und Wiederholen. Yjs selbst spricht mit keinem Server.
//
// Aufbau im Yjs-Dokument (Datenstufe 1, bleibt auf dem Computer):
//   karten: Kennung -> Felder der Karte; `text` ist ein Y.Text
// Welche Felder es gibt, bestimmt die Funktion `sauber` des jeweiligen Blatts.
// Die Tafel hat dazu noch Pfeile.
import * as Y from "yjs";
import { istFarbe } from "./farben.js";
import { neueId } from "./kennung.js";

export const TEXT_MAX = 5000;
const LOKAL = "hier"; // Herkunft der eigenen Änderungen; nur die macht Strg+Z rückgängig

// ---- Speicherformat: Yjs-Daten als Text (Base64), damit sie in die JSON-Datei passen ----
export function zuText(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
export const ausText = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/**
 * Stand eines Blatts ohne den Inhalt von Gelöschtem. WARUM: Solange ein Blatt
 * offen ist, hebt Yjs Gelöschtes fürs Rückgängig auf, und es stünde mit im
 * gespeicherten Stand. Zu Gästen darf es nicht mitreisen.
 */
export function ohneGeloeschtes(inhalt, zustand) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, typeof inhalt === "string" ? ausText(inhalt) : inhalt);
  return Y.encodeStateAsUpdate(doc, zustand);
}

/** Wie viele Karten in einem gespeicherten Inhalt stehen. */
export function kartenAnzahl(inhalt) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, ausText(inhalt));
  return doc.getMap("karten").size;
}

/**
 * Kennungen aller Bilder in einem Blatt, dessen Art diese Fassung nicht kennt.
 * WARUM: Was nirgends genannt ist, räumt das Programm weg (brainstorm.js, bilderIn).
 * Jede Blatt-Art muss ihre Bilder darum in einem Feld „bild“ nennen.
 */
export function bilderSuchen(inhalt) {
  const doc = new Y.Doc(), ids = new Set();
  Y.applyUpdate(doc, ausText(inhalt));
  const sehen = (w, feld, tiefe = 0) => {
    if (feld === "bild" && typeof w === "string" && BILD_OK.test(w)) ids.add(w);
    else if (w && typeof w === "object" && !(w instanceof Uint8Array) && tiefe < 20) for (const [f, x] of Object.entries(w)) sehen(x, Array.isArray(w) ? feld : f, tiefe + 1);
  };
  for (const teile of doc.store.clients.values()) {
    for (const t of teile) if (!t.deleted && t.content?.arr) for (const w of t.content.arr) sehen(w, t.parentSub);
  }
  return [...ids];
}

// Listen (z. B. Beteiligte eines Termins) sind nach dem Lesen neue Objekte, darum nach Inhalt vergleichen.
const gleich = (a, b) => a === b || (typeof a === "object" && JSON.stringify(a) === JSON.stringify(b));

export const zahl = (v, sonst, min = -1e6, max = 1e6) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : sonst);
/** Nur Text und Zahlen. Aus einem geteilten Blatt kann auch etwas anderes kommen, das sich nicht in Text umwandeln lässt. */
export const textSauber = (v, max = TEXT_MAX) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "");

// ---- Angaben zu einem Bild, gleich auf Tafel und Moodboard ----
/** Feld „Rechte“ (Entscheidung M3a): [Wert, Anzeige]. Leer = noch nicht angegeben. */
export const RECHTE = [["", "noch nicht angegeben"], ["eigen", "eigenes Bild"], ["fremd", "fremdes Bild, nur als Anregung"], ["erlaubt", "Erlaubnis liegt vor"]];
export const QUELLE_MAX = 300;
const BILD_OK = /^[0-9a-f]{16}$/;

/** {bild, quelle, rechte} geprüft, oder null ohne gültige Bilddatei-Kennung. */
export function bildAngaben(k) {
  if (typeof k.bild !== "string" || !BILD_OK.test(k.bild)) return null;
  return { bild: k.bild, quelle: textSauber(k.quelle, QUELLE_MAX), rechte: RECHTE.some(([w]) => w === k.rechte) ? k.rechte : "" };
}

// Felder mit Text, die an Gäste dürfen. Zahlen und ja/nein dürfen immer.
const TEXTFELDER = new Set(["art", "text", "form", "bild", "quelle", "rechte", "von", "nach"]);
const LISTENFELDER = new Set(["punkte", "farben"]);
function feldBekannt(feld, w) {
  if (w === null || w === undefined || typeof w === "number" || typeof w === "boolean") return true;
  if (LISTENFELDER.has(feld)) return Array.isArray(w) && w.every((x) => typeof x === "number" || istFarbe(x));
  if (!TEXTFELDER.has(feld)) return false;
  return typeof w === "string" || (w instanceof Y.Text && w.toDelta().every((d) => typeof d.insert === "string" && !d.attributes));
}

export class Blattinhalt {
  /** Arten von Karten, die dieses Blatt kennt (nur für Blätter, die Gäste sehen dürfen). */
  _arten = {};
  #maps;
  _doc = new Y.Doc();
  _karten = this._doc.getMap("karten");
  /** Gäste, die nur ansehen dürfen: Eigene Änderungen tun nichts. */
  nurLesen = false;
  _fertig = new Map(); // Kennung -> einfache, fertig geprüfte Karte
  #unlesbar = new Map(); // Kennung -> Bilddatei oder null: Karten, die da sind, sich aber nicht zeigen lassen
  #sauber;
  #undo;
  #hoerer = new Set();

  /**
   * @param {string | undefined} inhalt gespeicherter Inhalt; fehlt er, ist das Blatt leer. Wirft bei kaputten Daten.
   * @param {(k: object) => object | null} sauber prüft und begrenzt eine Karte; unbekannte Art -> null
   * @param {string[]} weitere Namen weiterer Y.Maps, die Strg+Z auch erfasst
   */
  constructor(inhalt, sauber, weitere = []) {
    this.#sauber = sauber;
    this.#maps = ["karten", ...weitere];
    if (inhalt) Y.applyUpdate(this._doc, ausText(inhalt), "laden");
    for (const id of this._karten.keys()) this.#lesen(id);
    // Schritte fürs Rückgängig trennt _handlung() selbst, nicht die Uhr.
    this.#undo = new Y.UndoManager([this._karten, ...weitere.map((n) => this._doc.getMap(n))], { trackedOrigins: new Set([LOKAL]), captureTimeout: 1e12 });
    this._karten.observeDeep((ereignisse) => {
      for (const e of ereignisse) {
        if (e.path.length) this.#lesen(String(e.path[0]));
        else for (const id of e.keys.keys()) this.#lesen(id);
      }
    });
    this._doc.on("afterTransaction", (t) => t.changed.size && this.#hoerer.forEach((fn) => fn()));
  }

  #lesen(id) {
    const m = this._karten.get(id);
    let k = null;
    if (m instanceof Y.Map) {
      const t = m.get("text");
      try {
        k = this.#sauber({ ...Object.fromEntries(m.entries()), text: t instanceof Y.Text ? t.toString() : t });
      } catch {
        // Kaputte Karte von außen: nicht zeigen. WARUM nicht weiterwerfen? Sonst ließe
        // sich das ganze Blatt nie wieder öffnen.
      }
    }
    this.#unlesbar.delete(id);
    if (k) return void this._fertig.set(id, { id, ...k });
    this._fertig.delete(id);
    if (!this._karten.has(id)) return;
    const bild = m instanceof Y.Map ? m.get("bild") : null;
    this.#unlesbar.set(id, typeof bild === "string" && BILD_OK.test(bild) ? bild : null);
  }

  /** Bei jeder Änderung rufen. -> Funktion zum Abmelden */
  beobachten(fn) {
    this.#hoerer.add(fn);
    return () => this.#hoerer.delete(fn);
  }

  inhalt = () => zuText(Y.encodeStateAsUpdate(this._doc));
  karte = (id) => this._fertig.get(id);
  anzahl = () => this._karten.size;
  /** Wie viele Karten beschädigt sind oder aus einer neueren Version kommen. Sie bleiben gespeichert. */
  unlesbar = () => this.#unlesbar.size;

  /**
   * Steht hier etwas aus einer neueren Fassung, das diese nicht versteht? Dann
   * darf das Blatt nicht zu Gästen: Niemand hat geprüft, ob darin zum Beispiel
   * Aufgaben oder Abwesenheiten stehen.
   */
  fremdes() {
    if ([...this._doc.share.keys()].some((n) => !this.#maps.includes(n))) return true;
    return this.#maps.some((n) => [...this._doc.getMap(n).values()].some((m) =>
      !(m instanceof Y.Map) || (n === "karten" && !Object.hasOwn(this._arten, String(m.get("art")))) || [...m.entries()].some(([f, w]) => !feldBekannt(f, w))));
  }

  /**
   * Eine Handlung des Menschen = ein Schritt fürs Rückgängig. `weiter`: gehört
   * noch zum vorigen Schritt (z. B. der nächste Buchstabe).
   */
  _handlung(fn, weiter = false) {
    if (this.nurLesen) return;
    if (!weiter) this.#undo.stopCapturing();
    this._doc.transact(fn, LOKAL);
  }

  /**
   * Änderung, die nicht der Mensch hier gemacht hat (z. B. Personen aus Dispo 3000):
   * Strg+Z nimmt sie nicht zurück, sie käme sonst beim nächsten Abgleich wieder.
   */
  _vonAussen(fn) {
    this._doc.transact(fn, "aussen");
  }

  /** Stand eines anderen Rechners dazunehmen (geteilte Projekte). Eigenes bleibt, Strg+Z nimmt Fremdes nicht zurück. */
  dazu(bytes) {
    Y.applyUpdate(this._doc, bytes, "fremd");
  }

  /** Bei jeder Änderung von HIER rufen (auch Rückgängig), mit der Änderung als Yjs-Bytes. Für live.js. */
  beiEigener(fn) {
    this._doc.on("update", (bytes, herkunft) => herkunft !== "fremd" && fn(bytes));
  }
  /** Kurzform dessen, was dieses Blatt schon kennt. */
  zustand = () => Y.encodeStateVector(this._doc);
  /** Alles, was jemand mit diesem Zustand noch nicht hat, ohne den Inhalt von Gelöschtem. */
  seit = (zustand) => ohneGeloeschtes(Y.encodeStateAsUpdate(this._doc), zustand);

  _setzen(id, k) {
    const m = new Y.Map();
    for (const [f, w] of Object.entries(k)) m.set(f, f === "text" ? new Y.Text(w) : w);
    this._karten.set(id, m);
  }

  /** Geprüfte neue Karte anlegen. -> Kennung */
  _neu(roh, weiter = false) {
    const k = this.#sauber(roh);
    if (!k) throw new Error("Diese Art von Karte gibt es nicht.");
    const id = neueId();
    this._handlung(() => this._setzen(id, k), weiter);
    return id;
  }

  /** Felder mehrerer Karten ändern: {Kennung: {Feld: Wert, …}}. Text geht nur über text(). */
  aendern(je, weiter = false) {
    this._handlung(() => {
      for (const [id, felder] of Object.entries(je)) {
        const m = this._karten.get(id), alt = this._fertig.get(id);
        const neu = m && alt ? this.#sauber({ ...alt, ...felder }) : null;
        if (neu) for (const f of Object.keys(felder)) if (f !== "text" && f in neu && !gleich(neu[f], alt[f])) m.set(f, neu[f]);
      }
    }, weiter);
  }

  /** Text ändern. Nur der geänderte Teil wird ersetzt, damit sich später zwei Schreibende nicht überschreiben. */
  text(id, neu, weiter = false) {
    const m = this._karten.get(id), t = m instanceof Y.Map ? m.get("text") : null;
    if (!t) return;
    if (!(t instanceof Y.Text)) return this._handlung(() => m.set("text", new Y.Text(textSauber(neu))), weiter);
    const alt = t.toString(), ziel = textSauber(neu);
    if (alt === ziel) return;
    let a = 0, e = 0;
    while (a < alt.length && a < ziel.length && alt[a] === ziel[a]) a++;
    while (e < alt.length - a && e < ziel.length - a && alt[alt.length - 1 - e] === ziel[ziel.length - 1 - e]) e++;
    this._handlung(() => {
      if (alt.length - a - e) t.delete(a, alt.length - a - e);
      if (ziel.length - a - e) t.insert(a, ziel.slice(a, ziel.length - e));
    }, weiter);
  }

  /** Kennungen aller Bilder, jede einmal, auch die unlesbarer Karten. Was hier fehlt, räumt das Programm später weg. */
  bilder = () => [...new Set([...[...this._fertig.values()].filter((k) => k.art === "bild").map((k) => k.bild), ...[...this.#unlesbar.values()].filter(Boolean)])];

  kannZurueck = () => this.#undo.undoStack.length > 0;
  kannVor = () => this.#undo.redoStack.length > 0;
  zurueck = () => !!this.#undo.undo();
  vor = () => !!this.#undo.redo();
}
