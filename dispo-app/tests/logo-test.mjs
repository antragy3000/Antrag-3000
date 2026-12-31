// Tests: Logo als Briefkopf auf allen PDF-Blättern.
// Start: node tests/logo-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as lg from "../src/lib/logo.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { stufe2Paket, stufe3Paket } from "../src/lib/stufen.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("logo.js");

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const org = () => neueOrganisation("Freie Bühne", "2026-12-26T10:00:00Z", "0.5.0");

test("Setzen, ersetzen, entfernen – ohne die alte Planung zu verändern", () => {
  const d = org();
  assert.equal(lg.logoVon(d), null);
  const mit = lg.logoSetzen(d, PNG);
  assert.equal(lg.logoVon(mit), PNG);
  assert.ok(!("logo" in d));
  assert.deepEqual(lg.logoSetzen(mit, null), d);
  assert.equal(lg.logoVon(normalisieren(JSON.parse(JSON.stringify(mit)))), PNG); // überlebt Speichern und Öffnen
});

test("Nur PNG und JPG als eingebettetes Bild; alles andere zählt als kein Logo", () => {
  assert.equal(lg.logoVon({ logo: "data:image/jpeg;base64,/9j/4AAQ" }), "data:image/jpeg;base64,/9j/4AAQ");
  for (const logo of [undefined, null, 5, {}, "", "https://example.org/logo.png", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,", 'data:image/png;base64,AA"><b>', `${PNG.slice(0, -1)}${"A".repeat(3_000_000)}`]) {
    assert.equal(lg.logoVon({ logo }), null);
    if (logo !== null) assert.throws(() => lg.logoSetzen(org(), logo), /nicht als Logo/);
  }
});

test("Verkleinern: Seitenverhältnis bleibt, nie vergrößern", () => {
  assert.deepEqual(lg.zielGroesse(4000, 1000), { breite: 700, hoehe: 175 });
  assert.deepEqual(lg.zielGroesse(300, 200), { breite: 300, hoehe: 200 });
  assert.deepEqual(lg.zielGroesse(9000, 2), { breite: 700, hoehe: 1 });
});

test("Datei prüfen: Art und Größe", () => {
  assert.equal(lg.dateiPruefen({ type: "image/png", size: 1000 }), "");
  assert.match(lg.dateiPruefen({ type: "image/svg+xml", size: 1000 }), /PNG- oder JPG/);
  assert.match(lg.dateiPruefen({ type: "image/jpeg", size: 21 * 1024 * 1024 }), /20 MB/);
});

test("WÄCHTER: Das Logo steht in keinem Paket für den Team-Server (Stufe 1)", () => {
  const mit = lg.logoSetzen(org(), PNG);
  for (const paket of [stufe2Paket(mit), stufe3Paket(mit, "2026-12-26")]) assert.ok(!/logo|iVBOR/.test(JSON.stringify(paket)));
});

test("WÄCHTER: Jeder Aufruf eines PDF-Befehls gibt die Planung und damit das Logo mit", () => {
  const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src");
  const dateien = fs.readdirSync(SRC, { recursive: true }).filter((f) => /\.(js|svelte)$/.test(f));
  let aufrufe = 0;
  for (const f of dateien) {
    const text = fs.readFileSync(path.join(SRC, f), "utf8");
    for (const [, erstes] of text.matchAll(/\b(?:pdfSpeichern|pdfAnzeigen|internAnzeigen|mailEntwurfOeffnen|ersatzwegOeffnen)\(\s*(\w+)/g)) {
      aufrufe++;
      assert.equal(erstes, "daten", f);
    }
    // An den Befehlen vorbei zeichnet niemand ein PDF.
    if (!/(tresor|versandBefehle)\.js$/.test(f)) assert.ok(!/"(pdf_speichern|pdf_mit_logo_speichern|pdf_anzeigen|mail_entwurf_oeffnen|ersatzweg_oeffnen)"/.test(text), f);
  }
  assert.ok(aufrufe >= 14, `nur ${aufrufe} Aufrufe gefunden`);
});

test("WÄCHTER: ausgabe.rs bleibt ohne Logo-Code – Brainstorm 3000 bindet die Datei mit ein", () => {
  const hier = path.dirname(fileURLToPath(import.meta.url));
  const benutzt = [...fs.readFileSync(path.join(hier, "../src-tauri/src/ausgabe.rs"), "utf8").matchAll(/crate::(\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(benutzt)], ["pdf"]);
});

console.log(`\n${n} Tests bestanden.`);
