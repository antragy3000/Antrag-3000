// Prüft die Logik für mehrere Organisationen. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { orgListe, orgNamePruefen, nameAusDispo, nameUebernehmen, dazunehmen, NAME_UNBEKANNT } from "../src/lib/organisationen.js";
import { ohneKopplung } from "../src/lib/dispoKopplung.js";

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

// ---- Name aus Dispo übernehmen (0.2.1) ----
const dispo = (organisation) => ({ kopplung_id: "a".repeat(32), schluessel: "b".repeat(64), organisation, gekoppelt_am: "2026-12-26T10:00:00.000Z" });
const org = (name, dispoName, mehr = {}) => ({ name, projekte: [], dispo: dispo(dispoName), ...mehr });

test("Name aus Dispo: gleich, frei, vergeben (auch gesperrte), fehlt, zu lang", () => {
  const liste = orgListe([o("1", "Nord"), o("2", "Süd")], ["1", "2", "3"], { 3: "Ost" }, "1");
  const art = (name, id = "1") => nameAusDispo(org("Nord", name), liste, id);
  assert.deepEqual(art("Freie Bühne"), { art: "uebernehmen", name: "Freie Bühne" });
  assert.deepEqual(art("  Freie \n Bühne "), { art: "uebernehmen", name: "Freie Bühne" });
  assert.equal(art(" Nord ").art, "gleich");
  assert.equal(art("NORD").art, "uebernehmen", "nur andere Schreibweise des eigenen Namens");
  assert.equal(art("süd").art, "vergeben");
  assert.equal(art("Ost").art, "vergeben", "auch eine gesperrte Organisation zählt");
  for (const leer of ["", "   ", null, undefined, 7]) assert.deepEqual(art(leer), { art: "keiner", name: "" });
  assert.equal(nameAusDispo({ name: "Nord", projekte: [] }, liste, "1").art, "keiner", "nicht gekoppelt");
  assert.equal(art("x".repeat(150)).name, "x".repeat(80));
  assert.equal(art(`${"x".repeat(79)} yz`).name, "x".repeat(79), "nach dem Kürzen kein Leerzeichen am Ende");
});

test("Name übernehmen ändert nur den Namen und prüft noch einmal", () => {
  const liste = orgListe([o("1", "Nord"), o("2", "Süd")], ["1", "2"], {}, "1");
  const daten = org("Nord", "Freie Bühne", { projekte: [{ id: "p", name: "Sturm", blaetter: [{ id: "b" }] }], team: { ausweis_pem: "x" }, bildschluessel: "c" });
  const vorher = structuredClone(daten);
  assert.deepEqual(nameUebernehmen(daten, liste, "1", "Freie Bühne"), { ...vorher, name: "Freie Bühne" });
  assert.deepEqual(daten, vorher, "die alten Daten bleiben");
  assert.throws(() => nameUebernehmen(daten, liste, "1", "Etwas anderes"), /inzwischen geändert/);
  assert.throws(() => nameUebernehmen({ ...daten, name: "Freie Bühne" }, liste, "1", "Freie Bühne"), /inzwischen geändert/);
  // Während der Anmeldung hat eine andere Organisation den Namen bekommen.
  assert.throws(() => nameUebernehmen(daten, orgListe([o("1", "Nord"), o("2", "freie bühne")], [], {}, "1"), "1", "Freie Bühne"), /schon eine Organisation/);
  // In einer eingelesenen Sicherung ist die Kopplung weg, also auch der Vorschlag.
  assert.equal(nameAusDispo(ohneKopplung(daten), liste, "1").art, "keiner");
});
