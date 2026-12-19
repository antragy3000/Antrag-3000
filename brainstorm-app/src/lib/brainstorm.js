// Datenmodell von Brainstorm 3000 – reine Logik ohne Fenster und ohne
// Tresor, darum mit `npm test` prüfbar.
//
// Eine ORGANISATION (Gruppe, Haus oder „nur ich“) ist eine eigene,
// verschlüsselte Tresor-Datei. Darin stehen ihre PROJEKTE, jedes mit seinen
// BLÄTTERN (Tafel, Moodboard, Zeitplan). Den Inhalt der Blätter bringen die
// nächsten Schritte (ab B1).
//
// Grundregeln (wie in Dispo 3000):
// - Jeder Eintrag hat eine zufällige Kennung (id).
// - Alle Funktionen geben NEUE Daten zurück und ändern die alten nicht. So
//   wird erst gespeichert und dann angezeigt (aendern() in App.svelte).
// - „format“ und „version“ stehen von Anfang an darin: So erkennt eine
//   spätere Programmversion alte Daten und kann sie gezielt ergänzen.
// - Datenstufe: alles Stufe 1, bleibt also nur auf diesem Computer.

export const FORMAT = "brainstorm-organisation";
export const FORMAT_VERSION = 1;
export const NAME_MAX = 80;

/** Arten von Blättern: wie der Reiter heißt, wenn die Vorlage nichts sagt. */
export const BLATT_ARTEN = { tafel: "Ideen", moodboard: "Moodboard", zeitplan: "Zeitplan" };

/** Vorlagen für neue Projekte. */
export const VORLAGEN = [
  { wert: "buehne", name: "Bühnenprojekt", text: "Tafel, Moodboard und Zeitplan, alle leer", blaetter: ["tafel", "moodboard", "zeitplan"] },
  { wert: "tafel", name: "Nur eine Tafel", text: "Für eine schnelle Ideenrunde", blaetter: ["tafel"] },
];

/** Neue zufällige Kennung (16 Zeichen, a–z0–9). */
export function neueId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join("");
}

/** Name bereinigen: Leerraum zusammenfassen, Länge begrenzen. */
export const nameBereinigen = (name) => String(name ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

/**
 * Namen prüfen (Organisation oder Projekt). Gleiche Namen sind verboten,
 * sonst wüsste man in der Auswahl nicht, welcher welcher ist; Groß- und
 * Kleinschreibung zählt dabei nicht.
 * @param {{id: string, name: string}[]} liste
 * @param {{leer: string, schon: (name: string) => string}} texte
 * @returns {{ fehler: string, name: string }}
 */
export function namePruefen(name, liste, eigeneId, texte) {
  const roh = String(name ?? "").replace(/\s+/g, " ").trim();
  if (!roh) return { fehler: texte.leer, name: "" };
  if (roh.length > NAME_MAX) return { fehler: `Der Name ist zu lang (höchstens ${NAME_MAX} Zeichen).`, name: roh };
  const klein = (s) => s.toLocaleLowerCase("de");
  const gleich = liste.find((e) => e.id !== eigeneId && klein(e.name) === klein(roh));
  return { fehler: gleich ? texte.schon(gleich) : "", name: roh };
}

/** Grundgerüst einer neuen Organisation. */
export function neueOrganisation(name, jetzt, appVersion) {
  return { format: FORMAT, version: FORMAT_VERSION, name: nameBereinigen(name), angelegt_am: jetzt, app_version: appVersion, projekte: [] };
}

/** Daten aus dem Tresor prüfen und um fehlende Felder ergänzen. */
export function normalisieren(daten) {
  if (!daten || typeof daten !== "object" || daten.format !== FORMAT) throw new Error("Diese Datei gehört nicht zu Brainstorm 3000.");
  if (!Number.isInteger(daten.version) || daten.version > FORMAT_VERSION) {
    throw new Error("Diese Daten stammen aus einer neueren Version. Bitte Brainstorm 3000 aktualisieren.");
  }
  return { ...daten, name: nameBereinigen(daten.name) || "Ohne Namen", projekte: Array.isArray(daten.projekte) ? daten.projekte : [] };
}

// ---- Projekte --------------------------------------------------------------

export const projektNamePruefen = (daten, name, eigeneId = null) =>
  namePruefen(name, daten.projekte, eigeneId, {
    leer: "Bitte gib dem Projekt einen Namen. Ein Arbeitstitel genügt.",
    schon: (p) => `Es gibt schon ein Projekt „${p.name}“${p.archiviert ? " im Archiv" : ""}.`,
  });

/** Neues Projekt anlegen. -> { daten, id } */
export function projektAnlegen(daten, name, vorlage, jetzt) {
  const n = projektNamePruefen(daten, name);
  if (n.fehler) throw new Error(n.fehler);
  const v = VORLAGEN.find((x) => x.wert === vorlage);
  if (!v) throw new Error("Diese Vorlage gibt es nicht.");
  const projekt = {
    id: neueId(),
    name: n.name,
    angelegt_am: jetzt,
    geaendert_am: jetzt,
    archiviert: false,
    blaetter: v.blaetter.map((art) => ({ id: neueId(), art, name: BLATT_ARTEN[art] })),
  };
  return { daten: { ...daten, projekte: [...daten.projekte, projekt] }, id: projekt.id };
}

function projektErsetzen(daten, id, fn) {
  if (!daten.projekte.some((p) => p.id === id)) throw new Error("Dieses Projekt gibt es nicht mehr.");
  return { ...daten, projekte: daten.projekte.map((p) => (p.id === id ? fn(p) : p)) };
}

export function projektUmbenennen(daten, id, name, jetzt) {
  const n = projektNamePruefen(daten, name, id);
  if (n.fehler) throw new Error(n.fehler);
  return projektErsetzen(daten, id, (p) => ({ ...p, name: n.name, geaendert_am: jetzt }));
}

/** Ins Archiv legen oder zurückholen. „Zuletzt geändert“ bleibt, wie es war. */
export const projektArchivieren = (daten, id, archiviert) => projektErsetzen(daten, id, (p) => ({ ...p, archiviert }));

export function projektLoeschen(daten, id) {
  if (!daten.projekte.some((p) => p.id === id)) throw new Error("Dieses Projekt gibt es nicht mehr.");
  return { ...daten, projekte: daten.projekte.filter((p) => p.id !== id) };
}

/** Projekte für die Übersicht: zuletzt geänderte zuerst. */
export const projektListe = (daten, archiviert = false) =>
  daten.projekte.filter((p) => !!p.archiviert === archiviert).sort((a, b) => b.geaendert_am.localeCompare(a.geaendert_am) || a.name.localeCompare(b.name, "de"));

/** Zeitpunkt in Worten: „heute, 11:20“, „gestern, 18:05“, „3. Dezember“, „3. Dezember 2025“. */
export function wannText(iso, jetzt = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unbekannt";
  const uhr = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const gestern = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() - 1);
  if (d.toDateString() === jetzt.toDateString()) return `heute, ${uhr}`;
  if (d.toDateString() === gestern.toDateString()) return `gestern, ${uhr}`;
  return d.toLocaleDateString("de-DE", { day: "numeric", month: "long", ...(d.getFullYear() === jetzt.getFullYear() ? {} : { year: "numeric" }) });
}
