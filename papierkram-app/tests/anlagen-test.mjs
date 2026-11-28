// Prüft das Anlagenverzeichnis und die AfA (src/lib/anlagen.js) und ihren
// Weg in die EÜR (euer.js), das EÜR-PDF (berichte.js) und das Archiv – gegen
// eine HANDRECHNUNG. Aufruf (im Ordner papierkram-app): npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, korrigieren } from "../src/lib/journal.js";
import { euer } from "../src/lib/euer.js";
import { euerVordruckFuer } from "../src/lib/werte.js";
import { euerJahre, euerDok } from "../src/lib/berichte.js";
import { archivJson, tabellen, archivErstellen } from "../src/lib/archiv.js";
import { zaehltZumUmsatz } from "../src/lib/ku.js";
import { jahresangabenSetzen } from "../src/lib/jahresangaben.js";
import {
  afaBis, jahresWerte, anlagenJahr, anlagenJahre, anlagePruefen, anlageAnlegen, anlageAendern, anlageLoeschen,
  VORSCHLAEGE, GRUPPEN,
} from "../src/lib/anlagen.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-28T10:00:00.000Z";
const AVEUR = euerVordruckFuer(2026).aveur;
const b = (richtung, betrag_cent, ust_schluessel, zahlungsdatum, kategorie, text = kategorie) =>
  ({ richtung, betrag_cent, ust_schluessel, zahlungsdatum, belegdatum: null, text, kategorie, konto: "bank" });
const zeile = (e, liste, s) => e[liste].find((z) => z.schluessel === s);

/** Kamera: 2.100,00 €, 7 Jahre, gekauft 15.04.2026 (Handrechnung: 300 € im Jahr, 25 € im Monat). */
const KAMERA = { bezeichnung: "Kamera", gruppe: "andere", anschaffung: "2026-04-15", ak_cent: 210000, nutzungsdauer: 7, sofort: false, quelle_lfdnr: null, abgang: null };

await test("Handrechnung: linear, im Kaufjahr ab dem Kaufmonat (April–Dezember = 9 Monate)", () => {
  assert.equal(jahresWerte(KAMERA, 2026).afa, 22500); // 9 × 25 €
  assert.equal(jahresWerte(KAMERA, 2027).afa, 30000); // 12 × 25 €
  assert.equal(jahresWerte(KAMERA, 2033).afa, 7500); // Januar–März, dann ist alles abgesetzt
  assert.equal(jahresWerte(KAMERA, 2034).afa, 0);
  assert.equal(jahresWerte(KAMERA, 2025), null); // vor dem Kauf
});

await test("Kauf im Januar: volles Jahr; Kauf im Dezember: ein Zwölftel", () => {
  const a = { ...KAMERA, ak_cent: 120000, nutzungsdauer: 3 };
  assert.equal(jahresWerte({ ...a, anschaffung: "2026-01-10" }, 2026).afa, 40000);
  assert.equal(jahresWerte({ ...a, anschaffung: "2026-12-31" }, 2026).afa, 3333); // 1.200 € / 36 Monate
});

await test("Über die ganze Nutzungsdauer genau der Kaufpreis; Ende eines Jahres = Anfang des nächsten", () => {
  for (const [ak, nd, datum] of [[100001, 3, "2026-02-03"], [99999, 7, "2026-11-30"], [123457, 13, "2026-06-01"], [80001, 1, "2026-05-05"]]) {
    const a = { ...KAMERA, ak_cent: ak, nutzungsdauer: nd, anschaffung: datum };
    let summe = 0, vorher = null;
    for (let j = 2026; j <= 2026 + nd; j++) {
      const w = jahresWerte(a, j);
      summe += w.afa;
      assert.ok(w.afa >= 0);
      if (vorher) assert.equal(w.beginn, vorher.ende, `Buchwert ${j}`);
      assert.equal(w.ende, w.beginn + w.zugang - w.afa - w.abgang);
      vorher = w;
    }
    assert.equal(summe, ak, `Summe bei ${ak}/${nd}`);
    assert.equal(afaBis(a, 2026 + nd, 12), ak);
  }
});

await test("Computer/Software „im Kaufjahr ganz“: alles im Kaufjahr, danach bleibt es mit 0 € im Verzeichnis", () => {
  const pc = { ...KAMERA, bezeichnung: "Notebook", gruppe: "buero", ak_cent: 149900, nutzungsdauer: 1, sofort: true, anschaffung: "2026-11-20" };
  assert.deepEqual(jahresWerte(pc, 2026), { ahk: 0, beginn: 0, zugang: 149900, afa: 149900, abgang: 0, ende: 0, ausgeschieden: false, entnahme: 0 });
  assert.deepEqual(jahresWerte(pc, 2027), { ahk: 149900, beginn: 0, zugang: 0, afa: 0, abgang: 0, ende: 0, ausgeschieden: false, entnahme: 0 });
  // Ohne Haken (1 Jahr, aber anteilig): 2 von 12 Monaten im Kaufjahr
  assert.equal(jahresWerte({ ...pc, sofort: false }, 2026).afa, 24983);
  assert.equal(jahresWerte({ ...pc, sofort: false }, 2027).afa, 149900 - 24983);
});

await test("Abgang: AfA bis einschließlich Abgangsmonat, Rest in Zeile 39; danach nicht mehr da", () => {
  const a = { ...KAMERA, abgang: { datum: "2028-06-20", art: "verkauft" } };
  const w = jahresWerte(a, 2028);
  // bis Ende 2027: 21 × 25 € = 525 €; 2028: Januar–Juni = 6 × 25 € = 150 €; Rest 2.100 − 675 = 1.425 €
  assert.deepEqual([w.beginn, w.afa, w.abgang, w.ende, w.ausgeschieden], [157500, 15000, 142500, 0, true]);
  assert.equal(w.afa + w.abgang, w.beginn); // am Gewinn ändert die Aufteilung nichts
  assert.equal(jahresWerte(a, 2029), null);
  // im Kaufjahr ausgeschieden: Zugang und Abgang im selben Jahr
  const k = jahresWerte({ ...KAMERA, abgang: { datum: "2026-05-01", art: "kaputt" } }, 2026);
  assert.deepEqual([k.zugang, k.afa, k.abgang, k.ende], [210000, 5000, 205000, 0]);
  // privat übernommen: der Wert geht als Entnahme mit
  const p = jahresWerte({ ...KAMERA, abgang: { datum: "2027-12-01", art: "privat", wert_cent: 90000 } }, 2027);
  assert.equal(p.entnahme, 90000);
});

await test("Jahre mit Bewegung: Kauf, AfA, Abgang – ein voll abgeschriebenes Gerät macht kein eigenes Jahr", () => {
  const bh = normalisieren({ anlagen: [
    { ...KAMERA, id: "anl-1" },
    { ...KAMERA, id: "anl-2", bezeichnung: "Notebook", gruppe: "buero", ak_cent: 149900, nutzungsdauer: 1, sofort: true, anschaffung: "2025-03-01" },
  ] });
  assert.deepEqual(anlagenJahre(bh, 2020, 2040), [2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033]);
  assert.deepEqual(anlagenJahre(bh, 2026, 2027), [2026, 2027]);
});

await test("EÜR-Jahre fürs Archiv: keine künftigen Jahre, keine Jahre vor Papierkram (Altbestand von 2024)", () => {
  const bh = normalisieren({ angelegt_am: "2026-03-01T09:00:00.000Z", anlagen: [
    { ...KAMERA, id: "anl-1", bezeichnung: "Stativ (Altbestand)", anschaffung: "2024-05-01", ak_cent: 90000 },
  ] });
  // heute 28.11.2026: nur 2026 – nicht 2024/2025 (vor Papierkram), nicht 2027 ff. (Zukunft)
  assert.deepEqual(euerJahre(bh, T), [2026]);
  assert.deepEqual(euerJahre(bh, "2028-01-15T10:00:00.000Z"), [2026, 2027, 2028]);
});

await test("Prüfen: Pflichtfelder, „ganz im Kaufjahr“ nur mit 1 Jahr, Abgang nicht vor dem Kauf", () => {
  assert.deepEqual(anlagePruefen(KAMERA), {});
  const f = anlagePruefen({ bezeichnung: " ", gruppe: "x", anschaffung: "2026-13-01", ak_cent: 0, nutzungsdauer: 2.5 });
  assert.deepEqual(Object.keys(f).sort(), ["ak_cent", "anschaffung", "bezeichnung", "gruppe", "nutzungsdauer"]);
  assert.ok(anlagePruefen({ ...KAMERA, sofort: true }).nutzungsdauer);
  assert.ok(anlagePruefen({ ...KAMERA, abgang: { datum: "2026-01-01", art: "verkauft" } }).abgang_datum);
  assert.ok(anlagePruefen({ ...KAMERA, abgang: { datum: "2027-01-01", art: "privat" } }).abgang_wert);
  assert.ok(anlagePruefen({ ...KAMERA, abgang: { datum: "2027-01-01", art: "weg" } }).abgang_art);
  for (const v of VORSCHLAEGE) {
    assert.ok(GRUPPEN[v.gruppe] && v.jahre >= 1 && v.quelle, v.id);
    if (v.sofort) assert.equal(v.jahre, 1);
  }
});

/** Buchhaltung mit Umsatzsteuer: Kamera und Software als Buchung, dazu ein Verkauf. */
async function mitUst() {
  let bh = neueBuchhaltung({ name: "Atelier Muster" }, T, "0.1.0");
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel" } });
  for (const e of [
    b("einnahme", 595000, "19", "2026-02-01", "honorar_ein"),
    b("ausgabe", 249900, "19", "2026-04-15", "technik", "Kamera"), // netto 2.100,00 + 399,00 Vorsteuer
    b("ausgabe", 119000, "19", "2026-07-01", "technik", "Schnittprogramm"), // netto 1.000,00
    b("ausgabe", 59500, "19", "2026-08-01", "technik", "Mikrofon"), // netto 500,00 -> Zeile 37
  ]) bh = await buchen(bh, e, T);
  return bh;
}
const nr = (bh, text) => bh.journal.find((x) => x.text === text).lfdnr;

await test("EÜR: Gerät über 800 € zählt nie direkt; erst als Anlagegut mit AfA in Zeile 34 bzw. 33", async () => {
  let bh = await mitUst();
  let e = euer(bh, 2026);
  assert.deepEqual(e.anlage.buchungen.map((x) => x.text), ["Kamera", "Schnittprogramm"]);
  assert.equal(e.anlage.cent, 310000);
  assert.equal(zeile(e, "ausgaben", "gwg").cent, 50000);
  assert.equal(zeile(e, "ausgaben", "vorsteuer").cent, 39900 + 19000 + 9500);
  const ohne = e.summe_ausgaben_cent;

  bh = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: nr(bh, "Kamera") }, T, "0.1.0").bh;
  bh = anlageAnlegen(bh, { bezeichnung: "Schnittprogramm", gruppe: "immateriell", anschaffung: "2026-07-01", ak_cent: 100000, nutzungsdauer: 1, sofort: true, quelle_lfdnr: nr(bh, "Schnittprogramm") }, T, "0.1.0").bh;
  e = euer(bh, 2026);
  assert.deepEqual(e.anlage.buchungen, []);
  assert.deepEqual([zeile(e, "ausgaben", "afa_beweglich").zeile, zeile(e, "ausgaben", "afa_beweglich").kz, zeile(e, "ausgaben", "afa_beweglich").cent], [34, "130", 22500]);
  assert.deepEqual([zeile(e, "ausgaben", "afa_immateriell").zeile, zeile(e, "ausgaben", "afa_immateriell").kz, zeile(e, "ausgaben", "afa_immateriell").cent], [33, "131", 100000]);
  assert.equal(e.summe_ausgaben_cent, ohne + 22500 + 100000);
  assert.equal(zeile(e, "ausgaben", "afa_beweglich").anzahl, 0); // keine Buchung, sondern AfA
  // Reihenfolge wie auf dem Vordruck: 33, 34, 37
  const z = e.ausgaben.map((x) => x.zeile);
  assert.ok(z.indexOf(33) < z.indexOf(34) && z.indexOf(34) < z.indexOf(37));

  // Folgejahr ohne Buchungen: AfA steht trotzdem in der EÜR 2027
  const e27 = euer(bh, 2027);
  assert.equal(zeile(e27, "ausgaben", "afa_beweglich").cent, 30000);
  assert.equal(e27.summe_ausgaben_cent, 30000);
  assert.ok(!euerJahre(bh, T).includes(2027)); // 2027 liegt noch in der Zukunft
  assert.ok(euerJahre(bh, "2028-02-01T10:00:00.000Z").includes(2027));
});

await test("Anlage AVEÜR: Felder je Gruppe und Zeile 63 (Kz 490) = Zeile 34 der Anlage EÜR", async () => {
  let bh = await mitUst();
  bh = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: nr(bh, "Kamera") }, T, "0.1.0").bh;
  bh = anlageAnlegen(bh, { bezeichnung: "Schnittprogramm", gruppe: "immateriell", anschaffung: "2026-07-01", ak_cent: 100000, nutzungsdauer: 1, sofort: true, quelle_lfdnr: nr(bh, "Schnittprogramm") }, T, "0.1.0").bh;
  const r = anlagenJahr(bh, 2027, AVEUR);
  const felder = Object.fromEntries(r.felder.flatMap((g) => g.zeilen.map((z) => [z.kz, [z.zeile, z.cent]])));
  assert.deepEqual(felder, {
    320: [34, 100000], 321: [35, 0], 322: [36, 0], 324: [37, 0], 325: [38, 0], 326: [39, 0], // Software: voll abgesetzt, bleibt verzeichnet
    420: [55, 210000], 421: [56, 187500], 422: [57, 0], 424: [59, 30000], 425: [60, 0], 426: [61, 157500],
  });
  assert.deepEqual([r.summe_afa_beweglich.zeile, r.summe_afa_beweglich.kz, r.summe_afa_beweglich.cent], [63, "490", 30000]);
  const r26 = anlagenJahr(bh, 2026, AVEUR);
  const andere = r26.felder.find((g) => g.gruppe === "andere").zeilen;
  assert.deepEqual(andere.map((z) => z.cent), [0, 0, 210000, 22500, 0, 187500]);
});

await test("Verkauf: Erlös in Zeile 19 (ohne Steuer), Restwert in Zeile 39; zählt nicht zur Kleinunternehmer-Grenze", async () => {
  let bh = await mitUst();
  bh = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: nr(bh, "Kamera") }, T, "0.1.0").bh;
  const id = bh.anlagen[0].id;
  bh = anlageAendern(bh, id, { abgang: { datum: "2028-06-20", art: "verkauft" } }, T, "0.1.0").bh;
  bh = await buchen(bh, b("einnahme", 119000, "19", "2028-06-20", "anlage_verkauf", "Kamera verkauft"), T);
  const e = euer(bh, 2028);
  assert.deepEqual([zeile(e, "einnahmen", "anlage_verkauf").zeile, zeile(e, "einnahmen", "anlage_verkauf").kz, zeile(e, "einnahmen", "anlage_verkauf").cent], [19, "102", 100000]);
  assert.equal(zeile(e, "einnahmen", "ust_vereinnahmt").cent, 19000);
  assert.equal(zeile(e, "einnahmen", "ust_pflichtig"), undefined);
  assert.deepEqual([zeile(e, "ausgaben", "restbuchwerte").zeile, zeile(e, "ausgaben", "restbuchwerte").kz, zeile(e, "ausgaben", "restbuchwerte").cent], [39, "135", 142500]);
  assert.equal(zeile(e, "ausgaben", "afa_beweglich").cent, 15000);
  assert.equal(e.summe_einnahmen_cent, 119000);
  // § 19 Abs. 2 Satz 2 UStG
  assert.equal(zaehltZumUmsatz({ richtung: "einnahme", kategorie: "anlage_verkauf", ust_schluessel: "ku" }), false);
});

await test("Kleinunternehmer:in: Kaufpreis mit Steuer, Verkauf in Zeile 19 statt 12, private Übernahme als Entnahme", async () => {
  let bh = neueBuchhaltung({ name: "Muster KU" }, T, "0.1.0");
  bh = await buchen(bh, b("ausgabe", 238000, "ku", "2026-01-05", "technik", "Beamer"), T);
  bh = await buchen(bh, b("einnahme", 30000, "ku", "2027-03-01", "anlage_verkauf", "Altes Stativ"), T);
  bh = jahresangabenSetzen(bh, 2027, { geschaeftskonto: true }, T, "0.1.0").bh;
  bh = anlageAnlegen(bh, { bezeichnung: "Beamer", gruppe: "andere", anschaffung: "2026-01-05", ak_cent: 238000, nutzungsdauer: 8, sofort: false, quelle_lfdnr: nr(bh, "Beamer") }, T, "0.1.0").bh;
  bh = anlageAendern(bh, bh.anlagen[0].id, { abgang: { datum: "2027-12-01", art: "privat", wert_cent: 120000 } }, T, "0.1.0").bh;
  assert.equal(euer(bh, 2026).ausgaben.find((z) => z.schluessel === "afa_beweglich").cent, 29750); // 2.380 € / 8
  const e = euer(bh, 2027);
  // 2027: Januar–Dezember (Abgang 1.12.) = 12 Monate = 297,50; Rest 2.380 − 595 = 1.785,00
  assert.equal(zeile(e, "ausgaben", "afa_beweglich").cent, 29750);
  assert.equal(zeile(e, "ausgaben", "restbuchwerte").cent, 178500);
  const z19 = zeile(e, "einnahmen", "anlage_verkauf");
  assert.equal(z19.cent, 30000 + 120000);
  assert.deepEqual(z19.teile.map((t) => t.titel), ["Verkauf von Geräten aus dem Geschäft", "Privat übernommen: Beamer"]);
  assert.equal(zeile(e, "einnahmen", "ku_einnahmen"), undefined);
  const entnahmen = e.zusatz.find((z) => z.schluessel === "entnahmen");
  assert.equal(entnahmen.cent, 120000); // nur der Beamer: der Verkaufserlös kam aufs Geschäftskonto
  assert.deepEqual(entnahmen.teile.map((t) => t.cent), [120000]);
});

await test("Aufgehobene Buchung (Storno): Anlagegut zählt nicht mehr und wird gemeldet", async () => {
  let bh = await mitUst();
  bh = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: nr(bh, "Kamera") }, T, "0.1.0").bh;
  bh = await stornieren(bh, nr(bh, "Kamera"), T);
  const e = euer(bh, 2026);
  assert.equal(zeile(e, "ausgaben", "afa_beweglich"), undefined);
  assert.deepEqual(e.anlagen.aufgehoben.map((a) => a.bezeichnung), ["Kamera"]);
  assert.deepEqual(e.anlage.buchungen.map((x) => x.text), ["Schnittprogramm"]); // Kamera: Buchung und Storno heben sich auf
});

await test("Korrigierte Buchung: Anlagegut bleibt verbunden, zählt nicht doppelt; anderer Preis wird gemeldet", async () => {
  let bh = await mitUst();
  const alt = nr(bh, "Kamera");
  bh = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: alt }, T, "0.1.0").bh;
  const vorher = euer(bh, 2026);
  // nur das Datum korrigiert (Preis gleich)
  bh = await korrigieren(bh, alt, b("ausgabe", 249900, "19", "2026-04-16", "technik", "Kamera"), T);
  const neu = bh.journal.at(-1).lfdnr;
  const e = euer(bh, 2026);
  assert.equal(zeile(e, "ausgaben", "afa_beweglich").cent, 22500);
  assert.deepEqual(e.anlage.buchungen.map((x) => x.text), ["Schnittprogramm"]); // Kamera nicht „noch nicht erfasst“
  assert.deepEqual(e.anlagen.aufgehoben, []);
  assert.equal(e.anlagen.gueter[0].buchung, neu);
  assert.equal(e.summe_ausgaben_cent, vorher.summe_ausgaben_cent);
  assert.deepEqual(e.preis_anders, []);
  // Preis korrigiert: zählt weiter nicht als Ausgabe, aber Hinweis
  bh = await korrigieren(bh, neu, b("ausgabe", 261800, "19", "2026-04-16", "technik", "Kamera"), T); // netto 2.200,00
  const e2 = euer(bh, 2026);
  assert.equal(zeile(e2, "ausgaben", "afa_beweglich").cent, 22500);
  assert.equal(zeile(e2, "ausgaben", "gwg").cent, 50000); // nur das Mikrofon
  assert.deepEqual(e2.preis_anders.map((x) => [x.ak_cent, x.cent]), [[210000, 220000]]);
  const pdf = euerDok(bh, 2026, { jetzt: T });
  assert.ok(pdf.bloecke.some((x) => x.art === "zwischen" && x.text.startsWith("Kaufpreis im Anlagenverzeichnis anders")));
  // auch eine verknüpfte Buchung in anderer Kategorie zählt nicht doppelt
  bh = await korrigieren(bh, bh.journal.at(-1).lfdnr, b("ausgabe", 261800, "19", "2026-04-16", "material", "Kamera"), T);
  assert.equal(euer(bh, 2026).summe_ausgaben_cent, e2.summe_ausgaben_cent);
});

await test("„Bitte prüfen“ (Kleinunternehmer:in, 900 € brutto): nach dem Erfassen raus aus Zeile 37, AfA in Zeile 34", async () => {
  let bh = neueBuchhaltung({ name: "Muster KU" }, T, "0.1.0");
  bh = await buchen(bh, b("ausgabe", 90000, "ku", "2026-02-10", "technik", "Beamer"), T);
  const vorher = euer(bh, 2026);
  assert.deepEqual(vorher.gwg_pruefen.map((x) => x.text), ["Beamer"]);
  assert.equal(zeile(vorher, "ausgaben", "gwg").cent, 90000);
  bh = anlageAnlegen(bh, { bezeichnung: "Beamer", gruppe: "andere", anschaffung: "2026-02-10", ak_cent: 90000, nutzungsdauer: 8, sofort: false, quelle_lfdnr: nr(bh, "Beamer") }, T, "0.1.0").bh;
  const e = euer(bh, 2026);
  assert.deepEqual(e.gwg_pruefen, []);
  assert.equal(zeile(e, "ausgaben", "gwg"), undefined);
  assert.equal(zeile(e, "ausgaben", "afa_beweglich").cent, 10313); // 900 € / 96 Monate × 11 (Februar–Dezember) = 103,125 €
  assert.deepEqual(e.preis_anders, []);
  assert.deepEqual(e.anlage.buchungen, []);
});

await test("Anlegen, Ändern, Löschen: mit Protokoll; zu einer Buchung nur ein Anlagegut", async () => {
  let bh = await mitUst();
  const k = nr(bh, "Kamera");
  const r = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: k }, T, "0.1.0");
  bh = r.bh;
  assert.equal(r.anlage.id, "anl-1");
  assert.throws(() => anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: k }, T, "0.1.0"), (e) => Boolean(e.fehler?.allgemein));
  assert.throws(() => anlageAnlegen(bh, { ...KAMERA, ak_cent: -1 }, T, "0.1.0"), (e) => Boolean(e.fehler?.ak_cent));
  const ohne = anlageAendern(bh, "anl-1", { nutzungsdauer: 7 }, T, "0.1.0");
  assert.equal(ohne.geaendert, false);
  bh = anlageAendern(bh, "anl-1", { nutzungsdauer: 8, quelle_lfdnr: 999 }, T, "0.1.0").bh;
  assert.equal(bh.anlagen[0].nutzungsdauer, 8);
  assert.equal(bh.anlagen[0].quelle_lfdnr, k); // die Buchung bleibt
  bh = anlageAnlegen(bh, { ...KAMERA, bezeichnung: "Stativ (schon vor Papierkram gekauft)", anschaffung: "2024-05-01", ak_cent: 90000 }, T, "0.1.0").bh;
  assert.equal(bh.anlagen[1].id, "anl-2");
  bh = anlageLoeschen(bh, "anl-1", T, "0.1.0").bh;
  assert.deepEqual(bh.anlagen.map((a) => a.id), ["anl-2"]);
  const p = bh.protokoll.filter((x) => x.feld === "anlagen");
  assert.deepEqual(p.map((x) => x.was), ["anlage_angelegt", "anlage_geaendert", "anlage_angelegt", "anlage_geloescht"]);
  assert.match(p[1].alt, /7 Jahre/);
  assert.match(p[1].neu, /8 Jahre/);
  assert.match(p[0].neu, /Kamera, gekauft 15\.04\.2026, 2\.100,00 €, 7 Jahre, Andere Geräte, aus Buchung Nr\. \d+/);
});

await test("EÜR-PDF und Archiv: AVEÜR und Verzeichnis im PDF, Anlagen und Protokoll gehen mit", async () => {
  let bh = await mitUst();
  bh = anlageAnlegen(bh, { ...KAMERA, quelle_lfdnr: nr(bh, "Kamera") }, T, "0.1.0").bh;
  const dok = euerDok(bh, 2027, { jetzt: T });
  const texte = dok.bloecke.filter((x) => x.art === "zwischen").map((x) => x.text);
  assert.ok(texte.includes("Anlage AVEÜR (Anlageverzeichnis)"));
  assert.ok(texte.includes("Anlagenverzeichnis 2027 (Geräte über 800 €)"));
  const tab = dok.bloecke.filter((x) => x.art === "tabelle");
  const flach = JSON.stringify(tab);
  assert.match(flach, /"490"/);
  assert.match(flach, /300,00 €/);
  // offene Buchung im PDF 2026: Software noch nicht erfasst
  const dok26 = euerDok(bh, 2026, { jetzt: T });
  assert.ok(dok26.bloecke.some((x) => x.art === "zwischen" && x.text.startsWith("Geräte über 800 € – noch nicht")));

  const json = JSON.parse(archivJson(bh, { jetzt: T, appVersion: "0.1.0", belegDateien: {} }));
  assert.equal(json.buchhaltung.anlagen.length, 1);
  const prot = tabellen(bh).find((t) => t.datei === "protokoll.csv");
  const zeileP = prot.zeilen.find((z) => z[1] === "Anlagegut angelegt");
  assert.equal(zeileP[2], "Anlagenverzeichnis");

  // Echtes Archiv (Schreiben und PDF nachgestellt): EÜR nur für 2026, nicht für die künftigen AfA-Jahre
  const dateien = [];
  await archivErstellen(bh, {
    jetzt: T, appVersion: "0.1.0", ordner: "Archiv_Test",
    schreiben: async (pfad) => { dateien.push(pfad); }, belegLesen: async () => new Uint8Array(), pdf: async () => new Uint8Array([37, 80, 68, 70]),
  });
  assert.deepEqual(dateien.filter((d) => /EUER_/.test(d)).map((d) => d.split(/[\/]/).at(-1)), ["EUER_2026.pdf"]);
});

console.log(`anlagen-test: ${n} Tests bestanden`);
