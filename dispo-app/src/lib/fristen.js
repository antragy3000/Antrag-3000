// Förderfristen aus Antrag 3000 im Kalender der Planenden (D5-6a) – reine
// Logik ohne Fenster, darum mit `npm test` prüfbar (tests/fristen-test.mjs).
//
// Woher: Die Projekte-Nachricht aus Antrag 3000 (daten.antrag_eingang,
// antragEingang.js) bringt je Projekt seine Fristen mit (Förderfrist,
// interne Frist, Nachweis). Angezeigt werden nur die Fristen VERKNÜPFTER
// Projekte – also solcher, die in Dispo einen Zeitraum haben.
//
// Gespeichert als eigene Liste daten.foerderfristen
//   [{ id, zeitraum_id, datum, art, titel, untertitel }]
// – abgeleitet, nie von Hand bearbeitet. WARUM eine gespeicherte Liste statt
// jedes Mal neu rechnen: Ab D5-6b geht genau diese Liste (team-verschlüsselt,
// Stufe 2) an die anderen Planungsrechner, die selbst keine Kopplung haben.
// Schreiben darf sie darum nur der Rechner, der mit Antrag 3000 gekoppelt
// ist (fristenNoetig). Kennung "<zeitraum_id>|<Frist-Kennung aus Antrag>" –
// stabil, damit nichts doppelt erscheint.
//
// STUFE 1 bis D5-6b: stufen.js kennt die Liste nicht → sie steht in keinem
// Paket (nicht im Team-Stand, nicht im Web-Link, nicht im Kalender-Abo).
// Dispo-PDF und Spielplan lesen nur termine – Fristen sind KEINE Termine.

import { antragVon, GEKOPPELT } from "./verbindungen.js";
import { eingangVon } from "./antragEingang.js";
import { datumGueltig } from "./bestand.js";

export const ART_TEXT = { foerderung: "Förderfrist", intern: "Interne Frist", nachweis: "Nachweis" };
const ARTEN = Object.keys(ART_TEXT);
const MAX_LISTE = 5000;
const zeichen = (s) => [...s].length;
const text = (v, max) => (typeof v === "string" && zeichen(v) <= max ? v : null);

/** Eine gespeicherte Frist prüfen – oder null. */
function fristPruefen(f) {
  if (!f || typeof f !== "object" || !ARTEN.includes(f.art) || !datumGueltig(f.datum)) return null;
  const id = text(f.id, 1300);
  const zeitraumId = text(f.zeitraum_id, 200);
  const titel = text(f.titel, 200);
  const untertitel = text(f.untertitel, 200);
  if (!id || !zeitraumId || titel === null || untertitel === null) return null;
  return { id, zeitraum_id: zeitraumId, datum: f.datum, art: f.art, titel, untertitel };
}

/** Für dispo.js normalisieren(): nur gültige Einträge, ohne Doppel. */
export function fristenNormalisieren(liste) {
  const raus = [];
  const gesehen = new Set();
  for (const f of (Array.isArray(liste) ? liste : []).map(fristPruefen)) {
    if (f && !gesehen.has(f.id) && raus.length < MAX_LISTE) {
      gesehen.add(f.id);
      raus.push(f);
    }
  }
  return raus;
}

const sortieren = (a, b) => a.datum.localeCompare(b.datum) || a.titel.localeCompare(b.titel, "de") || a.id.localeCompare(b.id);

/**
 * Die Fristen aller verknüpften, nicht archivierten Zeiträume – aus dem
 * zuletzt gelesenen Stand von Antrag 3000.
 */
export function fristenAbleiten(daten) {
  const e = eingangVon(daten);
  if (!e) return [];
  const raus = [];
  for (const z of daten.zeitraeume ?? []) {
    if (!z?.antrag || z.archiviert) continue;
    const p = e.projekte.find((x) => x.id === z.antrag.projekt_id);
    for (const f of p?.fristen ?? []) {
      raus.push({ id: `${z.id}|${f.id}`, zeitraum_id: z.id, datum: f.datum, art: f.art, titel: f.titel, untertitel: f.untertitel });
    }
  }
  return fristenNormalisieren(raus).sort(sortieren);
}

/**
 * Muss die gespeicherte Liste neu gebaut werden? Nur auf dem gekoppelten
 * Rechner und nur, wenn der Stand aus Antrag 3000 schon gelesen ist – sonst
 * würde z. B. direkt nach dem Koppeln eine (später geteilte) Liste geleert.
 */
export function fristenNoetig(daten) {
  if (antragVon(daten)?.status !== GEKOPPELT || !eingangVon(daten)) return false;
  return JSON.stringify(fristenAbleiten(daten)) !== JSON.stringify(daten.foerderfristen ?? []);
}

/** Die abgeleitete Liste eintragen (nur, wenn nötig – sonst unverändert). */
export function fristenSetzen(daten) {
  return fristenNoetig(daten) ? { ...daten, foerderfristen: fristenAbleiten(daten) } : daten;
}

const liste = (daten) => (Array.isArray(daten?.foerderfristen) ? daten.foerderfristen : []);

/** Fristen an einem Tag ("JJJJ-MM-TT"). */
export const fristenAm = (daten, tag) => liste(daten).filter((f) => f.datum === tag);

/** Für die Wochenansicht: Tag -> Fristen (nur Tage mit Fristen). */
export function fristenJeTag(daten, tage) {
  const raus = new Map();
  for (const tag of tage) {
    const am = fristenAm(daten, tag);
    if (am.length) raus.set(tag, am);
  }
  return raus;
}

/** Die nächsten Fristen ab heute (für die Übersicht). */
export const naechsteFristen = (daten, heute, anzahl = 5) => liste(daten).filter((f) => f.datum >= heute).slice().sort(sortieren).slice(0, anzahl);

/** Name des Zeitraums, zu dem die Frist gehört. */
export const zeitraumName = (daten, f) => (daten?.zeitraeume ?? []).find((z) => z.id === f.zeitraum_id)?.name ?? "";

/**
 * Für Strg+Z: Der Plan geht zurück, die Fristen bleiben, wie sie jetzt sind.
 * WARUM: Sie sind abgeleitet. Ohne das holte z. B. ein Rückgängig nach
 * „Kopplung lösen“ alte Fristen zurück – und ohne Kopplung räumte sie niemand
 * mehr weg. Ist gekoppelt, baut App.svelte sie danach ohnehin neu.
 */
export function mitAktuellenFristen(vorher, jetzt) {
  return { ...vorher, foerderfristen: Array.isArray(jetzt?.foerderfristen) ? jetzt.foerderfristen : [] };
}

/** Kurztext für Tageskopf und Vorleseprogramm: „Förderfrist: Fonds …“. */
export function fristText(f) {
  const titel = f.titel || "ohne Namen";
  return `${ART_TEXT[f.art] ?? "Frist"}: ${titel}${f.untertitel ? ` (${f.untertitel})` : ""}`;
}
