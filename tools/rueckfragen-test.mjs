// ============================================================
// Rückfragen-Test: Keine Rückfrage darf ins Leere gehen.
//
// HINTERGRUND: Bis 0.7.1 stand im Code `if (!confirm("Löschen?")) return;`.
// Im Browser geht das. Im Programm ersetzt das Dialog-Paket confirm() durch
// eine Fassung, die nicht wartet – die Frage erschien nie, gelöscht wurde
// trotzdem. Beim Testen im Browser fällt das nicht auf, darum dieser Test:
//   1. confirm(), alert(), prompt() sind in src/ verboten, ebenso
//      confirm/ask/message direkt aus dem Dialog-Paket.
//   2. fragen() und verlassenErlaubt() nur mit await davor.
//   3. frage.js: „Nein“ bei Abbrechen und beim Sperren, eine Frage nach der
//      anderen.
//
// Ausführen:  npm run rueckfragen   (oder: node tools/rueckfragen-test.mjs)
// ============================================================

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fragen, melden, fragenAbbrechen, offeneFragen, aufteilen } from "../src/lib/frage.js";
import { ungespeichertMelden, verlassenErlaubt } from "../src/lib/ungespeichert.js";

let fehler = 0;
function pruefe(ok, text) {
  console.log(`  ${ok ? "ok  " : "FEHL"} ${text}`);
  if (!ok) fehler++;
}

// Kommentare ausblenden, Zeilen bleiben gleich. „//“ zählt nur am Zeilenanfang
// oder nach Leerraum (nicht in „https://“).
const ohneKommentare = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/[^\n]*/g, "$1");

/** @param {string} quelle @returns {string[]} */
export function verstoesse(quelle) {
  const s = ohneKommentare(quelle);
  const raus = [];
  const zeile = (i) => s.slice(0, i).split("\n").length;
  for (const m of s.matchAll(/(?<![\w$.])(?:(?:window|globalThis|self)\s*(?:\?\.|\.)\s*)?(confirm|alert|prompt)\s*(?:\?\.)?\(/g))
    raus.push(`Zeile ${zeile(m.index)}: ${m[1]}() wartet im Programm nicht – fragen()/melden() aus $lib/frage.js nehmen`);
  for (const m of s.matchAll(/import\s*(?:\{([^}]*)\}|\*\s*as\s+\w+)\s*from\s*["']@tauri-apps\/plugin-dialog["']/g))
    if (!m[1] || /\b(confirm|ask|message)\b/.test(m[1])) raus.push(`Zeile ${zeile(m.index)}: Rückfragen nicht direkt aus dem Dialog-Paket`);
  for (const m of s.matchAll(/(?<![\w$.])(fragen|verlassenErlaubt)\s*\(/g)) {
    const davor = s.slice(Math.max(0, m.index - 40), m.index);
    if (/function\s+$/.test(davor)) continue;
    if (!/\bawait\s+$/.test(davor)) raus.push(`Zeile ${zeile(m.index)}: await fehlt vor ${m[1]}()`);
  }
  return raus;
}

console.log("Selbsttest – der Test muss Fehler auch wirklich erkennen:");
for (const [q, soll] of [
  ['if (!confirm("Löschen?")) return;', 1],
  ['window.confirm("x")', 1],
  ['globalThis?.alert("x")', 1],
  ['const n = prompt ("Name")', 1],
  ['<button onclick={() => confirm("x") && weg()}>', 1],
  ['if (!fragen("x", "y")) return;', 1],
  ["verlassenErlaubt() && sperren()", 1],
  ['import { save, confirm } from "@tauri-apps/plugin-dialog";', 1],
  ['import * as d from "@tauri-apps/plugin-dialog";', 1],
  ['if (!(await fragen("x", "y"))) return;', 0],
  ["export async function verlassenErlaubt() {", 0],
  ['import { save, open } from "@tauri-apps/plugin-dialog";', 0],
  ['// früher: confirm("x")\n/* alert("x") */ d.confirm(1); confirmText(2)', 0],
])
  pruefe(verstoesse(q).length === soll, q.replace(/\n/g, " ⏎ "));

console.log("\nAlle Dateien unter src/:");
{
  const dateien = readdirSync("src", { recursive: true }).map(String).filter((d) => /\.(svelte|js|ts|html)$/.test(d));
  let anzahl = 0;
  for (const d of dateien)
    for (const v of verstoesse(readFileSync(join("src", d), "utf8"))) {
      anzahl++;
      console.log(`  ✗ ${d} – ${v}`);
    }
  pruefe(dateien.length > 50 && anzahl === 0, `${dateien.length} Dateien, ${anzahl} Verstöße`);
  const seite = readFileSync("src/routes/+page.svelte", "utf8");
  pruefe(/\r?\n<FrageFenster \/>/.test(seite), "das Fenster für die Fragen ist auf der Seite eingebunden");
  pruefe(/async function sperren\(\) \{\s*fragenAbbrechen\(\);/.test(seite), "Sperren räumt offene Fragen weg");
}

console.log("\nFragen und Antworten:");
{
  /** @type {any[]} */
  let liste = [];
  offeneFragen.subscribe((l) => (liste = l));
  const stand = async (p) => Promise.race([p, new Promise((r) => setTimeout(() => r("wartet"), 5))]);

  const a = fragen("A löschen?", "Löschen");
  const b = fragen("B löschen?", "Löschen");
  pruefe((await stand(a)) === "wartet" && liste.length === 2 && liste[0].text === "A löschen?", "wartet auf die Antwort, die erste Frage zuerst");
  liste[0].fertig(true);
  pruefe((await stand(a)) === true && (await stand(b)) === "wartet" && liste[0].text === "B löschen?", "„Ja“ gilt nur für diese Frage");
  liste[0].fertig(false);
  pruefe((await stand(b)) === false && liste.length === 0, "Abbrechen heißt „Nein“");

  const c = fragen("C?", "Ja");
  const h = melden("Hinweis");
  pruefe(liste[1].ja === null, "ein Hinweis hat keinen Ja-Knopf");
  fragenAbbrechen();
  pruefe((await stand(c)) === false && (await stand(h)) === false && liste.length === 0, "beim Sperren gilt alles als „Nein“");

  pruefe((await verlassenErlaubt()) === true && liste.length === 0, "nichts Ungespeichertes: keine Frage");
  ungespeichertMelden("kostenplan", "im Kostenplan", true);
  const v = verlassenErlaubt();
  pruefe((await stand(v)) === "wartet" && /im Kostenplan/.test(liste[0].text), "Ungespeichertes: erst fragen");
  liste[0].fertig(false);
  pruefe((await v) === false, "Abbrechen: hierbleiben");
  const v2 = verlassenErlaubt();
  await stand(v2);
  pruefe(liste.length === 1, "die Änderungen gelten weiter als ungespeichert");
  liste[0].fertig(true);
  pruefe((await v2) === true, "„Ohne Speichern weiter“: es geht weiter");
  const v3 = verlassenErlaubt();
  pruefe((await stand(v3)) === "wartet", "wer doch hierbleibt, wird wieder gefragt");
  liste[0].fertig(false);
  ungespeichertMelden("kostenplan", "", false);
  pruefe((await verlassenErlaubt()) === true, "Formular geschlossen: keine Frage mehr");
}

console.log("\nÜberschrift und Text:");
pruefe(JSON.stringify(aufteilen("Beleg 3 löschen? Seine Datei auch.")) === '{"titel":"Beleg 3 löschen?","rest":"Seine Datei auch."}', "Frage wird Überschrift");
pruefe(JSON.stringify(aufteilen("Geht nicht.\nFehler 5")) === '{"titel":"Geht nicht.","rest":"Fehler 5"}', "erste Zeile wird Überschrift");
pruefe(aufteilen("Kein Logo hinterlegt.").titel === "Hinweis", "kurzer Hinweis");

console.log(fehler ? `\n${fehler} Prüfung(en) fehlgeschlagen.` : "\nAlle Prüfungen bestanden.");
process.exit(fehler ? 1 : 0);
