// Aufrufe an Rust für „Pläne verschicken“ (versand.rs). Getrennt von
// versand.js, damit dort nur reine, testbare Regeln stehen.
//
// Nichts davon geht ins Netz: Rust legt PDF und Mail-Entwurf in einen
// Ordner auf diesem Rechner und öffnet sie mit dem Mail-Programm bzw. dem
// Explorer. Abschicken tut der Mensch.
import { invoke } from "@tauri-apps/api/core";

/** Welches Programm öffnet Mail-Entwürfe? -> { system, eml, mailto } (für versand.mailWeg) */
export const mailProgramm = () => invoke("mail_programm");

/**
 * PDF + Mail-Entwurf anlegen und öffnen. `bcc` = Liste von Adressen (aus
 * versand.adressen – jede nur einmal). Liefert den Pfad des PDFs.
 */
export const mailEntwurfOeffnen = (dok, name, bcc, betreff, text) =>
  invoke("mail_entwurf_oeffnen", { dok: JSON.stringify(dok), name, bcc, betreff, text });

/**
 * Ersatzweg: PDF anlegen, im Ordner markiert zeigen und (wenn `mailto`
 * gesetzt, aus versand.mailLink) das Mail-Fenster ohne Anhang öffnen.
 * Liefert den Pfad des PDFs.
 */
export const ersatzwegOeffnen = (dok, name, mailto = null) => invoke("ersatzweg_oeffnen", { dok: JSON.stringify(dok), name, mailto });
