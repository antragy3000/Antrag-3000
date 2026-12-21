// Tafel und Moodboard als Bild oder PDF (B5b) – reine Logik, mit `npm test`
// prüfbar. Festgehalten wird das Blatt so, wie es auf dem Bildschirm aussieht
// (aufnahme.rs); hier stehen Papiergröße, Maßstab und Bildnachweise.
import { RECHTE } from "./blattinhalt.js";

/** Papier im Querformat, in Millimetern. Hoch- oder Querformat wählt sich nach dem Blatt. */
export const PAPIER = { a4: { name: "A4", b: 297, h: 210 }, a3: { name: "A3", b: 420, h: 297 } };
export const RAND_MM = 10;
const PX_JE_MM = 96 / 25.4; // CSS-Pixel je Millimeter auf Papier
/** Kleine Blätter werden auf dem Papier höchstens so stark vergrößert. */
export const VERGROESSERN_MAX = 2;

/**
 * Seite für ein Blatt von b × h CSS-Pixeln: {b, h} in mm und der Maßstab s,
 * mit dem das Blatt mit Rand auf die Seite passt.
 */
export function seite(papier, b, h) {
  const p = PAPIER[papier] ?? PAPIER.a4, quer = b >= h;
  const sb = quer ? p.b : p.h, sh = quer ? p.h : p.b;
  const s = Math.min(((sb - 2 * RAND_MM) * PX_JE_MM) / b, ((sh - 2 * RAND_MM) * PX_JE_MM) / h, VERGROESSERN_MAX);
  return { b: sb, h: sh, s };
}

const rechteText = (w) => (w ? RECHTE.find(([x]) => x === w)?.[1] ?? "" : "");

/**
 * Bildnachweise: jedes Bild mit Quelle oder Angabe zu den Rechten, in der
 * Reihenfolge der Karten. -> Map Kennung -> {nr, text}
 */
export function nachweise(karten) {
  const m = new Map();
  for (const k of karten) {
    if (k.art !== "bild") continue;
    const angaben = [k.quelle?.trim(), rechteText(k.rechte)].filter(Boolean);
    if (!angaben.length) continue;
    const titel = k.text?.trim().split("\n")[0];
    m.set(k.id, { nr: m.size + 1, text: `${titel ? `„${titel}“: ` : ""}${angaben.join(" · ")}` });
  }
  return m;
}

/** Name für die Datei: „Ideen Die Möwe“ */
export const dateiname = (blatt, projekt) => [blatt, projekt].map((x) => x?.trim()).filter(Boolean).join(" ") || "Brainstorm";
