// Tests für die Honorare an Papierkram 3000 (src/lib/papierkramBruecke.js,
// D5-10). Start: npm test. Alle Daten erfunden.
//
// Querprobe für die Papierkram-Sitzung (D5-11): Ist DISPO_BEISPIEL_ORDNER
// gesetzt, schreibt der Test zwei Fassungen als JSON dorthin:
//   dispo-honorare-beispiel.json    (Fassung 1: drei Abrechnungen)
//   dispo-honorare-beispiel-2.json  (Fassung 2: eine gleich, eine
//                                     zurückgenommen, eine neu abgerechnet)
// Mit festen uebergabe_id/erstellt_am – ein neuer Lauf ergibt dieselben Dateien.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as pb from "../src/lib/papierkramBruecke.js";
import * as h from "../src/lib/honorare.js";
import * as t from "../src/lib/termine.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("papierkramBruecke.js");

const G = "GEHEIM";
const OPT = { jetzt: "2027-07-02T10:00:00.000Z", uebergabeId: "u-1", organisation: { id: "org-dispo", name: "Freie Bühne Nord" }, app: { version: "0.3.0" } };

function beispiel() {
  const d = neueOrganisation("Freie Bühne Nord", "2027-01-01T10:00:00Z", "0.3.0");
  const P = (id, rufname, name, extra = {}) => ({
    id,
    rufname,
    name,
    abteilungen: [],
    kontakt: { email: `${G}@mail.de`, telefon: `${G}-tel`, adresse: `${G}-adresse` },
    sperrtermine: [{ id: "s", von_datum: "2027-03-10", bis_datum: "2027-03-10", ganztags: true, von: "", bis: "", grund: `${G}-sperrgrund` }],
    archiviert: false,
    ...extra,
  });
  d.personen = [P("lisa", "Lisa", "Lisa Muster"), P("ole", "Ole", "", { archiviert: true }), P("kim", "Kim", "Kim Beispiel")];
  d.spielstaetten = [{ id: "s1", name: "Halle", raeume: [{ id: "r1", name: "Saal" }] }];
  d.produktionen = [
    { id: "hk", titel: "Hafenklang", besetzung: [{ id: "b1", rolle: `${G}-rolle`, person_id: "lisa" }, { id: "b2", rolle: `${G}-rolle2`, person_id: "kim" }], gruppen: [] },
    { id: "nf", titel: "Nachtfahrt", besetzung: [{ id: "b3", rolle: "Fahrer", person_id: "ole" }], gruppen: [], archiviert: true },
  ];
  const T = (id, datum, prod, extra = {}) => ({ ...t.neuerTermin(id, datum, prod), status: "fest", raum_id: "r1", beteiligte: [{ typ: "besetzung", produktion_id: prod }], notiz: `${G}-terminnotiz`, ...extra });
  d.termine = [
    T("p1", "2027-03-01", "hk", { art: "probe", von: "10:00", bis: "16:00" }),
    ...Array.from({ length: 10 }, (_, i) => T(`v${i}`, `2027-06-${String(i + 10).padStart(2, "0")}`, "hk", { art: "vorstellung", von: "19:30", bis: "21:00" })),
    T("n1", "2027-02-01", "nf", { art: "vorstellung", von: "20:00", bis: "21:30" }),
  ];
  d.zeitraeume = [{ id: "z1", name: "Hafenklang 2027", art: "projekt", von: "2027-03-01", bis: "2027-06-30", archiviert: false, antrag: { projekt_id: "a3k-proj-1", name: "Hafenklang", produktionen: ["hk"], gesehen_stand: { titel: "Hafenklang", von: "2027-03-01", bis: "2027-06-30" } } }];
  const V = (id, person, prod, posten, extra = {}) => ({ ...h.leerHonorar(id), person_id: person, produktion_id: prod, posten, vertrag: { status: "unterschrieben", am: "2027-01-15" }, notiz: `${G}-honorarnotiz`, ...extra });
  d.honorare = [
    V("h-lisa", "lisa", "hk", [{ id: "a", einheit: "pauschal", satz_cent: 150000, menge: null }, { id: "b", einheit: "vorstellung", satz_cent: 20000, menge: null }]),
    V("h-ole", "ole", "nf", [{ id: "c", einheit: "pauschal", satz_cent: 40000, menge: null }]),
    V("h-kim", "kim", "hk", [{ id: "d", einheit: "vorstellung", satz_cent: 25000, menge: null }]),
    V("h-offen", "kim", "nf", [{ id: "e", einheit: "pauschal", satz_cent: 99999, menge: null }]), // nicht abgerechnet
  ];
  return d;
}

/** Fassung 1: drei Abrechnungen, mit den ECHTEN Funktionen aus honorare.js. */
function fassung1() {
  let d = beispiel();
  d = h.abrechnen(d, "h-lisa", { id: "ab-lisa-1", am: "2027-07-01", projekt_id: "a3k-proj-1" });
  d = h.abrechnen(d, "h-ole", { id: "ab-ole-1", am: "2027-02-05", projekt_id: null });
  d = h.abrechnen(d, "h-kim", { id: "ab-kim-1", am: "2027-07-01", projekt_id: "a3k-proj-1" });
  return d;
}
/** Fassung 2: Lisa gleich, Ole zurückgenommen, Kim zurückgenommen und mit anderem Betrag neu abgerechnet. */
function fassung2() {
  let d = fassung1();
  d = h.abrechnungZuruecknehmen(d, "h-ole", "2027-07-03T09:00:00Z");
  d = h.abrechnungZuruecknehmen(d, "h-kim", "2027-07-03T09:00:00Z");
  d.termine = d.termine.map((x) => (x.id === "v9" ? { ...x, status: "abgesagt" } : x));
  d = h.abrechnen(d, "h-kim", { id: "ab-kim-2", am: "2027-07-03", projekt_id: "a3k-proj-1" });
  return d;
}

const MANIFEST_FELDER = ["abrechnungen", "app", "dateien", "erstellt_am", "format", "organisation", "uebergabe_id", "version"];
const ABRECHNUNG_FELDER = ["abgerechnet_am", "betrag_cent", "honorar_id", "id", "leistung_bis", "leistung_von", "person", "produktion", "projekt", "zweck"];

test("Manifest: genau die Felder aus §4.3, Abrechnungen eingefroren, in fester Reihenfolge", () => {
  const m = pb.honorareManifest(fassung1(), OPT);
  assert.deepEqual(Object.keys(m).sort(), MANIFEST_FELDER);
  assert.deepEqual([m.format, m.version, m.uebergabe_id, m.erstellt_am], ["dispo3000-honorare", 1, "u-1", "2027-07-02T10:00:00.000Z"]);
  assert.deepEqual(m.app, { name: "Dispo 3000", version: "0.3.0" });
  assert.deepEqual(m.organisation, { id: "org-dispo", name: "Freie Bühne Nord" });
  assert.deepEqual(m.dateien, []);
  for (const a of m.abrechnungen) assert.deepEqual(Object.keys(a).sort(), ABRECHNUNG_FELDER);
  assert.deepEqual(m.abrechnungen.map((a) => a.id), ["ab-ole-1", "ab-kim-1", "ab-lisa-1"], "nach Datum, dann id");
  assert.deepEqual(m.abrechnungen[2], {
    id: "ab-lisa-1",
    honorar_id: "h-lisa",
    person: { id: "lisa", name: "Lisa Muster" },
    produktion: { id: "hk", name: "Hafenklang" },
    projekt: { id: "a3k-proj-1", name: "Hafenklang" },
    betrag_cent: 350000,
    leistung_von: "2027-03-01",
    leistung_bis: "2027-06-19",
    abgerechnet_am: "2027-07-01",
    zweck: "Pauschale 1.500,00 € + 10 Vorstellungen × 200,00 €",
  });
});

test("Nichts geht verloren: archivierte Person/Produktion, ohne vollen Namen, ohne Projekt; nicht Abgerechnetes fehlt", () => {
  const m = pb.honorareManifest(fassung1(), OPT);
  const ole = m.abrechnungen[0];
  assert.deepEqual(ole.person, { id: "ole", name: "Ole" }, "ohne vollen Namen: Rufname");
  assert.deepEqual(ole.produktion, { id: "nf", name: "Nachtfahrt" }, "archivierte Produktion zählt");
  assert.equal(ole.projekt, null, "kein Projekt = null, nicht weggelassen");
  assert.ok("projekt" in ole);
  assert.ok(!m.abrechnungen.some((a) => a.honorar_id === "h-offen"));
  // Person oder Produktion weg (eigentlich unmöglich): trotzdem dabei, Name leer.
  const d = fassung1();
  d.personen = d.personen.filter((p) => p.id !== "lisa");
  d.produktionen = d.produktionen.filter((p) => p.id !== "nf");
  const m2 = pb.honorareManifest(d, OPT);
  assert.equal(m2.abrechnungen.length, 3);
  assert.deepEqual(m2.abrechnungen.find((a) => a.id === "ab-lisa-1").person, { id: "lisa", name: "" });
  assert.deepEqual(m2.abrechnungen.find((a) => a.id === "ab-ole-1").produktion, { id: "nf", name: "" });
  // Kaputte gespeicherte Abrechnung wird nicht geschickt.
  d.honorare[0].abrechnung.betrag_cent = -5;
  assert.ok(!pb.honorareManifest(d, OPT).abrechnungen.some((a) => a.id === "ab-lisa-1"));
});

test("Leerer Stand ist gültig: die letzte Abrechnung zurückgenommen = leere Liste", () => {
  let d = fassung1();
  for (const id of ["h-lisa", "h-ole", "h-kim"]) d = h.abrechnungZuruecknehmen(d, id);
  const m = pb.honorareManifest(d, OPT);
  assert.deepEqual(m.abrechnungen, []);
  assert.deepEqual(Object.keys(m).sort(), MANIFEST_FELDER);
  assert.deepEqual(pb.honorareManifest(beispiel(), OPT).abrechnungen, [], "noch nie abgerechnet");
});

test("Zweite Fassung: Betrag ändert sich nie unter derselben id – neu abgerechnet = neue id, gleiche honorar_id", () => {
  const a1 = pb.honorareManifest(fassung1(), OPT).abrechnungen;
  const a2 = pb.honorareManifest(fassung2(), { ...OPT, uebergabeId: "u-2" }).abrechnungen;
  assert.deepEqual(a2.map((a) => a.id), ["ab-lisa-1", "ab-kim-2"]);
  assert.deepEqual(a2[0], a1.find((a) => a.id === "ab-lisa-1"), "Lisa unverändert");
  assert.equal(a1.find((a) => a.id === "ab-kim-1").betrag_cent, 250000);
  assert.equal(a2[1].betrag_cent, 225000);
  assert.equal(a2[1].honorar_id, "h-kim");
  // Unveränderter Stand -> gleicher Inhalt (nur uebergabe_id/erstellt_am wechseln).
  assert.deepEqual(pb.honorareManifest(fassung1(), OPT), pb.honorareManifest(fassung1(), OPT));
});

test("Wächter: nie Vertrag, Notizen, Kontakte, Sperrgründe, Rollen, Termine, Posten im Einzelnen", () => {
  const d = fassung1();
  // Unbekannte Felder auf jeder Ebene dürfen nicht mitwandern.
  for (const x of [d, ...d.personen, ...d.produktionen, ...d.honorare, ...d.honorare.map((y) => y.abrechnung).filter(Boolean)]) x.neu_feld = `${G}-unbekannt`;
  const s = JSON.stringify(pb.honorareManifest(d, OPT));
  const i = s.indexOf(G);
  assert.equal(i, -1, `Geheimes im Manifest: …${s.slice(Math.max(0, i - 60), i + 40)}…`);
  for (const wort of ["vertrag", "notiz", "kontakt", "posten", "satz_cent", "sperr", "termine", "rolle", "unterschrieben", "neu_feld"]) assert.ok(!s.includes(wort), "im Manifest: " + wort);
});

test("Längen in echten Zeichen begrenzt", () => {
  const d = fassung1();
  d.personen[0].name = "Ä".repeat(500);
  d.produktionen[0].titel = "😀".repeat(500);
  const m = pb.honorareManifest(d, { ...OPT, organisation: { id: "x", name: "Ö".repeat(500) }, app: { version: "9".repeat(99) } });
  const lisa = m.abrechnungen.find((a) => a.id === "ab-lisa-1");
  assert.equal([...lisa.person.name].length, pb.MAX.name);
  assert.equal([...lisa.produktion.name].length, pb.MAX.name);
  assert.equal([...m.organisation.name].length, pb.MAX.name);
  assert.equal(m.app.version.length, pb.MAX.version);
});

// ---- Querprobe-Dateien (nur mit DISPO_BEISPIEL_ORDNER) ----
const ordner = process.env.DISPO_BEISPIEL_ORDNER;
if (ordner) {
  const opt = { ...OPT, organisation: { id: "dispo-org-beispiel", name: "Freie Bühne Nord (Beispiel)" } };
  const schreiben = (name, m) => fs.writeFileSync(path.join(ordner, name), JSON.stringify(m, null, 2) + "\n");
  schreiben("dispo-honorare-beispiel.json", pb.honorareManifest(fassung1(), { ...opt, uebergabeId: "dispo-beispiel-1" }));
  schreiben("dispo-honorare-beispiel-2.json", pb.honorareManifest(fassung2(), { ...opt, uebergabeId: "dispo-beispiel-2", jetzt: "2027-07-03T10:00:00.000Z" }));
  console.log(`  → Querprobe geschrieben nach ${ordner}`);
}

console.log(`\n${n} Tests bestanden.`);
