// ============================================================
// Belege: welche Datei gehört zu welcher Buchung?
//
// Die Dateien selbst liegen verschlüsselt neben dem Tresor (Rust,
// belege.rs) und werden NIE verändert oder gelöscht. Hier im Tresor steht
// nur die Liste dazu:
//
//  bh.belege      – je Datei: id, Name, Art, Größe, Prüfsumme (SHA-256 des
//                   Originals), wann erfasst. Nur anhängen, nie ändern.
//  bh.zuordnungen – Protokoll "Beleg X gehört zu Buchung Nr. Y" (oder
//                   "nicht mehr"). Nur anhängen, nie ändern.
//
// WARUM die Zuordnung nicht IN der Buchung steht: Buchungen sind
// versiegelt (Hash-Kette). Ein Beleg, der später nachgereicht wird, würde
// das Siegel brechen. Als eigenes Protokoll bleibt jeder Schritt
// nachvollziehbar, und die Buchungen bleiben unberührt.
// ============================================================
import { erechnungAusText, pdfXmlFinden } from "./erechnung.js";

/** Größte erlaubte Datei (wie in belege.rs). */
export const MAX_GROESSE = 50 * 1024 * 1024;

export const ARTEN = { pdf: "PDF", bild: "Bild", xml: "E-Rechnung (XML)", datei: "Datei" };

/** Art einer Datei an ihren ersten Bytes erkennen (nicht am Namen – der kann täuschen). */
export function belegArt(bytes, name = "") {
  const b = bytes.subarray(0, 64);
  const anfang = (s) => s.split("").every((c, i) => b[i] === c.charCodeAt(0));
  if (anfang("%PDF")) return { art: "pdf", typ: "application/pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { art: "bild", typ: "image/jpeg" };
  if (anfang("\x89PNG")) return { art: "bild", typ: "image/png" };
  if (anfang("RIFF") && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return { art: "bild", typ: "image/webp" };
  if (anfang("GIF8")) return { art: "bild", typ: "image/gif" };
  // XML: evtl. mit unsichtbarer Kennung (BOM) und Leerraum vorneweg.
  const kopf = new TextDecoder("utf-8").decode(b).replace(/^﻿/, "").trimStart();
  if (kopf.startsWith("<") || /\.xml$/i.test(name)) return { art: "xml", typ: "application/xml" };
  return { art: "datei", typ: "application/octet-stream" };
}

/** SHA-256 als 64 Hexzeichen (eingebaute Krypto des Fensters bzw. von Node). */
export async function sha256Hex(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Lesbare Dateigröße. */
/** Belegnummern B0001, B0002 … in der Reihenfolge, in der die Belege kamen. */
export function belegNummern(bh) {
  const karte = {};
  (bh.belege ?? []).forEach((b, i) => (karte[b.id] = `B${String(i + 1).padStart(4, "0")}`));
  return karte;
}

export function groesse(n) {
  if (n < 1024) return `${n} Byte`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/**
 * Eine gewählte Datei vorbereiten: Art erkennen, Prüfsumme bilden und –
 * falls es eine E-Rechnung ist – lesen. Das Lesen darf nie scheitern lassen:
 * Klappt es nicht, wird die Datei eben ohne Vorschlag abgelegt.
 */
export async function dateiVorbereiten(name, bytes) {
  if (!bytes.length) throw new Error(`„${name}“ ist leer.`);
  if (bytes.length > MAX_GROESSE) throw new Error(`„${name}“ ist zu groß (höchstens 50 MB).`);
  const { art, typ } = belegArt(bytes, name);
  let rechnung = null;
  try {
    if (art === "xml") rechnung = erechnungAusText(new TextDecoder("utf-8").decode(bytes));
    else if (art === "pdf") {
      const xml = await pdfXmlFinden(bytes);
      if (xml) rechnung = erechnungAusText(xml);
    }
  } catch { rechnung = null; }
  return { name, bytes, art, typ, groesse: bytes.length, sha256: await sha256Hex(bytes), erechnung: Boolean(rechnung), rechnung };
}

/** Neue Belege in die Liste eintragen (nur anhängen). */
export function belegeEintragen(bh, metas, jetzt, appVersion) {
  const neu = metas.map((m) => ({
    id: m.id, name: String(m.name ?? "").slice(0, 200), art: m.art, typ: m.typ,
    groesse: m.groesse, sha256: m.sha256, erechnung: Boolean(m.erechnung),
    erfasst_am: jetzt, app_version: appVersion,
  }));
  return { ...bh, belege: [...(bh.belege ?? []), ...neu] };
}

/** Belege einer Buchung zuordnen (nur anhängen). */
export function zuordnen(bh, belegIds, lfdnr, jetzt, appVersion) {
  const bekannt = new Set((bh.belege ?? []).map((b) => b.id));
  for (const id of belegIds) if (!bekannt.has(id)) throw new Error(`Unbekannter Beleg ${id}.`);
  if (!(bh.journal ?? [])[lfdnr - 1]) throw new Error(`Buchung Nr. ${lfdnr} gibt es nicht.`);
  const neu = belegIds.map((beleg) => ({ wann: jetzt, was: "zugeordnet", beleg, lfdnr, app_version: appVersion }));
  return { ...bh, zuordnungen: [...(bh.zuordnungen ?? []), ...neu] };
}

/** Zuordnung aufheben (z. B. falsche Datei erwischt). Der Beleg selbst bleibt gespeichert. */
export function loesen(bh, belegId, lfdnr, jetzt, appVersion) {
  if (!belegeZu(bh, lfdnr).some((b) => b.id === belegId)) throw new Error("Dieser Beleg gehört nicht zu der Buchung.");
  return { ...bh, zuordnungen: [...(bh.zuordnungen ?? []), { wann: jetzt, was: "geloest", beleg: belegId, lfdnr, app_version: appVersion }] };
}

/** Aktueller Stand: lfdnr -> Set der Beleg-IDs (Protokoll der Reihe nach abspielen). */
export function zuordnungsKarte(bh) {
  const karte = {};
  for (const z of bh.zuordnungen ?? []) {
    const s = (karte[z.lfdnr] ??= new Set());
    if (z.was === "zugeordnet") s.add(z.beleg);
    else if (z.was === "geloest") s.delete(z.beleg);
  }
  return karte;
}

/** Beleg-Einträge, die gerade zu Buchung Nr. lfdnr gehören. */
export function belegeZu(bh, lfdnr, karte = zuordnungsKarte(bh)) {
  const ids = karte[lfdnr];
  if (!ids?.size) return [];
  return (bh.belege ?? []).filter((b) => ids.has(b.id));
}

/** Beim Korrigieren ziehen die Belege der alten Buchung zur neuen mit. */
export function belegeMitnehmen(bh, vonLfdnr, nachLfdnr, jetzt, appVersion) {
  const ids = belegeZu(bh, vonLfdnr).map((b) => b.id);
  return ids.length ? zuordnen(bh, ids, nachLfdnr, jetzt, appVersion) : bh;
}

/** Belege, die zu keiner Buchung gehören. */
export function ohneBuchung(bh) {
  const karte = zuordnungsKarte(bh);
  const vergeben = new Set(Object.values(karte).flatMap((s) => [...s]));
  return (bh.belege ?? []).filter((b) => !vergeben.has(b.id));
}
