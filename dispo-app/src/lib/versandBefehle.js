// Aufrufe an Rust für „Pläne verschicken“ (versand.rs). Getrennt von
// versand.js, damit dort nur reine, testbare Regeln stehen.
//
// Nichts davon geht ins Netz: Rust legt PDF und Mail-Entwurf in einen
// Ordner auf diesem Rechner und öffnet sie mit dem Mail-Programm bzw. dem
// Explorer. Abschicken tut der Mensch.
//
// `daten` = die Planung: Ihr Logo kommt als Briefkopf aufs Blatt (logo.js).
import { invoke } from "@tauri-apps/api/core";
import { logoVon } from "./logo.js";

const blatt = (daten, dok, name) => ({ dok: JSON.stringify(dok), logo: logoVon(daten), name });

/** Welches Programm öffnet Mail-Entwürfe? -> { system, eml, mailto } (für versand.mailWeg) */
export const mailProgramm = () => invoke("mail_programm");

/**
 * PDF + Mail-Entwurf anlegen und öffnen. `bcc` = Liste von Adressen (aus
 * versand.adressen – jede nur einmal). Liefert den Pfad des PDFs.
 */
export const mailEntwurfOeffnen = (daten, dok, name, bcc, betreff, text) =>
  invoke("mail_entwurf_oeffnen", { ...blatt(daten, dok, name), bcc, betreff, text });

/**
 * Ersatzweg: PDF anlegen, im Ordner markiert zeigen und (wenn `mailto`
 * gesetzt, aus versand.mailLink) das Mail-Fenster ohne Anhang öffnen.
 * Liefert den Pfad des PDFs.
 */
export const ersatzwegOeffnen = (daten, dok, name, mailto = null) => invoke("ersatzweg_oeffnen", { ...blatt(daten, dok, name), mailto });

/**
 * „Anzeigen“ (H2a): das Blatt als PDF zeichnen und mit dem PDF-Programm
 * öffnen – nichts speichern, nichts verschicken. Die Datei liegt im
 * Versand-Ordner und wird nach 7 Tagen gelöscht.
 */
export const pdfAnzeigen = (daten, dok, name) => invoke("pdf_anzeigen", { ...blatt(daten, dok, name), intern: false });

/**
 * „Anzeigen“ für die internen Übersichten (H4, Honorare und Zuschauerzahlen):
 * dieselbe Kopie, aber Rust löscht sie schon beim nächsten Start.
 */
export const internAnzeigen = (daten, dok, name) => invoke("pdf_anzeigen", { ...blatt(daten, dok, name), intern: true });
