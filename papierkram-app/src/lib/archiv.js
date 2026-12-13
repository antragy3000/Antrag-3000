// ============================================================
// Archivpaket: die ganze Buchhaltung als LESBARER Ordner (Spezifikation §5)
// ============================================================
//
// WARUM es das Archiv gibt: Papierkram ist mit deinem Passwort verschlüsselt.
// Vergisst du es, kann niemand die Daten retten. Das Archiv ist die einzige
// bewusste Klartext-Kopie: ohne Passwort und ohne Papierkram lesbar –
// mit Excel, einem Texteditor und jedem PDF-Programm.
//
// Ein Ordner statt ZIP: Jede:r kann ihn ohne Zusatzprogramm öffnen.
//
//   Papierkram-Archiv_<Name>_Stand-<Datum>_<Uhrzeit>/
//     LIESMICH.txt          was das ist, wie man es prüft, Aufbewahrung
//     Uebersicht.pdf        Zusammenfassung zum Lesen und Ausdrucken (P4c)
//     Buchungen.pdf         alle Buchungen + Belegliste als Tabelle (P4c)
//     EUER_<Jahr>.pdf       Einnahmen-Überschuss-Rechnung je Jahr (P8d)
//     daten/*.csv           Tabellen (Excel, Prüfsoftware des Finanzamts)
//     daten/index.xml       Beschreibung der Tabellen im Format, das die
//                           Prüfsoftware der Finanzverwaltung liest
//                           („Beschreibungsstandard für die Datenträger-
//                           überlassung“, gdpdu-01-08-2002.dtd)
//     daten/papierkram.json alles maschinenlesbar, zum Wiedereinlesen (P4b)
//     belege/B0001_…        die Original-Belege, Byte für Byte
//     pruefsummen.sha256    SHA-256 jeder Datei
//
// Diese Datei enthält nur reine Funktionen (mit node testbar). Das
// Schreiben auf die Festplatte macht der Rust-Teil (archiv.rs).
// ============================================================

import { RICHTUNGEN, UST_SCHLUESSEL, kettePruefen } from "./journal.js";
import { KATEGORIEN, kategorieTitel } from "./kategorien.js";
import { SPHAEREN, mitSphaeren } from "./sphaeren.js";
import { PAUSCHALEN, PERSON_WAS, mitPauschalen, personName, pauschalenJahr, pauschalenJahre } from "./personen.js";
import { kontoName, RECHTSFORMEN, UST_ARTEN, FELDNAMEN, KONTO_ARTEN } from "./buchhaltung.js";
import { protokollFeldName } from "./jahresangaben.js";
import { ANLAGE_WAS } from "./anlagen.js";
import { RECHNUNG_WAS, STEUERARTEN, leistungText } from "./rechnungen.js";
import { REST_GRUENDE } from "./zahlungen.js";
import { sha256Hex, zuordnungsKarte, ARTEN, belegNummern } from "./belege.js";
import { uebersichtDok, buchungslisteDok, euerDok, euerJahre } from "./berichte.js";

export const ARCHIV_FORMAT = "papierkram-archiv";
export const ARCHIV_VERSION = 1;
/** Nach so vielen Tagen erinnert die App ans nächste Archiv (Spezifikation §5). */
export const ERINNERUNG_TAGE = 30;

const enc = new TextEncoder();
const BOM = "﻿";
const NL = "\r\n"; // Windows-Zeilenende: Editor und Excel zeigen es überall richtig

// ---------- Namen ----------

const UMLAUTE = { ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" };

/**
 * Macht aus einem Namen einen sicheren Datei-Namen: nur A–Z, 0–9, Punkt,
 * Minus und Unterstrich. WARUM so streng: Das Archiv soll auf jedem
 * Datenträger (auch alten USB-Sticks) und jedem Betriebssystem lesbar sein.
 */
export function asciiName(s, max = 60) {
  const t = String(s ?? "")
    .replace(/[äöüÄÖÜß]/g, (z) => UMLAUTE[z])
    .normalize("NFKD").replace(/[̀-ͯ]/g, "") // é -> e
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "");
  return t.slice(0, max).replace(/[-._]+$/g, "");
}

const zwei = (n) => String(n).padStart(2, "0");
/** Ortszeit als {datum: "2026-11-23", zeit: "1015"}. */
function ortszeit(iso) {
  const d = new Date(iso);
  return { datum: `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`, zeit: `${zwei(d.getHours())}${zwei(d.getMinutes())}` };
}

/** Ordnername des Archivs, z. B. Papierkram-Archiv_Freie-Buehne_Stand-2026-11-23_1015 */
export function archivName(bh, jetzt) {
  const { datum, zeit } = ortszeit(jetzt);
  return `Papierkram-Archiv_${asciiName(bh.name, 40) || "Buchhaltung"}_Stand-${datum}_${zeit}`;
}

// Belegnummern B0001 … stehen in belege.js (auch die Berichte brauchen sie).
export { belegNummern };

/** Dateiname eines Belegs im Archiv: belege/B0001_rechnung-holz.pdf */
export function belegPfad(nummer, beleg) {
  const roh = String(beleg.name ?? "");
  const punkt = roh.lastIndexOf(".");
  const endung = punkt > 0 ? asciiName(roh.slice(punkt + 1), 8).toLowerCase() : "";
  const stamm = asciiName(punkt > 0 ? roh.slice(0, punkt) : roh, 50) || "beleg";
  return `belege/${nummer}_${stamm}${endung ? "." + endung : ""}`;
}

// ---------- CSV ----------

/** Datum 2026-11-23 -> 23.11.2026 (leer bleibt leer). */
function datumZelle(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}
/** Cent -> 12,50 bzw. -12,50 (ohne Tausenderpunkt; so steht es auch in index.xml). */
function betragZelle(cent) {
  if (cent === null || cent === undefined || cent === "") return "";
  const n = Number(cent);
  const s = Math.abs(n);
  return `${n < 0 ? "-" : ""}${Math.floor(s / 100)},${zwei(s % 100)}`;
}
/**
 * Textzelle in Anführungszeichen. Zeilenumbrüche werden zu Leerzeichen
 * (jede Zeile = ein Datensatz). SCHUTZ: Beginnt ein Text mit = + - @, würde
 * Excel ihn als Formel ausführen – Absendernamen aus fremden E-Rechnungen
 * könnten so Schaden anrichten. Dann steht ein ' davor.
 */
function textZelle(wert) {
  let s = String(wert ?? "").replace(/[\r\n\t]+/g, " ");
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
function zelle(wert, art) {
  if (art === "betrag") return betragZelle(wert);
  if (art === "datum") return datumZelle(wert);
  if (art === "nummer") return wert === null || wert === undefined || wert === "" ? "" : String(Math.trunc(Number(wert)));
  return textZelle(wert);
}

/** Eine Tabelle als CSV-Text: Semikolon, Kopfzeile, UTF-8 mit BOM (damit Excel Umlaute richtig zeigt). */
export function csvText(tabelle) {
  const kopf = tabelle.spalten.map((s) => textZelle(s.name)).join(";");
  const zeilen = tabelle.zeilen.map((z) => tabelle.spalten.map((s, i) => zelle(z[i], s.art)).join(";"));
  return BOM + [kopf, ...zeilen].join(NL) + NL;
}

// ---------- Tabellen ----------

const S = (name, art = "text", beschreibung = "") => ({ name, art, beschreibung });

/** Alle Tabellen des Archivs (Definition + Zeilen). Beschreibung und CSV entstehen aus derselben Quelle. */
export function tabellen(bh) {
  const journal = bh.journal ?? [];
  const nummern = belegNummern(bh);
  const karte = zuordnungsKarte(bh);
  const buchungenZuBeleg = {};
  for (const [lfdnr, ids] of Object.entries(karte)) for (const id of ids) (buchungenZuBeleg[id] ??= []).push(Number(lfdnr));

  return [
    {
      datei: "buchungen.csv", name: "Buchungen",
      beschreibung: "Alle Buchungen in der Reihenfolge der Erfassung (Journal). Nichts wird gelöscht: Korrekturen stehen als Storno (Betrag mit umgekehrtem Vorzeichen) plus neue Buchung da.",
      schluessel: 1,
      spalten: [
        S("Nr", "nummer", "Laufende Nummer, lückenlos"),
        S("Erfasst_am", "text", "Zeitpunkt der Erfassung (UTC)"),
        S("Zahlungsdatum", "datum", "Tag der Zahlung; zählt für die Steuer"),
        S("Belegdatum", "datum", "Datum auf der Rechnung"),
        S("Art", "text", "Einnahme, Ausgabe oder Umbuchung"),
        S("Betrag", "betrag", "Bruttobetrag in Euro; bei Storno negativ"),
        S("Umsatzsteuer", "text"),
        S("Kategorie_ID", "text"),
        S("Kategorie", "text"),
        S("Bereich", "text", "Nur bei gemeinnützigen Vereinen: ideeller Bereich, Vermögensverwaltung, Zweckbetrieb oder wirtschaftlicher Geschäftsbetrieb"),
        S("Pauschale", "text", "Nur bei gemeinnützigen Vereinen: Übungsleiter- oder Ehrenamtspauschale (§ 3 Nr. 26/26a EStG)"),
        S("Person", "text", "Wer die Pauschale bekommen hat, siehe personen.csv"),
        S("Konto", "text"),
        S("Gegenkonto", "text", "Nur bei Umbuchungen: wohin das Geld ging"),
        S("Text", "text"),
        S("Storno_von", "nummer", "Diese Buchung hebt Buchung Nr. … auf"),
        S("Korrektur_von", "nummer", "Diese Buchung ersetzt Buchung Nr. …"),
        S("Herkunft", "text"),
        S("Belege", "text", "Belegnummern, siehe belege.csv"),
        S("Pruefsumme", "text", "SHA-256 dieser Buchung"),
        S("Pruefsumme_vorher", "text", "SHA-256 der Buchung davor (Kette)"),
      ],
      zeilen: journal.map((b) => [
        b.lfdnr, b.erfasst_am, b.zahlungsdatum, b.belegdatum, RICHTUNGEN[b.richtung] ?? b.richtung, b.betrag_cent,
        b.ust_schluessel ? UST_SCHLUESSEL[b.ust_schluessel] ?? b.ust_schluessel : "",
        b.kategorie ?? "", b.kategorie ? kategorieTitel(b.kategorie) : "",
        b.sphaere ? SPHAEREN[b.sphaere]?.titel ?? b.sphaere : "",
        b.pauschale ? PAUSCHALEN[b.pauschale]?.titel ?? b.pauschale : "", b.person ? personName(bh, b.person) : "",
        kontoName(bh, b.konto), b.gegenkonto ? kontoName(bh, b.gegenkonto) : "",
        b.text, b.storno_von, b.korrektur_von, b.herkunft,
        [...(karte[b.lfdnr] ?? [])].map((id) => nummern[id]).sort().join(" "),
        b.hash, b.vorg_hash,
      ]),
    },
    {
      datei: "belege.csv", name: "Belege",
      beschreibung: "Alle aufbewahrten Belege. Die Dateien liegen im Ordner belege/. SHA256 ist die Prüfsumme der Datei beim Ablegen.",
      schluessel: 1,
      spalten: [
        S("Belegnummer"), S("Datei", "text", "Pfad im Archiv"), S("Originalname"), S("Art"),
        S("Groesse_Bytes", "nummer"), S("SHA256"), S("Erfasst_am", "text", "Zeitpunkt des Ablegens (UTC)"),
        S("Buchungen", "text", "Nummern der Buchungen, zu denen der Beleg gehört"), S("Beleg_ID", "text", "Interne Kennung"),
      ],
      zeilen: (bh.belege ?? []).map((b) => [
        nummern[b.id], belegPfad(nummern[b.id], b), b.name, b.erechnung ? "E-Rechnung" : ARTEN[b.art] ?? b.art,
        b.groesse, b.sha256, b.erfasst_am, (buchungenZuBeleg[b.id] ?? []).sort((x, y) => x - y).join(" "), b.id,
      ]),
    },
    {
      datei: "zuordnungen.csv", name: "Zuordnungen",
      beschreibung: "Protokoll: wann welcher Beleg einer Buchung zugeordnet oder wieder gelöst wurde.",
      spalten: [S("Wann"), S("Was"), S("Belegnummer"), S("Buchung_Nr", "nummer"), S("App_Version")],
      zeilen: (bh.zuordnungen ?? []).map((z) => [z.wann, z.was === "geloest" ? "gelöst" : "zugeordnet", nummern[z.beleg] ?? z.beleg, z.lfdnr, z.app_version]),
    },
    {
      datei: "ust_meldungen.csv", name: "Umsatzsteuer_Meldungen",
      beschreibung: "Abgeschlossene Umsatzsteuer-Voranmeldungen: welche Zahlen gemeldet wurden. Berichtigung 0 = erste Meldung.",
      spalten: [S("Zeitraum"), S("Von", "text"), S("Bis", "text"), S("Abgeschlossen_am", "text", "Zeitpunkt (UTC)"), S("Berichtigung", "nummer"),
        S("Ergebnis", "betrag", "Feld 83: positiv = ans Finanzamt, negativ = Erstattung"), S("Felder", "text", "Feldnummer=Betrag in Euro"),
        S("Bis_Buchung_Nr", "nummer", "höchste Buchungsnummer beim Abschließen"), S("App_Version")],
      zeilen: (bh.ust_meldungen ?? []).map((m) => [m.zeitraum, m.von, m.bis, m.abgeschlossen_am, m.berichtigung, m.zahllast_cent,
        Object.entries(m.werte).map(([kz, c]) => `${kz}=${(c / 100).toFixed(2)}`).join(" "), m.bis_lfdnr, m.app_version]),
    },
    {
      datei: "rechnungen.csv", name: "Rechnungen",
      beschreibung: "Mit Papierkram geschriebene Rechnungen (nur fertige, mit Nummer). Eine Rechnung wird nie geändert: berichtigt wird sie mit einer Storno-Rechnung (Beträge negativ, Storno_zu) und, bei einer Korrektur, einer neuen Rechnung (Ersetzt). Das PDF liegt als Beleg im Ordner belege/.",
      schluessel: 1,
      spalten: [
        S("Rechnungsnummer"), S("Datum", "datum", "Rechnungsdatum"), S("Art", "text", "Rechnung oder Storno-Rechnung"),
        S("Leistung", "text", "Tag, Zeitraum oder Monat der Leistung"), S("Empfaenger"), S("Umsatzsteuer"),
        S("Netto", "betrag"), S("Steuer", "betrag"), S("Brutto", "betrag", "bei Storno-Rechnungen negativ"),
        S("Storno_zu", "text", "Diese Storno-Rechnung hebt Rechnung … auf"), S("Ersetzt", "text", "Diese Rechnung ersetzt die stornierte Rechnung …"),
        S("Belegnummer", "text", "das PDF, siehe belege.csv"), S("Fertig_am", "text", "Zeitpunkt des Fertigstellens (UTC)"),
      ],
      zeilen: (bh.rechnungen ?? []).filter((r) => r.nummer).sort((a, b) => a.nummer.localeCompare(b.nummer)).map((r) => [
        r.nummer, r.datum, r.storno_zu ? "Storno-Rechnung" : "Rechnung", leistungText(r.leistung), r.empfaenger?.name ?? "",
        STEUERARTEN[r.ust_schluessel]?.titel ?? r.ust_schluessel ?? "", r.summen?.netto, r.summen?.steuer, r.summen?.brutto,
        r.storno_zu ?? "", r.ersetzt ?? "", nummern[r.beleg_id] ?? "", r.fertig_am,
      ]),
    },
    {
      datei: "rechnungen_erledigt.csv", name: "Rechnungen_Rest_erledigt",
      beschreibung: "Protokoll: wann bei einer Rechnung der offene Rest als erledigt markiert (Skonto, Gebühr, Zahlungsausfall …) oder wieder geöffnet wurde.",
      spalten: [S("Wann", "text", "Zeitpunkt des Eintrags (UTC)"), S("Datum", "datum", "ab wann es gilt"), S("Rechnungsnummer"), S("Was"),
        S("Grund"), S("Betrag", "betrag", "offener Rest beim Markieren"), S("Notiz"), S("App_Version")],
      zeilen: (bh.rechnung_abschluesse ?? []).map((a) => [a.wann, a.datum ?? String(a.wann ?? "").slice(0, 10), a.nummer,
        a.was === "wieder_offen" ? "wieder offen" : "Rest erledigt", REST_GRUENDE[a.grund] ?? a.grund ?? "", a.cent, a.notiz ?? "", a.app_version]),
    },
    ...personenTabellen(bh, nummern),
    {
      datei: "kategorien.csv", name: "Kategorien",
      beschreibung: "Die Kategorien, nach denen gebucht wird.",
      schluessel: 1,
      spalten: [S("ID"), S("Titel"), S("Art")],
      zeilen: KATEGORIEN.map((k) => [k.id, k.titel, RICHTUNGEN[k.richtung] ?? k.richtung]),
    },
    {
      datei: "konten.csv", name: "Konten",
      beschreibung: "Wo das Geld liegt: Bankkonto, Barkasse, Privat.",
      schluessel: 1,
      spalten: [S("ID"), S("Name"), S("Art")],
      zeilen: (bh.konten ?? []).map((k) => [k.id, k.name, KONTO_ARTEN[k.art] ?? k.art]),
    },
    {
      datei: "stammdaten.csv", name: "Stammdaten",
      beschreibung: "Angaben zur Buchhaltung (Stand beim Erstellen des Archivs).",
      spalten: [S("Feld"), S("Wert")],
      zeilen: [
        ["Name der Buchhaltung", bh.name],
        ["Rechtsform", RECHTSFORMEN[bh.rechtsform]?.titel ?? bh.rechtsform],
        ["Umsatzsteuer", UST_ARTEN[bh.ust?.art]?.titel ?? bh.ust?.art],
        ...Object.entries(bh.stammdaten ?? {}).map(([k, v]) => [FELDNAMEN[`stammdaten.${k}`] ?? k, v]),
        ["Angelegt am", bh.angelegt_am],
      ],
    },
    {
      datei: "protokoll.csv", name: "Protokoll",
      beschreibung: "Änderungen an Stammdaten, Konten und Einstellungen, mit Programmversion.",
      spalten: [S("Wann"), S("Was"), S("Feld"), S("Alt"), S("Neu"), S("App_Version")],
      zeilen: (bh.protokoll ?? []).map((p) => [p.wann, WAS[p.was] ?? PERSON_WAS[p.was] ?? ANLAGE_WAS[p.was] ?? RECHNUNG_WAS[p.was] ?? p.was, p.feld === "konten" ? "Konten" : p.feld === "anlagen" ? "Anlagenverzeichnis" : p.feld === "rechnungen" ? "Rechnungen" : FELDNAMEN[p.feld] ?? protokollFeldName(p) ?? p.feld ?? "", wert(p.alt), wert(p.neu), p.app_version]),
    },
  ];
}
/**
 * Personen und Pauschalen (P10b) – nur, wenn es sie gibt (gemeinnütziger
 * Verein oder schon Personen angelegt). Eine Zeile je Person, Jahr und
 * Pauschale, mit dem eingetragenen Stand der Erklärung.
 */
function personenTabellen(bh, nummern) {
  if (!mitPauschalen(bh) && !(bh.personen ?? []).length) return [];
  const zeilen = [];
  for (const jahr of [...pauschalenJahre(bh)].reverse())
    for (const z of pauschalenJahr(bh, jahr))
      zeilen.push([jahr, z.person, z.name, PAUSCHALEN[z.art]?.titel ?? z.art, z.summe_cent, z.grenze_cent ?? "",
        z.erklaerung ? "ja" : "nein", z.erklaerung?.rahmen_cent ?? "", z.erklaerung?.beleg ? nummern[z.erklaerung.beleg] ?? "" : ""]);
  return [
    {
      datei: "personen.csv", name: "Personen",
      beschreibung: "Personen, die eine Übungsleiter- oder Ehrenamtspauschale bekommen. Die ID steht in den Buchungen.",
      schluessel: 1,
      spalten: [S("ID"), S("Name"), S("Angelegt_am", "text", "Zeitpunkt (UTC)")],
      zeilen: (bh.personen ?? []).map((p) => [p.id, p.name, p.angelegt_am]),
    },
    {
      datei: "pauschalen.csv", name: "Pauschalen",
      beschreibung: "Übungsleiter- und Ehrenamtspauschalen je Person und Jahr (nach Tag der Zahlung), mit der Erklärung der Person, dass sie die Pauschale nicht schon woanders nutzt.",
      spalten: [S("Jahr", "nummer"), S("Person_ID"), S("Person"), S("Pauschale"), S("Gezahlt", "betrag", "Summe im Jahr, Stornos abgezogen"),
        S("Hoechstbetrag", "betrag", "steuerfrei je Person und Jahr (§ 3 Nr. 26/26a EStG)"), S("Erklaerung", "text", "ja = Erklärung eingetragen"),
        S("Betrag_laut_Erklaerung", "betrag", "so viel darf der Verein laut Erklärung nutzen"), S("Beleg", "text", "Belegnummer der Erklärung, siehe belege.csv")],
      zeilen,
    },
  ];
}

const WAS = { angelegt: "angelegt", geaendert: "geändert", konto_angelegt: "Konto angelegt", konto_umbenannt: "Konto umbenannt", aus_archiv: "aus Archiv eingelesen", bankimport: "Kontoauszug importiert", bank_verknuepft: "Kontobewegung verknüpft", bank_geloest: "Verknüpfung gelöst", anfangsbestand: "Anfangsbestand", uebergabe: "Übergabe aus Antrag 3000 übernommen", uebergabe_verknuepft: "Übergebenen Beleg verknüpft", uebergabe_hinweis: "Hinweis aus Antrag 3000 gesehen", kopplung_angeboten: "Kopplung mit Antrag 3000 angeboten", kopplung_bestaetigt: "Mit Antrag 3000 gekoppelt", kopplung_geloest: "Kopplung mit Antrag 3000 gelöst" };
const wert = (v) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

// ---------- index.xml ----------

const xml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function spalteXml(s, primaer) {
  const tag = primaer ? "VariablePrimaryKey" : "VariableColumn";
  const typ = s.art === "betrag" ? "<Numeric><Accuracy>2</Accuracy></Numeric>"
    : s.art === "nummer" ? "<Numeric/>"
    : s.art === "datum" ? "<Date><Format>DD.MM.YYYY</Format></Date>"
    : "<AlphaNumeric/>";
  return `        <${tag}><Name>${xml(s.name)}</Name>${s.beschreibung ? `<Description>${xml(s.beschreibung)}</Description>` : ""}${typ}</${tag}>`;
}

/**
 * Beschreibung der CSV-Dateien nach dem „Beschreibungsstandard für die
 * Datenträgerüberlassung“ (Element-Reihenfolge laut gdpdu-01-08-2002.dtd).
 * Range From 2: Die erste Zeile jeder Datei ist die Kopfzeile.
 */
export function indexXml(bh, tabs, jetzt) {
  const { datum } = ortszeit(jetzt);
  const ort = [bh.stammdaten?.plz, bh.stammdaten?.ort].filter(Boolean).join(" ");
  const t = tabs.map((tab) => [
    "    <Table>",
    `      <URL>${xml(tab.datei)}</URL>`,
    `      <Name>${xml(tab.name)}</Name>`,
    `      <Description>${xml(tab.beschreibung)}</Description>`,
    "      <UTF8/>",
    "      <DecimalSymbol>,</DecimalSymbol>",
    "      <DigitGroupingSymbol>.</DigitGroupingSymbol>",
    "      <Range><From>2</From></Range>",
    "      <VariableLength>",
    "        <ColumnDelimiter>;</ColumnDelimiter>",
    "        <RecordDelimiter>&#13;&#10;</RecordDelimiter>",
    '        <TextEncapsulator>"</TextEncapsulator>',
    ...tab.spalten.map((s, i) => spalteXml(s, i < (tab.schluessel ?? 0))),
    "      </VariableLength>",
    "    </Table>",
  ].join(NL));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE DataSet SYSTEM "gdpdu-01-08-2002.dtd">',
    "<DataSet>",
    "  <Version>1.0</Version>",
    "  <DataSupplier>",
    `    <Name>${xml(bh.stammdaten?.name || bh.name)}</Name>`,
    `    <Location>${xml(ort || "-")}</Location>`,
    `    <Comment>${xml(`Archiv aus Papierkram 3000, Stand ${datumZelle(datum)}`)}</Comment>`,
    "  </DataSupplier>",
    "  <Media>",
    `    <Name>${xml(`Papierkram-Archiv ${datum}`)}</Name>`,
    ...t,
    "  </Media>",
    "</DataSet>",
    "",
  ].join(NL);
}

/**
 * Die Struktur-Regeln des Beschreibungsstandards (nur die Element-
 * Deklarationen). Prüfprogramme erwarten sie neben index.xml.
 */
export const GDPDU_DTD = [
  "<!ELEMENT DataSet (Version, DataSupplier?, Command*, Media+, Command*)>",
  "<!ELEMENT Version (#PCDATA)>",
  "<!ELEMENT DataSupplier (Name, Location, Comment)>",
  "<!ELEMENT Location (#PCDATA)>",
  "<!ELEMENT Comment (#PCDATA)>",
  "<!ELEMENT Command (#PCDATA)>",
  "<!ELEMENT Media (Name, Command*, Table+, Command*)>",
  "<!ELEMENT Table (URL, Name?, Description?, Validity?, (ANSI | Macintosh | OEM | UTF16 | UTF7 | UTF8)?, (DecimalSymbol, DigitGroupingSymbol)?, SkipNumBytes?, Range?, Epoch?, (VariableLength | FixedLength))>",
  "<!ELEMENT URL (#PCDATA)>",
  "<!ELEMENT Name (#PCDATA)>",
  "<!ELEMENT Description (#PCDATA)>",
  "<!ELEMENT Validity (Range, Format?)>",
  "<!ELEMENT Range (From, (To | Length)?)>",
  "<!ELEMENT FixedRange (From, (To | Length))>",
  "<!ELEMENT From (#PCDATA)>",
  "<!ELEMENT To (#PCDATA)>",
  "<!ELEMENT Length (#PCDATA)>",
  "<!ELEMENT Format (#PCDATA)>",
  "<!ELEMENT ANSI EMPTY>",
  "<!ELEMENT Macintosh EMPTY>",
  "<!ELEMENT OEM EMPTY>",
  "<!ELEMENT UTF16 EMPTY>",
  "<!ELEMENT UTF7 EMPTY>",
  "<!ELEMENT UTF8 EMPTY>",
  "<!ELEMENT DecimalSymbol (#PCDATA)>",
  "<!ELEMENT DigitGroupingSymbol (#PCDATA)>",
  "<!ELEMENT SkipNumBytes (#PCDATA)>",
  "<!ELEMENT Epoch (#PCDATA)>",
  "<!ELEMENT VariableLength (ColumnDelimiter?, RecordDelimiter?, TextEncapsulator?, ((VariablePrimaryKey+, VariableColumn*) | (VariableColumn+)), ForeignKey*)>",
  "<!ELEMENT ColumnDelimiter (#PCDATA)>",
  "<!ELEMENT RecordDelimiter (#PCDATA)>",
  "<!ELEMENT TextEncapsulator (#PCDATA)>",
  "<!ELEMENT VariableColumn (Name, Description?, (Numeric | (AlphaNumeric, MaxLength?) | Date), Map*)>",
  "<!ELEMENT VariablePrimaryKey (Name, Description?, (Numeric | (AlphaNumeric, MaxLength?) | Date), Map*)>",
  "<!ELEMENT FixedLength ((Length | RecordDelimiter)?, ((FixedPrimaryKey+, FixedColumn*) | (FixedColumn+)), ForeignKey*)>",
  "<!ELEMENT FixedColumn (Name, Description?, (Numeric | AlphaNumeric | Date), Map*, FixedRange)>",
  "<!ELEMENT FixedPrimaryKey (Name, Description?, (Numeric | AlphaNumeric | Date), Map*, FixedRange)>",
  "<!ELEMENT AlphaNumeric EMPTY>",
  "<!ELEMENT MaxLength (#PCDATA)>",
  "<!ELEMENT Numeric ((ImpliedAccuracy | Accuracy)?)>",
  "<!ELEMENT Accuracy (#PCDATA)>",
  "<!ELEMENT ImpliedAccuracy (#PCDATA)>",
  "<!ELEMENT Date (Format?)>",
  "<!ELEMENT Map (Description?, From, To)>",
  "<!ELEMENT ForeignKey (Name+, References)>",
  "<!ELEMENT References (#PCDATA)>",
  "",
].join(NL);

// ---------- papierkram.json ----------

/**
 * Alles maschinenlesbar zum Wiedereinlesen. Der Beleg-Schlüssel kommt NICHT
 * hinein: Die Belege liegen im Archiv ohnehin unverschlüsselt, und beim
 * Einlesen bekommt die neue Buchhaltung einen frischen Schlüssel.
 * Auch die Kopplungen mit Antrag 3000 nicht (sie enthalten den
 * Kopplungs-Schlüssel) – eine eingelesene Buchhaltung ist ungekoppelt.
 */
export function archivJson(bh, { jetzt, appVersion, belegDateien }) {
  const { beleg_schluessel: _weg, kopplungen: _auchWeg, ...rest } = bh;
  return JSON.stringify({ format: ARCHIV_FORMAT, version: ARCHIV_VERSION, erstellt_am: jetzt, app_version: appVersion, beleg_dateien: belegDateien, buchhaltung: rest }, null, 1);
}

// ---------- LIESMICH ----------

export function liesmich(bh, { jetzt, appVersion, anzahlBelege, ordner }) {
  const { datum } = ortszeit(jetzt);
  const j = bh.journal ?? [];
  return BOM + [
    "PAPIERKRAM-ARCHIV",
    "=================",
    "",
    `Buchhaltung:   ${bh.name}`,
    `Stand:         ${datumZelle(datum)} (erstellt mit Papierkram 3000, Version ${appVersion})`,
    `Buchungen:     ${j.length}${j.length ? ` (Nr. 1 bis ${j.length})` : ""}`,
    `Belege:        ${anzahlBelege}`,
    "",
    "WAS IST DAS?",
    "Eine vollständige Kopie dieser Buchhaltung, die man OHNE Passwort und",
    "OHNE Papierkram lesen kann. Sie ist die Sicherung für den Fall, dass das",
    "Passwort vergessen wird oder der Computer kaputtgeht.",
    "",
    "ACHTUNG: Dieser Ordner ist NICHT verschlüsselt. Bewahre den Datenträger",
    "sicher auf, so wie einen Aktenordner mit Kontoauszügen.",
    "",
    "WAS STEHT WO?",
    "  Uebersicht.pdf          Zusammenfassung: Zahlen je Jahr, Bewegungen je Konto",
    "  Buchungen.pdf           alle Buchungen und Belege als Tabelle (zum Ausdrucken)",
    "  EUER_<Jahr>.pdf         Einnahmen-Überschuss-Rechnung je Jahr: Ausfüllhilfe",
    "                          für die Anlage EÜR (das laufende Jahr ist vorläufig)",
    "  daten/buchungen.csv     alle Buchungen (mit Excel oder LibreOffice öffnen)",
    ...(mitSphaeren(bh) ? ["                          Spalte „Bereich“: Sphäre des gemeinnützigen Vereins"] : []),
    ...(mitPauschalen(bh) || (bh.personen ?? []).length ? [
      "  daten/personen.csv      Personen mit Übungsleiter- oder Ehrenamtspauschale",
      "  daten/pauschalen.csv    Pauschalen je Person und Jahr, mit Erklärung (Belege der",
      "                          Erklärungen gehören zu keiner Buchung)",
    ] : []),
    "  daten/belege.csv        Liste der Belege: welche Datei zu welcher Buchung",
    "  daten/zuordnungen.csv   wann ein Beleg einer Buchung zugeordnet wurde",
    "  daten/ust_meldungen.csv welche Umsatzsteuer-Zahlen ans Finanzamt gemeldet wurden",
    "  daten/rechnungen.csv    mit Papierkram geschriebene Rechnungen und Storno-Rechnungen",
    "  daten/rechnungen_erledigt.csv  wann ein offener Rest als erledigt markiert wurde",
    "  daten/kategorien.csv, konten.csv, stammdaten.csv, protokoll.csv",
    "  daten/index.xml         Beschreibung der Tabellen für die Prüfsoftware",
    "                          des Finanzamts (Datenträgerüberlassung)",
    "  daten/papierkram.json   alles in einer Datei, zum Wiedereinlesen in Papierkram",
    "  belege/                 die Original-Belege (B0001, B0002, …)",
    "  pruefsummen.sha256      Prüfsumme jeder Datei",
    "",
    "AUSDRUCKEN",
    "Die PDF-Dateien kannst du ausdrucken und abheften. Wichtig: Papier",
    "lässt sich nicht wieder einlesen. Um die Buchhaltung auf einem Computer",
    "wiederherzustellen, brauchst du diesen Ordner.",
    "",
    "KORREKTUREN",
    "Buchungen werden nie gelöscht. Eine Korrektur steht als Storno (gleicher",
    "Betrag mit Minus) und als neue, richtige Buchung in der Liste.",
    "",
    "IST NOCH ALLES ECHT?",
    "Jede Datei hat in pruefsummen.sha256 eine Prüfsumme (SHA-256). Unter",
    "Windows kannst du eine Datei so nachprüfen (Eingabeaufforderung):",
    "  certutil -hashfile belege\\B0001_name.pdf SHA256",
    "Stimmt die Zahl mit der in pruefsummen.sha256 überein, ist die Datei",
    "unverändert. Papierkram prüft beim Wiedereinlesen alle Dateien selbst.",
    "Zusätzlich trägt jede Buchung eine Prüfsumme, die die Buchung davor",
    "einschließt (Spalten Pruefsumme und Pruefsumme_vorher).",
    "",
    "WIE LANGE AUFBEWAHREN?",
    "Nach heutigem Stand (§ 147 Abgabenordnung, seit 2025): Bücher und",
    "Aufzeichnungen 10 Jahre, Buchungsbelege 8 Jahre, Geschäftsbriefe 6 Jahre.",
    "Die Frist beginnt am Ende des Kalenderjahres, zu dem die Unterlage gehört,",
    "und kann länger laufen, solange eine Steuerfestsetzung noch offen ist.",
    "Im Zweifel frag deine Steuerberatung. Am einfachsten: das Archiv nie",
    "löschen und jedes Jahr ein neues dazulegen.",
    "",
    `Ordner: ${ordner}`,
    "",
  ].join(NL);
}

// ---------- Prüfsummen ----------

/** Format wie das Programm sha256sum: "<prüfsumme>  <pfad>", nach Pfad sortiert. */
export function pruefsummenText(eintraege) {
  return [...eintraege].sort((a, b) => (a.pfad < b.pfad ? -1 : 1)).map((e) => `${e.sha256}  ${e.pfad}`).join("\n") + "\n";
}

// ---------- Erstellen ----------

/**
 * Erstellt das Archiv Datei für Datei. `schreiben(pfad, bytes)` legt eine
 * Datei ab (Rust), `belegLesen(beleg)` liefert die entschlüsselten Bytes.
 * Jeder Beleg wird VOR dem Schreiben gegen seine Prüfsumme geprüft – stimmt
 * eine nicht, bricht das Archiv ab, statt eine veränderte Datei als echt
 * auszugeben.
 * Gibt eine Zusammenfassung für die Liste „Bisherige Archive“ zurück.
 */
export async function archivErstellen(bh, { jetzt, appVersion, ordner, schreiben, belegLesen, pdf, fortschritt = () => {} }) {
  // Die PDFs ZUERST erzeugen (pdf = Rust, Beschreibung -> Bytes): Scheitert
  // das, ist noch keine Datei geschrieben und kein halbes Archiv entstanden.
  fortschritt("Übersicht, Buchungsliste und EÜR (PDF) …");
  const kette = await kettePruefen(bh.journal ?? []);
  const pdfs = [
    ["Uebersicht.pdf", await pdf(uebersichtDok(bh, { jetzt, kette, archiv: ordner }))],
    ["Buchungen.pdf", await pdf(buchungslisteDok(bh, { jetzt }))],
  ];
  for (const j of euerJahre(bh, jetzt)) pdfs.push([`EUER_${j}.pdf`, await pdf(euerDok(bh, j, { jetzt }))]);

  const summen = [];
  const ablegen = async (pfad, inhalt) => {
    const bytes = typeof inhalt === "string" ? enc.encode(inhalt) : inhalt;
    await schreiben(pfad, bytes);
    summen.push({ pfad, sha256: await sha256Hex(bytes) });
  };

  const belege = bh.belege ?? [];
  const nummern = belegNummern(bh);
  const belegDateien = {};
  for (let i = 0; i < belege.length; i++) {
    const b = belege[i];
    fortschritt(`Beleg ${i + 1} von ${belege.length} …`);
    const bytes = await belegLesen(b);
    if ((await sha256Hex(bytes)) !== b.sha256)
      throw new Error(`Beleg ${nummern[b.id]} („${b.name}“) ist nicht mehr derselbe wie beim Ablegen. Das Archiv wurde abgebrochen, damit keine veränderte Datei als echt gilt.`);
    const pfad = belegPfad(nummern[b.id], b);
    belegDateien[b.id] = pfad;
    await ablegen(pfad, bytes);
  }

  fortschritt("Tabellen …");
  const tabs = tabellen(bh);
  for (const t of tabs) await ablegen(`daten/${t.datei}`, csvText(t));
  await ablegen("daten/index.xml", indexXml(bh, tabs, jetzt));
  await ablegen("daten/gdpdu-01-08-2002.dtd", GDPDU_DTD);
  await ablegen("daten/papierkram.json", archivJson(bh, { jetzt, appVersion, belegDateien }));
  for (const [pfad, bytes] of pdfs) await ablegen(pfad, bytes);
  await ablegen("LIESMICH.txt", liesmich(bh, { jetzt, appVersion, anzahlBelege: belege.length, ordner }));

  const pruef = pruefsummenText(summen);
  await schreiben("pruefsummen.sha256", enc.encode(pruef));

  return {
    wann: jetzt,
    name: ordner,
    bis_lfdnr: (bh.journal ?? []).length,
    belege: belege.length,
    dateien: summen.length + 1,
    pruefsumme: await sha256Hex(enc.encode(pruef)),
  };
}

// ---------- Erinnerung ----------

/**
 * Wie alt ist das letzte Archiv? {tage: Zahl|null, faellig, text}.
 * Ohne Buchungen und Belege ist noch nichts zu sichern.
 */
export function archivStatus(bh, jetzt = new Date().toISOString()) {
  const letztes = (bh.archive ?? []).at(-1);
  const etwasDa = (bh.journal ?? []).length > 0 || (bh.belege ?? []).length > 0;
  if (!letztes) return { tage: null, faellig: etwasDa, text: etwasDa ? "Noch kein Archiv" : "" };
  const tage = Math.floor((new Date(jetzt) - new Date(letztes.wann)) / 86_400_000);
  const neues = (bh.journal ?? []).length > letztes.bis_lfdnr || (bh.belege ?? []).length > letztes.belege;
  const faellig = tage >= ERINNERUNG_TAGE && neues;
  const text = tage <= 0 ? "Archiv von heute" : tage === 1 ? "Letztes Archiv gestern" : `Letztes Archiv vor ${tage} Tagen`;
  return { tage, faellig, neues, text };
}
