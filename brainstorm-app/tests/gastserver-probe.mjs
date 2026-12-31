// Gäste ohne Programm (B9) gegen den ECHTEN Server-Code, auf DIESEM Rechner mit
// Wegwerf-Daten. Nie gegen den Server im Netz. Nicht Teil von `npm test`, weil
// der Server dafür gebaut sein muss. Aufruf (im Ordner brainstorm-app):
//
//   node tests/gastserver-probe.mjs [Pfad zur fertigen antrag3000-server.exe] [--rust]
//
// Gastgeber = gastgeber.js, Gast = die echte Gast-Seite ohne Fenster. Was Rust
// (ablage.rs, gast.rs, leitung.rs) im Programm tut, macht hier `rechner`; mit
// --rust läuft zusätzlich dessen eigene Probe (gast.rs). Caddy spielt niemand:
// Beide Seiten sprechen den Server direkt an.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as bs from "../src/lib/brainstorm.js";
import * as gg from "../src/lib/gastgeber.js";
import * as gl from "../src/lib/gastlink.js";
import * as gt from "../src/lib/geteilt.js";
import { Live } from "../src/lib/live.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { Tafel } from "../src/lib/tafel.js";
import { Gastraum } from "../gast/gastraum.js";
import { GastNetz } from "../gast/netz.js";
import * as pk from "../gast/paket.js";

const hier = import.meta.dirname, api = path.join(hier, "../../server/api");
const rust = process.argv.includes("--rust");
let exe = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!exe) {
  execFileSync("cargo", ["build"], { cwd: api, stdio: "inherit" });
  exe = path.join(api, "target/debug", process.platform === "win32" ? "antrag3000-server.exe" : "antrag3000-server");
}
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "brainstorm-gast-probe-"));
const PORT = 18081, server = `http://127.0.0.1:${PORT}`, DB = path.join(ordner, "probe.sqlite");
const kind = spawn(path.resolve(exe), [], { cwd: ordner, env: { ...process.env, LAUSCH: `127.0.0.1:${PORT}`, DB_PFAD: DB, SERVICE_CA_DIR: ordner, AUTO_ENROLL: "0", ABO_GATING: "0", TEAM_GRUENDEN_OFFEN: "1" }, stdio: ["ignore", "pipe", "pipe"] });
let protokoll = "";
for (const s of [kind.stdout, kind.stderr]) s.on("data", (d) => (protokoll += d));
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const bis = async (fn, was) => {
  for (let i = 0; i < 60; i++) {
    if (await fn()) return;
    await W(50);
  }
  throw new Error(`Kam nicht an: ${was}`);
};
const b64 = (b) => Buffer.from(b).toString("base64"), aus = (t) => new Uint8Array(Buffer.from(t, "base64"));
const hex = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("hex");
const offen = [];
let umweg;
try {
  for (let i = 0; !(await fetch(`${server}/api/health`).then((r) => r.ok, () => false)); i++) {
    if (i > 50 || kind.exitCode !== null) throw new Error(`Der Probe-Server startet nicht.\n${protokoll}`);
    await W(200);
  }
  // Ein Team mit einem Brainstorm-Rechner
  const pem = () => generateKeyPairSync("ec", { namedCurve: "P-256", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }).publicKey;
  const der = (t) => ({ "x-client-cert-der": t.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/)[1].replace(/\s/g, "") });
  const post = async (pfad, body, kopf = {}) => {
    const r = await fetch(server + pfad, { method: "POST", headers: { "content-type": "application/json", ...kopf }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${pfad}: ${r.status} ${await r.text()}`);
    return r.json();
  };
  const dispo = der((await post("/api/team", { pubkeyPem: pem(), name: "Laptop", team_name: "Freie Bühne", app: "dispo" })).ausweis_pem);
  const { token } = await post("/api/programm-code", { app: "brainstorm" }, dispo);
  const ich = der((await post("/api/enroll", { token, pubkeyPem: pem(), name: "Laptop", app: "brainstorm" })).ausweis_pem);

  const gesehen = []; // alles, was der Server bekommt
  const anServer = async (art, pfad, body) => {
    if (body) gesehen.push(JSON.stringify(body));
    const r = await fetch(`${server}/api/brainstorm/projekte${pfad}`, { method: art, headers: { ...ich, "content-type": "application/json" }, body: body && JSON.stringify(body) });
    if (r.ok) return r;
    throw r.status === 404 ? "nicht_geteilt" : r.status === 409 ? "anderer_schluessel" : new Error(`${art} ${pfad}: ${r.status} ${await r.text()}`);
  };
  const platte = new Map();
  const leitungen = new Map();
  const rechner = async (cmd, a = {}) => {
    const id = a.raum ?? a.projekt;
    switch (cmd) {
      case "teilen_schluessel_neu": return { id: hex(16), wert: hex(32) };
      case "bilder_da": return a.ids.filter((b) => platte.has(b));
      case "teilen_liste": return (await anServer("GET", "")).text();
      case "teilen_projekt_setzen": {
        // Wer dabei ist, prüft teamserver-probe.mjs mit dem echten Rust-Teil. Hier reicht ein verschlossenes Paket.
        const offen = { art: "geraete", schluessel_id: a.schluessel.id, nummer: a.fuer.nummer, absender: a.fuer.ich.id, geraete: a.fuer.empfaenger.map((g) => g.id), schluessel: a.schluessel, grund: "" };
        return void (await anServer("PUT", `/${id}`, { schluessel_id: a.schluessel.id, schluessel_paket: b64(await pk.verschliessen(a.fuer.team, id, "stand", offen)) }));
      }
      case "teilen_schluessel_oeffnen": return (await pk.oeffnen(aus(a.paket), a.leser.team, id, "stand")).kopf;
      case "geraet_neu": return { id: "ab".repeat(16), oeffentlich: `04${"ab".repeat(64)}`, privat: "cd".repeat(32) };
      case "geraet_melden": return null;
      case "teilen_team_lesen": case "teilen_team_festhalten": {
        const r = await fetch(`${server}/api/brainstorm/team`, { method: a.schluesselId ? "PUT" : "GET", headers: { ...ich, "content-type": "application/json" }, body: a.schluesselId && JSON.stringify({ team_schluessel_id: a.schluesselId }) });
        if (!r.ok) throw new Error(`team: ${r.status}`);
        return r.text();
      }
      case "gast_raum_setzen": return void (await anServer("PUT", `/${id}`, { schluessel_id: a.schluessel.id, schluessel_paket: null, gastraum_zu: a.projekt }));
      case "teilen_beenden": return void (await anServer("DELETE", `/${id}`));
      case "teilen_stand_senden": return void (await anServer("PUT", `/${id}/stand`, { paket: b64(await pk.verschliessen(a.schluessel, id, "stand", JSON.parse(a.kopf), a.teile.map(aus))) }));
      case "teilen_staende_holen": {
        const { staende } = await (await anServer("GET", `/${id}/staende?seit=${a.seit}&portion=1`)).json();
        return Promise.all(staende.map(async ({ nr, paket }) => {
          const o = await pk.oeffnen(aus(paket), a.schluessel, id, "stand");
          return { nr, kopf: JSON.stringify(o.kopf), teile: o.teile.map(b64), fehler: "" };
        }));
      }
      case "teilen_bilder_liste": {
        const { bilder } = await (await anServer("GET", `/${id}/bilder`)).json();
        return bilder.map((b) => b.bild);
      }
      case "teilen_bild_senden": return void (await anServer("PUT", `/${id}/bilder/${a.bild}`, { paket: b64(await pk.bildVerschliessen(a.schluessel, id, a.bild, platte.get(a.bild))) }));
      case "teilen_bild_holen": return void platte.set(a.bild, await pk.bildOeffnen(aus((await (await anServer("GET", `/${id}/bilder/${a.bild}`)).json()).paket), a.schluessel, id, a.bild));
      case "gast_link_setzen": return void (await anServer("PUT", `/${id}/links/${a.link.id}`, a.link)) ?? "https://beispiel.test/";
      case "gast_links": return (await anServer("GET", `/${id}/links`)).text();
      case "gast_link_sperren": return void (await anServer("DELETE", `/${id}/links/${a.linkId}`));
      case "gast_leeren": return void (await anServer("DELETE", `/${id}/inhalt`));
      case "live_verbinden": {
        // Dieselbe Leitung wie beim Gast, nur über den Weg der Computer.
        const n = new GastNetz({ id: "", zugang: "", schluessel: a.schluessel }, "", (u, o) => fetch(`${server}/api/brainstorm/projekte/${id}/${u.slice(4)}${o.method === "GET" ? `?schluessel_id=${a.schluessel.id}` : ""}`, { ...o, headers: { ...o.headers, ...ich } }));
        n.raum = id;
        const nr = await n.live(cmd, a);
        leitungen.set(nr, n);
        return nr;
      }
      case "live_senden": case "live_trennen": return leitungen.get(a.nr).live(cmd, a);
    }
    throw new Error(`unbekannter Befehl ${cmd}`);
  };

  // Der Gast: genau die Adressen, die Caddy durchlassen soll, mit fremder Internet-Adresse.
  let ip = "203.0.113.5";
  const holen = (u, o) => {
    gesehen.push(u, o.headers["X-Gast"], o.body ?? "");
    return fetch(`${server}/api/brainstorm-gast/${u.replace(/^api\//, "")}`, { ...o, headers: { ...o.headers, "X-Real-IP": ip } });
  };
  const gast = async (link, code = link.code, takt = 1e6) => {
    const l = gl.linkLesen(link.link.split("#")[1]);
    const g = new Gastraum({ netz: new GastNetz(l, await gl.codeWert(l.schluessel, l.id, code), holen), name: link.name, melden: () => {}, takt });
    offen.push(() => g.schliessen());
    await g.start();
    g.doc = (name) => g.blatt(g.stand.blaetter.find((b) => b.name === name)?.id)?.doc;
    return g;
  };
  const texte = (doc) => doc.karten().map((k) => k.text).sort();
  const datenbank = (sql) => {
    const db = new DatabaseSync(DB);
    try {
      return sql.startsWith("SELECT") ? db.prepare(sql).all() : db.exec(sql);
    } finally {
      db.close();
    }
  };

  // Projekt mit zwei Tafeln teilen und einen Gast für eine davon einladen
  const tafeln = new OffeneTafeln(async () => {}, () => {}, 1e6);
  offen.push(() => tafeln.vergessen());
  const jetzt = () => new Date().toISOString();
  let daten = { ...bs.neueOrganisation("Kollektiv", jetzt(), "0"), team: { adresse: "umweg", ausweis_pem: "BEGIN CERTIFICATE", konto_kennung: "K" }, brainstorm_schluessel: { id: hex(16), wert: hex(32), konto: "K" } };
  const o = { lesen: () => daten, speichern: async (fn) => void (daten = structuredClone(fn(daten))), aufruf: rechner, einspielen: (id, f) => tafeln.einspielen("o", id, f), gesehen: new Set(), bilderStand: new Map(), org: "o", jetzt };
  const neu = bs.projektAnlegen(daten, "Sturmprojekt", "tafel", jetzt());
  daten = neu.daten;
  const id = neu.id, p = () => daten.projekte.find((x) => x.id === id), blatt = (n) => p().blaetter.find((b) => b.name === n);
  p().blaetter[0].name = "Offen";
  daten = bs.blattDazu(daten, id, "tafel", "Geheim", jetzt()).daten;
  const karte = (inhalt, text) => {
    const t = new Tafel(inhalt);
    t.anlegen("zettel", 0, 0, { text });
    return { inhalt: t.inhalt(), bilder: t.bilder(), vorschau: t.vorschau() };
  };
  const setzen = (n, felder) => (daten = bs.blattAendern(daten, id, blatt(n).id, felder, jetzt()));
  setzen("Offen", karte(undefined, "Anfang"));
  setzen("Geheim", karte(undefined, "GEHEIMTEXT"));
  await gt.projektTeilen({ ...o, projektId: id, art: "geraete", geraete: [], jetzt: jetzt() });
  const runde = async () => {
    await gt.runde(o);
    const e = await gg.gastRunde(o);
    assert.deepEqual(e?.fehler ?? [], []);
    return e;
  };
  const einladen = (name, recht = "bearbeiten") => gg.gastEinladen({ ...o, projektId: id, name, recht, blaetter: [blatt("Offen").id] });
  await runde();
  const link = await einladen("Zoë");
  await runde();

  const g = await gast(link);
  assert.deepEqual([g.stand.blaetter.map((b) => b.name), texte(g.doc("Offen"))], [["Offen"], ["Anfang"]]);
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "vom Gast" });
  const bild = await g.bildAblegen(new Blob([Buffer.from("\x89PNG\r\n\x1a\nGASTBILD", "latin1")]));
  g.doc("Offen").anlegen("bild", 0, 0, { bild, b: 5, h: 5 });
  await g.runde();
  assert.equal(g.stand.fehler, "");
  await runde();
  assert.ok(platte.has(bild) && texte(new Tafel(blatt("Offen").inhalt)).includes("vom Gast"));
  setzen("Offen", karte(blatt("Offen").inhalt, "vom Haus"));
  await runde();
  await g.runde();
  assert.ok(texte(g.doc("Offen")).includes("vom Haus"));
  console.log("✓ Blätter und Bilder in beide Richtungen");

  // Neu geladen: Alles ist wieder da, auch das Eigene.
  const g2 = await gast(link);
  assert.ok(["Anfang", "vom Gast", "vom Haus"].every((t) => texte(g2.doc("Offen")).includes(t)));
  // Zwei Tabs mit demselben Link überschreiben sich nicht.
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "Tab 1" });
  g2.doc("Offen").anlegen("zettel", 0, 0, { text: "Tab 2" });
  await g.runde();
  await g2.runde();
  await W(3000);
  await g2.runde();
  await runde();
  assert.ok(["Tab 1", "Tab 2"].every((t) => texte(new Tafel(blatt("Offen").inhalt)).includes(t)));
  console.log("✓ Neu laden und zwei Tabs");

  // Live: ohne Runde, nur über die Leitung
  const doc2 = g2.doc("Offen");
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "sofort" });
  await bis(() => texte(doc2).includes("sofort"), "Live von Tab zu Tab");
  // Und mit dem Programm des Gastgebers (vorher abgleichen, wie es beim Verbinden geschieht)
  await g.runde();
  await runde();
  const blattId = blatt("Offen").id, hier2 = tafeln.hole({ org: "o", projekt: id, blatt: blattId }, blatt("Offen").inhalt).doc;
  let leute = [];
  const live = new Live({ aufruf: rechner, kanal: (fn) => fn, angaben: () => gg.gastLiveAngaben(daten, id), projekt: p().gast.raum, offen: (b) => (b === blattId ? hier2 : undefined), melden: (s) => (leute = s.leute), abgleichen() {} });
  offen.push(() => live.schliessen());
  tafeln.eigene = (x, b) => live.geaendert(x.blatt, b);
  live.blattSetzen(blattId);
  await bis(() => leute.some((x) => x.name === "Zoë"), "Name des Gasts beim Gastgeber");
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "Gast live" });
  hier2.anlegen("zettel", 0, 0, { text: "Haus live" });
  await bis(() => texte(hier2).includes("Gast live") && texte(doc2).includes("Haus live"), "Live zwischen Gast und Programm");
  live.schliessen();
  console.log("✓ Live");

  // Nur ansehen
  const schau = await gast(await einladen("Schau", "ansehen"));
  assert.ok(texte(schau.doc("Offen")).includes("Anfang") && !schau.darf);
  // Falscher Code, und Sperren trennt sofort
  const zweiter = await einladen("Zweiter");
  await assert.rejects(gast(zweiter, "AAA-AAA"), (e) => e.status === 401 && e.uebrig === 9);
  const g3 = await gast(zweiter);
  await gg.linkSperren({ ...o, projektId: id, linkId: zweiter.id });
  await g3.runde();
  assert.match(g3.stand.zu || JSON.stringify(g3.stand), /gilt nicht mehr/);
  await g.runde();
  assert.equal(g.stand.fehler, "", "die anderen merken nichts");
  console.log("✓ Nur ansehen, falscher Code, Sperren");

  // Wächter: Datenbank, Protokoll und alles Gesendete ohne Klartext, Code, Schlüssel, Namen und Adressen
  const db = fs.readdirSync(ordner).filter((f) => f.startsWith("probe.sqlite")).map((f) => fs.readFileSync(path.join(ordner, f), "latin1")).join("");
  const hash = link.link.split("#")[1], l = gl.linkLesen(hash), codewert = await gl.codeWert(l.schluessel, l.id, link.code);
  for (const x of ["Anfang", "vom Gast", "GEHEIMTEXT", "GASTBILD", "Offen", "Sturmprojekt", "Zoë", link.code, p().gast.schluessel.wert, hash.slice(0, 40)]) {
    for (const f of [x, Buffer.from(x).toString("latin1")]) assert.ok(![db, protokoll, gesehen.join("\n")].some((t) => t.includes(f)), `im Klartext: ${x}`);
  }
  for (const x of [l.zugang, codewert, "203.0.113.5"]) assert.ok(!db.includes(x) && !protokoll.includes(x), `gespeichert: ${x}`);
  console.log("✓ Nichts im Klartext, keine Internet-Adresse in Datenbank oder Protokoll");

  // „Teilen beenden“ nimmt den Gastraum mit.
  await gt.teilenBeenden({ ...o, projektId: id });
  await g.runde();
  assert.match(g.stand.zu || JSON.stringify(g.stand), /gilt nicht mehr/);
  for (const t of ["projekt", "stand", "bild", "gast_link", "gast_stand"]) assert.equal(datenbank(`SELECT COUNT(*) AS n FROM brainstorm_${t}`)[0].n, 0, t);
  console.log("✓ „Teilen beenden“ löscht alles");

  if (rust) {
    umweg = http.createServer((req, res) => {
      const w = http.request(server + req.url, { method: req.method, headers: { ...req.headers, ...ich } }, (a) => (res.writeHead(a.statusCode, a.headers), a.pipe(res)));
      w.on("error", () => res.destroy());
      req.pipe(w);
    });
    await new Promise((r) => umweg.listen(0, "127.0.0.1", r));
    const wurzel = fs.readFileSync(path.join(ordner, "service-ca.crt"), "utf8");
    const t = spawn("cargo", ["test", "--offline", "--", "--ignored", "--exact", "gast::tests::probe_gast_mit_lokalem_server"], { cwd: path.join(hier, "../src-tauri"), env: { ...process.env, PROBE_WURZEL: wurzel, PROBE_A: `http://127.0.0.1:${umweg.address().port}` }, stdio: ["pipe", "inherit", "inherit"] });
    t.stdin.end("los\n");
    assert.equal(await new Promise((r) => t.on("close", r)), 0, "Rust-Probe");
    console.log("✓ gast.rs gegen den echten Server");
  }
  console.log("Probe bestanden.");
} finally {
  offen.forEach((fn) => fn());
  umweg?.close();
  kind.kill();
  await new Promise((r) => (kind.exitCode !== null || kind.signalCode ? r() : kind.on("exit", r)));
  fs.rmSync(ordner, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
