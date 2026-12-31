// Prüft die Rechenregeln aus src/lib/buchhaltung.js ohne App.
// Aufruf (im Ordner papierkram-app):  npm test
import assert from "node:assert/strict";
import {
  neueBuchhaltung, normalisieren, stammdatenAendern, pruefen, ibanGueltig, kurzbeschreibung,
} from "../src/lib/buchhaltung.js";

let n = 0;
function test(name, fn) { fn(); n++; console.log("  ✓ " + name); }

const T1 = "2026-11-23T10:00:00.000Z";
const T2 = "2026-11-23T11:00:00.000Z";

test("neue Buchhaltung hat Standardwerte und Protokoll", () => {
  const bh = neueBuchhaltung({ name: "  Freie Bühne  ", rechtsform: "verein" }, T1, "0.1.0");
  assert.equal(bh.name, "Freie Bühne");
  assert.equal(bh.rechtsform, "verein");
  assert.equal(bh.ust.art, "ku");
  assert.equal(bh.gemeinnuetzig, false);
  assert.deepEqual(bh.protokoll, [{ wann: T1, was: "angelegt", app_version: "0.1.0" }]);
});

test("normalisieren ergänzt alte P0-Daten, ohne Werte zu ändern", () => {
  const alt = { format: "papierkram-buchhaltung", version: 1, name: "Test", land: "DE", waehrung: "EUR", angelegt_am: T1 };
  const d = normalisieren(alt);
  assert.equal(d.name, "Test");
  assert.equal(d.rechtsform, "person");
  assert.equal(d.stammdaten.steuernummer, "");
  assert.deepEqual(d.protokoll, []);
  assert.equal(alt.stammdaten, undefined, "Original bleibt unverändert");
});

test("Stammdaten ändern protokolliert jedes geänderte Feld mit alt/neu", () => {
  const bh = neueBuchhaltung({ name: "Test" }, T1, "0.1.0");
  const { bh: neu, geaendert } = stammdatenAendern(bh, {
    name: "Test",
    ust: { art: "regel", versteuerung: "ist", zeitraum: "quartal" },
    stammdaten: { ...bh.stammdaten, steuernummer: " 12/345/67890 ", iban: "de89 3704 0044 0532 0130 00" },
  }, T2, "0.1.1");
  assert.deepEqual(geaendert, ["ust.art", "stammdaten.steuernummer", "stammdaten.iban"]);
  assert.equal(neu.stammdaten.steuernummer, "12/345/67890");
  assert.equal(neu.stammdaten.iban, "DE89370400440532013000");
  const e = neu.protokoll.at(-1);
  assert.deepEqual(e, { wann: T2, was: "geaendert", feld: "stammdaten.iban", alt: "", neu: "DE89370400440532013000", app_version: "0.1.1" });
  assert.equal(bh.protokoll.length, 1, "Original bleibt unverändert");
});

test("ohne Änderung entsteht kein Protokolleintrag", () => {
  const bh = neueBuchhaltung({ name: "Test" }, T1, "0.1.0");
  const { geaendert, bh: neu } = stammdatenAendern(bh, structuredClone(bh), T2, "0.1.0");
  assert.deepEqual(geaendert, []);
  assert.equal(neu.protokoll.length, 1);
});

test("gemeinnützig nur beim Verein", () => {
  let bh = neueBuchhaltung({ name: "V", rechtsform: "verein" }, T1, "0.1.0");
  bh = stammdatenAendern(bh, { gemeinnuetzig: true }, T2, "0.1.0").bh;
  assert.equal(bh.gemeinnuetzig, true);
  const r = stammdatenAendern(bh, { rechtsform: "gbr", gemeinnuetzig: true }, T2, "0.1.0");
  assert.equal(r.bh.gemeinnuetzig, false);
  assert.deepEqual(r.geaendert, ["rechtsform", "gemeinnuetzig"]);
});

test("IBAN-Prüfziffer", () => {
  assert.equal(ibanGueltig("DE89 3704 0044 0532 0130 00"), true);
  assert.equal(ibanGueltig("DE89 3704 0044 0532 0130 01"), false);
  assert.equal(ibanGueltig("CH93 0076 2011 6238 5295 7"), true);
  assert.equal(ibanGueltig(""), false);
});

test("pruefen meldet Fehler und fehlende Angaben", () => {
  const bh = neueBuchhaltung({ name: "Test" }, T1, "0.1.0");
  bh.stammdaten.ust_id = "DE12";
  bh.stammdaten.plz = "123";
  const p = pruefen(bh);
  assert.equal(p.ok, false);
  assert.ok(p.fehler["stammdaten.ust_id"]);
  assert.ok(p.fehler["stammdaten.plz"]);
  assert.deepEqual(p.fehlt, ["Name für Rechnungen", "Anschrift", "Steuernummer", "IBAN"]);
  bh.stammdaten.ust_id = "DE 123 456 789";
  bh.stammdaten.plz = "20359";
  assert.equal(pruefen(bh).ok, true);
});

test("Steuernummer: nur Ziffern und Schrägstriche, 10 bis 13 Ziffern", () => {
  const bh = neueBuchhaltung({ name: "Test" }, T1, "0.1.0");
  for (const gut of ["12/345/67890", "123/456/78901", "2181508150", "9181081508155", "12 345 67890"]) {
    bh.stammdaten.steuernummer = gut;
    assert.equal(pruefen(bh).fehler["stammdaten.steuernummer"], undefined, gut);
  }
  for (const schlecht of ["fwefwf", "12/345/6789a", "12/345", "12345678901234"]) {
    bh.stammdaten.steuernummer = schlecht;
    assert.ok(pruefen(bh).fehler["stammdaten.steuernummer"], schlecht);
  }
});

test("Kurzbeschreibung", () => {
  const bh = normalisieren({ name: "V", rechtsform: "verein", gemeinnuetzig: true, ust: { art: "regel" } });
  assert.equal(kurzbeschreibung(bh), "Verein · gemeinnützig · mit Umsatzsteuer");
});

console.log(`\n${n} Tests bestanden.`);
