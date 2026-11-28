// Tests für Honorare und Verträge (src/lib/honorare.js). Start: npm test
import assert from "node:assert/strict";
import * as h from "../src/lib/honorare.js";
import * as t from "../src/lib/termine.js";
import * as b from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("honorare.js");

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  const P = (id) => ({ id, rufname: id[0].toUpperCase() + id.slice(1), name: "", abteilungen: [], kontakt: {}, sperrtermine: [], archiviert: false });
  d.personen = [P("lea"), P("ole"), P("kim")];
  d.spielstaetten = [{ id: "s1", name: "Halle", raeume: [{ id: "r1", name: "Saal" }] }];
  d.produktionen = [
    { id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: "Ada", person_id: "lea" }, { id: "b2", rolle: "Tom", person_id: "ole" }], gruppen: [] },
    { id: "q", titel: "Andere", besetzung: [], gruppen: [] },
  ];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", raum_id: "r1", beteiligte: [{ typ: "besetzung", produktion_id: "p" }], ...extra });
  d.termine = [
    T("p1", "2027-01-04", { art: "probe", von: "10:00", bis: "14:00" }),
    T("p2", "2027-01-04", { art: "probe", von: "15:00", bis: "18:30" }), // gleicher Tag = 1 Tag
    T("p3", "2027-01-05", { art: "endprobe", von: "19:00", bis: "22:00" }),
    T("a1", "2027-01-06", { art: "aufbau", von: "22:00", bis: "02:00" }), // über Mitternacht: zählt am 06.
    T("v1", "2027-01-07", { art: "vorstellung", von: "19:30", bis: "21:00" }),
    T("v2", "2027-01-08", { art: "vorstellung", von: "19:30", bis: "21:00" }),
    T("v3", "2027-01-09", { art: "vorstellung", status: "abgesagt" }),
    T("v4", "2027-01-10", { art: "vorstellung", status: "entwurf" }),
    T("x", "2027-01-07", { produktion_id: "q", art: "probe", beteiligte: [] }), // andere Produktion
  ];
  return d;
}
const H = (extra = {}) => ({ ...h.leerHonorar("h1"), person_id: "lea", produktion_id: "p", ...extra });

test("Mengen: nur feste; Entwürfe getrennt; abgesagte nie; ein Tag je Datum; Stunden über Mitternacht", () => {
  const m = h.mengen(beispiel(), "lea", "p");
  assert.deepEqual(m.fest, { vorstellung: 2, probentag: 2, tag: 5, minuten: 240 + 210 + 180 + 240 + 90 + 90, von: "2027-01-04", bis: "2027-01-08" });
  assert.equal(m.mitEntwuerfen.vorstellung, 3);
  assert.equal(m.mitEntwuerfen.bis, "2027-01-10");
  assert.deepEqual(h.mengen(beispiel(), "kim", "p").fest.tag, 0, "nicht beteiligt");
});

test("Rechnen: Pauschale + je Vorstellung; eigene Menge hat Vorrang; Stunden einmal gerundet", () => {
  const d = beispiel();
  const r = h.rechnen(d, H({ posten: [{ id: "a", einheit: "pauschal", satz_cent: 150000, menge: null }, { id: "b", einheit: "vorstellung", satz_cent: 25000, menge: null }] }));
  assert.equal(r.summe, 150000 + 2 * 25000);
  assert.equal(h.postenText(r), "Pauschale 1.500,00 € + 2 Vorstellungen × 250,00 €");
  assert.deepEqual([r.von, r.bis, r.zeitraumEigen], ["2027-01-04", "2027-01-08", false]);
  assert.equal(r.posten[1].entwurf, 3, "mit Entwürfen sichtbar");
  const eigen = h.rechnen(d, H({ posten: [{ id: "b", einheit: "vorstellung", satz_cent: 25000, menge: 5 }], von: "2026-12-01" }));
  assert.equal(eigen.summe, 125000);
  assert.ok(eigen.posten[0].eigen);
  assert.equal(eigen.von, "2026-12-01");
  // 17,5 Std. × 33,33 € = 583,275 € -> 583,28 € (einmal gerundet)
  const std = h.rechnen(d, H({ posten: [{ id: "c", einheit: "stunde", satz_cent: 3333, menge: null }] }));
  assert.equal(std.posten[0].menge, 17.5);
  assert.equal(std.summe, 58328);
});

test("Umbesetzung: gezählte Mengen wandern mit der Rolle – darum eigene Menge möglich", () => {
  const d = beispiel();
  d.produktionen[0].besetzung[0].person_id = "kim";
  assert.equal(h.mengen(d, "lea", "p").fest.vorstellung, 0, "Lea verliert auch gespielte Vorstellungen");
  assert.equal(h.mengen(d, "kim", "p").fest.vorstellung, 2);
  const r = h.rechnen(d, H({ posten: [{ id: "b", einheit: "vorstellung", satz_cent: 25000, menge: 2 }] }));
  assert.equal(r.summe, 50000, "mit eigener Menge bleibt Leas Honorar richtig");
});

test("Prüfen: Person + Produktion nötig, eine Vereinbarung je Paar, Beträge streng, Mengen und Daten", () => {
  const d = beispiel();
  const leer = h.honorarPruefen(h.leerHonorar("n"), d);
  assert.ok(leer.fehler.person && leer.fehler.produktion && leer.fehler.posten);
  const f = { ...H({ id: "n" }), posten: [{ id: "a", einheit: "pauschal", satz: "1.500,00" }, { id: "b", einheit: "vorstellung", satz: "250", menge: "" }, { id: "c", einheit: "stunde", satz: "33,33", menge: "12,5" }], vertrag: { status: "unterschrieben", am: "2026-12-01" } };
  const ok = h.honorarPruefen(f, d, "2026-12-02T10:00:00Z");
  assert.deepEqual(ok.fehler, {});
  assert.deepEqual(ok.wert.posten.map((p) => [p.satz_cent, p.menge]), [[150000, null], [25000, null], [3333, 12.5]]);
  assert.equal(ok.wert.geaendert_am, "2026-12-02T10:00:00Z");
  const kaputt = h.honorarPruefen({ ...f, posten: [{ id: "a", einheit: "vorstellung", satz: "zwölf", menge: "2,5" }], von: "2027-02-01", bis: "2027-01-01" }, d);
  assert.ok(kaputt.fehler["satz-0"] && kaputt.fehler["menge-0"] && kaputt.fehler.bis);
  const d2 = h.honorarSetzen(d, ok.wert);
  assert.match(h.honorarPruefen({ ...f, id: "zweite" }, d2).fehler.person, /schon eine Vereinbarung/);
  assert.deepEqual(h.honorarPruefen(f, d2).fehler, {}, "die eigene zählt nicht");
  assert.deepEqual(h.honorarPruefen({ ...f, vertrag: { status: "keiner", am: "2026-12-01" } }, d).wert.vertrag, { status: "keiner", am: "" });
  // Hin und zurück übers Formular
  assert.deepEqual(h.honorarPruefen(h.zumFormular(ok.wert), d).wert.posten, ok.wert.posten);
});

test("Übersicht: je Produktion, Summe, Vertrag fehlt, Eingeplante ohne Vereinbarung", () => {
  let d = beispiel();
  d = h.honorarSetzen(d, H({ posten: [{ id: "a", einheit: "pauschal", satz_cent: 100000, menge: null }] }));
  const u = h.uebersicht(d);
  assert.equal(u.length, 1, "„Andere“ ohne Beteiligte und Vereinbarungen fällt weg");
  assert.equal(u[0].summe, 100000);
  assert.equal(u[0].zeilen[0].vertragFehlt, true);
  assert.deepEqual(u[0].ohne, [{ id: "ole", rufname: "Ole" }]);
  assert.equal(h.vertragText({ status: "unterschrieben", am: "2026-12-01" }), "unterschrieben am 01.12.2026");
});

test("Bestand: Person/Produktion mit Vereinbarung nur archivieren; alte Daten bekommen die Liste", () => {
  let d = beispiel();
  d.termine = [];
  d = h.honorarSetzen(d, H({ person_id: "kim", posten: [] }));
  assert.ok(b.verweise(d, "personen", "kim").includes("Honorar-Vereinbarung „Salz im Wind“"));
  assert.ok(b.verweise(d, "produktionen", "p").includes("Honorar-Vereinbarung „Kim“"));
  assert.ok(!JSON.stringify(b.verweise(d, "personen", "kim")).includes("€"), "nie Beträge");
  const alt = neueOrganisation("Alt", "2026-01-01T00:00:00Z", "0.1.0");
  delete alt.honorare;
  assert.deepEqual(normalisieren(alt).honorare, []);
});

console.log(`\n${n} Tests bestanden.`);
