// Datenmodell von Dispo 3000 – reine Logik ohne Fenster und ohne Tresor,
// darum mit `npm test` pruefbar.
//
// Eine ORGANISATION (Gruppe, Haus oder Festival-Team) ist eine eigene,
// verschluesselte Tresor-Datei. In D0 steht darin nur das Noetigste; ab D1
// kommen Zeitraeume, Produktionen, Spielstaetten, Personen und Termine dazu.
// WARUM schon jetzt "format" und "version": So erkennt eine spaetere
// Programmversion alte Daten und kann sie gezielt ergaenzen (normalisieren),
// statt an fehlenden Feldern zu scheitern.

export const FORMAT = "dispo-organisation";
export const FORMAT_VERSION = 1;
export const NAME_MAX = 80;

/** Name bereinigen: Leerraum zusammenfassen, Laenge begrenzen. */
export function nameBereinigen(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
}

/** Fehlertext fuer einen ungueltigen Namen, sonst "". */
export function namePruefen(name) {
  return nameBereinigen(name) ? "" : "Bitte gib deiner Gruppe oder deinem Haus einen Namen.";
}

/** Grundgeruest einer neuen Organisation. */
export function neueOrganisation(name, jetzt, appVersion) {
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    name: nameBereinigen(name),
    angelegt_am: jetzt,
    app_version: appVersion,
  };
}

/**
 * Daten aus dem Tresor pruefen und um fehlende Felder ergaenzen.
 * Fremde oder zu neue Dateien werden abgelehnt, nie still "repariert".
 */
export function normalisieren(daten) {
  if (!daten || typeof daten !== "object" || daten.format !== FORMAT) {
    throw new Error("Diese Datei gehört nicht zu Dispo 3000.");
  }
  if (!Number.isInteger(daten.version) || daten.version > FORMAT_VERSION) {
    throw new Error("Diese Daten stammen aus einer neueren Dispo-Version. Bitte Dispo 3000 aktualisieren.");
  }
  return { ...daten, name: nameBereinigen(daten.name) || "Ohne Namen" };
}
