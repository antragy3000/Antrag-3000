// Tests für Tages- und Wochendispo (src/lib/ausgabe.js). Start: npm test
import assert from "node:assert/strict";
import * as a from "../src/lib/ausgabe.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

const GEHEIM = "GEHEIM-XYZ";
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00.000Z", "0.2.0");
  d.personen = [
    { id: "lea", rufname: "Lea", name: `Lea ${GEHEIM}-name`, abteilungen: ["Ensemble"], kontakt: { email: `${GEHEIM}@mail.de`, telefon: `${GEHEIM}-tel` }, sperrtermine: [{ id: "s", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: `${GEHEIM}-grund` }], archiviert: false },
    { id: "kim", rufname: "Kim", name: "", abteilungen: ["Ensemble"], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
  ];
  d.spielstaetten = [{ id: "s1", name: "Halle Nord", raeume: [{ id: "r1", name: "Probebühne 2" }] }];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: "Ina", person_id: "lea" }, { id: "b2", rolle: "Ole", person_id: null }], gruppen: [] }];
  const T = (id, datum, von, bis, extra = {}) => ({ id, art: "probe", titel: "", datum, von, bis, produktion_id: "p", raum_id: "r1", status: "fest", beteiligte: [{ typ: "besetzung", produktion_id: "p" }], hinweis: "", notiz: `${GEHEIM}-notiz`, serie: null, ...extra });
  d.termine = [
    T("a", "2027-01-12", "10:00", "14:00", { titel: "Szene 4–6", hinweis: "Probenkleidung mitbringen" }),
    T("b", "2027-01-12", "13:00", "15:00", { art: "besprechung", produktion_id: null, raum_id: null, beteiligte: [{ typ: "person", person_id: "kim" }] }),
    T("c", "2027-01-13", "10:00", "12:00", { status: "entwurf" }),
    T("d", "2027-01-14", "10:00", "12:00", { status: "abgesagt" }),
    T("e", "2027-01-15", "20:00", "00:30", { art: "vorstellung" }),
  ];
  d.quittungen = [{ schluessel: "x", grund: `${GEHEIM}-quittung`, wert: 1, am: "2027-01-01" }];
  d.honorare = [{ id: "hx", person_id: d.personen[0].id, produktion_id: d.produktionen[0].id, posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654, menge: null }], vertrag: { status: "unterschrieben", am: "2027-01-01" }, von: "", bis: "", notiz: `${GEHEIM}-honorar`, geaendert_am: "" }];
  // Gastspiele + „vor Ort“ (D2d): nur für Planende.
  for (const s of d.spielstaetten) s.vor_ort = { name: `${GEHEIM}-vo-name`, telefon: `${GEHEIM}-vo-tel`, email: `${GEHEIM}@vorort.de`, technik: `${GEHEIM}-technik`, laden: `${GEHEIM}-laden` };
  d.gastspiele = [{ id: "gx", name: "Tour", produktion_id: null, spielstaette_id: "s1", kontakt: { name: `${GEHEIM}-gk`, rolle: "", telefon: `${GEHEIM}-gt`, email: `${GEHEIM}@gast.de` }, unterkunft: { name: `${GEHEIM}-hotel`, adresse: "", telefon: "", hinweise: `${GEHEIM}-zimmer` }, anreise: `${GEHEIM}-anreise`, rider: `${GEHEIM}-rider`, notiz: `${GEHEIM}-gnotiz`, archiviert: false }];
  // Berichte (D2c) gehören nicht in die Dispo.
  d.berichte = [
    { id: "ba", termin_id: "a", art: "probe", von: "10:00", bis: "14:00", geprobt: `${GEHEIM}-geprobt`, abwesend: [{ person_id: "kim", wie: "fehlte" }], punkte: [{ id: "x", text: `${GEHEIM}-punkt`, erledigt: false }], geaendert_am: "" },
    { id: "be", termin_id: "e", art: "abend", einlass: "", beginn: "", pause_von: "", pause_bis: "", ende: "", zuschauer: 98765, rollstuhl: null, quelle: "hand", vorkommnisse: `${GEHEIM}-vorkommnis`, geaendert_am: "" },
  ];
  // Versionen (D2f) sind Gedankenspiele: nichts davon darf in eine Ausgabe.
  d.versionen = [{ id: "vx", name: `${GEHEIM}-version`, ausschnitt: { von: "2027-01-01", bis: "2027-03-31", produktionen: [], raeume: [] }, grundlage: "leer", angelegt_am: "", status: "offen", archiviert: false, basis: [], termine: [{ ...d.termine[0], id: "vt", art: "vorstellung", titel: `${GEHEIM}-versionstermin`, hinweis: `${GEHEIM}-vhinweis`, status: "fest", oeffentlich: true, von: "19:30", bis: "21:00" }] }];
  return d;
}
const stand = { stand: "2026-11-28" };

console.log("ausgabe.js");

test("Nichts Privates aufs Blatt: Notiz, Kontakte, volle Namen, Gründe, Warnungen", () => {
  const d = beispiel();
  for (const opt of [a.OPTIONEN_STANDARD, { entwuerfe: true, abgesagte: true }]) {
    const w = JSON.stringify(a.wochenDispo(d, "2027-01-11", opt, stand));
    const tg = JSON.stringify(a.tagesDispo(d, "2027-01-12", opt, stand));
    for (const s of [w, tg]) {
      assert.ok(!/987654|9\.?876,54/.test(s), "Honorar-Betrag im Ergebnis");
      assert.ok(!s.includes(GEHEIM), "Geheimes taucht auf: " + s.slice(s.indexOf(GEHEIM) - 40, s.indexOf(GEHEIM) + 40));
      assert.ok(!s.includes("Doppelbelegung") && !s.includes("nicht verfügbar") && !s.includes("Warnung"));
    }
  }
});

test("Tagesdispo: Zeilen mit Rufnamen, offenen Rollen und Hinweis", () => {
  const { dok, name, anzahl } = a.tagesDispo(beispiel(), "2027-01-12", a.OPTIONEN_STANDARD, stand);
  assert.equal(anzahl, 2);
  assert.equal(name, "Tagesdispo 2027-01-12 Freie Bühne");
  assert.equal(dok.quer, false);
  assert.equal(dok.bloecke[0].text, "Tagesdispo – Dienstag, 12.01.2027");
  const tab = dok.bloecke.find((b) => b.art === "tabelle");
  assert.deepEqual(tab.zeilen[0].zellen, ["10:00–14:00", "Probe · Salz im Wind\nSzene 4–6", "Probebühne 2 · Halle Nord", "Lea\nnoch offen: Ole", "Probenkleidung mitbringen"]);
  assert.deepEqual(tab.zeilen[1].zellen, ["13:00–15:00", "Besprechung", "–", "Kim", ""]);
  assert.match(dok.kopfzeile, /Stand 28\.11\.2026/);
  // leerer Tag
  const leer = a.tagesDispo(beispiel(), "2027-01-20", a.OPTIONEN_STANDARD, stand);
  assert.equal(leer.anzahl, 0);
  assert.ok(leer.dok.bloecke.some((b) => b.text === "An diesem Tag ist nichts geplant."));
});

test("Entwürfe nur auf Wunsch und dann gekennzeichnet; abgesagte als ABGESAGT", () => {
  const d = beispiel();
  const ohne = a.wochenDispo(d, "2027-01-11", a.OPTIONEN_STANDARD, stand);
  const texte = (r) => r.dok.bloecke.find((b) => b.art === "tabelle").zeilen.map((z) => z.zellen[1] ?? z.zellen[0]);
  assert.ok(!texte(ohne).some((x) => x.includes("Entwurf")));
  assert.ok(texte(ohne).includes("ABGESAGT – Probe · Salz im Wind"));
  const mit = a.wochenDispo(d, "2027-01-11", { entwuerfe: true, abgesagte: false }, stand);
  assert.ok(texte(mit).includes("(Entwurf) Probe · Salz im Wind"));
  assert.ok(!texte(mit).some((x) => x.startsWith("ABGESAGT")));
  assert.match(mit.dok.bloecke.find((b) => b.art === "klein").text, /„\(Entwurf\)“ = noch nicht fest/);
});

test("Wochendispo: alle 7 Tage, leere Tage, Über-Nacht nur am Starttag, Dateiname mit KW", () => {
  const r = a.wochenDispo(beispiel(), "2027-01-11", a.OPTIONEN_STANDARD, stand);
  const tab = r.dok.bloecke.find((b) => b.art === "tabelle");
  const gruppen = tab.zeilen.filter((z) => z.gruppe).map((z) => z.zellen[0]);
  assert.equal(gruppen.length, 7);
  assert.equal(gruppen[0], "Montag, 11.01.2027");
  // Montag ist leer
  assert.deepEqual(tab.zeilen[1].zellen, ["", "nichts geplant", "", "", ""]);
  // Vorstellung Fr 20:00–00:30 steht nur am Freitag
  const nachFr = tab.zeilen.slice(tab.zeilen.findIndex((z) => z.zellen[0] === "Freitag, 15.01.2027"));
  assert.equal(nachFr[1].zellen[0], "Fr 20:00–00:30 (+1 Tag)");
  assert.deepEqual(nachFr[3].zellen, ["", "nichts geplant", "", "", ""], "Samstag leer");
  assert.equal(r.dok.quer, true);
  assert.equal(r.anzahl, 4, "a, b, d (abgesagt), e – ohne Entwurf c");
  assert.equal(r.name, "Wochendispo 2027-KW02 Freie Bühne");
  // KW 53 gehört zum Jahr ihres Donnerstags
  assert.equal(a.wochenDispo(beispiel(), "2026-12-28", a.OPTIONEN_STANDARD, stand).name, "Wochendispo 2026-KW53 Freie Bühne");
});

test("Abendspielleitung steht bei der Vorstellung (nur der Rufname)", () => {
  const d = beispiel();
  d.termine = d.termine.map((x) => (x.id === "e" ? { ...x, abendspielleitung_id: "lea" } : x));
  const zeile = a.terminZeile(d, d.termine.find((x) => x.id === "e"));
  assert.equal(zeile.zellen[1], "Vorstellung · Salz im Wind\nAbendspielleitung: Lea");
  assert.ok(!JSON.stringify(zeile).includes("GEHEIM"));
  // Bei einer Probe zählt das Feld nicht.
  const probe = a.terminZeile(d, { ...d.termine[0], abendspielleitung_id: "lea" });
  assert.ok(!probe.zellen[1].includes("Abendspielleitung"));
});

console.log(`\n${n} Tests bestanden.`);
