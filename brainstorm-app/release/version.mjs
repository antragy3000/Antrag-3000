// Versionsnummer von Brainstorm 3000 an allen vier Stellen gleichzeitig setzen.
//
// WARUM ein Skript: Das Update vergleicht die Nummer aus tauri.conf.json, die
// Oberflaeche zeigt die aus package.json. Stehen dort verschiedene Nummern,
// sucht man den Fehler lange (veroeffentlichen.ps1 prueft es deshalb auch).
//
// Aufruf (im Ordner brainstorm-app):
//   node release/version.mjs            zeigt die Nummer
//   node release/version.mjs fix        0.2.0 -> 0.2.1 (nur Fehler behoben)
//   node release/version.mjs neu        0.2.1 -> 0.3.0 (neue Funktionen)
//   node release/version.mjs 0.4.0      genau diese
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const wurzel = new URL("../", import.meta.url);
const STELLEN = [
  ["package.json", /^(\s*"version": ")([^"]+)(")/m],
  ["src-tauri/tauri.conf.json", /^(\s*"version": ")([^"]+)(")/m],
  ["src-tauri/Cargo.toml", /^(version = ")([^"]+)(")/m],
  ["src-tauri/Cargo.lock", /(name = "brainstorm-3000"\r?\nversion = ")([^"]+)(")/],
];

/** -> [[Datei, Nummer], …] */
export function versionen() {
  return STELLEN.map(([datei, muster]) => [datei, fs.readFileSync(new URL(datei, wurzel), "utf8").match(muster)?.[2] ?? null]);
}

/** Neue Nummer ausrechnen; wirft bei Unsinn und wenn sie nicht höher ist. */
export function naechste(jetzt, wunsch) {
  const [a, b, c] = jetzt.split(".").map(Number);
  if (wunsch === "fix") return `${a}.${b}.${c + 1}`;
  if (wunsch === "neu") return `${a}.${b + 1}.0`;
  if (!/^\d+\.\d+\.\d+$/.test(wunsch)) throw new Error(`„${wunsch}“ ist keine Versionsnummer (Beispiel: 0.2.1).`);
  const n = wunsch.split(".").map(Number);
  const d = n[0] - a || n[1] - b || n[2] - c;
  if (d <= 0) throw new Error(`${wunsch} ist nicht höher als ${jetzt}. Geräte nehmen nur höhere Nummern als Update an.`);
  return wunsch;
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === fs.realpathSync(process.argv[1]).toLowerCase()) {
  const jetzt = versionen();
  const wunsch = process.argv[2];
  if (!wunsch) {
    jetzt.forEach(([d, v]) => console.log(`${v}  ${d}`));
  } else {
    const neu = naechste(jetzt[1][1], wunsch);
    for (const [datei, muster] of STELLEN) {
      const pfad = new URL(datei, wurzel);
      const alt = fs.readFileSync(pfad, "utf8");
      if (!muster.test(alt)) throw new Error(`Keine Versionsnummer gefunden in ${datei}`);
      fs.writeFileSync(pfad, alt.replace(muster, (_, vor, _v, nach) => vor + neu + nach));
    }
    console.log(`Brainstorm 3000: ${jetzt[1][1]} -> ${neu}`);
  }
}
