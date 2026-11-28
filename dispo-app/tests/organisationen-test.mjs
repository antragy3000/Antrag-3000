// Tests für mehrere Organisationen (reine Logik). Start: npm test
import assert from "node:assert/strict";
import { orgListe, orgNamePruefen, dazunehmen, nameFuerSicherung, NAME_UNBEKANNT } from "../src/lib/organisationen.js";
import * as sperrname from "../src/lib/sperrname.js";

let ok = 0;
function test(name, fn) {
  try {
    fn();
    ok++;
  } catch (e) {
    console.error(`✗ ${name}\n  ${e.message}`);
    process.exitCode = 1;
  }
}

const org = (id, name) => ({ id, daten: { name } });

test("Liste: offene mit Namen, gesperrte mit gemerktem Namen, sortiert", () => {
  const l = orgListe([org("b", "Zebra"), org("a", "Kollektiv")], ["a", "b", "c", "d"], { c: "Festival Süd" }, "b");
  assert.deepEqual(
    l.map((e) => [e.name, e.offen, e.aktiv]),
    [
      ["Festival Süd", false, false],
      [NAME_UNBEKANNT, false, false],
      ["Kollektiv", true, false],
      ["Zebra", true, true],
    ],
  );
});

test("Liste: offene Organisation fehlt in der Rust-Liste -> trotzdem dabei", () => {
  const l = orgListe([org("n", "Neu")], [], {}, "n");
  assert.equal(l.length, 1);
  assert.equal(l[0].aktiv, true);
});

test("Liste: offener Name schlägt gemerkten (nach Umbenennen)", () => {
  const l = orgListe([org("a", "Neuer Name")], ["a"], { a: "Alter Name" }, "a");
  assert.equal(l[0].name, "Neuer Name");
});

test("Name prüfen: leer, zu lang, doppelt, eigener Name erlaubt", () => {
  const liste = [{ id: "a", name: "Kollektiv Nordlicht" }];
  assert.match(orgNamePruefen("  ", liste).fehler, /Namen/);
  assert.match(orgNamePruefen("x".repeat(81), liste).fehler, /zu lang/);
  assert.match(orgNamePruefen("kollektiv  nordlicht", liste).fehler, /schon eine/);
  assert.equal(orgNamePruefen("Kollektiv Nordlicht", liste, "a").fehler, "");
  assert.deepEqual(orgNamePruefen("  Theater   Blau ", liste), { fehler: "", name: "Theater Blau" });
});

test("Dazunehmen: schon offene werden nicht überschrieben", () => {
  const offen = [org("a", "Stand im Fenster")];
  const { alle, neu } = dazunehmen(offen, [org("a", "älterer Stand aus Datei"), org("b", "B")]);
  assert.equal(alle.length, 2);
  assert.equal(alle[0].daten.name, "Stand im Fenster");
  assert.deepEqual(neu.map((o) => o.id), ["b"]);
});

test("Dazunehmen: nichts Neues -> leere Liste", () => {
  assert.equal(dazunehmen([org("a", "A")], [org("a", "A")]).neu.length, 0);
});

test("Namensschild: eine Organisation vergessen, andere bleiben", () => {
  const daten = new Map();
  const speicher = { getItem: (k) => daten.get(k) ?? null, setItem: (k, v) => daten.set(k, v), removeItem: (k) => daten.delete(k) };
  sperrname.merken(speicher, [org("a", "A"), org("b", "B")]);
  sperrname.vergessenFuer(speicher, "a");
  assert.deepEqual(sperrname.lesen(speicher), { b: "B" });
  sperrname.vergessenFuer(speicher, "gibtsnicht");
  assert.deepEqual(sperrname.lesen(speicher), { b: "B" });
});

test("Name für Sicherung: frei bleibt, vergeben bekommt Zusatz", () => {
  const liste = [{ id: "a", name: "Kollektiv" }, { id: "b", name: "Kollektiv (Sicherung 28.11.2026)" }];
  assert.equal(nameFuerSicherung("Theater Blau", liste, "28.11.2026"), "Theater Blau");
  assert.equal(nameFuerSicherung("kollektiv", [liste[0]], "28.11.2026"), "kollektiv (Sicherung 28.11.2026)");
  assert.equal(nameFuerSicherung("Kollektiv", liste, "28.11.2026"), "Kollektiv (Sicherung 28.11.2026, 2)");
});

if (!process.exitCode) console.log(`✓ ${ok} Tests für Organisationen bestanden`);
