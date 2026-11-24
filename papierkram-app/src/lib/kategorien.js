// ============================================================
// Kategorien: "Wofür war das Geld?" in Alltagssprache.
//
// Die IDs (z. B. "honorar_ein") werden in jeder Buchung gespeichert und
// sind darum FEST: nie umbenennen oder löschen, sonst passen alte
// Buchungen nicht mehr. Titel und Hilfetexte dürfen sich ändern.
//
// `euer`: In welche Zeile der Anlage EÜR gehört eine Ausgabe? (Schlüssel aus
// ANLAGE_EUER in werte.js; seit P8, am Vordruck 2026 geprüft.) Einnahmen
// ordnet euer.js nach der Umsatzsteuer-Art zu, nicht nach der Kategorie.
// `pruefen`: Hinweis, warum die Zuordnung nur ein Vorschlag ist.
// DATEV-Konten (SKR03/04) und eigene Kategorien kommen später – jede eigene
// Kategorie braucht dann auch eine solche Zuordnung.
// ============================================================

/** nur: wenn gesetzt, gibt es die Kategorie nur für diese Rechtsformen. */
export const KATEGORIEN = [
  // ---- Einnahmen ----
  { id: "honorar_ein", richtung: "einnahme", titel: "Honorare und Gagen", hilfe: "Bezahlung für deine künstlerische Arbeit: Auftritte, Aufträge, Workshops." },
  { id: "werkverkauf", richtung: "einnahme", titel: "Verkauf von Werken", hilfe: "Bilder, Objekte, Tonträger, Bücher, Merch." },
  { id: "eintritt", richtung: "einnahme", titel: "Eintritt und Abendkasse" },
  { id: "lizenzen", richtung: "einnahme", titel: "Lizenzen und Tantiemen", hilfe: "Z. B. GEMA, VG Wort, VG Bild-Kunst, Nutzungsrechte." },
  { id: "zuschuss", richtung: "einnahme", titel: "Förderungen und Zuschüsse", hilfe: "Geld von Förderern, Stiftungen, Stadt oder Land für ein Projekt." },
  { id: "preis", richtung: "einnahme", titel: "Preise und Stipendien" },
  { id: "mitgliedsbeitrag", richtung: "einnahme", titel: "Mitgliedsbeiträge", nur: ["verein"] },
  { id: "spende", richtung: "einnahme", titel: "Spenden", nur: ["verein"] },
  { id: "ust_erstattung", richtung: "einnahme", titel: "Umsatzsteuer-Erstattung vom Finanzamt" },
  { id: "sonstige_ein", richtung: "einnahme", titel: "Sonstige Einnahmen" },

  // ---- Ausgaben ----
  { id: "honorar_aus", richtung: "ausgabe", euer: "fremdleistungen", titel: "Honorare an andere", hilfe: "Bezahlung an Mitwirkende, Technik, Grafik usw." },
  { id: "material", richtung: "ausgabe", euer: "waren", titel: "Material und Ausstattung", hilfe: "Farben, Stoffe, Holz, Requisiten, Verbrauchsmaterial." },
  { id: "technik", richtung: "ausgabe", euer: "gwg", titel: "Technik und Geräte", hilfe: "Kleinere Anschaffungen. Teure Geräte werden über mehrere Jahre verteilt – das kommt in einer späteren Etappe." },
  { id: "raum", richtung: "ausgabe", euer: "miete", titel: "Miete für Räume", hilfe: "Atelier, Probenraum, Veranstaltungsort." },
  { id: "reise", richtung: "ausgabe", euer: "fahrtkosten", pruefen: "Übernachtungen gehören in Zeile 45 (Übernachtungs- und Reisenebenkosten). Steckt in dieser Summe eine Übernachtung, trag sie dort ein und zieh sie hier ab.", titel: "Reisen und Fahrten", hilfe: "Bahn, Auto, Übernachtung bei Gastspielen und Terminen." },
  { id: "werbung", richtung: "ausgabe", euer: "werbung", titel: "Werbung und Druck", hilfe: "Plakate, Flyer, Anzeigen, Website." },
  { id: "kommunikation", richtung: "ausgabe", euer: "telekommunikation", titel: "Telefon und Internet" },
  { id: "software", richtung: "ausgabe", euer: "edv", titel: "Software und Abos" },
  { id: "buero", richtung: "ausgabe", euer: "arbeitsmittel", titel: "Büro, Porto, Fachliteratur" },
  { id: "fortbildung", richtung: "ausgabe", euer: "fortbildung", titel: "Fortbildung" },
  { id: "versicherung", richtung: "ausgabe", euer: "beitraege", titel: "Versicherungen (beruflich)" },
  { id: "beitraege_aus", richtung: "ausgabe", euer: "beitraege", titel: "Beiträge an Verbände" },
  { id: "gebuehren", richtung: "ausgabe", euer: "beitraege", titel: "Gebühren", hilfe: "Z. B. GEMA für eine Veranstaltung, Genehmigungen." },
  { id: "bank", richtung: "ausgabe", euer: "uebrige", titel: "Kontoführung und Bankgebühren" },
  { id: "verpflegung", richtung: "ausgabe", euer: "uebrige", pruefen: "Ob Essen für Mitwirkende voll abziehbar ist oder wie eine Bewirtung nur zu 70 %, hängt vom Einzelfall ab – im Zweifel Steuerberatung fragen.", titel: "Catering und Verpflegung", hilfe: "Essen und Getränke für Mitwirkende bei Proben, Aufbau und Vorstellungen oder fürs Publikum. Essen mit Geschäftspartner:innen gehört zu „Bewirtung“." },
  { id: "bewirtung", richtung: "ausgabe", euer: "bewirtung", titel: "Bewirtung", hilfe: "Essen mit Geschäftspartner:innen. Dafür gelten besondere Regeln – Anlass und Gäste im Text notieren. Catering für dein Team gehört zu „Catering und Verpflegung“." },
  { id: "ksk_abgabe", richtung: "ausgabe", euer: "beitraege", titel: "Künstlersozialabgabe" },
  { id: "ust_zahlung", richtung: "ausgabe", euer: "ust_gezahlt", titel: "Umsatzsteuer ans Finanzamt" },
  { id: "sonstige_aus", richtung: "ausgabe", euer: "uebrige", titel: "Sonstige Ausgaben" },
];

const NACH_ID = Object.fromEntries(KATEGORIEN.map((k) => [k.id, k]));

/** Kategorien für eine Richtung, passend zur Rechtsform. */
export function kategorienFuer(richtung, rechtsform) {
  return KATEGORIEN.filter((k) => k.richtung === richtung && (!k.nur || k.nur.includes(rechtsform)));
}

export function kategorie(id) {
  return NACH_ID[id] ?? null;
}

export function kategorieTitel(id) {
  return NACH_ID[id]?.titel ?? id ?? "";
}
