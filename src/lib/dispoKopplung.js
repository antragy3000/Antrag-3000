// ============================================================
// Kopplung mit Dispo 3000 (Phase D5-4) – reine Logik ohne Fenster,
// darum mit `npm run dispokopplung` prüfbar.
//
// Gespeichert im Tresor DIESER Organisation unter daten.dispo:
//   { kopplung_id, schluessel, organisation, gekoppelt_am,
//     gesendet, gesendet_am }   oder null
// organisation = Name der Planung in Dispo (nur zur Anzeige),
// gesendet = Prüfsumme des zuletzt gesendeten Stands (projekteStand), damit
// Antrag 3000 weiß, was Dispo schon hat – der Stand selbst wird NICHT
// gespeichert.
//
// GEHEIM: Der Kopplungs-Schlüssel steht nur hier im Tresor – nie im
// Team-Board (sync.js baut das nur aus einer Positivliste), nie in der
// Weitergabe an ein anderes Gerät (organisationen.js NICHT_WEITERGEGEBEN).
// Der Wächter (npm run waechter) und der Organisationen-Test prüfen das.
//
// Ablauf (docs-intern/dispo-d5-bauplan.md §3.3), wie bei Papierkram:
//   1. In Dispo „Mit Antrag 3000 koppeln“ -> Dispo zeigt einen Code.
//   2. Hier den Code eingeben: Rust liest das Angebot (annehmen), das Fenster
//      speichert den Schlüssel ZUERST im Tresor, erst dann legt Rust die
//      Bestätigung bei Dispo ab. So kennt Dispo nie einen Schlüssel, den
//      Antrag 3000 nicht gespeichert hat.
//   3. Danach geht der Stand aller nicht archivierten Projekte automatisch
//      in Dispos Postfach (abgleichen) – immer nur, wenn er sich geändert hat.
// ============================================================

import { projekteStand } from "./dispoBruecke.js";

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const NAME_MAX = 200;
const ZEIT_MAX = 40;
// In echten Zeichen gekürzt (ein Emoji zählt einmal, nie halb).
/** @param {unknown} v @param {number} max */
const text = (v, max) => (typeof v === "string" ? [...v].slice(0, max).join("") : "");

/**
 * Ein gespeicherter Eintrag in gesunder Form – oder null, wenn er
 * unbrauchbar ist (dann gilt: nicht gekoppelt).
 * @param {any} k  daten.dispo
 */
export function kopplungPruefen(k) {
  if (!k || typeof k !== "object") return null;
  if (!HEX32.test(k.kopplung_id ?? "") || !HEX64.test(k.schluessel ?? "")) return null;
  return {
    kopplung_id: k.kopplung_id,
    schluessel: k.schluessel,
    organisation: text(k.organisation, NAME_MAX),
    gekoppelt_am: text(k.gekoppelt_am, ZEIT_MAX),
    gesendet: HEX64.test(k.gesendet ?? "") ? k.gesendet : "",
    gesendet_am: text(k.gesendet_am, ZEIT_MAX),
  };
}

/**
 * Aus der Antwort von Rust (dispo_kopplung_annehmen) den Tresor-Eintrag
 * machen. Der Name kommt aus Dispo (fremde Datei) – darum gekürzt.
 * @param {{kopplung_id:string, schluessel:string, organisation:string}} a
 * @param {string} jetzt  ISO-Zeitstempel
 */
export function kopplungAusAngebot(a, jetzt) {
  const k = kopplungPruefen({
    kopplung_id: a?.kopplung_id,
    schluessel: a?.schluessel,
    organisation: a?.organisation,
    gekoppelt_am: jetzt,
  });
  if (!k) throw new Error("Die Antwort von Dispo 3000 ist fehlerhaft aufgebaut.");
  return k;
}

/**
 * SHA-256 eines Textes als Hex (Prüfsumme, kein Geheimnis).
 * @param {string} s
 */
export async function abdruck(s) {
  const h = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Ein Abgleich. Ist der Stand gleich wie beim letzten Senden, passiert
 * nichts (auch keine Frage an Rust). Sonst wird gesendet – aber nur, wenn
 * Dispo auf diesem Computer ist.
 *
 * Gibt zurück: { stand, neu, da, gesendet }
 *   stand    = Prüfsumme des aktuellen Stands (zum Merken nach dem Senden)
 *   neu      = Stand anders als zuletzt gesendet
 *   da       = Dispo gefunden (null = gar nicht gefragt, weil nichts neu)
 *   gesendet = liegt jetzt in Dispos Postfach
 * Fehler beim Senden werfen (der Aufrufer zeigt sie an).
 *
 * @param {object} p
 * @param {ReturnType<typeof kopplungPruefen>} p.kopplung
 * @param {any} p.manifest  aus projekteManifest
 * @param {(befehl:string, args?:any) => Promise<any>} p.aufruf  invoke (im Test eine Attrappe)
 */
export async function abgleichen({ kopplung, manifest, aufruf }) {
  if (!kopplung) throw new Error("Nicht mit Dispo 3000 gekoppelt.");
  const stand = await abdruck(projekteStand(manifest));
  if (stand === kopplung.gesendet) return { stand, neu: false, da: null, gesendet: false };
  let da = false;
  try {
    da = (await aufruf("dispo_da")) === true;
  } catch {
    da = false;
  }
  if (!da) return { stand, neu: true, da: false, gesendet: false };
  await aufruf("dispo_projekte_senden", {
    kopplungId: kopplung.kopplung_id,
    schluessel: kopplung.schluessel,
    manifest: JSON.stringify(manifest),
  });
  return { stand, neu: true, da: true, gesendet: true };
}

/** @param {string} iso */
const datum = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso ?? "") ? iso.slice(0, 10).split("-").reverse().join(".") : "");

/**
 * Ein Satz für die Karte in den Einstellungen.
 * @param {any} k  daten.dispo
 */
export function statusText(k) {
  const g = kopplungPruefen(k);
  if (!g) return "Nicht gekoppelt.";
  const name = g.organisation ? ` („${g.organisation}“)` : "";
  const seit = datum(g.gekoppelt_am);
  return `Gekoppelt mit Dispo 3000${name}${seit ? ` seit ${seit}` : ""}.`;
}
