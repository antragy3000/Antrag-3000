// Prüft die PDF-Beschreibungen des Zeitplans (B5a). Aufruf: npm test
// Wichtig ist vor allem die Positiv-Liste: Warnungen, „nicht da“ und
// Begründungen zu „bewusst so“ kommen nie aufs Blatt.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as t from "../../dispo-app/src/lib/termine.js";
import { neueId } from "../src/lib/kennung.js";
import { Leute } from "../src/lib/leute.js";
import { datenAus } from "../src/lib/planung.js";
import { Zeitplan } from "../src/lib/zeitplan.js";
import { WOCHEN_MAX, ueberblick, wochenPruefen, wochenplan } from "../src/lib/ausgabe.js";

function welt() {
  const leute = new Leute(), plan = new Zeitplan();
  const mira = leute.anlegen("person", "Mira", { aufgabe: "Regie", weg: [{ von: "2027-04-06", bis: "2027-04-07" }] });
  const studio = leute.anlegen("raum", "Studio 1");
  const termin = (datum, mehr = {}) => ({ ...t.neuerTermin(neueId(), datum), raum_id: studio, beteiligte: [{ typ: "person", person_id: mira }], ...mehr });
  const setzen = (k) => plan.uebernehmen(t.terminSetzen(datenAus(plan, leute), k));
  return { leute, plan, mira, studio, termin, setzen };
}
const text = (dok) => JSON.stringify(dok);
const STAND = "2026-12-20";

test("Wochen prüfen: Montage, Reihenfolge, Obergrenze", () => {
  assert.deepEqual(wochenPruefen("2027-04-07", "2027-04-18"), { fehler: "", von: "2027-04-05", bis: "2027-04-12", wochen: 2 });
  assert.match(wochenPruefen("", "2027-04-18").fehler, /erste Woche/);
  assert.match(wochenPruefen("2027-04-07", "x").fehler, /letzte Woche/);
  assert.match(wochenPruefen("2027-04-20", "2027-04-07").fehler, /vor der ersten/);
  assert.equal(wochenPruefen("2027-01-04", "2027-06-28").wochen, WOCHEN_MAX);
  assert.match(wochenPruefen("2027-01-04", "2027-07-05").fehler, /Höchstens/);
});

test("Wochenplan: Tage, Termine, Rufnamen – aber keine Warnung und kein „nicht da“", () => {
  const w = welt();
  w.setzen(w.termin("2027-04-06", { titel: "Leseprobe", von: "10:00", bis: "14:00", notiz: "GEHEIM-NOTIZ" }));
  w.setzen(w.termin("2027-04-06", { titel: "Bauprobe", von: "12:00", bis: "15:00" })); // Mira doppelt + nicht da
  w.setzen(w.termin("2027-04-14", { titel: "Durchlauf" }));
  const a = wochenplan(w.plan, w.leute, { von: "2027-04-05", bis: "2027-04-05", projekt: "Die Möwe", stand: STAND });
  assert.equal(a.anzahl, 2);
  assert.equal(a.name, "Wochenplan 2027-KW14 Die Möwe");
  assert.equal(a.dok.quer, true);
  const tab = a.dok.bloecke.filter((b) => b.art === "tabelle");
  assert.equal(tab.length, 1);
  assert.equal(tab[0].zeilen.filter((z) => z.gruppe).length, 7);
  const s = text(a.dok);
  assert.match(s, /Leseprobe/);
  assert.match(s, /Mira/);
  assert.match(s, /Studio 1/);
  assert.match(s, /Entwurf aus Brainstorm 3000/);
  assert.doesNotMatch(s, /Durchlauf/); // andere Woche
  assert.doesNotMatch(s, /GEHEIM|nicht da|doppelt|Regie|Entwurf\)/);
  for (const z of tab[0].zeilen) if (!z.gruppe) assert.equal(z.zellen.length, 4);
});

test("Wochenplan über mehrere Wochen: je Woche eine Tabelle", () => {
  const w = welt();
  w.setzen(w.termin("2027-04-06"));
  w.setzen(w.termin("2027-04-14"));
  const a = wochenplan(w.plan, w.leute, { von: "2027-04-05", bis: "2027-04-19", projekt: "Möwe", stand: STAND });
  assert.equal(a.anzahl, 2);
  assert.equal(a.dok.bloecke.filter((b) => b.art === "tabelle").length, 3);
  assert.equal(a.dok.bloecke.filter((b) => b.art === "zwischen").length, 3);
  assert.equal(a.name, "Wochenplan 2027-KW14 bis 2027-KW16 Möwe");
});

test("Überblick: Phasen mit Zahl der Termine, Vorstellungen, je Variante Dafür/Dagegen", () => {
  const w = welt();
  w.plan.anlegen({ text: "Proben", typ: "probe", von: "2027-04-05", bis: "2027-04-23" });
  w.setzen(w.termin("2027-04-06"));
  w.setzen(w.termin("2027-04-07"));
  w.setzen(w.termin("2027-05-01", { art: "vorstellung", titel: "Premiere" }));
  const nur = ueberblick(w.plan, w.leute, { varianten: [w.plan.variante], projekt: "Möwe", stand: STAND });
  const tab = nur.dok.bloecke.find((b) => b.art === "tabelle");
  assert.deepEqual(tab.zeilen[0].zellen, ["Proben", "Proben", "5.4. bis 23.4.2027", "3 Wochen", "2"]);
  assert.match(text(nur.dok), /Vorstellungen: Sa 01\.05\.2027/);
  assert.doesNotMatch(text(nur.dok), /Variante/);
  assert.equal(nur.name, "Zeitplan Möwe");

  const b = w.plan.varianteDazu("Herbst");
  w.plan.setzen(b, { dafuer: "lange hell", dagegen: "Ferien" });
  const [va, vb] = w.plan.varianten().map((x) => x.id);
  const beide = ueberblick(w.plan, w.leute, { varianten: [va, vb], projekt: "Möwe", stand: STAND });
  const s = text(beide.dok);
  assert.deepEqual(beide.dok.bloecke.filter((x) => x.art === "zwischen").map((x) => x.text), ["Variante A", "Variante B: Herbst"]);
  assert.match(s, /Dafür: lange hell/);
  assert.match(s, /Dagegen: Ferien/);
  const nurB = ueberblick(w.plan, w.leute, { varianten: [vb], projekt: "Möwe", stand: STAND });
  assert.equal(nurB.name, "Zeitplan Möwe – B: Herbst");
});

test("Leerer Zeitplan: verständliche Sätze statt leerer Tabellen", () => {
  const w = welt();
  const u = ueberblick(w.plan, w.leute, { varianten: [w.plan.variante], projekt: "Möwe", stand: STAND });
  assert.match(text(u.dok), /Noch keine Phasen/);
  assert.match(text(u.dok), /Noch keine Vorstellung/);
  const p = wochenplan(w.plan, w.leute, { von: "2027-04-05", bis: "2027-04-05", projekt: "Möwe", stand: STAND });
  assert.equal(p.anzahl, 0);
  assert.match(text(p.dok), /nichts geplant/);
});
