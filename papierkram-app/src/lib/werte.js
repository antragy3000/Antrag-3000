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
};

/**
 * Amtliche Vordrucke der Umsatzsteuer-Voranmeldung je Jahr.
 * `geprueft`: ob die Feldnummern am Original-Vordruck geprüft sind.
 */
export const VORDRUCKE = {
  2026: {
    quelle: "BMF-Schreiben vom 29.12.2025, Vordruck USt 1 A 2026",
    geprueft: false, // Original-PDF am 24.11.2026 nicht abrufbar – Nummern aus Sekundärquellen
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
