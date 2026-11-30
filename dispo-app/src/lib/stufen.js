// Datenstufen von Dispo 3000 (D3a) – welche Angabe darf wohin?
//
// Dispo teilt jede Angabe einer von drei Stufen zu (CLAUDE.md, Grundprinzip 4):
//   Stufe 1 – nur dieser Rechner: Honorare, Gagen, Verträge, interne Notizen,
//             Probenberichte, Einstellungen … verlässt das Gerät NIE.
//   Stufe 2 – team-verschlüsselt: Kontakte, Abwesenheitsgründe, Entwürfe,
//             Versionen, Gastspiel-Angaben, Abendberichte. Darf später auf den
//             Server, aber nur als verschlüsselter Block (das macht nicht diese
//             Datei, sondern ein späterer Schritt mit dem Team-Schlüssel).
//   Stufe 3 – für den Server lesbar: feste Termine, Orte, Rufnamen, Rollen,
//             öffentliche Barrierefreiheit. Daraus entstehen
//             Web-Link und Kalender-Abo. Dazu die Link-Meldung (linkMeldung):
//             je Link nur Kennungen, „gültig bis“ und Fingerabdrücke.
//
// WARUM eine Positivliste: Hier steht für jede Stufe ausdrücklich, welche
// Felder hinein dürfen. Alles, was hier nicht steht – auch jedes Feld, das
// künftig dazukommt – fehlt in beiden Paketen und ist damit automatisch
// Stufe 1. Wer ein neues Feld teilen will, muss es bewusst hier eintragen.
// Der Wächter-Test (tests/stufen-test.mjs) prüft das bei jedem `npm test`.
//
// WARUM nur „auswählen“, nie „kopieren und dann löschen“: Würden wir ein
// Objekt kopieren und Geheimes herausstreichen, käme ein neues Feld ungefragt
// mit. Darum wird jedes Paket Feld für Feld neu zusammengebaut.
//
// Diese Datei sendet nichts und verschlüsselt nichts – sie baut nur die
// beiden Pakete. Alles, was später über das Netz geht, MUSS hier entstehen.

/**
 * Schema-Sprache der Positivliste:
 *   feld: true      -> einfacher Wert (Text, Zahl, ja/nein, leer) oder eine
 *                      Liste solcher Werte. Objekte werden NICHT mitgenommen.
 *   feld: { … }     -> Unterobjekt, wieder nur die genannten Felder.
 *   feld: [{ … }]   -> Liste von Objekten, jedes nur mit den genannten Feldern.
 */
import { beteiligteAufloesen } from "./termine.js";

const einfach = (v) => v === null || ["string", "number", "boolean"].includes(typeof v);

function waehlen(quelle, schema) {
  if (!quelle || typeof quelle !== "object" || Array.isArray(quelle)) return null;
  const raus = {};
  for (const [feld, regel] of Object.entries(schema)) {
    if (!Object.hasOwn(quelle, feld)) continue;
    const v = quelle[feld];
    if (regel === true) {
      if (einfach(v)) raus[feld] = v;
      else if (Array.isArray(v)) raus[feld] = v.filter(einfach);
    } else if (Array.isArray(regel)) {
      raus[feld] = Array.isArray(v) ? v.map((x) => waehlen(x, regel[0])).filter(Boolean) : [];
    } else {
      const unter = waehlen(v, regel);
      if (unter) raus[feld] = unter;
    }
  }
  return raus;
}
const alle = (liste, schema) => (Array.isArray(liste) ? liste.map((x) => waehlen(x, schema)).filter(Boolean) : []);

// ---- Stufe 3: für den Server lesbar ------------------------------------------

// Ein Termin, wie ihn Mitwirkende sehen dürfen. „hinweis“ ist der „Hinweis für
// Mitwirkende“ (steht auch auf der gedruckten Dispo); „notiz“ ist intern und
// fehlt darum. Die Serie fehlt ebenfalls (Serien bleiben vorerst Stufe 1).
const TERMIN = {
  id: true,
  art: true,
  titel: true,
  datum: true,
  von: true,
  bis: true,
  status: true,
  produktion_id: true,
  raum_id: true,
  gastspiel_id: true, // nur die Kennung – das Gastspiel selbst ist Stufe 2
  // Wer den Abend leitet (nur die Kennung). Freigegeben vom Nutzer am
  // 30.11.2026: Die Person soll im Web-Link sehen, dass sie den Abend leitet.
  abendspielleitung_id: true,
  hinweis: true,
  oeffentlich: true,
  beteiligte: [{ typ: true, produktion_id: true, gruppe_id: true, abteilung: true, person_id: true }],
  barrierefrei: { angebote: true, sprachen: true, uebertitel: true, tastfuehrung: true },
};

/**
 * Termin im Stufe-3-Paket: zusätzlich `personen` = Kennungen aller Personen,
 * die dabei sind (aus Besetzung, Gruppen, Abteilungen aufgelöst – hier in
 * Dispo, damit der Server diese Regeln nicht nachbauen muss). Daraus baut der
 * Server später die Ansicht EINER Person für ihren Link.
 */
const TERMIN_3 = { ...TERMIN, personen: true };

const PERSON_3 = {
  id: true,
  rufname: true,
  abteilungen: true,
  archiviert: true,
  // Sperrtermine (wann jemand nicht kann) fehlen hier bewusst: Vorsichtig
  // erst einmal Stufe 2. Freigeben ginge später mit einer Zeile – vom Server
  // zurückholen ginge nicht.
};

// Orte mit Adresse stehen im Web-Link; die Barrierefreiheit ist öffentlich
// (sie steht auch im öffentlichen Spielplan, samt Ansprechperson dafür).
// Kontakte „vor Ort“ (Haustechnik, Laden) sind Stufe 2.
const SPIELSTAETTE_3 = {
  id: true,
  name: true,
  adresse: true,
  archiviert: true,
  raeume: [{ id: true, name: true, kapazitaet: true, rollstuhl: true, begleitung: true, merkmale: true, archiviert: true }],
  barrierefrei: { merkmale: true, anfahrt: true, kontakt: { name: true, telefon: true, email: true } },
};

const PRODUKTION_3 = {
  id: true,
  titel: true,
  dauer_min: true,
  pause_min: true,
  ticketlink: true,
  archiviert: true,
  inhaltshinweise: [{ id: true, art: true, text: true, zeitpunkt: true }],
  besetzung: [{ id: true, art: true, rolle: true, person_id: true }],
  gruppen: [{ id: true, name: true, rollen: true }],
};

/**
 * Die Form des ganzen Stufe-3-Pakets. Der Server prüft jedes hochgeladene
 * Paket ein zweites Mal gegen genau diese Liste (server/api/src/
 * dispo_stufe3_schema.json) und lehnt alles Unbekannte ab. Ein Test sorgt
 * dafür, dass beide Listen gleich bleiben.
 */
export const STUFE3_SCHEMA = {
  format: true,
  version: true,
  name: true,
  personen: [PERSON_3],
  spielstaetten: [SPIELSTAETTE_3],
  produktionen: [PRODUKTION_3],
  termine: [TERMIN_3],
};

export const STUFE3_FORMAT = "dispo-stufe3";
export const STUFE2_FORMAT = "dispo-stufe2";
export const PAKET_VERSION = 1;

/**
 * Stufe-3-Paket: alles, was der Server lesen darf. Termine NUR aus dem
 * gültigen Plan und NUR mit Status „fest“ – Entwürfe, Abgesagtes und alles
 * aus Versionen bleibt draußen.
 */
export function stufe3Paket(daten) {
  return {
    format: STUFE3_FORMAT,
    version: PAKET_VERSION,
    name: typeof daten?.name === "string" ? daten.name : "",
    personen: alle(daten?.personen, PERSON_3),
    spielstaetten: alle(daten?.spielstaetten, SPIELSTAETTE_3),
    produktionen: alle(daten?.produktionen, PRODUKTION_3),
    termine: alle(
      (daten?.termine ?? []).filter((t) => t?.status === "fest").map((t) => ({ ...t, personen: beteiligtePersonen(daten, t) })),
      TERMIN_3,
    ),
  };
}

/** Kennungen der beteiligten Personen eines Termins (kaputte Daten -> leer). */
function beteiligtePersonen(daten, t) {
  try {
    return beteiligteAufloesen(daten, Array.isArray(t?.beteiligte) ? t.beteiligte : []).personen.map((p) => p.id);
  } catch {
    return [];
  }
}

// ---- Stufe 2: team-verschlüsselt ---------------------------------------------
//
// Form: NUR die Stufe-2-Angaben, je Eintrag mit seiner Kennung (id). Die
// Stufe-3-Angaben derselben Person/Spielstätte stehen schon im Stufe-3-Paket;
// ein Planungsrechner legt beides später übereinander. So steht nichts doppelt.
// Ausnahme: Termine, die nicht „fest“ sind (Entwürfe, Abgesagtes), und Termine
// in Versionen kommen vollständig hierher, weil sie in Stufe 3 gar nicht stehen.

const PERSON_2 = {
  id: true,
  name: true, // voller Name – brauchen Planende für Mappen und Listen
  kontakt: { email: true, telefon: true },
  // quelle/weich (W4b-2): aus welcher Anfrage, und ob nur „vielleicht“.
  // Ohne „weich“ würde ein anderes Planungsgerät „vielleicht“ als hartes
  // „kann nicht“ sehen.
  sperrtermine: [{ id: true, von_datum: true, bis_datum: true, ganztags: true, von: true, bis: true, grund: true, quelle: true, weich: true }],
};

const SPIELSTAETTE_2 = {
  id: true,
  vor_ort: { name: true, telefon: true, email: true, technik: true, laden: true },
};

// Gastspiele ohne „notiz“ (intern, Stufe 1). Die Gage hängt in daten.gagen
// und ist Stufe 1.
const GASTSPIEL_2 = {
  id: true,
  name: true,
  richtung: true,
  produktion_id: true,
  spielstaette_id: true,
  archiviert: true,
  kontakt: { name: true, rolle: true, telefon: true, email: true },
  unterkunft: { name: true, adresse: true, telefon: true, hinweise: true },
  anreise: true,
  rider: true,
};

const VERSION_2 = {
  id: true,
  name: true,
  grundlage: true,
  angelegt_am: true,
  status: true,
  archiviert: true,
  ausschnitt: { von: true, bis: true, produktionen: true, raeume: true },
  basis: [TERMIN],
  termine: [TERMIN],
};

// Nur Abendberichte – Probenberichte (mit Abwesenden) bleiben Stufe 1.
const ABENDBERICHT_2 = {
  id: true,
  termin_id: true,
  art: true,
  geaendert_am: true,
  einlass: true,
  beginn: true,
  pause_von: true,
  pause_bis: true,
  ende: true,
  zuschauer: true,
  rollstuhl: true,
  quelle: true,
  keine_vorkommnisse: true,
  vorkommnisse: true,
};

// ---- Link-Meldung (Web-Link W2) ---------------------------------------------

// Diese Felder – und NUR diese – gehen je Link an den Server. Die Schlüssel
// selbst (seite_schluessel, kalender_schluessel) sind Stufe 1: Wer sie hat,
// sieht die Termine der Person. Der Server bekommt nur ihre Fingerabdrücke
// (SHA-256) und kann damit später prüfen, ob ein Link echt ist – aber aus
// einem Fingerabdruck lässt sich der Schlüssel nicht zurückrechnen.
export const LINK_MELDUNG = ["link_id", "person_id", "seite_hash", "kalender_hash", "gueltig_bis"];

/**
 * Link-Meldung bauen. offen = Links aus weblinks.ungemeldet,
 * fingerabdruck = async (text) -> 64 Zeichen Hex (team.sha256Hex).
 * -> { melden: [{link_id, person_id, seite_hash, kalender_hash, gueltig_bis}],
 *      sperren: [link_id …] }
 */
export async function linkMeldung(offen, fingerabdruck) {
  const melden = [];
  const sperren = [];
  for (const l of offen ?? []) {
    if (!l || typeof l.id !== "string") continue;
    if (l.gesperrt_am) {
      sperren.push(l.id);
      continue;
    }
    const werte = {
      link_id: l.id,
      person_id: l.person_id,
      seite_hash: await fingerabdruck(l.seite_schluessel),
      kalender_hash: await fingerabdruck(l.kalender_schluessel),
      gueltig_bis: l.gueltig_bis,
    };
    melden.push(Object.fromEntries(LINK_MELDUNG.map((f) => [f, einfach(werte[f]) ? werte[f] : null])));
  }
  return { melden, sperren };
}

// ---- Anfrage-Meldung (Verfügbarkeit anfragen, W4) ---------------------------

// Diese Felder – und NUR diese – gehen je Anfrage an den Server: Zeitraum,
// Frist, ganze Tage oder Halbtage, wer gefragt ist und wer Ansprechperson ist
// (nur Kennungen; den Rufnamen kennt der Server schon aus dem Stufe-3-Paket).
// Sperrtermine und ihre Gründe stehen nirgends darin: Mitwirkende sehen auf
// dem Handy nur, was sie selbst geantwortet haben.
export const ANFRAGE_MELDUNG = ["anfrage_id", "von_datum", "bis_datum", "frist", "halbtage", "personen", "ansprech_id"];

/**
 * Anfrage-Meldung bauen. offen = Anfragen aus anfragen.ungemeldet.
 * -> { melden: [{anfrage_id, von_datum, bis_datum, frist, halbtage, personen, ansprech_id}],
 *      entfernen: [anfrage_id …] } (beendete Anfragen werden entfernt)
 */
export function anfrageMeldung(offen) {
  const melden = [];
  const entfernen = [];
  for (const a of offen ?? []) {
    if (!a || typeof a.id !== "string") continue;
    if (a.beendet_am) {
      entfernen.push(a.id);
      continue;
    }
    const werte = {
      anfrage_id: a.id,
      von_datum: a.von_datum,
      bis_datum: a.bis_datum,
      frist: a.frist,
      halbtage: !!a.halbtage,
      personen: Array.isArray(a.person_ids) ? a.person_ids.filter((x) => typeof x === "string") : [],
      ansprech_id: typeof a.ansprech_id === "string" ? a.ansprech_id : "",
    };
    melden.push(Object.fromEntries(ANFRAGE_MELDUNG.map((f) => [f, f === "personen" || einfach(werte[f]) ? werte[f] : null])));
  }
  return { melden, entfernen };
}

// ---- „Abgeholt“-Meldung (Abendberichte, W5-4) ---------------------------------

// Nur diese Felder gehen an den Server, wenn Dispo einen Abendbericht aus dem
// Briefkasten sicher hat. Der Inhalt (Zeiten, Zuschauer, Vorkommnisse) steht
// NIE darin – der bleibt im Eingang (berichte_eingang, Stufe 1).
export const ABGEHOLT_MELDUNG = ["termin_id", "person_id", "fassung"];

/** zeilen = Zeilen vom Server (oder Eingang-Einträge). -> [{termin_id, person_id, fassung}] */
export function abgeholtMeldung(zeilen) {
  return (zeilen ?? [])
    .filter((z) => z && typeof z.termin_id === "string" && typeof z.person_id === "string" && Number.isInteger(z.fassung))
    .map((z) => Object.fromEntries(ABGEHOLT_MELDUNG.map((f) => [f, z[f]])));
}

/** Stufe-2-Paket: wird später NUR verschlüsselt verschickt. */
export function stufe2Paket(daten) {
  return {
    format: STUFE2_FORMAT,
    version: PAKET_VERSION,
    personen: alle(daten?.personen, PERSON_2),
    spielstaetten: alle(daten?.spielstaetten, SPIELSTAETTE_2),
    gastspiele: alle(daten?.gastspiele, GASTSPIEL_2),
    termine: alle(
      (daten?.termine ?? []).filter((t) => t && t.status !== "fest"),
      TERMIN,
    ),
    versionen: alle(daten?.versionen, VERSION_2),
    berichte: alle(
      (daten?.berichte ?? []).filter((b) => b?.art === "abend"),
      ABENDBERICHT_2,
    ),
  };
}

// Was in KEINEM Paket steht (Stufe 1), zur Übersicht und für den Test:
// honorare, gagen, quittungen, regeln, serien, zeitraeume, Probenberichte,
// berichte_eingang (Abendberichte vom Handy, geöffnet), briefkasten,
// termin.notiz, termin.serie, gastspiel.notiz, sowie format/version/
// angelegt_am/app_version der Organisation. Serien, Zeiträume und Regeln
// entscheiden wir neu, wenn das gemeinsame Planen (D3d) sie braucht.
