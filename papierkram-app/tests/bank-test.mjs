// Tests für den Kontoauszug-Import (node tests/bank-test.mjs).
//
// ALLE Beispieldateien hier sind ERFUNDEN (Namen, IBANs, Beträge). Sie
// ahmen nur den Aufbau typischer Exporte nach (Sparkasse, ING, DKB,
// Volksbank/GLS, PostFinance, camt.053 in zwei Versionen) – echte
// Kontoauszüge gehören nie in dieses (öffentliche) Repository.
import assert from "node:assert/strict";
import { xmlLesen } from "./mini-xml.mjs";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, korrigieren } from "../src/lib/journal.js";
import {
  dateiLesen, csvZerlegen, betragLesen, datumLesen, textDekodieren, aufteilen, importieren, kontoVorschlag,
  zeileBuchen, verknuepfen, loesen, vorschlaege, entwurfAus, karten, zustand, anfangsbestandSetzen, kontostand, abgleich,
} from "../src/lib/bank.js";
import { archivJson } from "../src/lib/archiv.js";
import { archivPruefen, wiederherstellen } from "../src/lib/einlesen.js";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.stack ?? e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const V = "0.1.0";
const utf8 = (s) => new TextEncoder().encode(s);
const latin1 = (s) => Uint8Array.from(Buffer.from(s, "latin1"));
const lies = (name, bytes, zuordnung) => dateiLesen(name, bytes, { xmlBaum: xmlLesen, zuordnung });
const summe = (zeilen) => zeilen.reduce((a, z) => a + z.betrag_cent, 0);

// ---------- erfundene Beispieldateien ----------

const SPARKASSE = [
  `"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"`,
  `"DE00999999990000000001";"21.11.26";"21.11.26";"KARTENZAHLUNG";"Bäckerei Körner";"";"";"";"";"";"";"Bäckerei Körner";"";"";"-3,20";"EUR";"Umsatz vorgemerkt"`,
  `"DE00999999990000000001";"20.11.26";"20.11.26";"GUTSCHR. UEBERWEISUNG";"Gage Konzert\r\nKulturhaus 08.11.";"";"";"";"";"";"";"Kulturhaus Beispiel e.V.";"DE00999999990000000002";"BEISDEFFXXX";"1.500,00";"EUR";"Umsatz gebucht"`,
  `"DE00999999990000000001";"18.11.26";"18.11.26";"FOLGELASTSCHRIFT";"Miete Atelier Nov";"DE98ZZZ09999999999";"M-1";"";"";"";"";"Atelier Haus GmbH";"DE00999999990000000003";"BEISDEFFXXX";"-450,00";"EUR";"Umsatz gebucht"`,
  `"DE00999999990000000001";"18.11.26";"18.11.26";"KARTENZAHLUNG";"Kaffee";"";"";"";"";"";"";"Café Ecke";"";"";"-2,80";"EUR";"Umsatz gebucht"`,
  `"DE00999999990000000001";"18.11.26";"18.11.26";"KARTENZAHLUNG";"Kaffee";"";"";"";"";"";"";"Café Ecke";"";"";"-2,80";"EUR";"Umsatz gebucht"`,
].join("\r\n") + "\r\n";

const ING = `Umsatzanzeige;Datei erstellt am: 23.11.2026 10:00
;Letztes Update: aktuell

IBAN;DE00 9999 9999 0000 0000 04
Kontoname;Girokonto
Bank;Beispielbank
Zeitraum;01.11.2026 - 20.11.2026
Saldo;7.711,50;EUR

In der CSV-Datei finden Sie alle bereits gebuchten Umsätze.

Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung
20.11.2026;20.11.2026;Lisa Muster;Ueberweisung;RE 2026-031 Lichtdesign;7.711,50;EUR;-1.200,00;EUR
15.11.2026;15.11.2026;Fonds Beispielkunst;Gutschrift;FBK-2026-0412 2. Rate;8.911,50;EUR;8.000,00;EUR
14.11.2026;14.11.2026;Stadtwerke Beispielstadt;Lastschrift;Abschlag Strom Probenraum;911,50;EUR;-84,00;EUR
03.11.2026;03.11.2026;Café Muster;Lastschrift;Kaffee;995,50;EUR;-4,50;EUR
`;

const DKB = "﻿" + `"Konto";"Girokonto DE00999999990000000005"
""
"Kontostand vom 23.11.2026:";"5.000,00 €"
""
"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"
"22.11.26";"22.11.26";"Vorgemerkt";"Erika Beispiel";"Online Shop";"Bestellung 4711";"Ausgang";"DE00999999990000000006";"-19,99 €";"";"";""
"20.11.26";"20.11.26";"Gebucht";"Theater Beispiel gGmbH";"Erika Beispiel";"Honorar Workshop";"Eingang";"DE00999999990000000007";"350,00 €";"";"";""
"19.11.26";"19.11.26";"Gebucht";"Erika Beispiel";"Druckerei Nord";"RE 88 Plakate";"Ausgang";"DE00999999990000000008";"-1.120,50 €";"";"";""
`;

const VOLKSBANK = `Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Kategorie;Steuerrelevant;Glaeubiger ID;Mandatsreferenz
Vereinskonto;DE00999999990000000009;BEISDEFFXXX;Beispielbank;03.11.2026;03.11.2026;Mitglied A;DE00999999990000000010;BEISDEFFXXX;Gutschrift;Beitrag 2026;60,00;EUR;1.060,00;;;;;
Vereinskonto;DE00999999990000000009;BEISDEFFXXX;Beispielbank;03.11.2026;03.11.2026;Mitglied B;DE00999999990000000011;BEISDEFFXXX;Gutschrift;Beitrag 2026;60,00;EUR;1.120,00;;;;;
Vereinskonto;DE00999999990000000009;BEISDEFFXXX;Beispielbank;10.11.2026;10.11.2026;Saalverleih;DE00999999990000000012;BEISDEFFXXX;Ueberweisung;Saalmiete Lesung;-250,00;EUR;870,00;;;;;
`;

const POSTFINANCE = `Datum von:;01.11.2026
Datum bis:;20.11.2026
Konto:;CH0099999999999999999
Währung:;CHF
Buchungsdatum;Avisierungstext;Gutschrift in CHF;Lastschrift in CHF;Valuta;Saldo in CHF
02.11.2026;"GUTSCHRIFT VON: Verein Beispiel, Honorar";"1'200.00";;02.11.2026;"3'200.00"
05.11.2026;"KAUF/DIENSTLEISTUNG Papeterie";;"-35.50";05.11.2026;"3'164.50"
`;

const CAMT_02 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
<BkToCstmrStmt><GrpHdr><MsgId>BEISPIEL-1</MsgId><CreDtTm>2026-11-21T08:00:00</CreDtTm></GrpHdr>
<Stmt><Id>2026-11-20</Id>
 <Acct><Id><IBAN>DE00999999990000000001</IBAN></Id><Ccy>EUR</Ccy></Acct>
 <Bal><Tp><CdOrPrtry><Cd>PRCD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">500.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-19</Dt></Dt></Bal>
 <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1547.70</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-20</Dt></Dt></Bal>
 <Ntry><Amt Ccy="EUR">1500.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-20</Dt></BookgDt><ValDt><Dt>2026-11-20</Dt></ValDt>
  <AddtlNtryInf>GUTSCHR. UEBERWEISUNG</AddtlNtryInf>
  <NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Kulturhaus Beispiel e.V.</Nm></Dbtr><DbtrAcct><Id><IBAN>DE00999999990000000002</IBAN></Id></DbtrAcct></RltdPties>
   <RmtInf><Ustrd>Gage Konzert</Ustrd><Ustrd>Kulturhaus 08.11.</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
 <Ntry><Amt Ccy="EUR">450.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-20</Dt></BookgDt>
  <NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Atelier Haus GmbH</Nm></Cdtr><CdtrAcct><Id><IBAN>DE00999999990000000003</IBAN></Id></CdtrAcct></RltdPties>
   <RmtInf><Ustrd>Miete Atelier Nov</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
 <Ntry><Amt Ccy="EUR">12.30</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-20</Dt></BookgDt>
  <NtryDtls><TxDtls><RmtInf><Ustrd>Posten eins</Ustrd></RmtInf></TxDtls><TxDtls><RmtInf><Ustrd>Posten zwei</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
 <Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-20</Dt></BookgDt>
  <AddtlNtryInf>RUECKLASTSCHRIFT</AddtlNtryInf></Ntry>
 <Ntry><Amt Ccy="EUR">19.99</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>PDNG</Sts><BookgDt><Dt>2026-11-20</Dt></BookgDt></Ntry>
</Stmt></BkToCstmrStmt></Document>`;

const CAMT_08 = `<?xml version="1.0"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt>
<Stmt><Id>S1</Id><Acct><Id><IBAN>CH00 9999 9999 9999 9999 9</IBAN></Id><Ccy>CHF</Ccy></Acct>
 <Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="CHF">20.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Dt><Dt>2026-11-01</Dt></Dt></Bal>
 <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="CHF">80.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-02</Dt></Dt></Bal>
 <Ntry><Amt Ccy="CHF">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><DtTm>2026-11-02T09:30:00</DtTm></BookgDt>
  <NtryDtls><TxDtls><RltdPties><Dbtr><Pty><Nm>Galerie Beispiel</Nm></Pty></Dbtr></RltdPties><RmtInf><Ustrd>Verkauf Bild</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
</Stmt></BkToCstmrStmt></Document>`;

// ---------- Lesen ----------

await test("Grundbausteine: CSV mit Zitaten und Umbruch, Beträge, Daten, Zeichensatz", () => {
  assert.deepEqual(csvZerlegen('a;"b;c";"d ""x"""\r\n"e\nf";g\n', ";"), [["a", "b;c", 'd "x"'], ["e\nf", "g"]]);
  assert.equal(betragLesen("-1.234,56"), -123456);
  assert.equal(betragLesen("1.234,56-"), -123456);
  assert.equal(betragLesen("−84,00 €"), -8400);
  assert.equal(betragLesen("+12,5"), 1250);
  assert.equal(betragLesen("1'234.50", "."), 123450);
  assert.equal(betragLesen("-12.5", "."), -1250);
  assert.equal(betragLesen("12,345"), null);
  assert.equal(betragLesen("abc"), null);
  assert.equal(datumLesen("5.11.26"), "2026-11-05");
  assert.equal(datumLesen("2026-11-05T09:00:00"), "2026-11-05");
  assert.equal(datumLesen("31.02.2026"), null);
  assert.equal(textDekodieren(latin1("Bäckerei")), "Bäckerei");
  assert.equal(textDekodieren(utf8("﻿Bäckerei")), "Bäckerei");
});

await test("Sparkasse-artig (Windows-Zeichensatz): vorgemerkt weg, Umbruch im Zweck, Reihenfolge alt→neu", () => {
  const g = lies("umsaetze.csv", latin1(SPARKASSE));
  assert.equal(g.art, "csv");
  assert.equal(g.konto_iban, "DE00999999990000000001");
  assert.equal(g.vorgemerkt, 1);
  assert.equal(g.zeilen.length, 4);
  assert.deepEqual(g.zeilen.map((z) => z.datum), ["2026-11-18", "2026-11-18", "2026-11-18", "2026-11-20"]);
  const gage = g.zeilen.at(-1);
  assert.equal(gage.betrag_cent, 150000);
  assert.equal(gage.name, "Kulturhaus Beispiel e.V.");
  assert.equal(gage.iban, "DE00999999990000000002");
  assert.equal(gage.zweck, "Gage Konzert Kulturhaus 08.11.");
  assert.equal(gage.art, "GUTSCHR. UEBERWEISUNG");
  assert.equal(g.zeilen[0].name, "Café Ecke");
  assert.equal(g.saldo_ende, null); // diese Bank liefert keinen Saldo
  assert.deepEqual(g.warnungen, []);
});

await test("ING-artig: Vorspann, Saldo je Zeile → Anfangs- und Endstand, IBAN aus dem Vorspann", () => {
  const g = lies("ing.csv", utf8(ING));
  assert.equal(g.zeilen.length, 4);
  assert.equal(g.konto_iban, "DE00999999990000000004");
  assert.deepEqual(g.saldo_anfang, { datum: "2026-11-03", cent: 100000 });
  assert.deepEqual(g.saldo_ende, { datum: "2026-11-20", cent: 771150 });
  assert.equal(g.saldo_anfang.cent + summe(g.zeilen), g.saldo_ende.cent);
  assert.equal(g.zeilen[0].name, "Café Muster");
  assert.equal(g.waehrung, "EUR");
});

await test("ING-artig mit falschem Saldo: Warnung statt erfundener Stände", () => {
  const g = lies("ing.csv", utf8(ING.replace("8.911,50", "8.900,00")));
  assert.equal(g.saldo_ende, null);
  assert.ok(g.warnungen[0].includes("passen nicht"));
});

await test("DKB-artig: BOM, Status, zwei Namensspalten je nach Richtung, Betrag mit €", () => {
  const g = lies("dkb.csv", utf8(DKB));
  assert.equal(g.vorgemerkt, 1);
  assert.equal(g.konto_iban, "DE00999999990000000005");
  assert.deepEqual(g.zeilen.map((z) => [z.name, z.betrag_cent]), [["Druckerei Nord", -112050], ["Theater Beispiel gGmbH", 35000]]);
});

await test("Volksbank/GLS-artig: eigene IBAN aus Spalte, Saldo nach Buchung, gleicher Tag", () => {
  const g = lies("gls.csv", utf8(VOLKSBANK));
  assert.equal(g.konto_iban, "DE00999999990000000009");
  assert.deepEqual(g.saldo_anfang, { datum: "2026-11-03", cent: 100000 });
  assert.deepEqual(g.saldo_ende, { datum: "2026-11-10", cent: 87000 });
  assert.equal(g.zeilen[0].name, "Mitglied A");
});

await test("PostFinance-artig: Gutschrift/Lastschrift getrennt, Punkt als Komma, Tausender mit '", () => {
  const g = lies("pf.csv", utf8(POSTFINANCE));
  assert.equal(g.konto_iban, "CH0099999999999999999");
  assert.deepEqual(g.zeilen.map((z) => z.betrag_cent), [120000, -3550]);
  assert.equal(g.zeilen[0].zweck, "GUTSCHRIFT VON: Verein Beispiel, Honorar");
  assert.deepEqual(g.saldo_ende, { datum: "2026-11-05", cent: 316450 });
});

await test("Unbekannte Spalten: Fehler mit Spaltenwahl, danach mit Zuordnung lesbar", () => {
  const text = "Tag,Wert,Notiz\n01.11.2026,12.50,Test eins\n02.11.2026,-3.00,Test zwei\n";
  let fehler;
  try { lies("x.csv", utf8(text)); } catch (e) { fehler = e; }
  assert.ok(fehler?.spaltenWahl, "Spaltenwahl erwartet");
  assert.deepEqual(fehler.spaltenWahl.kopf, ["Tag", "Wert", "Notiz"]);
  assert.equal(fehler.spaltenWahl.beispiele.length, 2);
  const g = lies("x.csv", utf8(text), { kopfzeile: 0, datum: 0, betrag: 1, zweck: 2 });
  assert.deepEqual(g.zeilen.map((z) => [z.datum, z.betrag_cent, z.zweck]), [["2026-11-01", 1250, "Test eins"], ["2026-11-02", -300, "Test zwei"]]);
});

await test("Kaputte Zeilen werden gemeldet, nicht still geschluckt", () => {
  const g = lies("ing.csv", utf8(ING + "Summe;;;;;;;-1.288,50;EUR\n"));
  assert.equal(g.zeilen.length, 4);
  assert.equal(g.fehlerhaft.length, 1);
  assert.ok(g.warnungen.some((w) => w.includes("übersprungen")));
});

await test("Falsche Dateien: PDF, ZIP, MT940, leere Datei, XML ohne Auszug, DOCTYPE", () => {
  assert.throws(() => lies("a.pdf", utf8("%PDF-1.7")), /PDF-Kontoauszug/);
  assert.throws(() => lies("a.zip", utf8("PK\u0003\u0004")), /ZIP/);
  assert.throws(() => lies("a.sta", utf8(":20:STARTUMS\n:25:1234")), /MT940/);
  assert.throws(() => lies("a.csv", utf8("")), /leer/);
  assert.throws(() => lies("a.xml", utf8("<Invoice><ID>1</ID></Invoice>")), /kein Kontoauszug/);
  assert.throws(() => lies("a.xml", utf8('<!DOCTYPE x [<!ENTITY a "b">]><Document/>')), /DOCTYPE/);
});

await test("camt.053.001.02: Salden, Gegenseite je Richtung, Sammler, Rückbuchung, vorgemerkt", () => {
  const g = lies("auszug.xml", utf8(CAMT_02));
  assert.equal(g.art, "camt");
  assert.equal(g.konto_iban, "DE00999999990000000001");
  assert.equal(g.vorgemerkt, 1);
  assert.equal(g.zeilen.length, 4);
  const [gage, miete, sammel, rueck] = g.zeilen;
  assert.deepEqual([gage.name, gage.iban, gage.betrag_cent, gage.zweck], ["Kulturhaus Beispiel e.V.", "DE00999999990000000002", 150000, "Gage Konzert Kulturhaus 08.11."]);
  assert.deepEqual([miete.name, miete.betrag_cent], ["Atelier Haus GmbH", -45000]);
  assert.equal(sammel.name, "Sammelbuchung (2 Posten)");
  assert.equal(sammel.zweck, "Posten eins | Posten zwei");
  assert.equal(rueck.betrag_cent, 1000, "Rückbuchung so gelesen, dass die Salden stimmen");
  assert.equal(rueck.zweck, "RUECKLASTSCHRIFT");
  // PRCD ist der Schlussstand vom 19.11. = Stand zu Beginn des 20.11.
  assert.deepEqual(g.saldo_anfang, { datum: "2026-11-20", cent: 50000 });
  assert.deepEqual(g.saldo_ende, { datum: "2026-11-20", cent: 154770 });
  assert.equal(g.saldo_anfang.cent + summe(g.zeilen), g.saldo_ende.cent);
  assert.deepEqual(g.warnungen, []);
});

await test("camt.053.001.08: Sts/Cd, Pty/Nm, DtTm, negativer Anfangssaldo, Probe meldet Abweichung", () => {
  const g = lies("auszug.xml", utf8(CAMT_08));
  assert.equal(g.konto_iban, "CH0099999999999999999");
  assert.equal(g.waehrung, "CHF");
  assert.deepEqual(g.zeilen.map((z) => [z.datum, z.name, z.betrag_cent]), [["2026-11-02", "Galerie Beispiel", 10000]]);
  assert.equal(g.saldo_anfang.cent, -2000);
  assert.deepEqual(g.warnungen, []);
  const kaputt = lies("auszug.xml", utf8(CAMT_08.replace(">80.00<", ">81.00<")));
  assert.ok(kaputt.warnungen[0].includes("nicht den Endsaldo"));
});

// ---------- Importieren, Doppelte ----------

const leer = () => neueBuchhaltung({ name: "Test", rechtsform: "person" }, T, V);

await test("Doppelte: gleiche Datei nochmal → nichts neu; zwei gleiche Kaffees bleiben zwei", () => {
  const g = lies("umsaetze.csv", latin1(SPARKASSE));
  let { bh, neu, doppelt } = importieren(leer(), g, { konto: "bank", datei: "umsaetze.csv", jetzt: T, appVersion: V });
  assert.equal(neu, 4);
  assert.equal(doppelt, 0);
  assert.equal(bh.bankimporte.filter((z) => z.zweck === "Kaffee").length, 2);
  ({ bh, neu, doppelt } = importieren(bh, g, { konto: "bank", datei: "umsaetze.csv", jetzt: T, appVersion: V }));
  assert.equal(neu, 0);
  assert.equal(doppelt, 4);
  assert.equal(bh.bankimporte.length, 4);
  assert.equal(bh.bankdateien.length, 2);
  assert.equal(bh.protokoll.filter((p) => p.was === "bankimport").length, 2);
});

await test("Doppelte: überlappende Datei, anders umgebrochen und andersherum sortiert → nur Neues kommt dazu", () => {
  const ohneGage = SPARKASSE.replace(/\r\n"[^\r\n]*GUTSCHR[\s\S]*?Umsatz gebucht"/, "");
  assert.ok(!ohneGage.includes("Gage"));
  const teil = lies("a.csv", latin1(ohneGage));
  let { bh } = importieren(leer(), teil, { konto: "bank", datei: "a.csv", jetzt: T, appVersion: V });
  assert.equal(bh.bankimporte.length, 3);
  // Dieselben Bewegungen plus die Gage, Zweck der Miete anders umgebrochen – die Miete ist schon da.
  const ganz = lies("b.csv", latin1(SPARKASSE.replace("Miete Atelier Nov", "Miete  Atelier\r\nNov")));
  const r = importieren(bh, ganz, { konto: "bank", datei: "b.csv", jetzt: T, appVersion: V });
  assert.equal(r.neu, 1);
  assert.equal(r.doppelt, 3);
  // Auf ein anderes Konto zählt nichts als doppelt.
  const { bh: zwei } = importieren(bh, ganz, { konto: "kasse", datei: "b.csv", jetzt: T, appVersion: V });
  assert.equal(aufteilen(zwei, ganz, "kasse").doppelt, 4);
});

await test("Konto: Privat geht nicht; Vorschlag merkt sich die IBAN", () => {
  const g = lies("ing.csv", utf8(ING));
  assert.throws(() => importieren(leer(), g, { konto: "privat", datei: "x", jetzt: T, appVersion: V }), /Konto/);
  const { bh } = importieren(leer(), g, { konto: "kasse", datei: "ing.csv", jetzt: T, appVersion: V });
  assert.equal(kontoVorschlag(bh, "DE00999999990000000004"), "kasse");
  assert.equal(kontoVorschlag(bh, "DE00000000000000000000"), "bank");
});

// ---------- Buchen, Verknüpfen, Storno, Korrektur ----------

async function mitIng() {
  let { bh } = importieren(leer(), lies("ing.csv", utf8(ING)), { konto: "bank", datei: "ing.csv", jetzt: T, appVersion: V });
  return bh;
}
const zeile = (bh, zweck) => bh.bankimporte.find((z) => z.zweck.startsWith(zweck));
const status = (bh, z) => zustand(karten(bh), bh.bankimporte.find((x) => x.id === z.id));

await test("Zeile buchen: Entwurf aus der Zeile, Herkunft bank, Verbindung an der Zeile", async () => {
  let bh = await mitIng();
  const z = zeile(bh, "FBK");
  const e = { ...entwurfAus(z), kategorie: "zuschuss", ust_schluessel: "ku" };
  assert.deepEqual([e.richtung, e.betrag_cent, e.zahlungsdatum, e.konto], ["einnahme", 800000, "2026-11-15", "bank"]);
  assert.equal(e.text, "Fonds Beispielkunst – FBK-2026-0412 2. Rate");
  bh = await zeileBuchen(bh, z.id, e, T);
  assert.equal(bh.journal.length, 1);
  assert.equal(bh.journal[0].herkunft, "bank");
  assert.deepEqual(status(bh, z), { status: "gebucht", nr: 1 });
  await assert.rejects(zeileBuchen(bh, z.id, e, T), /schon gebucht/);
});

await test("Zeile buchen: falscher Betrag oder falsche Umbuchungs-Seite wird abgelehnt", async () => {
  const bh = await mitIng();
  const z = zeile(bh, "FBK"); // +8.000 auf Bank
  const e = { ...entwurfAus(z), kategorie: "zuschuss", ust_schluessel: "ku" };
  await assert.rejects(zeileBuchen(bh, z.id, { ...e, betrag_cent: 700000 }, T), /genau 8\.000,00/);
  await assert.rejects(zeileBuchen(bh, z.id, { ...e, richtung: "ausgabe", kategorie: "material" }, T), /„Nach“|genau/);
  const umb = { ...e, richtung: "umbuchung", kategorie: null, konto: "bank", gegenkonto: "privat" };
  await assert.rejects(zeileBuchen(bh, z.id, umb, T), /unter „Nach“/);
  const richtig = await zeileBuchen(bh, z.id, { ...umb, konto: "privat", gegenkonto: "bank" }, T);
  assert.equal(status(richtig, z).status, "gebucht");
});

await test("Storno öffnet die Zeile wieder; Korrektur nimmt die Verbindung mit; anderer Betrag → abweichend", async () => {
  let bh = await mitIng();
  const z = zeile(bh, "Abschlag");
  const e = { ...entwurfAus(z), kategorie: "raum", ust_schluessel: "ku" };
  bh = await zeileBuchen(bh, z.id, e, T);
  const nachStorno = await stornieren(bh, 1, T);
  assert.deepEqual(status(nachStorno, z), { status: "offen", nr: null });
  const korr = await korrigieren(bh, 1, { ...e, kategorie: "kommunikation" }, T);
  assert.deepEqual(status(korr, z), { status: "gebucht", nr: 3 });
  const falsch = await korrigieren(bh, 1, { ...e, betrag_cent: 8500 }, T);
  assert.equal(status(falsch, z).status, "abweichend");
});

await test("Schon von Hand gebucht: Vorschlag, verknüpfen, nicht doppelt, lösen", async () => {
  let bh = await mitIng();
  bh = await buchen(bh, { richtung: "ausgabe", betrag_cent: 120000, zahlungsdatum: "2026-11-18", text: "Lichtdesign Lisa", kategorie: "honorar_aus", konto: "bank", ust_schluessel: "ku" }, T);
  bh = await buchen(bh, { richtung: "ausgabe", betrag_cent: 120000, zahlungsdatum: "2026-10-01", text: "zu alt", kategorie: "honorar_aus", konto: "bank", ust_schluessel: "ku" }, T);
  bh = await buchen(bh, { richtung: "ausgabe", betrag_cent: 120000, zahlungsdatum: "2026-11-20", text: "andere Kasse", kategorie: "honorar_aus", konto: "kasse", ust_schluessel: "ku" }, T);
  const z = zeile(bh, "RE 2026-031");
  const v = vorschlaege(bh, z);
  assert.deepEqual(v.schonGebucht.map((s) => s.nr), [1]);
  bh = verknuepfen(bh, z.id, 1, T, V);
  assert.deepEqual(status(bh, z), { status: "verknuepft", nr: 1 });
  assert.equal(bh.protokoll.at(-1).was, "bank_verknuepft");
  // Eine zweite gleiche Zeile darf Nr. 1 nicht auch bekommen.
  const z2 = zeile(bh, "Kaffee");
  assert.throws(() => verknuepfen(bh, z2.id, 1, T, V), /passt nicht|andere/);
  assert.deepEqual(vorschlaege(bh, { ...z, id: "x" }).schonGebucht, []);
  // Lösen
  bh = loesen(bh, z.id, T, V);
  assert.equal(status(bh, z).status, "offen");
  // Gebuchtes löst man nicht, man storniert.
  const z3 = zeile(bh, "Kaffee");
  bh = await zeileBuchen(bh, z3.id, { ...entwurfAus(z3), kategorie: "verpflegung", ust_schluessel: "ku" }, T);
  assert.throws(() => loesen(bh, z3.id, T, V), /Stornieren/);
});

await test("Wie letztes Mal: gleiche IBAN/Name und Richtung → Kategorie; Umbuchung behält die Seite", async () => {
  let bh = await mitIng();
  const strom = zeile(bh, "Abschlag");
  bh = await zeileBuchen(bh, strom.id, { ...entwurfAus(strom), kategorie: "raum", ust_schluessel: "ku" }, T);
  const dez = lies("ing2.csv", utf8(ING.replace(/14\.11\.2026/g, "14.12.2026").replace("Abschlag Strom Probenraum", "Abschlag Strom Dez")));
  ({ bh } = importieren(bh, dez, { konto: "bank", datei: "ing2.csv", jetzt: T, appVersion: V }));
  const neu = zeile(bh, "Abschlag Strom Dez");
  const v = vorschlaege(bh, neu);
  assert.equal(v.vorlage.kategorie, "raum");
  assert.equal(entwurfAus(neu, v.vorlage).kategorie, "raum");
  // Umbuchung (privates Geld eingezahlt) als Vorlage
  const umb = entwurfAus({ id: "q", konto: "bank", betrag_cent: 5000, datum: "2026-11-01", name: "Ich", zweck: "" }, { richtung: "umbuchung", gegen: "privat" });
  assert.deepEqual([umb.richtung, umb.konto, umb.gegenkonto], ["umbuchung", "privat", "bank"]);
  const raus = entwurfAus({ id: "q", konto: "bank", betrag_cent: -5000, datum: "2026-11-01", name: "Ich", zweck: "" }, { richtung: "umbuchung", gegen: "privat" });
  assert.deepEqual([raus.konto, raus.gegenkonto], ["bank", "privat"]);
});

// ---------- Kontostand ----------

await test("Kontostand stimmt: Anfangsbestand + gebucht + offen = Saldo laut Bank, auch halb zugeordnet", async () => {
  let bh = await mitIng();
  const datei = bh.bankdateien[0];
  assert.equal(kontostand(bh, "bank", "2026-11-20"), null, "ohne Anfangsbestand kein Stand");
  bh = anfangsbestandSetzen(bh, "bank", datei.saldo_anfang, T, V);
  assert.equal(bh.protokoll.at(-1).was, "anfangsbestand");
  let a = abgleich(bh, "bank", datei.saldo_ende);
  assert.equal(a.stimmt, true);
  assert.equal(a.offenAnzahl, 4);
  // Drei Zeilen zuordnen (Test der Spezifikation)
  for (const [zweck, kat] of [["FBK", "zuschuss"], ["Abschlag", "raum"], ["Kaffee", "verpflegung"]]) {
    const z = zeile(bh, zweck);
    bh = await zeileBuchen(bh, z.id, { ...entwurfAus(z), kategorie: kat, ust_schluessel: "ku" }, T);
  }
  a = abgleich(bh, "bank", datei.saldo_ende);
  assert.equal(a.stimmt, true);
  assert.equal(a.offenAnzahl, 1);
  assert.equal(a.gebucht, 800000 - 8400 - 450);
  // Eine Buchung von Hand, die NICHT verknüpft ist, fällt auf.
  const extra = await buchen(bh, { richtung: "ausgabe", betrag_cent: 120000, zahlungsdatum: "2026-11-20", text: "doppelt", kategorie: "honorar_aus", konto: "bank", ust_schluessel: "ku" }, T);
  const b = abgleich(extra, "bank", datei.saldo_ende);
  assert.equal(b.stimmt, false);
  assert.equal(b.unterschied, 120000);
  // Buchungen vor dem Anfangsbestand zählen nicht.
  const frueh = await buchen(bh, { richtung: "einnahme", betrag_cent: 999, zahlungsdatum: "2026-10-01", text: "vorher", kategorie: "sonstige_ein", konto: "bank", ust_schluessel: "ku" }, T);
  assert.equal(abgleich(frueh, "bank", datei.saldo_ende).stimmt, true);
});

await test("Kontostand: zählt nach Bank-Datum; verknüpfte Buchung mit anderem Datum stört nicht; abweichend fällt auf", async () => {
  let bh = await mitIng();
  bh = anfangsbestandSetzen(bh, "bank", bh.bankdateien[0].saldo_anfang, T, V);
  const ende = bh.bankdateien[0].saldo_ende;
  // Kaffee (03.11.) von Hand schon am 01.11. gebucht – VOR dem Anfangsbestand – und verknüpft.
  bh = await buchen(bh, { richtung: "ausgabe", betrag_cent: 450, zahlungsdatum: "2026-11-01", text: "Kaffee", kategorie: "verpflegung", konto: "bank", ust_schluessel: "ku" }, T);
  const kaffee = zeile(bh, "Kaffee");
  bh = verknuepfen(bh, kaffee.id, 1, T, V);
  assert.equal(abgleich(bh, "bank", ende).stimmt, true);
  // Strom gebucht, dann mit falschem Betrag korrigiert -> abweichend und sichtbar falsch.
  const strom = zeile(bh, "Abschlag");
  bh = await zeileBuchen(bh, strom.id, { ...entwurfAus(strom), kategorie: "raum", ust_schluessel: "ku" }, T);
  assert.equal(abgleich(bh, "bank", ende).stimmt, true);
  const falsch = await korrigieren(bh, 2, { ...entwurfAus(strom), kategorie: "raum", ust_schluessel: "ku", betrag_cent: 8500 }, T);
  const a = abgleich(falsch, "bank", ende);
  assert.equal(a.stimmt, false);
  assert.equal(a.unterschied, 100);
});

await test("Umbuchung zwischen zwei importierten Konten: eine Buchung, an beiden Zeilen", async () => {
  let bh = leer();
  ({ bh } = importieren(bh, { art: "csv", zeilen: [{ datum: "2026-11-05", betrag_cent: -10000, name: "Ich", iban: "", zweck: "Bargeld" }] }, { konto: "bank", datei: "a", jetzt: T, appVersion: V }));
  ({ bh } = importieren(bh, { art: "csv", zeilen: [{ datum: "2026-11-05", betrag_cent: 10000, name: "Ich", iban: "", zweck: "Bargeld" }] }, { konto: "kasse", datei: "b", jetzt: T, appVersion: V }));
  const [ab, an] = bh.bankimporte;
  bh = await zeileBuchen(bh, ab.id, { ...entwurfAus(ab), richtung: "umbuchung", konto: "bank", gegenkonto: "kasse", kategorie: null }, T);
  assert.deepEqual(vorschlaege(bh, bh.bankimporte[1]).schonGebucht.map((s) => s.nr), [1]);
  bh = verknuepfen(bh, an.id, 1, T, V);
  assert.equal(status(bh, an).status, "verknuepft");
});

await test("Zeilen über 0,00 € werden weggelassen; ganz unlesbare Datei → Spaltenwahl", () => {
  const g = lies("ing.csv", utf8(ING.replace("03.11.2026;03.11.2026;Café Muster;Lastschrift;Kaffee;995,50;EUR;-4,50;EUR", "03.11.2026;03.11.2026;Bank;Info;Neue AGB;1.000,00;EUR;0,00;EUR")));
  assert.equal(g.zeilen.length, 3);
  assert.ok(g.warnungen.some((w) => w.includes("0,00 €")));
  const kaputt = "Datum;Betrag;Text\nheute;viel;x\ngestern;wenig;y\n";
  let fehler;
  try { lies("k.csv", utf8(kaputt)); } catch (e) { fehler = e; }
  assert.ok(fehler?.spaltenWahl);
  assert.throws(() => lies("k.csv", utf8(kaputt), { kopfzeile: 0, datum: 0, betrag: 1 }), /keine Zeile/);
});

await test("Anfangsbestand: Prüfung der Eingaben, Änderung mit alt → neu im Protokoll", () => {
  let bh = leer();
  assert.throws(() => anfangsbestandSetzen(bh, "bank", { datum: "x", cent: 1 }, T, V), /Tag/);
  assert.throws(() => anfangsbestandSetzen(bh, "bank", { datum: "2026-01-01", cent: NaN }, T, V), /Betrag/);
  bh = anfangsbestandSetzen(bh, "bank", { datum: "2026-01-01", cent: -5000 }, T, V);
  bh = anfangsbestandSetzen(bh, "bank", { datum: "2026-01-01", cent: 5000 }, T, V);
  const p = bh.protokoll.at(-1);
  assert.equal(p.alt, "01.01.2026: −50,00 €");
  assert.ok(p.neu.includes("50,00 €"));
});

// ---------- Archiv und ältere Buchhaltungen ----------

await test("Ältere Buchhaltung bekommt leere Listen; Archiv nimmt Zeilen, Verbindungen und Anfangsbestand mit", async () => {
  const alt = normalisieren({ name: "Alt", journal: [] });
  assert.deepEqual([alt.bankimporte, alt.bankdateien], [[], []]);
  let bh = await mitIng();
  bh = anfangsbestandSetzen(bh, "bank", { datum: "2026-11-03", cent: 100000 }, T, V);
  const z = zeile(bh, "FBK");
  bh = await zeileBuchen(bh, z.id, { ...entwurfAus(z), kategorie: "zuschuss", ust_schluessel: "ku" }, T);
  const json = JSON.parse(archivJson({ ...bh, beleg_schluessel: "geheim" }, { jetzt: T, appVersion: V, belegDateien: [] }));
  const zurueck = wiederherstellen({ bh: json.buchhaltung, info: { erstellt_am: T, buchungen: 1, belege: 0, pruefsumme: "x" } }, { jetzt: T, appVersion: V, schluessel: "neu" });
  assert.deepEqual(zurueck.bankimporte, bh.bankimporte);
  assert.deepEqual(zurueck.bankdateien, bh.bankdateien);
  assert.deepEqual(zurueck.konten.find((k) => k.id === "bank").anfangsbestand, { datum: "2026-11-03", cent: 100000 });
  assert.equal(status(zurueck, z).status, "gebucht");
  assert.equal(typeof archivPruefen, "function");
});

console.log(`\n${ok} Tests bestanden.`);
