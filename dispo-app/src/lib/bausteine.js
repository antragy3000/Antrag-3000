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

// Grundstock: Seiten, die immer da sind. Steht so auch im Fragebogen und in
// den Einstellungen. WARUM als Liste: Der Test vergleicht sie mit dem Menü –
// eine neue Seite muss hier ODER bei einem Baustein stehen, sonst schlägt er
// fehl. So wird beim Ausblenden keine neue Seite mehr vergessen.
export const GRUNDSTOCK = [
  { seite: "uebersicht", name: "Übersicht" },
  { seite: "woche", name: "Woche" },
  { seite: "personenplan", name: "Personenplan" },
  { seite: "termine", name: "Termine" },
  { seite: "produktionen", name: "Produktionen" },
  { seite: "spielstaetten", name: "Spielstätten & Räume" },
  { seite: "personen", name: "Personen" },
  { seite: "versand", name: "Pläne & Versand" },
  { seite: "sicherung", name: "Sicherung" },
  { seite: "einstellungen", name: "Einstellungen" },
];
export const IMMER_DA = GRUNDSTOCK.map((g) => g.name).join(", ");

export const BAUSTEINE = [
  {
    id: "probeplan",
    name: "Probeplan",
    text: "Den Ablauf einer Probe in Blöcke teilen: welche Szene wann, und wer dafür gebraucht wird.",
    seiten: ["probeplan"],
  },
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
    text: "Mitwirkende sehen ihre Termine am Handy, sagen zu oder ab, melden Abwesenheiten, buchen Räume und schicken Abendberichte (Eingang).",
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
    case "probeplan":
      // Szenen zählen mit: Sie stehen bei der Produktion und sind nur für den Probeplan da.
      return liste(daten, "probeplaene").length + liste(daten, "produktionen").reduce((n, p) => n + liste(p, "szenen").length, 0);
    case "vorstellungen":
      return termine.filter((t) => t.art === "vorstellung").length;
    case "gastspiele":
      return liste(daten, "gastspiele").length || termine.filter((t) => t.gastspiel_id).length;
    case "mitwirkende":
      return liste(daten, "weblinks").length + liste(daten, "anfragen").length + liste(daten, "berichte_eingang").length + liste(daten, "vorschlaege").length + liste(daten, "umfragen").length + liste(daten, "buchungen").length;
    case "berichte":
      return liste(daten, "berichte").length;
    case "geld":
      return liste(daten, "honorare").length + liste(daten, "gagen").length + liste(daten, "quittungen").length;
    case "versionen":
      return liste(daten, "versionen").length;
    case "zeitraeume":
      // Projekte aus Antrag 3000 (D5-5) brauchen die Seite zum Übernehmen.
      return liste(daten, "zeitraeume").length + (daten?.antrag_eingang?.projekte?.length ? 1 : 0);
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

// Die Links für Mitwirkende laufen über die Team-Verbindung (Einstellungen ›
// Team). Ohne die Karte käme man mit den Links nie bis zum Server.
const linksBrauchenTeam = (daten, id) => id === "team" && sichtbar(daten, "mitwirkende");

/** Wird der Bereich angezeigt? Gewählt ODER schon Einträge ODER ein anderer Bereich braucht ihn. */
export const sichtbar = (daten, id) => gewaehlt(daten, id) || eintraege(daten, id) > 0 || linksBrauchenTeam(daten, id);

/** "an" | "aus" | "aus_mit_daten" (abgewählt, bleibt aber trotzdem sichtbar – warum, sagt mitDatenText) */
export function zustand(daten, id) {
  if (gewaehlt(daten, id)) return "an";
  return sichtbar(daten, id) ? "aus_mit_daten" : "aus";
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
// vorlage (optional): welche Vorlage im Fragebogen gewählt war – nur
// bekannte; "" löscht sie (eigene Auswahl ohne Vorlage).
export function waehlen(daten, auswahl, vorlage = undefined) {
  const vorher = gefragt(daten) ? daten.anzeige.bausteine : {};
  const bausteine = {};
  for (const b of BAUSTEINE) {
    const neu = auswahl?.[b.id];
    bausteine[b.id] = typeof neu === "boolean" ? neu : vorher[b.id] !== false;
  }
  const anzeige = { ...(gefragt(daten) ? daten.anzeige : {}), bausteine };
  if (vorlage !== undefined) {
    if (VORLAGEN.some((v) => v.id === vorlage)) anzeige.vorlage = vorlage;
    else delete anzeige.vorlage;
  }
  return { ...daten, anzeige };
}

/** Welche Vorlage war gewählt? ("" = keine) */
export const vorlageVon = (daten) => (gefragt(daten) && typeof daten.anzeige.vorlage === "string" ? daten.anzeige.vorlage : "");

/** Einen Baustein an- oder abschalten. */
export function umschalten(daten, id, an) {
  if (!IDS.has(id)) throw new Error("Diesen Bereich gibt es nicht.");
  return waehlen(daten, { [id]: !!an });
}

// Text für „aus, aber trotzdem sichtbar“ in den Einstellungen.
export function mitDatenText(daten, id) {
  let n = eintraege(daten, id);
  if (id === "team") return daten?.team ? "bleibt sichtbar, solange diese Planung mit einem Team verbunden ist" : "bleibt sichtbar, weil die Links für Mitwirkende die Team-Verbindung brauchen";
  if (id === "zeitraeume") {
    // Projekte aus Antrag 3000 (D5-5) zählen als ein „Eintrag“ – hier ehrlich sagen, warum.
    n = liste(daten, "zeitraeume").length;
    if (!n) return "bleibt sichtbar, solange Projekte aus Antrag 3000 zum Übernehmen da sind";
  }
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

// ---- Fragebogen (F2) ----
// Erste Frage „Was beschreibt euch am besten?“ füllt die Kästchen vor;
// danach lässt sich jedes einzeln ändern.
const alle = (an) => Object.fromEntries(BAUSTEINE.map((b) => [b.id, an]));
export const VORLAGEN = [
  {
    id: "frei",
    name: "Freie Gruppe oder einzelnes Projekt",
    text: "Proben und Vorstellungen, ein kleines Team, Honorare im Blick.",
    bausteine: { ...alle(false), probeplan: true, vorstellungen: true, geld: true },
  },
  {
    id: "tournee",
    name: "Tourneeproduktion",
    text: "Viel unterwegs: Gastspiele, Reisen, Abendberichte, Gagen.",
    bausteine: { ...alle(true), probeplan: false, versionen: false, zeitraeume: false, team: false },
  },
  {
    // Festival ohne eigenes Haus, das selbst zu Gast ist (gemietete Spielorte)
    // und nur Gastspiele zeigt. Vom Nutzer gewünscht am 04.12.2026. Die
    // eigentliche Gastgeber-Seite („Gruppe kommt zu uns“) kommt mit D6 –
    // darum wird die Vorlage mitgespeichert, damit D6 sie erkennen kann.
    id: "festival",
    name: "Unabhängiges Festival",
    text: "Ohne eigenes Haus, selbst zu Gast an gemieteten Spielorten – im Programm nur Gastspiele.",
    bausteine: { ...alle(true), probeplan: false, versionen: false },
  },
  {
    id: "haus",
    name: "Haus mit eigenem Spielplan",
    text: "Mehrere Produktionen, Spielzeiten, Links für Mitwirkende, mehrere Planende.",
    bausteine: { ...alle(true), gastspiele: false },
  },
  {
    id: "proben",
    name: "Nur Proben planen",
    text: "Nur das Nötigste: Woche, Termine, Personen, Räume – und der Probeplan.",
    bausteine: { ...alle(false), probeplan: true },
  },
  {
    id: "alles",
    name: "Weiß ich noch nicht – alles zeigen",
    text: "Alles bleibt sichtbar. Ausblenden kannst du später.",
    bausteine: alle(true),
  },
];

/** Alles zeigen (und nicht mehr fragen). */
export const allesZeigen = (daten) => waehlen(daten, alle(true));

/** Aktuelle Auswahl als {id: true/false} – Startwert für den Fragebogen. */
export const auswahlVon = (daten) => Object.fromEntries(BAUSTEINE.map((b) => [b.id, gewaehlt(daten, b.id)]));

// Ganz neue (leere) Organisation? Dann öffnet sich der Fragebogen von
// selbst. Bestehende bekommen stattdessen eine Karte auf der Übersicht –
// wer schon plant, soll nicht von einem Fenster überrascht werden.
export function istLeer(daten) {
  return Object.values(daten ?? {}).every((w) => !Array.isArray(w) || w.length === 0);
}

/** Soll der Fragebogen sich von selbst öffnen? */
export const vonSelbstFragen = (daten) => !gefragt(daten) && istLeer(daten);

// ---- Einzelne Felder in Fenstern (F3) ----
// Ein Feld, das zu einem ausgeblendeten Bereich gehört, verschwindet aus
// dem Fenster – AUSSER es steht schon etwas darin. WARUM: Sonst wäre ein
// eingetragener Wert unsichtbar, aber noch da (z. B. ein Ticketlink, der im
// Spielplan auftaucht, ohne dass man ihn sieht).
export const feldZeigen = (daten, id, wert) => sichtbar(daten, id) || hatInhalt(wert);

/** Steht irgendwo etwas drin? (Text, Zahl, ja, Listen-Eintrag – auch verschachtelt) */
export function hatInhalt(w) {
  if (w === null || w === undefined || w === false) return false;
  if (typeof w === "string") return w.trim() !== "";
  if (typeof w === "number" || w === true) return true;
  if (Array.isArray(w)) return w.some(hatInhalt);
  if (typeof w === "object") return Object.values(w).some(hatInhalt);
  return false;
}
