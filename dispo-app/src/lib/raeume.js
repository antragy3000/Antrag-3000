// Räume (RL1, 13.12.2026): die Seite „Spielstätten & Räume“ und die
// Raum-Auswahl im Termin-Fenster. Reine Logik, mit `npm test` prüfbar.
//
// Gespeichert wird wie bisher: Spielstätte → Räume. WARUM nicht umgebaut:
// An der Kennung eines Raums hängen Termine, Serien, Versionen und die
// Handy-Seite. Neu ist nur die Art je Raum (bestand.js, RAUM_ARTEN). Ein
// Proberaum an einem eigenen Ort ist eine Spielstätte mit genau einem
// gleichnamigen Raum (istEigenerOrt) – das regelt diese Datei, der Nutzer
// sieht nur „eigener Ort mit eigener Adresse“.
import * as b from "./bestand.js";
import * as t from "./termine.js";
import { leerSpielstaette } from "./publikum.js";

/** Wert der Auswahl „Wo?“ für einen Raum, der in keinem der Häuser liegt. */
export const EIGEN = "eigener-ort";

const nachName = (x, y) => x.localeCompare(y, "de", { numeric: true });

// ---- Anzeigen ----

/** Die Häuser für den Abschnitt „Spielstätten“ (ohne eigene Orte einzelner Räume). */
export const haeuser = (daten, mitArchiv = false) => b.sichtbar((daten.spielstaetten ?? []).filter((s) => !b.istEigenerOrt(s)), mitArchiv);

/** Alle Räume einer Art -> [{raum, spielstaette, eigen, archiviert, wo}], nach Namen. */
export function raeumeDerArt(daten, art, mitArchiv = false) {
  const liste = [];
  for (const s of daten.spielstaetten ?? []) {
    for (const r of s.raeume ?? []) {
      const archiviert = !!(r.archiviert || s.archiviert);
      if (b.raumArt(r) !== art || (archiviert && !mitArchiv)) continue;
      const eigen = b.istEigenerOrt(s);
      liste.push({ raum: r, spielstaette: s, eigen, archiviert, wo: eigen ? s.adresse.replace(/\n/g, ", ") : s.name });
    }
  }
  return liste.sort((x, y) => nachName(x.raum.name, y.raum.name));
}

/** Wie viele Einträge zeigt „Archivierte zeigen“ zusätzlich? */
export const archivZahl = (daten) =>
  (daten.spielstaetten ?? []).reduce((n, s) => n + (s.archiviert ? 1 : (s.raeume ?? []).filter((r) => r.archiviert).length), 0);

/**
 * Räume fürs Termin-Fenster, nach Art gruppiert. Archivierte nur, wenn der
 * Termin sie schon benutzt (sonst wäre die Angabe still weg).
 * -> [{k, text, raeume: [{id, text}]}]
 */
export function raumGruppen(daten, aktuell = null) {
  return b.RAUM_ARTEN.map((a) => ({
    k: a.k,
    text: a.mehrzahl,
    raeume: raeumeDerArt(daten, a.k, true)
      .filter((x) => !x.archiviert || x.raum.id === aktuell)
      .map((x) => ({ id: x.raum.id, text: t.raumText(daten, x.raum.id) + (x.archiviert ? " (archiviert)" : "") })),
  })).filter((g) => g.raeume.length);
}

/**
 * Welche Räume sind zur Zeit dieses Termins belegt? Gleiche Regel wie die
 * Warnung „Raum doppelt belegt“ (konflikte.js): Entwürfe zählen, Abgesagtes
 * nicht, direkt hintereinander ist frei.
 * -> Map(raumId -> "belegt 09:00–13:00") oder null, solange Datum/Zeit fehlen.
 */
export function raumBelegung(daten, termin) {
  const gueltig = (x) => b.datumGueltig(x?.datum) && t.zeitGueltig(x.von) && t.zeitGueltig(x.bis);
  if (!gueltig(termin)) return null;
  const { beginn, ende } = t.zeitspanne(termin);
  const je = new Map();
  for (const x of daten.termine ?? []) {
    if (!x.raum_id || x.id === termin.id || x.status === "abgesagt" || !gueltig(x)) continue;
    const z = t.zeitspanne(x);
    if (z.beginn < ende && beginn < z.ende) je.set(x.raum_id, [...(je.get(x.raum_id) ?? []), { x, beginn: z.beginn }]);
  }
  const text = (l) =>
    "belegt " +
    l
      .sort((p, q) => p.beginn - q.beginn)
      .map(({ x }) => t.zeitText(x) + (x.status === "entwurf" ? " (Entwurf)" : ""))
      .join(", ");
  return new Map([...je].map(([id, l]) => [id, text(l)]));
}

// ---- Bearbeiten (Fenster „Proberaum“ / „Besprechungsraum“) ----

/** Was der Raum noch braucht (Termine, bei eigenen Orten auch Gastspiele …). */
export function raumGebraucht(daten, raumId) {
  const f = t.raumFinden(daten, raumId);
  if (!f) return [];
  return b.istEigenerOrt(f.spielstaette) ? b.verweise(daten, "spielstaetten", f.spielstaette.id) : b.raumVerweise(daten, raumId);
}

/**
 * Darf „Wo?“ noch geändert werden? Nur solange nichts an dem Raum hängt –
 * sonst stünden alte Termine plötzlich an einem anderen Ort.
 */
export const umziehbar = (daten, raumId) => !raumGebraucht(daten, raumId).length;

/** Formular für einen neuen (raumId = null) oder vorhandenen Raum. */
export function raumFormular(daten, raumId, art = "probe") {
  const f = raumId ? t.raumFinden(daten, raumId) : null;
  if (!f) {
    const orte = haeuser(daten);
    // Bei mehreren Häusern nichts raten – „Wo?“ ist dann eine Pflichtangabe.
    return { id: b.neueId(), ort_id: b.neueId(), name: "", art, kapazitaet: "", merkmale: [], wo: orte.length > 1 ? "" : (orte[0]?.id ?? EIGEN), adresse: "" };
  }
  const eigen = b.istEigenerOrt(f.spielstaette);
  return {
    id: f.raum.id,
    ort_id: b.neueId(), // nur gebraucht, wenn der Raum an einen eigenen Ort umzieht
    name: f.raum.name,
    art: b.raumArt(f.raum),
    kapazitaet: f.raum.kapazitaet ?? "",
    merkmale: [...(f.raum.merkmale ?? [])],
    wo: eigen ? EIGEN : f.spielstaette.id,
    adresse: eigen ? f.spielstaette.adresse : "",
  };
}

const NAME_FEHLT = "Bitte einen Namen eingeben.";

/**
 * Formular prüfen und in den Bestand einsetzen.
 * -> {fehler, daten}; daten nur, wenn fehler leer ist. Fehler-Schlüssel:
 *    name, kapazitaet, wo.
 */
export function raumSpeichern(daten, f) {
  const alt = t.raumFinden(daten, f.id);
  const altS = alt?.spielstaette ?? null;
  const warEigen = !!altS && b.istEigenerOrt(altS);
  const eigen = f.wo === EIGEN;
  const raum = { rollstuhl: null, begleitung: null, archiviert: false, ...alt?.raum, id: f.id, name: f.name, art: f.art, kapazitaet: f.kapazitaet, merkmale: f.merkmale };
  const bleibt = !!altS && (eigen ? warEigen : altS.id === f.wo);
  // Alle Fehler auf einmal zeigen, nicht erst den Ort und danach den Namen.
  const ohneOrt = (wo) => ({ fehler: { ...(String(f.name ?? "").trim() ? {} : { name: NAME_FEHLT }), wo } });

  let liste = daten.spielstaetten ?? [];
  let ziel;
  if (bleibt) {
    ziel = { ...altS, raeume: altS.raeume.map((r) => (r.id === f.id ? raum : r)) };
  } else {
    if (altS) {
      if (!umziehbar(daten, f.id)) return ohneOrt("Der Raum wird schon benutzt – der Ort lässt sich nicht mehr ändern.");
      liste = warEigen ? liste.filter((s) => s.id !== altS.id) : liste.map((s) => (s.id === altS.id ? { ...s, raeume: s.raeume.filter((r) => r.id !== f.id) } : s));
    }
    if (eigen) ziel = { id: f.ort_id, raeume: [raum], barrierefrei: leerSpielstaette(), vor_ort: b.leerVorOrt(), archiviert: false };
    else {
      const haus = liste.find((s) => s.id === f.wo);
      if (!haus) return ohneOrt("Bitte wählen, wo der Raum ist.");
      ziel = { ...haus, raeume: [...haus.raeume, raum] };
    }
  }
  if (eigen) ziel = { ...ziel, name: f.name, adresse: f.adresse };

  const { fehler: roh, wert } = b.spielstaettePruefen(ziel);
  const i = ziel.raeume.findIndex((r) => r.id === f.id);
  const fehler = {};
  if (!wert.raeume[i].name) fehler.name = NAME_FEHLT;
  else if (roh[`raum-${i}`]) fehler.kapazitaet = roh[`raum-${i}`];
  if (roh.raeume) fehler.name = "In diesem Haus gibt es schon einen Raum mit diesem Namen.";
  // Etwas anderes am Haus stimmt nicht (z. B. eine halbe Mailadresse): nicht still übergehen.
  const rest = Object.keys(roh).filter((k) => k !== `raum-${i}` && k !== "raeume" && k !== "name");
  if (!Object.keys(fehler).length && rest.length) fehler.wo = `Bei „${wert.name}“ stimmt eine andere Angabe nicht: ${roh[rest[0]]} Bitte zuerst dort korrigieren.`;
  if (Object.keys(fehler).length) return { fehler };
  return { fehler, daten: { ...daten, spielstaetten: liste.some((s) => s.id === wert.id) ? liste.map((s) => (s.id === wert.id ? wert : s)) : [...liste, wert] } };
}

/** Raum ein- oder ausblenden; bei einem eigenen Ort samt dem Ort. */
export function raumArchivieren(daten, raumId, archiviert) {
  const f = t.raumFinden(daten, raumId);
  if (!f) throw new Error("Diesen Raum gibt es nicht (mehr).");
  const eigen = b.istEigenerOrt(f.spielstaette);
  return {
    ...daten,
    spielstaetten: daten.spielstaetten.map((s) =>
      s.id === f.spielstaette.id ? { ...s, ...(eigen ? { archiviert } : {}), raeume: s.raeume.map((r) => (r.id === raumId ? { ...r, archiviert } : r)) } : s,
    ),
  };
}

/** Raum löschen – nur, wenn nichts mehr darauf verweist (sonst Fehler mit Begründung). */
export function raumLoeschen(daten, raumId) {
  const f = t.raumFinden(daten, raumId);
  if (!f) throw new Error("Diesen Raum gibt es nicht (mehr).");
  if (b.istEigenerOrt(f.spielstaette)) return b.loeschen(daten, "spielstaetten", f.spielstaette.id);
  return b.eintragSetzen(daten, "spielstaetten", { ...f.spielstaette, raeume: f.spielstaette.raeume.filter((r) => r.id !== raumId) });
}
