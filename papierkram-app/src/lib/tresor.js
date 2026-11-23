// Verbindung zum Tresor im Rust-Teil. Das Fenster sieht nie Schluessel oder
// Dateien – es schickt nur Passwort/Daten und bekommt entschluesselte Daten.
//
// Jede Buchhaltung ist eine eigene verschluesselte Datei. Mehrere koennen
// dasselbe Passwort haben (dann oeffnet ein Entsperren alle) oder ein
// eigenes (dann bleibt sie zu, bis man sie gezielt oeffnet).
import { invoke } from "@tauri-apps/api/core";
import { neueBuchhaltung, normalisieren } from "./buchhaltung.js";

export const status = () => invoke("tresor_status"); // "fehlt" | "vorhanden"

/** IDs aller Buchhaltungen auf diesem Computer, auch der gesperrten. */
export const liste = () => invoke("tresor_liste");

/** Neue Buchhaltung anlegen und gleich offen halten. Gibt {id, daten} zurueck. */
export async function erstellen(passwort, { name, rechtsform }, appVersion) {
  const daten = neueBuchhaltung({ name, rechtsform }, new Date().toISOString(), appVersion);
  const id = await invoke("tresor_erstellen", { passwort, daten: JSON.stringify(daten) });
  return { id, daten };
}

/**
 * Oeffnet alle Buchhaltungen mit diesem Passwort. Daten aus aelteren
 * Programmversionen werden dabei um neue Felder ergaenzt.
 */
export async function entsperren(passwort) {
  const offen = await invoke("tresor_entsperren", { passwort });
  return offen.map((o) => ({ id: o.id, daten: normalisieren(JSON.parse(o.daten)) }));
}

export const speichern = (id, daten) => invoke("tresor_speichern", { org: id, daten: JSON.stringify(daten) });

/** Stimmt das Passwort fuer diese (offene) Buchhaltung? */
export const passwortPruefen = (id, passwort) => invoke("tresor_passwort_pruefen", { org: id, passwort });

export const sperren = () => invoke("tresor_sperren");
