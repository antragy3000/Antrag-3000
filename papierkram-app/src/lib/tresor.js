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

// ---- Belege (seit P3) ----

/** Neuer zufälliger Beleg-Schlüssel für eine offene Buchhaltung. */
export const belegSchluessel = (id) => invoke("beleg_schluessel_erzeugen", { org: id });

/**
 * Datei verschlüsselt ablegen. Die Bytes gehen "roh" an Rust (schneller
 * als als Text); Buchhaltung und Schlüssel reisen in den Kopfzeilen.
 * Gibt die neue Beleg-ID zurück.
 */
export const belegAblegen = (id, schluessel, bytes) =>
  invoke("beleg_ablegen", bytes, { headers: { org: id, schluessel } });

/** Beleg entschlüsselt lesen -> Uint8Array. */
export async function belegLesen(id, belegId, schluessel) {
  const antwort = await invoke("beleg_lesen", { org: id, id: belegId, schluessel });
  return antwort instanceof Uint8Array ? antwort : new Uint8Array(antwort);
}

// ---- Archiv (seit P4) ----

/** Ordner-Auswahl des Betriebssystems -> Pfad oder null (abgebrochen). */
export const archivOrdnerWaehlen = (titel = null) => invoke("archiv_ordner_waehlen", { titel });

/** Legt den (noch unvollständigen) Archivordner an. -> [kennung, endgültiger Pfad] */
export const archivBeginnen = (eltern, name) => invoke("archiv_beginnen", { eltern, name });

/** Eine Datei ins Archiv schreiben (Pfad nur aus sicheren Zeichen, siehe archiv.js). */
export const archivDatei = (kennung, pfad, bytes) =>
  invoke("archiv_datei", bytes, { headers: { archiv: kennung, pfad } });

/** Archiv fertigstellen (Ordner bekommt seinen endgültigen Namen). -> Pfad */
export const archivAbschliessen = (kennung) => invoke("archiv_abschliessen", { archiv: kennung });

// ---- Archiv einlesen (seit P4b) ----

/** Eine Datei aus einem Archivordner lesen -> Uint8Array. */
export async function archivLesen(ordner, pfad) {
  const a = await invoke("archiv_lesen", { ordner, pfad });
  return a instanceof Uint8Array ? a : new Uint8Array(a);
}

/** Neue Buchhaltung aus fertigen Daten anlegen (Archiv einlesen). -> {id, daten} */
export async function erstellenMitDaten(passwort, daten) {
  const id = await invoke("tresor_erstellen", { passwort, daten: JSON.stringify(daten) });
  return { id, daten };
}

/**
 * Beleg mit seiner alten Kennung ablegen. -> true (neu) | false (gab es schon,
 * z. B. beim Fortsetzen eines abgebrochenen Einlesens).
 */
export async function belegMitIdAblegen(id, schluessel, belegId, bytes) {
  try {
    await invoke("beleg_ablegen", bytes, { headers: { org: id, schluessel, id: belegId } });
    return true;
  } catch (e) {
    if (String(e?.message ?? e).includes("BELEG_VORHANDEN")) return false;
    throw e;
  }
}

// ---- PDF (seit P4c) ----

/** Bericht (Beschreibung aus berichte.js) als PDF zeichnen lassen -> Uint8Array. */
export async function pdfErzeugen(dok) {
  const a = await invoke("pdf_erzeugen", { dok: JSON.stringify(dok) });
  return a instanceof Uint8Array ? a : new Uint8Array(a);
}

// ---- Neu aufsetzen (seit P4c) ----

/** Passwort vergessen: ALLE Buchhaltungen beiseitelegen (nicht löschen). datum = "JJJJ-MM-TT". */
export const neuAufsetzen = (datum) => invoke("tresor_neu_aufsetzen", { datum });

/** Nur eine verschlossene Buchhaltung beiseitelegen (andere sind offen). */
export const gesperrteNeuAufsetzen = (id, datum) => invoke("tresor_gesperrte_neu_aufsetzen", { org: id, datum });

// ---- Übergabe aus Antrag 3000 (seit P6) ----

/**
 * Der Code reist als Kopfzeile zu Rust – Kopfzeilen dürfen nur einfache
 * Zeichen enthalten. Aus Mails/Word kommen oft „–“ (langer Strich) oder
 * geschützte Leerzeichen; die machen wir zu „-“ bzw. entfernen sie.
 * Übrig gebliebene Sonderzeichen werden „?“, damit Rust die verständliche
 * Meldung „Der Code hat nicht das richtige Format“ gibt statt eines
 * technischen Fehlers.
 */
export function codeFuerKopfzeile(code) {
  return String(code ?? "")
    .replace(/[‐-―−﹘﹣－]/g, "-")
    .replace(/[\s​-‍⁠﻿]/g, "")
    .replace(/[^\x21-\x7E]/g, "?");
}

/** .a3kuebergabe mit Einmal-Code entschlüsseln -> Uint8Array (Inhalt, siehe uebergabe.js). */
export async function uebergabeOeffnen(bytes, code) {
  const a = await invoke("uebergabe_oeffnen", bytes, { headers: { code: codeFuerKopfzeile(code) } });
  return a instanceof Uint8Array ? a : new Uint8Array(a);
}

// ---- Postfach + Kopplung mit Antrag 3000 auf diesem Computer (seit P6, Stufe 2) ----

/** Neue Kopplung erzeugen -> {id, schluessel, code}. Legt noch nichts ab. */
export const postfachKopplungErzeugen = () => invoke("postfach_kopplung_erzeugen");
/** Angebot ins Postfach legen (ERST nachdem die Kopplung gespeichert ist). */
export const postfachAngebotAblegen = (id, schluessel, code, buchhaltung, erstelltAm) =>
  invoke("postfach_angebot_ablegen", { id, schluessel, code, buchhaltung, erstelltAm });
export const postfachAngebotEntfernen = (id) => invoke("postfach_angebot_entfernen", { id });
/** -> {angebote:[id], nachrichten:[{name, kopplung_id, teil, groesse, geaendert}]} */
export const postfachListe = () => invoke("postfach_liste");
/** Nachricht öffnen -> Uint8Array (Inhalt wie bei uebergabeOeffnen). */
export async function postfachOeffnen(name, schluessel) {
  const a = await invoke("postfach_oeffnen", { name, schluessel });
  return a instanceof Uint8Array ? a : new Uint8Array(a);
}
export const postfachEntfernen = (name) => invoke("postfach_entfernen", { name });
