// Prüft das Rechnungen-Schreiben (src/lib/rechnungen.js): Summen, Nummern,
// Pflichtangaben nach § 14 UStG / § 33 / § 34a UStDV, E-Rechnungs-Übergang
// (§ 27 Abs. 38), Fertigstellen und Adressbuch. Aufruf: npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen } from "../src/lib/journal.js";
import {
  mengeLesen, mengeText, summen, naechsteNummer, startnummerSetzen, rechnungPruefen, entwurfAnlegen, entwurfAendern,
  entwurfLoeschen, fertigVorbereiten, fertigEintragen, rechnungDok, leistungText, plusTage, alsVorlage,
  adresseAnlegen, adresseAendern, adresseLoeschen, neuFuersAdressbuch, adressenSuchen, alsEmpfaenger, rechnungsListe,
} from "../src/lib/rechnungen.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-28T10:00:00.000Z";
const HEUTE = "2026-11-28";
const ICH = { name: "Mira Muster", strasse: "Atelierweg 5", plz: "10115", ort: "Berlin", email: "mira@beispiel.de", steuernummer: "12/345/67890", iban: "DE02120300000000202051" };
const THEATER = { name: "Theater Beispiel gGmbH", zusatz: "", strasse: "Bühnenweg 2", plz: "54321", ort: "Beispielstadt", art: "unternehmen" };
const POS = (einzel_cent, menge_milli = 1000, text = "Lesung") => ({ text, menge_milli, einheit: "", einzel_cent });

function bhMit(art = "regel", stammdaten = {}) {
  const bh = neueBuchhaltung({ name: "Atelier Muster" }, T, "0.1.0");
  return normalisieren({ ...bh, ust: { ...bh.ust, art }, stammdaten: { ...bh.stammdaten, ...ICH, ...stammdaten } });
}
const entwurf = (bh, d = {}) => entwurfAnlegen(bh, {
  titel: "Lesung", datum: "2026-11-28", leistung: { von: "2026-11-14" }, empfaenger: THEATER,
  ust_schluessel: bh.ust.art === "regel" ? "7" : "ku", positionen: [POS(45000)], ...d,
}, T);
const BELEG = (id = "b-1") => ({ id, name: "Rechnung.pdf", art: "pdf", typ: "application/pdf", groesse: 1000, sha256: "ab".repeat(32) });
function fertig(bh, id, beleg = BELEG(`b-${id}`)) {
  const v = fertigVorbereiten(bh, id, HEUTE);
  return fertigEintragen(bh, id, v, beleg, T, "0.1.0");
}

await test("Menge und Summen: Steuer auf die Summe, kaufmännisch gerundet", () => {
  assert.equal(mengeLesen("1,5"), 1500);
  assert.equal(mengeLesen("2"), 2000);
  assert.equal(mengeLesen("0,125"), 125);
  assert.equal(mengeLesen("0"), null);
  assert.equal(mengeLesen("1,2345"), null);
  assert.equal(mengeText(2500), "2,5");
  // 450,00 + 89,60 + 2,5 × 40,00 = 639,60 netto; 7 % = 44,772 -> 44,77
  const r = { ust_schluessel: "7", positionen: [POS(45000), POS(8960), POS(4000, 2500)] };
  assert.deepEqual(summen(r), { netto: 63960, steuer: 4477, brutto: 68437, satz: 7 });
  assert.deepEqual(summen({ ...r, ust_schluessel: "19" }), { netto: 63960, steuer: 12152, brutto: 76112, satz: 19 }); // 121,524
  assert.deepEqual(summen({ ...r, ust_schluessel: "ku" }), { netto: 63960, steuer: 0, brutto: 63960, satz: 0 });
  // Menge × Preis mit halbem Cent: 3 × 0,333 € geht nicht -> 0,125 × 1,00 € = 0,125 -> 0,13
  assert.equal(summen({ ust_schluessel: "ku", positionen: [POS(100, 125)] }).brutto, 13);
});

await test("Leistungszeitpunkt: Tag, Zeitraum oder Monat (§ 31 Abs. 4 UStDV); Fälligkeit", () => {
  assert.equal(leistungText({ von: "2026-11-14" }), "14.11.2026");
  assert.equal(leistungText({ von: "2026-11-01", bis: "2026-11-15" }), "01.11.2026 bis 15.11.2026");
  assert.equal(leistungText({ von: "2026-11" }), "November 2026");
  assert.equal(plusTage("2026-12-20", 14), "2027-01-03");
});

await test("Nummern: 2026-001 fortlaufend, je Jahr neu, Startnummer nur nach oben (mit Protokoll)", () => {
  let bh = bhMit();
  assert.equal(naechsteNummer(bh, 2026), "2026-001");
  bh = startnummerSetzen(bh, 2026, 7, T, "0.1.0").bh;
  assert.equal(naechsteNummer(bh, 2026), "2026-007");
  assert.equal(naechsteNummer(bh, 2027), "2027-001");
  let r = entwurf(bh); bh = fertig(r.bh, r.rechnung.id).bh;
  assert.equal(bh.rechnungen[0].nummer, "2026-007");
  r = entwurf(bh); bh = fertig(r.bh, r.rechnung.id).bh;
  assert.equal(bh.rechnungen[1].nummer, "2026-008");
  assert.throws(() => startnummerSetzen(bh, 2026, 8, T, "0.1.0"), (e) => /2026-008/.test(e.fehler?.start));
  bh = startnummerSetzen(bh, 2026, 20, T, "0.1.0").bh;
  assert.equal(naechsteNummer(bh, 2026), "2026-020");
  const p = bh.protokoll.filter((x) => x.was === "rechnung_nummer_start");
  assert.deepEqual(p.map((x) => x.neu), ["2026: ab 7", "2026: ab 20"]);
  // Rechnung vom 2.1.2027 beginnt wieder bei 001
  r = entwurf(bh, { datum: "2027-01-02", leistung: { von: "2026-12" } }); bh = fertig(r.bh, r.rechnung.id).bh;
  assert.equal(bh.rechnungen.at(-1).nummer, "2027-001");
});

await test("Pflichtangaben mit Umsatzsteuer (§ 14 Abs. 4): Absender, Steuernummer, Empfänger, Leistungsdatum, Positionen", () => {
  const bh = bhMit("regel", { name: "", strasse: "", steuernummer: "" });
  const { rechnung: r } = entwurf(bh, { empfaenger: { ...THEATER, strasse: "" }, leistung: { von: "" }, positionen: [{ text: "", menge_milli: null, einheit: "", einzel_cent: 45000 }] });
  const p = rechnungPruefen(bh, r, HEUTE);
  assert.equal(p.profil, "regel");
  assert.deepEqual(Object.keys(p.fehler).sort(), ["absender", "empfaenger.anschrift", "leistung", "pos.0.menge", "pos.0.text", "steuernummer"]);
  // vollständig: keine Fehler
  const gut = bhMit("regel");
  assert.deepEqual(rechnungPruefen(gut, entwurf(gut).rechnung, HEUTE).fehler, {});
  // USt-IdNr. statt Steuernummer genügt (§ 14 Abs. 4 Nr. 2)
  const id = bhMit("regel", { steuernummer: "", ust_id: "DE123456789" });
  assert.deepEqual(rechnungPruefen(id, entwurf(id).rechnung, HEUTE).fehler, {});
});

await test("Kleinunternehmer:in (§ 34a UStDV): nie Steuer ausweisen (§ 14c), Leistungsdatum nur empfohlen", () => {
  const bh = bhMit("ku");
  const mit19 = rechnungPruefen(bh, entwurf(bh, { ust_schluessel: "19" }).rechnung, HEUTE);
  assert.match(mit19.fehler.ust_schluessel, /§ 14c/);
  const ohneDatum = rechnungPruefen(bh, entwurf(bh, { leistung: { von: "" } }).rechnung, HEUTE);
  assert.equal(ohneDatum.profil, "ku");
  assert.deepEqual(ohneDatum.fehler, {});
  assert.ok(ohneDatum.warnungen.some((w) => /Leistungsdatum/.test(w)));
  // Wer über der Grenze ist, wird gewarnt
});

await test("Kleinunternehmer:in über der Grenze: Warnung vor dem Schicken", async () => {
  let bh = bhMit("ku");
  bh = normalisieren({ ...bh, ust: { ...bh.ust, vorjahr_jahr: 2025, vorjahr_cent: 3_000_000 } });
  const p = rechnungPruefen(bh, entwurf(bh).rechnung, HEUTE);
  assert.ok(p.warnungen.some((w) => /Kleinunternehmer-Grenze/.test(w)), JSON.stringify(p.warnungen));
  let ok = bhMit("ku");
  ok = await buchen(ok, { richtung: "einnahme", betrag_cent: 100000, ust_schluessel: "ku", zahlungsdatum: "2026-03-01", belegdatum: null, text: "Honorar", kategorie: "honorar_ein", konto: "bank" }, T);
  assert.ok(!rechnungPruefen(ok, entwurf(ok).rechnung, HEUTE).warnungen.some((w) => /Grenze/.test(w)));
});

await test("Kleinbetrag bis 250 € (§ 33 UStDV): ohne Empfänger und Steuernummer erlaubt", () => {
  const bh = bhMit("regel", { steuernummer: "" });
  const { rechnung: r } = entwurf(bh, { empfaenger: { name: "", strasse: "", plz: "", ort: "", art: "privat" }, leistung: { von: "" }, positionen: [POS(23364)] }); // 233,64 + 7 % = 249,99
  const p = rechnungPruefen(bh, r, HEUTE);
  assert.equal(p.profil, "klein");
  assert.deepEqual(p.fehler, {});
  // 250,01 € ist kein Kleinbetrag mehr
  const gross = rechnungPruefen(bh, { ...r, positionen: [POS(23366)] }, HEUTE);
  assert.equal(gross.profil, "regel");
  assert.ok(gross.fehler.steuernummer && gross.fehler["empfaenger.name"] && gross.fehler.leistung);
});

await test("E-Rechnung (§ 27 Abs. 38): 2026 frei, 2027 Warnung, ab 2028 Pflicht – nicht für KU, Privatleute, § 4 Nr. 20, Kleinbeträge", () => {
  const bh = bhMit("regel");
  const pr = (d) => rechnungPruefen(bh, entwurf(bh, d).rechnung, HEUTE);
  assert.ok(!pr({}).warnungen.some((w) => /E-Rechnung/.test(w)));
  const p27 = pr({ datum: "2027-01-10", leistung: { von: "2027-01-05" } });
  assert.deepEqual(p27.fehler, {});
  assert.ok(p27.warnungen.some((w) => /einverstanden/.test(w)));
  const p28 = pr({ datum: "2028-01-10", leistung: { von: "2028-01-05" } });
  assert.match(p28.fehler.e_rechnung, /E-Rechnung Pflicht/);
  // maßgeblich ist das Jahr der Leistung: Leistung Dezember 2026, Rechnung 2027 -> noch frei
  assert.ok(!pr({ datum: "2027-01-10", leistung: { von: "2026-12-20" } }).warnungen.some((w) => /E-Rechnung/.test(w)));
  assert.equal(pr({ datum: "2028-01-10", leistung: { von: "2028-01-05" }, empfaenger: { ...THEATER, art: "privat" } }).fehler.e_rechnung, undefined);
  assert.equal(pr({ datum: "2028-01-10", leistung: { von: "2028-01-05" }, ust_schluessel: "frei" }).fehler.e_rechnung, undefined);
  assert.equal(pr({ datum: "2028-01-10", leistung: { von: "2028-01-05" }, positionen: [POS(20000)] }).fehler.e_rechnung, undefined);
  const ku = bhMit("ku");
  assert.deepEqual(rechnungPruefen(ku, entwurf(ku, { datum: "2028-01-10", leistung: { von: "2028-01-05" } }).rechnung, HEUTE).fehler, {});
  // Behörde: Hinweis auf XRechnung; Ausland mit Steuer: (noch) nicht möglich
  assert.ok(pr({ empfaenger: { ...THEATER, art: "oeffentlich" } }).warnungen.some((w) => /XRechnung/.test(w)));
  assert.match(pr({ empfaenger: { ...THEATER, plz: "8001", ort: "Zürich", land: "Schweiz", art: "ausland" } }).fehler["empfaenger.art"], /Ausland/);
});

await test("Fertigstellen: Nummer, versiegeltes PDF als Beleg, Protokoll; danach unveränderlich", () => {
  let bh = bhMit("regel");
  const r = entwurf(bh);
  bh = r.bh;
  // ohne versiegeltes PDF keine fertige Rechnung, keine Nummer verbraucht
  const v = fertigVorbereiten(bh, r.rechnung.id, HEUTE);
  assert.throws(() => fertigEintragen(bh, r.rechnung.id, v, null, T, "0.1.0"), /versiegeltes PDF/);
  assert.equal(naechsteNummer(bh, 2026), "2026-001");
  const f = fertigEintragen(bh, r.rechnung.id, v, BELEG("b-7"), T, "0.1.0");
  bh = f.bh;
  assert.equal(f.rechnung.nummer, "2026-001");
  assert.equal(f.rechnung.beleg_id, "b-7");
  assert.deepEqual(f.rechnung.absender.name, "Mira Muster");
  assert.deepEqual(f.rechnung.summen, { netto: 45000, steuer: 3150, brutto: 48150, satz: 7 });
  assert.equal(bh.belege.at(-1).rechnung, "2026-001");
  assert.match(bh.protokoll.at(-1).neu, /^2026-001 vom 28\.11\.2026 an Theater Beispiel gGmbH, 481,50/);
  // Schnappschuss: spätere Änderung der Stammdaten ändert die Rechnung nicht
  const s = normalisieren({ ...bh, stammdaten: { ...bh.stammdaten, name: "Neuer Name" } });
  assert.equal(s.rechnungen[0].absender.name, "Mira Muster");
  assert.throws(() => entwurfAendern(bh, r.rechnung.id, { titel: "x" }), /fertig/);
  assert.throws(() => entwurfLoeschen(bh, r.rechnung.id), /fertig/);
  assert.throws(() => fertigVorbereiten(bh, r.rechnung.id, HEUTE), /schon fertig/);
});

await test("Zwei Rechnungen gleichzeitig: veraltete Nummer wird abgelehnt", () => {
  let bh = bhMit("regel");
  const a = entwurf(bh); bh = a.bh;
  const b = entwurf(bh); bh = b.bh;
  const va = fertigVorbereiten(bh, a.rechnung.id, HEUTE);
  const vb = fertigVorbereiten(bh, b.rechnung.id, HEUTE); // beide meinen 2026-001
  bh = fertigEintragen(bh, a.rechnung.id, va, BELEG("b-a"), T, "0.1.0").bh;
  assert.throws(() => fertigEintragen(bh, b.rechnung.id, vb, BELEG("b-b"), T, "0.1.0"), /inzwischen vergeben/);
});

await test("Fehlende Pflichtangaben verhindern das Fertigstellen", () => {
  const bh = bhMit("regel", { steuernummer: "" });
  const r = entwurf(bh);
  assert.throws(() => fertigVorbereiten(r.bh, r.rechnung.id, HEUTE), (e) => Boolean(e.fehler?.steuernummer));
});

await test("Entwurf ändern und löschen hinterlässt keine Nummernlücke", () => {
  let bh = bhMit("ku");
  const a = entwurf(bh); bh = a.bh;
  bh = entwurfAendern(bh, a.rechnung.id, { titel: "Konzert", positionen: [POS(30000)], empfaenger: { ...THEATER, name: "  Kulturhaus  " } }).bh;
  assert.equal(bh.rechnungen[0].titel, "Konzert");
  assert.equal(bh.rechnungen[0].empfaenger.name, "Kulturhaus");
  bh = entwurfLoeschen(bh, a.rechnung.id).bh;
  const b = entwurf(bh); bh = fertig(b.bh, b.rechnung.id).bh;
  assert.equal(bh.rechnungen[0].nummer, "2026-001");
  assert.equal(bh.rechnungen[0].id, "re-1");
  const v = alsVorlage(bh.rechnungen[0], "2026-12-01");
  assert.equal(v.datum, "2026-12-01");
  assert.equal(v.nummer, undefined);
  assert.equal(v.positionen[0].einzel_cent, 45000);
  assert.deepEqual(rechnungsListe(bh).fertig.map((x) => x.nummer), ["2026-001"]);
});

await test("PDF-Beschreibung: Steuerzeile nur mit Umsatzsteuer, Hinweis § 19 bei KU, streng", () => {
  let bh = bhMit("regel");
  let r = entwurf(bh);
  const dok = fertigVorbereiten(r.bh, r.rechnung.id, HEUTE).dok;
  assert.equal(dok.streng, true);
  const flach = JSON.stringify(dok);
  assert.match(flach, /Umsatzsteuer 7 %/);
  assert.match(flach, /481,50/);
  assert.match(flach, /Leistungsdatum/);
  assert.match(flach, /12\/345\/67890/);
  assert.match(flach, /DE02 1203 0000 0000 2020 51/);
  bh = bhMit("ku");
  r = entwurf(bh);
  const ku = JSON.stringify(fertigVorbereiten(r.bh, r.rechnung.id, HEUTE).dok);
  assert.doesNotMatch(ku, /Umsatzsteuer \d/);
  assert.match(ku, /Kleinunternehmer nach § 19 Abs\. 1 UStG/);
  assert.equal(rechnungDok({ ...fertigVorbereiten(r.bh, r.rechnung.id, HEUTE).schnappschuss, ust_schluessel: "frei" }).bloecke.some((b) => b.text === "Steuerfrei nach § 4 Nr. 20 UStG."), true);
});

await test("Adressbuch: anlegen, ändern, löschen, suchen; neue Empfänger werden vorgeschlagen", () => {
  let bh = bhMit("ku");
  assert.throws(() => adresseAnlegen(bh, { name: "", art: "unternehmen" }), (e) => Boolean(e.fehler?.name));
  assert.throws(() => adresseAnlegen(bh, { name: "X", art: "unternehmen", plz: "123" }), (e) => Boolean(e.fehler?.plz));
  const a = adresseAnlegen(bh, { ...THEATER, email: "kasse@beispiel.de" });
  bh = a.bh;
  assert.equal(a.adresse.id, "adr-1");
  bh = adresseAnlegen(bh, { name: "Galerie Probe", strasse: "Kunstplatz 1", plz: "20095", ort: "Hamburg", art: "unternehmen" }).bh;
  assert.deepEqual(adressenSuchen(bh, "hamb").map((x) => x.name), ["Galerie Probe"]);
  assert.deepEqual(adressenSuchen(bh, "").map((x) => x.name), ["Galerie Probe", "Theater Beispiel gGmbH"]);
  // Rechnung an jemanden aus dem Adressbuch: kein Vorschlag; an jemand Neues: Vorschlag
  let r = entwurf(bh, { empfaenger: alsEmpfaenger(a.adresse), adresse_id: "adr-1" });
  let f = fertig(r.bh, r.rechnung.id);
  assert.equal(neuFuersAdressbuch(f.bh, f.rechnung), false);
  r = entwurf(f.bh, { empfaenger: { ...THEATER, name: "Kulturverein Muster e. V." } });
  f = fertig(r.bh, r.rechnung.id);
  assert.equal(neuFuersAdressbuch(f.bh, f.rechnung), true);
  // Löschen/Ändern im Adressbuch ändert keine fertige Rechnung
  bh = adresseAendern(f.bh, "adr-1", { strasse: "Neue Straße 9" }).bh;
  bh = adresseLoeschen(bh, "adr-1").bh;
  assert.equal(bh.rechnungen[0].empfaenger.strasse, "Bühnenweg 2");
});

console.log(`rechnungen-test: ${n} Tests bestanden`);
