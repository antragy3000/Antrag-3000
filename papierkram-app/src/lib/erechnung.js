// ============================================================
// E-Rechnungen lesbar machen: XRechnung (UBL und CII) und ZUGFeRD.
//
// Eine E-Rechnung ist eine XML-Datei – für Computer gemacht, für Menschen
// schwer lesbar. Hier werden die wichtigen Angaben herausgezogen
// (Absender, Nummer, Datum, Positionen, Steuer, Betrag, IBAN), damit die
// App sie als normale Rechnung anzeigen und Buchungswerte vorschlagen kann.
//
// Es gibt zwei Schreibweisen derselben Norm (EN 16931):
//  - UBL:  Wurzel <Invoice> oder <CreditNote>
//  - CII:  Wurzel <CrossIndustryInvoice> (auch in ZUGFeRD-PDFs eingebettet)
// Elemente werden nur über ihren Namen OHNE Präfix gesucht (cbc:ID -> ID),
// weil Absender die Präfixe frei wählen dürfen.
//
// Die Pfade sind an den offiziellen Mustern der KoSIT geprüft
// (tests/muster/, aus der XRechnung-Testsuite).
//
// WICHTIG: Lesen darf nie das Ablegen eines Belegs verhindern. Klappt es
// nicht, bleibt die Datei trotzdem sicher gespeichert – nur ohne Vorschlag.
// Gespeichert werden die gelesenen Werte nicht: Die Anzeige liest jedes Mal
// neu aus dem versiegelten Original.
//
// Baum-Format (unabhängig vom Parser):
//   { name: "Invoice", attrs: { schemeID: "VA" }, kinder: [...], text: "..." }
// Im Programm kommt der Baum aus dem eingebauten DOMParser (domZuBaum),
// in den Tests aus tests/mini-xml.mjs.
// ============================================================

// ---------- Baum-Helfer ----------
const kind = (n, name) => n?.kinder.find((k) => k.name === name) ?? null;
const kinder = (n, name) => n?.kinder.filter((k) => k.name === name) ?? [];
/** Knoten über einen Pfad "A/B/C" (jeweils erstes passendes Kind). */
const knoten = (n, pfad) => pfad.split("/").reduce((x, teil) => kind(x, teil), n);
/** Text eines Knotens (getrimmt) oder "". */
const t = (n, pfad = "") => {
  const k = pfad ? knoten(n, pfad) : n;
  return k ? k.text.trim() : "";
};

/** DOM-Element (aus DOMParser) -> Baum. */
export function domZuBaum(el) {
  const attrs = {};
  for (const a of el.attributes) attrs[a.localName] = a.value;
  const k = [];
  let text = "";
  for (const c of el.childNodes) {
    if (c.nodeType === 1) k.push(domZuBaum(c));
    else if (c.nodeType === 3 || c.nodeType === 4) text += c.nodeValue;
  }
  return { name: el.localName, attrs, kinder: k, text };
}

/**
 * XML-Text prüfen, bevor er gelesen wird. Abgelehnt wird alles mit
 * <!DOCTYPE …> – echte E-Rechnungen brauchen das nie, und es ist der
 * übliche Weg für Angriffe über XML ("Entity-Expansion").
 */
export function xmlZulaessig(text) {
  return typeof text === "string" && !/<!DOCTYPE/i.test(text);
}

// ---------- Beträge und Daten ----------

/**
 * XML-Betrag (immer mit Punkt, z. B. "336.9", "-12.5", "0.0465") -> Cent,
 * kaufmännisch gerundet. NICHT centLesen() aus geld.js verwenden: Das liest
 * "1.200" deutsch als 1.200 €, in XML bedeutet es 1,20 €.
 */
export function xmlCent(s) {
  const m = /^\s*([+-]?)(\d+)(?:\.(\d+))?\s*$/.exec(String(s ?? ""));
  if (!m) return null;
  const [, vz, ganz, bruch = ""] = m;
  const drei = (bruch + "000").slice(0, 3);
  let cent = Number(ganz) * 100 + Number(drei.slice(0, 2));
  if (Number(drei[2]) >= 5) cent += 1; // ab der halben Cent-Stelle aufrunden
  return vz === "-" ? -cent : cent;
}

/** "20160404" (CII-Format 102) oder "2016-04-04" -> "2016-04-04". */
function isoDatum(s) {
  const x = String(s ?? "").trim();
  if (/^\d{8}$/.test(x)) return `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(x)) return x.slice(0, 10);
  return "";
}

const zahl = (s) => (s === "" || s == null ? null : Number(s));

/** Häufige Einheiten-Codes (UN/ECE Rec. 20) in Alltagssprache. */
const EINHEITEN = {
  C62: "Stück", H87: "Stück", XPP: "Stück", EA: "Stück", HUR: "Std.", DAY: "Tag(e)", WEE: "Woche(n)",
  MON: "Monat(e)", ANN: "Jahr(e)", MIN: "Min.", KGM: "kg", GRM: "g", MTR: "m", MTK: "m²", LTR: "l",
  KMT: "km", LS: "pauschal", SET: "Set", P1: "%",
};
const einheit = (code) => EINHEITEN[code] ?? code ?? "";

/** Rechnungsart (UNTDID 1001) – nur die üblichen. */
const ARTEN = { 380: "Rechnung", 381: "Gutschrift", 384: "Korrigierte Rechnung", 389: "Gutschrift (Selbstfakturierung)", 326: "Teilrechnung", 875: "Teilrechnung (Bau)", 876: "Teilschlussrechnung", 877: "Schlussrechnung" };

/** "#ADU#Text" -> "Text" (Themen-Code vorn in UBL-Notizen weglassen). */
const notiz = (s) => s.replace(/^#[A-Z]{3}#/, "").trim();

// ---------- UBL ----------
function ublPartei(p) {
  const party = knoten(p, "Party");
  if (!party) return null;
  const steuer = kinder(party, "PartyTaxScheme").map((x) => ({ id: t(x, "CompanyID"), art: t(x, "TaxScheme/ID") }));
  return {
    name: t(party, "PartyLegalEntity/RegistrationName") || t(party, "PartyName/Name"),
    strasse: t(party, "PostalAddress/StreetName"),
    plz: t(party, "PostalAddress/PostalZone"),
    ort: t(party, "PostalAddress/CityName"),
    land: t(party, "PostalAddress/Country/IdentificationCode"),
    ust_id: steuer.find((s) => s.art === "VAT")?.id ?? "",
    steuernummer: steuer.find((s) => s.art !== "VAT")?.id ?? "",
    email: t(party, "Contact/ElectronicMail"),
  };
}

function ublLesen(w) {
  const gutschrift = w.name === "CreditNote";
  const zeilen = kinder(w, gutschrift ? "CreditNoteLine" : "InvoiceLine");
  const summe = kind(w, "LegalMonetaryTotal");
  return {
    format: "XRechnung (UBL)",
    art: ARTEN[t(w, gutschrift ? "CreditNoteTypeCode" : "InvoiceTypeCode")] ?? (gutschrift ? "Gutschrift" : "Rechnung"),
    nummer: t(w, "ID"),
    datum: isoDatum(t(w, "IssueDate")),
    faellig: isoDatum(t(w, "DueDate") || t(w, "PaymentMeans/PaymentDueDate")),
    waehrung: t(w, "DocumentCurrencyCode") || "EUR",
    lieferdatum: isoDatum(t(w, "Delivery/ActualDeliveryDate")),
    zeitraum: { von: isoDatum(t(w, "InvoicePeriod/StartDate")), bis: isoDatum(t(w, "InvoicePeriod/EndDate")) },
    verkaeufer: ublPartei(kind(w, "AccountingSupplierParty")),
    kaeufer: ublPartei(kind(w, "AccountingCustomerParty")),
    positionen: zeilen.map((z) => ({
      text: t(z, "Item/Name") || t(z, "Item/Description"),
      menge: zahl(t(z, gutschrift ? "CreditedQuantity" : "InvoicedQuantity")),
      einheit: einheit(knoten(z, gutschrift ? "CreditedQuantity" : "InvoicedQuantity")?.attrs.unitCode),
      einzelpreis_cent: xmlCent(t(z, "Price/PriceAmount")),
      netto_cent: xmlCent(t(z, "LineExtensionAmount")),
      satz: zahl(t(z, "Item/ClassifiedTaxCategory/Percent")),
    })),
    steuern: kinder(kind(w, "TaxTotal"), "TaxSubtotal").map((s) => ({
      kategorie: t(s, "TaxCategory/ID"),
      satz: zahl(t(s, "TaxCategory/Percent")) ?? 0,
      basis_cent: xmlCent(t(s, "TaxableAmount")),
      betrag_cent: xmlCent(t(s, "TaxAmount")),
      grund: t(s, "TaxCategory/TaxExemptionReason"),
    })),
    netto_cent: xmlCent(t(summe, "TaxExclusiveAmount")),
    steuer_cent: xmlCent(t(w, "TaxTotal/TaxAmount")),
    brutto_cent: xmlCent(t(summe, "TaxInclusiveAmount")),
    zahlbetrag_cent: xmlCent(t(summe, "PayableAmount")),
    iban: t(w, "PaymentMeans/PayeeFinancialAccount/ID"),
    zahlungsbedingungen: t(w, "PaymentTerms/Note"),
    notizen: kinder(w, "Note").map((n) => notiz(t(n))).filter(Boolean),
  };
}

// ---------- CII (auch ZUGFeRD / Factur-X) ----------
function ciiPartei(p) {
  if (!p) return null;
  const steuer = kinder(p, "SpecifiedTaxRegistration").map((x) => ({ id: t(x, "ID"), art: kind(x, "ID")?.attrs.schemeID }));
  return {
    name: t(p, "Name"),
    strasse: t(p, "PostalTradeAddress/LineOne"),
    plz: t(p, "PostalTradeAddress/PostcodeCode"),
    ort: t(p, "PostalTradeAddress/CityName"),
    land: t(p, "PostalTradeAddress/CountryID"),
    ust_id: steuer.find((s) => s.art === "VA")?.id ?? "",
    steuernummer: steuer.find((s) => s.art === "FC")?.id ?? "",
    email: t(p, "DefinedTradeContact/EmailURIUniversalCommunication/URIID") || t(p, "URIUniversalCommunication/URIID"),
  };
}

function ciiLesen(w) {
  const dok = kind(w, "ExchangedDocument");
  const tx = kind(w, "SupplyChainTradeTransaction");
  const abmachung = kind(tx, "ApplicableHeaderTradeAgreement");
  const abrechnung = kind(tx, "ApplicableHeaderTradeSettlement");
  const summe = kind(abrechnung, "SpecifiedTradeSettlementHeaderMonetarySummation");
  const bed = kind(abrechnung, "SpecifiedTradePaymentTerms");
  return {
    format: "XRechnung / ZUGFeRD (CII)",
    art: ARTEN[t(dok, "TypeCode")] ?? "Rechnung",
    nummer: t(dok, "ID"),
    datum: isoDatum(t(dok, "IssueDateTime/DateTimeString")),
    faellig: isoDatum(t(bed, "DueDateDateTime/DateTimeString")),
    waehrung: t(abrechnung, "InvoiceCurrencyCode") || "EUR",
    lieferdatum: isoDatum(t(tx, "ApplicableHeaderTradeDelivery/ActualDeliverySupplyChainEvent/OccurrenceDateTime/DateTimeString")),
    zeitraum: {
      von: isoDatum(t(abrechnung, "BillingSpecifiedPeriod/StartDateTime/DateTimeString")),
      bis: isoDatum(t(abrechnung, "BillingSpecifiedPeriod/EndDateTime/DateTimeString")),
    },
    verkaeufer: ciiPartei(kind(abmachung, "SellerTradeParty")),
    kaeufer: ciiPartei(kind(abmachung, "BuyerTradeParty")),
    positionen: kinder(tx, "IncludedSupplyChainTradeLineItem").map((z) => ({
      text: t(z, "SpecifiedTradeProduct/Name") || t(z, "SpecifiedTradeProduct/Description"),
      menge: zahl(t(z, "SpecifiedLineTradeDelivery/BilledQuantity")),
      einheit: einheit(knoten(z, "SpecifiedLineTradeDelivery/BilledQuantity")?.attrs.unitCode),
      einzelpreis_cent: xmlCent(t(z, "SpecifiedLineTradeAgreement/NetPriceProductTradePrice/ChargeAmount")),
      netto_cent: xmlCent(t(z, "SpecifiedLineTradeSettlement/SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount")),
      satz: zahl(t(z, "SpecifiedLineTradeSettlement/ApplicableTradeTax/RateApplicablePercent")),
    })),
    steuern: kinder(abrechnung, "ApplicableTradeTax").map((s) => ({
      kategorie: t(s, "CategoryCode"),
      satz: zahl(t(s, "RateApplicablePercent")) ?? 0,
      basis_cent: xmlCent(t(s, "BasisAmount")),
      betrag_cent: xmlCent(t(s, "CalculatedAmount")),
      grund: t(s, "ExemptionReason"),
    })),
    netto_cent: xmlCent(t(summe, "TaxBasisTotalAmount")),
    // Es kann zwei TaxTotalAmount geben (Rechnungs- und Buchungswährung) – die erste nehmen.
    steuer_cent: xmlCent(t(summe, "TaxTotalAmount")),
    brutto_cent: xmlCent(t(summe, "GrandTotalAmount")),
    zahlbetrag_cent: xmlCent(t(summe, "DuePayableAmount")),
    iban: t(abrechnung, "SpecifiedTradeSettlementPaymentMeans/PayeePartyCreditorFinancialAccount/IBANID"),
    zahlungsbedingungen: t(bed, "Description"),
    notizen: kinder(dok, "IncludedNote").map((n) => t(n, "Content")).filter(Boolean),
  };
}

/**
 * Baum einer E-Rechnung lesen. Gibt null zurück, wenn die Wurzel keine
 * E-Rechnung ist (z. B. eine andere XML-Datei).
 */
export function erechnungAusBaum(wurzel) {
  if (!wurzel) return null;
  if (wurzel.name === "Invoice" || wurzel.name === "CreditNote") return ublLesen(wurzel);
  if (wurzel.name === "CrossIndustryInvoice") return ciiLesen(wurzel);
  return null;
}

/** Im Programmfenster: XML-Text -> lesbare Rechnung (oder null). */
export function erechnungAusText(text) {
  if (!xmlZulaessig(text)) return null;
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return null;
  return erechnungAusBaum(domZuBaum(doc.documentElement));
}

// ---------- ZUGFeRD: eingebettete XML in einer PDF finden ----------

const ascii = new TextDecoder("latin1");

/**
 * Sucht in einer PDF die eingebettete E-Rechnung (ZUGFeRD/Factur-X) und
 * gibt ihren XML-Text zurück, sonst null.
 * Vorgehen: alle Datenblöcke ("stream … endstream") prüfen, deren
 * Beschreibung "/EmbeddedFile" enthält; gepackte Blöcke (FlateDecode) mit
 * der eingebauten DecompressionStream entpacken.
 */
export async function pdfXmlFinden(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const text = ascii.decode(b); // 1 Byte = 1 Zeichen, Positionen stimmen überein
  let pos = 0;
  while ((pos = text.indexOf("/EmbeddedFile", pos)) !== -1) {
    const dictAnfang = text.lastIndexOf("obj", pos);
    const streamPos = text.indexOf("stream", pos);
    pos += 13;
    if (dictAnfang === -1 || streamPos === -1) continue;
    const dict = text.slice(dictAnfang, streamPos);
    if (!/\/Type\s*\/EmbeddedFile\b/.test(dict)) continue;
    let start = streamPos + 6;
    if (text[start] === "\r") start++;
    if (text[start] === "\n") start++;
    // Länge direkt angegeben ("/Length 2136") – oder als Verweis auf ein
    // anderes Objekt ("/Length 12 0 R"), dann bis "endstream" lesen und das
    // Zeilenende davor abschneiden.
    const laenge = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(dict);
    let ende = laenge ? start + Number(laenge[1]) : text.indexOf("endstream", start);
    if (!laenge && ende > start) {
      if (text[ende - 1] === "\n") ende--;
      if (text[ende - 1] === "\r") ende--;
    }
    if (ende <= start || ende > b.length) continue;
    let daten = b.subarray(start, ende);
    try {
      if (/\/FlateDecode/.test(dict)) daten = await entpacken(daten);
      const xml = new TextDecoder("utf-8").decode(daten).replace(/^﻿/, "");
      if (/CrossIndustryInvoice|<(\w+:)?Invoice\b|<(\w+:)?CreditNote\b/.test(xml)) return xml;
    } catch { /* nächsten Block versuchen */ }
  }
  return null;
}

/**
 * FlateDecode entpacken. Manche Programme hängen hinter die gepackten Daten
 * noch ein paar Bytes; der eingebaute Entpacker meldet das am Ende als
 * Fehler, obwohl alles schon entpackt ist. Darum wird Stück für Stück
 * gesammelt und nur aufgegeben, wenn gar nichts herauskam.
 */
async function entpacken(daten) {
  const leser = new Blob([daten]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const teile = [];
  try {
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      teile.push(value);
    }
  } catch (e) {
    if (!teile.length) throw e;
  }
  const raus = new Uint8Array(teile.reduce((s, t) => s + t.length, 0));
  let pos = 0;
  for (const t of teile) { raus.set(t, pos); pos += t.length; }
  return raus;
}

// ---------- Buchungsvorschlag ----------

/**
 * Schlägt Buchungswerte aus einer gelesenen Rechnung vor. `bh` entscheidet
 * über Einnahme/Ausgabe (stehen wir als Verkäufer drauf?) und über den
 * Umsatzsteuer-Schlüssel. Alles bleibt ein VORSCHLAG zum Prüfen.
 */
export function buchungsVorschlag(r, bh) {
  const eigener = String(bh.stammdaten?.name || bh.name || "").trim().toLowerCase();
  const wirSindVerkaeufer = eigener && r.verkaeufer?.name?.trim().toLowerCase() === eigener;
  const partner = wirSindVerkaeufer ? r.kaeufer?.name : r.verkaeufer?.name;
  const betrag = r.zahlbetrag_cent ?? r.brutto_cent;
  const v = {
    richtung: wirSindVerkaeufer ? "einnahme" : "ausgabe",
    betrag_cent: betrag != null ? Math.abs(betrag) : null,
    belegdatum: r.datum || "",
    text: [partner, r.nummer && `${r.art} ${r.nummer}`].filter(Boolean).join(" – "),
    hinweise: [],
  };
  if (r.waehrung && r.waehrung !== "EUR") v.hinweise.push(`Die Rechnung ist in ${r.waehrung}, nicht in Euro – bitte den Betrag in Euro eintragen.`);
  if (r.art.startsWith("Gutschrift")) v.hinweise.push("Das ist eine Gutschrift – bitte prüfen, ob Einnahme oder Ausgabe passt.");
  if (bh.ust?.art === "regel") {
    const saetze = [...new Set(r.steuern.map((s) => (s.kategorie === "S" ? String(s.satz) : "0")))];
    if (saetze.length === 1 && ["19", "7", "0"].includes(saetze[0])) v.ust_schluessel = saetze[0];
    else if (saetze.length > 1) v.hinweise.push("Die Rechnung hat mehrere Steuersätze. Aufteilen kommt mit der Umsatzsteuer-Etappe – bis dahin bitte den überwiegenden Satz wählen.");
  }
  return v;
}
