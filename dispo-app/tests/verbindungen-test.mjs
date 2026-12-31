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

// ---- B6a: Kopplung mit Brainstorm 3000 (gleicher Ablauf, eigener Eintrag) ----
const B = { kopplung_id: "ef".repeat(16), schluessel: "12".repeat(32) };
const okBs = (extra = {}) =>
  JSON.stringify({
    format: "brainstorm3000-dispo-ok",
    version: 1,
    kopplung_id: B.kopplung_id,
    organisation: { id: "org-bs", name: "Kollektiv Nord" },
    app: { name: "Brainstorm 3000", version: "0.1.0" },
    erstellt_am: JETZT,
    dateien: [],
    ...extra,
  });

await test("Brainstorm: Schalter ist an (seit 0.5.0, Brainstorm 3000 ist veröffentlicht)", () => {
  assert.equal(vb.BRAINSTORM_FREIGESCHALTET, true);
});

await test("Brainstorm: eigener Eintrag neben Antrag, beide überleben normalisieren", () => {
  let d = vb.angebotSetzen(org(), K, JETZT);
  d = vb.brainstormAngebotSetzen(d, B, JETZT);
  assert.equal(vb.antragVon(d).kopplung_id, K.kopplung_id);
  assert.equal(vb.brainstormVon(d).kopplung_id, B.kopplung_id);
  assert.equal(vb.statusText(d, "brainstorm"), "Wartet auf Brainstorm 3000: Dort den Code eingeben.");
  const n = normalisieren(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(n.verbindungen.brainstorm, vb.brainstormVon(d));
  // Lösen trifft nur Brainstorm; Antrag-Daten (Eingang, Fristen) bleiben.
  const g = vb.brainstormLoesen({ ...d, antrag_eingang: { x: 1 }, foerderfristen: [{ id: "f" }] });
  assert.equal(vb.brainstormVon(g), null);
  assert.equal(vb.antragVon(g).kopplung_id, K.kopplung_id);
  assert.deepEqual(g.antrag_eingang, { x: 1 });
  assert.equal(g.foerderfristen.length, 1);
  assert.equal("verbindungen" in vb.brainstormLoesen(vb.brainstormAngebotSetzen(org(), B, JETZT)), false);
});

await test("Brainstorm: Bestätigung finden, nur das eigene Format, dann gekoppelt", async () => {
  const d = vb.brainstormAngebotSetzen(org(), B, JETZT);
  const aufrufe = [];
  const aufruf = async (cmd, args) => {
    aufrufe.push(cmd);
    if (cmd === "brainstorm_post_liste") return [{ name: `${B.kopplung_id}-ok.a3kpost`, teil: "ok" }];
    if (cmd === "brainstorm_post_oeffnen") return okBs();
    throw new Error(cmd);
  };
  const r = await vb.bestaetigungSuchen(d, aufruf, "brainstorm");
  assert.deepEqual(aufrufe, ["brainstorm_post_liste", "brainstorm_post_oeffnen"]);
  assert.deepEqual(r.partner, { id: "org-bs", name: "Kollektiv Nord" });
  const g = vb.gekoppeltSetzen(d, r.kopplung_id, r.partner, JETZT, "brainstorm");
  assert.equal(vb.brainstormVon(g).status, vb.GEKOPPELT);
  assert.equal(vb.antragVon(g), null, "Antrag bleibt ungekoppelt");
  assert.equal(vb.statusText(g, "brainstorm"), "Gekoppelt mit Brainstorm 3000 („Kollektiv Nord“) seit 05.12.2026.");
  assert.throws(() => vb.brainstormAngebotSetzen(g, B, JETZT), /schon mit Brainstorm 3000/);
  // Eine Antrag-Bestätigung zählt für Brainstorm nicht und umgekehrt.
  assert.throws(() => vb.okPruefen(okBs({ format: "antrag3000-dispo-ok" }), B, "brainstorm"), /Brainstorm 3000 ist fehlerhaft/);
  assert.throws(() => vb.okPruefen(okBs({ kopplung_id: K.kopplung_id }), K), /Antrag 3000 ist fehlerhaft/);
  // gekoppeltSetzen mit der falschen Art ändert nichts.
  assert.equal(vb.gekoppeltSetzen(d, B.kopplung_id, r.partner, JETZT), d);
});

await test("Brainstorm: Kopplung steht in keinem Team-Paket (Stufe 1)", () => {
  const d = vb.gekoppeltSetzen(vb.brainstormAngebotSetzen(org(), B, JETZT), B.kopplung_id, { id: "GEHEIM-ID", name: "GEHEIM-NAME" }, JETZT, "brainstorm");
  for (const paket of [stufe3Paket(d), stufe2Paket(d)]) {
    const s = JSON.stringify(paket);
    for (const x of [B.schluessel, B.kopplung_id, "GEHEIM", "verbindungen", "brainstorm"]) assert.ok(!s.includes(x), `${x} im Paket`);
  }
});

// ---- B6b: Personen und Räume an Brainstorm (src/lib/leuteFuerBrainstorm.js) ----
const lfb = await import("../src/lib/leuteFuerBrainstorm.js");
const mitLeuten = () => {
  const d = org();
  d.personen = [
    { id: "p1", rufname: "Lea", name: "Lea GEHEIM-Müller", abteilungen: ["Bühne", "Licht"], kontakt: { email: "GEHEIM@example.org", telefon: "GEHEIM-0170" }, archiviert: false,
      sperrtermine: [
        { id: "s1", von_datum: "2027-01-10", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "GEHEIM-Urlaub" },
        { id: "s2", von_datum: "2027-01-12", bis_datum: "2027-01-13", ganztags: false, von: "10:00", bis: "12:00", grund: "GEHEIM-Arzt" },
        { id: "s3", von_datum: "2027-02-01", bis_datum: "2027-02-01", ganztags: true, von: "", bis: "", grund: "", weich: true },
        { id: "s4", von_datum: "kaputt", bis_datum: "2027-02-01", ganztags: true },
      ] },
    { id: "p2", rufname: "Alt", abteilungen: [], kontakt: {}, sperrtermine: [], archiviert: true },
  ];
  d.spielstaetten = [
    { id: "s1", name: "Theater Nord", raeume: [{ id: "r1", name: "Probebühne" }, { id: "r2", name: "Alt", archiviert: true }], vor_ort: { telefon: "GEHEIM-Haus" } },
    { id: "s2", name: "Werkstatt", raeume: [{ id: "r3", name: "Werkstatt" }] },
    { id: "s3", name: "Weg", archiviert: true, raeume: [{ id: "r4", name: "Saal" }] },
  ];
  d.honorare = [{ id: "h1", betrag: 999, notiz: "GEHEIM-Honorar" }];
  return d;
};

await test("Brainstorm-Liste: nur Rufname, Aufgabe, nicht-da-Tage, Räume", () => {
  const l = lfb.leuteListe(mitLeuten());
  assert.deepEqual(l.personen, [{ id: "p1", rufname: "Lea", aufgabe: "Bühne, Licht", weg: [{ von: "2027-01-10", bis: "2027-01-13" }] }]);
  assert.deepEqual(l.raeume, [{ id: "r1", name: "Theater Nord · Probebühne" }, { id: "r3", name: "Werkstatt" }]);
});

await test("Brainstorm-Liste: Wächter – nichts Geheimes, nur bei Kopplung", () => {
  let d = mitLeuten();
  assert.equal(lfb.sendung(d), null, "ohne Kopplung nichts");
  d = vb.brainstormAngebotSetzen(d, B, JETZT);
  assert.equal(lfb.sendung(d), null, "nur angeboten: noch nichts");
  d = vb.gekoppeltSetzen(d, B.kopplung_id, { id: "o", name: "n" }, JETZT, "brainstorm");
  const s = lfb.sendung(d);
  const text = JSON.stringify(lfb.manifest(s.kopplung_id, s.liste, JETZT));
  assert.ok(!text.includes("GEHEIM"), text);
  assert.ok(!text.includes(B.schluessel));
  assert.equal(JSON.parse(text).format, "dispo3000-leute");
  // Gleiche Daten -> gleicher Fingerabdruck; eine Änderung -> neuer.
  assert.equal(lfb.sendung(d).fingerabdruck, s.fingerabdruck);
  d.personen[0].rufname = "Lea M.";
  assert.notEqual(lfb.sendung(d).fingerabdruck, s.fingerabdruck);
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
  // programm_anfragen_lesen -> null: Server, der Anfragen noch nicht kennt.
  const mit = (k, code = CODE) => async (befehl) => (befehl === "konto_lesen" ? k : befehl === "programm_anfragen_lesen" ? null : befehl === "programm_code" ? code : "datei");
  const p = (daten, aufruf) => kt.antragDazuholen({ daten, aufruf, server: "https://x", jetzt: JETZT });
  await assert.rejects(p(imTeam(org()), mit(konto())), /zuerst mit Antrag 3000/);
  await assert.rejects(p(gekoppelt(), mit(konto())), /keinem Team/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto({ programme: ["antrag", "dispo"] }))), /schon mit dem Team/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto({ gruender: false }))), /gegründet hat/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto(), "kaputt")), /keinen gültigen Code/);
  await assert.rejects(p(imTeam(gekoppelt()), mit(konto(), JSON.stringify({ token: "a/b", service_ca_pem: "-----BEGIN CERTIFICATE-----" }))), /keinen gültigen Code/);
});

await test("Brainstorm dazuholen: eigene Kopplung, eigenes Postfach, fuer_app brainstorm", async () => {
  const BK = { kopplung_id: "ef".repeat(16), schluessel: "12".repeat(32) };
  const mitBs = (d) => vb.gekoppeltSetzen(vb.brainstormAngebotSetzen(d, BK, JETZT), BK.kopplung_id, { id: "bs", name: "Ideen" }, JETZT, "brainstorm");
  const k = (x) => kt.kontoPruefen(konto(x));
  // Nur mit Antrag gekoppelt: für Brainstorm gibt es nichts anzubieten.
  assert.equal(kt.kontoStand(imTeam(gekoppelt()), k(), "brainstorm").zustand, "nicht-gekoppelt");
  const d = imTeam(mitBs(org()));
  assert.equal(kt.kontoStand(d, k(), "brainstorm").zustand, "anbieten");
  assert.match(kt.kontoStand(d, k({ programme: ["brainstorm", "dispo"] }), "brainstorm").text, /Gleiches Konto ✓ – Brainstorm 3000/);
  assert.equal(kt.kontoStand(d, k({ programme: ["brainstorm", "dispo"] }), "antrag").zustand, "nicht-gekoppelt");
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push([befehl, args]);
    return befehl === "konto_lesen" ? konto() : befehl === "programm_code" ? CODE : "datei";
  };
  await kt.dazuholen({ daten: d, aufruf, server: "https://sync.antrag3000.de", jetzt: JETZT, app: "brainstorm" });
  assert.deepEqual(aufrufe.map((a) => a[0]), ["konto_lesen", "programm_code", "brainstorm_konto_code_ablegen"]);
  assert.equal(aufrufe[1][1].app, "brainstorm");
  assert.equal(aufrufe[2][1].kopplungId, BK.kopplung_id);
  assert.equal(JSON.parse(aufrufe[2][1].manifest).fuer_app, "brainstorm");
  await assert.rejects(kt.dazuholen({ daten: d, aufruf, server: "x", jetzt: JETZT, app: "papierkram" }), /nicht ins Team/);
  await assert.rejects(kt.dazuholen({ daten: imTeam(gekoppelt()), aufruf, server: "x", jetzt: JETZT, app: "brainstorm" }), /zuerst mit Brainstorm/);
});

// ---- Anfrage und Zustimmung: Computer, der das Team nicht gegründet hat ----
const AN = (zustand, extra = {}) => ({ id: "ANF1", app: "antrag", zustand, angefragt_am: "2026-12-27 10:00:00", gilt_bis: zustand === "zugestimmt" ? "2027-01-03 11:00:00" : null, ...extra });
const anfragenJson = (eigene = [], team = []) => JSON.stringify({ eigene, team });

await test("Anfragen: Antwort wird geprüft, Fremdes fällt weg", () => {
  const a = kt.anfragenPruefen(anfragenJson([AN("offen"), AN("böse"), AN("offen", { id: "../x" }), AN("offen", { app: "papierkram" })], [{ id: "T1", app: "brainstorm", computer: "", angefragt_am: "2026-12-27 10:00:00" }]));
  assert.equal(a.eigene.length, 1);
  assert.deepEqual(a.team.map((t) => [t.id, t.app, t.computer]), [["T1", "brainstorm", "Computer ohne Namen"]]);
  for (const kaputt of ["nein", "{}", "null", '{"eigene":[]}']) assert.throws(() => kt.anfragenPruefen(kaputt), /nicht lesbar/);
  assert.match(kt.zeitText("2026-12-27 10:00:00", true), /^27\.12\.2026, \d\d:00 Uhr$/);
  assert.equal(kt.zeitText("kaputt"), "");
});

await test("Anfragen: Karte zeigt jeden Zustand, ein alter Server bleibt beim alten Satz", () => {
  const k = kt.kontoPruefen(konto({ gruender: false }));
  const s = (an) => kt.kontoStand(imTeam(gekoppelt()), k, "antrag", an && kt.anfragenPruefen(anfragenJson(an)));
  assert.equal(s(null).zustand, "nur-gruender");
  assert.equal(s([]).zustand, "anfragen");
  assert.equal(s([AN("offen", { app: "brainstorm" })]).zustand, "anfragen", "Anfrage für ein anderes Programm zählt nicht");
  assert.match(s([AN("offen")]).text, /^Angefragt am 27\.12\.2026, die Zustimmung steht noch aus/);
  assert.equal(s([AN("zugestimmt")]).zustand, "anbieten");
  assert.match(s([AN("zugestimmt")]).text, /gilt bis 03\.01\.2027/);
  assert.equal(s([AN("abgelehnt")]).zustand, "abgelehnt");
  assert.equal(s([AN("abgelaufen")]).zustand, "abgelaufen");
});

await test("Mit Zustimmung: genau dieselbe Datei im Postfach wie beim Gründer-Computer", async () => {
  const holen = async (gruender, eigene) => {
    const befehle = [];
    let manifest;
    const aufruf = async (befehl, args) => {
      befehle.push(befehl);
      if (befehl === "konto_lesen") return konto({ gruender });
      if (befehl === "programm_anfragen_lesen") return eigene === null ? null : anfragenJson(eigene);
      if (befehl === "programm_code") return CODE;
      manifest = JSON.parse(args.manifest);
    };
    await kt.antragDazuholen({ daten: imTeam(gekoppelt()), aufruf, server: "https://sync.antrag3000.de", jetzt: JETZT });
    return { befehle, manifest };
  };
  const g = await holen(true, []);
  const zwei = await holen(false, [AN("zugestimmt")]);
  assert.deepEqual(zwei.manifest, g.manifest);
  assert.deepEqual(zwei.befehle, ["konto_lesen", "programm_anfragen_lesen", "programm_code", "antrag_konto_code_ablegen"]);
  assert.ok(!g.befehle.includes("programm_anfragen_lesen"), "Gründer-Computer fragt nicht nach");
  for (const eigene of [[], [AN("offen")], [AN("abgelehnt")], [AN("abgelaufen")]]) await assert.rejects(holen(false, eigene), /fehlt gerade die Zustimmung/);
  await assert.rejects(holen(false, null), /gegründet hat/);
});

await test("Anfragen, zurückziehen, entscheiden: gesendet wird nur Programm, Kennung, Ja/Nein", async () => {
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push([befehl, args]);
    if (befehl === "konto_lesen") return konto({ gruender: false });
    return befehl === "programm_anfragen_lesen" ? anfragenJson([AN("offen")], [{ id: "T1", app: "antrag", computer: "Laptop 2", angefragt_am: "" }]) : undefined;
  };
  const d = imTeam(gekoppelt());
  assert.equal((await kt.anfragen({ daten: d, aufruf, app: "antrag" })).anfragen.eigene[0].id, "ANF1");
  await kt.anfrageZurueckziehen({ daten: d, aufruf, id: "ANF1" });
  const gr = { ...d, team: { ...d.team, eigentuemer: true } };
  assert.equal((await kt.anfrageEntscheiden({ daten: gr, aufruf, id: "T1", zustimmen: true }))[0].computer, "Laptop 2");
  const felder = (b) => Object.keys(aufrufe.find((a) => a[0] === b)[1]).sort();
  const AUSW = ["ausweisPem", "caPem", "zugangAdresse"];
  assert.deepEqual(felder("programm_anfrage_stellen"), ["app", ...AUSW].sort());
  assert.deepEqual(felder("programm_anfrage_zurueckziehen"), ["id", ...AUSW].sort());
  assert.deepEqual(felder("programm_anfrage_entscheiden"), ["id", "zustimmen", ...AUSW].sort());
  await assert.rejects(kt.anfragen({ daten: d, aufruf, app: "papierkram" }), /nicht ins Team/);
  // Nach Anfragen aus dem Team fragt nur der Gründer-Computer.
  aufrufe.length = 0;
  assert.deepEqual(await kt.teamAnfragen(d, aufruf), []);
  assert.deepEqual(await kt.teamAnfragen(gekoppelt(), aufruf), []);
  assert.equal(aufrufe.length, 0);
  assert.deepEqual(await kt.teamAnfragen(gr, async () => null), [], "alter Server");
});

console.log(`\n${n} Prüfungen bestanden.`);
