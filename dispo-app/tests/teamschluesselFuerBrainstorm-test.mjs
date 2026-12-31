// Tests für den Schlüssel fürs Teilen an Brainstorm 3000
// (src/lib/teamschluesselFuerBrainstorm.js). Start: npm test
// Alle Daten erfunden. Rechnen und Verpacken prüft Rust (teamschluessel.rs, postfach.rs).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as ts from "../src/lib/teamschluesselFuerBrainstorm.js";
import * as vb from "../src/lib/verbindungen.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("teamschluesselFuerBrainstorm.js");

const JETZT = "2026-12-28T17:00:00.000Z";
const BK = { kopplung_id: "ef".repeat(16), schluessel: "12".repeat(32) };
const TEAM = { id: "11".repeat(16), wert: "ab".repeat(32) };
const org = () => neueOrganisation("Freie Bühne", JETZT, "0.5.1");
const angeboten = (d) => vb.brainstormAngebotSetzen(d, BK, JETZT);
const gekoppelt = (d) => vb.gekoppeltSetzen(angeboten(d), BK.kopplung_id, { id: "bs", name: "Ideen" }, JETZT, "brainstorm");
const imTeam = (d, extra = {}) => ({ ...d, team: { adresse: "team.example:8443", ausweis_pem: "AUSWEIS", ca_pem: "", plan_id: "plan-1", team_schluessel: TEAM, ...extra } });
const konto = (programme) => JSON.stringify({ kennung: "KONTO1", name: "Freie Bühne", computer: "Laptop", gruender: true, programme, app: "dispo" });

/** Attrappe statt Rust: zählt die Aufrufe; `s.konto` lässt sich im Test ändern. */
function welt(daten, programme = ["brainstorm", "dispo"]) {
  const s = { daten, konto: konto(programme), aufrufe: [], zeit: Date.parse(JETZT) };
  s.aufruf = async (befehl, args) => {
    s.aufrufe.push([befehl, args]);
    if (befehl === "konto_lesen") {
      if (s.konto instanceof Error) throw s.konto;
      return s.konto;
    }
    if (befehl === "brainstorm_teamschluessel_ablegen") return null;
    throw new Error("unerwartet " + befehl);
  };
  s.z = ts.zusteller({ lesen: () => s.daten, aufruf: s.aufruf, uhr: () => s.zeit });
  s.abgelegt = () => s.aufrufe.filter((a) => a[0] === "brainstorm_teamschluessel_ablegen").length;
  s.gefragt = () => s.aufrufe.filter((a) => a[0] === "konto_lesen").length;
  return s;
}
const fertig = () => imTeam(gekoppelt(org()));

await test("Alles da: erst das Konto fragen, dann ablegen, mit der Kennung vom Server", async () => {
  const w = welt(fertig());
  assert.equal(await ts.ablegen({ lesen: () => w.daten, aufruf: w.aufruf, jetzt: JETZT }), "abgelegt");
  assert.deepEqual(w.aufrufe.map((a) => a[0]), ["konto_lesen", "brainstorm_teamschluessel_ablegen"]);
  assert.deepEqual(w.aufrufe[1][1], { kopplungId: BK.kopplung_id, schluessel: BK.schluessel, teamSchluessel: TEAM, kontoKennung: "KONTO1", jetzt: JETZT });
});

await test("Ohne Kopplung, Team oder Schlüssel: nichts ablegen, nicht einmal fragen", async () => {
  for (const [was, d] of Object.entries({
    "nicht gekoppelt": imTeam(org()),
    "nur angeboten": imTeam(angeboten(org())),
    "kein Team": gekoppelt(org()),
    "ohne Ausweis": imTeam(gekoppelt(org()), { ausweis_pem: "" }),
    "ohne Schlüssel": imTeam(gekoppelt(org()), { team_schluessel: null }),
    "kaputter Schlüssel": imTeam(gekoppelt(org()), { team_schluessel: { id: TEAM.id, wert: "zz" } }),
    "gesperrt": null,
  })) {
    const w = welt(d);
    assert.equal(ts.merkmal(d), null, was);
    await w.z.start("o");
    await w.z.verbunden("o");
    assert.equal(w.aufrufe.length, 0, was);
  }
});

await test("Brainstorm nicht im Team oder in einem anderen Konto: nichts ablegen", async () => {
  // Der Server nennt nur Programme DIESES Kontos auf DIESEM Computer.
  const w = welt(fertig(), ["antrag", "dispo"]);
  assert.equal(await ts.ablegen({ lesen: () => w.daten, aufruf: w.aufruf, jetzt: JETZT }), "nicht_im_team");
  assert.equal(w.abgelegt(), 0);
});

await test("Kopplung während der Frage gelöst oder gewechselt: nichts ablegen", async () => {
  for (const danach of [vb.brainstormLoesen(fertig()), null, imTeam(gekoppelt(org()), { plan_id: "plan-2" })]) {
    const w = welt(fertig());
    const aufruf = async (b, a) => {
      const r = await w.aufruf(b, a);
      if (b === "konto_lesen") w.daten = danach;
      return r;
    };
    assert.equal(await ts.ablegen({ lesen: () => w.daten, aufruf, jetzt: JETZT }), "nicht_bereit");
    assert.equal(w.abgelegt(), 0);
  }
});

await test("Nach dem Entsperren genau einmal, nach neuem Koppeln noch einmal", async () => {
  const w = welt(fertig());
  await Promise.all([w.z.start("o"), w.z.start("o")]);
  await w.z.start("o");
  await w.z.verbunden("o");
  assert.equal(w.abgelegt(), 1);
  assert.equal(w.gefragt(), 1);
  const NEU = { kopplung_id: "cd".repeat(16), schluessel: "34".repeat(32) };
  w.daten = imTeam(vb.gekoppeltSetzen(vb.brainstormAngebotSetzen(org(), NEU, JETZT), NEU.kopplung_id, { id: "bs", name: "" }, JETZT, "brainstorm"));
  await w.z.start("o");
  assert.equal(w.abgelegt(), 2);
});

await test("Offline: still, kein Dauerversuch, beim nächsten Programmstart wieder", async () => {
  const w = welt(fertig());
  w.konto = new Error("Server nicht erreichbar");
  await w.z.start("o");
  await w.z.start("o");
  await w.z.takt();
  assert.equal(w.gefragt(), 1);
  assert.equal(w.abgelegt(), 0);
  const neu = welt(fertig()); // neuer Programmstart, wieder online
  await neu.z.start("o");
  assert.equal(neu.abgelegt(), 1);
});

await test("Gleich nach dem Verbinden: warten, bis Brainstorm im Team ist, dann aufhören", async () => {
  const w = welt(fertig(), ["dispo"]);
  await w.z.start("o");
  w.z.erwarten("o");
  await w.z.takt();
  assert.equal(w.abgelegt(), 0);
  w.konto = new Error("offline"); // zwischendurch weg: weiter warten
  await w.z.takt();
  w.konto = konto(["brainstorm", "dispo"]);
  await w.z.takt();
  assert.equal(w.abgelegt(), 1);
  const bisher = w.aufrufe.length;
  await w.z.takt();
  assert.equal(w.aufrufe.length, bisher);
  // Nimmt niemand an, hört das Nachsehen nach 24 Stunden auf.
  const x = welt(fertig(), ["dispo"]);
  x.z.erwarten("o");
  x.zeit += ts.WARTEN_MS + 1;
  await x.z.takt();
  x.zeit = Date.parse(JETZT);
  await x.z.takt();
  assert.equal(x.aufrufe.length, 0);
});

await test("Wächter: Der Schlüssel hat nur einen Weg und wird nirgends gezeigt oder protokolliert", () => {
  const dateien = (ordner) =>
    readdirSync(new URL(ordner, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dateien(`${ordner}${e.name}/`) : /\.(js|svelte|rs)$/.test(e.name) ? [`${ordner}${e.name}`] : [],
    );
  const lesen = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const wer = (wort, wo) => dateien(wo).filter((p) => lesen(p).includes(wort)).sort();
  assert.deepEqual(wer("brainstorm_teamschluessel_ablegen", "../src/"), ["../src/lib/teamschluesselFuerBrainstorm.js"]);
  // Wer den Team-Schlüssel an Rust reicht: die drei Wege in team.js und dieser.
  assert.deepEqual(wer("teamSchluessel:", "../src/"), ["../src/lib/team.js", "../src/lib/teamschluesselFuerBrainstorm.js"]);
  // Keine Oberfläche gibt ihn aus, kein Protokoll bekommt ihn.
  for (const p of dateien("../src/")) {
    for (const zeile of lesen(p).split("\n")) {
      if (/console\.|\{@html/.test(zeile)) assert.ok(!/schluessel/i.test(zeile), `${p}: ${zeile.trim()}`);
      assert.ok(!/\{[^{}]*team_schluessel\.wert[^{}]*\}\s*</.test(zeile), `${p}: ${zeile.trim()}`);
    }
  }
  // Rust: Der Befehl gibt nichts zurück, der neue Schlüssel lässt sich weder ausgeben noch ans Fenster schicken.
  const post = lesen("../src-tauri/src/postfach.rs");
  assert.match(post, /pub fn brainstorm_teamschluessel_ablegen\([^)]*\) -> Result<\(\), String>/);
  const schl = lesen("../src-tauri/src/teamschluessel.rs");
  assert.match(schl, /Serialize: So gerät er weder in eine Meldung noch ins Fenster\.\npub\(crate\) struct BrainstormSchluessel/);
  assert.deepEqual(wer("brainstorm_ableiten", "../src-tauri/src/"), ["../src-tauri/src/postfach.rs", "../src-tauri/src/teamschluessel.rs"]);
  for (const t of [post, schl]) assert.ok(!/(println|eprintln|dbg|print)!\(/.test(t), "Protokoll-Ausgabe");
});

console.log(`${n} Tests bestanden.`);
