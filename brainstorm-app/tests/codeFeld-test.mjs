// Tests für das Code-Feld (gemeinsam/oberflaeche/codeFeld.js). Start: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { codeFormen, codeEingabe, codeFeld, EINMAL_CODE as E, GRUENDUNGS_CODE as G } from "../../gemeinsam/oberflaeche/codeFeld.js";
import { GAST_CODE, codeLesen, neuerCode } from "../src/lib/gastlink.js";

globalThis.InputEvent ??= class { constructor(art, o) { Object.assign(this, { type: art }, o); } };
let n = 0;
const test = (titel, fn) => { fn(); n++; console.log("  ✓ " + titel); };
console.log("codeFeld.js");

/** Feld wie im Browser: Tasten ändern Text und Cursor, dann kommt „input“. */
function feldMit(gruppen, wert = "") {
  const hoerer = {};
  const f = {
    value: wert, selectionStart: wert.length, selectionEnd: wert.length,
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
    dispatchEvent(e) { f.gemeldet = f.value; hoerer.input?.(e); },
    addEventListener: (t, fn) => (hoerer[t] = fn), removeEventListener: (t) => delete hoerer[t],
  };
  const action = codeFeld(f, gruppen);
  const senden = (inputType, von, bis, text) => {
    hoerer.beforeinput?.({ inputType });
    f.value = f.value.slice(0, von) + text + f.value.slice(bis);
    f.setSelectionRange(von + text.length, von + text.length);
    hoerer.input?.({ inputType });
  };
  return Object.assign(f, {
    action, hoerer,
    tippe: (t) => { for (const z of t) senden("insertText", f.selectionStart, f.selectionEnd, z); return f; },
    // Ein einzeiliges Feld wirft Zeilenumbrüche beim Einfügen selbst weg.
    einfuegen: (t) => { senden("insertFromPaste", f.selectionStart, f.selectionEnd, t.replace(/[\r\n]/g, "")); return f; },
    zurueck: () => { const s = f.selectionStart, e = f.selectionEnd; senden("deleteContentBackward", s === e ? Math.max(0, s - 1) : s, e, ""); return f; },
    entf: () => { const s = f.selectionStart, e = f.selectionEnd; senden("deleteContentForward", s, s === e ? Math.min(f.value.length, s + 1) : e, ""); return f; },
    taste: (key, mehr = {}) => { hoerer.keydown({ key, ctrlKey: true, preventDefault() {}, ...mehr }); return f; },
    cursor: (a, b = a) => { f.setSelectionRange(a, b); return f; },
    bild: () => f.value.slice(0, f.selectionStart) + "|" + f.value.slice(f.selectionStart),
  });
}

test("Tippen: groß und mit Bindestrichen, wie der Code angezeigt wird", () => {
  const f = feldMit(E);
  const bilder = [..."k7qf3mxa9tpr"].map((z) => f.tippe(z).bild());
  assert.deepEqual(bilder.slice(2, 6), ["K7Q|", "K7QF|", "K7QF-3|", "K7QF-3M|"]);
  assert.equal(f.bild(), "K7QF-3MXA-9TPR|");
  assert.equal(feldMit(G).tippe("abcdefghijklmnopqrst").value, "ABCDE-FGHIJ-KLMNO-PQRST");
});

test("Striche selbst getippt: kein doppelter, keiner verschwindet", () => {
  const f = feldMit(E).tippe("k7qf-");
  assert.equal(f.bild(), "K7QF-|");
  assert.equal(f.tippe("3mxa-9tpr").bild(), "K7QF-3MXA-9TPR|");
  assert.equal(feldMit(E).tippe("k7-qf").bild(), "K7QF|", "Strich an falscher Stelle");
  assert.equal(feldMit(E).tippe("k7qf-").zurueck().bild(), "K7QF|", "eigener Strich wieder weg, das F bleibt");
});

test("Einfügen: Leerzeichen, Umbruch, klein, ohne oder mit anderen Strichen", () => {
  for (const t of ["k7qf-3mxa-9tpr", "  K7QF 3MXA 9TPR\r\n", "k7qf3mxa9tpr", "K7QF–3MXA—9TPR", "K7QF\u00A03MXA\u20119TPR\u200B", "K7QF\n-3MXA\n-9TPR"])
    assert.equal(feldMit(E).einfuegen(t).bild(), "K7QF-3MXA-9TPR|", JSON.stringify(t));
});

test("Löschen über einen Bindestrich hinweg, in beide Richtungen", () => {
  const f = feldMit(E, "K7QF-3MXA-9TPR").cursor(5);
  assert.equal(f.zurueck().bild(), "K7Q|3-MXA9-TPR");
  assert.equal(feldMit(E, "K7QF-3MXA-9TPR").cursor(4).entf().bild(), "K7QF|-MXA9-TPR");
  // Ganz leer löschen: jede Taste nimmt genau ein Zeichen weg.
  const g = feldMit(E).tippe("k7qf3mxa9tpr");
  for (let i = 0; i < 12; i++) g.zurueck();
  assert.equal(g.value, "");
  g.zurueck();
  assert.equal(g.bild(), "|");
});

test("In der Mitte ändern: der Cursor bleibt an seiner Stelle", () => {
  const f = feldMit(E, "K7QF-3MX").cursor(2);
  assert.equal(f.tippe("a").bild(), "K7A|Q-F3MX");
  assert.equal(f.tippe("b").bild(), "K7AB|-QF3M-X");
  assert.equal(f.tippe("c").bild(), "K7AB-C|QF3-MX");
  assert.equal(feldMit(E, "K7QF-9TPR").cursor(5).einfuegen("3mxa").bild(), "K7QF-3MXA|-9TPR");
  assert.equal(feldMit(E, "K7QF-3MXA-9TPR").cursor(5).entf().bild(), "K7QF-|MXA9-TPR");
  // Markiertes ersetzen.
  assert.equal(feldMit(E, "K7QF-3MXA-9TPR").cursor(2, 7).einfuegen("zz zz").bild(), "K7ZZ-ZZ|XA-9TPR");
});

test("Falsches und Überzähliges bleibt sichtbar stehen", () => {
  assert.equal(codeFormen("k7qo-3mxa-9tpr", E), "K7QO-3MXA-9TPR");
  assert.equal(codeFormen("K7QF-3MXA-9TPRXY", E), "K7QF-3MXA-9TPRXY", "nichts abgeschnitten");
  assert.equal(codeFormen("k7?f3äxa", E), "K7?F-3äXA");
  assert.equal(codeFormen(null, E), "");
});

test("Der abgeschickte Code ist derselbe wie ohne das Feld", () => {
  // Nachgebaut: uebergabe.rs code_normalisieren und gruendung.rs glaetten.
  const einmal = (t) => t.replace(/[\s-]/g, "").toUpperCase();
  const gruendung = (t) => t.replace(/[^A-Za-z0-9]/g, "").toUpperCase().replace(/0/g, "O").replace(/1/g, "I");
  const zeichen = "23456789abcdefghjkmnpqrstvwxyzABCDEFXYZ01 --_?.";
  let s = 7;
  const zufall = (m) => (s = (s * 1103515245 + 12345) % 2147483648) % m;
  for (let i = 0; i < 3000; i++) {
    const t = Array.from({ length: zufall(26) }, () => zeichen[zufall(zeichen.length)]).join("");
    for (const g of [E, G]) {
      const w = codeFormen(t, g);
      assert.equal(einmal(w), einmal(t));
      assert.equal(gruendung(w), gruendung(t));
      assert.equal(codeFormen(w, g), w, "noch einmal ändert nichts");
      // Cursor: vor ihm stehen immer gleich viele Zeichen des Codes.
      const c = zufall(t.length + 1);
      const e = codeEingabe(t, c, "", g, "insertText");
      assert.equal(einmal(e.wert.slice(0, e.stelle)), einmal(t.slice(0, c)));
    }
  }
});

test("Strg+Z und Strg+Y: Schritt für Schritt, nie ein doppelter Code", () => {
  const f = feldMit(E).tippe("k7qf3");
  assert.equal(f.taste("z").bild(), "K7QF|");
  assert.equal(f.gemeldet, "K7QF", "bind:value erfährt es");
  assert.equal(f.taste("y").bild(), "K7QF-3|");
  f.cursor(0, 6).einfuegen("k7qf–3mxa 9tpr");
  assert.equal(f.taste("z").value, "K7QF-3");
  assert.equal(f.taste("Z", { shiftKey: true }).value, "K7QF-3MXA-9TPR");
  for (let i = 0; i < 20; i++) f.taste("z");
  assert.equal(f.value, "");
  // Neues tippen verwirft „Wiederholen“; vom Programm geleert: nichts kommt zurück.
  assert.equal(f.tippe("a").taste("y").value, "A");
  f.value = "";
  assert.equal(f.taste("z").value, "");
  assert.equal(f.tippe("b").value, "B");
});

test("Zeichen-Zusammensetzung bleibt ungestört, Aufräumen entfernt alles", () => {
  const f = feldMit(E);
  f.value = "k7qf3";
  f.hoerer.input({ isComposing: true, inputType: "insertCompositionText" });
  assert.equal(f.value, "k7qf3");
  f.cursor(5).hoerer.compositionend({});
  assert.equal(f.bild(), "K7QF-3|");
  f.action.destroy();
  assert.deepEqual(Object.keys(f.hoerer), []);
});

test("Gast-Code: wie angezeigt, auch eingefügt mit viel Drumherum", () => {
  for (let i = 0; i < 50; i++) {
    const c = neuerCode();
    const klein = c.replace("-", "").toLowerCase();
    assert.equal(feldMit(GAST_CODE).tippe(klein).value, c);
    for (const t of [c, klein, `   ${c}   `, `${klein.slice(0, 3)} – ${klein.slice(3)}\n`]) {
      const f = feldMit(GAST_CODE).einfuegen(t);
      assert.equal(f.bild(), c + "|", JSON.stringify(t));
      assert.equal(codeLesen(f.value), codeLesen(c));
    }
  }
  assert.equal(feldMit(GAST_CODE, "K7Q-F3M").cursor(4).zurueck().bild(), "K7|F-3M");
  const zuLang = feldMit(GAST_CODE).einfuegen("K7Q-F3MX");
  assert.equal(zuLang.value, "K7Q-F3MX", "bleibt sichtbar");
  assert.equal(codeLesen(zuLang.value), "", "und wird nicht abgeschickt");
});

test("Beide Code-Felder in Brainstorm benutzen es, ohne Längengrenze", () => {
  const feld = (d, id) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8").match(new RegExp(`<input id="${id}".*`))[0];
  const kopplung = feld("src/lib/SeiteVerbindungen.svelte", "vb-code"), gast = feld("gast/Gast.svelte", "g-code");
  assert.match(kopplung, /use:codeFeld=\{EINMAL_CODE\}/);
  assert.match(gast, /use:codeFeld=\{GAST_CODE\}/);
  for (const f of [kopplung, gast]) assert.doesNotMatch(f, /maxlength/, "schneidet Eingefügtes ab");
});

console.log(`\n${n} Tests bestanden.`);
