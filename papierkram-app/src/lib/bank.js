// ============================================================
// Kontoauszug-Import (Etappe P5): Datei aus dem Online-Banking lesen,
// Doppelte erkennen, Zeilen buchen oder mit Buchungen verknüpfen,
// Kontostand abgleichen.
//
// GRUNDREGELN
//  - Gebucht wird NIE von selbst. Eine Kontobewegung ist nur ein Vorschlag;
//    gebucht wird über das normale Formular (journal.js), mit
//    herkunft "bank".
//  - Die Verbindung Zeile -> Buchung steht an der ZEILE (lfdnr), nicht in
//    der Buchung: Buchungen sind versiegelt (Hash-Kette). Ob eine Zeile
//    noch "gebucht" ist, wird jedes Mal aus dem Journal abgeleitet:
//    Storno -> Zeile wieder offen; Korrektur -> die Verbindung wandert
//    zur korrigierten Buchung.
//  - Eine Buchung zu einer Zeile muss das Konto GENAU um den Betrag der
//    Zeile bewegen (Vorzeichen eingeschlossen). Sonst stimmt der
//    Kontostand nie.
//
// DATEIARTEN
//  - CSV aus dem Online-Banking: Jede Bank hat eigene Spaltennamen. Statt
//    einer festen Liste je Bank suchen wir die Kopfzeile und erkennen die
//    Spalten an üblichen Namen (SPALTEN unten). Klappt das nicht, wählt
//    man die Spalten selbst (zuordnung).
//  - camt.053 (ISO 20022, XML): genormt, enthält auch Anfangs- und
//    Endsaldo. Gelesen wird über denselben Baum wie bei E-Rechnungen
//    (im Programm DOMParser, in den Tests tests/mini-xml.mjs).
//
// Daten in der Buchhaltung:
//   bankimporte: [{ id, datei, konto, datum, valuta, betrag_cent (mit
//                   Vorzeichen), name, iban, zweck, art, fp,
//                   lfdnr, weg: "gebucht" | "verknuepft" | null }]
//   bankdateien: [{ id, wann, konto, name, art, konto_iban, von, bis,
//                   zeilen, neu, doppelt, vorgemerkt,
//                   saldo_anfang, saldo_ende }]
//   konten[i].anfangsbestand: { datum, cent }  (Stand zu Beginn des Tages)
// ============================================================

import { buchen, stornoKarte, korrekturKarte, rueckzahlungBuchen } from "./journal.js";
import { normalisieren, kontoName } from "./buchhaltung.js";
import { euro, datumDE } from "./geld.js";

// ---------- Text der Datei ----------

/** Bytes -> Text. Erst streng UTF-8; sonst Windows-1252 (viele Banken, z. B. Sparkasse). */
export function textDekodieren(bytes) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder("windows-1252").decode(bytes); }
  return text.replace(/^﻿/, "");
}

// ---------- CSV zerlegen ----------

/**
 * CSV-Text -> Zeilen (Listen von Zellen). Beachtet Anführungszeichen:
 * darin dürfen Trennzeichen und Zeilenumbrüche stehen, "" ist ein ".
 */
export function csvZerlegen(text, trenner) {
  const zeilen = [];
  let zeile = [], zelle = "", inZitat = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inZitat) {
      if (c === '"') {
        if (text[i + 1] === '"') { zelle += '"'; i++; }
        else inZitat = false;
      } else zelle += c;
    } else if (c === '"') inZitat = true;
    else if (c === trenner) { zeile.push(zelle); zelle = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      zeile.push(zelle); zeilen.push(zeile); zeile = []; zelle = "";
    } else zelle += c;
  }
  if (zelle !== "" || zeile.length) { zeile.push(zelle); zeilen.push(zeile); }
  return zeilen.map((z) => z.map((s) => s.trim())).filter((z) => z.some((s) => s !== ""));
}

/** Trennzeichen raten: das, mit dem die meisten Zeilen gleich viele (>1) Spalten haben. */
export function trennerErkennen(text) {
  const probe = text.slice(0, 20000);
  let best = ";", punkte = -1;
  for (const t of [";", ",", "\t"]) {
    const breiten = csvZerlegen(probe, t).slice(0, 40).map((z) => z.length).filter((n) => n > 1);
    const haeufig = new Map();
    for (const n of breiten) haeufig.set(n, (haeufig.get(n) ?? 0) + 1);
    const p = Math.max(0, ...[...haeufig].map(([n, anzahl]) => anzahl * 100 + n));
    if (p > punkte) { punkte = p; best = t; }
  }
  return best;
}

// ---------- Spalten erkennen ----------

/** "Begünstigter/Zahlungspflichtiger" -> "beguenstigterzahlungspflichtiger" */
export function spaltenName(s) {
  return String(s ?? "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

// Übliche Spaltennamen (schon in spaltenName-Form). genau: exakt gleich;
// beginnt: Name fängt so an. Die Liste ist bewusst großzügig; was hier
// fehlt, kann man beim Import selbst zuordnen.
const SPALTEN = {
  datum: { genau: ["buchungstag", "buchungsdatum", "buchung", "datum", "bookingdate", "date", "transaktionsdatum", "buchungsdatumbookingdate"] },
  valuta: { genau: ["valutadatum", "valuta", "wertstellung", "wertstellungsdatum", "valuedate", "wertstellungstag"] },
  betrag: { genau: ["betrag", "umsatz", "amount", "betragineur", "betrageur", "umsatzineur", "umsatzeur", "amounteur"], beginnt: ["betrag", "amount"] },
  gutschrift: { genau: ["gutschrift", "haben", "credit", "eingang"], beginnt: ["gutschriftin"] },
  lastschrift: { genau: ["lastschrift", "soll", "debit", "belastung", "ausgang"], beginnt: ["lastschriftin", "belastungin"] },
  sh: { genau: ["sollhaben", "sh", "sollhabenkennzeichen"] },
  name: { genau: ["beguenstigterzahlungspflichtiger", "auftraggeberempfaenger", "namezahlungsbeteiligter", "empfaengerauftraggeber", "beguenstigterauftraggeber", "zahlungsbeteiligter", "partnername", "gegenpartei", "empfaenger", "auftraggeber", "name"] },
  name_zahler: { genau: ["zahlungspflichtiger", "zahlungspflichtige", "zahler"] },
  name_empfaenger: { genau: ["zahlungsempfaengerin", "zahlungsempfaenger", "zahlungsempfaengerinnen"] },
  iban: { genau: ["kontonummeriban", "ibanzahlungsbeteiligter", "ibanauftraggeberkonto", "partneriban", "gegeniban", "iban", "kontonummer"] },
  konto_iban: { genau: ["auftragskonto", "ibanauftragskonto", "eigeneiban", "kontoiban"] },
  zweck: { genau: ["verwendungszweck", "paymentreference", "buchungsdetails", "avisierungstext", "zahlungsreferenz", "beschreibung", "description", "vorgangverwendungszweck", "buchungstextverwendungszweck", "text"] },
  art: { genau: ["buchungstext", "umsatzart", "umsatztyp", "type", "transaktionstyp", "vorgang"] },
  saldo: { genau: ["saldo", "saldonachbuchung", "kontostand", "balance"], beginnt: ["saldo"] },
  status: { genau: ["status", "info", "buchungsstatus"] },
  waehrung: { genau: ["waehrung", "currency", "whrg"] },
};

/** Kopf (Liste von Spaltentiteln) -> {feld: spaltenIndex}. */
export function spaltenErkennen(kopf) {
  const namen = kopf.map(spaltenName);
  const belegt = new Set();
  const karte = {};
  // Erst alle exakten Treffer (sie sind sicherer), dann die "beginnt mit".
  for (const runde of ["genau", "beginnt"]) {
    for (const [feld, regel] of Object.entries(SPALTEN)) {
      if (karte[feld] !== undefined || !regel[runde]) continue;
      for (const wort of regel[runde]) {
        const i = namen.findIndex((n, j) => !belegt.has(j) && (runde === "genau" ? n === wort : n.startsWith(wort)));
        if (i >= 0) { karte[feld] = i; belegt.add(i); break; }
      }
    }
  }
  return karte;
}

const reichtAus = (k) => k.datum !== undefined && (k.betrag !== undefined || k.gutschrift !== undefined || k.lastschrift !== undefined);

// ---------- Datum und Betrag ----------

/** "05.11.2026" | "5.11.26" | "2026-11-05" (auch mit Uhrzeit) -> "2026-11-05" oder null. */
export function datumLesen(s) {
  const t = String(s ?? "").trim();
  let j, m, d;
  let x = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(t);
  if (x) { [, d, m, j] = x; if (j.length === 2) j = "20" + j; }
  else if ((x = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(t))) [, j, m, d] = x;
  else return null;
  const iso = `${j}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const probe = new Date(iso + "T00:00:00Z");
  return !Number.isNaN(probe.getTime()) && probe.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Welches Dezimalzeichen benutzt eine Spalte? Das, mit dem die meisten Werte auf ,12 / .12 enden. */
export function dezimalErkennen(werte) {
  let komma = 0, punkt = 0;
  for (const w of werte) {
    const s = String(w ?? "").replace(/[\s€-]+$/g, "").trim();
    if (/,\d{1,2}$/.test(s)) komma++;
    else if (/\.\d{1,2}$/.test(s)) punkt++;
  }
  return punkt > komma ? "." : ",";
}

/**
 * Betrag aus einer CSV-Zelle -> Cent mit Vorzeichen, oder null.
 * Versteht "-1.234,56", "−84,00", "1.234,56-", "+12,5", "1'234.50 CHF", "-12.5".
 */
export function betragLesen(s, dezimal = ",") {
  let t = String(s ?? "").replace(/−/g, "-").replace(/EUR|CHF|€|[\s ']/gi, "");
  if (!t) return null;
  let minus = false;
  if (/^[+-]/.test(t)) { minus = t[0] === "-"; t = t.slice(1); }
  if (/-$/.test(t)) { minus = true; t = t.slice(0, -1); }
  t = dezimal === "," ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cent = Number(m[1]) * 100 + Number(((m[2] ?? "") + "00").slice(0, 2));
  return minus ? -cent : cent;
}

const VORGEMERKT = /vorgemerkt|vormerk|pending|nicht gebucht|in bearbeitung/i;

// ---------- CSV lesen ----------

/** Fehler, bei dem man die Spalten selbst wählen kann. */
function spaltenFehler(text, zeilen, kopfzeile) {
  const e = new Error("Papierkram hat die Spalten dieser Datei nicht erkannt. Bitte wähle selbst, wo Datum und Betrag stehen.");
  e.spaltenWahl = { kopfzeile, kopf: zeilen[kopfzeile] ?? [], beispiele: zeilen.slice(kopfzeile + 1, kopfzeile + 4) };
  return e;
}

/**
 * CSV-Text -> gelesener Auszug. zuordnung (optional, vom Nutzer):
 * {kopfzeile, datum, betrag, name?, zweck?} – Spaltennummern ab 0.
 */
export function csvLesen(text, zuordnung = null) {
  const zeilen = csvZerlegen(text, trennerErkennen(text));
  if (!zeilen.length) throw new Error("Die Datei ist leer.");

  let kopfzeile = -1, karte = null;
  if (zuordnung) {
    kopfzeile = zuordnung.kopfzeile;
    karte = { ...spaltenErkennen(zeilen[kopfzeile] ?? []) };
    for (const f of ["datum", "betrag", "name", "zweck"]) {
      if (zuordnung[f] !== undefined && zuordnung[f] !== null && zuordnung[f] !== "") karte[f] = Number(zuordnung[f]);
    }
    if (zuordnung.betrag !== undefined) { delete karte.gutschrift; delete karte.lastschrift; delete karte.sh; }
  } else {
    for (let i = 0; i < Math.min(zeilen.length, 40); i++) {
      const k = spaltenErkennen(zeilen[i]);
      if (reichtAus(k)) { kopfzeile = i; karte = k; break; }
    }
  }
  if (kopfzeile < 0 || !reichtAus(karte ?? {})) {
    // Vorschlag für die Kopfzeile: die erste Zeile mit den meisten Spalten.
    const breit = Math.max(...zeilen.slice(0, 40).map((z) => z.length));
    throw spaltenFehler(text, zeilen, Math.max(0, zeilen.findIndex((z) => z.length === breit)));
  }

  const daten = zeilen.slice(kopfzeile + 1);
  const zelle = (z, feld) => (karte[feld] === undefined ? "" : z[karte[feld]] ?? "");
  const dez = {};
  for (const f of ["betrag", "gutschrift", "lastschrift", "saldo"]) dez[f] = dezimalErkennen(daten.map((z) => zelle(z, f)));

  const gelesen = [];
  const fehlerhaft = [];
  let vorgemerkt = 0;
  const waehrungen = new Set();
  daten.forEach((z, n) => {
    const datum = datumLesen(zelle(z, "datum"));
    let betrag = null;
    if (karte.betrag !== undefined) {
      betrag = betragLesen(zelle(z, "betrag"), dez.betrag);
      const sh = zelle(z, "sh").toUpperCase();
      if (betrag !== null && (sh === "S" || sh === "H")) betrag = sh === "S" ? -Math.abs(betrag) : Math.abs(betrag);
    } else {
      const g = betragLesen(zelle(z, "gutschrift"), dez.gutschrift);
      const l = betragLesen(zelle(z, "lastschrift"), dez.lastschrift);
      if (g) betrag = Math.abs(g); else if (l) betrag = -Math.abs(l); else if (g === 0 || l === 0) betrag = 0;
    }
    if (!datum || betrag === null) {
      // Leerzeilen und Summenzeilen am Ende gibt es oft – nie still schlucken.
      fehlerhaft.push({ zeile: kopfzeile + n + 2, text: z.join(" · ").slice(0, 80) });
      return;
    }
    if (VORGEMERKT.test(zelle(z, "status"))) { vorgemerkt++; return; }
    const w = zelle(z, "waehrung").toUpperCase();
    if (w) waehrungen.add(w);
    let name = zelle(z, "name");
    if (!name && (karte.name_zahler !== undefined || karte.name_empfaenger !== undefined)) {
      name = betrag >= 0 ? zelle(z, "name_zahler") || zelle(z, "name_empfaenger") : zelle(z, "name_empfaenger") || zelle(z, "name_zahler");
    }
    const art = zelle(z, "art");
    const saldo = karte.saldo !== undefined ? betragLesen(zelle(z, "saldo"), dez.saldo) : null;
    gelesen.push({
      datum, valuta: datumLesen(zelle(z, "valuta")) ?? null, betrag_cent: betrag,
      name: name.replace(/\s+/g, " "), iban: zelle(z, "iban").replace(/\s+/g, "").toUpperCase(),
      zweck: (zelle(z, "zweck") || (karte.zweck === undefined ? art : "")).replace(/\s+/g, " "),
      art: karte.zweck === undefined ? "" : art, saldo,
    });
  });

  // Keine einzige Zeile lesbar? Dann hat die Erkennung wohl falsche Spalten
  // erwischt – lieber selbst wählen lassen als "keine Bewegungen" melden.
  if (!gelesen.length && !vorgemerkt && fehlerhaft.length) {
    if (!zuordnung) throw spaltenFehler(text, zeilen, kopfzeile);
    throw new Error(`Mit diesen Spalten ließ sich keine Zeile lesen (z. B. Zeile ${fehlerhaft[0].zeile}: „${fehlerhaft[0].text}“). Prüfe Datum und Betrag.`);
  }

  // Eigene IBAN: aus einer Spalte (Sparkasse, Volksbank) oder aus den
  // Zeilen VOR der Kopfzeile (ING, DKB, PostFinance schreiben sie dorthin).
  let konto_iban = daten.map((z) => zelle(z, "konto_iban")).find(Boolean) ?? "";
  if (!konto_iban) {
    for (const z of zeilen.slice(0, kopfzeile)) {
      const m = z.map((s) => /\b([A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30})\b/.exec(s)).find(Boolean);
      if (m) { konto_iban = m[1]; break; }
    }
  }
  konto_iban = konto_iban.replace(/\s+/g, "").toUpperCase();
  const { zeilen: geordnet, saldo_anfang, saldo_ende, warnung } = saldenAusCsv(gelesen);
  const warnungen = [];
  if (warnung) warnungen.push(warnung);
  if (fehlerhaft.length) warnungen.push(`${fehlerhaft.length === 1 ? "1 Zeile" : `${fehlerhaft.length} Zeilen`} ohne Datum oder Betrag übersprungen (z. B. Zeile ${fehlerhaft[0].zeile}: „${fehlerhaft[0].text}“).`);
  return {
    art: "csv", konto_iban, zeilen: geordnet.map(({ saldo: _s, ...r }) => r), vorgemerkt,
    saldo_anfang, saldo_ende, waehrung: waehrungen.size === 1 ? [...waehrungen][0] : "", warnungen, fehlerhaft,
  };
}

/**
 * Hat die CSV eine Spalte "Saldo nach Buchung", ergeben sich Anfangs- und
 * Endstand. Gleichzeitig eine Probe: Jeder Saldo muss = voriger Saldo +
 * Betrag sein. Banken sortieren mal alt->neu, mal neu->alt; wir probieren beide.
 */
function saldenAusCsv(zeilen) {
  const ohne = { saldo_anfang: null, saldo_ende: null, warnung: "" };
  if (!zeilen.length) return { zeilen, ...ohne };
  const passt = (z) => z.every((r, i) => i === 0 || r.saldo === z[i - 1].saldo + r.betrag_cent);
  const vorwaerts = zeilen[0].datum <= zeilen.at(-1).datum ? zeilen : [...zeilen].reverse();
  const rueckwaerts = [...vorwaerts].reverse();
  if (!zeilen.every((r) => r.saldo !== null)) {
    // Ohne Saldo: nur chronologisch ordnen.
    return { zeilen: vorwaerts, ...ohne };
  }
  for (const z of [vorwaerts, rueckwaerts]) {
    if (z[0].datum <= z.at(-1).datum && passt(z)) {
      return { zeilen: z, saldo_anfang: { datum: z[0].datum, cent: z[0].saldo - z[0].betrag_cent }, saldo_ende: { datum: z.at(-1).datum, cent: z.at(-1).saldo }, warnung: "" };
    }
  }
  return { zeilen: vorwaerts, ...ohne, warnung: "Die Kontostände in der Datei passen nicht zu den Beträgen – Papierkram verwendet sie darum nicht. Bitte prüfe die Beträge besonders genau." };
}

// ---------- camt.053 lesen ----------

const kind = (n, name) => n?.kinder.find((k) => k.name === name) ?? null;
const kinder = (n, name) => n?.kinder.filter((k) => k.name === name) ?? [];
const knoten = (n, pfad) => pfad.split("/").reduce((x, teil) => kind(x, teil), n);
const tx = (n, pfad) => { const k = pfad ? knoten(n, pfad) : n; return k ? k.text.trim() : ""; };

/** XML-Betrag "1234.5" -> Cent (immer Punkt, kein Tausender). */
function xmlCent(s) {
  const m = /^\s*(\d+)(?:\.(\d{1,2}))?\s*$/.exec(String(s ?? ""));
  return m ? Number(m[1]) * 100 + Number(((m[2] ?? "") + "00").slice(0, 2)) : null;
}
/** Datum aus <Dt> oder <DtTm>. */
const xmlDatum = (n) => datumLesen(tx(n, "Dt") || tx(n, "DtTm").slice(0, 10));
/** Status: camt.053.001.02 <Sts>BOOK</Sts>, ab .001.08 <Sts><Cd>BOOK</Cd></Sts>. */
const status = (ntry) => { const s = kind(ntry, "Sts"); return s ? (tx(s, "Cd") || tx(s)).toUpperCase() : "BOOK"; };
/** Name einer Partei: .02 <Dbtr><Nm>, ab .08 <Dbtr><Pty><Nm>. */
const parteiName = (p) => tx(p, "Nm") || tx(p, "Pty/Nm");

function eintragLesen(ntry) {
  const betrag = xmlCent(tx(ntry, "Amt"));
  if (betrag === null) return null;
  const soll = tx(ntry, "CdtDbtInd") === "DBIT";
  const details = kinder(kind(ntry, "NtryDtls"), "TxDtls");
  const d = details[0] ?? null;
  const parteien = kind(d, "RltdPties");
  // Gegenseite: Bei Eingang der Zahler (Dbtr), bei Ausgang der Empfänger (Cdtr).
  const seite = soll ? "Cdtr" : "Dbtr";
  let name = parteiName(kind(parteien, seite)) || parteiName(kind(parteien, soll ? "UltmtCdtr" : "UltmtDbtr"));
  let iban = tx(parteien, `${seite}Acct/Id/IBAN`);
  const zweckAus = (x) => kinder(kind(x, "RmtInf"), "Ustrd").map((u) => tx(u)).join(" ") || tx(x, "AddtlTxInf");
  let zweck = zweckAus(d);
  if (details.length > 1) {
    name = `Sammelbuchung (${details.length} Posten)`;
    iban = "";
    zweck = details.map(zweckAus).filter(Boolean).slice(0, 5).join(" | ");
  }
  return {
    datum: xmlDatum(kind(ntry, "BookgDt")) ?? xmlDatum(kind(ntry, "ValDt")),
    valuta: xmlDatum(kind(ntry, "ValDt")),
    betrag_cent: soll ? -betrag : betrag,
    storno: tx(ntry, "RvslInd").toLowerCase() === "true",
    name: name.replace(/\s+/g, " "), iban: iban.replace(/\s+/g, "").toUpperCase(),
    zweck: (zweck || tx(ntry, "AddtlNtryInf")).replace(/\s+/g, " ").trim(),
    art: tx(ntry, "AddtlNtryInf").replace(/\s+/g, " "),
  };
}

function saldo(stmt, codes) {
  for (const code of codes) {
    const b = kinder(stmt, "Bal").find((x) => tx(x, "Tp/CdOrPrtry/Cd") === code);
    if (b) {
      const c = xmlCent(tx(b, "Amt"));
      if (c === null) continue;
      return { datum: xmlDatum(kind(b, "Dt")), cent: tx(b, "CdtDbtInd") === "DBIT" ? -c : c, code };
    }
  }
  return null;
}

const naechsterTag = (iso) => new Date(Date.parse(iso + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

/** camt.052/053/054-Baum -> gelesener Auszug. */
export function camtLesen(wurzel) {
  const huelle = wurzel?.name === "Document" ? wurzel.kinder[0] : wurzel;
  const auszuege = [...kinder(huelle, "Stmt"), ...kinder(huelle, "Rpt"), ...kinder(huelle, "Ntfctn")];
  if (!auszuege.length) throw new Error("Diese XML-Datei ist kein Kontoauszug (camt.053).");

  const zeilen = [];
  const warnungen = [];
  let vorgemerkt = 0;
  const ibans = new Set(), waehrungen = new Set();
  const salden = [];
  for (const st of auszuege) {
    const iban = tx(st, "Acct/Id/IBAN");
    if (iban) ibans.add(iban.replace(/\s+/g, "").toUpperCase());
    const ccy = tx(st, "Acct/Ccy");
    if (ccy) waehrungen.add(ccy.toUpperCase());
    let eigene = [];
    for (const ntry of kinder(st, "Ntry")) {
      if (status(ntry) !== "BOOK") { vorgemerkt++; continue; }
      const z = eintragLesen(ntry);
      if (!z || !z.datum) { warnungen.push("Ein Eintrag ohne Betrag oder Datum wurde übersprungen."); continue; }
      eigene.push(z);
    }
    const anfang = saldo(st, ["OPBD", "PRCD"]);
    // Anfangsbestand gilt "zu Beginn des Tages". PRCD trägt aber das Datum
    // des VORTAGS (Schlussstand von gestern) – darum den Tag der ersten
    // Bewegung nehmen (wie bei CSV), sonst den Folgetag.
    const erster = eigene.map((z) => z.datum).sort()[0];
    if (anfang) anfang.datum = erster ?? (anfang.code === "PRCD" && anfang.datum ? naechsterTag(anfang.datum) : anfang.datum);
    const ende = saldo(st, ["CLBD"]);
    if (anfang && ende) {
      // Probe: Anfang + alle Beträge = Ende. Banken geben bei Rückbuchungen
      // (RvslInd) die Richtung unterschiedlich an – passt es nur mit
      // umgedrehten Rückbuchungen, nehmen wir diese Lesart.
      const summe = (liste) => liste.reduce((a, z) => a + z.betrag_cent, 0);
      if (anfang.cent + summe(eigene) !== ende.cent) {
        const gedreht = eigene.map((z) => (z.storno ? { ...z, betrag_cent: -z.betrag_cent } : z));
        if (eigene.some((z) => z.storno) && anfang.cent + summe(gedreht) === ende.cent) eigene = gedreht;
        else warnungen.push(`Im Auszug ${tx(st, "Id") || ""} ergeben Anfangssaldo und Beträge nicht den Endsaldo (Unterschied ${euro(ende.cent - anfang.cent - summe(eigene))}). Bitte prüfe die Beträge.`.replace("  ", " "));
      }
    }
    const ohneCode = (s) => (s ? { datum: s.datum, cent: s.cent } : null);
    salden.push({ anfang: ohneCode(anfang), ende: ohneCode(ende) });
    zeilen.push(...eigene.map(({ storno: _s, ...z }) => z));
  }
  if (ibans.size > 1) warnungen.push("Die Datei enthält mehrere Konten. Importiere bitte nur Auszüge eines Kontos auf einmal.");
  zeilen.sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0));
  const mitAnfang = salden.filter((s) => s.anfang).sort((a, b) => (a.anfang.datum ?? "").localeCompare(b.anfang.datum ?? ""));
  const mitEnde = salden.filter((s) => s.ende).sort((a, b) => (a.ende.datum ?? "").localeCompare(b.ende.datum ?? ""));
  return {
    art: "camt", konto_iban: ibans.size === 1 ? [...ibans][0] : "", zeilen, vorgemerkt,
    saldo_anfang: mitAnfang[0]?.anfang ?? null, saldo_ende: mitEnde.at(-1)?.ende ?? null,
    waehrung: waehrungen.size === 1 ? [...waehrungen][0] : "", warnungen, fehlerhaft: [],
  };
}

// ---------- Einstieg: irgendeine Datei ----------

/**
 * Datei -> gelesener Auszug. xmlBaum(text) liefert den XML-Baum (im
 * Programm über DOMParser, in Tests über mini-xml). zuordnung: siehe csvLesen.
 */
export function dateiLesen(name, bytes, { xmlBaum, zuordnung = null } = {}) {
  const kopf = new TextDecoder("latin1").decode(bytes.slice(0, 8));
  if (kopf.startsWith("%PDF")) throw new Error("Das ist ein PDF-Kontoauszug. Papierkram braucht die Umsätze als Datei: Lade im Online-Banking „CSV“ oder „camt.053“ (XML) herunter.");
  if (kopf.startsWith("PK")) throw new Error("Das ist eine ZIP-Datei. Bitte entpacke sie zuerst (Rechtsklick → Alle extrahieren) und lade dann die XML- oder CSV-Datei darin.");
  const text = textDekodieren(bytes);
  const anfang = text.trimStart();
  let g;
  if (anfang.startsWith("<")) {
    if (/<!DOCTYPE/i.test(text)) throw new Error("Diese XML-Datei enthält eine Angabe, die Papierkram aus Sicherheitsgründen nicht liest (DOCTYPE).");
    g = camtLesen(xmlBaum(text));
  } else if (/^:20:|^\{1:/.test(anfang)) {
    throw new Error("Das ist das ältere Format MT940. Bitte lade im Online-Banking „CSV“ oder „camt.053“ herunter.");
  } else g = csvLesen(text, zuordnung);
  // Zeilen über 0,00 € (z. B. Hinweise der Bank) lassen sich nicht buchen
  // und ändern den Kontostand nicht – weglassen, aber sagen.
  const null_ = g.zeilen.filter((z) => z.betrag_cent === 0).length;
  if (null_) {
    g.zeilen = g.zeilen.filter((z) => z.betrag_cent !== 0);
    g.warnungen = [...g.warnungen, `${null_ === 1 ? "1 Zeile" : `${null_} Zeilen`} über 0,00 € weggelassen (z. B. Hinweise der Bank).`];
  }
  return g;
}

// ---------- Doppelte erkennen ----------

/**
 * Fingerabdruck einer Kontobewegung. Unabhängig von Reihenfolge und
 * Leerzeichen (Banken brechen den Verwendungszweck unterschiedlich um).
 */
export function fingerabdruck(z) {
  const zweck = String(z.zweck ?? "").toLowerCase().replace(/\s+/g, "");
  return [z.datum, z.betrag_cent, String(z.iban ?? "").toUpperCase(), zweck].join("|");
}

/**
 * Welche Zeilen sind neu? Gezählt wird wie bei einer Strichliste: Stehen
 * zwei gleiche Kaffees am selben Tag in der Datei und einer ist schon
 * importiert, kommt genau einer dazu.
 */
export function aufteilen(bh, gelesen, konto) {
  const schon = new Map();
  for (const z of bh.bankimporte ?? []) if (z.konto === konto) schon.set(z.fp, (schon.get(z.fp) ?? 0) + 1);
  const neu = [];
  let doppelt = 0;
  for (const z of gelesen.zeilen) {
    const fp = fingerabdruck(z);
    const rest = schon.get(fp) ?? 0;
    if (rest > 0) { schon.set(fp, rest - 1); doppelt++; }
    else neu.push({ ...z, fp });
  }
  return { neu, doppelt };
}

/** Konten, in die importiert werden kann (keine Privat-Konten). */
export function importKonten(bh) {
  return (bh.konten ?? []).filter((k) => k.art !== "privat");
}

/** Konto vorschlagen: das, in das diese IBAN zuletzt importiert wurde. */
export function kontoVorschlag(bh, kontoIban) {
  const frueher = kontoIban ? [...(bh.bankdateien ?? [])].reverse().find((d) => d.konto_iban === kontoIban) : null;
  if (frueher && importKonten(bh).some((k) => k.id === frueher.konto)) return frueher.konto;
  return importKonten(bh).find((k) => k.art === "bank")?.id ?? importKonten(bh)[0]?.id ?? "";
}

/** Gelesene Datei übernehmen. Gibt {bh, neu, doppelt} zurück; das Original bleibt unverändert. */
export function importieren(bh, gelesen, { konto, datei, jetzt, appVersion }) {
  const d = normalisieren(bh);
  if (!importKonten(d).some((k) => k.id === konto)) throw new Error("Bitte wähle das Konto, zu dem der Auszug gehört.");
  const { neu, doppelt } = aufteilen(d, gelesen, konto);
  const id = "d" + (d.bankdateien.length + 1);
  const daten = gelesen.zeilen.map((z) => z.datum).sort();
  d.bankdateien.push({
    id, wann: jetzt, konto, name: String(datei ?? ""), art: gelesen.art, konto_iban: gelesen.konto_iban ?? "",
    von: daten[0] ?? null, bis: daten.at(-1) ?? null, zeilen: gelesen.zeilen.length, neu: neu.length, doppelt,
    vorgemerkt: gelesen.vorgemerkt ?? 0, saldo_anfang: gelesen.saldo_anfang ?? null, saldo_ende: gelesen.saldo_ende ?? null,
  });
  neu.forEach((z, i) => d.bankimporte.push({
    id: `${id}-${i + 1}`, datei: id, konto, datum: z.datum, valuta: z.valuta ?? null, betrag_cent: z.betrag_cent,
    name: z.name ?? "", iban: z.iban ?? "", zweck: z.zweck ?? "", art: z.art ?? "", fp: z.fp, lfdnr: null, weg: null,
  }));
  d.protokoll.push({ wann: jetzt, was: "bankimport", feld: "bank", neu: `${datei} → ${kontoName(d, konto)}: ${neu.length} neu, ${doppelt} schon da`, app_version: appVersion });
  return { bh: d, neu: neu.length, doppelt };
}

// ---------- Zustand einer Zeile (abgeleitet) ----------

/** Wie verändert eine Buchung den Stand eines Kontos? (Cent mit Vorzeichen) */
export function effekt(b, konto) {
  if (b.richtung === "umbuchung") return (b.gegenkonto === konto ? b.betrag_cent : 0) - (b.konto === konto ? b.betrag_cent : 0);
  if (b.konto !== konto) return 0;
  return b.richtung === "einnahme" ? b.betrag_cent : -b.betrag_cent;
}

/** Karten einmal berechnen, dann für viele Zeilen benutzen. */
export function karten(bh) {
  const j = bh.journal ?? [];
  return { journal: j, storno: stornoKarte(j), korrektur: korrekturKarte(j) };
}

/** Welche Buchung gilt heute für die ursprünglich verbundene Nr.? Storno ohne Ersatz -> null. */
export function wirksameNr(k, nr) {
  let n = nr;
  for (let schutz = 0; n && schutz < 1000; schutz++) {
    if (!k.storno[n]) return n;
    n = k.korrektur[n] ?? null;
  }
  return null;
}

/**
 * Zustand einer Zeile:
 *  offen      – noch nicht gebucht (oder die Buchung wurde storniert)
 *  gebucht    – aus dieser Zeile gebucht (nr)
 *  verknuepft – mit einer schon vorhandenen Buchung verbunden (nr)
 *  abweichend – verbunden, aber die Buchung bewegt das Konto anders
 *               (z. B. nach einer Korrektur mit anderem Betrag)
 */
export function zustand(k, z) {
  const nr = z.lfdnr ? wirksameNr(k, z.lfdnr) : null;
  if (!nr) return { status: "offen", nr: null };
  const b = k.journal[nr - 1];
  if (!b || effekt(b, z.konto) !== z.betrag_cent) return { status: "abweichend", nr };
  return { status: z.weg === "verknuepft" ? "verknuepft" : "gebucht", nr };
}

/**
 * Nummern der Buchungen, die schon an einer Zeile DIESES Kontos hängen.
 * Je Konto, weil eine Umbuchung zwischen zwei importierten Bankkonten
 * auf beiden Auszügen steht – und zu beiden Zeilen gehört.
 */
export function verbundene(bh, konto, k = karten(bh)) {
  const s = new Set();
  for (const z of bh.bankimporte ?? []) {
    if (z.konto !== konto) continue;
    const n = z.lfdnr ? wirksameNr(k, z.lfdnr) : null;
    if (n) s.add(n);
  }
  return s;
}

// ---------- Vorschläge ----------

const tageZwischen = (a, b) => Math.round(Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);

/**
 * Vorschläge für eine offene Zeile:
 *  schonGebucht – Buchungen (von Hand) mit gleichem Betrag auf dem Konto,
 *                 höchstens 5 Tage auseinander, noch an keiner Zeile.
 *  vorlage      – "wie letztes Mal": zuletzt gebuchte Zeile mit derselben
 *                 IBAN (sonst demselben Namen) und gleicher Richtung.
 */
export function vorschlaege(bh, z, k = karten(bh), belegt = verbundene(bh, z.konto, k)) {
  const schonGebucht = [];
  for (const b of k.journal) {
    if (b.storno_von || k.storno[b.lfdnr] || belegt.has(b.lfdnr)) continue;
    if (effekt(b, z.konto) !== z.betrag_cent) continue;
    const tage = tageZwischen(b.zahlungsdatum, z.datum);
    if (tage <= 5) schonGebucht.push({ nr: b.lfdnr, tage, text: b.text, datum: b.zahlungsdatum });
  }
  schonGebucht.sort((a, b) => a.tage - b.tage || b.nr - a.nr);

  let vorlage = null;
  const gleich = (x) => (z.iban ? x.iban === z.iban : z.name && x.name.toLowerCase() === z.name.toLowerCase());
  const frueher = (bh.bankimporte ?? []).filter((x) => x.id !== z.id && x.konto === z.konto && gleich(x) && Math.sign(x.betrag_cent) === Math.sign(z.betrag_cent));
  frueher.sort((a, b) => (a.datum < b.datum ? 1 : -1));
  for (const x of frueher) {
    const st = zustand(k, x);
    if (st.status !== "gebucht" && st.status !== "verknuepft") continue;
    const b = k.journal[st.nr - 1];
    vorlage = { nr: b.lfdnr, datum: x.datum, richtung: b.richtung, kategorie: b.kategorie, ust_schluessel: b.ust_schluessel, sphaere: b.sphaere ?? "", pauschale: b.pauschale ?? "", person: b.person ?? "", gegen: b.richtung === "umbuchung" ? (b.konto === z.konto ? b.gegenkonto : b.konto) : null };
    break;
  }
  return { schonGebucht: schonGebucht.slice(0, 3), vorlage };
}

/** Buchungs-Entwurf aus einer Zeile (für das Formular). */
export function entwurfAus(z, vorlage = null) {
  const rein = z.betrag_cent > 0;
  const text = [z.name, z.zweck].filter(Boolean).join(" – ").slice(0, 200);
  const e = {
    richtung: rein ? "einnahme" : "ausgabe", betrag_cent: Math.abs(z.betrag_cent), zahlungsdatum: z.datum,
    belegdatum: null, text, kategorie: "", konto: z.konto, gegenkonto: "", herkunft: "bank",
  };
  if (vorlage?.richtung === "umbuchung" && vorlage.gegen) {
    e.richtung = "umbuchung";
    if (rein) { e.konto = vorlage.gegen; e.gegenkonto = z.konto; } else { e.gegenkonto = vorlage.gegen; }
  } else if (vorlage && vorlage.richtung === e.richtung) {
    e.kategorie = vorlage.kategorie ?? "";
    if (vorlage.ust_schluessel) e.ust_schluessel = vorlage.ust_schluessel;
    if (vorlage.sphaere) e.sphaere = vorlage.sphaere; // Bereich wie letztes Mal (P10a)
    // Pauschale an dieselbe Person wie letztes Mal (P10b) – z. B. monatliche Übungsleiter-Zahlung.
    if (vorlage.pauschale && vorlage.person) { e.pauschale = vorlage.pauschale; e.person = vorlage.person; }
  }
  return e;
}

// ---------- Buchen, verknüpfen, lösen ----------

function zeileHolen(d, id) {
  const z = d.bankimporte.find((x) => x.id === id);
  if (!z) throw new Error("Diese Kontobewegung gibt es nicht.");
  return z;
}

/** Erklärt, warum ein Entwurf nicht zur Zeile passt – oder "". */
export function passtNicht(bh, z, entwurf) {
  const e = effekt({ ...entwurf, betrag_cent: entwurf.betrag_cent }, z.konto);
  if (e === z.betrag_cent) return "";
  const k = kontoName(bh, z.konto);
  if (Math.abs(e) !== Math.abs(z.betrag_cent) && e !== 0) return `Der Betrag muss genau ${euro(Math.abs(z.betrag_cent))} sein – so steht es auf dem Kontoauszug.`;
  return z.betrag_cent > 0
    ? `Das Geld kam auf „${k}“ an. Bei einer Umbuchung muss „${k}“ unter „Nach“ stehen.`
    : `Das Geld ging von „${k}“ ab. Bei einer Umbuchung muss „${k}“ unter „Von“ stehen.`;
}

/**
 * Zeile buchen: neue Buchung (herkunft "bank") + Verbindung.
 * rueckzahlung: Einnahme mit Minus-Betrag (P9c-2, nur über zahlungen.js zeileAlsRueckzahlung).
 */
export async function zeileBuchen(bh, zeilenId, entwurf, jetzt, { rueckzahlung = false, appVersion } = {}) {
  const d = normalisieren(bh);
  const z = zeileHolen(d, zeilenId);
  if (zustand(karten(d), z).status !== "offen") throw new Error("Diese Kontobewegung ist schon gebucht.");
  const grund = passtNicht(d, z, entwurf);
  if (grund) throw new Error(grund);
  const x = await (rueckzahlung ? rueckzahlungBuchen : buchen)(d, { ...entwurf, herkunft: "bank" }, jetzt, appVersion);
  x.bankimporte = x.bankimporte.map((y) => (y.id === zeilenId ? { ...y, lfdnr: x.journal.length, weg: "gebucht" } : y));
  return x;
}

/** Zeile mit einer schon vorhandenen Buchung verbinden (statt doppelt zu buchen). */
export function verknuepfen(bh, zeilenId, nr, jetzt, appVersion) {
  const d = normalisieren(bh);
  const z = zeileHolen(d, zeilenId);
  const k = karten(d);
  if (zustand(k, z).status !== "offen") throw new Error("Diese Kontobewegung ist schon gebucht.");
  const b = k.journal[nr - 1];
  if (!b || b.storno_von || k.storno[nr]) throw new Error(`Buchung Nr. ${nr} gibt es nicht (mehr).`);
  if (verbundene(d, z.konto, k).has(nr)) throw new Error(`Buchung Nr. ${nr} gehört schon zu einer anderen Kontobewegung.`);
  if (effekt(b, z.konto) !== z.betrag_cent) throw new Error(`Buchung Nr. ${nr} passt nicht: Sie bewegt „${kontoName(d, z.konto)}“ um ${euro(effekt(b, z.konto), true)}, die Kontobewegung ist ${euro(z.betrag_cent, true)}.`);
  d.bankimporte = d.bankimporte.map((y) => (y.id === zeilenId ? { ...y, lfdnr: nr, weg: "verknuepft" } : y));
  d.protokoll.push({ wann: jetzt, was: "bank_verknuepft", feld: "bank", neu: `${datumDE(z.datum)} ${euro(z.betrag_cent, true)} → Nr. ${nr}`, app_version: appVersion });
  return d;
}

/** Verknüpfung lösen (nur bei "verknuepft" – Gebuchtes hebt man per Storno auf). */
export function loesen(bh, zeilenId, jetzt, appVersion) {
  const d = normalisieren(bh);
  const z = zeileHolen(d, zeilenId);
  if (z.weg !== "verknuepft") throw new Error("Eine aus dem Kontoauszug gebuchte Buchung hebst du unter „Buchungen“ mit „Stornieren“ auf.");
  d.bankimporte = d.bankimporte.map((y) => (y.id === zeilenId ? { ...y, lfdnr: null, weg: null } : y));
  d.protokoll.push({ wann: jetzt, was: "bank_geloest", feld: "bank", alt: `${datumDE(z.datum)} ${euro(z.betrag_cent, true)} → Nr. ${z.lfdnr}`, app_version: appVersion });
  return d;
}

// ---------- Anfangsbestand und Kontostand ----------

/** Anfangsbestand eines Kontos eintragen oder ändern (kommt ins Protokoll). */
export function anfangsbestandSetzen(bh, kontoId, { datum, cent }, jetzt, appVersion) {
  const d = normalisieren(bh);
  const k = d.konten.find((x) => x.id === kontoId);
  if (!k) throw new Error("Dieses Konto gibt es nicht.");
  if (!datumLesen(datum)) throw new Error("Bitte gib an, zu welchem Tag der Anfangsbestand gilt.");
  if (!Number.isSafeInteger(cent)) throw new Error("Bitte gib den Anfangsbestand als Betrag ein, z. B. 1.234,56.");
  const alt = k.anfangsbestand ? `${datumDE(k.anfangsbestand.datum)}: ${euro(k.anfangsbestand.cent)}` : undefined;
  k.anfangsbestand = { datum, cent };
  d.protokoll.push({ wann: jetzt, was: "anfangsbestand", feld: "konten", alt, neu: `${k.name} am ${datumDE(datum)}: ${euro(cent)}`, app_version: appVersion });
  return d;
}

/**
 * Kontostand am Ende des Tages `bis`, aus Papierkrams Sicht:
 *   Anfangsbestand
 *   + Kontozeilen (nach dem Datum der BANK) – zugeordnet zählt die
 *     Wirkung ihrer Buchung, offen der Betrag der Zeile
 *   + Buchungen ohne Kontozeile (nach "Bezahlt am"), z. B. von Hand
 *     gebucht und noch nicht verknüpft.
 * WARUM die Bank-Daten: Eine verknüpfte Buchung kann ein paar Tage
 * anders datiert sein als bei der Bank; sie soll trotzdem genau dort
 * zählen, wo die Bank sie hat. Offene Zeilen zählen mit, damit der Stand
 * schon während des Zuordnens verglichen werden kann.
 * Ohne Anfangsbestand: null.
 */
export function kontostand(bh, kontoId, bis) {
  const konto = (bh.konten ?? []).find((x) => x.id === kontoId);
  const ab = konto?.anfangsbestand;
  if (!ab) return null;
  const imZeitraum = (datum) => datum >= ab.datum && datum <= bis;
  const k = karten(bh);
  const verbunden = verbundene(bh, kontoId, k);
  let gebucht = 0, offen = 0, offenAnzahl = 0, ohneZeile = 0;
  for (const z of bh.bankimporte ?? []) {
    if (z.konto !== kontoId || !imZeitraum(z.datum)) continue;
    const st = zustand(k, z);
    if (st.status === "offen") { offen += z.betrag_cent; offenAnzahl++; }
    else gebucht += effekt(k.journal[st.nr - 1], kontoId); // bei "abweichend" sichtbar falsch
  }
  for (const b of k.journal) {
    if (verbunden.has(b.lfdnr) || !imZeitraum(b.zahlungsdatum)) continue;
    const e = effekt(b, kontoId);
    if (e) { gebucht += e; ohneZeile++; }
  }
  return { anfang: ab.cent, ab: ab.datum, bis, gebucht, offen, offenAnzahl, ohneZeile, stand: ab.cent + gebucht + offen };
}

/** Vergleich mit dem Stand laut Bank. {stimmt, unterschied, ...kontostand} oder null. */
export function abgleich(bh, kontoId, laut) {
  const s = laut?.datum ? kontostand(bh, kontoId, laut.datum) : null;
  if (!s) return null;
  return { ...s, laut: laut.cent, unterschied: laut.cent - s.stand, stimmt: laut.cent === s.stand };
}
