// Erzeugt das Update-Manifest latest.json fuer Brainstorm 3000 aus dem signierten
// Installer. Gleiches Prinzip wie bei Antrag 3000, aber mit eigenem
// Unterordner "brainstorm" auf dem Server, damit sich die Programme nie mischen.
//
// Wird von veroeffentlichen.ps1 aufgerufen:
//   node latest-json-bauen.mjs <Version> <Ordner mit setup.exe> <Ziel> "Was ist neu"
import fs from "node:fs";
import path from "node:path";

const BASIS = "https://sync.antrag3000.de/updates/brainstorm";
const [version, ordner, ziel, notes] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || !ordner || !ziel || !notes?.trim()) {
  console.error("Aufruf: node latest-json-bauen.mjs <Version> <Ordner> <Ziel> \"Was ist neu\"");
  process.exit(1);
}
// Genau die Datei zu DIESER Version, nie eine aeltere daneben.
const setup = fs.readdirSync(ordner).find((d) => d.includes(`_${version}_`) && d.endsWith("-setup.exe"));
if (!setup || !fs.existsSync(path.join(ordner, setup + ".sig"))) {
  console.error(`FEHLER: Installer ${version} oder seine Unterschrift (.sig) fehlt in ${ordner}`);
  process.exit(1);
}
const signature = fs.readFileSync(path.join(ordner, setup + ".sig"), "utf8").trim();
const manifest = {
  version,
  notes: notes.trim(),
  pub_date: new Date().toISOString(),
  platforms: { "windows-x86_64": { signature, url: `${BASIS}/${encodeURIComponent(setup)}` } },
};
fs.writeFileSync(ziel, JSON.stringify(manifest, null, 2));
console.log(`latest.json geschrieben (Brainstorm ${version}).`);
