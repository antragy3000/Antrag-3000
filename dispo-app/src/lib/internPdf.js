// Interne Übersichten für „Pläne & Versand“ (H4): Zuschauer-Übersicht und
// Honorare/Gagen. EINE Stelle baut das Blatt – für den Knopf auf der Seite und
// für die Fenster (ZuschauerFenster, HonorarUebersichtFenster).
//
// Diese Blätter werden NIE verschickt: Honorare sind Stufe 1 und verlassen den
// Rechner nicht. Darum laufen sie nicht über VersandFenster.svelte, und der
// Wächter in tests/internPdf-test.mjs prüft, dass es keinen Weg zur Mail gibt.
import { datumGueltig } from "./bestand.js";
import * as bp from "./berichtPdf.js";
import * as hp from "./honorarPdf.js";

/** -> { modell, dok, name } oder null, wenn der Zeitraum nicht stimmt. */
export function zuschauerBlatt(daten, { von, bis }, heute) {
  if (!datumGueltig(von) || !datumGueltig(bis) || von > bis) return null;
  const modell = bp.uebersichtModell(daten, { von, bis, heute, stand: heute });
  return { modell, dok: bp.uebersichtDok(modell), name: `Zuschauer-Übersicht ${von} bis ${bis}` };
}

/** produktionId = null: alle Produktionen. -> { modell, dok, name } */
export function honorarBlatt(daten, produktionId, heute) {
  // Inzwischen gelöschte Produktion: lieber alles als ein leeres Blatt.
  const id = (daten.produktionen ?? []).some((p) => p.id === produktionId) ? produktionId : null;
  const modell = hp.geldModell(daten, { produktionId: id, stand: heute });
  return { modell, dok: hp.geldDok(modell), name: hp.geldDateiname(modell, heute) };
}

/** Satz unter „Anzeigen“ (das Löschen steht in src-tauri/src/versand.rs). */
export const KOPIE_HINWEIS =
  "„Anzeigen“ öffnet das PDF, ohne zu speichern. Dabei bleibt eine unverschlüsselte Kopie in Dispos eigenem Ordner auf diesem Computer; Dispo löscht sie spätestens beim nächsten Start.";
