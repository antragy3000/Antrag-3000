// Tests für Gastspiele (src/lib/gastspiele.js). Start: npm test
import assert from "node:assert/strict";
import * as g from "../src/lib/gastspiele.js";
import * as t from "../src/lib/termine.js";
import * as b from "../src/lib/bestand.js";
import * as k from "../src/lib/konflikte.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("gastspiele.js");

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  d.spielstaetten = [{ id: "s1", name: "Kulturfabrik", adresse: "Markt 5\n04177 Leipzig", raeume: [{ id: "r1", name: "Saal" }], barrierefrei: { merkmale: [], anfahrt: "", kontakt: { name: "", telefon: "", email: "" } }, vor_ort: b.leerVorOrt() }];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [], gruppen: [] }];
  d.gastspiele = [{ ...g.leerGastspiel("g1"), name: "Leipzig", produktion_id: "p", spielstaette_id: "s1" }];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", gastspiel_id: "g1", ...extra });
  d.termine = [
    T("a", "2027-01-22", { art: "reise", von: "08:00", bis: "13:00" }),
    T("b", "2027-01-22", { art: "aufbau", von: "14:00", bis: "19:00", raum_id: "r1" }),
    T("c", "2027-01-23", { art: "vorstellung", von: "20:00", bis: "22:15", raum_id: "r1" }),
    T("d", "2027-01-25", { art: "reise", status: "abgesagt" }),
    T("x", "2027-01-10", { gastspiel_id: null }),
  ];
  return d;
}

test("Prüfen: Name nötig, Mail geprüft, unbekannte Produktion/Spielstätte fallen weg", () => {
  const d = beispiel();
  const leer = g.gastspielPruefen(g.leerGastspiel("neu"), d);
  assert.ok(leer.fehler.name);
  const r = g.gastspielPruefen({ ...g.leerGastspiel("neu"), name: "  Wien  ", produktion_id: "weg", spielstaette_id: "s1", kontakt: { name: "Inês", email: "ines@" } }, d);
  assert.equal(r.wert.name, "Wien");
  assert.equal(r.wert.produktion_id, null);
  assert.equal(r.wert.spielstaette_id, "s1");
  assert.ok(r.fehler.email);
});

test("Termine und Zeitspanne kommen aus den zugeordneten Terminen (ohne abgesagte)", () => {
  const d = beispiel();
  assert.deepEqual(g.gastspielTermine(d, "g1").map((x) => x.id), ["a", "b", "c", "d"]);
  assert.deepEqual(g.gastspielSpanne(d, "g1"), { von: "2027-01-22", bis: "2027-01-23" });
  assert.equal(g.spanneText(g.gastspielSpanne(d, "g1")), "22.01.2027 – 23.01.2027");
  assert.equal(g.spanneText(null), "noch keine Termine");
});

test("Löschen nur ohne Termine; Archivieren geht immer; Auswahl ohne Archivierte", () => {
  let d = beispiel();
  assert.throws(() => g.gastspielLoeschen(d, "g1"), /4 Termine \(ab 22\.01\.2027\)/);
  d = g.gastspielArchivieren(d, "g1");
  assert.deepEqual(g.gastspielAuswahl(d).map((x) => x.id), []);
  assert.deepEqual(g.gastspielAuswahl(d, "g1").map((x) => x.id), ["g1"], "die gewählte bleibt sichtbar");
  d.termine = d.termine.map((x) => ({ ...x, gastspiel_id: null }));
  assert.equal(g.gastspielLoeschen(d, "g1").gastspiele.length, 0);
});

test("Termin: gastspiel_id nur, wenn es das Gastspiel gibt; Serien zählen sie mit", () => {
  const d = beispiel();
  assert.equal(t.terminPruefen({ ...d.termine[0], gastspiel_id: "weg" }, d).wert.gastspiel_id, null);
  assert.equal(t.terminPruefen(d.termine[0], d).wert.gastspiel_id, "g1");
  // Alte Serie ohne das Feld gilt nicht als „eigens geändert“
  let s = beispiel();
  s = t.serieAnlegen(s, t.neuerTermin("v", "2027-02-01", "p"), { wochentage: [1], von_datum: "2027-02-01", bis_datum: "2027-02-15" }, b.neueId);
  const serie = s.serien.at(-1);
  delete serie.vorlage.gastspiel_id;
  for (const x of s.termine) if (x.serie) delete x.gastspiel_id;
  const tag = s.termine.find((x) => x.serie);
  assert.deepEqual(t.abweichungen(s, tag), []);
  // Serie mit Gastspiel: Vorlage zählt im Löschschutz
  const mit = beispiel();
  mit.termine = mit.termine.map((x) => ({ ...x, gastspiel_id: null }));
  mit.serien = [{ id: "se", vorlage: { gastspiel_id: "g1" }, muster: { wochentage: [1], von_datum: "2027-03-01", bis_datum: "2027-03-08" }, ausnahmen: [] }];
  assert.throws(() => g.gastspielLoeschen(mit, "g1"), /Vorlage einer Terminserie/);
});

test("Spielstätte „vor Ort“: geprüft, alte Daten ergänzt; Bestand weiß von Gastspielen", () => {
  const d = beispiel();
  const sp = b.spielstaettePruefen({ ...d.spielstaetten[0], vor_ort: { name: " Ben ", email: "ben@", technik: "Bühne 8 × 6 m" } });
  assert.equal(sp.wert.vor_ort.name, "Ben");
  assert.equal(sp.wert.vor_ort.technik, "Bühne 8 × 6 m");
  assert.ok(sp.fehler["vo-email"]);
  assert.ok(b.verweise(d, "spielstaetten", "s1").includes("Gastspiel „Leipzig“"));
  assert.ok(b.verweise(d, "produktionen", "p").includes("Gastspiel „Leipzig“"));
  const alt = neueOrganisation("Alt", "2026-01-01T00:00:00Z", "0.1.0");
  delete alt.gastspiele;
  alt.spielstaetten = [{ id: "s", name: "S", raeume: [] }];
  alt.termine = [{ id: "t", art: "probe", datum: "2027-01-01", von: "10:00", bis: "12:00", beteiligte: [] }];
  const norm = normalisieren(alt);
  assert.deepEqual(norm.gastspiele, []);
  assert.deepEqual(norm.spielstaetten[0].vor_ort, b.leerVorOrt());
  assert.equal(norm.termine[0].gastspiel_id, null);
});

test("Reise knapp: weniger als der Puffer zwischen Ankunft und Aufbau; Puffer 0 = nur „zu spät“", () => {
  const reise = (d) => k.konflikte(d).filter((x) => x.art === "reise");
  const d = beispiel();
  d.termine.find((x) => x.id === "a").bis = "13:30"; // Aufbau 14:00 -> 30 Min. Puffer, Vorschlag 60
  const w = reise(d);
  assert.equal(w.length, 1);
  assert.equal(w[0].wert, -30);
  assert.match(w[0].text, /nur 30 Min\. Puffer \(Vorschlag: mindestens 1 Std\.\)/);
  d.termine.find((x) => x.id === "a").bis = "14:00";
  assert.match(reise(d)[0].text, /ohne Puffer/);
  // Puffer selbst eingestellt
  assert.deepEqual(reise({ ...d, regeln: { reise_puffer_min: 0 } }), [], "0 = Ankunft genau zum Aufbau ist ok");
  d.termine.find((x) => x.id === "a").bis = "13:00";
  assert.deepEqual(reise(d), [], "genau 60 Min. Puffer reicht");
  assert.equal(reise({ ...d, regeln: { reise_puffer_min: 90 } }).length, 1);
  // Bewusst so bei knappem Puffer bleibt still, wird es zu spät, meldet es sich wieder
  d.termine.find((x) => x.id === "a").bis = "13:30";
  const q = k.quittieren(d, reise(d)[0], "", "2027-01-01");
  assert.ok(reise(q)[0].quittung);
  q.termine.find((x) => x.id === "a").bis = "14:30";
  assert.equal(reise(q)[0].schlimmer, true);
});

test("Reise knapp: Anreise endet nach Aufbau-Beginn; Abreise, Abgesagtes, getrennte Reisen zählen nicht", () => {
  const reise = (d) => k.konflikte(d).filter((x) => x.art === "reise");
  const d = beispiel();
  assert.deepEqual(reise(d), [], "08–13 Uhr Reise, 14 Uhr Aufbau: passt");
  d.termine.find((x) => x.id === "a").bis = "15:00";
  const w = reise(d);
  assert.equal(w.length, 1);
  assert.equal(w[0].wert, 60);
  assert.deepEqual(w[0].termine, ["a", "b"]);
  assert.match(w[0].text, /Ankunft laut Reise „Reise · Salz im Wind“: Fr 22\.01\.2027, 15:00\. „Aufbau · Salz im Wind“ beginnt am Gastspielort aber schon Fr 22\.01\.2027, 14:00 – 1 Std\. zu spät\./);
  // Bewusst so: still, bis es schlimmer wird
  const q = k.quittieren(d, w[0], "", "2027-01-01");
  assert.ok(reise(q)[0].quittung);
  q.termine.find((x) => x.id === "a").bis = "16:00";
  assert.equal(reise(q)[0].schlimmer, true);
  // Abgesagt zählt nicht
  const ab = beispiel();
  ab.termine.find((x) => x.id === "a").bis = "15:00";
  ab.termine.find((x) => x.id === "a").status = "abgesagt";
  assert.deepEqual(reise(ab), []);
  // Über Mitternacht: Nachtzug 22:00–07:00 kommt zu spät zu einem Aufbau um 06:00 am Folgetag
  const nacht = beispiel();
  nacht.termine = nacht.termine.filter((x) => x.id !== "a");
  nacht.termine.push({ ...t.neuerTermin("n", "2027-01-21", "p"), art: "reise", status: "fest", gastspiel_id: "g1", von: "22:00", bis: "07:00" });
  nacht.termine.find((x) => x.id === "b").von = "06:00";
  assert.equal(reise(nacht)[0]?.wert, 60);
  // Getrennte Reisen: Technik früh, Ensemble später – keine gemeinsamen Personen
  const P = (id) => ({ id, rufname: id, name: id, abteilungen: [], kontakt: {}, sperrtermine: [], archiviert: false });
  const tr = beispiel();
  tr.personen = [P("ben"), P("lea")];
  const a = tr.termine.find((x) => x.id === "a");
  a.bis = "15:00";
  a.beteiligte = [{ typ: "person", person_id: "lea" }];
  tr.termine.find((x) => x.id === "b").beteiligte = [{ typ: "person", person_id: "ben" }];
  assert.deepEqual(reise(tr), []);
  tr.termine.find((x) => x.id === "b").beteiligte.push({ typ: "person", person_id: "lea" });
  assert.deepEqual(reise(tr)[0].personen, ["lea"], "betroffen sind nur, die reisen UND aufbauen");
  // Rückreise nach dem Aufbau ist keine Anreise
  const rueck = beispiel();
  rueck.termine.push({ ...t.neuerTermin("r", "2027-01-24", "p"), art: "reise", status: "fest", gastspiel_id: "g1", von: "09:00", bis: "15:00" });
  assert.deepEqual(reise(rueck), []);
  // Termine ohne Gastspiel bleiben außen vor
  const ohne = beispiel();
  ohne.termine = ohne.termine.map((x) => ({ ...x, gastspiel_id: undefined, bis: x.id === "a" ? "15:00" : x.bis }));
  assert.deepEqual(reise(ohne), []);
});

test("Vorauswahl für die Mappe: laufend/nächstes vor ungeplant vor vergangen, nie archiviert", () => {
  const d = neueOrganisation("Haus", "2026-12-01T10:00:00.000Z", "0.2.0");
  assert.equal(g.gastspielVorschlag(d, "2026-12-12"), null);
  const G = (id, archiviert = false) => ({ ...g.leerGastspiel(id), name: id, archiviert });
  const T = (id, datum, gastspiel_id, status = "fest") => ({ ...t.neuerTermin(id, datum, null), status, gastspiel_id });
  d.gastspiele = [G("alt"), G("leer"), G("bald"), G("spaeter"), G("weg", true)];
  d.termine = [T("1", "2026-11-01", "alt"), T("2", "2026-12-11", "bald"), T("3", "2026-12-13", "bald"), T("4", "2027-02-01", "spaeter"), T("5", "2026-12-12", "weg")];
  assert.equal(g.gastspielVorschlag(d, "2026-12-12"), "bald", "läuft gerade");
  assert.equal(g.gastspielVorschlag(d, "2026-12-13"), "bald", "letzter Tag zählt noch");
  assert.equal(g.gastspielVorschlag(d, "2026-12-14"), "spaeter");
  assert.equal(g.gastspielVorschlag(d, "2027-03-01"), "leer", "ohne Termine = noch in Planung");
  d.gastspiele = d.gastspiele.filter((x) => x.id !== "leer");
  assert.equal(g.gastspielVorschlag(d, "2027-03-01"), "spaeter", "jüngstes vergangenes");
});

console.log(`\n${n} Tests bestanden.`);
