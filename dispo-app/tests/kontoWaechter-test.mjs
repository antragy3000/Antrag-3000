// Tests: Die Team-Zeile der Karten bleibt aktuell (src/lib/kontoWaechter.js).
// Start: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EILIG_MS, kontoWaechter, RUHIG_MS, TAKT_MS } from "../src/lib/kontoWaechter.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("kontoWaechter.js");

function aufbau(antwort = () => "anbieten") {
  const p = { zeit: 0, gefragt: 0, stand: "unbekannt", hoerer: {}, an: true };
  p.w = kontoWaechter({
    lesen: async () => antwort(++p.gefragt),
    setzen: (s) => (p.stand = s),
    zustand: () => p.stand,
    fenster: { addEventListener: (a, f) => (p.hoerer[a] = f), removeEventListener: (a) => delete p.hoerer[a] },
    uhr: () => p.zeit,
    takt: (f, ms) => (assert.equal(ms, TAKT_MS), (p.schlag = f), 7),
    taktAus: (id) => (assert.equal(id, 7), (p.an = false)),
  });
  p.warten = async (ms) => {
    for (let t = 0; t < ms; t += TAKT_MS) {
      p.zeit += TAKT_MS;
      await p.schlag();
    }
  };
  return p;
}
const ruhe = () => new Promise((r) => setTimeout(r));

await test("Im anderen Programm verbunden: Die Karte merkt es nach dem Vorschlag in zehn Sekunden", async () => {
  let imTeam = false;
  const p = aufbau(() => (imTeam ? "verbunden" : "anbieten"));
  await ruhe();
  assert.equal(p.stand, "anbieten");
  p.w.vorgeschlagen();
  await p.warten(30_000);
  assert.equal(p.gefragt, 4);
  imTeam = true;
  await p.warten(TAKT_MS);
  assert.equal(p.stand, "verbunden");
  await p.warten(10 * RUHIG_MS);
  assert.equal(p.gefragt, 5, "im Team: keine Fragen mehr im Takt");
});

await test("Ohne Vorschlag jede Minute, nach der eiligen Zeit wieder", async () => {
  const p = aufbau();
  await ruhe();
  await p.warten(RUHIG_MS);
  assert.equal(p.gefragt, 2);
  p.w.vorgeschlagen();
  await p.warten(EILIG_MS);
  const da = p.gefragt;
  await p.warten(3 * RUHIG_MS);
  assert.ok(p.gefragt - da <= 3);
});

await test("Zurück im Dispo-Fenster: sofort nachsehen, auch wenn es schon im Team war", async () => {
  const p = aufbau((i) => (i === 1 ? "verbunden" : "anbieten"));
  await ruhe();
  p.hoerer.focus();
  await ruhe();
  assert.equal(p.stand, "anbieten");
});

await test("Alte Antworten zählen nicht, offline bleibt der Stand, Stopp räumt auf", async () => {
  const offen = [];
  const p = aufbau(() => new Promise((ja, nein) => offen.push({ ja, nein })));
  await ruhe();
  p.w.melden("verbunden");
  offen[0].ja("anbieten");
  await ruhe();
  assert.equal(p.stand, "verbunden", "ältere Antwort überschreibt den Klick nicht");
  p.w.nachsehen();
  offen[1].nein(new Error("offline"));
  await ruhe();
  assert.equal(p.stand, "verbunden");
  p.w.nachsehen();
  p.w.stopp();
  offen[2].ja("anbieten");
  await ruhe();
  assert.equal(p.stand, "verbunden");
  assert.deepEqual([p.an, p.hoerer], [false, {}]);
});

await test("Beide Karten benutzen ihn", () => {
  for (const k of ["VerbindungAntrag", "VerbindungBrainstorm"]) {
    const t = readFileSync(new URL(`../src/lib/${k}.svelte`, import.meta.url), "utf8");
    assert.match(t, /kontoWaechter\(\{/, k);
    assert.match(t, /waechter\?\.vorgeschlagen\(\)/, k);
  }
});

console.log(`\n${n} Tests bestanden.`);
