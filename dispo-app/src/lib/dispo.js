// Datenmodell von Dispo 3000 – reine Logik ohne Fenster und ohne Tresor,
// darum mit `npm test` pruefbar.
//
// Eine ORGANISATION (Gruppe, Haus oder Festival-Team) ist eine eigene,
// verschluesselte Tresor-Datei. In D0 steht darin nur das Noetigste; ab D1
// kommen Zeitraeume, Produktionen, Spielstaetten, Personen und Termine dazu.
// WARUM schon jetzt "format" und "version": So erkennt eine spaetere
// Programmversion alte Daten und kann sie gezielt ergaenzen (normalisieren),
// statt an fehlenden Feldern zu scheitern.

import { leerSpielstaette, leerVorstellung, raumMerkmaleUebertragen } from "./publikum.js";
import { leerVorOrt, besetzungArt } from "./bestand.js";
import { richtungGueltig } from "./gastspiele.js";
import { verbindungenNormalisieren } from "./verbindungen.js";
import { eingangNormalisieren, verknuepfungPruefen } from "./antragEingang.js";
import { fristenNormalisieren } from "./fristen.js";
import { normalisieren as benachrichtigungenNormalisieren } from "./benachrichtigung.js";
import { normalisieren as buchungenNormalisieren } from "./buchungen.js";
import { umstellen as briefkastenUmstellen } from "./briefkastenListe.js";

export const FORMAT = "dispo-organisation";
// Version 1 = D0 (nur Name). Version 2 = D1a (Bestand: Zeiträume, Personen,
// Spielstätten, Produktionen). Version 3 = D1c (Termine, Gruppen in
// Produktionen, Terminserien; D1e ergänzt die Liste "quittungen" = als
// „bewusst so“ bestätigte Warnungen, ohne Versionssprung; D2c die Liste
// "berichte" = Proben- und Abendberichte, ebenfalls ohne; D2d die Liste
// "gastspiele", D2e die Listen "honorare" und "gagen", D2f die Liste "versionen" – alle ebenfalls ohne). Ältere Daten
// werden beim Öffnen ergänzt.
export const FORMAT_VERSION = 3;
const LISTEN = ["zeitraeume", "personen", "spielstaetten", "produktionen", "termine", "serien", "quittungen", "berichte", "gastspiele", "honorare", "gagen", "versionen", "weblinks", "briefkaesten", "anfragen", "berichte_eingang", "vorschlaege", "probeplaene", "versand", "personengruppen", "raumsperren", "buchungen"];
export const NAME_MAX = 80;

/** Name bereinigen: Leerraum zusammenfassen, Laenge begrenzen. */
export function nameBereinigen(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
}

/** Fehlertext fuer einen ungueltigen Namen, sonst "". */
export function namePruefen(name) {
  return nameBereinigen(name) ? "" : "Bitte gib deiner Gruppe oder deinem Haus einen Namen.";
}

/** Grundgeruest einer neuen Organisation. */
export function neueOrganisation(name, jetzt, appVersion) {
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    name: nameBereinigen(name),
    angelegt_am: jetzt,
    app_version: appVersion,
    zeitraeume: [],
    personen: [],
    spielstaetten: [],
    produktionen: [],
    termine: [],
    serien: [],
    quittungen: [],
    berichte: [],
    gastspiele: [],
    honorare: [],
    gagen: [],
    versionen: [],
    weblinks: [], // Links für Mitwirkende (D3, weblinks.js)
    briefkaesten: [], // Schlüssel für Abendberichte vom Handy (W5/D3b-5, briefkastenListe.js)
    anfragen: [], // Verfügbarkeit anfragen (W4, anfragen.js)
    berichte_eingang: [], // Abendberichte vom Handy (W5-4, berichtEingang.js)
    vorschlaege: [], // Termin vorschlagen + Zusagen einholen (vorschlaege.js)
    probeplaene: [], // Ablauf von Proben in Blöcken (PP1, probeplan.js) – Stufe 2, Block-Notiz Stufe 1
    versand: [], // „Zuletzt verschickt“ (S4, versandListe.js) – Stufe 1
    personengruppen: [], // eigene Gruppen fürs Verschicken (H3a, personengruppen.js) – Stufe 1
    raumsperren: [], // Räume, die zeitweise nicht nutzbar sind (RL2, raeume.js) – Stufe 2
    buchungen: [], // Raumbuchungen vom Handy (R4, buchungen.js) – Kopie vom Server, bleibt auf diesem Computer
    foerderfristen: [], // Fristen aus Antrag 3000 (D5-6a, fristen.js) – abgeleitet
  };
}

// Bis D2f gab es die Abteilung „Regie & Dramaturgie“, jetzt sind es zwei.
// Wer drin war, steht danach in beiden (niemand fällt aus einer Einladung
// heraus) – wer nur eins macht, nimmt bei der Person das andere Häkchen ab.
const ALT_REGIE = "Regie & Dramaturgie";
const abteilungenNeu = (liste) => (Array.isArray(liste) ? liste.flatMap((a) => (a === ALT_REGIE ? ["Regie", "Dramaturgie"] : [a])) : []);
const beteiligteNeu = (liste) =>
  Array.isArray(liste)
    ? liste.flatMap((e) => (e?.typ === "abteilung" && e.abteilung === ALT_REGIE ? [{ typ: "abteilung", abteilung: "Regie" }, { typ: "abteilung", abteilung: "Dramaturgie" }] : [e]))
    : [];
const termineNeu = (liste) => (Array.isArray(liste) ? liste.map((x) => (x && typeof x === "object" ? { ...x, beteiligte: beteiligteNeu(x.beteiligte) } : x)) : liste);

/**
 * Daten aus dem Tresor pruefen und um fehlende Felder ergaenzen.
 * Fremde oder zu neue Dateien werden abgelehnt, nie still "repariert".
 */
export function normalisieren(daten) {
  if (!daten || typeof daten !== "object" || daten.format !== FORMAT) {
    throw new Error("Diese Datei gehört nicht zu Dispo 3000.");
  }
  if (!Number.isInteger(daten.version) || daten.version > FORMAT_VERSION) {
    throw new Error("Diese Daten stammen aus einer neueren Dispo-Version. Bitte Dispo 3000 aktualisieren.");
  }
  // briefkasten (bis D3b-5 ein Feld) -> briefkaesten (Liste), samt Kennung an den Links.
  const neu = { ...briefkastenUmstellen(daten), version: FORMAT_VERSION, name: nameBereinigen(daten.name) || "Ohne Namen" };
  // Ab Version 2: Listen des Bestands (fehlen in D0-Daten).
  for (const l of LISTEN) if (!Array.isArray(neu[l])) neu[l] = [];
  neu.spielstaetten = neu.spielstaetten.map((s) =>
    raumMerkmaleUebertragen({
      ...s,
      raeume: (Array.isArray(s.raeume) ? s.raeume : []).map((r) => ({ ...r, merkmale: Array.isArray(r.merkmale) ? r.merkmale : [] })), // Merkmale je Raum ab D2f
      barrierefrei: s.barrierefrei && typeof s.barrierefrei === "object" ? s.barrierefrei : leerSpielstaette(), // ab D2a
      vor_ort: s.vor_ort && typeof s.vor_ort === "object" ? s.vor_ort : leerVorOrt(), // ab D2d
    }),
  );
  neu.raumsperren = neu.raumsperren.filter((s) => s && typeof s === "object" && ["id", "raum_id", "von_datum", "bis_datum"].every((f) => typeof s[f] === "string")); // ab RL2
  neu.buchungen = buchungenNormalisieren(neu.buchungen); // ab R4
  neu.produktionen = neu.produktionen.map((p) => ({
    ...p,
    besetzung: (Array.isArray(p.besetzung) ? p.besetzung : []).map((z) => ({ ...z, art: besetzungArt(z, neu.personen) })), // art ab Paket 4
    gruppen: Array.isArray(p.gruppen) ? p.gruppen : [], // ab Version 3
    szenen: Array.isArray(p.szenen) ? p.szenen : [], // Szenen für den Probeplan (PP1, 11.12.2026)
    inhaltshinweise: Array.isArray(p.inhaltshinweise) ? p.inhaltshinweise : [], // ab D2a
    ticketlink: typeof p.ticketlink === "string" ? p.ticketlink : "", // ab D2b
  }));
  neu.termine = neu.termine.map((t) => ({
    ...t,
    beteiligte: beteiligteNeu(t.beteiligte),
    barrierefrei: t.barrierefrei && typeof t.barrierefrei === "object" ? t.barrierefrei : leerVorstellung(), // ab D2a
    oeffentlich: t.oeffentlich !== false, // ab D2b
    gastspiel_id: t.gastspiel_id ?? null, // ab D2d
    abendspielleitung_id: t.abendspielleitung_id ?? null, // ab 29.11.2026
  }));
  neu.gastspiele = neu.gastspiele.map((g) => ({ ...g, richtung: richtungGueltig(g.richtung) })); // ab D2e
  neu.personen = neu.personen.map((p) => ({
    ...p,
    kontakt: p.kontakt && typeof p.kontakt === "object" ? p.kontakt : { email: "", telefon: "" },
    sperrtermine: Array.isArray(p.sperrtermine) ? p.sperrtermine : [], // ab D1e-2
    abteilungen: abteilungenNeu(p.abteilungen),
  }));
  // Kopplung mit Antrag 3000 (D5-3, Stufe 1): nur gültige Einträge behalten.
  // Fehlt das Feld, bleibt es weg (gibt es erst nach dem ersten Koppeln).
  if ("verbindungen" in neu) neu.verbindungen = verbindungenNormalisieren(neu.verbindungen);
  // Projekte aus Antrag 3000 (D5-5, Stufe 1): Unbrauchbares fällt still weg –
  // ein Fehler hier darf das Öffnen des Tresors nie verhindern.
  if ("antrag_eingang" in neu) {
    const e = eingangNormalisieren(neu.antrag_eingang);
    if (e) neu.antrag_eingang = e;
    else delete neu.antrag_eingang;
  }
  // Schalter für Benachrichtigungen (Push A1, Stufe 1). Fehlt das Feld, sind
  // alle an – darum bleibt es weg, bis jemand etwas umschaltet.
  if ("benachrichtigungen" in neu) neu.benachrichtigungen = benachrichtigungenNormalisieren(neu.benachrichtigungen);
  // Förderfristen aus Antrag 3000 (D5-6a): abgeleitete Liste, nur gültige Einträge.
  neu.foerderfristen = fristenNormalisieren(neu.foerderfristen);
  neu.zeitraeume = neu.zeitraeume.map((z) => {
    if (!z || typeof z !== "object" || !("antrag" in z)) return z;
    const { antrag, ...rest } = z;
    const a = verknuepfungPruefen(antrag);
    return a ? { ...rest, antrag: a } : rest;
  });
  // Versionen tragen eigene Kopien der Termine (und den gemerkten Stand).
  neu.versionen = neu.versionen.map((v) => (v && typeof v === "object" ? { ...v, termine: termineNeu(v.termine), basis: termineNeu(v.basis) } : v));
  return neu;
}
