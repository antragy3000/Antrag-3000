// Tests für das Lesen von E-Rechnungen (node tests/erechnung-test.mjs).
// Grundlage sind die offiziellen Muster der KoSIT (XRechnung-Testsuite,
// Apache-2.0) in tests/muster/ – einmal als UBL, einmal als CII.
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import assert from "node:assert/strict";
import { xmlLesen } from "./mini-xml.mjs";
import { erechnungAusBaum, xmlCent, xmlZulaessig, pdfXmlFinden, buchungsVorschlag } from "../src/lib/erechnung.js";

const muster = (n) => readFileSync(new URL(`./muster/${n}`, import.meta.url), "utf8");
const UBL = muster("01.01a-INVOICE_ubl.xml");
const CII = muster("01.01a-INVOICE_uncefact.xml");

let ok = 0;
async function test(name, fn) {
  try {
    await fn();
    ok++;
    console.log("✓", name);
  } catch (e) {
    console.error("✗", name, "\n ", e.message);
    process.exitCode = 1;
  }
}

function gemeinsamPruefen(r) {
  assert.equal(r.nummer, "123456XX");
  assert.equal(r.datum, "2016-04-04");
  assert.equal(r.waehrung, "EUR");
  assert.equal(r.art, "Rechnung");
  assert.equal(r.netto_cent, 31486);
  assert.equal(r.steuer_cent, 2204);
  assert.equal(r.brutto_cent, 33690);
  assert.equal(r.zahlbetrag_cent, 33690);
  assert.equal(r.iban, "DE79000000001234567890");
  assert.equal(r.steuern.length, 1);
  assert.equal(r.steuern[0].satz, 7);
  assert.equal(r.steuern[0].basis_cent, 31486);
  assert.equal(r.steuern[0].betrag_cent, 2204);
  assert.equal(r.positionen.length, 2);
  assert.equal(r.positionen[0].netto_cent, 28879);
  assert.equal(r.positionen[1].netto_cent, 2607);
  assert.match(r.positionen[1].text, /Porto/);
  assert.equal(r.verkaeufer.name, "[Seller name]");
  assert.ok(r.verkaeufer.ust_id.includes("123456789"));
  // Summe der Positionen = Netto
  assert.equal(r.positionen.reduce((s, p) => s + p.netto_cent, 0), r.netto_cent);
}

await test("XRechnung UBL wird gelesen", () => {
  const r = erechnungAusBaum(xmlLesen(UBL));
  assert.equal(r.format, "XRechnung (UBL)");
  gemeinsamPruefen(r);
  for (const n of r.notizen) assert.ok(!n.startsWith("#"), "Themen-Code muss weg sein: " + n);
});

await test("XRechnung CII wird gelesen (gleiche Werte wie UBL)", () => {
  const r = erechnungAusBaum(xmlLesen(CII));
  assert.equal(r.format, "XRechnung / ZUGFeRD (CII)");
  gemeinsamPruefen(r);
});

await test("Andere XML-Datei ist keine E-Rechnung", () => {
  assert.equal(erechnungAusBaum(xmlLesen("<Brief><An>Jemand</An></Brief>")), null);
  assert.equal(erechnungAusBaum(null), null);
});

await test("XML-Beträge: Punkt ist Dezimaltrenner, gerundet auf Cent", () => {
  assert.equal(xmlCent("336.9"), 33690);
  assert.equal(xmlCent("1.200"), 120); // NICHT 1200 € wie deutsch gelesen
  assert.equal(xmlCent("100"), 10000);
  assert.equal(xmlCent("0.005"), 1);
  assert.equal(xmlCent("0.0049"), 0);
  assert.equal(xmlCent("-12.50"), -1250);
  assert.equal(xmlCent(" 7.00 "), 700);
  assert.equal(xmlCent("1,20"), null);
  assert.equal(xmlCent(""), null);
  assert.equal(xmlCent(undefined), null);
});

await test("DOCTYPE wird abgelehnt (Schutz vor XML-Angriffen)", () => {
  assert.equal(xmlZulaessig(UBL), true);
  assert.equal(xmlZulaessig('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><Invoice/>'), false);
  assert.equal(xmlZulaessig("<!doctype html><html/>"), false);
  assert.equal(xmlZulaessig(null), false);
});

await test("Gutschrift (UBL CreditNote) wird erkannt", () => {
  const xml = `<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2" xmlns:cbc="x" xmlns:cac="y">
    <cbc:ID>G-7</cbc:ID><cbc:IssueDate>2026-03-01</cbc:IssueDate><cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>
    <cac:LegalMonetaryTotal><cbc:PayableAmount currencyID="EUR">50.00</cbc:PayableAmount></cac:LegalMonetaryTotal>
    <cac:CreditNoteLine><cbc:CreditedQuantity unitCode="C62">1</cbc:CreditedQuantity><cbc:LineExtensionAmount>50</cbc:LineExtensionAmount>
      <cac:Item><cbc:Name>Rückerstattung</cbc:Name></cac:Item></cac:CreditNoteLine>
  </CreditNote>`;
  const r = erechnungAusBaum(xmlLesen(xml));
  assert.equal(r.art, "Gutschrift");
  assert.equal(r.zahlbetrag_cent, 5000);
  assert.equal(r.positionen[0].text, "Rückerstattung");
  assert.equal(r.positionen[0].einheit, "Stück");
});

await test("Buchungsvorschlag: fremde Rechnung = Ausgabe, 7 % bei Regelbesteuerung", () => {
  const r = erechnungAusBaum(xmlLesen(UBL));
  const regel = { name: "Atelier X", stammdaten: { name: "Atelier X" }, ust: { art: "regel" } };
  const v = buchungsVorschlag(r, regel);
  assert.equal(v.richtung, "ausgabe");
  assert.equal(v.betrag_cent, 33690);
  assert.equal(v.belegdatum, "2016-04-04");
  assert.equal(v.ust_schluessel, "7");
  assert.match(v.text, /\[Seller name\]/);
  assert.match(v.text, /123456XX/);
  const klein = { name: "Atelier X", stammdaten: {}, ust: { art: "klein" } };
  assert.equal(buchungsVorschlag(r, klein).ust_schluessel, undefined);
});

await test("Buchungsvorschlag: eigene Rechnung = Einnahme", () => {
  const r = erechnungAusBaum(xmlLesen(UBL));
  const v = buchungsVorschlag(r, { name: "egal", stammdaten: { name: "[Seller name]" }, ust: { art: "klein" } });
  assert.equal(v.richtung, "einnahme");
  assert.match(v.text, /\[Buyer name\]|Buyer/);
});

// Eine kleine PDF bauen, in der die CII-Rechnung als (gepackte) Anlage steckt –
// so wie es ZUGFeRD/Factur-X vorsieht.
function pdfMitAnlage(xml, packen) {
  const daten = packen ? deflateSync(Buffer.from(xml, "utf8")) : Buffer.from(xml, "utf8");
  const kopf = `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n5 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml ${packen ? "/Filter /FlateDecode " : ""}/Length ${daten.length} >>\nstream\n`;
  return new Uint8Array(Buffer.concat([Buffer.from(kopf, "latin1"), daten, Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1")]));
}

await test("ZUGFeRD: gepackte XML in PDF wird gefunden", async () => {
  const xml = await pdfXmlFinden(pdfMitAnlage(CII, true));
  assert.ok(xml, "nichts gefunden");
  gemeinsamPruefen(erechnungAusBaum(xmlLesen(xml)));
});

await test("ZUGFeRD: ungepackte XML in PDF wird gefunden", async () => {
  const xml = await pdfXmlFinden(pdfMitAnlage(CII, false));
  assert.ok(xml?.includes("CrossIndustryInvoice"));
});

await test("ZUGFeRD: Länge als Verweis (12 0 R) und Windows-Zeilenenden", async () => {
  const daten = deflateSync(Buffer.from(CII, "utf8"));
  const kopf = "%PDF-1.7\r\n5 0 obj\r\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length 12 0 R >>\r\nstream\r\n";
  const pdf = Buffer.concat([Buffer.from(kopf, "latin1"), daten, Buffer.from(`\r\nendstream\r\nendobj\r\n12 0 obj\r\n${daten.length}\r\nendobj\r\n%%EOF`, "latin1")]);
  const xml = await pdfXmlFinden(new Uint8Array(pdf));
  assert.ok(xml, "nichts gefunden");
  gemeinsamPruefen(erechnungAusBaum(xmlLesen(xml)));
});

await test("ZUGFeRD: überzählige Bytes hinter den gepackten Daten schaden nicht", async () => {
  const daten = Buffer.concat([deflateSync(Buffer.from(CII, "utf8")), Buffer.from("\n\n")]);
  const kopf = `%PDF-1.7\n5 0 obj\n<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${daten.length} >>\nstream\n`;
  const pdf = Buffer.concat([Buffer.from(kopf, "latin1"), daten, Buffer.from("\nendstream\nendobj\n%%EOF", "latin1")]);
  assert.ok((await pdfXmlFinden(new Uint8Array(pdf)))?.includes("CrossIndustryInvoice"));
});

await test("Normale PDF ohne Anlage: null, kein Fehler", async () => {
  const pdf = new Uint8Array(Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF", "latin1"));
  assert.equal(await pdfXmlFinden(pdf), null);
  assert.equal(await pdfXmlFinden(new Uint8Array([1, 2, 3])), null);
});

console.log(`\n${ok} Tests bestanden.`);
