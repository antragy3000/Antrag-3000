// Tests für Berichte als PDF (src/lib/berichtPdf.js). Start: npm test
import assert from "node:assert/strict";
import * as bp from "../src/lib/berichtPdf.js";
import * as r from "../src/lib/berichte.js";
import * as t from "../src/lib/termine.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("berichtPdf.js");

const G = "GEHEIM-XYZ";
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  const P = (id, rufname) => ({ id, rufname, name: `${G}-name`, abteilungen: [], kontakt: { email: `${G}@mail.de`, telefon: `${G}-tel` }, sperrtermine: [{ id: "s", von_datum: "2027-01-10", bis_datum: "2027-01-10", ganztags: true, von: "", bis: "", grund: `${G}-grund` }], archiviert: false });
  d.personen = [P("lea", "Lea"), P("ole", "Ole"), P("kim", "Kim")];
  d.spielstaetten = [{ id: "s1", name: "Halle Nord", adresse: "", raeume: [{ id: "r1", name: "Studiobühne" }], barrierefrei: { merkmale: [], anfahrt: "", kontakt: { name: `${G}-kontakt`, telefon: "", email: "" } } }];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: `${G}-rolle`, person_id: "lea" }, { id: "b2", rolle: "Tom", person_id: "ole" }], gruppen: [], inhaltshinweise: [], ticketlink: "" }];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", raum_id: "r1", hinweis: `${G}-hinweis`, notiz: `${G}-notiz`, ...extra });
  d.termine = [
    T("p1", "2027-01-10"),
    T("v1", "2027-01-14", { art: "vorstellung", von: "19:30", bis: "21:10", barrierefrei: { angebote: ["audiodeskription"], uebertitel: "", tastfuehrung: "" } }),
    T("v2", "2027-01-15", { art: "vorstellung", von: "19:30", bis: "21:10" }),
    T("v3", "2027-01-16", { art: "vorstellung", status: "abgesagt" }),
    T("v4", "2027-01-17", { art: "vorstellung", status: "entwurf" }),
    T("v5", "2027-02-20", { art: "vorstellung" }),
  ];
  d.quittungen = [{ schluessel: "x", grund: `${G}-quittung`, wert: 1, am: "2027-01-01" }];
  d.honorare = [{ id: "hx", person_id: d.personen[0].id, produktion_id: d.produktionen[0].id, posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654, menge: null }], vertrag: { status: "unterschrieben", am: "2027-01-01" }, von: "", bis: "", notiz: `${G}-honorar`, geaendert_am: "" }];
  // Gastspiele + „vor Ort“ (D2d): nur für Planende.
  for (const s of d.spielstaetten) s.vor_ort = { name: `${G}-vo-name`, telefon: `${G}-vo-tel`, email: `${G}@vorort.de`, technik: `${G}-technik`, laden: `${G}-laden` };
  d.gastspiele = [{ id: "gx", name: "Tour", produktion_id: null, spielstaette_id: "s1", kontakt: { name: `${G}-gk`, rolle: "", telefon: `${G}-gt`, email: `${G}@gast.de` }, unterkunft: { name: `${G}-hotel`, adresse: "", telefon: "", hinweise: `${G}-zimmer` }, anreise: `${G}-anreise`, rider: `${G}-rider`, notiz: `${G}-gnotiz`, archiviert: false }];
  d.berichte = [
    { id: "b1", termin_id: "p1", art: "probe", von: "10:05", bis: "14:10", geprobt: "Szene 3", abwesend: [{ person_id: "kim", wie: "fehlte" }, { person_id: "ole", wie: "spaeter" }], punkte: [{ id: "a", text: "Koffer besorgen", erledigt: false }, { id: "b", text: "Licht 12", erledigt: true }], geaendert_am: "2027-01-10T15:00:00Z" },
    { id: "b2", termin_id: "v1", art: "abend", einlass: "19:00", beginn: "19:32", pause_von: "", pause_bis: "", ende: "21:15", zuschauer: 112, rollstuhl: 3, quelle: "hand", vorkommnisse: "", geaendert_am: "" },
    { id: "b3", termin_id: "v3", art: "abend", einlass: "", beginn: "", pause_von: "", pause_bis: "", ende: "", zuschauer: 999, rollstuhl: null, quelle: "hand", vorkommnisse: "", geaendert_am: "" },
  ];
  // Versionen (D2f) sind Gedankenspiele: nichts davon darf in eine Ausgabe.
  d.versionen = [{ id: "vx", name: `${G}-version`, ausschnitt: { von: "2027-01-01", bis: "2027-03-31", produktionen: [], raeume: [] }, grundlage: "leer", angelegt_am: "", status: "offen", archiviert: false, basis: [], termine: [{ ...d.termine[0], id: "vt", art: "vorstellung", titel: `${G}-versionstermin`, hinweis: `${G}-vhinweis`, status: "fest", oeffentlich: true, von: "19:30", bis: "21:00" }] }];
  return d;
}
const STAND = { stand: "2027-01-31" };

test("Wächter: keine vollen Namen, Kontakte, Sperrgründe, Notizen, Hinweise, Rollen, Quittungen", () => {
  const d = beispiel();
  const teile = [
    bp.berichtModell(d, "p1", STAND),
    bp.berichtDok(bp.berichtModell(d, "p1", STAND)),
    bp.berichtModell(d, "v1", STAND),
    bp.berichtDok(bp.berichtModell(d, "v1", STAND)),
    bp.uebersichtModell(d, { von: "2027-01-01", bis: "2027-03-31", heute: "2027-03-31", ...STAND }),
    bp.uebersichtDok(bp.uebersichtModell(d, { von: "2027-01-01", bis: "2027-03-31", heute: "2027-03-31", ...STAND })),
  ];
  for (const x of teile) {
    const s = JSON.stringify(x);
    assert.ok(!/987654|9\.?876,54/.test(s), "Honorar-Betrag im Ergebnis");
    const i = s.indexOf(G);
    assert.equal(i, -1, `Geheimes im PDF: …${s.slice(Math.max(0, i - 40), i + 40)}…`);
  }
});

test("Probenbericht: Rufnamen, Zeit, geprobt, offene Punkte mit Stand", () => {
  const m = bp.berichtModell(beispiel(), "p1", STAND);
  assert.deepEqual(m.fehlten, ["Kim"]);
  assert.deepEqual(m.spaeter, ["Ole"]);
  assert.equal(m.zeit, "10:05–14:10");
  assert.equal(m.geaendert, "10.01.2027");
  const dok = bp.berichtDok(m);
  assert.equal(dok.bloecke[0].text, "Probenbericht – Sonntag, 10.01.2027");
  assert.match(dok.bloecke[2].text, /intern, nur für die Leitung/);
  const punkte = dok.bloecke.filter((x) => x.art === "tabelle").at(-1);
  assert.deepEqual(punkte.zeilen.map((z) => z.zellen[1]), ["offen", "erledigt"]);
  assert.equal(bp.berichtModell(beispiel(), "v2", STAND), null, "ohne Bericht kein Blatt");
});

test("Abendbericht: nur ausgefüllte Ablauf-Zeilen, Zahlen, leere Vorkommnisse = keine", () => {
  const dok = bp.berichtDok(bp.berichtModell(beispiel(), "v1", STAND));
  const tab = dok.bloecke.find((x) => x.art === "tabelle");
  assert.deepEqual(tab.zeilen.map((z) => z.zellen[0]), ["Einlass", "Beginn", "Ende", "Zuschauer:innen", "davon auf Rollstuhlplätzen"]);
  assert.equal(tab.zeilen[3].zellen[1], "112");
  assert.equal(dok.bloecke.at(-1).text, "keine");
});

test("Zuschauer-Übersicht: nur feste Vorstellungen bis heute; fehlende Zahl sichtbar; Summe", () => {
  const m = bp.uebersichtModell(beispiel(), { von: "2027-01-01", bis: "2027-03-31", heute: "2027-01-31", ...STAND });
  assert.deepEqual(m.vorstellungen.map((v) => v.tag), ["Donnerstag, 14.01.2027", "Freitag, 15.01.2027"], "ohne Abgesagte, Entwürfe, Zukunft");
  assert.deepEqual(m.summe, { vorstellungen: 2, mitZahl: 1, zuschauer: 112, rollstuhl: 3, mitAngebot: 1 });
  const dok = bp.uebersichtDok(m);
  const tab = dok.bloecke.find((x) => x.art === "tabelle");
  assert.equal(tab.zeilen[1].zellen[4], "fehlt");
  assert.ok(tab.zeilen.at(-1).fett);
  assert.match(dok.bloecke[2].text, /Bei 1 Vorstellung fehlt die Zahl noch/);
  const leer = bp.uebersichtDok(bp.uebersichtModell(beispiel(), { von: "2028-01-01", bis: "2028-01-31", heute: "2028-02-01", ...STAND }));
  assert.ok(leer.bloecke.some((x) => x.text === "In diesem Zeitraum gab es keine festen Vorstellungen."));
});

test("Personen, die es nicht mehr gibt, fallen still weg", () => {
  const d = beispiel();
  d.personen = d.personen.filter((p) => p.id !== "kim");
  assert.deepEqual(bp.berichtModell(d, "p1", STAND).fehlten, []);
  assert.equal(r.berichtKurz(d.berichte[0]), "1 fehlte · 1 kam später · 1 offener Punkt", "Kurzinfo zählt den Bericht, wie er ist");
});

console.log(`\n${n} Tests bestanden.`);
