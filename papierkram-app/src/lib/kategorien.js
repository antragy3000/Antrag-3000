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
// `alt`: nur noch für alte Buchungen – für neue nicht mehr wählbar (P8b:
// „Reisen und Fahrten“ wurde in Fahrten und Übernachtung aufgeteilt, weil
// die Anlage EÜR sie in verschiedene Zeilen will).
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
  { id: "getraenke", richtung: "einnahme", titel: "Verkauf von Speisen und Getränken", hilfe: "Z. B. Bar oder Kuchen bei einer Veranstaltung. Gehört bei gemeinnützigen Vereinen immer zum wirtschaftlichen Geschäftsbetrieb (§ 68 Nr. 7 AO).", nur: ["verein"] },
  { id: "sponsoring", richtung: "einnahme", titel: "Werbung und Sponsoring", hilfe: "Geld von Firmen, für die der Verein wirbt – z. B. Logo auf dem Plakat, Anzeige im Programmheft.", nur: ["verein"] },
  { id: "zinsen", richtung: "einnahme", titel: "Zinsen", hilfe: "Zinsen auf dem Vereinskonto oder aus Geldanlagen.", nur: ["verein"] },
  { id: "ust_erstattung", richtung: "einnahme", titel: "Umsatzsteuer-Erstattung vom Finanzamt" },
  { id: "anlage_verkauf", richtung: "einnahme", titel: "Verkauf von Geräten aus dem Geschäft", hilfe: "Wenn du ein Gerät verkaufst, das du für deine Arbeit gekauft hast (z. B. die alte Kamera). Bei Geräten über 800 € trägst du auf der Seite EÜR im Anlagenverzeichnis ein, dass es verkauft ist." },
  { id: "sonstige_ein", richtung: "einnahme", titel: "Sonstige Einnahmen" },

  // ---- Ausgaben ----
  { id: "honorar_aus", richtung: "ausgabe", euer: "fremdleistungen", titel: "Honorare an andere", hilfe: "Bezahlung an Mitwirkende, Technik, Grafik usw." },
  { id: "material", richtung: "ausgabe", euer: "waren", titel: "Material und Ausstattung", hilfe: "Farben, Stoffe, Holz, Requisiten, Verbrauchsmaterial." },
  { id: "technik", richtung: "ausgabe", euer: "gwg", titel: "Technik und Geräte", hilfe: "Geräte, Instrumente, Computer, Werkzeug. Bis 800 € (ohne Umsatzsteuer) zählt der ganze Preis sofort. Teurere Geräte verteilt Papierkram über mehrere Jahre – das richtest du auf der Seite EÜR im Anlagenverzeichnis ein. Kaufst du mehrere Teile, buche jedes einzeln." },
  { id: "raum", richtung: "ausgabe", euer: "miete", titel: "Miete für Räume", hilfe: "Atelier, Probenraum, Veranstaltungsort." },
  { id: "fahrten", richtung: "ausgabe", euer: "fahrtkosten", titel: "Fahrten", hilfe: "Bahn, Bus, Flug, Taxi, Mietwagen, Carsharing zu Gastspielen und Terminen. Fahrten mit deinem privaten Auto buchst du nicht hier (keine Tankquittungen) – die rechnest du mit 0,30 € pro Kilometer ab, das kommt in einer der nächsten Etappen." },
  { id: "uebernachtung", richtung: "ausgabe", euer: "reisenebenkosten", titel: "Übernachtung und Reisenebenkosten", hilfe: "Hotel, Pension, Gepäck, Parken bei Gastspielen und Terminen. Essen auf Reisen gehört nicht hierher." },
  { id: "reise", alt: true, richtung: "ausgabe", euer: "fahrtkosten", pruefen: "Übernachtungen gehören in Zeile 45 (Übernachtungs- und Reisenebenkosten). Steckt in dieser Summe eine Übernachtung, trag sie dort ein und zieh sie hier ab.", titel: "Reisen und Fahrten (alt)", hilfe: "Nur noch für alte Buchungen. Neu: „Fahrten“ oder „Übernachtung und Reisenebenkosten“." },
  { id: "werbung", richtung: "ausgabe", euer: "werbung", titel: "Werbung und Druck", hilfe: "Plakate, Flyer, Anzeigen, Website." },
  { id: "kommunikation", richtung: "ausgabe", euer: "telekommunikation", titel: "Telefon und Internet" },
  { id: "software", richtung: "ausgabe", euer: "edv", titel: "Software und Abos" },
  { id: "buero", richtung: "ausgabe", euer: "arbeitsmittel", titel: "Büro, Porto, Fachliteratur" },
  { id: "fortbildung", richtung: "ausgabe", euer: "fortbildung", titel: "Fortbildung" },
  { id: "steuerberatung", richtung: "ausgabe", euer: "beratung", titel: "Steuerberatung, Buchhaltung, Rechtsberatung", hilfe: "Z. B. Steuerberater:in, Lohnsteuerhilfe, Anwält:in, Buchhaltungs-Programm-Service." },
  { id: "versicherung", richtung: "ausgabe", euer: "beitraege", titel: "Versicherungen (beruflich)" },
  { id: "beitraege_aus", richtung: "ausgabe", euer: "beitraege", titel: "Beiträge an Verbände" },
  { id: "gebuehren", richtung: "ausgabe", euer: "beitraege", titel: "Gebühren", hilfe: "Z. B. GEMA für eine Veranstaltung, Genehmigungen." },
  { id: "bank", richtung: "ausgabe", euer: "uebrige", titel: "Kontoführung und Bankgebühren" },
  { id: "verpflegung", richtung: "ausgabe", euer: "uebrige", pruefen: "Ob Essen für Mitwirkende voll abziehbar ist oder wie eine Bewirtung nur zu 70 %, hängt vom Einzelfall ab – im Zweifel Steuerberatung fragen.", titel: "Catering und Verpflegung", hilfe: "Essen und Getränke für Mitwirkende bei Proben, Aufbau und Vorstellungen oder fürs Publikum. Essen mit Geschäftspartner:innen gehört zu „Bewirtung“." },
  { id: "bewirtung", richtung: "ausgabe", euer: "bewirtung", titel: "Bewirtung", hilfe: "Essen mit Geschäftspartner:innen. Dafür gelten besondere Regeln – Anlass und Gäste im Text notieren. Catering für dein Team gehört zu „Catering und Verpflegung“." },
  { id: "geschenke", richtung: "ausgabe", euer: "geschenke", pruefen: "Papierkram prüft jede Buchung einzeln gegen die 50-€-Grenze. Bekommt eine Person im Jahr mehrere Geschenke, zählen sie zusammen – liegen sie zusammen über 50 €, ist alles nicht abziehbar. Bitte nachrechnen.", titel: "Geschenke an Geschäftspartner", hilfe: "Z. B. Blumen für die Veranstalterin, Wein für den Kurator. Schreib den Namen der beschenkten Person in den Text. Abziehbar nur bis 50 € pro Person und Jahr (ohne Umsatzsteuer). Geschenke an dein Team gehören nicht hierher." },
  { id: "ksk_abgabe", richtung: "ausgabe", euer: "beitraege", titel: "Künstlersozialabgabe" },
  { id: "ust_zahlung", richtung: "ausgabe", euer: "ust_gezahlt", titel: "Umsatzsteuer ans Finanzamt" },
  { id: "sonstige_aus", richtung: "ausgabe", euer: "uebrige", titel: "Sonstige Ausgaben" },
];

const NACH_ID = Object.fromEntries(KATEGORIEN.map((k) => [k.id, k]));

/** Kategorien für eine NEUE Buchung: passend zu Richtung und Rechtsform, ohne alte. */
export function kategorienFuer(richtung, rechtsform) {
  return KATEGORIEN.filter((k) => k.richtung === richtung && !k.alt && (!k.nur || k.nur.includes(rechtsform)));
}

export function kategorie(id) {
  return NACH_ID[id] ?? null;
}

export function kategorieTitel(id) {
  return NACH_ID[id]?.titel ?? id ?? "";
}
