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
//   (Zeile 37). Ihre Buchung zählt NICHT als Ausgabe; stattdessen werden sie
//   im Anlagenverzeichnis (anlagen.js, Anlage AVEÜR) über die Jahre
//   abgesetzt: AfA in Zeile 33/34, Restwert beim Ausscheiden in Zeile 39.
//   Solange zu so einer Buchung noch kein Anlagegut angelegt ist, steht sie
//   in einer eigenen Liste („anlage“) – still verschwinden darf sie nicht.
// - Verkauf eines Geräts (Kategorie „Verkauf von Geräten“) und private
//   Übernahme: Zeile 19, ohne Umsatzsteuer – auch bei Kleinunternehmer:innen
//   nicht in Zeile 12 (Anleitung zu Zeilen 12 und 19).
//
// - Jahresangaben (P8c, jahresangaben.js): Pauschalen ohne Buchung –
//   Verpflegung (Zeile 65), Arbeitszimmer (66), Homeoffice-Tage (67),
//   Kilometer mit dem privaten Auto (72), Weg zum Atelier (73/74) – und
//   Entnahmen/Einlagen (107/108). Nur für Einzelpersonen.
//
// Bewusst NICHT automatisch (nur Hinweis): ob eine Umsatzsteuer-Zahlung
// Anfang Januar noch ins Vorjahr gehört (§ 11 „10 Tage“), steuerfreie
// Stipendien (Zeile 80), Ausgaben-Pauschale (Zeile 24).
// ============================================================

import { euerVordruckFuer } from "./werte.js";
import { kategorie, kategorieTitel } from "./kategorien.js";
import { SAETZE, netto, geschenkUeberGrenze } from "./ust.js";
import { stornoKarte } from "./journal.js";
import { jahresangabenFuer, pauschalen as pauschalenRechnen, entnahmenEinlagen, mitJahresangaben } from "./jahresangaben.js";
import { anlagenJahr, anlagenNachBuchung } from "./anlagen.js";

/** Einnahmen-Kategorien, die für Kleinunternehmer:innen „nicht steuerbar“ sind (Zeile 13, nachrichtlich). */
const KU_NICHT_STEUERBAR = new Set(["zuschuss", "preis", "spende", "mitgliedsbeitrag"]);

/** Reihenfolge der Zeilen auf dem Vordruck. */
const EINNAHMEN = ["ku_einnahmen", "ku_nicht_steuerbar", "ust_pflichtig", "ust_frei", "ust_vereinnahmt", "ust_erstattet", "anlage_verkauf"];
const IN_SUMME_EINNAHMEN = ["ku_einnahmen", "ust_pflichtig", "ust_frei", "ust_vereinnahmt", "ust_erstattet", "anlage_verkauf"]; // Zeile 13 ist „davon“
const AUSGABEN = ["waren", "fremdleistungen", "afa_immateriell", "afa_beweglich", "gwg", "restbuchwerte", "miete", "telekommunikation", "reisenebenkosten", "fortbildung", "beratung",
  "beitraege", "edv", "arbeitsmittel", "werbung", "vorsteuer", "ust_gezahlt", "uebrige", "geschenke", "bewirtung",
  "verpflegung", "arbeitszimmer", "homeoffice", "fahrtkosten", "km_privat", "atelier_tatsaechlich", "atelier_pauschale"];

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
 *   anlage: {cent, buchungen}, gwg_pruefen, preis_anders, zehn_tage, pruefen, anzahl,
 *   jahresangaben: null | {angaben, pauschalen, summe_cent, hinweise: string[]},
 *   zusatz: Zeile[] | null   (Entnahmen/Einlagen; null = Frage zum Geschäftskonto offen)
 * }}
 * Zeile = {schluessel, zeile, kz, kz_nicht, titel, cent, nicht_cent, minus, teile: [{titel, cent, anzahl}], anzahl}
 * `minus`: Die Zeile wird abgezogen (Zeile 73) – man trägt sie positiv ein.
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
  // Buchungen, zu denen ein Anlagegut gehört (auch nach Korrektur der Buchung):
  // Sie zählen nie als Ausgabe – das Gerät wird über die AfA abgesetzt.
  const verknuepft = anlagenNachBuchung(bh);
  const preisAnders = [];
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
      if (b.kategorie === "anlage_verkauf") {
        // Zeile 19 ohne Umsatzsteuer; die Steuer gehört in Zeile 17.
        const { netto: n, steuer } = aufteilen(b);
        dazu("anlage_verkauf", n, katTitel);
        if (steuer) dazu("ust_vereinnahmt", steuer, `Steuer ${k} %`);
        continue;
      }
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

    const gut = verknuepft.get(b.lfdnr);
    if (gut) {
      // Kaufpreis im Verzeichnis anders als die Buchung? Nicht still übergehen.
      if (Math.abs(n) !== gut.ak_cent) preisAnders.push({ lfdnr: b.lfdnr, datum: b.zahlungsdatum, text: b.text, cent: n, ak_cent: gut.ak_cent, bezeichnung: gut.bezeichnung });
      continue;
    }

    if (ziel === "gwg") {
      // Grenze gilt netto (ohne Vorsteuer) – auch für Kleinunternehmer:innen.
      // Deren Buchung kennt den Steuersatz nicht: über 800 € brutto, aber
      // höchstens 952 € (800 € + 19 %) -> nur „bitte prüfen“.
      const ohneSatz = !SAETZE[b.ust_schluessel] && (b.ust_schluessel === "ku" || !b.ust_schluessel);
      const nettoGeschaetzt = ohneSatz ? Math.abs(netto(b.betrag_cent, 19)) : Math.abs(n);
      if (nettoGeschaetzt > GRENZE) {
        // Zählt nie als Ausgabe; offen, solange kein Anlagegut dazu angelegt ist.
        anlage.cent += n;
        anlage.buchungen.push({ lfdnr: b.lfdnr, datum: b.zahlungsdatum, text: b.text, cent: n });
        continue;
      }
      if (ohneSatz && Math.abs(n) > GRENZE) gwgPruefen.push({ lfdnr: b.lfdnr, datum: b.zahlungsdatum, text: b.text, cent: n });
    }
    dazu(ziel, n, katTitel);
  }

  // ---- Jahresangaben (P8c): Pauschalen ohne Buchung, nur Einzelpersonen ----
  let jahresangaben = null;
  if (mitJahresangaben(bh) && vordruck.pauschalen) {
    const a = jahresangabenFuer(bh, j);
    const p = pauschalenRechnen(a, vordruck.pauschalen);
    const P = vordruck.pauschalen;
    const eur = (c) => (c / 100).toLocaleString("de-DE", { minimumFractionDigits: c % 100 ? 2 : 0 });
    // Teile zählen nicht als Buchung (anzahl bleibt 0).
    // `seite: "abziehbar"`: Bei Zeile 66 gehört die Pauschale nur in die Spalte „abziehbar“.
    const pauschal = (schluessel, cent, teilTitel) => {
      if (!cent) return;
      const t = (topf[schluessel] ??= { cent: 0, anzahl: 0, teile: new Map() });
      t.cent += cent;
      t.teile.set(teilTitel, { titel: teilTitel, cent, anzahl: 0, seite: "abziehbar" });
    };
    if (a.verpflegung_tage_14) pauschal("verpflegung", a.verpflegung_tage_14 * P.verpflegung_8h_cent, `Jahresangabe: ${a.verpflegung_tage_14} Reisetage × ${eur(P.verpflegung_8h_cent)} €`);
    if (a.verpflegung_tage_28) pauschal("verpflegung", a.verpflegung_tage_28 * P.verpflegung_24h_cent, `Jahresangabe: ${a.verpflegung_tage_28} volle Reisetage × ${eur(P.verpflegung_24h_cent)} €`);
    pauschal("arbeitszimmer", p.arbeitszimmer, `Jahresangabe: ${a.arbeitszimmer_monate} Monate × ${eur(P.arbeitszimmer_monat_cent)} €`);
    pauschal("homeoffice", p.homeoffice, `Jahresangabe: ${a.homeoffice_tage} Tage × ${eur(P.homeoffice_tag_cent)} €${p.homeoffice < a.homeoffice_tage * P.homeoffice_tag_cent ? `, höchstens ${eur(P.homeoffice_max_cent)} €` : ""}`);
    pauschal("km_privat", p.km_privat, `Jahresangabe: ${a.km_privatauto} km × ${eur(P.km_privat_cent)} €`);
    pauschal("atelier_tatsaechlich", p.atelier_tatsaechlich, "Jahresangabe: gebuchte Tickets für den Weg zum Atelier");
    pauschal("atelier_pauschale", p.atelier_pauschale, `Jahresangabe: ${a.atelier_tage} Tage × ${a.atelier_km} km × ${eur(P.entfernung_km_cent)} €${p.gedeckelt ? `, höchstens ${eur(P.entfernung_max_cent)} €` : ""}`);

    const hinweise = [];
    const fahrtenGebucht = topf.fahrtkosten?.cent ?? 0;
    if (p.atelier_tatsaechlich > fahrtenGebucht)
      hinweise.push(`Du hast ${euro2(p.atelier_tatsaechlich)} Tickets für den Weg zum Atelier angegeben, unter „Fahrten“ (Zeile 71) sind ${j} aber nur ${euro2(fahrtenGebucht)} gebucht. Papierkram zieht in Zeile 73 trotzdem den ganzen angegebenen Betrag ab – abgezogen werden sollte aber nur, was auch gebucht ist. Bitte die Angabe prüfen.`);
    if (p.oepnv_hoeher)
      hinweise.push("Deine Tickets für den Weg zum Atelier kosten mehr als die Entfernungspauschale. Dann gelten die Tickets (sie stehen schon in Zeile 71) – die Zeilen 73 und 74 bleiben leer.");
    if (p.tickets_ohne_weg)
      hinweise.push("Du hast Tickets für den Weg zum Atelier angegeben, aber keine Kilometer oder Tage. Ohne die gibt es keine Entfernungspauschale – die Tickets bleiben einfach in Zeile 71.");
    jahresangaben = { angaben: a, pauschalen: p, summe_cent: p.summe, hinweise };
  }

  // ---- Anlagenverzeichnis: AfA, Restwerte, private Übernahme (anlagen.js) ----
  const anlagen = anlagenJahr(bh, j, vordruck.aveur);
  const ohneBuchung = (schluessel, cent, teilTitel) => {
    if (!cent) return;
    const t = (topf[schluessel] ??= { cent: 0, anzahl: 0, teile: new Map() });
    t.cent += cent;
    const teil = t.teile.get(teilTitel) ?? { titel: teilTitel, cent: 0, anzahl: 0 };
    teil.cent += cent;
    t.teile.set(teilTitel, teil);
  };
  for (const { anlage: a, werte: w } of anlagen.gueter) {
    ohneBuchung(a.gruppe === "immateriell" ? "afa_immateriell" : "afa_beweglich", w.afa, `AfA: ${a.bezeichnung}`);
    ohneBuchung("restbuchwerte", w.abgang, `Restwert: ${a.bezeichnung}`);
    ohneBuchung("anlage_verkauf", w.entnahme, `Privat übernommen: ${a.bezeichnung}`);
  }

  // Zeilen bauen
  const zeile =(schluessel, cent, nicht = 0, teile = [], n = 0) => ({
    schluessel, zeile: Z[schluessel].zeile, kz: Z[schluessel].kz, kz_nicht: Z[schluessel].kz_nicht ?? null,
    titel: Z[schluessel].titel, cent, nicht_cent: nicht, minus: Boolean(Z[schluessel].minus), teile, anzahl: n,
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
  const summeAus = ausgaben.reduce((s, z) => s + (z.minus ? -z.cent : z.cent), 0);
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

  // Entnahmen und Einlagen (Zeilen 107/108): nur Einzelunternehmen; null, solange die Frage offen ist.
  let zusatz = null;
  if (jahresangaben) {
    const ee = entnahmenEinlagen(bh, j, jahresangaben.angaben, jahresangaben.pauschalen.km_privat);
    // Ein Gerät, das du privat übernimmst, ist eine Sachentnahme (mit dem angegebenen Wert).
    if (ee) zusatz = [zeile("entnahmen", ee.entnahmen + anlagen.entnahmen, 0,
      anlagen.entnahmen ? [{ titel: "davon Geräte privat übernommen (Zeile 19)", cent: anlagen.entnahmen, anzahl: 0 }] : []), zeile("einlagen", ee.einlagen, 0,
      ee.nutzungseinlage ? [{ titel: "davon Kilometer mit dem privaten Auto (Zeile 72)", cent: ee.nutzungseinlage, anzahl: 0 }] : [])];
  }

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
    anlage: { cent: anlage.buchungen.filter(gilt).reduce((s, x) => s + x.cent, 0), buchungen: anlage.buchungen.filter(gilt) },
    anlagen,
    gwg_pruefen: gwgPruefen.filter(gilt),
    preis_anders: preisAnders.filter(gilt),
    zehn_tage: zehnTage(bh, j),
    pruefen: [...pruefen.values()].filter((p) => p.cent !== 0),
    anzahl,
    jahresangaben,
    zusatz,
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

/** Summen und Gewinn rechnet ELSTER selbst – die zeigen Seite und PDF nur zum Vergleichen. */
export const NUR_VERGLEICH = new Set(["summe_einnahmen", "summe_ausgaben", "gewinn_einnahmen", "gewinn_ausgaben", "uebertrag", "korrigiert", "vor_4_4a", "gewinn", "gewinn_gesellschaft"]);

/**
 * Was man in ELSTER einträgt (EÜR-Seite und EÜR-PDF): Zeilen mit zwei
 * Spalten (abziehbar / nicht abziehbar, z. B. Bewirtung) werden zu zwei
 * Einträgen mit je eigener Kennzahl.
 * @returns {Zeile & {id, spalte: null|"abziehbar"|"nicht abziehbar", vergleich: boolean}}[]
 */
export function euerEintraege(zeilen) {
  const r = [];
  for (const z of zeilen) {
    if (z.kz_nicht) {
      // Teile mit `seite` (Geschenke, Pauschalen) gehören nur zu ihrer Spalte; ohne (Bewirtung) zu beiden.
      const nur = (spalte) => z.teile.filter((t) => !t.seite || t.seite === spalte);
      r.push({ ...z, id: z.kz_nicht, kz: z.kz_nicht, cent: z.nicht_cent, spalte: "nicht abziehbar", vergleich: false, teile: nur("nicht abziehbar") });
      r.push({ ...z, id: z.kz, spalte: "abziehbar", vergleich: false, teile: nur("abziehbar") });
    } else {
      r.push({ ...z, id: z.kz ?? "z" + z.zeile, spalte: null, vergleich: NUR_VERGLEICH.has(z.schluessel) });
    }
  }
  return r;
}

/** Kurzer Euro-Text für Hinweise (ohne geld.js, damit euer.js schlank bleibt). */
const euro2 = (cent) => (cent / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

/** So will ELSTER den Betrag in der Anlage EÜR: Euro mit Komma und Cent, ohne Tausenderpunkte. */
export function elsterBetrag(cent) {
  const neg = cent < 0;
  const a = Math.abs(cent);
  return (neg ? "-" : "") + Math.floor(a / 100) + "," + String(a % 100).padStart(2, "0");
}
