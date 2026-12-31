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

// ---- Abrechnen (D5-9) ----
const PAUSCHALE_UND_VORSTELLUNG = [{ id: "a", einheit: "pauschal", satz_cent: 150000, menge: null }, { id: "b", einheit: "vorstellung", satz_cent: 25000, menge: null }];
function mitProjekten(d) {
  d.zeitraeume = [
    { id: "z1", name: "Frühjahr", art: "projekt", von: "2027-01-01", bis: "2027-01-31", archiviert: false, antrag: { projekt_id: "A3K-1", name: "Salz-Projekt", produktionen: ["p"], gesehen_stand: { titel: "", von: "", bis: "" } } },
    { id: "z2", name: "Herbst", art: "projekt", von: "2027-09-01", bis: "2027-09-30", archiviert: false, antrag: { projekt_id: "A3K-2", name: "Herbst-Projekt", produktionen: ["p"], gesehen_stand: { titel: "", von: "", bis: "" } } },
  ];
  d.antrag_eingang = { projekte: [{ id: "A3K-3", titel: "Ohne Zeitraum", name: "" }, { id: "A3K-1", titel: "Salz (neuer Titel)" }] };
  return d;
}

test("Abrechnen: friert Betrag, Zeitraum und Zweck ein – eine Absage ändert nichts mehr", () => {
  let d = mitProjekten(beispiel());
  d = h.honorarSetzen(d, H({ posten: PAUSCHALE_UND_VORSTELLUNG }));
  d = h.abrechnen(d, "h1", { id: "ab1", am: "2027-01-12", projekt_id: "A3K-1" });
  const a = d.honorare[0].abrechnung;
  assert.deepEqual(a, { id: "ab1", am: "2027-01-12", betrag_cent: 200000, von: "2027-01-04", bis: "2027-01-08", zweck: "Pauschale 1.500,00 € + 2 Vorstellungen × 250,00 €", projekt_id: "A3K-1", projekt_name: "Salz-Projekt" });
  d.termine = d.termine.map((x) => (x.id === "v2" ? { ...x, status: "abgesagt" } : x));
  assert.equal(h.rechnen(d, d.honorare[0]).summe, 175000, "frisch gerechnet wäre es weniger");
  const u = h.uebersicht(d)[0];
  assert.deepEqual([u.zeilen[0].betrag, u.zeilen[0].von, u.zeilen[0].bis, u.zeilen[0].text], [200000, "2027-01-04", "2027-01-08", a.zweck]);
  assert.equal(u.summe, u.zeilen.reduce((s, z) => s + z.betrag, 0), "Summe = Zeilen");
  assert.equal(u.summe, 200000);
  assert.throws(() => h.abrechnen(d, "h1", { id: "ab2", am: "2027-01-13", projekt_id: null }), /schon abgerechnet/);
});

test("Abgerechnet = schreibgeschützt: Prüfen meldet es, Abrechnung kommt nie aus dem Formular, Löschen verweigert", () => {
  let d = h.honorarSetzen(beispiel(), H({ posten: PAUSCHALE_UND_VORSTELLUNG }));
  // Ein Formular kann keine Abrechnung „mitbringen“:
  const untergeschoben = h.honorarPruefen({ ...h.zumFormular(d.honorare[0]), abrechnung: { id: "x", am: "2027-01-01", betrag_cent: 1, von: "2027-01-01", bis: "2027-01-01", zweck: "", projekt_id: null } }, d);
  assert.deepEqual(untergeschoben.fehler, {});
  assert.equal(untergeschoben.wert.abrechnung, undefined);
  d = h.abrechnen(d, "h1", { id: "ab1", am: "2027-01-12", projekt_id: null });
  assert.equal(d.honorare[0].abrechnung.projekt_id, null);
  assert.ok(!("abrechnung" in h.zumFormular(d.honorare[0])), "nicht im Formular");
  const p = h.honorarPruefen(h.zumFormular(d.honorare[0]), d);
  assert.match(p.fehler.abgerechnet, /zurücknehmen/);
  assert.deepEqual(p.wert.abrechnung, d.honorare[0].abrechnung, "bleibt beim Prüfen erhalten");
  assert.throws(() => h.honorarLoeschen(d, "h1"), /abgerechnet/);
  // Zurücknehmen: wieder bearbeitbar und frisch gerechnet
  d.termine = d.termine.map((x) => (x.id === "v2" ? { ...x, status: "abgesagt" } : x));
  d = h.abrechnungZuruecknehmen(d, "h1", "2027-01-14T09:00:00Z");
  assert.ok(!("abrechnung" in d.honorare[0]));
  assert.equal(d.honorare[0].geaendert_am, "2027-01-14T09:00:00Z");
  assert.deepEqual(h.honorarPruefen(h.zumFormular(d.honorare[0]), d).fehler, {});
  assert.equal(h.uebersicht(d)[0].summe, 175000);
  assert.equal(h.honorarLoeschen(d, "h1").honorare.length, 0);
});

test("Abrechnen verweigert: 0 €, ohne Zeitraum, ungültiges Datum, unbekanntes Projekt", () => {
  let d = beispiel();
  d = h.honorarSetzen(d, H({ posten: [{ id: "b", einheit: "vorstellung", satz_cent: 0, menge: null }] }));
  assert.throws(() => h.abrechnen(d, "h1", { id: "a", am: "2027-01-12" }), /0 €/);
  d.termine = [];
  d = h.honorarSetzen(d, H({ posten: [{ id: "a", einheit: "pauschal", satz_cent: 50000, menge: null }] }));
  assert.match(h.abrechnungVorschau(d, d.honorare[0]).fehler, /Leistungszeitraum/);
  assert.throws(() => h.abrechnen(d, "h1", { id: "a", am: "2027-01-12" }), /Leistungszeitraum/);
  d = h.honorarSetzen(d, H({ posten: [{ id: "a", einheit: "pauschal", satz_cent: 50000, menge: null }], von: "2027-03-01", bis: "2027-03-31" }));
  assert.throws(() => h.abrechnen(d, "h1", { id: "a", am: "12.01.2027" }), /gültiges Datum/);
  assert.throws(() => h.abrechnen(d, "h1", { id: "a", am: "2027-04-01", projekt_id: "gibt-es-nicht" }), /Projekt/);
  assert.equal(h.abrechnen(d, "h1", { id: "a", am: "2027-04-01" }).honorare[0].abrechnung.von, "2027-03-01", "eigener Zeitraum gilt");
});

test("Projekte: Auswahl aus Zeiträumen und Antrag-3000-Meldung, Vorschlag nach Produktion und Überdeckung", () => {
  const d = mitProjekten(beispiel());
  assert.deepEqual(h.projektAuswahl(d), [
    { id: "A3K-2", name: "Herbst-Projekt" },
    { id: "A3K-3", name: "Ohne Zeitraum" },
    { id: "A3K-1", name: "Salz-Projekt" },
  ]);
  assert.equal(h.projektVorschlag(d, H(), "2027-01-04", "2027-01-08"), "A3K-1");
  assert.equal(h.projektVorschlag(d, H(), "2027-09-10", "2027-09-12"), "A3K-2");
  assert.equal(h.projektVorschlag(d, H({ produktion_id: "q" }), "2027-01-04", "2027-01-08"), null, "Produktion nicht angehakt");
  assert.deepEqual(h.projektAuswahl(beispiel()), [], "ohne Kopplung keine Projekte");
});

test("Gespeicherte Abrechnung wird streng geprüft", () => {
  const gut = { id: "a", am: "2027-01-12", betrag_cent: 100, von: "2027-01-01", bis: "2027-01-02", zweck: "x".repeat(500), projekt_id: "P", projekt_name: "Name", fremd: "weg" };
  const a = h.abrechnungPruefen(gut);
  assert.equal([...a.zweck].length, h.ZWECK_MAX);
  assert.ok(!("fremd" in a));
  for (const kaputt of [null, [], { ...gut, betrag_cent: 0 }, { ...gut, betrag_cent: 1.5 }, { ...gut, bis: "2026-12-31" }, { ...gut, am: "" }, { ...gut, id: "" }]) assert.equal(h.abrechnungPruefen(kaputt), null);
  assert.deepEqual([h.abrechnungPruefen({ ...gut, projekt_id: 7 }).projekt_id, h.abrechnungPruefen({ ...gut, projekt_id: 7 }).projekt_name], [null, ""]);
});

console.log(`\n${n} Tests bestanden.`);
