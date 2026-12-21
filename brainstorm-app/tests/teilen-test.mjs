// Prüft, was von einem Projekt ins verschlossene Paket darf (src/lib/teilen.js).
// Der WÄCHTER-Test: Kein Stufe-1-Feld darf je im Paket stehen – auch keins,
// das eine spätere Version neu erfindet. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as bs from "../src/lib/brainstorm.js";
import { Tafel } from "../src/lib/tafel.js";
import { standPaket, standLesen, TEILEN_ARTEN } from "../src/lib/teilen.js";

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

test("Wächter: kein Stufe-1-Feld und kein Schlüssel steht im Paket", () => {
  const { projekt: p } = projekt();
  const { kopf, teile } = standPaket(p);
  const text = JSON.stringify(kopf) + teile.map((t) => Buffer.from(t).toString("latin1")).join("");
  for (const g of GEHEIM) assert.ok(!text.includes(g), `„${g.slice(0, 12)}…“ steht im Paket`);
  for (const feld of ["archiviert", "teilen", "schluessel", "team_schluessel", "spaeteres_feld", "vorschau", "angelegt_am", "geaendert_am", "passwort", "bildschluessel"]) {
    assert.ok(!JSON.stringify(kopf).includes(`"${feld}"`), `Feld „${feld}“ steht im Paket`);
  }
  // Positivliste: genau diese Felder, nichts sonst.
  assert.deepEqual(Object.keys(kopf).sort(), ["blaetter", "leute", "name"]);
  for (const b of kopf.blaetter) assert.deepEqual(Object.keys(b).sort(), ["art", "bilder", "id", "name", "teil"]);
});

test("Stand hin und zurück: Inhalt, Bilder, Personen kommen an", () => {
  const { projekt: p } = projekt();
  const { kopf, teile } = standPaket(p);
  assert.equal(teile.length, 2);
  const zurueck = standLesen(JSON.parse(JSON.stringify(kopf)), teile);
  assert.equal(zurueck.name, "Sturm");
  assert.equal(zurueck.blaetter.length, 3);
  assert.equal(zurueck.blaetter[0].inhalt, p.blaetter[0].inhalt);
  assert.deepEqual(zurueck.blaetter[0].bilder, ["0a1b2c3d4e5f6a7b"]);
  assert.equal("inhalt" in zurueck.blaetter[1], false, "leeres Blatt bleibt leer");
  assert.equal(zurueck.leute.inhalt, p.leute.inhalt);
  const ohne = standLesen({ ...kopf, leute: null }, teile.slice(0, 1));
  assert.equal(ohne.leute, null);
});

test("kaputte oder fremde Pakete werden abgelehnt, nicht halb übernommen", () => {
  const { kopf, teile } = standPaket(projekt().projekt);
  const k = () => JSON.parse(JSON.stringify(kopf));
  const kaputt = /beschädigt/;
  assert.throws(() => standLesen(null, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [{ ...k().blaetter[0], art: "fremd" }] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [{ ...k().blaetter[0], id: "../x" }] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [{ ...k().blaetter[0], bilder: ["A/B"] }] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), blaetter: [{ ...k().blaetter[0], teil: 7 }] }, teile), kaputt);
  assert.throws(() => standLesen({ ...k(), leute: 0 }, teile), kaputt, "ein Teil zweimal benutzt");
  const doppelt = k();
  doppelt.blaetter[1].id = doppelt.blaetter[0].id;
  assert.throws(() => standLesen(doppelt, teile), kaputt);
  // Namen werden bereinigt, leere bekommen einen Ersatz.
  const n = k();
  n.name = "  ";
  n.blaetter[1].name = "";
  const r = standLesen(n, teile);
  assert.equal(r.name, "Ohne Namen");
  assert.equal(r.blaetter[1].name, bs.BLATT_ARTEN[n.blaetter[1].art]);
});

test("Teilen kann man je Projekt einstellen: ganzes Team oder nur Eingeladene", () => {
  assert.deepEqual(TEILEN_ARTEN.map((a) => a.wert), ["team", "eingeladen"]);
});
