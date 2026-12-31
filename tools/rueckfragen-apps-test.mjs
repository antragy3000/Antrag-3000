// ============================================================
// Rückfragen-Test für Admin- und Förderer-App (reine HTML-Seiten) und
// Papierkram 3000 (Svelte).
// Dieselbe Regel wie in Antrag 3000 (tools/rueckfragen-test.mjs): Keine
// Rückfrage darf ins Leere gehen.
//
// WARUM: Bis Admin 0.2.8 und Förderer 0.3.4 stand hier confirm(). Im Programm
// erschien die Frage nie, und „Katalog ersetzen“ oder „Löschen“ lief sofort los.
//
// Ausführen:  node tools/rueckfragen-apps-test.mjs (oder npm run rueckfragen in admin-app/foerderer-app)
// ============================================================

import { readFileSync, readdirSync } from "node:fs";

let fehler = 0;
function pruefe(ok, text) {
  console.log(`  ${ok ? "ok  " : "FEHL"} ${text}`);
  if (!ok) fehler++;
}

// Kommentare ausblenden, Zeilen bleiben gleich.
const ohneKommentare = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/[^\n]*/g, "$1");

function verstoesse(quelle) {
  const s = ohneKommentare(quelle);
  const raus = [];
  const zeile = (i) => s.slice(0, i).split("\n").length;
  for (const m of s.matchAll(/(?<![\w$.])(?:(?:window|globalThis|self)\s*(?:\?\.|\.)\s*)?(confirm|alert|prompt)\s*(?:\?\.)?\(/g))
    raus.push(`Zeile ${zeile(m.index)}: ${m[1]}() wartet im Programm nicht – fragen()/melden() nehmen`);
  for (const m of s.matchAll(/(?<![\w$.])fragen\s*\(/g))
    if (!/\bawait\s+$/.test(s.slice(Math.max(0, m.index - 40), m.index))) raus.push(`Zeile ${zeile(m.index)}: await fehlt vor fragen()`);
  return raus;
}

console.log("Selbsttest – der Test muss Fehler auch wirklich erkennen:");
for (const [q, soll] of [
  ['if (!confirm("Löschen?")) return;', 1],
  ['window.alert("x")', 1],
  ['if (!fragen("x?", "y")) return;', 1],
  ['if (!(await fragen("x?", "y"))) return;', 0],
  ['// confirm("x")\n/* alert("x") */', 0],
])
  pruefe(verstoesse(q).length === soll, q.replace(/\n/g, " ⏎ "));

const lies = (d) => readFileSync(new URL("../" + d, import.meta.url), "utf8").replace(/\r\n/g, "\n");
for (const [app, fragen] of [["admin-app", 6], ["foerderer-app", 3]]) {
  console.log(`\n${app}:`);
  const seite = lies(`${app}/ui/index.html`);
  const v = verstoesse(seite);
  for (const x of v) console.log(`  ✗ ${x}`);
  pruefe(v.length === 0, "kein confirm()/alert(), jede Frage wird abgewartet");
  // Fällt eine Rückfrage weg, soll das auffallen. Neue dürfen dazukommen.
  const n = ohneKommentare(seite).split("await fragen(").length - 1;
  pruefe(n >= fragen, `${n} Rückfragen (mindestens ${fragen})`);
  const da = seite.indexOf('<script src="frage.js"></script>');
  pruefe(da > 0 && da < seite.indexOf("<script>"), "frage.js ist vor dem Seitenskript eingebunden");
  pruefe(lies(`${app}/ui/style.css`).includes("dialog.frage {"), "Gestaltung für das Fenster ist da");
}
pruefe(lies("admin-app/ui/frage.js") === lies("foerderer-app/ui/frage.js"), "frage.js ist in beiden Apps gleich");

console.log("\npapierkram-app:");
{
  const dateien = readdirSync(new URL("../papierkram-app/src/", import.meta.url), { recursive: true })
    .map((d) => String(d).replaceAll("\\", "/")).filter((d) => /\.(svelte|js)$/.test(d));
  const v = dateien.flatMap((d) => verstoesse(lies("papierkram-app/src/" + d)).map((x) => `${d} – ${x}`));
  for (const x of v) console.log(`  ✗ ${x}`);
  pruefe(dateien.length > 30 && v.length === 0, `${dateien.length} Dateien, ${v.length} Verstöße`);
}

console.log("\nAdmin-App, Katalog:");
{
  const s = lies("admin-app/ui/index.html");
  const speichern = s.slice(s.indexOf("async function katalogSpeichern"));
  const sperre = speichern.indexOf("if (katalogFehler) throw");
  pruefe(sperre > 0 && sperre < speichern.indexOf('invoke("admin_katalog_hochladen"'), "ohne geladenen Katalog wird keiner hochgeladen");
}

console.log("\nDas Fragefenster (frage.js) mit nachgestellter Seite:");
{
  let offen = null;
  let gezeigt = 0;
  class Teil {
    kinder = []; attr = {}; returnValue = "";
    append(...k) { this.kinder.push(...k); }
    setAttribute(n, w) { this.attr[n] = w; }
    remove() { offen = null; }
    showModal() { if (offen) throw new Error("zwei Fenster gleichzeitig"); offen = this; gezeigt++; }
    focus() {}
    close(w) { this.returnValue = w; this.onclose(); }
    getBoundingClientRect() { return { left: 100, right: 200, top: 100, bottom: 200 }; }
  }
  const document = { createElement: () => new Teil(), body: { append() {} } };
  const { fragen, melden } = new Function("document", lies("admin-app/ui/frage.js") + "\nreturn { fragen, melden };")(document);
  const stand = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r("wartet"), 5))]);
  const knoepfe = () => offen.kinder.at(-1).kinder;
  const druck = (x, y) => offen.onpointerdown({ target: offen, clientX: x, clientY: y, preventDefault() {} });

  const a = fragen("A löschen? Ganz weg.", "Löschen");
  const b = fragen("B löschen?", "Löschen");
  pruefe((await stand(a)) === "wartet" && gezeigt === 1, "wartet auf die Antwort, die zweite Frage kommt danach");
  pruefe(offen.kinder[0].textContent === "A löschen?" && offen.kinder[1].textContent === "Ganz weg.", "Überschrift und Text getrennt");
  pruefe(knoepfe().map((k) => k.textContent).join() === "Abbrechen,Löschen", "„Abbrechen“ steht vor dem Ja-Knopf");
  knoepfe()[1].onclick();
  pruefe((await stand(a)) === true && (await stand(b)) === "wartet", "„Ja“ gilt nur für diese Frage");
  knoepfe()[0].onclick();
  pruefe((await stand(b)) === false, "Abbrechen heißt „Nein“");
  const c = fragen("C?", "Ja");
  await stand(c);
  druck(150, 150);
  pruefe((await stand(c)) === "wartet", "Druck ins Fenster schließt nicht");
  druck(20, 20);
  pruefe((await stand(c)) === false, "Druck daneben heißt „Nein“");
  const d = fragen("D?", "Ja");
  await stand(d);
  offen.onclose(); // so meldet der Browser Escape: schließen ohne Antwort
  pruefe((await stand(d)) === false, "Escape heißt „Nein“");
  const h = melden("Geht nicht.\nFehler 5");
  await stand(h);
  pruefe(knoepfe().length === 1 && knoepfe()[0].textContent === "OK", "ein Hinweis hat nur „OK“");
  knoepfe()[0].onclick();
  await h;
}

console.log(fehler ? `\n${fehler} Prüfung(en) fehlgeschlagen.` : "\nAlle Prüfungen bestanden.");
process.exit(fehler ? 1 : 0);
