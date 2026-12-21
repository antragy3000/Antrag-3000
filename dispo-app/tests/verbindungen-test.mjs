// Tests für die Kopplung mit Antrag 3000 (src/lib/verbindungen.js). Start: npm test
// Alle Daten erfunden. Das Gegenstück in Rust: src-tauri/src/postfach.rs.
import assert from "node:assert/strict";
import * as vb from "../src/lib/verbindungen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { stufe2Paket, stufe3Paket } from "../src/lib/stufen.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("verbindungen.js");

const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32) };
const JETZT = "2026-12-05T10:00:00.000Z";
const org = () => neueOrganisation("Freie Bühne", JETZT, "0.2.0");
const ok = (extra = {}) =>
  JSON.stringify({
    format: "antrag3000-dispo-ok",
    version: 1,
    kopplung_id: K.kopplung_id,
    organisation: { id: "org-a3k", name: "Freie Bühne Nord e. V." },
    app: { name: "Antrag 3000", version: "0.8.0" },
    erstellt_am: JETZT,
    dateien: [],
    ...extra,
  });

await test("Angebot merken: Status „angeboten“, Schlüssel im Tresor-Stand", () => {
  const d = vb.angebotSetzen(org(), K, JETZT);
  assert.deepEqual(vb.antragVon(d), { ...K, status: "angeboten", angeboten_am: JETZT, gekoppelt_am: "", partner: null });
  assert.equal(vb.statusText(d), "Wartet auf Antrag 3000: Dort den Code eingeben.");
  assert.equal(vb.statusText(org()), "Nicht gekoppelt.");
});

await test("Ungültige Kopplung wird nicht gespeichert", () => {
  assert.throws(() => vb.angebotSetzen(org(), { kopplung_id: "zz", schluessel: K.schluessel }, JETZT), /ungültig/);
  assert.throws(() => vb.angebotSetzen(org(), { kopplung_id: K.kopplung_id, schluessel: "kurz" }, JETZT), /ungültig/);
});

await test("Bestätigung wird streng geprüft", () => {
  const a = vb.antragVon(vb.angebotSetzen(org(), K, JETZT));
  assert.deepEqual(vb.okPruefen(ok(), a), { id: "org-a3k", name: "Freie Bühne Nord e. V." });
  assert.throws(() => vb.okPruefen("kein json", a), /fehlerhaft/);
  assert.throws(() => vb.okPruefen(ok({ format: "antrag3000-kopplung-ok" }), a), /fehlerhaft/, "Papierkram-Bestätigung");
  assert.throws(() => vb.okPruefen(ok({ format: "dispo3000-zahlen" }), a), /fehlerhaft/, "eigenes Format");
  assert.throws(() => vb.okPruefen(ok({ version: 2 }), a), /neueren Version/);
  assert.throws(() => vb.okPruefen(ok({ version: "1" }), a), /fehlerhaft/);
  assert.throws(() => vb.okPruefen(ok({ kopplung_id: "ef".repeat(16) }), a), /fehlerhaft/, "andere Kopplung");
  assert.throws(() => vb.okPruefen(ok({ dateien: [{ groesse: 1 }] }), a), /fehlerhaft/);
  assert.throws(() => vb.okPruefen(ok({ dateien: undefined }), a), /fehlerhaft/);
  assert.throws(() => vb.okPruefen(ok({ organisation: { id: "x", name: "N".repeat(201) } }), a), /fehlerhaft/);
  assert.throws(() => vb.okPruefen(ok({ organisation: "Name" }), a), /fehlerhaft/);
  // 200 Zeichen mit Emoji (wie Antrag 3000 kürzt) gehen durch.
  const emoji = "🎭".repeat(200);
  assert.equal(vb.okPruefen(ok({ organisation: { id: "x", name: emoji } }), a).name, emoji);
});

await test("Gekoppelt nur, wenn noch dieselbe Kopplung angeboten ist", () => {
  const d = vb.angebotSetzen(org(), K, JETZT);
  const g = vb.gekoppeltSetzen(d, K.kopplung_id, { id: "org-a3k", name: "Freie Bühne Nord e. V." }, "2026-12-05T10:05:00.000Z");
  assert.equal(vb.antragVon(g).status, "gekoppelt");
  assert.equal(vb.antragVon(g).schluessel, K.schluessel);
  assert.equal(vb.statusText(g), "Gekoppelt mit Antrag 3000 („Freie Bühne Nord e. V.“) seit 05.12.2026.");
  assert.equal(vb.gekoppeltSetzen(d, "ef".repeat(16), {}, JETZT), d, "andere Kopplung: nichts");
  assert.equal(vb.gekoppeltSetzen(g, K.kopplung_id, {}, JETZT), g, "schon gekoppelt: nichts");
  assert.equal(vb.gekoppeltSetzen(org(), K.kopplung_id, {}, JETZT).verbindungen, undefined, "abgebrochen: nichts");
  assert.throws(() => vb.angebotSetzen(g, K, JETZT), /schon mit Antrag 3000 gekoppelt/);
});

await test("Lösen entfernt nur die eigene Kopplung", () => {
  const d = vb.loesen(vb.angebotSetzen(org(), K, JETZT));
  assert.equal(vb.antragVon(d), null);
  assert.equal("verbindungen" in d, false, "leeres Feld verschwindet");
  const mitAnderem = { ...vb.angebotSetzen(org(), K, JETZT) };
  mitAnderem.verbindungen = { ...mitAnderem.verbindungen, spaeter: { x: 1 } };
  assert.deepEqual(vb.loesen(mitAnderem).verbindungen, { spaeter: { x: 1 } });
});

await test("Bestätigung im Postfach suchen (mit Attrappe statt Rust)", async () => {
  const d = vb.angebotSetzen(org(), K, JETZT);
  const aufrufe = [];
  const post = { "x-ok": ok() };
  const aufruf = async (befehl, args) => {
    aufrufe.push([befehl, args]);
    if (befehl === "antrag_post_liste") return [{ name: "x-projekte", teil: "projekte" }, { name: "x-ok", teil: "ok" }];
    if (befehl === "antrag_post_oeffnen") return post[args.name];
    throw new Error("unbekannt");
  };
  const r = await vb.bestaetigungSuchen(d, aufruf);
  assert.deepEqual(r, { kopplung_id: K.kopplung_id, partner: { id: "org-a3k", name: "Freie Bühne Nord e. V." }, name: "x-ok" });
  assert.deepEqual(aufrufe[1], ["antrag_post_oeffnen", { kopplungId: K.kopplung_id, schluessel: K.schluessel, name: "x-ok" }]);
  // Keine Bestätigung da / nicht angeboten: nichts, ohne Rust zu fragen.
  assert.equal(await vb.bestaetigungSuchen(d, async () => []), null);
  let gefragt = false;
  assert.equal(await vb.bestaetigungSuchen(org(), async () => ((gefragt = true), [])), null);
  assert.equal(gefragt, false);
  // Kaputte Bestätigung: verständlicher Fehler.
  post["x-ok"] = ok({ version: 3 });
  await assert.rejects(() => vb.bestaetigungSuchen(d, aufruf), /neueren Version/);
});

await test("Normalisieren behält nur gültige Kopplungen", () => {
  const d = vb.angebotSetzen(org(), K, JETZT);
  assert.deepEqual(normalisieren(JSON.parse(JSON.stringify(d))), d);
  const kaputt = { ...org(), verbindungen: { antrag: { ...K, status: "irgendwas" }, fremd: 1 } };
  assert.deepEqual(normalisieren(kaputt).verbindungen, {});
  assert.equal("verbindungen" in normalisieren(org()), false, "ohne Kopplung kein neues Feld");
  const g = vb.gekoppeltSetzen(d, K.kopplung_id, { id: "o", name: "N", geheim: "x" }, JETZT);
  assert.deepEqual(vb.antragVon(normalisieren(g)).partner, { id: "o", name: "N" });
});

await test("Strg+Z dreht die Kopplung nicht zurück", () => {
  const vorher = { ...org(), termine: [{ id: "alt" }] };
  const jetzt = vb.angebotSetzen({ ...org(), termine: [] }, K, JETZT);
  const zurueck = vb.mitAktuellenVerbindungen(vorher, jetzt);
  assert.deepEqual(zurueck.termine, [{ id: "alt" }]);
  assert.equal(vb.antragVon(zurueck).kopplung_id, K.kopplung_id);
  assert.equal("verbindungen" in vb.mitAktuellenVerbindungen(jetzt, org()), false, "gelöst bleibt gelöst");
});

await test("Kopplung steht in keinem Team-Paket (Stufe 1)", () => {
  const d = vb.gekoppeltSetzen(vb.angebotSetzen(org(), K, JETZT), K.kopplung_id, { id: "GEHEIM-ID", name: "GEHEIM-NAME" }, JETZT);
  for (const paket of [stufe3Paket(d), stufe2Paket(d)]) {
    const s = JSON.stringify(paket);
    for (const x of [K.schluessel, K.kopplung_id, "GEHEIM", "verbindungen"]) assert.ok(!s.includes(x), `${x} im Paket`);
  }
});

// ---- K2: Antrag 3000 ins Team holen (src/lib/konto.js) ----
const kt = await import("../src/lib/konto.js");
const AUSWEIS = "-----BEGIN PRIVATE KEY-----\nGEHEIM-DISPO\n-----END PRIVATE KEY-----\n-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n";
const imTeam = (d) => ({ ...d, team: { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop Büro", ausweis_pem: AUSWEIS, ca_pem: "CA", team_schluessel: { id: "11".repeat(16), wert: "TEAMGEHEIM".padEnd(64, "0") } } });
const gekoppelt = () => vb.gekoppeltSetzen(vb.angebotSetzen(org(), K, JETZT), K.kopplung_id, { id: "org-a3k", name: "Freie Bühne" }, JETZT);
const konto = (extra = {}) => JSON.stringify({ kennung: "KONTO1", name: "Freie Bühne", computer: 7, gruender: true, programme: ["dispo"], app: "dispo", ...extra });
const CODE = JSON.stringify({ token: "ABCDEFGH2345", ablauf: "2026-12-22 18:00:00", service_ca_pem: "-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----\n" });

await test("Konto-Antwort wird geprüft und bereinigt", () => {
  const k = kt.kontoPruefen(konto({ programme: ["dispo", "papierkram", "antrag"], app: "böse" }));
  assert.deepEqual(k.programme, ["antrag", "dispo"]);
  assert.equal(k.app, "");
  assert.throws(() => kt.kontoPruefen("kein json"), /nicht lesbar/);
  assert.throws(() => kt.kontoPruefen(JSON.stringify({ name: "x" })), /nicht lesbar/);
});

await test("Karte zeigt den Konto-Stand", () => {
  const k = (x) => kt.kontoPruefen(konto(x));
  assert.equal(kt.antragKontoStand(gekoppelt(), k()).zustand, "kein-team");
  assert.equal(kt.antragKontoStand(imTeam(org()), k()).zustand, "nicht-gekoppelt");
  assert.equal(kt.antragKontoStand(imTeam(gekoppelt()), null).zustand, "unbekannt");
  assert.equal(kt.antragKontoStand(imTeam(gekoppelt()), k()).zustand, "anbieten");
  assert.equal(kt.antragKontoStand(imTeam(gekoppelt()), k({ gruender: false })).zustand, "nur-gruender");
  const v = kt.antragKontoStand(imTeam(gekoppelt()), k({ programme: ["antrag", "dispo"] }));
  assert.equal(v.zustand, "verbunden");
  assert.match(v.text, /Gleiches Konto ✓.*Freie Bühne/);
});

await test("Antrag dazuholen: Code ins Postfach, nie Ausweis oder Team-Schlüssel", async () => {
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push([befehl, args]);
    if (befehl === "konto_lesen") return konto();
    if (befehl === "programm_code") return CODE;
    if (befehl === "antrag_konto_code_ablegen") return "datei";
    throw new Error("unerwartet " + befehl);
  };
  const erg = await kt.antragDazuholen({ daten: imTeam(gekoppelt()), aufruf, server: "https://sync.antrag3000.de", jetzt: JETZT });
  assert.equal(erg.ablauf, "2026-12-22 18:00:00");
  assert.deepEqual(aufrufe.map((a) => a[0]), ["konto_lesen", "programm_code", "antrag_konto_code_ablegen"]);
  assert.equal(aufrufe[1][1].app, "antrag");
  const ab = aufrufe[2][1];
  assert.equal(ab.kopplungId, K.kopplung_id);
  const m = JSON.parse(ab.manifest);
  assert.deepEqual(Object.keys(m).sort(), ["ablauf", "adresse", "dateien", "erstellt_am", "format", "fuer_app", "geraet_name", "konto_kennung", "server", "service_ca_pem", "team_name", "token", "version", "von_app"]);
  assert.equal(m.format, "konto-programm-code");
  assert.equal(m.konto_kennung, "KONTO1");
  for (const geheim of ["PRIVATE KEY", "GEHEIM-DISPO", "TEAMGEHEIM", K.schluessel]) assert.ok(!ab.manifest.includes(geheim), `${geheim} im Manifest`);
});

await test("Antrag dazuholen: klare Gründe, wenn es nicht geht", async () => {
  const mit = (k, code = CODE) => async (befehl) => (befehl === "konto_lesen" ? k : befehl === "programm_code" ? code : "datei");
  const p = (daten, aufruf) => kt.antragDazuholen({ daten, aufruf, server: "https://x", jetzt: JETZT });
  await assert.rejects(p(imTeam(org()), mit(konto())), /zuerst mit Antrag 3000/);
  await assert.rejects(p(gekoppelt(), mit(konto())), /keinem Team/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto({ programme: ["antrag", "dispo"] }))), /schon mit dem Team/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto({ gruender: false }))), /gegründet hat/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto(), "kaputt")), /keinen gültigen Code/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto(), JSON.stringify({ token: "a/b", service_ca_pem: "-----BEGIN CERTIFICATE-----" }))), /keinen gültigen Code/);
});

console.log(`\n${n} Prüfungen bestanden.`);
