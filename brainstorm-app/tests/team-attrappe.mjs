// Mehrere Rechner und ein nachgebauter Server, ohne Netz und ohne echte
// Verschlüsselung: für geteilt-test.mjs und geraete-test.mjs. Der nachgebaute
// verhält sich wie server/api/src/brainstorm.rs samt ablage.rs und teilen.rs.
import assert from "node:assert/strict";
import * as bs from "../src/lib/brainstorm.js";
import { VERZEICHNIS } from "../src/lib/geraete.js";
import * as gt from "../src/lib/geteilt.js";
import { Tafel } from "../src/lib/tafel.js";

export const T = "2026-12-26T10:00:00.000Z";
/** Schlüssel, wie ihn Dispo auf jedem Computer desselben Teams gleich berechnet. */
export const DISPO = { id: "e0".repeat(16), wert: "fc".repeat(32), konto: "K" };
/** Statt SHA-256: Die Kennung steckt im öffentlichen Schlüssel. */
export const kennungZu = (oeffentlich) => oeffentlich.slice(2, 34);
export const geraetNeu = () => {
  const oeffentlich = `04${hex(64)}`;
  return { id: kennungZu(oeffentlich), oeffentlich, privat: hex(32) };
};
let siegel = 0;
/** Was teilen.rs aus den Angaben macht; `von` ist der Schlüssel, mit dem wirklich verschlossen wurde. */
export const paketFuer = ({ projekt, schluessel, fuer }, mehr = {}) =>
  JSON.stringify({ mit: fuer.team.wert, projekt, konto: fuer.konto, art: fuer.empfaenger ? "geraete" : "team", schluessel, nummer: fuer.nummer, absender: fuer.ich.id, von: fuer.ich.oeffentlich, geraete: [...(fuer.empfaenger ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)), ...mehr, siegel: String(++siegel).padStart(30, "0") });

export const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");

export class Server {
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
        const { mit, projekt, konto, art, schluessel, nummer, absender, von, geraete } = JSON.parse(a.paket), l = a.leser;
        if (mit !== l.team.wert || projekt !== a.projekt) throw "Dieses Paket ist mit einem anderen Schlüssel verschlossen.";
        const offen = { art, schluessel_id: schluessel.id, nummer, absender, geraete: geraete.map((g) => g.id), schluessel: null, grund: "" };
        if (art === "team") return { ...offen, schluessel };
        const meins = geraete.find((g) => g.id === l.ich.id), wer = [l.ich, ...l.bekannt].find((g) => g.id === absender);
        if (!meins) return { ...offen, grund: "nicht_dabei" };
        if (!wer) return { ...offen, grund: "absender_unbekannt" };
        // `von` = womit wirklich verschlossen wurde (HPKE „Auth“, geraeteschluessel.rs)
        if (konto !== l.konto || von !== wer.oeffentlich || meins.oeffentlich !== l.ich.oeffentlich) throw "Der Schlüssel dieses Projekts stammt nicht von dem Computer, der als Absender dabeisteht, oder er ist beschädigt.";
        return { ...offen, schluessel };
      }
      if (cmd === "geraet_neu") return geraetNeu();
      if (cmd === "bilder_da") return a.ids.filter((id) => this.platte(rechner).has(id));
      if (this.offline) throw "Der Team-Server ist nicht erreichbar";
      assert.deepEqual(Object.keys(a.zugang).sort(), ["adresse", "ausweis_pem"]);
      switch (cmd) {
        case "teilen_team_lesen": return JSON.stringify({ team_schluessel_id: this.team });
        case "teilen_team_festhalten":
          if ((this.team ??= a.schluesselId) !== a.schluesselId) throw "anderer_schluessel";
          return null;
        case "geraet_melden": {
          const alt = this.projekte.get(VERZEICHNIS);
          if (a.anlegen) this.projekte.set(VERZEICHNIS, alt?.schluessel_id === a.team.id ? alt : { schluessel_id: a.team.id, schluessel_paket: null, staende: new Map(), bilder: new Map() });
          p(VERZEICHNIS).staende.set(rechner, { nr: ++this.nr, wert: a.team.wert, geraet: { id: a.ich.id, name: a.name, oeffentlich: a.ich.oeffentlich } });
          return null;
        }
        // Unlesbares und Einträge, deren Kennung nicht zum Schlüssel passt, lässt teilen.rs weg.
        case "geraete_holen": return [...p(VERZEICHNIS).staende].filter(([r, s]) => r !== rechner && s.wert === a.team.wert && s.geraet.id === kennungZu(s.geraet.oeffentlich)).map(([, s]) => ({ ...s.geraet }));
        case "teilen_liste":
          return JSON.stringify({ projekte: [...this.projekte].map(([projekt, e]) => ({ projekt, schluessel_id: e.schluessel_id, schluessel_paket: e.schluessel_paket, staende: [...e.staende].map(([r, s]) => ({ nr: s.nr, eigen: r === rechner })) })) });
        case "teilen_projekt_setzen": {
          const alt = this.projekte.get(a.projekt);
          const staende = alt?.schluessel_id === a.schluessel.id ? alt.staende : new Map();
          this.projekte.set(a.projekt, { schluessel_id: a.schluessel.id, schluessel_paket: paketFuer(a), staende, bilder: alt?.schluessel_id === a.schluessel.id ? alt.bilder : new Map() });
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

export class Rechner {
  log = [];
  geholt = 0; // übertragene Stände der anderen
  dort = new Map();
  gesehen = new Set();
  eingespielt = [];
  constructor(server, name, daten = {}) {
    this.name = name;
    this.daten = { ...bs.neueOrganisation(name, T, "0.1.0"), team: { adresse: "team:1", ausweis_pem: "BEGIN CERTIFICATE", konto_kennung: "K", geraet_name: `Laptop ${name}` }, brainstorm_schluessel: DISPO, ...daten };
    this.o = {
      lesen: () => this.daten,
      speichern: async (fn) => void (this.daten = structuredClone(fn(this.daten))),
      aufruf: ((f) => async (c, a) => {
        const r = await f(c, a);
        if (c === "teilen_staende_holen") this.geholt += r.length;
        return r;
      })(server.aufruf(name, this.log)),
      einspielen: (id, fremde) => (this.eingespielt.push(id), this.offen?.einspielen("o", id, fremde)),
      gesehen: this.gesehen,
      dort: this.dort,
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
  /** Ohne `mit`: alle im Team. Sonst „Bestimmte Geräte“: diese Rechner. */
  teilen = (id, mit) => gt.projektTeilen({ ...this.o, projektId: id, art: mit ? "geraete" : "team", geraete: mit?.map((r) => r.daten.geraet.id), jetzt: T });
  aendern = (id, mit, mehr = {}) => {
    const t = this.p(id).teilen;
    return gt.auswahlAendern({ ...this.o, projektId: id, art: mit ? "geraete" : "team", geraete: mit?.map((r) => r.daten.geraet.id) ?? [], vorher: { art: t.art, geraete: t.geraete }, ...mehr });
  };
  t = (id) => this.p(id).teilen;
  runde = () => gt.runde(this.o);
  schreiben(id, text) {
    const b = this.p(id).blaetter[0], t = new Tafel(b.inhalt);
    t.anlegen("zettel", 0, 0, { text });
    this.daten = bs.blattAendern(this.daten, id, b.id, { inhalt: t.inhalt(), bilder: t.bilder(), vorschau: t.vorschau() }, T);
  }
  texte = (id) => new Tafel(this.p(id).blaetter[0].inhalt).karten().filter((k) => k.art === "zettel").map((k) => k.text).sort();
  gesendet = () => this.log.filter(([c]) => c === "teilen_stand_senden").length;
}

/** Alle sind im Team und kennen einander (Geräteliste). */
export async function bekannte(...namen) {
  const server = new Server(), alle = namen.map((n) => new Rechner(server, n));
  for (const r of [...alle, ...alle]) await r.runde();
  return { server, alle };
}
/** A teilt mit allen im Team. */
export async function team(...namen) {
  const server = new Server();
  const [a, ...andere] = namen.map((n) => new Rechner(server, n));
  const id = a.neu("Sturm");
  a.schreiben(id, "Anfang");
  await a.teilen(id);
  await a.runde();
  for (const r of andere) await r.runde();
  return { server, id, a, andere };
}
export const ruhe = async (alle) => {
  for (let i = 1; i <= 12; i++) {
    const vorher = alle.reduce((n, r) => n + r.gesendet(), 0);
    for (const r of alle) await r.runde();
    if (alle.reduce((n, r) => n + r.gesendet(), 0) === vorher) return i;
  }
  assert.fail("kommt nicht zur Ruhe");
};

