// Verbindungen zu den anderen Programmen der Familie (Phase D5) – reine
// Logik ohne Fenster, darum mit `npm test` prüfbar.
//
// Seit D5-3: Kopplung mit Antrag 3000 auf DEMSELBEN Computer. Gespeichert in
// daten.verbindungen.antrag:
//   { kopplung_id, schluessel, status: "angeboten" | "gekoppelt",
//     angeboten_am, gekoppelt_am, partner: { id, name } | null }
// partner = die Organisation in Antrag 3000 (aus der Bestätigung).
//
// STUFE 1: Kopplungs-Schlüssel und alles hier bleibt auf diesem Computer.
// stufen.js kennt „verbindungen“ nicht – darum steht es in keinem Paket
// (nicht im Team-Stand, nicht im Web-Link). Der Wächter (tests/stufen-test.mjs)
// prüft das.
//
// Ablauf (Bauplan docs-intern/dispo-d5-bauplan.md §3.3):
//   1. „Mit Antrag 3000 koppeln“: Rust erzeugt Kennung + Schlüssel, das
//      Fenster speichert sie ZUERST im Tresor (angebotSetzen), erst dann legt
//      Rust das Angebot mit einem Code ab.
//   2. In Antrag 3000 wird der Code eingegeben; dort entsteht die
//      Bestätigung „antrag3000-dispo-ok“ in unserem Postfach.
//   3. Dispo findet sie (bestaetigungSuchen) -> „gekoppelt“.

export const ANGEBOTEN = "angeboten";
export const GEKOPPELT = "gekoppelt";
export const FORMAT_OK = "antrag3000-dispo-ok";

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const TEXT_MAX = 200;
// In echten Zeichen gezählt (wie Rust chars() in Antrag 3000) – ein Emoji
// zählt einmal, und es wird nie mitten in einem Zeichen geschnitten.
const zeichen = (s) => [...s].length;
const text = (v) => (typeof v === "string" ? [...v].slice(0, TEXT_MAX).join("") : "");

function partnerPruefen(p) {
  return p && typeof p === "object" ? { id: text(p.id), name: text(p.name) } : null;
}

/** Ein gespeicherter Eintrag – oder null, wenn er unbrauchbar ist. */
function antragPruefen(a) {
  if (!a || typeof a !== "object") return null;
  if (!HEX32.test(a.kopplung_id ?? "") || !HEX64.test(a.schluessel ?? "")) return null;
  if (a.status !== ANGEBOTEN && a.status !== GEKOPPELT) return null;
  return {
    kopplung_id: a.kopplung_id,
    schluessel: a.schluessel,
    status: a.status,
    angeboten_am: text(a.angeboten_am),
    gekoppelt_am: a.status === GEKOPPELT ? text(a.gekoppelt_am) : "",
    partner: a.status === GEKOPPELT ? partnerPruefen(a.partner) : null,
  };
}

/** Für dispo.js normalisieren(): nur gültige Einträge behalten. */
export function verbindungenNormalisieren(v) {
  const raus = {};
  const a = antragPruefen(v?.antrag);
  if (a) raus.antrag = a;
  return raus;
}

/** Die Kopplung mit Antrag 3000 – oder null. */
export const antragVon = (daten) => antragPruefen(daten?.verbindungen?.antrag);

function antragSetzen(daten, eintrag) {
  const v = { ...(daten?.verbindungen ?? {}) };
  if (eintrag) v.antrag = eintrag;
  else delete v.antrag;
  const neu = { ...daten, verbindungen: v };
  if (!Object.keys(v).length) delete neu.verbindungen;
  return neu;
}

/**
 * Schritt 1: neue Kopplung merken (vor dem Ablegen des Angebots).
 * @param {{kopplung_id:string, schluessel:string}} k  aus Rust (kopplung_neu)
 */
export function angebotSetzen(daten, k, jetzt) {
  if (antragVon(daten)?.status === GEKOPPELT) {
    throw new Error("Diese Planung ist schon mit Antrag 3000 gekoppelt. Löse erst die Kopplung.");
  }
  const eintrag = antragPruefen({ ...k, status: ANGEBOTEN, angeboten_am: jetzt });
  if (!eintrag) throw new Error("Interner Fehler: Die neue Kopplung ist ungültig.");
  return antragSetzen(daten, eintrag);
}

/**
 * Kopplung lösen (oder Angebot abbrechen): der eigene Schlüssel geht und mit
 * ihm die zuletzt gelesenen Projekte (antrag_eingang, D5-5) und die daraus
 * abgeleiteten Förderfristen (D5-6a) – ohne Kopplung hält sie niemand
 * aktuell. Verknüpfte Zeiträume bleiben – samt Verknüpfung, falls man neu
 * koppelt.
 */
export function loesen(daten) {
  const neu = antragSetzen(daten, null);
  delete neu.antrag_eingang;
  if (Array.isArray(neu.foerderfristen) && neu.foerderfristen.length) neu.foerderfristen = [];
  return neu;
}

/**
 * Die Bestätigung aus Antrag 3000 streng prüfen. Gibt den Partner
 * { id, name } zurück oder wirft einen verständlichen Fehler.
 * @param {string} json  Manifest aus Rust (antrag_post_oeffnen)
 * @param {{kopplung_id:string}} antrag  unsere Kopplung
 */
export function okPruefen(json, antrag) {
  const kaputt = () => new Error("Die Bestätigung von Antrag 3000 ist fehlerhaft aufgebaut.");
  let m;
  try {
    m = JSON.parse(json);
  } catch {
    throw kaputt();
  }
  if (!m || typeof m !== "object" || m.format !== FORMAT_OK) throw kaputt();
  if (Number.isInteger(m.version) && m.version > 1) {
    throw new Error("Die Bestätigung stammt aus einer neueren Version von Antrag 3000. Bitte Dispo aktualisieren.");
  }
  if (m.version !== 1) throw kaputt();
  if (m.kopplung_id !== antrag?.kopplung_id) throw kaputt();
  if (!Array.isArray(m.dateien) || m.dateien.length) throw kaputt();
  const o = m.organisation;
  if (!o || typeof o !== "object" || typeof o.id !== "string" || typeof o.name !== "string") throw kaputt();
  if (zeichen(o.id) > TEXT_MAX || zeichen(o.name) > TEXT_MAX) throw kaputt();
  return { id: o.id, name: o.name };
}

/**
 * Schritt 3: gekoppelt. Nur, wenn noch DIESELBE Kopplung angeboten ist –
 * wurde inzwischen abgebrochen oder neu angeboten, ändert sich nichts.
 */
export function gekoppeltSetzen(daten, kopplungId, partner, jetzt) {
  const a = antragVon(daten);
  if (!a || a.kopplung_id !== kopplungId || a.status !== ANGEBOTEN) return daten;
  return antragSetzen(daten, { ...a, status: GEKOPPELT, gekoppelt_am: text(jetzt), partner: partnerPruefen(partner) });
}

/**
 * Liegt die Bestätigung im Postfach? Gibt { kopplung_id, partner, name }
 * zurück (name = Datei, die nach dem Speichern weg kann) – oder null.
 * aufruf = invoke aus @tauri-apps/api (im Test eine Attrappe).
 */
export async function bestaetigungSuchen(daten, aufruf) {
  const a = antragVon(daten);
  if (a?.status !== ANGEBOTEN) return null;
  const liste = await aufruf("antrag_post_liste", { kopplungId: a.kopplung_id });
  const ok = (liste ?? []).find((p) => p?.teil === "ok");
  if (!ok) return null;
  const json = await aufruf("antrag_post_oeffnen", { kopplungId: a.kopplung_id, schluessel: a.schluessel, name: ok.name });
  return { kopplung_id: a.kopplung_id, partner: okPruefen(json, a), name: ok.name };
}

/** Für Strg+Z: Der Plan geht zurück, die Kopplung bleibt, wie sie jetzt ist. */
export function mitAktuellenVerbindungen(vorher, jetzt) {
  const neu = { ...vorher };
  if (jetzt?.verbindungen) neu.verbindungen = jetzt.verbindungen;
  else delete neu.verbindungen;
  return neu;
}

const datum = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso ?? "") ? iso.slice(0, 10).split("-").reverse().join(".") : "");

/** Ein Satz für die Karte. */
export function statusText(daten) {
  const a = antragVon(daten);
  if (!a) return "Nicht gekoppelt.";
  if (a.status === ANGEBOTEN) return "Wartet auf Antrag 3000: Dort den Code eingeben.";
  const name = a.partner?.name ? ` („${a.partner.name}“)` : "";
  const seit = datum(a.gekoppelt_am);
  return `Gekoppelt mit Antrag 3000${name}${seit ? ` seit ${seit}` : ""}.`;
}
