// ============================================================
// Zahlungen zu Rechnungen (P9b) – reine Funktionen, ohne Fenster testbar.
//
// WIE eine Zahlung mit ihrer Rechnung verbunden ist: Das versiegelte
// Rechnungs-PDF ist der Beleg der Einnahme-Buchung. Die Verbindung steht
// also in bh.zuordnungen (wie bei jedem Beleg, belege.js) – nicht in der
// Buchung (versiegelt, Hash-Kette) und nicht in der Rechnung (unveränderlicher
// Schnappschuss). Ob eine Rechnung bezahlt ist, wird jedes Mal abgeleitet:
//  - Storno einer Zahlung -> die Rechnung ist wieder offen,
//  - Korrektur -> die Belege ziehen zur neuen Buchung mit (belegeMitnehmen),
//    die Zahlung zählt mit dem neuen Betrag,
//  - mehrere Zahlungen (Raten) sind erlaubt; der Rest bleibt offen.
//
// Regeln für eine Zahlung (zahlungPasstNicht): Einnahme, dieselbe
// Umsatzsteuer wie die Rechnung, höchstens der offene Betrag, und eine
// Buchung gehört zu höchstens einer Rechnung.
//
// „Rest erledigt“ (Skonto, Gebühr, Ausfall): eine Markierung in
// bh.rechnung_abschluesse (nur anhängen, mit Protokoll), die Rechnung gilt
// dann als abgeschlossen. Mit Datum (P9b-2): Bei Soll-Versteuerung berichtigt
// ust.js an diesem Tag die Umsatzsteuer (§ 17 UStG) – nur bei Skonto und
// Ausfall. Bei Ist-Versteuerung zählt ohnehin nur, was gezahlt wurde
// (§ 13 Abs. 1 Nr. 1 Buchst. b UStG).
//
// Soll-Versteuerung (P9b-2): Die Steuer einer Rechnung zählt im Zeitraum der
// Leistung, nicht bei der Zahlung – das rechnet ust.js (sollPosten).
//
// Getestet in tests/zahlungen-test.mjs.
// ============================================================

import { normalisieren } from "./buchhaltung.js";
import { buchen, stornoKarte, ustSchluesselFuer, rueckzahlungBuchen as rueckzahlungAnhaengen } from "./journal.js";
import { zuordnen, zuordnungsKarte } from "./belege.js";
import { zeileBuchen } from "./bank.js";
import { plusTage, leistungsEnde, ketten } from "./rechnungen.js";
import { euro, datumDE } from "./geld.js";
import { sphaereVorschlag } from "./sphaeren.js";

export const STATUS = {
  offen: "offen",
  teilweise: "teilweise bezahlt",
  bezahlt: "bezahlt",
  erledigt: "erledigt",
  zu_viel: "zu viel bezahlt",
  storniert: "storniert", // P9c: Rechnung mit Storno-Rechnung
  storno: "Storno-Rechnung",
};

/** Warum der Rest nicht mehr kommt. */
export const REST_GRUENDE = {
  skonto: "Skonto oder Rabatt abgezogen",
  gebuehr: "Bankgebühr abgezogen",
  ausfall: "kommt nicht mehr (Zahlungsausfall)",
  sonstiges: "anderer Grund",
};
/** Kurz für den Stand in der Liste: „erledigt (Skonto)“. */
export const REST_KURZ = { skonto: "Skonto", gebuehr: "Gebühr", ausfall: "Ausfall", sonstiges: "Rest erlassen" };

const tage = (von, bis) => Math.round((Date.parse(bis + "T00:00:00Z") - Date.parse(von + "T00:00:00Z")) / 86400000);

/** Karten einmal berechnen, dann für alle Rechnungen benutzen. */
export function karten(bh) {
  const journal = bh.journal ?? [];
  return { journal, storno: stornoKarte(journal), zuordnung: zuordnungsKarte(bh), ketten: ketten(bh) };
}

/**
 * Gibt es die Umsatzsteuer-Art der Rechnung mit der heutigen Einstellung
 * noch? Nach einem Wechsel Kleinunternehmer:in <-> Regelbesteuerung nicht –
 * dann darf die Zahlung eine andere Art haben (sonst ließe sie sich nie buchen).
 */
export const ustNochMoeglich = (bh, r) => ustSchluesselFuer(bh, "einnahme").includes(r.ust_schluessel);

/** Hinweis, wenn die Umsatzsteuer-Art der Rechnung heute nicht mehr wählbar ist – sonst "". */
export function ustWechselHinweis(bh, r) {
  if (ustNochMoeglich(bh, r)) return "";
  return `Rechnung ${r.nummer} wurde ${r.ust_schluessel === "ku" ? "als Kleinunternehmer:in (ohne Umsatzsteuer)" : "mit Umsatzsteuer"} geschrieben, deine Einstellung ist inzwischen eine andere. Welche Umsatzsteuer die Zahlung bekommt, klär bitte mit deiner Steuerberatung.`;
}

/**
 * Rechnung als Kleinunternehmer:in geschrieben, heute regelbesteuert? Dann
 * fragt das Zahlungs-Formular, ob die Grenze in diesem Jahr überschritten
 * wurde (UStAE 19.7 Abs. 1): nein -> die Zahlung bleibt ohne Umsatzsteuer,
 * ja -> sie wird bei Zahlungseingang versteuert.
 */
export const kuNachWechsel = (bh, r) => r?.ust_schluessel === "ku" && bh.ust?.art === "regel";

/** Gilt die Buchung noch? (kein Storno und nicht storniert) */
const wirksam = (k, b) => b && !b.storno_von && !k.storno[b.lfdnr];

/** Beleg-ID -> fertige Rechnung. */
function rechnungNachBeleg(bh) {
  const m = {};
  for (const r of bh.rechnungen ?? []) if (r.nummer && r.beleg_id) m[r.beleg_id] = r;
  return m;
}

/** Zu welcher Rechnung gehört Buchung Nr. lfdnr (über ihren Beleg)? Rechnung oder null. */
export function rechnungZuBuchung(bh, lfdnr, k = karten(bh)) {
  const ids = k.zuordnung[lfdnr];
  if (!ids?.size) return null;
  const m = rechnungNachBeleg(bh);
  for (const id of ids) if (m[id]) return m[id];
  return null;
}

/** Wirksame Buchungen, die das PDF dieser Rechnung als Beleg haben. */
export function zahlungenZu(bh, r, k = karten(bh)) {
  if (!r?.beleg_id) return [];
  const liste = [];
  for (const [nr, ids] of Object.entries(k.zuordnung)) {
    if (!ids.has(r.beleg_id)) continue;
    const b = k.journal[Number(nr) - 1];
    if (!wirksam(k, b)) continue;
    const hinweis = b.richtung !== "einnahme"
      ? "ist keine Einnahme – zählt nicht als Zahlung"
      : b.ust_schluessel !== r.ust_schluessel && ustNochMoeglich(bh, r) ? "hat eine andere Umsatzsteuer als die Rechnung" : "";
    liste.push({ nr: b.lfdnr, datum: b.zahlungsdatum, cent: b.richtung === "einnahme" ? b.betrag_cent : 0, text: b.text, hinweis });
  }
  return liste.sort((a, b) => a.nr - b.nr);
}

/** Letzte „Rest erledigt“-Markierung einer Rechnung (oder null, wenn wieder offen). */
export function restErledigt(bh, nummer) {
  let stand = null;
  for (const a of bh.rechnung_abschluesse ?? []) if (a.nummer === nummer) stand = a.was === "rest_erledigt" ? a : null;
  return stand;
}

/**
 * Stand einer fertigen Rechnung:
 * {status, brutto, bezahlt, offen, faellig_am, ueberfaellig (Tage, 0 = nicht),
 *  zahlungen, rest (Markierung oder null), hinweise}
 */
export function rechnungStand(bh, r, heute, k = karten(bh)) {
  // P9c: mit Storno zählt die ganze Kette (Rechnung + Storno + Ersatz) – Geld gehört zur Kette
  const kette = k.ketten?.get(r.nummer);
  const glieder = kette?.mit_storno ? kette.glieder : [r];
  const zahlungen = glieder.flatMap((g) => zahlungenZu(bh, g, k)).sort((a, b) => a.nr - b.nr);
  const bezahlt = zahlungen.reduce((s, z) => s + z.cent, 0);
  const ketteBrutto = glieder.reduce((s, g) => s + (g.summen?.brutto ?? 0), 0);
  if (kette?.mit_storno && kette.aktuell?.nummer !== r.nummer) {
    // Storno-Rechnung oder stornierte Rechnung: nichts offen. Ohne Ersatz-Rechnung
    // ist alles Gezahlte ein Guthaben der Empfängerin (Rückzahlung, P9c-2).
    const guthaben = !kette.aktuell && bezahlt > ketteBrutto ? bezahlt - ketteBrutto : 0;
    const hinweise = guthaben ? [`Zu dieser stornierten Rechnung wurden ${euro(guthaben)} gezahlt, die noch nicht zurückgezahlt sind.`] : [];
    return { status: r.storno_zu ? "storno" : "storniert", brutto: r.summen?.brutto ?? 0, bezahlt, offen: 0, faellig_am: r.datum, ueberfaellig: 0, zahlungen, rest: null, hinweise, guthaben, kette };
  }
  const brutto = ketteBrutto;
  const rest = restErledigt(bh, r.nummer);
  const faellig_am = plusTage(r.datum, r.zahlungsziel_tage ?? 14);
  let status;
  if (bezahlt > brutto) status = "zu_viel";
  else if (bezahlt === brutto) status = "bezahlt";
  else if (rest) status = "erledigt";
  else status = bezahlt > 0 ? "teilweise" : "offen";
  const offen = status === "offen" || status === "teilweise" ? brutto - bezahlt : 0;
  const ueberfaellig = offen > 0 && heute > faellig_am ? tage(faellig_am, heute) : 0;
  const hinweise = zahlungen.filter((z) => z.hinweis).map((z) => `Buchung Nr. ${z.nr} ${z.hinweis}.`);
  if (status === "zu_viel") hinweise.push(kette?.mit_storno
    ? `Zu den Rechnungen ${glieder.filter((g) => !g.storno_zu).map((g) => g.nummer).join(" und ")} wurden zusammen ${euro(bezahlt - brutto)} mehr gezahlt, als jetzt verlangt wird.`
    : `Es wurden ${euro(bezahlt - brutto)} mehr gebucht, als die Rechnung beträgt. Bitte die Zahlungen prüfen.`);
  return { status, brutto, bezahlt, offen, faellig_am, ueberfaellig, zahlungen, rest, hinweise, guthaben: status === "zu_viel" ? bezahlt - brutto : 0, kette: kette?.mit_storno ? kette : null };
}

/** Alle fertigen Rechnungen mit Stand (neueste oben). */
export function rechnungenMitStand(bh, heute) {
  const k = karten(bh);
  return (bh.rechnungen ?? []).filter((r) => r.nummer).sort((a, b) => b.nummer.localeCompare(a.nummer)).map((r) => ({ r, stand: rechnungStand(bh, r, heute, k) }));
}

/** Für die Übersicht: überfällige Rechnungen (am längsten überfällig zuerst). */
export function ueberfaellige(bh, heute) {
  return rechnungenMitStand(bh, heute).filter((x) => x.stand.ueberfaellig > 0).sort((a, b) => b.stand.ueberfaellig - a.stand.ueberfaellig);
}

function finden(bh, id) {
  const r = (bh.rechnungen ?? []).find((x) => x.id === id);
  if (!r) throw new Error("Diese Rechnung gibt es nicht.");
  if (!r.nummer || !r.beleg_id) throw new Error("Ein Entwurf kann noch nicht bezahlt werden – erst fertigstellen.");
  return r;
}

// ---------- Zahlung buchen ----------

/** Kategorie der letzten Zahlung zu einer Rechnung (als Vorschlag), sonst "". */
function letzteKategorie(bh, k) {
  const m = rechnungNachBeleg(bh);
  for (let i = k.journal.length - 1; i >= 0; i--) {
    const b = k.journal[i];
    if (b.richtung !== "einnahme" || !wirksam(k, b)) continue;
    const ids = k.zuordnung[b.lfdnr];
    if (ids && [...ids].some((id) => m[id])) return b.kategorie ?? "";
  }
  return "";
}

/**
 * Buchungs-Entwurf für eine Zahlung: offener Betrag, Rechnungsdatum als
 * Belegdatum, Umsatzsteuer der Rechnung. `zeile` (Kontoauszug) gibt Datum,
 * Betrag und Konto vor.
 */
export function zahlungEntwurf(bh, r, heute, zeile = null, { grenze = false } = {}) {
  const k = karten(bh);
  const st = rechnungStand(bh, r, heute, k);
  const konto = zeile?.konto ?? (bh.konten ?? []).find((x) => x.art === "bank")?.id ?? bh.konten?.[0]?.id ?? "";
  return {
    richtung: "einnahme",
    betrag_cent: zeile ? Math.abs(zeile.betrag_cent) : st.offen,
    zahlungsdatum: zeile?.datum ?? heute,
    belegdatum: r.datum,
    text: `Rechnung ${r.nummer}${r.empfaenger?.name ? ` – ${r.empfaenger.name}` : ""}`.slice(0, 200),
    kategorie: letzteKategorie(bh, k),
    // Bereich (P10a, gemeinnütziger Verein): wie eine frühere Zahlung zu DIESER Rechnung – sonst schlägt das Formular nach der Kategorie vor
    ...(letzteZahlung(k, st)?.sphaere ? { sphaere: letzteZahlung(k, st).sphaere } : {}),
    ust_schluessel: kuNachWechsel(bh, r) ? (grenze ? "19" : "0") : r.ust_schluessel,
    konto,
    gegenkonto: "",
    herkunft: zeile ? "bank" : "rechnung",
  };
}

/** Erklärt, warum ein Buchungs-Entwurf (oder eine Buchung) nicht als Zahlung passt – oder "". */
export function zahlungPasstNicht(bh, r, e, heute, k = karten(bh)) {
  if (e.richtung !== "einnahme") return "Eine Zahlung zu einer Rechnung ist eine Einnahme.";
  if (!(e.betrag_cent > 0)) return "Das ist eine Rückzahlung (Betrag mit Minus), keine Zahlung.";
  if (e.ust_schluessel !== r.ust_schluessel && ustNochMoeglich(bh, r))
    return `Die Rechnung ${r.nummer} hat „${r.ust_schluessel === "ku" ? "keine Umsatzsteuer (Kleinunternehmer:in)" : r.ust_schluessel === "frei" ? "steuerfrei" : r.ust_schluessel + " %"}“ – die Zahlung braucht dieselbe Umsatzsteuer.`;
  const st = rechnungStand(bh, r, heute, k);
  if (st.status === "storniert" || st.status === "storno") return `Rechnung ${r.nummer} ist storniert${st.kette?.aktuell ? ` – die Zahlung gehört zu Rechnung ${st.kette.aktuell.nummer}` : ""}.`;
  if (st.status === "bezahlt" || st.status === "zu_viel") return `Rechnung ${r.nummer} ist schon bezahlt.`;
  if (st.status === "erledigt") return `Rechnung ${r.nummer} ist als erledigt markiert. Bitte erst „Wieder offen“ wählen.`;
  if (e.betrag_cent > st.offen) return `Offen sind nur noch ${euro(st.offen)} – mehr kann nicht zu Rechnung ${r.nummer} gebucht werden.`;
  return "";
}

/** Zahlung von Hand buchen (Seite „Rechnungen“): neue Einnahme + Rechnungs-PDF als Beleg. */
export async function zahlungBuchen(bh, rechnungId, entwurf, heute, jetzt, appVersion) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  const grund = zahlungPasstNicht(d, r, entwurf, heute);
  if (grund) throw new Error(grund);
  const x = await buchen(d, { ...entwurf, herkunft: "rechnung" }, jetzt, appVersion);
  return zuordnen(x, [r.beleg_id], x.journal.length, jetzt, appVersion);
}

/** Kontobewegung als Zahlung buchen (Seite „Bank“): Zeile buchen + Rechnungs-PDF als Beleg. */
export async function zeileAlsZahlung(bh, zeilenId, rechnungId, entwurf, heute, jetzt, appVersion) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  const grund = zahlungPasstNicht(d, r, entwurf, heute);
  if (grund) throw new Error(grund);
  const x = await zeileBuchen(d, zeilenId, entwurf, jetzt);
  return zuordnen(x, [r.beleg_id], x.journal.length, jetzt, appVersion);
}

/**
 * Buchungen, die man mit der Rechnung verbinden kann (schon von Hand oder
 * aus dem Kontoauszug gebucht): wirksame Einnahmen mit gleicher
 * Umsatzsteuer, höchstens der offene Betrag, ohne andere Rechnung, nicht
 * vor dem Rechnungsdatum minus 60 Tage (Anzahlungen). Genau passender
 * Betrag zuerst.
 */
export function verbindbareBuchungen(bh, r, heute, k = karten(bh)) {
  const st = rechnungStand(bh, r, heute, k);
  if (st.offen <= 0) return [];
  const frueh = plusTage(r.datum, -60);
  const liste = [];
  for (const b of k.journal) {
    if (!wirksam(k, b) || b.richtung !== "einnahme" || (b.ust_schluessel !== r.ust_schluessel && ustNochMoeglich(bh, r))) continue;
    if (!(b.betrag_cent > 0) || b.betrag_cent > st.offen || b.zahlungsdatum < frueh) continue; // keine Rückzahlungen
    if (rechnungZuBuchung(bh, b.lfdnr, k)) continue;
    liste.push({ nr: b.lfdnr, datum: b.zahlungsdatum, cent: b.betrag_cent, text: b.text, genau: b.betrag_cent === st.offen });
  }
  return liste.sort((a, b) => Number(b.genau) - Number(a.genau) || b.nr - a.nr).slice(0, 8);
}

/** Vorhandene Buchung als Zahlung mit der Rechnung verbinden. */
export function mitBuchungVerbinden(bh, rechnungId, lfdnr, heute, jetzt, appVersion) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  const k = karten(d);
  const b = k.journal[lfdnr - 1];
  if (!wirksam(k, b)) throw new Error(`Buchung Nr. ${lfdnr} gibt es nicht (mehr).`);
  const andere = rechnungZuBuchung(d, lfdnr, k);
  if (andere) throw new Error(`Buchung Nr. ${lfdnr} gehört schon zu Rechnung ${andere.nummer}.`);
  const grund = zahlungPasstNicht(d, r, b, heute, k);
  if (grund) throw new Error(grund);
  return zuordnen(d, [r.beleg_id], lfdnr, jetzt, appVersion);
}

// ---------- Kontoauszug: passende Rechnungen ----------

/** Nummer im Verwendungszweck? „2026-001“, „2026 001“, „2026/001“ oder „2026001“. */
export function nummerImText(nummer, text) {
  const m = /^(\d{4})-(\d+)$/.exec(nummer ?? "");
  if (!m) return false;
  const muster = new RegExp(`(^|\\D)${m[1]}[-/ ]?${m[2]}(\\D|$)`);
  return muster.test(String(text ?? ""));
}

/**
 * Offene Rechnungen, die zu einer Kontobewegung (Geldeingang) passen:
 * Nummer im Verwendungszweck (grund "nummer") oder genau der offene
 * Betrag (grund "betrag"). Nummer zuerst. `schonGebucht`: Nummern der
 * Buchungen, die bank.js als „schon gebucht?“ vorschlägt – ist eine davon
 * schon eine Zahlung zu der Rechnung, wird die Rechnung NICHT vorgeschlagen
 * (sonst wäre dasselbe Geld doppelt gebucht).
 */
export function rechnungenFuerZeile(bh, z, heute, k = karten(bh), schonGebucht = []) {
  const schonBezahlt = new Set(schonGebucht.map((nr) => rechnungZuBuchung(bh, nr, k)?.id).filter(Boolean));
  if (!(z.betrag_cent > 0)) return [];
  const text = `${z.zweck ?? ""} ${z.name ?? ""}`;
  const treffer = [];
  for (const r of bh.rechnungen ?? []) {
    if (!r.nummer || !r.beleg_id || schonBezahlt.has(r.id)) continue;
    const st = rechnungStand(bh, r, heute, k);
    if (st.offen <= 0 || z.betrag_cent > st.offen) continue;
    const nummern = st.kette ? st.kette.glieder.map((g) => g.nummer) : [r.nummer]; // auch die alte Nummer einer Korrektur
    const perNummer = nummern.some((n) => nummerImText(n, text));
    if (perNummer || z.betrag_cent === st.offen) treffer.push({ r, offen: st.offen, grund: perNummer ? "nummer" : "betrag" });
  }
  return treffer.sort((a, b) => (a.grund === b.grund ? b.r.nummer.localeCompare(a.r.nummer) : a.grund === "nummer" ? -1 : 1));
}

// ---------- Rückzahlung (P9c-2) ----------
//
// Ist zu einer stornierten Rechnung schon Geld gekommen oder wurde zu viel
// gezahlt, steht der Empfängerin ein Guthaben zu (rechnungStand.guthaben).
// Zahlt man es zurück, entsteht eine Einnahme mit MINUS-Betrag (journal.js
// rueckzahlungBuchen), verbunden mit dem PDF der Storno-Rechnung bzw. der
// Rechnung. Sie mindert Einnahmen und Umsatzsteuer am Tag der Rückzahlung.

/** Letzte echte Zahlung (positive Einnahme) einer Rechnung/Kette – oder null. */
function letzteZahlung(k, st) {
  for (let i = st.zahlungen.length - 1; i >= 0; i--) {
    const b = k.journal[st.zahlungen[i].nr - 1];
    if (b?.richtung === "einnahme" && b.betrag_cent > 0) return b;
  }
  return null;
}

/**
 * Umsatzsteuer der Rückzahlung: wie die Zahlung. Passt die nicht mehr zur
 * heutigen Steuerart (Wechsel Kleinunternehmer:in <-> Regel), mit Hinweis.
 * @returns {{schluessel, hinweis}}
 */
export function rueckzahlungSteuer(bh, r, heute, k = karten(bh)) {
  const st = rechnungStand(bh, r, heute, k);
  const alt = letzteZahlung(k, st)?.ust_schluessel ?? r.ust_schluessel;
  const erlaubt = ustSchluesselFuer(bh, "einnahme");
  if (erlaubt.includes(alt)) return { schluessel: alt, hinweis: "" };
  const neu = bh.ust?.art === "regel" ? "0" : "ku";
  return { schluessel: neu, hinweis: `Die Zahlung war mit „${alt === "ku" ? "Kleinunternehmer:in" : alt + " %"}“ gebucht; seit dem Wechsel deiner Steuerart bucht Papierkram die Rückzahlung mit „${neu === "ku" ? "Kleinunternehmer:in" : "0 %"}“. Ob die Umsatzsteuer von damals berichtigt werden muss, klär bitte mit deiner Steuerberatung.` };
}

/**
 * Bereich der Rückzahlung (P10a, gemeinnütziger Verein): wie die Zahlung, die
 * sie zurückgibt – so sinken die Einnahmen genau dort, wo sie gezählt wurden.
 * Zahlungen von vor P10a haben keinen Bereich: dann der Vorschlag nach der
 * Kategorie, sonst "" (dann muss man ihn beim Buchen wählen).
 */
export function rueckzahlungBereich(bh, r, heute, k = karten(bh)) {
  const letzte = letzteZahlung(k, rechnungStand(bh, r, heute, k));
  return letzte?.sphaere || sphaereVorschlag(letzte?.kategorie ?? "");
}

/** Welcher Beleg dokumentiert die Rückzahlung? Storno-Rechnung (bei Storno), sonst die Rechnung. */
function rueckzahlungBeleg(r, st) {
  if (st.status === "storniert" || st.status === "storno") return st.kette.glieder.filter((g) => g.storno_zu).at(-1).beleg_id;
  return r.beleg_id;
}

/** Buchungs-Entwurf einer Rückzahlung (betrag_cent NEGATIV). `zeile` (Kontoauszug) gibt Datum, Betrag und Konto vor. */
export function rueckzahlungEntwurf(bh, r, heute, zeile = null) {
  const k = karten(bh);
  const st = rechnungStand(bh, r, heute, k);
  const letzte = letzteZahlung(k, st);
  const datum = zeile?.datum ?? heute;
  return {
    richtung: "einnahme",
    betrag_cent: -(zeile ? Math.abs(zeile.betrag_cent) : st.guthaben),
    zahlungsdatum: datum,
    belegdatum: datum, // zählt am Tag der Rückzahlung (auch bei Soll-Versteuerung)
    text: `Rückzahlung zu Rechnung ${r.nummer}${r.empfaenger?.name ? ` – ${r.empfaenger.name}` : ""}`.slice(0, 200),
    kategorie: letzte?.kategorie ?? "",
    sphaere: rueckzahlungBereich(bh, r, heute, k),
    ust_schluessel: rueckzahlungSteuer(bh, r, heute, k).schluessel,
    konto: zeile?.konto ?? letzte?.konto ?? (bh.konten ?? []).find((x) => x.art === "bank")?.id ?? bh.konten?.[0]?.id ?? "",
    gegenkonto: "",
    herkunft: zeile ? "bank" : "rechnung",
  };
}

/** Erklärt, warum ein Rückzahlungs-Entwurf nicht passt – oder "". */
export function rueckzahlungPasstNicht(bh, r, e, heute, k = karten(bh)) {
  if (r.storno_zu) return "Buch die Rückzahlung bitte bei der stornierten Rechnung, nicht bei der Storno-Rechnung.";
  const st = rechnungStand(bh, r, heute, k);
  if (!(st.guthaben > 0)) return `Zu Rechnung ${r.nummer} ist nichts zurückzuzahlen.`;
  if (e.richtung !== "einnahme" || !Number.isSafeInteger(e.betrag_cent) || !(e.betrag_cent < 0)) return "Bitte gib an, wie viel zurückgezahlt wurde.";
  if (-e.betrag_cent > st.guthaben) return `Zurückzuzahlen sind höchstens ${euro(st.guthaben)}.`;
  if (e.zahlungsdatum < r.datum) return `Die Rückzahlung kann nicht vor der Rechnung (${datumDE(r.datum)}) liegen.`;
  if (e.zahlungsdatum > heute) return "Die Rückzahlung liegt in der Zukunft – buch sie, wenn das Geld weg ist.";
  // Zurückzahlen lässt sich nur Geld, das an dem Tag schon da war (so rechnet auch ust.js kettenPosten)
  const damals = st.guthaben - st.zahlungen.filter((z) => z.datum > e.zahlungsdatum).reduce((s, z) => s + z.cent, 0); // spätere Rückzahlungen zählen zurück
  if (-e.betrag_cent > damals) return damals > 0
    ? `Am ${datumDE(e.zahlungsdatum)} waren erst ${euro(damals)} zu viel gezahlt – mehr lässt sich an dem Tag nicht zurückzahlen. Prüf bitte das Datum.`
    : `Am ${datumDE(e.zahlungsdatum)} war das Geld noch gar nicht eingegangen – prüf bitte das Datum.`;
  return "";
}

/** Rückzahlung von Hand buchen (Seite „Rechnungen“): Einnahme mit Minus + Storno-/Rechnungs-PDF als Beleg. */
export async function rueckzahlungBuchen(bh, rechnungId, entwurf, heute, jetzt, appVersion) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  const k = karten(d);
  const grund = rueckzahlungPasstNicht(d, r, entwurf, heute, k);
  if (grund) throw new Error(grund);
  const beleg = rueckzahlungBeleg(r, rechnungStand(d, r, heute, k));
  const x = await rueckzahlungAnhaengen(d, { ...entwurf, herkunft: "rechnung" }, jetzt);
  return zuordnen(x, [beleg], x.journal.length, jetzt, appVersion);
}

/** Abgehende Kontobewegung als Rückzahlung buchen (Seite „Bank“). */
export async function zeileAlsRueckzahlung(bh, zeilenId, rechnungId, heute, jetzt, appVersion, { sphaere = "" } = {}) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  const z = (d.bankimporte ?? []).find((x) => x.id === zeilenId);
  if (!z) throw new Error("Diese Kontobewegung gibt es nicht.");
  if (!(z.betrag_cent < 0)) throw new Error("Eine Rückzahlung ist Geld, das vom Konto abgeht.");
  const k = karten(d);
  const vorschlag = rueckzahlungEntwurf(d, r, heute, z);
  const entwurf = { ...vorschlag, sphaere: vorschlag.sphaere || sphaere };
  const grund = rueckzahlungPasstNicht(d, r, entwurf, heute, k);
  if (grund) throw new Error(grund);
  const beleg = rueckzahlungBeleg(r, rechnungStand(d, r, heute, k));
  const x = await zeileBuchen(d, zeilenId, entwurf, jetzt, { rueckzahlung: true });
  return zuordnen(x, [beleg], x.journal.length, jetzt, appVersion);
}

/**
 * Rechnungen mit Guthaben, die zu einer abgehenden Kontobewegung passen:
 * eine Nummer der Kette im Verwendungszweck (grund "nummer") oder genau das
 * Guthaben (grund "betrag"). Je Kette nur ein Vorschlag.
 */
export function rueckzahlungenFuerZeile(bh, z, heute, k = karten(bh)) {
  if (!(z.betrag_cent < 0)) return [];
  const cent = -z.betrag_cent;
  const text = `${z.zweck ?? ""} ${z.name ?? ""}`;
  const treffer = [], schon = new Set();
  for (const r of [...(bh.rechnungen ?? [])].filter((x) => x.nummer && x.beleg_id && !x.storno_zu).sort((a, b) => b.nummer.localeCompare(a.nummer))) {
    const st = rechnungStand(bh, r, heute, k);
    if (!(st.guthaben > 0) || cent > st.guthaben) continue;
    if (st.kette) { if (schon.has(st.kette)) continue; schon.add(st.kette); }
    const nummern = st.kette ? st.kette.glieder.map((g) => g.nummer) : [r.nummer];
    const perNummer = nummern.some((n) => nummerImText(n, text));
    if (perNummer || cent === st.guthaben) treffer.push({ r, guthaben: st.guthaben, grund: perNummer ? "nummer" : "betrag" });
  }
  return treffer.sort((a, b) => (a.grund === b.grund ? 0 : a.grund === "nummer" ? -1 : 1));
}

// ---------- Rest erledigt ----------

/** Bei Skonto und Ausfall berichtigt die Soll-Versteuerung die Umsatzsteuer (§ 17 UStG). */
export const REST_MIT_BERICHTIGUNG = new Set(["skonto", "ausfall"]);

/** Datum einer Markierung (ältere Einträge ohne Datum: der Tag des Eintrags). */
export const abschlussDatum = (a) => a.datum ?? String(a.wann ?? "").slice(0, 10);

/** Vorschlag für das Datum „Rest erledigt“: Tag der letzten Zahlung, sonst heute. */
export function restDatumVorschlag(st, heute) {
  return st.zahlungen.reduce((m, z) => (z.datum > m ? z.datum : m), "") || heute;
}

/** An welchem Tag berichtigt die Soll-Versteuerung? Frühestens am Ende der Leistung. */
export function berichtigungsDatum(r, datum) {
  const l = leistungsEnde(r);
  return datum < l ? l : datum;
}

/**
 * Rest als erledigt markieren (nur anhängen, mit Protokoll).
 * datum: wann klar war, dass der Rest nicht kommt (zwischen Rechnungsdatum und heute).
 */
export function restErledigtSetzen(bh, rechnungId, grund, notiz, heute, jetzt, appVersion, datum = heute) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  if (!REST_GRUENDE[grund]) throw new Error("Bitte wähle, warum der Rest nicht mehr kommt.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum ?? "")) throw new Error("Bitte das Datum angeben.");
  if (datum < r.datum) throw new Error(`Das Datum liegt vor dem Rechnungsdatum (${datumDE(r.datum)}).`);
  if (datum > heute) throw new Error("Das Datum liegt in der Zukunft.");
  const st = rechnungStand(d, r, heute);
  if (st.offen <= 0) throw new Error(`Bei Rechnung ${r.nummer} ist nichts mehr offen.`);
  const text = String(notiz ?? "").trim().slice(0, 200);
  d.rechnung_abschluesse = [...d.rechnung_abschluesse, { wann: jetzt, datum, nummer: r.nummer, was: "rest_erledigt", grund, notiz: text, cent: st.offen, app_version: appVersion }];
  d.protokoll.push({ wann: jetzt, was: "rechnung_rest_erledigt", feld: "rechnungen", neu: `${r.nummer}: ${euro(st.offen)} am ${datumDE(datum)} – ${REST_GRUENDE[grund]}${text ? ` (${text})` : ""}`, app_version: appVersion });
  return d;
}

/** Markierung „Rest erledigt“ zurücknehmen (datum: ab wann wieder offen, sonst heute). */
export function wiederOffen(bh, rechnungId, jetzt, appVersion, datum = String(jetzt).slice(0, 10)) {
  const d = normalisieren(bh);
  const r = finden(d, rechnungId);
  const alt = restErledigt(d, r.nummer);
  if (!alt) throw new Error(`Rechnung ${r.nummer} ist nicht als erledigt markiert.`);
  const tag = datum < abschlussDatum(alt) ? abschlussDatum(alt) : datum;
  d.rechnung_abschluesse = [...d.rechnung_abschluesse, { wann: jetzt, datum: tag, nummer: r.nummer, was: "wieder_offen", app_version: appVersion }];
  d.protokoll.push({ wann: jetzt, was: "rechnung_wieder_offen", feld: "rechnungen", alt: `${r.nummer}: ${euro(alt.cent)} erledigt am ${datumDE(abschlussDatum(alt))}`, app_version: appVersion });
  return d;
}
