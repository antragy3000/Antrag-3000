// Tests für Honorare und Gagen als PDF (src/lib/honorarPdf.js). Start: npm test
import assert from "node:assert/strict";
import * as hp from "../src/lib/honorarPdf.js";
import * as g from "../src/lib/gastspiele.js";
import * as t from "../src/lib/termine.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("honorarPdf.js");

const G = "GEHEIM-XYZ";
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  const P = (id, rufname) => ({ id, rufname, name: `${G}-name`, abteilungen: [], kontakt: { email: `${G}@mail.de`, telefon: `${G}-tel` }, sperrtermine: [{ id: "s", von_datum: "2027-01-10", bis_datum: "2027-01-10", ganztags: true, von: "", bis: "", grund: `${G}-grund` }], archiviert: false });
  d.personen = [P("lea", "Lea"), P("ole", "Ole")];
  d.spielstaetten = [{ id: "s1", name: "Halle", raeume: [{ id: "r1", name: "Saal" }] }];
  d.produktionen = [
    { id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: `${G}-rolle`, person_id: "lea" }, { id: "b2", rolle: "Tom", person_id: "ole" }], gruppen: [] },
    { id: "q", titel: "Nachtfahrt", besetzung: [], gruppen: [] },
  ];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", raum_id: "r1", beteiligte: [{ typ: "besetzung", produktion_id: "p" }], notiz: `${G}-notiz`, hinweis: `${G}-hinweis`, ...extra });
  d.termine = [T("v1", "2027-01-07", { art: "vorstellung", von: "19:30", bis: "21:00" }), T("v2", "2027-01-08", { art: "vorstellung", von: "19:30", bis: "21:00" }), T("r", "2027-02-01", { art: "reise", gastspiel_id: "g1", beteiligte: [] })];
  d.honorare = [
    { id: "h1", person_id: "lea", produktion_id: "p", posten: [{ id: "a", einheit: "pauschal", satz_cent: 150000, menge: null }, { id: "b", einheit: "vorstellung", satz_cent: 25000, menge: null }], vertrag: { status: "unterschrieben", am: "2026-12-01" }, von: "", bis: "", notiz: `${G}-honorar`, geaendert_am: "" },
    { id: "h2", person_id: "ole", produktion_id: "p", posten: [{ id: "c", einheit: "vorstellung", satz_cent: 30000, menge: 5 }], vertrag: { status: "keiner", am: "" }, von: "", bis: "", notiz: `${G}-honorar2`, geaendert_am: "" },
  ];
  d.gastspiele = [
    { ...g.leerGastspiel("g1"), name: "Leipzig", produktion_id: "p", kontakt: { name: `${G}-gk`, rolle: "", telefon: "", email: "" }, notiz: `${G}-gnotiz` },
    { ...g.leerGastspiel("g2"), name: "Festival-Gast", richtung: "zu_uns", produktion_id: "q" },
  ];
  d.gagen = [
    { id: "ga1", gastspiel_id: "g1", betrag_cent: 450000, reisekosten: { art: "pauschal", betrag_cent: 35000 }, vertrag: { status: "verschickt", am: "2026-12-05" }, notiz: `${G}-gage`, geaendert_am: "" },
    { id: "ga2", gastspiel_id: "g2", betrag_cent: 200000, reisekosten: { art: "beleg", betrag_cent: 0 }, vertrag: { status: "keiner", am: "" }, notiz: "", geaendert_am: "" },
  ];
  d.quittungen = [{ schluessel: "x", grund: `${G}-quittung`, wert: 1, am: "2027-01-01" }];
  // Versionen (D2f) sind Gedankenspiele: nichts davon darf in eine Ausgabe.
  d.versionen = [{ id: "vx", name: `${G}-version`, ausschnitt: { von: "2027-01-01", bis: "2027-03-31", produktionen: [], raeume: [] }, grundlage: "leer", angelegt_am: "", status: "offen", archiviert: false, basis: [], termine: [{ ...d.termine[0], id: "vt", art: "vorstellung", titel: `${G}-versionstermin`, hinweis: `${G}-vhinweis`, status: "fest", oeffentlich: true, von: "19:30", bis: "21:00" }] }];
  return d;
}
const STAND = { stand: "2027-01-15" };

test("Wächter: keine Notizen, vollen Namen, Kontakte, Rollen, Sperrgründe, Termin-Hinweise", () => {
  for (const produktionId of [null, "p", "q"]) {
    const m = hp.geldModell(beispiel(), { produktionId, ...STAND });
    for (const x of [m, hp.geldDok(m)]) {
      const s = JSON.stringify(x);
      const i = s.indexOf(G);
      assert.equal(i, -1, `Geheimes im PDF: …${s.slice(Math.max(0, i - 40), i + 40)}…`);
    }
  }
});

test("Honorare je Produktion mit Summe, eigene Menge mit *, fehlender Vertrag markiert", () => {
  const m = hp.geldModell(beispiel(), { produktionId: null, ...STAND });
  assert.equal(m.gruppen.length, 1);
  assert.deepEqual(m.gruppen[0].zeilen.map((z) => [z.rufname, z.vereinbarung, z.betrag]), [
    ["Lea", "Pauschale 1.500,00 € + 2 Vorstellungen × 250,00 €", 200000],
    ["Ole", "5 Vorstellungen × 300,00 € *", 150000],
  ]);
  assert.equal(m.gruppen[0].summe, 350000);
  const dok = hp.geldDok(m);
  assert.ok(dok.quer);
  assert.match(dok.bloecke[2].text, /Vertraulich – nur für die Leitung/);
  assert.match(dok.bloecke[2].text, /\* = eigene Menge/);
  const tab = dok.bloecke.find((x) => x.art === "tabelle");
  assert.equal(tab.zeilen[1].zellen[3], "noch kein Vertrag – FEHLT");
  assert.ok(tab.zeilen.at(-1).fett);
  assert.equal(tab.zeilen.at(-1).zellen[5], "3.500,00 €");
  assert.equal(tab.zeilen[0].zellen[4], "–", "noch nicht abgerechnet");
  assert.doesNotMatch(dok.bloecke[2].text, /abgerechnete Honorare/);
});

test("Gagen: Richtung aus dem Gastspiel, Summen getrennt, Beleg zählt nicht, Filter nach Produktion", () => {
  const m = hp.geldModell(beispiel(), { produktionId: null, ...STAND });
  assert.deepEqual(m.gagen.map((x) => [x.gastspiel, x.richtung, x.gesamt]), [["Leipzig", "einnahme", 485000], ["Festival-Gast", "ausgabe", 200000]]);
  assert.equal(m.gagen[0].zeitraum, "01.02.2027");
  assert.deepEqual(m.summen, { honorare: 350000, einnahmen: 485000, ausgaben: 200000 });
  const dok = hp.geldDok(m);
  assert.equal(dok.bloecke[3].text, "Honorare zusammen: 3.500,00 €   ·   Gagen, die ihr bekommt: 4.850,00 €   ·   Gagen, die ihr zahlt: 2.000,00 € (Gagen mit Reisekosten-Pauschalen)");
  assert.equal(dok.bloecke.at(-1).art, "tabelle", "kein Abstand am Ende");
  const nurQ = hp.geldModell(beispiel(), { produktionId: "q", ...STAND });
  assert.deepEqual(nurQ.gagen.map((x) => x.gastspiel), ["Festival-Gast"]);
  assert.equal(nurQ.gruppen.length, 0);
  assert.equal(nurQ.umfang, "„Nachtfahrt“");
});

test("Abgerechnet (D5-9): Betrag, Zeitraum und Text eingefroren – Zeile und Summe gleich, auch nach Absage", () => {
  const d = beispiel();
  d.honorare[0].abrechnung = { id: "ab1", am: "2027-01-12", betrag_cent: 200000, von: "2027-01-07", bis: "2027-01-08", zweck: "Pauschale 1.500,00 € + 2 Vorstellungen × 250,00 €", projekt_id: null, projekt_name: "" };
  d.termine = d.termine.map((x) => (x.id === "v2" ? { ...x, status: "abgesagt" } : x));
  const m = hp.geldModell(d, { produktionId: null, ...STAND });
  const lea = m.gruppen[0].zeilen[0];
  assert.deepEqual([lea.betrag, lea.zeitraum, lea.abgerechnet, lea.vereinbarung], [200000, "07.01.2027 – 08.01.2027", "12.01.2027", "Pauschale 1.500,00 € + 2 Vorstellungen × 250,00 €"]);
  assert.equal(m.gruppen[0].summe, m.gruppen[0].zeilen.reduce((s, z) => s + z.betrag, 0), "Summe = Zeilen");
  assert.equal(m.summen.honorare, 350000);
  const dok = hp.geldDok(m);
  assert.match(dok.bloecke[2].text, /abgerechnete Honorare mit dem Betrag vom Tag der Abrechnung/);
  assert.equal(dok.bloecke.find((x) => x.art === "tabelle").zeilen[0].zellen[4], "12.01.2027");
});

test("Leer: ein Satz statt leerer Tabellen", () => {
  const d = beispiel();
  d.honorare = [];
  d.gagen = [];
  const dok = hp.geldDok(hp.geldModell(d, { produktionId: null, ...STAND }));
  assert.equal(dok.bloecke.at(-1).text, "Noch keine Honorare oder Gagen eingetragen.");
  assert.ok(!dok.bloecke.some((x) => x.art === "tabelle"));
});

console.log(`\n${n} Tests bestanden.`);
