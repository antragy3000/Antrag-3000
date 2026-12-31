// Zeitplan als PDF (B5a): Wochenplan und Überblick – reine Logik, mit
// `npm test` prüfbar. Das PDF zeichnet Rust (pdf.rs, derselbe Code wie in
// Papierkram 3000 und Dispo 3000); hier entsteht nur die Beschreibung.
//
// POSITIV-LISTE wie in Dispo (ausgabe.js): Aufs Blatt kommt nur, was hier
// ausdrücklich steht –
//   Wochenplan: Tag, Zeit, Art, Titel, Raum, Rufnamen der Beteiligten.
//   Überblick:  Phasen (Name, Art, Zeitraum, Dauer, Zahl der Termine),
//               Vorstellungstage, Probentage, Name der Variante, Dafür und
//               Dagegen.
// NIE: Warnungen, „nicht da“, Begründungen zu „bewusst so“. Ein neues Feld
// erscheint so nicht aus Versehen auf einem Blatt, das man weitergibt.
import { datumDeutsch } from "../../../dispo-app/src/lib/bestand.js";
import { terminZeile } from "../../../dispo-app/src/lib/ausgabe.js";
import { kalenderwoche, tagLang, wocheTage, wochenTitel, wochenStart } from "../../../dispo-app/src/lib/plan.js";
import * as t from "../../../dispo-app/src/lib/termine.js";
import { datenAus, kennzahlen, phaseVon } from "./planung.js";
import { tagOk } from "./tage.js";
import { dauerText, phasenArt, spanne, variantenName } from "./zeitplan.js";

/** Mehr Wochen passen in kein vernünftiges Blatt. */
export const WOCHEN_MAX = 26;

// Spaltenbreiten sind Verhältnisse (pdf.rs rechnet sie auf die Seite um).
const SPALTEN = [
  { titel: "Zeit", breite: 16 },
  { titel: "Was", breite: 34 },
  { titel: "Ort", breite: 24 },
  { titel: "Wer", breite: 40 },
];
const ENTWURF = "Entwurf aus Brainstorm 3000, noch nicht fest. Änderungen vorbehalten.";

const name = (projekt, plan, v) => {
  const vs = plan.varianten(), i = vs.findIndex((x) => x.id === v);
  return vs.length > 1 && i >= 0 ? `${projekt} – ${variantenName(vs[i], i)}` : projekt;
};

/** Wochen von–bis prüfen. -> {fehler, von, bis} (von, bis: Montage) */
export function wochenPruefen(vonTag, bisTag) {
  if (!tagOk(vonTag)) return { fehler: "Bitte die erste Woche wählen." };
  if (!tagOk(bisTag)) return { fehler: "Bitte die letzte Woche wählen." };
  const von = wochenStart(vonTag), bis = wochenStart(bisTag);
  if (bis < von) return { fehler: "Die letzte Woche liegt vor der ersten." };
  const n = (t.tagNummer(bis) - t.tagNummer(von)) / 7 + 1;
  if (n > WOCHEN_MAX) return { fehler: `Höchstens ${WOCHEN_MAX} Wochen auf einmal.` };
  return { fehler: "", von, bis, wochen: n };
}

/**
 * Wochenplan: Montag bis Sonntag, je Tag eine Zwischenzeile, Querformat.
 * Mehrere Wochen stehen nacheinander, jede mit eigener Überschrift.
 * -> {dok, name, anzahl}
 */
export function wochenplan(plan, leute, { von, bis, v, projekt, stand }) {
  const daten = datenAus(plan, leute, v), titel = name(projekt, plan, v);
  // In Brainstorm ist alles Entwurf; das steht einmal oben statt an jedem Termin.
  const fest = (x) => ({ ...x, status: "fest", hinweis: "" });
  const bloecke = [
    { art: "ueberschrift", text: von === bis ? `Wochenplan KW ${kalenderwoche(von)} – ${wochenTitel(von)}` : `Wochenplan ${wochenTitel(von, t.tagNummer(bis) - t.tagNummer(von) + 7)}` },
    { art: "text", text: titel },
    { art: "klein", text: `Stand: ${datumDeutsch(stand)}. ${ENTWURF}` },
  ];
  let anzahl = 0;
  for (let m = von; m <= bis; m = t.tagPlus(m, 7)) {
    const tage = wocheTage(m), zeilen = [];
    const termine = t.sortiert(daten.termine).filter((x) => x.datum >= tage[0] && x.datum <= tage[6]);
    anzahl += termine.length;
    for (const d of tage) {
      zeilen.push({ zellen: [tagLang(d)], gruppe: true });
      const amTag = termine.filter((x) => x.datum === d);
      if (amTag.length) zeilen.push(...amTag.map((x) => ({ zellen: terminZeile(daten, fest(x), true).zellen.slice(0, 4) })));
      else zeilen.push({ zellen: ["", "nichts geplant", "", ""] });
    }
    bloecke.push({ art: "abstand" });
    if (von !== bis) bloecke.push({ art: "zwischen", text: `KW ${kalenderwoche(m)} – ${wochenTitel(m)}` });
    bloecke.push({ art: "tabelle", spalten: SPALTEN, zeilen });
  }
  const kw = (m) => `${t.tagPlus(m, 3).slice(0, 4)}-KW${String(kalenderwoche(m)).padStart(2, "0")}`;
  return {
    dok: { titel: "Wochenplan", kopfzeile: `${titel} · Wochenplan · Stand ${datumDeutsch(stand)}`, quer: true, bloecke },
    name: `Wochenplan ${kw(von)}${von === bis ? "" : ` bis ${kw(bis)}`} ${projekt}`,
    anzahl,
  };
}

/** Überblick: Phasen, Vorstellungen, Dafür und Dagegen – je Variante. -> {dok, name} */
export function ueberblick(plan, leute, { varianten, projekt, stand }) {
  const vs = plan.varianten(), mehrere = vs.length > 1;
  const bloecke = [
    { art: "ueberschrift", text: "Zeitplan – Überblick" },
    { art: "text", text: projekt },
    { art: "klein", text: `Stand: ${datumDeutsch(stand)}. ${ENTWURF}` },
  ];
  for (const v of varianten) {
    const i = vs.findIndex((x) => x.id === v), variante = vs[i];
    const phasen = plan.phasen(v), z = kennzahlen(plan, leute, v), tage = plan.vorstellungstage(v);
    // Wie in der Grobplanung: Jeder Termin zählt bei genau einer Phase.
    const zahl = new Map();
    for (const x of plan.termine(v)) {
      const id = phaseVon(phasen, x.typ, x.datum)?.id;
      if (id) zahl.set(id, (zahl.get(id) ?? 0) + 1);
    }
    bloecke.push({ art: "abstand" });
    if (mehrere) bloecke.push({ art: "zwischen", text: variante.text ? `Variante ${variantenName(variante, i)}` : variantenName(variante, i) });
    if (phasen.length)
      bloecke.push({
        art: "tabelle",
        spalten: [
          { titel: "Phase", breite: 34 },
          { titel: "Art", breite: 16 },
          { titel: "Zeitraum", breite: 30 },
          { titel: "Dauer", breite: 14 },
          { titel: "Termine", breite: 10, rechts: true },
        ],
        zeilen: phasen.map((p) => ({ zellen: [p.text || phasenArt(p.typ).name, phasenArt(p.typ).name, spanne(p, true), dauerText(p.von, p.bis), String(zahl.get(p.id) ?? 0)] })),
      });
    else bloecke.push({ art: "text", text: "Noch keine Phasen." });
    const zeilen = [
      tage.length ? `Vorstellungen: ${tage.map((d) => t.tagText(d.datum) + (d.anzahl > 1 ? ` (${d.anzahl}×)` : "")).join(", ")}` : "Noch keine Vorstellung.",
      `Probentage: ${z.probentage} · Termine insgesamt: ${z.termine}`,
    ];
    for (const text of zeilen) bloecke.push({ art: "text", text });
    if (variante?.dafuer) bloecke.push({ art: "text", text: `Dafür: ${variante.dafuer}` });
    if (variante?.dagegen) bloecke.push({ art: "text", text: `Dagegen: ${variante.dagegen}` });
  }
  const welche = varianten.length === 1 ? name(projekt, plan, varianten[0]) : projekt;
  return {
    dok: { titel: "Zeitplan – Überblick", kopfzeile: `${welche} · Überblick · Stand ${datumDeutsch(stand)}`, quer: false, bloecke },
    name: `Zeitplan ${welche}`,
  };
}
