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
import * as bk from "../src/lib/briefkasten.js";
import * as wl from "../src/lib/weblinks.js";
import * as L from "../../server/mitwirken/logik.js";
import { sha256Hex } from "../src/lib/team.js";
import { linkGrabstein } from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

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
  // Klartext nicht sichtbar – weder als Text noch in den Bytes. (Keine kurzen
  // Proben wie „87“: die kämen im Zeichensalat auch zufällig mal vor.)
  const bytes = new TextDecoder("latin1").decode(B.ausB64u(v.text));
  assert.ok(!v.text.includes("Lichtpult") && !bytes.includes("Lichtpult") && !bytes.includes("vorkommnisse"), "Klartext nicht sichtbar");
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

// ---- Dispo: Briefkasten je Planung (src/lib/briefkasten.js, W5-1)
console.log("briefkasten.js (Dispo)");

// Ersatz für den Rust-Befehl briefkasten_neu: dasselbe Ableiten (DeriveKeyPair).
async function rustErsatz(befehl) {
  assert.equal(befehl, "briefkasten_neu");
  const s = B.suite();
  const kp = await s.kem.deriveKeyPair(IKM.buffer);
  return {
    privat: Array.from(new Uint8Array(await s.kem.serializePrivateKey(kp.privateKey))),
    oeffentlich: Array.from(new Uint8Array(await s.kem.serializePublicKey(kp.publicKey))),
  };
}
const S = "AAAAAAAAAAAAAAAAAAAAAA";
const K = "BBBBBBBBBBBBBBBBBBBBBB";
const plan = () => ({
  name: "Theater",
  weblinks: [
    { id: "wl-1", person_id: "lea", seite_schluessel: S, kalender_schluessel: K, gesperrt_am: null },
    { id: "wl-0", person_id: "lea", gesperrt_am: "2026-11-01" },
  ],
});

await test("Nachrüsten: Schlüssel und Fingerabdrücke kommen dazu", async () => {
  const d = plan();
  assert.ok(bk.noetig(d));
  assert.equal(bk.oeffentlich(d), null);
  const neu = await bk.nachruesten(d, rustErsatz, "2026-11-30");
  assert.ok(!bk.noetig(neu));
  assert.equal(neu.briefkasten.angelegt_am, "2026-11-30");
  assert.equal(neu.briefkasten.privat.length, 43);
  assert.match(bk.oeffentlich(neu), /^B[A-Za-z0-9_-]{86}$/);
  assert.equal(neu.weblinks[0].seite_fp, await sha256Hex(S));
  assert.equal(neu.weblinks[1].seite_fp, undefined, "Grabstein ohne Schlüssel: nichts zu rechnen");
  assert.equal(d.briefkasten, undefined, "alte Daten unverändert");
});

await test("Speichern und wieder Laden behält Schlüssel und Fingerabdrücke", async () => {
  const d = await bk.nachruesten({ ...neueOrganisation("Theater", "2026-11-30T10:00:00Z", "0.0.0"), weblinks: plan().weblinks }, rustErsatz, "2026-11-30");
  const geladen = normalisieren(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(geladen.briefkasten, d.briefkasten);
  assert.equal(geladen.weblinks[0].seite_fp, d.weblinks[0].seite_fp);
  assert.ok(!bk.noetig(geladen), "nach dem Laden kein neuer Schlüssel");
});

await test("Ein vorhandener Schlüssel wird nie ersetzt", async () => {
  const mit = await bk.nachruesten(plan(), rustErsatz, "2026-11-30");
  const mehr = { ...mit, weblinks: [...mit.weblinks, { id: "wl-2", seite_schluessel: K }] };
  const nochmal = await bk.nachruesten(mehr, () => assert.fail("kein neuer Schlüssel"), "2026-12-01");
  assert.deepEqual(nochmal.briefkasten, mit.briefkasten);
  assert.equal(nochmal.weblinks[2].seite_fp, await sha256Hex(K));
  // Kaputte Antwort: Fehler statt halbem Schlüssel.
  await assert.rejects(bk.nachruesten(plan(), async () => ({ privat: [1, 2], oeffentlich: [] }), "2026-11-30"), /nicht angelegt/);
});

await test("Link mit Briefkasten: Handy verschließt, der private Teil öffnet", async () => {
  const d = await bk.nachruesten(plan(), rustErsatz, "2026-11-30");
  const l = L.schluesselAusText(wl.adressen(d.weblinks[0], bk.oeffentlich(d)).seite);
  assert.equal(l.b, d.briefkasten.oeffentlich);
  const bindung = B.bindungText("vor1", d.weblinks[0].seite_fp);
  const v = await B.verschliessen(l.b, { zuschauer: 5 }, bindung);
  const s = B.suite();
  const privat = await s.kem.deserializePrivateKey(B.ausB64u(d.briefkasten.privat).buffer);
  const ctx = await s.createRecipientContext({ recipientKey: privat, enc: B.ausB64u(v.enc), info: utf8(B.INFO) });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(await ctx.open(B.ausB64u(v.text), utf8(bindung)))), { zuschauer: 5 });
});

await test("Strg+Z nimmt den Briefkasten nicht weg (und bringt keinen alten zurück)", async () => {
  const jetzt = await bk.nachruesten(plan(), rustErsatz, "2026-11-30");
  assert.deepEqual(bk.mitAktuellemBriefkasten({ name: "alt" }, jetzt), { name: "alt", briefkasten: jetzt.briefkasten });
  assert.deepEqual(bk.mitAktuellemBriefkasten({ name: "alt", briefkasten: { privat: "x" } }, { name: "neu" }), { name: "alt" });
});

await test("Gesperrter Link behält seinen Fingerabdruck, nie die Schlüssel", () => {
  const g = linkGrabstein({ id: "wl-1", person_id: "lea", seite_schluessel: S, kalender_schluessel: K, seite_fp: "ab12", angelegt_am: "2026-11-01", gueltig_bis: "2027-01-01" }, "2026-11-30");
  assert.equal(g.seite_fp, "ab12");
  assert.ok(!("seite_schluessel" in g) && !("kalender_schluessel" in g));
  assert.ok(!("seite_fp" in linkGrabstein({ id: "wl-1", person_id: "lea" }, "2026-11-30")));
});

console.log(`\n${n} Tests bestanden.`);
