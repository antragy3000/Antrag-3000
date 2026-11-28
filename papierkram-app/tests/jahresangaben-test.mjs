// Prüft die Jahresangaben zur EÜR (P8c): Pauschalen ohne Buchung und
// Entnahmen/Einlagen (src/lib/jahresangaben.js, src/lib/euer.js) gegen eine
// HANDRECHNUNG. Aufruf (im Ordner papierkram-app): npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren, summen } from "../src/lib/journal.js";
import { euer } from "../src/lib/euer.js";
import { euerVordruckFuer } from "../src/lib/werte.js";
import { archivJson, tabellen } from "../src/lib/archiv.js";
import {
  LEER, jahresangabenFuer, jahresangabenPruefen, jahresangabenSetzen, pauschalen, entnahmenEinlagen,
  protokollFeldName, jahresangabeLesbar, ganzeZahlLesen,
} from "../src/lib/jahresangaben.js";

let n = 0;
async function test(name, fn) { await fn(); n++; console.log("  ✓ " + name); }

const T = "2026-11-24T10:00:00.000Z";
const P = euerVordruckFuer(2026).pauschalen;
const b = (richtung, betrag_cent, ust_schluessel, zahlungsdatum, kategorie, konto = "bank") =>
  ({ richtung, betrag_cent, ust_schluessel, zahlungsdatum, belegdatum: null, text: kategorie, kategorie, konto });
const um = (betrag_cent, zahlungsdatum, konto, gegenkonto) =>
  ({ richtung: "umbuchung", betrag_cent, zahlungsdatum, belegdatum: null, text: "Umbuchung", konto, gegenkonto });
const zeileVon = (e, s) => e.ausgaben.find((z) => z.schluessel === s);
const zusatz = (e) => Object.fromEntries((e.zusatz ?? []).map((z) => [z.schluessel, z.cent]));

/** Angaben 2026 – Handrechnung je Zeile. */
const ANGABEN = {
  arbeitszimmer_monate: 4, // Zeile 66: 4 × 105 = 420,00
  homeoffice_tage: 100, // Zeile 67: 100 × 6 = 600,00 (in den 8 übrigen Monaten möglich)
  km_privatauto: 1234, // Zeile 72: 1.234 × 0,30 = 370,20
  verpflegung_tage_14: 5, // 5 × 14 = 70,00
  verpflegung_tage_28: 2, // 2 × 28 = 56,00 -> Zeile 65: 126,00
  atelier_km: 12, atelier_tage: 150, // Zeile 74: 150 × 12 × 0,38 = 684,00
  atelier_eigenes_auto: false,
  atelier_tickets_cent: 4900, // Zeile 73: 49,00 (netto, wie in Zeile 71)
  geschaeftskonto: true,
};

/** Ein Jahr mit Umsatzsteuer, Buchungen über die normalen Wege (buchen/stornieren). */
async function jahr2026(angaben = ANGABEN, rechtsform = "person") {
  let bh = neueBuchhaltung({ name: "Test", rechtsform }, T, "0.1.0");
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel" } });
  for (const e of [
    b("einnahme", 119000, "19", "2026-03-01", "honorar_ein"), // aufs Bankkonto
    b("ausgabe", 5243, "7", "2026-03-02", "fahrten"), // Monatskarte: netto 49,00 + 3,43 Vorsteuer, Zeile 71
    b("ausgabe", 11900, "19", "2026-03-03", "material", "privat"), // privat bezahlt -> Einlage 119,00
    b("einnahme", 30000, "frei", "2026-03-04", "eintritt", "privat"), // privat kassiert -> Entnahme 300,00
    um(50000, "2026-04-01", "bank", "privat"), // Entnahme 500,00
    um(20000, "2026-04-02", "privat", "bank"), // Einlage 200,00
    um(10000, "2026-04-03", "bank", "privat"), // wird storniert -> 0
    um(7000, "2026-04-04", "bank", "kasse"), // Geschäft -> Geschäft: nichts
    um(99900, "2025-12-31", "bank", "privat"), // 2025 – zählt nicht
  ]) bh = await buchen(bh, e, T);
  bh = await stornieren(bh, bh.journal.find((x) => x.betrag_cent === 10000).lfdnr, T);
  if (angaben) bh = jahresangabenSetzen(bh, 2026, angaben, T, "0.1.0").bh;
  return bh;
}

await test("Handrechnung: Pauschalen aus den Angaben", () => {
  const p = pauschalen({ ...LEER, ...ANGABEN }, P);
  assert.deepEqual(
    { v: p.verpflegung, a: p.arbeitszimmer, h: p.homeoffice, k: p.km_privat, t: p.atelier_tatsaechlich, e: p.atelier_pauschale },
    { v: 12600, a: 42000, h: 60000, k: 37020, t: 4900, e: 68400 });
  assert.equal(p.summe, 12600 + 42000 + 60000 + 37020 + 68400 - 4900); // 2.151,20
  assert.equal(p.summe, 215120);
});

await test("Handrechnung: Zeilen 65–74 in der EÜR, Zeile 73 wird abgezogen", async () => {
  const e = euer(await jahr2026(), 2026);
  const z = (s) => zeileVon(e, s);
  assert.deepEqual([z("verpflegung").kz, z("verpflegung").cent], ["171", 12600]);
  assert.deepEqual([z("arbeitszimmer").kz, z("arbeitszimmer").kz_nicht, z("arbeitszimmer").cent, z("arbeitszimmer").nicht_cent], ["172", "162", 42000, 0]);
  assert.deepEqual([z("homeoffice").kz, z("homeoffice").cent], ["163", 60000]);
  assert.deepEqual([z("fahrtkosten").kz, z("fahrtkosten").cent], ["146", 4900]);
  assert.deepEqual([z("km_privat").kz, z("km_privat").cent], ["147", 37020]);
  assert.deepEqual([z("atelier_tatsaechlich").kz, z("atelier_tatsaechlich").cent, z("atelier_tatsaechlich").minus], ["142", 4900, true]);
  assert.deepEqual([z("atelier_pauschale").kz, z("atelier_pauschale").cent], ["176", 68400]);
  // Reihenfolge wie auf dem Vordruck
  const reihe = e.ausgaben.map((x) => x.zeile);
  assert.deepEqual(reihe, [...reihe].sort((a, b) => a - b));
  // Jahresangaben zählen nicht als Buchung
  assert.equal(z("homeoffice").anzahl, 0);
  assert.equal(e.jahresangaben.summe_cent, 215120);
  assert.deepEqual(e.jahresangaben.hinweise, []);
});

await test("Abgleich: Summe Ausgaben = Buchungen + Pauschalen", async () => {
  const bh = await jahr2026();
  const e = euer(bh, 2026);
  const s = summen(bh.journal, 2026);
  assert.equal(e.summe_ausgaben_cent - e.jahresangaben.summe_cent + e.nicht_abziehbar_cent + e.anlage.cent, s.ausgaben);
  const ohne = euer(await jahr2026(null), 2026);
  assert.equal(e.summe_ausgaben_cent - ohne.summe_ausgaben_cent, 215120);
  assert.equal(e.gewinn_cent, ohne.gewinn_cent - 215120);
});

await test("Handrechnung: Entnahmen und Einlagen mit reinem Geschäftskonto", async () => {
  const e = euer(await jahr2026(), 2026);
  // Entnahmen: 300,00 (Einnahme auf Privat) + 500,00 (Bank -> Privat) + 100,00 - 100,00 (Storno) = 800,00
  // Einlagen: 119,00 (privat bezahlt) + 200,00 (Privat -> Bank) + 370,20 (km, Zeile 72) = 689,20
  assert.deepEqual(zusatz(e), { entnahmen: 80000, einlagen: 68920 });
  assert.deepEqual(e.zusatz.map((z) => [z.zeile, z.kz]), [[107, "122"], [108, "123"]]);
});

await test("Handrechnung: Entnahmen und Einlagen, wenn das Bankkonto auch privat ist", async () => {
  const e = euer(await jahr2026({ ...ANGABEN, geschaeftskonto: false }), 2026);
  // Bank zählt jetzt als privat. Entnahmen: 1.190,00 (Einnahme Bank) + 300,00 (Einnahme Privat) = 1.490,00
  // Einlagen: 52,43 (Ausgabe Bank) + 119,00 (Ausgabe Privat) + 70,00 (Bank -> Kasse) + 370,20 (km) = 611,63
  // Bank <-> Privat: beides privat -> nichts.
  assert.deepEqual(zusatz(e), { entnahmen: 149000, einlagen: 61163 });
});

await test("Frage zum Geschäftskonto offen: keine Zahl für 107/108 (nie still 0)", async () => {
  const e = euer(await jahr2026({ ...ANGABEN, geschaeftskonto: null }), 2026);
  assert.equal(e.zusatz, null);
  assert.ok(e.jahresangaben, "Pauschalen gibt es trotzdem");
  assert.equal(entnahmenEinlagen({ konten: [], journal: [] }, 2026, { ...LEER }, 0), null);
});

await test("Weg zum Atelier: Höchstbetrag ohne eigenes Auto, Tickets teurer, Tickets ohne Weg", () => {
  const weit = { ...LEER, atelier_km: 60, atelier_tage: 220 }; // 220 × 60 × 0,38 = 5.016,00
  assert.deepEqual([pauschalen(weit, P).atelier_pauschale, pauschalen(weit, P).gedeckelt], [450000, true]);
  assert.deepEqual([pauschalen({ ...weit, atelier_eigenes_auto: true }, P).atelier_pauschale, pauschalen({ ...weit, atelier_eigenes_auto: true }, P).gedeckelt], [501600, false]);
  const teuer = pauschalen({ ...LEER, atelier_km: 12, atelier_tage: 150, atelier_tickets_cent: 80000 }, P); // 800 > 684
  assert.deepEqual([teuer.oepnv_hoeher, teuer.atelier_tatsaechlich, teuer.atelier_pauschale, teuer.summe], [true, 0, 0, 0]);
  const ohneWeg = pauschalen({ ...LEER, atelier_tickets_cent: 4900 }, P);
  assert.deepEqual([ohneWeg.tickets_ohne_weg, ohneWeg.atelier_tatsaechlich, ohneWeg.summe], [true, 0, 0]);
});

await test("Hinweise in der EÜR: Tickets teurer, ohne Weg, mehr als gebucht", async () => {
  const teuer = euer(await jahr2026({ ...ANGABEN, atelier_tickets_cent: 80000 }), 2026);
  assert.equal(zeileVon(teuer, "atelier_pauschale"), undefined);
  assert.equal(zeileVon(teuer, "atelier_tatsaechlich"), undefined);
  assert.equal(teuer.jahresangaben.hinweise.length, 1);
  assert.match(teuer.jahresangaben.hinweise[0], /mehr als die Entfernungspauschale/);
  const ohneWeg = euer(await jahr2026({ ...ANGABEN, atelier_km: 0 }), 2026);
  assert.match(ohneWeg.jahresangaben.hinweise.join(" "), /keine Kilometer oder Tage/);
  const zuViel = euer(await jahr2026({ ...ANGABEN, atelier_tickets_cent: 6000 }), 2026); // gebucht nur 49,00
  assert.match(zuViel.jahresangaben.hinweise.join(" "), /nur 49,00 € gebucht/);
});

await test("Homeoffice: höchstens 1.260 €; Arbeitszimmer höchstens 12 Monate", () => {
  assert.equal(pauschalen({ ...LEER, homeoffice_tage: 250 }, P).homeoffice, 126000);
  assert.equal(pauschalen({ ...LEER, arbeitszimmer_monate: 12 }, P).arbeitszimmer, 126000);
});

await test("Prüfung: ganze Zahlen, Grenzen, Arbeitszimmer und Homeoffice nicht für dieselben Monate", () => {
  assert.deepEqual(jahresangabenPruefen({ ...LEER }), {});
  assert.deepEqual(jahresangabenPruefen({ ...LEER, ...ANGABEN }), {});
  assert.ok(jahresangabenPruefen({ ...LEER, homeoffice_tage: -1 }).homeoffice_tage);
  assert.ok(jahresangabenPruefen({ ...LEER, km_privatauto: 1.5 }).km_privatauto);
  assert.ok(jahresangabenPruefen({ ...LEER, arbeitszimmer_monate: 13 }).arbeitszimmer_monate);
  assert.ok(jahresangabenPruefen({ ...LEER, verpflegung_tage_14: 200, verpflegung_tage_28: 200 }).verpflegung_tage_28);
  assert.match(jahresangabenPruefen({ ...LEER, arbeitszimmer_monate: 12, homeoffice_tage: 1 }).homeoffice_tage, /ganze Jahr/);
  assert.match(jahresangabenPruefen({ ...LEER, arbeitszimmer_monate: 4, homeoffice_tage: 249 }).homeoffice_tage, /248 Tage/);
  assert.deepEqual(jahresangabenPruefen({ ...LEER, arbeitszimmer_monate: 4, homeoffice_tage: 248 }), {});
  assert.ok(jahresangabenPruefen({ ...LEER, geschaeftskonto: "ja" }).geschaeftskonto);
  assert.throws(() => jahresangabenSetzen(neueBuchhaltung({ name: "X" }, T, "0.1.0"), 2026, { homeoffice_tage: 400 }, T, "0.1.0"),
    (e) => Boolean(e.fehler?.homeoffice_tage));
});

await test("Eingabe lesen: Punkt nur als Tausender, Komma/Dezimalpunkt ist Fehler (nie still eine andere Zahl)", () => {
  assert.deepEqual(["", " 12 ", "1234", "1.234", "12.345.678"].map(ganzeZahlLesen), [0, 12, 1234, 1234, 12345678]);
  for (const falsch of ["12.5", "1.5", "12,5", "1.23", "-3", "12a", "1.2345"]) assert.equal(ganzeZahlLesen(falsch), null, falsch);
});

await test("Speichern: je Jahr getrennt, nur Geändertes ins Protokoll (mit Jahr)", async () => {
  let bh = neueBuchhaltung({ name: "X" }, T, "0.1.0");
  const vorher = bh.protokoll.length;
  let r = jahresangabenSetzen(bh, 2026, { homeoffice_tage: 10, geschaeftskonto: true }, T, "0.2.0");
  bh = r.bh;
  assert.deepEqual(r.geaendert, ["homeoffice_tage", "geschaeftskonto"]);
  r = jahresangabenSetzen(bh, 2026, { homeoffice_tage: 12 }, T, "0.2.0"); // geschaeftskonto bleibt
  bh = r.bh;
  assert.deepEqual(r.geaendert, ["homeoffice_tage"]);
  assert.equal(jahresangabenFuer(bh, 2026).geschaeftskonto, true);
  assert.equal(jahresangabenSetzen(bh, 2026, { homeoffice_tage: 12 }, T, "0.2.0").geaendert.length, 0);
  assert.deepEqual(jahresangabenFuer(bh, 2025), { ...LEER }, "anderes Jahr unberührt");
  const neu = bh.protokoll.slice(vorher);
  assert.equal(neu.length, 3);
  assert.deepEqual(neu[2], { wann: T, was: "geaendert", feld: "jahresangaben.homeoffice_tage", jahr: 2026, alt: 10, neu: 12, app_version: "0.2.0" });
  assert.equal(protokollFeldName(neu[2]), "Homeoffice-Tage (2026)");
  assert.equal(protokollFeldName({ feld: "name" }), null);
  assert.deepEqual([jahresangabeLesbar("jahresangaben.geschaeftskonto", null), jahresangabeLesbar("x", true), jahresangabeLesbar("jahresangaben.atelier_tickets_cent", 4900)],
    ["nicht beantwortet", "ja", "49,00 €"]);
  // Das Journal bleibt unberührt
  assert.equal(bh.journal.length, 0);
});

await test("Andere Jahre: Angaben 2026 tauchen 2025 und 2027 nicht auf", async () => {
  const bh = await jahr2026();
  assert.equal(euer(bh, 2025).jahresangaben.summe_cent, 0);
  assert.equal(zeileVon(euer(bh, 2027), "homeoffice"), undefined);
});

await test("GbR und Verein: keine Jahresangaben und keine Zeilen 107/108", async () => {
  for (const rf of ["gbr", "verein"]) {
    let bh = neueBuchhaltung({ name: "Gruppe", rechtsform: rf }, T, "0.1.0"); // Verein hat kein Konto „Privat“
    bh = await buchen(bh, b("ausgabe", 5243, "ku", "2026-03-02", "fahrten"), T);
    bh = { ...bh, jahresangaben: { 2026: { ...LEER, ...ANGABEN } } }; // selbst wenn Daten da wären
    const e = euer(bh, 2026);
    assert.equal(e.jahresangaben, null, rf);
    assert.equal(e.zusatz, null, rf);
    assert.equal(zeileVon(e, "homeoffice"), undefined, rf);
  }
});

await test("Archiv: Jahresangaben und Protokoll mit Jahr gehen mit und kommen zurück", async () => {
  const bh = await jahr2026();
  const json = JSON.parse(archivJson(bh, { jetzt: T, appVersion: "0.2.0", belegDateien: [] }));
  const zurueck = normalisieren(json.buchhaltung);
  assert.deepEqual(zurueck.jahresangaben, bh.jahresangaben);
  assert.deepEqual(euer(zurueck, 2026).zusatz, euer(bh, 2026).zusatz);
  const prot = tabellen(bh).find((t) => t.datei === "protokoll.csv");
  assert.ok(prot.zeilen.some((z) => z[2] === "Homeoffice-Tage (2026)"));
  // Ältere Buchhaltung ohne das Feld
  const alt = { ...bh };
  delete alt.jahresangaben;
  assert.deepEqual(normalisieren(alt).jahresangaben, {});
});

console.log(`jahresangaben-test: ${n} Tests bestanden.`);
