// Verbindung zum Tresor im Rust-Teil. Das Fenster sieht nie Schluessel oder
// Dateien – es schickt nur Passwort/Daten und bekommt entschluesselte Daten.
//
// Jede Organisation ist eine eigene verschluesselte Datei unter
// %APPDATA%\com.antrag3000.dispo\ (getrennt von Antrag 3000 und Papierkram).
import { invoke } from "@tauri-apps/api/core";
import { neueOrganisation, normalisieren } from "./dispo.js";

export const status = () => invoke("tresor_status"); // "fehlt" | "vorhanden"

/** Kennungen aller Organisationen auf diesem Computer, auch der gesperrten. */
export const liste = () => invoke("tresor_liste");

/** Neue Organisation anlegen und gleich offen halten. -> {id, daten} */
export async function erstellen(passwort, name, appVersion) {
  const daten = neueOrganisation(name, new Date().toISOString(), appVersion);
  const id = await invoke("tresor_erstellen", { passwort, daten: JSON.stringify(daten) });
  return { id, daten };
}

/** Oeffnet alle Organisationen mit diesem Passwort. -> [{id, daten}] */
export async function entsperren(passwort) {
  let offen;
  try {
    offen = await invoke("tresor_entsperren", { passwort });
  } catch (e) {
    // Der Tresor meldet ein falsches Passwort nur als Kurz-Code.
    if (String(e) === "falsches_passwort") throw new Error("Das Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung.");
    throw e;
  }
  return offen.map((o) => ({ id: o.id, daten: normalisieren(JSON.parse(o.daten)) }));
}

export const speichern = (id, daten) => invoke("tresor_speichern", { org: id, daten: JSON.stringify(daten) });

export const sperren = () => invoke("tresor_sperren");

/**
 * Passwort vergessen: ALLE Organisationen beiseitelegen (nicht loeschen).
 * datum = "JJJJ-MM-TT" (wird Teil des Dateinamens alt-<datum>-<id>.enc).
 */
export const neuAufsetzen = (datum) => invoke("tresor_neu_aufsetzen", { datum });
