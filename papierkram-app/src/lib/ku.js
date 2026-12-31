// ============================================================
// Kleinunternehmer-Wächter (P7c) – reine Funktionen.
//
// Kleinunternehmer:innen (§ 19 UStG) schreiben keine Umsatzsteuer auf
// Rechnungen. Das geht nur, solange der Umsatz
//  - im Vorjahr höchstens 25.000 € war und
//  - im laufenden Jahr 100.000 € nicht überschreitet.
// Im Jahr, in dem die Tätigkeit beginnt, gilt 25.000 € fürs laufende Jahr.
// Schon die Einnahme, MIT der die laufende Grenze überschritten wird, ist
// umsatzsteuerpflichtig (BMF 18.03.2025, Abschn. 19.1 UStAE). Eine
// Hochrechnung bei Teiljahren gibt es seit 2025 nicht (§ 19 UStG).
//
// Was zählt zum Umsatz („Gesamtumsatz“, § 19 Abs. 2)? Die bezahlten
// Einnahmen für eigene Leistungen – nach Zahlungsdatum. NICHT: Förderungen,
// Zuschüsse, Preise/Stipendien, Spenden, Mitgliedsbeiträge, Erstattungen
// vom Finanzamt, steuerfreie Leistungen nach § 4 Nr. 11–29 (z. B. Theater
// mit Bescheinigung, § 4 Nr. 20). Entscheidung des Nutzers 24.11.2026:
// Papierkram erkennt das an der KATEGORIE, ohne Extra-Frage beim Buchen.
//
// Papierkram warnt und erklärt nur – umstellen tut man selbst in den
// Einstellungen (Entscheidung 24.11.2026).
//
// Getestet in tests/ku-test.mjs.
// ============================================================

import { KLEINUNTERNEHMER } from "./werte.js";

/** Kategorien, deren Einnahmen NICHT zum Umsatz zählen. */
// „anlage_verkauf“: Verkäufe von Geräten aus dem Geschäft (Anlagevermögen) bleiben
// beim Gesamtumsatz außer Ansatz (§ 19 Abs. 2 Satz 2 UStG) – sie sind zwar ein
// Umsatz, zählen aber nicht zur Grenze.
export const KEIN_UMSATZ = new Set(["zuschuss", "preis", "spende", "mitgliedsbeitrag", "ust_erstattung", "anlage_verkauf", "zinsen"]); // zinsen: Guthabenzinsen sind keine Leistung des Vereins (P10a)

/** Zählt diese Buchung zum Umsatz für die Kleinunternehmer-Grenze? */
export function zaehltZumUmsatz(b) {
  if (b.richtung !== "einnahme") return false;
  if (KEIN_UMSATZ.has(b.kategorie)) return false;
  return b.ust_schluessel !== "nicht_steuerbar" && b.ust_schluessel !== "frei";
}

/** Umsatz eines Jahres aus den Buchungen (Cent, Stornos heben sich auf). */
export function umsatzJahr(bh, jahr) {
  const j = String(jahr);
  let summe = 0;
  for (const b of bh.journal ?? []) if (zaehltZumUmsatz(b) && b.zahlungsdatum?.startsWith(j)) summe += b.betrag_cent;
  return summe;
}

/**
 * Umsatz des Vorjahres – eingetragen oder aus den Buchungen.
 * @returns {{ cent: number|null, quelle: "eingetragen"|"buchungen"|"gruendung"|null }}
 *  - gruendung: Tätigkeit hat erst im laufenden Jahr begonnen -> kein Vorjahr
 *  - null: unbekannt (bitte in den Einstellungen eintragen)
 */
export function vorjahr(bh, jahr) {
  const j = Number(jahr);
  const u = bh.ust ?? {};
  if (u.gruendungsjahr && Number(u.gruendungsjahr) >= j) return { cent: 0, quelle: "gruendung" };
  if (Number(u.vorjahr_jahr) === j - 1 && Number.isFinite(u.vorjahr_cent)) return { cent: u.vorjahr_cent, quelle: "eingetragen" };
  // Aus den Buchungen nur, wenn das Vorjahr von Anfang an hier gebucht ist
  // (sonst fehlte ein Teil). Erkennbar: gegründet im Vorjahr oder erste
  // Buchung im Januar des Vorjahres.
  const daten = (bh.journal ?? []).map((b) => b.zahlungsdatum).filter(Boolean).sort();
  const erste = daten[0];
  const vollstaendig = Number(u.gruendungsjahr) === j - 1 || (erste && erste <= `${j - 1}-01-31`);
  if (vollstaendig) return { cent: umsatzJahr(bh, j - 1), quelle: "buchungen" };
  return { cent: null, quelle: null };
}

/**
 * Stand der Kleinunternehmer-Grenzen für ein Jahr.
 * @returns {{
 *   jahr, umsatz_cent, grenze_cent, gruendungsjahr: boolean,
 *   vorjahr: {cent, quelle}, naechstes_jahr_cent,
 *   stufe: "ok"|"nahe"|"ueberschritten"|"vorjahr_zu_hoch",
 *   naechstes_jahr: "ok"|"nahe"|"ueber",
 *   ueber: {lfdnr, datum}|null
 * }}
 *  - grenze_cent: 100.000 € (im Gründungsjahr 25.000 €) für das laufende Jahr
 *  - naechstes_jahr: Umsatz dieses Jahres gegen 25.000 € (entscheidet das Folgejahr)
 *  - ueber: die Buchung, mit der die Grenze überschritten wurde
 */
export function waechter(bh, jahr) {
  const j = Number(jahr);
  const K = KLEINUNTERNEHMER;
  const vj = vorjahr(bh, j);
  const gruendungsjahr = vj.quelle === "gruendung";
  const grenze_cent = gruendungsjahr ? K.gruendungsjahr_cent : K.laufend_cent;

  // Einnahmen in Zahlungs-Reihenfolge aufsummieren, um die Buchung zu finden,
  // mit der die Grenze überschritten wurde.
  const liste = (bh.journal ?? []).filter((b) => zaehltZumUmsatz(b) && b.zahlungsdatum?.startsWith(String(j)))
    .sort((a, b) => (a.zahlungsdatum < b.zahlungsdatum ? -1 : a.zahlungsdatum > b.zahlungsdatum ? 1 : a.lfdnr - b.lfdnr));
  let summe = 0;
  let ueber = null;
  for (const b of liste) {
    summe += b.betrag_cent;
    if (!ueber && summe > grenze_cent) ueber = { lfdnr: b.lfdnr, datum: b.zahlungsdatum };
    if (summe <= grenze_cent) ueber = null; // durch Storno wieder darunter
  }
  const umsatz_cent = summe;

  let stufe = "ok";
  if (vj.cent !== null && vj.cent > K.vorjahr_cent) stufe = "vorjahr_zu_hoch";
  else if (umsatz_cent > grenze_cent) stufe = "ueberschritten";
  else if (umsatz_cent >= grenze_cent * 0.9) stufe = "nahe";

  const naechstes_jahr = umsatz_cent > K.vorjahr_cent ? "ueber" : umsatz_cent >= K.vorjahr_cent * 0.8 ? "nahe" : "ok";
  return { jahr: j, umsatz_cent, grenze_cent, gruendungsjahr, vorjahr: vj, stufe, naechstes_jahr, ueber: stufe === "ueberschritten" ? ueber : null };
}

/**
 * Prüft eine neue Einnahme VOR dem Buchen: Würde sie eine Grenze überschreiten?
 * @returns {null | {art: "grenze"|"naechstes_jahr", text: string}}
 */
export function einnahmePruefen(bh, entwurf) {
  if (bh.ust?.art === "regel" || !zaehltZumUmsatz(entwurf) || !(entwurf.betrag_cent > 0) || !entwurf.zahlungsdatum) return null;
  const j = Number(entwurf.zahlungsdatum.slice(0, 4));
  const w = waechter(bh, j);
  const nachher = w.umsatz_cent + entwurf.betrag_cent;
  const euro = (c) => (c / 100).toLocaleString("de-DE", { maximumFractionDigits: 0 }) + " €";
  if (w.stufe !== "vorjahr_zu_hoch" && w.umsatz_cent <= w.grenze_cent && nachher > w.grenze_cent) {
    return {
      art: "grenze",
      text: `Mit dieser Einnahme liegt dein Umsatz ${j} über ${euro(w.grenze_cent)}. Dann bist du ab genau dieser Einnahme keine Kleinunternehmer:in mehr – schon in ihr steckt Umsatzsteuer.`,
    };
  }
  if (!w.gruendungsjahr && w.umsatz_cent <= KLEINUNTERNEHMER.vorjahr_cent && nachher > KLEINUNTERNEHMER.vorjahr_cent) {
    return {
      art: "naechstes_jahr",
      text: `Mit dieser Einnahme liegt dein Umsatz ${j} über ${euro(KLEINUNTERNEHMER.vorjahr_cent)}. Für ${j} ändert das nichts – aber ab dem 1. Januar ${j + 1} musst du Umsatzsteuer berechnen.`,
    };
  }
  return null;
}

/** Gibt es Buchungen mit Auslands-Leistungen (§ 13b)? Dann braucht es eine Voranmeldung. */
export function hat13b(bh) {
  return (bh.journal ?? []).some((b) => b.ust_schluessel === "13b" || b.ust_schluessel === "13b_eu");
}
