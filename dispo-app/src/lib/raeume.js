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
 * Welche Räume sind zur Zeit dieses Termins belegt oder gesperrt? Gleiche
 * Regel wie die Warnungen „Raum doppelt belegt“ und „Raum gesperrt“
 * (konflikte.js): Entwürfe zählen, Abgesagtes nicht, direkt hintereinander
 * ist frei.
 * -> Map(raumId -> "gesperrt bis 22.01., belegt 09:00–13:00") oder null,
 *    solange Datum/Zeit fehlen.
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
  const raus = new Map();
  for (const s of daten.raumsperren ?? []) {
    if (!t.sperreGueltig(s) || raus.has(s.raum_id)) continue;
    const z = t.sperrSpanne(s);
    if (z.beginn < ende && beginn < z.ende) raus.set(s.raum_id, sperreKurz(s, termin.datum));
  }
  for (const [id, l] of je) raus.set(id, [raus.get(id), text(l)].filter(Boolean).join(", "));
  return raus;
}

// ---- Raumbuchung (R2): Häkchen „buchbar“ je Raum ----
// Steht beim Raum (Stufe 3): Der Server muss wissen, welche Räume Mitwirkende
// am Handy buchen dürfen. Nie angefasst = nicht buchbar.

export const buchbar = (r) => r?.buchbar === true;

/**
 * Das Häkchen ist vorerst nur beim Entwickeln und in der Testversion zu sehen
 * (tauri dev), nicht im fertigen Programm. WARUM: Die Handy-Karte (R3) und das
 * Abholen und Absagen in Dispo (R4) fehlen noch. Gäbe jemand jetzt einen Raum
 * frei, könnten Buchungen entstehen, die in Dispo niemand sieht.
 * Mit R4: diese Zeile und ihre Abfragen in den beiden Fenstern entfernen.
 */
export const RAUMBUCHUNG_SICHTBAR = import.meta.env?.DEV === true;

/** Erklärung in beiden Fenstern. Die Uhrzeiten legt der Server fest (dispo_buchung.rs). */
export const BUCHBAR_HILFE =
  "Wer einen persönlichen Link hat, sieht dann am Handy, wann der Raum frei ist, und bucht ihn selbst (8–22 Uhr). Bei einer Buchung sehen die anderen Uhrzeit und Rufnamen, sonst nur „belegt“.";
export const BUCHBAR_AUS = "Bestehende Buchungen bleiben gültig, bis jemand sie absagt. Neue sind nicht mehr möglich.";

// ---- Raumsperren (RL2): Räume, die zeitweise nicht nutzbar sind ----
// Eigene Liste daten.raumsperren [{id, raum_id, von_datum, bis_datum,
// ganztags, von, bis, grund}]. WARUM nicht am Raum selbst: Die Räume sind für
// den Server lesbar (Stufe 3), Sperren und ihr Grund nicht (Stufe 2) – in
// getrennten Listen kann nichts davon versehentlich mitgehen.

const tagKurz = (d, mitJahr) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${mitJahr ? d.slice(0, 4) : ""}`;

/** Für die Raum-Auswahl: "gesperrt", "gesperrt bis 22.01.", "gesperrt ab 14:00" */
function sperreKurz(s, datum) {
  if (s.ganztags !== false) return s.bis_datum > datum ? `gesperrt bis ${tagKurz(s.bis_datum)}` : "gesperrt";
  const am = t.sperrenTag([s], datum)[0]; // fehlt, wenn sie erst nach Mitternacht beginnt
  return am && am.text !== "ganztägig" ? `gesperrt ${am.text}` : "gesperrt";
}

/** Für Listen: "18.–22.01.2027" · "28.12.2026–03.01.2027" · "18.01.2027, 14:00–18:00" */
export function sperreZeit(s) {
  const [a, e] = [s.von_datum, s.bis_datum];
  if (s.ganztags === false) return a === e ? `${tagKurz(a, true)}, ${s.von}–${s.bis}` : `${tagKurz(a, true)}, ${s.von} bis ${tagKurz(e, true)}, ${s.bis}`;
  if (a === e) return tagKurz(a, true);
  if (a.slice(0, 7) === e.slice(0, 7)) return `${a.slice(8, 10)}.–${tagKurz(e, true)}`;
  return `${tagKurz(a, a.slice(0, 4) !== e.slice(0, 4))}–${tagKurz(e, true)}`;
}

/** Alle Sperren eines Raums, die früheste zuerst. */
export const sperrenVon = (daten, raumId) =>
  (daten.raumsperren ?? []).filter((s) => s.raum_id === raumId).sort((x, y) => x.von_datum.localeCompare(y.von_datum) || (x.von ?? "").localeCompare(y.von ?? ""));

/** Kurzhinweis für die Seite: laufende und kommende Sperren. -> "gesperrt 18.–22.01.2027 und 1 weitere" | "" */
export function sperrHinweis(daten, raumId, heute) {
  const l = sperrenVon(daten, raumId).filter((s) => t.sperreGueltig(s) && s.bis_datum >= heute);
  return l.length ? `gesperrt ${sperreZeit(l[0])}${l.length > 1 ? ` und ${l.length - 1} weitere` : ""}` : "";
}

/** Neue, leere Zeile im Formular. */
export const leereSperre = (raumId) => ({ id: b.neueId(), raum_id: raumId, von_datum: "", bis_datum: "", ganztags: true, von: "", bis: "", grund: "" });

/** Formularzeilen prüfen -> {fehler: {"sperre-0": Satz}, wert: [Sperre]} */
export function sperrenPruefen(zeilen) {
  const fehler = {};
  const wert = b.sperrenPruefen(zeilen, fehler, "Sperre").map((s, i) => ({ id: s.id, raum_id: zeilen[i].raum_id, von_datum: s.von_datum, bis_datum: s.bis_datum, ganztags: s.ganztags, von: s.von, bis: s.bis, grund: s.grund }));
  return { fehler, wert };
}

/**
 * Sperren dieser Räume durch die geprüften Zeilen ersetzen.
 * vorher = die Kennungen, die beim Öffnen des Fensters im Formular standen.
 * WARUM: Hat das Team inzwischen eine Sperre ergänzt, stand sie nicht im
 * Formular – sie darf beim Speichern nicht verschwinden.
 */
export function sperrenSetzen(daten, vorher, wert) {
  const raeume = new Set((daten.spielstaetten ?? []).flatMap((s) => (s.raeume ?? []).map((r) => r.id)));
  const neu = new Map(wert.filter((s) => raeume.has(s.raum_id)).map((s) => [s.id, s]));
  const weg = new Set(vorher);
  const liste = [];
  for (const s of daten.raumsperren ?? []) {
    if (neu.has(s.id)) {
      liste.push(neu.get(s.id));
      neu.delete(s.id);
    } else if (!weg.has(s.id)) liste.push(s);
  }
  return { ...daten, raumsperren: [...liste, ...neu.values()] };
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
    return { id: b.neueId(), ort_id: b.neueId(), name: "", art, kapazitaet: "", buchbar: false, merkmale: [], wo: orte.length > 1 ? "" : (orte[0]?.id ?? EIGEN), adresse: "" };
  }
  const eigen = b.istEigenerOrt(f.spielstaette);
  return {
    id: f.raum.id,
    ort_id: b.neueId(), // nur gebraucht, wenn der Raum an einen eigenen Ort umzieht
    name: f.raum.name,
    art: b.raumArt(f.raum),
    kapazitaet: f.raum.kapazitaet ?? "",
    buchbar: buchbar(f.raum),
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
  // Nur eintragen, wenn es vom gespeicherten Stand abweicht: Sonst wäre jeder
  // gespeicherte Raum für den Team-Abgleich an dieser Stelle geändert.
  if (typeof f.buchbar === "boolean" && f.buchbar !== buchbar(raum)) raum.buchbar = f.buchbar;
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
