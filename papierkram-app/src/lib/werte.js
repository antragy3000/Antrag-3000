// ============================================================
// Grenzwerte und amtliche Vordrucke – mit Quelle und Stand.
//
// WARUM eine eigene Datei: Steuerwerte ändern sich. Hier steht jeder Wert
// genau einmal, mit der Stelle, wo er nachzulesen ist. Für ein Jahr ohne
// geprüfte Werte rechnet Papierkram NICHT still mit dem Vorjahr weiter,
// sondern sagt es (Spezifikation §4 „Grenzwerte und Sätze“).
//
// Geprüft am 24.11.2026 (siehe docs-intern/buchhaltung/Papierkram-
// Spezifikation.md, „P7 Umsatzsteuer“).
// ============================================================

/** Kleinunternehmer (§ 19 UStG, Fassung seit 2025). Beträge in Cent, netto. */
export const KLEINUNTERNEHMER = {
  ab: 2025,
  vorjahr_cent: 2_500_000, // 25.000 €
  laufend_cent: 10_000_000, // 100.000 €
  gruendungsjahr_cent: 2_500_000, // im Jahr der Aufnahme gilt 25.000 €
  quelle: "§ 19 Abs. 1 UStG; BMF-Schreiben vom 18.03.2025 (Abschnitt 19.1 Abs. 2 und 3, 19.2 UStAE)",
  // Bis zu welchem Jahr nachgesehen wurde, dass die Werte noch gelten
  // (jedes Jahr prüfen und hochzählen – siehe JAHRESWERTE unten).
  geprueft_bis: 2026,
};

/**
 * Gemeinnützige Vereine (P10a). Am Gesetzestext geprüft am 06.12.2026
 * (gesetze-im-internet.de; Fassung seit dem Steueränderungsgesetz 2025).
 * - wgb_grenze_cent: Übersteigen die Einnahmen (mit Umsatzsteuer) aus
 *   steuerpflichtigen wirtschaftlichen Geschäftsbetrieben diesen Betrag im
 *   Jahr, fallen Körperschaft- und Gewerbesteuer an (§ 64 Abs. 3 AO).
 * - mittelverwendung_cent: Bis zu diesen jährlichen Einnahmen muss der
 *   Verein seine Mittel nicht zeitnah verwenden (§ 55 Abs. 1 Nr. 5 Satz 4 AO).
 * - uebungsleiter_cent / ehrenamt_cent: steuerfreie Pauschale je Person und
 *   Jahr (§ 3 Nr. 26 bzw. Nr. 26a EStG, P10b, gelesen 11.12.2026).
 * Vor 2026 galten andere Grenzen (45.000 €; 3.000 €; 840 €) – dafür rechnet Papierkram nicht.
 */
export const VEREIN = {
  ab: 2026,
  wgb_grenze_cent: 5_000_000, // 50.000 €
  mittelverwendung_cent: 10_000_000, // 100.000 €
  uebungsleiter_cent: 330_000, // 3.300 €
  ehrenamt_cent: 96_000, // 960 €
  quelle: "§ 64 Abs. 3 AO, § 55 Abs. 1 Nr. 5 Satz 4 AO, § 3 Nr. 26 und 26a EStG",
  geprueft_bis: 2026,
};

/**
 * Rechnungen (P9). Am Gesetzestext geprüft am 28.11.2026 (gesetze-im-internet.de).
 * - kleinbetrag_cent: Rechnungen bis 250 € brutto brauchen weniger Angaben
 *   und dürfen immer als PDF/Papier gehen (§ 33 UStDV).
 * - e_rechnung: Ab wann eine Rechnung an ein Unternehmen im Inland eine
 *   E-Rechnung sein muss (§ 14 Abs. 2 Satz 2 Nr. 1, Übergang § 27 Abs. 38 UStG).
 *   Maßgeblich ist das Jahr der LEISTUNG:
 *   bis 2026 Papier/PDF; 2027 Papier/PDF nur bei Vorjahresumsatz bis
 *   800.000 € (PDF nur mit Zustimmung des Empfängers); ab 2028 Pflicht.
 *   Ausgenommen: Kleinunternehmer:innen (§ 34a UStDV), Kleinbeträge (§ 33),
 *   steuerfreie Umsätze nach § 4 Nr. 8–29 (also auch § 4 Nr. 20), Privatleute.
 */
export const RECHNUNGEN = {
  kleinbetrag_cent: 25_000,
  e_rechnung: { frei_bis_jahr: 2026, uebergang_jahr: 2027, uebergang_umsatz_cent: 80_000_000, pflicht_ab_jahr: 2028 },
  quelle: "§ 14 Abs. 2 und 4, § 14a, § 27 Abs. 38 UStG; §§ 31, 33, 34a UStDV",
  geprueft_bis: 2026,
};

/** Voranmeldungszeitraum (§ 18 Abs. 2 UStG, Fassung seit 2025). Cent. */
export const VORANMELDUNG = {
  ab: 2025,
  monat_ueber_cent: 900_000, // Vorjahressteuer > 9.000 € -> jeden Monat
  befreiung_bis_cent: 200_000, // ≤ 2.000 € -> Finanzamt kann befreien
  // Neugründer melden im Gründungs- und Folgejahr monatlich – außer in den
  // Jahren, für die das Gesetz die Regel ausgesetzt hat.
  neugruender_ausgesetzt: { von: 2021, bis: 2026 },
  frist_tag: 10, // 10. Tag nach Ablauf des Zeitraums (§ 18 Abs. 1)
  quelle: "§ 18 Abs. 1, 2 und 6 UStG; § 46 UStDV (Dauerfristverlängerung); § 108 Abs. 3 AO (Wochenende/Feiertag)",
  geprueft_bis: 2026, // wie oben; ACHTUNG 2027: gilt die Aussetzung für Neugründer weiter?
};

/**
 * Amtliche Vordrucke der Umsatzsteuer-Voranmeldung je Jahr.
 * `geprueft`: ob die Feldnummern am Original-Vordruck geprüft sind.
 */
/**
 * Geschenke an Geschäftspartner:innen (§ 4 Abs. 5 Satz 1 Nr. 1 und Satz 2
 * EStG, am 24.11.2026 auf gesetze-im-internet.de nachgelesen; Anleitung Anlage
 * EÜR 2026 zu Zeilen 63–68): abziehbar nur, wenn eine Person im Jahr insgesamt
 * höchstens 50 € bekommt (Anschaffungskosten, also ohne abziehbare Vorsteuer).
 * Darüber ist ALLES nicht abziehbar („Freigrenze“) – und auch die Vorsteuer
 * darauf (§ 15 Abs. 1a UStG). Bis 2023 waren es 35 €.
 */
export const GESCHENKE = {
  grenze_cent: 5_000,
  geprueft_bis: 2026,
};

export const VORDRUCKE = {
  2026: {
    quelle: "BMF-Schreiben vom 29.12.2025, GZ III C 3 - S 7344/00039/007/036, Vordruck USt 1 A 2026 und Anleitung USt 1 E",
    // Am 24.11.2026 am Original-PDF geprüft: 10 (Z. 10), 81 (Z. 13), 86 (Z. 14),
    // 48 (Z. 23), 46/47 (Z. 30), 84/85 (Z. 32), 66 (Z. 38), 67 (Z. 41), 83 (Z. 50);
    // Bemessungsgrundlagen in vollen Euro, Steuer/Vorsteuer mit Cent.
    geprueft: true,
  },
};

/** Gilt eine Regel aus `wert` (mit Feld `ab`) für dieses Jahr? */
export function giltFuer(wert, jahr) {
  return Number(jahr) >= wert.ab;
}

/**
 * Welcher Vordruck gilt für ein Jahr? Gibt es für das Jahr keinen, wird der
 * neueste genommen – aber mit deutlichem Hinweis.
 * @returns {{ jahr: number, amtlich: boolean, hinweis: string }}
 */
export function vordruckFuer(jahr) {
  const j = Number(jahr);
  const v = VORDRUCKE[j];
  if (v) {
    return {
      jahr: j,
      amtlich: true,
      hinweis: v.geprueft ? "" : `Die Feldnummern sind noch nicht am amtlichen Vordruck ${j} nachgeprüft – bitte in ELSTER vergleichen.`,
    };
  }
  const bekannt = Object.keys(VORDRUCKE).map(Number).sort((a, b) => b - a);
  const neuester = bekannt.find((x) => x < j) ?? bekannt[0];
  return {
    jahr: neuester,
    amtlich: false,
    hinweis: `Für ${j} hat das Finanzministerium die Vordrucke noch nicht veröffentlicht. Papierkram zeigt die Feldnummern von ${neuester} – bitte in ELSTER vergleichen.`,
  };
}

/** Müssen Neugründer in diesem Jahr monatlich melden? (Gründungs- und Folgejahr) */
export function neugruenderMonatlich(jahr, gruendungsjahr) {
  const j = Number(jahr);
  const g = Number(gruendungsjahr);
  if (!g || (j !== g && j !== g + 1)) return false;
  const { von, bis } = VORANMELDUNG.neugruender_ausgesetzt;
  return !(j >= von && j <= bis);
}

// ------------------------------------------------------------
// Anlage EÜR (Einnahmenüberschussrechnung, P8)
// ------------------------------------------------------------

/**
 * Zeilen und Kennzahlen (Kz) der Anlage EÜR je Jahr – nur die, die Papierkram
 * ausfüllt. Die Schlüssel (z. B. "fremdleistungen") benutzt euer.js; die
 * Zuordnung Kategorie -> Schlüssel steht in kategorien.js (Feld `euer`).
 * `kz_nicht`: zweite Spalte „nicht abziehbar“ (Zeilen 63–68).
 * Geprüft am 24.11.2026 am Original-Vordruck (PDF des BMF, Zeilen und
 * Kennzahlen einzeln abgeglichen).
 */
export const ANLAGE_EUER = {
  2026: {
    quelle: "BMF-Schreiben vom 01.09.2026, GZ IV C 6 - S 2142/00024/010/001: Vordruck und Anleitung Anlage EÜR 2026 (Stand August 2026)",
    geprueft: true,
    zeilen: {
      // 1. Betriebseinnahmen
      ku_einnahmen: { zeile: 12, kz: "111", titel: "Betriebseinnahmen als umsatzsteuerlicher Kleinunternehmer" },
      ku_nicht_steuerbar: { zeile: 13, kz: "119", titel: "davon nicht steuerbare Umsätze (z. B. Zuschüsse)" },
      ust_pflichtig: { zeile: 15, kz: "112", titel: "Umsatzsteuerpflichtige Betriebseinnahmen (netto)" },
      ust_frei: { zeile: 16, kz: "103", titel: "Betriebseinnahmen, die umsatzsteuerfrei oder nicht umsatzsteuerbar sind (oder § 13b)" },
      ust_vereinnahmt: { zeile: 17, kz: "140", titel: "Vereinnahmte Umsatzsteuer" },
      ust_erstattet: { zeile: 18, kz: "141", titel: "Vom Finanzamt erstattete Umsatzsteuer" },
      anlage_verkauf: { zeile: 19, kz: "102", titel: "Veräußerung oder Entnahme von Anlagevermögen" },
      summe_einnahmen: { zeile: 23, kz: "159", titel: "Summe Betriebseinnahmen" },
      // 2. Betriebsausgaben
      waren: { zeile: 29, kz: "100", titel: "Waren, Rohstoffe und Hilfsstoffe" },
      fremdleistungen: { zeile: 30, kz: "110", titel: "Bezogene Fremdleistungen" },
      // seit AfA-Etappe (anlagen.js), am Vordruck-Bild geprüft (28.11.2026):
      afa_immateriell: { zeile: 33, kz: "131", titel: "AfA auf immaterielle Wirtschaftsgüter (z. B. Software)" },
      afa_beweglich: { zeile: 34, kz: "130", titel: "AfA auf bewegliche Wirtschaftsgüter" },
      gwg: { zeile: 37, kz: "132", titel: "Aufwendungen für geringwertige Wirtschaftsgüter" },
      restbuchwerte: { zeile: 39, kz: "135", titel: "Restbuchwerte der ausgeschiedenen Anlagegüter" },
      miete: { zeile: 40, kz: "150", titel: "Miete/Pacht für Geschäftsräume" },
      telekommunikation: { zeile: 44, kz: "280", titel: "Aufwendungen für Telekommunikation" },
      reisenebenkosten: { zeile: 45, kz: "221", titel: "Übernachtungs- und Reisenebenkosten bei Geschäftsreisen" },
      fortbildung: { zeile: 46, kz: "281", titel: "Fortbildungskosten (ohne Reisekosten)" },
      beratung: { zeile: 47, kz: "194", titel: "Kosten für Rechts- und Steuerberatung, Buchführung" },
      beitraege: { zeile: 50, kz: "223", titel: "Beiträge, Gebühren, Abgaben und Versicherungen" },
      edv: { zeile: 51, kz: "228", titel: "Laufende EDV-Kosten" },
      arbeitsmittel: { zeile: 52, kz: "229", titel: "Arbeitsmittel (z. B. Bürobedarf, Porto, Fachliteratur)" },
      werbung: { zeile: 55, kz: "224", titel: "Werbekosten" },
      vorsteuer: { zeile: 58, kz: "185", titel: "Gezahlte Vorsteuerbeträge" },
      ust_gezahlt: { zeile: 59, kz: "186", titel: "An das Finanzamt gezahlte Umsatzsteuer" },
      uebrige: { zeile: 61, kz: "183", titel: "Übrige unbeschränkt abziehbare Betriebsausgaben" },
      geschenke: { zeile: 63, kz: "174", kz_nicht: "164", titel: "Geschenke" },
      bewirtung: { zeile: 64, kz: "175", kz_nicht: "165", titel: "Bewirtungsaufwendungen" },
      // seit P8c aus den Jahresangaben (jahresangaben.js), am Vordruck-Bild geprüft:
      verpflegung: { zeile: 65, kz: "171", titel: "Verpflegungsmehraufwendungen" },
      arbeitszimmer: { zeile: 66, kz: "172", kz_nicht: "162", titel: "Aufwendungen für ein häusliches Arbeitszimmer" },
      homeoffice: { zeile: 67, kz: "163", titel: "Tagespauschale für die Tätigkeit in der häuslichen Wohnung" },
      fahrtkosten: { zeile: 71, kz: "146", titel: "Sonstige tatsächliche Fahrtkosten (z. B. Bahn, Flug)" },
      km_privat: { zeile: 72, kz: "147", titel: "Fahrtkosten für nicht zum Betriebsvermögen gehörende Fahrzeuge (Nutzungseinlage)" },
      atelier_tatsaechlich: { zeile: 73, kz: "142", minus: true, titel: "Fahrtkosten für Wege zwischen Wohnung und erster Betriebsstätte (wird abgezogen)" },
      atelier_pauschale: { zeile: 74, kz: "176", titel: "Mindestens abziehbare Fahrtkosten für Wege zwischen Wohnung und erster Betriebsstätte (Entfernungspauschale)" },
      summe_ausgaben: { zeile: 76, kz: "199", titel: "Summe Betriebsausgaben" },
      // 3. Ermittlung des Gewinns
      gewinn_einnahmen: { zeile: 77, kz: null, titel: "Summe der Betriebseinnahmen (aus Zeile 23)" },
      gewinn_ausgaben: { zeile: 78, kz: null, titel: "abzüglich Summe der Betriebsausgaben (aus Zeile 76)" },
      uebertrag: { zeile: 91, kz: null, titel: "Übertrag (Zeilen 77 bis 90)" },
      korrigiert: { zeile: 93, kz: "290", titel: "Korrigierter Gewinn/Verlust" },
      vor_4_4a: { zeile: 96, kz: "293", titel: "Steuerpflichtiger Gewinn/Verlust vor Anwendung des § 4 Abs. 4a EStG" },
      gewinn: { zeile: 98, kz: "219", titel: "Steuerpflichtiger Gewinn/Verlust" },
      gewinn_gesellschaft: { zeile: 99, kz: null, titel: "Nur bei Personengesellschaften: anzusetzender Gewinn/Verlust" },
      // 5. Zusätzliche Angaben bei Einzelunternehmen
      entnahmen: { zeile: 107, kz: "122", titel: "Entnahmen einschließlich Sach-, Leistungs- und Nutzungsentnahmen" },
      einlagen: { zeile: 108, kz: "123", titel: "Einlagen einschließlich Sach-, Leistungs- und Nutzungseinlagen" },
    },
    // Pauschalen für die Jahresangaben (P8c), alle aus der Anleitung zur Anlage EÜR 2026:
    pauschalen: {
      verpflegung_8h_cent: 1_400, // Zeile 65: über 8 Stunden / An- und Abreisetag (Inland)
      verpflegung_24h_cent: 2_800, // Zeile 65: 24 Stunden abwesend (Inland)
      arbeitszimmer_jahr_cent: 126_000, // Zeile 66: Jahrespauschale
      arbeitszimmer_monat_cent: 10_500, // je vollem Monat ohne Mittelpunkt ein Zwölftel weniger
      homeoffice_tag_cent: 600, // Zeile 67: 6 € je Tag
      homeoffice_max_cent: 126_000, // höchstens 1.260 € im Jahr
      km_privat_cent: 30, // Zeile 72 / Anleitung zu Zeilen 69–74: 0,30 € je vollem km
      entfernung_km_cent: 38, // Zeile 74: 0,38 € je km einfache Entfernung (ab dem ersten km)
      entfernung_max_cent: 450_000, // höchstens 4.500 € – außer mit eigenem oder überlassenem Auto
    },
    // Bewirtung: 70 % abziehbar (§ 4 Abs. 5 Satz 1 Nr. 2 EStG; Anleitung zu Zeile 64)
    bewirtung_abziehbar_prozent: 70,
    // GWG: netto höchstens 800 € (§ 6 Abs. 2 EStG; Anleitung zu Zeile 37)
    gwg_grenze_cent: 80_000,
    // Anlage AVEÜR 2026 (Anlageverzeichnis, Teil des Vordrucks Anlage EÜR):
    // die Gruppen, die Papierkram ausfüllt – je Feld [Zeile, Kennzahl].
    // Am Vordruck-Bild geprüft (Seiten 2026AnlAVEÜR812/813, 28.11.2026).
    // Nicht dabei: Grundstücke, Kfz, Sammelposten, Finanzanlagen (siehe anlagen.js).
    aveur: {
      gruppen: {
        immateriell: {
          titel: "Immaterielle Wirtschaftsgüter",
          felder: { ahk: [34, "320"], beginn: [35, "321"], zugang: [36, "322"], afa: [37, "324"], abgang: [38, "325"], ende: [39, "326"] },
        },
        buero: {
          titel: "Bewegliche Wirtschaftsgüter: Büroausstattung",
          felder: { ahk: [48, "410"], beginn: [49, "411"], zugang: [50, "412"], afa: [52, "414"], abgang: [53, "415"], ende: [54, "416"] },
        },
        andere: {
          titel: "Bewegliche Wirtschaftsgüter: Andere",
          felder: { ahk: [55, "420"], beginn: [56, "421"], zugang: [57, "422"], afa: [59, "424"], abgang: [60, "425"], ende: [61, "426"] },
        },
      },
      // Zeile 63: Summe AfA aller beweglichen Wirtschaftsgüter -> Zeile 34 der Anlage EÜR
      summe_afa_beweglich: [63, "490"],
    },
  },
};

/**
 * Welcher Vordruck der Anlage EÜR gilt für ein Jahr? Ohne eigenen Vordruck:
 * der nächstältere (bzw. neueste) – mit deutlichem Hinweis, nie still.
 * @returns {{ jahr: number, amtlich: boolean, hinweis: string, ...ANLAGE_EUER[jahr] }}
 */
export function euerVordruckFuer(jahr) {
  const j = Number(jahr);
  if (ANLAGE_EUER[j]) return { ...ANLAGE_EUER[j], jahr: j, amtlich: true, hinweis: "" };
  const bekannt = Object.keys(ANLAGE_EUER).map(Number).sort((a, b) => b - a);
  const naechster = bekannt.find((x) => x < j) ?? bekannt[bekannt.length - 1];
  return {
    ...ANLAGE_EUER[naechster],
    jahr: naechster,
    amtlich: false,
    hinweis: `Die Zeilen-Nummern stammen aus dem Vordruck ${naechster}. Für ${j} können sie anders sein – bitte in ELSTER vergleichen (die Kennzahlen bleiben meist gleich).`,
  };
}

// ------------------------------------------------------------
// Prüfliste: Welche Werte müssen jedes Jahr nachgesehen werden?
// ------------------------------------------------------------

/** Ab diesem Jahr rechnet Papierkram mit geprüften Werten (ältere Jahre: nur mit Hinweis). */
export const ERSTES_JAHR = 2026;

/**
 * Alle Werte, die sich von Jahr zu Jahr ändern können. `npm test` erinnert
 * daran (tests/jahreswerte-test.mjs), Anleitung in
 * docs-intern/buchhaltung/Jahreswerte-Pruefliste.md.
 * - geprueft(jahr): sind die Werte für dieses Jahr an der Quelle geprüft?
 * - faellig(jahr): bis wann sollten sie es sein (ISO-Datum)?
 * - erscheint / quelle / wo: wann und wo man nachsieht, wo es im Code steht.
 */
export const JAHRESWERTE = [
  {
    id: "anlage_euer",
    titel: "Vordruck Anlage EÜR (Zeilen und Kennzahlen)",
    erscheint: "August/September des Jahres selbst",
    quelle: "bundesfinanzministerium.de → Service → Publikationen → BMF-Schreiben → „Anlage EÜR {jahr}“ (PDF selbst speichern)",
    wo: "werte.js → ANLAGE_EUER: neuen Jahres-Block dazuschreiben (auch `aveur`: Kennzahlen der Anlage AVEÜR, gleiche PDF)",
    geprueft: (j) => Boolean(ANLAGE_EUER[j]?.geprueft),
    faellig: (j) => `${j}-10-01`, // gebraucht wird er erst für die Erklärung im Folgejahr
  },
  {
    id: "ustva",
    titel: "Vordruck Umsatzsteuer-Voranmeldung (Feldnummern)",
    erscheint: "Dezember des Vorjahres",
    quelle: "bundesfinanzministerium.de → Service → Publikationen → BMF-Schreiben → Umsatzsteuer: Vordruckmuster „Umsatzsteuer-Voranmeldung {jahr}“ (USt 1 A, PDF selbst speichern)",
    wo: "werte.js → VORDRUCKE: neuen Jahres-Block, geprueft: true; Kennzahlen in ust.js vergleichen",
    geprueft: (j) => Boolean(VORDRUCKE[j]?.geprueft),
    faellig: (j) => `${j}-01-01`, // die erste Meldung des Jahres ist im Februar fällig
  },
  {
    id: "kleinunternehmer",
    titel: "Kleinunternehmer-Grenzen (§ 19 UStG)",
    erscheint: "nur bei Gesetzesänderung – meist im Jahressteuergesetz (Dezember)",
    quelle: "gesetze-im-internet.de/ustg_1980/__19.html (Stand-Hinweis oben auf der Seite beachten)",
    wo: "werte.js → KLEINUNTERNEHMER: Werte prüfen, dann geprueft_bis hochzählen",
    geprueft: (j) => KLEINUNTERNEHMER.geprueft_bis >= j,
    faellig: (j) => `${j}-01-01`,
  },
  {
    id: "voranmeldung",
    titel: "Regeln Voranmeldung (§ 18 UStG: Grenzen, Neugründer, Fristen)",
    erscheint: "nur bei Gesetzesänderung – meist im Jahressteuergesetz (Dezember)",
    quelle: "gesetze-im-internet.de/ustg_1980/__18.html",
    wo: "werte.js → VORANMELDUNG: Werte prüfen (besonders neugruender_ausgesetzt), dann geprueft_bis hochzählen",
    geprueft: (j) => VORANMELDUNG.geprueft_bis >= j,
    faellig: (j) => `${j}-01-01`,
  },
  {
    id: "rechnungen",
    titel: "Rechnungen: Pflichtangaben, Kleinbetrag 250 €, E-Rechnungs-Übergang (§§ 14, 27 Abs. 38 UStG, §§ 33, 34a UStDV)",
    erscheint: "nur bei Gesetzesänderung – meist im Jahressteuergesetz (Dezember)",
    quelle: "gesetze-im-internet.de/ustg_1980/__14.html, __27.html (Abs. 38), ustdv_1980/__33.html, __34a.html",
    wo: "werte.js → RECHNUNGEN: Werte prüfen, dann geprueft_bis hochzählen; Prüfregeln in rechnungen.js",
    geprueft: (j) => RECHNUNGEN.geprueft_bis >= j,
    faellig: (j) => `${j}-01-01`,
  },
  {
    id: "geschenke",
    titel: "Grenze für Geschenke an Geschäftspartner (§ 4 Abs. 5 Nr. 1 EStG)",
    erscheint: "nur bei Gesetzesänderung – meist im Jahressteuergesetz (Dezember)",
    quelle: "gesetze-im-internet.de/estg/__4.html (Absatz 5 Satz 1 Nr. 1 und Satz 2)",
    wo: "werte.js → GESCHENKE: Grenze prüfen, dann geprueft_bis hochzählen",
    geprueft: (j) => GESCHENKE.geprueft_bis >= j,
    faellig: (j) => `${j}-01-01`,
  },
  {
    id: "verein",
    titel: "Gemeinnützige Vereine: Grenze wirtschaftlicher Geschäftsbetrieb (§ 64 Abs. 3 AO), zeitnahe Mittelverwendung (§ 55 Abs. 1 Nr. 5 AO), Übungsleiter- und Ehrenamtspauschale (§ 3 Nr. 26/26a EStG)",
    erscheint: "nur bei Gesetzesänderung – meist im Jahressteuergesetz (Dezember)",
    quelle: "gesetze-im-internet.de/ao_1977/__64.html und __55.html, estg/__3.html (Nr. 26, 26a); was als Einnahme zählt: AEAO zu § 64 Abs. 3 (ao.bundesfinanzministerium.de)",
    wo: "werte.js → VEREIN: Werte prüfen, dann geprueft_bis hochzählen; Ausnahmen in sphaeren.js (GRENZE_OHNE)",
    geprueft: (j) => VEREIN.geprueft_bis >= j,
    faellig: (j) => `${j}-01-01`,
  },
];

/** So viele Tage vor der Fälligkeit erinnert der Test schon („bald“). */
export const ERINNERN_TAGE_VORHER = 60;

/**
 * Was ist an den Jahreswerten zu tun? `heute` als ISO-Datum.
 * Geprüft werden das Vorjahr, das laufende und das nächste Jahr (ab ERSTES_JAHR).
 * @returns {{ ueberfaellig: {id, titel, jahr, faellig}[], bald: {id, titel, jahr, faellig}[] }}
 */
export function jahreswerteStand(heute) {
  const j0 = Number(heute.slice(0, 4));
  const tag = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const ueberfaellig = [], bald = [];
  for (const jahr of [j0 - 1, j0, j0 + 1]) {
    if (jahr < ERSTES_JAHR) continue;
    for (const w of JAHRESWERTE) {
      if (w.geprueft(jahr)) continue;
      const f = w.faellig(jahr);
      const eintrag = { id: w.id, titel: w.titel, jahr, faellig: f, erscheint: w.erscheint, quelle: w.quelle.replace("{jahr}", jahr), wo: w.wo };
      if (heute >= f) ueberfaellig.push(eintrag);
      else if ((tag(f) - tag(heute)) / 86_400_000 <= ERINNERN_TAGE_VORHER) bald.push(eintrag);
    }
  }
  return { ueberfaellig, bald };
}
