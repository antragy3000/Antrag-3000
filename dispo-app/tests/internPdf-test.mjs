// Tests: interne Übersichten auf „Pläne & Versand“ (H4).
// Start: node tests/internPdf-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as ip from "../src/lib/internPdf.js";
import * as bp from "../src/lib/berichtPdf.js";
import * as hp from "../src/lib/honorarPdf.js";
import * as r from "../src/lib/berichte.js";
import * as v from "../src/lib/versand.js";
import * as t from "../src/lib/termine.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("internPdf.js");

const HEUTE = "2027-01-31";
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "", abteilungen: [], kontakt: { email: "lea@example.org", telefon: "" }, sperrtermine: [], archiviert: false }];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [], gruppen: [], archiviert: false }, { id: "q", titel: "Nachtfahrt", besetzung: [], gruppen: [], archiviert: false }];
  d.termine = [{ ...t.neuerTermin("v1", "2027-01-14", "p"), art: "vorstellung", status: "fest", von: "19:30", bis: "21:00" }];
  d.honorare = [{ id: "h1", person_id: "lea", produktion_id: "p", posten: [{ id: "a", einheit: "pauschal", satz_cent: 150000, menge: null }], vertrag: { status: "keiner", am: "" }, von: "", bis: "", notiz: "", geaendert_am: "" }];
  return d;
}

test("Zuschauer-Blatt: dasselbe wie vorher auf der Seite Berichte; falscher Zeitraum -> null", () => {
  const d = beispiel();
  const b = ip.zuschauerBlatt(d, { von: "2027-01-01", bis: "2027-03-31" }, HEUTE);
  assert.deepEqual(b.dok, bp.uebersichtDok(bp.uebersichtModell(d, { von: "2027-01-01", bis: "2027-03-31", heute: HEUTE, stand: HEUTE })));
  assert.equal(b.name, "Zuschauer-Übersicht 2027-01-01 bis 2027-03-31");
  for (const [von, bis] of [["2027-02-01", "2027-01-01"], ["", "2027-01-01"], ["2027-01-01", undefined]]) assert.equal(ip.zuschauerBlatt(d, { von, bis }, HEUTE), null);
});

test("Honorar-Blatt: alle oder eine Produktion; gelöschte Produktion -> alle", () => {
  const d = beispiel();
  const alle = ip.honorarBlatt(d, null, HEUTE);
  assert.deepEqual(alle.dok, hp.geldDok(hp.geldModell(d, { produktionId: null, stand: HEUTE })));
  assert.equal(alle.modell.summen.honorare, 150000);
  assert.equal(ip.honorarBlatt(d, "q", HEUTE).modell.summen.honorare, 0);
  assert.ok(ip.honorarBlatt(d, "q", HEUTE).name.includes("Nachtfahrt"));
  assert.deepEqual(ip.honorarBlatt(d, "weg", HEUTE), alle);
});

test("Vorschlag Zeitraum: laufender, sonst zuletzt begonnener, sonst 90 Tage – Archivierte nie", () => {
  const Z = (id, von, bis, archiviert = false) => ({ id, name: id, von, bis, archiviert });
  const mit = (...zeitraeume) => r.zeitraumVorschlag({ zeitraeume }, HEUTE);
  assert.deepEqual(mit(Z("b", "2027-01-01", "2027-03-31"), Z("a", "2026-09-01", "2026-12-31")), { wahl: "b", von: "2027-01-01", bis: "2027-03-31" });
  assert.equal(mit(Z("a", "2026-01-01", "2026-06-30"), Z("b", "2026-09-01", "2026-12-31"), Z("c", "2027-04-01", "2027-06-30")).wahl, "b");
  assert.deepEqual(mit(Z("a", "2027-01-01", "2027-03-31", true)), { wahl: "frei", von: "2026-11-02", bis: HEUTE });
  assert.equal(r.zeitraumVorschlag({}, HEUTE).wahl, "frei");
});

// ---- Wächter: kein Weg von Honoraren und Zuschauerzahlen zur Mail ----
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src");
const lies = (datei) => fs.readFileSync(datei, "utf8");
const ohneKommentare = (s) => s.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const alleDateien = fs.readdirSync(SRC, { recursive: true }).map((f) => path.join(SRC, f)).filter((f) => /\.(js|svelte)$/.test(f));
/** Alle Dateien, die `start` direkt oder über andere einbindet (nur aus src/). */
function eingebunden(start) {
  const gesehen = new Set();
  (function lauf(datei) {
    if (gesehen.has(datei)) return;
    gesehen.add(datei);
    for (const [, ziel] of ohneKommentare(lies(datei)).matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)) {
      const voll = path.resolve(path.dirname(datei), ziel);
      if (voll.startsWith(SRC) && /\.(js|svelte)$/.test(voll)) lauf(voll);
    }
  })(path.join(SRC, start));
  return [...gesehen].map((f) => path.relative(SRC, f).replaceAll("\\", "/"));
}
const MAIL = /mailEntwurfOeffnen|ersatzwegOeffnen|mail_entwurf|ersatzweg_oeffnen|VersandFenster|mailto|clipboard/;

test("WÄCHTER: Die Fenster der internen Übersichten kennen keinen Weg zur Mail – auch nicht über andere Dateien", () => {
  assert.ok(eingebunden("lib/MappeFenster.svelte").includes("lib/VersandFenster.svelte"), "Gegenprobe: Der Wächter sieht eingebundene Dateien");
  for (const f of ["lib/ZuschauerFenster.svelte", "lib/HonorarUebersichtFenster.svelte", "lib/internPdf.js"]) {
    const kette = eingebunden(f);
    assert.ok(kette.length > 3, f);
    for (const verboten of ["lib/VersandFenster.svelte", "lib/versand.js", "lib/versandListe.js"]) assert.ok(!kette.includes(verboten), `${f} -> ${verboten}`);
    assert.ok(!MAIL.test(ohneKommentare(lies(path.join(SRC, f)))), f);
  }
});

test("WÄCHTER: Wer Honorar- oder Zuschauer-Blatt baut, ruft nirgends die Mail-Befehle auf", () => {
  const nutzer = alleDateien.filter((f) => /honorarPdf\.js"|internPdf\.js"|uebersichtDok/.test(ohneKommentare(lies(f)))).map((f) => path.basename(f)).sort();
  // Neue Datei hier? Dann bewusst prüfen, dass das Blatt nicht in eine Mail geraten kann.
  assert.deepEqual(nutzer, ["HonorarUebersichtFenster.svelte", "SeiteHonorare.svelte", "SeiteVersand.svelte", "ZuschauerFenster.svelte", "berichtPdf.js", "internPdf.js"]);
  for (const f of alleDateien.filter((x) => nutzer.includes(path.basename(x)))) assert.ok(!/mailEntwurfOeffnen|ersatzwegOeffnen|mail_entwurf|ersatzweg_oeffnen|lib\/VersandFenster|"\.\/VersandFenster/.test(ohneKommentare(lies(f))), f);
  // Es gibt auch keine Versand-Art dafür (Vermerk, Empfänger, Betreff).
  assert.deepEqual(v.ARTEN.filter((a) => /honorar|zuschauer|intern/.test(a)), []);
});

test("Anzeigen der internen Übersichten immer mit „intern“ (Kopie wird beim nächsten Start gelöscht)", () => {
  assert.match(lies(path.join(SRC, "lib/versandBefehle.js")), /internAnzeigen = .*"pdf_anzeigen".*intern: true/);
  for (const f of ["ZuschauerFenster", "HonorarUebersichtFenster"]) assert.ok(!/pdfAnzeigen/.test(lies(path.join(SRC, `lib/${f}.svelte`))), f);
  assert.ok(!/pdfAnzeigen\(daten, (b|ip)\b/.test(lies(path.join(SRC, "lib/SeiteVersand.svelte"))));
});

console.log(`\n${n} Tests bestanden.`);
