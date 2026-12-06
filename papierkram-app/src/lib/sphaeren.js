// ============================================================
// Sphären (Bereiche) eines gemeinnützigen Vereins (P10a).
//
// WARUM: Ein gemeinnütziger Verein muss trennen, woher Geld kommt und
// wofür es ausgegeben wird – Steuern fallen nur im steuerpflichtigen
// wirtschaftlichen Geschäftsbetrieb an, und auch dort erst, wenn dessen
// Einnahmen über der Grenze aus § 64 Abs. 3 AO liegen (2026: 50.000 €).
// Ein kleiner Verein ist von der Trennung nicht befreit: § 64 Abs. 3
// Satz 2 AO spart nur die Prüfung der Zweckbetriebe, solange die Grenze
// insgesamt nicht überschritten ist (Gesetzestext gelesen 06.12.2026).
//
// Papierkram fragt darum bei JEDER Einnahme und Ausgabe eines
// gemeinnützigen Vereins nach dem Bereich (Nutzer-Entscheidung 06.12.2026)
// und schlägt ihn nach der Kategorie vor – nur dort, wo die Kategorie das
// allein entscheidet. Sonst: „bitte wählen“.
//
// Die IDs werden in Buchungen gespeichert und sind darum FEST.
// ============================================================

import { VEREIN } from "./werte.js";

export const SPHAEREN = {
  ideell: {
    titel: "Ideeller Bereich",
    hilfe: "Mitgliedsbeiträge, Spenden, Förderungen ohne Gegenleistung – und was der Verein unmittelbar für seinen Zweck ausgibt, z. B. Verwaltung.",
  },
  vermoegen: {
    titel: "Vermögensverwaltung",
    hilfe: "Zinsen, Vermietung von Räumen oder Geräten auf längere Zeit, Überlassung von Rechten.",
  },
  zweck: {
    titel: "Zweckbetrieb",
    hilfe: "Kulturveranstaltungen wie Konzerte, Theater, Ausstellungen (§ 68 Nr. 7 AO): Eintritt und die Kosten dafür – wenn Kultur in der Satzung steht. Speisen und Getränke gehören nie dazu.",
  },
  wgb: {
    titel: "Wirtschaftlicher Geschäftsbetrieb",
    hilfe: "Verkauf von Speisen und Getränken, Werbung und Sponsoring mit Gegenleistung, Merch. Nur hier können Steuern anfallen – zählt für die Grenze aus § 64 AO.",
  },
};

/** Vorschlag je Kategorie – nur, wo die Kategorie den Bereich allein entscheidet. */
const VORSCHLAG = {
  mitgliedsbeitrag: "ideell",
  spende: "ideell",
  zuschuss: "ideell",
  preis: "ideell",
  zinsen: "vermoegen",
  eintritt: "zweck",
  getraenke: "wgb",
  sponsoring: "wgb",
};

/** Ein Hinweis zum Vorschlag, wo er auf einer Annahme beruht. */
const VORSCHLAG_HINWEIS = {
  eintritt: "Zweckbetrieb nur, wenn die Förderung von Kunst und Kultur in der Satzung steht – sonst wirtschaftlicher Geschäftsbetrieb.",
  sponsoring: "Nennt der Verein die Firma nur (z. B. Logo ohne Werbung), kann es auch Vermögensverwaltung oder ideeller Bereich sein – im Zweifel Steuerberatung fragen.",
  zuschuss: "Bekommt der Verein die Förderung für eine bestimmte Gegenleistung, kann sie zum Zweckbetrieb gehören.",
};

/** Fragt Papierkram bei dieser Buchhaltung nach dem Bereich? */
export const mitSphaeren = (bh) => bh?.rechtsform === "verein" && Boolean(bh?.gemeinnuetzig);

/** Vorgeschlagener Bereich für eine Kategorie ("" = bitte selbst wählen). */
export const sphaereVorschlag = (kategorieId) => VORSCHLAG[kategorieId] ?? "";
export const vorschlagHinweis = (kategorieId) => VORSCHLAG_HINWEIS[kategorieId] ?? "";
export const sphaereTitel = (id) => SPHAEREN[id]?.titel ?? "ohne Bereich";

/**
 * Einnahmen und Ausgaben je Bereich in einem Jahr (Tag der Zahlung, wie
 * gezahlt, also mit Umsatzsteuer). Storno-Paare heben sich auf, weil die
 * Gegenbuchung den Bereich der alten Buchung trägt. Umbuchungen zählen nicht.
 * Abschreibungen aus dem Anlagenverzeichnis sind NICHT enthalten.
 * @returns {{ je: Record<string,{ein:number, aus:number, anzahl:number}>, ohne: {ein:number, aus:number, anzahl:number},
 *   wgb_einnahmen_cent:number, einnahmen_cent:number, grenzen: object|null }}
 */
export function sphaerenJahr(bh, jahr) {
  const leer = () => ({ ein: 0, aus: 0, anzahl: 0 });
  const je = Object.fromEntries(Object.keys(SPHAEREN).map((s) => [s, leer()]));
  const ohne = leer();
  let wgb = 0, alle = 0;
  // aufgehobene Buchungen und ihre Gegenbuchungen zählen nicht als Anzahl (die Beträge heben sich auf)
  const storniert = new Set((bh.journal ?? []).filter((b) => b.storno_von).map((b) => b.storno_von));
  for (const b of bh.journal ?? []) {
    if (b.richtung !== "einnahme" && b.richtung !== "ausgabe") continue;
    if (!String(b.zahlungsdatum ?? "").startsWith(`${jahr}-`)) continue;
    const ziel = je[b.sphaere] ?? ohne;
    if (b.richtung === "einnahme") ziel.ein += b.betrag_cent; else ziel.aus += b.betrag_cent;
    if (!b.storno_von && !storniert.has(b.lfdnr)) ziel.anzahl++;
    if (b.richtung === "einnahme") {
      alle += b.betrag_cent;
      if (b.sphaere === "wgb" && !GRENZE_OHNE.has(b.kategorie)) wgb += b.betrag_cent;
    }
  }
  return { je, ohne, wgb_einnahmen_cent: wgb, einnahmen_cent: alle, grenzen: vereinGrenzen(jahr) };
}

/**
 * Was für die Grenze aus § 64 Abs. 3 AO nicht als Einnahme zählt. Laut
 * AEAO zu § 64 Abs. 3 Nr. 19/20 (AO-Handbuch 2025, gelesen 06.12.2026)
 * zählen nur „leistungsbezogene Einnahmen einschließlich Umsatzsteuer“,
 * zugeflossen im Kalenderjahr (§ 11 EStG), auch Anzahlungen. NICHT dazu
 * gehören u. a. der Verkauf von Anlagevermögen, Betriebskosten- und
 * Investitionszuschüsse und erstattete Betriebsausgaben wie Umsatzsteuer.
 *
 * Für die 100.000-€-Grenze (§ 55 Abs. 1 Nr. 5 Satz 4 AO) zählen dagegen
 * ALLE Einnahmen aller Bereiche, brutto, nach Zufluss (AEAO zu § 55 Abs. 1
 * Nr. 5, gelesen 06.12.2026) – darum hat einnahmen_cent keine Ausnahmen.
 */
const GRENZE_OHNE = new Set(["anlage_verkauf", "ust_erstattung", "zuschuss"]);

/** Grenzen für ein Jahr – oder null, wenn sie für dieses Jahr nicht geprüft sind. */
export function vereinGrenzen(jahr) {
  if (jahr < VEREIN.ab || jahr > VEREIN.geprueft_bis) return null;
  return { wgb_cent: VEREIN.wgb_grenze_cent, mittel_cent: VEREIN.mittelverwendung_cent };
}
