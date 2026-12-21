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
// Aufbau eines Pakets „Stand“:
//   kopf  = { name, blaetter: [{id, art, name, bilder, teil}], leute }
//   teile = Yjs-Stände der Blätter und der Personen/Räume, als Bytes.
//   `teil` bzw. `leute` sagt, welches Teil zu wem gehört (null = noch leer).
import { BLATT_ARTEN, nameBereinigen } from "./brainstorm.js";
import { ausText, zuText } from "./blattinhalt.js";

/** Mit wem ein Projekt geteilt wird. Kann man je Projekt einstellen. */
export const TEILEN_ARTEN = [
  { wert: "team", name: "Mit dem ganzen Team", text: "Alle im Team, die Brainstorm 3000 haben, sehen das Projekt." },
  { wert: "eingeladen", name: "Nur mit Eingeladenen", text: "Nur wer von dir eine Einladung mit Code bekommt, sieht das Projekt." },
];

/** Höchstzahl Blätter und Bilder je Projekt im Paket (Schutz vor kaputten Paketen). */
export const BLAETTER_MAX = 50;
export const BILDER_MAX = 2000;

const kennungOk = (id) => typeof id === "string" && /^[a-z0-9]{1,64}$/.test(id);

/**
 * Projekt -> Paket „Stand“ (noch offen; verschlossen wird in Rust).
 * @returns {{ kopf: object, teile: Uint8Array[] }}
 */
export function standPaket(projekt) {
  const teile = [];
  const teil = (inhalt) => (typeof inhalt === "string" && inhalt ? teile.push(ausText(inhalt)) - 1 : null);
  const kopf = {
    name: projekt.name,
    blaetter: projekt.blaetter.map((b) => ({
      id: b.id,
      art: b.art,
      name: b.name,
      bilder: Array.isArray(b.bilder) ? [...b.bilder] : [],
      teil: teil(b.inhalt),
    })),
    leute: teil(projekt.leute?.inhalt),
  };
  return { kopf, teile };
}

/**
 * Paket „Stand“ von jemand anderem lesen und streng prüfen. Was nicht passt,
 * wird abgelehnt statt halb übernommen.
 * @returns {{ name: string, blaetter: object[], leute: {inhalt: string} | null }}
 */
export function standLesen(kopf, teile) {
  const kaputt = () => new Error("Ein Paket dieses geteilten Projekts ist beschädigt.");
  if (!kopf || typeof kopf !== "object" || !Array.isArray(kopf.blaetter) || !Array.isArray(teile)) throw kaputt();
  if (kopf.blaetter.length < 1 || kopf.blaetter.length > BLAETTER_MAX) throw kaputt();
  const benutzt = new Set();
  const inhalt = (i) => {
    if (i === null || i === undefined) return undefined;
    if (!Number.isInteger(i) || i < 0 || i >= teile.length || benutzt.has(i) || !(teile[i] instanceof Uint8Array)) throw kaputt();
    benutzt.add(i);
    return zuText(teile[i]);
  };
  const ids = new Set();
  let bilderZahl = 0;
  const blaetter = kopf.blaetter.map((b) => {
    if (!b || !kennungOk(b.id) || ids.has(b.id) || !(b.art in BLATT_ARTEN) || !Array.isArray(b.bilder)) throw kaputt();
    ids.add(b.id);
    if (!b.bilder.every(kennungOk)) throw kaputt();
    bilderZahl += b.bilder.length;
    const blatt = { id: b.id, art: b.art, name: nameBereinigen(b.name) || BLATT_ARTEN[b.art], bilder: [...new Set(b.bilder)] };
    const i = inhalt(b.teil);
    return i === undefined ? blatt : { ...blatt, inhalt: i };
  });
  if (bilderZahl > BILDER_MAX) throw kaputt();
  const leute = inhalt(kopf.leute);
  return { name: nameBereinigen(kopf.name) || "Ohne Namen", blaetter, leute: leute === undefined ? null : { inhalt: leute } };
}
