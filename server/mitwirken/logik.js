// Handy-Seite „Meine Termine“ (Dispo 3000, Web-App W3) – reine Logik.
//
// Diese Datei rechnet nur (kein Netz, keine Seite, kein Speicher). Darum
// lässt sie sich mit Node testen: dispo-app/tests/mitwirken-test.mjs.
// seite.js nutzt sie, um die Seite zu füllen.
//
// Bewusst nur Sprachmittel, die auch ältere Handys können (etwa ab iOS 14 /
// Android-Browsern von 2020) – z. B. kein toSorted, kein AbortSignal.timeout.
//
// Der Link einer Person sieht so aus:
//   https://sync.antrag3000.de/mitwirken/#s=<Seiten-Schlüssel>&k=<Kalender-Schlüssel>&b=<Briefkasten>
// (b = öffentlicher Teil des Briefkastens für Abendberichte, W5; ältere Links haben ihn nicht.)
// Alles hinter # schickt der Browser NIE an einen Server – die Schlüssel
// bleiben auf dem Handy. Die Seite schickt den Seiten-Schlüssel nur in einer
// Kopfzeile an /mitwirken/daten; der Server kennt davon nur den Fingerabdruck.

export const SCHLUESSEL = /^[A-Za-z0-9_-]{22}$/;
// Öffentlicher Teil des Briefkastens (W5, briefkasten.js): 65 Byte P-256,
// base64url = 87 Zeichen, beginnt immer mit „B“ (erstes Byte 4). Damit lassen
// sich Abendberichte verschließen, aber nicht lesen – kein Geheimnis.
export const BRIEFKASTEN = /^B[A-Za-z0-9_-]{86}$/;

/** "#s=…&k=…&b=…" -> { s, k, b } (je null, wenn fehlend oder kaputt). */
export function schluesselAusFragment(fragment) {
  const p = new URLSearchParams(String(fragment ?? "").replace(/^#/, ""));
  const gut = (v) => (v && SCHLUESSEL.test(v) ? v : null);
  const b = p.get("b");
  return { s: gut(p.get("s")), k: gut(p.get("k")), b: b && BRIEFKASTEN.test(b) ? b : null };
}

/** Eingefügter Link (ganze Adresse oder nur der Teil hinter #) -> { s, k, b }. */
export function schluesselAusText(text) {
  const t = String(text ?? "").trim();
  const i = t.indexOf("#");
  return schluesselAusFragment(i >= 0 ? t.slice(i) : t);
}

export const fragmentVon = ({ s, k, b }) => `#s=${s}` + (k ? `&k=${k}` : "") + (b ? `&b=${b}` : "");

/** Termin-Arten wie in Dispo (termine.js, TERMIN_ARTEN – ein Test prüft das). */
export const ARTEN = {
  probe: "Probe",
  endprobe: "Endprobe",
  vorstellung: "Vorstellung",
  aufbau: "Aufbau",
  abbau: "Abbau",
  technik: "Technik",
  reise: "Reise",
  besprechung: "Besprechung",
  sonstiges: "Sonstiges",
};
export const artText = (a) => ARTEN[a] ?? "Termin";

const WOCHENTAG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MONAT = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

const datumOk = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** Kalendertag ohne Zeitzonen-Falle (UTC-Mittag). */
const tagVon = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), 12));

/** "2027-01-12" -> "Dienstag, 12. Januar 2027" */
export function datumLang(s) {
  if (!datumOk(s)) return "";
  const d = tagVon(s);
  return `${WOCHENTAG[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONAT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "2027-01-12" -> "12.01.2027" */
export const datumKurz = (s) => (datumOk(s) ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : "");

/** Heutiges Datum auf diesem Gerät (Ortszeit) als JJJJ-MM-TT. */
export function heuteLokal(jetzt = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}`;
}

/** Uhrzeit-Zeile: "10:00–14:00", "ab 10:00", "ganztägig". */
export function zeitText(t) {
  if (!t.von) return "ganztägig";
  if (!t.bis || t.bis === t.von) return `ab ${t.von}`;
  return `${t.von}–${t.bis}` + (t.bis < t.von ? " (bis zum nächsten Tag)" : "");
}

/** Überschrift eines Termins: Titel (sonst Art), dazu die Produktion. */
export function titelText(t) {
  const grund = String(t.titel ?? "").trim() || artText(t.art);
  const prod = String(t.produktion ?? "").trim();
  return prod && !grund.includes(prod) ? `${grund} – ${prod}` : grund;
}

/**
 * Abendspielleitung: für die Person selbst „Du leitest …“, für die anderen
 * Beteiligten der Rufname. -> { text, ich } oder null.
 */
export function leitung(t) {
  if (t?.abendspielleitung === true) return { text: "Du leitest diesen Abend (Abendspielleitung).", ich: true };
  const name = typeof t?.abendspielleitung_name === "string" ? t.abendspielleitung_name.trim() : "";
  return name ? { text: `Abendspielleitung: ${name}`, ich: false } : null;
}

/** "Probebühne, Haupthaus" und die Adresse in einer Zeile. */
export function ortText(o) {
  if (!o) return "";
  const adresse = String(o.adresse ?? "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
    .join(", ");
  return [o.raum, o.spielstaette, adresse].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
}

/**
 * Termine nach Tagen gruppieren. -> { kommend: [{datum, titel, termine}],
 * frueher: [...] } – „früher“ = vor heute (die letzten 30 Tage).
 */
export function nachTagen(termine, heute) {
  const tage = new Map();
  for (const t of termine ?? []) {
    if (!t || !datumOk(t.datum)) continue;
    if (!tage.has(t.datum)) tage.set(t.datum, []);
    tage.get(t.datum).push(t);
  }
  const liste = [...tage.keys()]
    .sort()
    .map((datum) => ({
      datum,
      titel: (datum === heute ? "Heute · " : "") + datumLang(datum),
      termine: [...tage.get(datum)].sort((a, b) => (a.von || "").localeCompare(b.von || "")),
    }));
  return { kommend: liste.filter((g) => g.datum >= heute), frueher: liste.filter((g) => g.datum < heute).reverse() };
}

/** Kalender-Adressen: webcal (öffnet die Kalender-App) und https (zum Kopieren). */
export function kalenderAdressen(herkunft, k) {
  if (!k || !SCHLUESSEL.test(k)) return null;
  const https = `${herkunft}/kalender/${k}.ics`;
  return { https, webcal: https.replace(/^https?:/, "webcal:") };
}

/** Passt eine Server-Antwort zur erwarteten Form? (sonst wie offline behandeln) */
export function antwortGueltig(d) {
  return !!d && d.format === "dispo-mitwirken" && Array.isArray(d.termine) && typeof d.rufname === "string";
}

/** Anfragen aus einer Antwort (ältere Kopien haben keine). */
export const anfragenVon = (d) => (Array.isArray(d?.anfragen) ? d.anfragen.filter((a) => a && typeof a.id === "string" && tageVon(a).length) : []);

/**
 * Was zeigt die Seite nach einem Abruf? ergebnis = { status } oder
 * { fehler: true } (kein Netz). kopie = zuletzt gespeicherte Antwort.
 * -> { zustand: "aktuell"|"kopie"|"leer"|"keine-verbindung", daten, kopieBehalten }
 *   aktuell          – frische Daten zeigen und als Kopie merken
 *   leer             – Server sagt 404: Link zeigt gerade nichts (Kopie löschen,
 *                      Schlüssel behalten – z. B. Plan kurz zurückgezogen)
 *   kopie            – kein Netz/Server-Störung: gespeicherte Kopie zeigen
 *   zu-alt           – dito, aber die Kopie ist abgelaufen (kopieFrisch): nicht
 *                      mehr zeigen und löschen
 *   keine-verbindung – dito, aber ohne Kopie
 */
export function zustandNach(ergebnis, kopie, jetzt = new Date()) {
  if (ergebnis?.status === 200 && antwortGueltig(ergebnis.daten)) return { zustand: "aktuell", daten: ergebnis.daten, kopieBehalten: true };
  if (ergebnis?.status === 404) return { zustand: "leer", daten: null, kopieBehalten: false };
  if (kopie && antwortGueltig(kopie.daten)) {
    if (!kopieFrisch(kopie, jetzt)) return { zustand: "zu-alt", daten: null, geholt_am: kopie.geholt_am, kopieBehalten: false };
    return { zustand: "kopie", daten: kopie.daten, geholt_am: kopie.geholt_am, kopieBehalten: true };
  }
  return { zustand: "keine-verbindung", daten: null, kopieBehalten: true };
}

// Ohne Netz zeigt das Handy den zuletzt geholten Stand – aber nicht ewig: Ein
// inzwischen gesperrter Link soll offline nicht für immer weiter Termine
// zeigen (gesperrt merkt das Handy erst, wenn es den Server erreicht).
export const KOPIE_TAGE = 14;
const TAG_MS = 24 * 60 * 60 * 1000;

/**
 * Darf eine gespeicherte Kopie noch gezeigt werden? Höchstens KOPIE_TAGE alt
 * und nur, solange der Link laut Kopie gilt (gueltig_bis, einschließlich).
 * Steht die Uhr des Handys deutlich VOR dem Abholzeitpunkt (verstellt), gilt
 * die Kopie auch als abgelaufen – lieber einmal zu streng.
 */
export function kopieFrisch(kopie, jetzt = new Date()) {
  const geholt = new Date(kopie?.geholt_am ?? "");
  if (Number.isNaN(geholt.getTime())) return false;
  const alter = jetzt.getTime() - geholt.getTime();
  if (alter > KOPIE_TAGE * TAG_MS || alter < -TAG_MS) return false;
  const bis = kopie.daten?.gueltig_bis;
  if (datumOk(bis) && heuteLokal(jetzt) > bis) return false;
  return true;
}

/** „Stand vom 29.11.2026, 14:05“ aus einem ISO-Zeitpunkt (Ortszeit). */
export function standText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const z = (n) => String(n).padStart(2, "0");
  return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())}`;
}

// ---- Verfügbarkeit melden (W4) ---------------------------------------------------
//
// Eine Anfrage vom Server: { id, von_datum, bis_datum, frist, halbtage,
// ansprechperson, antworten: [{tag, teil, wert}], gespeichert_am }.
// teil: "" = ganzer Tag, "v" = Vormittag (bis 14 Uhr), "a" = ab 14 Uhr.
// Antworten sind eine Karte "JJJJ-MM-TT|teil" -> wert (leicht zu ändern) und
// gehen als sortierte Liste an den Server (ersetzt dort alle bisherigen).

export const WERTE = ["kann", "vielleicht", "kann_nicht"];
export const WERT_TEXT = { kann: "kann", vielleicht: "vielleicht", kann_nicht: "kann nicht" };
export const TEIL_TEXT = { "": "", v: "Vormittag (bis 14 Uhr)", a: "ab 14 Uhr" };
export const teileVon = (a) => (a?.halbtage ? ["v", "a"] : [""]);

const WOCHENTAG_KURZ = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
/** "2027-01-12" -> "Di 12.01." */
export const tagKurz = (s) => (datumOk(s) ? `${WOCHENTAG_KURZ[tagVon(s).getUTCDay()]} ${s.slice(8, 10)}.${s.slice(5, 7)}.` : "");

/** Alle Tage einer Anfrage (höchstens 100 – Schutz gegen Unsinn). */
export function tageVon(a) {
  if (!datumOk(a?.von_datum) || !datumOk(a?.bis_datum) || a.bis_datum < a.von_datum) return [];
  const tage = [];
  const d = tagVon(a.von_datum);
  const z = (n) => String(n).padStart(2, "0");
  for (let i = 0; i < 100; i++) {
    const s = `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
    if (s > a.bis_datum) break;
    tage.push(s);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return tage;
}

export const antwortSchluessel = (tag, teil) => `${tag}|${teil}`;

/** Passt eine Antwort zur Anfrage (Tag im Zeitraum, richtige Art, bekannter Wert)? */
export function antwortPasst(a, x) {
  return !!x && datumOk(x.tag) && x.tag >= a.von_datum && x.tag <= a.bis_datum && teileVon(a).includes(x.teil ?? "") && WERTE.includes(x.wert);
}

/** Liste -> Karte (nur Passendes). */
export function antwortKarte(a, liste) {
  const k = {};
  for (const x of liste ?? []) if (antwortPasst(a, x)) k[antwortSchluessel(x.tag, x.teil ?? "")] = x.wert;
  return k;
}

/** Karte -> sortierte Liste für den Server (nur Passendes). */
export function antwortListe(a, karte) {
  const raus = [];
  for (const tag of tageVon(a)) {
    for (const teil of teileVon(a)) {
      const wert = karte?.[antwortSchluessel(tag, teil)];
      if (WERTE.includes(wert)) raus.push({ tag, teil, wert });
    }
  }
  return raus;
}

export const karteGleich = (a, x, y) => JSON.stringify(antwortListe(a, x)) === JSON.stringify(antwortListe(a, y));

/** Kurzfassung der Antworten, z. B. „5 × kann · 2 × kann nicht · 1 offen“. */
export function kurzfassung(a, karte) {
  const zahl = { kann: 0, vielleicht: 0, kann_nicht: 0 };
  for (const x of antwortListe(a, karte)) zahl[x.wert]++;
  const f = fortschritt(a, karte);
  const teile = WERTE.filter((w) => zahl[w]).map((w) => `${zahl[w]} × ${WERT_TEXT[w]}`);
  if (f.alle > f.fertig) teile.push(`${f.alle - f.fertig} offen`);
  return teile.join(" · ");
}

/**
 * Beantwortet? Ja, wenn schon etwas gesendet ist und auf dem Handy nichts
 * Ungesendetes wartet. Dann steht die Anfrage unten unter „Beantwortete
 * Anfragen“ (zugeklappt wie „Frühere Termine“). WARUM: Die lange Tagesliste
 * ist erledigt – sie würde nur die Termine darunter wegschieben.
 */
export const eingeklappt = (a, karte, server) => antwortListe(a, server).length > 0 && karteGleich(a, karte, server);

/** Anfragen teilen: offen (oben) und beantwortet (unten, zugeklappt). entwuerfe = { [id]: { karte } } */
export function anfragenTeilen(anfragen, entwuerfe) {
  const offen = [];
  const erledigt = [];
  for (const a of anfragen ?? []) {
    const server = antwortKarte(a, a.antworten);
    (eingeklappt(a, entwuerfe?.[a.id]?.karte ?? server, server) ? erledigt : offen).push(a);
  }
  return { offen, erledigt };
}

/** Wie viele Felder (Tage bzw. Halbtage) sind beantwortet? -> { fertig, alle } */
export function fortschritt(a, karte) {
  return { fertig: antwortListe(a, karte).length, alle: tageVon(a).length * teileVon(a).length };
}

/** Alle noch leeren Felder auf einen Wert setzen (z. B. „kann“). -> neue Karte */
export function leereSetzen(a, karte, wert) {
  const neu = { ...karte };
  // Bewusst ohne „??=“: das kennen ältere Handy-Browser nicht – dann ginge die ganze Seite nicht.
  for (const tag of tageVon(a))
    for (const teil of teileVon(a)) {
      const k = antwortSchluessel(tag, teil);
      if (neu[k] == null) neu[k] = wert;
    }
  return neu;
}

/** "2026-11-29 13:05:00" (UTC vom Server) -> ISO für standText. */
export const serverZeit = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(" ", "T") + "Z" : "");

/** Kopfzeile einer Anfrage. */
export function anfrageText(a, heute) {
  const zeitraum = a.von_datum === a.bis_datum ? datumKurz(a.von_datum) : `${datumKurz(a.von_datum)} bis ${datumKurz(a.bis_datum)}`;
  const frist = a.frist >= heute ? `Bitte bis ${tagKurz(a.frist)}${a.frist.slice(0, 4)} eintragen.` : "Die Frist ist vorbei – Antworten gehen aber noch.";
  return { zeitraum, frist };
}

/** Was nach dem Senden zu sagen ist. ergebnis = { status } oder { fehler: true }. */
export function sendeErgebnis(ergebnis) {
  const st = ergebnis?.status;
  if (st === 200) return { ok: true, text: "Gesendet. Danke!" };
  if (st === 410) return { ok: false, neuLaden: true, text: "Diese Anfrage ist inzwischen beendet oder geändert. Die Seite wird neu geladen." };
  if (st === 404) return { ok: false, neuLaden: true, text: "Dein Link gilt gerade nicht. Die Seite wird neu geladen." };
  if (st === 429) return { ok: false, text: "Gerade zu oft gesendet. Bitte in ein paar Minuten nochmal – deine Antworten bleiben auf diesem Handy." };
  if (st === 422) return { ok: false, neuLaden: true, text: "Die Anfrage wurde geändert. Die Seite wird neu geladen – deine Antworten bleiben, soweit sie noch passen." };
  return { ok: false, text: "Nicht gesendet – keine Verbindung. Deine Antworten bleiben auf diesem Handy; bitte später nochmal senden." };
}

// ---- Abendbericht (W5) ----------------------------------------------------------
//
// Die Abendspielleitung schreibt den Bericht hier; seite.js verschließt ihn
// (briefkasten.js) und wirft ihn ein. Felder und Regeln wie in Dispo
// (dispo-app/src/lib/berichte.js, berichtPruefen – ein Test vergleicht beide).
//
// Auf dem Handy je Abend: { felder, gesendet, abgeholt_fassung }
//   felder    – noch nicht gesendeter Stand (Entwurf) oder null
//   gesendet  – { felder, fassung, eingegangen_am }: Kopie, bis Dispo ihn hat
//   abgeholt_fassung – Dispo hat Fassung n abgeholt (Kopie ist dann gelöscht)

/** Bericht geht vom Vorstellungstag bis einschließlich so viele Tage danach (wie der Server). */
export const BERICHT_TAGE = 7;
export const VORKOMMNISSE_MAX = 3000;
export const ZUSCHAUER_MAX = 100000;
const ZEIT_FELDER = ["einlass", "beginn", "pause_von", "pause_bis", "ende"];
const TEXT_FELDER = [...ZEIT_FELDER, "zuschauer", "rollstuhl", "vorkommnisse"];
const zeitOk = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** "2027-01-20" + 7 -> "2027-01-27" */
export function tagPlus(s, n) {
  if (!datumOk(s)) return "";
  const d = tagVon(s);
  d.setUTCDate(d.getUTCDate() + n);
  const z = (x) => String(x).padStart(2, "0");
  return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
}

/** Leite ICH diese Vorstellung? */
export const leiteIch = (t) => t?.art === "vorstellung" && t?.abendspielleitung === true && datumOk(t?.datum) && typeof t?.id === "string" && ID.test(t.id);

/** Darf heute (noch) ein Bericht für diesen Abend gesendet werden? */
export const berichtOffen = (t, heute) => leiteIch(t) && t.datum <= heute && heute <= tagPlus(t.datum, BERICHT_TAGE);

/** Leeres Formular – Beginn und Ende aus dem Plan vorausgefüllt (wie in Dispo). */
export function berichtLeer(t) {
  return { einlass: "", beginn: zeitOk(t?.von ?? "") ? t.von : "", pause_von: "", pause_bis: "", ende: zeitOk(t?.bis ?? "") ? t.bis : "", zuschauer: "", rollstuhl: "", vorkommnisse: "", keine_vorkommnisse: false };
}

/** Nur bekannte Felder, nur Text bzw. Haken, Länge begrenzt (Speicher, Unsinn). */
export function felderLesen(f) {
  if (!f || typeof f !== "object" || Array.isArray(f)) return null;
  const raus = {};
  for (const k of TEXT_FELDER) raus[k] = typeof f[k] === "string" ? f[k].slice(0, k === "vorkommnisse" ? VORKOMMNISSE_MAX + 500 : 20) : "";
  raus.keine_vorkommnisse = f.keine_vorkommnisse === true;
  return raus;
}

export const felderGleich = (a, b) => JSON.stringify(felderLesen(a)) === JSON.stringify(felderLesen(b));

function zahlFeld(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n <= ZUSCHAUER_MAX ? n : NaN;
}

/**
 * Formular prüfen -> { fehler: {feld: "Satz"}, wert }. Gleiche Regeln wie
 * Dispo: Uhrzeiten leer oder HH:MM (keine Reihenfolge – über Mitternacht ist
 * normal), Pause ganz oder gar nicht, Zahlen ganz und ≥ 0, Rollstuhl ≤ Zuschauer.
 */
export function berichtPruefen(f) {
  const ein = felderLesen(f) ?? felderLesen({});
  const fehler = {};
  const name = { einlass: "den Einlass", beginn: "den Beginn", pause_von: "den Anfang der Pause", pause_bis: "das Ende der Pause", ende: "das Ende" };
  const wert = {};
  for (const k of ZEIT_FELDER) {
    wert[k] = ein[k].trim();
    if (wert[k] && !zeitOk(wert[k])) fehler[k] = `Bitte ${name[k]} als Uhrzeit eingeben, z. B. 19:30 – oder leer lassen.`;
  }
  if (!fehler.pause_von && !fehler.pause_bis && !!wert.pause_von !== !!wert.pause_bis) {
    fehler[wert.pause_von ? "pause_bis" : "pause_von"] = "Für die Pause bitte Anfang und Ende eintragen – oder beides leer lassen.";
  }
  wert.zuschauer = zahlFeld(ein.zuschauer);
  wert.rollstuhl = zahlFeld(ein.rollstuhl);
  if (Number.isNaN(wert.zuschauer)) fehler.zuschauer = "Bitte eine ganze Zahl eintragen (0 oder mehr) – oder leer lassen.";
  if (Number.isNaN(wert.rollstuhl)) fehler.rollstuhl = "Bitte eine ganze Zahl eintragen (0 oder mehr) – oder leer lassen.";
  else if (wert.rollstuhl !== null && Number.isInteger(wert.zuschauer) && wert.rollstuhl > wert.zuschauer)
    fehler.rollstuhl = "Es können nicht mehr Rollstuhl-Plätze genutzt sein, als Zuschauer:innen da waren.";
  wert.keine_vorkommnisse = ein.keine_vorkommnisse;
  wert.vorkommnisse = ein.keine_vorkommnisse ? "" : ein.vorkommnisse.replace(/\r\n?/g, "\n").trim();
  if (wert.vorkommnisse.length > VORKOMMNISSE_MAX) fehler.vorkommnisse = `Bitte höchstens ${VORKOMMNISSE_MAX} Zeichen (jetzt ${wert.vorkommnisse.length}).`;
  return { fehler, wert };
}

/** Was verschlossen wird. termin_id steht auch darin (zusätzlich zur Bindung). */
export function berichtInhalt(terminId, wert, geschriebenAm) {
  return { format: "dispo-abendbericht", version: 1, termin_id: terminId, ...wert, geschrieben_am: geschriebenAm };
}

/** Stand der eigenen Berichte vom Server (nie Inhalt): [{termin_id, fassung, eingegangen_am, abgeholt_am}]. */
export const berichteVon = (d) =>
  Array.isArray(d?.berichte) ? d.berichte.filter((b) => b && typeof b.termin_id === "string" && ID.test(b.termin_id) && Number.isInteger(b.fassung) && b.fassung > 0) : [];

/** Gemerkter Eintrag je Abend – robust gegen Unsinn. */
export function berichtEintragLesen(e) {
  if (!e || typeof e !== "object") return null;
  const g = e.gesendet;
  const gesendet =
    g && typeof g === "object" && Number.isInteger(g.fassung) && g.fassung > 0 && felderLesen(g.felder)
      ? { felder: felderLesen(g.felder), fassung: g.fassung, eingegangen_am: typeof g.eingegangen_am === "string" ? g.eingegangen_am : "" }
      : null;
  const abgeholt = Number.isInteger(e.abgeholt_fassung) && e.abgeholt_fassung > 0 ? e.abgeholt_fassung : 0;
  const felder = felderLesen(e.felder);
  return felder || gesendet || abgeholt ? { felder, gesendet, abgeholt_fassung: abgeholt } : null;
}

/**
 * Mit dem Stand vom Server abgleichen: Hat Dispo die gesendete Fassung (oder
 * eine neuere) abgeholt, ist die Kopie auf dem Handy nicht mehr nötig.
 * WARUM nur bei „abgeholt“ und nicht, wenn der Bericht fehlt: Fehlt er (z. B.
 * Plan kurz zurückgezogen), ist die Kopie hier vielleicht die einzige.
 */
export function berichtAbgleichen(e, server) {
  if (!e?.gesendet || !server || !server.abgeholt_am || server.fassung < e.gesendet.fassung) return e;
  return { felder: e.felder, gesendet: null, abgeholt_fassung: server.fassung };
}

/**
 * Was die Karte zeigt. -> { zustand, text }
 *   neu – noch nichts · entwurf – ungesendet · gesendet – liegt im Briefkasten ·
 *   abgeholt – Dispo hat ihn
 */
export function berichtZustand(e, server) {
  if (e?.felder && !(e.gesendet && felderGleich(e.felder, e.gesendet.felder))) return { zustand: "entwurf", text: "Noch nicht gesendet (auf diesem Handy gemerkt)." };
  if (e?.gesendet) {
    const zeit = standText(serverZeit(e.gesendet.eingegangen_am));
    return { zustand: "gesendet", text: `Gesendet${zeit ? ` am ${zeit}` : ""}. Die Disposition hat ihn noch nicht abgeholt.` };
  }
  if (e?.abgeholt_fassung || server?.abgeholt_am) {
    const zeit = standText(serverZeit(server?.abgeholt_am ?? ""));
    return { zustand: "abgeholt", text: `Bei der Disposition angekommen${zeit ? ` (${zeit})` : ""}. Die Kopie auf diesem Handy ist gelöscht.` };
  }
  // Im Briefkasten liegt einer, aber nicht von hier (anderes Handy, anderer
  // Browser, Speicher geleert): sagen – sonst ersetzt ein leeres Formular ihn still.
  if (server) {
    const zeit = standText(serverZeit(server.eingegangen_am ?? ""));
    return { zustand: "fremd", text: `Ein Bericht wurde${zeit ? ` am ${zeit}` : ""} gesendet – von einem anderen Gerät oder Browser. Die Disposition hat ihn noch nicht abgeholt. Wenn du hier einen sendest, ersetzt er ihn.` };
  }
  return { zustand: "neu", text: "" };
}

/**
 * Aufräumen auf dem Handy -> { eintraege, geaendert }. Die Regel:
 *  - Frist vorbei (7 Tage nach der Vorstellung): ein nie gesendeter Entwurf
 *    fällt weg – senden geht dann ohnehin nicht mehr. Eine gesendete, noch
 *    nicht abgeholte Kopie bleibt.
 *  - Der Abend steht nicht mehr in deinen Terminen (spätestens 30 Tage
 *    danach, oder gestrichen): alles zu diesem Abend fällt weg.
 * WARUM: Sonst bliebe Klartext unsichtbar und für immer auf dem Handy.
 */
export function berichteAufraeumen(eintraege, daten, heute) {
  const termine = new Map((daten?.termine ?? []).map((t) => [t?.id, t]));
  const raus = {};
  let geaendert = false;
  for (const [id, e] of Object.entries(eintraege ?? {})) {
    const t = termine.get(id);
    if (!t) {
      geaendert = true;
      continue;
    }
    if (berichtOffen(t, heute) || !e) {
      raus[id] = e;
      continue;
    }
    // Frist vorbei: nur eine gesendete Kopie behalten.
    if (e.gesendet) {
      if (e.felder) geaendert = true;
      raus[id] = e.felder ? { ...e, felder: null } : e;
    } else geaendert = true;
  }
  return { eintraege: geaendert ? raus : eintraege, geaendert };
}

/** Welche Abende bekommen eine Karte? Offene + solche mit gesendetem, noch nicht abgeholtem Bericht. */
export function berichtAbende(daten, eintraege, heute) {
  return (daten?.termine ?? []).filter((t) => leiteIch(t) && (berichtOffen(t, heute) || eintraege?.[t.id]?.gesendet)).sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0));
}

/** Was nach dem Einwerfen zu sagen ist. */
export function berichtSendeErgebnis(erg) {
  const st = erg?.status;
  if (st === 200) return { ok: true, text: "Gesendet – verschlüsselt. Danke!" };
  if (st === 410) return { ok: false, neuLaden: true, text: "Für diesen Abend geht kein Bericht (mehr): Die Frist ist vorbei oder du bist nicht mehr als Abendspielleitung eingetragen. Dein Bericht bleibt auf diesem Handy." };
  if (st === 404) return { ok: false, neuLaden: true, text: "Dein Link gilt gerade nicht. Dein Bericht bleibt auf diesem Handy." };
  if (st === 429) return { ok: false, text: "Gerade zu oft gesendet. Bitte in ein paar Minuten nochmal – dein Bericht bleibt auf diesem Handy." };
  if (st === 413 || st === 422) return { ok: false, text: "Der Bericht ist zu lang oder beschädigt. Bitte kürzen und nochmal senden." };
  if (st === 507) return { ok: false, text: "Der Briefkasten deines Theaters ist gerade voll. Bitte der Disposition Bescheid geben – dein Bericht bleibt auf diesem Handy." };
  return { ok: false, text: "Nicht gesendet – keine Verbindung. Dein Bericht bleibt auf diesem Handy; bitte später nochmal senden." };
}

// ---- Terminvorschläge: zu- oder absagen ------------------------------------------
//
// Die Disposition schlägt einen konkreten Termin vor; die Person sagt „Ich
// komme“ oder „Ich kann nicht“ (kein Freitext). Vom Server je Vorschlag:
// { id, termin_id, art, titel, datum, von, bis, hinweis, produktion, ort,
//   frist, ansprechperson, fassung, antwort, frueher, gespeichert_am }
//   fassung – Datum|von|bis|Raum: geht mit der Antwort zurück. Hat die
//             Disposition inzwischen verschoben, sagt der Server 409.
//   antwort – eigene Antwort zu DIESER Fassung ("" = noch keine)
//   frueher – eigene Antwort zu einer früheren Fassung („geändert“)
// Auf dem Handy je Vorschlag nur, was noch nicht gesendet ist:
//   { wert, fassung } (wert "" = Antwort zurücknehmen).

export const ZUSAGE_WERTE = ["komme", "kann_nicht"];
export const ZUSAGE_TEXT = { komme: "Ich komme", kann_nicht: "Ich kann nicht" };
const zusageWertOk = (w) => w === "" || ZUSAGE_WERTE.includes(w);
const kurzText = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

/** Vorschläge aus einer Antwort (ältere Kopien haben keine) – nur Gültiges. */
export const vorschlaegeVon = (d) =>
  Array.isArray(d?.vorschlaege)
    ? d.vorschlaege.filter(
        (v) =>
          v &&
          typeof v.id === "string" &&
          ID.test(v.id) &&
          datumOk(v.datum) &&
          datumOk(v.frist) &&
          typeof v.fassung === "string" &&
          v.fassung.length <= 200 &&
          zusageWertOk(v.antwort ?? "") &&
          zusageWertOk(v.frueher ?? ""),
      )
    : [];

/** „Bitte bis Fr 12.12.2026 antworten.“ – oder: Frist vorbei, geht aber noch. */
export const vorschlagFristText = (v, heute) =>
  v.frist >= heute ? `Bitte bis ${tagKurz(v.frist)}${v.frist.slice(0, 4)} antworten.` : "Die Frist ist vorbei – antworten geht aber noch.";

/** Ungesendetes je Vorschlag aus dem Speicher – robust gegen Unsinn. */
export function zusagenLesen(v) {
  const raus = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return raus;
  for (const [id, e] of Object.entries(v)) {
    if (!ID.test(id) || !e || !zusageWertOk(e.wert) || typeof e.fassung !== "string") continue;
    raus[id] = { wert: e.wert, fassung: kurzText(e.fassung, 200) };
  }
  return raus;
}

/** Gilt ein ungesendeter Stand noch? (gleiche Fassung und anders als das Gesendete) */
export const zusageEntwurfGilt = (v, e) => !!e && e.fassung === v.fassung && e.wert !== (v.antwort ?? "");

/**
 * Was die Karte zeigt. e = ungesendeter Stand oder null.
 * -> { gewaehlt, zustand, text }
 *   offen     – gewählt, aber noch nicht gesendet (auf dem Handy gemerkt)
 *   gesendet  – die Disposition sieht die Antwort
 *   geaendert – Datum, Uhrzeit oder Ort sind neu: bitte neu antworten
 *   neu       – noch keine Antwort
 */
export function zusageZustand(v, e) {
  if (zusageEntwurfGilt(v, e)) {
    const text = e.wert ? `Noch nicht gesendet: „${ZUSAGE_TEXT[e.wert]}“ (auf diesem Handy gemerkt).` : "Noch nicht gesendet: Antwort zurücknehmen (auf diesem Handy gemerkt).";
    return { gewaehlt: e.wert, zustand: "offen", text };
  }
  if (v.antwort) {
    const zeit = standText(serverZeit(v.gespeichert_am));
    return { gewaehlt: v.antwort, zustand: "gesendet", text: `Deine Antwort: „${ZUSAGE_TEXT[v.antwort]}“${zeit ? ` – gesendet am ${zeit}` : ""}.` };
  }
  if (v.frueher) {
    return { gewaehlt: "", zustand: "geaendert", text: `Geändert: Datum, Uhrzeit oder Ort sind neu. Vorher hattest du „${ZUSAGE_TEXT[v.frueher]}“ geantwortet – bitte neu antworten.` };
  }
  return { gewaehlt: "", zustand: "neu", text: "Noch keine Antwort." };
}

/** Vorschläge teilen: offen (oben) und beantwortet (unten, zugeklappt). entwuerfe = { [id]: { wert, fassung } } */
export function vorschlaegeTeilen(liste, entwuerfe) {
  const offen = [];
  const erledigt = [];
  for (const v of liste ?? []) (zusageZustand(v, entwuerfe?.[v.id] ?? null).zustand === "gesendet" ? erledigt : offen).push(v);
  return { offen, erledigt };
}

/**
 * Ungesendetes aufräumen (nur mit frischen Daten vom Server): weg, wenn es den
 * Vorschlag nicht mehr gibt, er verschoben wurde oder es schon so gesendet ist.
 * -> { eintraege, geaendert }
 */
export function zusagenAufraeumen(eintraege, vorschlaege) {
  const da = new Map((vorschlaege ?? []).map((v) => [v.id, v]));
  const raus = {};
  let geaendert = false;
  for (const [id, e] of Object.entries(eintraege ?? {})) {
    const v = da.get(id);
    if (v && zusageEntwurfGilt(v, e)) raus[id] = e;
    else geaendert = true;
  }
  return { eintraege: geaendert ? raus : eintraege, geaendert };
}

/** Was nach dem Senden zu sagen ist. ergebnis = { status } oder { fehler: true }; wert "" = zurückgenommen. */
export function zusageSendeErgebnis(ergebnis, wert) {
  const st = ergebnis?.status;
  if (st === 200) return { ok: true, text: wert === "" ? "Antwort zurückgenommen." : "Gesendet. Danke!" };
  if (st === 409) return { ok: false, verworfen: true, neuLaden: true, text: "Die Disposition hat den Vorschlag gerade geändert. Die Seite wird neu geladen – bitte Datum, Uhrzeit und Ort prüfen und neu antworten." };
  if (st === 410) return { ok: false, verworfen: true, neuLaden: true, text: "Dieser Vorschlag ist inzwischen beendet oder schon fest. Die Seite wird neu geladen." };
  if (st === 404) return { ok: false, neuLaden: true, text: "Dein Link gilt gerade nicht. Die Seite wird neu geladen." };
  if (st === 429) return { ok: false, text: "Gerade zu oft gesendet. Bitte in ein paar Minuten nochmal – deine Antwort bleibt auf diesem Handy." };
  if (st === 413 || st === 415 || st === 422) return { ok: false, verworfen: true, neuLaden: true, text: "Die Antwort passte nicht. Die Seite wird neu geladen – bitte nochmal antworten." };
  return { ok: false, text: "Nicht gesendet – keine Verbindung. Deine Antwort bleibt auf diesem Handy; bitte später nochmal senden." };
}

// ---- Speicher auf dem Handy (nur Daten-Form; das Lesen/Schreiben macht seite.js)

/** Abendberichte je Abend: { [termin_id]: Eintrag } (siehe berichtEintragLesen). */
function berichteLesen(v) {
  const raus = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return raus;
  for (const [id, e] of Object.entries(v)) {
    const x = ID.test(id) ? berichtEintragLesen(e) : null;
    if (x) raus[id] = x;
  }
  return raus;
}

/** Entwürfe (noch nicht gesendete Antworten) je Anfrage: { [anfrage_id]: { karte } }. */
function entwuerfeLesen(v) {
  const raus = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return raus;
  for (const [id, e] of Object.entries(v)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !e || typeof e.karte !== "object" || Array.isArray(e.karte)) continue;
    const karte = {};
    for (const [sch, wert] of Object.entries(e.karte)) if (/^\d{4}-\d{2}-\d{2}\|[va]?$/.test(sch) && WERTE.includes(wert)) karte[sch] = wert;
    raus[id] = { karte };
  }
  return raus;
}

/** Gespeicherte Links: { links: { [s]: { s, k, b, kopie, entwuerfe, berichte, zusagen } } } – robust gegen Unsinn. */
export function speicherLesen(text) {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v.links !== "object" || Array.isArray(v.links)) return { links: {} };
    const links = {};
    for (const [s, l] of Object.entries(v.links)) {
      if (SCHLUESSEL.test(s) && l && l.s === s)
        links[s] = {
          s,
          k: SCHLUESSEL.test(l.k ?? "") ? l.k : null,
          b: BRIEFKASTEN.test(l.b ?? "") ? l.b : null,
          kopie: l.kopie ?? null,
          entwuerfe: entwuerfeLesen(l.entwuerfe),
          berichte: berichteLesen(l.berichte),
          zusagen: zusagenLesen(l.zusagen),
          push: pushLesen(l.push),
        };
    }
    return { links };
  } catch {
    return { links: {} };
  }
}

/**
 * Welcher Link ist gemeint? Fragment gewinnt; sonst der einzige gespeicherte.
 * Fehlt im Fragment k oder b (z. B. alter Link ohne Briefkasten), gilt das
 * Gemerkte für denselben Seiten-Schlüssel.
 */
export function linkWaehlen(fragment, speicher) {
  const f = schluesselAusFragment(fragment);
  const g = f.s ? speicher.links[f.s] : null;
  if (f.s) return { s: f.s, k: f.k ?? g?.k ?? null, b: f.b ?? g?.b ?? null };
  const alle = Object.values(speicher.links);
  return alle.length === 1 ? { s: alle[0].s, k: alle[0].k, b: alle[0].b ?? null } : null;
}

// ---- Als App auf den Startbildschirm (W3 Schritt 2) -------------------------------
//
// Der Link (#s=…) muss beim Installieren auf dem Handy bleiben, darf aber nie
// in der App-Beschreibung (manifest.json) stehen:
//  - Android/Chrome schickt die App-Beschreibung samt Startadresse an einen
//    Google-Dienst, der daraus die App baut. Darum ist die Startadresse dort
//    fest „/mitwirken/“ OHNE Schlüssel. Die installierte App teilt den
//    Speicher mit Chrome und findet den gemerkten Link selbst (linkWaehlen).
//  - iPhone/iPad: Eine App auf dem Home-Bildschirm hat einen EIGENEN, leeren
//    Speicher. Ohne App-Beschreibung merkt sich Safari die ganze aufgerufene
//    Adresse (mit #s=…) im Symbol – nur auf dem Gerät. Darum bekommt das
//    iPhone KEINE App-Beschreibung (Nutzer-Entscheidung 05.12.2026, „1A“).
//    Klappt das einmal nicht, fragt die App nach dem Link (Einfügen-Feld).

/** iPhone/iPad (auch iPad mit „Desktop-Website“, auch Chrome/Firefox auf iOS)? */
export function istApple({ userAgent = "", maxTouchPoints = 0, standalone } = {}) {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  // iPadOS meldet sich als Mac – aber ein Mac hat keinen Touchscreen.
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return true;
  // Nur Safari auf iOS kennt navigator.standalone.
  return typeof standalone === "boolean" && /Mobile|iP/.test(userAgent);
}

/** Soll die Seite die App-Beschreibung (manifest.json) einbinden? Nicht auf iPhone/iPad. */
export const mitManifest = (nav) => !istApple(nav);

/** Läuft die Seite schon als installierte App (eigenes Fenster ohne Adresszeile)? */
export const alsAppGeoeffnet = (standaloneMedien, navStandalone) => standaloneMedien === true || navStandalone === true;

// ---- Meldungen aufs Handy (Push B2) -------------------------------------------------
//
// Schaltet man Meldungen ein, meldet das Handy beim Server seine Push-Adresse
// (beim Meldungsdienst von Google, Apple, Mozilla oder Microsoft) und zwei
// öffentliche Schlüssel – für DIESEN Link. Die Meldung selbst nennt nur die
// ART und ein Kürzel des Links (die ersten 16 Zeichen seines SHA-256-
// Fingerabdrucks). Der Helfer sw.js zeigt sie an; beim Antippen öffnet er die
// Seite mit „#m=<Kürzel>“ und die Seite sucht hier den passenden Link heraus.
// So kommt der Link selbst nie in den Helfer.

/** Texte je Art – gleiche Liste wie ARTEN in server/api/src/dispo_push.rs und in sw.js (Test prüft beides). */
export const MELDUNG_TEXT = {
  termin_neu: "Neuer Termin",
  termin_geaendert: "Termin geändert",
  termin_abgesagt: "Termin abgesagt",
  vorschlag_neu: "Neuer Terminvorschlag",
  vorschlag_geaendert: "Terminvorschlag geändert",
  anfrage_neu: "Neue Anfrage",
  buchung_abgesagt: "Raumbuchung abgesagt",
};

/** Kürzel eines Links in der Meldung: 16 Kleinbuchstaben/Ziffern (hex). */
export const KUERZEL = /^[0-9a-f]{16}$/;

/** „#m=<Kürzel>“ (Seite aus einer Meldung geöffnet) -> Kürzel, sonst null. */
export function kuerzelAusFragment(fragment) {
  const m = new URLSearchParams(String(fragment ?? "").replace(/^#/, "")).get("m");
  return m && KUERZEL.test(m) ? m : null;
}

/** Welcher gespeicherte Link gehört zum Kürzel? `hashHex` rechnet SHA-256 als hex (async). */
export async function linkZumKuerzel(links, kuerzel, hashHex) {
  if (!KUERZEL.test(kuerzel ?? "")) return null;
  for (const l of Object.values(links ?? {})) {
    try {
      if ((await hashHex(l.s)).slice(0, 16) === kuerzel) return l;
    } catch {
      return null;
    }
  }
  return null;
}

/** base64url (wie der Server ihn liefert) -> Bytes; null, wenn kaputt. */
export function base64urlBytes(text) {
  const t = String(text ?? "");
  if (!t || !/^[A-Za-z0-9_-]+$/.test(t)) return null;
  try {
    const roh = atob(t.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((t.length + 3) % 4));
    return Uint8Array.from(roh, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Öffentlicher Schlüssel des Servers brauchbar? (65 Byte, unkomprimierter Punkt.) "" = Meldungen auf dem Server aus. */
export function pushSchluesselOk(text) {
  const b = base64urlBytes(text);
  return !!b && b.length === 65 && b[0] === 4;
}

/** Gleicher Schlüssel? (Das Handy merkt sich, für welchen Server-Schlüssel es angemeldet ist.) */
export function gleicheBytes(a, b) {
  if (!a || !b) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** Aus subscription.toJSON() das, was der Server braucht (ohne „=“ am Ende) – oder null. */
export function aboAus(json) {
  const ohne = (v) => String(v ?? "").replace(/=+$/, "");
  const adresse = String(json?.endpoint ?? "");
  const p256dh = ohne(json?.keys?.p256dh);
  const auth = ohne(json?.keys?.auth);
  if (!/^https:\/\//.test(adresse) || !p256dh || !auth) return null;
  return { adresse, p256dh, auth };
}

/** Gemerkter Eintrag „Meldungen an“ je Link: { adresse, am } oder null. */
export function pushLesen(v) {
  if (!v || typeof v !== "object") return null;
  const adresse = typeof v.adresse === "string" && /^https:\/\//.test(v.adresse) && v.adresse.length <= 1000 ? v.adresse : null;
  return adresse ? { adresse, am: typeof v.am === "string" ? v.am : "" } : null;
}

/** Hat ein ANDERER gespeicherter Link auf diesem Handy Meldungen an? (Dann das Abo nicht beenden – es ist eins für alle.) */
export const pushAnderswoAn = (links, s) => Object.values(links ?? {}).some((l) => l.s !== s && pushLesen(l.push));

/** Antwort des Servers beim Ein-/Ausschalten -> { ok, text }. */
export function pushErgebnis(erg, an) {
  const st = erg?.status;
  if (st === 204) return { ok: true, text: an ? "Meldungen sind an. Kommt etwas Neues, meldet sich dieses Handy." : "Meldungen sind aus." };
  if (erg?.fehler) return { ok: false, text: "Keine Verbindung zum Server. Bitte nochmal versuchen." };
  if (st === 404) return { ok: false, text: "Dieser Link gilt nicht mehr. Bitte frag bei der Disposition nach." };
  if (st === 422) return { ok: false, text: "Dieses Handy oder dieser Browser wird für Meldungen nicht unterstützt." };
  if (st === 429) return { ok: false, text: "Zu oft ein- und ausgeschaltet. Bitte später nochmal versuchen." };
  return { ok: false, text: "Das hat gerade nicht geklappt. Bitte später nochmal versuchen." };
}

/** Gemerktes „an“ beim Server auffrischen? Wenn nie oder vor mehr als einem Tag zuletzt bestätigt. */
export function pushAuffrischen(am, jetzt) {
  const t = Date.parse(am ?? "");
  return !Number.isFinite(t) || jetzt.getTime() - t > 24 * 60 * 60 * 1000 || t > jetzt.getTime() + 60 * 60 * 1000;
}
