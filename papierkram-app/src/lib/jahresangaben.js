// ============================================================
// Jahresangaben für die EÜR (P8c): Dinge, die keine Zahlung sind und darum
// nicht gebucht werden – Homeoffice-Tage, Arbeitszimmer, Kilometer mit dem
// privaten Auto, Reisetage, der Weg zum Atelier – und die Frage, ob das
// Bankkonto ein reines Geschäftskonto ist (für Entnahmen/Einlagen).
//
// Gespeichert in bh.jahresangaben[Jahr]. Jede Änderung kommt ins
// Änderungsprotokoll (wie bei den Einstellungen). Das Journal bleibt
// unberührt: Jahresangaben sind Angaben zur Erklärung, keine Buchungen.
//
// Regeln und Beträge: Anleitung zur Anlage EÜR 2026 (Zeilen 65–74,
// 107–108); die Sätze stehen in werte.js (ANLAGE_EUER[Jahr].pauschalen).
// Nur für Einzelpersonen: Bei einer GbR macht jede:r Beteiligte das in der
// eigenen Anlage SE, ein Verein hat so etwas nicht.
// Getestet in tests/jahresangaben-test.mjs (mit Handrechnung).
// ============================================================

import { normalisieren } from "./buchhaltung.js";
import { euro } from "./geld.js";

/** Leere Angaben eines Jahres. geschaeftskonto: null = noch nicht beantwortet. */
export const LEER = Object.freeze({
  arbeitszimmer_monate: 0,
  homeoffice_tage: 0,
  km_privatauto: 0,
  verpflegung_tage_14: 0,
  verpflegung_tage_28: 0,
  atelier_km: 0,
  atelier_tage: 0,
  atelier_eigenes_auto: false,
  atelier_tickets_cent: 0,
  geschaeftskonto: null,
});

/** Lesbare Namen (Änderungsprotokoll, Archiv). */
export const JAHRESANGABEN_NAMEN = {
  arbeitszimmer_monate: "Arbeitszimmer: Monate als Mittelpunkt",
  homeoffice_tage: "Homeoffice-Tage",
  km_privatauto: "Kilometer privates Auto",
  verpflegung_tage_14: "Reisetage über 8 Stunden",
  verpflegung_tage_28: "Reisetage 24 Stunden",
  atelier_km: "Weg zum Atelier: Kilometer",
  atelier_tage: "Weg zum Atelier: Tage",
  atelier_eigenes_auto: "Weg zum Atelier: eigenes Auto",
  atelier_tickets_cent: "Weg zum Atelier: gebuchte Tickets",
  geschaeftskonto: "Reines Geschäftskonto",
};

/** Feldname im Änderungsprotokoll lesbar, z. B. „Homeoffice-Tage (2026)“; null, wenn kein Jahresangaben-Feld. */
export function protokollFeldName(p) {
  if (!String(p?.feld ?? "").startsWith("jahresangaben.")) return null;
  const k = p.feld.slice("jahresangaben.".length);
  return `${JAHRESANGABEN_NAMEN[k] ?? k}${p.jahr ? ` (${p.jahr})` : ""}`;
}

/** Wert einer Jahresangabe lesbar (Änderungsprotokoll). */
export function jahresangabeLesbar(feld, wert) {
  if (wert === null || wert === undefined) return "nicht beantwortet";
  if (wert === true) return "ja";
  if (wert === false) return "nein";
  if (String(feld).endsWith("_cent")) return euro(wert);
  return String(wert);
}

/** Gibt es Jahresangaben für diese Rechtsform? */
export const mitJahresangaben = (bh) => (bh.rechtsform ?? "person") === "person";

/** Die Angaben eines Jahres (fehlende Felder leer). */
export function jahresangabenFuer(bh, jahr) {
  return { ...LEER, ...(bh.jahresangaben?.[String(jahr)] ?? {}) };
}

const ganzeZahl = (x) => Number.isInteger(x) && x >= 0;

/**
 * Eingabe -> ganze Zahl ab 0. Leer = 0. Punkte nur als Tausendertrennung
 * („1.234“); „12.5“ oder „12,5“ -> null (Fehler), nie still eine andere Zahl.
 */
export function ganzeZahlLesen(text) {
  const s = String(text ?? "").trim();
  if (s === "") return 0;
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return null;
}

/** Prüft Angaben. Gibt {feld: Text} zurück (leer = alles gut). */
export function jahresangabenPruefen(a) {
  const f = {};
  const zahl = (feld, max, text) => {
    if (!ganzeZahl(a[feld])) f[feld] = "Bitte eine ganze Zahl ab 0.";
    else if (a[feld] > max) f[feld] = text;
  };
  zahl("arbeitszimmer_monate", 12, "Höchstens 12 Monate.");
  zahl("homeoffice_tage", 366, "Ein Jahr hat höchstens 366 Tage.");
  zahl("km_privatauto", 1_000_000, "Das sind sehr viele Kilometer – bitte prüfen.");
  zahl("verpflegung_tage_14", 366, "Ein Jahr hat höchstens 366 Tage.");
  zahl("verpflegung_tage_28", 366, "Ein Jahr hat höchstens 366 Tage.");
  zahl("atelier_km", 1_000, "Mehr als 1.000 km einfache Strecke? Bitte prüfen.");
  zahl("atelier_tage", 366, "Ein Jahr hat höchstens 366 Tage.");
  zahl("atelier_tickets_cent", 100_000_00, "Das ist sehr viel – bitte prüfen.");
  if (!f.verpflegung_tage_14 && !f.verpflegung_tage_28 && a.verpflegung_tage_14 + a.verpflegung_tage_28 > 366)
    f.verpflegung_tage_28 = "Zusammen höchstens 366 Reisetage.";
  // Tagespauschale nicht, „soweit“ die Arbeitszimmer-Pauschale abgezogen wird
  // (Anleitung zu Zeile 67): Homeoffice-Tage nur in den übrigen Monaten.
  if (!f.arbeitszimmer_monate && !f.homeoffice_tage && a.arbeitszimmer_monate > 0) {
    const rest = 12 - a.arbeitszimmer_monate;
    if (rest === 0 && a.homeoffice_tage > 0)
      f.homeoffice_tage = "Mit Arbeitszimmer-Pauschale fürs ganze Jahr gibt es keine Tagespauschale (Anleitung zu Zeile 67).";
    else if (a.homeoffice_tage > rest * 31)
      f.homeoffice_tage = `Homeoffice-Tage zählen nur in den ${rest} Monaten ohne Arbeitszimmer-Pauschale – das sind höchstens ${rest * 31} Tage.`;
  }
  if (typeof a.atelier_eigenes_auto !== "boolean") f.atelier_eigenes_auto = "Bitte Ja oder Nein.";
  if (![null, true, false].includes(a.geschaeftskonto)) f.geschaeftskonto = "Bitte Ja oder Nein.";
  return f;
}

/**
 * Angaben eines Jahres speichern. Wirft bei ungültigen Angaben (mit
 * `fehler`). Schreibt je geändertem Feld einen Protokolleintrag.
 * @returns {{ bh, geaendert: string[] }}
 */
export function jahresangabenSetzen(bh, jahr, angaben, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const j = String(jahr);
  const alt = jahresangabenFuer(neu, j);
  const a = { ...LEER };
  for (const k of Object.keys(LEER)) a[k] = angaben[k] === undefined ? alt[k] : angaben[k];
  const f = jahresangabenPruefen(a);
  if (Object.keys(f).length) {
    const fehler = new Error("Bitte die markierten Angaben prüfen.");
    fehler.fehler = f;
    throw fehler;
  }
  const geaendert = Object.keys(LEER).filter((k) => a[k] !== alt[k]);
  for (const k of geaendert) {
    neu.protokoll.push({ wann: jetzt, was: "geaendert", feld: `jahresangaben.${k}`, jahr: Number(j), alt: alt[k], neu: a[k], app_version: appVersion });
  }
  neu.jahresangaben = { ...neu.jahresangaben, [j]: a };
  return { bh: neu, geaendert };
}

/**
 * Die Pauschalen aus den Angaben (alles in Cent, positiv).
 * `p`: Sätze aus werte.js (ANLAGE_EUER[Jahr].pauschalen).
 *  - Arbeitszimmer (Zeile 66): 1.260 € im Jahr, je Monat ohne Mittelpunkt 105 € weniger.
 *  - Homeoffice (Zeile 67): 6 € je Tag, höchstens 1.260 €.
 *  - Privates Auto (Zeile 72): 0,30 € je km.
 *  - Verpflegung (Zeile 65): 14 € bzw. 28 € je Reisetag (Inland).
 *  - Weg zum Atelier (Zeile 74): Tage × km × 0,38 €, ohne eigenes Auto höchstens
 *    4.500 €. Sind Tickets dafür schon als „Fahrten“ gebucht (in Zeile 71),
 *    werden sie in Zeile 73 wieder abgezogen. Sind die Tickets teurer als die
 *    Pauschale, gelten sie statt der Pauschale: Zeilen 73 und 74 bleiben leer.
 *    Tickets: der Betrag, wie er in Zeile 71 steht – also ohne Umsatzsteuer,
 *    wer Umsatzsteuer ausweist; sonst was man bezahlt hat.
 */
export function pauschalen(a, p) {
  const verpflegung = a.verpflegung_tage_14 * p.verpflegung_8h_cent + a.verpflegung_tage_28 * p.verpflegung_24h_cent;
  const arbeitszimmer = Math.min(a.arbeitszimmer_monate * p.arbeitszimmer_monat_cent, p.arbeitszimmer_jahr_cent);
  const homeoffice = Math.min(a.homeoffice_tage * p.homeoffice_tag_cent, p.homeoffice_max_cent);
  const km_privat = a.km_privatauto * p.km_privat_cent;
  let entfernung = a.atelier_tage * a.atelier_km * p.entfernung_km_cent;
  const gedeckelt = !a.atelier_eigenes_auto && entfernung > p.entfernung_max_cent;
  if (gedeckelt) entfernung = p.entfernung_max_cent;
  const tickets = a.atelier_tickets_cent;
  const oepnv_hoeher = entfernung > 0 && tickets > entfernung;
  const atelier_tatsaechlich = entfernung > 0 && !oepnv_hoeher ? tickets : 0;
  const atelier_pauschale = oepnv_hoeher ? 0 : entfernung;
  // Tickets ohne Kilometer/Tage: keine Pauschale -> die gebuchten Tickets bleiben einfach in Zeile 71.
  const tickets_ohne_weg = tickets > 0 && entfernung === 0;
  const summe = verpflegung + arbeitszimmer + homeoffice + km_privat + atelier_pauschale - atelier_tatsaechlich;
  return { verpflegung, arbeitszimmer, homeoffice, km_privat, atelier_tatsaechlich, atelier_pauschale, gedeckelt, oepnv_hoeher, tickets_ohne_weg, summe };
}

/**
 * Entnahmen und Einlagen (Zeilen 107/108, Anleitung dazu): Geld, das vom
 * Geschäft ins Private geht (Entnahme) oder umgekehrt (Einlage).
 * „Privat“ ist das Konto Privat – und jedes Bankkonto, wenn es KEIN reines
 * Geschäftskonto ist (dann sind laut Anleitung alle Einnahmen auch Entnahmen
 * und alle Ausgaben auch Einlagen). Kasse zählt immer zum Geschäft.
 *  - Einnahme auf ein privates Konto -> Entnahme
 *  - Ausgabe von einem privaten Konto -> Einlage
 *  - Umbuchung Geschäft -> privat -> Entnahme, privat -> Geschäft -> Einlage
 *  - Kilometer mit dem privaten Auto (Zeile 72) -> Einlage („Nutzungseinlage“)
 * Bruttobeträge nach Zahlungsdatum; ein Storno (negativer Betrag) hebt auf.
 * Ist die Frage nach dem Geschäftskonto unbeantwortet: null (keine Zahl).
 * @returns {null | { entnahmen, einlagen, nutzungseinlage }}
 */
export function entnahmenEinlagen(bh, jahr, a, kmPrivatCent) {
  if (a.geschaeftskonto !== true && a.geschaeftskonto !== false) return null;
  const privat = new Set((bh.konten ?? []).filter((k) => k.art === "privat" || (k.art === "bank" && !a.geschaeftskonto)).map((k) => k.id));
  let entnahmen = 0, einlagen = 0;
  for (const b of bh.journal ?? []) {
    if (!String(b.zahlungsdatum ?? "").startsWith(String(jahr) + "-")) continue;
    const von = privat.has(b.konto);
    if (b.richtung === "einnahme") { if (von) entnahmen += b.betrag_cent; }
    else if (b.richtung === "ausgabe") { if (von) einlagen += b.betrag_cent; }
    else if (b.richtung === "umbuchung") {
      const nach = privat.has(b.gegenkonto);
      if (!von && nach) entnahmen += b.betrag_cent;
      else if (von && !nach) einlagen += b.betrag_cent;
    }
  }
  return { entnahmen, einlagen: einlagen + kmPrivatCent, nutzungseinlage: kmPrivatCent };
}
