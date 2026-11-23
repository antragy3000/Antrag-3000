// Verbindung zum Tresor im Rust-Teil. Das Fenster sieht nie Schluessel oder
// Dateien – es schickt nur Passwort/Daten und bekommt entschluesselte Daten.
import { invoke } from "@tauri-apps/api/core";

export const FORMAT = "papierkram-buchhaltung";
export const FORMAT_VERSION = 1;

/** Grundgeruest einer neuen Buchhaltung (wird in P1 erweitert). */
export function neueBuchhaltung(name) {
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    name: name.trim(),
    land: "DE",
    waehrung: "EUR",
    angelegt_am: new Date().toISOString(),
  };
}

export const status = () => invoke("tresor_status"); // "fehlt" | "vorhanden"

export async function erstellen(passwort, name) {
  const daten = neueBuchhaltung(name);
  const id = await invoke("tresor_erstellen", { passwort, daten: JSON.stringify(daten) });
  return [{ id, daten }];
}

export async function entsperren(passwort) {
  const offen = await invoke("tresor_entsperren", { passwort });
  return offen.map((o) => ({ id: o.id, daten: JSON.parse(o.daten) }));
}

export const sperren = () => invoke("tresor_sperren");
