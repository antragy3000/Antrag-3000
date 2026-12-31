// Datenstufen von Dispo 3000 (D3a) – welche Angabe darf wohin?
//
// Dispo teilt jede Angabe einer von drei Stufen zu (CLAUDE.md, Grundprinzip 4):
//   Stufe 1 – nur dieser Rechner: Honorare, Gagen, Verträge, interne Notizen,
//             Probenberichte, Einstellungen … verlässt das Gerät NIE.
//   Stufe 2 – team-verschlüsselt: Kontakte, Abwesenheitsgründe, Entwürfe,
//             Versionen, Gastspiel-Angaben, Abendberichte; seit D3b-5c auch
//             Links für Mitwirkende samt Schlüsseln, Briefkasten-Schlüssel,
//             Anfragen, Eingang und Probepläne; seit S4b „Zuletzt
//             verschickt“ und Personengruppen. Geht NUR als verschlüsselter
//             Block auf den Server (Rust, mit dem Team-Schlüssel).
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
import { beteiligteAufloesen, sperreGueltig, tagPlus } from "./termine.js";
import * as vs from "./vorschlaege.js";
import { ABLAUF_SENDEN, ablaufFuerServer } from "./probeplan.js";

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
// fehlt darum. Die Serie fehlt ebenfalls: Sie ist Stufe 2 (TERMIN_2 unten).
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
 * Der freigegebene Ablauf einer festen Probe (PP7; freigegeben vom Nutzer am
 * 11.12./13.12.2026, CLAUDE.md Punkt 4 „Probeplan“). Die interne Notiz eines
 * Blocks fehlt mit Absicht. Szenen stehen NUR hier, im Block, der sie braucht
 * – die Szenen-Liste der Produktion bleibt Stufe 2. Gebaut in probeplan.js
 * (ablaufFuerServer). Der Server zeigt jeder Person nur ihre eigenen Blöcke.
 */
const ABLAUF_3 = {
  ganz: true,
  bloecke: [{ id: true, art: true, von: true, bis: true, szenen: [{ id: true, name: true }], inhalt: true, hinweis: true, personen: true }],
};

/**
 * Termin im Stufe-3-Paket: zusätzlich `personen` = Kennungen aller Personen,
 * die dabei sind (aus Besetzung, Gruppen, Abteilungen aufgelöst – hier in
 * Dispo, damit der Server diese Regeln nicht nachbauen muss). Daraus baut der
 * Server später die Ansicht EINER Person für ihren Link.
 * `ablauf` = freigegebener Probeplan (sonst fehlt das Feld).
 */
const TERMIN_3 = { ...TERMIN, personen: true, ablauf: ABLAUF_3 };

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
  // art: Bühne, Proberaum oder Besprechungsraum; buchbar: Mitwirkende dürfen
  // den Raum am Handy buchen (beides freigegeben vom Nutzer am 13.12.2026).
  raeume: [{ id: true, name: true, art: true, buchbar: true, kapazitaet: true, rollstuhl: true, begleitung: true, merkmale: true, archiviert: true }],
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
 * Raumsperre, wie der Server sie kennt (CLAUDE.md Punkt 4, „Raumbuchung“):
 * nur Raum und Zeitraum, damit er „belegt“ ausrechnen kann. Der GRUND fehlt
 * bewusst – er bleibt Stufe 2 (RAUMSPERRE_2).
 */
const RAUMSPERRE_3 = { id: true, raum_id: true, von_datum: true, bis_datum: true, ganztags: true, von: true, bis: true };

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
  raumsperren: [RAUMSPERRE_3],
};

export const STUFE3_FORMAT = "dispo-stufe3";
export const STUFE2_FORMAT = "dispo-stufe2";
export const PAKET_VERSION = 3;
/**
 * Version eines Stufe-3-Pakets mit freigegebenem Ablauf (PP7). Eigene Zahl
 * neben PAKET_VERSION: Eine Dispo, die selbst keine Abläufe sendet
 * (Dispo 0.2.0), darf so ein Paket nicht annehmen – beim
 * nächsten Senden fehlten die Abläufe sonst auf allen Handys. Die 3 ist in
 * Stufe 3 damit vergeben; andere neue Stufe-3-Angaben brauchen die 4.
 */
const ABLAUF_VERSION = 3;

/**
 * Welche Version ein Stufe-3-Paket trägt: die kleinste, die alles darin
 * versteht. Erst wenn ein Raum eine Art hat oder buchbar ist, ist es 2 – eine
 * ältere Dispo im Team nimmt so ein Paket nicht an (sie würde die Angabe sonst
 * beim nächsten Senden für alle löschen) und bittet um die Aktualisierung.
 * Steht ein freigegebener Ablauf darin, ist es ABLAUF_VERSION.
 */
function stufe3Version(daten, termine) {
  if (termine.some((t) => t.ablauf)) return ABLAUF_VERSION;
  return (daten?.spielstaetten ?? []).some((s) => Array.isArray(s?.raeume) && s.raeume.some((r) => r && (Object.hasOwn(r, "art") || Object.hasOwn(r, "buchbar")))) ? 2 : 1;
}

const heuteLokal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Welche Raumsperren der Server sehen darf: nur die von Räumen, die am Handy
 * buchbar und nicht archiviert sind, und nur laufende oder kommende. Alle
 * übrigen bleiben ganz Stufe 2. Ist eine Sperre vorbei, fehlt sie ab dem
 * nächsten Tag – das Paket ändert sich dadurch, und die Automatik teilt es neu.
 */
function sperrenFuerServer(daten, heute) {
  const buchbar = new Set((daten?.spielstaetten ?? []).filter((s) => s && !s.archiviert).flatMap((s) => (Array.isArray(s.raeume) ? s.raeume : []).filter((r) => r?.buchbar === true && !r.archiviert).map((r) => r.id)));
  return alle(
    (daten?.raumsperren ?? []).filter((s) => buchbar.has(s?.raum_id) && sperreGueltig(s) && s.bis_datum >= heute),
    RAUMSPERRE_3,
  );
}

/**
 * Abläufe nur für Proben, die höchstens so lange her sind. Die Handy-Seite
 * zeigt 30 Tage zurück (TAGE_ZURUECK im Server), dazu ein Tag Luft. WARUM: Alle
 * Abläufe früherer Spielzeiten mitzuschicken, brächte das Paket irgendwann über
 * die Grenze des Servers (4 MB) – dann käme gar kein Termin mehr an. Und was
 * niemand mehr sieht, muss auch nicht lesbar auf dem Server liegen.
 */
export const ABLAUF_TAGE_ZURUECK = 31;

/**
 * Stufe-3-Paket: alles, was der Server lesen darf. Termine NUR aus dem
 * gültigen Plan und NUR mit Status „fest“ – Entwürfe, Abgesagtes und alles
 * aus Versionen bleibt draußen. Freigegebene Abläufe nur mit
 * mitAblauf (Vorgabe: der Schalter ABLAUF_SENDEN; die Tests prüfen beides).
 */
export function stufe3Paket(daten, heute = heuteLokal(), { mitAblauf = ABLAUF_SENDEN } = {}) {
  const raumsperren = sperrenFuerServer(daten, heute);
  const termine = alle(
    (daten?.termine ?? []).filter((t) => t?.status === "fest").map((t) => terminFuerServer(daten, t, mitAblauf && t.datum >= tagPlus(heute, -ABLAUF_TAGE_ZURUECK))),
    TERMIN_3,
  );
  return {
    format: STUFE3_FORMAT,
    version: stufe3Version(daten, termine),
    name: typeof daten?.name === "string" ? daten.name : "",
    personen: alle(daten?.personen, PERSON_3),
    spielstaetten: alle(daten?.spielstaetten, SPIELSTAETTE_3),
    produktionen: alle(daten?.produktionen, PRODUKTION_3),
    termine,
    // Nur, wenn es welche gibt (sonst bleibt das Paket, wie es vorher war).
    ...(raumsperren.length ? { raumsperren } : {}),
  };
}

/**
 * Fester Termin mit den hier berechneten Teilen. „ablauf“ und „personen“
 * kommen immer aus der Berechnung, nie vom Termin selbst: Ein Feld dieses
 * Namens am Termin wäre nicht freigegeben.
 */
function terminFuerServer(daten, t, mitAblauf) {
  const { ablauf: _weg, ...rest } = t;
  let ablauf = null;
  try {
    ablauf = mitAblauf ? ablaufFuerServer(daten, t) : null;
  } catch {
    // kaputter Ablauf: dann ohne – der Termin selbst geht trotzdem mit
  }
  return { ...rest, personen: beteiligtePersonen(daten, t), ...(ablauf ? { ablauf } : {}) };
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

// ---- Mitwirkende fürs ganze Team (D3b-5c) ------------------------------------
//
// Freigegeben vom Nutzer am 06.12.2026 (CLAUDE.md Punkt 4, „Mitwirkende fürs
// ganze Team“): damit jeder Planungsrechner Links ausstellen und Berichte vom
// Handy öffnen kann. NUR im verschlossenen Block. Was hier NICHT steht, bleibt
// je Computer: „gemeldet“ (kennt der Server den Stand?), die abgeholten
// Antworten („meldungen“, „abgeholt_am“) und „geholt_am“.
// WARUM: Die holt und merkt sich jeder Computer selbst – geteilt gäbe es
// ständig Widersprüche, obwohl niemand etwas geändert hat.

const LINK_2 = {
  id: true,
  person_id: true,
  seite_schluessel: true,
  kalender_schluessel: true,
  seite_fp: true,
  briefkasten_id: true,
  angelegt_am: true,
  gueltig_bis: true,
  gesperrt_am: true,
};

// Auch der private Teil – sonst ließe sich ein Bericht nur auf dem Computer
// öffnen, der den Schlüssel angelegt hat.
const BRIEFKASTEN_2 = { id: true, privat: true, oeffentlich: true, angelegt_am: true };

const ANFRAGE_2 = {
  id: true,
  von_datum: true,
  bis_datum: true,
  frist: true,
  halbtage: true,
  person_ids: true,
  ansprech_id: true,
  angelegt_am: true,
  beendet_am: true,
  klaeren: true,
};

const EINGANG_2 = {
  id: true,
  termin_id: true,
  person_id: true,
  link_id: true,
  fassung: true,
  eingegangen_am: true,
  inhalt: {
    einlass: true,
    beginn: true,
    pause_von: true,
    pause_bis: true,
    ende: true,
    zuschauer: true,
    rollstuhl: true,
    keine_vorkommnisse: true,
    vorkommnisse: true,
    geschrieben_am: true,
  },
  erledigt: true,
  erledigt_am: true,
};

// ---- Probepläne (PP6) ----------------------------------------------------------
//
// Freigegeben vom Nutzer am 11.12.2026, „ganz“ (die ganze Probe da) am
// 13.12.2026 (CLAUDE.md Punkt 4, „Probeplan“). Die interne Notiz eines Blocks
// (bloecke[].notiz) fehlt hier mit Absicht: Stufe 1. Der Teil für die Handys
// (Stufe 3) steht oben: ABLAUF_3.
const BETEILIGTE = TERMIN.beteiligte;
const PROBEPLAN_2 = {
  id: true,
  termin_id: true,
  probe_von: true,
  ganz: BETEILIGTE,
  bloecke: [{ id: true, art: true, von: true, bis: true, szenen: true, inhalt: true, beteiligte: BETEILIGTE, hinweis: true }],
  freigegeben_am: true,
  geaendert_am: true,
};
// Die Szenen-Liste einer Produktion; alles andere an ihr ist Stufe 3.
const PRODUKTION_2 = { id: true, szenen: [{ id: true, name: true, seiten: true, dauer_min: true, rollen: true }] };

// ---- Link-Meldung (Web-Link W2) ---------------------------------------------

// Diese Felder – und NUR diese – gehen je Link LESBAR an den Server. Die
// Schlüssel selbst (seite_schluessel, kalender_schluessel) kennt er nie: Wer sie
// hat, sieht die Termine der Person. Sie stehen nur im verschlossenen Block
// (LINK_2). Hier bekommt der Server nur ihre Fingerabdrücke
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

// ---- Vorschlags-Meldung (Zusagen einholen) -----------------------------------

// Diese Felder – und NUR diese – gehen je laufendem Vorschlag an den Server.
// Freigegeben vom Nutzer am 05.12.2026 (CLAUDE.md Punkt 4, Ergänzung
// „Zusagen einholen“): genau das, was später auch der feste Termin zeigt.
// NIE dabei: termin.notiz (intern), die Beteiligten-Struktur, Serien,
// Warnungen, Sperrtermine, Kontakte. Raum, Produktion und Personen nur als
// Kennung – Namen kennt der Server schon aus dem Stufe-3-Paket.
export const VORSCHLAG_MELDUNG = ["vorschlag_id", "termin_id", "art", "titel", "datum", "von", "bis", "raum_id", "produktion_id", "hinweis", "frist", "personen", "ansprech_id"];

const textOderLeer = (x) => (typeof x === "string" ? x : "");

/**
 * Vorschlags-Meldung bauen. offen = Vorschläge aus vorschlaege.ungemeldet.
 * Laufende Vorschläge werden gemeldet, alle anderen (beendet, Termin fest,
 * abgesagt, gelöscht, vorbei) entfernt.
 * -> { melden: [{…VORSCHLAG_MELDUNG}], entfernen: [vorschlag_id …] }
 */
export function vorschlagMeldung(daten, offen, heute) {
  const melden = [];
  const entfernen = [];
  for (const v of offen ?? []) {
    if (!v || typeof v.id !== "string") continue;
    const t = vs.terminVon(daten, v);
    if (!vs.laeuft(vs.zustand(daten, v, heute)) || !t) {
      entfernen.push(v.id);
      continue;
    }
    const werte = {
      vorschlag_id: v.id,
      termin_id: textOderLeer(t.id),
      art: textOderLeer(t.art),
      titel: textOderLeer(t.titel),
      datum: textOderLeer(t.datum),
      von: textOderLeer(t.von),
      bis: textOderLeer(t.bis),
      raum_id: textOderLeer(t.raum_id),
      produktion_id: textOderLeer(t.produktion_id),
      hinweis: textOderLeer(t.hinweis),
      frist: textOderLeer(v.frist),
      personen: Array.isArray(v.person_ids) ? v.person_ids.filter((x) => typeof x === "string") : [],
      ansprech_id: textOderLeer(v.ansprech_id),
    };
    melden.push(Object.fromEntries(VORSCHLAG_MELDUNG.map((f) => [f, werte[f]])));
  }
  return { melden, entfernen };
}

// ---- „Abgeholt“-Meldung (Abendberichte, W5-4) ---------------------------------

// Nur diese Felder gehen an den Server, wenn Dispo einen Abendbericht aus dem
// Briefkasten sicher hat. Der Inhalt (Zeiten, Zuschauer, Vorkommnisse) steht
// NIE darin – der bleibt im Eingang (berichte_eingang, Stufe 2).
export const ABGEHOLT_MELDUNG = ["termin_id", "person_id", "fassung"];

/** zeilen = Zeilen vom Server (oder Eingang-Einträge). -> [{termin_id, person_id, fassung}] */
export function abgeholtMeldung(zeilen) {
  return (zeilen ?? [])
    .filter((z) => z && typeof z.termin_id === "string" && typeof z.person_id === "string" && Number.isInteger(z.fassung))
    .map((z) => Object.fromEntries(ABGEHOLT_MELDUNG.map((f) => [f, z[f]])));
}

// Serien, Zeiträume und Arbeitszeit-Regeln: Stufe 2 seit D3b (Entscheidung
// des Nutzers am 04.12.2026), damit alle Planungsrechner dieselben Serien
// bearbeiten und dieselben Warnungen sehen. Die interne Notiz der
// Serien-Vorlage bleibt Stufe 1 – wie die Notiz am Termin.
const SERIE_TAG = { id: true, tag: true };
const TERMIN_2 = { ...TERMIN, serie: SERIE_TAG };
const VORLAGE_2 = Object.fromEntries(Object.entries(TERMIN).filter(([f]) => f !== "id" && f !== "datum"));
const SERIE_2 = {
  id: true,
  vorlage: VORLAGE_2,
  muster: { wochentage: true, von_datum: true, bis_datum: true },
  ausnahmen: true,
};
const ZEITRAUM_2 = { id: true, name: true, art: true, von: true, bis: true, archiviert: true };
// Raumsperren (RL2): ganz Stufe 2, freigegeben vom Nutzer am 13.12.2026
// (CLAUDE.md Punkt 4, „Raumbuchung“). Ohne den Grund und nur für Räume, die am
// Handy buchbar sind, geht ein Teil ZUSÄTZLICH in Stufe 3 (sperrenFuerServer).
// Planungsrechner lesen Sperren nur von hier (ausPaketen).
const RAUMSPERRE_2 = { id: true, raum_id: true, von_datum: true, bis_datum: true, ganztags: true, von: true, bis: true, grund: true };
// „Zuletzt verschickt“ und Personengruppen (S4b): ganz Stufe 2, freigegeben
// vom Nutzer am 18.12.2026 (CLAUDE.md Punkt 4, „Pläne verschicken“). Im Vermerk
// stehen Empfänger und Gruppen nur als Kennung, Leute von außerhalb nur als
// Anzahl – nie eine Mailadresse, nie Betreff oder Mail-Text.
// Eine neue ART von Vermerk braucht eine höhere PAKET_VERSION: Eine ältere
// Dispo hielte sie für kaputt und würde sie für alle entfernen (versandListe.js).
const VERSAND_2 = {
  id: true,
  art: true,
  datum: true,
  optionen: { entwuerfe: true, abgesagte: true, produktion_id: true, gastspiel_id: true, telefon: true, bis: true, ohne: true },
  fingerabdruck: true,
  empfaenger: true,
  ohne_adresse: true,
  gruppen: true,
  externe: [{ gruppe_id: true, zahl: true }],
  gastgeber: true,
  weg: true,
  vorbereitet_am: true,
  verschickt_am: true,
  rechner: true, // Name des Planungsrechners, von dem die Mail kam
};
const PERSONENGRUPPE_2 = { id: true, name: true, personen: true, versand: true, verteiler: true, fuer: true, externe: [{ name: true, email: true }] };
// Terminvorschläge (D3b-5e): ganz Stufe 2, freigegeben vom Nutzer am 06.12.2026
// (CLAUDE.md Punkt 4, „Mitwirkende fürs ganze Team“). NICHT dabei, weil nur für
// diesen Computer: antworten, abgeholt_am, antworten_anderswo (die abgeholten
// Zu- und Absagen) und die Merker gemeldet_stand, abgelehnt_stand. Was davon
// lesbar zum Server geht, baut weiter nur vorschlagMeldung.
const VORSCHLAG_2 = { id: true, termin_id: true, frist: true, person_ids: true, ansprech_id: true, angelegt_am: true, beendet_am: true };
const REGELN_2 = { ruhezeit_h: true, langer_tag_h: true, tage_am_stueck: true, reise_puffer_min: true };

/**
 * Listen, die erst nach D3b-4 dazukamen. In einem älteren Paket oder einem
 * früher gemerkten gemeinsamen Stand FEHLEN sie – das heißt „nicht angegeben“,
 * nicht „alles gelöscht“ (teamstand.js). Eine leere Liste heißt dagegen leer.
 */
export const NEUE_LISTEN = ["raumsperren", "weblinks", "briefkaesten", "anfragen", "berichte_eingang", "probeplaene", "versand", "personengruppen", "vorschlaege"];
/** Davon erst seit Paket-Version 3 (S4b, D3b-5e); die übrigen kennt schon Version 2. */
export const LISTEN_AB_3 = ["versand", "personengruppen", "vorschlaege"];
/**
 * Dasselbe für neue FELDER (Listen) an Einträgen, die es schon gab: Fehlt der
 * Teil im Paket, steht „liste.feld“ in ohne (ausPaketen).
 */
export const NEUE_FELDER = { produktionen: ["szenen"] };

/**
 * Welche Version ein Stufe-2-Paket trägt – wie stufe3Version die kleinste,
 * die alles darin versteht. Was neu dazukam (NEUE_LISTEN, NEUE_FELDER),
 * braucht 2, LISTEN_AB_3 braucht 3: Eine ältere Dispo würde es sonst beim
 * nächsten Senden für alle löschen.
 */
const gefuellt = (x) => Array.isArray(x) && x.length > 0;
const stufe2Version = (daten) =>
  LISTEN_AB_3.some((l) => gefuellt(daten?.[l])) ? 3 : NEUE_LISTEN.some((l) => gefuellt(daten?.[l])) || Object.entries(NEUE_FELDER).some(([l, felder]) => Array.isArray(daten?.[l]) && daten[l].some((e) => felder.some((f) => gefuellt(e?.[f])))) ? 2 : 1;

/** Stufe-2-Paket: wird NUR verschlüsselt verschickt (Team-Schlüssel, D3b). */
export function stufe2Paket(daten) {
  const termine = (daten?.termine ?? []).filter(Boolean);
  return {
    format: STUFE2_FORMAT,
    version: stufe2Version(daten),
    regeln: waehlen(daten?.regeln, REGELN_2) ?? {},
    zeitraeume: alle(daten?.zeitraeume, ZEITRAUM_2),
    personen: alle(daten?.personen, PERSON_2),
    spielstaetten: alle(daten?.spielstaetten, SPIELSTAETTE_2),
    produktionen: alle(daten?.produktionen, PRODUKTION_2),
    gastspiele: alle(daten?.gastspiele, GASTSPIEL_2),
    termine: alle(
      termine.filter((t) => t.status !== "fest"),
      TERMIN_2,
    ),
    // Feste Termine stehen in Stufe 3 – ihre Serien-Zugehörigkeit hier.
    termin_serien: alle(
      termine.filter((t) => t.status === "fest" && t.serie),
      { id: true, serie: SERIE_TAG },
    ),
    serien: alle(daten?.serien, SERIE_2),
    versionen: alle(daten?.versionen, VERSION_2),
    raumsperren: alle(daten?.raumsperren, RAUMSPERRE_2),
    berichte: alle(
      (daten?.berichte ?? []).filter((b) => b?.art === "abend"),
      ABENDBERICHT_2,
    ),
    weblinks: alle(daten?.weblinks, LINK_2),
    briefkaesten: alle(daten?.briefkaesten, BRIEFKASTEN_2),
    anfragen: alle(daten?.anfragen, ANFRAGE_2),
    berichte_eingang: alle(daten?.berichte_eingang, EINGANG_2),
    probeplaene: alle(daten?.probeplaene, PROBEPLAN_2),
    versand: alle(daten?.versand, VERSAND_2),
    personengruppen: alle(daten?.personengruppen, PERSONENGRUPPE_2),
    vorschlaege: alle(daten?.vorschlaege, VORSCHLAG_2),
  };
}

// Was in KEINEM Paket steht (Stufe 1), zur Übersicht und für den Test:
// honorare, gagen, quittungen, Probenberichte,
// termin.notiz, serie.vorlage.notiz, gastspiel.notiz, probeplan.bloecke.notiz,
// an Links, Anfragen und Eingang die Merker dieses Computers (gemeldet,
// meldungen, abgeholt_am, geholt_am), an Terminvorschlägen die Zu- und Absagen
// (antworten) und die Merker, sowie
// format/version/angelegt_am/app_version der Organisation.

// ---- Gemeinsamer Stand (D3b) --------------------------------------------------
//
// Was alle Planungsrechner eines Teams gemeinsam haben = Stufe 3 + Stufe 2,
// je Eintrag zusammengelegt. Daraus rechnet teamstand.js, was sich wo
// geändert hat. Die Form folgt denselben Positivlisten wie die Pakete – so
// kann nie ein Stufe-1-Feld „gemeinsam“ werden, ohne hier zu stehen.

/** Zwei Schemas zu einem vereinen (gleiche Felder: Unterobjekte zusammen). */
function vereinen(a, b) {
  const raus = { ...a };
  for (const [feld, regel] of Object.entries(b)) {
    const alt = raus[feld];
    if (alt && typeof alt === "object" && !Array.isArray(alt) && regel && typeof regel === "object" && !Array.isArray(regel)) raus[feld] = vereinen(alt, regel);
    else raus[feld] = regel;
  }
  return raus;
}

/** Je Liste: welche Felder gemeinsam sind. */
export const GETEILT = {
  zeitraeume: ZEITRAUM_2,
  personen: vereinen(PERSON_3, PERSON_2),
  spielstaetten: vereinen(SPIELSTAETTE_3, SPIELSTAETTE_2),
  produktionen: vereinen(PRODUKTION_3, PRODUKTION_2),
  termine: TERMIN_2,
  serien: SERIE_2,
  gastspiele: GASTSPIEL_2,
  versionen: VERSION_2,
  berichte: ABENDBERICHT_2,
  raumsperren: RAUMSPERRE_2,
  probeplaene: PROBEPLAN_2,
  personengruppen: PERSONENGRUPPE_2,
  // Diese haben beim Einarbeiten eigene Regeln (teamMitwirkende.js).
  briefkaesten: BRIEFKASTEN_2,
  weblinks: LINK_2,
  anfragen: ANFRAGE_2,
  vorschlaege: VORSCHLAG_2,
  berichte_eingang: EINGANG_2,
  versand: VERSAND_2,
};
/**
 * Gemeinsame Angaben der Organisation selbst: nur die Arbeitszeit-Regeln.
 * Der NAME bleibt je Computer (D3b-4): Beim Beitreten wählt man ihn selbst –
 * der erste Abgleich darf ihn nicht still überschreiben. (Im Stufe-3-Paket
 * steht er weiter, für die Seite der Mitwirkenden.)
 */
export const ORG_GETEILT = { regeln: REGELN_2 };

/** Gehört dieser Eintrag zum gemeinsamen Stand? (Probenberichte: nein) */
export const geteilt = (liste, e) => !!e && typeof e === "object" && typeof e.id === "string" && (liste !== "berichte" || e.art === "abend");

function orgTeil(quelle) {
  return { regeln: waehlen(quelle?.regeln, REGELN_2) ?? {} };
}

/** Der gemeinsame Stand eines Rechners. -> { org, listen: {liste: [eintrag …]} } */
export function geteilterStand(daten) {
  const listen = {};
  for (const [liste, schema] of Object.entries(GETEILT)) {
    listen[liste] = alle((daten?.[liste] ?? []).filter((e) => geteilt(liste, e)), schema);
  }
  return { org: orgTeil(daten), listen };
}

/**
 * Aus den beiden Paketen (so, wie sie vom Server kommen) den gemeinsamen
 * Stand bauen. Auch hier gilt die Positivliste: Was ein anderer Rechner
 * zusätzlich schickt, fällt weg.
 * -> { org, listen, ohne?: [neue Listen und „liste.feld“, die im Paket gar nicht stehen] }
 */
export function ausPaketen(p3, p2, { mitAblauf = ABLAUF_SENDEN } = {}) {
  if (p3?.format !== STUFE3_FORMAT || p2?.format !== STUFE2_FORMAT) throw new Error("Unbekanntes Paket-Format.");
  // WARUM: Eine ältere Dispo würde Felder einer neueren nicht kennen, still
  // weglassen und beim nächsten Senden für alle löschen. Darum lieber gar
  // nicht übernehmen. (Wer neue Felder teilt, erhöht PAKET_VERSION.)
  // Stufe 3 zählt für sich: Wird PAKET_VERSION für neue Stufe-2-Angaben
  // erhöht, darf eine Dispo ohne Abläufe deren Pakete trotzdem nicht annehmen.
  const hoechste3 = mitAblauf ? ABLAUF_VERSION : ABLAUF_VERSION - 1;
  if (!Number.isInteger(p3.version) || !Number.isInteger(p2.version) || p3.version > hoechste3 || p2.version > PAKET_VERSION) {
    throw new Error("Der Team-Stand stammt aus einer neueren Dispo-Version. Bitte Dispo 3000 aktualisieren.");
  }
  // Jeder Teil nur mit SEINER Liste – ein Stufe-2-Teil kann so keine
  // Stufe-3-Felder desselben Eintrags überschreiben (und umgekehrt).
  const sammeln = (...teile) => {
    const m = new Map();
    for (const [liste, schema] of teile) for (const e of alle(liste, schema)) if (typeof e.id === "string") m.set(e.id, { ...m.get(e.id), ...e });
    return [...m.values()];
  };
  const serien = new Map(sammeln([p2.termin_serien, { id: true, serie: SERIE_TAG }]).map((x) => [x.id, x.serie]));
  const roh = {
    zeitraeume: sammeln([p2.zeitraeume, ZEITRAUM_2]),
    personen: sammeln([p3.personen, PERSON_3], [p2.personen, PERSON_2]),
    spielstaetten: sammeln([p3.spielstaetten, SPIELSTAETTE_3], [p2.spielstaetten, SPIELSTAETTE_2]),
    produktionen: sammeln([p3.produktionen, PRODUKTION_3], [p2.produktionen, PRODUKTION_2]).map((p) => ({ ...p, szenen: p.szenen ?? [] })),
    // Termine: feste aus Stufe 3 (ohne die dort berechneten „personen“ und „ablauf“, mit
    // ihrer Serie aus Stufe 2), alle anderen aus Stufe 2.
    termine: sammeln([(Array.isArray(p3.termine) ? p3.termine : []).filter((t) => t?.status === "fest"), TERMIN], [(Array.isArray(p2.termine) ? p2.termine : []).filter((t) => t?.status !== "fest"), TERMIN_2]).map((t) =>
      serien.has(t.id) && t.status === "fest" ? { ...t, serie: serien.get(t.id) } : t,
    ),
    serien: sammeln([p2.serien, SERIE_2]),
    gastspiele: sammeln([p2.gastspiele, GASTSPIEL_2]),
    versionen: sammeln([p2.versionen, VERSION_2]),
    raumsperren: sammeln([p2.raumsperren, RAUMSPERRE_2]),
    berichte: sammeln([(Array.isArray(p2.berichte) ? p2.berichte : []).filter((b) => b?.art === "abend"), ABENDBERICHT_2]),
    weblinks: sammeln([p2.weblinks, LINK_2]),
    briefkaesten: sammeln([p2.briefkaesten, BRIEFKASTEN_2]),
    anfragen: sammeln([p2.anfragen, ANFRAGE_2]),
    berichte_eingang: sammeln([p2.berichte_eingang, EINGANG_2]),
    probeplaene: sammeln([p2.probeplaene, PROBEPLAN_2]),
    versand: sammeln([p2.versand, VERSAND_2]),
    personengruppen: sammeln([p2.personengruppen, PERSONENGRUPPE_2]),
    vorschlaege: sammeln([p2.vorschlaege, VORSCHLAG_2]),
  };
  const listen = {};
  for (const [liste, schema] of Object.entries(GETEILT)) listen[liste] = alle(roh[liste], schema);
  const ohne = NEUE_LISTEN.filter((l) => !Array.isArray(p2[l]));
  // Neue Felder stehen im Stufe-2-Teil ihrer Liste – fehlt der, sind sie nicht angegeben.
  for (const [l, felder] of Object.entries(NEUE_FELDER)) if (!Array.isArray(p2[l])) ohne.push(...felder.map((f) => `${l}.${f}`));
  return { org: orgTeil({ regeln: p2.regeln }), listen, ...(ohne.length ? { ohne } : {}) };
}
