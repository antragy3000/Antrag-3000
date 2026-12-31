// Rückfragen und Hinweise im eigenen Fenster (FrageFenster.svelte).
//
//   if (!(await fragen("Beleg 3 löschen?", "Beleg löschen"))) return;
//   melden("Die Datei konnte nicht geöffnet werden.\n" + e);
//
// Bei fragen() immer await! Ohne await gälte jede Frage sofort als „Ja“.
//
// Warum nicht confirm() und alert() des Browsers? Das Dialog-Paket
// (tauri-plugin-dialog) ersetzt beide im Programm durch Fassungen, die nicht
// warten; confirm() zeigt in Version 2.7.1 nicht einmal ein Fenster.
// `if (!confirm(…))` ließ darum bis 0.7.1 alles ohne Rückfrage durch.
// `npm run rueckfragen` passt auf, dass das nicht zurückkommt.
import { writable } from "svelte/store";

/**
 * Was gerade gefragt oder gemeldet wird, das Älteste zuerst.
 * @typedef {{ text: string, ja: string | null, fertig: (antwort: boolean) => void }} Frage
 * @type {import("svelte/store").Writable<Frage[]>}
 */
export const offeneFragen = writable([]);

/**
 * @param {string} text
 * @param {string | null} ja Beschriftung des Ja-Knopfs; null = nur ein Hinweis
 * @returns {Promise<boolean>}
 */
const zeigen = (text, ja) =>
  new Promise((weiter) => {
    /** @type {Frage} */
    const frage = {
      text,
      ja,
      fertig: (antwort) => {
        offeneFragen.update((l) => l.filter((x) => x !== frage));
        weiter(antwort === true);
      },
    };
    offeneFragen.update((l) => [...l, frage]);
  });

/**
 * Fragt nach und wartet auf die Antwort. Abbrechen, Escape und ein Klick
 * neben das Fenster heißen „Nein“.
 * @param {string} text endet die erste Aussage mit „?“, wird sie zur Überschrift
 * @param {string} ja sagt, was passiert (z. B. „Beleg löschen“), nicht nur „OK“
 */
export const fragen = (text, ja) => zeigen(text, ja);

/** Hinweis mit „OK“. @param {string} text */
export const melden = (text) => zeigen(text, null);

/** Beim Sperren: Alle offenen Fragen gelten als „Nein“ und verschwinden. */
export function fragenAbbrechen() {
  /** @type {Frage[]} */
  let alle = [];
  offeneFragen.subscribe((l) => (alle = l))();
  for (const f of alle) f.fertig(false);
}

/**
 * Teilt den Text in Überschrift und Rest.
 * @param {string} text
 * @returns {{ titel: string, rest: string }}
 */
export function aufteilen(text) {
  const m = String(text).match(/^([^\n?]{1,160}\?)\s*([\s\S]*)$/) ?? String(text).match(/^([^\n]{1,160})\n+([\s\S]+)$/);
  return m ? { titel: m[1].trim(), rest: m[2].trim() } : { titel: "Hinweis", rest: String(text).trim() };
}
