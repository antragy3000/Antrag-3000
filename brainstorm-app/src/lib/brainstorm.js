// Datenmodell von Brainstorm 3000 – reine Logik ohne Fenster und ohne
// Tresor, darum mit `npm test` prüfbar.
//
// Eine ORGANISATION (Gruppe, Haus oder „nur ich“) ist eine eigene,
// verschlüsselte Tresor-Datei. Darin stehen ihre PROJEKTE, jedes mit seinen
// BLÄTTERN (Tafel, Moodboard, Zeitplan). Ein Blatt hat dazu `inhalt` (siehe
// tafel.js, moodboard.js, zeitplan.js), `vorschau` für die Übersicht und
// `bilder` (Kennungen der Bilder darauf; die Bilder selbst sind eigene Dateien,
// bildlager.js). Personen und Räume gelten fürs ganze Projekt und stehen in
// `leute` (leute.js).
//
// Grundregeln (wie in Dispo 3000):
// - Jeder Eintrag hat eine zufällige Kennung (id).
// - Alle Funktionen geben NEUE Daten zurück und ändern die alten nicht. So
//   wird erst gespeichert und dann angezeigt (aendern() in App.svelte).
// - „format“ und „version“ stehen von Anfang an darin: So erkennt eine
//   spätere Programmversion alte Daten und kann sie gezielt ergänzen.
// - Datenstufe: alles Stufe 1, bleibt also nur auf diesem Computer.

import { neueId } from "./kennung.js";
import { tafelMitRahmen } from "./tafel.js";

export const FORMAT = "brainstorm-organisation";
export const FORMAT_VERSION = 1;
export const NAME_MAX = 80;

/** Arten von Blättern: wie der Reiter heißt, wenn die Vorlage nichts sagt. */
export const BLATT_ARTEN = { tafel: "Ideen", moodboard: "Moodboard", zeitplan: "Zeitplan" };
export const artBekannt = (art) => typeof art === "string" && Object.hasOwn(BLATT_ARTEN, art);
/** So viele Blätter lassen sich in einem Projekt anlegen. */
export const BLAETTER_ANLEGEN_MAX = 50;

/** Vorlagen für neue Projekte. */
export const VORLAGEN = [
  { wert: "buehne", name: "Bühnenprojekt", text: "Tafel, Moodboard und Zeitplan, alle leer", blaetter: ["tafel", "moodboard", "zeitplan"] },
  { wert: "tafel", name: "Nur eine Tafel", text: "Mit drei Rahmen: Ideen, Fragen, Nächste Schritte", blaetter: ["tafel"], rahmen: ["Ideen", "Fragen", "Nächste Schritte"] },
];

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
  return { ...daten, name: nameBereinigen(daten.name) || "Ohne Namen", projekte: Array.isArray(daten.projekte) ? daten.projekte.map(jetztBekannte) : [] };
}

/**
 * Blätter, die eine ältere Fassung nur aufbewahrt hat (`unbekannt`, siehe
 * abgleich.js), nach dem Update an ihren Platz unter den Blättern stellen.
 */
function jetztBekannte(p) {
  if (!p?.unbekannt?.some((b) => artBekannt(b.art))) return p;
  const { unbekannt, ...rest } = p, blaetter = [...p.blaetter], bleibt = [];
  for (const u of unbekannt) {
    const { nach, ...b } = u;
    if (artBekannt(b.art)) blaetter.splice(blaetter.findIndex((x) => x.id === nach) + 1, 0, b);
    else bleibt.push(u);
  }
  return { ...rest, blaetter, ...(bleibt.length ? { unbekannt: bleibt } : {}) };
}

/**
 * Kennungen aller Bilder, die irgendwo vorkommen. Was hier fehlt, wird beim
 * nächsten Öffnen gelöscht. Jede Blatt-Art mit Bildern muss sie darum in
 * `bilder` eintragen.
 */
export const bilderIn = (daten) => new Set(daten.projekte.flatMap((p) => [...p.blaetter, ...(p.unbekannt ?? [])].flatMap((b) => b.bilder ?? [])));

/** Schlüssel für die Bilddateien: 32 zufällige Bytes als Hex. Einmal angelegt, bleibt er für immer. */
export function mitBildSchluessel(daten) {
  if (daten.bildschluessel) return daten;
  const b = crypto.getRandomValues(new Uint8Array(32));
  return { ...daten, bildschluessel: Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("") };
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
    blaetter: v.blaetter.map((art) => ({ id: neueId(), art, name: BLATT_ARTEN[art], ...(art === "tafel" && v.rahmen ? tafelMitRahmen(v.rahmen) : {}) })),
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

// ---- Blätter ---------------------------------------------------------------

export const blattNamePruefen = (projekt, name, eigeneId = null) =>
  namePruefen(name, projekt.blaetter, eigeneId, {
    leer: "Bitte gib dem Blatt einen Namen.",
    schon: (b) => `Es gibt in diesem Projekt schon ein Blatt „${b.name}“.`,
  });

/** Arten, die man dazunehmen kann. */
export const BLATT_DAZU = [
  { wert: "tafel", name: "Tafel", text: "freie Fläche für Zettel, Pfeile und Zeichnungen" },
  { wert: "moodboard", name: "Moodboard", text: "Bilder, Farben, Stimmungen" },
  { wert: "zeitplan", name: "Zeitplan", text: "Phasen und Termine" },
];

/** Freier Name für ein neues Blatt: „Moodboard“, dann „Moodboard 2“ … */
export function blattNameVorschlag(projekt, art) {
  const name = BLATT_DAZU.find((a) => a.wert === art)?.name ?? "Blatt";
  const namen = Array.from({ length: projekt.blaetter.length + 1 }, (_, i) => (i ? `${name} ${i + 1}` : name));
  return namen.find((n) => !blattNamePruefen(projekt, n).fehler); // einer mehr als Blätter da sind, also ist immer einer frei
}

/** Neues leeres Blatt ans Projekt hängen. -> { daten, id } */
export function blattDazu(daten, projektId, art, name, jetzt) {
  if (!BLATT_DAZU.some((a) => a.wert === art)) throw new Error("Diese Art von Blatt gibt es nicht.");
  const id = neueId();
  const neu = projektErsetzen(daten, projektId, (p) => {
    if (p.blaetter.length + (p.unbekannt?.length ?? 0) >= BLAETTER_ANLEGEN_MAX) throw new Error(`Mehr als ${BLAETTER_ANLEGEN_MAX} Blätter gehen in einem Projekt nicht.`);
    const n = blattNamePruefen(p, name);
    if (n.fehler) throw new Error(n.fehler);
    return { ...p, geaendert_am: jetzt, blaetter: [...p.blaetter, { id, art, name: n.name }] };
  });
  return { daten: neu, id };
}

/** Anstelle einer Blatt-Kennung: Personen und Räume des Projekts. */
export const LEUTE = "leute";

/** Felder eines Blatts ändern, z. B. {name} oder {inhalt, vorschau}. */
export function blattAendern(daten, projektId, blattId, felder, jetzt) {
  if (blattId === LEUTE) return projektErsetzen(daten, projektId, (p) => ({ ...p, geaendert_am: jetzt, leute: { inhalt: felder.inhalt } }));
  return projektErsetzen(daten, projektId, (p) => {
    const alt = p.blaetter.find((b) => b.id === blattId);
    if (!alt) throw new Error("Dieses Blatt gibt es nicht mehr.");
    const neu = { ...alt, ...felder };
    if ("name" in felder) {
      const n = blattNamePruefen(p, felder.name, blattId);
      if (n.fehler) throw new Error(n.fehler);
      neu.name = n.name;
    }
    return { ...p, geaendert_am: jetzt, blaetter: p.blaetter.map((b) => (b === alt ? neu : b)) };
  });
}

/** Blatt mit seinem Inhalt löschen. Das letzte bleibt immer. */
export function blattLoeschen(daten, projektId, blattId, jetzt) {
  return projektErsetzen(daten, projektId, (p) => {
    if (p.blaetter.length < 2) throw new Error("Ein Projekt braucht mindestens ein Blatt.");
    return { ...p, geaendert_am: jetzt, blaetter: p.blaetter.filter((b) => b.id !== blattId) };
  });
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
