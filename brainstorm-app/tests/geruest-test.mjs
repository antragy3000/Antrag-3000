// Wächter fürs Grundgerüst: Ins Netz geht nur der Rust-Teil (reqwest seit B7c,
// was dort erlaubt ist, prüft team-test.mjs; dazu der Update-Baustein), nie das Fenster selbst, und die
// Versionsnummer ist überall dieselbe.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const wurzel = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => fs.readFileSync(path.join(wurzel, p), "utf8");
const conf = JSON.parse(lies("src-tauri/tauri.conf.json"));

test("Versionsnummer überall gleich", () => {
  const v = JSON.parse(lies("package.json")).version;
  assert.equal(conf.version, v);
  assert.equal(lies("src-tauri/Cargo.toml").match(/^version = "(.+)"/m)[1], v);
});

test("eigene Kennung: andere Programme und ihre Daten bleiben unberührt", () => {
  assert.equal(conf.identifier, "com.antrag3000.brainstorm");
});

test("Rust-Teil: nur die erlaubten Bibliotheken", () => {
  const block = lies("src-tauri/Cargo.toml").replace(/^#.*$/gm, "").split(/^\[/m).filter((b) => /^(build-)?dependencies\]|^target.*dependencies\]/.test(b)).join("\n");
  const namen = [...block.matchAll(/^([\w-]+)\s*=/gm)].map((m) => m[1]).sort();
  assert.deepEqual(namen, ["aes-gcm", "argon2", "base64", "genpdf", "getrandom", "hpke", "rcgen", "reqwest", "ring", "serde", "serde_json", "tauri", "tauri-build", "tauri-plugin-dialog", "tauri-plugin-updater", "webview2-com", "windows", "windows-sys", "zeroize"]);
});

test("Oberfläche: nur die erlaubten Bausteine von außen", () => {
  assert.deepEqual(Object.keys(JSON.parse(lies("package.json")).dependencies).sort(), ["@tauri-apps/api", "perfect-freehand", "yjs"]);
});

// Eine ausgelieferte Version ohne Update-Weg könnte sich nie selbst erneuern.
test("Update: eigene Adresse, Schlüssel der Familie, wartender Installer, keine Rechte fürs Fenster", () => {
  const dispo = JSON.parse(lies("../dispo-app/src-tauri/tauri.conf.json"));
  assert.deepEqual(conf.plugins.updater, { endpoints: ["https://sync.antrag3000.de/updates/brainstorm/latest.json"], pubkey: dispo.plugins.updater.pubkey });
  assert.match(Buffer.from(conf.plugins.updater.pubkey, "base64").toString(), /minisign public key/);
  assert.match(lies(path.join("src-tauri", conf.bundle.windows.nsis.installerHooks)), /!macro NSIS_HOOK_PREINSTALL[\s\S]*FindProcess[\s\S]*!macroend/);
  for (const f of fs.readdirSync(path.join(wurzel, "src-tauri/capabilities"))) assert.doesNotMatch(lies(`src-tauri/capabilities/${f}`), /updater/, f);
});

test("Fenster darf keine fremde Adresse laden oder ansprechen", () => {
  const fremd = conf.app.security.csp.split(/[;\s]+/).filter((w) => /^(https?|wss?):|\*/.test(w));
  assert.deepEqual(fremd, ["http://ipc.localhost"]); // Tauris Weg zum eigenen Rust-Teil
});

test("Oberfläche ruft nirgends selbst ins Netz", () => {
  const dateien = fs.readdirSync(path.join(wurzel, "src"), { recursive: true }).filter((f) => /\.(js|svelte)$/.test(f));
  assert.ok(dateien.length > 10);
  for (const f of dateien) assert.doesNotMatch(lies(path.join("src", f)), /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|https?:\/\//, f);
});

// Sonst merkt sich der Fenster-Baustein von Windows (WebView2) Eingaben wie
// Projektnamen für Vorschläge: im Klartext in seiner Datei „Web Data“, auch
// trotz autocomplete="off" (am echten Programm nachgewiesen, 19.12.2026).
test("Fenster merkt sich keine Eingaben im Klartext", () => {
  assert.ok(conf.app.windows.length);
  for (const w of conf.app.windows) assert.equal(w.generalAutofillEnabled, false, w.label);
});

// Die Seite für Gäste (B9) läuft im Browser und darf ins Netz, aber nur an einer
// Stelle, nur zum eigenen Server und ohne etwas auf dem Gerät zu merken.
test("Gast-Seite: Netz nur in netz.js, nichts Fremdes, nichts gemerkt", () => {
  const dateien = fs.readdirSync(path.join(wurzel, "gast"), { recursive: true }).map((f) => f.replaceAll("\\", "/")).filter((f) => /\.\w+$/.test(f));
  for (const f of dateien) {
    const text = lies(`gast/${f}`);
    if (f !== "netz.js") assert.doesNotMatch(text, /\bfetch\(/, f);
    assert.doesNotMatch(text, /XMLHttpRequest|WebSocket|sendBeacon|EventSource|https?:\/\/|localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|\{@html|@tauri/, f);
  }
  const regeln = lies("gast/index.html").match(/content="(default-src[^"]+)"/)[1];
  assert.match(regeln, /default-src 'none'; script-src 'self'; style-src 'self';/);
  assert.match(regeln, /connect-src 'self'; img-src 'self' blob:;/);
  assert.doesNotMatch(regeln, /script-src[^;]*unsafe|https?:|\*|data:/);
});
