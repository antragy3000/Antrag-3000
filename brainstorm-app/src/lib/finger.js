// Finger auf der Tafel am Handy: einer schiebt, zwei zoomen, doppelt tippen
// springt heran oder zeigt wieder alles. Reine Logik, mit `npm test` prüfbar.
//
// WARUM nicht der Browser selbst: Der würde die ganze Seite vergrößern, samt
// Knöpfen. Hier bewegt sich nur die Tafel.
import { ZOOM_MIN_HANDY, zoomen } from "./geometrie.js";

const TIPP_WEG = 10; // so weit darf ein Finger beim Tippen rutschen
const TIPP_ZEIT = 300;
const DOPPELT = 350; // höchstens so lang zwischen zwei Tippern
const DOPPELT_WEG = 40;

export class Finger {
  #da = new Map(); // Finger -> [x, y]
  #tipp = null; // {x, y, zeit}, solange es noch ein Tippen sein kann
  #letzter = null; // voriges Tippen

  /** Orte in Pixeln, gemessen ab der Ecke der Tafel. */
  runter(id, x, y, zeit) {
    this.#da.set(id, [x, y]);
    this.#tipp = this.#da.size === 1 ? { x, y, zeit } : null;
  }

  /** -> neue Sicht. Zwei Finger: Was unter ihnen liegt, bleibt unter ihnen. */
  bewegen(id, x, y, sicht) {
    if (!this.#da.has(id)) return sicht;
    if (this.#tipp) {
      if (Math.hypot(x - this.#tipp.x, y - this.#tipp.y) <= TIPP_WEG) return sicht; // Zittern ist kein Schieben
      this.#tipp = null;
    }
    const vorher = this.#mass();
    this.#da.set(id, [x, y]);
    const nun = this.#mass();
    const s = { ...sicht, x: sicht.x + nun.x - vorher.x, y: sicht.y + nun.y - vorher.y };
    return nun.weit && vorher.weit ? zoomen(s, nun.weit / vorher.weit, nun.x, nun.y, ZOOM_MIN_HANDY) : s;
  }

  /** -> "tipp" | "doppelt" | null */
  hoch(id, zeit) {
    if (!this.#da.delete(id)) return null;
    const t = this.#tipp, l = this.#letzter;
    this.#tipp = this.#letzter = null;
    if (!t || zeit - t.zeit > TIPP_ZEIT) return null;
    if (l && t.zeit - l.zeit <= DOPPELT && Math.hypot(t.x - l.x, t.y - l.y) <= DOPPELT_WEG) return "doppelt";
    this.#letzter = { x: t.x, y: t.y, zeit };
    return "tipp";
  }

  /** Der Browser hat die Berührung übernommen (Anruf, Wischen vom Rand). */
  weg(id) {
    this.#da.delete(id);
    this.#tipp = this.#letzter = null;
  }

  /** Mitte und Abstand der ersten beiden Finger. */
  #mass() {
    const [a, b = a] = [...this.#da.values()];
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, weit: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  }
}
