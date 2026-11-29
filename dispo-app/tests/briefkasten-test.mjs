// Tests für den Briefkasten der Handy-Seite (server/mitwirken/briefkasten.js).
// Start: npm test. Läuft mit genau der Bibliothek, die auch das Handy lädt
// (server/mitwirken/hpke.js). Node rechnet mit WebCrypto wie der Browser;
// im Browser (Chromium) am 30.11.2026 von Hand gegengeprüft, iPhone-Safari
// erst nach dem Deploy (WebCrypto gibt es nur über HTTPS).
//
// Das Gegenstück (Öffnen) ist Rust: src-tauri/src/briefkasten.rs. Den
// gemeinsamen Prüffall schreibt tools/briefkasten-vektor.mjs.
import assert from "node:assert/strict";
import * as B from "../../server/mitwirken/briefkasten.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("briefkasten.js (Handy)");

const utf8 = (s) => new TextEncoder().encode(s);
const IKM = Uint8Array.from({ length: 32 }, (_, i) => i + 1);

async function paar() {
  const s = B.suite();
  const kp = await s.kem.deriveKeyPair(IKM.buffer);
  return { kp, oeffentlich: B.zuB64u(await s.kem.serializePublicKey(kp.publicKey)) };
}

async function oeffnen(kp, verschlossen, bindung) {
  const s = B.suite();
  const ctx = await s.createRecipientContext({ recipientKey: kp.privateKey, enc: B.ausB64u(verschlossen.enc), info: utf8(B.INFO) });
  return JSON.parse(new TextDecoder().decode(await ctx.open(B.ausB64u(verschlossen.text), utf8(bindung))));
}

await test("base64url hin und zurück, Unsinn = null", () => {
  const b = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(B.ausB64u(B.zuB64u(b)), b);
  assert.ok(!B.zuB64u(b).includes("=") && !B.zuB64u(b).includes("+") && !B.zuB64u(b).includes("/"));
  assert.equal(B.ausB64u("a+b"), null);
  assert.equal(B.ausB64u(5), null);
});

await test("Öffentlicher Schlüssel: 65 Byte, unkomprimiert", async () => {
  const { oeffentlich } = await paar();
  assert.equal(oeffentlich.length, 87);
  assert.ok(B.oeffentlichGueltig(oeffentlich));
  assert.ok(!B.oeffentlichGueltig(oeffentlich.slice(0, -2)));
  assert.ok(!B.oeffentlichGueltig("A" + oeffentlich.slice(1)), "erstes Byte muss 4 sein");
  assert.ok(!B.oeffentlichGueltig(""));
  await assert.rejects(B.verschliessen("kaputt", {}, "x"), /unvollständig/);
});

await test("Verschließen und mit dem privaten Teil wieder öffnen", async () => {
  const { kp, oeffentlich } = await paar();
  const inhalt = { zuschauer: 87, vorkommnisse: "Lichtpult fiel kurz aus – „Ä Ö Ü“ 🎭" };
  const bindung = B.bindungText("t1", "ab12");
  const v = await B.verschliessen(oeffentlich, inhalt, bindung);
  assert.deepEqual(Object.keys(v).sort(), ["enc", "text"]);
  assert.ok(!v.text.includes("Lichtpult") && !JSON.stringify(v).includes("87"), "Klartext nicht sichtbar");
  assert.deepEqual(await oeffnen(kp, v, bindung), inhalt);
  // Jedes Mal anders (frischer Einmal-Schlüssel).
  const v2 = await B.verschliessen(oeffentlich, inhalt, bindung);
  assert.notEqual(v2.enc, v.enc);
  assert.notEqual(v2.text, v.text);
});

await test("Anderer Abend oder anderer Link: lässt sich nicht öffnen", async () => {
  const { kp, oeffentlich } = await paar();
  const v = await B.verschliessen(oeffentlich, { zuschauer: 1 }, B.bindungText("t1", "ab12"));
  await assert.rejects(oeffnen(kp, v, B.bindungText("t2", "ab12")));
  await assert.rejects(oeffnen(kp, v, B.bindungText("t1", "cd34")));
  // Verändert (ein Zeichen): ebenfalls nicht.
  const kaputt = { ...v, text: (v.text[0] === "A" ? "B" : "A") + v.text.slice(1) };
  await assert.rejects(oeffnen(kp, kaputt, B.bindungText("t1", "ab12")));
});

console.log(`\n${n} Tests bestanden.`);
