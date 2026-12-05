// ============================================================
// Brücke zu Dispo 3000: das MANIFEST „antrag3000-projekte“ bauen
// (reine Funktion, Phase D5 Weg 1 + 2).
//
// Dispo 3000 ist die Theaterdispositions-App. Ist sie mit Antrag 3000
// gekoppelt (auf DEMSELBEN Computer, verschlüsseltes Postfach), bekommt sie
// von hier den Stand ALLER nicht archivierten Projekte der Organisation:
// Name, Titel, Zeitraum und die Fristen. Dispo bietet die Projekte dann zum
// Übernehmen als Zeitraum an und zeigt die Förderfristen im Kalender.
// Verpackt und abgelegt wird in Rust (src-tauri/src/dispo.rs).
//
// Abgesprochenes Format: docs-intern/dispo-d5-bauplan.md §4.1.
//
// WARUM jedes Feld einzeln aufgeschrieben ist (Positivliste) statt
// „das Projekt nehmen und etwas weglassen“: So kann nichts Neues aus
// Versehen mitreisen, wenn das Projekt später weitere Felder bekommt.
// NIE dabei: Stammdaten, IBAN, Kostenplan und Beträge, Projekttexte
// (Kurzbeschreibung, Beschreibung, Ziele), Sachbericht, Belege, Geldquellen-
// Beträge, Antragsstatus, Arbeitsdokument-Links. `npm run dispobruecke`
// prüft das mit GEHEIM-Markern.
// Die Nachricht geht nie übers Netz – nur in einen Ordner auf der eigenen
// Platte, verschlüsselt mit dem Kopplungs-Schlüssel.
// ============================================================

import { termineSammeln } from "./termine.js";
import { zeitraumLesen } from "./uebergabe.js";

export const FORMAT = "antrag3000-projekte";
export const VERSION = 1;

/// Diese Frist-Arten gehen an Dispo. „team“ (Fristen anderer Team-Geräte)
/// nie – die gehören nicht zu den eigenen Projekten dieses Tresors.
export const FRIST_ARTEN = ["foerderung", "intern", "nachweis"];

/// Höchstlängen der Texte. WARUM: Dispo prüft streng und lehnt zu lange
/// Texte ab; wir kürzen schon hier, damit nie die ganze Nachricht scheitert.
export const MAX = {
  name: 200,
  titel: 300,
  zeitraum_text: 200,
  ort_text: 1000,
  beteiligte_text: 2000,
  frist_titel: 200,
  frist_untertitel: 200,
};

const text = (v, max) => String(v ?? "").trim().slice(0, max);

/**
 * Fristen EINES Projekts, flach und nur mit den abgesprochenen Feldern.
 * Gleiche Kennung zweimal (z. B. dieselbe eigene Frist doppelt eingetragen)
 * kommt nur einmal hinein – Dispo nutzt die Kennung als Schlüssel.
 * @param {any} projekt @param {any[]} foerderungen @param {Date} heute
 */
function projektFristen(projekt, foerderungen, heute) {
  // Gemerkte Förderungen auflösen wie in der App (foerderNameIn): erst
  // Katalog und vom Team geteilte, dann die EIGENEN Förderungen und
  // „nicht mehr im Katalog“-Einträge DIESES Projekts. WARUM je Projekt: Die
  // App kennt sonst nur die eigenen Förderungen des gerade offenen Projekts –
  // Fristen anderer Projekte fehlten, und jeder Projektwechsel sähe für die
  // Automatik wie eine Änderung aus.
  const quellen = [...foerderungen, ...(projekt.eigeneFoerderungen ?? []), ...(projekt.katalogGhosts ?? [])];
  const gemerkte = (projekt.merkliste ?? [])
    .map((id) => quellen.find((f) => f?.id === id))
    .filter(Boolean);
  const termine = termineSammeln({
    gemerkte,
    antraege: projekt.antraege ?? {},
    interneFristen: projekt.interneFristen ?? [],
    quellen: projekt.abrechnung?.quellen ?? [],
    // teamBoard bewusst NICHT: nur Fristen aus diesem Tresor.
    heute,
  });
  const gesehen = new Set();
  const liste = [];
  for (const t of termine) {
    if (!FRIST_ARTEN.includes(t.art) || gesehen.has(t.id)) continue;
    gesehen.add(t.id);
    liste.push({
      id: String(t.id),
      datum: String(t.datum),
      art: t.art,
      titel: text(t.titel, MAX.frist_titel),
      untertitel: text(t.untertitel, MAX.frist_untertitel),
    });
  }
  return liste;
}

/**
 * Baut das Manifest mit allen nicht archivierten Projekten der Organisation.
 *
 * @param {object} p
 * @param {{id:string,name:string}} p.organisation  nur id und name werden gelesen
 * @param {any[]} p.projekte  daten.projekte aus dem Tresor
 * @param {any[]} p.foerderungen  Katalog + vom Team geteilte Förderungen (zum Auflösen der
 *   Merkliste; eigene Förderungen und Katalog-Geister nimmt jedes Projekt selbst mit)
 * @param {{name:string,version:string}} p.app
 * @param {string} p.jetzt  ISO-Zeitstempel
 * @param {string} p.uebergabeId  neue UUID (bei JEDEM Senden neu)
 * @param {Date} [p.heute]  für wiederkehrende Fristen ohne Jahr (Test-Hilfe)
 */
export function projekteManifest({ organisation, projekte, foerderungen, app, jetzt, uebergabeId, heute = new Date() }) {
  const liste = [];
  for (const p of projekte ?? []) {
    if (!p || p.archiviert === true) continue;
    if (!p.id) {
      throw new Error(
        `Das Projekt „${text(p.name, MAX.name) || "ohne Namen"}“ hat keine feste Kennung – ` +
          "bitte einmal speichern und noch einmal versuchen."
      );
    }
    const f = p.formular ?? {};
    const { von, bis } = zeitraumLesen(f.zeitraum);
    liste.push({
      id: String(p.id),
      name: text(p.name, MAX.name),
      titel: text(f.projekttitel, MAX.titel),
      von,
      bis,
      zeitraum_text: text(f.zeitraum, MAX.zeitraum_text),
      ort_text: text(f.ort, MAX.ort_text),
      beteiligte_text: text(f.beteiligte, MAX.beteiligte_text),
      archiviert: false,
      fristen: projektFristen(p, foerderungen ?? [], heute),
    });
  }
  return {
    format: FORMAT,
    version: VERSION,
    uebergabe_id: String(uebergabeId ?? ""),
    erstellt_am: String(jetzt ?? ""),
    app: { name: String(app?.name ?? "Antrag 3000"), version: String(app?.version ?? "") },
    organisation: { id: String(organisation?.id ?? ""), name: String(organisation?.name ?? "") },
    projekte: liste,
    // Pflicht, auch leer: das gemeinsame Postfach-Format (uebergabe.rs)
    // liest hier die Dateigrößen.
    dateien: [],
  };
}

/**
 * Der „Stand“ als Text – für die Automatik (D5-4): alles außer Kennung,
 * Zeitpunkt und App-Version. Gleicher Stand wie beim letzten Senden = für
 * Dispo nichts Neues -> nicht noch einmal schicken. (Gespeichert wird davon
 * nur eine Prüfsumme.)
 * @param {any} manifest  aus projekteManifest
 */
export function projekteStand(manifest) {
  const { uebergabe_id: _u, erstellt_am: _e, app: _a, ...rest } = manifest;
  return JSON.stringify(rest);
}
