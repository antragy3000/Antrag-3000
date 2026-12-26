// Prüft, was von einem Projekt ins verschlossene Paket darf (src/lib/teilen.js).
// Der WÄCHTER-Test: Kein Stufe-1-Feld darf je im Paket stehen – auch keins,
// das eine spätere Version neu erfindet. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import * as bs from "../src/lib/brainstorm.js";
import { zuText } from "../src/lib/blattinhalt.js";
import { Tafel } from "../src/lib/tafel.js";
import { ProjektAngaben } from "../src/lib/abgleich.js";
import { standPaket, standLesen, TEILEN_ARTEN, BLAETTER_MAX } from "../src/lib/teilen.js";

const T = "2026-12-21T10:00:00.000Z";
const GEHEIM = ["passwort-123", "aa".repeat(32), "bb".repeat(32), "cc".repeat(32), "geheime-notiz"];

/** Ein Projekt mit Inhalt UND allem, was nie geteilt werden darf. */
function projekt() {
  let d = bs.mitBildSchluessel(bs.neueOrganisation("Kollektiv", T, "0.1.0"));
  d = bs.projektAnlegen(d, "Sturm", "buehne", T).daten;
  const p = d.projekte[0];
  const t = new Tafel();
  t.anlegen("zettel", 10, 20, { text: "Bühne aus Sand" });
  const mit = {
    ...p,
    archiviert: true,
    leute: { inhalt: t.inhalt() },
    teilen: { art: "team", schluessel: { id: "11".repeat(16), wert: GEHEIM[2] }, passwort: GEHEIM[0] },
    team_schluessel: { id: "22".repeat(16), wert: GEHEIM[3] },
    spaeteres_feld: GEHEIM[4],
    blaetter: p.blaetter.map((b, i) => ({ ...b, vorschau: { geheim: GEHEIM[4] }, ...(i === 0 ? { inhalt: t.inhalt(), bilder: ["0a1b2c3d4e5f6a7b"] } : {}) })),
  };
  return { daten: { ...d, passwort: GEHEIM[0], bildschluessel: GEHEIM[1] }, projekt: mit };
}

/** Paket wie beim echten Teilen: Angaben aus dem Projekt, dann verpacken. */
function packen(p) {
  const a = new ProjektAngaben();
  a.ausProjekt(p);
  return standPaket(p, a.inhalt());
}

test("Wächter: kein Stufe-1-Feld und kein Schlüssel steht im Paket", () => {
  const { projekt: p } = projekt();
  const { kopf, teile } = packen(p);
  const text = JSON.stringify(kopf) + teile.map((t) => Buffer.from(t).toString("latin1")).join("");
  for (const g of GEHEIM) assert.ok(!text.includes(g), `„${g.slice(0, 12)}…“ steht im Paket`);
  for (const feld of ["archiviert", "teilen", "schluessel", "team_schluessel", "spaeteres_feld", "vorschau", "angelegt_am", "geaendert_am", "passwort", "bildschluessel"]) {
    assert.ok(!text.includes(feld), `Feld „${feld}“ steht im Paket`);
  }
  // Positivliste: genau diese Felder, nichts sonst.
  assert.deepEqual(Object.keys(kopf).sort(), ["angaben", "blaetter", "leute"]);
  for (const b of kopf.blaetter) assert.deepEqual(Object.keys(b).sort(), ["id", "teil"]);
  // Auch im Angaben-Dokument: nur Name, Art und Reihenfolge der Blätter.
  const doc = new Y.Doc();
  Y.applyUpdate(doc, teile[kopf.angaben]);
  assert.deepEqual([...doc.share.keys()].sort(), ["blaetter", "projekt"]);
  assert.deepEqual(Object.keys(doc.getMap("projekt").toJSON()), ["name"]);
  for (const b of Object.values(doc.getMap("blaetter").toJSON())) assert.deepEqual(Object.keys(b).sort(), ["art", "name", "pos"]);
});

test("Stand hin und zurück: Angaben, Inhalt und Personen kommen an", () => {
  const { projekt: p } = projekt();
  const { kopf, teile } = packen(p);
  assert.equal(teile.length, 3);
  const zurueck = standLesen(JSON.parse(JSON.stringify(kopf)), teile);
  const a = new ProjektAngaben();
  a.dazu(zurueck.angaben);
  assert.equal(a.name(), "Sturm");
  assert.deepEqual(a.liste(), p.blaetter.map(({ id, art, name }) => ({ id, art, name })));
  assert.deepEqual([...zurueck.blaetter.keys()], [p.blaetter[0].id], "leere Blätter haben kein Teil");
  assert.equal(zuText(zurueck.blaetter.get(p.blaetter[0].id)), p.blaetter[0].inhalt);
  assert.equal(zuText(zurueck.leute), p.leute.inhalt);
  assert.equal(standLesen({ ...kopf, leute: null }, teile.slice(0, 2)).leute, null);
});

test("ohne Angaben gibt es kein Paket", () => {
  assert.throws(() => standPaket(projekt().projekt), /Angaben/);
});

test("kaputte oder fremde Pakete werden abgelehnt, nicht halb übernommen", () => {
  const { kopf, teile } = packen(projekt().projekt);
  const k = () => JSON.parse(JSON.stringify(kopf));
  const b = k().blaetter[0];
  const kaputt = /beschädigt/;
  assert.throws(() => standLesen(null, teile), kaputt);
  assert.throws(() => standLesen(k(), null), kaputt);
  assert.throws(() => standLesen({ ...k(), angaben: null }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [{ ...b, id: "../x" }] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [{ ...b, teil: 7 }] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [b, { ...b }] }, teile), kaputt, "Blatt doppelt");
  assert.throws(() => standLesen({ ...k(), leute: 0 }, teile), kaputt, "ein Teil zweimal benutzt");
  assert.throws(() => standLesen({ ...k(), leute: null }, teile), kaputt, "ein Teil gehört zu nichts");
  const viele = Array.from({ length: BLAETTER_MAX + 1 }, (_, i) => ({ id: `b${i}`, teil: i }));
  assert.throws(() => standLesen({ angaben: 0, blaetter: viele, leute: null }, teile), kaputt);
});

test("Teilen kann man je Projekt einstellen: ganzes Team oder nur Eingeladene", () => {
  assert.deepEqual(TEILEN_ARTEN.map((a) => a.wert), ["team", "eingeladen"]);
});
