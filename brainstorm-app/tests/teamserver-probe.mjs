// Durchlauf von B7c gegen den ECHTEN Server-Code, aber auf DIESEM Rechner mit
// Wegwerf-Daten. Nie gegen den Server im Netz. Nicht Teil von `npm test`, weil
// er den Server erst bauen muss. Aufruf (im Ordner brainstorm-app):
//
//   node tests/teamserver-probe.mjs [Pfad zur fertigen antrag3000-server.exe]
//
// Ablauf: Server starten -> „Dispo“ gründet ein Team und holt den Einmal-Code
// -> Brainstorms echter Rust-Teil löst ihn ein (cargo test, probe_…) und fragt
// über mTLS nach dem Konto. Die Rolle von Caddy (prüft den Ausweis, reicht ihn
// als Kopfzeile weiter) spielt ein kleiner HTTPS-Server hier.
import { spawn, execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { DatabaseSync } from "node:sqlite";
import { getrennt, ruhendVon, teamVon, wiederVerbinden } from "../src/lib/team.js";

const hier = import.meta.dirname;
const api = path.join(hier, "../../server/api");
let exe = process.argv[2];
if (!exe) {
  execFileSync("cargo", ["build"], { cwd: api, stdio: "inherit" });
  exe = path.join(api, "target/debug", process.platform === "win32" ? "antrag3000-server.exe" : "antrag3000-server");
}
const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "brainstorm-probe-"));
const PORT = 18080;
const server = `http://127.0.0.1:${PORT}`;
const kind = spawn(path.resolve(exe), [], { cwd: ordner, env: { ...process.env, LAUSCH: `127.0.0.1:${PORT}`, DB_PFAD: path.join(ordner, "probe.sqlite"), SERVICE_CA_DIR: ordner, AUTO_ENROLL: "0", ABO_GATING: "0", TEAM_GRUENDEN_OFFEN: "1" }, stdio: ["ignore", "ignore", "inherit"] });
let tor, umweg;
const umwege = [];
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${server}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 50 || kind.exitCode !== null) throw new Error("Der Probe-Server startet nicht.");
    await new Promise((r) => setTimeout(r, 200));
  }
  const senden = async (pfad, body, kopf = {}) => {
    const r = await fetch(server + pfad, { method: "POST", headers: { "content-type": "application/json", ...kopf }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${pfad}: ${r.status}`);
    return r.json();
  };
  // „Dispo“ gründet das Team und holt den Code für Brainstorm.
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const team = await senden("/api/team", { pubkeyPem: publicKey, name: "Laptop Büro", team_name: "Freie Bühne", app: "dispo" });
  const der = team.ausweis_pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/)[1].replace(/\s/g, "");
  const dispo = { "x-client-cert-der": der };
  // Ein Code, der schon abgelaufen ist (dafür stellen wir die Zeit in der Wegwerf-Datenbank zurück).
  const alt = await senden("/api/einladung", {}, dispo);
  const db = new DatabaseSync(path.join(ordner, "probe.sqlite"));
  db.prepare("UPDATE einladung SET ablauf = datetime('now', '-1 hour') WHERE token = ?").run(alt.token);
  db.close();
  const code = await senden("/api/programm-code", { app: "brainstorm" }, dispo);
  const konto = await (await fetch(`${server}/api/konto`, { headers: dispo })).json();

  // Das Tor (statt Caddy): eigenes Server-Zertifikat, verlangt einen Ausweis der Service-CA.
  const [wKey, wCrt, key, crt] = ["wurzel.key", "wurzel.crt", "tor.key", "tor.crt"].map((f) => path.join(ordner, f));
  const zertifikat = (k, c, name, extra) => execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", k, "-out", c, "-days", "1", "-subj", `/CN=${name}`, ...extra], { stdio: ["ignore", "ignore", "pipe"] });
  zertifikat(wKey, wCrt, "Probe-Wurzel", []);
  zertifikat(key, crt, "Probe-Tor", ["-CA", wCrt, "-CAkey", wKey, "-addext", "subjectAltName=IP:127.0.0.1", "-addext", "basicConstraints=critical,CA:FALSE"]);
  const ca = ["service-ca.crt", "service-int.crt"].map((f) => fs.readFileSync(path.join(ordner, f)));
  tor = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(crt), ca, requestCert: true, rejectUnauthorized: true }, (req, res) => {
    const weiter = http.request(server + req.url, { method: req.method, headers: { "x-client-cert-der": req.socket.getPeerCertificate().raw.toString("base64") } }, (a) => (res.writeHead(a.statusCode, a.headers), a.pipe(res)));
    req.pipe(weiter);
  });
  await new Promise((r) => tor.listen(0, "127.0.0.1", r));
  const torAdresse = `127.0.0.1:${tor.address().port}`;

  // Manche Virenscanner (Norton) setzen sich auch auf dem eigenen Rechner
  // zwischen Programm und Server und tauschen das Zertifikat aus. Brainstorm
  // lehnt das zu Recht ab. Dann fragen wir das Konto über einen Umweg ohne TLS
  // ab: Er merkt sich den ausgestellten Ausweis und reicht ihn wie Caddy weiter.
  // Der TLS-Handschlag selbst bleibt dabei UNGEPRÜFT.
  const aussteller = await new Promise((r) => {
    const c = tls.connect({ port: tor.address().port, host: "127.0.0.1", rejectUnauthorized: false }, () => (r(c.getPeerCertificate().issuer?.CN), c.destroy()));
    c.on("error", () => r("unbekannt"));
  });
  const abgefangen = aussteller !== "Probe-Wurzel";
  let ausweisDer = "";
  umweg = http.createServer((req, res) => {
    const weiter = http.request(server + req.url, { method: req.method, headers: { ...req.headers, "x-client-cert-der": ausweisDer } }, async (a) => {
      const text = Buffer.concat(await a.toArray());
      const pem = ["/api/enroll", "/api/ausweis/erneuern", "/api/ausweis/grace"].includes(req.url) && a.statusCode === 200 && JSON.parse(text).ausweis_pem;
      if (pem) ausweisDer = pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/)[1].replace(/\s/g, "");
      res.writeHead(a.statusCode, { "content-type": "application/json" }).end(text);
    });
    req.pipe(weiter);
  });
  await new Promise((r) => umweg.listen(0, "127.0.0.1", r));
  const umwegAdresse = `http://127.0.0.1:${umweg.address().port}`;

  const env = { ...process.env, PROBE_SERVER: umwegAdresse, PROBE_ADRESSE: abgefangen ? umwegAdresse : torAdresse, PROBE_TOR: torAdresse, PROBE_WURZEL: fs.readFileSync(wCrt, "utf8"), PROBE_KENNUNG: konto.kennung, PROBE_ABGELAUFEN: alt.token };
  const test = spawn("cargo", ["test", "--", "--ignored", "--exact", "team::tests::probe_mit_lokalem_server"], { cwd: path.join(hier, "../src-tauri"), env, stdio: ["pipe", "inherit", "inherit"] });
  test.stdin.end(`${code.token}\n`); // warum nicht als Umgebungsvariable: siehe team.rs
  process.exitCode = await new Promise((r) => test.on("close", r));

  // B7d-3: zwei Brainstorm-Rechner desselben Teams teilen ein Projekt. Beide
  // gehen den Weg weiterer Computer: Dispo kommt mit einer Einladung ins Team,
  // bittet um Brainstorm, und der Gründer stimmt zu. Jeder bekommt einen Umweg, der seinen Ausweis einsetzt.
  const rechner = async (name) => {
    const pubkeyPem = () => generateKeyPairSync("ec", { namedCurve: "P-256", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }).publicKey;
    const { token } = await senden("/api/einladung", {}, dispo);
    const dort = await senden("/api/enroll", { token, pubkeyPem: pubkeyPem(), name, app: "dispo" });
    const kopf = { "x-client-cert-der": dort.ausweis_pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/)[1].replace(/\s/g, "") };
    const frage = await fetch(`${server}/api/programm-anfragen`, { method: "POST", headers: { "content-type": "application/json", ...kopf }, body: JSON.stringify({ app: "brainstorm" }) });
    if (!frage.ok) throw new Error(`Anfrage: ${frage.status}`);
    const { team: offen } = await (await fetch(`${server}/api/programm-anfragen`, { headers: dispo })).json();
    for (const a of offen) {
      const ja = await fetch(`${server}/api/programm-anfragen/${a.id}`, { method: "PUT", headers: { "content-type": "application/json", ...dispo }, body: JSON.stringify({ zustimmen: true }) });
      if (!ja.ok) throw new Error(`Zustimmung: ${ja.status}`);
    }
    const einmal = await senden("/api/programm-code", { app: "brainstorm" }, kopf);
    const { ausweis_pem } = await senden("/api/enroll", { token: einmal.token, pubkeyPem: pubkeyPem(), name, app: "brainstorm" });
    const der = ausweis_pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/)[1].replace(/\s/g, "");
    const s = http.createServer((req, res) => {
      const weiter = http.request(server + req.url, { method: req.method, headers: { ...req.headers, "x-client-cert-der": der } }, (a) => (res.writeHead(a.statusCode, a.headers), a.pipe(res)));
      // Wie Caddy: Legt der Rechner auf, endet auch die Anfrage beim Server.
      res.on("close", () => weiter.destroy());
      weiter.on("error", () => res.destroy());
      req.pipe(weiter);
    });
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    umwege.push(s);
    return `http://127.0.0.1:${s.address().port}`;
  };
  if (!process.exitCode) {
    const env2 = { ...process.env, PROBE_WURZEL: fs.readFileSync(wCrt, "utf8"), PROBE_A: await rechner("Laptop A"), PROBE_B: await rechner("Laptop B") };
    for (const name of ["ablage::tests::probe_teilen_mit_lokalem_server", "leitung::tests::probe_live_mit_lokalem_server"]) {
      const t2 = spawn("cargo", ["test", "--", "--ignored", "--exact", "--nocapture", name], { cwd: path.join(hier, "../src-tauri"), env: env2, stdio: ["pipe", "inherit", "inherit"] });
      t2.stdin.end("los\n");
      process.exitCode ||= await new Promise((r) => t2.on("close", r));
    }
  }

  // Trennen und selbst zurück (team.js gegen den echten Server; den Ausweis setzt
  // der Umweg ein, so wie Caddy). Danach sperrt der Gründer: Dann nie mehr.
  if (!process.exitCode) {
    const pem = "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n";
    let daten = getrennt({ team: { adresse: "umweg", ausweis_pem: pem, konto_kennung: konto.kennung, ausweis_am: new Date().toISOString() } });
    const zurueck = () =>
      wiederVerbinden({
        daten,
        speichern: async (fn) => (daten = fn(daten)),
        aufruf: async (cmd) => {
          if (cmd !== "konto_lesen") throw new Error(`unerwartet: ${cmd}`);
          const r = await fetch(`${umwegAdresse}/api/konto`);
          if (!r.ok) throw new Error(`abgewiesen: ${r.status}`);
          return r.text();
        },
      });
    await zurueck();
    if (!teamVon(daten)) throw new Error("Wieder verbinden hat nicht geklappt.");
    const neuerCode = () => senden("/api/programm-code", { app: "brainstorm" }, dispo).then(() => "ja", (e) => e.message);
    if (!(await neuerCode()).endsWith("409")) throw new Error("Solange der Eintrag gilt, darf es keinen zweiten Code geben.");
    daten = getrennt(daten);
    const liste = await (await fetch(`${server}/api/mitglieder`, { headers: dispo })).json();
    const eigener = liste.find((g) => g.app === "brainstorm" && g.computer === liste.find((x) => x.dieses_geraet).computer);
    const sperren = async (status) => {
      const r = await fetch(`${server}/api/mitglieder/${eigener.id}`, { method: "PUT", headers: { "content-type": "application/json", ...dispo }, body: JSON.stringify({ status }) });
      if (!r.ok) throw new Error(`Sperren: ${r.status}`);
    };
    await sperren("gesperrt");
    const e = await zurueck().then(() => null, (e) => e);
    if (!e?.message.endsWith("403") || teamVon(daten) || !ruhendVon(daten)) throw new Error("Ein gesperrter Computer kam zurück!");
    if ((await neuerCode()) !== "ja") throw new Error("Nach dem Sperren muss ein neuer Code gehen.");
    await sperren("aktiv");
    console.log("Trennen und zurück: geht selbst; gesperrt geht es nicht, dann hilft ein neuer Code.");
  }

  // Danach sieht auch Dispo: Brainstorm ist im selben Konto.
  const nachher = await (await fetch(`${server}/api/konto`, { headers: dispo })).json();
  if (!nachher.programme.includes("brainstorm")) throw new Error("Brainstorm steht nicht im Konto.");
  console.log(process.exitCode ? "Probe FEHLGESCHLAGEN" : `Probe bestanden: ${nachher.programme.join(" + ")} im selben Konto.`);
  if (abgefangen) console.log(`NICHT geprüft: der TLS-Handschlag mit Ausweis. Auf diesem Rechner setzt sich „${aussteller}“ dazwischen.`);
} finally {
  tor?.close();
  umweg?.close();
  umwege.forEach((s) => s.close());
  kind.kill();
  await new Promise((r) => (kind.exitCode !== null || kind.signalCode ? r() : kind.on("exit", r)));
  fs.rmSync(ordner, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
