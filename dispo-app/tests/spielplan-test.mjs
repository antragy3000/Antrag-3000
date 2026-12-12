// Tests für den öffentlichen Spielplan (src/lib/spielplan.js). Start: npm test
import assert from "node:assert/strict";
import * as sp from "../src/lib/spielplan.js";
import * as b from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("spielplan.js");

const G = "GEHEIM-XYZ";
function beispiel() {
  const d = neueOrganisation("Kollektiv Nordlicht", "2026-11-28T10:00:00Z", "0.1.0");
  d.personen = [
    { id: "lea", rufname: `${G}-rufname`, name: `${G}-name`, abteilungen: [], kontakt: { email: `${G}@mail.de`, telefon: `${G}-tel` }, sperrtermine: [{ id: "s", von_datum: "2027-01-14", bis_datum: "2027-01-14", ganztags: true, von: "", bis: "", grund: `${G}-grund` }], archiviert: false },
  ];
  d.spielstaetten = [
    { id: "s1", name: "Halle Nord", adresse: "Nordstraße 12\n22000 Hamburg", raeume: [{ id: "r1", name: "Studiobühne", kapazitaet: 120, rollstuhl: 4, begleitung: 4, merkmale: ["stufenlos"] }, { id: "r2", name: "Probebühne", kapazitaet: null, merkmale: [] }],
      barrierefrei: { merkmale: ["wc"], anfahrt: "U3 Nordstraße (Aufzug)", kontakt: { name: "Mia Öffentlich", telefon: "+49 40 123", email: "zugang@halle.de" } } },
    { id: "s2", name: "Unbenutzt", adresse: "", raeume: [{ id: "r9", name: "X" }], barrierefrei: { merkmale: [], anfahrt: "", kontakt: { name: "Nicht drin", telefon: "", email: "" } } },
  ];
  d.produktionen = [
    { id: "p", titel: 'Nachtfahrt <script>alert("x")</script>', dauer_min: 100, pause_min: 0, besetzung: [{ id: "b1", rolle: `${G}-rolle`, person_id: "lea" }], gruppen: [],
      inhaltshinweise: [{ id: "h", art: "stroboskop", text: "", zeitpunkt: "ca. Minute 40" }], ticketlink: "https://tickets.example/nachtfahrt?a=1&b=2" },
    { id: "q", titel: "Anderes Stück", besetzung: [], gruppen: [], inhaltshinweise: [], ticketlink: "javascript:alert(1)" },
  ];
  const T = (id, datum, extra = {}) => ({ id, art: "vorstellung", titel: "", datum, von: "19:30", bis: "21:10", produktion_id: "p", raum_id: "r1", status: "fest",
    beteiligte: [{ typ: "besetzung", produktion_id: "p" }], hinweis: `${G}-hinweis`, notiz: `${G}-notiz`,
    barrierefrei: { angebote: [], uebertitel: "", tastfuehrung: "" }, oeffentlich: true, serie: null, ...extra });
  d.termine = [
    T("a", "2027-01-14", { titel: "Premiere", barrierefrei: { angebote: ["audiodeskription", "uebertitel"], uebertitel: "DE/EN", tastfuehrung: "" } }),
    T("b", "2027-01-15", { titel: "=HYPERLINK(\"http://boese\")" }),
    T("c", "2027-01-16", { status: "entwurf", titel: `${G}-entwurf` }),
    T("d", "2027-01-17", { titel: `${G}-schulvorstellung`, oeffentlich: false }),
    T("e", "2027-01-18", { status: "abgesagt" }),
    T("f", "2027-01-14", { art: "probe", titel: `${G}-probe`, raum_id: "r2", von: "10:00", bis: "14:00" }),
    T("g", "2027-03-01", { titel: `${G}-ausserhalb` }),
    T("h", "2027-01-20", { produktion_id: "q", raum_id: "r1" }),
  ];
  d.quittungen = [{ schluessel: "x", grund: `${G}-quittung`, wert: 1, am: "2027-01-01" }];
  d.honorare = [{ id: "hx", person_id: d.personen[0].id, produktion_id: d.produktionen[0].id, posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654, menge: null }], vertrag: { status: "unterschrieben", am: "2027-01-01" }, von: "", bis: "", notiz: `${G}-honorar`, geaendert_am: "" }];
  // Gastspiele + „vor Ort“ (D2d): nur für Planende.
  for (const s of d.spielstaetten) s.vor_ort = { name: `${G}-vo-name`, telefon: `${G}-vo-tel`, email: `${G}@vorort.de`, technik: `${G}-technik`, laden: `${G}-laden` };
  d.gastspiele = [{ id: "gx", name: "Tour", produktion_id: null, spielstaette_id: "s1", kontakt: { name: `${G}-gk`, rolle: "", telefon: `${G}-gt`, email: `${G}@gast.de` }, unterkunft: { name: `${G}-hotel`, adresse: "", telefon: "", hinweise: `${G}-zimmer` }, anreise: `${G}-anreise`, rider: `${G}-rider`, notiz: `${G}-gnotiz`, archiviert: false }];
  // Berichte (D2c) bleiben intern – auch Zuschauerzahlen und Vorkommnisse.
  d.berichte = [
    { id: "ba", termin_id: "a", art: "abend", einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "21:10", zuschauer: 98765, rollstuhl: 1, quelle: "hand", vorkommnisse: `${G}-vorkommnis`, geaendert_am: "" },
    { id: "bf", termin_id: "f", art: "probe", von: "10:00", bis: "14:00", geprobt: `${G}-geprobt`, abwesend: [{ person_id: "lea", wie: "fehlte" }], punkte: [{ id: "x", text: `${G}-punkt`, erledigt: false }], geaendert_am: "" },
  ];
  // Versionen (D2f) sind Gedankenspiele: nichts davon darf in eine Ausgabe.
  d.versionen = [{ id: "vx", name: `${G}-version`, ausschnitt: { von: "2027-01-01", bis: "2027-03-31", produktionen: [], raeume: [] }, grundlage: "leer", angelegt_am: "", status: "offen", archiviert: false, basis: [], termine: [{ ...d.termine[0], id: "vt", art: "vorstellung", titel: `${G}-versionstermin`, hinweis: `${G}-vhinweis`, status: "fest", oeffentlich: true, von: "19:30", bis: "21:00" }] }];
  return d;
}
const ZEIT = { von: "2027-01-01", bis: "2027-01-31", stand: "2026-11-28" };

test("Wächter: nichts Privates in Modell, PDF, Webseite und CSV – auch mit Abgesagten", () => {
  for (const opt of [{}, { abgesagte: true }]) {
    const m = sp.spielplanModell(beispiel(), { ...ZEIT, ...opt });
    for (const [name, s] of [["Modell", JSON.stringify(m)], ["PDF", JSON.stringify(sp.alsDok(m))], ["HTML", sp.alsHtml(m)], ["CSV", sp.alsCsv(m)]]) {
      assert.ok(!/987654|9\.?876,54/.test(s), "Honorar-Betrag im Ergebnis");
      const i = s.indexOf(G);
      assert.equal(i, -1, `${name} enthält Geheimes: …${s.slice(Math.max(0, i - 40), i + 40)}…`);
      assert.ok(!s.includes("Nicht drin"), `${name}: unbenutzte Spielstätte`);
    }
  }
});

test("Auswahl: nur feste, öffentliche Vorstellungen im Zeitraum; Abgesagte nur auf Wunsch", () => {
  const m = sp.spielplanModell(beispiel(), ZEIT);
  assert.deepEqual(m.vorstellungen.map((v) => v.datum), ["2027-01-14", "2027-01-15", "2027-01-20"]);
  const mit = sp.spielplanModell(beispiel(), { ...ZEIT, abgesagte: true });
  assert.ok(mit.vorstellungen.find((v) => v.datum === "2027-01-18").abgesagt);
  const nurP = sp.spielplanModell(beispiel(), { ...ZEIT, produktionen: ["q"] });
  assert.deepEqual(nurP.vorstellungen.map((v) => v.datum), ["2027-01-20"]);
  assert.equal(m.ueberschrift, "Kollektiv Nordlicht");
  assert.equal(sp.spielplanModell(beispiel(), { ...ZEIT, ueberschrift: "Sommerfest" }).ueberschrift, "Sommerfest");
});

test("Inhalt: Barrierefreiheit, Inhaltshinweise, Dauer, Ticketlink (nur http/https), öffentliche Ansprechperson", () => {
  const m = sp.spielplanModell(beispiel(), ZEIT);
  assert.equal(m.vorstellungen[0].angebote, "Audiodeskription, Übertitel (DE/EN)");
  assert.equal(m.vorstellungen[0].zeit, "19:30–21:10");
  const p = m.produktionen.find((x) => x.titel.startsWith("Nachtfahrt"));
  assert.equal(p.dauer, "1 h 40 min, ohne Pause");
  assert.deepEqual(p.inhaltshinweise, ["Stroboskop-Licht, ca. Minute 40"]);
  assert.equal(p.ticketlink, "https://tickets.example/nachtfahrt?a=1&b=2");
  assert.equal(m.produktionen.find((x) => x.titel === "Anderes Stück").ticketlink, "", "javascript: fällt weg");
  assert.equal(m.spielstaetten.length, 1);
  const s = m.spielstaetten[0];
  assert.equal(s.merkmale, "barrierefreies WC");
  assert.deepEqual(s.raeume, [{ name: "Studiobühne", plaetze: 120, merkmale: "stufenlos", rollstuhl: "4 Rollstuhl- und 4 Begleitplätze" }]);
  assert.deepEqual(sp.raumZeilen(s), ["Studiobühne: stufenlos, 4 Rollstuhl- und 4 Begleitplätze"]);
  const html = sp.alsHtml(m);
  assert.ok(html.includes("Mia Öffentlich") && html.includes("zugang@halle.de"));
  assert.ok(JSON.stringify(sp.alsDok(m)).includes("Mia Öffentlich"));
});

test("Auswahl: Vorschlag = laufender, sonst nächster Zeitraum, sonst 90 Tage; nie archivierte", () => {
  const d = beispiel();
  d.zeitraeume = [];
  assert.deepEqual(sp.auswahlVorschlag(d, "2027-01-10"), { wahl: "frei", von: "2027-01-10", bis: "2027-04-10", ueberschrift: "Kollektiv Nordlicht", abgesagte: false, ohne: [] });
  const Z = (id, von, bis, archiviert = false) => ({ id, name: id, von, bis, archiviert });
  d.zeitraeume = [Z("spaeter", "2027-06-01", "2027-07-01"), Z("naechster", "2027-03-01", "2027-04-01"), Z("jetzt", "2027-01-01", "2027-02-01"), Z("weg", "2027-01-01", "2027-12-31", true)];
  assert.equal(sp.auswahlVorschlag(d, "2027-01-10").wahl, "jetzt");
  assert.equal(sp.auswahlVorschlag(d, "2027-02-10").wahl, "naechster");
  assert.equal(sp.auswahlVorschlag(d, "2027-08-01").wahl, "frei");
});

test("Auswahl auswerten: Kandidaten, abgewählte Produktion, was fehlt, Dateiname, ungültige Daten", () => {
  const d = beispiel();
  const a = { wahl: "frei", von: "2027-01-01", bis: "2027-01-31", ueberschrift: "  ", abgesagte: false, ohne: [] };
  const e = sp.auswahlAuswerten(d, a, "2027-01-02");
  assert.deepEqual(e.modell, sp.spielplanModell(d, { von: a.von, bis: a.bis, ueberschrift: "", stand: "2027-01-02" }), "genau das bisherige Modell");
  assert.deepEqual(e.fehlt, { entwurf: 1, intern: 1 });
  assert.equal(sp.fehltText(e.fehlt), "1 Vorstellung ist noch Entwurf; 1 Vorstellung ist als nicht öffentlich markiert");
  assert.equal(sp.fehltText({ entwurf: 2, intern: 0 }), "2 Vorstellungen sind noch Entwurf");
  assert.equal(sp.fehltText({ entwurf: 0, intern: 0 }), "");
  assert.equal(e.dateiname, "Spielplan 2027-01-01 bis 2027-01-31 Kollektiv Nordlicht");
  assert.ok(e.kandidaten.some((p) => p.id === "p"));
  const ohneP = sp.auswahlAuswerten(d, { ...a, ohne: ["p"] }, "2027-01-02");
  assert.ok(ohneP.kandidaten.some((p) => p.id === "p"), "bleibt zum Wieder-Anhaken stehen");
  assert.ok(!ohneP.modell.produktionen.some((p) => p.titel.startsWith("Nachtfahrt")));
  for (const schlecht of [{ bis: "2026-12-31" }, { von: "" }, { bis: "Quatsch" }]) {
    const u = sp.auswahlAuswerten(d, { ...a, ...schlecht }, "2027-01-02");
    assert.equal(u.gueltig, false);
    assert.equal(u.modell, null);
  }
});

test("Webseite: alles maskiert, keine Skripte, Ticketlink sicher eingesetzt", () => {
  const html = sp.alsHtml(sp.spielplanModell(beispiel(), ZEIT));
  assert.ok(!/<script/i.test(html), "kein Skript");
  assert.ok(html.includes("Nachtfahrt &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
  assert.ok(html.includes('href="https://tickets.example/nachtfahrt?a=1&amp;b=2"'));
  assert.ok(!html.includes("javascript:"));
  assert.ok(html.includes('aria-label="Tickets für Nachtfahrt &lt;script&gt;'), "Link sagt dem Vorleseprogramm, für welches Stück");
  assert.ok(html.startsWith("<!doctype html>") && html.includes('<html lang="de">'));
  assert.ok(html.includes('<th scope="col">Wann</th>'));
  const leer = sp.alsHtml(sp.spielplanModell(beispiel(), { ...ZEIT, von: "2028-01-01", bis: "2028-01-31" }));
  assert.ok(leer.includes("keine öffentlichen Vorstellungen"));
});

test("CSV: BOM, Semikolon, CRLF, Anführungszeichen; Formeln entschärft; ohne Ansprechperson", () => {
  const csv = sp.alsCsv(sp.spielplanModell(beispiel(), ZEIT));
  assert.ok(csv.startsWith("\uFEFF\"Datum\";\"Wochentag\";"));
  const zeilen = csv.slice(1).split("\r\n");
  assert.equal(zeilen.length, 5, "Kopf + 3 Vorstellungen + leeres Ende");
  assert.ok(zeilen[1].startsWith('"14.01.2027";"Donnerstag";"19:30";"21:10";'));
  assert.ok(zeilen[2].includes(`"'=HYPERLINK(""http://boese"")"`), "Formel bekommt ein ' davor");
  assert.ok(!csv.includes("Mia Öffentlich") && !csv.includes("+49"));
  assert.ok(zeilen[1].includes('"Nordstraße 12, 22000 Hamburg"'));
  // Haus und Raum der Vorstellung zusammen in einer Spalte
  assert.ok(zeilen[1].includes('"barrierefreies WC, stufenlos"'));
});

test("PDF: Datum in jeder Zeile, Erklärung oben, Abschnitte Stücke und Spielstätten", () => {
  const dok = sp.alsDok(sp.spielplanModell(beispiel(), { ...ZEIT, abgesagte: true }));
  assert.equal(dok.quer, false);
  assert.match(dok.bloecke[2].text, /Stand: 28\.11\.2026/);
  const tab = dok.bloecke.find((x) => x.art === "tabelle");
  assert.ok(tab.zeilen.every((z) => /\d{2}\.\d{2}\.\d{4}/.test(z.zellen[0])));
  assert.ok(tab.zeilen.some((z) => z.zellen[1].startsWith("ABGESAGT – ")));
  assert.ok(dok.bloecke.some((x) => x.text === "Die Stücke") && dok.bloecke.some((x) => x.text === "Spielstätten und Barrierefreiheit"));
});

test("Ticketlink und „öffentlich“: Prüfung, Speichern, alte Daten", () => {
  const f = { id: "p", titel: "X", besetzung: [], gruppen: [], ticketlink: "tickets.example/x" };
  assert.equal(b.produktionPruefen(f, []).wert.ticketlink, "https://tickets.example/x");
  assert.ok(b.produktionPruefen({ ...f, ticketlink: "file:///C:/boese.exe" }, []).fehler.ticketlink);
  assert.equal(b.produktionPruefen({ ...f, ticketlink: "" }, []).wert.ticketlink, "");
  const alt = neueOrganisation("Alt", "2026-01-01T00:00:00Z", "0.1.0");
  alt.produktionen = [{ id: "p", titel: "P", besetzung: [] }];
  alt.termine = [{ id: "t", art: "vorstellung", datum: "2027-01-01", von: "19:00", bis: "21:00", beteiligte: [] }];
  const norm = normalisieren(alt);
  assert.equal(norm.produktionen[0].ticketlink, "");
  assert.equal(norm.termine[0].oeffentlich, true);
});

console.log(`\n${n} Tests bestanden.`);
