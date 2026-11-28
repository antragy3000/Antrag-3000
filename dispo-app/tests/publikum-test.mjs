// Tests für Barrierefreiheit (src/lib/publikum.js und die Prüfungen in
// bestand.js / termine.js). Start: npm test
import assert from "node:assert/strict";
import * as pub from "../src/lib/publikum.js";
import * as b from "../src/lib/bestand.js";
import * as t from "../src/lib/termine.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("publikum.js");

const spielstaette = () => ({
  id: "s1",
  name: "Halle Nord",
  adresse: "Nordstraße 12",
  raeume: [{ id: "r1", name: "Studiobühne", kapazitaet: "120", rollstuhl: "4", begleitung: "4" }],
  barrierefrei: { merkmale: ["wc", "stufenlos", "erfunden", "wc"], anfahrt: "U3 Nordstraße  (Aufzug)\n\nParkplatz", kontakt: { name: "Mia", telefon: "040 1", email: "" } },
});

test("Spielstätte: Merkmale in fester Reihenfolge, Unbekanntes fällt weg; zweimal speichern ändert nichts", () => {
  const { fehler, wert } = b.spielstaettePruefen(spielstaette());
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.barrierefrei.merkmale, ["stufenlos", "wc"]);
  assert.equal(wert.barrierefrei.anfahrt, "U3 Nordstraße (Aufzug)\nParkplatz");
  assert.deepEqual(wert.raeume[0], { id: "r1", name: "Studiobühne", kapazitaet: 120, rollstuhl: 4, begleitung: 4, archiviert: false });
  assert.deepEqual(b.spielstaettePruefen(wert).wert, wert);
  assert.equal(pub.merkmaleText(wert.barrierefrei), "stufenlos, barrierefreies WC");
  assert.equal(pub.rollstuhlText(wert.raeume[0]), "4 Rollstuhl- und 4 Begleitplätze");
});

test("Spielstätte: Fehler bei Unsinn in Plätzen, zu vielen Rollstuhlplätzen, kaputter Mail", () => {
  const f = spielstaette();
  f.raeume[0].rollstuhl = "vier";
  assert.match(b.spielstaettePruefen(f).fehler["raum-0"], /ganze Zahl/);
  f.raeume[0].rollstuhl = "100";
  f.raeume[0].begleitung = "30";
  assert.match(b.spielstaettePruefen(f).fehler["raum-0"], /Mehr Rollstuhl- und Begleitplätze als Plätze/);
  const g = spielstaette();
  g.barrierefrei.kontakt.email = "mia@";
  assert.ok(b.spielstaettePruefen(g).fehler["bf-email"]);
  // ohne Angaben: leer, kein Fehler
  const leer = b.spielstaettePruefen({ id: "x", name: "Ohne", raeume: [] });
  assert.deepEqual(leer.fehler, {});
  assert.deepEqual(leer.wert.barrierefrei, pub.leerSpielstaette());
});

test("Produktion: Inhaltshinweise mit Zeitpunkt; „Sensible Themen“ und „Sonstiges“ brauchen eine Beschreibung", () => {
  const f = { id: "p", titel: "Nachtfahrt", besetzung: [], gruppen: [], inhaltshinweise: [
    { id: "h1", art: "stroboskop", text: "", zeitpunkt: "ca. Minute 40" },
    { id: "h2", art: "thema", text: "", zeitpunkt: "" },
    { id: "h3", art: "gibtsnicht", text: "Hunde auf der Bühne", zeitpunkt: "" },
  ] };
  const r = b.produktionPruefen(f, []);
  assert.match(r.fehler["inhalt-1"], /beschreiben/);
  assert.equal(r.wert.inhaltshinweise[2].art, "sonstiges");
  assert.equal(pub.inhaltText(r.wert.inhaltshinweise[0]), "Stroboskop-Licht, ca. Minute 40");
  assert.equal(pub.inhaltText(r.wert.inhaltshinweise[2]), "Hunde auf der Bühne");
  assert.equal(pub.inhaltText({ art: "thema", text: "Gewalt", zeitpunkt: "im ganzen Stück" }), "Sensible Themen: Gewalt, im ganzen Stück");
  f.inhaltshinweise[1].text = "Gewalt";
  const ok = b.produktionPruefen(f, []);
  assert.deepEqual(ok.fehler, {});
  assert.deepEqual(b.produktionPruefen(ok.wert, []).wert, ok.wert);
});

function daten() {
  const d = neueOrganisation("Test", "2026-11-28T10:00:00Z", "0.1.0");
  d.spielstaetten = [b.spielstaettePruefen(spielstaette()).wert];
  d.produktionen = [{ id: "p", titel: "Nachtfahrt", besetzung: [], gruppen: [], inhaltshinweise: [] }];
  return d;
}

test("Vorstellung: Angebote nur bei Art „Vorstellung“; Zusatzangaben nur mit Haken; Uhrzeit geprüft", () => {
  const d = daten();
  const f = { ...t.neuerTermin("v", "2027-01-14", "p"), art: "vorstellung", von: "19:30", bis: "21:00",
    barrierefrei: { angebote: ["uebertitel", "audiodeskription", "tastfuehrung"], uebertitel: "DE/EN", tastfuehrung: "19:00" } };
  const { fehler, wert } = t.terminPruefen(f, d);
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.barrierefrei, { angebote: ["audiodeskription", "uebertitel", "tastfuehrung"], uebertitel: "DE/EN", tastfuehrung: "19:00" });
  assert.equal(pub.angeboteText(wert.barrierefrei), "Audiodeskription, Übertitel (DE/EN), Tastführung 19:00");
  assert.equal(pub.angeboteText(wert.barrierefrei, true), "AD, Übertitel (DE/EN), Tastführung 19:00");
  assert.deepEqual(t.terminPruefen(wert, d).wert, wert, "zweimal speichern ändert nichts");
  // Haken weg -> Sprachen verschwinden mit
  assert.equal(t.terminPruefen({ ...f, barrierefrei: { ...f.barrierefrei, angebote: ["audiodeskription"] } }, d).wert.barrierefrei.uebertitel, "");
  // Probe trägt keine Angebote
  assert.deepEqual(t.terminPruefen({ ...f, art: "probe" }, d).wert.barrierefrei, pub.leerVorstellung());
  // kaputte Uhrzeit
  assert.ok(t.terminPruefen({ ...f, barrierefrei: { ...f.barrierefrei, tastfuehrung: "7 Uhr" } }, d).fehler["bf-tast"]);
});

test("Serie: Angebote an einem einzelnen Tag bleiben, wenn die Serie geändert wird; alte Serien gelten nicht als abweichend", () => {
  let i = 0;
  const id = () => `id${i++}`;
  const d0 = daten();
  const vorlage = t.terminPruefen({ ...t.neuerTermin("x", "2027-01-11", "p"), art: "vorstellung", von: "19:30", bis: "21:00", status: "fest" }, d0).wert;
  let d = t.serieAnlegen(d0, vorlage, { wochentage: [1, 2, 3], von_datum: "2027-01-11", bis_datum: "2027-01-13" }, id);
  // Mittwoch bekommt Audiodeskription
  const mi = d.termine.find((x) => x.datum === "2027-01-13");
  d = t.terminSetzen(d, { ...mi, barrierefrei: { angebote: ["audiodeskription"], uebertitel: "", tastfuehrung: "" } });
  assert.deepEqual(t.abweichungen(d, d.termine.find((x) => x.datum === "2027-01-13")), ["Barrierefreiheit"]);
  // Serie ab Montag: Beginn 20:00
  const serie = d.serien[0];
  const plan = t.serienPlan(d, serie.id, { vorlage: { ...serie.vorlage, von: "20:00" }, muster: serie.muster, ab: "2027-01-11" }, id);
  const neuMi = plan.daten.termine.find((x) => x.datum === "2027-01-13");
  assert.equal(neuMi.von, "20:00");
  assert.deepEqual(neuMi.barrierefrei.angebote, ["audiodeskription"]);
  // Wird die Serie zur Probe, verschwinden auch eigens eingetragene Angebote
  const probe = t.serienPlan(d, serie.id, { vorlage: { ...serie.vorlage, art: "probe" }, muster: serie.muster, ab: "2027-01-11" }, id);
  assert.ok(probe.daten.termine.every((x) => x.art === "probe" && x.barrierefrei.angebote.length === 0));
  // Serie und Termine aus der Zeit VOR D2a (ohne Feld) sind nicht „eigens geändert“
  const alt = JSON.parse(JSON.stringify(d));
  delete alt.serien[0].vorlage.barrierefrei;
  for (const x of alt.termine) delete x.barrierefrei;
  assert.deepEqual(t.abweichungen(alt, alt.termine[0]), []);
  const norm = normalisieren(alt);
  assert.deepEqual(t.abweichungen(norm, norm.termine[0]), []);
});

test("Alte Daten: normalisieren ergänzt die neuen Felder", () => {
  const alt = neueOrganisation("Alt", "2026-01-01T00:00:00Z", "0.1.0");
  alt.spielstaetten = [{ id: "s", name: "S", raeume: [] }];
  alt.produktionen = [{ id: "p", titel: "P", besetzung: [] }];
  alt.termine = [{ id: "t", art: "probe", datum: "2027-01-01", von: "10:00", bis: "12:00", beteiligte: [] }];
  const n = normalisieren(alt);
  assert.deepEqual(n.spielstaetten[0].barrierefrei, pub.leerSpielstaette());
  assert.deepEqual(n.produktionen[0].inhaltshinweise, []);
  assert.deepEqual(n.termine[0].barrierefrei, pub.leerVorstellung());
});

console.log(`\n${n} Tests bestanden.`);
