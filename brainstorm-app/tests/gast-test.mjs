// Gäste ohne Programm (B9): Programm und Gast-Seite zusammen, mit nachgespieltem
// Server (gastserver.mjs) und echter Verschlüsselung. Aufruf: npm test
import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { ausText, zuText } from "../src/lib/blattinhalt.js";
import * as bs from "../src/lib/brainstorm.js";
import * as gg from "../src/lib/gastgeber.js";
import * as gl from "../src/lib/gastlink.js";
import * as gt from "../src/lib/geteilt.js";
import { Live } from "../src/lib/live.js";
import { Moodboard } from "../src/lib/moodboard.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { Tafel } from "../src/lib/tafel.js";
import { GastNetz } from "../gast/netz.js";
import { Gastraum } from "../gast/gastraum.js";
import { GastServer } from "./gastserver.mjs";

const W = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = new Uint8Array(Buffer.from("\x89PNG\r\n\x1a\nGEHEIMBILD", "latin1"));
const BILD = "0123456789abcdef";
const zu = [];
test.afterEach(() => zu.splice(0).forEach((fn) => fn()));

const mitKarte = (inhalt, art, felder) => {
  const t = new (art === "moodboard" ? Moodboard : Tafel)(inhalt);
  art === "moodboard" ? t.anlegen("bild", felder) : t.anlegen("zettel", 0, 0, felder);
  return { inhalt: t.inhalt(), bilder: t.bilder(), vorschau: t.vorschau() };
};
const texte = (doc) => doc.karten().map((k) => k.text).sort();

/** Rechner mit einem geteilten Projekt: Ideen (Tafel), Bilder (Moodboard), Geheim (Tafel), Plan (Zeitplan). */
async function rechner(server = new GastServer(), uhr = { t: Date.now() }) {
  server.jetzt = () => new Date(uhr.t).toISOString();
  const r = { server, uhr, log: [], platte: new Map([[BILD, PNG]]), gesehen: new Set(), bilderStand: new Map(), offen: new OffeneTafeln(async () => {}, () => {}, 1e6) };
  zu.push(() => r.offen.vergessen());
  r.daten = { ...bs.neueOrganisation("Kollektiv", server.jetzt(), "0"), team: { adresse: "team:1", ausweis_pem: "BEGIN CERTIFICATE", konto_kennung: "K" }, brainstorm_schluessel: { id: "e0".repeat(16), wert: "fc".repeat(32), konto: "K" } };
  r.o = {
    lesen: () => r.daten,
    speichern: async (fn) => void (r.daten = structuredClone(fn(r.daten))),
    aufruf: server.rechner("ich", r.platte, r.log),
    einspielen: (id, f) => r.offen.einspielen("o", id, f),
    gesehen: r.gesehen, bilderStand: r.bilderStand, org: "o", jetzt: server.jetzt,
  };
  const neu = bs.projektAnlegen(r.daten, "Sturmprojekt", "tafel", server.jetzt());
  r.daten = neu.daten;
  r.id = neu.id;
  r.p = () => r.daten.projekte.find((p) => p.id === r.id);
  r.blatt = (name) => r.p().blaetter.find((b) => b.name === name);
  r.setzen = (name, felder) => (r.daten = bs.blattAendern(r.daten, r.id, r.blatt(name).id, felder, server.jetzt()));
  r.daten.projekte[0].blaetter[0].name = "Offen";
  for (const [art, name] of [["moodboard", "Bilder"], ["tafel", "Geheim"], ["zeitplan", "Plan"]]) r.daten = bs.blattDazu(r.daten, r.id, art, name, server.jetzt()).daten;
  r.setzen("Offen", mitKarte(undefined, "tafel", { text: "Anfang" }));
  r.setzen("Bilder", mitKarte(undefined, "moodboard", { bild: BILD, b: 10, h: 10, text: "Meer" }));
  r.setzen("Geheim", mitKarte(undefined, "tafel", { text: "GEHEIMTEXT" }));
  await gt.projektTeilen({ ...r.o, projektId: r.id, art: "geraete", geraete: [], jetzt: server.jetzt() });
  r.runde = async () => (await gt.runde(r.o), gg.gastRunde(r.o));
  r.einladen = (name = "Gast", recht = "bearbeiten", blaetter = ["Offen", "Bilder"]) => gg.gastEinladen({ ...r.o, projektId: r.id, name, recht, blaetter: blaetter.map((b) => r.blatt(b).id) });
  await r.runde();
  return r;
}
/** Gast öffnet den Link im Browser und gibt den Code ein. */
async function gast(server, link, { code = link.code, name = link.name } = {}) {
  const l = gl.linkLesen(link.link.split("#")[1]);
  const g = new Gastraum({ netz: new GastNetz(l, await gl.codeWert(l.schluessel, l.id, code), server.holen), name, melden: () => {}, takt: 1e6 });
  zu.push(() => g.schliessen());
  await g.start();
  g.doc = (name) => g.blatt(g.stand.blaetter.find((b) => b.name === name)?.id)?.doc;
  return g;
}

test("Gast sieht nur die angekreuzten Blätter samt Bildern, und beim Server liegt nichts im Klartext", async () => {
  const r = await rechner(), link = await r.einladen("Zoë");
  await r.runde();
  const g = await gast(r.server, link);
  assert.deepEqual(g.stand.blaetter.map((b) => [b.name, b.art]), [["Offen", "tafel"], ["Bilder", "moodboard"]]);
  assert.deepEqual([texte(g.doc("Offen")), texte(g.doc("Bilder"))], [["Anfang"], ["Meer"]]);
  assert.match(await g.bildAdresse(BILD), /^blob:/);
  // Der Gast versucht mit seinem Schlüssel alles zu lesen, was im Gastraum liegt.
  const raum = r.server.projekte.get(r.p().gast.raum), pk = await import("../gast/paket.js");
  const roh = await Promise.all([...raum.staende.values()].map((s) => pk.oeffnen(new Uint8Array(Buffer.from(s.paket, "base64")), r.p().gast.schluessel, r.p().gast.raum, "stand")));
  const alles = roh.map((s) => JSON.stringify(s.kopf) + s.teile.map((t) => Buffer.from(t).toString("utf8")).join()).join();
  assert.ok(alles.includes("Anfang"));
  for (const g of ["GEHEIMTEXT", "Geheim", "Sturmprojekt", "Kollektiv", "Plan", r.blatt("Geheim").id]) assert.ok(!alles.includes(g), g);
  // Das geteilte Projekt selbst lässt sich damit nicht öffnen.
  const projekt = r.server.projekte.get(r.id);
  await assert.rejects(pk.oeffnen(new Uint8Array(Buffer.from([...projekt.staende.values()][0].paket, "base64")), r.p().gast.schluessel, r.id, "stand"));
  // Wächter: Der Server hat weder Inhalte noch Schlüssel, Code oder Namen bekommen.
  const gesehen = r.server.gesehen.join("\n");
  for (const x of ["Anfang", "Meer", "GEHEIM", "Offen", "Zoë", "Kollektiv", link.code, link.code.replace("-", ""), r.p().gast.schluessel.wert, r.p().teilen.schluessel.wert, link.link.split("#")[1].slice(0, 40)]) {
    assert.ok(!gesehen.includes(x) && !gesehen.includes(Buffer.from(x).toString("base64").slice(0, -4) || "\0"), x);
  }
  // Und im Projekt-Paket fürs Team reist von den Gast-Angaben nichts mit.
  for (const [c, a] of r.log) if (c === "teilen_stand_senden" && a.projekt === r.id) assert.ok(!JSON.stringify(a.kopf).includes("gast") && !JSON.stringify(a.teile).includes(link.code));
});

test("Gelöschter Text reist nicht zum Gast", async () => {
  const r = await rechner(), offen = r.offen.hole({ org: "o", projekt: r.id, blatt: r.blatt("Offen").id }, r.blatt("Offen").inhalt).doc;
  const id = offen.anlegen("zettel", 0, 0, { text: "PEINLICH" });
  offen.loeschen([id]);
  assert.ok(Buffer.from(offen.inhalt(), "base64").includes("PEINLICH"), "steht fürs Rückgängig noch im Stand");
  r.setzen("Offen", { inhalt: offen.inhalt() });
  const { teile } = await gg.gastPaket({ ...r.p(), gast: { raum: "r", schluessel: {}, blaetter: [r.blatt("Offen").id] } });
  assert.ok(!teile.some((t) => Buffer.from(t, "base64").includes("PEINLICH")));
  assert.ok(!Buffer.from(offen.seit()).includes("PEINLICH"), "auch nicht live");
});

test("Änderungen laufen in beide Richtungen, auch Bilder; vorher entsteht eine Kopie im Archiv", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const g = await gast(r.server, link);
  await r.runde();
  assert.equal(r.daten.projekte.length, 1, "ohne Änderung keine Kopie");
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "vom Gast" });
  const bild = await g.bildAblegen(new Blob([Buffer.from("\x89PNG\r\n\x1a\nneu", "latin1")]));
  g.doc("Bilder").anlegen("bild", { bild, b: 5, h: 5, text: "Neu" });
  await g.runde();
  const e = await r.runde();
  assert.deepEqual([e.fehler, e.neueBilder], [[], [bild]]);
  assert.ok(r.platte.has(bild));
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang", "vom Gast"]);
  const kopie = r.daten.projekte.find((p) => p.id !== r.id);
  assert.ok(kopie.archiviert && !kopie.teilen && !kopie.gast && /Stand vor den Gästen/.test(kopie.name));
  assert.deepEqual(texte(new Tafel(kopie.blaetter[0].inhalt)), ["Anfang"]);
  r.setzen("Offen", mitKarte(r.blatt("Offen").inhalt, "tafel", { text: "vom Haus" }));
  await r.runde();
  await g.runde();
  assert.deepEqual(texte(g.doc("Offen")), ["Anfang", "vom Gast", "vom Haus"]);
  await r.runde();
  assert.equal(r.daten.projekte.length, 2, "nur eine Kopie");
  // Kommt zur Ruhe: Ohne Änderung sendet niemand mehr.
  const n = r.server.nr;
  for (let i = 0; i < 3; i++) await r.runde(), await g.runde();
  assert.equal(r.server.nr, n);
});

test("Seite neu geladen, während Brainstorm zu ist: Die eigenen Änderungen sind noch da und gehen nicht verloren", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const g = await gast(r.server, link);
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "vorher" });
  await g.runde();
  g.schliessen();
  const h = await gast(r.server, link);
  assert.deepEqual(texte(h.doc("Offen")), ["Anfang", "vorher"]);
  h.doc("Offen").anlegen("zettel", 0, 0, { text: "nachher" });
  await h.runde();
  await r.runde();
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang", "nachher", "vorher"]);
});

test("Derselbe Link in zwei Tabs: Keiner überschreibt den anderen, auch nicht im selben Augenblick", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const a = await gast(r.server, link), b = await gast(r.server, link);
  a.doc("Offen").anlegen("zettel", 0, 0, { text: "Tab A" });
  b.doc("Offen").anlegen("zettel", 0, 0, { text: "Tab B" });
  await Promise.all([a.runde(), b.runde()]);
  await Promise.all([a.runde(), b.runde()]);
  await a.runde();
  await b.runde(); // Wer beim gleichzeitigen Speichern Zweiter war, hat alles erst eine Runde später.
  await r.runde();
  for (const doc of [a.doc("Offen"), b.doc("Offen"), new Tafel(r.blatt("Offen").inhalt)]) assert.deepEqual(texte(doc), ["Anfang", "Tab A", "Tab B"]);
  assert.deepEqual([a.stand.fehler, b.stand.fehler, a.stand.offen, b.stand.offen], ["", "", false, false]);
  // Und danach ist Ruhe.
  const n = r.server.nr;
  for (let i = 0; i < 3; i++) await Promise.all([a.runde(), b.runde()]);
  assert.equal(r.server.nr, n);
});

test("Viele Stände: Die Gast-Seite holt sie in Portionen", async () => {
  const r = await rechner(), link = await r.einladen(), zwei = await r.einladen("Zweiter Gast");
  await r.runde();
  const a = await gast(r.server, link);
  a.doc("Offen").anlegen("zettel", 0, 0, { text: "von A" });
  await a.runde();
  r.server.portion = 1;
  const b = await gast(r.server, zwei);
  assert.deepEqual(texte(b.doc("Offen")), ["Anfang", "von A"]);
});

test("Kein Platz mehr: nichts geht still verloren, und ein Bild hält den Text nicht auf", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const g = await gast(r.server, link);
  r.server.voll = "bilder";
  await g.bildAblegen(new Blob([Buffer.from("\x89PNG\r\n\x1a\nneu", "latin1")]));
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "Text trotz Bild" });
  await g.runde();
  await r.runde();
  assert.ok(texte(new Tafel(r.blatt("Offen").inhalt)).includes("Text trotz Bild"), "der Text ist angekommen");
  assert.match(g.stand.fehler, /^Ein Bild\. .*kein Platz.*alles andere ist gespeichert/);
  assert.equal(g.stand.offen, true, "die Seite warnt vor dem Schließen");
  const n = r.server.nr;
  await g.runde();
  assert.equal(r.server.nr, n, "der Text wird nicht jedes Mal neu geschickt");
  r.server.voll = "alles";
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "Später" });
  await g.runde();
  assert.match(g.stand.fehler, /kein Platz/);
  assert.equal(g.stand.offen, true);
  // Wieder Platz: Alles kommt von selbst an.
  r.server.voll = null;
  await g.runde();
  await r.runde();
  assert.ok(texte(new Tafel(r.blatt("Offen").inhalt)).includes("Später"));
  assert.deepEqual([g.stand.fehler, g.stand.offen], ["", false]);
});

test("Gast kann keine Blätter umbenennen, anlegen oder nicht Freigegebenes ändern", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const g = await gast(r.server, link);
  // Ein böser Gast schickt von Hand, was die Seite nie schicken würde.
  const { ProjektAngaben } = await import("../src/lib/abgleich.js"), { ausText } = await import("../src/lib/blattinhalt.js");
  const a = new ProjektAngaben(), boese = mitKarte(undefined, "tafel", { text: "BÖSE" }).inhalt;
  const bl = [["Offen", boese], ["Geheim", boese], [null, boese]].map(([n, inhalt]) => ({ id: n ? r.blatt(n).id : "neuesblatt", art: "tafel", name: "Übernommen", inhalt }));
  a.ausProjekt({ name: "Übernommen", blaetter: bl });
  const l = gl.linkLesen(link.link.split("#")[1]), netz = new GastNetz(l, await gl.codeWert(l.schluessel, l.id, link.code), r.server.holen);
  await netz.oeffnen();
  const nr = await netz.standSenden({ angaben: 0, blaetter: bl.map((b, i) => ({ id: b.id, teil: i + 1 })), leute: null }, [a.inhalt(), ...bl.map((b) => b.inhalt)].map(ausText));
  await r.runde();
  assert.deepEqual([r.p().name, r.p().blaetter.map((b) => b.name)], ["Sturmprojekt", ["Offen", "Bilder", "Geheim", "Plan"]]);
  assert.deepEqual(texte(new Tafel(r.blatt("Geheim").inhalt)), ["GEHEIMTEXT"]);
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang", "BÖSE"]);
  // Müll statt Yjs: gemeldet, übergangen, das Projekt bleibt heil.
  await netz.standSenden({ angaben: 0, blaetter: [{ id: r.blatt("Offen").id, teil: 1 }], leute: null }, [new Uint8Array([1]), new Uint8Array([255, 255, 255])], nr);
  assert.match((await r.runde()).fehler[0].text, /Unlesbares/);
  assert.deepEqual((await r.runde()).fehler, []);
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang", "BÖSE"]);
  assert.ok(g.doc("Offen"));
});

test("Nur ansehen: Seite ändert nichts, und der Server nimmt nichts an", async () => {
  const r = await rechner(), link = await r.einladen("Gast", "ansehen");
  await r.runde();
  const g = await gast(r.server, link), doc = g.doc("Offen");
  doc.anlegen("zettel", 0, 0, { text: "x" });
  doc.loeschen(doc.karten().map((k) => k.id));
  assert.deepEqual(texte(doc), ["Anfang"]);
  const l = gl.linkLesen(link.link.split("#")[1]), netz = new GastNetz(l, await gl.codeWert(l.schluessel, l.id, link.code), r.server.holen);
  await netz.oeffnen();
  await assert.rejects(netz.standSenden({}, []), /nur ansehen/);
  await assert.rejects(netz.bildSenden("aa", PNG), /nur ansehen/);
});

test("Falscher Code: Fehlversuche werden gezählt, nach zehn ist der Link zu", async () => {
  const r = await rechner(), link = await r.einladen(), zweiter = await r.einladen("Zwei");
  await r.runde();
  const falsch = link.code.startsWith("2") ? "333-333" : "222-222";
  for (let i = 9; i > 0; i--) {
    await assert.rejects(gast(r.server, link, { code: falsch }), (e) => e.status === 401 && e.uebrig === i);
    // Der echte Gast arbeitet nebenher: Das darf den Zähler nicht zurücksetzen.
    if (i === 5) assert.ok(await gast(r.server, link));
  }
  await assert.rejects(gast(r.server, link, { code: falsch }), (e) => e.status === 410);
  await assert.rejects(gast(r.server, link), (e) => e.status === 410, "jetzt hilft auch der richtige nicht mehr");
  assert.ok(await gast(r.server, zweiter), "andere Links sind nicht betroffen");
});

test("Sperren wirkt sofort; nach dem letzten Link ist der Gastraum weg", async () => {
  const r = await rechner(), eins = await r.einladen("Eins"), zwei = await r.einladen("Zwei");
  await r.runde();
  const g = await gast(r.server, eins), h = await gast(r.server, zwei);
  await gg.linkSperren({ ...r.o, projektId: r.id, linkId: eins.id });
  await g.runde();
  assert.match(g.stand.zu, /gilt nicht mehr/);
  assert.deepEqual([g.stand.blaetter, g.doc("Offen")], [[], undefined], "nichts bleibt im Tab");
  await h.runde();
  assert.equal(h.stand.zu, "");
  const raum = r.p().gast.raum;
  await gg.linkSperren({ ...r.o, projektId: r.id, linkId: zwei.id });
  assert.ok(!r.server.projekte.has(raum) && r.server.projekte.has(r.id));
  await r.runde();
  assert.equal(r.p().gast.zustand, "zu");
  // Wieder einladen: neuer Raum mit neuem Schlüssel.
  const alt = r.p().gast.schluessel.wert;
  await r.einladen("Drei");
  assert.notEqual(r.p().gast.schluessel.wert, alt);
  assert.notEqual(r.p().gast.raum, raum);
});

test("Ablauf nach 14 Tagen und „Teilen beenden“ löschen den Gastraum", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  await gast(r.server, link);
  r.uhr.t += 14 * 864e5 + 1000;
  await assert.rejects(gast(r.server, link), (e) => e.status === 410);
  await r.runde();
  assert.equal(r.p().gast.zustand, "zu");
  await r.einladen("Neu");
  await r.runde();
  const raum = r.p().gast.raum;
  await gt.teilenBeenden({ ...r.o, projektId: r.id });
  assert.ok(!r.server.projekte.has(raum) && !r.server.projekte.has(r.id));
  assert.ok(!r.p().gast && !r.p().teilen);
});

test("Blatt abgewählt: verschwindet beim Gast und aus allem, was beim Server liegt", async () => {
  const r = await rechner(), link = await r.einladen(), spaeter = await r.einladen("Später");
  await r.runde();
  const g = await gast(r.server, link);
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "vom Gast" });
  await g.runde();
  await r.runde();
  await gg.blaetterWaehlen({ ...r.o, projektId: r.id, blaetter: [r.blatt("Offen").id] });
  await r.runde();
  await g.runde();
  assert.deepEqual(g.stand.blaetter.map((b) => b.name), ["Offen"]);
  const p = r.server.projekte.get(r.p().gast.raum);
  assert.equal(p.bilder.size, 0);
  assert.equal(p.staende.size, 2, "der Gast legt seinen Stand von selbst wieder hin");
  const h = await gast(r.server, spaeter);
  assert.deepEqual(h.stand.blaetter.map((b) => b.name), ["Offen"]);
  assert.deepEqual(texte(h.doc("Offen")), ["Anfang", "vom Gast"]);
  await assert.rejects(gg.blaetterWaehlen({ ...r.o, projektId: r.id, blaetter: [r.blatt("Plan").id] }), /mindestens ein Blatt/, "Zeitpläne gehen noch nicht");
});

test("Live: Gast und Programm sehen Änderungen und Zeiger sofort", async () => {
  const r = await rechner(), link = await r.einladen("Zoë"), schau = await r.einladen("Schau", "ansehen");
  await r.runde();
  const id = r.blatt("Offen").id, ort = { org: "o", projekt: r.id, blatt: id };
  const hier = r.offen.hole(ort, r.blatt("Offen").inhalt).doc;
  const live = new Live({ aufruf: r.o.aufruf, kanal: (fn) => fn, angaben: () => gg.gastLiveAngaben(r.daten, r.id), projekt: r.p().gast.raum, offen: (b) => (b === id ? hier : undefined), melden: (s) => (r.stand = s), abgleichen() {} });
  zu.push(() => live.schliessen());
  r.offen.eigene = (o, b) => live.geaendert(o.blatt, b);
  live.blattSetzen(id);
  const g = await gast(r.server, link), h = await gast(r.server, schau);
  g.blattSetzen(id);
  h.blattSetzen(id);
  await W(300);
  assert.deepEqual([r.stand.leute.map((p) => p.name), g.stand.leute.map((p) => p.name)], [["Zoë"], ["Jemand"]]);
  assert.deepEqual([r.stand.zuschauer, g.stand.zuschauer, h.stand.zuschauer], [1, 1, 0], "wer nur ansieht, bleibt nicht unbemerkt");
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "live vom Gast" });
  hier.anlegen("zettel", 0, 0, { text: "live vom Haus" });
  g.zeiger({ x: 5, y: 6 });
  await W(400);
  const soll = ["Anfang", "live vom Gast", "live vom Haus"];
  assert.deepEqual([texte(hier), texte(g.doc("Offen")), texte(h.doc("Offen"))], [soll, soll, soll]);
  assert.deepEqual(r.stand.leute[0].zeiger, { x: 5, y: 6 });
  // Sperren trennt die offene Leitung sofort.
  await gg.linkSperren({ ...r.o, projektId: r.id, linkId: link.id });
  await W(50);
  assert.deepEqual(r.stand.leute, []);
});

test("Grenzen: nur mit geteiltem Projekt, mit Namen, höchstens 20 gültige Links; eingelesene Kopien sind ohne Gastraum", async () => {
  const r = await rechner();
  await assert.rejects(r.einladen("  "), /Namen/);
  await assert.rejects(r.einladen("X", "alles"), /Recht/);
  await assert.rejects(r.einladen("X", "ansehen", ["Plan"]), /mindestens ein Blatt/);
  for (let i = 0; i < gg.LINKS_MAX; i++) await r.einladen(`G${i}`);
  await assert.rejects(r.einladen("zu viel"), /Mehr als 20/);
  assert.ok(gt.ohneTeilen(r.daten).projekte.every((p) => !p.gast && !p.teilen));
  assert.equal(gg.GAST_FREIGESCHALTET, true, "seit 0.3.0");
});

test("Live-Änderung eines Gasts: Die Kopie im Archiv entsteht vorher und enthält sie nicht", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  await r.o.speichern((d) => gg.mitKopie(d, r.id)); // ruft App.svelte vor der ersten Live-Änderung
  r.setzen("Offen", mitKarte(r.blatt("Offen").inhalt, "tafel", { text: "live vom Gast" })); // das offene Blatt speichert sich
  const g = await gast(r.server, link);
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "später" });
  await g.runde();
  await r.runde();
  const kopien = r.daten.projekte.filter((p) => p.id !== r.id);
  assert.equal(kopien.length, 1);
  assert.deepEqual(texte(new Tafel(kopien[0].blaetter[0].inhalt)), ["Anfang"]);
  assert.ok(kopien[0].archiviert && !kopien[0].gast && !kopien[0].teilen);
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang", "live vom Gast", "später"]);
  // App.svelte muss das auch wirklich davor schalten.
  const fs = await import("node:fs");
  assert.match(fs.readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8"), /\(\) => live, \(doc\) => vorGast\(org, id, doc\) && /);
});

test("Zu viele Karten von einem Gast: abgewiesen, das Blatt bleibt, wie es war", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const Y = await import("yjs"), { ausText } = await import("../src/lib/blattinhalt.js"), { ProjektAngaben } = await import("../src/lib/abgleich.js");
  const d = new Y.Doc(), k = d.getMap("karten");
  d.transact(() => { for (let i = 0; i <= gg.GAST_KARTEN_MAX; i++) k.set(`k${i}`, new Y.Map([["art", "text"]])); });
  const l = gl.linkLesen(link.link.split("#")[1]), netz = new GastNetz(l, await gl.codeWert(l.schluessel, l.id, link.code), r.server.holen);
  await netz.oeffnen();
  await netz.standSenden({ angaben: 0, blaetter: [{ id: r.blatt("Offen").id, teil: 1 }], leute: null }, [ausText(new ProjektAngaben().inhalt()), Y.encodeStateAsUpdate(d)]);
  assert.match((await r.runde()).fehler[0].text, /Zu viele Karten/);
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang"]);
  assert.equal(r.daten.projekte.length, 1);
});

// Gäste müssen die Angaben zum Datenschutz finden, bevor sie etwas eingeben.
test("Gast-Seite: Datenschutz und Impressum sind verlinkt, die Seite dazu lädt nichts Fremdes", () => {
  const lies = (f) => fs.readFileSync(new URL(`../gast/${f}`, import.meta.url), "utf8");
  assert.equal(lies("Gast.svelte").match(/href="\.\/datenschutz\.html" target="_blank" rel="noopener"/g).length, 2);
  const s = lies("public/datenschutz.html");
  assert.ok(!/<script|style=|<style|(src|href)="(https?:)?\/\//i.test(s));
  assert.match(s, /href="\.\/rechtstext\.css"/);
});

// Keine Version für alle, solange auf der Gast-Seite nur der Hinweis zum Testbetrieb oder ein
// Platzhalter wie [NAME] steht oder die Website nichts über Gäste sagt. Nur die Testfassung darf
// das: Ihr Bau-Skript legt testfassung.conf.json dazu, die in keinem Commit steht.
const TESTFASSUNG = fs.existsSync(new URL("../testfassung.conf.json", import.meta.url));
test("Vor dem Veröffentlichen: Datenschutzangaben sind fertig", { skip: TESTFASSUNG && "Testfassung" }, () => {
  const lies = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const gast = lies("server/gast/datenschutz.html"), website = lies("website/datenschutz.html");
  assert.equal(lies("brainstorm-app/gast/public/datenschutz.html"), gast, "Gast-Seite: Vorlage und Server-Fassung sind verschieden");
  for (const [wo, s] of Object.entries({ "Gast-Seite": gast, Website: website })) {
    assert.doesNotMatch(s, /\[[A-ZÄÖÜ][A-ZÄÖÜ ]*\]/, `${wo}: Es steht noch ein Platzhalter da`);
    // Die Website schreibt ihre Lücken auch gemischt, etwa [Name] oder [Anschrift], immer mit class="ph".
    assert.doesNotMatch(s.replace(/<!--[\s\S]*?-->/g, ""), /class="ph"|\[(Name|Anschrift|Straße|PLZ|Vor- und)/i, `${wo}: Es steht noch ein Platzhalter da`);
  }
  assert.doesNotMatch(gast, /Testbetrieb/i, "Gast-Seite: Es steht noch der Hinweis zum Testbetrieb da");
  assert.match(gast, /<h1>Datenschutz und Impressum für Gäste<\/h1>/);
  assert.match(website, /Zusammenarbeits-Link für Gäste/, "Website: Der Abschnitt über Gäste fehlt");
});

// ---- Etwas aus einer neueren Fassung (30.12.2026) ----
const fremd = (inhalt, fn) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, ausText(inhalt));
  fn(doc);
  return zuText(Y.encodeStateAsUpdate(doc));
};

test("Unbekanntes geht nicht zu Gästen: weder fremde Blätter noch Blätter mit fremden Karten oder Feldern", async () => {
  const r = await rechner(), link = await r.einladen();
  await r.runde();
  const g = await gast(r.server, link), namen = () => g.stand.blaetter.map((b) => b.name), vorher = r.blatt("Offen").inhalt;
  r.daten = { ...r.daten, projekte: r.daten.projekte.map((p) => ({ ...p, unbekannt: [{ id: "story", art: "storyboard", name: "STORY", nach: null, inhalt: vorher, bilder: [] }] })) };
  for (const fn of [
    (d) => d.getMap("karten").values().next().value.set("abwesend", "Zoe krank"),
    (d) => d.getMap("karten").set("h", new Y.Map([["art", "aufgabe"]])),
    (d) => d.getMap("leute").set("x", "Zoe"),
  ]) {
    r.setzen("Offen", { inhalt: fremd(vorher, fn) });
    await r.runde();
    await g.runde();
    assert.deepEqual(namen(), ["Bilder"]);
    const paket = await gg.gastPaket(r.p());
    for (const x of ["Zoe", "STORY", "story", "abwesend"]) assert.ok(!Buffer.from(paket.kopf + paket.teile.map((t) => Buffer.from(t, "base64").toString("latin1")).join()).includes(x), x);
    r.setzen("Offen", { inhalt: vorher });
    await r.runde();
    await g.runde();
    assert.deepEqual(namen(), ["Offen", "Bilder"], "ohne Fremdes wieder da");
  }
});

test("Zurückgehaltenes Blatt: Was der Gast noch geschrieben hat, kommt trotzdem an; alle Blätter zurückgehalten geht auch", async () => {
  const r = await rechner(), link = await r.einladen("Gast", "bearbeiten", ["Offen"]);
  await r.runde();
  const g = await gast(r.server, link);
  g.doc("Offen").anlegen("zettel", 0, 0, { text: "vom Gast" });
  await g.runde();
  r.setzen("Offen", { inhalt: fremd(r.blatt("Offen").inhalt, (d) => d.getMap("karten").values().next().value.set("neues", "x")) });
  assert.deepEqual((await r.runde()).fehler, []);
  assert.deepEqual(texte(new Tafel(r.blatt("Offen").inhalt)), ["Anfang", "vom Gast"]);
  await g.runde();
  assert.deepEqual(g.stand.blaetter, []);
});

test("Alles, was diese Fassung selbst anlegt, darf zu Gästen", () => {
  const t = new Tafel(), ids = ["zettel", "text", "form", "rahmen", "bild"].map((art, i) => t.anlegen(art, i * 300, 0, { text: "x", bild: BILD, quelle: "q", rechte: "r" }));
  t.anlegen("strich", 0, 0, { punkte: [0, 0, 5, 5, 9, 1] });
  const p = t.verbinden(ids[0], ids[1], 0.5, 2.5);
  t.text(ids[0], "geändert");
  assert.ok(p && !t.fremdes() && !new Tafel(t.inhalt()).fremdes());
  const m = new Moodboard();
  m.anlegen("bild", { bild: BILD, b: 1, h: 1, quelle: "q", rechte: "r" });
  m.anlegen("farben", { farben: ["#aabbcc"] });
  m.anlegen("notiz", { text: "n" });
  assert.ok(m.karten().length === 3 && !m.fremdes());
});
