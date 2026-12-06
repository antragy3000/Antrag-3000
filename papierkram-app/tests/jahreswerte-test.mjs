// Erinnerung an die Werte, die sich jährlich ändern (src/lib/werte.js,
// JAHRESWERTE). Aufruf (im Ordner papierkram-app): npm test
//
// Zwei Teile:
// 1. Tests mit festem Datum: rechnet die Erinnerung richtig?
// 2. Die ECHTE Erinnerung mit dem heutigen Datum. Sie lässt `npm test` NICHT
//    scheitern (sonst wäre wochenlang alles rot, während man auf das
//    Finanzministerium wartet) – sie steht aber unübersehbar am Ende.
import assert from "node:assert/strict";
import { JAHRESWERTE, jahreswerteStand, ERSTES_JAHR } from "../src/lib/werte.js";

let n = 0;
function test(name, fn) { fn(); n++; console.log("  ✓ " + name); }
const ids = (liste) => liste.map((x) => `${x.id} ${x.jahr}`).sort();

test("Jeder Jahreswert sagt, wann, wo und wie man nachsieht", () => {
  assert.ok(JAHRESWERTE.length >= 4);
  for (const w of JAHRESWERTE) {
    assert.ok(w.id && w.titel && w.erscheint && w.quelle && w.wo, w.id);
    assert.equal(typeof w.geprueft(ERSTES_JAHR), "boolean", w.id);
    assert.match(w.faellig(2030), /^2030-\d\d-\d\d$/, w.id);
  }
});

test("Stand 24.11.2026: alles für 2026 geprüft, Werte für 2027 bald fällig", () => {
  const s = jahreswerteStand("2026-11-24");
  assert.deepEqual(ids(s.ueberfaellig), []);
  assert.deepEqual(ids(s.bald), ["geschenke 2027", "kleinunternehmer 2027", "rechnungen 2027", "ustva 2027", "verein 2027", "voranmeldung 2027"]);
});

test("Jahre vor dem ersten Papierkram-Jahr werden nicht angemahnt", () => {
  const s = jahreswerteStand("2026-03-01");
  assert.ok(![...s.ueberfaellig, ...s.bald].some((x) => x.jahr < ERSTES_JAHR));
});

test("Anlage EÜR 2027: im Sommer noch nichts, ab August „bald“, ab Oktober überfällig", () => {
  const hat = (heute, liste) => jahreswerteStand(heute)[liste].some((x) => x.id === "anlage_euer" && x.jahr === 2027);
  assert.equal(hat("2027-06-01", "bald") || hat("2027-06-01", "ueberfaellig"), false);
  assert.equal(hat("2027-08-15", "bald"), true);
  assert.equal(hat("2027-10-01", "ueberfaellig"), true);
});

test("Die Quelle nennt das richtige Jahr", () => {
  const e = jahreswerteStand("2027-10-02").ueberfaellig.find((x) => x.id === "anlage_euer");
  assert.match(e.quelle, /Anlage EÜR 2027/);
});

console.log(`jahreswerte-test: ${n} Tests bestanden.`);

// ---- 2. Die echte Erinnerung ----
const heute = new Date().toISOString().slice(0, 10);
const { ueberfaellig, bald } = jahreswerteStand(heute);
if (ueberfaellig.length || bald.length) {
  const zeile = (x) => `   • ${x.titel} ${x.jahr} (fällig ${x.faellig.split("-").reverse().join(".")})\n       Quelle: ${x.quelle}\n       Eintragen: ${x.wo}`;
  console.log("\n" + "═".repeat(72));
  console.log(" ⚠  JAHRESWERTE – Stand " + heute.split("-").reverse().join("."));
  if (ueberfaellig.length) console.log("\n Noch nicht geprüft, obwohl schon fällig:\n" + ueberfaellig.map(zeile).join("\n"));
  if (bald.length) console.log("\n Bald fällig (die Quelle erscheint meist kurz vorher):\n" + bald.map(zeile).join("\n"));
  console.log("\n Anleitung: docs-intern/buchhaltung/Jahreswerte-Pruefliste.md");
  console.log("═".repeat(72));
}
