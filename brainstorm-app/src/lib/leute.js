// Personen und Räume eines Projekts – reine Logik, mit `npm test` prüfbar.
// Sie gelten für alle Zeitpläne des Projekts und liegen darum nicht im Blatt,
// sondern am Projekt (`leute`, siehe brainstorm.js).
//
// Karten (Datenstufe 1, bleibt auf dem Computer):
//   person: {aufgabe, weg: [{von, bis}]}   text = Rufname; weg = Tage, an denen die Person nicht da ist
//   raum:   {}                             text = Name
// Bewusst schlank: Ein Name genügt. Adressen, Kontakte und der Grund einer
// Abwesenheit gehören in Dispo 3000.
import { Blattinhalt, textSauber } from "./blattinhalt.js";
import { NAME_MAX, nameBereinigen, namePruefen } from "./brainstorm.js";
import { tagOk } from "./tage.js";

const wegSauber = (liste) =>
  (Array.isArray(liste) ? liste : [])
    .filter((w) => tagOk(w?.von) && tagOk(w?.bis) && w.bis >= w.von)
    .map(({ von, bis }) => ({ von, bis }))
    .sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis))
    .slice(0, 200);

export function sauber(k) {
  const text = textSauber(k?.text, NAME_MAX);
  if (k?.art === "raum") return { art: "raum", text };
  if (k?.art === "person") return { art: "person", text, aufgabe: textSauber(k.aufgabe, NAME_MAX), weg: wegSauber(k.weg) };
  return null;
}

/** Zeilen „nicht da von … bis …“ aus dem Fenster prüfen. Fehlt das Ende, ist es ein einzelner Tag. -> {fehler, weg} */
export function wegPruefen(zeilen) {
  const weg = zeilen.filter((z) => z.von || z.bis).map((z) => ({ von: z.von, bis: z.bis || z.von }));
  const schlecht = weg.find((w) => !tagOk(w.von) || !tagOk(w.bis) || w.bis < w.von);
  if (schlecht) return { fehler: tagOk(schlecht.von) && tagOk(schlecht.bis) ? "Bei „nicht da“ liegt ein Ende vor dem Anfang." : "Bitte prüfe die Tage bei „nicht da“.", weg };
  return { fehler: "", weg };
}

export class Leute extends Blattinhalt {
  constructor(inhalt) {
    super(inhalt, sauber);
  }

  #liste = (art) => [...this._fertig.values()].filter((k) => k.art === art).sort((a, b) => a.text.localeCompare(b.text, "de") || (a.id < b.id ? -1 : 1));
  personen = () => this.#liste("person");
  raeume = () => this.#liste("raum");

  /** Gleiche Namen sind verboten, sonst wüsste man in der Auswahl nicht, wer wer ist. -> {fehler, name} */
  pruefen = (art, name, eigeneId = null) =>
    namePruefen(name, this.#liste(art).map((k) => ({ id: k.id, name: k.text })), eigeneId, {
      leer: art === "raum" ? "Bitte gib dem Raum einen Namen." : "Bitte gib einen Namen ein.",
      schon: (e) => (art === "raum" ? `Den Raum „${e.name}“ gibt es schon.` : `„${e.name}“ gibt es schon. Nimm einen Zusatz dazu, zum Beispiel „${e.name} M.“.`),
    });

  /** Wirft bei leerem oder doppeltem Namen. -> Kennung */
  anlegen(art, name, mehr = {}) {
    const n = this.pruefen(art, name);
    if (n.fehler) throw new Error(n.fehler);
    return this._neu({ ...mehr, art, text: n.name });
  }

  setzen(id, { text, ...felder }) {
    this._handlung(() => {
      if (text !== undefined) this.text(id, nameBereinigen(text), true);
      this.aendern({ [id]: felder }, true);
    });
  }

  /** Termine behalten den Verweis: Kommt die Person mit Strg+Z zurück, steht sie überall wieder drin. */
  loeschen(id) {
    this._handlung(() => this._karten.delete(id));
  }

  vorschau = () => null;
}
