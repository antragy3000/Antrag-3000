// Tests für Konflikte und Regeln (src/lib/konflikte.js). Start: npm test
import assert from "node:assert/strict";
import * as k from "../src/lib/konflikte.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

// Lea + Kim spielen in "Salz" (Gruppe "Szene 1" = nur Lea), Tom ist Technik.
function basis(termine = []) {
  const d = neueOrganisation("Test", "2026-11-28T10:00:00.000Z", "0.2.0");
  d.personen = [
    { id: "lea", rufname: "Lea", abteilungen: ["Ensemble"], archiviert: false },
    { id: "kim", rufname: "Kim", abteilungen: ["Ensemble"], archiviert: false },
    { id: "tom", rufname: "Tom", abteilungen: ["Technik"], archiviert: false },
  ];
  d.spielstaetten = [{ id: "s", name: "Halle", raeume: [{ id: "r1", name: "Probebühne" }, { id: "r2", name: "Studio" }] }];
  d.produktionen = [
    {
      id: "p",
      titel: "Salz",
      besetzung: [
        { id: "b1", rolle: "Ina", person_id: "lea" },
        { id: "b2", rolle: "Ole", person_id: "kim" },
      ],
      gruppen: [{ id: "g1", name: "Szene 1", rollen: ["b1"] }],
    },
  ];
  d.termine = termine;
  return d;
}
let zaehler = 0;
const T = (datum, von, bis, extra = {}) => ({
  id: extra.id ?? `t${++zaehler}`,
  art: "probe",
  titel: "",
  datum,
  von,
  bis,
  produktion_id: "p",
  raum_id: null,
  status: "fest",
  beteiligte: [{ typ: "person", person_id: "lea" }],
  hinweis: "",
  notiz: "",
  serie: null,
  ...extra,
});
const arten = (d) => k.konflikte(d).map((x) => x.art);

console.log("konflikte.js");

test("Leerer Plan: keine Warnungen", () => {
  assert.deepEqual(k.konflikte(basis()), []);
});

test("Doppelbelegung Person – auch über Besetzung, Gruppe und Abteilung erkannt", () => {
  const d = basis([
    T("2027-01-12", "10:00", "14:00", { id: "a", beteiligte: [{ typ: "besetzung", produktion_id: "p" }] }),
    T("2027-01-12", "13:00", "15:00", { id: "b", beteiligte: [{ typ: "gruppe", produktion_id: "p", gruppe_id: "g1" }] }),
  ]);
  const l = k.konflikte(d);
  assert.equal(l.length, 1);
  assert.equal(l[0].art, "person");
  assert.deepEqual(l[0].personen, ["lea"], "Kim ist nicht in Szene 1");
  assert.equal(l[0].wert, 60);
  assert.match(l[0].text, /Lea ist am Di 12\.01\.2027 gleichzeitig eingeplant/);

  const tom = basis([
    T("2027-01-12", "10:00", "14:00", { beteiligte: [{ typ: "abteilung", abteilung: "Technik" }] }),
    T("2027-01-12", "12:00", "13:00", { beteiligte: [{ typ: "person", person_id: "tom" }] }),
  ]);
  assert.deepEqual(k.konflikte(tom).map((x) => x.personen), [["tom"]]);
});

test("Eine Warnung je Terminpaar, auch wenn mehrere Personen betroffen sind", () => {
  const ganze = [{ typ: "besetzung", produktion_id: "p" }];
  const d = basis([T("2027-01-12", "10:00", "14:00", { beteiligte: ganze }), T("2027-01-12", "11:00", "12:00", { beteiligte: ganze })]);
  const l = k.konflikte(d);
  assert.equal(l.length, 1);
  assert.deepEqual(l[0].personen, ["kim", "lea"]);
  assert.match(l[0].text, /^Kim, Lea sind am/);
});

test("Aneinander grenzende Termine sind kein Konflikt; abgesagte zählen nicht, Entwürfe schon", () => {
  assert.deepEqual(arten(basis([T("2027-01-12", "10:00", "14:00"), T("2027-01-12", "14:00", "18:00")])), []);
  assert.deepEqual(arten(basis([T("2027-01-12", "10:00", "14:00"), T("2027-01-12", "12:00", "18:00", { status: "abgesagt" })])), []);
  assert.deepEqual(arten(basis([T("2027-01-12", "10:00", "14:00"), T("2027-01-12", "12:00", "18:00", { status: "entwurf" })])), ["person"]);
});

test("Raum doppelt belegt; über Mitternacht zählt bis in den nächsten Tag", () => {
  const ohne = [];
  const d = basis([
    T("2027-01-12", "20:00", "01:00", { raum_id: "r1", beteiligte: ohne }),
    T("2027-01-13", "00:30", "03:00", { raum_id: "r1", beteiligte: ohne }),
    T("2027-01-13", "00:30", "03:00", { raum_id: "r2", beteiligte: ohne }),
  ]);
  const l = k.konflikte(d);
  assert.deepEqual(l.map((x) => [x.art, x.raum_id, x.wert]), [["raum", "r1", 30]]);
  assert.match(l[0].text, /^Probebühne · Halle ist am Mi 13\.01\.2027 doppelt belegt/);
});

test("Ruhezeit: Mittagspause am selben Tag zählt nicht, Nacht nach Vorstellung schon", () => {
  // 2 Std. Pause am selben Tag -> keine Warnung
  assert.deepEqual(arten(basis([T("2027-01-12", "10:00", "13:00"), T("2027-01-12", "15:00", "18:00")])), []);
  // Vorstellung bis 00:30, nächste Probe 10:00 -> 9,5 Std.
  const d = basis([T("2027-01-12", "20:00", "00:30", { id: "v" }), T("2027-01-13", "10:00", "14:00", { id: "p2" })]);
  const l = k.konflikte(d);
  assert.deepEqual(l.map((x) => [x.art, x.wert, x.termine]), [["ruhe", 570, ["v", "p2"]]]);
  assert.match(l[0].text, /nur 9 Std\. 30 Min\. Pause/);
  assert.match(l[0].text, /Ende Mi 13\.01\.2027, 00:30/);
  // genau 11 Std. reicht
  assert.deepEqual(arten(basis([T("2027-01-12", "18:00", "23:00"), T("2027-01-13", "10:00", "14:00")])), []);
});

test("Langer Tag: Summe ohne Pausen, Überschneidungen nur einmal", () => {
  // 10–14 + 15–21 = 10 Std. -> genau an der Grenze, keine Warnung
  assert.deepEqual(arten(basis([T("2027-01-12", "10:00", "14:00"), T("2027-01-12", "15:00", "21:00")])), []);
  // 9–14 + 15–21 = 11 Std.
  const l = k.konflikte(basis([T("2027-01-12", "09:00", "14:00"), T("2027-01-12", "15:00", "21:00")]));
  assert.deepEqual(l.map((x) => [x.art, x.wert]), [["lang", 660]]);
  assert.match(l[0].text, /Lea ist am Di 12\.01\.2027 11 Std\. eingeplant/);
  // 8–16 und 12–19 überschneiden sich: 11 Std., nicht 15
  const u = k.konflikte(basis([T("2027-01-12", "08:00", "16:00"), T("2027-01-12", "12:00", "19:00")]));
  assert.deepEqual(u.map((x) => [x.art, x.wert]), [["person", 240], ["lang", 660]]);
});

test("Kein freier Tag: 6 Tage gehen, 7 geben EINE Warnung (auch über die Wochengrenze)", () => {
  const tage = (anzahl, ab = 14) => Array.from({ length: anzahl }, (_, i) => T(`2027-01-${String(ab + i).padStart(2, "0")}`, "10:00", "14:00", { id: `f${i}` }));
  assert.deepEqual(arten(basis(tage(6))), []);
  const l = k.konflikte(basis(tage(8))); // Do 14. bis Do 21.
  assert.equal(l.length, 1);
  assert.equal(l[0].art, "frei");
  assert.equal(l[0].wert, 8);
  assert.deepEqual(l[0].termine, ["f6", "f7"], "markiert ab dem 7. Tag");
  assert.match(l[0].text, /8 Tage am Stück Termine \(Do 14\.01\.2027 bis Do 21\.01\.2027\)/);
  // Eine Lücke teilt den Lauf
  const mitLuecke = basis([...tage(4), ...tage(4, 19)]);
  assert.deepEqual(arten(mitLuecke), []);
});

test("Neubesetzung verschiebt die Warnung zur neuen Person", () => {
  const ganze = [{ typ: "besetzung", produktion_id: "p" }];
  const d = basis([
    T("2027-01-12", "10:00", "14:00", { beteiligte: ganze }),
    T("2027-01-12", "12:00", "13:00", { beteiligte: [{ typ: "person", person_id: "tom" }, { typ: "person", person_id: "kim" }] }),
  ]);
  assert.deepEqual(k.konflikte(d).map((x) => x.personen), [["kim"]]);
  d.produktionen[0].besetzung[1].person_id = "tom";
  assert.deepEqual(k.konflikte(d).map((x) => x.personen), [["tom"]]);
});

test("Bewusst so: bestätigt bleibt still, wird es schlimmer, ist es wieder offen", () => {
  const d = basis([T("2027-01-12", "09:00", "14:00", { id: "x" }), T("2027-01-12", "15:00", "20:30", { id: "y" })]);
  const [w] = k.konflikte(d);
  assert.equal(w.art, "lang");
  assert.equal(w.quittung, null);
  const q = k.quittieren(d, w, "  Endprobenwoche,\n  so abgesprochen ", "2026-11-28");
  assert.deepEqual(q.quittungen, [{ schluessel: w.schluessel, grund: "Endprobenwoche,\nso abgesprochen", wert: 630, am: "2026-11-28" }]);
  const [w2] = k.konflikte(q);
  assert.deepEqual(w2.quittung, { grund: "Endprobenwoche,\nso abgesprochen", am: "2026-11-28" });
  assert.deepEqual(k.offene(k.konflikte(q)), []);
  // kürzer -> bleibt bestätigt
  q.termine = q.termine.map((x) => (x.id === "y" ? { ...x, bis: "20:15" } : x));
  assert.ok(k.konflikte(q)[0].quittung);
  // länger als bestätigt -> wieder offen
  q.termine = q.termine.map((x) => (x.id === "y" ? { ...x, bis: "22:00" } : x));
  const [w3] = k.konflikte(q);
  assert.equal(w3.quittung, null);
  assert.equal(w3.schlimmer, true);
  // zurücknehmen
  assert.deepEqual(k.quittungAufheben(q, w.schluessel).quittungen, []);
});

test("Ruhezeit bestätigt: kürzere Pause ist schlimmer; veraltete Bestätigungen werden aufgeräumt", () => {
  const d = basis([T("2027-01-12", "20:00", "23:00", { id: "v" }), T("2027-01-13", "08:00", "12:00", { id: "p2" })]);
  const [w] = k.konflikte(d);
  const q = k.quittieren(d, w, "", "2026-11-28");
  q.termine = q.termine.map((x) => (x.id === "p2" ? { ...x, von: "07:00" } : x));
  assert.equal(k.konflikte(q)[0].schlimmer, true);
  // Eine Bestätigung zu einer Warnung, die es nicht mehr gibt, fällt beim nächsten Bestätigen weg.
  const alt = { ...q, quittungen: [...q.quittungen, { schluessel: "lang|lea|2020-01-01", grund: "", wert: 1, am: "" }] };
  const neu = k.quittieren(alt, k.konflikte(alt)[0], "", "2026-11-28");
  assert.deepEqual(neu.quittungen.map((x) => x.schluessel), [w.schluessel]);
});

test("Grenzwerte aus daten.regeln; fuerEntwurf prüft einen ungespeicherten Termin", () => {
  const d = basis([T("2027-01-12", "09:00", "17:00")]);
  assert.deepEqual(arten(d), []);
  assert.deepEqual(arten({ ...d, regeln: { langer_tag_h: 7 } }), ["lang"]);
  assert.deepEqual(k.regeln({ regeln: { langer_tag_h: -1, quatsch: 3 } }), k.REGELN_STANDARD);
  assert.equal(k.regeln({ regeln: { tage_am_stueck: 6.5 } }).tage_am_stueck, 6, "nur ganze Tage");
  const entwurf = T("2027-01-12", "16:00", "18:00", { id: "neu" });
  assert.deepEqual(k.fuerEntwurf(d, entwurf).map((x) => x.art), ["person"]);
  assert.equal(d.termine.length, 1, "Daten unverändert");
  assert.equal(k.terminMitWarnung({ ...d, termine: [...d.termine, entwurf] }, ["neu"]), 1);
  assert.equal(k.dauerText(45), "45 Min.");
  assert.equal(k.kurzText(k.konflikte({ ...d, termine: [...d.termine, entwurf] })), "Doppelbelegung");
});

test("Nicht verfügbar: Termin im Sperrtermin – ganztägig und mit Uhrzeit, über Mitternacht", () => {
  const d = basis([
    T("2027-01-12", "10:00", "14:00", { id: "a" }),
    T("2027-01-14", "10:00", "13:00", { id: "b" }), // endet vor dem Sperrtermin ab 13:00
    T("2027-01-14", "12:00", "15:00", { id: "c" }),
    T("2027-01-15", "20:00", "00:30", { id: "d" }), // nach Mitternacht in den 16. hinein
  ]);
  d.personen[0].sperrtermine = [
    { id: "s1", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "Urlaub" },
    { id: "s2", von_datum: "2027-01-14", bis_datum: "2027-01-14", ganztags: false, von: "13:00", bis: "18:00", grund: "" },
    { id: "s3", von_datum: "2027-01-16", bis_datum: "2027-01-16", ganztags: true, von: "", bis: "", grund: "" },
    { id: "kaputt", von_datum: "2027-01-12", bis_datum: "", ganztags: true }, // halb ausgefüllt: zählt nicht
  ];
  const l = k.konflikte(d).filter((x) => x.art === "sperre");
  assert.deepEqual(l.map((x) => [x.termine[0], x.wert]), [["a", 240], ["c", 120], ["d", 30]]);
  assert.equal(l[0].kurz, "Nicht verfügbar");
  assert.match(l[0].text, /^Lea kann am Di 12\.01\.2027 nicht \(Urlaub\), ist aber bei „Probe · Salz“ am Di 12\.01\.2027 \(10:00–14:00\) eingeplant\.$/);
  assert.match(l[1].text, /kann am Do 14\.01\.2027, 13:00–18:00 nicht,/);
  // Wer nicht dabei ist, bekommt keine Warnung
  d.termine = d.termine.map((x) => ({ ...x, beteiligte: [{ typ: "person", person_id: "kim" }] }));
  assert.deepEqual(k.konflikte(d).filter((x) => x.art === "sperre"), []);
});

test("Grenzwerte einstellen: prüfen, Komma erlaubt, ganze Tage", () => {
  assert.deepEqual(k.regelnPruefen({ ruhezeit_h: "12", langer_tag_h: "10,5", tage_am_stueck: "5", reise_puffer_min: "0" }), {
    fehler: {},
    wert: { ruhezeit_h: 12, langer_tag_h: 10.5, tage_am_stueck: 5, reise_puffer_min: 0 },
  });
  const f = k.regelnPruefen({ ruhezeit_h: "", langer_tag_h: "30", tage_am_stueck: "5,5", reise_puffer_min: "12,5" }).fehler;
  assert.deepEqual(Object.keys(f).sort(), ["langer_tag_h", "reise_puffer_min", "ruhezeit_h", "tage_am_stueck"]);
  assert.match(f.tage_am_stueck, /ganze Tage/);
  assert.match(f.reise_puffer_min, /ganze Minuten/);
  // Puffer 0 ist erlaubt (= nur „zu spät“ warnen); ältere Daten ohne Puffer bekommen den Vorschlag.
  assert.equal(k.regeln({ regeln: { reise_puffer_min: 0 } }).reise_puffer_min, 0);
  assert.equal(k.regeln({ regeln: { ruhezeit_h: 11 } }).reise_puffer_min, 60);
  const d = k.regelnSetzen(basis([T("2027-01-12", "09:00", "19:00")]), { ruhezeit_h: 11, langer_tag_h: 9.5, tage_am_stueck: 6, reise_puffer_min: 60 });
  assert.deepEqual(arten(d), ["lang"]);
  assert.match(k.konflikte(d)[0].text, /höchstens 9 Std\. 30 Min\./);
  assert.equal(k.zahlText(10.5), "10,5");
  // Formular hin und zurück ergibt dieselben Werte
  const form = k.regelnFormular({ ruhezeit_h: 11, langer_tag_h: 9.5, tage_am_stueck: 6, reise_puffer_min: 0 });
  assert.deepEqual(form, { ruhezeit_h: "11", langer_tag_h: "9,5", tage_am_stueck: "6", reise_puffer_min: "0" });
  assert.deepEqual(k.regelnPruefen(form).wert, { ruhezeit_h: 11, langer_tag_h: 9.5, tage_am_stueck: 6, reise_puffer_min: 0 });
});

console.log(`\n${n} Tests bestanden.`);
