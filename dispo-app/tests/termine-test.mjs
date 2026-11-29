// Tests für Termine (src/lib/termine.js). Start: npm test
import assert from "node:assert/strict";
import * as t from "../src/lib/termine.js";
import * as b from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { stufe3Paket, stufe2Paket } from "../src/lib/stufen.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

// Beispiel-Bestand: eine Produktion mit Besetzung und Gruppe, Personen in Abteilungen.
function beispiel() {
  const d = neueOrganisation("Test", "2026-11-28T10:00:00.000Z", "0.2.0");
  d.personen = [
    { id: "lea", rufname: "Lea", abteilungen: ["Ensemble"] },
    { id: "kim", rufname: "Kim", abteilungen: ["Ensemble", "Technik"] },
    { id: "tom", rufname: "Tom", abteilungen: ["Technik"] },
    { id: "alt", rufname: "Alt", abteilungen: ["Technik"], archiviert: true },
  ];
  d.spielstaetten = [
    { id: "s", name: "Halle Nord", raeume: [{ id: "r1", name: "Probebühne 2" }, { id: "r2", name: "Lager", archiviert: true }] },
    { id: "s2", name: "Alte Halle", archiviert: true, raeume: [{ id: "r3", name: "Saal" }] },
  ];
  d.produktionen = [
    {
      id: "p",
      titel: "Salz im Wind",
      besetzung: [
        { id: "b1", rolle: "Ina", person_id: "lea" },
        { id: "b2", rolle: "Ole", person_id: "kim" },
        { id: "b3", rolle: "Chor", person_id: null },
      ],
      gruppen: [{ id: "g3", name: "Szene 3", rollen: ["b1", "b3"] }],
    },
  ];
  return d;
}

console.log("termine.js");

test("Datum: Wochentag und Tage zählen über Sommerzeit und Jahreswechsel", () => {
  assert.equal(t.wochentag("2027-01-12"), 2); // Dienstag
  assert.equal(t.wochentag("2027-01-17"), 7); // Sonntag
  assert.equal(t.tagPlus("2027-03-27", 1), "2027-03-28"); // Sommerzeit-Beginn
  assert.equal(t.tagPlus("2027-03-28", 1), "2027-03-29");
  assert.equal(t.tagPlus("2027-10-30", 2), "2027-11-01"); // Sommerzeit-Ende 31.10.
  assert.equal(t.tagPlus("2026-12-31", 1), "2027-01-01");
  assert.equal(t.tagPlus("2028-02-28", 1), "2028-02-29");
  assert.equal(t.tagText("2027-01-12"), "Di 12.01.2027");
});

test("Uhrzeit: nur 00:00 bis 23:59", () => {
  assert.ok(t.zeitGueltig("00:00"));
  assert.ok(t.zeitGueltig("23:59"));
  assert.ok(!t.zeitGueltig("24:00"));
  assert.ok(!t.zeitGueltig("9:00"));
  assert.ok(!t.zeitGueltig(""));
});

test("Zeitspanne: Ende vor Beginn heißt Folgetag", () => {
  const a = t.zeitspanne({ datum: "2027-01-12", von: "10:00", bis: "14:00" });
  assert.equal(a.ende - a.beginn, 240);
  const nacht = { datum: "2027-01-12", von: "20:00", bis: "00:30" };
  const b = t.zeitspanne(nacht);
  assert.equal(b.ende - b.beginn, 270);
  assert.ok(t.ueberNacht(nacht));
  assert.equal(t.zeitText(nacht), "20:00–00:30 (+1 Tag)");
  const morgen = t.zeitspanne({ datum: "2027-01-13", von: "10:00", bis: "12:00" });
  assert.equal(morgen.beginn - b.ende, 9 * 60 + 30);
});

test("Prüfen: Datum und Zeiten Pflicht, Beginn ≠ Ende", () => {
  const d = beispiel();
  const f = t.terminPruefen({ id: "x", datum: "", von: "", bis: "" }, d).fehler;
  assert.deepEqual(Object.keys(f).sort(), ["bis", "datum", "von"]);
  assert.ok(t.terminPruefen({ id: "x", datum: "2027-01-12", von: "10:00", bis: "10:00" }, d).fehler.bis);
  assert.deepEqual(t.terminPruefen({ id: "x", datum: "2027-01-12", von: "20:00", bis: "00:30" }, d).fehler, {});
});

test("Prüfen: unbekannte Verweise und Werte werden still richtig gestellt", () => {
  const d = beispiel();
  const { fehler, wert } = t.terminPruefen(
    {
      id: "x",
      art: "unsinn",
      status: "geheim",
      titel: "  Szene  4–6 ",
      datum: "2027-01-12",
      von: "10:00",
      bis: "14:00",
      produktion_id: "gibtsnicht",
      raum_id: "r2", // archiviert, aber vorhanden -> bleibt
      beteiligte: [
        { typ: "besetzung", produktion_id: "p" },
        { typ: "besetzung", produktion_id: "p" },
        { typ: "gruppe", produktion_id: "p", gruppe_id: "weg" },
        { typ: "abteilung", abteilung: "Hacker" },
        { typ: "person", person_id: "tom" },
        { typ: "person", person_id: "niemand" },
      ],
      hinweis: " Probenkleidung \n\n mitbringen ",
    },
    d,
  );
  assert.deepEqual(fehler, {});
  assert.equal(wert.art, "probe");
  assert.equal(wert.status, "entwurf");
  assert.equal(wert.titel, "Szene 4–6");
  assert.equal(wert.produktion_id, null);
  assert.equal(wert.raum_id, "r2");
  assert.deepEqual(wert.beteiligte, [{ typ: "besetzung", produktion_id: "p" }, { typ: "person", person_id: "tom" }]);
  assert.equal(wert.hinweis, "Probenkleidung\nmitbringen");
  assert.equal(wert.serie, null);
});

test("Beteiligte auflösen: Besetzung, Gruppe, Abteilung, Person – ohne Doppelte", () => {
  const d = beispiel();
  const ganz = t.beteiligteAufloesen(d, [{ typ: "besetzung", produktion_id: "p" }]);
  assert.deepEqual(ganz.personen.map((p) => p.rufname), ["Kim", "Lea"]);
  assert.deepEqual(ganz.offen, ["Chor („Salz im Wind“)"]);
  const szene = t.beteiligteAufloesen(d, [{ typ: "gruppe", produktion_id: "p", gruppe_id: "g3" }]);
  assert.deepEqual(szene.personen.map((p) => p.rufname), ["Lea"]);
  assert.equal(szene.offen.length, 1);
  // Technik: archivierte Person nicht; Kim kommt trotz zwei Wegen nur einmal
  const mix = t.beteiligteAufloesen(d, [{ typ: "abteilung", abteilung: "Technik" }, { typ: "besetzung", produktion_id: "p" }]);
  assert.deepEqual(mix.personen.map((p) => p.rufname), ["Kim", "Lea", "Tom"]);
  // ausdrücklich gewählt: bleibt, auch archiviert
  assert.deepEqual(t.beteiligteAufloesen(d, [{ typ: "person", person_id: "alt" }]).personen.map((p) => p.rufname), ["Alt"]);
});

test("Beteiligte ziehen mit, wenn sich die Besetzung ändert", () => {
  const d = beispiel();
  const beteiligte = [{ typ: "gruppe", produktion_id: "p", gruppe_id: "g3" }];
  d.produktionen[0].besetzung[2].person_id = "tom"; // Chor jetzt besetzt
  const r = t.beteiligteAufloesen(d, beteiligte);
  assert.deepEqual(r.personen.map((p) => p.rufname), ["Lea", "Tom"]);
  assert.deepEqual(r.offen, []);
});

test("Auswahl: gewählte Produktion vorn, schon gewählte und archivierte fehlen", () => {
  const d = beispiel();
  const g = t.beteiligteAuswahl(d, "p", [{ typ: "person", person_id: "lea" }]);
  assert.equal(g[0].gruppe, "Produktion „Salz im Wind“");
  assert.deepEqual(g[0].optionen.map((o) => o.text), ["Ganze Besetzung „Salz im Wind“", "Szene 3 („Salz im Wind“)"]);
  const leute = g.find((x) => x.gruppe === "Einzelne Personen").optionen.map((o) => o.text);
  assert.deepEqual(leute, ["Kim", "Tom"]);
  assert.ok(!t.beteiligteAuswahl(d, null).some((x) => x.gruppe.startsWith("Produktion")));
});

test("Räume: nach Spielstätte, archivierte nur wenn schon benutzt", () => {
  const d = beispiel();
  assert.deepEqual(t.raumAuswahl(d).map((s) => [s.name, s.raeume.map((r) => r.id)]), [["Halle Nord", ["r1"]]]);
  assert.deepEqual(t.raumAuswahl(d, "r3").map((s) => s.name), ["Alte Halle", "Halle Nord"]);
  assert.equal(t.raumText(d, "r1"), "Probebühne 2 · Halle Nord");
  assert.equal(t.raumText(d, "weg"), "");
});

test("Setzen, Ersetzen, Löschen ändern die alten Daten nicht", () => {
  const d0 = beispiel();
  const termin = t.neuerTermin("t1", "2027-01-12", "p");
  assert.deepEqual(termin.beteiligte, [{ typ: "besetzung", produktion_id: "p" }]);
  const d1 = t.terminSetzen(d0, termin);
  const d2 = t.terminSetzen(d1, { ...termin, status: "fest" });
  assert.equal(d0.termine.length, 0);
  assert.equal(d1.termine[0].status, "entwurf");
  assert.equal(d2.termine.length, 1);
  assert.equal(d2.termine[0].status, "fest");
  assert.equal(t.terminLoeschen(d2, "t1").termine.length, 0);
  assert.throws(() => t.terminLoeschen(d0, "t1"), /gibt es nicht/);
});

test("Liste: nach Tagen gruppiert und sortiert, Filter nach Zeitraum und ab-Tag", () => {
  const termine = [
    { id: "c", datum: "2027-01-13", von: "10:00", bis: "12:00" },
    { id: "b", datum: "2027-01-12", von: "14:00", bis: "16:00" },
    { id: "a", datum: "2027-01-12", von: "10:00", bis: "12:00" },
    { id: "d", datum: "2027-02-01", von: "10:00", bis: "12:00" },
  ];
  const tage = t.nachTagen(termine, { von: "2027-01-01", bis: "2027-01-31" });
  assert.deepEqual(tage.map((x) => [x.datum, x.termine.map((y) => y.id)]), [["2027-01-12", ["a", "b"]], ["2027-01-13", ["c"]]]);
  assert.equal(t.nachTagen(termine, { ab: "2027-01-13" }).length, 2);
});

test("Titel und Namen kurz", () => {
  const d = beispiel();
  assert.equal(t.terminTitel(d, { art: "probe", titel: "", produktion_id: "p" }), "Probe · Salz im Wind");
  assert.equal(t.terminTitel(d, { art: "reise", titel: "Zug nach Basel", produktion_id: null }), "Zug nach Basel");
  const p = ["A", "B", "C", "D", "E", "F"].map((r) => ({ rufname: r }));
  assert.equal(t.namenKurz(p), "A, B, C, D und 2 weitere");
  assert.equal(t.namenKurz(p.slice(0, 2)), "A, B");
});

console.log("\nSerien");

let zaehler = 0;
const neueId = () => `id${++zaehler}`;
const vorlage = (extra = {}) => ({ art: "probe", titel: "", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status: "entwurf", beteiligte: [{ typ: "besetzung", produktion_id: "p" }], hinweis: "", notiz: "", ...extra });
const moFr = { wochentage: [1, 2, 3, 4, 5], von_datum: "2027-01-11", bis_datum: "2027-01-29" };
function mitSerie() {
  zaehler = 0;
  return t.serieAnlegen(beispiel(), vorlage(), moFr, neueId);
}
const tageVon = (d, id) => d.termine.filter((x) => x.serie?.id === id).map((x) => x.serie.tag).sort();

test("Muster: Tage nur an gewählten Wochentagen, auch über die Zeitumstellung", () => {
  assert.equal(t.serienTage(moFr).length, 15);
  const sommer = t.serienTage({ wochentage: [7], von_datum: "2027-03-21", bis_datum: "2027-04-04" });
  assert.deepEqual(sommer, ["2027-03-21", "2027-03-28", "2027-04-04"]);
  const herbst = t.serienTage({ wochentage: [7], von_datum: "2027-10-24", bis_datum: "2027-11-07" });
  assert.deepEqual(herbst, ["2027-10-24", "2027-10-31", "2027-11-07"]);
  assert.equal(t.wochentageText([1, 2, 3, 4, 5]), "Mo–Fr");
  assert.equal(t.wochentageText([1, 3, 5]), "Mo, Mi, Fr");
  assert.equal(t.wochentageText([1, 2, 4, 5, 6, 7]), "Mo, Di, Do–So");
});

test("Muster prüfen: Wochentag Pflicht, Ende nicht vor Anfang, nicht zu lang", () => {
  assert.ok(t.musterPruefen({ wochentage: [], von_datum: "2027-01-11", bis_datum: "2027-01-29" }).fehler.wochentage);
  assert.ok(t.musterPruefen({ wochentage: [1], von_datum: "2027-01-11", bis_datum: "2027-01-01" }).fehler.bis_datum);
  assert.ok(t.musterPruefen({ wochentage: [6], von_datum: "2027-01-11", bis_datum: "2027-01-12" }).fehler.wochentage, "kein Samstag dazwischen");
  assert.match(t.musterPruefen({ wochentage: [1, 2, 3, 4, 5, 6, 7], von_datum: "2027-01-01", bis_datum: "2028-12-31" }).fehler.bis_datum, /mehr als 400/);
  assert.deepEqual(t.musterPruefen({ wochentage: ["5", 1, 1, 9], von_datum: "2027-01-11", bis_datum: "2027-01-29" }).wert.wochentage, [1, 5]);
});

test("Serie anlegen: ein Termin je Tag, alle mit Verweis auf die Serie", () => {
  const d = mitSerie();
  assert.equal(d.serien.length, 1);
  assert.equal(d.termine.length, 15);
  const s = d.serien[0];
  assert.ok(d.termine.every((x) => x.serie.id === s.id && x.datum === x.serie.tag && x.von === "10:00"));
  assert.deepEqual(t.abweichungen(d, d.termine[0]), []);
});

test("Einen Tag ändern: nur er weicht ab – öffnen und speichern ohne Änderung nicht", () => {
  const d0 = mitSerie();
  const x = d0.termine[2];
  const unveraendert = t.terminPruefen({ ...x }, d0).wert;
  assert.deepEqual(t.abweichungen(d0, unveraendert), []);
  const d = t.terminSetzen(d0, { ...x, von: "11:00", datum: "2027-01-16" });
  assert.deepEqual(t.abweichungen(d, d.termine[2]), ["Datum", "Beginn"]);
});

test("Serie ab einem Tag ändern: frühere bleiben, eigene Änderungen bleiben, Rest folgt", () => {
  let d = mitSerie();
  const sId = d.serien[0].id;
  // Mi 13.01. eigens auf 11:00 gelegt
  const mi = d.termine.find((x) => x.serie.tag === "2027-01-13");
  d = t.terminSetzen(d, { ...mi, von: "11:00" });
  // Ab Di 19.01.: neuer Raum, nur noch Mo–Mi, aber bis 05.02.
  const plan = t.serienPlan(d, sId, { vorlage: vorlage({ raum_id: "r2", von: "09:00" }), muster: { ...moFr, wochentage: [1, 2, 3], bis_datum: "2027-02-05" }, ab: "2027-01-19" }, neueId);
  const n = plan.daten;
  // Erste Woche + Mo 18.01. unberührt, alte Serie geteilt
  const alt = n.serien.find((s) => s.id === sId);
  assert.equal(alt.muster.bis_datum, "2027-01-18");
  assert.deepEqual(tageVon(n, sId), ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-18"]);
  assert.ok(n.termine.filter((x) => x.serie.id === sId).every((x) => x.raum_id === "r1"));
  // Neuer Teil: Di/Mi 19./20., Mo–Mi 25.–27., Mo–Mi 01.–03.02.
  const neuS = n.serien.find((s) => s.id !== sId);
  assert.equal(neuS.muster.von_datum, "2027-01-19");
  assert.deepEqual(tageVon(n, neuS.id), ["2027-01-19", "2027-01-20", "2027-01-25", "2027-01-26", "2027-01-27", "2027-02-01", "2027-02-02", "2027-02-03"]);
  assert.ok(n.termine.filter((x) => x.serie.id === neuS.id).every((x) => x.raum_id === "r2" && x.von === "09:00"));
  assert.equal(plan.neu, 3); // 01.–03.02.
  assert.equal(plan.geaendert.length, 5);
  assert.deepEqual(plan.entfallen.map((x) => x.serie.tag), ["2027-01-21", "2027-01-22", "2027-01-28", "2027-01-29"]);
  // Mi 13.01. (eigens geändert) liegt vor "ab" und bleibt
  assert.equal(n.termine.find((x) => x.serie.tag === "2027-01-13").von, "11:00");
});

test("Serie ändern: eigens geänderte Felder bleiben, wegfallende wichtige werden genannt", () => {
  let d = mitSerie();
  const sId = d.serien[0].id;
  const di = d.termine.find((x) => x.serie.tag === "2027-01-19");
  const fr = d.termine.find((x) => x.serie.tag === "2027-01-22");
  d = t.terminSetzen(d, { ...di, von: "12:00" });
  d = t.terminSetzen(d, { ...fr, status: "fest" });
  const plan = t.serienPlan(d, sId, { vorlage: vorlage({ von: "09:00", raum_id: "r2" }), muster: { ...moFr, wochentage: [1, 2, 3, 4] }, ab: "2027-01-11" }, neueId);
  const neuDi = plan.daten.termine.find((x) => x.serie.tag === "2027-01-19");
  assert.equal(neuDi.von, "12:00", "eigene Uhrzeit bleibt");
  assert.equal(neuDi.raum_id, "r2", "Raum folgt der Serie");
  assert.equal(plan.daten.serien.length, 1, "ab erstem Tag: nicht geteilt");
  assert.equal(plan.daten.serien[0].id, sId);
  assert.deepEqual(plan.wichtig.map((x) => x.serie.tag), ["2027-01-22"]);
  assert.equal(plan.entfallen.length, 3);
});

test("Einzelnen Tag löschen: kommt beim Ändern der Serie nicht wieder", () => {
  let d = mitSerie();
  const sId = d.serien[0].id;
  const mo = d.termine.find((x) => x.serie.tag === "2027-01-18");
  d = t.terminLoeschen(d, mo.id);
  assert.deepEqual(d.serien[0].ausnahmen, ["2027-01-18"]);
  const plan = t.serienPlan(d, sId, { vorlage: vorlage({ von: "09:00" }), muster: moFr, ab: "2027-01-11" }, neueId);
  assert.ok(!tageVon(plan.daten, sId).includes("2027-01-18"));
  assert.equal(plan.neu, 0);
});

test("Serie ab einem Tag löschen; letzter Termin weg -> Serie weg", () => {
  let d = mitSerie();
  const sId = d.serien[0].id;
  const plan = t.serienPlan(d, sId, { ab: "2027-01-18", loeschen: true }, neueId);
  assert.equal(plan.entfallen.length, 10);
  assert.deepEqual(plan.wichtig, []);
  assert.equal(plan.daten.termine.length, 5);
  assert.equal(plan.daten.serien[0].muster.bis_datum, "2027-01-17");
  const alles = t.serienPlan(d, sId, { ab: "2027-01-11", loeschen: true }, neueId).daten;
  assert.equal(alles.termine.length, 0);
  assert.equal(alles.serien.length, 0);
  // einzeln bis zum letzten löschen
  let e = t.serieAnlegen(beispiel(), vorlage(), { wochentage: [1], von_datum: "2027-01-11", bis_datum: "2027-01-18" }, neueId);
  for (const x of [...e.termine]) e = t.terminLoeschen(e, x.id);
  assert.equal(e.serien.length, 0);
});

test("Serien-Vorlage schützt Raum vor dem Löschen", () => {
  const d = mitSerie();
  // Alle Termine in anderen Raum verlegt – die Vorlage braucht r1 trotzdem
  const verlegt = { ...d, termine: d.termine.map((x) => ({ ...x, raum_id: "r2" })) };
  assert.deepEqual(b.raumVerweise(verlegt, "r1"), ["Vorlage der Terminserie ab 11.01.2027"]);
});

// ---- Abendspielleitung (29.11.2026) ----
test("Abendspielleitung: nur bei Vorstellungen und nur, wenn es die Person gibt", () => {
  const d = beispiel();
  const v = { ...t.neuerTermin("v", "2027-01-23", "p"), art: "vorstellung", abendspielleitung_id: "tom" };
  assert.equal(t.neuerTermin("x", "2027-01-23").abendspielleitung_id, null);
  assert.equal(t.terminPruefen(v, d).wert.abendspielleitung_id, "tom");
  assert.equal(t.terminPruefen({ ...v, abendspielleitung_id: "weg" }, d).wert.abendspielleitung_id, null);
  assert.equal(t.terminPruefen({ ...v, art: "probe" }, d).wert.abendspielleitung_id, null);
  // Alte Termine ohne das Feld: leer, und zählen in Serien nicht als „eigens geändert“.
  const alt = { ...v };
  delete alt.abendspielleitung_id;
  assert.equal(normalisieren({ ...d, termine: [alt] }).termine[0].abendspielleitung_id, null);
  assert.equal(t.vorlageAus(alt).abendspielleitung_id, null);
  assert.ok(t.VORLAGE_FELDER.includes("abendspielleitung_id"));
});

test("Abendspielleitung-Auswahl: Regie, Dramaturgie, Produktion & Leitung oben, Archivierte nur wenn gewählt", () => {
  const d = beispiel();
  d.personen.push({ id: "rea", rufname: "Rea", abteilungen: ["Regie"] }, { id: "pia", rufname: "Pia", abteilungen: ["Produktion & Leitung", "Technik"] }, { id: "ari", rufname: "Ari", abteilungen: ["Dramaturgie"], archiviert: true });
  const a = t.abendspielleitungAuswahl(d);
  assert.deepEqual(a.map((g) => g.gruppe), ["Regie, Dramaturgie, Produktion & Leitung", "Weitere Personen"]);
  assert.deepEqual(a[0].personen.map((p) => p.id), ["pia", "rea"]);
  assert.deepEqual(a[1].personen.map((p) => p.id), ["kim", "lea", "tom"]);
  assert.deepEqual(t.abendspielleitungAuswahl(d, "ari")[0].personen.map((p) => p.id), ["ari", "pia", "rea"]);
  // Niemand aus diesen Abteilungen: eine einzige Gruppe „Personen“.
  assert.deepEqual(t.abendspielleitungAuswahl(beispiel()).map((g) => g.gruppe), ["Personen"]);
  assert.deepEqual(t.abendspielleitungAuswahl({ personen: [] }), []);
  // Name für die Anzeige: nur bei Vorstellungen und vorhandener Person.
  const v = { art: "vorstellung", abendspielleitung_id: "tom" };
  assert.equal(t.abendspielleitungName(d, v), "Tom");
  assert.equal(t.abendspielleitungName(d, { ...v, art: "probe" }), "");
  assert.equal(t.abendspielleitungName(d, { ...v, abendspielleitung_id: "weg" }), "");
  assert.equal(t.abendspielleitungName(d, { art: "vorstellung" }), "");
});

test("Abendspielleitung: im Paket nur bei festen Terminen (Stufe 3, Nutzer 30.11.), schützt die Person vor dem Löschen", () => {
  const d = beispiel();
  d.termine = [
    { ...t.neuerTermin("v", "2027-01-23", "p"), art: "vorstellung", status: "fest", abendspielleitung_id: "tom" },
    { ...t.neuerTermin("w", "2027-01-24", "p"), art: "vorstellung", abendspielleitung_id: "tom" },
  ];
  assert.deepEqual(stufe3Paket(d).termine.map((x) => [x.id, x.abendspielleitung_id]), [["v", "tom"]]);
  assert.deepEqual(stufe2Paket(d).termine.map((x) => [x.id, x.abendspielleitung_id]), [["w", "tom"]]);
  assert.equal(b.verweise(d, "personen", "tom").length, 1);
});

console.log(`\n${n} Tests bestanden.`);
