// Prüft Personen und die Übungsleiter-/Ehrenamtspauschale (P10b,
// src/lib/personen.js, journal.js, bank.js, archiv.js).
// Aufruf: npm test. Alle Daten erfunden, Zahlen von Hand nachgerechnet.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, korrigieren, kettePruefen } from "../src/lib/journal.js";
import {
  PAUSCHALEN, NEUE_PERSON, mitPauschalen, pauschaleMoeglich, pauschalGrenze, personAnlegen, personUmbenennen,
  personName, pauschalenJahr, pauschaleStand, pauschalAufgaben, erklaerung, erklaerungSetzen, erklaerungEntfernen,
} from "../src/lib/personen.js";
import { entwurfAus, zeileBuchen } from "../src/lib/bank.js";
import { belegeEintragen, sha256Hex } from "../src/lib/belege.js";
import { archivErstellen, tabellen, liesmich } from "../src/lib/archiv.js";
import { archivPruefen, wiederherstellen, neuerSchluessel } from "../src/lib/einlesen.js";
import { VEREIN as VEREIN_WERTE } from "../src/lib/werte.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-12-12T10:00:00.000Z";
function verein(gemeinnuetzig = true) {
  const bh = neueBuchhaltung({ name: "Chor Beispiel", rechtsform: "verein" }, T, "0.1.0");
  return normalisieren({ ...bh, gemeinnuetzig });
}
/** Ausgabe „Honorare an andere“ mit Pauschale. */
const pausch = (d) => ({ richtung: "ausgabe", betrag_cent: 30000, zahlungsdatum: "2026-03-31", text: "Chorleitung März", kategorie: "honorar_aus", ust_schluessel: "ku", konto: "bank", sphaere: "ideell", pauschale: "uebungsleiter", ...d });
/** Verein mit zwei erfundenen Personen. */
function mitZwei() {
  let bh = verein();
  bh = personAnlegen(bh, "Mira Muster", T, "0.1.0").bh;
  bh = personAnlegen(bh, "Ole Beispiel", T, "0.1.0").bh;
  return bh;
}

await test("Grenzen 2026 aus dem Gesetz, andere Jahre nicht geprüft", () => {
  assert.equal(pauschalGrenze("uebungsleiter", 2026), 330000);
  assert.equal(pauschalGrenze("ehrenamt", 2026), 96000);
  assert.equal(pauschalGrenze("uebungsleiter", 2025), null); // 3.000 € – dafür rechnet Papierkram nicht
  assert.equal(pauschalGrenze("ehrenamt", VEREIN_WERTE.geprueft_bis + 1), null);
  assert.equal(pauschalGrenze("quatsch", 2026), null);
});

await test("Pauschalen nur bei gemeinnützigen Vereinen und nur bei „Honorare an andere“", () => {
  assert.equal(mitPauschalen(verein(true)), true);
  assert.equal(mitPauschalen(verein(false)), false);
  assert.equal(mitPauschalen(neueBuchhaltung({ name: "Ich" }, T, "0.1.0")), false);
  assert.equal(pauschaleMoeglich(verein(), pausch({})), true);
  assert.equal(pauschaleMoeglich(verein(), pausch({ kategorie: "material" })), false);
  assert.equal(pauschaleMoeglich(verein(), pausch({ richtung: "einnahme" })), false);
});

await test("Personen: anlegen, doppelt abgelehnt, umbenennen, Protokoll", () => {
  let bh = mitZwei();
  assert.deepEqual(bh.personen.map((p) => [p.id, p.name]), [["p1", "Mira Muster"], ["p2", "Ole Beispiel"]]);
  assert.throws(() => personAnlegen(bh, "  mira   muster ", T, "0.1.0"), /gibt es schon/);
  assert.throws(() => personAnlegen(bh, "   ", T, "0.1.0"), /Namen/);
  assert.equal(personAnlegen(bh, "Mira Muster", T, "0.1.0", { vorhandeneNehmen: true }).id, "p1");
  bh = personUmbenennen(bh, "p2", "Ole Beispiel-Neu", T, "0.1.0");
  assert.equal(personName(bh, "p2"), "Ole Beispiel-Neu");
  assert.throws(() => personUmbenennen(bh, "p2", "Mira Muster", T, "0.1.0"), /gibt es schon/);
  assert.deepEqual(bh.protokoll.slice(-1)[0], { wann: T, was: "person_umbenannt", alt: "Ole Beispiel", neu: "Ole Beispiel-Neu", person: "p2", app_version: "0.1.0" });
  // Eine alte Buchhaltung ohne Personen bekommt leere Listen
  const alt = normalisieren({ name: "Alt", rechtsform: "verein" });
  assert.deepEqual([alt.personen, alt.pauschal_erklaerungen], [[], []]);
});

await test("Buchen: Pauschale braucht eine Person; gespeichert nur, wenn gesetzt", async () => {
  const bh = mitZwei();
  await assert.rejects(buchen(bh, pausch({}), T), (x) => x.felder?.person === "Bitte wähle die Person.");
  await assert.rejects(buchen(bh, pausch({ person: "p9" }), T), (x) => Boolean(x.felder?.person));
  await assert.rejects(buchen(bh, pausch({ person: "p1", pauschale: "quatsch" }), T), (x) => Boolean(x.felder?.pauschale));
  await assert.rejects(buchen(bh, pausch({ person: "p1", kategorie: "material" }), T), (x) => Boolean(x.felder?.pauschale));
  const x = await buchen(bh, pausch({ person: "p1" }), T);
  assert.equal(x.journal[0].pauschale, "uebungsleiter");
  assert.equal(x.journal[0].person, "p1");
  // Normales Honorar: keine neuen Felder in der Buchung
  const y = await buchen(bh, pausch({ pauschale: "" }), T);
  assert.equal("pauschale" in y.journal[0], false);
  assert.equal("person" in y.journal[0], false);
  assert.equal((await kettePruefen(y.journal)).ok, true);
  // Nicht gemeinnütziger Verein: keine Pauschale möglich
  await assert.rejects(buchen(verein(false), pausch({ person: "p1" }), T), (x2) => Boolean(x2.felder?.pauschale || x2.felder?.person));
});

await test("„+ neue Person“ entsteht erst beim Buchen – und nur, wenn die Buchung klappt", async () => {
  const bh = verein();
  await assert.rejects(buchen(bh, pausch({ person: NEUE_PERSON, person_neu: "  " }), T), (x) => /Namen/.test(x.felder?.person));
  await assert.rejects(buchen(bh, pausch({ person: NEUE_PERSON, person_neu: "Lia Probe", text: "" }), T), (x) => Boolean(x.felder?.text));
  let x = await buchen(bh, pausch({ person: NEUE_PERSON, person_neu: "Lia Probe" }), T, "0.9.1");
  assert.deepEqual(x.personen.map((p) => p.name), ["Lia Probe"]);
  assert.deepEqual(x.protokoll.at(-1), { wann: T, was: "person_angelegt", neu: "Lia Probe", person: "p1", app_version: "0.9.1" });
  assert.equal(x.journal[0].person, "p1");
  assert.equal("person_neu" in x.journal[0], false);
  // gleicher Name nochmal „neu“ → dieselbe Person, keine doppelte
  x = await buchen(x, pausch({ person: NEUE_PERSON, person_neu: "lia probe", zahlungsdatum: "2026-04-30" }), T);
  assert.equal(x.personen.length, 1);
  assert.equal(x.journal[1].person, "p1");
  assert.equal((await kettePruefen(x.journal)).ok, true);
});

await test("Über die Bank-Seite: Pauschale mit „+ neue Person“ buchen", async () => {
  const z = { id: "z1", konto: "bank", datum: "2026-05-02", betrag_cent: -27500, name: "Mira Muster", zweck: "Chorleitung April", iban: "" };
  const bh = { ...verein(), bankimporte: [z] };
  const e = { ...entwurfAus(z), kategorie: "honorar_aus", ust_schluessel: "ku", sphaere: "zweck", pauschale: "uebungsleiter", person: NEUE_PERSON, person_neu: "Mira Muster" };
  const x = await zeileBuchen(bh, "z1", e, T, { appVersion: "0.9.1" });
  assert.deepEqual([x.journal[0].pauschale, x.journal[0].person, x.journal[0].herkunft], ["uebungsleiter", "p1", "bank"]);
  assert.equal(x.personen[0].name, "Mira Muster");
  assert.equal(x.protokoll.at(-1).app_version, "0.9.1");
  assert.equal(pauschalenJahr(x, 2026)[0].summe_cent, 27500);
});

await test("Summen je Person, Art und Jahr; Storno und Korrigieren heben sich auf", async () => {
  let bh = mitZwei();
  bh = await buchen(bh, pausch({ person: "p1", betrag_cent: 150000, zahlungsdatum: "2026-06-30" }), T); // 1
  bh = await buchen(bh, pausch({ person: "p1", betrag_cent: 150000, zahlungsdatum: "2026-11-30" }), T); // 2
  bh = await buchen(bh, pausch({ person: "p1", pauschale: "ehrenamt", betrag_cent: 20000, text: "Kasse" }), T); // 3
  bh = await buchen(bh, pausch({ person: "p2", pauschale: "ehrenamt", betrag_cent: 50000, zahlungsdatum: "2025-12-31" }), T); // 4: anderes Jahr
  bh = await buchen(bh, pausch({ person: "p2", pauschale: "ehrenamt", betrag_cent: 40000 }), T); // 5
  bh = await stornieren(bh, 5, T); // 6
  bh = await korrigieren(bh, 2, pausch({ person: "p1", betrag_cent: 100000, zahlungsdatum: "2026-11-30" }), T); // 7 Storno, 8 neu
  const z = pauschalenJahr(bh, 2026);
  const ul = z.find((r) => r.person === "p1" && r.art === "uebungsleiter");
  assert.equal(ul.summe_cent, 250000); // 1.500 + 1.000
  assert.equal(ul.ueber, false);
  assert.equal(ul.fehlt_erklaerung, true);
  assert.equal(z.find((r) => r.person === "p1" && r.art === "ehrenamt").summe_cent, 20000);
  assert.equal(z.find((r) => r.person === "p2").summe_cent, 0); // storniert
  assert.equal(z.find((r) => r.person === "p2").fehlt_erklaerung, false);
  assert.equal(pauschalenJahr(bh, 2025)[0].summe_cent, 50000);
});

await test("Warnung über der Grenze; Erklärung senkt die Schwelle", async () => {
  let bh = mitZwei();
  bh = await buchen(bh, pausch({ person: "p1", betrag_cent: 300000 }), T); // 1
  let s = pauschaleStand(bh, { person: "p1", art: "uebungsleiter", jahr: 2026, betrag_cent: 30000 });
  assert.deepEqual([s.bisher_cent, s.mit_cent, s.schwelle_cent, s.ueber], [300000, 330000, 330000, false]); // genau die Grenze: ok
  s = pauschaleStand(bh, { person: "p1", art: "uebungsleiter", jahr: 2026, betrag_cent: 30001 });
  assert.equal(s.ueber, true);
  // Beim Korrigieren zählt die alte Buchung nicht mit
  s = pauschaleStand(bh, { person: "p1", art: "uebungsleiter", jahr: 2026, betrag_cent: 330000, ohneLfdnr: 1 });
  assert.deepEqual([s.bisher_cent, s.ueber], [0, false]);
  // Neue Person: Grenze bekannt, noch nichts gezahlt
  s = pauschaleStand(bh, { person: NEUE_PERSON, art: "ehrenamt", jahr: 2026, betrag_cent: 100000 });
  assert.deepEqual([s.bisher_cent, s.schwelle_cent, s.ueber], [0, 96000, true]);
  // Erklärung: nur 2.000 € hier nutzbar (Rest bei einem anderen Verein)
  bh = erklaerungSetzen(bh, { person: "p1", jahr: 2026, art: "uebungsleiter", rahmen_cent: 200000 }, T, "0.1.0");
  const z = pauschalenJahr(bh, 2026)[0];
  assert.deepEqual([z.schwelle_cent, z.ueber, z.fehlt_erklaerung], [200000, true, false]);
  const a = pauschalAufgaben(bh, 2026);
  assert.equal(a.length, 1);
  assert.match(a[0], /Mira Muster hat 2026 3\.000 € als Übungsleiterpauschale bekommen – mehr als 2\.000 € laut Erklärung/);
  // Ohne Erklärung, unter der Grenze: nur die fehlende Erklärung
  const b2 = await buchen(mitZwei(), pausch({ person: "p2", pauschale: "ehrenamt", betrag_cent: 10000 }), T);
  assert.deepEqual(pauschalAufgaben(b2, 2026), ["Von Ole Beispiel fehlt für 2026 die Erklärung zur Ehrenamtspauschale, dass sie nicht schon woanders genutzt wird."]);
  assert.deepEqual(pauschalAufgaben(verein(false), 2026), []);
});

await test("Erklärung: prüfen, ändern, austragen, Protokoll, Beleg", async () => {
  let bh = mitZwei();
  const E = { person: "p1", jahr: 2026, art: "ehrenamt", rahmen_cent: 96000 };
  assert.throws(() => erklaerungSetzen(bh, { ...E, rahmen_cent: 96001 }, T, "0.1.0"), /Höchstens 960 €/);
  assert.throws(() => erklaerungSetzen(bh, { ...E, rahmen_cent: 0 }, T, "0.1.0"), /größer als 0/);
  assert.throws(() => erklaerungSetzen(bh, { ...E, person: "p9" }, T, "0.1.0"), /gibt es nicht/);
  assert.throws(() => erklaerungSetzen(bh, { ...E, beleg: "gibtsnicht" }, T, "0.1.0"), /Unbekannter Beleg/);
  bh = belegeEintragen(bh, [{ id: "b-erkl", name: "Erklaerung_Mira.pdf", art: "pdf", typ: "application/pdf", groesse: 0, sha256: await sha256Hex(new Uint8Array()) }], T, "0.1.0");
  bh = erklaerungSetzen(bh, { ...E, beleg: "b-erkl" }, T, "0.1.0");
  bh = erklaerungSetzen(bh, { ...E, rahmen_cent: 50000, beleg: "b-erkl" }, T, "0.1.0");
  assert.equal(bh.pauschal_erklaerungen.length, 1, "ändern ersetzt, hängt nicht an");
  assert.equal(erklaerung(bh, "p1", 2026, "ehrenamt").rahmen_cent, 50000);
  assert.deepEqual(bh.protokoll.slice(-2).map((p) => p.was), ["erklaerung_eingetragen", "erklaerung_geaendert"]);
  assert.equal(bh.protokoll.at(-1).alt, "Mira Muster · Ehrenamtspauschale 2026 · bis 960,00 € · mit Beleg");
  assert.equal(bh.protokoll.at(-1).neu, "Mira Muster · Ehrenamtspauschale 2026 · bis 500,00 € · mit Beleg");
  const raus = erklaerungEntfernen(bh, "p1", 2026, "ehrenamt", T, "0.1.0");
  assert.equal(erklaerung(raus, "p1", 2026, "ehrenamt"), null);
  assert.equal(raus.belege.length, 1, "der Beleg bleibt gespeichert");
});

await test("Kontoauszug „wie letztes Mal“ übernimmt Pauschale und Person", () => {
  const z = { id: "z1", konto: "bank", datum: "2026-05-02", betrag_cent: -27500, name: "Mira Muster", zweck: "Chorleitung April" };
  const vorlage = { nr: 3, datum: "2026-04-02", richtung: "ausgabe", kategorie: "honorar_aus", ust_schluessel: "ku", sphaere: "ideell", pauschale: "uebungsleiter", person: "p1", gegen: null };
  const e = entwurfAus(z, vorlage);
  assert.deepEqual([e.pauschale, e.person, e.sphaere], ["uebungsleiter", "p1", "ideell"]);
  assert.equal("pauschale" in entwurfAus(z, { ...vorlage, pauschale: "", person: "" }), false);
});

await test("Archiv: Spalten Pauschale/Person, personen.csv, pauschalen.csv; Einlesen behält alles", async () => {
  let bh = mitZwei();
  bh = await buchen(bh, pausch({ person: "p1", betrag_cent: 120000 }), T);
  bh = await buchen(bh, pausch({ pauschale: "", text: "Plakatgestaltung", betrag_cent: 8000 }), T);
  bh = belegeEintragen(bh, [{ id: "b-erkl", name: "Erklaerung_Mira.pdf", art: "pdf", typ: "application/pdf", groesse: 0, sha256: await sha256Hex(new Uint8Array()) }], T, "0.1.0");
  bh = erklaerungSetzen(bh, { person: "p1", jahr: 2026, art: "uebungsleiter", rahmen_cent: 330000, beleg: "b-erkl" }, T, "0.1.0");
  const tabs = tabellen(bh);
  const t = tabs.find((x) => x.datei === "buchungen.csv");
  const ip = t.spalten.findIndex((x) => x.name === "Pauschale");
  assert.equal(t.spalten[ip - 1].name, "Bereich");
  assert.deepEqual(t.zeilen[0].slice(ip, ip + 2), ["Übungsleiterpauschale", "Mira Muster"]);
  assert.deepEqual(t.zeilen[1].slice(ip, ip + 2), ["", ""]);
  assert.deepEqual(tabs.find((x) => x.datei === "personen.csv").zeilen.map((z) => z.slice(0, 2)), [["p1", "Mira Muster"], ["p2", "Ole Beispiel"]]);
  assert.deepEqual(tabs.find((x) => x.datei === "pauschalen.csv").zeilen, [[2026, "p1", "Mira Muster", "Übungsleiterpauschale", 120000, 330000, "ja", 330000, "B0001"]]);
  assert.ok(liesmich(bh, { jetzt: T, appVersion: "0.1.0", anzahlBelege: 1, ordner: "A" }).includes("daten/pauschalen.csv"));
  // Nicht gemeinnützig, keine Personen: keine solchen Tabellen
  assert.equal(tabellen(verein(false)).some((x) => x.datei === "personen.csv"), false);
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, d) => dateien.set(p, d), belegLesen: async () => new Uint8Array(), pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const g = await archivPruefen({ lesen: async (p) => { if (!dateien.has(p)) throw new Error("fehlt " + p); return dateien.get(p); } });
  const zurueck = wiederherstellen(g, { jetzt: "2026-12-13T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/A" });
  assert.deepEqual(zurueck.personen, bh.personen);
  assert.deepEqual(zurueck.pauschal_erklaerungen, bh.pauschal_erklaerungen);
  assert.ok(zurueck.belege.some((b) => b.id === "b-erkl"), "Beleg der Erklärung kommt mit");
  assert.deepEqual(pauschalenJahr(zurueck, 2026), pauschalenJahr(bh, 2026));
  assert.equal((await kettePruefen(zurueck.journal)).ok, true);
});

await test("Texte: jede Pauschale hat Titel, Paragraf und Hilfe", () => {
  for (const [id, x] of Object.entries(PAUSCHALEN)) {
    assert.ok(x.titel && x.paragraf && x.hilfe, id);
    assert.ok(pauschalGrenze(id, 2026) > 0, id);
  }
});

console.log(`\n${n} Tests zu Personen und Pauschalen bestanden.`);
