// Prüft das gleichzeitige Arbeiten (L2) mit nachgebauter Leitung. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as gt from "../src/lib/geteilt.js";
import { Live, LEUTE_FARBEN, ZUG_KARTEN_MAX } from "../src/lib/live.js";
import { fremdeZuege } from "../src/lib/geometrie.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";

const W = (ms) => new Promise((r) => setTimeout(r, ms));
const offene = [];
test.afterEach(() => offene.splice(0).forEach((p) => (p.live.schliessen(), p.tafeln.vergessen())));

/** Was leitung.rs und der Server zusammen täten. */
class Raum {
  letzte = 0;
  da = new Map(); // Leitung -> fn
  log = [];
  kaputt = false;
  aufruf = async (cmd, a) => {
    await W(1);
    if (cmd === "live_verbinden") {
      if (this.kaputt) throw "nicht erreichbar";
      const nr = ++this.letzte, andere = [...this.da.keys()];
      this.an(null, { art: "da", leitung: nr });
      this.da.set(nr, a.kanal);
      a.kanal({ art: "hallo", leitung: nr, andere });
      return nr;
    }
    if (cmd === "live_trennen") return void (this.da.delete(a.nr) && this.an(null, { art: "weg", leitung: a.nr }));
    assert.equal(cmd, "live_senden");
    if (!this.da.has(a.leitung)) throw "abgerissen";
    this.log.push({ von: a.leitung, kopf: a.kopf.startsWith("{") ? JSON.parse(a.kopf) : a.kopf, teile: a.teile });
    this.an(a.leitung, { art: "nachricht", von: a.leitung, kopf: a.kopf, teile: a.teile });
  };
  an(von, e) {
    for (const [nr, fn] of this.da) if (nr !== von) fn(structuredClone(e));
  }
  reissen() {
    const alle = [...this.da.values()];
    this.da.clear();
    alle.forEach((fn) => fn({ art: "zu", grund: "x" }));
  }
}

function person(raum, name, blatt = "b1") {
  const tafeln = new OffeneTafeln(async () => {}, () => {}, 1e6);
  const ort = (b) => ({ org: "o", projekt: "p", blatt: b });
  const p = { tafeln, runden: 0, auf: (b, inhalt) => tafeln.hole(ort(b), inhalt).doc, texte: (b = "b1") => p.auf(b).karten().map((k) => k.text).sort() };
  if (blatt) p.auf(blatt);
  p.live = new Live({ aufruf: raum.aufruf, kanal: (fn) => fn, angaben: () => ({ zugang: {}, schluessel: {}, name }), projekt: "p", offen: (b) => tafeln.offen(ort(b)), melden: (s) => (p.stand = s), abgleichen: () => p.runden++ });
  tafeln.eigene = (o, bytes) => p.live.geaendert(o.blatt, bytes);
  p.live.blattSetzen(blatt);
  offene.push(p);
  return p;
}

test("Änderungen kommen sofort an, in beide Richtungen, auch Rückgängig", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo");
  await W(150);
  assert.deepEqual([a.stand.leute[0].name, b.stand.leute[0].name], ["Jo", "Mira"]);
  assert.ok(LEUTE_FARBEN.includes(a.stand.leute[0].farbe));
  a.auf("b1").anlegen("zettel", 0, 0, { text: "von Mira" });
  b.auf("b1").anlegen("zettel", 0, 0, { text: "von Jo" });
  await W(150);
  assert.deepEqual([a.texte(), b.texte()], [["von Jo", "von Mira"], ["von Jo", "von Mira"]]);
  a.auf("b1").zurueck();
  await W(150);
  assert.deepEqual(b.texte(), ["von Jo"], "nur das Eigene geht zurück, und auch das kommt an");
  // Fremdes wird nicht noch einmal verschickt.
  const n = raum.log.length;
  await W(150);
  assert.equal(raum.log.length, n, "danach ist Ruhe");
});

test("Wer dazukommt, bekommt den Rest vom gemeinsamen Blatt, und umgekehrt", async () => {
  const raum = new Raum(), a = person(raum, "Mira");
  a.auf("b1").anlegen("zettel", 0, 0, { text: "vorher" });
  await W(50);
  assert.equal(raum.log.length, 0, "allein wird nichts gesendet");
  const b = person(raum, "Jo", null);
  b.auf("b1").anlegen("zettel", 0, 0, { text: "offline" });
  await W(100);
  b.live.blattSetzen("b1");
  await W(300);
  assert.deepEqual([a.texte(), b.texte()], [["offline", "vorher"], ["offline", "vorher"]]);
});

test("viele schnelle Änderungen werden zusammengefasst, Zeiger höchstens etwa 16 je Sekunde", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo");
  await W(200);
  raum.log = [];
  for (let i = 0; i < 100; i++) {
    a.auf("b1").anlegen("zettel", i, 0, { text: `z${i}` });
    a.live.zeiger({ x: i, y: 1 });
    if (i % 25 === 0) await W(10);
  }
  await W(300);
  assert.ok(raum.log.length <= 6, `${raum.log.length} Nachrichten`);
  assert.equal(b.texte().length, 100);
  assert.deepEqual(b.stand.leute[0].zeiger, { x: 99, y: 1 }, "der letzte Ort gilt");
  a.live.zeiger(null);
  await W(150);
  assert.equal(b.stand.leute[0].zeiger, null);
});

test("Zeiger nur an Leute auf demselben Blatt; nicht offene Blätter bleiben zu", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo", "b2");
  await W(200);
  raum.log = [];
  a.live.zeiger({ x: 1, y: 1 });
  a.auf("b1").anlegen("zettel", 0, 0, { text: "x" });
  await W(150);
  assert.deepEqual(raum.log.map((l) => l.kopf.was), ["aenderung"]);
  assert.equal(b.tafeln.offen({ org: "o", projekt: "p", blatt: "b1" }), undefined);
});

test("Leitung reißt: neu verbinden und nachholen", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo");
  await W(150);
  raum.reissen();
  assert.deepEqual(a.stand, { verbunden: false, leute: [], zuschauer: 0 });
  a.auf("b1").anlegen("zettel", 0, 0, { text: "ohne Netz" });
  await W(1900);
  assert.equal(a.stand.verbunden && b.stand.verbunden, true);
  assert.deepEqual(b.texte(), ["ohne Netz"]);
  // Nach dem Schließen passiert nichts mehr.
  a.live.schliessen();
  await W(50);
  assert.deepEqual(b.stand.leute, []);
  raum.reissen();
  await W(1400);
  assert.equal(raum.da.size, 1);
});

test("Unsinn von außen wird übergangen", async () => {
  const raum = new Raum(), b = person(raum, "Jo");
  await W(50);
  let nr;
  await raum.aufruf("live_verbinden", { kanal: (e) => e.art === "hallo" && (nr = e.leitung) });
  const sende = (kopf, teile = []) => raum.aufruf("live_senden", { leitung: nr, kopf: typeof kopf === "string" ? kopf : JSON.stringify(kopf), teile });
  await sende("kein json");
  await sende({ was: "hier", name: "x".repeat(500), blatt: "../b1" });
  assert.deepEqual([b.stand.leute[0].name.length, b.stand.leute[0].blatt], [40, null]);
  await sende({ was: "hier", name: "  ", blatt: "b1" });
  assert.equal(b.stand.leute[0].name, "Jemand");
  for (const z of [{ x: "1", y: 2 }, { x: null }, { karte: "<b>" }]) {
    await sende({ was: "zeiger", blatt: "b1", ...z });
    assert.equal(b.stand.leute[0].zeiger, null);
  }
  await sende({ was: "aenderung", blatt: "b1" }, ["AAAA////"]);
  await sende({ was: "aenderung", blatt: "b1" }, []);
  await sende({ was: "frage", blatt: "b1", an: 999 }, ["AA=="]);
  await sende({ was: "loeschen", blatt: "b1" });
  assert.deepEqual(b.texte(), []);
  await sende({ was: "neu" });
  assert.equal(b.runden, 1);
  b.auf("b1").anlegen("zettel", 0, 0, { text: "geht noch" });
  assert.deepEqual(b.texte(), ["geht noch"]);
});

test("Angaben: nur für geteilte Projekte, nur Zugang, Schlüssel und Name", () => {
  const schluessel = { id: "11".repeat(16), wert: "22".repeat(32), extra: "nein" };
  const team = { adresse: "t:1", ausweis_pem: "BEGIN CERTIFICATE", konto_kennung: "K", geraet_name: "Laptop Büro" };
  const daten = { team, projekte: [{ id: "a", teilen: { art: "team", nummer: 1, geraete: [], schluessel, zustand: "laeuft" } }, { id: "b" }, { id: "c", teilen: { art: "team", nummer: 1, geraete: [], schluessel, zustand: "beendet" } }] };
  const a = gt.liveAngaben(daten, "a");
  assert.deepEqual([Object.keys(a.zugang), Object.keys(a.schluessel), a.name], [["adresse", "ausweis_pem"], ["id", "wert"], "Laptop Büro"]);
  assert.equal(gt.liveAngaben({ ...daten, live_name: "Mira" }, "a").name, "Mira");
  for (const id of ["b", "c", "x"]) assert.throws(() => gt.liveAngaben(daten, id), /nicht geteilt/);
});

test("Schalter und Wege: ohne freigeschaltetes Teilen gibt es keine Leitung", () => {
  const src = new URL("../src/", import.meta.url);
  assert.match(fs.readFileSync(new URL("App.svelte", src), "utf8"), /let liveZiel = \$derived\(TEILEN && LIVE_FREIGESCHALTET && phase === "offen"/);
  assert.match(fs.readFileSync(new URL("lib/live.js", src), "utf8"), /export const LIVE_FREIGESCHALTET = true;/, "seit 0.3.0");
  for (const f of fs.readdirSync(src, { recursive: true }).filter((f) => /\.(js|svelte)$/.test(f))) {
    const s = fs.readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8");
    if (!/live\.js$/.test(f)) assert.doesNotMatch(s, /["']live_(verbinden|senden|trennen)["']/, f);
    if (!/App\.svelte$/.test(f)) assert.doesNotMatch(s, /new Live\(/, f);
  }
});

test("Flut von außen: Fragen werden selten beantwortet, „neu“ wird zusammengefasst und geht nicht verloren", async () => {
  const raum = new Raum(), a = person(raum, "Mira");
  a.auf("b1").anlegen("zettel", 0, 0, { text: "x" });
  await W(30);
  const nr = 99, sag = (k, teile = []) => raum.an(nr, { art: "nachricht", von: nr, kopf: JSON.stringify(k), teile });
  raum.an(null, { art: "da", leitung: nr });
  for (let i = 0; i < 200; i++) sag({ was: "frage", an: 1, blatt: "b1" }, [btoa("\0")]);
  for (let i = 0; i < 200; i++) sag({ was: "neu" });
  await W(400);
  assert.equal(raum.log.filter((l) => l.kopf.was === "aenderung").length, 1);
  assert.equal(a.runden, 1);
  await W(1900);
  assert.equal(a.runden, 2, "das Letzte wird nachgeholt");
});

test("Wer nur zusieht, wird gezählt, vorher und nachher; auch wer sich nicht vorstellt, bleibt nicht heimlich", async () => {
  const raum = new Raum(), a = person(raum, "Mira");
  let stand;
  const l = new Live({ aufruf: raum.aufruf, kanal: (fn) => (e) => fn(e.art === "hallo" ? { ...e, zuschauer: [77] , andere: [...e.andere, 77] } : e), angaben: () => ({ name: "Ole" }), projekt: "p", offen: () => undefined, melden: (s) => (stand = s), abgleichen: () => {} });
  try {
    await W(200);
    assert.equal(stand.zuschauer, 1);
    assert.deepEqual(stand.leute.map((p) => p.name), ["Mira"]);
    raum.an(null, { art: "da", leitung: 88, zuschauer: true });
    assert.equal(stand.zuschauer, 2);
    raum.an(null, { art: "da", leitung: 99, zuschauer: false }); // darf bearbeiten, sagt aber keinen Namen
    assert.equal(stand.zuschauer, 2);
    await W(5200);
    assert.equal(stand.zuschauer, 3);
    raum.an(null, { art: "weg", leitung: 88 });
    assert.equal(stand.zuschauer, 2);
  } finally {
    l.schliessen();
  }
  assert.ok(a);
});

// ---- Karten beim Ziehen live zeigen (0.3.0) ----
const karteVon = (p, id) => p.auf("b1").karten().find((k) => k.id === id);
/** Warten, bis etwas eintritt (höchstens 2 s): Direkt nach dem Dazukommen stehen noch Begrüßungen in der Schlange. */
async function bis(wahr) {
  const ab = Date.now();
  while (!wahr() && Date.now() - ab < 2000) await W(10);
  assert.ok(wahr(), "nicht eingetreten");
  if (process.env.MESSEN) console.log("nach", Date.now() - ab, "ms");
}
const gezeigt = (p, eigen = () => false) => fremdeZuege(new Map(p.auf("b1").karten().map((k) => [k.id, k])), p.stand.leute, eigen);

test("Ziehen: die anderen sehen es unterwegs, gespeichert wird erst beim Loslassen, ein Schritt zurück", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo");
  const id = a.auf("b1").anlegen("zettel", 0, 0, { text: "x" }), mit = a.auf("b1").anlegen("zettel", 300, 0, { text: "y" });
  await W(200);
  raum.log = [];
  const ab = Date.now();
  for (let i = 1; i <= 50; i++) {
    a.live.zeiger({ x: i, y: 0, zug: { ids: [id, mit], x: i * 2, y: 10 } });
    await W(4);
  }
  await W(100);
  assert.ok(raum.log.length <= (Date.now() - ab) / 60 + 1, `${raum.log.length} Nachrichten: gedrosselt wie der Zeiger`);
  assert.ok(raum.log.every((l) => l.kopf.was === "zeiger" && !l.teile.length), "unterwegs geht keine Änderung hinaus");
  assert.deepEqual([karteVon(b, id).x, karteVon(a, id).x], [0, 0], "gespeichert ist noch nichts");
  assert.deepEqual([...gezeigt(b)], [[id, { dx: 100, dy: 10 }], [mit, { dx: 100, dy: 10 }]], "die übrigen wandern mit");
  // Loslassen: erst die Änderung, dann der Zeiger ohne Zug. Dazwischen springt nichts.
  a.auf("b1").verschieben([id, mit], 100, 10);
  a.live.zeiger({ x: 50, y: 0 });
  while (karteVon(b, id).x === 0) await W(1);
  assert.deepEqual(gezeigt(b).get(id) ?? { dx: 0, dy: 0 }, { dx: 0, dy: 0 }, "nicht doppelt verschoben");
  await W(150);
  assert.equal(gezeigt(b).size, 0);
  assert.deepEqual([karteVon(b, id).x, karteVon(b, mit).x], [100, 400]);
  a.auf("b1").zurueck();
  await W(150);
  assert.deepEqual([karteVon(b, id).x, karteVon(b, mit).x], [0, 300], "ein einziger Schritt zurück");
});

test("Ziehen: Größe ändern; gelöschte, unbekannte und selbst gezogene Karten; zwei an derselben Karte", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo"), c = person(raum, "Ada");
  const id = a.auf("b1").anlegen("form", 0, 0, {});
  await bis(() => karteVon(b, id) && karteVon(c, id) && [a, b, c].every((p) => p.stand.leute.filter((l) => l.blatt === "b1").length === 2));
  a.live.zeiger({ x: 0, y: 0, zug: { id, b: 333, h: 222 } });
  await bis(() => gezeigt(b).size);
  assert.deepEqual([...gezeigt(b)], [[id, { b: 333, h: 222 }]]);
  assert.equal(gezeigt(b, (x) => x === id).size, 0, "was man selbst zieht, bleibt unter der eigenen Maus");
  c.live.zeiger({ x: 0, y: 0, zug: { ids: [id], x: 70, y: 0 } });
  await bis(() => b.stand.leute.every((p) => p.zeiger?.zug));
  const erster = [...gezeigt(b)];
  for (let i = 0; i < 5; i++) {
    a.live.zeiger({ x: i, y: 0, zug: { id, b: 333, h: 222 } });
    c.live.zeiger({ x: i, y: 0, zug: { ids: [id], x: 70, y: 0 } });
    await W(70);
    assert.deepEqual([...gezeigt(b)], erster, "es gilt immer derselbe, nichts flackert");
  }
  b.auf("b1").loeschen([id]);
  assert.equal(gezeigt(b).size, 0);
});

test("Ziehen: Maus hält still, Verbindung reißt, Blatt gewechselt", async () => {
  const raum = new Raum(), a = person(raum, "Mira"), b = person(raum, "Jo");
  const id = a.auf("b1").anlegen("zettel", 0, 0, {});
  await W(200);
  a.live.zeiger({ x: 0, y: 0, zug: { ids: [id], x: 50, y: 0 } });
  await W(3900);
  assert.equal(gezeigt(b).size, 1, "stillhalten: Die Karte bleibt, wo sie gehalten wird");
  a.live.blattSetzen("b2");
  await W(100);
  assert.equal(gezeigt(b).size, 0);
  const n = raum.log.length;
  await W(1300);
  assert.equal(raum.log.length, n, "danach ist Ruhe");
  // Jemand verstummt mitten im Ziehen, ohne dass der Server es schon merkt.
  const sag = (k) => raum.an(99, { art: "nachricht", von: 99, kopf: JSON.stringify(k), teile: [] });
  raum.an(null, { art: "da", leitung: 99 });
  sag({ was: "hier", name: "Ole", blatt: "b1" });
  sag({ was: "zeiger", blatt: "b1", x: 1, y: 1, zug: { ids: [id], x: 9, y: 9 } });
  assert.equal(gezeigt(b).size, 1);
  await W(3700);
  assert.equal(gezeigt(b).size, 0, "zurück am gespeicherten Platz");
  assert.deepEqual(b.stand.leute.find((p) => p.name === "Ole").zeiger, { x: 1, y: 1 }, "der Zeiger bleibt");
  assert.equal(karteVon(b, id).x, 0);
});

test("Ziehen: Unsinn von außen und Leute, die nur ansehen dürfen, bewegen nichts", async () => {
  const raum = new Raum(), b = person(raum, "Jo");
  const id = b.auf("b1").anlegen("zettel", 0, 0, {});
  await W(50);
  const sag = (von, k) => raum.an(von, { art: "nachricht", von, kopf: JSON.stringify(k), teile: [] });
  raum.an(null, { art: "da", leitung: 98, zuschauer: true });
  raum.an(null, { art: "da", leitung: 99 });
  for (const von of [98, 99]) sag(von, { was: "hier", name: `P${von}`, blatt: "b1" });
  const gut = { ids: [id], x: 5, y: 5 };
  sag(98, { was: "zeiger", blatt: "b1", x: 1, y: 1, zug: gut });
  assert.equal(gezeigt(b).size, 0, "nur ansehen: nichts bewegt sich");
  const schlecht = [null, 7, "x", [], {}, { ids: [] }, { ids: id, x: 1, y: 1 }, { ids: [id, "<b>"], x: 1, y: 1 }, { ids: ["__proto__"], x: 1, y: 1 }, { ids: [id], x: 1 }, { ids: [id], x: "5", y: 5 }, { ids: [id], x: 1e300, y: 5 },
    { ids: Array(ZUG_KARTEN_MAX + 1).fill(id), x: 1, y: 1 }, { id, b: 0, h: 5 }, { id, b: -5, h: 5 }, { id, b: 1e9, h: 5 }, { id, b: "9;position:fixed", h: 5 }, { id: "../x", b: 5, h: 5 }];
  for (const zug of schlecht) {
    sag(99, { was: "zeiger", blatt: "b1", x: 1, y: 1, zug: gut });
    assert.equal(gezeigt(b).size, 1);
    sag(99, { was: "zeiger", blatt: "b1", x: 1, y: 1, zug });
    assert.equal(gezeigt(b).size, 0, JSON.stringify(zug)?.slice(0, 80));
  }
  sag(99, { was: "zeiger", blatt: "b2", x: 1, y: 1, zug: gut });
  assert.equal(gezeigt(b).size, 0, "anderes Blatt");
  sag(99, { was: "zeiger", blatt: "b1", x: 1, y: 1, zug: { ids: ["gibtsnicht"], x: 1, y: 1 } });
  assert.equal(gezeigt(b).size, 0);
  for (const zug of [{ an: "<b>", seite: "davor" }, { an: id, seite: "x;color:red" }, { an: id }]) {
    sag(99, { was: "zeiger", blatt: "b1", karte: id, zug });
    assert.deepEqual(b.stand.leute.find((p) => p.name === "P99").zeiger, { karte: id });
  }
  sag(99, { was: "zeiger", blatt: "b1", karte: id, zug: { an: id, seite: "davor", mehr: 1 } });
  assert.deepEqual(b.stand.leute.find((p) => p.name === "P99").zeiger, { karte: id, zug: { an: id, seite: "davor" } });
  assert.deepEqual([karteVon(b, id).x, karteVon(b, id).y], [0, 0], "gespeichert wurde nie etwas");
});

test("Ziehen: Zeiger und Züge von Gästen gelten nur auf freigegebenen Blättern", () => {
  const app = fs.readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
  assert.match(app, /name: `\$\{p\.name\} \(Gast\)`, zeiger: istFrei\(p\.blatt\) \? p\.zeiger : null/);
});
