// Inhalt eines Moodboards – reine Logik ohne Fenster, mit `npm test` prüfbar.
// Speichern, Rückgängig und Textänderungen erledigt blattinhalt.js (Yjs).
//
// Karten (Datenstufe 1, bleibt auf dem Computer), jede mit `text` und `o`:
//   bild:   {bild, b, h, quelle, rechte}   text = Titel
//   farben: {farben: ["#rrggbb", …]}       text = wofür
//   notiz:  {f}                            text = die Notiz
// `o` ist nur die Reihenfolge (eine Zahl). WARUM eine Zahl statt einer Liste:
// Beim Verschieben ändert sich so nur EINE Karte; verschieben später zwei
// Leute gleichzeitig etwas, geht keine verloren oder doppelt.
// Wo etwas steht, bestimmt allein die Reihenfolge: Das Fenster füllt Spalten.
import { Blattinhalt, bildAngaben, textSauber, zahl } from "./blattinhalt.js";
import { istFarbe } from "./farben.js";
import { kartenfarbe, vorschau } from "./tafel.js";

export const ARTEN = { bild: "Bild", farben: "Farbreihe", notiz: "Notiz" };
export const FARBEN_MAX = 12;

/** Angaben einer Karte prüfen und begrenzen. Unbekannte Art oder unbrauchbar -> null. */
export function sauber(k) {
  if (!Object.hasOwn(ARTEN, k?.art ?? "")) return null;
  const r = { art: k.art, o: zahl(k.o, 0, -1e12, 1e12), text: textSauber(k.text) };
  if (k.art === "bild") {
    const angaben = bildAngaben(k);
    if (!angaben) return null;
    Object.assign(r, angaben, { b: zahl(k.b, 4, 1, 20000), h: zahl(k.h, 3, 1, 20000) });
  } else if (k.art === "farben") {
    r.farben = (Array.isArray(k.farben) ? k.farben : []).filter(istFarbe).slice(0, FARBEN_MAX);
    if (!r.farben.length) return null;
  } else r.f = kartenfarbe(k.f);
  return r;
}

export class Moodboard extends Blattinhalt {
  _arten = ARTEN;

  constructor(inhalt) {
    super(inhalt, sauber);
  }

  /** Alle Karten in ihrer Reihenfolge. */
  karten = () => [...this._fertig.values()].sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : 1));

  /** Zahl für einen Platz vor `vor` (null = ganz hinten). Rechnet nötigenfalls alle neu; nur innerhalb einer Handlung rufen. */
  #platz(vor, ohne = null) {
    const liste = this.karten().filter((k) => k.id !== ohne);
    const i = vor ? liste.findIndex((k) => k.id === vor) : -1;
    if (i < 0) return (liste.at(-1)?.o ?? 0) + 1;
    if (i === 0) return liste[0].o - 1;
    const o = (liste[i - 1].o + liste[i].o) / 2;
    if (o > liste[i - 1].o && o < liste[i].o) return o;
    // Kein Platz mehr dazwischen (nach sehr vielen Malen an derselben Stelle).
    liste.forEach((k, j) => this._karten.get(k.id).set("o", j));
    return i - 0.5;
  }

  /** Neue Karte vor `vor` (null = ganz hinten). -> Kennung */
  anlegen(art, mehr = {}, weiter = false, vor = null) {
    let id;
    this._handlung(() => (id = this._neu({ ...mehr, art, o: this.#platz(vor) }, true)), weiter);
    return id;
  }

  /** Vor eine andere Karte stellen, null = ans Ende. */
  verschieben(id, vor, weiter = false) {
    if (id === vor || !this._fertig.has(id)) return;
    this._handlung(() => this._karten.get(id).set("o", this.#platz(vor, id)), weiter);
  }
  /** Einen Platz nach vorn (-1) oder hinten (1). -> neuer Platz ab 1, oder 0, wenn es nicht weitergeht */
  ruecken(id, um, weiter = false) {
    const liste = this.karten(), i = liste.findIndex((k) => k.id === id), j = i + um;
    if (i < 0 || j < 0 || j >= liste.length) return 0;
    this.verschieben(id, um < 0 ? liste[j].id : (liste[j + 1]?.id ?? null), weiter);
    return j + 1;
  }

  loeschen(id) {
    this._handlung(() => this._karten.delete(id));
  }

  /** Farben an eine Farbreihe hängen; was schon drin ist, nicht doppelt. -> wie viele dazukamen */
  farbenDazu(id, farben) {
    const alt = this._fertig.get(id)?.farben;
    if (!alt) return 0;
    const neu = [...new Set([...alt, ...farben.filter(istFarbe)])].slice(0, FARBEN_MAX);
    this.aendern({ [id]: { farben: neu } });
    return Math.max(0, neu.length - alt.length);
  }

  vorschau = () => vorschau(lage(this.karten()));
}

/** Ungefähre Lage in Spalten, nur für das winzige Abbild in der Übersicht. */
function lage(karten, spalten = 4, breite = 230, abstand = 14) {
  const hoehen = Array(Math.min(spalten, Math.max(1, karten.length))).fill(0), r = [];
  for (const k of karten) {
    const s = hoehen.indexOf(Math.min(...hoehen)), x = s * (breite + abstand), y = hoehen[s];
    let h = 120;
    if (k.art === "bild") h = Math.min(700, (breite * k.h) / k.b), r.push({ art: "bild", x, y, b: breite, h });
    else if (k.art === "farben") k.farben.forEach((f, i) => r.push({ art: "farbe", f, x: x + (i * breite) / k.farben.length, y, b: breite / k.farben.length, h }));
    else r.push({ art: "zettel", f: k.f, x, y, b: breite, h });
    hoehen[s] += h + abstand;
  }
  return r;
}

// ---- Austausch mit der Tafel (Knopf „Auf die Tafel legen“, Kopieren und Einfügen) ----
const AUF_TAFEL = 360; // längste Seite eines Bildes auf der Tafel

/** Karte, wie die Tafel sie anlegt, oder null (Farbreihen gibt es dort nicht). */
export function alsTafelkarte(k) {
  if (k?.art === "notiz") return { art: "zettel", text: k.text, f: k.f };
  if (k?.art !== "bild") return null;
  const { bild, text, quelle, rechte } = k, q = AUF_TAFEL / Math.max(k.b, k.h);
  return { art: "bild", bild, text, quelle, rechte, b: Math.max(1, Math.round(k.b * q)), h: Math.max(1, Math.round(k.h * q)) };
}

/** Kopierte Karten von der Tafel: Bilder und beschriebene Zettel, Rest fällt weg. */
export function ausTafelkarten(karten) {
  return (Array.isArray(karten) ? karten : []).slice(0, 500).flatMap((k) => {
    const neu = k?.art === "bild" ? { ...k } : k?.art === "zettel" && String(k.text ?? "").trim() ? { art: "notiz", text: k.text, f: k.f } : null;
    return neu && sauber(neu) ? [sauber(neu)] : [];
  });
}
