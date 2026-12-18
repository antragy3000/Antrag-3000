// Tests fuer das Datenmodell (src/lib/dispo.js). Ausfuehren: npm test
import assert from "node:assert/strict";
import { versionen, naechste } from "../release/version.mjs";
import * as sperrname from "../src/lib/sperrname.js";
import { FORMAT, FORMAT_VERSION, nameBereinigen, namePruefen, neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

console.log("dispo.js");

test("Name wird bereinigt und begrenzt", () => {
  assert.equal(nameBereinigen("  Kollektiv   Nordlicht \n"), "Kollektiv Nordlicht");
  assert.equal(nameBereinigen("x".repeat(200)).length, 80);
  assert.equal(nameBereinigen(null), "");
});

test("Leerer Name wird abgelehnt", () => {
  assert.notEqual(namePruefen("   "), "");
  assert.equal(namePruefen("Theater am Hafen"), "");
});

test("Neue Organisation hat Format, Version und Zeitpunkt", () => {
  const o = neueOrganisation(" Freie Bühne ", "2026-11-28T10:00:00.000Z", "0.1.0");
  assert.deepEqual(o, {
    format: FORMAT,
    version: FORMAT_VERSION,
    name: "Freie Bühne",
    angelegt_am: "2026-11-28T10:00:00.000Z",
    app_version: "0.1.0",
    zeitraeume: [],
    personen: [],
    spielstaetten: [],
    produktionen: [],
    termine: [],
    serien: [],
    quittungen: [],
    berichte: [],
    gastspiele: [],
    honorare: [],
    gagen: [],
    versionen: [],
    weblinks: [],
    briefkaesten: [],
    anfragen: [],
    berichte_eingang: [],
    vorschlaege: [],
    probeplaene: [],
    versand: [],
    personengruppen: [],
    raumsperren: [],
    buchungen: [],
    foerderfristen: [],
  });
});

test("Normalisieren laesst gueltige Daten durch", () => {
  const o = neueOrganisation("A", "2026-11-28T10:00:00.000Z", "0.1.0");
  assert.deepEqual(normalisieren(JSON.parse(JSON.stringify(o))), o);
});

test("Fremde Dateien werden abgelehnt", () => {
  assert.throws(() => normalisieren({ format: "papierkram-buchhaltung", version: 1 }), /gehört nicht zu Dispo/);
  assert.throws(() => normalisieren(null), /gehört nicht zu Dispo/);
});

test("Daten aus neuerer Version werden abgelehnt, nicht repariert", () => {
  assert.throws(() => normalisieren({ format: FORMAT, version: FORMAT_VERSION + 1, name: "A" }), /neueren Dispo-Version/);
});

console.log("\nsperrname.js");

const speicher = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const org = (id, name) => ({ id, daten: { name } });

test("Gemerkte Namen erscheinen nur für vorhandene Tresore, sortiert", () => {
  const s = speicher();
  sperrname.merken(s, [org("b", "Theater am Hafen"), org("a", "Kollektiv Nordlicht")]);
  sperrname.merken(s, [org("c", "Alt")]);
  assert.deepEqual(sperrname.namenFuer(sperrname.lesen(s), ["a", "b"]), ["Kollektiv Nordlicht", "Theater am Hafen"]);
});

test("Umbenennen überschreibt, andere Namen bleiben", () => {
  const s = speicher();
  sperrname.merken(s, [org("a", "Alt"), org("b", "B")]);
  sperrname.merken(s, [org("a", "Neu")]);
  assert.deepEqual(sperrname.namenFuer(sperrname.lesen(s), ["a", "b"]), ["B", "Neu"]);
});

test("Vergessen leert das Schild; kaputter oder fehlender Speicher stört nicht", () => {
  const s = speicher();
  sperrname.merken(s, [org("a", "X")]);
  sperrname.vergessen(s);
  assert.deepEqual(sperrname.lesen(s), {});
  s.setItem(sperrname.SCHLUESSEL, "{kaputt");
  assert.deepEqual(sperrname.lesen(s), {});
  assert.deepEqual(sperrname.lesen(null), {});
  sperrname.merken(null, [org("a", "X")]);
  const wirft = { getItem: () => { throw new Error("gesperrt"); }, setItem: () => { throw new Error("voll"); }, removeItem: () => { throw new Error("x"); } };
  sperrname.merken(wirft, [org("a", "X")]);
  sperrname.vergessen(wirft);
});

test("Versionsnummer: an allen vier Stellen gleich, nur höhere erlaubt", () => {
  const v = versionen();
  for (const [datei, nummer] of v) assert.equal(nummer, v[0][1], `${datei} – setzen mit: node release/version.mjs`);
  assert.equal(naechste("0.2.9", "fix"), "0.2.10");
  assert.equal(naechste("0.2.9", "neu"), "0.3.0");
  assert.equal(naechste("0.2.9", "0.2.10"), "0.2.10");
  assert.throws(() => naechste("0.2.10", "0.2.9"), /nicht höher/);
  assert.throws(() => naechste("0.2.0", "0.3"), /keine Versionsnummer/);
});

console.log(`\n${n} Tests bestanden.`);
