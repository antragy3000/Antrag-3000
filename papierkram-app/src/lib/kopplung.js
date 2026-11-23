// ============================================================
// Kopplung mit Antrag 3000 auf demselben Computer (Stufe 2 der Übergabe).
//
// Ablauf (Absprache §6): Papierkram erzeugt einen zufälligen Schlüssel und
// legt ihn – mit einem Einmal-Code verschlüsselt – als Angebot ins Postfach.
// Antrag 3000 nimmt es mit dem Code an und antwortet mit einer Bestätigung.
// Danach legt Antrag 3000 Übergaben direkt ins Postfach; Papierkram zeigt
// sie an, der Mensch übernimmt sie wie eine Datei mit Code.
//
// Gespeichert in der Buchhaltung (nur im verschlüsselten Tresor!):
//  kopplungen [{ id, schluessel, status: "angeboten"|"gekoppelt",
//                erstellt_am, gekoppelt_am, organisation: {id,name}|null }]
// Der Schlüssel kommt NIE ins Archiv und NIE ins Protokoll.
//
// Reine Funktionen – getestet in tests/kopplung-test.mjs.
// ============================================================

import { normalisieren } from "./buchhaltung.js";

export const FORMAT_OK = "antrag3000-kopplung-ok";
const ID = /^[0-9a-f]{32}$/;
const SCHLUESSEL = /^[0-9a-f]{64}$/;

const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
function protokoll(d, was, neu, jetzt, appVersion) {
  d.protokoll = [...d.protokoll, { wann: jetzt, was, feld: "kopplung", neu, app_version: appVersion }];
}

/** Neue Kopplung anbieten. Ein älteres, nicht angenommenes Angebot wird
 *  ersetzt – dessen Datei soll das Fenster danach zurückziehen. */
export function kopplungAnbieten(bh, { id, schluessel }, jetzt, appVersion) {
  if (!ID.test(id) || !SCHLUESSEL.test(schluessel)) throw new Error("Interner Fehler: ungültige Kopplung.");
  const d = normalisieren(bh);
  const zurueckziehen = d.kopplungen.filter((k) => k.status === "angeboten").map((k) => k.id);
  d.kopplungen = [
    ...d.kopplungen.filter((k) => k.status !== "angeboten"),
    { id, schluessel, status: "angeboten", erstellt_am: jetzt, gekoppelt_am: null, organisation: null },
  ];
  protokoll(d, "kopplung_angeboten", "Kopplung mit Antrag 3000 angeboten", jetzt, appVersion);
  return { bh: d, zurueckziehen };
}

/** Bestätigungs-Manifest aus Antrag 3000 streng prüfen. */
export function okManifestPruefen(m, id) {
  if (!m || typeof m !== "object" || m.format !== FORMAT_OK || m.version !== 1) {
    throw new Error("Die Bestätigung aus Antrag 3000 ist nicht lesbar.");
  }
  if (m.kopplung_id !== id) throw new Error("Die Bestätigung gehört zu einer anderen Kopplung.");
  return { organisation: { id: text(m.organisation?.id, 200), name: text(m.organisation?.name, 200) } };
}

/** Antrag 3000 hat das Angebot angenommen. */
export function kopplungBestaetigen(bh, id, manifest, jetzt, appVersion) {
  const d = normalisieren(bh);
  const k = d.kopplungen.find((x) => x.id === id);
  if (!k) throw new Error("Diese Kopplung gibt es in dieser Buchhaltung nicht.");
  const { organisation } = okManifestPruefen(manifest, id);
  d.kopplungen = d.kopplungen.map((x) => (x.id === id ? { ...x, status: "gekoppelt", gekoppelt_am: jetzt, organisation } : x));
  protokoll(d, "kopplung_bestaetigt", `Mit Antrag 3000 gekoppelt${organisation.name ? ` (${organisation.name})` : ""}`, jetzt, appVersion);
  return d;
}

/** Kopplung lösen bzw. Angebot abbrechen: Der Schlüssel wird vergessen. */
export function kopplungLoesen(bh, id, jetzt, appVersion) {
  const d = normalisieren(bh);
  const k = d.kopplungen.find((x) => x.id === id);
  if (!k) return d;
  d.kopplungen = d.kopplungen.filter((x) => x.id !== id);
  protokoll(d, "kopplung_geloest",
    k.status === "gekoppelt" ? `Kopplung mit Antrag 3000 gelöst${k.organisation?.name ? ` (${k.organisation.name})` : ""}` : "Kopplungs-Angebot zurückgezogen",
    jetzt, appVersion);
  return d;
}

/**
 * Was im Postfach liegt (Liste aus Rust), bezogen auf diese Buchhaltung:
 *  bestaetigungen  – „Kopplung angenommen“, noch zu verarbeiten
 *  uebergaben      – bereitliegende Übergaben einer GEKOPPELTEN Kopplung
 *  angebotOffen    – unser Angebot liegt noch (Antrag 3000 hat noch nicht angenommen)
 *  angebotWeg      – Angebot ist weg, aber keine Bestätigung da (z. B. von Hand gelöscht)
 * Dateien fremder Kopplungen bleiben unberührt (gehören evtl. zu einer
 * gesperrten Buchhaltung).
 */
export function postfachAuswerten(bh, inhalt) {
  const d = normalisieren(bh);
  const nach = new Map(d.kopplungen.map((k) => [k.id, k]));
  const bestaetigungen = [], uebergaben = [];
  for (const n of inhalt?.nachrichten ?? []) {
    const k = nach.get(n.kopplung_id);
    if (!k) continue;
    if (n.teil === "ok") bestaetigungen.push({ nachricht: n, kopplung: k });
    else if (k.status === "gekoppelt") uebergaben.push({ nachricht: n, kopplung: k, projekt: d.projekte.find((p) => p.id === n.teil) ?? null });
  }
  const angebote = new Set(inhalt?.angebote ?? []);
  const angeboten = d.kopplungen.filter((k) => k.status === "angeboten");
  const mitOk = new Set(bestaetigungen.map((b) => b.kopplung.id));
  return {
    bestaetigungen,
    uebergaben,
    angebotOffen: angeboten.filter((k) => angebote.has(k.id)).map((k) => k.id),
    angebotWeg: angeboten.filter((k) => !angebote.has(k.id) && !mitOk.has(k.id)).map((k) => k.id),
  };
}

/** Kleines Manifest (Bestätigung) aus dem Rohinhalt lesen. */
export function manifestLesen(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 4) throw new Error("Die Nachricht ist fehlerhaft.");
  const l = new DataView(b.buffer, b.byteOffset, 4).getUint32(0, false);
  if (4 + l > b.length) throw new Error("Die Nachricht ist fehlerhaft.");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(4, 4 + l)));
  } catch {
    throw new Error("Die Nachricht ist nicht lesbar.");
  }
}
