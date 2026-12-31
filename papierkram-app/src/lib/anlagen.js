// ============================================================
// Anlagenverzeichnis und AfA (Absetzung für Abnutzung).
//
// Was hier passiert: Geräte über 800 € (ohne Umsatzsteuer) darf man nicht
// auf einmal absetzen, sondern verteilt sie über die Jahre, die sie
// voraussichtlich halten („Nutzungsdauer“). Jedes solche Gerät ist ein
// „Anlagegut“ in bh.anlagen. Daraus rechnet Papierkram je Jahr die AfA
// (Anlage EÜR Zeilen 33/34), den Restwert bei Verkauf/Verschrottung/Entnahme
// (Zeile 39) und die Felder der Anlage AVEÜR (Anlageverzeichnis).
//
// Die Regeln (alle am Original gelesen, 28.11.2026):
// - Linear, gleich viel je Jahr (§ 7 Abs. 1 Satz 1 EStG). Im Kaufjahr nur
//   anteilig: je vollem Monat VOR dem Kaufmonat ein Zwölftel weniger
//   (§ 7 Abs. 1 Satz 4) – der Kaufmonat zählt also mit.
// - Im Jahr, in dem das Gerät ausscheidet (verkauft, kaputt, privat
//   genommen), nur der Teil bis dahin (R 7.4 Abs. 8 EStR, EStH 2025).
//   Papierkram rechnet monatsgenau einschließlich des Abgangsmonats. Der
//   Rest ist „Restbuchwert“ und wird in Zeile 39 abgezogen (Anleitung zu
//   Zeile 39). Am Gewinn ändert die Aufteilung nichts: AfA + Restbuchwert
//   ist immer der Buchwert vom Jahresanfang.
// - Computer, Zubehör und Software: Nutzungsdauer 1 Jahr erlaubt, und es
//   wird nicht beanstandet, im Kaufjahr alles abzusetzen (BMF-Schreiben vom
//   22.02.2022, Rz. 1 und 1.4) – trotzdem ins Verzeichnis (Rz. 1.2, Anleitung
//   zu Zeilen 32–39). Software ist ein immaterielles Wirtschaftsgut (Rz. 1)
//   und kommt darum in Zeile 33 statt 34.
// - Geringwertige Wirtschaftsgüter (bis 800 €) stehen NICHT in der Anlage
//   AVEÜR (Anleitung zu Zeile 37) – die bleiben normale Buchungen.
// - Rechnen in ganzen Cent über die SUMME (bisherige AfA bis Monat X), damit
//   über die ganze Nutzungsdauer genau der Kaufpreis herauskommt.
//
// Bewusst NICHT (nur Hinweis auf der Seite): degressive AfA (§ 7 Abs. 2 –
// linear ist immer erlaubt), Sammelposten (§ 6 Abs. 2a), Sonderabschreibung
// (§ 7g), Auto im Betriebsvermögen (eigene AVEÜR-Gruppe, private Nutzung),
// Gebäude/Arbeitszimmer, Zuschüsse, die den Kaufpreis mindern.
//
// Gespeichert in bh.anlagen; jede Änderung kommt ins Änderungsprotokoll.
// Getestet in tests/anlagen-test.mjs (mit Handrechnung).
// ============================================================

import { normalisieren } from "./buchhaltung.js";
import { stornoKarte, korrekturKarte } from "./journal.js";
import { euro, datumDE } from "./geld.js";

/** Gruppen der Anlage AVEÜR, die Papierkram kennt (Felder in werte.js → aveur). */
export const GRUPPEN = {
  buero: { titel: "Büroausstattung", hilfe: "Computer, Drucker, Büromöbel, Telefon …", beweglich: true },
  andere: { titel: "Andere Geräte", hilfe: "Kamera, Licht, Ton, Werkzeug, Instrumente, Fahrrad …", beweglich: true },
  immateriell: { titel: "Software und Rechte", hilfe: "Gekaufte Software, Lizenzen, erworbene Rechte", beweglich: false },
};

export const ABGANG_ARTEN = {
  verkauft: "verkauft",
  kaputt: "kaputt / verschrottet",
  privat: "privat übernommen (Entnahme)",
};

/**
 * Vorschläge für die Nutzungsdauer. Quellen:
 * - AV = AfA-Tabelle für die allgemein verwendbaren Anlagegüter, BMF-Schreiben
 *   vom 15.12.2000, BStBl I S. 1532 (HTML-Fassung auf bundesfinanzministerium.de,
 *   gelesen 28.11.2026) – mit Fundstelle.
 * - BMF 2022 = BMF-Schreiben vom 22.02.2022, BStBl I S. 187 (EStH 2024 Anhang 1 V).
 * Musikinstrumente, Bühnentechnik, Scheinwerfer stehen in keiner Tabelle –
 * dann schätzt man, wie lange das Gerät hält.
 */
export const VORSCHLAEGE = [
  { id: "computer", titel: "Computer, Notebook, Tablet, Monitor, Drucker, Scanner und anderes Computer-Zubehör", jahre: 1, sofort: true, gruppe: "buero", quelle: "BMF-Schreiben vom 22.02.2022" },
  { id: "software", titel: "Software (Programme, Lizenzen)", jahre: 1, sofort: true, gruppe: "immateriell", quelle: "BMF-Schreiben vom 22.02.2022" },
  { id: "audiovisuell", titel: "Foto-, Film-, Video- und Audiogeräte (Kameras, Lautsprecher, Verstärker …)", jahre: 7, gruppe: "andere", quelle: "AfA-Tabelle AV 6.14.4" },
  { id: "praesentation", titel: "Präsentationsgeräte, Datensichtgeräte", jahre: 8, gruppe: "andere", quelle: "AfA-Tabelle AV 6.14.6" },
  { id: "handy", titel: "Handy / Mobiltelefon", jahre: 5, gruppe: "buero", quelle: "AfA-Tabelle AV 6.13.2.2" },
  { id: "bueromoebel", titel: "Büromöbel", jahre: 13, gruppe: "buero", quelle: "AfA-Tabelle AV 6.15" },
  { id: "fahrrad", titel: "Fahrrad (auch Lastenrad), Motorrad, Roller", jahre: 7, gruppe: "andere", quelle: "AfA-Tabelle AV 4.2.2" },
  { id: "anhaenger", titel: "Anhänger", jahre: 11, gruppe: "andere", quelle: "AfA-Tabelle AV 4.2.6" },
  { id: "zelt", titel: "Arbeitszelt", jahre: 6, gruppe: "andere", quelle: "AfA-Tabelle AV 6.12" },
  { id: "bohrmaschine", titel: "Bohrmaschine (mobil)", jahre: 8, gruppe: "andere", quelle: "AfA-Tabelle AV 5.3.2" },
  { id: "klima", titel: "Klimagerät (mobil)", jahre: 11, gruppe: "andere", quelle: "AfA-Tabelle AV 6.5" },
  { id: "kunstwerk", titel: "Kunstwerk für die Ausstattung (nicht von anerkannten Künstler:innen)", jahre: 15, gruppe: "andere", quelle: "AfA-Tabelle AV 6.19.5" },
  { id: "teppich", titel: "Teppich (normal)", jahre: 8, gruppe: "andere", quelle: "AfA-Tabelle AV 6.19.4.1" },
];

const MAX_JAHRE = 50;
const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const jahrVon = (iso) => Number(iso.slice(0, 4));
const monatVon = (iso) => Number(iso.slice(5, 7));

/**
 * Bisherige AfA bis einschließlich Monat `monat` (1–12) des Jahres `jahr`.
 * Immer ganze Cent; am Ende genau der Kaufpreis.
 */
export function afaBis(a, jahr, monat) {
  const kj = jahrVon(a.anschaffung), km = monatVon(a.anschaffung);
  const vergangen = (jahr - kj) * 12 + (monat - km) + 1; // Kaufmonat zählt mit
  if (vergangen <= 0) return 0;
  if (a.sofort) return a.ak_cent;
  const gesamt = a.nutzungsdauer * 12;
  if (vergangen >= gesamt) return a.ak_cent;
  return Math.round((a.ak_cent * vergangen) / gesamt);
}

/**
 * Was ein Anlagegut in einem Jahr bewegt. null, wenn es in dem Jahr nicht
 * (mehr) im Betrieb ist.
 * - ahk: Kaufpreis, wenn schon vor dem Jahr da (Zeile „Summe AHK“ der AVEÜR)
 * - beginn / ende: Buchwert am Jahresanfang / -ende
 * - zugang: Kaufpreis im Kaufjahr
 * - afa: AfA dieses Jahres
 * - abgang: Restbuchwert beim Ausscheiden (Zeile 39 der Anlage EÜR)
 * - entnahme: Wert bei privater Übernahme (Zeile 19 und Entnahme Zeile 107)
 */
export function jahresWerte(a, jahr) {
  const j = Number(jahr);
  const kj = jahrVon(a.anschaffung);
  if (j < kj) return null;
  const aj = a.abgang ? jahrVon(a.abgang.datum) : null;
  if (aj !== null && aj < j) return null;
  const vorher = j > kj ? afaBis(a, j - 1, 12) : 0;
  const bisEnde = afaBis(a, j, aj === j ? monatVon(a.abgang.datum) : 12);
  const ahk = j > kj ? a.ak_cent : 0;
  const beginn = j > kj ? a.ak_cent - vorher : 0;
  const zugang = j === kj ? a.ak_cent : 0;
  const afa = bisEnde - vorher;
  const abgang = aj === j ? a.ak_cent - bisEnde : 0;
  return {
    ahk, beginn, zugang, afa, abgang,
    ende: beginn + zugang - afa - abgang,
    ausgeschieden: aj === j,
    entnahme: aj === j && a.abgang.art === "privat" ? a.abgang.wert_cent ?? 0 : 0,
  };
}

/**
 * Zu welcher Buchung gehört das Anlagegut heute? Wurde die Buchung korrigiert,
 * ist es die Korrektur (der Kette folgen); wurde sie nur aufgehoben (Storno),
 * gibt es keine mehr (null). Ohne Buchung (von Hand nachgetragen): 0.
 */
function aktuelleBuchung(a, journal, storniert, korrigiert) {
  if (!a.quelle_lfdnr) return 0;
  let nr = a.quelle_lfdnr;
  for (let i = 0; korrigiert[nr] && i < journal.length; i++) nr = korrigiert[nr];
  const b = journal.find((x) => x.lfdnr === nr);
  return b && !storniert[nr] && !b.storno_von ? nr : null;
}

/** Karte für euer.js: aktuelle Buchungsnummer -> Anlagegut (nur gültige). */
export function anlagenNachBuchung(bh) {
  const journal = bh.journal ?? [];
  const storniert = stornoKarte(journal), korrigiert = korrekturKarte(journal);
  const karte = new Map();
  for (const a of bh.anlagen ?? []) {
    const nr = aktuelleBuchung(a, journal, storniert, korrigiert);
    if (nr) karte.set(nr, a);
  }
  return karte;
}

/**
 * Alles fürs Jahr: je Gut die Werte, Summen für die Anlage EÜR und die
 * Felder der Anlage AVEÜR (`aveur` aus werte.js).
 * @returns {{
 *   gueter: {anlage, werte, buchung}[],  // buchung: aktuelle Nr. (nach Korrektur), 0 = ohne Buchung
 *   afa_beweglich, afa_immateriell, restbuchwerte, entnahmen: number,
 *   felder: {gruppe, titel, zeilen: {zeile, kz, titel, cent}[]}[],
 *   summe_afa_beweglich: {zeile, kz, titel, cent} | null,
 *   aufgehoben: anlage[],
 * }}
 */
export function anlagenJahr(bh, jahr, aveur) {
  const journal = bh.journal ?? [];
  const storniert = stornoKarte(journal), korrigiert = korrekturKarte(journal);
  const gueter = [], aufgehoben = [];
  let afaBeweglich = 0, afaImmateriell = 0, restbuchwerte = 0, entnahmen = 0;
  for (const a of bh.anlagen ?? []) {
    const buchung = aktuelleBuchung(a, journal, storniert, korrigiert);
    if (buchung === null) { aufgehoben.push(a); continue; }
    const w = jahresWerte(a, jahr);
    if (!w) continue;
    gueter.push({ anlage: a, werte: w, buchung });
    if (GRUPPEN[a.gruppe]?.beweglich) afaBeweglich += w.afa;
    else afaImmateriell += w.afa;
    restbuchwerte += w.abgang;
    entnahmen += w.entnahme;
  }
  gueter.sort((x, y) => x.anlage.anschaffung.localeCompare(y.anlage.anschaffung) || x.anlage.bezeichnung.localeCompare(y.anlage.bezeichnung));

  const FELD_TITEL = {
    ahk: "Summe Anschaffungskosten (Geräte, die schon vor dem Jahr da waren)",
    beginn: "Summe Buchwerte zu Beginn des Jahres",
    zugang: "Summe Zugänge (in diesem Jahr gekauft)",
    afa: "Summe AfA",
    abgang: "Summe Abgänge (Restwert ausgeschiedener Geräte)",
    ende: "Summe Buchwerte am Ende des Jahres",
  };
  const felder = [];
  for (const [g, def] of Object.entries(aveur?.gruppen ?? {})) {
    const inGruppe = gueter.filter((x) => x.anlage.gruppe === g);
    if (!inGruppe.length) continue;
    const summe = (k) => inGruppe.reduce((s, x) => s + x.werte[k], 0);
    felder.push({
      gruppe: g,
      titel: def.titel,
      zeilen: Object.entries(def.felder).map(([k, [zeile, kz]]) => ({ zeile, kz, titel: FELD_TITEL[k], cent: summe(k) })),
    });
  }
  const mitBeweglich = gueter.some((x) => GRUPPEN[x.anlage.gruppe]?.beweglich);
  const s = aveur?.summe_afa_beweglich;
  return {
    gueter,
    afa_beweglich: afaBeweglich,
    afa_immateriell: afaImmateriell,
    restbuchwerte,
    entnahmen,
    felder,
    summe_afa_beweglich: mitBeweglich && s ? { zeile: s[0], kz: s[1], titel: "Summe AfA aller beweglichen Wirtschaftsgüter (Übertrag in Zeile 34 der Anlage EÜR)", cent: afaBeweglich } : null,
    aufgehoben,
  };
}

/**
 * Jahre, in denen Anlagegüter etwas bewegen (AfA, Kauf, Abgang) – für die
 * EÜR-Jahre im Archiv. Nur von `von` bis `bis`: keine Jahre vor Papierkram
 * (die hat man anderswo abgegeben) und keine künftigen Jahre (sonst bekäme
 * das Archiv für jedes künftige AfA-Jahr eine EÜR). Ein voll abgeschriebenes
 * Gerät, das nur noch da ist, macht kein eigenes Jahr.
 */
export function anlagenJahre(bh, von, bis) {
  const journal = bh.journal ?? [];
  const storniert = stornoKarte(journal), korrigiert = korrekturKarte(journal);
  const jahre = new Set();
  for (const a of bh.anlagen ?? []) {
    if (aktuelleBuchung(a, journal, storniert, korrigiert) === null) continue;
    const kj = jahrVon(a.anschaffung);
    const ende = Math.min(bis, a.abgang ? jahrVon(a.abgang.datum) : kj + (a.sofort ? 0 : a.nutzungsdauer));
    for (let j = Math.max(kj, von); j <= ende; j++) {
      const w = jahresWerte(a, j);
      if (w && (w.afa || w.zugang || w.ausgeschieden)) jahre.add(j);
    }
  }
  return [...jahre].sort((x, y) => x - y);
}

/** Fehler je Feld ({} = alles gut). */
export function anlagePruefen(a) {
  const f = {};
  if (!String(a.bezeichnung ?? "").trim()) f.bezeichnung = "Bitte beschreiben, was es ist.";
  if (!ISO.test(a.anschaffung ?? "")) f.anschaffung = "Bitte ein Datum.";
  if (!Number.isInteger(a.ak_cent) || a.ak_cent <= 0) f.ak_cent = "Bitte den Kaufpreis.";
  if (!Number.isInteger(a.nutzungsdauer) || a.nutzungsdauer < 1 || a.nutzungsdauer > MAX_JAHRE)
    f.nutzungsdauer = `Bitte eine ganze Zahl von 1 bis ${MAX_JAHRE}.`;
  if (a.sofort && a.nutzungsdauer !== 1) f.nutzungsdauer = "„Im Kaufjahr ganz absetzen“ geht nur mit 1 Jahr.";
  if (!GRUPPEN[a.gruppe]) f.gruppe = "Bitte eine Gruppe wählen.";
  if (a.abgang) {
    if (!ISO.test(a.abgang.datum ?? "")) f.abgang_datum = "Bitte ein Datum.";
    else if (!f.anschaffung && a.abgang.datum < a.anschaffung) f.abgang_datum = "Das ist vor dem Kauf.";
    if (!ABGANG_ARTEN[a.abgang.art]) f.abgang_art = "Bitte wählen, was passiert ist.";
    if (a.abgang.art === "privat" && (!Number.isInteger(a.abgang.wert_cent) || a.abgang.wert_cent < 0))
      f.abgang_wert = "Bitte angeben, was das Gerät noch wert war (0 ist erlaubt).";
  }
  return f;
}

/** Kurzbeschreibung fürs Änderungsprotokoll. */
export function anlageKurz(a) {
  if (!a) return "";
  let t = `${a.bezeichnung}, gekauft ${datumDE(a.anschaffung)}, ${euro(a.ak_cent)}, ${a.nutzungsdauer} ${a.nutzungsdauer === 1 ? "Jahr" : "Jahre"}`;
  if (a.sofort) t += " (im Kaufjahr ganz)";
  t += `, ${GRUPPEN[a.gruppe]?.titel ?? a.gruppe}`;
  if (a.quelle_lfdnr) t += `, aus Buchung Nr. ${a.quelle_lfdnr}`;
  if (a.abgang) t += `; ${ABGANG_ARTEN[a.abgang.art] ?? a.abgang.art} am ${datumDE(a.abgang.datum)}${a.abgang.art === "privat" ? ` (Wert ${euro(a.abgang.wert_cent ?? 0)})` : ""}`;
  return t;
}

/** Protokoll-Einträge der Anlagen (Einstellungen, Archiv). */
export const ANLAGE_WAS = {
  anlage_angelegt: "Anlagegut angelegt",
  anlage_geaendert: "Anlagegut geändert",
  anlage_geloescht: "Anlagegut gelöscht",
};

/** Nur die gespeicherten Felder, sauber. */
function sauber(a) {
  const r = {
    id: a.id,
    bezeichnung: String(a.bezeichnung).trim(),
    gruppe: a.gruppe,
    anschaffung: a.anschaffung,
    ak_cent: a.ak_cent,
    nutzungsdauer: a.nutzungsdauer,
    sofort: Boolean(a.sofort),
    quelle_lfdnr: a.quelle_lfdnr ?? null,
    abgang: null,
    angelegt_am: a.angelegt_am,
  };
  if (a.abgang) {
    r.abgang = { datum: a.abgang.datum, art: a.abgang.art };
    if (a.abgang.art === "privat") r.abgang.wert_cent = a.abgang.wert_cent;
  }
  return r;
}

function fehlerWerfen(f) {
  const e = new Error("Bitte die markierten Angaben prüfen.");
  e.fehler = f;
  throw e;
}

/** Neues Anlagegut. `daten` ohne id. @returns {{bh, anlage}} */
export function anlageAnlegen(bh, daten, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const f = anlagePruefen(daten);
  if (daten.quelle_lfdnr && neu.anlagen.some((x) => x.quelle_lfdnr === daten.quelle_lfdnr))
    f.allgemein = `Zur Buchung Nr. ${daten.quelle_lfdnr} gibt es schon ein Anlagegut.`;
  if (Object.keys(f).length) fehlerWerfen(f);
  const nr = neu.anlagen.reduce((m, x) => Math.max(m, Number(String(x.id).replace(/\D/g, "")) || 0), 0) + 1;
  const anlage = sauber({ ...daten, id: `anl-${nr}`, angelegt_am: jetzt });
  neu.anlagen = [...neu.anlagen, anlage];
  neu.protokoll.push({ wann: jetzt, was: "anlage_angelegt", feld: "anlagen", alt: null, neu: anlageKurz(anlage), app_version: appVersion });
  return { bh: neu, anlage };
}

/** Anlagegut ändern (auch: Abgang eintragen oder zurücknehmen). @returns {{bh, geaendert: boolean}} */
export function anlageAendern(bh, id, daten, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const i = neu.anlagen.findIndex((x) => x.id === id);
  if (i < 0) throw new Error("Dieses Anlagegut gibt es nicht mehr.");
  const alt = neu.anlagen[i];
  const zusammen = { ...alt, ...daten, id: alt.id, angelegt_am: alt.angelegt_am, quelle_lfdnr: alt.quelle_lfdnr };
  const f = anlagePruefen(zusammen);
  if (Object.keys(f).length) fehlerWerfen(f);
  const a = sauber(zusammen);
  if (JSON.stringify(a) === JSON.stringify(sauber(alt))) return { bh: neu, geaendert: false };
  neu.anlagen = neu.anlagen.map((x, k) => (k === i ? a : x));
  neu.protokoll.push({ wann: jetzt, was: "anlage_geaendert", feld: "anlagen", alt: anlageKurz(alt), neu: anlageKurz(a), app_version: appVersion });
  return { bh: neu, geaendert: true };
}

/** Anlagegut löschen (z. B. aus Versehen angelegt). */
export function anlageLoeschen(bh, id, jetzt, appVersion) {
  const neu = normalisieren(bh);
  const alt = neu.anlagen.find((x) => x.id === id);
  if (!alt) throw new Error("Dieses Anlagegut gibt es nicht mehr.");
  neu.anlagen = neu.anlagen.filter((x) => x.id !== id);
  neu.protokoll.push({ wann: jetzt, was: "anlage_geloescht", feld: "anlagen", alt: anlageKurz(alt), neu: null, app_version: appVersion });
  return { bh: neu };
}
