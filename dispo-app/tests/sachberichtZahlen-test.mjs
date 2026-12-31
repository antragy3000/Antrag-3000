// Tests für die Zahlen an Antrag 3000 (src/lib/sachberichtZahlen.js, D5-7).
// Start: npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import * as sz from "../src/lib/sachberichtZahlen.js";
import * as ae from "../src/lib/antragEingang.js";
import * as vb from "../src/lib/verbindungen.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("sachberichtZahlen.js");

const JETZT = "2027-07-02T10:00:00.000Z";
const HEUTE = "2027-07-02";
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32) };
const G = "GEHEIM";
const OPT = { heute: HEUTE, jetzt: JETZT, uebergabeId: "u-1", organisation: { id: "org-dispo", name: "Freie Bühne" }, app: { version: "0.3.0" } };

const termin = (id, datum, extra = {}) => ({
  id,
  art: "vorstellung",
  titel: `${G}-Titel`,
  datum,
  von: "19:30",
  bis: "21:30",
  produktion_id: "p",
  raum_id: "k2",
  status: "fest",
  beteiligte: [{ typ: "person", person_id: "lea" }],
  hinweis: `${G}-Hinweis`,
  notiz: `${G}-Notiz`,
  barrierefrei: { angebote: [], sprachen: [], uebertitel: "", tastfuehrung: "" },
  oeffentlich: true,
  gastspiel_id: null,
  abendspielleitung_id: "lea",
  ...extra,
});
const abend = (termin_id, zuschauer) => ({ id: `b-${termin_id}`, termin_id, art: "abend", einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "21:30", zuschauer, rollstuhl: 987, quelle: "hand", vorkommnisse: `${G}-Vorkommnis`, keine_vorkommnisse: false, geaendert_am: "" });

function grund() {
  let d = neueOrganisation("Freie Bühne", JETZT, "0.3.0");
  d = vb.angebotSetzen(d, K, JETZT);
  d = vb.gekoppeltSetzen(d, K.kopplung_id, { id: "org-a3k", name: `${G}-A3K-Org` }, JETZT);
  d.zeitraeume = [
    { id: "z1", name: "Hafenklang", art: "projekt", von: "2027-03-01", bis: "2027-06-30", archiviert: false, antrag: { projekt_id: "proj-1", name: "Hafenklang", produktionen: ["p", "tot"], gesehen_stand: { titel: `${G}-Stand`, von: "2027-03-01", bis: "2027-06-30" } } },
    { id: "z2", name: "Spielzeit", art: "saison", von: "2026-09-01", bis: "2027-07-31", archiviert: false },
  ];
  d.personen = [{ id: "lea", rufname: `${G}-Lea`, name: `${G}-Lea Muster`, abteilungen: ["Ensemble"], kontakt: { email: `${G}@example.org`, telefon: `${G}-0170` }, sperrtermine: [{ id: "s", von_datum: "2027-05-01", bis_datum: "2027-05-01", ganztags: true, von: "", bis: "", grund: `${G}-Arzt` }], archiviert: false }];
  d.spielstaetten = [
    { id: "kn", name: "Kampnagel", adresse: `${G}-Jarrestraße`, raeume: [{ id: "k2", name: "k2", plaetze: 200, merkmale: [], archiviert: false }, { id: "k6", name: "k6", plaetze: 400, merkmale: [], archiviert: false }], barrierefrei: { merkmale: [], anfahrt: `${G}-Anfahrt`, kontakt: { name: `${G}-K`, telefon: "", email: "" } }, vor_ort: { name: `${G}-VorOrt`, telefon: "", email: "", technik: "", laden: "" }, archiviert: false },
    { id: "lz", name: "Lofft Leipzig", adresse: "", raeume: [], archiviert: false },
  ];
  d.produktionen = [
    { id: "p", titel: "Hafenklang", besetzung: [{ person_id: "lea", rolle: `${G}-Rolle` }], archiviert: false },
    { id: "q", titel: "Andere Produktion", besetzung: [], archiviert: false },
  ];
  d.gastspiele = [{ id: "gx", name: `${G}-Gastspielname`, richtung: "auswaerts", produktion_id: "p", spielstaette_id: "lz", kontakt: { name: `${G}-GK`, rolle: "", telefon: "", email: "" }, unterkunft: { name: `${G}-Hotel`, adresse: "", telefon: "", hinweise: "" }, anreise: "", rider: "", notiz: `${G}-GNotiz`, archiviert: false }];
  d.termine = [
    termin("v1", "2027-05-04", { barrierefrei: { angebote: ["audiodeskription", "uebertitel"], sprachen: ["en", "de"], uebertitel: "", tastfuehrung: "" } }),
    termin("v2", "2027-05-05", { raum_id: "k6", barrierefrei: { angebote: ["uebertitel", "tastfuehrung"], sprachen: ["en"], uebertitel: "", tastfuehrung: "18:45" } }),
    termin("v3", "2027-06-10", { raum_id: null, gastspiel_id: "gx" }),
    termin("v4", "2027-06-29", { von: "11:00" }), // gespielt, ohne Bericht
    termin("v5", "2027-07-03"), // nach dem Zeitraum
    termin("v6", "2027-06-15", { status: "entwurf" }),
    termin("v7", "2027-06-16", { status: "abgesagt" }),
    termin("v8", "2027-06-17", { produktion_id: "q" }),
    termin("v9", "2027-06-18", { raum_id: null }), // ohne Ort
    termin("pr1", "2027-03-02", { art: "probe" }),
    termin("pr2", "2027-03-02", { art: "probe", von: "15:00" }),
    termin("pr3", "2027-04-28", { art: "endprobe" }),
    termin("pr4", "2027-04-29", { art: "probe", status: "entwurf" }),
    termin("pr5", "2027-03-03", { art: "probe", produktion_id: "q" }),
  ];
  d.berichte = [abend("v1", 143), abend("v2", 0), abend("v3", null), { id: "bp", termin_id: "pr1", art: "probe", von: "10:00", bis: "14:00", geprobt: `${G}-Szene`, abwesend: [{ person_id: "lea", wie: "fehlte" }], punkte: [{ id: "x", text: `${G}-Punkt`, erledigt: false }], geaendert_am: "" }, abend("v7", 55555)];
  d.honorare = [{ id: "h", person_id: "lea", produktion_id: "p", posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654, menge: null }], vertrag: { status: "unterschrieben", am: "2027-01-01" }, von: "", bis: "", notiz: `${G}-HNotiz`, geaendert_am: "" }];
  d.gagen = [{ id: "ga", gastspiel_id: "gx", betrag_cent: 876543, notiz: `${G}-Gage`, geaendert_am: "" }];
  d.foerderfristen = [{ id: "z1|f", zeitraum_id: "z1", datum: "2027-01-15", art: "foerderung", titel: `${G}-Frist`, untertitel: "" }];
  d = ae.eingangSetzen(
    d,
    K.kopplung_id,
    ae.manifestPruefen({ format: "antrag3000-projekte", version: 1, uebergabe_id: "a-1", erstellt_am: JETZT, organisation: { id: "org-a3k", name: "A3K" }, projekte: [{ id: "proj-1", name: "Hafenklang", titel: `${G}-Titel-A3K`, von: "2027-03-01", bis: "2027-06-30", zeitraum_text: "", ort_text: `${G}-Ort-A3K`, beteiligte_text: `${G}-Beteiligte`, archiviert: false, fristen: [] }], dateien: [] }),
    JETZT,
  );
  return d;
}
const z1 = (d) => d.zeitraeume.find((z) => z.id === "z1");

await test("Zählregel: nur feste Vorstellungen der angehakten Produktion im Zeitraum", () => {
  const d = grund();
  const r = sz.zahlenBerechnen(d, z1(d), HEUTE);
  assert.deepEqual(r.regel, { alle: false, produktionen: [{ id: "p", name: "Hafenklang" }], von: "2027-03-01", bis: "2027-06-30" }, "tote Kennung fällt weg");
  assert.deepEqual(r.vorstellungen.liste.map((v) => v.termin_id), ["v1", "v2", "v3", "v9", "v4"]);
  assert.equal(r.vorstellungen.anzahl, 5);
  assert.equal(r.vorstellungen.gespielt, 5);
  assert.equal(r.vorstellungen.geplant, 0);
});

await test("Gespielt/geplant nach Stand-Tag; ein Abendbericht macht „gespielt“", () => {
  const d = grund();
  const r = sz.zahlenBerechnen(d, z1(d), "2027-06-10");
  // v1, v2 vorher; v3 am Stand-Tag mit Abendbericht; v9, v4 danach.
  assert.equal(r.vorstellungen.gespielt, 3);
  assert.equal(r.vorstellungen.geplant, 2);
  assert.equal(r.zuschauer.ohne_zahl, 1, "nur v3 – geplante zählen nicht als „fehlt“");
});

await test("Zuschauer nur aus Abendberichten, 0 zählt als Zahl, abgesagt nie", () => {
  const d = grund();
  const r = sz.zahlenBerechnen(d, z1(d), HEUTE);
  assert.deepEqual(r.zuschauer, { summe: 143, mit_zahl: 2, ohne_zahl: 3 });
  assert.equal(r.vorstellungen.liste.find((v) => v.termin_id === "v1").zuschauer, 143);
  assert.equal(r.vorstellungen.liste.find((v) => v.termin_id === "v2").zuschauer, 0);
  assert.equal(r.vorstellungen.liste.find((v) => v.termin_id === "v4").zuschauer, null);
  const ohne = { ...d, berichte: [] };
  assert.deepEqual(sz.zahlenBerechnen(ohne, z1(ohne), HEUTE).zuschauer, { summe: null, mit_zahl: 0, ohne_zahl: 5 });
});

await test("Orte: Spielstätte mit Räumen; Gastspiel über seine Spielstätte; ohne Ort nur als Hinweis", () => {
  const d = grund();
  const r = sz.zahlenBerechnen(d, z1(d), HEUTE);
  assert.deepEqual(r.orte, [
    { name: "Kampnagel", raeume: ["k2", "k6"], vorstellungen: 3 },
    { name: "Lofft Leipzig", raeume: [], vorstellungen: 1 },
  ]);
  const v = Object.fromEntries(r.vorstellungen.liste.map((x) => [x.termin_id, x]));
  assert.equal(v.v1.ort, "Kampnagel, k2");
  assert.equal(v.v3.ort, "Lofft Leipzig");
  assert.equal(v.v9.ort, "");
  assert.ok(r.hinweise.some((h) => h.includes("1 Vorstellung hat keinen Ort")));
  // Gastspiel ohne Spielstätte: Name des Gastspiels (Stufe 2, kein Geheimnis).
  const ohneSt = { ...d, gastspiele: [{ ...d.gastspiele[0], name: "Leipzig, Juni", spielstaette_id: null }] };
  assert.equal(sz.zahlenBerechnen(ohneSt, z1(ohneSt), HEUTE).vorstellungen.liste.find((x) => x.termin_id === "v3").ort, "Leipzig, Juni");
});

await test("Barrierefreiheit als fertige Einzeltexte, je Sprache, ohne Uhrzeit", () => {
  assert.deepEqual(sz.angebotTexte({ angebote: ["audiodeskription", "uebertitel"], sprachen: ["en", "de"], uebertitel: "Polnisch", tastfuehrung: "" }), ["Audiodeskription", "Übertitel Englisch", "Übertitel Deutsch", "Übertitel Polnisch"]);
  assert.deepEqual(sz.angebotTexte({ angebote: ["uebertitel", "tastfuehrung", "gibtsnicht"], sprachen: [], uebertitel: "", tastfuehrung: "18:45" }), ["Übertitel", "Tastführung"]);
  assert.deepEqual(sz.angebotTexte(undefined), []);
  const d = grund();
  assert.deepEqual(sz.zahlenBerechnen(d, z1(d), HEUTE).barrierefreiheit, [
    { text: "Audiodeskription", vorstellungen: 1 },
    { text: "Übertitel Englisch", vorstellungen: 2 },
    { text: "Übertitel Deutsch", vorstellungen: 1 },
    { text: "Tastführung", vorstellungen: 1 },
  ]);
});

await test("Proben: feste Probentage der Produktion im Zeitraum; keine Proben = null", () => {
  const d = grund();
  assert.deepEqual(sz.zahlenBerechnen(d, z1(d), HEUTE).proben, { von: "2027-03-02", bis: "2027-04-28", probentage: 2 });
  const ohne = { ...d, termine: d.termine.filter((t) => t.art === "vorstellung") };
  assert.deepEqual(sz.zahlenBerechnen(ohne, z1(ohne), HEUTE).proben, { von: null, bis: null, probentage: 0 });
});

await test("Keine Produktion angehakt: alle im Zeitraum, mit deutlichem Hinweis", () => {
  const d = grund();
  d.zeitraeume[0] = { ...d.zeitraeume[0], antrag: { ...d.zeitraeume[0].antrag, produktionen: [] } };
  const r = sz.zahlenBerechnen(d, z1(d), HEUTE);
  assert.equal(r.regel.alle, true);
  assert.deepEqual(r.regel.produktionen, []);
  assert.ok(r.vorstellungen.liste.some((v) => v.termin_id === "v8"), "auch andere Produktion");
  assert.equal(r.proben.probentage, 3);
  assert.ok(r.hinweise[0].includes("keine Produktion angehakt"));
});

await test("Hinweise: Entwurf, fehlende Zuschauer, Projekt nicht mehr in Antrag 3000", () => {
  const d = grund();
  const h = sz.zahlenBerechnen(d, z1(d), HEUTE).hinweise;
  assert.ok(h.some((x) => x.includes("3 gespielte Vorstellungen haben noch keine Zuschauerzahl")));
  assert.ok(h.some((x) => x.includes("1 Vorstellung ist noch Entwurf")));
  assert.ok(!h.some((x) => x.includes("nicht mehr vor")));
  const weg = { ...d, antrag_eingang: { ...d.antrag_eingang, projekte: [] } };
  assert.ok(sz.zahlenBerechnen(weg, z1(weg), HEUTE).hinweise.some((x) => x.includes("nicht mehr vor")));
});

// ---- Positivliste ----
const ERWARTET = {
  oben: ["format", "version", "uebergabe_id", "erstellt_am", "app", "organisation", "projekt_id", "zeitraum", "produktionen", "stand", "vorstellungen", "zuschauer", "orte", "barrierefreiheit", "proben", "dateien"],
  app: ["name", "version"],
  organisation: ["id", "name"],
  zeitraum: ["id", "name", "von", "bis"],
  produktion: ["id", "name"],
  vorstellungen: ["anzahl", "gespielt", "geplant", "liste"],
  vorstellung: ["termin_id", "datum", "beginn", "produktion", "ort", "stadt", "zuschauer", "angebote"],
  zuschauer: ["summe", "mit_zahl", "ohne_zahl"],
  ort: ["name", "raeume", "vorstellungen"],
  bf: ["text", "vorstellungen"],
  proben: ["von", "bis", "probentage"],
};
const schluessel = (o) => Object.keys(o).sort();
const gleich = (o, liste, wo) => assert.deepEqual(schluessel(o), [...liste].sort(), wo);

await test("Manifest hat genau die Felder der Positivliste – auf jeder Ebene", () => {
  const d = grund();
  const m = sz.manifestBauen(d, z1(d), OPT);
  gleich(m, ERWARTET.oben, "oben");
  gleich(m.app, ERWARTET.app, "app");
  gleich(m.organisation, ERWARTET.organisation, "organisation");
  gleich(m.zeitraum, ERWARTET.zeitraum, "zeitraum");
  m.produktionen.forEach((p) => gleich(p, ERWARTET.produktion, "produktion"));
  gleich(m.vorstellungen, ERWARTET.vorstellungen, "vorstellungen");
  m.vorstellungen.liste.forEach((v) => gleich(v, ERWARTET.vorstellung, "vorstellung"));
  gleich(m.zuschauer, ERWARTET.zuschauer, "zuschauer");
  m.orte.forEach((o) => gleich(o, ERWARTET.ort, "ort"));
  m.barrierefreiheit.forEach((b) => gleich(b, ERWARTET.bf, "bf"));
  gleich(m.proben, ERWARTET.proben, "proben");
  assert.deepEqual(m.dateien, []);
  assert.equal(m.format, "dispo3000-zahlen");
  assert.equal(m.version, 1);
  assert.equal(m.projekt_id, "proj-1");
  assert.equal(m.stand, HEUTE);
  assert.deepEqual(m.app, { name: "Dispo 3000", version: "0.3.0" });
  assert.deepEqual(m.organisation, { id: "org-dispo", name: "Freie Bühne" });
  assert.deepEqual(m.zeitraum, { id: "z1", name: "Hafenklang", von: "2027-03-01", bis: "2027-06-30" });
});

await test("Kein GEHEIM-Marker im Manifest (Namen, Notizen, Honorare, Gagen, Kontakte, Berichte, Kopplung)", () => {
  const d = grund();
  const text = JSON.stringify(sz.manifestBauen(d, z1(d), OPT));
  assert.ok(!text.includes(G), `gefunden: ${text.match(/GEHEIM[^"]*/g)}`);
  for (const zahl of ["987654", "876543", "55555", "987"]) assert.ok(!text.includes(zahl), `Zahl ${zahl} darf nicht hinein`);
  assert.ok(!text.includes(K.schluessel) && !text.includes(K.kopplung_id), "Kopplung nie im Manifest");
  assert.ok(!text.includes("lea"), "keine Personen-Kennung");
});

await test("Texte gekürzt, Liste begrenzt (Antrag 3000 prüft streng)", () => {
  const d = grund();
  d.produktionen[0] = { ...d.produktionen[0], titel: "P".repeat(500) };
  d.spielstaetten[0] = { ...d.spielstaetten[0], name: "S".repeat(500) };
  d.zeitraeume[0] = { ...d.zeitraeume[0], name: "Z".repeat(500) };
  d.termine = [...d.termine, ...Array.from({ length: sz.MAX.liste + 5 }, (_, i) => termin(`viel${i}`, "2027-06-01"))];
  const m = sz.manifestBauen(d, z1(d), OPT);
  assert.equal(m.produktionen[0].name.length, sz.MAX.name);
  assert.equal(m.zeitraum.name.length, sz.MAX.name);
  assert.equal(m.orte[0].name.length, sz.MAX.name);
  assert.ok(m.vorstellungen.liste.every((v) => [...v.ort].length <= sz.MAX.ort && [...v.produktion].length <= sz.MAX.name));
  assert.equal(m.vorstellungen.liste.length, sz.MAX.liste);
  assert.equal(m.vorstellungen.anzahl, sz.MAX.liste + 5 + 5, "Anzahl zählt trotzdem alle");
});

await test("Senden: richtige Befehls-Argumente; ohne Kopplung oder Verknüpfung nicht", async () => {
  const d = grund();
  const aufrufe = [];
  const aufruf = async (befehl, args) => (aufrufe.push({ befehl, args }), "datei.a3kpost");
  assert.equal(await sz.senden(d, "z1", { aufruf, ...OPT }), "datei.a3kpost");
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0].befehl, "antrag_zahlen_senden");
  assert.deepEqual(Object.keys(aufrufe[0].args).sort(), ["kopplungId", "manifest", "schluessel"]);
  assert.equal(aufrufe[0].args.kopplungId, K.kopplung_id);
  assert.deepEqual(JSON.parse(aufrufe[0].args.manifest), sz.manifestBauen(d, z1(d), OPT));
  await assert.rejects(sz.senden(d, "z2", { aufruf, ...OPT }), /keinem Projekt/);
  await assert.rejects(sz.senden(vb.loesen(d), "z1", { aufruf, ...OPT }), /nicht mit Antrag 3000 gekoppelt/);
  assert.equal(aufrufe.length, 1);
});

await test("Knopf nur bei verknüpftem, nicht archiviertem Zeitraum und Kopplung", () => {
  const d = grund();
  assert.equal(sz.zeitraumZahlenMoeglich(d, z1(d)), true);
  assert.equal(sz.zeitraumZahlenMoeglich(d, d.zeitraeume[1]), false);
  assert.equal(sz.zeitraumZahlenMoeglich(d, { ...z1(d), archiviert: true }), false);
  assert.equal(sz.zeitraumZahlenMoeglich(vb.loesen(d), z1(d)), false);
});

console.log(`${n} Tests bestanden.`);
