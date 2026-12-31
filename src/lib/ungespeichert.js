// Ungespeicherte Änderungen in Formularen mit „Speichern"-Knopf
// (Sammel-Formular, Kostenplan, Stammdaten). Die Formulare melden hier, ob
// sie gerade etwas Ungespeichertes enthalten; vor einem Wechsel des Reiters
// oder Projekts fragt die Seite nach, statt die Eingaben still zu verwerfen.

import { fragen } from "./frage.js";

/** @type {Map<string, string>} Formular-Schlüssel → Beschriftung für die Frage */
const offen = new Map();

/**
 * Ein Formular meldet seinen Stand. Beim Schließen des Formulars mit
 * `aktiv = false` abmelden.
 * @param {string} schluessel z. B. "kostenplan"
 * @param {string} beschriftung z. B. "im Kostenplan"
 * @param {boolean} aktiv gibt es ungespeicherte Änderungen?
 */
export function ungespeichertMelden(schluessel, beschriftung, aktiv) {
  if (aktiv) offen.set(schluessel, beschriftung);
  else offen.delete(schluessel);
}

/**
 * Darf die Ansicht gewechselt werden? Ohne offene Änderungen sofort ja,
 * sonst entscheidet die Nutzerin/der Nutzer (immer mit await aufrufen).
 * Die Meldung bleibt stehen, bis das Formular sich selbst abmeldet: Wer danach
 * doch hierbleibt (falsches Passwort, Fenster geschlossen), wird wieder gefragt.
 * @returns {Promise<boolean>}
 */
export async function verlassenErlaubt() {
  if (offen.size === 0) return true;
  const wo = [...offen.values()].join(" und ");
  return await fragen(
    `Ohne Speichern weiter? Du hast ungespeicherte Änderungen ${wo}. Sie gehen dann verloren.\n\n` +
      "Mit „Abbrechen“ bleibst du hier und kannst zuerst speichern.",
    "Ohne Speichern weiter",
  );
}
