// Kopplung mit Dispo 3000 (Schritt B6a) – reine Logik ohne Fenster, mit
// `npm test` prüfbar.
//
// Gespeichert in daten.dispo der Organisation (im Tresor):
//   { kopplung_id, schluessel, organisation, gekoppelt_am }
// organisation = Name der Planung in Dispo (nur zur Anzeige).
//
// STUFE 1: Der Kopplungs-Schlüssel bleibt auf diesem Computer. Er wandert in
// kein geteiltes Projekt (teilen.js kennt ihn nicht), und beim Einlesen einer
// Sicherung fällt er weg (ohneKopplung): Die Kopplung gehört zu DIESEM
// Computer, nicht zu der Datei.
//
// Ablauf (wie Antrag 3000 mit Dispo):
//   1. In Dispo „Mit Brainstorm 3000 koppeln“ -> Code.
//   2. Hier den Code eingeben: Rust öffnet das Angebot (dispo_kopplung_annehmen).
//   3. ZUERST den Schlüssel im Tresor speichern, DANN die Bestätigung in
//      Dispos Postfach legen. So kennt Dispo nie einen Schlüssel, den
//      Brainstorm vergessen hat.
// Lösen geht nur hier; in Dispo löst man die Kopplung dort.
//
// Nennt das Angebot ein Team (neueres Dispo), fragt das Fenster vor Schritt 3,
// ob Brainstorm auch dorthin soll. Mit Häkchen merkt sich team.js die
// Zustimmung, und die Bestätigung sagt Dispo mit `team: true` Bescheid.

import { zusageSetzen, ohneZusage } from "./team.js";

/**
 * EIN Schalter für alles, was mit Dispo 3000 zu tun hat: die Abschnitte
 * „Dispo 3000“ und „Team“ auf der Seite „Verbindungen“, das Nachsehen im
 * Hintergrund und die Frage „Auch mit dem Team verbinden?“ (App.svelte).
 * Seit Brainstorm 0.2.0 an. Den Knopf „Mit Brainstorm 3000 koppeln“ zeigt
 * Dispo ab 0.5.0 (dort BRAINSTORM_FREIGESCHALTET in verbindungen.js). Das
 * Teilen von Projekten hat einen eigenen Schalter (geteilt.js).
 */
export const DISPO_FREIGESCHALTET = true;

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const TEXT_MAX = 200;
const text = (v) => (typeof v === "string" ? [...v].slice(0, TEXT_MAX).join("") : "");

/** Die Kopplung mit Dispo – oder null, wenn keine (gültige) da ist. */
export function kopplungVon(daten) {
  const k = daten?.dispo;
  if (!k || typeof k !== "object" || !HEX32.test(k.kopplung_id ?? "") || !HEX64.test(k.schluessel ?? "")) return null;
  return { kopplung_id: k.kopplung_id, schluessel: k.schluessel, organisation: text(k.organisation), gekoppelt_am: text(k.gekoppelt_am) };
}

/** Schritt 3a: Kopplung im Tresor merken. @param k  aus Rust (dispo_kopplung_annehmen) */
export function kopplungSetzen(daten, k, jetzt) {
  const alt = kopplungVon(daten);
  if (alt && alt.kopplung_id !== k?.kopplung_id) throw new Error("Diese Organisation ist schon mit Dispo 3000 gekoppelt. Löse erst die Kopplung.");
  const neu = kopplungVon({ dispo: { ...k, gekoppelt_am: jetzt } });
  if (!neu) throw new Error("Das Kopplungs-Angebot von Dispo ist fehlerhaft aufgebaut.");
  return { ...daten, dispo: neu };
}

/** Kopplung lösen – und beim Einlesen einer Sicherung: Sie gilt nur für diesen Computer. */
export function ohneKopplung(daten) {
  if (!daten || !("dispo" in daten)) return ohneZusage(daten);
  const { dispo: _weg, ...rest } = daten;
  return ohneZusage(rest); // Die Zustimmung galt nur für diese Kopplung.
}

/** „Kopplung lösen“: Erst vergessen, dann einen noch nicht abgeholten Team-Schlüssel aus dem Postfach werfen. */
export async function loesen({ daten, aufruf, speichern }) {
  const k = kopplungVon(daten);
  await speichern(ohneKopplung);
  if (k) await aufruf("teamschluessel_entfernen", { kopplungId: k.kopplung_id, schluessel: k.schluessel, schluesselId: null }).catch(() => {});
}

/** Angebot mit dem Code aus Dispo öffnen. Speichert und bestätigt noch nichts. */
export const angebotOeffnen = ({ code, aufruf }) => aufruf("dispo_kopplung_annehmen", { code: String(code ?? "") });

/**
 * Koppeln mit einem geöffneten Angebot.
 * @param {object} o
 * @param {{kopplung_id: string, schluessel: string, organisation: string, team?: object | null}} o.angebot  aus angebotOeffnen
 * @param {boolean} [o.mitTeam]  Häkchen: gleich auch mit dem Team verbinden
 * @param {{id: string, name: string}} o.org  diese Organisation (für Dispos Anzeige)
 * @param {(cmd: string, args?: object) => Promise<any>} o.aufruf  invoke aus @tauri-apps/api (im Test eine Attrappe)
 * @param {(fn: (daten: object) => object) => Promise<void>} o.speichern  ändert und speichert die Organisation
 * @param {string} o.appVersion
 * @param {string} o.jetzt
 * @returns {Promise<string>} Name der Planung in Dispo
 */
export async function koppeln({ angebot: k, mitTeam = false, org, aufruf, speichern, appVersion, jetzt }) {
  let team = false;
  await speichern((d) => {
    const neu = ohneZusage(kopplungSetzen(d, k, jetzt));
    const mit = mitTeam ? zusageSetzen(neu, k, jetzt) : neu;
    team = mit !== neu; // Dispo nur Bescheid geben, wenn die Zustimmung wirklich gilt
    return mit;
  });
  await aufruf("dispo_kopplung_bestaetigen", {
    kopplungId: k.kopplung_id,
    schluessel: k.schluessel,
    organisation: { id: org.id, name: org.name },
    appVersion,
    jetzt,
    team,
  });
  return text(k.organisation);
}

const datum = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso ?? "") ? iso.slice(0, 10).split("-").reverse().join(".") : "");

/** Ein Satz für die Seite „Verbindungen“. */
export function statusText(daten) {
  const k = kopplungVon(daten);
  if (!k) return "Nicht gekoppelt.";
  const name = k.organisation ? ` (Planung „${k.organisation}“)` : "";
  const seit = datum(k.gekoppelt_am);
  return `Gekoppelt mit Dispo 3000${name}${seit ? ` seit ${seit}` : ""}.`;
}
