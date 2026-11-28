// Tests für die Gastspiel-Mappe (src/lib/gastspielPdf.js). Start: npm test
import assert from "node:assert/strict";
import * as gp from "../src/lib/gastspielPdf.js";
import * as t from "../src/lib/termine.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("gastspielPdf.js");

// Zwei Marker: OK steht in Feldern, die auf die Mappe GEHÖREN (Kontakte,
// Unterkunft, Rider …); GEHEIM in allem, was NIE darauf darf.
const OK = "OK-MAPPE";
const G = "GEHEIM-XYZ";
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  const P = (id, rufname) => ({ id, rufname, name: `${G}-name`, abteilungen: [], kontakt: { email: `${G}@mail.de`, telefon: `0170-${id}` }, sperrtermine: [{ id: "s", von_datum: "2027-01-10", bis_datum: "2027-01-10", ganztags: true, von: "", bis: "", grund: `${G}-grund` }], archiviert: false });
  d.personen = [P("lea", "Lea"), P("ole", "Ole"), P("kim", "Kim")];
  d.spielstaetten = [
    { id: "s1", name: "Kulturfabrik", adresse: `${OK}-Markt 5\n04177 Leipzig`, raeume: [{ id: "r1", name: "Saal" }], barrierefrei: { merkmale: [], anfahrt: "", kontakt: { name: `${G}-bf`, telefon: "", email: "" } }, vor_ort: { name: `${OK}-Ben`, telefon: `${OK}-vo-tel`, email: "ben@kf.de", technik: `${OK}-Bühne 8 × 6 m`, laden: `${OK}-Rampe Hof` } },
    { id: "s2", name: "Heimhalle", adresse: "", raeume: [{ id: "r2", name: "Probebühne" }], vor_ort: { name: `${G}-anderer-ort`, telefon: "", email: "", technik: "", laden: "" } },
  ];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: `${G}-rolle`, person_id: "lea" }], gruppen: [] }];
  d.gastspiele = [
    { id: "g1", name: "Leipzig", produktion_id: "p", spielstaette_id: "s1", kontakt: { name: `${OK}-Inês`, rolle: "Produktionsleitung", telefon: `${OK}-gt`, email: "ines@kf.de" }, unterkunft: { name: `${OK}-Hotel`, adresse: "Am Markt 1", telefon: `${OK}-ht`, hinweise: `${OK}-4 DZ` }, anreise: `${OK}-ICE 1543`, rider: `${OK}-Rider v3`, notiz: `${G}-gnotiz`, archiviert: false },
    { id: "g2", name: "Wien", produktion_id: "p", spielstaette_id: "s2", kontakt: { name: `${G}-wien`, rolle: "", telefon: "", email: "" }, unterkunft: { name: "", adresse: "", telefon: "", hinweise: "" }, anreise: "", rider: "", notiz: "", archiviert: false },
  ];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", gastspiel_id: "g1", hinweis: `${OK}-hinweis`, notiz: `${G}-notiz`, ...extra });
  const wer = (...ids) => ids.map((person_id) => ({ typ: "person", person_id }));
  d.termine = [
    T("a", "2027-01-22", { art: "reise", von: "08:00", bis: "13:00", beteiligte: wer("lea", "ole") }),
    T("b", "2027-01-22", { art: "aufbau", von: "14:00", bis: "19:00", raum_id: "r1", beteiligte: wer("ole") }),
    T("c", "2027-01-23", { art: "vorstellung", von: "20:00", bis: "22:15", raum_id: "r1", beteiligte: [{ typ: "besetzung", produktion_id: "p" }] }),
    T("d", "2027-01-24", { art: "reise", status: "entwurf", beteiligte: wer("kim") }),
    T("e", "2027-01-24", { art: "abbau", status: "abgesagt", beteiligte: wer("kim") }),
    T("w", "2027-03-01", { gastspiel_id: "g2", titel: `${G}-wien-termin` }),
    T("x", "2027-01-23", { gastspiel_id: null, titel: `${G}-heim` }),
  ];
  d.berichte = [{ id: "br", termin_id: "c", art: "abend", einlass: "", beginn: "", pause_von: "", pause_bis: "", ende: "", zuschauer: 99, rollstuhl: null, quelle: "hand", vorkommnisse: `${G}-vorkommnis`, geaendert_am: "" }];
  d.quittungen = [{ schluessel: "x", grund: `${G}-quittung`, wert: 1, am: "2027-01-01" }];
  d.honorare = [{ id: "hx", person_id: d.personen[0].id, produktion_id: d.produktionen[0].id, posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654, menge: null }], vertrag: { status: "unterschrieben", am: "2027-01-01" }, von: "", bis: "", notiz: `${G}-honorar`, geaendert_am: "" }];
  d.gagen = [{ id: "gx", gastspiel_id: "g1", betrag_cent: 987654, reisekosten: { art: "pauschal", betrag_cent: 987654 }, vertrag: { status: "keiner", am: "" }, notiz: `${G}-gage`, geaendert_am: "" }];
  // Versionen (D2f) sind Gedankenspiele: nichts davon darf in eine Ausgabe.
  d.versionen = [{ id: "vx", name: `${G}-version`, ausschnitt: { von: "2027-01-01", bis: "2027-03-31", produktionen: [], raeume: [] }, grundlage: "leer", angelegt_am: "", status: "offen", archiviert: false, basis: [], termine: [{ ...d.termine[0], id: "vt", art: "vorstellung", titel: `${G}-versionstermin`, hinweis: `${G}-vhinweis`, status: "fest", oeffentlich: true, von: "19:30", bis: "21:00" }] }];
  return d;
}
const STAND = { stand: "2027-01-15" };
const alles = (x) => JSON.stringify(x);

test("Wächter: nie Notizen, Sperrgründe, Berichte, volle Namen, Mails des Teams, andere Gastspiele – in allen Varianten", () => {
  const d = beispiel();
  for (const opt of [gp.MAPPE_STANDARD, { entwuerfe: true, abgesagte: true, telefon: true }, { entwuerfe: false, abgesagte: false, telefon: true }]) {
    const m = gp.mappeModell(d, "g1", opt, STAND);
    for (const x of [m, gp.mappeDok(m)]) {
      const s = alles(x);
      assert.ok(!/987654|9\.?876,54/.test(s), "Honorar-Betrag im Ergebnis");
      const i = s.indexOf(G);
      assert.equal(i, -1, `Geheimes in der Mappe: …${s.slice(Math.max(0, i - 40), i + 40)}…`);
    }
  }
});

test("Was auf die Mappe gehört, steht drauf", () => {
  const s = alles(gp.mappeDok(gp.mappeModell(beispiel(), "g1", gp.MAPPE_STANDARD, STAND)));
  for (const teil of ["Markt 5", "Ben", "vo-tel", "Bühne 8", "Rampe Hof", "Inês", "gt", "Hotel", "ht", "4 DZ", "ICE 1543", "Rider v3", "hinweis"]) {
    assert.ok(s.includes(`${OK}-${teil}`), `fehlt: ${teil}`);
  }
});

test("Standard: nur feste + abgesagte; Entwürfe werden gezählt; Team nur Rufnamen, ohne Telefon", () => {
  const m = gp.mappeModell(beispiel(), "g1", gp.MAPPE_STANDARD, STAND);
  assert.deepEqual(m.tage.map((x) => x.datum), ["2027-01-22", "2027-01-23", "2027-01-24"]);
  assert.equal(m.anzahl, 4);
  assert.equal(m.entwuerfeFehlen, 1);
  assert.match(m.tage[2].zeilen[0].zellen[1], /^ABGESAGT – Abbau/);
  assert.deepEqual(m.team, [{ rufname: "Lea" }, { rufname: "Ole" }], "Kim nur in Entwurf/abgesagt -> nicht im Team");
  assert.equal(m.zeitraum, "22.01.2027 – 23.01.2027", "Zeitraum ohne Abgesagtes");
  const dok = gp.mappeDok(m);
  assert.equal(dok.bloecke[0].text, "Gastspiel-Mappe – Leipzig");
  assert.match(dok.bloecke[2].text, /nur für das reisende Team und den Gastgeber/);
  assert.ok(!alles(dok).includes("0170-"), "keine Telefonnummern ohne Häkchen");
  assert.equal(dok.bloecke.at(-1).art, "text", "kein Abstand am Ende");
});

test("Mit Häkchen: Entwürfe und Telefon des Teams; Abgesagte lassen sich weglassen", () => {
  const m = gp.mappeModell(beispiel(), "g1", { entwuerfe: true, abgesagte: false, telefon: true }, STAND);
  assert.equal(m.anzahl, 4);
  assert.equal(m.entwuerfeFehlen, 0);
  assert.deepEqual(m.team, [{ rufname: "Kim", telefon: "0170-kim" }, { rufname: "Lea", telefon: "0170-lea" }, { rufname: "Ole", telefon: "0170-ole" }]);
  const team = gp.mappeDok(m).bloecke.find((x) => x.art === "tabelle" && x.spalten[0].titel === "Name");
  assert.equal(team.zeilen[1].zellen[1], "0170-lea");
});

test("Leere Abschnitte fallen weg; ohne Spielstätte und Termine geht es auch", () => {
  const d = beispiel();
  d.gastspiele.push({ id: "g3", name: "Graz: Festival/2027", produktion_id: null, spielstaette_id: null, kontakt: {}, unterkunft: {}, anreise: "", rider: "", notiz: "", archiviert: false });
  const m = gp.mappeModell(d, "g3", gp.MAPPE_STANDARD, STAND);
  const dok = gp.mappeDok(m);
  assert.deepEqual(dok.bloecke.filter((x) => x.art === "zwischen").map((x) => x.text), ["Tagesablauf"]);
  assert.equal(dok.bloecke.at(-1).text, "Noch keine Termine eingetragen.");
  assert.equal(gp.mappeDateiname(m), "Gastspiel-Mappe Graz: Festival/2027", "Rust ersetzt : und / beim Speichern");
  assert.equal(gp.mappeModell(d, "gibt-es-nicht", gp.MAPPE_STANDARD, STAND), null);
  // Nur Entwürfe: eigener Satz statt leerer Tabelle
  const e = beispiel();
  e.termine = e.termine.map((x) => (x.gastspiel_id === "g1" ? { ...x, status: "entwurf" } : x));
  const em = gp.mappeModell(e, "g1", gp.MAPPE_STANDARD, STAND);
  assert.equal(em.entwuerfeFehlen, 5);
  assert.ok(gp.mappeDok(em).bloecke.some((x) => x.text === "Noch keine festen Termine."));
});

console.log(`\n${n} Tests bestanden.`);
