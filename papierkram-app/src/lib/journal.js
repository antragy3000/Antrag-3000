// ============================================================
// Journal: alle Buchungen einer Buchhaltung, NUR ANHÄNGEN.
//
// Regeln (GoBD / § 146 AO), die hier erzwungen werden:
//  1. Eine Buchung wird nie geändert oder gelöscht. Ein Fehler wird per
//     STORNO aufgehoben (dieselbe Buchung mit umgekehrtem Betrag) und dann
//     richtig neu gebucht ("Korrigieren" macht beides auf einmal).
//  2. Laufende Nummern sind lückenlos: 1, 2, 3, …
//  3. HASH-KETTE: Jede Buchung trägt eine Prüfsumme (SHA-256) über ihren
//     ganzen Inhalt plus die Prüfsumme der vorigen Buchung. Wird später
//     irgendwo ein Betrag geändert, eine Buchung entfernt oder die
//     Reihenfolge vertauscht, passen die Prüfsummen nicht mehr – und
//     kettePruefen() zeigt die erste betroffene Nummer.
//
// WARUM die Prüfsumme über ALLE Felder (sortiert) statt einer festen
// Liste: Kommen später Felder dazu (Projekt, Sphäre …), sind sie
// automatisch geschützt, und alte Buchungen bleiben trotzdem gültig.
// Darum darf an einer gespeicherten Buchung auch NIE ein Feld ergänzt
// werden. Was sich später ändert (z. B. "wurde storniert"), wird aus dem
// Journal abgeleitet, nicht in die Buchung geschrieben.
//
// SHA-256 kommt aus der eingebauten Web-Krypto (crypto.subtle) – im
// Programmfenster und in Node gleich, keine zusätzliche Abhängigkeit.
// ============================================================

import { kategorie } from "./kategorien.js";
import { SPHAEREN, mitSphaeren } from "./sphaeren.js";
import { NEUE_PERSON, pauschalePruefen, personNeuEinloesen } from "./personen.js";

export const SCHEMA = 1;
export const START_HASH = "0".repeat(64);

export const RICHTUNGEN = {
  einnahme: "Einnahme",
  ausgabe: "Ausgabe",
  umbuchung: "Umbuchung",
};

/** Umsatzsteuer-Schlüssel. Wird an jeder Buchung gespeichert, nie aus der Einstellung abgeleitet. */
export const UST_SCHLUESSEL = {
  ku: "keine (Kleinunternehmer:in)",
  "19": "19 %",
  "7": "7 %",
  "0": "ohne Umsatzsteuer",
  // seit P7 (Umsatzsteuer-Voranmeldung, ust.js):
  frei: "steuerfrei (z. B. Theater, Konzert – § 4 Nr. 20)",
  nicht_steuerbar: "keine – Förderung/Zuschuss",
  "13b_eu": "Firma aus der EU, ohne deutsche Steuer (§ 13b)",
  "13b": "Firma außerhalb der EU, ohne deutsche Steuer (§ 13b)",
};

/**
 * Welche Umsatzsteuer-Arten gibt es für eine neue Buchung?
 * Alte Buchungen behalten ihren Schlüssel (sie sind versiegelt).
 */
export function ustSchluesselFuer(bh, richtung) {
  // Kleinunternehmer:innen: Einnahmen ohne Steuer; bei Ausgaben kann eine
  // Rechnung aus dem Ausland ohne deutsche Steuer kommen (§ 13b, P7c).
  if (bh.ust?.art !== "regel") return richtung === "einnahme" ? ["ku"] : ["ku", "13b_eu", "13b"];
  return richtung === "einnahme" ? ["19", "7", "0", "frei", "nicht_steuerbar"] : ["19", "7", "0", "13b_eu", "13b"];
}

/** JSON mit alphabetisch sortierten Schlüsseln – damit die Prüfsumme nicht von der Reihenfolge abhängt. */
function kanonisch(wert) {
  if (Array.isArray(wert)) return "[" + wert.map(kanonisch).join(",") + "]";
  if (wert && typeof wert === "object") {
    return "{" + Object.keys(wert).sort().map((k) => JSON.stringify(k) + ":" + kanonisch(wert[k])).join(",") + "}";
  }
  return JSON.stringify(wert);
}

/** SHA-256 einer Buchung (über alle Felder außer `hash`). */
export async function hashBerechnen(buchung) {
  const { hash: _ohne, ...inhalt } = buchung;
  const text = "papierkram-buchung\n" + kanonisch(inhalt);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;
function datumGueltig(s) {
  if (!ISO_DATUM.test(s ?? "")) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Prüft einen Buchungs-Entwurf aus dem Formular. Gibt {} zurück, wenn alles
 * passt, sonst {feld: "Meldung"}.
 */
export function entwurfPruefen(e, bh) {
  const f = {};
  if (!RICHTUNGEN[e.richtung]) f.richtung = "Bitte wähle Einnahme, Ausgabe oder Umbuchung.";
  if (!Number.isSafeInteger(e.betrag_cent) || e.betrag_cent <= 0 || e.betrag_cent > 100_000_000_000)
    f.betrag_cent = "Bitte gib einen Betrag größer als 0 ein, z. B. 49,90.";
  if (!datumGueltig(e.zahlungsdatum)) f.zahlungsdatum = "Bitte gib an, wann bezahlt wurde.";
  if (e.belegdatum && !datumGueltig(e.belegdatum)) f.belegdatum = "Dieses Datum gibt es nicht.";
  if (!String(e.text ?? "").trim()) f.text = "Bitte beschreibe kurz, wofür das war.";
  const konten = bh.konten ?? [];
  if (!konten.some((k) => k.id === e.konto)) f.konto = "Bitte wähle ein Konto.";
  if (e.richtung === "umbuchung") {
    if (!konten.some((k) => k.id === e.gegenkonto)) f.gegenkonto = "Bitte wähle, wohin das Geld ging.";
    else if (e.gegenkonto === e.konto) f.gegenkonto = "Von und nach müssen verschiedene Konten sein.";
  } else {
    const kat = kategorie(e.kategorie);
    if (!kat || kat.richtung !== e.richtung) f.kategorie = "Bitte wähle, wofür das Geld war.";
    if (!ustSchluesselFuer(bh, e.richtung).includes(e.ust_schluessel)) f.ust_schluessel = "Bitte wähle die Umsatzsteuer.";
    // Gemeinnütziger Verein (P10a): jede Einnahme und Ausgabe gehört zu einem Bereich.
    if (mitSphaeren(bh) && !SPHAEREN[e.sphaere]) f.sphaere = "Bitte wähle den Bereich.";
    // Übungsleiter-/Ehrenamtspauschale (P10b): nur mit Person.
    Object.assign(f, pauschalePruefen(e, bh));
  }
  return f;
}

/**
 * Baut aus einem geprüften Entwurf den festen Inhalt einer Buchung (ohne Nummer/Hash).
 * Den Bereich (`sphaere`) gibt es nur bei gemeinnützigen Vereinen – sonst fehlt
 * das Feld ganz, damit Buchungen aller anderen genau so aussehen wie vor P10a.
 * Ebenso `pauschale` und `person` (P10b): nur, wenn gesetzt.
 */
function inhaltAus(e, bh) {
  const umbuchung = e.richtung === "umbuchung";
  // Sicherung: der Platzhalter „+ neue Person“ darf nie versiegelt werden.
  if (e.person === NEUE_PERSON) throw new Error("Die neue Person wurde nicht angelegt.");
  return {
    ...(!umbuchung && mitSphaeren(bh) ? { sphaere: e.sphaere } : {}),
    ...(!umbuchung && e.pauschale ? { pauschale: e.pauschale } : {}),
    ...(!umbuchung && e.person ? { person: e.person } : {}),
    schema: SCHEMA,
    richtung: e.richtung,
    betrag_cent: e.betrag_cent,
    zahlungsdatum: e.zahlungsdatum,
    belegdatum: e.belegdatum || null,
    text: String(e.text).trim(),
    kategorie: umbuchung ? null : e.kategorie,
    ust_schluessel: umbuchung ? null : e.ust_schluessel,
    konto: e.konto,
    gegenkonto: umbuchung ? e.gegenkonto : null,
    herkunft: e.herkunft ?? "hand",
    storno_von: null,
    korrektur_von: null,
  };
}

/** Hängt Buchungen (fertiger Inhalt) an eine Kopie des Journals an und versiegelt sie. */
async function anhaengen(journal, inhalte, jetzt) {
  const neu = [...journal];
  for (const inhalt of inhalte) {
    const vorige = neu.at(-1);
    const b = { ...inhalt, lfdnr: neu.length + 1, erfasst_am: jetzt, vorg_hash: vorige ? vorige.hash : START_HASH };
    b.hash = await hashBerechnen(b);
    neu.push(b);
  }
  return neu;
}

function fehlerWerfen(f) {
  const e = new Error(Object.values(f)[0]);
  e.felder = f;
  throw e;
}

/**
 * Neue Buchung. Gibt eine neue Buchhaltung zurück; die alte bleibt unverändert.
 * appVersion: nur fürs Protokoll, falls dabei eine neue Person entsteht (P10b).
 */
export async function buchen(bh, entwurf, jetzt, appVersion) {
  const f = entwurfPruefen(entwurf, bh);
  if (Object.keys(f).length) fehlerWerfen(f);
  // „+ neue Person“ (P10b): erst jetzt anlegen – nur, wenn die Buchung klappt.
  const { bh: mitPerson, e } = personNeuEinloesen(bh, entwurf, jetzt, appVersion);
  return { ...mitPerson, journal: await anhaengen(mitPerson.journal ?? [], [inhaltAus(e, mitPerson)], jetzt) };
}

/**
 * Rückzahlung an Kund:innen (P9c-2): eine Einnahme mit MINUS-Betrag, damit sie
 * Einnahmen, Umsatzsteuer und Kleinunternehmer-Umsatz genau dort mindert, wo
 * die Zahlung sie erhöht hat. Nur diese Funktion legt so etwas an (sonst gilt
 * überall „Betrag größer als 0“). entwurf.betrag_cent ist NEGATIV.
 */
export async function rueckzahlungBuchen(bh, entwurf, jetzt) {
  if (entwurf.richtung !== "einnahme") throw new Error("Eine Rückzahlung mindert eine Einnahme.");
  if (!(entwurf.betrag_cent < 0)) throw new Error("Bei einer Rückzahlung ist der Betrag negativ.");
  const f = entwurfPruefen({ ...entwurf, betrag_cent: -entwurf.betrag_cent }, bh);
  if (Object.keys(f).length) fehlerWerfen(f);
  return { ...bh, journal: await anhaengen(bh.journal ?? [], [inhaltAus(entwurf, bh)], jetzt) };
}

/** Ist das eine Rückzahlung (Einnahme mit Minus, kein Storno)? */
export const istRueckzahlung = (b) => b?.richtung === "einnahme" && b.betrag_cent < 0 && !b.storno_von;

/** Wer hat welche Buchung storniert? {lfdnr -> lfdnr des Stornos} (abgeleitet, nicht gespeichert). */
export function stornoKarte(journal) {
  const karte = {};
  for (const b of journal) if (b.storno_von) karte[b.storno_von] = b.lfdnr;
  return karte;
}
/** Wodurch wurde eine Buchung ersetzt? {lfdnr -> lfdnr der Korrektur}. */
export function korrekturKarte(journal) {
  const karte = {};
  for (const b of journal) if (b.korrektur_von) karte[b.korrektur_von] = b.lfdnr;
  return karte;
}

/** Inhalt des Stornos: ALLE Felder der Original-Buchung, Betrag umgekehrt. So heben sich alle Summen genau auf. */
function stornoInhalt(journal, lfdnr) {
  const orig = journal[lfdnr - 1];
  if (!orig || orig.lfdnr !== lfdnr) throw new Error(`Buchung Nr. ${lfdnr} gibt es nicht.`);
  if (orig.storno_von) throw new Error("Ein Storno kann nicht noch einmal storniert werden.");
  if (stornoKarte(journal)[lfdnr]) throw new Error(`Buchung Nr. ${lfdnr} ist schon storniert.`);
  const { lfdnr: _n, erfasst_am: _e, hash: _h, vorg_hash: _v, ...inhalt } = orig;
  return { ...inhalt, betrag_cent: -orig.betrag_cent, storno_von: lfdnr, korrektur_von: null };
}

/** Buchung aufheben (Storno). */
export async function stornieren(bh, lfdnr, jetzt) {
  const journal = bh.journal ?? [];
  return { ...bh, journal: await anhaengen(journal, [stornoInhalt(journal, lfdnr)], jetzt) };
}

/** Korrigieren = Storno der alten + neue, richtige Buchung – in EINEM Schritt (eine Speicherung). */
export async function korrigieren(bh, lfdnr, entwurf, jetzt, appVersion) {
  if (istRueckzahlung((bh.journal ?? [])[lfdnr - 1]))
    throw new Error("Eine Rückzahlung lässt sich nicht korrigieren. Storniere sie und buche sie neu (Seite „Rechnungen“ oder „Bank“).");
  const f = entwurfPruefen(entwurf, bh);
  if (Object.keys(f).length) fehlerWerfen(f);
  const journal = bh.journal ?? [];
  const storno = stornoInhalt(journal, lfdnr);
  const { bh: mitPerson, e } = personNeuEinloesen(bh, entwurf, jetzt, appVersion);
  const neu = { ...inhaltAus(e, mitPerson), korrektur_von: lfdnr };
  return { ...mitPerson, journal: await anhaengen(journal, [storno, neu], jetzt) };
}

/**
 * Prüft die ganze Kette. {ok, anzahl, fehler_bei, grund}: fehler_bei ist die
 * erste Nummer, an der etwas nicht stimmt (oder null).
 */
export async function kettePruefen(journal) {
  let vorg = START_HASH;
  for (let i = 0; i < journal.length; i++) {
    const b = journal[i];
    const nr = i + 1;
    const melden = (grund) => ({ ok: false, anzahl: journal.length, fehler_bei: nr, grund });
    if (b.lfdnr !== nr) return melden(`An Stelle ${nr} steht Buchung Nr. ${b.lfdnr} – eine Buchung fehlt oder die Reihenfolge wurde verändert.`);
    if (b.vorg_hash !== vorg) return melden(`Buchung Nr. ${nr} passt nicht zur Buchung davor.`);
    if ((await hashBerechnen(b)) !== b.hash) return melden(`Buchung Nr. ${nr} wurde nachträglich verändert.`);
    vorg = b.hash;
  }
  return { ok: true, anzahl: journal.length, fehler_bei: null, grund: "" };
}

/** Einnahmen und Ausgaben eines Jahres (nach Zahlungsdatum), in Cent. Umbuchungen zählen nicht. */
export function summen(journal, jahr) {
  let einnahmen = 0, ausgaben = 0, anzahl = 0;
  for (const b of journal) {
    if (jahr && !String(b.zahlungsdatum ?? "").startsWith(String(jahr))) continue;
    anzahl++;
    if (b.richtung === "einnahme") einnahmen += b.betrag_cent;
    else if (b.richtung === "ausgabe") ausgaben += b.betrag_cent;
  }
  return { einnahmen, ausgaben, ergebnis: einnahmen - ausgaben, anzahl };
}

/** Jahre, in denen es Buchungen gibt (neueste zuerst). */
export function jahre(journal) {
  return [...new Set(journal.map((b) => Number(String(b.zahlungsdatum ?? "").slice(0, 4))).filter(Boolean))].sort((a, b) => b - a);
}
