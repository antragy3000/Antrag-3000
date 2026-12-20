// Prüft Termine, Serien, Personen und Räume. Aufruf: npm test
// Serien und Raster rechnet Dispo 3000: Ändert dort jemand etwas, fällt es hier auf.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as t from "../../dispo-app/src/lib/termine.js";
import { raster, zeitstrahl, ziele } from "../../dispo-app/src/lib/plan.js";
import { neueId } from "../src/lib/kennung.js";
import { Leute, wegPruefen } from "../src/lib/leute.js";
import { datenAus, personenVon, phaseVon } from "../src/lib/planung.js";
import { Zeitplan, balken, sauber, verschiebung } from "../src/lib/zeitplan.js";
import { OffeneTafeln } from "../src/lib/offeneTafeln.js";
import { LEUTE, blattAendern, neueOrganisation, projektAnlegen } from "../src/lib/brainstorm.js";

function welt() {
  const leute = new Leute(), plan = new Zeitplan();
  const mira = leute.anlegen("person", "Mira", { aufgabe: "Regie", weg: [{ von: "2027-04-06", bis: "2027-04-07" }] });
  const tarek = leute.anlegen("person", "Tarek"), studio = leute.anlegen("raum", "Studio 1");
  const daten = () => datenAus(plan, leute);
  const aendern = (fn) => plan.uebernehmen(fn(daten()));
  const termin = (datum, mehr = {}) => ({ ...t.neuerTermin(neueId(), datum), raum_id: studio, beteiligte: [{ typ: "person", person_id: mira }, { typ: "person", person_id: tarek }], ...mehr });
  const serie = (von, bis, wochentage = [1, 2, 3, 4, 5], mehr = {}) => aendern((d) => t.serieAnlegen(d, termin(von, mehr), { wochentage, von_datum: von, bis_datum: bis }, neueId));
  const tage = () => plan.termine().map((x) => x.datum).sort();
  return { leute, plan, mira, tarek, studio, daten, aendern, termin, serie, tage };
}

test("Termin anlegen, speichern, wieder öffnen: alles gleich", () => {
  const w = welt(), k = w.termin("2027-04-05", { titel: "Leseprobe", von: "18:00", bis: "00:30" });
  w.aendern((d) => t.terminSetzen(d, k));
  const n = new Zeitplan(w.plan.inhalt());
  assert.deepEqual(n.termine(), w.plan.termine());
  const { id, ...rest } = n.termine()[0];
  assert.deepEqual(rest, { art: "termin", typ: "probe", text: "Leseprobe", von: "18:00", bis: "00:30", raum: w.studio, wer: [w.mira, w.tarek], datum: "2027-04-05", serie: null });
  assert.deepEqual(w.daten().termine[0], k, "hin und zurück unverändert, sonst läuft Dispos Rechnung falsch");
  assert.deepEqual(n.phasen(), [], "Termine stehen nicht zwischen den Phasen");
});

test("Prüfung: kaputte Termine und Serien fallen weg", () => {
  const gut = { art: "termin", typ: "probe", datum: "2027-04-05", von: "10:00", bis: "14:00" };
  assert.deepEqual(sauber({ ...gut, raum: "quatsch", wer: ["x", 3, "a".repeat(16), "a".repeat(16)], serie: { id: 1 } }), { ...gut, text: "", raum: "", wer: ["a".repeat(16)], serie: null });
  for (const schlecht of [{ typ: "party" }, { datum: "2027-02-30" }, { von: "25:00" }, { bis: "10:00" }, { bis: undefined }]) assert.equal(sauber({ ...gut, ...schlecht }), null);
  assert.equal(sauber({ art: "serie", vorlage: gut, muster: { wochentage: [], von_datum: "2027-04-05", bis_datum: "2027-04-09" } }), null);
  assert.equal(sauber({ art: "serie", vorlage: {}, muster: { wochentage: [1], von_datum: "2027-04-05", bis_datum: "2027-04-09" } }), null);
});

test("Serie: anlegen, ab einem Tag ändern, einen Tag und den Rest löschen", () => {
  const w = welt();
  w.serie("2027-04-05", "2027-04-23");
  assert.equal(w.plan.termine().length, 15);
  const am = (d) => w.daten().termine.find((x) => x.datum === d);
  // Einen Tag eigens ändern, dann die Serie ab der zweiten Woche später beginnen lassen.
  w.aendern((d) => t.terminSetzen(d, { ...am("2027-04-13"), raum_id: null }));
  const s = w.daten().serien[0];
  w.aendern((d) => t.serienPlan(d, s.id, { vorlage: { ...am("2027-04-12"), von: "11:00", bis: "15:00" }, muster: s.muster, ab: "2027-04-12" }, neueId).daten);
  assert.deepEqual(["2027-04-09", "2027-04-12", "2027-04-13"].map((d) => [am(d).von, am(d).raum_id]), [["10:00", w.studio], ["11:00", w.studio], ["11:00", null]]);
  assert.equal(w.plan.serien().length, 2);
  w.plan.zurueck();
  assert.deepEqual([w.plan.serien().length, am("2027-04-12").von], [1, "10:00"], "ein Schritt zurück nimmt alles zurück");
  w.aendern((d) => t.terminLoeschen(d, am("2027-04-07").id));
  assert.deepEqual(w.plan.serien()[0].ausnahmen, ["2027-04-07"]);
  w.aendern((d) => t.serienPlan(d, s.id, { ab: "2027-04-12", loeschen: true }, neueId).daten);
  assert.deepEqual(w.tage(), ["2027-04-05", "2027-04-06", "2027-04-08", "2027-04-09"]);
});

test("Speichern ohne Änderung ist kein Schritt zurück", () => {
  const w = welt();
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-05")));
  w.aendern((d) => ({ ...d, termine: d.termine.map((x) => JSON.parse(JSON.stringify(x))) }));
  w.plan.zurueck();
  assert.equal(w.plan.termine().length, 0);
});

test("Phase verschieben nimmt ihre Termine mit, ein Schritt zurück", () => {
  const w = welt();
  const a = w.plan.anlegen({ text: "Proben", typ: "probe", von: "2027-04-05", bis: "2027-04-23" });
  w.plan.anlegen({ text: "Endproben", typ: "endprobe", von: "2027-04-19", bis: "2027-04-30" });
  w.serie("2027-04-05", "2027-04-23");
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-21", { art: "aufbau" })));
  const mit = w.plan.termineZu(a);
  assert.equal(mit.length, 15, "der Aufbau gehört zu den Endproben");
  w.plan.phaseSetzen(a, { von: "2027-04-12", bis: "2027-04-30" }, mit);
  assert.deepEqual([w.tage()[0], w.tage().at(-1), w.plan.termine().length], ["2027-04-12", "2027-04-30", 16]);
  assert.deepEqual(w.plan.serien()[0].muster, { wochentage: [1, 2, 3, 4, 5], von_datum: "2027-04-12", bis_datum: "2027-04-30" });
  assert.deepEqual(w.plan.serien()[0].ausnahmen, []);
  w.plan.zurueck();
  assert.deepEqual([w.tage()[0], w.plan.karte(a).von], ["2027-04-05", "2027-04-05"]);
  w.plan.phaseSetzen(a, { bis: "2027-04-30" }, mit); // nur länger: Termine bleiben
  assert.equal(w.tage()[0], "2027-04-05");
  assert.equal(verschiebung({ von: "2027-04-05", bis: "2027-04-23" }, { von: "2027-04-04", bis: "2027-04-22" }), -1);
});

test("Wandert nur ein Teil einer Serie mit, wird er eine eigene Serie", () => {
  const w = welt();
  const a = w.plan.anlegen({ text: "Woche 2", typ: "probe", von: "2027-04-12", bis: "2027-04-16" });
  w.serie("2027-04-05", "2027-04-23");
  w.aendern((d) => t.terminLoeschen(d, d.termine.find((x) => x.datum === "2027-04-14").id));
  w.plan.phaseSetzen(a, { von: "2027-04-25", bis: "2027-04-29" }, w.plan.termineZu(a)); // 13 Tage: Mo wird So
  const s = w.plan.serien().sort((x, y) => x.muster.von_datum.localeCompare(y.muster.von_datum));
  assert.equal(s.length, 2);
  assert.deepEqual(s[0].ausnahmen, ["2027-04-12", "2027-04-13", "2027-04-14", "2027-04-15", "2027-04-16"]);
  assert.deepEqual(s[1], { ...s[1], muster: { wochentage: [1, 2, 3, 4, 7], von_datum: "2027-04-25", bis_datum: "2027-04-29" }, ausnahmen: ["2027-04-27"] });
  // Jeder Tag der beiden Serien ist genau einmal da: Ein späteres Ändern legt nichts doppelt an.
  for (const x of w.daten().serien) {
    const r = t.serienPlan(w.daten(), x.id, { vorlage: x.vorlage, muster: x.muster, ab: x.muster.von_datum }, neueId);
    assert.deepEqual([r.neu, r.entfallen.length, r.geaendert.length], [0, 0, 0]);
  }
});

test("phaseVon: passende Art vor kürzerer Phase, außerhalb keine", () => {
  const p = [{ id: "a", typ: "konzept", von: "2027-04-01", bis: "2027-04-30" }, { id: "b", typ: "probe", von: "2027-04-05", bis: "2027-04-23" }, { id: "c", typ: "vorstellung", von: "2027-04-20", bis: "2027-04-22" }];
  assert.deepEqual(["probe", "vorstellung", "besprechung", "reise"].map((art) => phaseVon(p, art, "2027-04-21").id), ["b", "c", "a", "c"]);
  assert.equal(phaseVon(p, "probe", "2027-05-01"), null);
  assert.equal(phaseVon(p, "vorstellung", "2027-04-12"), null, "Proben verschieben verlegt keine Premiere");
});

test("Dispos Wochenraster und Zeitstrahl kommen mit unseren Daten zurecht", () => {
  const w = welt();
  w.serie("2027-04-05", "2027-04-09");
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-09", { art: "vorstellung", von: "20:00", bis: "01:00", raum_id: null })));
  const r = raster(w.daten(), "2027-04-05", "raeume");
  assert.deepEqual(r.zeilen.map((z) => [z.titel, z.zellen.map((c) => c.length).join("")]), [["Studio 1", "1111100"], ["Ohne Raum", "0000100"]]);
  assert.equal(r.zeilen[1].fortsetzungen[5].length, 1);
  assert.equal(ziele(r).filter((z) => z.id).length, 7);
  assert.deepEqual(zeitstrahl(w.daten(), "2027-04-05").spalten.map((s) => s.length), [1, 1, 1, 1, 2, 1, 0]);
  const p = raster(w.daten(), "2027-04-05", "personen").zeilen[0];
  assert.deepEqual([p.titel, p.sperren.map((s) => s.length).join("")], ["Mira", "0110000"]);
  assert.deepEqual(w.plan.vorstellungstage(), [{ datum: "2027-04-09", anzahl: 1 }]);
  assert.equal(w.plan.vorschau().k.length, 1);
});

test("Phasen als Balken über der Woche: Überschneidung, Ränder, freie Zeile", () => {
  const ph = (id, von, bis) => ({ id, von, bis });
  const b = balken([ph("a", "2027-03-01", "2027-04-07"), ph("b", "2027-04-07", "2027-04-09"), ph("c", "2027-04-08", "2027-05-01"), ph("d", "2027-04-12", "2027-04-13"), ph("e", "2027-04-01", "2027-04-04")], "2027-04-05");
  assert.equal(b.zeilen, 2);
  assert.deepEqual(b.liste.map((x) => [x.phase.id, x.s, x.e, x.zeile, x.vorher, x.nachher]), [["a", 0, 2, 0, true, false], ["b", 2, 4, 1, false, false], ["c", 3, 6, 0, false, true]]);
  assert.deepEqual(balken([], "2027-04-05"), { zeilen: 0, liste: [] });
});

test("Personen und Räume: Namen einmalig, Löschen lässt sich zurücknehmen", () => {
  const w = welt();
  assert.throws(() => w.leute.anlegen("person", " mira "), /gibt es schon/);
  assert.throws(() => w.leute.anlegen("raum", ""), /Namen/);
  w.leute.anlegen("raum", "Mira"); // Raum und Person dürfen gleich heißen
  assert.equal(w.leute.pruefen("person", "Mira", w.mira).fehler, "");
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-05")));
  w.leute.loeschen(w.mira);
  const x = () => personenVon(w.daten(), w.daten().termine[0]).map((p) => p.rufname);
  assert.deepEqual(x(), ["Tarek"]);
  w.leute.zurueck();
  assert.deepEqual(x(), ["Mira", "Tarek"]);
  w.leute.setzen(w.mira, { text: "Mira K.", aufgabe: "", weg: [{ von: "2027-05-02", bis: "2027-05-01" }, { von: "2027-05-03", bis: "2027-05-03" }] });
  assert.deepEqual(w.leute.karte(w.mira), { id: w.mira, art: "person", text: "Mira K.", aufgabe: "", weg: [{ von: "2027-05-03", bis: "2027-05-03" }] });
  assert.deepEqual(new Leute(w.leute.inhalt()).personen(), w.leute.personen());
  assert.deepEqual(wegPruefen([{ von: "2027-05-03", bis: "" }, { von: "", bis: "" }]), { fehler: "", weg: [{ von: "2027-05-03", bis: "2027-05-03" }] });
  assert.match(wegPruefen([{ von: "2027-05-03", bis: "2027-05-01" }]).fehler, /vor dem Anfang/);
  assert.match(wegPruefen([{ von: "", bis: "2027-05-01" }]).fehler, /prüfe/);
});

test("Personen und Räume liegen am Projekt, jedes Projekt hat seine eigenen", async () => {
  let d = projektAnlegen(neueOrganisation("Org", "x", "0"), "Eins", "buehne", "x").daten;
  d = projektAnlegen(d, "Zwei", "buehne", "x").daten;
  const [a, b] = d.projekte.map((p) => p.id);
  const o = new OffeneTafeln(async (ort, stand) => void (d = blattAendern(d, ort.projekt, ort.blatt, stand, "y")), () => {}, 1e6);
  const eins = o.hole({ org: "o", projekt: a, blatt: LEUTE }, undefined, LEUTE);
  assert.notEqual(o.hole({ org: "o", projekt: b, blatt: LEUTE }, undefined, LEUTE), eins);
  eins.doc.anlegen("person", "Mira");
  await o.alleSichern();
  o.vergessen();
  assert.equal(new Leute(d.projekte[0].leute.inhalt).personen()[0].text, "Mira");
  assert.equal(d.projekte[1].leute, undefined);
  assert.equal(d.projekte[0].blaetter.length, 3);
});

// ---- Warnungen (B4c): Dispos konflikte.js, „bewusst so“ im Zeitplan ----
import * as k from "../../dispo-app/src/lib/konflikte.js";
import { mitWarnung, warnungen, warnungenEntwurf } from "../src/lib/planung.js";

test("Warnungen: Doppelbelegung, Raum doppelt und „nicht da“ kommen an", () => {
  const w = welt();
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-06", { titel: "Probe A" })));
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-06", { titel: "Probe B", von: "12:00", bis: "15:00" })));
  const arten = warnungen(w.daten()).map((x) => x.art);
  assert.equal(arten.filter((a) => a === "person").length, 1, "eine Warnung je Terminpaar, Mira und Tarek darin");
  assert.equal(arten.filter((a) => a === "raum").length, 1);
  assert.equal(arten.filter((a) => a === "sperre").length, 2, "Mira ist am 6.4. nicht da, in beiden Terminen");
  assert.ok(warnungen(w.daten()).some((x) => x.art === "sperre" && /^Mira kann vom Di 06\.04\.2027 bis Mi 07\.04\.2027 nicht, ist aber bei „Probe A“/.test(x.text)));
});

test("Warnungen: Ruhezeit, langer Tag und kein freier Tag lässt Brainstorm weg, Dispo rechnet sie", () => {
  const w = welt();
  const nurTarek = { beteiligte: [{ typ: "person", person_id: w.tarek }] };
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-05-03", { ...nurTarek, von: "09:00", bis: "23:00" })));
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-05-04", { ...nurTarek, von: "06:00", bis: "08:00" })));
  w.serie("2027-05-05", "2027-05-11", [1, 2, 3, 4, 5, 6, 7], nurTarek);
  const dispo = new Set(k.konflikte(w.daten()).map((x) => x.art)), hier = new Set(warnungen(w.daten()).map((x) => x.art));
  for (const a of ["lang", "ruhe", "frei"]) assert.ok(dispo.has(a) && !hier.has(a), a);
  const neu = w.termin("2027-05-12", nurTarek);
  assert.deepEqual(warnungenEntwurf(w.daten(), neu), [], "auch nicht im Termin-Fenster");
  assert.equal(mitWarnung(w.daten(), w.plan.termine().map((x) => x.id)), 0, "und nicht bei Serien");
});

test("„Bewusst so“: gespeichert, nach dem Öffnen noch da, Strg+Z und Zurücknehmen", () => {
  const w = welt();
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-06")));
  const sperre = () => k.konflikte(w.daten()).filter((x) => x.art === "sperre");
  assert.equal(k.offene(sperre()).length, 1);
  w.aendern((d) => k.quittieren(d, sperre()[0], "mit Mira abgesprochen", "2026-12-20"));
  assert.equal(k.offene(sperre()).length, 0);
  assert.deepEqual(sperre()[0].quittung, { grund: "mit Mira abgesprochen", am: "2026-12-20" });
  assert.equal(new Zeitplan(w.plan.inhalt()).quittungen().length, 1, "steht im gespeicherten Zeitplan");
  assert.equal(w.plan.termine().length, 1, "Termine bleiben, wie sie sind");
  w.plan.zurueck();
  assert.equal(k.offene(sperre()).length, 1, "Strg+Z nimmt die Bestätigung zurück");
  w.plan.vor();
  w.aendern((d) => k.quittungAufheben(d, sperre()[0].schluessel));
  assert.equal(w.plan.quittungen().length, 0);
});

test("„Bewusst so“ bleibt, solange es nicht schlimmer wird", () => {
  const w = welt(), x = w.termin("2027-04-06", { beteiligte: [{ typ: "person", person_id: w.tarek }] });
  w.aendern((d) => t.terminSetzen(d, x));
  w.aendern((d) => t.terminSetzen(d, { ...w.termin("2027-04-06", { beteiligte: [{ typ: "person", person_id: w.tarek }] }), raum_id: null, von: "13:00", bis: "15:00" }));
  const doppelt = () => k.konflikte(w.daten()).find((y) => y.art === "person");
  w.aendern((d) => k.quittieren(d, doppelt(), "", "2026-12-20"));
  assert.equal(doppelt().quittung?.grund, "");
  w.aendern((d) => t.terminSetzen(d, { ...x, bis: "18:00" }));
  assert.equal(doppelt().quittung, null, "mehr Überschneidung: wieder offen");
  assert.equal(doppelt().schlimmer, true);
});

test("Prüfung: kaputte Bestätigungen fallen weg, doppelte „nicht da“ geben keine doppelten Warnungen", () => {
  assert.equal(sauber({ art: "quittung", schluessel: "", wert: 1 }), null);
  assert.equal(sauber({ art: "quittung", schluessel: "x", wert: "viel" }), null);
  assert.deepEqual(sauber({ art: "quittung", schluessel: "x", wert: 3, grund: "g".repeat(400), am: "gestern" }), { art: "quittung", text: "", schluessel: "x", grund: "g".repeat(300), wert: 3, am: "" });
  const w = welt();
  w.leute.setzen(w.mira, { weg: [{ von: "2027-04-06", bis: "2027-04-06" }, { von: "2027-04-06", bis: "2027-04-06" }] });
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-06")));
  const s = k.konflikte(w.daten()).map((x) => x.schluessel);
  assert.equal(new Set(s).size, s.length);
});

// ---- Varianten (B4c) ----
import { kennzahlen } from "../src/lib/planung.js";
import { variantenName } from "../src/lib/zeitplan.js";

function mitPlan() {
  const w = welt();
  w.plan.anlegen({ text: "Proben", typ: "probe", von: "2027-04-05", bis: "2027-04-30", ungefaehr: false });
  w.serie("2027-04-05", "2027-04-09");
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-06", { art: "vorstellung", titel: "Premiere", von: "19:30", bis: "22:00" })));
  return w;
}

test("Variante dazu: Bisheriges wird A, B ist eine unabhängige Kopie", () => {
  const w = mitPlan(), vorher = w.plan.termine().map((x) => x.id).sort();
  assert.deepEqual(w.plan.varianten(), []);
  assert.ok(w.plan.termine().every((x) => !("v" in x)), "ohne Varianten kein v, alte Pläne bleiben, wie sie sind");
  const b = w.plan.varianteDazu("Premiere im September");
  const [va, vb] = w.plan.varianten();
  assert.equal(vb.id, b);
  assert.deepEqual([variantenName(va, 0), variantenName(vb, 1)], ["Variante A", "B: Premiere im September"]);
  assert.equal(w.plan.aktiveVariante(), va.id, "gewählt bleibt, was vorher da war");
  assert.deepEqual(w.plan.termine().map((x) => x.id).sort(), vorher, "A behält die alten Kennungen");
  const tb = w.plan.termine(b), sb = w.plan.serien(b);
  assert.equal(tb.length, 6);
  assert.ok(tb.every((x) => !vorher.includes(x.id)), "B hat eigene Kennungen");
  assert.ok(tb.filter((x) => x.serie).every((x) => x.serie.id === sb[0].id), "Termine zeigen auf die kopierte Serie");
  assert.equal(w.plan.phasen(b)[0].text, "Proben");
  // In B ändern: A bleibt.
  w.plan.variante = b;
  w.aendern((d) => t.terminLoeschen(d, d.termine.find((x) => x.art === "vorstellung").id));
  w.plan.anlegen({ text: "Endproben", typ: "endprobe", von: "2027-09-01", bis: "2027-09-10", ungefaehr: false });
  assert.deepEqual([w.plan.termine().length, w.plan.phasen().length], [5, 2]);
  w.plan.variante = va.id;
  assert.deepEqual([w.plan.termine().length, w.plan.phasen().length], [6, 1]);
  // Gespeichert und wieder geöffnet: alles noch so.
  const n = new Zeitplan(w.plan.inhalt());
  assert.deepEqual(n.varianten().map((x) => x.text), ["", "Premiere im September"]);
  assert.deepEqual([n.termine().length, n.termine(b).length, n.phasen(b).length], [6, 5, 2]);
});

test("Variante: leer anfangen, Strg+Z, löschen, die letzte bleibt", () => {
  const w = mitPlan(), alle = w.plan.termine().length;
  const b = w.plan.varianteDazu("Leer", { leer: true });
  assert.deepEqual([w.plan.termine(b).length, w.plan.phasen(b).length], [0, 0]);
  w.plan.zurueck();
  assert.deepEqual(w.plan.varianten(), [], "ein Schritt: auch Variante A ist wieder weg");
  assert.ok(w.plan.termine().every((x) => !("v" in x)));
  w.plan.vor();
  assert.equal(w.plan.varianten().length, 2);
  const c = w.plan.varianteDazu("C", { von: b });
  assert.equal(w.plan.varianten().length, 3);
  w.plan.varianteLoeschen(w.plan.varianten()[0].id);
  assert.deepEqual(w.plan.varianten().map((x) => x.text), ["Leer", "C"]);
  assert.equal(w.plan.termine().length, 0, "A ist samt Terminen weg, jetzt ist B die erste");
  w.plan.varianteLoeschen(c);
  w.plan.varianteLoeschen(b);
  assert.equal(w.plan.varianten().length, 1, "die letzte bleibt");
  w.plan.zurueck();
  w.plan.zurueck();
  assert.equal(w.plan.termine(w.plan.varianten()[0].id).length, alle, "Strg+Z holt A samt Terminen zurück");
});

test("Variante: „bewusst so“ wandert mit, Warnungen je Variante", () => {
  const w = welt();
  w.aendern((d) => t.terminSetzen(d, w.termin("2027-04-06")));
  const sperre = () => warnungen(w.daten()).filter((x) => x.art === "sperre");
  w.aendern((d) => k.quittieren(d, sperre()[0], "abgesprochen", "2026-12-20"));
  const b = w.plan.varianteDazu("B");
  w.plan.variante = b;
  assert.equal(sperre().length, 1);
  assert.equal(sperre()[0].quittung?.grund, "abgesprochen", "die Kopie ist auch bestätigt");
  w.aendern((d) => k.quittungAufheben(d, sperre()[0].schluessel));
  w.plan.variante = null;
  assert.equal(sperre()[0].quittung?.grund, "abgesprochen", "in A bleibt die Bestätigung");
});

test("Variante: Prüfung, unbekannte Kennung zählt zur ersten, Kennzahlen", () => {
  assert.deepEqual(sauber({ art: "variante", text: "x".repeat(200), nr: -1, dafuer: 3 }), { art: "variante", text: "x".repeat(120), nr: 0, dafuer: "3", dagegen: "" });
  assert.equal(sauber({ art: "phase", von: "2027-01-01", bis: "2027-01-02", v: "kaputt" }).v, undefined);
  const w = mitPlan();
  w.plan.varianteDazu("B", { leer: true });
  const a = w.plan.varianten()[0].id, x = w.plan.termine()[0].id;
  w.plan.aendern({ [x]: { v: "a".repeat(16) } });
  assert.ok(w.plan.termine(a).some((y) => y.id === x), "verirrter Termin landet in A statt zu verschwinden");
  assert.deepEqual(kennzahlen(w.plan, w.leute, a), { von: "2027-04-05", bis: "2027-04-30", premiere: "2027-04-06", probentage: 5, vorstellungen: 1, termine: 6, warnungen: kennzahlen(w.plan, w.leute, a).warnungen });
  assert.ok(kennzahlen(w.plan, w.leute, a).warnungen > 0, "Mira ist am 6. und 7. nicht da");
  assert.deepEqual(kennzahlen(w.plan, w.leute, w.plan.varianten()[1].id), { von: "", bis: "", premiere: "", probentage: 0, vorstellungen: 0, termine: 0, warnungen: 0 });
});
