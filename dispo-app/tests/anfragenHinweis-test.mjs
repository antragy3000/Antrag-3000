// Tests für den Hinweis auf Anfragen aus dem Team (src/lib/anfragenHinweis.js)
// und die gemeinsame Seitenleiste (LeisteFuss.svelte). Start: npm test
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile } from "svelte/compiler";
import { render } from "svelte/server";
import { anfragenStand, anfragenText, zuDenAnfragen } from "../src/lib/anfragenHinweis.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("anfragenHinweis.js");

const G = new URL("../../gemeinsam/oberflaeche/", import.meta.url);
const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const spaeter = () => {
  let ja, nein;
  const p = new Promise((a, b) => ((ja = a), (nein = b)));
  return { p, ja, nein };
};

await test("Die Zahl in Worten", () => {
  assert.equal(anfragenText(0), "");
  assert.equal(anfragenText(1), "eine offene Anfrage aus dem Team");
  assert.equal(anfragenText(3), "3 offene Anfragen aus dem Team");
});

await test("Entschieden: Eine ältere Nachfrage holt die Zahl nicht zurück", async () => {
  const offen = [];
  const stand = {};
  const s = anfragenStand(() => (offen.push(spaeter()), offen.at(-1).p), (id, l) => (stand[id] = l));
  const alt = s.nachsehen("o1");
  s.gemeldet("o1", []); // zugestimmt oder abgelehnt
  offen[0].ja(["alt"]);
  await alt;
  assert.deepEqual(stand.o1, []);
  // Zwei Nachfragen überholen sich: Die neuere gilt.
  const a = s.nachsehen("o1");
  const b = s.nachsehen("o1");
  offen[2].ja(["neu"]);
  await b;
  offen[1].ja(["alt"]);
  await a;
  assert.deepEqual(stand.o1, ["neu"]);
  // Eine andere Organisation stört nicht, offline bleibt der letzte Stand.
  const c = s.nachsehen("o1");
  s.gemeldet("o2", []);
  offen[3].nein(new Error("offline"));
  await c;
  assert.deepEqual(stand, { o1: ["neu"], o2: [] });
});

await test("Sprung: sichtbar machen, Fokus auf die Überschrift, hervorheben", () => {
  const getan = [];
  const kasten = {
    offsetWidth: 1,
    scrollIntoView: (o) => getan.push(["rollen", o.behavior]),
    removeAttribute: (a) => getan.push(["weg", a]),
    setAttribute: (a) => getan.push(["an", a]),
  };
  const titel = { closest: (s) => (s === ".anfragen" ? kasten : null), focus: () => getan.push(["fokus"]) };
  assert.equal(zuDenAnfragen({ getElementById: (id) => (id === "ta-titel" ? titel : null) }), true);
  assert.deepEqual(getan, [["rollen", undefined], ["fokus"], ["weg", "data-gezeigt"], ["an", "data-gezeigt"]]);
  assert.equal(zuDenAnfragen({ getElementById: () => null }), false, "keine Anfrage: kein Absturz");
});

await test("Abschnitt: Zahl, „Neu“ als Text, Ziel des Sprungs, weniger Bewegung", () => {
  const ta = lies("../src/lib/TeamAnfragen.svelte");
  assert.match(ta, /class="anfragen"/);
  assert.match(ta, /id="ta-titel"[^>]*tabindex="-1"[^\n]*<Zahl /);
  assert.match(ta, /class="neu">Neu</);
  assert.match(ta, /prefers-reduced-motion:reduce/);
  assert.match(lies("../src/lib/TeamVerbindung.svelte"), /id="ei-team">Team\{#if team\?\.eigentuemer[^\n]*<Zahl /);
  assert.match(lies("../src/lib/SeiteEinstellungen.svelte"), /zuDenAnfragen\(\)/);
});

// Die gemeinsame Seitenleiste wirklich aufbauen (ohne Browser).
const ordner = mkdtempSync(fileURLToPath(new URL("../node_modules-probe-", import.meta.url)));
try {
  const ziel = pathToFileURL(ordner + "/");
  for (const name of ["LeisteFuss", "Symbol", "Zahl"]) {
    const { js } = compile(readFileSync(new URL(name + ".svelte", G), "utf8"), { generate: "server", filename: name + ".svelte" });
    writeFileSync(new URL(name + ".mjs", ziel), js.code.replace(/(\.\/\w+)\.svelte/g, "$1.mjs"));
  }
  const { default: LeisteFuss } = await import(new URL("LeisteFuss.mjs", ziel).href);
  const leiste = (hinweis) =>
    render(LeisteFuss, { props: { einstellungen: { an: false, oeffnen() {}, hinweis }, programm: "X", version: "1" } })
      .body.replace(/<!--.*?-->/g, "")
      .replace(/ svelte-\w+/g, "");
  const knoepfe = (html) => html.match(/<button.*?<\/button>/gs);

  await test("Seitenleiste ohne Sprung: ein Knopf wie bisher (andere Programme)", () => {
    const ohne = knoepfe(leiste(null));
    assert.equal(ohne.length, 2, "Einstellungen und Update suchen");
    assert.doesNotMatch(ohne[0], /aria-label|title|ps-zahl/);
    const mit = knoepfe(leiste({ zahl: 2, text: "zwei Sachen" }));
    assert.equal(mit.length, 2);
    assert.match(mit[0], /aria-label="Einstellungen, zwei Sachen" title="zwei Sachen"/);
    assert.match(mit[0], /<span class="ps-zahl">2<\/span>/);
  });

  await test("Seitenleiste mit Sprung: die Zahl ist ein eigener, benannter Knopf", () => {
    const k = knoepfe(leiste({ zahl: 1, text: anfragenText(1), oeffnen() {} }));
    assert.equal(k.length, 3);
    assert.doesNotMatch(k[0], /ps-zahl/);
    assert.match(k[1], /aria-label="eine offene Anfrage aus dem Team ansehen"/);
    assert.match(k[1], /<span class="ps-zahl">1<\/span>/);
  });
} finally {
  rmSync(ordner, { recursive: true, force: true });
}

console.log(`\n${n} Tests bestanden.`);
