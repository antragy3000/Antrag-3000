// Benachrichtigungen am Bildschirm (Push A1, Plan docs-intern/dispo-push-bauplan.md).
//
// Wofür: Dispo gibt Bescheid, wenn beim Abholen etwas NEUES ankommt
// (Zu-/Absagen, Antworten auf Anfragen, Abendberichte). Die Meldung zeigt das
// Betriebssystem; den Befehl dafür hat nur Rust (benachrichtigung.rs).
//
// Diese Datei enthält nur REGELN (kein Rust, keine Oberfläche):
// - welche Arten es gibt und ob sie an sind (Standard: an),
// - die Probe-Meldung.
//
// WARUM der Name „Benachrichtigung“ und nicht „Meldung“: „Meldungen“ sind in
// Dispo schon das, was Handys an den Server melden (anfragen.js, /meldungen).
//
// Datenstufe: Die Schalter stehen in der verschlüsselten Planung
// (daten.benachrichtigungen) – neues Feld, also Stufe 1. Es steht in keiner
// Positivliste (stufen.js) und wird darum nie geteilt.
//
// Was IN eine Meldung gehört: so wenig wie möglich. Windows hebt Meldungen im
// Info-Center auf – außerhalb des Tresors. Darum nennt sie nur, WAS neu ist
// („2 neue Antworten“), keine Namen und keine Inhalte.

import { tagPlus, wochentag, tagText } from "./termine.js";
import { kalenderwoche, wochenStart } from "./plan.js";
import { termineFuer } from "./ausgabe.js";

export const ARTEN = [
  { id: "zusagen", name: "Zu- und Absagen", text: "Antworten auf Terminvorschläge (komme / kann nicht)." },
  { id: "anfragen", name: "Antworten auf Verfügbarkeitsanfragen", text: "Wenn jemand über den Link gemeldet hat, wann die Person kann." },
  { id: "berichte", name: "Neue Abendberichte", text: "Wenn die Abendspielleitung einen Bericht geschickt hat." },
];
const IDS = new Set(ARTEN.map((a) => a.id));

// Die Probe-Meldung aus den Einstellungen.
export const PROBE = { titel: "Dispo 3000", text: "Probe: So sieht eine Meldung von Dispo aus." };

/**
 * Gespeicherten Stand säubern. Fehlende oder kaputte Werte heißen „an“.
 * Andere Schlüssel (z. B. spätere Erinnerungen) bleiben unangetastet, damit
 * eine ältere Dispo sie nicht still löscht.
 */
export function normalisieren(b) {
  const roh = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const neu = { ...roh };
  for (const id of IDS) neu[id] = roh[id] !== false;
  return neu;
}

/** Ist diese Art an? (Ohne gespeicherten Stand: ja.) */
export function an(daten, id) {
  if (!IDS.has(id)) return false;
  return daten?.benachrichtigungen?.[id] !== false;
}

/** Eine Art an- oder ausschalten. Gibt NEUE Daten zurück. */
export function setzen(daten, id, wert) {
  if (!IDS.has(id)) throw new Error("Diese Art von Meldung gibt es nicht.");
  return { ...daten, benachrichtigungen: { ...normalisieren(daten?.benachrichtigungen), [id]: !!wert } };
}

// ---- Was ist neu? (A2) --------------------------------------------------------
//
// Verglichen wird der Stand direkt vor und nach dem Einarbeiten – INNERHALB
// desselben Speicherns (mitlaufen.js). So zählt eine Antwort nur einmal, auch
// wenn gleichzeitig jemand im Eingang „abholen“ drückt.

// Wohin ein Klick auf die Meldung führt (Seiten in App.svelte). Rust nimmt
// nur diese Werte an (benachrichtigung.rs).
export const ZIELE = ["eingang", "versand"];

const listeVon = (daten, name) => (Array.isArray(daten?.[name]) ? daten[name] : []);
const nachId = (daten, name) => new Map(listeVon(daten, name).map((x) => [x?.id, x]));
const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Neue oder geänderte Antworten zählen. -> { zusagen, anfragen, berichte }
 * - zusagen: je Person und Vorschlag eine neue oder geänderte Zu-/Absage,
 * - anfragen: je Person und Anfrage eine neue oder geänderte Antwort,
 * - berichte: neue Einträge im Abendbericht-Eingang (noch nicht erledigt).
 */
export function neuesZaehlen(vorher, nachher) {
  const z = { zusagen: 0, anfragen: 0, berichte: 0 };
  const vAlt = nachId(vorher, "vorschlaege");
  for (const v of listeVon(nachher, "vorschlaege")) {
    const alt = vAlt.get(v?.id)?.antworten ?? {};
    for (const [pid, a] of Object.entries(v?.antworten ?? {})) if (!gleich(alt[pid], a)) z.zusagen++;
  }
  const aAlt = nachId(vorher, "anfragen");
  for (const a of listeVon(nachher, "anfragen")) {
    const alt = aAlt.get(a?.id)?.meldungen ?? {};
    for (const [pid, m] of Object.entries(a?.meldungen ?? {})) if (!gleich(alt[pid], m)) z.anfragen++;
  }
  const bAlt = nachId(vorher, "berichte_eingang");
  for (const b of listeVon(nachher, "berichte_eingang")) if (!b?.erledigt && !bAlt.has(b?.id)) z.berichte++;
  return z;
}

const TEILE = {
  zusagen: (n) => (n === 1 ? "1 neue Zu- oder Absage" : `${n} neue Zu- und Absagen`),
  anfragen: (n) => (n === 1 ? "1 neue Antwort auf eine Anfrage" : `${n} neue Antworten auf Anfragen`),
  berichte: (n) => (n === 1 ? "1 neuer Abendbericht" : `${n} neue Abendberichte`),
};

/**
 * EINE Sammel-Meldung bauen – nur für eingeschaltete Arten, ohne Namen und
 * ohne Inhalte. -> null (nichts zu melden) oder { titel, text, ziel }
 */
export function sammelMeldung(daten, zaehlung) {
  const teile = ARTEN.filter((a) => an(daten, a.id) && (zaehlung?.[a.id] ?? 0) > 0).map((a) => TEILE[a.id](zaehlung[a.id]));
  if (!teile.length) return null;
  const name = typeof daten?.name === "string" && daten.name.trim() ? daten.name.trim() : "Dispo 3000";
  return { titel: name.slice(0, 80), text: `${teile.join(" · ")} – im Eingang.`, ziel: "eingang" };
}

// ---- Erinnerungen an Tages- und Wochenplan (A3) ---------------------------
//
// Nutzer 07.12.2026: Tagesplan täglich zur gewählten Uhrzeit („für morgen“),
// Wochenplan an gewähltem Wochentag + Uhrzeit („für nächste Woche“). Klick
// öffnet „Pläne & Versand“. Grenze: nur, solange Dispo läuft.
//
// Gespeichert in daten.benachrichtigungen (Stufe 1):
//   tagesplan  = { an, uhr }        wochenplan = { an, tag (1 = Mo … 7 = So), uhr }
//   erinnert   = { tagesplan: "JJJJ-MM-TT", wochenplan: "JJJJ-MM-TT" }  (zuletzt erinnert)
//
// Regeln:
// - Höchstens einmal am Tag je Art.
// - Nur, wenn es etwas zu verschicken gibt: morgen bzw. nächste Woche steht
//   mindestens ein fester Termin.
// - Startet Dispo nach der Uhrzeit, kommt die Erinnerung noch am selben Tag
//   (bis NACHHOLEN_STUNDEN danach) – nicht mehr mitten in der Nacht.
// - Wer eine Erinnerung einschaltet oder die Zeit ändert, nachdem die Zeit
//   heute schon vorbei ist, bekommt die erste erst beim nächsten Mal.

export const ERINNERUNGEN = ["tagesplan", "wochenplan"];
export const WOCHENTAG_NAMEN = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const ERINNERUNG_STANDARD = { tagesplan: { an: false, uhr: "17:00" }, wochenplan: { an: false, tag: 4, uhr: "12:00" } };
export const NACHHOLEN_STUNDEN = 4;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const minuten = (uhr) => Number(uhr.slice(0, 2)) * 60 + Number(uhr.slice(3, 5));

/** Gespeicherte Einstellung einer Erinnerung, gesäubert. */
export function erinnerung(daten, art) {
  const std = ERINNERUNG_STANDARD[art];
  if (!std) throw new Error("Diese Erinnerung gibt es nicht.");
  const roh = daten?.benachrichtigungen?.[art];
  const e = roh && typeof roh === "object" ? roh : {};
  const neu = { an: e.an === true, uhr: UHR.test(e.uhr ?? "") ? e.uhr : std.uhr };
  if (art === "wochenplan") neu.tag = Number.isInteger(e.tag) && e.tag >= 1 && e.tag <= 7 ? e.tag : std.tag;
  return neu;
}

const erinnertAm = (daten, art) => {
  const s = daten?.benachrichtigungen?.erinnert?.[art];
  return typeof s === "string" && DATUM.test(s) ? s : "";
};

/** Als „heute erinnert“ vermerken. -> neue daten */
export function erinnert(daten, arten, heute) {
  const b = normalisieren(daten?.benachrichtigungen);
  const alt = b.erinnert && typeof b.erinnert === "object" ? b.erinnert : {};
  const neu = { ...alt };
  for (const art of arten) if (ERINNERUNGEN.includes(art)) neu[art] = heute;
  return { ...daten, benachrichtigungen: { ...b, erinnert: neu } };
}

/** Ist die Zeit dieser Erinnerung heute schon vorbei (oder genau jetzt)? */
function heuteDran(e, art, heute, uhrJetzt) {
  if (art === "wochenplan" && wochentag(heute) !== e.tag) return false;
  return minuten(uhrJetzt) >= minuten(e.uhr);
}

/**
 * Erinnerung einstellen: werte = { an?, uhr?, tag? }. Prüft Uhrzeit und Tag.
 * heute/uhrJetzt: siehe Regeln oben (erste Erinnerung erst beim nächsten Mal,
 * wenn die Zeit heute schon vorbei ist). -> neue daten
 */
export function erinnerungSetzen(daten, art, werte, heute, uhrJetzt) {
  const alt = erinnerung(daten, art);
  const e = { ...alt };
  if ("an" in werte) e.an = !!werte.an;
  if ("uhr" in werte) {
    if (!UHR.test(String(werte.uhr ?? ""))) throw new Error("Bitte eine Uhrzeit wie 17:00 eingeben.");
    e.uhr = werte.uhr;
  }
  if (art === "wochenplan" && "tag" in werte) {
    const tag = Number(werte.tag);
    if (!Number.isInteger(tag) || tag < 1 || tag > 7) throw new Error("Bitte einen Wochentag wählen.");
    e.tag = tag;
  }
  let neu = { ...daten, benachrichtigungen: { ...normalisieren(daten?.benachrichtigungen), [art]: e } };
  if (e.an && UHR.test(uhrJetzt ?? "") && DATUM.test(heute ?? "") && heuteDran(e, art, heute, uhrJetzt)) neu = erinnert(neu, [art], heute);
  return neu;
}

/** Feste Termine von … bis (ohne Entwürfe und Abgesagte) – das, was man verschickt. */
const festeTermine = (daten, von, bis) => termineFuer({ termine: Array.isArray(daten?.termine) ? daten.termine : [] }, von, bis, { entwuerfe: false, abgesagte: false });
const anzahlText = (n) => (n === 1 ? "1 fester Termin" : `${n} feste Termine`);

/**
 * Welche Erinnerungen sind JETZT fällig? heute = „JJJJ-MM-TT“, uhrJetzt =
 * „HH:MM“ (beides Ortszeit). -> [{ art, titel, text, ziel }]
 */
export function faellig(daten, heute, uhrJetzt) {
  if (!daten || !DATUM.test(heute ?? "") || !UHR.test(uhrJetzt ?? "")) return [];
  const name = typeof daten.name === "string" && daten.name.trim() ? daten.name.trim().slice(0, 80) : "Dispo 3000";
  const aus = [];
  for (const art of ERINNERUNGEN) {
    const e = erinnerung(daten, art);
    if (!e.an || erinnertAm(daten, art) === heute || !heuteDran(e, art, heute, uhrJetzt)) continue;
    if (minuten(uhrJetzt) - minuten(e.uhr) > NACHHOLEN_STUNDEN * 60) continue;
    if (art === "tagesplan") {
      const morgen = tagPlus(heute, 1);
      const n = festeTermine(daten, morgen, morgen).length;
      if (n) aus.push({ art, titel: name, text: `Erinnerung: Tagesplan für morgen (${tagText(morgen)}) prüfen und verschicken – ${anzahlText(n)}.`, ziel: "versand" });
    } else {
      const montag = wochenStart(tagPlus(heute, 7));
      const n = festeTermine(daten, montag, tagPlus(montag, 6)).length;
      if (n) aus.push({ art, titel: name, text: `Erinnerung: Wochenplan für nächste Woche (KW ${kalenderwoche(montag)}) prüfen und verschicken – ${anzahlText(n)}.`, ziel: "versand" });
    }
  }
  return aus;
}

/** Strg+Z: Einstellungen und „zuletzt erinnert“ gehen nicht mit zurück (wie die Anzeige, bausteine.js). */
export function mitAktuellenBenachrichtigungen(vorher, jetzt) {
  const neu = { ...vorher };
  if (jetzt?.benachrichtigungen !== undefined) neu.benachrichtigungen = jetzt.benachrichtigungen;
  else delete neu.benachrichtigungen;
  return neu;
}
