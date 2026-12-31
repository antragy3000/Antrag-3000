// Tests für Gagen von Gastspielen (src/lib/gagen.js). Start: npm test
import assert from "node:assert/strict";
import * as ga from "../src/lib/gagen.js";
import * as g from "../src/lib/gastspiele.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("gagen.js");

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  d.gastspiele = [{ ...g.leerGastspiel("g1"), name: "Leipzig" }, { ...g.leerGastspiel("g2"), name: "Festival-Gast", richtung: "zu_uns" }];
  return d;
}

test("Richtung folgt dem Gastspiel: wir gastieren = Einnahme, Gruppe kommt zu uns = Ausgabe", () => {
  const d = beispiel();
  assert.equal(ga.richtung(d, ga.leerGage("a", "g1")), "einnahme");
  assert.equal(ga.richtung(d, ga.leerGage("b", "g2")), "ausgabe");
  assert.equal(ga.richtungText("ausgabe"), "wir zahlen");
  assert.equal(g.leerGastspiel("x").richtung, "auswaerts");
  assert.equal(g.gastspielPruefen({ ...g.leerGastspiel("x"), name: "X", richtung: "quatsch" }, d).wert.richtung, "auswaerts");
  assert.equal(g.gastspielPruefen({ ...g.leerGastspiel("x"), name: "X", richtung: "zu_uns" }, d).wert.richtung, "zu_uns");
  const alt = neueOrganisation("Alt", "2026-01-01T00:00:00Z", "0.1.0");
  alt.gastspiele = [{ id: "o", name: "Alt" }];
  delete alt.gagen;
  const norm = normalisieren(alt);
  assert.equal(norm.gastspiele[0].richtung, "auswaerts");
  assert.deepEqual(norm.gagen, []);
});

test("Prüfen: Beträge streng, Reisekosten-Pauschale, Vertrag; eine Gage je Gastspiel", () => {
  const d = beispiel();
  const f = { ...ga.zumFormular(ga.leerGage("a", "g1")), betrag: "4.500", reisekosten: { art: "pauschal" }, reise: "350,50", vertrag: { status: "unterschrieben", am: "2026-12-01" } };
  const ok = ga.gagePruefen(f, d, "2026-12-02T10:00:00Z");
  assert.deepEqual(ok.fehler, {});
  assert.equal(ok.wert.betrag_cent, 450000);
  assert.deepEqual(ok.wert.reisekosten, { art: "pauschal", betrag_cent: 35050 });
  assert.equal(ga.gesamt(ok.wert), 485050);
  assert.equal(ga.gageKurz(ok.wert), "4.500,00 € · 350,50 € Reisekosten-Pauschale · Vertrag unterschrieben am 01.12.2026");
  const beleg = ga.gagePruefen({ ...f, reisekosten: { art: "beleg" }, reise: "999" }, d).wert;
  assert.deepEqual(beleg.reisekosten, { art: "beleg", betrag_cent: 0 }, "nach Beleg: kein Betrag");
  assert.equal(ga.gesamt(beleg), 450000);
  const kaputt = ga.gagePruefen({ ...f, betrag: "viel", reise: "" }, d);
  assert.ok(kaputt.fehler.betrag && kaputt.fehler.reise);
  const d2 = ga.gageSetzen(d, ok.wert);
  assert.throws(() => ga.gagePruefen({ ...f, id: "zweite" }, d2), /schon eine Gage/);
  assert.throws(() => ga.gagePruefen({ ...f, gastspiel_id: "weg" }, d2), /gibt es nicht/);
  assert.deepEqual(ga.gagePruefen(ga.zumFormular(ok.wert), d2).wert.reisekosten, ok.wert.reisekosten, "hin und zurück");
  assert.equal(ga.gageKurz({ ...ok.wert, vertrag: { status: "keiner", am: "" }, reisekosten: { art: "inklusive" } }), "4.500,00 € · Reisekosten in der Gage enthalten · noch kein Vertrag");
});

test("Gastspiel mit Gage lässt sich nur archivieren (ohne Betrag im Hinweis); Löschen der Gage geht", () => {
  let d = beispiel();
  d = ga.gageSetzen(d, { ...ga.leerGage("a", "g1"), betrag_cent: 987654 });
  assert.deepEqual(g.gastspielVerweise(d, "g1"), ["Gage-Vereinbarung"]);
  assert.throws(() => g.gastspielLoeschen(d, "g1"), /Gage-Vereinbarung/);
  d = ga.gageLoeschen(d, "a");
  assert.equal(g.gastspielLoeschen(d, "g1").gastspiele.length, 1);
});

console.log(`\n${n} Tests bestanden.`);
