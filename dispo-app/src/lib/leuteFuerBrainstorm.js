// Personen und Räume für Brainstorm 3000 (Schritt B6b) – reine Logik, mit
// `npm test` prüfbar (tests/verbindungen-test.mjs).
//
// Entscheidungen des Nutzers (21.12.2026):
//   - Von einer Person gehen NUR Rufname, Abteilungen (als „Aufgabe“) und die
//     Tage mit Sperrtermin mit – OHNE Grund. Voller Name, Kontakte, Gründe,
//     Honorare … bleiben hier. Ein Sperrtermin über einige Stunden zählt als
//     ganzer Tag. „Vielleicht“ aus einer Verfügbarkeits-Anfrage zählt nicht.
//   - Räume heißen „Spielstätte · Raum“ (ein eigener Ort nur mit seinem Namen).
//   - Archivierte Personen, Spielstätten und Räume nicht.
//   - Dispo legt die Liste nach jedem Speichern still in Brainstorms Postfach
//     (Rust: brainstorm_leute_senden, das die Felder noch einmal prüft).
//     Zurück kommt nichts.
//
// Das geht nicht übers Netz: Die Datei liegt verschlüsselt mit dem
// Kopplungs-Schlüssel in einem Ordner auf DIESEM Computer.
import { sperreGueltig } from "./termine.js";
import { verbindungenNormalisieren } from "./verbindungen.js";

export const FORMAT = "dispo3000-leute";
const TEXT_MAX = 200;
const PERSONEN_MAX = 2000;
const RAEUME_MAX = 500;
const WEG_MAX = 200;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const text = (v) => (typeof v === "string" ? [...v.replace(/\s+/g, " ").trim()].slice(0, TEXT_MAX).join("") : "");

/** Tage, an denen die Person nicht da ist: [{von, bis}], ohne Grund, sortiert, überlappende zusammengefasst. */
function weg(person) {
  const tage = (person.sperrtermine ?? [])
    .filter((s) => sperreGueltig(s) && !s.weich)
    .map((s) => ({ von: s.von_datum, bis: s.bis_datum }))
    .sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis));
  const raus = [];
  for (const t of tage) {
    const l = raus.at(-1);
    if (l && t.von <= l.bis) l.bis = t.bis > l.bis ? t.bis : l.bis;
    else raus.push({ ...t });
  }
  return raus.slice(-WEG_MAX); // die jüngsten, falls es sehr viele sind
}

/** Die Liste OHNE Zeitstempel – sie ändert sich nur, wenn sich wirklich etwas ändert. */
export function leuteListe(daten) {
  const personen = (daten?.personen ?? [])
    .filter((p) => !p.archiviert && ID.test(p.id ?? "") && text(p.rufname))
    .slice(0, PERSONEN_MAX)
    .map((p) => ({ id: p.id, rufname: text(p.rufname), aufgabe: text((p.abteilungen ?? []).join(", ")), weg: weg(p) }));
  const raeume = [];
  for (const s of daten?.spielstaetten ?? []) {
    if (s.archiviert) continue;
    for (const r of s.raeume ?? []) {
      if (r.archiviert || !ID.test(r.id ?? "") || !text(r.name)) continue;
      const name = text(r.name) === text(s.name) || !text(s.name) ? text(r.name) : text(`${text(s.name)} · ${text(r.name)}`);
      raeume.push({ id: r.id, name });
    }
  }
  return { personen, raeume: raeume.slice(0, RAEUME_MAX) };
}

/** Das ganze Manifest für Rust (brainstorm_leute_senden). */
export const manifest = (kopplungId, liste, jetzt) => ({ format: FORMAT, version: 1, kopplung_id: kopplungId, erstellt_am: jetzt, ...liste, dateien: [] });

/**
 * Was soll an Brainstorm gehen? Nur bei bestehender Kopplung.
 * -> { kopplung_id, schluessel, liste, fingerabdruck } oder null
 */
export function sendung(daten) {
  const k = verbindungenNormalisieren(daten?.verbindungen).brainstorm;
  if (k?.status !== "gekoppelt") return null;
  const liste = leuteListe(daten);
  return { kopplung_id: k.kopplung_id, schluessel: k.schluessel, liste, fingerabdruck: `${k.kopplung_id}|${JSON.stringify(liste)}` };
}
