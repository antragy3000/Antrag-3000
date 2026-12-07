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

// ---- A2: Neues zählen, Sammel-Meldung ----

const mitAntworten = (zusagen, meldungen, eingang) => ({
  ...leer(),
  vorschlaege: [{ id: "vs1", antworten: zusagen }],
  anfragen: [{ id: "an1", meldungen }],
  berichte_eingang: eingang,
});

test("Neues zählen: neue und geänderte Antworten, neue offene Berichte – Gleiches nicht", () => {
  const vorher = mitAntworten({ lea: { wert: "komme", fassung: "f1", geaendert_am: "1" } }, { lea: { antworten: [1], geaendert_am: "1" } }, [{ id: "b1", erledigt: "" }]);
  assert.deepEqual(bn.neuesZaehlen(vorher, vorher), { zusagen: 0, anfragen: 0, berichte: 0 });
  const nachher = mitAntworten(
    { lea: { wert: "kann_nicht", fassung: "f1", geaendert_am: "2" }, max: { wert: "komme", fassung: "f1", geaendert_am: "2" } },
    { lea: { antworten: [1], geaendert_am: "1" }, max: { antworten: [2], geaendert_am: "2" } },
    [{ id: "b1", erledigt: "" }, { id: "b2", erledigt: "" }, { id: "b3", erledigt: "ja" }],
  );
  assert.deepEqual(bn.neuesZaehlen(vorher, nachher), { zusagen: 2, anfragen: 1, berichte: 1 });
  assert.deepEqual(bn.neuesZaehlen(null, null), { zusagen: 0, anfragen: 0, berichte: 0 });
});

test("Sammel-Meldung: eine für alles, Einzahl/Mehrzahl, nur eingeschaltete Arten, ohne Namen", () => {
  const d = leer();
  assert.equal(bn.sammelMeldung(d, { zusagen: 0, anfragen: 0, berichte: 0 }), null);
  const m = bn.sammelMeldung(d, { zusagen: 1, anfragen: 2, berichte: 1 });
  assert.equal(m.titel, "Freie Bühne");
  assert.equal(m.text, "1 neue Zu- oder Absage · 2 neue Antworten auf Anfragen · 1 neuer Abendbericht – im Eingang.");
  assert.equal(m.ziel, "eingang");
  assert.ok(bn.ZIELE.includes(m.ziel));
  assert.equal(bn.sammelMeldung(d, { zusagen: 3, anfragen: 1, berichte: 2 }).text, "3 neue Zu- und Absagen · 1 neue Antwort auf eine Anfrage · 2 neue Abendberichte – im Eingang.");
  const teilweise = bn.setzen(bn.setzen(d, "zusagen", false), "berichte", false);
  assert.equal(bn.sammelMeldung(teilweise, { zusagen: 5, anfragen: 0, berichte: 5 }), null);
  assert.equal(bn.sammelMeldung(teilweise, { zusagen: 5, anfragen: 1, berichte: 5 }).text, "1 neue Antwort auf eine Anfrage – im Eingang.");
  const gross = bn.sammelMeldung({ ...d, name: "X".repeat(200) }, { zusagen: 9999, anfragen: 9999, berichte: 9999 });
  assert.ok(gross.titel.length <= 80 && gross.text.length <= 300, "passt in die Grenzen von Rust");
});

console.log(`  ${n} Tests grün.`);
