// ============================================================
// Barrierefreiheits-Test: hält die Regeln aus CLAUDE.md
// („Barrierefreiheit") für alle Svelte-Dateien unter src/ dauerhaft ein.
//
// HINTERGRUND: Wer die App mit Tastatur oder Vorleseprogramm
// (Screenreader) bedient, braucht Fenster, die den Fokus festhalten, und
// Felder/Knöpfe mit einem Namen. Fehlt das, merkt man es beim Klicken mit
// der Maus nicht – deshalb prüft dieser Test den Quelltext:
//   1. Jeder graue Schleier (class="schleier…") hat als Fenster ein
//      Element mit use:alsDialog (src/lib/dialog.js) – kein Eigenbau.
//      Wer use:alsDialog schreibt, muss es auch importieren (sonst baut
//      Svelte ohne Meldung, und das Fenster hat keine Tastatur-Hilfen).
//   2. Jedes Eingabefeld (input/textarea/select) hat eine Beschriftung:
//      <label for=…>, ein umschließendes <label> oder aria-label.
//      Ein Platzhalter allein zählt NICHT (er verschwindet beim Tippen).
//   3. Knöpfe, die nur ein Symbol zeigen (✕ ▲ ▼ …), haben ein aria-label.
//   4. Die Grautöne für Linien und Flächen (--grau-3/4/5) sind als
//      Schriftfarbe zu blass (unter 2 : 1). Für leise Schrift gibt es
//      --text-leise (4,5 : 1, siehe design/tokens.css).
//
// Ausführen:  npm run barrierefrei   (oder: node tools/barrierefrei-test.mjs)
// ============================================================

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// ---- Hilfen ------------------------------------------------------------

// Position des schließenden „>" eines Tags ab „<" – Ausdrücke in {…}
// (z. B. onclick={() => …}) und Anführungszeichen werden übersprungen.
function tagEnde(s, i) {
  let tiefe = 0;
  let q = null;
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (q) {
      if (c === q) q = null;
      continue;
    }
    if (tiefe === 0 && (c === '"' || c === "'")) q = c;
    else if (c === "{") tiefe++;
    else if (c === "}") tiefe--;
    else if (c === ">" && tiefe === 0) return j;
  }
  return s.length - 1;
}

// <script>, <style> und Kommentare ausblenden (Positionen bleiben gleich).
const ausblenden = (s) =>
  s.replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));

const zeileVon = (s, i) => s.slice(0, i).split("\n").length;

// Wert eines Attributs: "text" oder {ausdruck} (ohne Leerzeichen verglichen).
function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}=(?:"([^"]*)"|\\{([^}]*)\\})`));
  if (m) return m[1] ?? "{" + m[2].replace(/\s+/g, "") + "}";
  if (new RegExp(`\\{${name}\\}`).test(tag)) return `{${name}}`; // Kurzform {id}
  return null;
}

// ---- Prüfungen (je Datei) ----------------------------------------------

/** @returns {string[]} Fundstellen als „Zeile: Beschreibung" */
export function pruefeDatei(quelltext) {
  const s = ausblenden(quelltext.replace(/\r\n/g, "\n"));
  const funde = [];
  const fuer = new Set();
  for (const m of s.matchAll(/<label\b/g)) {
    const f = attr(s.slice(m.index, tagEnde(s, m.index) + 1), "for");
    if (f) fuer.add(f);
  }

  const re = /<(\/?)([a-zA-Z][\w-]*)\b/g;
  let m;
  let labelTiefe = 0;
  let schleierOffen = null; // Zeile des Schleiers, dessen Fenster noch fehlt
  while ((m = re.exec(s))) {
    const zu = m[1] === "/";
    const name = m[2];
    if (zu) {
      if (name === "label") labelTiefe = Math.max(0, labelTiefe - 1);
      continue;
    }
    const ende = tagEnde(s, m.index);
    const tag = s.slice(m.index, ende + 1);
    const zeile = zeileVon(s, m.index);

    // 1. Dialoge
    if (schleierOffen !== null) {
      if (!/use:alsDialog\b/.test(tag))
        funde.push(`${schleierOffen}: Schleier ohne use:alsDialog im Fenster darin`);
      schleierOffen = null;
    }
    // Schleier heißen „schleier", „schleier-neu", „pdf-schleier" oder „overlay".
    const klassen = tag.match(/\sclass="([^"]*)"/)?.[1].split(/\s+/) ?? [];
    if (klassen.some((k) => /(^|-)(schleier|overlay)(-|$)/.test(k))) schleierOffen = zeile;
    if (/\srole="dialog"/.test(tag)) funde.push(`${zeile}: role="dialog" von Hand – bitte use:alsDialog`);

    if (name === "label") {
      if (!tag.endsWith("/>")) labelTiefe++;
      continue;
    }

    // 2. Felder
    if (name === "input" || name === "textarea" || name === "select") {
      if (/\stype="(hidden|submit|button|reset|image)"/.test(tag)) continue;
      const benannt =
        /\saria-label(ledby)?=/.test(tag) ||
        labelTiefe > 0 ||
        (attr(tag, "id") !== null && fuer.has(attr(tag, "id")));
      if (!benannt) {
        const ph = /\splaceholder=/.test(tag) ? " (nur Platzhalter)" : "";
        funde.push(`${zeile}: <${name}> ohne Beschriftung${ph}`);
      }
      continue;
    }

    // 3. Symbol-Knöpfe
    if (name === "button") {
      const schluss = s.indexOf("</button>", ende);
      const inhalt = s.slice(ende + 1, schluss).replace(/<[^>]*>/g, "").trim();
      const nurSymbol = inhalt !== "" && !/[\p{L}\p{N}{]/u.test(inhalt);
      if (nurSymbol && !/\saria-label(ledby)?=/.test(tag))
        funde.push(`${zeile}: Knopf „${inhalt}" ohne aria-label`);
    }
  }
  if (schleierOffen !== null) funde.push(`${schleierOffen}: Schleier ohne Fenster`);
  const nutzt = s.search(/use:alsDialog\b/);
  if (nutzt >= 0 && !/import\s*\{[^}]*\balsDialog\b[^}]*\}\s*from/.test(quelltext))
    funde.push(`${zeileVon(s, nutzt)}: use:alsDialog ohne import { alsDialog } – das Fenster bliebe ohne Tastatur-Hilfen`);
  return funde;
}

/** Zeilen, in denen ein Linien-Grauton als Schriftfarbe dient (nicht Hintergrund/Rahmen). */
export const blasseSchrift = (quelltext) =>
  quelltext
    .split(/\r?\n/)
    .map((z, i) => (/(^|[^-\w])color\s*:\s*var\(--grau-[345]\)/.test(z) ? i + 1 : 0))
    .filter(Boolean);

// ---- Ablauf ------------------------------------------------------------

let fehler = 0;
function pruefe(bedingung, beschreibung) {
  if (bedingung) console.log(`  ok   ${beschreibung}`);
  else {
    console.error(`  FEHL ${beschreibung}`);
    fehler++;
  }
}

console.log("Selbsttest – der Test muss Fehler auch wirklich erkennen:");
const fund = (t) => pruefeDatei(t).length;
pruefe(fund('<div class="schleier"><div class="dialog">x</div></div>') === 1, "Schleier ohne alsDialog erkannt");
pruefe(fund('<div class="pdf-schleier" onclick={zu}><div class="pdf-dialog">x</div></div>') === 1, "pdf-schleier ohne alsDialog erkannt");
pruefe(fund('<div class="overlay" transition:fade><div class="dialog">x</div></div>') === 1, "overlay ohne alsDialog erkannt");
pruefe(fund('<div class="menu-backdrop"></div>') === 0, "Menü-Hintergrund ist kein Dialog");
const IMP = '<script>import { alsDialog } from "./dialog.js";</script>';
pruefe(fund(IMP + '<div class="schleier"><div use:alsDialog={{ schliessen: () => (a = 1) }}>x</div></div>') === 0, "Schleier mit alsDialog ok");
pruefe(fund('<div class="schleier"><div use:alsDialog={{ schliessen }}>x</div></div>') === 1, "use:alsDialog ohne import erkannt");
pruefe(fund('<input type="text" placeholder="Name" />') === 1, "Feld nur mit Platzhalter erkannt");
pruefe(fund('<label>Name <input type="text" /></label>') === 0, "Feld im <label> ok");
pruefe(fund('<label for="a">Name</label><input id="a" />') === 0, "Feld mit label for ok");
pruefe(fund('<label for={"f-" + k}>X</label><input id={"f-" + k} />') === 0, "label for={…} mit passender id ok");
pruefe(fund('<select aria-label="Stand"><option>a</option></select>') === 0, "Auswahl mit aria-label ok");
pruefe(fund('<button title="Entfernen" onclick={() => weg()}>✕</button>') === 1, "Symbol-Knopf nur mit title erkannt");
pruefe(fund('<button aria-label="Entfernen">✕</button>') === 0, "Symbol-Knopf mit aria-label ok");
pruefe(fund("<button>+ Frist</button>") === 0, "Knopf mit Text ok");
pruefe(blasseSchrift(".a { color: var(--grau-4); }").length === 1, "Linien-Grau als Schrift erkannt");
pruefe(blasseSchrift(".a { color: var(--text-leise); background-color: var(--grau-3); border-color: var(--grau-4); }").length === 0, "leise Schrift, Hintergrund und Rahmen ok");

// Geprüfte Oberflächen: die Nutzer-App, Dispo 3000 und Brainstorm 3000 (von
// Anfang an nach diesen Regeln gebaut), Papierkram 3000 (seit Dezember 2026), der
// gemeinsame Rahmen aller Programme (gemeinsam/oberflaeche) und die
// Handy-Seite der Mitwirkenden (HTML).
const ORDNER = ["src", "dispo-app/src", "brainstorm-app/src", "brainstorm-app/gast", "papierkram-app/src", "server/mitwirken", "gemeinsam"];
const dateien = [];
function lauf(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) lauf(p);
    else if (/\.(svelte|css|html)$/.test(p)) dateien.push(p);
  }
}
ORDNER.forEach(lauf);

console.log(`\nAlle Svelte-Dateien unter ${ORDNER.map((o) => o + "/").join(" und ")}:`);
for (const p of dateien) {
  const text = readFileSync(p, "utf8");
  const funde = [
    ...(/\.(svelte|html)$/.test(p) ? pruefeDatei(text) : []),
    ...blasseSchrift(text).map((z) => `${z}: Linien-Grau (--grau-3/4/5) als Schriftfarbe – bitte --text-leise`),
  ];
  if (!/\.(svelte|html)$/.test(p) && funde.length === 0) continue;
  pruefe(funde.length === 0, p.replace(/\\/g, "/"));
  for (const f of funde) console.error(`         Zeile ${f}`);
}

console.log(fehler ? `\n${fehler} Fehler.` : "\nAlles barrierefrei nach den Regeln aus CLAUDE.md.");
process.exit(fehler ? 1 : 0);
