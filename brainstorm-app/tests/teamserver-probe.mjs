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
const kind = spawn(path.resolve(exe), [], { cwd: ordner, env: { ...process.env, LAUSCH: `127.0.0.1:${PORT}`, DB_PFAD: path.join(ordner, "probe.sqlite"), SERVICE_CA_DIR: ordner, AUTO_ENROLL: "0", ABO_GATING: "0" }, stdio: ["ignore", "ignore", "inherit"] });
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

  const env = { ...process.env, PROBE_SERVER: umwegAdresse, PROBE_ADRESSE: abgefangen ? umwegAdresse : torAdresse, PROBE_TOR: torAdresse, PROBE_WURZEL: fs.readFileSync(wCrt, "utf8"), PROBE_KENNUNG: konto.kennung };
  const test = spawn("cargo", ["test", "--", "--ignored", "--exact", "team::tests::probe_mit_lokalem_server"], { cwd: path.join(hier, "../src-tauri"), env, stdio: ["pipe", "inherit", "inherit"] });
  test.stdin.end(`${code.token}\n`); // warum nicht als Umgebungsvariable: siehe team.rs
  process.exitCode = await new Promise((r) => test.on("close", r));

  // B7d-3: zwei Brainstorm-Rechner desselben Teams teilen ein Projekt. Beide
  // kommen über eine Einladung des Gründers dazu (der Programm-Code gilt nur
  // auf dem Gründer-Rechner). Jeder bekommt einen Umweg, der seinen Ausweis einsetzt.
  const rechner = async (name) => {
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const { token } = await senden("/api/einladung", {}, dispo);
    const { ausweis_pem } = await senden("/api/enroll", { token, pubkeyPem: publicKey, name, app: "brainstorm" });
    const der = ausweis_pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/)[1].replace(/\s/g, "");
    const s = http.createServer((req, res) => {
      const weiter = http.request(server + req.url, { method: req.method, headers: { ...req.headers, "x-client-cert-der": der } }, (a) => (res.writeHead(a.statusCode, a.headers), a.pipe(res)));
      req.pipe(weiter);
    });
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    umwege.push(s);
    return `http://127.0.0.1:${s.address().port}`;
  };
  if (!process.exitCode) {
    const env2 = { ...process.env, PROBE_WURZEL: fs.readFileSync(wCrt, "utf8"), PROBE_A: await rechner("Laptop A"), PROBE_B: await rechner("Laptop B") };
    const t2 = spawn("cargo", ["test", "--", "--ignored", "--exact", "ablage::tests::probe_teilen_mit_lokalem_server"], { cwd: path.join(hier, "../src-tauri"), env: env2, stdio: ["pipe", "inherit", "inherit"] });
    t2.stdin.end("los\n");
    process.exitCode = await new Promise((r) => t2.on("close", r));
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
