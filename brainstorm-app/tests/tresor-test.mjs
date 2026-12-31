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
