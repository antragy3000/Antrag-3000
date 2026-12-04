// Bausteine (Fragebogen „Dispo an dich anpassen“, F1): Welche Bereiche zeigt
// Dispo für diese Organisation? Ziel: Wer nur Proben plant, soll nicht von
// Gastspielen, Honoraren und Handy-Links erschlagen werden.
//
// Grundregeln (vom Nutzer festgelegt am 04.12.2026):
// - Es geht NUR um die Anzeige. Warnungen, Senden ans Team, Einarbeiten,
//   Abholen laufen immer weiter – egal, was ausgeblendet ist.
// - Sichtbar ist ein Bereich, wenn er gewählt ist ODER schon Einträge hat
//   (B1). WARUM: Sonst sähe es aus, als wären Daten weg – oder es liefe auf
//   dem Server etwas weiter (ein Handy-Link), das man nicht mehr sieht.
//   Das wird jedes Mal neu ABGELEITET, nicht gespeichert: Kommt über das
//   Team ein Gastspiel dazu, erscheint der Bereich von selbst.
// - Fehlt die Auswahl (alte Daten, Sicherungen, beigetretene Organisation),
//   zeigt Dispo alles wie bisher. Keine Umstellung nötig.
// - Gespeichert in daten.anzeige: je Organisation, verschlüsselt, Stufe 1.
//   Geht nie ans Team (stufen.js teilt nur, was dort ausdrücklich steht).

export const BAUSTEINE = [
  {
    id: "vorstellungen",
    name: "Vorstellungen & Spielplan",
    text: "Öffentlicher Spielplan für Website und Presse, Übersicht der nächsten Vorstellungen.",
    seiten: ["spielplan"],
  },
  {
    id: "gastspiele",
    name: "Gastspiele & Tourneen",
    text: "Reisen an fremde Orte bündeln, mit Gastspiel-Mappe als PDF.",
    seiten: ["gastspiele"],
  },
  {
    id: "mitwirkende",
    name: "Links für Mitwirkende",
    text: "Mitwirkende sehen ihre Termine am Handy, melden Abwesenheiten und schicken Abendberichte (Eingang).",
    seiten: ["links", "eingang"],
  },
  {
    id: "berichte",
    name: "Berichte",
    text: "Proben- und Abendberichte schreiben und als PDF weitergeben.",
    seiten: ["berichte"],
  },
  {
    id: "geld",
    name: "Honorare & Gagen",
    text: "Honorare von Mitwirkenden und Gagen für Gastspiele festhalten.",
    seiten: ["honorare"],
  },
  {
    id: "versionen",
    name: "Versionen",
    text: "Plan-Varianten anlegen, vergleichen und eine davon übernehmen.",
    seiten: ["versionen"],
  },
  {
    id: "zeitraeume",
    name: "Zeiträume",
    text: "Spielzeiten, Probenphasen oder Projekte als Rahmen für die Planung.",
    seiten: ["zeitraeume"],
  },
  {
    id: "team",
    name: "Gemeinsam planen",
    text: "Mit mehreren Planungs-Computern am selben Plan arbeiten (Ende-zu-Ende-verschlüsselt).",
    seiten: [],
  },
];

const IDS = new Set(BAUSTEINE.map((b) => b.id));
const liste = (daten, l) => (Array.isArray(daten?.[l]) ? daten[l] : []);

// Wie viele Einträge hat ein Bereich schon? (0 = keine)
// Archivierte zählen mit: Auch sie sind Daten, die man wiederfinden will.
export function eintraege(daten, id) {
  const termine = liste(daten, "termine");
  switch (id) {
    case "vorstellungen":
      return termine.filter((t) => t.art === "vorstellung").length;
    case "gastspiele":
      return liste(daten, "gastspiele").length || termine.filter((t) => t.gastspiel_id).length;
    case "mitwirkende":
      return liste(daten, "weblinks").length + liste(daten, "anfragen").length + liste(daten, "berichte_eingang").length;
    case "berichte":
      return liste(daten, "berichte").length;
    case "geld":
      return liste(daten, "honorare").length + liste(daten, "gagen").length + liste(daten, "quittungen").length;
    case "versionen":
      return liste(daten, "versionen").length;
    case "zeitraeume":
      return liste(daten, "zeitraeume").length;
    case "team":
      return daten?.team ? 1 : 0;
    default:
      return 0;
  }
}

// Hat der Nutzer den Bereich gewählt? Ohne Auswahl: ja (alles wie bisher).
// Unbekannte Bausteine (aus einer neueren Version) gelten ebenfalls als an.
export function gewaehlt(daten, id) {
  const a = daten?.anzeige?.bausteine;
  if (!a || typeof a !== "object") return true;
  return a[id] !== false;
}

/** Wird der Bereich angezeigt? Gewählt ODER schon Einträge. */
export const sichtbar = (daten, id) => gewaehlt(daten, id) || eintraege(daten, id) > 0;

/** "an" | "aus" | "aus_mit_daten" (abgewählt, bleibt aber wegen Einträgen sichtbar) */
export function zustand(daten, id) {
  if (gewaehlt(daten, id)) return "an";
  return eintraege(daten, id) > 0 ? "aus_mit_daten" : "aus";
}

// Zu welchem Baustein gehört eine Seite? (null = Grundstock, immer da)
const SEITE_ZU = new Map(BAUSTEINE.flatMap((b) => b.seiten.map((s) => [s, b.id])));
export const bausteinVonSeite = (seite) => SEITE_ZU.get(seite) ?? null;

/** Ist eine Seite sichtbar? Seiten des Grundstocks immer. */
export function seiteSichtbar(daten, seite) {
  const b = bausteinVonSeite(seite);
  return b === null || sichtbar(daten, b);
}

/** Wurde für diese Organisation schon gewählt? (für den Fragebogen, F2) */
export const gefragt = (daten) => !!(daten?.anzeige && typeof daten.anzeige === "object" && daten.anzeige.bausteine);

// Auswahl setzen. Nur bekannte Bausteine, nur ja/nein. Was nicht genannt
// ist, bleibt wie es war (bzw. an, wenn noch nie gewählt wurde).
export function waehlen(daten, auswahl) {
  const vorher = gefragt(daten) ? daten.anzeige.bausteine : {};
  const bausteine = {};
  for (const b of BAUSTEINE) {
    const neu = auswahl?.[b.id];
    bausteine[b.id] = typeof neu === "boolean" ? neu : vorher[b.id] !== false;
  }
  return { ...daten, anzeige: { ...(daten.anzeige ?? {}), bausteine } };
}

/** Einen Baustein an- oder abschalten. */
export function umschalten(daten, id, an) {
  if (!IDS.has(id)) throw new Error("Diesen Bereich gibt es nicht.");
  return waehlen(daten, { [id]: !!an });
}

// Text für „aus, aber Einträge da“ in den Einstellungen.
export function mitDatenText(daten, id) {
  const n = eintraege(daten, id);
  if (id === "team") return "bleibt sichtbar, solange diese Planung mit einem Team verbunden ist";
  return `bleibt sichtbar, weil schon ${n === 1 ? "ein Eintrag" : `${n} Einträge`} da ${n === 1 ? "ist" : "sind"}`;
}

// Für Strg+Z: Ein alter Plan-Stand kommt zurück, die Auswahl bleibt die
// aktuelle. WARUM: Umschalten ist kein Planen (nicht im Verlauf) – sonst
// tauchte nach Strg+Z plötzlich ein eben ausgeblendeter Bereich wieder auf.
export function mitAktuellerAnzeige(vorher, jetzt) {
  const neu = { ...vorher };
  if (jetzt?.anzeige !== undefined) neu.anzeige = jetzt.anzeige;
  else delete neu.anzeige;
  return neu;
}
