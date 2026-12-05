// Felder des Sammel-Formulars und Aufbau des Formular-Words.
//
// Das Word entsteht aus dem Sammel-Formular und landet im PROJEKT-
// Ordner – bewusst OHNE Stammdaten und OHNE Kostenfinanzplan, damit
// diese sensiblen Daten nicht unverschlüsselt in der Datei stehen.
// WAS im Word steht, ist Anwendungslogik (hier im Frontend); Rust
// setzt die fertigen Abschnitte nur noch in eine .docx-Datei um.

// Felder des Sammel-Formulars: [Schlüssel, Beschriftung, Eingabetyp]
// Kosten und Finanzierung haben eine eigene Funktion: den
// Kostenfinanzplan (Bereich "Kostenplan", kfp.js).
export const FORMULAR_FELDER = [
  ["projekttitel", "Projekttitel", "input"],
  ["kurzbeschreibung", "Kurzbeschreibung", "textarea"],
  ["beschreibung", "Ausführliche Projektbeschreibung", "textarea"],
  ["ziele", "Ziele und Zielgruppe", "textarea"],
  ["zeitraum", "Zeitraum (von – bis)", "input"],
  ["ort", "Durchführungsort(e)", "input"],
  ["beteiligte", "Beteiligte / Mitwirkende / Partner*innen", "textarea"],
];

export function leeresFormular() {
  /** @type {Record<string, any>} */
  const f = {};
  for (const [key] of FORMULAR_FELDER) f[key] = "";
  // Ausgewählter Projektzeitraum ("JJJJ-MM-TT" oder ""). Der Text in
  // „zeitraum“ bleibt, was im Antrag steht; diese beiden Daten lesen
  // Papierkram und Dispo (uebergabe.js zeitraumDaten). Stehen nicht in
  // FORMULAR_FELDER, weil sie kein eigener Text im Word/PDF sind.
  f.zeitraumVon = "";
  f.zeitraumBis = "";
  // Benutzerdefinierte Zusatzfelder (pro Projekt frei erweiterbar).
  // Liste von { id, beschriftung, typ: "input"|"textarea", wert }.
  f._eigeneFelder = [];
  return f;
}

// Baut aus dem Sammel-Formular die Abschnitte für das Word im
// Projektordner. Enthält nur die Projektangaben aus dem Formular –
// keine Stammdaten, kein KFP.
export function formularWordBauen(formular, projektName = "") {
  const heute = new Date().toLocaleDateString("de-DE");

  const warnhinweis =
    `AUTOMATISCH ERZEUGT – Antrag 3000, ${heute}\n` +
    `Verbindliche Quelle ist die App (verschlüsselter Tresor).\n` +
    `Änderungen in dieser Word-Datei werden NICHT in die App übernommen.\n` +
    `Diese Datei enthält weder Stammdaten noch Kostenfinanzplan.`;

  const titel =
    (formular.projekttitel || "").trim() ||
    (projektName ? `Projektbeschrieb – ${projektName}` : "Projektbeschrieb");

  const abschnitte = [];
  for (const [key, beschriftung] of FORMULAR_FELDER) {
    if (key === "projekttitel") continue; // steht schon im Titel
    const wert = (formular[key] || "").trim();
    if (wert) abschnitte.push({ ueberschrift: beschriftung, absaetze: [wert] });
  }

  // Benutzerdefinierte Zusatzfelder anhaengen (Feldname wird zur Ueberschrift).
  for (const feld of formular._eigeneFelder ?? []) {
    const ueberschrift = (feld.beschriftung || "").trim();
    const wert = (feld.wert || "").trim();
    if (ueberschrift && wert) abschnitte.push({ ueberschrift, absaetze: [wert] });
  }

  return { titel, warnhinweis, abschnitte };
}
