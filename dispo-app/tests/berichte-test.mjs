// Tests für Proben- und Abendberichte (src/lib/berichte.js). Start: npm test
import assert from "node:assert/strict";
import * as r from "../src/lib/berichte.js";
import * as t from "../src/lib/termine.js";
import * as b from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("berichte.js");

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  d.personen = [
    { id: "lea", rufname: "Lea", name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
    { id: "kim", rufname: "Kim", name: "", abteilungen: ["Technik"], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
    { id: "ole", rufname: "Ole", name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
  ];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: "Ina", person_id: "lea" }, { id: "b2", rolle: "Tom", person_id: "ole" }], gruppen: [] }];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", ...extra });
  d.termine = [
    T("p1", "2027-01-10"),
    T("p2", "2027-01-11", { art: "endprobe", beteiligte: [{ typ: "besetzung", produktion_id: "p" }, { typ: "abteilung", abteilung: "Technik" }] }),
    T("v1", "2027-01-14", { art: "vorstellung", von: "19:30", bis: "21:10" }),
    T("v2", "2027-01-15", { art: "vorstellung", status: "abgesagt" }),
    T("e1", "2027-01-12", { status: "entwurf" }),
    T("x1", "2027-01-12", { art: "besprechung" }),
    T("z1", "2027-02-20", { art: "vorstellung" }),
  ];
  return d;
}
const HEUTE = "2027-01-31";

test("Passende Berichtsart: Probe/Endprobe -> Probenbericht, Vorstellung -> Abendbericht, sonst keiner", () => {
  assert.equal(r.berichtArtFuer({ art: "probe" }), "probe");
  assert.equal(r.berichtArtFuer({ art: "endprobe" }), "probe");
  assert.equal(r.berichtArtFuer({ art: "vorstellung" }), "abend");
  assert.equal(r.berichtArtFuer({ art: "aufbau" }), null);
  const d = beispiel();
  const leer = r.leerBericht("b", d.termine[2]);
  assert.equal(leer.art, "abend");
  assert.equal(leer.beginn, "19:30", "Zeiten aus dem Plan vorausgefüllt");
});

test("Probenbericht prüfen: nur bekannte Personen, kein Grund, leere Punkte fallen weg", () => {
  const d = beispiel();
  const f = {
    ...r.leerBericht("b1", d.termine[0]),
    geprobt: "  Szene 3 und 4  ",
    abwesend: [{ person_id: "lea", wie: "fehlte", grund: "krank" }, { person_id: "lea", wie: "spaeter" }, { person_id: "weg", wie: "fehlte" }, { person_id: "ole", wie: "spaeter" }],
    punkte: [{ id: "a", text: "Requisite Koffer fehlt", erledigt: false }, { id: "b", text: "   " }],
  };
  const { fehler, wert } = r.berichtPruefen(f, d, "2027-01-10T15:00:00Z");
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.abwesend, [{ person_id: "lea", wie: "fehlte" }, { person_id: "ole", wie: "spaeter" }]);
  assert.ok(!JSON.stringify(wert).includes("krank"), "kein Abwesenheitsgrund im Bericht");
  assert.equal(wert.punkte.length, 1);
  assert.equal(wert.geprobt, "Szene 3 und 4");
  assert.equal(wert.geaendert_am, "2027-01-10T15:00:00Z");
  assert.equal(r.berichtKurz(wert), "1 fehlte · 1 kam später · 1 offener Punkt");
});

test("Abendbericht prüfen: Uhrzeiten nur Format (über Mitternacht ok), Pause ganz oder gar nicht, Zahlen", () => {
  const d = beispiel();
  const basis = r.leerBericht("b2", d.termine[2]);
  const gut = r.berichtPruefen({ ...basis, einlass: "19:00", ende: "00:20", zuschauer: "112", rollstuhl: "3" }, d);
  assert.deepEqual(gut.fehler, {});
  assert.equal(gut.wert.zuschauer, 112);
  assert.equal(gut.wert.quelle, "hand");
  assert.equal(r.berichtKurz(gut.wert), "112 Zuschauer:innen");
  const leer = r.berichtPruefen(basis, d);
  assert.deepEqual(leer.fehler, {});
  assert.equal(leer.wert.zuschauer, null, "leer bleibt leer, nicht 0");
  const schlecht = r.berichtPruefen({ ...basis, einlass: "7 Uhr", pause_von: "20:30", zuschauer: "-1", rollstuhl: "2,5" }, d);
  assert.deepEqual(Object.keys(schlecht.fehler).sort(), ["einlass", "pause_bis", "rollstuhl", "zuschauer"]);
  const mehr = r.berichtPruefen({ ...basis, zuschauer: "2", rollstuhl: "5" }, d);
  assert.ok(mehr.fehler.rollstuhl);
  assert.throws(() => r.berichtPruefen({ ...basis, termin_id: "gibtsnicht" }, d), /gibt es nicht/);
  // „Keine Vorkommnisse“ angehakt: Text fällt weg, Haken bleibt gespeichert
  const keine = r.berichtPruefen({ ...basis, keine_vorkommnisse: true, vorkommnisse: "alt" }, d).wert;
  assert.equal(keine.keine_vorkommnisse, true);
  assert.equal(keine.vorkommnisse, "");
  assert.equal(basis.keine_vorkommnisse, false);
  assert.equal(r.berichtPruefen({ ...basis, vorkommnisse: "Lichtpult aus" }, d).wert.keine_vorkommnisse, false);
});

test("Speichern: ein Bericht je Termin; Liste der Seite (vergangen, fest, passend) neueste zuerst", () => {
  let d = beispiel();
  d = r.berichtSetzen(d, r.berichtPruefen({ ...r.leerBericht("a", d.termine[0]), geprobt: "alt" }, d).wert);
  d = r.berichtSetzen(d, r.berichtPruefen({ ...r.leerBericht("b", d.termine[0]), geprobt: "neu" }, d).wert);
  assert.equal(d.berichte.length, 1);
  assert.equal(r.berichtFinden(d, "p1").geprobt, "neu");
  const liste = r.berichtListe(d, { von: "2027-01-01", bis: "2027-03-31", heute: HEUTE });
  assert.deepEqual(liste.map((z) => z.termin.id), ["v1", "p2", "p1"], "keine Entwürfe, Absagen, Besprechungen, Zukunft");
  assert.deepEqual(r.berichtListe(d, { von: "2027-01-01", bis: "2027-03-31", heute: HEUTE, nurFehlende: true }).map((z) => z.termin.id), ["v1", "p2"]);
  assert.deepEqual(r.berichtListe(d, { von: "2027-01-01", bis: "2027-03-31", heute: HEUTE, art: "abend" }).map((z) => z.termin.id), ["v1"]);
});

test("Erwartete Personen: aus den Beteiligten; wer schon im Bericht steht, bleibt", () => {
  const d = beispiel();
  assert.deepEqual(r.erwartete(d, d.termine[1]).map((p) => p.rufname), ["Kim", "Lea", "Ole"]);
  const bericht = { abwesend: [{ person_id: "kim", wie: "fehlte" }] };
  assert.deepEqual(r.erwartete(d, d.termine[0], bericht).map((p) => p.rufname), ["Lea", "Ole", "Kim"]);
});

test("Termin gelöscht -> Bericht weg; Serie: Tage mit Bericht gelten als wichtig", () => {
  let d = beispiel();
  d = r.berichtSetzen(d, r.berichtPruefen(r.leerBericht("a", d.termine[0]), d).wert);
  assert.ok(t.hatBericht(d, "p1"));
  const ohne = t.terminLoeschen(d, "p1");
  assert.equal(ohne.berichte.length, 0);
  // Serie mit Bericht an einem Entwurfs-Tag
  let s = beispiel();
  const vorlage = { ...t.neuerTermin("v", "2027-01-04", "p") };
  s = t.serieAnlegen(s, vorlage, { wochentage: [1], von_datum: "2027-01-04", bis_datum: "2027-01-25" }, b.neueId);
  const tag = s.termine.find((x) => x.serie && x.datum === "2027-01-18");
  s = r.berichtSetzen(s, r.berichtPruefen(r.leerBericht("rb", tag), s).wert);
  const serie = s.serien.at(-1);
  const plan = t.serienPlan(s, serie.id, { ab: "2027-01-11", loeschen: true }, b.neueId);
  assert.ok(plan.wichtig.some((x) => x.id === tag.id), "Entwurf mit Bericht wird genannt");
  assert.equal(plan.daten.berichte.length, 0, "Bericht mit dem Termin entfernt");
  // Ändern ohne Wegfall: Bericht bleibt
  const geaendert = t.serienPlan(s, serie.id, { vorlage: { ...vorlage, titel: "Neu" }, muster: serie.muster, ab: "2027-01-11" }, b.neueId);
  assert.equal(geaendert.daten.berichte.length, 1);
});

test("Ein Bericht behält seine Art; Zuschauer-Summe ohne Abgesagte", () => {
  let d = beispiel();
  d = r.berichtSetzen(d, r.berichtPruefen({ ...r.leerBericht("a", d.termine[2]), zuschauer: "112" }, d).wert);
  d = r.berichtSetzen(d, r.berichtPruefen({ ...r.leerBericht("c", d.termine[3]), zuschauer: "50" }, d).wert);
  assert.deepEqual(r.zuschauerSumme(d, "2027-01-01", "2027-01-31"), { berichte: 1, mitZahl: 1, zuschauer: 112 });
  // Aus der Vorstellung wird eine Probe: Bericht bleibt Abendbericht
  d = t.terminSetzen(d, { ...d.termine[2], art: "probe" });
  assert.equal(r.berichtFinden(d, "v1").art, "abend");
  assert.equal(r.berichtListe(d, { von: "2027-01-01", bis: "2027-01-31", heute: HEUTE, art: "abend" }).length, 2, "auch der abgesagte Termin mit Bericht steht in der Liste");
});

test("Person mit Bericht lässt sich nicht löschen; alte Daten bekommen die Liste", () => {
  let d = beispiel();
  d.termine[0].beteiligte = [];
  d.produktionen[0].besetzung = [];
  assert.deepEqual(b.verweise(d, "personen", "lea"), []);
  d = r.berichtSetzen(d, r.berichtPruefen({ ...r.leerBericht("a", d.termine[0]), abwesend: [{ person_id: "lea", wie: "fehlte" }] }, d).wert);
  assert.deepEqual(b.verweise(d, "personen", "lea"), ["1 Probenbericht (am 10.01.2027)"]);
  assert.throws(() => b.loeschen(d, "personen", "lea"), /archivieren/);
  const alt = neueOrganisation("Alt", "2026-01-01T00:00:00Z", "0.1.0");
  delete alt.berichte;
  assert.deepEqual(normalisieren(alt).berichte, []);
});

console.log(`\n${n} Tests bestanden.`);
