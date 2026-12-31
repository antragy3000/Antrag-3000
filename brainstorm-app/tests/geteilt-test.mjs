// Geteilte Projekte abgleichen (src/lib/geteilt.js) mit mehreren Rechnern und
// nachgebautem Server (team-attrappe.mjs). Wer dabei ist: geraete-test.mjs. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as bs from "../src/lib/brainstorm.js";
import { VERZEICHNIS } from "../src/lib/geraete.js";
import * as gt from "../src/lib/geteilt.js";
import { LiveHerkunft } from "../src/lib/live.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { Tafel } from "../src/lib/tafel.js";
import { DISPO, Rechner, ruhe, Server, T, team } from "./team-attrappe.mjs";

const geteilte = (s) => [...s.projekte.keys()].filter((id) => id !== VERZEICHNIS);

test("ohne ausdrückliches Teilen geht nichts ins Netz", async () => {
  const s = new Server();
  const a = new Rechner(s, "A", { brainstorm_schluessel: undefined });
  a.neu("Privat");
  await a.runde();
  assert.deepEqual(a.log, []);
  // Mit dem Schlüssel aus Dispo trägt sich der Computer in die Geräteliste ein, mehr nicht.
  a.daten.brainstorm_schluessel = DISPO;
  await a.runde();
  assert.deepEqual([...new Set(a.log.map(([c]) => c))].sort(), ["geraet_melden", "geraet_neu", "teilen_liste", "teilen_team_festhalten", "teilen_team_lesen"]);
  assert.deepEqual(geteilte(s), []);
  // Auch neben einem geteilten Projekt bleibt das private überall außen vor.
  const privat = a.neu("Geheim");
  const id = a.neu("Offen");
  a.schreiben(privat, "Geheimtext");
  await a.teilen(id);
  await a.runde();
  await a.runde();
  const alles = JSON.stringify(a.log);
  assert.ok(alles.includes(id) && !alles.includes(privat) && !alles.includes("Geheim"));
  assert.deepEqual(geteilte(s), [id]);
});

test("mit dem ganzen Team teilen: die anderen bekommen es, alle sehen dasselbe", async () => {
  const { id, a, andere: [b] } = await team("A", "B");
  assert.equal(b.p(id).name, "Sturm");
  assert.deepEqual(b.texte(id), ["Anfang"]);
  assert.equal(b.gesendet(), 0, "wer nur übernimmt, muss nichts senden");
  a.schreiben(id, "von A");
  b.schreiben(id, "von B");
  await ruhe([a, b]);
  assert.deepEqual(a.texte(id), ["Anfang", "von A", "von B"]);
  assert.deepEqual(b.texte(id), a.texte(id));
  assert.ok(a.eingespielt.includes(id), "offene Blätter bekommen das Neue");
});

test("drei Rechner kommen schnell zur Ruhe und senden dann nichts mehr", async () => {
  const { id, a, andere } = await team("A", "B", "C");
  const alle = [a, ...andere];
  alle.forEach((r) => r.schreiben(id, r.name));
  assert.ok((await ruhe(alle)) <= 5);
  for (const r of alle) assert.deepEqual(r.texte(id), ["A", "Anfang", "B", "C"]);
  const vorher = alle.map((r) => r.gesendet());
  for (const r of alle) await r.runde();
  assert.deepEqual(alle.map((r) => r.gesendet()), vorher);
});

test("offline: das Teilen bleibt vorgemerkt und klappt später von selbst", async () => {
  const s = new Server();
  const a = new Rechner(s, "A");
  const id = a.neu("Sturm");
  await a.teilen(a.neu("Erstes")); // damit der Team-Schlüssel schon da ist
  const alt = a.o.aufruf;
  a.o.aufruf = async (cmd, x) => { if (cmd === "teilen_projekt_setzen") throw "nicht erreichbar"; return alt(cmd, x); };
  await assert.rejects(a.teilen(id), (e) => /nicht erreichbar/.test(String(e)));
  assert.equal(a.p(id).teilen.zustand, "beginnt");
  a.o.aufruf = alt;
  await a.runde();
  assert.equal(a.p(id).teilen.zustand, "laeuft");
  assert.equal(s.projekte.get(id).staende.size, 1);
  s.offline = true;
  a.schreiben(id, "unterwegs");
  await assert.rejects(a.runde(), (e) => /nicht erreichbar/.test(String(e)));
  s.offline = false;
  await a.runde();
  assert.equal(s.projekte.get(id).staende.size, 1);
  assert.equal(a.p(id).teilen.zustand, "laeuft");
});

test("Teilen beenden: weg vom Server, alle behalten eine Kopie, die nichts mehr sendet", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  await gt.teilenBeenden({ ...a.o, projektId: id });
  assert.deepEqual(geteilte(server), []);
  assert.equal("teilen" in a.p(id), false);
  await b.runde();
  assert.equal(b.p(id).teilen.zustand, "beendet");
  b.schreiben(id, "nur für mich");
  await b.runde();
  await a.runde();
  assert.equal(b.gesendet(), 0);
  assert.deepEqual(geteilte(server), []);
  // Teilt A es neu, geht Bs private Kopie trotzdem nicht von selbst mit.
  await a.teilen(id);
  await a.runde();
  await b.runde();
  assert.equal(b.gesendet(), 0);
  // Offline lässt sich das Teilen nicht beenden, und es sieht auch nicht so aus.
  server.offline = true;
  await assert.rejects(gt.teilenBeenden({ ...a.o, projektId: id }), (e) => /nicht erreichbar/.test(String(e)));
  assert.ok(gt.laeuft(a.p(id)));
});

test("ein kaputter Stand hält die anderen nicht auf und wird nicht ständig neu geholt", async () => {
  const { server, id, a, andere: [b, c] } = await team("A", "B", "C");
  b.schreiben(id, "kaputt");
  c.schreiben(id, "gut");
  await b.runde();
  await c.runde();
  server.projekte.get(id).staende.get("B").kaputt = true;
  const r = await a.runde();
  assert.deepEqual(r.fehler.map((f) => f.projekt), [id]);
  assert.ok(a.texte(id).includes("gut"));
  const n = a.log.filter(([x]) => x === "teilen_staende_holen").length;
  assert.deepEqual((await a.runde()).fehler, []);
  assert.equal(a.log.filter(([x]) => x === "teilen_staende_holen").length, n);
  // Neues von C kommt trotzdem weiter an, der alte Fehler wird nicht wieder gemeldet.
  c.schreiben(id, "später");
  await c.runde();
  assert.deepEqual((await a.runde()).fehler, []);
  assert.ok(a.texte(id).includes("später"));
});

test("Server schickt die Stände in Portionen: trotzdem ist alles gleich da", async () => {
  const { server, id, a, andere: [b, c, d] } = await team("A", "B", "C", "D");
  server.portion = 1;
  b.schreiben(id, "von B");
  c.schreiben(id, "von C");
  await b.runde();
  await c.runde();
  // Ein kaputter in der ersten Portion hält die nächste nicht auf.
  server.projekte.get(id).staende.get("B").kaputt = true;
  await a.runde();
  assert.ok(a.texte(id).includes("von C"));
  server.projekte.get(id).staende.get("B").kaputt = false;
  await d.runde();
  assert.deepEqual(d.texte(id), ["Anfang", "von B", "von C"]);
  // Zum ersten Mal holen: vollständig, nicht erst in der nächsten Runde.
  const e = new Rechner(server, "E", {});
  await e.runde();
  assert.deepEqual(e.texte(id), ["Anfang", "von B", "von C"]);
  const n = e.log.length;
  await e.runde();
  assert.equal(e.log.slice(n).filter(([x]) => x === "teilen_staende_holen").length, 0, "fragt nicht unnötig nach");
});

test("hier Entferntes und eigene Kopien kommen nicht von selbst zurück", async () => {
  const { id, a, andere: [b] } = await team("A", "B");
  await b.o.speichern((d) => bs.projektLoeschen(gt.nichtWieder(d, id), id));
  await b.runde();
  assert.equal(b.p(id), undefined);
  assert.ok(a.p(id));
});

test("offenes Blatt: Neues erscheint sofort, Getipptes bleibt, nichts wird überschrieben", async () => {
  const { id, a, andere: [b] } = await team("A", "B");
  const offen = new OffeneTafeln((ort, s) => b.o.speichern((d) => bs.blattAendern(d, id, ort.blatt, s, T)), () => {}, 1e6);
  b.offen = offen;
  const blatt = b.p(id).blaetter[0];
  const e = offen.hole({ org: "o", projekt: id, blatt: blatt.id }, blatt.inhalt);
  const texte = () => e.doc.karten().filter((k) => k.art === "zettel").map((k) => k.text).sort();
  e.doc.anlegen("zettel", 0, 0, { text: "getippt" }); // noch nicht gespeichert
  a.schreiben(id, "von A");
  await a.runde();
  await b.runde();
  assert.deepEqual(texte(), ["Anfang", "getippt", "von A"]);
  // Strg+Z nimmt nur das Eigene zurück.
  e.doc.zurueck();
  assert.deepEqual(texte(), ["Anfang", "von A"]);
  e.doc.vor();
  await offen.alleSichern();
  assert.deepEqual(b.texte(id), ["Anfang", "getippt", "von A"]);
  await ruhe([a, b]);
  assert.deepEqual(a.texte(id), b.texte(id));
  // Blatt geht auf, WÄHREND das Neue gespeichert wird: Der alte Inhalt darf nicht gewinnen.
  offen.vergessen();
  a.schreiben(id, "knapp");
  await a.runde();
  const speichern = b.o.speichern;
  let spaet;
  b.o.speichern = async (fn) => {
    const alt = b.p(id).blaetter[0].inhalt;
    await speichern(fn);
    spaet ??= offen.hole({ org: "o", projekt: id, blatt: blatt.id }, alt);
  };
  await b.runde();
  spaet.doc.anlegen("zettel", 0, 0, { text: "danach" });
  await offen.alleSichern();
  assert.ok(["knapp", "danach"].every((t) => b.texte(id).includes(t)));
  offen.vergessen();
});

test("eine alte Kopie verdrängt das laufende Projekt der anderen nicht", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  await gt.teilenBeenden({ ...a.o, projektId: id });
  await b.runde();
  await a.teilen(id, []);
  await a.runde();
  const vorher = server.projekte.get(id).schluessel_id;
  await assert.rejects(b.teilen(id), /schon jemand anderes/);
  assert.equal(server.projekte.get(id).schluessel_id, vorher);
});

test("hier Gelöschtes lässt sich wieder holen", async () => {
  const { id, andere: [b] } = await team("A", "B");
  await b.o.speichern((d) => bs.projektLoeschen(gt.nichtWieder(d, id), id));
  const r = await b.runde();
  assert.deepEqual([r.neu, r.fehlen], [[], [id]]);
  await gt.wiederHolen(r.fehlen, b.o.speichern);
  assert.deepEqual((await b.runde()).neu, [id]);
  assert.deepEqual(b.texte(id), ["Anfang"]);
});

// ---- Nur Eigenes senden ----
const summe = (alle, was) => alle.reduce((n, r) => n + was(r), 0);
const viele = (n) => team(...Array.from({ length: n }, (_, i) => `R${i}`));

test("20 Rechner, ein Zettel: einmal gesendet, jeder holt ihn einmal, dann ist Ruhe", async () => {
  const { id, a, andere } = await viele(20), alle = [a, ...andere];
  await ruhe(alle);
  const vorher = [summe(alle, (r) => r.gesendet()), summe(alle, (r) => r.geholt)];
  a.schreiben(id, "neu");
  await ruhe(alle);
  await ruhe(alle);
  assert.deepEqual([summe(alle, (r) => r.gesendet()) - vorher[0], summe(alle, (r) => r.geholt) - vorher[1]], [1, 19]);
  for (const r of alle) assert.deepEqual(r.texte(id), ["Anfang", "neu"]);
});

test("20 Rechner schreiben gleichzeitig: nichts geht verloren, und es kommt schnell zur Ruhe", async () => {
  const { server, id, a, andere } = await viele(20), alle = [a, ...andere];
  alle.forEach((r) => r.schreiben(id, r.name));
  const vorher = summe(alle, (r) => r.gesendet());
  await ruhe(alle);
  const soll = ["Anfang", ...alle.map((r) => r.name)].sort();
  for (const r of alle) assert.deepEqual(r.texte(id), soll);
  assert.ok(summe(alle, (r) => r.gesendet()) - vorher <= 60, `${summe(alle, (r) => r.gesendet()) - vorher} Sendungen`);
  // Wer neu dazukommt, findet alles.
  const neu = new Rechner(server, "neu");
  await neu.runde();
  assert.deepEqual(neu.texte(id), soll);
});

test("Der Absender geht gleich nach dem Ändern offline: seine Änderung geht beim nächsten Mal hinaus", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  a.schreiben(id, "kurz vor Schluss");
  server.offline = true;
  await assert.rejects(a.runde(), (e) => /nicht erreichbar/.test(String(e)));
  server.offline = false;
  // Programm neu gestartet: Alles nur im Arbeitsspeicher Gemerkte ist weg.
  a.gesehen.clear();
  a.dort.clear();
  a.o.bilderStand.clear();
  await a.runde();
  await b.runde();
  assert.deepEqual(b.texte(id), ["Anfang", "kurz vor Schluss"]);
});

test("Verschwindet der Stand, auf den sich andere verlassen, liefern sie den Inhalt nach", async () => {
  const { server, id, a, andere: [b, c] } = await team("A", "B", "C");
  b.schreiben(id, "von B");
  await ruhe([a, b, c]);
  const nur = b.gesendet();
  assert.equal(nur, 1);
  // B ist gesperrt, seine Stände sind gelöscht.
  server.projekte.get(id).staende.delete("B");
  server.projekte.get(id).staende.delete("A");
  await ruhe([a, c]);
  const neu = new Rechner(server, "neu");
  await neu.runde();
  assert.deepEqual(neu.texte(id), ["Anfang", "von B"]);
  assert.deepEqual([a.gesendet() + c.gesendet() - 1, c.t(id).stand !== ""], [1, true], "einer reicht");
});

test("Rechner ohne eigenen Stand beim Server: Eigenes geht trotzdem hinaus", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  assert.equal(server.projekte.get(id).staende.has("B"), false);
  assert.ok(b.t(id).deckung > 0);
  b.schreiben(id, "von B");
  await b.runde();
  assert.equal(b.t(id).deckung, 0);
  await a.runde();
  assert.deepEqual(a.texte(id), ["Anfang", "von B"]);
});

test("Nur live Bekommenes: erst warten, ob es der Absender sendet, dann selbst senden", async () => {
  const { id, a, andere: [b, c] } = await team("A", "B", "C");
  let uhr = 0;
  for (const r of [b, c]) r.o.herkunft = new LiveHerkunft(() => uhr);
  // A schreibt; B und C bekommen es über die Leitung und speichern es, bevor A sendet.
  const live = (von, an) => {
    const blatt = an.p(id).blaetter[0], t = new Tafel(blatt.inhalt);
    t.dazu(Buffer.from(von.p(id).blaetter[0].inhalt, "base64"));
    an.daten = bs.blattAendern(an.daten, id, blatt.id, { inhalt: t.inhalt(), bilder: t.bilder(), vorschau: t.vorschau() }, T);
    an.o.herkunft.fremd(id);
  };
  a.schreiben(id, "live");
  live(a, b);
  live(a, c);
  await b.runde();
  assert.equal(b.gesendet(), 0, "wartet");
  await a.runde();
  await b.runde();
  await c.runde();
  assert.deepEqual([b.gesendet(), c.gesendet()], [0, 0], "steht schon in As Stand");
  // Diesmal ist A weg, bevor es senden konnte.
  a.schreiben(id, "verschollen");
  live(a, b);
  live(a, c);
  await b.runde();
  uhr += LiveHerkunft.WARTEN;
  await b.runde();
  await c.runde();
  assert.deepEqual([b.gesendet(), c.gesendet()], [1, 0], "einer springt ein");
  // Eigenes wartet nie, auch nicht zusammen mit Fremdem. Dazu zählt, was von Gästen kommt.
  a.schreiben(id, "noch eins");
  live(a, b);
  b.schreiben(id, "eigenes");
  b.o.herkunft.eigen(id);
  await b.runde();
  assert.equal(b.gesendet(), 2);
  const h = new LiveHerkunft(() => uhr);
  h.fremd("p");
  for (let i = 0; i < 20; i++) (uhr += LiveHerkunft.WARTEN / 2), h.lebt("p");
  assert.equal(h.warten("p"), false, "nie endlos");
});

// ---- Bilder (B7e) ----
const BILD = (n) => n.toString(16).padStart(16, "0");
function bildDazu(server, r, id, n, inhalt = `Bild ${n}`) {
  const b = r.p(id).blaetter[0], t = new Tafel(b.inhalt);
  t.anlegen("bild", 0, 0, { bild: BILD(n) });
  server.platte(r.name).set(BILD(n), inhalt);
  r.daten = bs.blattAendern(r.daten, id, b.id, { inhalt: t.inhalt(), bilder: t.bilder(), vorschau: t.vorschau() }, T);
}
const rufe = (r, cmd) => r.log.filter(([c]) => c === cmd).length;

test("Bilder: kommen bei den anderen an, jedes nur einmal, dann ist Ruhe", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  bildDazu(server, a, id, 1);
  await a.runde();
  const r = await b.runde();
  assert.deepEqual(r.bilder, { neu: [BILD(1)], offen: {} }, "in derselben Runde wie das Blatt");
  assert.equal(server.platte("B").get(BILD(1)), "Bild 1");
  assert.match(b.daten.bildschluessel, /^[0-9a-f]{64}$/, "eigener Schlüssel für die Dateien hier");
  assert.notEqual(b.daten.bildschluessel, a.daten.bildschluessel);
  await ruhe([a, b]);
  const vorher = [a, b].map((x) => rufe(x, "teilen_bilder_liste"));
  await a.runde();
  await b.runde();
  assert.deepEqual([a, b].map((x) => rufe(x, "teilen_bilder_liste")), vorher, "keine Nachfrage, wenn alles da ist");
  assert.equal(rufe(a, "teilen_bild_senden") + rufe(b, "teilen_bild_senden"), 1);
  // Der Schlüssel der Bilddateien geht nie in einen Stand.
  assert.ok(!JSON.stringify(a.log.filter(([c]) => c === "teilen_stand_senden")).includes(a.daten.bildschluessel));
});

test("Bilder: nur aus geteilten Projekten", async () => {
  const { server, id, a } = await team("A", "B");
  const privat = a.neu("Privat");
  bildDazu(server, a, privat, 7);
  bildDazu(server, a, id, 1);
  await a.runde();
  await a.runde();
  assert.ok(!JSON.stringify(a.log).includes(BILD(7)));
  assert.deepEqual([...server.projekte.get(id).bilder.keys()], [BILD(1)]);
});

test("Bilder: viele auf einmal gehen in kleinen Mengen, ein kaputtes hält nichts auf", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  for (let n = 1; n <= 4; n++) bildDazu(server, a, id, n, "kaputt");
  for (let n = 5; n <= 12; n++) bildDazu(server, a, id, n);
  const fehler = [];
  for (let i = 1; i <= 3; i++) {
    fehler.push(...(await a.runde()).fehler);
    assert.equal(rufe(a, "teilen_bild_senden"), i * gt.BILDER_HOCH);
  }
  // 12 Versuche für 12 Bilder: Kein kaputtes kam ein zweites Mal vor einem guten dran.
  assert.equal(server.projekte.get(id).bilder.size, 8);
  assert.ok(fehler.length && fehler.every((f) => f.projekt === id && /beschädigt/.test(f.text)));
  await b.runde();
  assert.equal(b.p(id).blaetter[0].bilder.length, 12, "das Blatt kommt trotzdem an");
  assert.deepEqual([...server.platte("B").keys()].sort(), Array.from({ length: 8 }, (_, i) => BILD(i + 5)));
  assert.equal((await b.runde()).bilder.offen[id], 4);
});

test("Bilder: nach dem Neu-Verschließen gehen sie mit dem neuen Schlüssel noch einmal hoch", async () => {
  const server = new Server(), a = new Rechner(server, "A"), id = a.neu("Sturm");
  await a.runde();
  await new Rechner(server, "B").runde();
  await a.runde();
  const [b] = Object.keys(a.daten.geraete_bekannt);
  await a.teilen(id, [{ daten: { geraet: { id: b } } }]);
  bildDazu(server, a, id, 1);
  await a.runde();
  const alt = a.p(id).teilen.schluessel.wert;
  assert.equal(server.projekte.get(id).bilder.get(BILD(1)).wert, alt);
  await a.aendern(id, []);
  await a.runde();
  assert.equal(server.projekte.get(id).bilder.get(BILD(1)).wert, a.p(id).teilen.schluessel.wert);
  assert.notEqual(a.p(id).teilen.schluessel.wert, alt);
});

test("Bilder: untergeschobene Kennungen werden nie angefragt", async () => {
  const { id, a } = await team("A", "B");
  a.daten = bs.blattAendern(a.daten, id, a.p(id).blaetter[0].id, { ...a.p(id).blaetter[0], bilder: ["../../tresor", "ABC"] }, T);
  await a.runde();
  assert.equal(rufe(a, "bilder_da") + rufe(a, "teilen_bild_senden") + rufe(a, "teilen_bild_holen"), 0);
});

test("Schalter: Teilen ist an, und nichts führt an ihm vorbei", () => {
  assert.equal(gt.TEILEN_FREIGESCHALTET, true, "seit 0.3.0");
  const app = fs.readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
  assert.match(app, /const TEILEN = dk\.DISPO_FREIGESCHALTET && gt\.TEILEN_FREIGESCHALTET;/);
  assert.match(app, /if \(!TEILEN \|\| phase !== "offen"\) return;/);
  assert.match(app, /teilen=\{TEILEN \? \(\) =>/);
  assert.match(app, /teilen=\{TEILEN \? \{ stand/);
});

test("Sicherung: die eingelesene Kopie ist nicht geteilt und hat keine Schlüssel", async () => {
  const { a } = await team("A");
  const wert = [DISPO.wert, a.daten.geraet.privat, a.daten.geraet.id, a.daten.projekte[0].teilen.schluessel.wert];
  const d = gt.ohneTeilen(a.daten);
  for (const w of wert) assert.ok(!JSON.stringify(d).includes(w));
  assert.equal(d.projekte.length, 1);
  assert.match(fs.readFileSync(new URL("../src/lib/tresor.js", import.meta.url), "utf8"), /ohneTeilen\(ohneTeam\(ohneKopplung\(/);
});

// ---- Meldung „wird nicht mehr geteilt“ (30.12.2026) ----
test("Ende: B bekommt einmal eine Meldung ohne Namen, auch wenn es offline war; der Hinweis bleibt", async () => {
  const { server, id, a, andere: [b, c] } = await team("A", "B", "C");
  assert.equal(gt.endeVon(b.p(id)), null);
  await gt.teilenBeenden({ ...a.o, projektId: id });
  assert.deepEqual([gt.endeText(a.p(id)), gt.teilenText(a.p(id))], ["", "nur auf diesem Computer"], "wer selbst beendet, braucht keine Meldung");
  // B ist zu dem Zeitpunkt offline und erfährt es erst später.
  server.offline = true;
  await assert.rejects(b.runde(), (e) => /nicht erreichbar/.test(String(e)));
  assert.deepEqual([gt.laeuft(b.p(id)), gt.endeVon(b.p(id))], [true, null], "ohne Netz weiß B noch nichts");
  server.offline = false;
  await b.runde();
  assert.equal(gt.endeText(b.p(id)), "„Sturm“ wird nicht mehr mit diesem Computer geteilt. Deine Kopie bleibt hier, Neues kommt nicht mehr an.");
  assert.deepEqual(gt.endeVon(b.p(id)), { am: T, offen: false, team: false, gelesen: false });
  await b.o.speichern(gt.endeGelesen(id));
  await b.runde();
  assert.deepEqual([gt.endeVon(b.p(id)).gelesen, gt.teilenText(b.p(id)), b.texte(id)], [true, "nicht mehr geteilt, eigene Kopie", ["Anfang"]]);
  // Was B noch nicht senden konnte, wird erwähnt und ist noch da.
  c.schreiben(id, "zu spät");
  await c.runde();
  assert.match(gt.endeText(c.p(id)), /Vielleicht sind deine letzten Änderungen nicht mehr bei den anderen angekommen/);
  assert.deepEqual([c.texte(id), c.gesendet()], [["Anfang", "zu spät"], 0]);
});

test("Ende: kein Netz, gesperrt, Schlüssel fehlt oder kaputt ist kein Ende", async () => {
  const { server, id, andere: [b] } = await team("A", "B");
  const echt = b.o.aufruf, liste = (f) => (b.o.aufruf = async (cmd, x) => (cmd === "teilen_liste" ? f(await echt(cmd, x)) : echt(cmd, x)));
  for (const [was, f] of [
    ["gesperrt", () => { throw "Der Team-Server erkennt den Ausweis nicht an (gesperrt?)."; }],
    ["Unsinn statt Liste", () => "<html>Wartung</html>"],
    ["ohne Projekte", () => "{}"],
  ]) {
    liste(f);
    await assert.rejects(b.runde(), undefined, was);
    assert.deepEqual([gt.laeuft(b.p(id)), gt.endeVon(b.p(id))], [true, null], was);
  }
  b.o.aufruf = echt;
  const { brainstorm_schluessel: s, ...ohne } = b.daten;
  b.daten = ohne;
  await assert.rejects(b.runde());
  assert.equal(gt.endeVon(b.p(id)), null, "ohne Schlüssel");
  b.daten = { ...b.daten, brainstorm_schluessel: s };
  // Unlesbares Paket: Fehler am Projekt, aber kein Ende.
  const e = server.projekte.get(id), gut = e.schluessel_paket;
  e.schluessel_paket = gut.replace(s.wert, "00".repeat(32)) + " ".repeat(30);
  const r = await b.runde();
  assert.ok(r.fehler.some((x) => x.projekt === id));
  assert.deepEqual([gt.laeuft(b.p(id)), gt.endeVon(b.p(id))], [true, null]);
  e.schluessel_paket = gut;
});

test("Ende: in einem anderen Team steht der wahre Grund da", async () => {
  const { id, andere: [b] } = await team("A", "B");
  const neu = { id: "ab".repeat(16), wert: "cd".repeat(32), konto: "K2" };
  b.daten = { ...b.daten, team: { ...b.daten.team, konto_kennung: "K2" }, brainstorm_schluessel: neu };
  const echt = b.o.aufruf;
  b.o.aufruf = async (cmd, x) => (cmd === "teilen_team_lesen" ? JSON.stringify({ team_schluessel_id: neu.id }) : cmd === "teilen_liste" ? '{"projekte":[]}' : cmd === "geraet_melden" ? null : cmd === "geraete_holen" ? [] : echt(cmd, x));
  await b.runde();
  assert.match(gt.endeText(b.p(id)), /^Brainstorm ist jetzt mit einem anderen Team verbunden\. „Sturm“ wird darum hier nicht mehr geteilt\./);
});

test("Ende: wieder geteilt – erst auf Klick, Bs eigene Änderungen bleiben in der Kopie", async () => {
  const { id, a, andere: [b] } = await team("A", "B");
  await gt.teilenBeenden({ ...a.o, projektId: id });
  await b.runde();
  b.schreiben(id, "privat");
  await a.teilen(id);
  await a.runde();
  const r = await b.runde();
  assert.deepEqual([r.fehlen, b.texte(id), b.gesendet()], [[id], ["Anfang", "privat"], 0], "nichts passiert von selbst");
  await gt.wiederHolen([id], b.o.speichern);
  await b.runde();
  assert.deepEqual([gt.laeuft(b.p(id)), gt.endeVon(b.p(id)), b.texte(id)], [true, null, ["Anfang"]]);
  const kopie = b.daten.projekte.find((p) => p.id !== id);
  assert.deepEqual([b.texte(kopie.id), kopie.teilen, gt.endeVon(kopie)], [["Anfang", "privat"], undefined, null]);
  // Selbst neu geteilt: Der Hinweis ist ebenfalls weg.
  await gt.teilenBeenden({ ...a.o, projektId: id });
  await b.runde();
  assert.ok(gt.endeVon(b.p(id)));
  await b.teilen(id);
  assert.equal(gt.endeVon(b.p(id)), null);
});

test("Neuer Schlüssel: Blätter aus einer neueren Fassung reisen mit, samt Bildern", async () => {
  const server = new Server(), a = new Rechner(server, "A"), id = a.neu("Sturm");
  await a.runde();
  await new Rechner(server, "B").runde();
  await a.runde();
  const [b] = Object.keys(a.daten.geraete_bekannt), inhalt = new Tafel().inhalt();
  a.daten = { ...a.daten, projekte: a.daten.projekte.map((p) => (p.id === id ? { ...p, unbekannt: [{ id: "story", art: "storyboard", name: "S", nach: p.blaetter[0].id, inhalt, bilder: [BILD(1)] }] } : p)) };
  await a.teilen(id, [{ daten: { geraet: { id: b } } }]);
  await a.runde();
  await a.aendern(id, []);
  await a.runde();
  await a.runde();
  assert.deepEqual(a.p(id).unbekannt.map((u) => u.id), ["story"]);
  const kopf = JSON.parse(a.log.filter(([c, x]) => c === "teilen_stand_senden" && x.projekt === id).at(-1)[1].kopf);
  assert.ok(kopf.blaetter.some((x) => x.id === "story"));
  assert.ok(gt.ohneTeilen(a.daten).projekte.find((p) => p.id === id).unbekannt, "auch in der Sicherung");
  assert.ok(a.log.some(([c, x]) => c === "bilder_da" && x.ids.includes(BILD(1))), "nach dem Bild wird gefragt");
});
