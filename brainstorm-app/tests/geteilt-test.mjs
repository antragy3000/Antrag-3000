// Geteilte Projekte abgleichen (src/lib/geteilt.js): mehrere Rechner und ein
// nachgebauter Server, ohne Netz. Der nachgebaute verhält sich wie
// server/api/src/brainstorm.rs. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as bs from "../src/lib/brainstorm.js";
import * as gt from "../src/lib/geteilt.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { Tafel } from "../src/lib/tafel.js";

const T = "2026-12-26T10:00:00.000Z";
const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");

class Server {
  team = null;
  projekte = new Map(); // id -> {schluessel_id, schluessel_paket, staende: Map(rechner -> {nr, schluessel, kopf, teile})}
  nr = 0;
  offline = false;
  portion = Infinity; // so viele Stände höchstens je Antwort
  platten = new Map(); // rechner -> Map(bild -> Inhalt), die Bilddateien der Computer
  platte(rechner) {
    if (!this.platten.has(rechner)) this.platten.set(rechner, new Map());
    return this.platten.get(rechner);
  }
  /** Was ablage.rs samt Server täte. „Verschlossen“ heißt hier: mit dem Schlüssel gemerkt. */
  aufruf(rechner, log) {
    const p = (id) => this.projekte.get(id) ?? (() => { throw "nicht_geteilt"; })();
    const passt = (e, s) => { if (e.schluessel_id !== s.id) throw "anderer_schluessel"; };
    return async (cmd, a = {}) => {
      log.push([cmd, a]);
      if (cmd === "teilen_schluessel_neu") return { id: hex(16), wert: hex(32) };
      if (cmd === "teilen_schluessel_oeffnen") {
        const { mit, projekt, schluessel } = JSON.parse(a.paket);
        if (mit !== a.teamSchluessel.wert || projekt !== a.projekt) throw "Dieses Paket ist mit einem anderen Schlüssel verschlossen.";
        return schluessel;
      }
      if (cmd === "bilder_da") return a.ids.filter((id) => this.platte(rechner).has(id));
      if (this.offline) throw "Der Team-Server ist nicht erreichbar";
      assert.deepEqual(Object.keys(a.zugang).sort(), ["adresse", "ausweis_pem"]);
      switch (cmd) {
        case "teilen_team_lesen": return JSON.stringify({ team_schluessel_id: this.team });
        case "teilen_team_festhalten":
          if ((this.team ??= a.schluesselId) !== a.schluesselId) throw "anderer_schluessel";
          return null;
        case "teilen_liste":
          return JSON.stringify({ projekte: [...this.projekte].map(([projekt, e]) => ({ projekt, schluessel_id: e.schluessel_id, schluessel_paket: e.schluessel_paket, staende: [...e.staende].map(([r, s]) => ({ nr: s.nr, eigen: r === rechner })) })) });
        case "teilen_projekt_setzen": {
          const alt = this.projekte.get(a.projekt);
          const staende = alt?.schluessel_id === a.schluessel.id ? alt.staende : new Map();
          this.projekte.set(a.projekt, { schluessel_id: a.schluessel.id, schluessel_paket: a.teamSchluessel && JSON.stringify({ mit: a.teamSchluessel.wert, projekt: a.projekt, schluessel: a.schluessel }), staende, bilder: alt?.schluessel_id === a.schluessel.id ? alt.bilder : new Map() });
          return null;
        }
        case "teilen_beenden": return this.projekte.delete(a.projekt), null;
        case "teilen_bilder_liste": return [...p(a.projekt).bilder.keys()];
        case "teilen_bild_senden": {
          const e = p(a.projekt);
          passt(e, a.schluessel);
          assert.match(a.bildschluessel, /^[0-9a-f]{64}$/);
          const inhalt = this.platte(rechner).get(a.bild);
          if (inhalt === "kaputt") throw "Ein Bild ist beschädigt und wurde nicht gesendet.";
          if (!e.bilder.has(a.bild)) e.bilder.set(a.bild, { wert: a.schluessel.wert, inhalt });
          return null;
        }
        case "teilen_bild_holen": {
          const b = p(a.projekt).bilder.get(a.bild);
          if (!b) throw "nicht_geteilt";
          if (b.wert !== a.schluessel.wert) throw "Dieses Paket ist mit einem anderen Schlüssel verschlossen.";
          this.platte(rechner).set(a.bild, b.inhalt);
          return null;
        }
        case "teilen_stand_senden": {
          const e = p(a.projekt);
          passt(e, a.schluessel);
          e.staende.set(rechner, { nr: ++this.nr, wert: a.schluessel.wert, kopf: a.kopf, teile: a.teile });
          return null;
        }
        case "teilen_staende_holen":
          return [...p(a.projekt).staende].filter(([r, s]) => r !== rechner && s.nr > a.seit).sort((x, y) => x[1].nr - y[1].nr)
            .map(([, s]) => (s.wert === a.schluessel.wert && !s.kaputt ? { nr: s.nr, kopf: s.kopf, teile: s.teile, fehler: "" } : { nr: s.nr, kopf: "", teile: [], fehler: "beschädigt" })).slice(0, this.portion);
      }
      throw new Error(`unbekannter Befehl ${cmd}`);
    };
  }
}

class Rechner {
  log = [];
  gesehen = new Set();
  eingespielt = [];
  constructor(server, name, daten = {}) {
    this.name = name;
    this.daten = { ...bs.neueOrganisation(name, T, "0.1.0"), team: { adresse: "team:1", ausweis_pem: "BEGIN CERTIFICATE", konto_kennung: "K" }, ...daten };
    this.o = {
      lesen: () => this.daten,
      speichern: async (fn) => void (this.daten = structuredClone(fn(this.daten))),
      aufruf: server.aufruf(name, this.log),
      einspielen: (id, fremde) => (this.eingespielt.push(id), this.offen?.einspielen("o", id, fremde)),
      gesehen: this.gesehen,
      org: "o",
      bilderStand: new Map(),
      jetzt: () => T,
    };
  }
  neu(name) {
    const r = bs.projektAnlegen(this.daten, name, "tafel", T);
    this.daten = r.daten;
    return r.id;
  }
  p = (id) => this.daten.projekte.find((p) => p.id === id);
  teilen = (id, art = "team") => gt.projektTeilen({ ...this.o, projektId: id, art, jetzt: T });
  runde = () => gt.runde(this.o);
  schreiben(id, text) {
    const b = this.p(id).blaetter[0], t = new Tafel(b.inhalt);
    t.anlegen("zettel", 0, 0, { text });
    this.daten = bs.blattAendern(this.daten, id, b.id, { inhalt: t.inhalt(), bilder: t.bilder(), vorschau: t.vorschau() }, T);
  }
  texte = (id) => new Tafel(this.p(id).blaetter[0].inhalt).karten().filter((k) => k.art === "zettel").map((k) => k.text).sort();
  gesendet = () => this.log.filter(([c]) => c === "teilen_stand_senden").length;
}

/** A teilt mit dem ganzen Team; die anderen haben den Team-Schlüssel (durch Einladung). */
async function team(...namen) {
  const server = new Server();
  const [a, ...andere] = namen.map((n) => new Rechner(server, n));
  const id = a.neu("Sturm");
  a.schreiben(id, "Anfang");
  await a.teilen(id);
  await a.runde();
  for (const r of andere) r.daten.brainstorm_schluessel = a.daten.brainstorm_schluessel;
  for (const r of andere) await r.runde();
  return { server, id, a, andere };
}
const ruhe = async (alle) => {
  for (let i = 1; i <= 12; i++) {
    const vorher = alle.reduce((n, r) => n + r.gesendet(), 0);
    for (const r of alle) await r.runde();
    if (alle.reduce((n, r) => n + r.gesendet(), 0) === vorher) return i;
  }
  assert.fail("kommt nicht zur Ruhe");
};

test("ohne ausdrückliches Teilen geht nichts ins Netz", async () => {
  const s = new Server();
  const a = new Rechner(s, "A");
  a.neu("Privat");
  await a.runde();
  assert.deepEqual(a.log, []);
  // Auch neben einem geteilten Projekt bleibt das private überall außen vor.
  const privat = a.neu("Geheim");
  const id = a.neu("Offen");
  a.schreiben(privat, "Geheimtext");
  await a.teilen(id);
  await a.runde();
  await a.runde();
  const alles = JSON.stringify(a.log);
  assert.ok(alles.includes(id) && !alles.includes(privat) && !alles.includes("Geheim"));
  assert.equal(s.projekte.size, 1);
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

test("ein zweiter Rechner legt keinen zweiten Team-Schlüssel an", async () => {
  const s = new Server();
  const [a, b] = ["A", "B"].map((n) => new Rechner(s, n));
  await a.teilen(a.neu("Eins"));
  const id = b.neu("Zwei");
  await assert.rejects(b.teilen(id), /einladen/);
  assert.equal(b.daten.brainstorm_schluessel, undefined);
  assert.equal(b.p(id).teilen, undefined, "nicht geteilt heißt nicht geteilt");
  // Gleichzeitig: Zwischen Nachsehen und Festhalten war jemand schneller.
  const c = new Rechner(s, "C");
  const alt = c.o.aufruf;
  c.o.aufruf = async (cmd, x) => (cmd === "teilen_team_lesen" ? '{"team_schluessel_id":null}' : alt(cmd, x));
  await assert.rejects(c.teilen(c.neu("Drei")), /einladen/);
  assert.equal("brainstorm_schluessel" in c.daten, false);
});

test("nur mit Eingeladenen: der Rest des Teams bekommt nichts zu öffnen", async () => {
  const { server, a, andere: [b] } = await team("A", "B");
  const id = a.neu("Vertraulich");
  await a.teilen(id, "eingeladen");
  await a.runde();
  assert.equal(server.projekte.get(id).schluessel_paket, null);
  await b.runde();
  assert.equal(b.p(id), undefined);
});

test("Teilen beenden: weg vom Server, alle behalten eine Kopie, die nichts mehr sendet", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  await gt.teilenBeenden({ ...a.o, projektId: id });
  assert.equal(server.projekte.size, 0);
  assert.equal("teilen" in a.p(id), false);
  await b.runde();
  assert.equal(b.p(id).teilen.zustand, "beendet");
  b.schreiben(id, "nur für mich");
  await b.runde();
  await a.runde();
  assert.equal(b.gesendet(), 0);
  assert.equal(server.projekte.size, 0);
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

test("neu verschlossen: das Team bekommt den neuen Schlüssel, Eingeladene sind draußen", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  const neu = { id: hex(16), wert: hex(32) };
  await a.o.speichern((d) => ({ ...d, projekte: d.projekte.map((p) => ({ ...p, teilen: { ...p.teilen, schluessel: neu, zustand: "beginnt", seit: 0, stand: "" } })) }));
  await a.runde();
  b.schreiben(id, "von B");
  await ruhe([a, b]);
  assert.equal(b.p(id).teilen.schluessel.id, neu.id);
  assert.deepEqual(a.texte(id), ["Anfang", "von B"]);
  // Dasselbe bei „nur Eingeladene“: ohne neue Einladung ist Schluss.
  b.daten.projekte[0].teilen.art = "eingeladen";
  server.projekte.get(id).schluessel_id = hex(16);
  await b.runde();
  assert.equal(b.p(id).teilen.zustand, "ausgesperrt");
  assert.deepEqual(b.texte(id), ["Anfang", "von B"], "die eigene Kopie bleibt");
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
  const e = new Rechner(server, "E", { brainstorm_schluessel: a.daten.brainstorm_schluessel });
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

test("Einladung ins Team: danach kommt alles Geteilte von selbst", async () => {
  const s = new Server();
  const [a, b] = ["A", "B"].map((n) => new Rechner(s, n));
  const id = a.neu("Sturm");
  await a.teilen(id);
  await a.runde();
  const e = gt.einladungFuer(a.daten);
  assert.deepEqual([e.fuer, e.konto, e.projekt], ["team", "K", ""]);
  await assert.rejects(gt.einladungAnnehmen({ ...b.o, einladung: { ...e, konto: "X" } }), /anderen Team/);
  await assert.rejects(gt.einladungAnnehmen({ ...b.o, einladung: { ...e, schluessel: { id: hex(16), wert: hex(32) } } }), /gilt nicht mehr/);
  await gt.einladungAnnehmen({ ...b.o, einladung: e });
  assert.deepEqual((await b.runde()).neu, [id]);
  // Jetzt kann auch B selbst mit dem ganzen Team teilen.
  const zwei = b.neu("Zwei");
  await b.teilen(zwei);
  await b.runde();
  assert.deepEqual((await a.runde()).neu, [zwei]);
});

test("Einladung zu einem Projekt, neu verschließen, neue Einladung: nichts geht verloren", async () => {
  const s = new Server();
  const [a, b] = ["A", "B"].map((n) => new Rechner(s, n));
  const id = a.neu("Vertraulich");
  await a.teilen(id, "eingeladen");
  const e = gt.einladungFuer(a.daten, id);
  await assert.rejects(gt.einladungAnnehmen({ ...b.o, einladung: e }), /in einer Minute/);
  await a.runde();
  assert.equal(await gt.einladungAnnehmen({ ...b.o, einladung: e }), "Vertraulich");
  b.schreiben(id, "von B");
  await ruhe([a, b]);
  assert.deepEqual(a.texte(id), ["von B"]);
  await gt.neuVerschliessen({ ...a.o, projektId: id });
  a.schreiben(id, "ohne B");
  await a.runde();
  await b.runde();
  assert.equal(b.p(id).teilen.zustand, "ausgesperrt");
  assert.ok(!JSON.stringify(b.daten).includes("ohne B"));
  await assert.rejects(gt.einladungAnnehmen({ ...b.o, einladung: e }), /gilt nicht mehr/);
  // Neue Einladung: Das Bisherige bleibt bei B als eigene Kopie und geht nicht ungefragt zu A.
  b.schreiben(id, "inzwischen privat");
  await gt.einladungAnnehmen({ ...b.o, einladung: gt.einladungFuer(a.daten, id) });
  await ruhe([a, b]);
  const kopie = b.daten.projekte.find((p) => p.id !== id);
  assert.equal(kopie.name, "Vertraulich (eigene Kopie)");
  assert.equal(kopie.teilen, undefined);
  assert.ok(b.texte(kopie.id).includes("inzwischen privat"));
  assert.ok(b.texte(id).includes("ohne B") && !a.texte(id).includes("inzwischen privat"));
});

test("eine alte Kopie verdrängt das laufende Projekt der anderen nicht", async () => {
  const { server, id, a, andere: [b] } = await team("A", "B");
  await gt.teilenBeenden({ ...a.o, projektId: id });
  await b.runde();
  await a.teilen(id, "eingeladen");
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
  await a.teilen(id, "eingeladen");
  bildDazu(server, a, id, 1);
  await a.runde();
  const alt = a.p(id).teilen.schluessel.wert;
  assert.equal(server.projekte.get(id).bilder.get(BILD(1)).wert, alt);
  await gt.neuVerschliessen({ ...a.o, projektId: id });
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

test("Schalter: Solange das Teilen aus ist, fragt und zeigt die App nichts davon", () => {
  assert.equal(gt.TEILEN_FREIGESCHALTET, false);
  const app = fs.readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
  assert.match(app, /const TEILEN = dk\.DISPO_FREIGESCHALTET && gt\.TEILEN_FREIGESCHALTET;/);
  assert.match(app, /if \(!TEILEN \|\| phase !== "offen"\) return;/);
  assert.match(app, /teilen=\{TEILEN \? \(\) =>/);
  assert.match(app, /teilen=\{TEILEN \? \{ stand/);
});

test("Sicherung: die eingelesene Kopie ist nicht geteilt und hat keine Schlüssel", async () => {
  const { a } = await team("A");
  const wert = [a.daten.brainstorm_schluessel.wert, a.daten.projekte[0].teilen.schluessel.wert];
  const d = gt.ohneTeilen(a.daten);
  for (const w of wert) assert.ok(!JSON.stringify(d).includes(w));
  assert.equal(d.projekte.length, 1);
  assert.match(fs.readFileSync(new URL("../src/lib/tresor.js", import.meta.url), "utf8"), /ohneTeilen\(ohneTeam\(ohneKopplung\(/);
});
