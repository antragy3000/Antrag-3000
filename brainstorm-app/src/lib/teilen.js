// Teilen (Schritt B7a): WAS von einem Projekt verschlossen auf den
// Team-Server darf – reine Logik, mit `npm test` prüfbar.
//
// Grundsatz (CLAUDE.md, Grundprinzip 6 „geteilte Projekte“, 21.12.2026):
// - Ein Projekt ist Stufe 1 und bleibt auf dem Computer, bis man es
//   ausdrücklich teilt.
// - Auch dann geht es NUR verschlossen weg (teilen.rs). Diese Datei legt fest,
//   was überhaupt in das verschlossene Paket kommt: eine POSITIVLISTE. Ein
//   Feld, das hier nicht steht, bleibt auf dem Computer – auch jedes Feld, das
//   eine spätere Version neu erfindet. So kann nichts aus Versehen mitreisen.
//
// Was NIE ins Paket kommt (Stufe 1, Wächter-Test in tests/teilen-test.mjs):
// Passwort und Tresor, alle Schlüssel (Bild-Schlüssel, Projekt-Schlüssel,
// Team-Schlüssel), die Einstellung „geteilt mit …“, „im Archiv“ (jede Person
// räumt ihre Übersicht selbst auf) und die Vorschau-Bildchen (die rechnet
// jeder Computer selbst aus dem Inhalt).
//
// Blätter, deren Art diese Fassung nicht kennt (`projekt.unbekannt`, siehe
// abgleich.js), kamen selbst aus so einem Paket. Sie reisen unverändert weiter,
// sonst gingen sie bei den anderen verloren.
//
// Aufbau eines Pakets „Stand“ (nur Kennungen und Bytes, keine Texte offen im Kopf):
//   kopf  = { angaben, blaetter: [{id, teil}], leute }
//   teile = Yjs-Stände: Angaben (Name, Blätter, abgleich.js), Inhalt der Blätter,
//           Personen und Räume. `angaben`, `teil` und `leute` sagen, welches
//           Teil zu wem gehört (bei `leute` null = noch leer).
// Bilder stehen im Inhalt der Blätter (nur ihre Kennung); die Bilder selbst
// reisen als eigene Pakete.
import { ausText } from "./blattinhalt.js";

/** Mit wem ein Projekt geteilt wird. Kann man je Projekt einstellen. */
export const TEILEN_ARTEN = [
  { wert: "team", name: "Alle im Team", text: "Jeder Computer in deinem Team mit Brainstorm sieht das Projekt und kann es ändern. Auch Computer, die später dazukommen." },
  { wert: "geraete", name: "Bestimmte Geräte", text: "Nur die Computer, die du ankreuzt." },
];

/** Höchstzahl Blätter je Paket (Schutz vor kaputten Paketen). Anlegen lassen sich weniger, siehe BLAETTER_ANLEGEN_MAX in brainstorm.js. */
export const BLAETTER_MAX = 100;

const kennungOk = (id) => typeof id === "string" && /^[a-z0-9]{1,64}$/.test(id);

/**
 * Projekt -> Paket „Stand“ (noch offen; verschlossen wird in Rust).
 * @param {object} projekt
 * @param {string} angaben  Angaben-Dokument (Base64), nach ProjektAngaben.ausProjekt
 * @returns {{ kopf: object, teile: Uint8Array[] }}
 */
export function standPaket(projekt, angaben) {
  const teile = [];
  const teil = (inhalt) => (typeof inhalt === "string" && inhalt ? teile.push(ausText(inhalt)) - 1 : null);
  const kopf = {
    angaben: teil(angaben),
    blaetter: [...projekt.blaetter, ...(projekt.unbekannt ?? [])].filter((b) => b.inhalt).map((b) => ({ id: b.id, teil: teil(b.inhalt) })),
    leute: teil(projekt.leute?.inhalt),
  };
  if (kopf.angaben === null) throw new Error("Interner Fehler: Die Angaben zum Projekt fehlen.");
  return { kopf, teile };
}

/**
 * Paket „Stand“ von jemand anderem lesen und streng prüfen. Was nicht passt,
 * wird abgelehnt statt halb übernommen. Den Inhalt selbst prüft danach
 * zusammenfuehren() in abgleich.js, indem es jedes Blatt richtig öffnet.
 * @returns {{ angaben: Uint8Array, blaetter: Map<string, Uint8Array>, leute: Uint8Array | null }}
 */
export function standLesen(kopf, teile) {
  const kaputt = () => new Error("Ein Paket dieses geteilten Projekts ist beschädigt.");
  if (!kopf || typeof kopf !== "object" || !Array.isArray(kopf.blaetter) || !Array.isArray(teile)) throw kaputt();
  if (kopf.blaetter.length > BLAETTER_MAX) throw kaputt();
  const benutzt = new Set();
  const teil = (i) => {
    if (!Number.isInteger(i) || i < 0 || i >= teile.length || benutzt.has(i) || !(teile[i] instanceof Uint8Array)) throw kaputt();
    benutzt.add(i);
    return teile[i];
  };
  const angaben = teil(kopf.angaben);
  const blaetter = new Map();
  for (const b of kopf.blaetter) {
    if (!b || !kennungOk(b.id) || blaetter.has(b.id)) throw kaputt();
    blaetter.set(b.id, teil(b.teil));
  }
  const leute = kopf.leute === null || kopf.leute === undefined ? null : teil(kopf.leute);
  if (benutzt.size !== teile.length) throw kaputt();
  return { angaben, blaetter, leute };
}
