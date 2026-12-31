// Personen und Räume eines Projekts – reine Logik, mit `npm test` prüfbar.
// Sie gelten für alle Zeitpläne des Projekts und liegen darum nicht im Blatt,
// sondern am Projekt (`leute`, siehe brainstorm.js).
//
// Karten (Datenstufe 1, bleibt auf dem Computer):
//   person: {aufgabe, weg: [{von, bis}]}   text = Rufname; weg = Tage, an denen die Person nicht da ist
//   raum:   {}                             text = Name
// Bewusst schlank: Ein Name genügt. Adressen, Kontakte und der Grund einer
// Abwesenheit gehören in Dispo 3000.
//
// Seit B6b (21.12.2026) kann eine Karte aus Dispo 3000 stammen: Feld `dispo`
// = Kennung der Person bzw. des Raums dort. Solche Karten hält ausDispo()
// aktuell; in Brainstorm werden sie nicht bearbeitet (dispoLeute.js).
import * as Y from "yjs";
import { Blattinhalt, textSauber } from "./blattinhalt.js";
import { neueId } from "./kennung.js";
import { NAME_MAX, nameBereinigen, namePruefen } from "./brainstorm.js";
import { tagOk } from "./tage.js";

/** Kennung einer Person oder eines Raums in Dispo 3000. */
export const DISPO_ID = /^[A-Za-z0-9_-]{1,64}$/;
const klein = (s) => s.toLocaleLowerCase("de");

const wegSauber = (liste) =>
  (Array.isArray(liste) ? liste : [])
    .filter((w) => tagOk(w?.von) && tagOk(w?.bis) && w.bis >= w.von)
    .map(({ von, bis }) => ({ von, bis }))
    .sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis))
    .slice(0, 200);

export function sauber(k) {
  const text = textSauber(k?.text, NAME_MAX);
  const herkunft = DISPO_ID.test(k?.dispo ?? "") ? { dispo: k.dispo } : {};
  if (k?.art === "raum") return { art: "raum", text, ...herkunft };
  if (k?.art === "person") return { art: "person", text, aufgabe: textSauber(k.aufgabe, NAME_MAX), weg: wegSauber(k.weg), ...herkunft };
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

  /**
   * Personen und Räume aus Dispo 3000 einspielen (B6b). `liste` ist schon geprüft
   * (dispoLeute.js): {personen: [{id, rufname, aufgabe, weg}], raeume: [{id, name}]}.
   * - Schon aus Dispo: Name, Aufgabe und „nicht da“ werden nachgezogen.
   * - Selbst angelegt mit gleichem Namen: wird mit Dispo verknüpft (keine Doppelten).
   * - Neu: kommt dazu.
   * - In Dispo nicht mehr da (archiviert, gelöscht): Die Karte bleibt als eigene
   *   Person stehen – Termine, in denen sie vorkommt, sollen nicht leer werden.
   * Nicht im Strg+Z. -> Zahl der geänderten Karten
   */
  ausDispo(liste) {
    let n = 0;
    this._vonAussen(() => {
      for (const art of ["person", "raum"]) {
        const eintraege = (art === "person" ? liste.personen : liste.raeume) ?? [];
        // Eigene Liste: Während der Änderung ist _fertig noch auf dem alten Stand.
        const alle = [...this._fertig.values()].filter((k) => k.art === art).map((k) => ({ ...k }));
        const da = new Set(eintraege.map((e) => e.id));
        for (const k of alle) {
          if (k.dispo && !da.has(k.dispo)) (this._karten.get(k.id).delete("dispo"), delete k.dispo, n++);
        }
        for (const e of eintraege) {
          const name = nameBereinigen(art === "person" ? e.rufname : e.name).slice(0, NAME_MAX);
          if (!name) continue;
          const felder = art === "person" ? { aufgabe: textSauber(e.aufgabe, NAME_MAX), weg: wegSauber(e.weg) } : {};
          const k = alle.find((x) => x.dispo === e.id) ?? alle.find((x) => !x.dispo && klein(x.text) === klein(name));
          // Gleicher Name schon bei einer anderen Karte? Dann ein Zusatz, sonst wüsste man in der Auswahl nicht, wer wer ist.
          const belegt = (t) => alle.some((x) => x.id !== k?.id && klein(x.text) === klein(t));
          const ziel = belegt(name) ? `${name.slice(0, NAME_MAX - 8)} (Dispo)` : name;
          if (!k) {
            const id = neueId();
            this._setzen(id, { art, text: ziel, ...felder, dispo: e.id });
            alle.push({ id, art, text: ziel, ...felder, dispo: e.id });
            n++;
            continue;
          }
          const m = this._karten.get(k.id);
          let geaendert = false;
          if (k.dispo !== e.id) (m.set("dispo", e.id), (geaendert = true));
          if (k.text !== ziel) {
            const t = m.get("text");
            if (t instanceof Y.Text) (t.delete(0, t.length), t.insert(0, ziel));
            else m.set("text", new Y.Text(ziel)); // Kaputtes aus einem geteilten Projekt
            geaendert = true;
          }
          for (const [f, w] of Object.entries(felder)) if (JSON.stringify(k[f]) !== JSON.stringify(w)) (m.set(f, w), (geaendert = true));
          Object.assign(k, felder, { text: ziel, dispo: e.id });
          if (geaendert) n++;
        }
      }
    });
    return n;
  }

  /** Termine behalten den Verweis: Kommt die Person mit Strg+Z zurück, steht sie überall wieder drin. */
  loeschen(id) {
    this._handlung(() => this._karten.delete(id));
  }

  vorschau = () => null;
}
