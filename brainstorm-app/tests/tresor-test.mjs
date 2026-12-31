// Prüft die Brücke zum Tresor, vor allem „ohne Passwort“. Der Rust-Teil ist
// hier nachgestellt; echte Verschlüsselung prüfen die Tests in src-tauri/src/tresor.rs.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as tresor from "../src/lib/tresor.js";

let rufe, antwort;
beforeEach(() => ((rufe = []), (antwort = () => null)));
globalThis.window = { __TAURI_INTERNALS__: { invoke: async (c, a) => (rufe.push([c, a]), antwort(c, a)) } };

test("der feste Text für „ohne Passwort“ ändert sich nie", () => {
  assert.equal(tresor.OHNE_PASSWORT, "brainstorm-3000: ohne Passwort");
});

test("anlegen mit und ohne Passwort", async () => {
  antwort = () => "id1";
  const ohne = await tresor.erstellen("", "Nord", "0.1.0");
  assert.equal(rufe[0][1].passwort, tresor.OHNE_PASSWORT);
  assert.deepEqual([ohne.id, ohne.schutz, ohne.daten.name], ["id1", false, "Nord"]);
  assert.equal((await tresor.erstellen("geheim123", "Süd", "0.1.0")).schutz, true);
  assert.equal(rufe[1][1].passwort, "geheim123");
});

test("ohne Passwort öffnen: keine da ist kein Fehler, kaputte Datei schon", async () => {
  antwort = () => Promise.reject("falsches_passwort");
  assert.deepEqual(await tresor.ohnePasswortOeffnen(), []);
  await assert.rejects(tresor.entsperren("x"), /Passwort stimmt nicht/);
  antwort = () => Promise.reject("beschädigt");
  await assert.rejects(tresor.ohnePasswortOeffnen(), (e) => e === "beschädigt");
});

test("Passwort setzen und abschalten: nur diese Organisation", async () => {
  await tresor.passwortAendern("id1", "", "neu12345", { a: 1 });
  await tresor.passwortAendern("id1", "neu12345", "", {});
  assert.deepEqual(rufe.map(([, a]) => [a.altesPasswort, a.neuesPasswort, a.geteilte]), [[tresor.OHNE_PASSWORT, "neu12345", false], ["neu12345", tresor.OHNE_PASSWORT, false]]);
  antwort = () => Promise.reject("falsches_passwort");
  await assert.rejects(tresor.passwortAendern("id1", "x", "neu12345", {}), /bisherige Passwort/);
});

test("Merken nach Passwortwechsel: nur mit Häkchen, sonst wird Früheres vergessen", async () => {
  assert.equal(await tresor.merkenNachWechsel("id1", false), "");
  assert.equal(await tresor.merkenNachWechsel("id1", true), "");
  assert.deepEqual(rufe, [["merken_vergessen", { orgs: ["id1"] }], ["merken_anlegen", { orgs: ["id1"] }]]);
  assert.ok(!JSON.stringify(rufe).includes("asswort"), "das Passwort selbst geht nie mit");
  antwort = () => Promise.reject("kein Zugriff");
  assert.match(await tresor.merkenNachWechsel("id1", true), /nicht geklappt/);
  assert.match(await tresor.merkenNachWechsel("id1", false), /weiterhin ohne Passwort/);
});

test("Merken ist überall aus, bis man es ankreuzt", async () => {
  const fs = await import("node:fs");
  for (const f of ["OrgPasswort", "OrgNeu", "Sperrbildschirm"]) assert.match(fs.readFileSync(new URL(`../src/lib/${f}.svelte`, import.meta.url), "utf8"), /let merken = \$state\(false\);/, f);
});

test("Gemerkte Organisation öffnen: nur wenn genau sie gemerkt ist", async () => {
  const { neueOrganisation } = await import("../src/lib/brainstorm.js");
  const datei = (id) => ({ id, daten: JSON.stringify(neueOrganisation(id, "2026-12-26T10:00:00.000Z", "0.2.1")) });
  antwort = (c) => (c === "merken_liste" ? ["a", "b"] : ["a", "b"].map(datei));
  assert.deepEqual((await tresor.gemerktOeffnen("a")).map((o) => [o.id, o.schutz]), [["a", true], ["b", true]]);
  // Nicht gemerkt: Der Tresor wird gar nicht erst nach Schlüsseln gefragt.
  rufe = [];
  assert.deepEqual(await tresor.gemerktOeffnen("c"), []);
  assert.deepEqual(rufe.map(([c]) => c), ["merken_liste"]);
  // Anderes Windows-Konto oder Passwort inzwischen geändert.
  antwort = (c) => (c === "merken_liste" ? ["a"] : Promise.reject("merken_ungueltig"));
  assert.deepEqual(await tresor.gemerktOeffnen("a"), []);
});

test("Beim Start und nach „Sperren“ geht nichts Gemerktes von allein auf", async () => {
  const fs = await import("node:fs");
  const app = fs.readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
  const start = app.slice(app.indexOf("async function anfangen()"), app.indexOf("async function fokusInhalt()"));
  assert.ok(start.includes("ohnePasswortOeffnen") && !/gemerktOeffnen|merkenEntsperren/.test(start));
  assert.equal(app.split("gemerktOeffnen(").length, 2, "nur ein Weg: der Klick auf die Organisation");
});
