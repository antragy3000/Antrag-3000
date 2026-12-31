// Prüft Phasen und Zeitachse. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Zeitplan, sauber, gezogen, bereich, raster, spanne, dauerText, zeitraumText, vorschlag, phasePruefen } from "../src/lib/zeitplan.js";
import { zoomFaktor } from "../src/lib/zoomgeste.js";
import { tagNummer } from "../../dispo-app/src/lib/termine.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";

const P = (von, bis, mehr = {}) => ({ text: "Proben", typ: "probe", von, bis, ungefaehr: false, ...mehr });

test("anlegen, speichern, wieder öffnen: alles gleich, früheste zuerst", () => {
  const z = new Zeitplan();
  z.anlegen(P("2027-05-10", "2027-06-04", { text: "Block 2" }));
  z.anlegen(P("2027-04-05", "2027-04-23", { text: "Block 1", ungefaehr: true }));
  const n = new Zeitplan(z.inhalt());
  assert.deepEqual(n.phasen(), z.phasen());
  assert.deepEqual(n.phasen().map((p) => [p.text, p.ungefaehr]), [["Block 1", true], ["Block 2", false]]);
  assert.deepEqual(n.bilder(), []);
});

test("Prüfung: kaputte Angaben fallen weg, unbekannter Typ wird „Anderes“", () => {
  assert.equal(sauber({ art: "termin", von: "2027-01-01", bis: "2027-01-02" }), null);
  for (const [von, bis] of [["2027-02-30", "2027-03-01"], ["2027-03-02", "2027-03-01"], ["0002-01-01", "2027-01-01"], [null, "2027-01-01"]]) assert.equal(sauber({ art: "phase", von, bis }), null);
  assert.deepEqual(sauber({ art: "phase", von: "2027-01-01", bis: "2027-01-01", typ: "quatsch", ungefaehr: "ja", text: "x".repeat(500) }), { art: "phase", text: "x".repeat(120), typ: "anderes", von: "2027-01-01", bis: "2027-01-01", ungefaehr: false });
});

test("Ändern ist ein Schritt zurück, auch wenn sich nur ein Teil ändert", () => {
  const z = new Zeitplan(), id = z.anlegen(P("2027-04-05", "2027-04-23"));
  z.setzen(id, P("2027-04-12", "2027-04-30", { text: "Neu" }));
  assert.deepEqual([z.karte(id).text, z.karte(id).von], ["Neu", "2027-04-12"]);
  z.setzen(id, P("2027-04-12", "2027-05-07", { text: "Neu" })); // Name gleich
  z.zurueck();
  assert.deepEqual([z.karte(id).text, z.karte(id).bis], ["Neu", "2027-04-30"]);
  z.zurueck();
  assert.deepEqual([z.karte(id).text, z.karte(id).von], ["Proben", "2027-04-05"]);
  z.setzen(id, P("2027-04-05", "2027-04-23")); // gar nichts geändert: kein Schritt
  z.zurueck();
  assert.equal(z.karte(id), undefined);
  z.vor();
  z.loeschen(id);
  z.zurueck();
  assert.equal(z.karte(id).text, "Proben");
});

test("Ziehen: Proben in ganzen Wochen, Konzeption tageweise, Enden einzeln", () => {
  const p = P("2027-04-05", "2027-04-23"), k = { ...p, typ: "konzept" };
  assert.deepEqual(gezogen(p, "mitte", 3), { von: "2027-04-05", bis: "2027-04-23" });
  assert.deepEqual(gezogen(p, "mitte", 4), { von: "2027-04-12", bis: "2027-04-30" });
  assert.deepEqual(gezogen(p, "mitte", -8), { von: "2027-03-29", bis: "2027-04-16" }, "auch über die Sommerzeit");
  assert.deepEqual(gezogen(k, "mitte", 3.2), { von: "2027-04-08", bis: "2027-04-26" });
  assert.deepEqual(gezogen(p, "bis", 2), { von: "2027-04-05", bis: "2027-04-25" });
  assert.deepEqual(gezogen(p, "bis", -99), { von: "2027-04-05", bis: "2027-04-05" });
  assert.deepEqual(gezogen(p, "von", 99), { von: "2027-04-23", bis: "2027-04-23" });
  assert.deepEqual(gezogen(p, "mitte", 99999), { von: "2027-04-05", bis: "2027-04-23" }, "nie aus dem Kalender hinaus");
});

test("Achse: Luft an beiden Seiten, mindestens neun Monate, auch über den Jahreswechsel", () => {
  const a = bereich([], "2026-12-20");
  assert.deepEqual([a.monate.length, a.monate[0].name, a.monate[0].jahr, a.monate[1].name], [9, "Nov.", "2026", "Dez."]);
  const b = bereich([P("2027-01-11", "2027-02-05"), P("2027-11-01", "2028-02-11")], "2026-12-20");
  assert.deepEqual([b.monate[0].name + b.monate[0].jahr, b.monate.at(-1).name + b.monate.at(-1).jahr], ["Dez.2026", "April2028"]);
  assert.equal(b.von, tagNummer("2026-12-01"));
  assert.equal(b.bis, tagNummer("2028-05-01"));
  assert.ok(b.monate.every((m, i) => !i || m.n > b.monate[i - 1].n));
});

test("Zoom: Achse füllt das Bild, Beschriftung passt zur Breite", () => {
  const p = [P("2027-04-05", "2027-04-23")], a = bereich(p, "2026-12-20");
  assert.equal(a.monate.length, 9);
  const weit = bereich(p, "2026-12-20", 1000);
  assert.ok(weit.bis - weit.von === 1000 && weit.von === a.von, "wächst nur nach hinten");
  const texte = (proTag, von = weit.von, bis = weit.bis) => raster(weit, proTag, von, bis);
  assert.deepEqual(texte(4).monate.slice(0, 2).map((m) => m.text), ["März", "April"]);
  assert.equal(texte(4).monate.find((m) => m.n === tagNummer("2028-01-01")).text, "Jan. 2028");
  assert.deepEqual([texte(4).tage, texte(4).enden], [[], []]);
  assert.deepEqual(texte(0.8).monate.slice(0, 4).map((m) => m.text), ["April", "Juli", "Okt.", "2028"], "nur jeder dritte Monat");
  assert.deepEqual(texte(0.8).linien.slice(0, 3).map((l) => l.name), [false, true, false]);
  assert.deepEqual(texte(0.1).monate.map((m) => m.text), ["2028", "2029"], "ganz grob nur Jahre");
  const apr = tagNummer("2027-04-05");
  assert.deepEqual(texte(6, apr, apr + 14).tage.map((t) => t.text), ["5.", "12."], "Wochen: die Montage");
  assert.deepEqual(texte(30, apr, apr + 3).tage.map((t) => t.text), ["5.", "6.", "7."]);
  assert.deepEqual(texte(50, apr + 4, apr + 7).tage.map((t) => t.text), ["Fr 9.", "Sa 10.", "So 11."]);
  assert.deepEqual(texte(50, apr, apr + 7).enden, [apr + 5]);
});

test("Zoom-Geste: folgt den Fingern, ein Schritt am Mausrad bleibt zahm, hin und zurück hebt sich auf", () => {
  const finger = (n, d) => Array.from({ length: n }).reduce((f) => f * zoomFaktor({ deltaY: d, deltaMode: 0 }), 1);
  assert.ok(Math.abs(finger(23, -3) - 2) < 0.02, "Finger doppelt so weit auseinander = doppelt so groß");
  assert.ok(Math.abs(finger(10, -3) * finger(10, 3) - 1) < 1e-9);
  for (const e of [{ deltaY: -100, deltaMode: 0 }, { deltaY: -120, deltaMode: 0 }, { deltaY: -3, deltaMode: 1 }]) assert.ok(zoomFaktor(e) > 1.2 && zoomFaktor(e) < 1.3);
  assert.equal(zoomFaktor({ deltaY: 0, deltaMode: 0 }), 1);
});

test("Texte zu Zeitraum und Dauer", () => {
  assert.equal(spanne(P("2027-04-05", "2027-04-23")), "5.4. bis 23.4.");
  assert.equal(spanne(P("2027-12-20", "2028-01-14", { ungefaehr: true })), "etwa 20.12.2027 bis 14.1.2028");
  assert.equal(spanne(P("2027-06-18", "2027-06-18"), true), "18.6.2027");
  assert.deepEqual([["2027-04-05", "2027-04-23"], ["2027-04-05", "2027-04-11"], ["2027-04-07", "2027-04-16"], ["2027-04-07", "2027-04-07"]].map((x) => dauerText(...x)), ["3 Wochen", "1 Woche", "10 Tage", "1 Tag"]);
  assert.equal(zeitraumText("2027-04-05", "2027-04-23"), "Mo 5.4. bis Fr 23.4.: 3 Wochen");
});

test("Vorschlag aus einem Zettel: Art und Dauer aus dem Text, beginnt am Montag nach der letzten Phase", () => {
  const v = (t, ph = []) => vorschlag(t, ph, "2026-12-20");
  assert.deepEqual(v("Endproben im\nTheaterhaus, 10 Tage", [P("2027-04-05", "2027-04-23")]), { text: "Endproben im Theaterhaus, 10 Tage", typ: "endprobe", von: "2027-04-26", bis: "2027-05-05", ungefaehr: true });
  assert.deepEqual([v("").typ, v("").von, v("").bis], ["probe", "2026-12-21", "2027-01-01"]);
  assert.equal(dauerText(v("Proben 3 Wochen").von, v("Proben 3 Wochen").bis), "3 Wochen");
  assert.equal(v("Recherche, 2 Monate").typ, "konzept");
  assert.equal(v("Wald statt Bühne").typ, "anderes");
  for (const t of ["Zelt 0 Tage", "999 Monate", "Probebühne suchen"]) assert.ok(v(t).bis >= v(t).von, t);
  const { fehler, phase } = phasePruefen(v("Endproben"));
  assert.deepEqual(fehler, {});
  assert.ok(new Zeitplan().anlegen(phase));
});

test("Fenster prüfen: Name, Datum, Reihenfolge", () => {
  assert.deepEqual(Object.keys(phasePruefen({ text: " ", von: "", bis: "" }).fehler), ["name", "von", "bis"]);
  assert.equal(phasePruefen(P("2027-04-05", "2027-04-05", { typ: "endprobe", text: " " })).phase.text, "Endproben");
  assert.ok(phasePruefen(P("2027-04-05", "2027-04-05", { typ: "anderes", text: " " })).fehler.name);
  assert.match(phasePruefen(P("2027-04-05", "2027-04-04")).fehler.bis, /vor dem Anfang/);
  assert.equal(phasePruefen(P("2027-04-05", "2027-04-05", { text: "  a   b " })).phase.text, "a b");
});

test("Vorschau passt ins Feld; das offene Blatt bekommt den richtigen Kern", () => {
  assert.equal(new Zeitplan().vorschau(), null);
  const o = new OffeneTafeln(async () => {}, () => {}, 1e6), z = o.hole({ org: "o", projekt: "p", blatt: "z" }, undefined, "zeitplan").doc;
  assert.ok(z instanceof Zeitplan);
  for (let i = 1; i < 8; i++) z.anlegen(P(`2027-0${i}-01`, `2027-0${i + 1}-15`));
  o.vergessen(); // sonst hält die Speicher-Uhr den Test offen
  const v = z.vorschau();
  assert.equal(v.k.length, 7);
  assert.ok(v.k.every(([a, x, y, b, h, f]) => a === "farbe" && f === "#b8420f" && x >= 0 && y >= 0 && x + b <= v.b + 0.2 && y + h <= v.h + 0.2));
});
