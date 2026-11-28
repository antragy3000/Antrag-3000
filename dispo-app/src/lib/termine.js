// Termine von Dispo 3000 (Etappe D1c). Reine Logik ohne Fenster und Tresor,
// darum mit `npm test` prüfbar.
//
// Grundidee aus dem Konzept: Alles ist ein TERMIN – Probe, Vorstellung,
// Aufbau, Reise … sind dasselbe Ding mit einer anderen Art. Darum reichen
// später eine Planungsansicht und eine Konflikt-Prüfung für alles.
//
// Beteiligte werden NICHT als Namensliste abgeschrieben, sondern als Verweis
// gespeichert: „ganze Besetzung von X“, „Gruppe Szene 3 von X“, „Abteilung
// Technik“ oder eine einzelne Person. Erst beim Anzeigen wird daraus die
// Personenliste (beteiligteAufloesen). WARUM: Ändert sich die Besetzung,
// ziehen alle Termine von selbst mit.
//
// Zeiten sind "Wandzeit" (das, was auf der Uhr im Probenraum steht), ohne
// Zeitzone – das Konzept plant zunächst nur in einer Zeitzone. Rechnen mit
// Tagen geht immer über UTC, damit die Sommerzeit-Umstellung keinen Tag
// verschluckt oder doppelt zählt.
//
// Diese Datei darf bestand.js benutzen, aber nicht umgekehrt (bestand.js
// liest die Termine nur roh, um Löschen zu verhindern).
import { text, mehrzeilig, datumGueltig, datumDeutsch, ABTEILUNGEN } from "./bestand.js";

export const TERMIN_ARTEN = [
  { wert: "probe", text: "Probe" },
  { wert: "endprobe", text: "Endprobe" },
  { wert: "vorstellung", text: "Vorstellung" },
  { wert: "aufbau", text: "Aufbau" },
  { wert: "abbau", text: "Abbau" },
  { wert: "technik", text: "Technik" },
  { wert: "reise", text: "Reise" },
  { wert: "besprechung", text: "Besprechung" },
  { wert: "sonstiges", text: "Sonstiges" },
];

// Entwurf: nur die Planenden sehen ihn. Fest: später im Web-Link und
// Kalender-Abo (Etappe D3). Abgesagt: bleibt sichtbar, durchgestrichen.
export const STATUS = [
  { wert: "entwurf", text: "Entwurf" },
  { wert: "fest", text: "fest" },
  { wert: "abgesagt", text: "abgesagt" },
];

export const WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export const artText = (w) => TERMIN_ARTEN.find((a) => a.wert === w)?.text ?? w;
export const statusText = (w) => STATUS.find((s) => s.wert === w)?.text ?? w;

// ---- Datum und Uhrzeit -------------------------------------------------------

/** "HH:MM" von 00:00 bis 23:59. */
export const zeitGueltig = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const minuten = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Tag als laufende Nummer (Tage seit 1.1.1970, in UTC gerechnet). */
export function tagNummer(datum) {
  return Date.UTC(Number(datum.slice(0, 4)), Number(datum.slice(5, 7)) - 1, Number(datum.slice(8, 10))) / 86400000;
}
export const tagAusNummer = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
export const tagPlus = (datum, n) => tagAusNummer(tagNummer(datum) + n);
/** 1 = Montag … 7 = Sonntag (wie im Kalender üblich). */
export const wochentag = (datum) => ((new Date(tagNummer(datum) * 86400000).getUTCDay() + 6) % 7) + 1;
/** "Di 12.01.2027" */
export const tagText = (datum) => (datumGueltig(datum) ? `${WOCHENTAGE[wochentag(datum) - 1]} ${datumDeutsch(datum)}` : "");

/** Endet der Termin erst am Folgetag? (Ende früher als Beginn, z. B. 20:00–00:30) */
export const ueberNacht = (t) => zeitGueltig(t.von) && zeitGueltig(t.bis) && minuten(t.bis) < minuten(t.von);

/**
 * Beginn und Ende als Minuten seit 1.1.1970 00:00 (Wandzeit). Ende vor dem
 * Beginn heißt: endet am Folgetag. Grundlage für Wochenplan und Konflikte.
 */
export function zeitspanne(t) {
  const tag = tagNummer(t.datum) * 1440;
  const beginn = tag + minuten(t.von);
  let ende = tag + minuten(t.bis);
  if (ende <= beginn) ende += 1440;
  return { beginn, ende };
}

/** "10:00–14:00" bzw. "20:00–00:30 (+1 Tag)" */
export const zeitText = (t) => `${t.von}–${t.bis}${ueberNacht(t) ? " (+1 Tag)" : ""}`;

// ---- Bestand nachschlagen -------------------------------------------------------

const produktion = (daten, id) => (daten.produktionen ?? []).find((p) => p.id === id) ?? null;
const person = (daten, id) => (daten.personen ?? []).find((p) => p.id === id) ?? null;

/** Raum mit seiner Spielstätte, oder null. */
export function raumFinden(daten, raumId) {
  for (const s of daten.spielstaetten ?? []) {
    const r = s.raeume.find((x) => x.id === raumId);
    if (r) return { raum: r, spielstaette: s };
  }
  return null;
}

/** "Probebühne 2 · Halle Nord" */
export function raumText(daten, raumId) {
  const f = raumFinden(daten, raumId);
  return f ? `${f.raum.name} · ${f.spielstaette.name}` : "";
}

/**
 * Räume zur Auswahl, nach Spielstätte gruppiert. Archivierte nur, wenn der
 * Termin sie schon benutzt (sonst wäre die Angabe still weg).
 */
export function raumAuswahl(daten, aktuell = null) {
  return (daten.spielstaetten ?? [])
    .map((s) => ({
      id: s.id,
      name: s.name,
      raeume: s.raeume.filter((r) => r.id === aktuell || (!r.archiviert && !s.archiviert)),
    }))
    .filter((s) => s.raeume.length)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/** "Probe" bzw. eigener Titel; mit Produktion: "Probe · Salz im Wind". */
export function terminTitel(daten, t) {
  const p = produktion(daten, t.produktion_id);
  const kopf = t.titel || artText(t.art);
  return p ? `${kopf} · ${p.titel}` : kopf;
}

// ---- Beteiligte --------------------------------------------------------------------
// Ein Eintrag ist eines von:
//   {typ: "besetzung", produktion_id}            ganze Besetzung
//   {typ: "gruppe", produktion_id, gruppe_id}    gespeicherte Gruppe, z. B. „Szene 3“
//   {typ: "abteilung", abteilung}                z. B. „Technik“
//   {typ: "person", person_id}                   einzelne Person

/** Eindeutiger Schlüssel eines Eintrags (für Doppelte und Listen). */
export function beteiligtSchluessel(e) {
  if (e.typ === "besetzung") return `besetzung:${e.produktion_id}`;
  if (e.typ === "gruppe") return `gruppe:${e.produktion_id}:${e.gruppe_id}`;
  if (e.typ === "abteilung") return `abteilung:${e.abteilung}`;
  return `person:${e.person_id}`;
}

/** Nur Einträge behalten, die es (noch) gibt; Doppelte weg. */
function beteiligteBereinigen(liste, daten) {
  const gesehen = new Set();
  const raus = [];
  for (const e of liste ?? []) {
    let sauber = null;
    if (e?.typ === "besetzung" && produktion(daten, e.produktion_id)) sauber = { typ: "besetzung", produktion_id: e.produktion_id };
    else if (e?.typ === "gruppe" && produktion(daten, e.produktion_id)?.gruppen?.some((g) => g.id === e.gruppe_id))
      sauber = { typ: "gruppe", produktion_id: e.produktion_id, gruppe_id: e.gruppe_id };
    else if (e?.typ === "abteilung" && ABTEILUNGEN.includes(e.abteilung)) sauber = { typ: "abteilung", abteilung: e.abteilung };
    else if (e?.typ === "person" && person(daten, e.person_id)) sauber = { typ: "person", person_id: e.person_id };
    if (!sauber) continue;
    const k = beteiligtSchluessel(sauber);
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    raus.push(sauber);
  }
  return raus;
}

/** Lesbarer Name eines Eintrags: „Ganze Besetzung „Salz im Wind““ usw. */
export function beteiligtText(daten, e) {
  if (e.typ === "besetzung") return `Ganze Besetzung „${produktion(daten, e.produktion_id)?.titel ?? "?"}“`;
  if (e.typ === "gruppe") {
    const p = produktion(daten, e.produktion_id);
    const g = p?.gruppen?.find((x) => x.id === e.gruppe_id);
    return `${g?.name ?? "?"} („${p?.titel ?? "?"}“)`;
  }
  if (e.typ === "abteilung") return `Abteilung ${e.abteilung}`;
  const p = person(daten, e.person_id);
  return p ? `${p.rufname}${p.archiviert ? " (archiviert)" : ""}` : "?";
}

/**
 * Aus den Einträgen wird die Personenliste.
 * -> { personen: [Person, …] (ohne Doppelte, nach Rufname), offen: ["Rolle („Titel“)", …] }
 * - Besetzung/Gruppe: zeigt auf Rollen. Eine Rolle ohne Person ist "offen"
 *   und wird angezeigt, nicht verschluckt.
 * - Abteilung: alle nicht archivierten Personen dieser Abteilung.
 * - Ausdrücklich gewählte Personen bleiben drin, auch wenn sie archiviert sind.
 */
export function beteiligteAufloesen(daten, beteiligte) {
  const ids = new Set();
  const offen = [];
  const rollen = (p, zeilen) => {
    for (const z of zeilen) {
      if (z.person_id && person(daten, z.person_id)) ids.add(z.person_id);
      else offen.push(`${z.rolle || "Rolle ohne Namen"} („${p.titel}“)`);
    }
  };
  for (const e of beteiligte ?? []) {
    if (e.typ === "besetzung") {
      const p = produktion(daten, e.produktion_id);
      if (p) rollen(p, p.besetzung);
    } else if (e.typ === "gruppe") {
      const p = produktion(daten, e.produktion_id);
      const g = p?.gruppen?.find((x) => x.id === e.gruppe_id);
      if (g) rollen(p, p.besetzung.filter((z) => g.rollen.includes(z.id)));
    } else if (e.typ === "abteilung") {
      for (const x of daten.personen ?? []) if (!x.archiviert && x.abteilungen?.includes(e.abteilung)) ids.add(x.id);
    } else if (e.typ === "person" && person(daten, e.person_id)) {
      ids.add(e.person_id);
    }
  }
  const personen = [...ids].map((id) => person(daten, id)).sort((a, b) => a.rufname.localeCompare(b.rufname, "de"));
  return { personen, offen: [...new Set(offen)] };
}

/**
 * Was sich hinzufügen lässt, gruppiert für ein Auswahlfeld. Die gewählte
 * Produktion steht vorn (Besetzung und ihre Gruppen). Schon gewählte
 * Einträge fehlen, archivierte Personen auch.
 * -> [{ gruppe: "…", optionen: [{ schluessel, eintrag, text }] }]
 */
export function beteiligteAuswahl(daten, produktionId, schon = []) {
  const vergeben = new Set(schon.map(beteiligtSchluessel));
  const opt = (eintrag) => ({ schluessel: beteiligtSchluessel(eintrag), eintrag, text: beteiligtText(daten, eintrag) });
  const frei = (o) => !vergeben.has(o.schluessel);
  const gruppen = [];
  const p = produktion(daten, produktionId);
  if (p) {
    const o = [opt({ typ: "besetzung", produktion_id: p.id }), ...(p.gruppen ?? []).map((g) => opt({ typ: "gruppe", produktion_id: p.id, gruppe_id: g.id }))];
    gruppen.push({ gruppe: `Produktion „${p.titel}“`, optionen: o.filter(frei) });
  }
  gruppen.push({ gruppe: "Abteilungen", optionen: ABTEILUNGEN.map((a) => opt({ typ: "abteilung", abteilung: a })).filter(frei) });
  const leute = (daten.personen ?? [])
    .filter((x) => !x.archiviert)
    .slice()
    .sort((a, b) => a.rufname.localeCompare(b.rufname, "de"));
  gruppen.push({ gruppe: "Einzelne Personen", optionen: leute.map((x) => opt({ typ: "person", person_id: x.id })).filter(frei) });
  return gruppen.filter((g) => g.optionen.length);
}

// ---- Prüfen ---------------------------------------------------------------------------

/** Neuer Termin mit Vorschlagswerten. */
export function neuerTermin(id, datum, produktionId = null) {
  return {
    id,
    art: "probe",
    titel: "",
    datum,
    von: "10:00",
    bis: "14:00",
    produktion_id: produktionId,
    raum_id: null,
    status: "entwurf",
    beteiligte: produktionId ? [{ typ: "besetzung", produktion_id: produktionId }] : [],
    hinweis: "",
    notiz: "",
    serie: null,
  };
}

/**
 * Formular -> {fehler, wert}. fehler ist {feld: "Satz für Menschen"}.
 * Datenstufen (Konzept): hinweis = später im Web-Link sichtbar (Stufe 3),
 * notiz = nur dieser Rechner (Stufe 1).
 */
export function terminPruefen(f, daten) {
  const fehler = {};
  const wert = {
    id: f.id,
    art: TERMIN_ARTEN.some((a) => a.wert === f.art) ? f.art : "probe",
    titel: text(f.titel),
    datum: f.datum ?? "",
    von: f.von ?? "",
    bis: f.bis ?? "",
    produktion_id: produktion(daten, f.produktion_id) ? f.produktion_id : null,
    raum_id: raumFinden(daten, f.raum_id) ? f.raum_id : null,
    status: STATUS.some((s) => s.wert === f.status) ? f.status : "entwurf",
    beteiligte: beteiligteBereinigen(f.beteiligte, daten),
    hinweis: mehrzeilig(f.hinweis, 500),
    notiz: mehrzeilig(f.notiz, 1000),
    serie: f.serie ?? null,
  };
  if (!datumGueltig(wert.datum)) fehler.datum = "Bitte ein Datum wählen.";
  if (!zeitGueltig(wert.von)) fehler.von = "Bitte eine Uhrzeit für den Beginn eingeben, z. B. 10:00.";
  if (!zeitGueltig(wert.bis)) fehler.bis = "Bitte eine Uhrzeit für das Ende eingeben, z. B. 14:00.";
  if (!fehler.von && !fehler.bis && wert.von === wert.bis) fehler.bis = "Beginn und Ende sind gleich.";
  return { fehler, wert };
}

// ---- Ändern: geben neue Daten zurück -----------------------------------------------

/** Termin hinzufügen oder ersetzen (gleiche id). */
export function terminSetzen(daten, termin) {
  if (!termin?.id) throw new Error("Termin ohne Kennung.");
  const alt = daten.termine ?? [];
  const termine = alt.some((t) => t.id === termin.id) ? alt.map((t) => (t.id === termin.id ? termin : t)) : [...alt, termin];
  return { ...daten, termine };
}

export function terminLoeschen(daten, id) {
  if (!(daten.termine ?? []).some((t) => t.id === id)) throw new Error("Diesen Termin gibt es nicht (mehr).");
  return { ...daten, termine: daten.termine.filter((t) => t.id !== id) };
}

// ---- Anzeigen -----------------------------------------------------------------------

/** Nach Datum und Beginn sortiert. */
export const sortiert = (termine) =>
  (termine ?? []).slice().sort((a, b) => a.datum.localeCompare(b.datum) || a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis));

/**
 * Termine für die Liste: optional nur ein Zeitraum (von–bis) und ab einem
 * Tag, nach Tagen gruppiert. -> [{ datum, termine: [...] }]
 */
export function nachTagen(termine, { von = null, bis = null, ab = null } = {}) {
  const tage = [];
  for (const t of sortiert(termine)) {
    if (von && t.datum < von) continue;
    if (bis && t.datum > bis) continue;
    if (ab && t.datum < ab) continue;
    const letzter = tage[tage.length - 1];
    if (letzter?.datum === t.datum) letzter.termine.push(t);
    else tage.push({ datum: t.datum, termine: [t] });
  }
  return tage;
}

/** "Lea, Kim, Mira und 3 weitere" */
export function namenKurz(personen, max = 4) {
  const n = personen.map((p) => p.rufname);
  if (n.length <= max) return n.join(", ");
  return `${n.slice(0, max).join(", ")} und ${n.length - max} weitere`;
}
