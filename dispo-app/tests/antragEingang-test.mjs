// Tests für Projekte aus Antrag 3000 (src/lib/antragEingang.js, D5-5).
// Start: npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import * as ae from "../src/lib/antragEingang.js";
import * as vb from "../src/lib/verbindungen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { zeitraumPruefen } from "../src/lib/bestand.js";
import { stufe2Paket, stufe3Paket } from "../src/lib/stufen.js";
// Der echte Sender aus Antrag 3000 (gleiches Repo): So prüft der Test, dass
// beide Seiten zusammenpassen – nicht nur mit selbst gebauten Nachrichten.
import { projekteManifest } from "../../src/lib/dispoBruecke.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("antragEingang.js");

const JETZT = "2026-12-05T10:00:00.000Z";
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32) };
const PARTNER = { id: "org-a3k", name: "Freie Bühne Nord e. V." };

function gekoppelt() {
  let d = neueOrganisation("Freie Bühne", JETZT, "0.2.0");
  d = vb.angebotSetzen(d, K, JETZT);
  d = vb.gekoppeltSetzen(d, K.kopplung_id, PARTNER, JETZT);
  d.produktionen = [{ id: "p1", titel: "Hafenklang", archiviert: false }, { id: "p2", titel: "Salz", archiviert: false }];
  return d;
}
const projekt = (extra = {}) => ({
  id: "proj-1",
  name: "Hafenklang",
  titel: "Hafenklang – ein Abend am Wasser",
  von: "2027-03-01",
  bis: "2027-06-30",
  zeitraum_text: "01.03.2027 – 30.06.2027",
  ort_text: "Hamburg, Kampnagel",
  beteiligte_text: "Ensemble",
  archiviert: false,
  fristen: [{ id: "f|f1|of|2027-01-15", datum: "2027-01-15", art: "foerderung", titel: "Fonds Darstellende Künste", untertitel: "" }],
  ...extra,
});
const manifest = (extra = {}) => ({
  format: "antrag3000-projekte",
  version: 1,
  uebergabe_id: "u-1",
  erstellt_am: JETZT,
  app: { name: "Antrag 3000", version: "0.8.0" },
  organisation: PARTNER,
  projekte: [projekt()],
  dateien: [],
  ...extra,
});
const mitEingang = (d, m = manifest()) => ae.eingangSetzen(d, K.kopplung_id, ae.manifestPruefen(m), JETZT);
const zr = (d, id) => d.zeitraeume.find((z) => z.id === id);

await test("Manifest: nur bekannte Felder, unbekannte fallen weg", () => {
  const m = manifest({ iban: "DE-GEHEIM", projekte: [projekt({ kostenplan: { summe: 1 }, beschreibung: "GEHEIM", fristen: [{ ...projekt().fristen[0], betrag: 5 }] })] });
  const e = ae.manifestPruefen(m);
  assert.ok(!JSON.stringify(e).includes("GEHEIM") && !JSON.stringify(e).includes("betrag") && !JSON.stringify(e).includes("kostenplan"));
  assert.deepEqual(Object.keys(e).sort(), ["erstellt_am", "organisation", "projekte", "uebergabe_id"]);
  assert.equal(e.projekte[0].fristen[0].id, "f|f1|of|2027-01-15");
});

await test("Manifest: streng – jeder Verstoß verwirft die ganze Nachricht", () => {
  const schlecht = [
    manifest({ format: "etwas" }),
    manifest({ version: 0 }),
    manifest({ dateien: ["x"] }),
    manifest({ dateien: undefined }),
    manifest({ organisation: "Freie Bühne" }),
    manifest({ uebergabe_id: "" }),
    manifest({ projekte: [projekt({ name: "x".repeat(201) })] }),
    manifest({ projekte: [projekt(), projekt()] }),
    manifest({ projekte: [projekt({ von: "2027-02-30" })] }),
    manifest({ projekte: [projekt({ von: "2027-06-01", bis: "2027-03-01" })] }),
    manifest({ projekte: [projekt({ titel: 5 })] }),
    manifest({ projekte: [projekt({ id: "" })] }),
    manifest({ projekte: [projekt({ archiviert: "nein" })] }),
  ];
  for (const m of schlecht) assert.throws(() => ae.manifestPruefen(m), /fehlerhaft/, JSON.stringify(m).slice(0, 200));
  assert.throws(() => ae.manifestPruefen(manifest({ version: 2 })), /neueren Version/);
  // Emojis zählen als ein Zeichen (wie in Antrag 3000): 200 sind erlaubt.
  assert.equal(ae.manifestPruefen(manifest({ projekte: [projekt({ name: "🎭".repeat(200) })] })).projekte[0].name.length, 400);
});

await test("Fristen: eine unpassende fällt einzeln weg, die Nachricht kommt an", () => {
  const gut = projekt().fristen[0];
  const e = ae.manifestPruefen(manifest({ projekte: [projekt({ fristen: [
    gut, { ...gut }, // doppelt -> einmal
    { ...gut, id: "x".repeat(1001) }, { ...gut, id: "a", art: "team" }, { ...gut, id: "b", datum: "2027-02-30" }, { ...gut, id: "c", titel: 5 }, null,
    { ...gut, id: "i|i1", art: "intern", datum: "2027-02-10", geheim: "GEHEIM" },
  ] })] }));
  assert.deepEqual(e.projekte[0].fristen.map((f) => f.id), ["f|f1|of|2027-01-15", "i|i1"]);
  assert.ok(!JSON.stringify(e).includes("GEHEIM"));
  assert.throws(() => ae.manifestPruefen(manifest({ projekte: [projekt({ fristen: "x" })] })), /fehlerhaft/);
});

await test("Manifest: Daten fehlen (null) ist erlaubt; archivierte zählen wie gelöscht", () => {
  const e = ae.manifestPruefen(manifest({ projekte: [projekt({ von: null, bis: null }), projekt({ id: "alt", archiviert: true })] }));
  assert.equal(e.projekte.length, 1);
  assert.equal(e.projekte[0].von, null);
});

await test("Echter Sender (Antrag 3000 projekteManifest) wird vollständig angenommen", () => {
  const langerTitel = "Budget und Kostenplan fertig machen, mit allen Angeboten ".repeat(8);
  const m = projekteManifest({
    organisation: { id: "org-a3k", name: "Freie Bühne Nord e. V.", stammdaten: { bank: { iban: "GEHEIM" } } },
    foerderungen: [{ id: "f1", name: "Fonds Darstellende Künste", fristen: ["2027-01-15", "03-01"] }, { id: "f2", name: "Stadt", fristen: [] }],
    projekte: [
      {
        id: "proj-1", name: "Hafenklang", archiviert: false, merkliste: ["f1", "f2"],
        formular: { projekttitel: "Hafenklang – ein Abend am Wasser", zeitraum: "01.03.2027 – 30.06.2027", ort: "Hamburg", beteiligte: "Ensemble", beschreibung: "GEHEIM" },
        antraege: { f2: { offizielleFristen: ["2027-02-01"], eigeneFristen: [{ datum: "2027-01-20", titel: langerTitel }] } },
        interneFristen: [{ id: "i1", datum: "2027-02-10", titel: "Probenplan" }, { id: "i2", datum: "", titel: "ohne Datum" }],
        abrechnung: { quellen: [{ id: "q1", typ: "foerderung", name: "Fonds", nachweisFrist: "2027-09-30" }] },
      },
      { id: "proj-2", name: "Sommerfest", archiviert: false, merkliste: [], formular: { projekttitel: "", zeitraum: "Frühjahr 2027", zeitraumVon: "2027-04-01", zeitraumBis: "" } },
      { id: "proj-3", name: "Text", archiviert: false, merkliste: [], formular: { zeitraum: "31.02.2027 bis 2027-06-31" } },
      { id: "proj-alt", name: "Alt", archiviert: true, merkliste: [], formular: {} },
    ],
    app: { name: "Antrag 3000", version: "0.8.0" },
    jetzt: JETZT,
    uebergabeId: "uuid-echt",
    heute: new Date(2026, 11, 5),
  });
  const json = JSON.stringify(m);
  const e = ae.projekteLesen(json, vb.antragVon(gekoppelt()));
  assert.deepEqual(e.projekte.map((p) => p.id), ["proj-1", "proj-2", "proj-3"]);
  // Keine Frist geht unterwegs verloren – alle drei Arten kommen an.
  assert.equal(e.projekte[0].fristen.length, m.projekte[0].fristen.length);
  assert.deepEqual([...new Set(e.projekte[0].fristen.map((f) => f.art))].sort(), ["foerderung", "intern", "nachweis"]);
  assert.ok(e.projekte[0].fristen.some((f) => f.id.includes("Budget")), "eigene Frist mit langem Titel in der Kennung");
  assert.deepEqual([e.projekte[0].von, e.projekte[0].bis], ["2027-03-01", "2027-06-30"]);
  assert.deepEqual([e.projekte[1].von, e.projekte[1].bis], ["2027-04-01", null]);
  assert.deepEqual([e.projekte[2].von, e.projekte[2].bis], [null, null], "unmögliche Daten im Text -> keine");
  assert.ok(!JSON.stringify(e).includes("GEHEIM"));
});

await test("Projekte aus einer anderen Organisation werden abgelehnt", () => {
  const k = vb.antragVon(gekoppelt());
  assert.throws(() => ae.projekteLesen(JSON.stringify(manifest({ organisation: { id: "andere", name: "X" } })), k), /anderen Organisation/);
  assert.throws(() => ae.projekteLesen("kein json", k), /fehlerhaft/);
  assert.equal(ae.projekteLesen(JSON.stringify(manifest()), k).projekte.length, 1);
});

await test("Abholen: nur gekoppelt, nur Neues, die Datei bleibt liegen", async () => {
  const aufrufe = [];
  let json = JSON.stringify(manifest());
  const aufruf = async (befehl, args) => {
    aufrufe.push(befehl);
    if (befehl === "antrag_post_liste") return [{ name: "x-ok.a3kpost", teil: "ok" }, { name: "x-projekte.a3kpost", teil: "projekte" }];
    if (befehl === "antrag_post_oeffnen") {
      assert.equal(args.name, "x-projekte.a3kpost");
      assert.equal(args.schluessel, K.schluessel);
      return json;
    }
    throw new Error("unerwartet: " + befehl);
  };
  assert.equal(await ae.abholen(neueOrganisation("X", JETZT, "0"), aufruf), null);
  assert.deepEqual(aufrufe, [], "nicht gekoppelt: kein Aufruf");
  let d = gekoppelt();
  const r = await ae.abholen(d, aufruf);
  assert.equal(r.kopplung_id, K.kopplung_id);
  d = ae.eingangSetzen(d, r.kopplung_id, r.eingang, JETZT);
  assert.equal(d.antrag_eingang.uebergabe_id, "u-1");
  assert.equal(await ae.abholen(d, aufruf), null, "schon gelesen");
  json = JSON.stringify(manifest({ uebergabe_id: "u-2" }));
  assert.equal((await ae.abholen(d, aufruf)).eingang.uebergabe_id, "u-2");
  assert.ok(!aufrufe.includes("antrag_post_entfernen"));
  // Leeres Postfach
  assert.equal(await ae.abholen(gekoppelt(), async (b) => (b === "antrag_post_liste" ? [] : null)), null);
});

await test("Eingang speichern nur für dieselbe Kopplung; Ausgeblendetes bleibt ausgeblendet", () => {
  const e = ae.manifestPruefen(manifest());
  const d = gekoppelt();
  assert.equal(ae.eingangSetzen(d, "ff".repeat(16), e, JETZT), d, "andere Kopplung: nichts");
  assert.equal(ae.eingangSetzen(vb.loesen(d), K.kopplung_id, e, JETZT).antrag_eingang, undefined, "gelöst: nichts");
  let mit = mitEingang(d);
  mit = ae.ausblenden(mit, "proj-1");
  assert.deepEqual(ae.offeneProjekte(mit), []);
  assert.equal(ae.ausgeblendetZahl(mit), 1);
  mit = mitEingang(mit, manifest({ uebergabe_id: "u-2" }));
  assert.deepEqual(mit.antrag_eingang.ausgeblendet, ["proj-1"]);
  assert.equal(ae.offeneProjekte(ae.ausblenden(mit, "proj-1", false)).length, 1);
});

await test("Übernehmen als neuer Zeitraum: Art Projekt, Daten aus dem Antrag, Produktionen wählbar", () => {
  const d = mitEingang(gekoppelt());
  const p = d.antrag_eingang.projekte[0];
  const w = ae.vorschlag(d, p);
  assert.deepEqual(w, { modus: "neu", name: "Hafenklang – ein Abend am Wasser", von: "2027-03-01", bis: "2027-06-30", zeitraum_id: "", produktionen: [] });
  const r = ae.uebernehmen(d, p, { ...w, id: "z1", produktionen: ["p1", "gibt-es-nicht"] });
  assert.deepEqual(r.fehler, {});
  const z = zr(r.daten, "z1");
  assert.equal(z.art, "projekt");
  assert.deepEqual(z.antrag, { projekt_id: "proj-1", name: "Hafenklang", produktionen: ["p1"], gesehen_stand: { titel: "Hafenklang – ein Abend am Wasser", von: "2027-03-01", bis: "2027-06-30" } });
  assert.deepEqual(ae.offeneProjekte(r.daten), []);
  assert.deepEqual(ae.hinweise(r.daten), []);
  // Ein Projekt hängt an höchstens einem Zeitraum.
  const doppelt = ae.uebernehmen(r.daten, p, { ...w, id: "z2" });
  assert.ok(doppelt.fehler.allgemein);
  assert.equal(doppelt.daten, r.daten);
});

await test("Ohne Daten aus dem Antrag: Daten sind Pflicht", () => {
  const d = mitEingang(gekoppelt(), manifest({ projekte: [projekt({ von: null, bis: null, titel: "" })] }));
  const p = d.antrag_eingang.projekte[0];
  const w = ae.vorschlag(d, p);
  assert.equal(w.name, "Hafenklang", "ohne Titel: Projektname");
  const r = ae.uebernehmen(d, p, w);
  assert.ok(r.fehler.von && r.fehler.bis);
  assert.equal(r.daten, d);
  assert.deepEqual(ae.uebernehmen(d, p, { ...w, von: "2027-01-01", bis: "2027-02-01" }).fehler, {});
});

await test("Bestehenden Zeitraum verknüpfen: Name und Daten bleiben, nur freie Zeiträume", () => {
  let d = mitEingang(gekoppelt());
  d.zeitraeume = [{ id: "s", name: "Spielzeit 26/27", art: "saison", von: "2026-09-01", bis: "2027-07-31", archiviert: false }];
  const p = d.antrag_eingang.projekte[0];
  const w = ae.vorschlag(d, p);
  assert.equal(w.zeitraum_id, "s");
  const r = ae.uebernehmen(d, p, { ...w, modus: "verknuepfen", produktionen: ["p2"] });
  assert.deepEqual(r.fehler, {});
  const z = zr(r.daten, "s");
  assert.equal(z.name, "Spielzeit 26/27");
  assert.equal(z.von, "2026-09-01");
  assert.deepEqual(z.antrag.produktionen, ["p2"]);
  assert.deepEqual(ae.verknuepfbar(r.daten), []);
  // Zweites Projekt kann den schon verknüpften Zeitraum nicht nehmen.
  const p2 = { ...p, id: "proj-2" };
  assert.ok(ae.uebernehmen(r.daten, p2, { modus: "verknuepfen", zeitraum_id: "s" }).fehler.zeitraum_id);
});

await test("Änderung in Antrag 3000: Hinweis, „Übernehmen“ und „So lassen“", () => {
  let d = mitEingang(gekoppelt());
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1" }).daten;
  d = mitEingang(d, manifest({ uebergabe_id: "u-2", projekte: [projekt({ titel: "Hafenklang II", bis: "2027-07-15" })] }));
  const h = ae.hinweise(d);
  assert.equal(h.length, 1);
  assert.equal(h[0].art, "geaendert");
  assert.deepEqual(h[0].felder, [
    { feld: "titel", alt: "Hafenklang – ein Abend am Wasser", neu: "Hafenklang II" },
    { feld: "bis", alt: "2027-06-30", neu: "2027-07-15" },
  ]);
  assert.equal(ae.offenZahl(d), 1);
  const ueb = ae.aenderungUebernehmen(d, "z1");
  assert.equal(zr(ueb, "z1").name, "Hafenklang II");
  assert.equal(zr(ueb, "z1").bis, "2027-07-15");
  assert.deepEqual(ae.hinweise(ueb), []);
  const lassen = ae.soLassen(d, "z1");
  assert.equal(zr(lassen, "z1").name, "Hafenklang – ein Abend am Wasser");
  assert.equal(zr(lassen, "z1").bis, "2027-06-30");
  assert.deepEqual(ae.hinweise(lassen), []);
});

await test("Kein Dauer-Hinweis: Zeitraum in Dispo umbenannt, langer Titel gekürzt", () => {
  const lang = "Ein sehr langer Projekttitel ".repeat(8).trim();
  let d = mitEingang(gekoppelt(), manifest({ projekte: [projekt({ titel: lang })] }));
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1" }).daten;
  assert.ok(zr(d, "z1").name.length <= 120 && lang.startsWith(zr(d, "z1").name));
  assert.deepEqual(ae.hinweise(d), []);
  d = { ...d, zeitraeume: d.zeitraeume.map((z) => ({ ...z, name: "Eigener Name" })) };
  assert.deepEqual(ae.hinweise(d), []);
});

await test("Datum in Antrag 3000 entfernt: Hinweis, Übernehmen behält das Dispo-Datum", () => {
  let d = mitEingang(gekoppelt());
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1" }).daten;
  d = mitEingang(d, manifest({ uebergabe_id: "u-2", projekte: [projekt({ von: null, bis: null })] }));
  assert.deepEqual(ae.hinweise(d)[0].felder.map((f) => f.feld), ["von", "bis"]);
  const u = ae.aenderungUebernehmen(d, "z1");
  assert.equal(zr(u, "z1").von, "2027-03-01");
  assert.deepEqual(ae.hinweise(u), []);
  // Neue Daten, die nicht zum Zeitraum passen: klare Meldung, nichts ändert sich.
  let e = mitEingang(gekoppelt());
  e = ae.uebernehmen(e, p, { ...ae.vorschlag(e, p), id: "z1", bis: "2027-04-01" }).daten;
  e = mitEingang(e, manifest({ uebergabe_id: "u-3", projekte: [projekt({ von: "2027-05-01", bis: "2027-06-30" })] }));
  assert.throws(() => ae.aenderungUebernehmen(e, "z1"), /von Hand/);
});

await test("Projekt fehlt in Antrag 3000: Hinweis „fehlt“, Verknüpfung lösbar, Zeitraum bleibt", () => {
  let d = mitEingang(gekoppelt());
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1" }).daten;
  d = mitEingang(d, manifest({ uebergabe_id: "u-2", projekte: [] }));
  assert.equal(ae.hinweise(d)[0].art, "fehlt");
  const los = ae.verknuepfungLoesen(d, "z1");
  assert.equal(zr(los, "z1").antrag, undefined);
  assert.equal(zr(los, "z1").name, "Hafenklang – ein Abend am Wasser");
  assert.deepEqual(ae.hinweise(los), []);
});

await test("Kopplung lösen: Eingang weg, Verknüpfungen bleiben, keine falschen Hinweise", () => {
  let d = mitEingang(gekoppelt());
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1" }).daten;
  const los = vb.loesen(d);
  assert.equal(los.antrag_eingang, undefined);
  assert.equal(los.verbindungen, undefined);
  assert.equal(zr(los, "z1").antrag.projekt_id, "proj-1");
  assert.deepEqual(ae.hinweise(los), [], "ohne Eingang kein „fehlt“");
  assert.deepEqual(ae.offeneProjekte(los), []);
});

await test("Speichern (zeitraumPruefen, normalisieren) behält die Verknüpfung; Kaputtes fällt still weg", () => {
  let d = mitEingang(gekoppelt());
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1" }).daten;
  // Den Zeitraum im Fenster bearbeiten (Name ändern) – die Verknüpfung bleibt.
  const { wert } = zeitraumPruefen({ ...zr(d, "z1"), name: "Neu" });
  assert.deepEqual(wert.antrag, zr(d, "z1").antrag);
  assert.equal(zeitraumPruefen({ ...zr(d, "z1"), antrag: null }).wert.antrag, undefined);
  assert.equal("antrag" in zeitraumPruefen({ id: "x", name: "Y", von: "2027-01-01", bis: "2027-01-02" }).wert, false);
  const rund = normalisieren(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(rund.antrag_eingang, JSON.parse(JSON.stringify(d.antrag_eingang)));
  assert.deepEqual(zr(rund, "z1").antrag, zr(d, "z1").antrag);
  const kaputt = normalisieren({ ...JSON.parse(JSON.stringify(d)), antrag_eingang: { projekte: "x" }, zeitraeume: [{ ...zr(d, "z1"), antrag: { projekt_id: 5 } }] });
  assert.equal(kaputt.antrag_eingang, undefined);
  assert.equal("antrag" in zr(kaputt, "z1"), false);
});

await test("Strg+Z: der Plan geht zurück, der Eingang bleibt aktuell", () => {
  const vorher = gekoppelt();
  const jetzt = mitEingang(vorher);
  assert.equal(ae.mitAktuellemAntragEingang(vorher, jetzt).antrag_eingang, jetzt.antrag_eingang);
  assert.equal("antrag_eingang" in ae.mitAktuellemAntragEingang(jetzt, vorher), false);
});

await test("Stufe 1: Eingang und Verknüpfung stehen in keinem Paket", () => {
  let d = mitEingang(gekoppelt(), manifest({ projekte: [projekt({ id: "PROJ-GEHEIM", ort_text: "ORT-GEHEIM", fristen: [{ id: "FRIST-GEHEIM", datum: "2027-01-15", art: "foerderung", titel: "FRISTTITEL-GEHEIM", untertitel: "" }] })] }));
  const p = d.antrag_eingang.projekte[0];
  d = ae.uebernehmen(d, p, { ...ae.vorschlag(d, p), id: "z1", name: "Hafenklang" }).daten;
  assert.ok(JSON.stringify(d).includes("FRISTTITEL-GEHEIM"), "Marker sind wirklich da");
  for (const paket of [stufe2Paket(d), stufe3Paket(d)]) {
    const s = JSON.stringify(paket);
    for (const g of ["GEHEIM", "antrag_eingang", "gesehen_stand", "projekt_id"]) assert.ok(!s.includes(g), g + " im Paket");
  }
  assert.equal(stufe2Paket(d).zeitraeume[0].name, "Hafenklang", "Zeitraum selbst bleibt Stufe 2");
});

console.log(`${n} Tests bestanden.`);
