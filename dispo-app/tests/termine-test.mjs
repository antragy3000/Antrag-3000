// Tests für Termine (src/lib/termine.js). Start: npm test
import assert from "node:assert/strict";
import * as t from "../src/lib/termine.js";
import { neueOrganisation } from "../src/lib/dispo.js";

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

console.log(`\n${n} Tests bestanden.`);
