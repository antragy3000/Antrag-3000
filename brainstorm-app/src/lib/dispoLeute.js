// Personen und Räume aus Dispo 3000 (Schritt B6b) – reine Logik, mit `npm test` prüfbar.
//
// Entscheidungen des Nutzers (21.12.2026):
//   - Von einer Person kommen nur Rufname, Abteilungen (als „Aufgabe“) und die
//     Tage, an denen sie nicht da ist – ohne Grund. Voller Name und Kontakte
//     bleiben in Dispo.
//   - Räume heißen „Spielstätte · Raum“.
//   - Dispo legt nach jedem Speichern still eine aktuelle Liste in unser
//     Postfach. Solange gekoppelt, spielt Brainstorm sie von selbst in ALLE
//     Projekte ein (Leute.ausDispo). Zurück zu Dispo geht nichts.
//
// Die Liste kommt verschlüsselt mit dem Kopplungs-Schlüssel
// (Rust: dispo_post_lesen). Hier wird sie STRENG geprüft: nur bekannte Felder,
// feste Grenzen. Was nicht passt, wird ganz abgelehnt, nicht halb übernommen.
//
// STUFE 1, solange ein Projekt nicht geteilt ist. Beim Teilen gehen Rufnamen,
// Aufgaben und „nicht da“-Tage mit; das erlaubt Grundprinzip 6 ausdrücklich.
import { DISPO_ID } from "./leute.js";
import { tagOk } from "./tage.js";

export const FORMAT = "dispo3000-leute";
export const PERSONEN_MAX = 2000;
export const RAEUME_MAX = 500;
export const WEG_MAX = 200;
const TEXT_MAX = 200;

const OBEN = ["format", "version", "kopplung_id", "erstellt_am", "personen", "raeume", "dateien"];
const PERSON = ["id", "rufname", "aufgabe", "weg"];
const RAUM = ["id", "name"];

const nurFelder = (o, erlaubt) => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every((k) => erlaubt.includes(k));
const text = (v, leer = true) => typeof v === "string" && [...v].length <= TEXT_MAX && (leer || v.trim() !== "");

/**
 * Manifest aus Dispo prüfen. -> {erstellt_am, personen, raeume} oder wirft.
 * @param {string} json
 * @param {string} kopplungId  unsere Kopplung (daten.dispo.kopplung_id)
 */
export function listePruefen(json, kopplungId) {
  const kaputt = () => new Error("Die Liste mit Personen und Räumen aus Dispo ist fehlerhaft aufgebaut.");
  let m;
  try {
    m = JSON.parse(json);
  } catch {
    throw kaputt();
  }
  if (!nurFelder(m, OBEN) || m.format !== FORMAT) throw kaputt();
  if (Number.isInteger(m.version) && m.version > 1) throw new Error("Die Liste aus Dispo stammt aus einer neueren Dispo-Version. Bitte aktualisiere Brainstorm 3000.");
  if (m.version !== 1 || m.kopplung_id !== kopplungId) throw kaputt();
  if (!Array.isArray(m.dateien) || m.dateien.length) throw kaputt();
  if (!Array.isArray(m.personen) || m.personen.length > PERSONEN_MAX) throw kaputt();
  if (!Array.isArray(m.raeume) || m.raeume.length > RAEUME_MAX) throw kaputt();
  const ids = new Set();
  const neueId = (id) => DISPO_ID.test(id ?? "") && !ids.has(id) && ids.add(id);
  const personen = m.personen.map((p) => {
    if (!nurFelder(p, PERSON) || !neueId(p.id) || !text(p.rufname, false) || !text(p.aufgabe ?? "")) throw kaputt();
    if (!Array.isArray(p.weg) || p.weg.length > WEG_MAX) throw kaputt();
    const weg = p.weg.map((w) => {
      if (!nurFelder(w, ["von", "bis"]) || !tagOk(w.von) || !tagOk(w.bis) || w.bis < w.von) throw kaputt();
      return { von: w.von, bis: w.bis };
    });
    return { id: p.id, rufname: p.rufname, aufgabe: p.aufgabe ?? "", weg };
  });
  ids.clear();
  const raeume = m.raeume.map((r) => {
    if (!nurFelder(r, RAUM) || !neueId(r.id) || !text(r.name, false)) throw kaputt();
    return { id: r.id, name: r.name };
  });
  return { erstellt_am: typeof m.erstellt_am === "string" ? m.erstellt_am.slice(0, 40) : "", personen, raeume };
}

/**
 * Eine Liste in alle Projekte einspielen.
 * @param {object[]} projekte  daten.projekte
 * @param {(projekt) => import("./leute.js").Leute} leuteVon  liefert das (offene) Leute-Dokument des Projekts
 * @returns {number} Zahl der Projekte, in denen sich etwas geändert hat
 */
export function inProjekte(projekte, liste, leuteVon) {
  let n = 0;
  for (const p of projekte ?? []) {
    if (p.archiviert) continue;
    // Lassen sich die Personen eines Projekts nicht lesen, bleibt es unverändert (nie überschreiben).
    try {
      if (leuteVon(p).ausDispo(liste)) n++;
    } catch {
      /* nächstes Projekt */
    }
  }
  return n;
}
