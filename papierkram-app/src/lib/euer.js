// ============================================================
// Einnahmenüberschussrechnung (EÜR) und Ausfüllhilfe Anlage EÜR (P8a).
//
// Was hier passiert: Alle Buchungen eines Jahres werden den Zeilen der
// Anlage EÜR zugeordnet. Man tippt die Beträge dann in „Mein ELSTER“ ab –
// Papierkram sendet nichts (Spezifikation §1).
//
// Die Regeln (aus der amtlichen Anleitung zur Anlage EÜR 2026):
// - Es zählt das Zahlungsdatum (§ 11 EStG; Anleitung zu Zeilen 12–23, 24–76).
// - Kleinunternehmer:innen tragen alles brutto ein (Zeile 12 und Anleitung
//   „Betriebsausgaben“). Wer Umsatzsteuer ausweist: Einnahmen netto (Zeile 15)
//   plus Steuer (Zeile 17), Ausgaben netto plus Vorsteuer (Zeile 58).
// - Entscheidend ist die Steuerart AN DER BUCHUNG, nicht die heutige
//   Einstellung – so stimmt auch ein Jahr, in dem man umgestellt hat.
// - § 13b-Rechnungen enthalten keine Vorsteuer (Anleitung zu Zeile 58).
// - Bewirtung: 70 % abziehbar, 30 % nicht (Anleitung zu Zeile 64).
// - Geschenke (P8b): bis 50 € (ohne Vorsteuer) abziehbar, darüber alles nicht
//   abziehbar – mit Vorsteuer, denn die darf man dann auch nicht abziehen
//   (Anleitung zu Zeilen 63–68, § 15 Abs. 1a UStG). Je Buchung geprüft, siehe
//   geschenkUeberGrenze() in ust.js.
// - Geräte über 800 € netto sind keine „geringwertigen Wirtschaftsgüter“
//   (Zeile 37). Sie gehören ins Anlagenverzeichnis (Anlage AVEÜR) – das baut
//   eine spätere Etappe. Bis dahin stehen sie in einer eigenen Liste und
//   zählen NICHT in die Summe (sonst stünde dort still eine falsche Zahl).
//
// Bewusst NICHT automatisch (nur Hinweis): ob eine Umsatzsteuer-Zahlung
// Anfang Januar noch ins Vorjahr gehört (§ 11 „10 Tage“), steuerfreie
// Stipendien (Zeile 80), Ausgaben-Pauschale (Zeile 24).
// ============================================================

import { euerVordruckFuer } from "./werte.js";
import { kategorie, kategorieTitel } from "./kategorien.js";
import { SAETZE, netto, geschenkUeberGrenze } from "./ust.js";
import { stornoKarte } from "./journal.js";

/** Einnahmen-Kategorien, die für Kleinunternehmer:innen „nicht steuerbar“ sind (Zeile 13, nachrichtlich). */
const KU_NICHT_STEUERBAR = new Set(["zuschuss", "preis", "spende", "mitgliedsbeitrag"]);

/** Reihenfolge der Zeilen auf dem Vordruck. */
const EINNAHMEN = ["ku_einnahmen", "ku_nicht_steuerbar", "ust_pflichtig", "ust_frei", "ust_vereinnahmt", "ust_erstattet"];
const IN_SUMME_EINNAHMEN = ["ku_einnahmen", "ust_pflichtig", "ust_frei", "ust_vereinnahmt", "ust_erstattet"]; // Zeile 13 ist „davon“
const AUSGABEN = ["waren", "fremdleistungen", "gwg", "miete", "telekommunikation", "reisenebenkosten", "fortbildung", "beratung",
  "beitraege", "edv", "arbeitsmittel", "werbung", "vorsteuer", "ust_gezahlt", "uebrige", "geschenke", "bewirtung", "fahrtkosten"];

/** Runden ohne Schieflage (Storno und Buchung heben sich genau auf). */
const runden = (x) => Math.sign(x) * Math.round(Math.abs(x));

/** Betrag ohne Steuer und Steuer – nur bei 19 % / 7 %; sonst ist alles „netto“. */
function aufteilen(b) {
  const satz = SAETZE[b.ust_schluessel];
  if (!satz) return { netto: b.betrag_cent, steuer: 0 };
  const n = netto(b.betrag_cent, satz);
  return { netto: n, steuer: b.betrag_cent - n };
}

/** Gehört eine Buchung (nach Zahlungsdatum) ins Jahr? */
const imJahr = (b, jahr) => String(b.zahlungsdatum ?? "").startsWith(String(jahr) + "-");

/**
 * Die EÜR eines Jahres.
 * @returns {{
 *   jahr, vordruck, koerperschaft, gesellschaft,
 *   einnahmen: Zeile[], ausgaben: Zeile[], gewinn: Zeile[],
 *   summe_einnahmen_cent, summe_ausgaben_cent, nicht_abziehbar_cent, gewinn_cent,
 *   anlage: {cent, buchungen}, gwg_pruefen, zehn_tage, pruefen, anzahl
 * }}
 * Zeile = {schluessel, zeile, kz, kz_nicht, titel, cent, nicht_cent, teile: [{titel, cent, anzahl}], anzahl}
 */
export function euer(bh, jahr) {
  const j = Number(jahr);
  const vordruck = euerVordruckFuer(j);
  const Z = vordruck.zeilen;
  const GRENZE = vordruck.gwg_grenze_cent;

  // Sammeln: Schlüssel -> {cent, teile: Map(titel -> {cent, anzahl})}
  const topf = {};
  const dazu = (schluessel, cent, teilTitel) => {
    const t = (topf[schluessel] ??= { cent: 0, anzahl: 0, teile: new Map() });
    t.cent += cent;
    t.anzahl++;
    const teil = t.teile.get(teilTitel) ?? { titel: teilTitel, cent: 0, anzahl: 0 };
    teil.cent += cent;
    teil.anzahl++;
    t.teile.set(teilTitel, teil);
  };

  const storniert = stornoKarte(bh.journal ?? []);
  const storni = new Set((bh.journal ?? []).filter((b) => b.storno_von).map((b) => b.lfdnr));
  const gilt = (x) => !storniert[x.lfdnr] && !storni.has(x.lfdnr);
  const anlage = { cent: 0, buchungen: [] };
  const gwgPruefen = [];
  const pruefen = new Map(); // Kategorie -> {titel, text, cent}
  let anzahl = 0;

  for (const b of bh.journal ?? []) {
    if (!imJahr(b, j) || b.richtung === "umbuchung") continue;
    anzahl++;
    const katTitel = b.kategorie ? kategorieTitel(b.kategorie) : "ohne Kategorie";

    if (b.richtung === "einnahme") {
      if (b.kategorie === "ust_erstattung") { dazu("ust_erstattet", b.betrag_cent, katTitel); continue; }
      const k = b.ust_schluessel;
      if (!k || k === "ku") {
        dazu("ku_einnahmen", b.betrag_cent, katTitel);
        if (KU_NICHT_STEUERBAR.has(b.kategorie)) dazu("ku_nicht_steuerbar", b.betrag_cent, katTitel);
      } else if (SAETZE[k]) {
        const { netto: n, steuer } = aufteilen(b);
        dazu("ust_pflichtig", n, katTitel);
        dazu("ust_vereinnahmt", steuer, `Steuer ${k} %`);
      } else {
        dazu("ust_frei", b.betrag_cent, katTitel); // 0 %, steuerfrei, Förderung
      }
      continue;
    }

    // ---- Ausgabe ----
    const kat = kategorie(b.kategorie);
    const ziel = kat?.euer && Z[kat.euer] ? kat.euer : "uebrige";
    if (ziel === "ust_gezahlt") { dazu("ust_gezahlt", b.betrag_cent, katTitel); continue; }

    const { netto: n, steuer } = aufteilen(b);
    // Geschenk über der Grenze: alles (mit Vorsteuer) nicht abziehbar.
    const geschenkNicht = ziel === "geschenke" && geschenkUeberGrenze(b);
    if (kat?.pruefen) {
      // Betrag wie in der Zeile (ohne Vorsteuer), damit man ihn wiederfindet.
      const p = pruefen.get(b.kategorie) ?? { titel: katTitel, text: kat.pruefen, cent: 0, zeile: Z[ziel].zeile };
      p.cent += geschenkNicht ? b.betrag_cent : n;
      pruefen.set(b.kategorie, p);
    }
    if (geschenkNicht) { dazu("geschenke_nicht", b.betrag_cent, katTitel); continue; }
    if (steuer) dazu("vorsteuer", steuer, katTitel);

    if (ziel === "gwg") {
      // Grenze gilt netto (ohne Vorsteuer) – auch für Kleinunternehmer:innen.
      // Deren Buchung kennt den Steuersatz nicht: über 800 € brutto, aber
      // höchstens 952 € (800 € + 19 %) -> nur „bitte prüfen“.
      const ohneSatz = !SAETZE[b.ust_schluessel] && (b.ust_schluessel === "ku" || !b.ust_schluessel);
      const nettoGeschaetzt = ohneSatz ? Math.abs(netto(b.betrag_cent, 19)) : Math.abs(n);
      if (nettoGeschaetzt > GRENZE) {
        anlage.cent += n;
        anlage.buchungen.push({ lfdnr: b.lfdnr, datum: b.zahlungsdatum, text: b.text, cent: n });
        continue;
      }
      if (ohneSatz && Math.abs(n) > GRENZE) gwgPruefen.push({ lfdnr: b.lfdnr, datum: b.zahlungsdatum, text: b.text, cent: n });
    }
    dazu(ziel, n, katTitel);
  }

  // Zeilen bauen
  const zeile = (schluessel, cent, nicht = 0, teile = [], n = 0) => ({
    schluessel, zeile: Z[schluessel].zeile, kz: Z[schluessel].kz, kz_nicht: Z[schluessel].kz_nicht ?? null,
    titel: Z[schluessel].titel, cent, nicht_cent: nicht, teile, anzahl: n,
  });
  const ausTopf = (s) => {
    if (s === "geschenke") {
      // abziehbarer (Kz 174) und nicht abziehbarer Teil (Kz 164) aus zwei Töpfen
      const a = topf.geschenke, x = topf.geschenke_nicht;
      const abz = a?.cent ?? 0, nichtAbz = x?.cent ?? 0;
      if (!abz && !nichtAbz) return null;
      const teile = [
        ...(abz ? [{ titel: "Geschenke bis 50 €", cent: abz, anzahl: a.anzahl, seite: "abziehbar" }] : []),
        ...(nichtAbz ? [{ titel: "Geschenke über 50 €, mit Umsatzsteuer", cent: nichtAbz, anzahl: x.anzahl, seite: "nicht abziehbar" }] : []),
      ];
      return zeile(s, abz, nichtAbz, teile, (a?.anzahl ?? 0) + (x?.anzahl ?? 0));
    }
    const t = topf[s];
    if (!t || (t.cent === 0 && ![...t.teile.values()].some((x) => x.cent))) return null;
    const teile = [...t.teile.values()].filter((x) => x.cent !== 0);
    if (s === "bewirtung") {
      const abz = runden((t.cent * vordruck.bewirtung_abziehbar_prozent) / 100);
      return zeile(s, abz, t.cent - abz, teile, t.anzahl);
    }
    return zeile(s, t.cent, 0, teile, t.anzahl);
  };

  const einnahmen = EINNAHMEN.map(ausTopf).filter(Boolean);
  const ausgaben = AUSGABEN.map(ausTopf).filter(Boolean);

  const summeEin = einnahmen.filter((z) => IN_SUMME_EINNAHMEN.includes(z.schluessel)).reduce((s, z) => s + z.cent, 0);
  const summeAus = ausgaben.reduce((s, z) => s + z.cent, 0);
  const nicht = ausgaben.reduce((s, z) => s + z.nicht_cent, 0);
  const gewinnCent = summeEin - summeAus;

  einnahmen.push(zeile("summe_einnahmen", summeEin));
  ausgaben.push(zeile("summe_ausgaben", summeAus));

  const koerperschaft = bh.rechtsform === "verein";
  const gesellschaft = bh.rechtsform === "gbr";
  const gewinn = koerperschaft ? [] : [
    zeile("gewinn_einnahmen", summeEin),
    zeile("gewinn_ausgaben", summeAus),
    zeile("uebertrag", gewinnCent),
    zeile("korrigiert", gewinnCent),
    zeile("vor_4_4a", gewinnCent),
    zeile("gewinn", gewinnCent),
    ...(gesellschaft ? [zeile("gewinn_gesellschaft", gewinnCent)] : []),
  ];

  return {
    jahr: j,
    vordruck: { jahr: vordruck.jahr, amtlich: vordruck.amtlich, hinweis: vordruck.hinweis, quelle: vordruck.quelle },
    koerperschaft, gesellschaft,
    einnahmen, ausgaben, gewinn,
    summe_einnahmen_cent: summeEin,
    summe_ausgaben_cent: summeAus,
    nicht_abziehbar_cent: nicht,
    gewinn_cent: gewinnCent,
    // Aufgehobene Buchungen (Storno) und ihr Storno stehen nicht in den Listen – sie heben sich auf.
    anlage: { cent: anlage.cent, buchungen: anlage.buchungen.filter(gilt) },
    gwg_pruefen: gwgPruefen.filter(gilt),
    zehn_tage: zehnTage(bh, j),
    pruefen: [...pruefen.values()].filter((p) => p.cent !== 0),
    anzahl,
  };
}

/**
 * Umsatzsteuer-Zahlungen und -Erstattungen vom 1. bis 10. Januar: Sie gehören
 * ins Vorjahr, wenn sie für das Vorjahr waren UND in diesen 10 Tagen fällig
 * waren (§ 11 EStG; Anleitung zu Zeilen 18 und 59). Ob das so war, weiß
 * Papierkram nicht sicher – darum nur ein Hinweis, keine Verschiebung.
 * @returns {{lfdnr, datum, text, cent, kategorie, gehoert: "vorjahr"|"dieses_jahr"}[]}
 */
export function zehnTage(bh, jahr) {
  const j = Number(jahr);
  const journal = bh.journal ?? [];
  const storniert = stornoKarte(journal);
  const treffer = [];
  for (const b of journal) {
    if (b.storno_von || storniert[b.lfdnr]) continue;
    if (b.kategorie !== "ust_zahlung" && b.kategorie !== "ust_erstattung") continue;
    const d = String(b.zahlungsdatum ?? "");
    const tag = Number(d.slice(8, 10));
    if (d.slice(5, 7) !== "01" || tag < 1 || tag > 10) continue;
    const dj = Number(d.slice(0, 4));
    if (dj === j) treffer.push({ lfdnr: b.lfdnr, datum: d, text: b.text, cent: b.betrag_cent, kategorie: b.kategorie, gehoert: "vorjahr" });
    else if (dj === j + 1) treffer.push({ lfdnr: b.lfdnr, datum: d, text: b.text, cent: b.betrag_cent, kategorie: b.kategorie, gehoert: "dieses_jahr" });
  }
  return treffer;
}

/** So will ELSTER den Betrag in der Anlage EÜR: Euro mit Komma und Cent, ohne Tausenderpunkte. */
export function elsterBetrag(cent) {
  const neg = cent < 0;
  const a = Math.abs(cent);
  return (neg ? "-" : "") + Math.floor(a / 100) + "," + String(a % 100).padStart(2, "0");
}
