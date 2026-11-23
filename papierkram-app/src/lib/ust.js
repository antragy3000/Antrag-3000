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
// Getestet in tests/ust-test.mjs (mit Handrechnung).
// ============================================================

import { normalisieren } from "./buchhaltung.js";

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
  const vs = d.ust?.versteuerung === "soll" ? "soll" : "ist";
  const s = {
    "81": { basis: 0, anzahl: 0 }, "86": { basis: 0, anzahl: 0 }, "48": { basis: 0, anzahl: 0 },
    "46": { basis: 0, anzahl: 0 }, "84": { basis: 0, anzahl: 0 }, "66": { vst: 0, anzahl: 0 },
  };
  let anzahl = 0;
  let ohne_steuerart = 0;
  for (const b of d.journal) {
    if (b.richtung === "umbuchung") continue;
    const t = steuerDatum(b, vs);
    if (!t || t < zr.von || t > zr.bis) continue;
    const k = b.ust_schluessel;
    if (!k || k === "ku") { ohne_steuerart++; continue; }
    const brutto = b.betrag_cent;
    let zaehlt = true;
    if (b.richtung === "einnahme") {
      if (k === "19") { s["81"].basis += netto(brutto, 19); s["81"].anzahl++; }
      else if (k === "7") { s["86"].basis += netto(brutto, 7); s["86"].anzahl++; }
      else if (k === "frei") { s["48"].basis += brutto; s["48"].anzahl++; }
      else zaehlt = false;
    } else {
      if (SAETZE[k]) { s["66"].vst += brutto - netto(brutto, SAETZE[k]); s["66"].anzahl++; }
      else if (k === "13b_eu") { s["46"].basis += brutto; s["46"].anzahl++; }
      else if (k === "13b") { s["84"].basis += brutto; s["84"].anzahl++; }
      else zaehlt = false;
    }
    if (zaehlt) anzahl++;
  }
  // Wie ELSTER: Steuer aus den ganzen Euro der Bemessungsgrundlage.
  const st = (kz, satz) => ganzeEuro(s[kz].basis) * satz; // Euro * Prozent = Cent
  const steuer81 = st("81", 19), steuer86 = st("86", 7), steuer47 = st("46", SATZ_13B), steuer85 = st("84", SATZ_13B);
  const vst67 = steuer47 + steuer85; // § 13b: dieselbe Steuer ist zugleich Vorsteuer
  const felder = [
    { kz: "81", titel: "Einnahmen mit 19 % Umsatzsteuer", hilfe: "Betrag ohne Steuer, in ganzen Euro", wert_cent: ganzeEuro(s["81"].basis) * 100, ganze_euro: true, steuer_cent: steuer81, anzahl: s["81"].anzahl, immer: true },
    { kz: "86", titel: "Einnahmen mit 7 % Umsatzsteuer", hilfe: "Betrag ohne Steuer, in ganzen Euro", wert_cent: ganzeEuro(s["86"].basis) * 100, ganze_euro: true, steuer_cent: steuer86, anzahl: s["86"].anzahl, immer: true },
    { kz: "48", titel: "Steuerfreie Einnahmen (z. B. Theater, § 4 Nr. 20)", hilfe: "in ganzen Euro", wert_cent: ganzeEuro(s["48"].basis) * 100, ganze_euro: true, anzahl: s["48"].anzahl },
    { kz: "46", steuer_kz: "47", titel: "Leistungen von Firmen aus der EU (§ 13b)", hilfe: "Betrag in ganzen Euro, dazu die Steuer in Feld 47", wert_cent: ganzeEuro(s["46"].basis) * 100, ganze_euro: true, steuer_cent: steuer47, anzahl: s["46"].anzahl },
    { kz: "84", steuer_kz: "85", titel: "Leistungen von Firmen außerhalb der EU (§ 13b)", hilfe: "Betrag in ganzen Euro, dazu die Steuer in Feld 85", wert_cent: ganzeEuro(s["84"].basis) * 100, ganze_euro: true, steuer_cent: steuer85, anzahl: s["84"].anzahl },
    { kz: "66", titel: "Vorsteuer aus deinen Einkäufen", hilfe: "die Umsatzsteuer in Rechnungen, die du bezahlt hast – mit Cent", wert_cent: s["66"].vst, ganze_euro: false, anzahl: s["66"].anzahl, immer: true },
    { kz: "67", titel: "Vorsteuer aus den Auslands-Leistungen (§ 13b)", hilfe: "gleich der Steuer aus Feld 47 und 85 – mit Cent", wert_cent: vst67, ganze_euro: false, anzahl: s["46"].anzahl + s["84"].anzahl },
  ].filter((f) => f.immer || f.wert_cent !== 0 || f.anzahl > 0);
  const steuer_cent = steuer81 + steuer86 + steuer47 + steuer85;
  const vorsteuer_cent = s["66"].vst + vst67;
  return { felder, steuer_cent, vorsteuer_cent, zahllast_cent: steuer_cent - vorsteuer_cent, anzahl, ohne_steuerart };
}
