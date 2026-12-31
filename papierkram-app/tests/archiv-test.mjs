// Tests für das Archivpaket (node tests/archiv-test.mjs).
import assert from "node:assert/strict";
import { neueBuchhaltung } from "../src/lib/buchhaltung.js";
import { buchen, korrigieren } from "../src/lib/journal.js";
import { sha256Hex, belegeEintragen, zuordnen } from "../src/lib/belege.js";
import { asciiName, archivName, belegPfad, csvText, tabellen, indexXml, archivJson, archivErstellen, pruefsummenText, archivStatus } from "../src/lib/archiv.js";
import { xmlLesen } from "./mini-xml.mjs";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const dec = new TextDecoder();
/** Platzhalter für den Rust-Teil: „PDF“ = die Beschreibung als JSON. */
const pdf = async (dok) => new TextEncoder().encode("%PDF-Platzhalter " + JSON.stringify(dok));
const entwurf = (betrag, text = "Farben") => ({ richtung: "ausgabe", betrag_cent: betrag, zahlungsdatum: "2026-11-20", belegdatum: "2026-11-18", text, kategorie: "material", konto: "bank", gegenkonto: "", ust_schluessel: "ku" });

/** Buchhaltung mit 3 Buchungen (eine korrigiert) und 2 Belegen. */
async function beispiel() {
  let bh = neueBuchhaltung({ name: "Freie Bühne Nord", rechtsform: "person" }, T, "0.1.0");
  bh = await buchen(bh, entwurf(1250), T);
  bh = await korrigieren(bh, 1, entwurf(1350, '=HYPERLINK("x") "Holz"; Leim\nZeile 2'), T);
  const datei = { a: new TextEncoder().encode("%PDF-1.4 Rechnung A"), b: new TextEncoder().encode("Foto B") };
  const metas = [
    { id: "aaaaaaaaaaaaaaaa", name: "Rechnung Holz (März).pdf", art: "pdf", typ: "application/pdf", groesse: datei.a.length, sha256: await sha256Hex(datei.a) },
    { id: "bbbbbbbbbbbbbbbb", name: "foto", art: "bild", typ: "image/jpeg", groesse: datei.b.length, sha256: await sha256Hex(datei.b) },
  ];
  bh = belegeEintragen(bh, metas, T, "0.1.0");
  bh = zuordnen(bh, ["aaaaaaaaaaaaaaaa"], 1, T, "0.1.0");
  bh = zuordnen(bh, ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"], 3, T, "0.1.0");
  bh.beleg_schluessel = "f".repeat(64);
  const lesen = async (b) => (b.id === "aaaaaaaaaaaaaaaa" ? datei.a : datei.b);
  return { bh, lesen };
}

await test("Namen werden sichere Dateinamen", () => {
  assert.equal(asciiName("Freie Bühne Nord e.V."), "Freie-Buehne-Nord-e.V");
  assert.equal(asciiName("Café Größe"), "Cafe-Groesse");
  assert.equal(asciiName("../../Windows"), "Windows");
  assert.equal(asciiName("   "), "");
  assert.match(archivName({ name: "Freie Bühne" }, T), /^Papierkram-Archiv_Freie-Buehne_Stand-2026-11-23_\d{4}$/);
  assert.equal(archivName({ name: "€€€" }, T).split("_")[1], "Buchhaltung");
  assert.equal(belegPfad("B0001", { name: "Rechnung Holz (März).PDF" }), "belege/B0001_Rechnung-Holz-Maerz.pdf");
  assert.equal(belegPfad("B0002", { name: "foto" }), "belege/B0002_foto");
  assert.equal(belegPfad("B0003", { name: ".pdf" }), "belege/B0003_pdf");
});

await test("CSV: Semikolon, BOM, Komma-Beträge, deutsches Datum, Formel-Schutz", async () => {
  const { bh } = await beispiel();
  const t = tabellen(bh).find((x) => x.datei === "buchungen.csv");
  const text = csvText(t);
  assert.ok(text.startsWith("﻿\"Nr\";\"Erfasst_am\""));
  const zeilen = text.slice(1).split("\r\n");
  assert.equal(zeilen.length, 1 + 3 + 1); // Kopf + 3 Buchungen + leere letzte
  assert.match(zeilen[1], /^1;"2026-11-23T10:00:00.000Z";20.11.2026;18.11.2026;"Ausgabe";12,50;/);
  assert.match(zeilen[2], /^2;.*;-12,50;/); // Storno negativ
  assert.ok(zeilen[3].includes(`"'=HYPERLINK(""x"") ""Holz""; Leim Zeile 2"`), "Formel neutralisiert, Anführungszeichen verdoppelt, Umbruch weg");
  assert.match(zeilen[2], /;1;;"hand";/); // Storno_von 1
  assert.match(zeilen[3], /;;1;"hand";"B0001 B0002";/); // ersetzt Nr. 1, zwei Belege
});

await test("Beschreibung index.xml passt zu den CSV-Spalten", async () => {
  const { bh } = await beispiel();
  const tabs = tabellen(bh);
  const text = indexXml(bh, tabs, T);
  assert.ok(text.includes('<!DOCTYPE DataSet SYSTEM "gdpdu-01-08-2002.dtd">'));
  const baum = xmlLesen(text.replace(/<!DOCTYPE[^>]*>/, ""));
  assert.equal(baum.name, "DataSet");
  const kinder = (k, n) => k.kinder.filter((x) => x.name === n);
  const media = kinder(baum, "Media")[0];
  const tables = kinder(media, "Table");
  assert.equal(tables.length, tabs.length);
  for (let i = 0; i < tabs.length; i++) {
    const vl = kinder(tables[i], "VariableLength")[0];
    const spalten = vl.kinder.filter((x) => x.name === "VariableColumn" || x.name === "VariablePrimaryKey");
    assert.equal(spalten.length, tabs[i].spalten.length, tabs[i].datei);
    assert.deepEqual(spalten.map((s) => kinder(s, "Name")[0].text), tabs[i].spalten.map((s) => s.name));
    // Reihenfolge laut DTD: URL, Name, Description, UTF8, DecimalSymbol, DigitGroupingSymbol, Range, VariableLength
    assert.deepEqual(tables[i].kinder.map((k) => k.name), ["URL", "Name", "Description", "UTF8", "DecimalSymbol", "DigitGroupingSymbol", "Range", "VariableLength"]);
  }
  const betrag = kinder(tables[0], "VariableLength")[0].kinder.find((s) => kinder(s, "Name")[0]?.text === "Betrag");
  assert.equal(kinder(kinder(betrag, "Numeric")[0], "Accuracy")[0].text, "2");
});

await test("papierkram.json enthält alles außer dem Beleg-Schlüssel", async () => {
  const { bh } = await beispiel();
  const j = JSON.parse(archivJson(bh, { jetzt: T, appVersion: "0.1.0", belegDateien: { x: "belege/B0001" } }));
  assert.equal(j.format, "papierkram-archiv");
  assert.equal(j.buchhaltung.beleg_schluessel, undefined);
  assert.deepEqual(j.buchhaltung.journal, bh.journal); // Journal unverändert (Hash-Kette bleibt gültig)
  assert.equal(j.buchhaltung.belege.length, 2);
});

await test("Archiv erstellen: alle Dateien, Prüfsummen stimmen, Belege Byte für Byte", async () => {
  const { bh, lesen } = await beispiel();
  const dateien = new Map();
  const meldungen = [];
  const z = await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "Papierkram-Archiv_X", schreiben: async (p, b) => { assert.ok(!dateien.has(p), "doppelt: " + p); dateien.set(p, b); }, belegLesen: lesen, pdf, fortschritt: (m) => meldungen.push(m) });
  const pfade = [...dateien.keys()].sort();
  assert.deepEqual(pfade, [
    "Buchungen.pdf", "EUER_2026.pdf", "LIESMICH.txt", "Uebersicht.pdf", "belege/B0001_Rechnung-Holz-Maerz.pdf", "belege/B0002_foto",
    "daten/belege.csv", "daten/buchungen.csv", "daten/gdpdu-01-08-2002.dtd", "daten/index.xml", "daten/kategorien.csv",
    "daten/konten.csv", "daten/papierkram.json", "daten/protokoll.csv", "daten/rechnungen.csv", "daten/rechnungen_erledigt.csv", "daten/stammdaten.csv", "daten/ust_meldungen.csv", "daten/zuordnungen.csv",
    "pruefsummen.sha256",
  ]);
  assert.equal(dec.decode(dateien.get("belege/B0001_Rechnung-Holz-Maerz.pdf")), "%PDF-1.4 Rechnung A");
  // Prüfsummen-Datei: jede andere Datei genau einmal, Summe stimmt
  const zeilen = dec.decode(dateien.get("pruefsummen.sha256")).trim().split("\n");
  assert.equal(zeilen.length, pfade.length - 1);
  for (const zeile of zeilen) {
    const [summe, pfad] = zeile.split("  ");
    assert.equal(await sha256Hex(dateien.get(pfad)), summe, pfad);
  }
  assert.equal(z.bis_lfdnr, 3);
  assert.equal(z.belege, 2);
  assert.equal(z.dateien, pfade.length);
  assert.equal(z.pruefsumme, await sha256Hex(dateien.get("pruefsummen.sha256")));
  assert.ok(meldungen.includes("Beleg 2 von 2 …"));
  // Beleg-Schlüssel steht nirgends im Archiv
  for (const [p, b] of dateien) assert.ok(!dec.decode(b).includes("f".repeat(64)), "Schlüssel in " + p);
  // LIESMICH nennt Zahlen
  assert.match(dec.decode(dateien.get("LIESMICH.txt")), /Buchungen:\s+3 \(Nr\. 1 bis 3\)/);
  // PDFs: Übersicht mit Archivname und geprüfter Kette, Buchungsliste quer
  const ue = JSON.parse(dec.decode(dateien.get("Uebersicht.pdf")).slice(17));
  assert.equal(ue.titel, "Übersicht");
  assert.ok(JSON.stringify(ue).includes("geprüft – keine Buchung wurde verändert"));
  assert.ok(JSON.stringify(ue).includes("Papierkram-Archiv_X"));
  assert.equal(JSON.parse(dec.decode(dateien.get("Buchungen.pdf")).slice(17)).quer, true);
  // EÜR je Jahr mit Buchungen (P8d); das laufende Jahr ist vorläufig
  assert.equal(JSON.parse(dec.decode(dateien.get("EUER_2026.pdf")).slice(17)).titel, "EÜR 2026 (vorläufig)");
  assert.match(dec.decode(dateien.get("LIESMICH.txt")), /EUER_<Jahr>\.pdf/);
});

await test("Scheitert die PDF, wird keine einzige Datei geschrieben", async () => {
  const { bh, lesen } = await beispiel();
  let geschrieben = 0;
  await assert.rejects(
    archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "X", schreiben: async () => geschrieben++, belegLesen: lesen, pdf: async () => { throw new Error("PDF kaputt"); } }),
    /PDF kaputt/,
  );
  assert.equal(geschrieben, 0);
});

await test("Veränderter Beleg bricht das Archiv ab", async () => {
  const { bh } = await beispiel();
  await assert.rejects(
    archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "X", schreiben: async () => {}, pdf, belegLesen: async () => new TextEncoder().encode("anders") }),
    /B0001.*nicht mehr derselbe/,
  );
});

await test("Prüfsummen-Text wie sha256sum, sortiert", () => {
  assert.equal(pruefsummenText([{ pfad: "b", sha256: "2" }, { pfad: "a", sha256: "1" }]), "1  a\n2  b\n");
});

await test("Erinnerung: kein Archiv, frisch, nach 30 Tagen mit Neuem", async () => {
  const { bh } = await beispiel();
  const leer = neueBuchhaltung({ name: "L" }, T, "0.1.0");
  assert.equal(archivStatus(leer, T).faellig, false); // nichts zu sichern
  assert.deepEqual([archivStatus(bh, T).faellig, archivStatus(bh, T).text], [true, "Noch kein Archiv"]);
  const mit = { ...bh, archive: [{ wann: T, bis_lfdnr: 3, belege: 2 }] };
  assert.equal(archivStatus(mit, "2026-11-23T18:00:00.000Z").text, "Archiv von heute");
  assert.equal(archivStatus(mit, "2026-12-30T10:00:00.000Z").faellig, false); // alt, aber nichts Neues
  const mehr = await buchen(mit, entwurf(500), T);
  const s = archivStatus(mehr, "2026-12-30T10:00:00.000Z");
  assert.deepEqual([s.faellig, s.tage, s.text], [true, 37, "Letztes Archiv vor 37 Tagen"]);
  assert.equal(archivStatus(mehr, "2026-12-10T10:00:00.000Z").faellig, false); // erst 17 Tage
});

console.log(`\n${ok} Tests bestanden.`);
