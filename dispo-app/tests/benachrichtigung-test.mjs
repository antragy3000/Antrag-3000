// Tests für die Benachrichtigungs-Schalter (src/lib/benachrichtigung.js, Push A1).
// Start: npm test
import assert from "node:assert/strict";
import * as bn from "../src/lib/benachrichtigung.js";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("benachrichtigung.js");

const JETZT = "2027-01-02T10:00:00.000Z";
const leer = () => neueOrganisation("Freie Bühne", JETZT, "0.1.0");

test("Ohne gespeicherten Stand ist alles an (alte Daten, Sicherungen)", () => {
  const d = leer();
  assert.equal("benachrichtigungen" in d, false);
  for (const a of bn.ARTEN) assert.equal(bn.an(d, a.id), true, a.id);
  assert.equal(bn.an(d, "gibt-es-nicht"), false);
});

test("Umschalten ändert nur die eine Art und gibt neue Daten zurück", () => {
  const d = leer();
  const neu = bn.setzen(d, "berichte", false);
  assert.equal("benachrichtigungen" in d, false, "alte Daten unverändert");
  assert.equal(bn.an(neu, "berichte"), false);
  assert.equal(bn.an(neu, "zusagen"), true);
  assert.equal(bn.an(bn.setzen(neu, "berichte", true), "berichte"), true);
  assert.throws(() => bn.setzen(d, "werbung", true), /gibt es nicht/);
});

test("Normalisieren: Kaputtes heißt „an“, spätere Schlüssel bleiben", () => {
  assert.deepEqual(bn.normalisieren(null), { zusagen: true, anfragen: true, berichte: true });
  assert.deepEqual(bn.normalisieren([false]), { zusagen: true, anfragen: true, berichte: true });
  const b = bn.normalisieren({ zusagen: false, anfragen: "nein", tagesplan: { an: true } });
  assert.equal(b.zusagen, false);
  assert.equal(b.anfragen, true, "nur ausdrückliches false schaltet aus");
  assert.deepEqual(b.tagesplan, { an: true });
});

test("Beim Öffnen (dispo.js normalisieren) bleibt der Stand erhalten", () => {
  const d = bn.setzen(leer(), "anfragen", false);
  const wieder = normalisieren(JSON.parse(JSON.stringify(d)));
  assert.equal(bn.an(wieder, "anfragen"), false);
  assert.equal("benachrichtigungen" in normalisieren(leer()), false, "ohne Umschalten kein neues Feld");
});

test("Wächter: Die Schalter gehen nie mit auf den Server (Stufe 1)", () => {
  const d = bn.setzen(leer(), "zusagen", false);
  for (const paket of [st.stufe3Paket(d), st.stufe2Paket(d), st.geteilterStand(d)]) {
    assert.equal(JSON.stringify(paket).includes("benachrichtigungen"), false);
  }
});

test("Probe-Meldung ist kurz und nennt nichts aus der Planung", () => {
  assert.ok(bn.PROBE.titel.length <= 80 && bn.PROBE.text.length <= 300);
});

console.log(`  ${n} Tests grün.`);
