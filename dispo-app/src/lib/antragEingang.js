// Projekte aus Antrag 3000 (D5-5) – reine Logik ohne Fenster, darum mit
// `npm test` prüfbar (tests/antragEingang-test.mjs).
//
// Ist eine Planung mit Antrag 3000 gekoppelt (verbindungen.js), legt Antrag
// 3000 ALLE nicht archivierten Projekte seiner Organisation als EINE
// verschlüsselte Nachricht in unser Postfach (Format „antrag3000-projekte“,
// Bauplan docs-intern/dispo-d5-bauplan.md §4.1). Jede neue Nachricht ersetzt
// die alte – so erkennt Dispo auch, was in Antrag 3000 gelöscht oder
// archiviert wurde (es fehlt dann einfach).
//
// Gespeichert wird zweierlei, BEIDES STUFE 1 (nie im Team-Stand, nie im
// Web-Link; stufen.js kennt die Felder nicht, der Wächter prüft das):
//   daten.antrag_eingang = { uebergabe_id, erstellt_am, geholt_am,
//       organisation: {id, name}, projekte: [...], ausgeblendet: [projekt_id] }
//     = die zuletzt gelesene Nachricht, streng geprüft und neu aufgebaut.
//   zeitraum.antrag = { projekt_id, name, produktionen: [id],
//       gesehen_stand: {titel, von, bis} }
//     = die Verknüpfung eines Zeitraums mit einem Projekt. Name und Daten
//       des Zeitraums selbst bleiben wie bisher Stufe 2 (das Team sieht den
//       Zeitraum, aber nicht, dass er aus Antrag 3000 stammt).
//
// WARUM „gesehen_stand“: Ändert sich in Antrag 3000 Titel oder Zeitraum,
// zeigt Dispo nur einen Hinweis – nie eine stille Änderung. Verglichen wird
// mit dem Stand, über den zuletzt entschieden wurde (übernommen oder „so
// lassen“), NICHT mit dem Zeitraum selbst: Wer den Zeitraum in Dispo bewusst
// anders nennt, bekommt sonst für immer denselben Hinweis.
//
// Die Förderfristen stehen hier nur mit (projekte[].fristen) – angezeigt
// werden sie erst ab D5-6.

import { antragVon, GEKOPPELT } from "./verbindungen.js";
import { datumGueltig, neueId, zeitraumPruefen, eintragSetzen } from "./bestand.js";

export const FORMAT = "antrag3000-projekte";
export const ZEITRAUM_NAME_MAX = 120; // wie text() in bestand.js zeitraumPruefen

// Längen wie in Antrag 3000 (dispoBruecke.js MAX), in echten Zeichen gezählt.
const MAX = {
  id: 200,
  frist_id: 1000, // enthält bei eigenen Fristen deren Titel (Antrag 3000 termine.js)
  name: 200,
  titel: 300,
  zeitraum_text: 200,
  ort_text: 1000,
  beteiligte_text: 2000,
  frist_titel: 200,
  frist_untertitel: 200,
  org: 200,
  uebergabe_id: 100,
  zeit: 40,
  projekte: 1000,
  fristen: 1000,
  ausgeblendet: 1000,
  produktionen: 200,
};
const FRIST_ARTEN = ["foerderung", "intern", "nachweis"];

const zeichen = (s) => [...s].length;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

class Kaputt extends Error {}
const kaputt = () => new Kaputt("Die Projekte von Antrag 3000 sind fehlerhaft aufgebaut. Bitte beide Programme aktualisieren.");

/** Text mit Höchstlänge – sonst ist die Nachricht kaputt (nie kürzen). */
function textFeld(v, max, { leer = true } = {}) {
  if (typeof v !== "string" || zeichen(v) > max || (!leer && !v.trim())) throw kaputt();
  return v;
}
function datumFeld(v) {
  if (v === null) return null;
  if (!datumGueltig(v)) throw kaputt();
  return v;
}

// Eine Frist, die nicht passt, fällt einzeln weg (null) – statt die ganze
// Nachricht zu verwerfen. WARUM: Fristen sind reine Anzeige, und Antrag 3000
// nimmt manches aus freien Eingaben (z. B. steht der Titel einer eigenen
// Frist in ihrer Kennung). Eine einzelne ungewöhnliche Frist darf nicht
// verhindern, dass Projekte ankommen. Unbekannte Felder fallen trotzdem weg.
function fristPruefen(f) {
  try {
    if (!istObjekt(f) || !FRIST_ARTEN.includes(f.art) || !datumGueltig(f.datum)) return null;
    return {
      id: textFeld(f.id, MAX.frist_id, { leer: false }),
      datum: f.datum,
      art: f.art,
      titel: textFeld(f.titel, MAX.frist_titel),
      untertitel: textFeld(f.untertitel, MAX.frist_untertitel),
    };
  } catch {
    return null;
  }
}

function projektPruefen(p) {
  if (!istObjekt(p) || typeof p.archiviert !== "boolean") throw kaputt();
  if (!Array.isArray(p.fristen) || p.fristen.length > MAX.fristen) throw kaputt();
  const von = datumFeld(p.von);
  const bis = datumFeld(p.bis);
  if (von && bis && bis < von) throw kaputt();
  const fristen = [];
  for (const f of p.fristen.map(fristPruefen)) if (f && !fristen.some((x) => x.id === f.id)) fristen.push(f);
  return {
    id: textFeld(p.id, MAX.id, { leer: false }),
    name: textFeld(p.name, MAX.name),
    titel: textFeld(p.titel, MAX.titel),
    von,
    bis,
    zeitraum_text: textFeld(p.zeitraum_text, MAX.zeitraum_text),
    ort_text: textFeld(p.ort_text, MAX.ort_text),
    beteiligte_text: textFeld(p.beteiligte_text, MAX.beteiligte_text),
    archiviert: p.archiviert,
    fristen,
  };
}

/**
 * Das Manifest streng prüfen und NUR mit den bekannten Feldern neu aufbauen
 * (Positivliste). Jeder Verstoß verwirft die ganze Nachricht – dann bleibt
 * der alte Stand, statt dass Projekte scheinbar verschwinden.
 * @param {any} m  geparstes JSON
 * @returns {{uebergabe_id:string, erstellt_am:string, organisation:{id:string,name:string}, projekte:any[]}}
 */
export function manifestPruefen(m) {
  if (!istObjekt(m) || m.format !== FORMAT) throw kaputt();
  if (Number.isInteger(m.version) && m.version > 1) {
    throw new Error("Die Projekte stammen aus einer neueren Version von Antrag 3000. Bitte Dispo aktualisieren.");
  }
  if (m.version !== 1) throw kaputt();
  if (!Array.isArray(m.dateien) || m.dateien.length) throw kaputt();
  const o = m.organisation;
  if (!istObjekt(o)) throw kaputt();
  if (!Array.isArray(m.projekte) || m.projekte.length > MAX.projekte) throw kaputt();
  // Archivierte Projekte schickt Antrag 3000 nicht; kämen sie doch, zählen
  // sie wie gelöscht.
  const projekte = m.projekte.map(projektPruefen).filter((p) => !p.archiviert);
  if (new Set(projekte.map((p) => p.id)).size !== projekte.length) throw kaputt();
  return {
    uebergabe_id: textFeld(m.uebergabe_id, MAX.uebergabe_id, { leer: false }),
    erstellt_am: textFeld(m.erstellt_am, MAX.zeit),
    organisation: { id: textFeld(o.id, MAX.org), name: textFeld(o.name, MAX.org) },
    projekte,
  };
}

/**
 * Text aus dem Postfach (Rust antrag_post_oeffnen) lesen und zur Kopplung
 * passend prüfen: Die Projekte müssen von DERSELBEN Organisation in Antrag
 * 3000 kommen, die die Kopplung bestätigt hat.
 */
export function projekteLesen(json, kopplung) {
  let m;
  try {
    m = JSON.parse(json);
  } catch {
    throw kaputt();
  }
  const e = manifestPruefen(m);
  const partnerId = kopplung?.partner?.id ?? "";
  if (partnerId && e.organisation.id !== partnerId) {
    throw new Error("Die Projekte stammen aus einer anderen Organisation in Antrag 3000 als der gekoppelten. Bitte die Kopplung lösen und neu koppeln.");
  }
  return e;
}

const kennungen = (liste, max) =>
  (Array.isArray(liste) ? liste : []).filter((x) => typeof x === "string" && x && zeichen(x) <= MAX.id).slice(0, max);

/**
 * Für dispo.js normalisieren(): gespeicherten Eingang prüfen. Wirft NIE
 * (sonst ließe sich der Tresor nicht mehr öffnen) – Unbrauchbares fällt weg.
 */
export function eingangNormalisieren(e) {
  if (!istObjekt(e)) return null;
  try {
    const g = manifestPruefen({ format: FORMAT, version: 1, dateien: [], ...e });
    return {
      ...g,
      geholt_am: typeof e.geholt_am === "string" ? e.geholt_am.slice(0, MAX.zeit) : "",
      ausgeblendet: kennungen(e.ausgeblendet, MAX.ausgeblendet),
    };
  } catch {
    return null;
  }
}

/** Gesehener Stand: {titel, von, bis} – Titel bis 300 Zeichen, Daten oder null. */
function gesehenPruefen(g) {
  if (!istObjekt(g)) return { titel: "", von: null, bis: null };
  const titel = typeof g.titel === "string" ? [...g.titel].slice(0, MAX.titel).join("") : "";
  return { titel, von: datumGueltig(g.von) ? g.von : null, bis: datumGueltig(g.bis) ? g.bis : null };
}

/**
 * Verknüpfung eines Zeitraums prüfen – oder null (dann gibt es keine).
 * Genutzt von zeitraumPruefen (bestand.js) und normalisieren (dispo.js).
 */
export function verknuepfungPruefen(a) {
  if (!istObjekt(a) || typeof a.projekt_id !== "string" || !a.projekt_id || zeichen(a.projekt_id) > MAX.id) return null;
  return {
    projekt_id: a.projekt_id,
    name: typeof a.name === "string" ? [...a.name].slice(0, MAX.name).join("") : "",
    produktionen: [...new Set(kennungen(a.produktionen, MAX.produktionen))],
    gesehen_stand: gesehenPruefen(a.gesehen_stand),
  };
}

// ---- Abholen ---------------------------------------------------------------

export const eingangVon = (daten) => (istObjekt(daten?.antrag_eingang) ? daten.antrag_eingang : null);

/**
 * Liegt eine NEUE Projekte-Nachricht im Postfach? Gibt
 * { kopplung_id, eingang } zurück – oder null (nicht gekoppelt, nichts da,
 * schon gelesen). Die Datei bleibt liegen: Antrag 3000 sendet einen
 * unveränderten Stand nicht neu, und so findet z. B. eine zurückgeholte
 * Sicherung den Stand wieder. Erkannt wird „schon gelesen“ an uebergabe_id.
 * aufruf = invoke aus @tauri-apps/api (im Test eine Attrappe).
 */
export async function abholen(daten, aufruf) {
  const k = antragVon(daten);
  if (k?.status !== GEKOPPELT) return null;
  const liste = await aufruf("antrag_post_liste", { kopplungId: k.kopplung_id });
  const datei = (liste ?? []).find((p) => p?.teil === "projekte");
  if (!datei) return null;
  const json = await aufruf("antrag_post_oeffnen", { kopplungId: k.kopplung_id, schluessel: k.schluessel, name: datei.name });
  const eingang = projekteLesen(json, k);
  if (eingangVon(daten)?.uebergabe_id === eingang.uebergabe_id) return null;
  return { kopplung_id: k.kopplung_id, eingang };
}

/**
 * Den gelesenen Stand speichern – nur, wenn die Kopplung noch dieselbe ist
 * (inzwischen gelöst oder neu gekoppelt -> nichts ändert sich). Ausgeblendete
 * Projekte bleiben ausgeblendet.
 */
export function eingangSetzen(daten, kopplungId, eingang, jetzt) {
  const k = antragVon(daten);
  if (k?.status !== GEKOPPELT || k.kopplung_id !== kopplungId) return daten;
  if (eingangVon(daten)?.uebergabe_id === eingang.uebergabe_id) return daten;
  const alt = eingangVon(daten)?.ausgeblendet ?? [];
  return { ...daten, antrag_eingang: { ...eingang, geholt_am: String(jetzt ?? ""), ausgeblendet: kennungen(alt, MAX.ausgeblendet) } };
}

/** Beim Lösen der Kopplung: Der Eingang gehört zur Kopplung und geht mit. */
export function ohneEingang(daten) {
  const neu = { ...daten };
  delete neu.antrag_eingang;
  return neu;
}

/** Für Strg+Z: Der Plan geht zurück, der Eingang bleibt, wie er jetzt ist. */
export function mitAktuellemAntragEingang(vorher, jetzt) {
  const neu = { ...vorher };
  if (jetzt?.antrag_eingang) neu.antrag_eingang = jetzt.antrag_eingang;
  else delete neu.antrag_eingang;
  return neu;
}

// ---- Anzeigen ----------------------------------------------------------------

/** Wie das Projekt heißt: Projekttitel, sonst der Projektname. */
export const anzeigeTitel = (p) => (p?.titel || "").trim() || (p?.name || "").trim() || "Projekt ohne Namen";
const stand = (p) => ({ titel: anzeigeTitel(p), von: p.von ?? null, bis: p.bis ?? null });
const zeitraumName = (p) => [...anzeigeTitel(p).replace(/\s+/g, " ")].slice(0, ZEITRAUM_NAME_MAX).join("").trim();

/** Der Zeitraum, der mit diesem Projekt verknüpft ist – oder null. */
export const zeitraumZu = (daten, projektId) => (daten?.zeitraeume ?? []).find((z) => z?.antrag?.projekt_id === projektId) ?? null;

/** Zeiträume, die man mit einem Projekt verknüpfen kann (noch ohne Verknüpfung). */
export const verknuepfbar = (daten) => (daten?.zeitraeume ?? []).filter((z) => !z.archiviert && !z.antrag);

/** Projekte, die noch keinen Zeitraum haben. */
export function offeneProjekte(daten, { mitAusgeblendeten = false } = {}) {
  const e = eingangVon(daten);
  if (!e) return [];
  const weg = new Set(e.ausgeblendet ?? []);
  return e.projekte.filter((p) => !zeitraumZu(daten, p.id) && (mitAusgeblendeten || !weg.has(p.id)));
}
export const ausgeblendetZahl = (daten) => offeneProjekte(daten, { mitAusgeblendeten: true }).length - offeneProjekte(daten).length;

/**
 * Hinweise zu verknüpften Zeiträumen: geändert (Titel/Daten anders als
 * zuletzt gesehen) oder fehlt (in Antrag 3000 archiviert oder gelöscht).
 * Nur, wenn ein Eingang da ist – ohne ihn weiß Dispo nichts.
 * -> [{ zeitraum, art: "geaendert"|"fehlt", projekt, felder: [{feld, alt, neu}] }]
 */
export function hinweise(daten) {
  const e = eingangVon(daten);
  if (!e) return [];
  const raus = [];
  for (const z of daten.zeitraeume ?? []) {
    if (!z?.antrag || z.archiviert) continue;
    const p = e.projekte.find((x) => x.id === z.antrag.projekt_id);
    if (!p) {
      raus.push({ zeitraum: z, art: "fehlt", projekt: null, felder: [] });
      continue;
    }
    const alt = z.antrag.gesehen_stand ?? {};
    const neu = stand(p);
    const felder = ["titel", "von", "bis"].filter((f) => (alt[f] ?? null) !== neu[f]).map((feld) => ({ feld, alt: alt[feld] ?? null, neu: neu[feld] }));
    if (felder.length) raus.push({ zeitraum: z, art: "geaendert", projekt: p, felder });
  }
  return raus;
}

/** Zahl für die Übersicht: neue Projekte + Hinweise. */
export const offenZahl = (daten) => offeneProjekte(daten).length + hinweise(daten).length;

// ---- Übernehmen ----------------------------------------------------------------

/** Vorschlag für die Vorschau (alles änderbar). */
export function vorschlag(daten, projekt) {
  return {
    modus: "neu",
    name: zeitraumName(projekt),
    von: projekt.von ?? "",
    bis: projekt.bis ?? "",
    zeitraum_id: verknuepfbar(daten)[0]?.id ?? "",
    produktionen: [],
  };
}

/**
 * Projekt übernehmen: neuen Zeitraum (Art „Projekt“) anlegen ODER einen
 * bestehenden verknüpfen. Ein Projekt hängt an höchstens einem Zeitraum.
 * -> { fehler: {feld: Satz}, daten }  (bei Fehlern daten unverändert)
 */
export function uebernehmen(daten, projekt, w) {
  if (zeitraumZu(daten, projekt.id)) return { fehler: { allgemein: "Dieses Projekt ist schon mit einem Zeitraum verknüpft." }, daten };
  const gueltig = new Set((daten.produktionen ?? []).map((p) => p.id));
  const antrag = { projekt_id: projekt.id, name: projekt.name, produktionen: (w.produktionen ?? []).filter((id) => gueltig.has(id)), gesehen_stand: stand(projekt) };
  if (w.modus === "verknuepfen") {
    const z = verknuepfbar(daten).find((x) => x.id === w.zeitraum_id);
    if (!z) return { fehler: { zeitraum_id: "Bitte einen Zeitraum wählen, der noch nicht verknüpft ist." }, daten };
    const { fehler, wert } = zeitraumPruefen({ ...z, antrag });
    if (Object.keys(fehler).length) return { fehler: { allgemein: "Dieser Zeitraum hat ungültige Angaben. Bitte erst den Zeitraum selbst prüfen." }, daten };
    return { fehler: {}, daten: eintragSetzen(daten, "zeitraeume", wert) };
  }
  const { fehler, wert } = zeitraumPruefen({ id: w.id ?? neueId(), name: w.name, art: "projekt", von: w.von, bis: w.bis, archiviert: false, antrag });
  if (Object.keys(fehler).length) return { fehler, daten };
  return { fehler: {}, daten: eintragSetzen(daten, "zeitraeume", wert) };
}

function zeitraumAendern(daten, zeitraumId, fn) {
  const z = (daten.zeitraeume ?? []).find((x) => x.id === zeitraumId);
  if (!z?.antrag) return daten;
  const { fehler, wert } = zeitraumPruefen(fn(z));
  if (Object.keys(fehler).length) {
    throw new Error("Die neuen Daten aus Antrag 3000 passen nicht zu diesem Zeitraum (z. B. Ende vor Anfang). Bitte den Zeitraum von Hand ändern und dann „So lassen“ wählen.");
  }
  return eintragSetzen(daten, "zeitraeume", wert);
}

/**
 * Hinweis „Übernehmen“: geänderter Titel und geänderte Daten kommen in den
 * Zeitraum. Fehlt in Antrag 3000 ein Datum (keine Angabe mehr), bleibt das
 * Datum in Dispo – ein Zeitraum braucht immer beide.
 */
export function aenderungUebernehmen(daten, zeitraumId) {
  const p = eingangVon(daten)?.projekte.find((x) => x.id === (daten.zeitraeume ?? []).find((z) => z.id === zeitraumId)?.antrag?.projekt_id);
  if (!p) return daten;
  return zeitraumAendern(daten, zeitraumId, (z) => {
    const alt = z.antrag.gesehen_stand ?? {};
    const neu = stand(p);
    const raus = { ...z, antrag: { ...z.antrag, name: p.name, gesehen_stand: neu } };
    if (alt.titel !== neu.titel) raus.name = zeitraumName(p);
    if (alt.von !== neu.von && neu.von) raus.von = neu.von;
    if (alt.bis !== neu.bis && neu.bis) raus.bis = neu.bis;
    return raus;
  });
}

/** Hinweis „So lassen“: Der Zeitraum bleibt, der neue Stand gilt als gesehen. */
export function soLassen(daten, zeitraumId) {
  const p = eingangVon(daten)?.projekte.find((x) => x.id === (daten.zeitraeume ?? []).find((z) => z.id === zeitraumId)?.antrag?.projekt_id);
  if (!p) return daten;
  return zeitraumAendern(daten, zeitraumId, (z) => ({ ...z, antrag: { ...z.antrag, name: p.name, gesehen_stand: stand(p) } }));
}

/** Verknüpfung lösen: Der Zeitraum bleibt, wie er ist. */
export function verknuepfungLoesen(daten, zeitraumId) {
  return zeitraumAendern(daten, zeitraumId, (z) => {
    const raus = { ...z };
    delete raus.antrag;
    return raus;
  });
}

/** Ein Projekt in der Liste ausblenden (an = true) oder wieder zeigen. */
export function ausblenden(daten, projektId, an = true) {
  const e = eingangVon(daten);
  if (!e) return daten;
  const rest = (e.ausgeblendet ?? []).filter((id) => id !== projektId);
  return { ...daten, antrag_eingang: { ...e, ausgeblendet: an ? [...rest, projektId].slice(-MAX.ausgeblendet) : rest } };
}

const datum = (iso) => (iso ? iso.split("-").reverse().join(".") : "keine Angabe");
/** Für die Anzeige eines Hinweis-Feldes. */
export const FELD_TEXT = { titel: "Titel", von: "Beginn", bis: "Ende" };
export const feldWert = (feld, w) => (feld === "titel" ? `„${w ?? ""}“` : datum(w));
