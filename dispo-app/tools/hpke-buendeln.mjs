// Baut server/mitwirken/hpke.js – die HPKE-Bibliothek für die Handy-Seite
// (W5: Abendbericht verschlüsseln). Start: npm run hpke-buendeln
//
// WARUM eine Kopie im Projekt statt „npm install“: Die Handy-Seite hat
// keinen Bau-Schritt und lädt nichts von fremden Servern (CSP 'self'). Also
// liegt die Bibliothek als EINE Datei neben der Seite.
//
// WARUM diese Version: @hpke/core 1.9.0 + @hpke/common 1.10.1 (März 2026,
// MIT-Lizenz, keine weiteren Abhängigkeiten). Sie setzt das Standard-
// verfahren HPKE (RFC 9180) um und rechnet mit der Verschlüsselung, die jeder
// Browser eingebaut hat (WebCrypto) – keine eigene Kryptografie.
//
// Sicherheit beim Holen: Die Pakete müssen GENAU die Prüfsumme haben, die
// npm für diese Versionen veröffentlicht hat (unten fest eingetragen) –
// sonst bricht das Skript ab.
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const PAKETE = [
  { name: "@hpke/core", version: "1.9.0", datei: "hpke-core-1.9.0.tgz", integritaet: "sha512-pFxWl1nNJeQCSUFs7+GAblHvXBCjn9EPN65vdKlYQil2aURaRxfGMO6vBKGqm1YHTKwiAxJQNEI70PbSowMP9Q==" },
  { name: "@hpke/common", version: "1.10.1", datei: "hpke-common-1.10.1.tgz", integritaet: "sha512-moJwhmtLtuxiUzzNp1jpfBfx8yefKoO9D/RCR9dmwrnc7qjJqId1rEtQz+lSlU5cabX8daToMSx/7HayXOiaFw==" },
];

const require = createRequire(import.meta.url);
const esbuild = require("esbuild"); // kommt schon mit vite – nichts Neues
const tmp = mkdtempSync(join(tmpdir(), "hpke-"));
const npm = "npm";

try {
  const ordner = {};
  for (const p of PAKETE) {
    // Fester Befehl (Name/Version stehen oben fest) – im Ordner tmp, ohne Pfad-Argument.
    execSync(`${npm} pack ${p.name}@${p.version}`, { cwd: tmp, stdio: "ignore" });
    const daten = readFileSync(join(tmp, p.datei));
    const ist = "sha512-" + createHash("sha512").update(daten).digest("base64");
    if (ist !== p.integritaet) throw new Error(`Prüfsumme passt nicht für ${p.name}@${p.version}:\n  erwartet ${p.integritaet}\n  bekommen ${ist}`);
    const name = p.name.replace("/", "_");
    mkdirSync(join(tmp, name));
    // Relative Pfade (cwd = tmp): Manches „tar“ unter Windows hält „C:“ sonst für einen Rechnernamen.
    execFileSync("tar", ["-xzf", p.datei, "-C", name], { cwd: tmp });
    ordner[p.name] = join(tmp, name, "package");
  }

  // Nur, was die Handy-Seite braucht: P-256, HKDF-SHA256, AES-256-GCM.
  const einstieg = join(tmp, "einstieg.js");
  writeFileSync(einstieg, `export { CipherSuite, DhkemP256HkdfSha256, HkdfSha256, Aes256Gcm } from "@hpke/core";\n`);
  const erg = await esbuild.build({
    entryPoints: [einstieg],
    bundle: true,
    absWorkingDir: tmp, // Pfad-Kommentare relativ – jeder Bau ergibt dieselbe Datei
    format: "esm",
    platform: "browser",
    target: "es2020",
    minify: false, // lesbar lassen: man soll nachsehen können, was drin ist
    write: false,
    legalComments: "inline",
    alias: { "@hpke/core": join(ordner["@hpke/core"], "esm", "mod.js"), "@hpke/common": join(ordner["@hpke/common"], "esm", "mod.js") },
    external: ["crypto"], // nur der Rückweg für sehr alte Node-Versionen, im Browser nie benutzt
  });
  const lizenz = readFileSync(join(ordner["@hpke/core"], "LICENSE"), "utf8").trim();
  const kopf = [
    "// HPKE (RFC 9180) für die Handy-Seite – AUTOMATISCH ERZEUGT, nicht von Hand ändern.",
    "// Neu bauen: cd dispo-app && npm run hpke-buendeln",
    ...PAKETE.map((p) => `// ${p.name}@${p.version} (${p.integritaet})`),
    "// Quelle: https://github.com/dajiaji/hpke-js",
    "/*",
    lizenz,
    "*/",
    "",
  ].join("\n");
  const ziel = new URL("../../server/mitwirken/hpke.js", import.meta.url);
  writeFileSync(ziel, kopf + erg.outputFiles[0].text);
  console.log("Neu geschrieben: server/mitwirken/hpke.js");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
