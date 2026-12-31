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
import { vorstellungBf, leerVorstellung, vorstellungKanon } from "./publikum.js";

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

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// ---- Sperrtermine (wann eine Person nicht kann; Prüfung in bestand.js) ----

/** Gültiger Sperrtermin? (Halb ausgefüllte Daten zählen nicht.) */
export const sperreGueltig = (s) =>
  datumGueltig(s?.von_datum) && datumGueltig(s?.bis_datum) && s.bis_datum >= s.von_datum && (s.ganztags !== false || (zeitGueltig(s.von) && zeitGueltig(s.bis)));

/** Minuten wie bei zeitspanne(): ganztägig = 00:00 am ersten bis 24:00 am letzten Tag. */
export function sperrSpanne(s) {
  const a = tagNummer(s.von_datum) * 1440;
  const e = tagNummer(s.bis_datum) * 1440;
  return s.ganztags !== false ? { beginn: a, ende: e + 1440 } : { beginn: a + minuten(s.von), ende: e + minuten(s.bis) };
}

/** "am Di 12.01.2027" · "vom … bis …" · mit Uhrzeiten, wenn nicht ganztägig */
export function sperrText(s) {
  const ein = s.von_datum === s.bis_datum;
  if (s.ganztags !== false) return ein ? `am ${tagText(s.von_datum)}` : `vom ${tagText(s.von_datum)} bis ${tagText(s.bis_datum)}`;
  return ein ? `am ${tagText(s.von_datum)}, ${s.von}–${s.bis}` : `vom ${tagText(s.von_datum)}, ${s.von} bis ${tagText(s.bis_datum)}, ${s.bis}`;
}

/** Sperren einer Person an einem Tag -> [{ sperre, text: "ganztägig" | "ab 14:00" | "bis 12:00" | "14:00–18:00" }] */
export const sperrenAm = (person, datum) => sperrenTag(person?.sperrtermine, datum);

/** Wie sperrenAm, für eine beliebige Liste von Sperren (Personen oder Räume). */
export function sperrenTag(sperren, datum) {
  const tag = tagNummer(datum) * 1440;
  const liste = [];
  for (const s of sperren ?? []) {
    if (!sperreGueltig(s)) continue;
    const { beginn, ende } = sperrSpanne(s);
    if (ende <= tag || beginn >= tag + 1440) continue;
    const a = Math.max(beginn, tag) - tag;
    const e = Math.min(ende, tag + 1440) - tag;
    // 23:59 gilt als Tagesende (so endet „ab 14 Uhr“ aus einer Anfrage).
    const ganzAus = e >= 1439;
    const text = a === 0 && ganzAus ? "ganztägig" : a === 0 ? `bis ${hhmm(e)}` : ganzAus ? `ab ${hhmm(a)}` : `${hhmm(a)}–${hhmm(e)}`;
    // weich = übernommenes „vielleicht“ (W4b-2): wird eigens gezeigt.
    liste.push({ sperre: s, text, weich: s.weich === true });
  }
  return liste;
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
  if (!f) return "";
  // Eigener Ort (bestand.istEigenerOrt): Raum und Ort heißen gleich – nur einmal nennen.
  return f.raum.name === f.spielstaette.name ? f.raum.name : `${f.raum.name} · ${f.spielstaette.name}`;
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
export function beteiligteBereinigen(liste, daten) {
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
      else offen.push(`${z.rolle || (z.art === "aufgabe" ? "Aufgabe ohne Namen" : "Rolle ohne Namen")} („${p.titel}“)`);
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

// Wer leitet eine Vorstellung am Abend? Meist jemand aus diesen Abteilungen –
// die stehen in der Auswahl oben, alle anderen darunter (Nutzer 29.11.).
export const LEITUNG_ABTEILUNGEN = ["Regie", "Dramaturgie", "Produktion & Leitung"];

/**
 * Auswahl für die Abendspielleitung, gruppiert. Archivierte Personen nur,
 * wenn sie schon gewählt sind.
 * -> [{ gruppe, personen: [Person, …] }] (leere Gruppen fehlen)
 */
/** Rufname der Abendspielleitung (nur bei Vorstellungen), sonst "". */
export function abendspielleitungName(daten, termin) {
  if (termin?.art !== "vorstellung" || !termin.abendspielleitung_id) return "";
  return person(daten, termin.abendspielleitung_id)?.rufname ?? "";
}

export function abendspielleitungAuswahl(daten, gewaehlt = null) {
  const leute = (daten.personen ?? [])
    .filter((x) => !x.archiviert || x.id === gewaehlt)
    .slice()
    .sort((a, b) => a.rufname.localeCompare(b.rufname, "de"));
  const passt = (x) => (x.abteilungen ?? []).some((a) => LEITUNG_ABTEILUNGEN.includes(a));
  return [
    { gruppe: "Regie, Dramaturgie, Produktion & Leitung", personen: leute.filter(passt) },
    { gruppe: leute.some(passt) ? "Weitere Personen" : "Personen", personen: leute.filter((x) => !passt(x)) },
  ].filter((g) => g.personen.length);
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
    barrierefrei: leerVorstellung(),
    oeffentlich: true,
    gastspiel_id: null, // seit D2d: gehört der Termin zu einem Gastspiel?
    abendspielleitung_id: null, // nur bei Vorstellungen: wer leitet den Abend?
    serie: null,
  };
}

/**
 * Formular -> {fehler, wert}. fehler ist {feld: "Satz für Menschen"}.
 * Datenstufen (Konzept): hinweis = später im Web-Link sichtbar (Stufe 3),
 * notiz = nur dieser Rechner (Stufe 1).
 */
export function terminPruefen(f, daten) {
  const art = TERMIN_ARTEN.some((a) => a.wert === f.art) ? f.art : "probe";
  const bf = vorstellungBf(f.barrierefrei, art);
  const fehler = { ...bf.fehler };
  const wert = {
    id: f.id,
    art,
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
    // Angebote für das Publikum (D2a) – nur bei Vorstellungen, öffentlich.
    barrierefrei: bf.wert,
    // Erscheint die Vorstellung im öffentlichen Spielplan (D2b)? Standard ja;
    // aus z. B. für eine geschlossene Schulvorstellung. Nur bei Vorstellungen.
    oeffentlich: art === "vorstellung" ? f.oeffentlich !== false : true,
    // Zugehörigkeit zu einer Serie nur, wenn es die Serie gibt.
    // Gastspiel (D2d): nur, wenn es das Gastspiel gibt.
    gastspiel_id: (daten.gastspiele ?? []).some((g) => g.id === f.gastspiel_id) ? f.gastspiel_id : null,
    // Abendspielleitung: nur bei Vorstellungen und nur, wenn es die Person gibt.
    // Stufe 3 seit 30.11.2026 (Nutzer): Die Person sieht es in ihrem Web-Link.
    abendspielleitung_id: art === "vorstellung" && person(daten, f.abendspielleitung_id) ? f.abendspielleitung_id : null,
    serie: (daten.serien ?? []).some((s) => s.id === f.serie?.id) && datumGueltig(f.serie?.tag) ? { id: f.serie.id, tag: f.serie.tag } : null,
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

/** Einen Termin löschen (gehört er zu einer Serie, siehe serienTerminLoeschen). */
export const terminLoeschen = (daten, id) => serienTerminLoeschen(daten, id);

// ---- Serien ---------------------------------------------------------------------------
// Eine SERIE ist eine Vorlage (alles außer dem Datum) plus ein Muster
// (Wochentage, erster und letzter Tag). Daraus entstehen echte Einzeltermine,
// jeder mit dem Vermerk serie: {id, tag} – "tag" ist der Tag laut Muster.
// WARUM echte Termine statt "Regel, die beim Anzeigen ausgerechnet wird":
// So geht jede Prüfung (Konflikte, Liste, PDF) mit einfachen Terminen um.
//
// - Einen Tag allein ändern: nur dieser Termin ändert sich.
// - "Abweichend" wird NICHT gespeichert, sondern verglichen (Termin ↔
//   Vorlage). Wer einen Tag nur öffnet und speichert, ändert also nichts.
// - Serie ab einem Tag ändern: Felder, die noch wie die alte Vorlage waren,
//   bekommen den neuen Wert; eigens geänderte bleiben. Frühere Tage bleiben
//   unberührt – die Serie wird dafür geteilt.
// - Einen Tag löschen: Er wird als Ausnahme gemerkt und kommt nicht wieder.

export const VORLAGE_FELDER = ["art", "titel", "von", "bis", "produktion_id", "raum_id", "status", "beteiligte", "hinweis", "notiz", "barrierefrei", "oeffentlich", "gastspiel_id", "abendspielleitung_id"];
const FELD_NAMEN = {
  art: "Art",
  titel: "Titel",
  von: "Beginn",
  bis: "Ende",
  produktion_id: "Produktion",
  raum_id: "Raum",
  status: "Status",
  beteiligte: "Beteiligte",
  hinweis: "Hinweis",
  notiz: "Notiz",
  barrierefrei: "Barrierefreiheit",
  oeffentlich: "öffentlich ja/nein",
  gastspiel_id: "Gastspiel",
  abendspielleitung_id: "Abendspielleitung",
};
export const MAX_SERIE = 400;
const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// Felder, die es erst seit einer späteren Etappe gibt: Fehlt eines (alte
// Serie, alter Termin), zählt es als leer – sonst gälte jeder alte Tag
// plötzlich als „eigens geändert“.
// notiz: steht nur auf diesem Rechner (Stufe 1) – fehlt sie (z. B. Serie vom Team, D3b), zählt sie als leer.
const FELD_STANDARD = { barrierefrei: leerVorstellung, oeffentlich: () => true, gastspiel_id: () => null, abendspielleitung_id: () => null, notiz: () => "" };
// Barrierefreiheit immer in gleicher Form (ältere Termine ohne „sprachen“).
const feld = (x, f) => (f === "barrierefrei" ? vorstellungKanon(x?.[f]) : (x?.[f] ?? FELD_STANDARD[f]?.() ?? null));

/** Nur die Felder der Vorlage, als Kopie. */
export function vorlageAus(t) {
  return Object.fromEntries(VORLAGE_FELDER.map((f) => [f, JSON.parse(JSON.stringify(feld(t, f)))]));
}

/** Alle Tage des Musters (höchstens MAX_SERIE + 1, damit "zu viele" erkennbar bleibt). */
export function serienTage(muster) {
  const tage = [];
  const ende = tagNummer(muster.bis_datum);
  for (let n = tagNummer(muster.von_datum); n <= ende && tage.length <= MAX_SERIE; n++) {
    const d = tagAusNummer(n);
    if (muster.wochentage.includes(wochentag(d))) tage.push(d);
  }
  return tage;
}

/** Muster aus dem Formular -> {fehler, wert}. */
export function musterPruefen(m) {
  const fehler = {};
  const wert = {
    wochentage: [...new Set((m?.wochentage ?? []).map(Number))].filter((w) => Number.isInteger(w) && w >= 1 && w <= 7).sort(),
    von_datum: m?.von_datum ?? "",
    bis_datum: m?.bis_datum ?? "",
  };
  if (!wert.wochentage.length) fehler.wochentage = "Bitte mindestens einen Wochentag wählen.";
  if (!datumGueltig(wert.von_datum)) fehler.von_datum = "Bitte den ersten Tag wählen.";
  if (!datumGueltig(wert.bis_datum)) fehler.bis_datum = "Bitte den letzten Tag der Serie wählen.";
  else if (!fehler.von_datum && wert.bis_datum < wert.von_datum) fehler.bis_datum = "Der letzte Tag liegt vor dem ersten.";
  if (!Object.keys(fehler).length) {
    const n = serienTage(wert).length;
    if (!n) fehler.wochentage = "Zwischen erstem und letztem Tag liegt keiner der gewählten Wochentage.";
    else if (n > MAX_SERIE) fehler.bis_datum = `Das wären mehr als ${MAX_SERIE} Termine – bitte einen früheren letzten Tag wählen.`;
  }
  return { fehler, wert };
}

/** "Mo–Fr" bzw. "Mo, Mi, Fr" */
export function wochentageText(tage) {
  const s = [...tage].sort();
  const teile = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    teile.push(j - i >= 2 ? `${WOCHENTAGE[s[i] - 1]}–${WOCHENTAGE[s[j] - 1]}` : s.slice(i, j + 1).map((x) => WOCHENTAGE[x - 1]).join(", "));
    i = j;
  }
  return teile.join(", ");
}

/** "Mo–Fr, 11.01.2027 bis 29.01.2027" */
export const musterText = (m) => `${wochentageText(m.wochentage)}, ${datumDeutsch(m.von_datum)} bis ${datumDeutsch(m.bis_datum)}`;

export const serieFinden = (daten, id) => (daten.serien ?? []).find((s) => s.id === id) ?? null;

/** Worin weicht dieser Termin von seiner Serie ab? -> ["Beginn", "Raum", …] */
export function abweichungen(daten, t) {
  const s = t.serie && serieFinden(daten, t.serie.id);
  if (!s) return [];
  const liste = VORLAGE_FELDER.filter((f) => !gleich(feld(t, f), feld(s.vorlage, f))).map((f) => FELD_NAMEN[f]);
  if (t.datum !== t.serie.tag) liste.unshift("Datum");
  return liste;
}

/** Neue Serie anlegen: Vorlage aus dem (geprüften) Termin, ein Termin je Tag. */
export function serieAnlegen(daten, termin, muster, neueId) {
  const serie = { id: neueId(), vorlage: vorlageAus(termin), muster, ausnahmen: [] };
  const neue = serienTage(muster).map((tag) => ({ ...vorlageAus(termin), id: neueId(), datum: tag, serie: { id: serie.id, tag } }));
  if (!neue.length) throw new Error("Diese Serie ergibt keinen einzigen Termin.");
  return { ...daten, serien: [...(daten.serien ?? []), serie], termine: [...(daten.termine ?? []), ...neue] };
}

/**
 * Serie ab dem Tag `ab` ändern (oder mit loeschen: true ab dort löschen).
 * Gibt die neuen Daten UND eine Vorschau zurück – das Fenster ruft es erst
 * zum Anzeigen ("Das passiert …"), dann zum Speichern auf.
 * -> { daten, neu: Zahl, geaendert: [Termine], entfallen: [Termine], wichtig: [Termine] }
 *    wichtig = wegfallende Termine, die fest/abgesagt oder eigens geändert sind.
 */
export function serienPlan(daten, serieId, { vorlage = null, muster = null, ab, loeschen = false }, neueId) {
  const serie = serieFinden(daten, serieId);
  if (!serie) throw new Error("Diese Serie gibt es nicht (mehr).");
  const eigene = (daten.termine ?? []).filter((t) => t.serie?.id === serieId);
  const frueher = eigene.filter((t) => t.serie.tag < ab);
  const betroffen = eigene.filter((t) => t.serie.tag >= ab);
  const termine = (daten.termine ?? []).filter((t) => t.serie?.id !== serieId).concat(frueher);
  const serien = (daten.serien ?? []).filter((s) => s.id !== serieId);
  const ausnahmen = serie.ausnahmen ?? [];

  // Frühere Tage behalten den alten Teil der Serie (mit gekürztem Muster).
  const teilen = frueher.length > 0;
  if (teilen) serien.push({ ...serie, muster: { ...serie.muster, bis_datum: tagPlus(ab, -1) }, ausnahmen: ausnahmen.filter((a) => a < ab) });

  const geaendert = [];
  const entfallen = [];
  let neu = 0;
  if (loeschen) {
    entfallen.push(...betroffen);
  } else {
    const neueSerie = {
      id: teilen ? neueId() : serie.id,
      vorlage: vorlageAus(vorlage),
      muster: { ...muster, von_datum: teilen && muster.von_datum < ab ? ab : muster.von_datum },
      ausnahmen: ausnahmen.filter((a) => a >= ab),
    };
    const tage = serienTage(neueSerie.muster).filter((d) => d >= ab && !neueSerie.ausnahmen.includes(d));
    const vorhanden = new Map(betroffen.map((t) => [t.serie.tag, t]));
    for (const t of betroffen) {
      if (!tage.includes(t.serie.tag)) {
        entfallen.push(t);
        continue;
      }
      const n = { ...t, serie: { id: neueSerie.id, tag: t.serie.tag } };
      // Nur Felder, die noch wie die alte Vorlage waren, folgen der neuen.
      for (const f of VORLAGE_FELDER) if (gleich(feld(t, f), feld(serie.vorlage, f))) n[f] = JSON.parse(JSON.stringify(feld(neueSerie.vorlage, f)));
      // Angebote fürs Publikum gibt es nur bei Vorstellungen – wird die Serie
      // z. B. zur Probe, fallen auch eigens eingetragene Angebote weg.
      if (n.art !== "vorstellung") {
        n.barrierefrei = leerVorstellung();
        n.oeffentlich = true;
      }
      if (!gleich({ ...n, serie: null }, { ...t, serie: null })) geaendert.push(n);
      termine.push(n);
    }
    for (const tag of tage) {
      if (vorhanden.has(tag)) continue;
      termine.push({ ...vorlageAus(neueSerie.vorlage), id: neueId(), datum: tag, serie: { id: neueSerie.id, tag } });
      neu++;
    }
    if (termine.some((t) => t.serie?.id === neueSerie.id)) serien.push(neueSerie);
  }
  const wichtig = entfallen.filter((t) => t.status !== "entwurf" || abweichungen(daten, t).length || hatBericht(daten, t.id) || hatProbeplan(daten, t.id));
  return { daten: berichteAufraeumen({ ...daten, serien, termine }), neu, geaendert, entfallen, wichtig };
}

/** Einen Tag einer Serie löschen: als Ausnahme merken; letzte Termin -> Serie weg. */
export function serienTerminLoeschen(daten, id) {
  const t = (daten.termine ?? []).find((x) => x.id === id);
  if (!t) throw new Error("Diesen Termin gibt es nicht (mehr).");
  const rest = berichteAufraeumen({ ...daten, termine: daten.termine.filter((x) => x.id !== id) });
  if (!t.serie) return rest;
  const nochDa = rest.termine.some((x) => x.serie?.id === t.serie.id);
  const serien = (daten.serien ?? [])
    .filter((s) => s.id !== t.serie.id || nochDa)
    .map((s) => (s.id === t.serie.id ? { ...s, ausnahmen: [...new Set([...(s.ausnahmen ?? []), t.serie.tag])].sort() } : s));
  return { ...rest, serien };
}

// ---- Berichte (D2c) und Probepläne (PP1) -----------------------------------------
// Berichte und Probepläne liegen in eigenen Listen (siehe berichte.js,
// probeplan.js). Hier nur das Nötigste, damit ein gelöschter Termin seinen
// Bericht und seinen Probeplan mitnimmt.

/** Gibt es einen Proben- oder Abendbericht zu diesem Termin? */
export const hatBericht = (daten, id) => (daten.berichte ?? []).some((b) => b.termin_id === id);

/** Gibt es einen Probeplan (Ablauf in Blöcken) zu diesem Termin? */
export const hatProbeplan = (daten, id) => (daten.probeplaene ?? []).some((p) => p.termin_id === id);

/** Berichte und Probepläne ohne Termin entfernen. */
function berichteAufraeumen(daten) {
  if (!daten.berichte?.length && !daten.probeplaene?.length) return daten;
  const ids = new Set((daten.termine ?? []).map((t) => t.id));
  const raus = { ...daten };
  if (daten.berichte?.length) raus.berichte = daten.berichte.filter((b) => ids.has(b.termin_id));
  if (daten.probeplaene?.length) raus.probeplaene = daten.probeplaene.filter((p) => ids.has(p.termin_id));
  return raus;
}

// ---- Anzeigen -----------------------------------------------------------------------

/**
 * Nach Datum und Beginn sortiert; bei gleicher Zeit nach Titel, dann nach
 * Kennung. WARUM: Die
 * Liste ist auf jedem Planungsrechner anders gereiht (Neues vom Team steht
 * hinten). Ohne festen Gleichstand sähe dieselbe Dispo dort anders aus – und
 * „Zuletzt verschickt“ hielte sie für geändert.
 */
export const sortiert = (termine) =>
  (termine ?? []).slice().sort((a, b) => a.datum.localeCompare(b.datum) || a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis) || (a.titel ?? "").localeCompare(b.titel ?? "", "de") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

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
