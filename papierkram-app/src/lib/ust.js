// ============================================================
// Umsatzsteuer-Voranmeldung ausrechnen (P7a) – reine Funktionen.
//
// Papierkram sendet NICHTS ans Finanzamt (keine ELSTER-Schnittstelle). Es
// rechnet aus den Buchungen die Zahlen aus, die man in „Mein ELSTER“ in das
// Formular „Umsatzsteuer-Voranmeldung“ abtippt – je Zahl mit der Feldnummer.
//
// Welches Datum zählt (Entscheidung 24.11.2026, Spezifikation „P7“):
//  - Einnahmen: Ist-Versteuerung -> Zahlungsdatum,
//               Soll-Versteuerung -> Rechnungsdatum (sonst Zahlungsdatum).
//  - Vorsteuer und Auslands-Leistungen (§ 13b): Rechnungsdatum (sonst
//    Zahlungsdatum) – so verlangt es § 15 UStG.
//
// Wie ELSTER rechnet: Die Beträge OHNE Steuer („Bemessungsgrundlage“) trägt
// man in ganzen Euro ein, ELSTER rechnet die Steuer daraus selbst aus. Damit
// am Ende dieselbe Zahl wie in ELSTER steht, rechnet Papierkram genauso.
// Vorsteuer wird mit Cent eingetragen.
//
// Abschließen (P7b): Wer die Meldung in ELSTER abgeschickt hat, schließt den
// Zeitraum ab. Papierkram merkt sich dann die gemeldeten Zahlen
// (bh.ust_meldungen, nur anhängen). Ändert sich danach eine Buchung in dem
// Zeitraum (Nachtrag, Storno), weicht die Rechnung von der Meldung ab ->
// „muss neu gemeldet werden“ (berichtigte Anmeldung). Buchungen selbst
// ändern sich dabei nie – das Journal ist ohnehin nur zum Anhängen.
//
// Kleinunternehmer:innen (P7c) melden nur Auslands-Leistungen nach § 13b
// (§ 18 Abs. 4a UStG): je Kalendervierteljahr, nur wenn es welche gab. Die
// Steuer zahlen sie, abziehen dürfen sie sie nicht (ihre Umsätze sind
// steuerfrei -> kein Vorsteuerabzug). In so einer Meldung gehören laut
// Anleitung zum Vordruck (USt 1 E 2026, Zeile 23) auch ihre eigenen, nach
// § 19 Abs. 1 steuerfreien Umsätze des Zeitraums in Feld 48 – Förderungen,
// Preise, Spenden und Mitgliedsbeiträge sind keine Umsätze und fehlen.
//
// Feld 70 „Datum des Wechsels“ (Zeile 12): wer im Jahr von Kleinunternehmer:in
// zur Regelbesteuerung wechselt, nennt das Datum – siehe wechselHinweis().
//
// Getestet in tests/ust-test.mjs (mit Handrechnung).
// ============================================================

import { normalisieren } from "./buchhaltung.js";
import { GESCHENKE } from "./werte.js";

export const SAETZE = { "19": 19, "7": 7 };
const SATZ_13B = 19; // Auslands-Leistungen werden in aller Regel mit 19 % versteuert

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Runden ohne Schieflage: -2,5 -> -3 wie 2,5 -> 3 (sonst heben sich Storno und Buchung nicht auf). */
function runden(x) {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/** Betrag ohne Steuer aus einem Brutto-Betrag (Cent). */
export function netto(bruttoCent, satz) {
  return runden((bruttoCent * 100) / (100 + satz));
}

// ---------- Datum ----------

const zwei = (n) => String(n).padStart(2, "0");
const iso = (j, m, t) => `${j}-${zwei(m)}-${zwei(t)}`;
const tageImMonat = (j, m) => new Date(Date.UTC(j, m, 0)).getUTCDate();

/** Ostersonntag (gregorianisch, anonyme Osterformel) als [Monat, Tag]. */
function ostern(j) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return [monat, tag];
}

/** Bundesweite gesetzliche Feiertage eines Jahres (ISO-Daten). Landes-Feiertage fehlen bewusst. */
export function feiertage(j) {
  const [om, ot] = ostern(j);
  const os = Date.UTC(j, om - 1, ot);
  const plus = (tage) => new Date(os + tage * 86400000).toISOString().slice(0, 10);
  return new Set([iso(j, 1, 1), plus(-2), plus(1), iso(j, 5, 1), plus(39), plus(50), iso(j, 10, 3), iso(j, 12, 25), iso(j, 12, 26)]);
}

/** Fällt die Frist auf Samstag, Sonntag oder einen Feiertag, gilt der nächste Werktag (§ 108 Abs. 3 AO). */
export function naechsterWerktag(datum) {
  let t = Date.parse(datum + "T00:00:00Z");
  for (;;) {
    const d = new Date(t).toISOString().slice(0, 10);
    const wt = new Date(t).getUTCDay();
    if (wt !== 0 && wt !== 6 && !feiertage(Number(d.slice(0, 4))).has(d)) return d;
    t += 86400000;
  }
}

// ---------- Zeiträume ----------

/**
 * Alle Meldezeiträume eines Jahres.
 * art: "monat" | "quartal" | "jahr" (jahr = nur Jahreserklärung, keine Voranmeldung)
 * @returns {{id, art, von, bis, titel, kurz}[]}
 */
export function zeitraeume(jahr, art) {
  const j = Number(jahr);
  if (art === "monat") {
    return MONATE.map((name, i) => ({
      id: `${j}-${zwei(i + 1)}`, art, von: iso(j, i + 1, 1), bis: iso(j, i + 1, tageImMonat(j, i + 1)),
      titel: `${name} ${j}`, kurz: name,
    }));
  }
  if (art === "quartal") {
    return [1, 2, 3, 4].map((q) => {
      const m1 = (q - 1) * 3 + 1;
      return {
        id: `${j}-Q${q}`, art, von: iso(j, m1, 1), bis: iso(j, m1 + 2, tageImMonat(j, m1 + 2)),
        titel: `${q}. Quartal ${j} (${MONATE[m1 - 1]}–${MONATE[m1 + 1]})`, kurz: `${q}. Quartal`,
      };
    });
  }
  return [{ id: String(j), art: "jahr", von: iso(j, 1, 1), bis: iso(j, 12, 31), titel: `Jahr ${j}`, kurz: String(j) }];
}

/**
 * Wann muss die Voranmeldung beim Finanzamt sein (und die Steuer bezahlt)?
 * 10. Tag nach Ablauf des Zeitraums; mit Dauerfristverlängerung einen Monat
 * später. Bei „jahr“ gibt es keine Voranmeldung -> null.
 */
export function faelligkeit(zr, dauerfrist = false) {
  if (zr.art === "jahr") return null;
  let j = Number(zr.bis.slice(0, 4));
  let m = Number(zr.bis.slice(5, 7)) + 1 + (dauerfrist ? 1 : 0);
  while (m > 12) { m -= 12; j++; }
  return naechsterWerktag(iso(j, m, 10));
}

// ---------- Kennzahlen ----------

/** Welches Datum zählt für diese Buchung? */
export function steuerDatum(b, versteuerung) {
  if (b.richtung === "einnahme") return versteuerung === "soll" ? b.belegdatum || b.zahlungsdatum : b.zahlungsdatum;
  return b.belegdatum || b.zahlungsdatum;
}

/** Ganze Euro für ELSTER: Cent werden weggelassen. */
const ganzeEuro = (cent) => Math.trunc(cent / 100);

/** Einnahmen, die keine Umsätze sind (kein Entgelt für eine Leistung). */
const KEIN_UMSATZ = new Set(["zuschuss", "preis", "spende", "mitgliedsbeitrag", "ust_erstattung"]);

/**
 * Geschenk über der 50-€-Grenze (werte.js GESCHENKE)? Gemessen an den
 * Anschaffungskosten: mit 19/7 % ohne Vorsteuer, sonst der volle Betrag.
 * Dann ist es nicht abziehbar (Anlage EÜR Kz 164) und die Vorsteuer auch
 * nicht (§ 15 Abs. 1a UStG). Papierkram prüft je Buchung – mehrere Geschenke
 * an dieselbe Person kann es nicht erkennen (Hinweis in der EÜR).
 */
export function geschenkUeberGrenze(b) {
  if (b.kategorie !== "geschenke" || b.richtung !== "ausgabe") return false;
  const satz = SAETZE[b.ust_schluessel];
  const kosten = satz ? netto(b.betrag_cent, satz) : b.betrag_cent;
  return Math.abs(kosten) > GESCHENKE.grenze_cent;
}

/** Ein eigener, als Kleinunternehmer:in steuerfreier Umsatz (§ 19 Abs. 1)? */
export function kuUmsatz(b) {
  return b.richtung === "einnahme" && b.ust_schluessel === "ku" && !KEIN_UMSATZ.has(b.kategorie);
}

/**
 * Die Zahlen für die Voranmeldung eines Zeitraums.
 * @returns {{
 *   felder: {kz, titel, hilfe, wert_cent, ganze_euro: boolean, steuer_kz?, steuer_cent?, anzahl}[],
 *   steuer_cent, vorsteuer_cent, zahllast_cent, anzahl, ohne_steuerart
 * }}
 *  - ohne_steuerart: Buchungen im Zeitraum, die als Kleinunternehmer:in (oder
 *    ganz ohne Steuerart) gebucht sind – sie fehlen in der Meldung
 *  - wert_cent: bei ganze_euro der volle-Euro-Betrag in Cent (z. B. 142000), sonst genau
 *  - zahllast_cent > 0: ans Finanzamt; < 0: Erstattung
 */
export function kennzahlen(bh, zr) {
  const d = normalisieren(bh);
  const ku = d.ust?.art !== "regel";
  const vs = d.ust?.versteuerung === "soll" ? "soll" : "ist";
  const s = {
    "81": { basis: 0, anzahl: 0 }, "86": { basis: 0, anzahl: 0 }, "48": { basis: 0, anzahl: 0 },
    "46": { basis: 0, anzahl: 0 }, "84": { basis: 0, anzahl: 0 }, "66": { vst: 0, anzahl: 0 },
    ku48: { basis: 0, anzahl: 0 }, // Kleinunternehmer-Umsätze (nur gemeldet, wenn es § 13b gab)
  };
  let anzahl = 0;
  let ohne_steuerart = 0;
  for (const b of d.journal) {
    if (b.richtung === "umbuchung") continue;
    const t = steuerDatum(b, vs);
    if (!t || t < zr.von || t > zr.bis) continue;
    const k = b.ust_schluessel;
    if (!k || k === "ku") {
      if (!ku) ohne_steuerart++;
      else if (kuUmsatz(b)) { s.ku48.basis += b.betrag_cent; s.ku48.anzahl++; }
      continue;
    }
    if (ku && k !== "13b" && k !== "13b_eu") continue; // Kleinunternehmer:innen melden nur § 13b
    const brutto = b.betrag_cent;
    let zaehlt = true;
    if (b.richtung === "einnahme") {
      if (k === "19") { s["81"].basis += netto(brutto, 19); s["81"].anzahl++; }
      else if (k === "7") { s["86"].basis += netto(brutto, 7); s["86"].anzahl++; }
      else if (k === "frei") { s["48"].basis += brutto; s["48"].anzahl++; }
      else zaehlt = false;
    } else {
      if (SAETZE[k]) {
        if (geschenkUeberGrenze(b)) zaehlt = false; // keine Vorsteuer (§ 15 Abs. 1a UStG)
        else { s["66"].vst += brutto - netto(brutto, SAETZE[k]); s["66"].anzahl++; }
      }
      else if (k === "13b_eu") { s["46"].basis += brutto; s["46"].anzahl++; }
      else if (k === "13b") { s["84"].basis += brutto; s["84"].anzahl++; }
      else zaehlt = false;
    }
    if (zaehlt) anzahl++;
  }
  // Wie ELSTER: Steuer aus den ganzen Euro der Bemessungsgrundlage.
  const st = (kz, satz) => ganzeEuro(s[kz].basis) * satz; // Euro * Prozent = Cent
  const steuer81 = st("81", 19), steuer86 = st("86", 7), steuer47 = st("46", SATZ_13B), steuer85 = st("84", SATZ_13B);
  // § 13b: dieselbe Steuer ist zugleich Vorsteuer – nicht für Kleinunternehmer:innen.
  const vst67 = ku ? 0 : steuer47 + steuer85;
  const felder = [
    { kz: "81", titel: "Einnahmen mit 19 % Umsatzsteuer", hilfe: "Betrag ohne Steuer, in ganzen Euro", wert_cent: ganzeEuro(s["81"].basis) * 100, ganze_euro: true, steuer_cent: steuer81, anzahl: s["81"].anzahl, immer: true },
    { kz: "86", titel: "Einnahmen mit 7 % Umsatzsteuer", hilfe: "Betrag ohne Steuer, in ganzen Euro", wert_cent: ganzeEuro(s["86"].basis) * 100, ganze_euro: true, steuer_cent: steuer86, anzahl: s["86"].anzahl, immer: true },
    { kz: "48", titel: "Steuerfreie Einnahmen (z. B. Theater, § 4 Nr. 20)", hilfe: "in ganzen Euro", wert_cent: ganzeEuro(s["48"].basis) * 100, ganze_euro: true, anzahl: s["48"].anzahl },
    { kz: "46", steuer_kz: "47", titel: "Leistungen von Firmen aus der EU (§ 13b)", hilfe: "Betrag in ganzen Euro, dazu die Steuer in Feld 47", wert_cent: ganzeEuro(s["46"].basis) * 100, ganze_euro: true, steuer_cent: steuer47, anzahl: s["46"].anzahl },
    { kz: "84", steuer_kz: "85", titel: "Leistungen von Firmen außerhalb der EU (§ 13b)", hilfe: "Betrag in ganzen Euro, dazu die Steuer in Feld 85", wert_cent: ganzeEuro(s["84"].basis) * 100, ganze_euro: true, steuer_cent: steuer85, anzahl: s["84"].anzahl },
    { kz: "66", titel: "Vorsteuer aus deinen Einkäufen", hilfe: "die Umsatzsteuer in Rechnungen, die du bezahlt hast – mit Cent", wert_cent: s["66"].vst, ganze_euro: false, anzahl: s["66"].anzahl, immer: true },
    { kz: "67", titel: "Vorsteuer aus den Auslands-Leistungen (§ 13b)", hilfe: "gleich der Steuer aus Feld 47 und 85 – mit Cent", wert_cent: vst67, ganze_euro: false, anzahl: s["46"].anzahl + s["84"].anzahl },
  ].filter((f) => (ku ? ["46", "84"].includes(f.kz) && f.anzahl > 0 : f.immer || f.wert_cent !== 0 || f.anzahl > 0));
  // Kleinunternehmer:in mit § 13b-Meldung: eigene Umsätze in Feld 48 (steht im Vordruck vor 46).
  if (ku && felder.length && s.ku48.anzahl > 0) {
    felder.unshift({ kz: "48", titel: "Deine eigenen Einnahmen (steuerfrei als Kleinunternehmer:in)", hilfe: "in ganzen Euro – verlangt die Anleitung zum Vordruck (Zeile 23); Förderungen, Preise und Stipendien gehören nicht dazu", wert_cent: ganzeEuro(s.ku48.basis) * 100, ganze_euro: true, anzahl: s.ku48.anzahl });
  }
  const steuer_cent = steuer81 + steuer86 + steuer47 + steuer85;
  const vorsteuer_cent = s["66"].vst + vst67;
  return { felder, steuer_cent, vorsteuer_cent, zahllast_cent: steuer_cent - vorsteuer_cent, anzahl, ohne_steuerart };
}

// ---------- Abschließen (P7b) ----------

/**
 * Die Zahlen einer Meldung als {Feldnummer: Cent} – so, wie sie in ELSTER
 * stehen (Feld 83 = Ergebnis). Leere Felder fehlen.
 */
export function meldungsWerte(k) {
  const w = {};
  for (const f of k.felder) {
    if (f.wert_cent) w[f.kz] = f.wert_cent;
    if (f.steuer_kz && f.steuer_cent) w[f.steuer_kz] = f.steuer_cent;
  }
  w["83"] = k.zahllast_cent;
  return w;
}

/** Alle Meldungen zu einem Zeitraum (älteste zuerst). */
export function meldungenZu(bh, zrId) {
  return (bh.ust_meldungen ?? []).filter((m) => m.zeitraum === zrId);
}

/** Welcher schon gemeldete Zeitraum enthält dieses Datum? (oder null) */
export function gemeldetAm(bh, datum) {
  if (!datum) return null;
  return [...(bh.ust_meldungen ?? [])].reverse().find((m) => m.von <= datum && datum <= m.bis) ?? null;
}

/** Lesbarer Name des Zeitraums einer Meldung, z. B. „4. Quartal 2026 (Oktober–Dezember)“. */
export function meldungTitel(m) {
  return zeitraeume(m.zeitraum.slice(0, 4), m.art).find((z) => z.id === m.zeitraum)?.titel ?? m.zeitraum;
}

/**
 * Zählt eine Buchung mit diesem Steuerschlüssel in der Voranmeldung?
 * ku: Buchhaltung ist Kleinunternehmer:in – dann zählen auch eigene Umsätze
 * (Feld 48, sobald es im Zeitraum eine § 13b-Meldung gibt).
 */
export function zaehltInMeldung(richtung, schluessel, { ku = false, kategorie = null } = {}) {
  if (richtung === "umbuchung") return false;
  if (schluessel === "ku") return ku && kuUmsatz({ richtung, ust_schluessel: schluessel, kategorie });
  return !["0", "nicht_steuerbar", "", null, undefined].includes(schluessel);
}

/**
 * Feld 70 „Datum des Wechsels“ (Zeile 12): Wechsel von Kleinunternehmer:in
 * zur Regelbesteuerung. Laut Anleitung (USt 1 E 2026) nur einzutragen bei
 *  - Grenze im laufenden Jahr überschritten (Gründungsjahr 25.000 €, sonst
 *    100.000 €): Datum des Umsatzes, mit dem die Grenze überschritten wurde;
 *  - freiwilligem Verzicht ab Jahresbeginn: 1. Januar.
 * NICHT, wenn der Vorjahresumsatz über 25.000 € lag.
 * Papierkram speichert kein Wechsel-Datum. Es schließt aus den Buchungen:
 *  - im_jahr: dieses Jahr gibt es Kleinunternehmer-Einnahmen und danach
 *    Einnahmen mit Steuerart -> Vorschlag = erste solche Einnahme (im
 *    Zeitraum, der sie enthält);
 *  - jahresbeginn: erster Zeitraum eines Jahres, Vorjahr noch als
 *    Kleinunternehmer:in -> nur Hinweis (Verzicht oder Vorjahresumsatz?).
 * @returns {null | {art: "im_jahr" | "jahresbeginn", datum: string}}
 */
export function wechselHinweis(bh, zr) {
  if (bh.ust?.art !== "regel" || zr.art === "jahr") return null;
  const vs = bh.ust?.versteuerung === "soll" ? "soll" : "ist";
  const j = zr.von.slice(0, 4);
  const einnahmen = (bh.journal ?? []).filter((b) => b.richtung === "einnahme");
  const datum = (b) => steuerDatum(b, vs) ?? "";
  const kuIm = (jahr) => einnahmen.filter((b) => b.ust_schluessel === "ku" && datum(b).startsWith(jahr)).map(datum).sort();
  const mitSteuerIm = (jahr) => einnahmen.filter((b) => ["19", "7", "frei"].includes(b.ust_schluessel) && datum(b).startsWith(jahr)).map(datum).sort();
  const ku = kuIm(j);
  if (ku.length) {
    const letzteKu = ku.at(-1);
    const erste = mitSteuerIm(j).find((d) => d >= letzteKu);
    return erste && zr.von <= erste && erste <= zr.bis ? { art: "im_jahr", datum: erste } : null;
  }
  // Vorjahr nur als Kleinunternehmer:in (dort noch kein Wechsel)?
  const vj = String(Number(j) - 1);
  if (zr.von === `${j}-01-01` && kuIm(vj).length && !mitSteuerIm(vj).length) return { art: "jahresbeginn", datum: zr.von };
  return null;
}

const FELD_TITEL = {
  "81": "Einnahmen mit 19 %", "86": "Einnahmen mit 7 %", "48": "Steuerfreie Einnahmen",
  "46": "Leistungen aus der EU", "47": "Steuer darauf", "84": "Leistungen von außerhalb der EU", "85": "Steuer darauf",
  "66": "Vorsteuer", "67": "Vorsteuer Ausland", "83": "Ergebnis",
};

/**
 * Stand eines Zeitraums im Vergleich zur letzten Meldung.
 * @returns {{
 *   status: "keine_voranmeldung" | "laeuft" | "offen" | "gemeldet" | "neu_melden",
 *   k, letzte, aenderungen: {kz, titel, alt_cent, neu_cent}[]
 * }}
 *  - laeuft: Zeitraum noch nicht vorbei (abschließen geht noch nicht)
 *  - offen: vorbei, noch nicht gemeldet
 *  - neu_melden: gemeldet, aber die Buchungen ergeben jetzt andere Zahlen
 */
export function stand(bh, zr, heute) {
  const k = kennzahlen(bh, zr);
  if (zr.art === "jahr") return { status: "keine_voranmeldung", k, letzte: null, aenderungen: [] };
  const alle = meldungenZu(bh, zr.id);
  const letzte = alle[alle.length - 1] ?? null;
  // Kleinunternehmer:innen melden nur, wenn es Auslands-Leistungen gab.
  if (!letzte && bh.ust?.art !== "regel" && !k.anzahl) return { status: "nichts", k, letzte, aenderungen: [] };
  if (!letzte) return { status: zr.bis < heute ? "offen" : "laeuft", k, letzte, aenderungen: [] };
  const neu = meldungsWerte(k);
  const aenderungen = [...new Set([...Object.keys(letzte.werte), ...Object.keys(neu)])]
    .filter((kz) => (letzte.werte[kz] ?? 0) !== (neu[kz] ?? 0))
    .sort((a, b) => (a === "83") - (b === "83") || Number(a) - Number(b))
    .map((kz) => ({ kz, titel: FELD_TITEL[kz] ?? `Feld ${kz}`, alt_cent: letzte.werte[kz] ?? 0, neu_cent: neu[kz] ?? 0 }));
  return { status: aenderungen.length ? "neu_melden" : "gemeldet", k, letzte, aenderungen };
}

/**
 * Zeitraum abschließen: „Ich habe die Meldung in ELSTER abgeschickt.“
 * Hängt eine Meldung an bh.ust_meldungen an (erste Meldung oder Berichtigung).
 * Wirft, wenn es nichts abzuschließen gibt.
 */
export function abschliessen(bh, zr, { heute, jetzt, appVersion }) {
  const s = stand(bh, zr, heute);
  if (s.status === "nichts") throw new Error(`In ${zr.titel} gab es keine Auslands-Leistungen – es ist nichts zu melden.`);
  if (s.status === "keine_voranmeldung") throw new Error("Bei jährlicher Meldung gibt es keine Voranmeldung zum Abschließen.");
  if (s.status === "laeuft") throw new Error(`${zr.titel} ist noch nicht vorbei – abschließen geht erst danach.`);
  if (s.status === "gemeldet") throw new Error(`${zr.titel} ist schon gemeldet, und seitdem hat sich nichts geändert.`);
  const berichtigung = meldungenZu(bh, zr.id).length;
  const hoechste = (bh.journal ?? []).reduce((m, b) => Math.max(m, b.lfdnr), 0);
  const meldung = {
    zeitraum: zr.id, art: zr.art, von: zr.von, bis: zr.bis,
    abgeschlossen_am: jetzt, berichtigung,
    werte: meldungsWerte(s.k), zahllast_cent: s.k.zahllast_cent,
    bis_lfdnr: hoechste, versteuerung: bh.ust?.versteuerung === "soll" ? "soll" : "ist",
    app_version: appVersion,
  };
  return { ...bh, ust_meldungen: [...(bh.ust_meldungen ?? []), meldung] };
}

/**
 * Was ist bei der Umsatzsteuer zu tun? (für die Übersicht)
 * Laufendes und voriges Jahr. Offene Zeiträume nur, wenn es Buchungen mit
 * Steuer gibt oder die Frist noch nicht vorbei ist (sonst würden nach dem
 * Umstellen von Kleinunternehmer:in alle alten Zeiträume angemahnt).
 * @returns {{art: "faellig"|"ueberfaellig"|"neu_melden", zr, frist, zahllast_cent, differenz_cent?}[]}
 */
export function aufgaben(bh, heute) {
  const art = meldeArt(bh);
  if (art === "jahr") return [];
  const j = Number(heute.slice(0, 4));
  const raus = [];
  for (const jahr of [j - 1, j]) {
    for (const zr of zeitraeume(jahr, art)) {
      if (zr.bis >= heute) continue;
      const s = stand(bh, zr, heute);
      const frist = faelligkeit(zr, mitDauerfrist(bh));
      if (s.status === "neu_melden") {
        raus.push({ art: "neu_melden", zr, frist, zahllast_cent: s.k.zahllast_cent, differenz_cent: s.k.zahllast_cent - s.letzte.zahllast_cent });
      } else if (s.status === "offen" && (s.k.anzahl > 0 || frist >= heute)) {
        raus.push({ art: frist < heute ? "ueberfaellig" : "faellig", zr, frist, zahllast_cent: s.k.zahllast_cent });
      }
    }
  }
  return raus;
}

/**
 * In welchem Rhythmus wird gemeldet? Regelbesteuert: wie eingestellt.
 * Kleinunternehmer:innen mit Auslands-Leistungen: Kalendervierteljahr
 * (§ 18 Abs. 2 Satz 1 i. V. m. Abs. 4a UStG).
 */
export function meldeArt(bh) {
  return bh.ust?.art === "regel" ? bh.ust?.zeitraum ?? "quartal" : "quartal";
}

/** Gilt die Dauerfristverlängerung? (nur regelbesteuert, nicht bei jährlicher Meldung) */
export function mitDauerfrist(bh) {
  return bh.ust?.art === "regel" && Boolean(bh.ust?.dauerfrist) && bh.ust?.zeitraum !== "jahr";
}
