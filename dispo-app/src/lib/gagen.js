// Gagen von Gastspielen (Etappe D2e-2).
//
// Die Gage ist das Geld für ein ganzes Gastspiel – anders als ein Honorar
// (eine Person in einer Produktion). Sie gilt in BEIDE Richtungen:
//   - Wir gastieren woanders  -> der Gastgeber zahlt uns: Einnahme.
//   - Eine Gruppe kommt zu uns (Gastgeber-/Festival-Modus, D6)
//                              -> wir zahlen ihr: Ausgabe.
// Die Richtung steht am Gastspiel (gastspiel.richtung), NICHT an der Gage.
// So kann es nie eine „Einnahme“ bei einem Gastspiel geben, zu dem eine
// fremde Gruppe kommt.
//
// Datenstufe 1 – nur dieser Rechner (Konzept: „Gagen, auch von
// Gastcompagnien“). Darum eine EIGENE Liste daten.gagen und nichts davon am
// Gastspiel-Objekt: Gastspiele gehen ab D3 team-verschlüsselt an den Server.
// Eine Gage je Gastspiel.
import { mehrzeilig, datumGueltig } from "./bestand.js";
import { centLesen, euro, eingabeText } from "../../../papierkram-app/src/lib/geld.js";
import { VERTRAG, vertragText } from "./honorare.js";

export { euro, vertragText, VERTRAG as VERTRAG_STATUS };

export const REISEKOSTEN = [
  { wert: "inklusive", text: "in der Gage enthalten" },
  { wert: "pauschal", text: "zusätzlich, als Pauschale" },
  { wert: "beleg", text: "zusätzlich, nach Beleg" },
  { wert: "keine", text: "gibt es nicht" },
];
export const reisekostenText = (r) => {
  const art = REISEKOSTEN.find((x) => x.wert === r?.art) ?? REISEKOSTEN[0];
  return r?.art === "pauschal" ? `${euro(r.betrag_cent ?? 0)} Reisekosten-Pauschale` : `Reisekosten ${art.text}`;
};

export function leerGage(id, gastspielId) {
  return { id, gastspiel_id: gastspielId, betrag_cent: 0, reisekosten: { art: "inklusive", betrag_cent: 0 }, vertrag: { status: "keiner", am: "" }, notiz: "", geaendert_am: "" };
}

/** Einnahme oder Ausgabe – folgt dem Gastspiel. */
export function richtung(daten, gage) {
  const g = (daten.gastspiele ?? []).find((x) => x.id === gage.gastspiel_id);
  return g?.richtung === "zu_uns" ? "ausgabe" : "einnahme";
}
export const richtungText = (r) => (r === "ausgabe" ? "wir zahlen" : "wir bekommen");

/** Gage + Reisekosten-Pauschale in Cent (nach Beleg ist noch offen und zählt nicht). */
export const gesamt = (g) => (g.betrag_cent ?? 0) + (g.reisekosten?.art === "pauschal" ? (g.reisekosten.betrag_cent ?? 0) : 0);

export const gageFuer = (daten, gastspielId) => (daten.gagen ?? []).find((x) => x.gastspiel_id === gastspielId) ?? null;

/** Formular (Beträge als Text: betrag, reise) -> {fehler, wert}. */
export function gagePruefen(f, daten, jetzt = "") {
  const fehler = {};
  if (!(daten.gastspiele ?? []).some((x) => x.id === f.gastspiel_id)) throw new Error("Das Gastspiel zu dieser Gage gibt es nicht (mehr).");
  if ((daten.gagen ?? []).some((x) => x.id !== f.id && x.gastspiel_id === f.gastspiel_id)) throw new Error("Für dieses Gastspiel gibt es schon eine Gage.");
  const betrag = typeof f.betrag === "string" ? centLesen(f.betrag) : Number.isInteger(f.betrag_cent) ? f.betrag_cent : null;
  if (betrag === null) fehler.betrag = "Bitte einen Betrag wie 4.500 oder 4.500,00 eintragen.";
  const art = REISEKOSTEN.some((x) => x.wert === f.reisekosten?.art) ? f.reisekosten.art : "inklusive";
  let reise = 0;
  if (art === "pauschal") {
    const r = typeof f.reise === "string" ? centLesen(f.reise) : Number.isInteger(f.reisekosten?.betrag_cent) ? f.reisekosten.betrag_cent : null;
    if (r === null) fehler.reise = "Bitte die Pauschale als Betrag eintragen.";
    else reise = r;
  }
  const status = VERTRAG.some((x) => x.wert === f.vertrag?.status) ? f.vertrag.status : "keiner";
  const am = status === "keiner" ? "" : String(f.vertrag?.am ?? "");
  if (am && !datumGueltig(am)) fehler["vertrag-am"] = "Bitte ein gültiges Datum wählen – oder leer lassen.";
  return {
    fehler,
    wert: {
      id: f.id,
      gastspiel_id: f.gastspiel_id,
      betrag_cent: betrag ?? 0,
      reisekosten: { art, betrag_cent: reise },
      vertrag: { status, am: datumGueltig(am) ? am : "" },
      notiz: mehrzeilig(f.notiz, 1000),
      geaendert_am: jetzt,
    },
  };
}

/** Gespeicherte Gage -> Formular (Beträge als Text). */
export function zumFormular(g) {
  const x = JSON.parse(JSON.stringify(g));
  return { ...x, betrag: g.betrag_cent ? eingabeText(g.betrag_cent) : "", reise: g.reisekosten?.betrag_cent ? eingabeText(g.reisekosten.betrag_cent) : "" };
}

export function gageSetzen(daten, g) {
  if (!g?.id) throw new Error("Gage ohne Kennung.");
  const alt = daten.gagen ?? [];
  const gagen = alt.some((x) => x.id === g.id) ? alt.map((x) => (x.id === g.id ? g : x)) : [...alt, g];
  return { ...daten, gagen };
}

export const gageLoeschen = (daten, id) => ({ ...daten, gagen: (daten.gagen ?? []).filter((x) => x.id !== id) });

/** "4.500,00 € · Reisekosten in der Gage enthalten · Vertrag unterschrieben am …" */
export function gageKurz(g) {
  const v = g.vertrag?.status === "verschickt" || g.vertrag?.status === "unterschrieben" ? `Vertrag ${vertragText(g.vertrag)}` : vertragText(g.vertrag);
  return [euro(g.betrag_cent), reisekostenText(g.reisekosten), v].join(" · ");
}
