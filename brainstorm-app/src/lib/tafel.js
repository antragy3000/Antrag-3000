// Inhalt einer Tafel – reine Logik ohne Fenster, mit `npm test` prüfbar.
// Speichern, Rückgängig und Textänderungen erledigt blattinhalt.js (Yjs).
//
// Aufbau im Yjs-Dokument (Datenstufe 1, bleibt auf dem Computer):
//   karten: Kennung -> {art, x, y, b, h, z, text, f, schrift, seite, form, dicke, punkte, bild, quelle, rechte}
//   (bild = Kennung der Bilddatei; text ist dort die Beschreibung; schrift =
//   Platz in SCHRIFTFARBEN, fehlt bei „automatisch“; seite = Platz in SEITEN,
//   fehlt beim üblichen Aussehen. Beides Zahlen: Unbekannte Zahlen lassen auch
//   ältere Fassungen stehen und geben sie an Gäste weiter, unbekannten Text nicht)
//   pfeile: Kennung -> {von, nach, vonAn, nachAn}
//   (vonAn, nachAn = von Hand gesetzter Ansatzpunkt am Rand, siehe ANSAETZE in
//   geometrie.js. Fehlt die Angabe, sucht sich der Pfeil die Stelle selbst.
//   Fassungen bis 0.2.1 überlesen sie und lassen sie stehen.)
// Ein gezeichneter Strich ist auch eine Karte: So lässt er sich genauso
// auswählen, verschieben, kopieren und löschen.
import * as Y from "yjs";
import { Blattinhalt, bildAngaben, textSauber, zahl } from "./blattinhalt.js";
import { kontrast } from "./farben.js";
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
/** Kartenfarben. Nur hinten ergänzen: Ältere Fassungen zeigen unbekannte Plätze weiß, mit dunkler Schrift. */
export const FARBEN = [["gelb", "#fff0a8"], ["lachs", "#ffd9c7"], ["blau", "#d3e9fb"], ["grün", "#d9efcd"], ["flieder", "#ecdcf3"], ["weiß", "#ffffff"],
  ["dunkelblau", "#143061"], ["dunkelgrün", "#123c28"], ["weinrot", "#651330"], ["dunkelviolett", "#43216f"], ["braun", "#4d2d18"], ["anthrazit", "#2a3038"]];
/** So viele helle Farben stehen am Anfang. */
export const HELLE = 6;
const WEISS = 5;
/** Platz in FARBEN prüfen. Was es (noch) nicht gibt, wird weiß: Darauf ist auch dunkle Schrift gut lesbar. */
export const kartenfarbe = (f, sonst = 0) => (f >= FARBEN.length ? WEISS : zahl(f, sonst, 0) | 0);
export const STRICHFARBEN = [["ziegel", "#b8420f"], ["dunkelblau", "#123a5e"], ["grün", "#216e4e"], ["violett", "#5b3cc4"]];
/** Schriftfarben. Der erste Platz heißt automatisch. Nur hinten ergänzen: Gespeichert wird der Platz in der Liste. */
export const SCHRIFTFARBEN = [["automatisch", "#123a5e"], ["schwarz", "#1a1a1a"], ["ziegel", "#b8420f"], ["dunkelgrün", "#216e4e"], ["violett", "#5b3cc4"],
  ["rot", "#cc0000"], ["orange", "#f57c00"], ["gelb", "#ffd400"], ["grün", "#008329"], ["türkis", "#007c89"], ["blau", "#0047e0"], ["pink", "#d1006f"], ["weiß", "#ffffff"], ["grau", "#595959"]];
/** Wo der Text steht: [Name, CSS]. Der erste Platz heißt üblich (Formen mittig, sonst links). Nur hinten ergänzen. */
export const SEITEN = [["üblich", ""], ["linksbündig", "left"], ["zentriert", "center"], ["rechtsbündig", "right"]];
const ueblich = (k) => (k.art === "form" ? 2 : 1);
/** Platz in SEITEN, wie der Text dieser Karte gerade steht. */
export const seiteVon = (k) => k.seite ?? ueblich(k);
const MIT_SCHRIFTFARBE = ["zettel", "text", "form", "rahmen"];
export const hatSchriftfarbe = (k) => MIT_SCHRIFTFARBE.includes(k.art);
const TAFELGRUND = "#f3f7f6";
/** Farbe der Schrift auf einer Karte. Automatisch heißt auf dunklen Karten weiß. */
export const schriftVon = (k) => (k.schrift ? SCHRIFTFARBEN[k.schrift][1] : k.f >= HELLE ? "#ffffff" : SCHRIFTFARBEN[0][1]);
/** Worauf die Schrift steht. Text hat keinen Hintergrund: Dann zählt die oberste Karte darunter, sonst die leere Tafel. */
function grundVon(k, karten) {
  const auf = k.f !== undefined ? k : k.art === "text" && karten.slice(0, Math.max(0, karten.findIndex((x) => x.id === k.id)))
    .findLast((u) => u.f !== undefined && u.art !== "strich" && u.x < k.x + k.b && k.x < u.x + u.b && u.y < k.y + k.h && k.y < u.y + u.h);
  return auf ? FARBEN[auf.f][1] : TAFELGRUND;
}
/** Lässt sich die Schrift dieser Karte schlecht lesen? `karten`: alle auf der Tafel, unterste zuerst. */
export const schlechtLesbar = (k, karten = []) => hatSchriftfarbe(k) && kontrast(schriftVon(k), grundVon(k, karten)) < 4.5;
export const FORMEN = [["kreis", "Kreis"], ["rechteck", "Rechteck"], ["raute", "Raute"]];
export const MIN_B = 60;
export const MIN_H = 40;
const PUNKTE_MAX = 40000;

/** Angaben einer Karte prüfen und begrenzen. Unbekannte Art -> null. */
export function sauber(k) {
  const a = Object.hasOwn(ARTEN, k?.art ?? "") ? ARTEN[k.art] : null;
  if (!a) return null;
  const r = { art: k.art, x: zahl(k.x, 0), y: zahl(k.y, 0), b: zahl(k.b, a.b, 1, 20000), h: zahl(k.h, a.h, 1, 20000), z: zahl(k.z, 0, 0, 1e9), text: textSauber(k.text) };
  if (k.art === "zettel" || k.art === "form") r.f = kartenfarbe(k.f, k.art === "form" ? WEISS : 0);
  if (hatSchriftfarbe(k) && Number.isInteger(k.schrift) && k.schrift > 0 && k.schrift < SCHRIFTFARBEN.length) r.schrift = k.schrift;
  if (hatSchriftfarbe(k) && Number.isInteger(k.seite) && k.seite > 0 && k.seite < SEITEN.length && k.seite !== ueblich(k)) r.seite = k.seite;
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

/** Ansatzpunkt eines Pfeils prüfen: Zahl von 0 bis unter 4, alles andere heißt automatisch. */
const ansatz = (v) => (typeof v === "number" && v >= 0 && v < 4 ? v : null);
/** Nur die von Hand gesetzten Ansatzpunkte. */
const ansaetze = (vonAn, nachAn) => ({ ...(ansatz(vonAn) !== null && { vonAn }), ...(ansatz(nachAn) !== null && { nachAn }) });

export class Tafel extends Blattinhalt {
  #pfeile = this._doc.getMap("pfeile");
  _arten = ARTEN;

  constructor(inhalt) {
    super(inhalt, sauber, ["pfeile"]);
  }

  /** Alle Karten, unterste zuerst; Rahmen liegen immer ganz unten. */
  karten = () => [...this._fertig.values()].sort((a, b) => (b.art === "rahmen") - (a.art === "rahmen") || a.z - b.z || (a.id < b.id ? -1 : 1));
  /** Aus einem geteilten Blatt kann auch Kaputtes kommen; das zählt nicht. */
  #echtePfeile = () => [...this.#pfeile.entries()].filter(([, p]) => p instanceof Y.Map);
  /** Pfeile, deren beide Karten es gibt. */
  pfeile = () => this.#echtePfeile().map(([id, p]) => ({ id, von: p.get("von"), nach: p.get("nach"), ...ansaetze(p.get("vonAn"), p.get("nachAn")) })).filter((p) => this._fertig.has(p.von) && this._fertig.has(p.nach));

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

  /** Schriftfarbe vieler Karten setzen (Platz in SCHRIFTFARBEN), 0 = automatisch. */
  schriftFaerben(ids, schrift) {
    const betroffen = [...ids].map((id) => this._fertig.get(id)).filter((k) => k && hatSchriftfarbe(k) && (k.schrift ?? 0) !== schrift);
    if (!betroffen.length || !Number.isInteger(schrift) || !SCHRIFTFARBEN[schrift]) return;
    this._handlung(() => {
      for (const { id } of betroffen) schrift ? this._karten.get(id).set("schrift", schrift) : this._karten.get(id).delete("schrift");
    });
  }

  /** Text vieler Karten ausrichten (Platz in SEITEN). Das Übliche wird nicht gespeichert. */
  textAusrichten(ids, seite) {
    const betroffen = [...ids].map((id) => this._fertig.get(id)).filter((k) => k && hatSchriftfarbe(k) && seiteVon(k) !== seite);
    if (!betroffen.length || !(Number.isInteger(seite) && seite > 0 && SEITEN[seite])) return;
    this._handlung(() => {
      for (const k of betroffen) seite === ueblich(k) ? this._karten.get(k.id).delete("seite") : this._karten.get(k.id).set("seite", seite);
    });
  }

  nachVorn(ids) {
    const oben = this.#oben();
    const je = {};
    this.karten().filter((k) => ids.has(k.id)).forEach((k, i) => (je[k.id] = { z: oben + i }));
    this.aendern(je);
  }

  /** Pfeil ziehen. Gibt es ihn schon oder führt er zu sich selbst, passiert nichts. -> Kennung | null */
  verbinden(von, nach, vonAn = null, nachAn = null) {
    if (von === nach || !this._fertig.has(von) || !this._fertig.has(nach)) return null;
    if (this.pfeile().some((p) => p.von === von && p.nach === nach)) return null;
    const id = neueId();
    this._handlung(() => this.#pfeil(id, { von, nach, ...ansaetze(vonAn, nachAn) }));
    return id;
  }
  #pfeil(id, felder) {
    this.#pfeile.set(id, new Y.Map(Object.entries(felder)));
  }
  /** Ansatzpunkt am Anfang ("von") oder an der Spitze ("nach") setzen, null = automatisch. */
  pfeilAnsatz(id, ende, lage) {
    const p = this.#pfeile.get(id), feld = ende === "von" ? "vonAn" : "nachAn", neu = ansatz(lage);
    if (!(p instanceof Y.Map) || ansatz(p.get(feld)) === neu) return;
    this._handlung(() => (neu === null ? p.delete(feld) : p.set(feld, neu)));
  }
  pfeilLoeschen(id) {
    this._handlung(() => this.#pfeile.delete(id));
  }
  pfeilUmdrehen(id) {
    const p = this.#pfeile.get(id);
    if (!(p instanceof Y.Map)) return;
    // Angaben neuerer Fassungen bleiben am Pfeil.
    const { von, nach, vonAn, nachAn, ...rest } = Object.fromEntries([...p.entries()].filter(([, w]) => !(w instanceof Y.AbstractType)));
    this._handlung(() => this.#pfeil(id, { ...rest, von: nach, nach: von, ...ansaetze(nachAn, vonAn) }));
  }

  /** Ausgewählte Karten (Rahmen mit Inhalt) samt Pfeilen dazwischen zum Kopieren. */
  ausschnitt(ids) {
    const alle = mitInhalt(this.karten(), ids);
    return { karten: this.karten().filter((k) => alle.has(k.id)), pfeile: this.pfeile().filter((p) => alle.has(p.von) && alle.has(p.nach)).map(({ id, ...p }) => p) };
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
        if (neu.has(p?.von) && neu.has(p?.nach) && p.von !== p.nach) this.#pfeil(neueId(), { von: neu.get(p.von), nach: neu.get(p.nach), ...ansaetze(p.vonAn, p.nachAn) });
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
