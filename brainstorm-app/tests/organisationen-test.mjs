// Prüft die Logik für mehrere Organisationen. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { orgListe, orgNamePruefen, dazunehmen, NAME_UNBEKANNT } from "../src/lib/organisationen.js";

const o = (id, name) => ({ id, daten: { name } });

test("Liste: offene, gesperrte mit und ohne gemerkten Namen, nach Namen sortiert", () => {
  const l = orgListe([o("1", "Nord")], ["1", "2", "3"], { 1: "Alter Name", 2: " Ast " }, "1");
  assert.deepEqual(l.map((e) => [e.name, e.offen, e.aktiv]), [["Ast", false, false], [NAME_UNBEKANNT, false, false], ["Nord", true, true]]);
  assert.deepEqual(orgListe([], [], null, null), []);
});

test("Namen prüfen", () => {
  const l = [{ id: "1", name: "Nord" }];
  assert.match(orgNamePruefen("", l).fehler, /Namen/);
  assert.match(orgNamePruefen("nord", l).fehler, /schon eine Organisation „Nord“/);
  assert.equal(orgNamePruefen("nord", l, "1").fehler, "");
  assert.equal(orgNamePruefen("  Süd  ", l).name, "Süd");
});

test("Dazunehmen überschreibt eine offene Organisation nie", () => {
  const offen = [o("1", "gerade bearbeitet")];
  const { alle, neu } = dazunehmen(offen, [o("1", "alter Stand"), o("2", "Neu")]);
  assert.deepEqual(alle.map((e) => e.daten.name), ["gerade bearbeitet", "Neu"]);
  assert.deepEqual(neu.map((e) => e.id), ["2"]);
});

test("Name für eine eingelesene Sicherung: frei, belegt, doppelt belegt, sehr lang", async () => {
  const { nameFuerSicherung } = await import("../src/lib/organisationen.js");
  const l = (...n) => n.map((name, i) => ({ id: String(i), name }));
  assert.equal(nameFuerSicherung("Nord", l("Süd"), "20.12.2026"), "Nord");
  assert.equal(nameFuerSicherung("Nord", l("nord"), "20.12.2026"), "Nord (Sicherung 20.12.2026)");
  assert.equal(nameFuerSicherung("Nord", l("Nord", "Nord (Sicherung 20.12.2026)"), "20.12.2026"), "Nord (Sicherung 20.12.2026, 2)");
  const lang = "x".repeat(80);
  assert.equal(nameFuerSicherung(lang, l(lang), "20.12.2026").length, 80);
});
