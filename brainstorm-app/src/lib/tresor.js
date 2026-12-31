// Verbindung zum Tresor im Rust-Teil. Das Fenster sieht nie Schlüssel oder
// Dateien – es schickt nur Passwort/Daten und bekommt entschlüsselte Daten.
// Jede Organisation ist eine eigene verschlüsselte Datei unter
// %APPDATA%\com.antrag3000.brainstorm\.
import { invoke } from "@tauri-apps/api/core";
import { neueOrganisation, normalisieren, bilderIn } from "./brainstorm.js";
import { ohneKopplung } from "./dispoKopplung.js";
import { ohneTeam } from "./team.js";
import { ohneTeilen } from "./geteilt.js";

// OHNE PASSWORT: In Brainstorm 3000 ist das Passwort freiwillig (Nutzer
// 19.12.2026). Der Tresor kennt aber nur Dateien MIT Passwort. Darum bekommt
// eine Organisation ohne eigenes Passwort diesen festen, öffentlich bekannten
// Text. WARUM so: ein einziges Dateiformat, kein zweiter Speicherweg, und ein
// Passwort lässt sich jederzeit nachträglich setzen. Das ist KEIN Schutz: Wer
// die Datei hat, kann sie öffnen. So steht es auch in der Oberfläche.
// Nie ändern, sonst gehen bestehende Organisationen nicht mehr auf.
export const OHNE_PASSWORT = "brainstorm-3000: ohne Passwort";

// `schutz`: hat diese Organisation ein eigenes Passwort?
const auspacken = (offen, schutz = true) => offen.map((o) => ({ id: o.id, daten: normalisieren(JSON.parse(o.daten)), schutz }));

/** Kennungen aller Organisationen auf diesem Computer, auch der gesperrten. */
export const liste = () => invoke("tresor_liste");

/** Neue Organisation anlegen und gleich offen halten; leeres Passwort = ohne. -> {id, daten, schutz} */
export async function erstellen(passwort, name, appVersion) {
  const daten = neueOrganisation(name, new Date().toISOString(), appVersion);
  const id = await invoke("tresor_erstellen", { passwort: passwort || OHNE_PASSWORT, daten: JSON.stringify(daten) });
  return { id, daten, schutz: !!passwort };
}

/** Öffnet alle Organisationen ohne Passwort; gibt es keine, kommt []. */
export async function ohnePasswortOeffnen() {
  try {
    return auspacken(await invoke("tresor_entsperren", { passwort: OHNE_PASSWORT }), false);
  } catch (e) {
    if (String(e) === "falsches_passwort") return [];
    throw e;
  }
}

/** Öffnet alle Organisationen mit diesem Passwort. -> [{id, daten, schutz}] */
export async function entsperren(passwort) {
  try {
    return auspacken(await invoke("tresor_entsperren", { passwort }));
  } catch (e) {
    // Der Tresor meldet ein falsches Passwort nur als Kurz-Code.
    if (String(e) === "falsches_passwort") throw new Error("Das Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung.");
    throw e;
  }
}

export const speichern = (id, daten) => invoke("tresor_speichern", { org: id, daten: JSON.stringify(daten) });
export const sperren = () => invoke("tresor_sperren");

/** Stimmt dieses Passwort für diese (offene) Organisation? */
export const passwortPruefen = (id, passwort) => invoke("tresor_passwort_pruefen", { org: id, passwort });

/**
 * Passwort setzen, ändern oder abschalten, nur für diese eine Organisation.
 * Leer heißt jeweils „ohne Passwort“.
 */
export async function passwortAendern(id, alt, neu, daten) {
  try {
    return await invoke("tresor_passwort_aendern", { org: id, altesPasswort: alt || OHNE_PASSWORT, neuesPasswort: neu || OHNE_PASSWORT, daten: JSON.stringify(daten), geteilte: false });
  } catch (e) {
    if (String(e) === "falsches_passwort") throw new Error("Das bisherige Passwort stimmt nicht.");
    throw e;
  }
}

// Entfernen und Neu aufsetzen legen Dateien nur beiseite
// (alt-<Datum>-<Kennung>.enc), gelöscht wird nichts.
export const entfernen = (id) => invoke("tresor_entfernen", { org: id, datum: heute() });
export const neuAufsetzen = () => invoke("tresor_neu_aufsetzen", { datum: heute() });
export const gesperrteNeuAufsetzen = (id) => invoke("tresor_gesperrte_neu_aufsetzen", { org: id, datum: heute() });

// ---- Bilder: jedes eine eigene verschlüsselte Datei (bilder.rs) ----
export const bildAblegen = (org, schluessel, bytes) => invoke("bild_ablegen", bytes, { headers: { org, schluessel } });
export const bildLesen = (org, schluessel, id) => invoke("bild_lesen", { org, id, schluessel });
/** Löscht Bilder, die auf keinem Blatt mehr vorkommen (nie welche vom selben Tag). */
export const bilderAufraeumen = (org, behalten) => invoke("bilder_aufraeumen", { org, behalten });

// ---- Sicherung (sicherung.rs). Die Datei-Fenster öffnet Rust selbst. ----
/** „Speichern unter“. -> Pfad oder null (abgebrochen) */
export const sicherungSpeichern = (id, name) => invoke("sicherung_speichern", { org: id, name, datum: heute() });
/** Alle Organisationen in einen Ordner. namen = {id: name}. -> Dateinamen oder null */
export const sicherungAlleSpeichern = (id, namen) => invoke("sicherung_alle_speichern", { org: id, namen, datum: heute() });
export const sicherungWaehlen = () => invoke("sicherung_waehlen");

/**
 * Sicherung vollständig prüfen, schreibt nichts; leeres Passwort = ohne.
 * -> {daten, bilder, fehlend, schutz}, oder null, wenn das Passwort nicht passt
 */
export async function sicherungLesen(pfad, passwort) {
  try {
    const r = await invoke("sicherung_lesen", { pfad, passwort: passwort || OHNE_PASSWORT });
    // Die Kopplung mit Dispo, der Team-Ausweis und das Teilen gehören zu dem
    // Computer, nicht zur Datei: weg damit. Die Projekte selbst bleiben.
    const daten = ohneTeilen(ohneTeam(ohneKopplung(normalisieren(JSON.parse(r.daten)))));
    const da = new Set(r.bilder);
    return { daten, bilder: da.size, fehlend: [...bilderIn(daten)].filter((id) => !da.has(id)).length, schutz: !!passwort };
  } catch (e) {
    if (String(e) === "falsches_passwort") return null;
    throw e;
  }
}

/** Aus einer geprüften Sicherung eine NEUE Organisation anlegen. -> {id, daten, schutz} */
export async function sicherungEinlesen(pfad, passwort, daten) {
  const id = await invoke("sicherung_einlesen", { pfad, passwort: passwort || OHNE_PASSWORT, daten: JSON.stringify(daten) });
  return { id, daten, schutz: !!passwort };
}

/** Heutiges Datum als JJJJ-MM-TT. */
function heute() {
  const d = new Date();
  const zwei = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

// ---- „Auf diesem Computer merken“ (nur Windows) ----
// Der Schlüssel wird zusätzlich mit Windows (DPAPI) an das angemeldete
// Windows-Konto gebunden abgelegt. Dann öffnet die Organisation ohne Passwort,
// aber nur für dieses Windows-Konto auf diesem Computer.
export const merkenMoeglich = () => invoke("merken_moeglich").catch(() => false);
export const merkenListe = () => invoke("merken_liste").catch(() => []);
export const merkenAnlegen = (ids) => invoke("merken_anlegen", { orgs: ids });
export const merkenVergessen = (ids) => invoke("merken_vergessen", { orgs: ids });
/**
 * Nach einem Passwortwechsel: nur merken, wenn es dabei angekreuzt wurde. Sonst
 * gilt ein früheres Merken nicht weiter. -> Hinweistext, falls es nicht ging, sonst ""
 */
export async function merkenNachWechsel(id, merken) {
  try {
    await (merken ? merkenAnlegen([id]) : merkenVergessen([id]));
    return "";
  } catch {
    return merken ? "Das Passwort ist geändert, aber das Merken auf diesem Computer hat nicht geklappt. Brainstorm fragt beim nächsten Start danach." : "Das Passwort ist geändert, aber dieser Computer öffnet die Organisation weiterhin ohne Passwort. Klicke auf „Nicht mehr merken“.";
  }
}
export const merkenEntsperren = async () => auspacken(await invoke("merken_entsperren"));
/**
 * Eine gesperrte Organisation ohne Passwort öffnen, aber nur, wenn genau sie auf
 * diesem Computer gemerkt ist. Wie am Sperrbildschirm gehen dabei alle gemerkten
 * auf. [] = nicht gemerkt oder ungültig, dann hilft nur das Passwort.
 */
export async function gemerktOeffnen(id) {
  if (!(await merkenListe()).includes(id)) return [];
  return merkenEntsperren().catch(() => []);
}
