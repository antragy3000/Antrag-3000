// Prüft den Datenkern (src/lib/brainstorm.js). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as bs from "../src/lib/brainstorm.js";
import { Tafel } from "../src/lib/tafel.js";

const T1 = "2026-12-19T10:00:00.000Z";
const T2 = "2026-12-19T11:00:00.000Z";
const leer = () => bs.neueOrganisation("  Kollektiv   Nord ", T1, "0.1.0");
const mit = (...namen) => namen.reduce((d, n) => bs.projektAnlegen(d, n, "buehne", T1).daten, leer());

test("neue Organisation: Name bereinigt, übersteht Speichern und Laden", () => {
  const d = leer();
  assert.equal(d.name, "Kollektiv Nord");
  assert.deepEqual(d.projekte, []);
  const voll = mit("Sturm");
  assert.deepEqual(bs.normalisieren(JSON.parse(JSON.stringify(voll))), voll);
});

test("normalisieren weist Fremdes und Neueres ab, statt es zu überschreiben", () => {
  assert.throws(() => bs.normalisieren(null), /gehört nicht/);
  assert.throws(() => bs.normalisieren({ format: "dispo-organisation", version: 1 }), /gehört nicht/);
  assert.throws(() => bs.normalisieren({ ...leer(), version: bs.FORMAT_VERSION + 1 }), /neueren Version/);
  assert.deepEqual(bs.normalisieren({ ...leer(), projekte: undefined }).projekte, []);
});

test("normalisieren behält unbekannte Felder", () => {
  assert.equal(bs.normalisieren({ ...leer(), spaeter: 7 }).spaeter, 7);
});

test("Projekt anlegen: Blätter je Vorlage, alte Daten unverändert", () => {
  const alt = leer();
  const { daten, id } = bs.projektAnlegen(alt, " Der  Sturm ", "buehne", T1);
  assert.equal(alt.projekte.length, 0);
  const p = daten.projekte[0];
  assert.equal(p.id, id);
  assert.equal(p.name, "Der Sturm");
  assert.deepEqual(p.blaetter.map((b) => b.art), ["tafel", "moodboard", "zeitplan"]);
  assert.equal(new Set([p.id, ...p.blaetter.map((b) => b.id)]).size, 4);
  assert.deepEqual(bs.projektAnlegen(alt, "X", "tafel", T1).daten.projekte[0].blaetter.map((b) => b.name), ["Ideen"]);
  assert.throws(() => bs.projektAnlegen(alt, "X", "gibtsnicht", T1), /Vorlage/);
});

test("Vorlage „Nur eine Tafel“ bringt drei Rahmen mit, die große Vorlage ist leer", () => {
  const blatt = (v) => bs.projektAnlegen(leer(), "X", v, T1).daten.projekte[0].blaetter[0];
  assert.deepEqual(new Tafel(blatt("tafel").inhalt).karten().map((k) => [k.art, k.text, k.x]), [["rahmen", "Ideen", 0], ["rahmen", "Fragen", 580], ["rahmen", "Nächste Schritte", 1160]]);
  assert.equal(blatt("tafel").vorschau.k.length, 3);
  assert.equal(blatt("buehne").inhalt, undefined);
});

test("Blätter: dazu, umbenennen, Inhalt, löschen", () => {
  const d = mit("Sturm"), p = d.projekte[0], erstes = p.blaetter[0].id;
  const r = bs.blattDazu(d, p.id, "tafel", " Szene  2 ", T2);
  assert.deepEqual(r.daten.projekte[0].blaetter.map((b) => b.name), ["Ideen", "Moodboard", "Zeitplan", "Szene 2"]);
  assert.equal(r.daten.projekte[0].geaendert_am, T2);
  assert.equal(bs.blattDazu(d, p.id, "moodboard", "Kostüme", T2).daten.projekte[0].blaetter.at(-1).art, "moodboard");
  const namen = (...n) => ({ blaetter: n.map((name, i) => ({ id: String(i), name })) });
  assert.equal(bs.blattNameVorschlag(namen("Ideen"), "moodboard"), "Moodboard");
  assert.equal(bs.blattNameVorschlag(namen("moodboard", "Moodboard 3"), "moodboard"), "Moodboard 2");
  assert.equal(bs.blattNameVorschlag(namen("Tafel", ...Array.from({ length: 49 }, (_, i) => `Tafel ${i + 2}`)), "tafel"), "Tafel 51");
  assert.throws(() => bs.blattDazu(d, p.id, "quatsch", "Neu", T2), /Art von Blatt/);
  assert.throws(() => bs.blattDazu(d, p.id, "tafel", "ideen", T2), /schon ein Blatt „Ideen“/);
  const u = bs.blattAendern(r.daten, p.id, r.id, { name: "Szene 3" }, T2);
  assert.equal(u.projekte[0].blaetter[3].name, "Szene 3");
  assert.throws(() => bs.blattAendern(r.daten, p.id, r.id, { name: "Ideen" }, T2), /schon/);
  assert.throws(() => bs.blattAendern(d, p.id, "weg", { inhalt: "x" }, T2), /gibt es nicht mehr/);
  assert.deepEqual(bs.blattAendern(d, p.id, erstes, { inhalt: "x" }, T2).projekte[0].blaetter[0], { ...p.blaetter[0], inhalt: "x" });
  let k = d;
  for (const b of p.blaetter.slice(1)) k = bs.blattLoeschen(k, p.id, b.id, T2);
  assert.throws(() => bs.blattLoeschen(k, p.id, erstes, T2), /mindestens ein Blatt/);
});

test("Bilder: alle Kennungen aus allen Projekten, auch aus dem Archiv", () => {
  let d = mit("Eins", "Zwei");
  const b = (p, i) => d.projekte[p].blaetter[i].id;
  d = bs.blattAendern(d, d.projekte[0].id, b(0, 0), { bilder: ["a", "b"] }, T2);
  d = bs.blattAendern(d, d.projekte[1].id, b(1, 1), { bilder: ["b", "c"] }, T2);
  d = bs.projektArchivieren(d, d.projekte[1].id, true);
  assert.deepEqual([...bs.bilderIn(d)].sort(), ["a", "b", "c"]);
});

test("Bild-Schlüssel: zufällig, 64 Hexzeichen, wird nie ersetzt", () => {
  const a = bs.mitBildSchluessel(leer()), b = bs.mitBildSchluessel(leer());
  assert.match(a.bildschluessel, /^[0-9a-f]{64}$/);
  assert.notEqual(a.bildschluessel, b.bildschluessel);
  assert.equal(bs.mitBildSchluessel(a), a);
  assert.equal(bs.normalisieren(a).bildschluessel, a.bildschluessel);
});

test("Projektnamen: leer, zu lang, doppelt (auch im Archiv)", () => {
  let d = mit("Sturm");
  assert.match(bs.projektNamePruefen(d, "   ").fehler, /Arbeitstitel/);
  assert.match(bs.projektNamePruefen(d, "x".repeat(81)).fehler, /zu lang/);
  assert.equal(bs.projektNamePruefen(d, "x".repeat(80)).fehler, "");
  assert.match(bs.projektNamePruefen(d, "STURM").fehler, /schon ein Projekt „Sturm“\.$/);
  assert.equal(bs.projektNamePruefen(d, "STURM", d.projekte[0].id).fehler, "");
  d = bs.projektArchivieren(d, d.projekte[0].id, true);
  assert.match(bs.projektNamePruefen(d, "Sturm").fehler, /im Archiv/);
});

test("umbenennen, archivieren, löschen", () => {
  const d = mit("A", "B");
  const [a, b] = d.projekte;
  const u = bs.projektUmbenennen(d, a.id, "C", T2);
  assert.equal(u.projekte[0].name, "C");
  assert.equal(u.projekte[0].geaendert_am, T2);
  assert.equal(d.projekte[0].name, "A");
  assert.throws(() => bs.projektUmbenennen(d, a.id, "b", T2), /schon/);
  const r = bs.projektArchivieren(d, a.id, true);
  assert.deepEqual(bs.projektListe(r).map((p) => p.name), ["B"]);
  assert.deepEqual(bs.projektListe(r, true).map((p) => p.name), ["A"]);
  assert.equal(r.projekte[0].geaendert_am, T1);
  assert.deepEqual(bs.projektLoeschen(d, b.id).projekte.map((p) => p.name), ["A"]);
  for (const f of [() => bs.projektLoeschen(d, "weg"), () => bs.projektArchivieren(d, "weg", true), () => bs.projektUmbenennen(d, "weg", "Z", T2)]) assert.throws(f, /gibt es nicht mehr/);
});

test("Übersicht: zuletzt Geändertes zuerst, sonst nach Namen", () => {
  const d = mit("B", "A", "C");
  const n = bs.projektUmbenennen(d, d.projekte[2].id, "Z", T2);
  assert.deepEqual(bs.projektListe(n).map((p) => p.name), ["Z", "A", "B"]);
});

test("Zeitpunkt in Worten", () => {
  const jetzt = new Date(2026, 11, 19, 15, 0);
  const w = (...a) => bs.wannText(new Date(...a).toISOString(), jetzt);
  assert.equal(w(2026, 11, 19, 11, 20), "heute, 11:20");
  assert.equal(w(2026, 11, 18, 18, 5), "gestern, 18:05");
  assert.equal(w(2026, 11, 3), "3. Dezember");
  assert.equal(w(2025, 11, 3), "3. Dezember 2025");
  assert.equal(bs.wannText("quatsch", jetzt), "unbekannt");
});
