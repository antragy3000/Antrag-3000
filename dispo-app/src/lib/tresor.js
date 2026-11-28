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

/**
 * Stimmt dieses Passwort für diese (offene) Organisation? Dient der Kontrolle,
 * wenn eine neue Organisation "dasselbe Passwort" bekommen soll – sonst läge
 * bei einem Tippfehler unbemerkt ein anderes Passwort auf ihr.
 */
export const passwortPruefen = (id, passwort) => invoke("tresor_passwort_pruefen", { org: id, passwort });

/**
 * Eine offene Organisation entfernen: Ihre Datei wird beiseitegelegt
 * (alt-<datum>-<id>.enc), nicht gelöscht. Die letzte geht so nicht –
 * dafür gibt es "Neu aufsetzen".
 */
export const entfernen = (id, datum) => invoke("tresor_entfernen", { org: id, datum });

/** Passwort EINER gesperrten Organisation vergessen: nur sie beiseitelegen. */
export const gesperrteNeuAufsetzen = (id, datum) => invoke("tresor_gesperrte_neu_aufsetzen", { org: id, datum });

/** Heutiges Datum als JJJJ-MM-TT (für die Namen beiseitegelegter Dateien). */
export function heute() {
  const d = new Date();
  const zwei = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

// ---- "Auf diesem Computer merken" (nur Windows) ----
// Der Schlüssel einer Organisation wird zusätzlich mit Windows (DPAPI) an das
// angemeldete Windows-Konto gebunden abgelegt. Dann öffnet sie ohne Passwort –
// aber nur für genau dieses Windows-Konto auf genau diesem Computer.

/** Geht das auf diesem Betriebssystem? (Nur Windows.) */
export const merkenMoeglich = () => invoke("merken_moeglich").catch(() => false);

/** Kennungen der gemerkten Organisationen. */
export const merkenListe = () => invoke("merken_liste").catch(() => []);

/** Diese (offenen) Organisationen merken. */
export const merkenAnlegen = (ids) => invoke("merken_anlegen", { orgs: ids });

/** Diese Organisationen nicht mehr merken (künftig wieder Passwort). */
export const merkenVergessen = (ids) => invoke("merken_vergessen", { orgs: ids });

/** Alle gemerkten Organisationen ohne Passwort öffnen. -> [{id, daten}] */
export async function merkenEntsperren() {
  const offen = await invoke("merken_entsperren");
  return offen.map((o) => ({ id: o.id, daten: normalisieren(JSON.parse(o.daten)) }));
}
