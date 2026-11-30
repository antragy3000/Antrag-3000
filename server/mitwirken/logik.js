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
 *   keine-verbindung – dito, aber ohne Kopie
 */
export function zustandNach(ergebnis, kopie) {
  if (ergebnis?.status === 200 && antwortGueltig(ergebnis.daten)) return { zustand: "aktuell", daten: ergebnis.daten, kopieBehalten: true };
  if (ergebnis?.status === 404) return { zustand: "leer", daten: null, kopieBehalten: false };
  if (kopie && antwortGueltig(kopie.daten)) return { zustand: "kopie", daten: kopie.daten, geholt_am: kopie.geholt_am, kopieBehalten: true };
  return { zustand: "keine-verbindung", daten: null, kopieBehalten: true };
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
 * Karte eingeklappt zeigen? Ja, wenn schon etwas gesendet ist und auf dem
 * Handy nichts Ungesendetes wartet. WARUM: Nach dem Senden ist die lange
 * Tagesliste erledigt – sie würde nur die Termine darunter wegschieben.
 */
export const eingeklappt = (a, karte, server) => antwortListe(a, server).length > 0 && karteGleich(a, karte, server);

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

// ---- Speicher auf dem Handy (nur Daten-Form; das Lesen/Schreiben macht seite.js)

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

/** Gespeicherte Links: { links: { [s]: { s, k, b, kopie, entwuerfe } } } – robust gegen Unsinn. */
export function speicherLesen(text) {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v.links !== "object" || Array.isArray(v.links)) return { links: {} };
    const links = {};
    for (const [s, l] of Object.entries(v.links)) {
      if (SCHLUESSEL.test(s) && l && l.s === s)
        links[s] = { s, k: SCHLUESSEL.test(l.k ?? "") ? l.k : null, b: BRIEFKASTEN.test(l.b ?? "") ? l.b : null, kopie: l.kopie ?? null, entwuerfe: entwuerfeLesen(l.entwuerfe) };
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
