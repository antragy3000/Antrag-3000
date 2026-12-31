// Abgleich geteilter Projekte (Schritt B7a): eigene und fremde Stände zu
// einem zusammenführen – reine Logik ohne Netz, mit `npm test` prüfbar.
//
// WARUM so: Den INHALT der Blätter hält schon heute Yjs (blattinhalt.js). Yjs
// kann zwei Stände immer zusammenführen, ohne dass einer den anderen
// überschreibt. Die ANGABEN zum Projekt (Name, welche Blätter es gibt, wie sie
// heißen) stehen dagegen als einfaches JSON im Tresor. Damit auch das sauber
// zusammenläuft – zum Beispiel: A benennt ein Blatt um, B löscht ein anderes –,
// bekommt jedes geteilte Projekt dazu ein kleines Yjs-Dokument „Angaben“.
//
// Ablauf beim Abgleichen (die Reihenfolge ist wichtig):
//   1. Eigene Änderungen seit dem letzten Mal ins Angaben-Dokument übertragen.
//   2. Fremde Stände dazunehmen (Angaben und Inhalt jedes Blatts).
//   3. Ergebnis zurück ins Projekt schreiben.
// Wer ein Blatt löscht, gewinnt gegen jemanden, der es gleichzeitig ändert.
//
// BLÄTTER AUS NEUEREN FASSUNGEN: Im Team haben nicht alle dieselbe Version. Ein
// Blatt, dessen Art diese Fassung nicht kennt, wird nur aufbewahrt: Es steht in
// `projekt.unbekannt` ([{id, art, name, nach, inhalt, bilder}]; nach = Kennung
// des Blatts davor), wird nie gezeigt, reist unverändert weiter und verschwindet
// nur, wenn es jemand mit der neueren Fassung löscht. Nach dem Update kommt es
// von selbst an seinen Platz (brainstorm.js, normalisieren).
//
// Datenstufe: Das Angaben-Dokument enthält nur Projekt-Name sowie Art, Name und
// Reihenfolge der Blätter. Es wird nur verschlossen geteilt (CLAUDE.md,
// Grundprinzip 6) und lokal im Tresor beim Projekt gemerkt.
import * as Y from "yjs";
import { artBekannt, BLATT_ARTEN, nameBereinigen } from "./brainstorm.js";
import { ausText, bilderSuchen, zuText } from "./blattinhalt.js";
import { Leute } from "./leute.js";
import { Moodboard } from "./moodboard.js";
import { Tafel } from "./tafel.js";
import { BLAETTER_MAX } from "./teilen.js";
import { Zeitplan } from "./zeitplan.js";

export const KERNE = { tafel: Tafel, moodboard: Moodboard, zeitplan: Zeitplan };
const EIGEN = "eigen";
const FREMD = "fremd";
const kennungOk = (id) => typeof id === "string" && /^[a-z0-9]{1,64}$/.test(id);

/** Name, Blätter und deren Reihenfolge eines geteilten Projekts, als Yjs-Dokument. */
export class ProjektAngaben {
  doc = new Y.Doc();
  #projekt = this.doc.getMap("projekt");
  #blaetter = this.doc.getMap("blaetter"); // Kennung -> Y.Map {art, name, pos}

  /** @param {string | undefined} inhalt gemerkter Stand (Base64); fehlt er, ist das Dokument leer. */
  constructor(inhalt) {
    if (inhalt) Y.applyUpdate(this.doc, ausText(inhalt), "laden");
  }

  inhalt = () => zuText(Y.encodeStateAsUpdate(this.doc));
  /** Fremden Stand (Bytes) dazunehmen. */
  dazu = (bytes) => Y.applyUpdate(this.doc, bytes, FREMD);
  name = () => nameBereinigen(this.#projekt.get("name"));

  /** Alle Blätter in ihrer Reihenfolge, auch die mit unbekannter Art. Kaputte Einträge zählen nicht, bleiben aber stehen. */
  #alle() {
    const l = [];
    for (const [id, m] of this.#blaetter.entries()) {
      const art = m instanceof Y.Map ? m.get("art") : null;
      if (!kennungOk(id) || typeof art !== "string" || !art || art.length > 64) continue;
      const pos = Number.isFinite(m.get("pos")) ? m.get("pos") : 0;
      l.push({ id, art, name: nameBereinigen(m.get("name")) || (artBekannt(art) ? BLATT_ARTEN[art] : ""), pos });
    }
    return l.sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1)).map(({ pos, ...b }, i, alle) => ({ ...b, nach: alle[i - 1]?.id ?? null }));
  }
  anzahl = () => this.#alle().length;
  /** Blätter, die diese Fassung zeigen kann. */
  liste = () => this.#alle().filter((b) => artBekannt(b.art)).map(({ nach, ...b }) => b);
  /** Blätter aus einer neueren Fassung: nur aufbewahren. */
  unbekannte = () => this.#alle().filter((b) => !artBekannt(b.art));

  /** Schritt 1: Was sich am Projekt seit dem letzten Abgleich geändert hat, ins Dokument übertragen. */
  ausProjekt(projekt) {
    this.doc.transact(() => {
      if (this.#projekt.get("name") !== projekt.name) this.#projekt.set("name", projekt.name);
      // Unbekannte behalten ihren Platz hinter dem Blatt, nach dem sie standen.
      const dort = this.unbekannte(), reihe = [...projekt.blaetter];
      for (const u of [...dort, ...(projekt.unbekannt ?? []).filter((x) => !dort.some((d) => d.id === x.id) && !this.#blaetter.has(x.id))]) {
        reihe.splice(reihe.findIndex((b) => b.id === u.nach) + 1, 0, u);
      }
      const da = new Set(), bekannt = this.liste(), fremd = new Set(dort.map((b) => b.id));
      reihe.forEach((b, pos) => {
        da.add(b.id);
        let m = this.#blaetter.get(b.id);
        if (!(m instanceof Y.Map)) {
          m = new Y.Map();
          this.#blaetter.set(b.id, m);
        }
        for (const [f, w] of [...(fremd.has(b.id) ? [] : [["art", b.art], ["name", b.name]]), ["pos", pos]]) if (m.get(f) !== w) m.set(f, w);
      });
      // Nur löschen, was man hier auch sehen und löschen konnte.
      for (const { id } of bekannt) if (!da.has(id)) this.#blaetter.delete(id);
    }, EIGEN);
  }
}

/** Inhalt eines Blatts mit fremden Ständen zusammenführen. -> neuer Inhalt (Base64) oder null, wenn sich nichts geändert hat */
function inhaltZusammen(inhalt, fremde) {
  if (!fremde.length) return null;
  const doc = new Y.Doc();
  if (inhalt) Y.applyUpdate(doc, ausText(inhalt));
  // Ganzen Stand vergleichen, nicht nur die Zähler: Ein fremdes Löschen
  // ändert die Zähler nicht, nur die Liste des Gelöschten.
  const vorher = zuText(Y.encodeStateAsUpdate(doc));
  for (const f of fremde) Y.applyUpdate(doc, f, FREMD);
  const nachher = zuText(Y.encodeStateAsUpdate(doc));
  return nachher === vorher ? null : nachher;
}

/**
 * Projekt mit fremden Ständen zusammenführen.
 * @param {object} projekt       das eigene Projekt (wie im Tresor)
 * @param {string | undefined} angaben  gemerktes Angaben-Dokument (Base64)
 * @param {{angaben: Uint8Array, blaetter: Map<string, Uint8Array>, leute: Uint8Array | null}[]} fremde  aus standLesen (teilen.js)
 * @param {string} jetzt
 * @returns {{ projekt: object, angaben: string, geaendert: boolean }}  wirft bei kaputten fremden Daten, dann bleibt alles, wie es war
 */
export function zusammenfuehren(projekt, angaben, fremde, jetzt) {
  const a = new ProjektAngaben(angaben);
  a.ausProjekt(projekt);
  for (const f of fremde) a.dazu(f.angaben);
  if (a.anzahl() > BLAETTER_MAX) throw new Error("Dieses geteilte Projekt hat zu viele Blätter.");
  let liste = a.liste();
  // Haben zwei Leute gleichzeitig verschiedene Blätter gelöscht, bliebe keins
  // übrig. Ein Projekt braucht aber eins: Das erste eigene kommt zurück.
  if (!a.anzahl() && projekt.blaetter.length) {
    a.ausProjekt({ ...projekt, blaetter: projekt.blaetter.slice(0, 1) });
    liste = a.liste();
  }
  let geaendert = a.name() !== projekt.name;
  const blaetter = liste.map((b) => {
    const alt = projekt.blaetter.find((x) => x.id === b.id);
    const neuerInhalt = inhaltZusammen(alt?.inhalt, fremde.map((f) => f.blaetter.get(b.id)).filter(Boolean));
    let blatt = alt && alt.art === b.art ? { ...alt, name: b.name } : { id: b.id, art: b.art, name: b.name };
    if (neuerInhalt) {
      // Mit dem echten Blatt öffnen: prüft den Inhalt und liefert Bilder und Vorschau neu.
      const kern = new KERNE[b.art](neuerInhalt);
      blatt = { ...blatt, inhalt: neuerInhalt, bilder: kern.bilder(), vorschau: kern.vorschau() };
    }
    if (!alt || alt.name !== blatt.name || alt.art !== blatt.art || neuerInhalt) geaendert = true;
    return blatt;
  });
  if (blaetter.length !== projekt.blaetter.length || blaetter.some((b, i) => b.id !== projekt.blaetter[i].id)) geaendert = true;
  const unbekannt = a.unbekannte().map((b) => {
    const alt = [...(projekt.unbekannt ?? []), ...projekt.blaetter].find((x) => x.id === b.id);
    const inhalt = inhaltZusammen(alt?.inhalt, fremde.map((f) => f.blaetter.get(b.id)).filter(Boolean)) ?? alt?.inhalt;
    return { ...b, ...(inhalt ? { inhalt, bilder: inhalt === alt?.inhalt && alt.bilder ? alt.bilder : bilderSuchen(inhalt) } : {}) };
  });
  if (JSON.stringify(unbekannt) !== JSON.stringify(projekt.unbekannt ?? [])) geaendert = true;
  const leuteNeu = inhaltZusammen(projekt.leute?.inhalt, fremde.map((f) => f.leute).filter(Boolean));
  if (leuteNeu) {
    new Leute(leuteNeu);
    geaendert = true;
  }
  const { unbekannt: _u, ...bisher } = projekt;
  const neu = {
    ...bisher,
    name: a.name() || projekt.name || "Ohne Namen",
    blaetter,
    ...(unbekannt.length ? { unbekannt } : {}),
    ...(leuteNeu ? { leute: { inhalt: leuteNeu } } : {}),
    ...(geaendert ? { geaendert_am: jetzt } : {}),
  };
  return { projekt: neu, angaben: a.inhalt(), geaendert };
}

/**
 * Ein geteiltes Projekt zum ersten Mal auf diesen Computer holen.
 * WARUM ein eigener Weg: Würde man mit einem leeren Projekt zusammenführen,
 * gälte dessen leerer Name als eigene Änderung und könnte den richtigen Namen
 * bei allen überschreiben. Hier gelten zuerst nur die fremden Angaben.
 * @param {string} id  Kennung des Projekts (bei allen dieselbe)
 * @returns {{ projekt: object, angaben: string }}  wirft bei leeren oder kaputten Ständen
 */
export function uebernehmen(id, fremde, jetzt) {
  const a = new ProjektAngaben();
  for (const f of fremde) a.dazu(f.angaben);
  const blaetter = a.liste();
  if (!kennungOk(id) || !a.anzahl()) throw new Error("Dieses geteilte Projekt ist noch leer oder beschädigt.");
  const leer = { id, name: a.name() || "Ohne Namen", angelegt_am: jetzt, geaendert_am: jetzt, archiviert: false, blaetter };
  const { projekt, angaben } = zusammenfuehren(leer, a.inhalt(), fremde, jetzt);
  return { projekt, angaben };
}
