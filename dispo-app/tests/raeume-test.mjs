// Tests für Raum-Arten, die Seite „Spielstätten & Räume“ und die
// Raum-Auswahl im Termin-Fenster (src/lib/raeume.js, RL1).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as b from "../src/lib/bestand.js";
import * as ra from "../src/lib/raeume.js";
import * as t from "../src/lib/termine.js";
import * as k from "../src/lib/konflikte.js";
import * as st from "../src/lib/stufen.js";
import { raster } from "../src/lib/plan.js";
import { zusammenfuehren } from "../src/lib/teamstand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

const T = (id, raum_id, von, bis, x = {}) => ({ id, art: "probe", titel: id, datum: "2027-01-12", von, bis, produktion_id: null, raum_id, status: "fest", beteiligte: [], hinweis: "", notiz: "", ...x });
function beispiel() {
  const d = neueOrganisation("Test", "2026-12-13T10:00:00.000Z", "0.2.0");
  d.spielstaetten = [
    { id: "haus", name: "Haupthaus", adresse: "Theaterplatz 1\n12345 Stadt", raeume: [
      { id: "gross", name: "Große Bühne", art: "buehne", kapazitaet: 220, rollstuhl: 4, begleitung: 4 },
      { id: "pb", name: "Probebühne 1", kapazitaet: 30 },
      { id: "sitz", name: "Sitzungszimmer", kapazitaet: 10 },
      { id: "lager", name: "Alter Proberaum", archiviert: true },
    ] },
    { id: "nord", name: "Kulturhalle Nord", adresse: "", raeume: [{ id: "halle", name: "Halle" }] },
    { id: "sued", name: "Proberaum Süd", adresse: "Gartenstraße 8\n12345 Stadt", raeume: [{ id: "ps", name: "Proberaum Süd", art: "probe" }] },
  ];
  return normalisieren(d);
}
const form = (d, id, x = {}, art) => ({ ...ra.raumFormular(d, id, art), ...x });
const ort = (d, id) => t.raumFinden(d, id)?.spielstaette;

console.log("Raum-Art");

test("Ohne gespeicherte Art: Vorschlag nach dem Namen, Publikumsplätze heißen Bühne", () => {
  const art = (r) => b.raumArt(r);
  assert.equal(art({ name: "Probebühne 2" }), "probe");
  assert.equal(art({ name: "Sitzungszimmer" }), "besprechung");
  assert.equal(art({ name: "Kleines Büro" }), "besprechung");
  assert.equal(art({ name: "Studio" }), "buehne");
  assert.equal(art({ name: "Probebühne", rollstuhl: 2 }), "buehne");
  assert.equal(art({ name: "Probebühne", art: "besprechung" }), "besprechung", "eine gewählte Art gewinnt");
  assert.equal(art({ name: "Saal", art: "quatsch" }), "buehne");
  assert.equal(art(null), "buehne");
});

test("Öffnen trägt die Art NICHT ein – sonst wäre für den Team-Abgleich jeder Raum geändert", () => {
  assert.ok(!("art" in t.raumFinden(beispiel(), "pb").raum));
});

test("Speichern der Spielstätte hält die Art fest und verliert keine Rollstuhlplätze", () => {
  const { fehler, wert } = b.spielstaettePruefen({ id: "s", name: "H", raeume: [{ id: "a", name: "Probebühne" }, { id: "c", name: "Saal", art: "probe", kapazitaet: "50", rollstuhl: "2" }] });
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.raeume.map((r) => [r.art, r.rollstuhl]), [["probe", null], ["probe", 2]]);
});

test("Häkchen „buchbar“ übersteht jedes Speichern – gesetzt, entfernt oder nie angefasst", () => {
  const d = beispiel();
  t.raumFinden(d, "gross").raum.buchbar = true;
  t.raumFinden(d, "pb").raum.buchbar = false;
  t.raumFinden(d, "ps").raum.buchbar = true;
  const stand = (x, id) => t.raumFinden(x, id).raum.buchbar;
  // Das ganze Haus speichern
  const { fehler, wert } = b.spielstaettePruefen(ort(d, "gross"));
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.raeume.map((r) => r.buchbar), [true, false, undefined, undefined]);
  assert.ok(!("buchbar" in wert.raeume[2]), "nie angefasst: kommt nicht neu dazu");
  // Einen Raum im Raum-Fenster ändern: er selbst und seine Nachbarn behalten es
  const neu = ra.raumSpeichern(d, form(d, "sitz", { name: "Sitzungszimmer 2" })).daten;
  assert.deepEqual(["gross", "pb", "sitz"].map((id) => stand(neu, id)), [true, false, undefined]);
  // Eigener Ort: umbenennen, ins Haus umziehen, archivieren
  assert.equal(stand(ra.raumSpeichern(d, form(d, "ps", { name: "Studio Süd" })).daten, "ps"), true);
  assert.equal(stand(ra.raumSpeichern(d, form(d, "ps", { wo: "haus" })).daten, "ps"), true);
  assert.equal(stand(ra.raumArchivieren(d, "ps", true), "ps"), true);
});

test("Häkchen „buchbar“ im Raum-Fenster: Speichern ohne Klick trägt nichts ein", () => {
  const d = beispiel();
  const raum = (x, id) => t.raumFinden(x, id).raum;
  // Neu und nie angefasst: nicht buchbar, und Speichern ohne Klick trägt nichts ein.
  assert.equal(ra.raumFormular(d, null).buchbar, false);
  assert.equal(ra.raumFormular(d, "sitz").buchbar, false);
  assert.ok(!("buchbar" in raum(ra.raumSpeichern(d, form(d, "sitz")).daten, "sitz")));
  // An, wieder aus – auch für einen neuen Raum.
  const an = ra.raumSpeichern(d, form(d, "sitz", { buchbar: true })).daten;
  assert.equal(raum(an, "sitz").buchbar, true);
  assert.equal(ra.raumFormular(an, "sitz").buchbar, true);
  assert.ok(!("buchbar" in raum(an, "pb")), "die Nachbarn bleiben unberührt");
  assert.equal(raum(ra.raumSpeichern(an, form(an, "sitz", { buchbar: false })).daten, "sitz").buchbar, false);
  const neu = { ...ra.raumFormular(d, null), name: "Kammer", wo: "haus", buchbar: true };
  assert.equal(raum(ra.raumSpeichern(d, neu).daten, neu.id).buchbar, true);
  // Bis zum Server: Das Paket nennt genau diesen Raum buchbar, sonst keinen.
  const raeume = st.stufe3Paket(an).spielstaetten.flatMap((s) => s.raeume);
  assert.deepEqual(raeume.filter((r) => r.buchbar).map((r) => r.id), ["sitz"]);
  // Nur echtes true zählt (kaputte Daten geben keinen Raum frei).
  for (const x of ["ja", 1, null, undefined]) assert.equal(ra.buchbar({ buchbar: x }), false);
});

test("Der Hinweis in Dispo nennt dieselben Uhrzeiten, die der Server erlaubt", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_buchung.rs", import.meta.url), "utf8");
  const std = (name) => rust.match(new RegExp(`pub const ${name}: i64 = (\\d+) \\* 60;`))[1];
  assert.ok(ra.BUCHBAR_HILFE.includes(`(${std("TAG_VON")}–${std("TAG_BIS")} Uhr)`));
});

test("Team: Hat jemand anderes die Art gewählt, kommt sie ohne Konflikt an", () => {
  const ich = beispiel();
  const basis = st.geteilterStand(ich);
  const andere = JSON.parse(JSON.stringify(ich));
  andere.spielstaetten[0].raeume[1].art = "besprechung";
  const e = zusammenfuehren(ich, basis, st.geteilterStand(andere));
  assert.deepEqual(e.konflikte, []);
  assert.equal(t.raumFinden(e.daten, "pb").raum.art, "besprechung");
});

test("Team: Gibt jemand anderes einen Raum frei, kommt das Häkchen ohne Konflikt an", () => {
  const basisDaten = beispiel();
  const basis = st.geteilterStand(basisDaten);
  const ich = JSON.parse(JSON.stringify(basisDaten));
  ich.spielstaetten[1].name = "Halle Nord"; // ich ändere etwas anderes
  const andere = JSON.parse(JSON.stringify(basisDaten));
  andere.spielstaetten[0].raeume[2].buchbar = true;
  const e = zusammenfuehren(ich, basis, st.geteilterStand(andere));
  assert.deepEqual(e.konflikte, []);
  assert.equal(t.raumFinden(e.daten, "sitz").raum.buchbar, true);
  assert.equal(ort(e.daten, "halle").name, "Halle Nord");
});

test("Das Häkchen „buchbar“ ist in beiden Fenstern zu sehen (seit R4, vorher nur unter „tauri dev“)", () => {
  assert.ok(!("RAUMBUCHUNG_SICHTBAR" in ra));
  assert.match(ra.BUCHBAR_HILFE, /Absagen könnt ihr eine Buchung jederzeit/);
  for (const f of ["RaumFenster", "SeiteSpielstaetten"]) {
    const s = readFileSync(new URL(`../src/lib/${f}.svelte`, import.meta.url), "utf8");
    assert.match(s, /<legend>Buchen am Handy/, f);
    assert.ok(!s.includes("SICHTBAR"), f);
  }
});

test("Paket-Version: 2 erst, wenn ein Raum eine Art hat – alte Pakete bleiben 1", () => {
  const ohne = neueOrganisation("X", "2026-12-13T10:00:00.000Z", "0.2.0");
  ohne.spielstaetten = [{ id: "s", name: "H", raeume: [{ id: "r", name: "Saal" }] }];
  assert.equal(st.stufe3Paket(ohne).version, 1);
  assert.equal(st.stufe3Paket(neueOrganisation("X", "2026-12-13T10:00:00.000Z", "0.2.0")).version, 1);
  const p3 = st.stufe3Paket(beispiel());
  assert.equal(p3.version, 2);
  assert.equal(p3.spielstaetten[0].raeume[0].art, "buehne");
  const stand = st.ausPaketen(p3, st.stufe2Paket(beispiel()));
  assert.equal(stand.listen.spielstaetten[0].raeume[0].art, "buehne", "die Art übersteht den Weg über den Server");
});

console.log("\nSeite „Spielstätten & Räume“");

test("Jeder Raum steht genau einmal, eigene Orte nicht bei den Häusern", () => {
  const d = beispiel();
  assert.deepEqual(ra.haeuser(d).map((s) => s.id), ["haus", "nord"]);
  assert.deepEqual(ra.raeumeDerArt(d, "probe").map((x) => [x.raum.id, x.wo]), [["pb", "Haupthaus"], ["ps", "Gartenstraße 8, 12345 Stadt"]]);
  assert.deepEqual(ra.raeumeDerArt(d, "besprechung").map((x) => x.raum.id), ["sitz"]);
  assert.deepEqual(ra.raeumeDerArt(d, "probe", true).map((x) => x.raum.id), ["lager", "pb", "ps"]);
  assert.equal(ra.archivZahl(d), 1);
});

test("Ort mit Anfahrt oder „Vor Ort“ bleibt ein Haus – sonst wären die Angaben nicht erreichbar", () => {
  const d = beispiel();
  const s = ort(d, "ps");
  assert.ok(b.istEigenerOrt(s));
  assert.ok(!b.istEigenerOrt({ ...s, barrierefrei: { ...s.barrierefrei, anfahrt: "U3" } }));
  assert.ok(!b.istEigenerOrt({ ...s, barrierefrei: { ...s.barrierefrei, merkmale: ["wc"] } }));
  assert.ok(!b.istEigenerOrt({ ...s, vor_ort: { ...s.vor_ort, technik: "Pult" } }));
  assert.ok(!b.istEigenerOrt({ ...s, raeume: [{ ...s.raeume[0], art: "buehne" }] }));
});

test("Neuer Raum in einem Haus und an einem eigenen Ort", () => {
  const d = beispiel();
  assert.equal(ra.raumFormular(d, null).wo, "", "bei mehreren Häusern wird nicht geraten");
  let e = ra.raumSpeichern(d, form(d, null, { name: "Foyer oben", wo: "haus", kapazitaet: "12" }, "besprechung"));
  assert.deepEqual(e.fehler, {});
  const neu = e.daten.spielstaetten[0].raeume.at(-1);
  assert.deepEqual([neu.name, neu.art, neu.kapazitaet, neu.archiviert], ["Foyer oben", "besprechung", 12, false]);
  assert.equal(d.spielstaetten[0].raeume.length, 4, "die alten Daten bleiben unverändert");
  e = ra.raumSpeichern(d, form(d, null, { name: "Studio West", wo: ra.EIGEN, adresse: "Weg 2" }));
  const s = e.daten.spielstaetten.at(-1);
  assert.ok(b.istEigenerOrt(s));
  assert.deepEqual([s.name, s.adresse, s.raeume[0].art], ["Studio West", "Weg 2", "probe"]);
  // Ohne Haus ist „eigener Ort“ vorgewählt, bei genau einem Haus dieses.
  assert.equal(ra.raumFormular({ ...d, spielstaetten: [] }, null).wo, ra.EIGEN);
  assert.equal(ra.raumFormular({ ...d, spielstaetten: [d.spielstaetten[0]] }, null).wo, "haus");
});

test("Fehler stehen am richtigen Feld, gespeichert wird dann nichts", () => {
  const d = beispiel();
  const f = (x) => ra.raumSpeichern(d, form(d, null, { name: "Neu", wo: "haus", ...x }));
  assert.ok(f({ name: " " }).fehler.name);
  assert.ok(f({ name: "sitzungszimmer" }).fehler.name, "gleicher Name im selben Haus");
  assert.deepEqual(f({ name: "Sitzungszimmer", wo: "nord" }).fehler, {}, "in einem anderen Haus erlaubt");
  assert.ok(f({ kapazitaet: "viele" }).fehler.kapazitaet);
  assert.ok(f({ wo: "" }).fehler.wo);
  assert.equal(f({ wo: "" }).daten, undefined);
  assert.deepEqual(Object.keys(f({ name: "", wo: "" }).fehler).sort(), ["name", "wo"], "beides auf einmal");
});

test("Eigener Ort: umbenennen betrifft Raum und Ort, Termine behalten den Raum", () => {
  let d = beispiel();
  d.termine = [T("a", "ps", "10:00", "12:00")];
  const e = ra.raumSpeichern(d, form(d, "ps", { name: "Proberaum Südwest", adresse: "Neu 1" }));
  assert.deepEqual(e.fehler, {});
  const s = ort(e.daten, "ps");
  assert.deepEqual([s.id, s.name, s.adresse, s.raeume[0].name], ["sued", "Proberaum Südwest", "Neu 1", "Proberaum Südwest"]);
  assert.equal(t.raumText(e.daten, "ps"), "Proberaum Südwest", "der Name steht nur einmal da");
  assert.equal(t.raumText(e.daten, "pb"), "Probebühne 1 · Haupthaus");
});

test("Umziehen nur, solange nichts am Raum hängt", () => {
  const d = beispiel();
  let e = ra.raumSpeichern(d, form(d, "ps", { wo: "haus" }));
  assert.equal(ort(e.daten, "ps").id, "haus");
  assert.ok(!e.daten.spielstaetten.some((s) => s.id === "sued"), "der leere Ort ist weg");
  e = ra.raumSpeichern(d, form(d, "sitz", { wo: ra.EIGEN }));
  assert.ok(b.istEigenerOrt(ort(e.daten, "sitz")));
  assert.equal(e.daten.spielstaetten[0].raeume.length, 3);
  const belegt = { ...d, termine: [T("a", "sitz", "10:00", "12:00")] };
  assert.ok(!ra.umziehbar(belegt, "sitz"));
  assert.ok(ra.raumSpeichern(belegt, form(belegt, "sitz", { wo: "nord" })).fehler.wo);
  assert.deepEqual(ra.raumSpeichern(belegt, form(belegt, "sitz", { name: "Sitzung" })).fehler, {}, "alles andere geht");
  // Ein Gastspiel am eigenen Ort hält ihn ebenfalls fest.
  const gast = { ...d, gastspiele: [{ id: "g", name: "G", spielstaette_id: "sued" }] };
  assert.ok(!ra.umziehbar(gast, "ps"));
});

test("Archivieren und Löschen: eigener Ort samt Ort, im Haus nur der Raum", () => {
  const d = beispiel();
  let e = ra.raumArchivieren(d, "ps", true);
  assert.ok(ort(e, "ps").archiviert);
  assert.deepEqual(ra.raeumeDerArt(e, "probe").map((x) => x.raum.id), ["pb"]);
  e = ra.raumArchivieren(e, "ps", false);
  assert.deepEqual(ra.raeumeDerArt(e, "probe").map((x) => x.raum.id), ["pb", "ps"]);
  e = ra.raumArchivieren(d, "pb", true);
  assert.ok(!ort(e, "pb").archiviert);
  assert.ok(!ra.raumLoeschen(d, "ps").spielstaetten.some((s) => s.id === "sued"));
  assert.equal(t.raumFinden(ra.raumLoeschen(d, "pb"), "pb"), null);
  const belegt = { ...d, termine: [T("a", "pb", "10:00", "12:00"), T("c", "ps", "10:00", "12:00")] };
  assert.throws(() => ra.raumLoeschen(belegt, "pb"), /wird noch gebraucht/);
  assert.throws(() => ra.raumLoeschen(belegt, "ps"), /Wird noch gebraucht/);
});

console.log("\nRaum-Auswahl im Termin-Fenster");

test("Nach Art gruppiert, Archiviertes nur, wenn der Termin es schon benutzt", () => {
  const d = beispiel();
  assert.deepEqual(ra.raumGruppen(d).map((g) => [g.text, g.raeume.map((r) => r.text)]), [
    ["Bühnen und Säle", ["Große Bühne · Haupthaus", "Halle · Kulturhalle Nord"]],
    ["Proberäume", ["Probebühne 1 · Haupthaus", "Proberaum Süd"]],
    ["Besprechungsräume", ["Sitzungszimmer · Haupthaus"]],
  ]);
  assert.ok(ra.raumGruppen(d, "lager")[1].raeume.some((r) => r.text === "Alter Proberaum · Haupthaus (archiviert)"));
  assert.deepEqual(ra.raumGruppen({ ...d, spielstaetten: [] }), []);
});

test("Belegung sagt genau dasselbe wie die Warnung „Raum doppelt belegt“", () => {
  const d = beispiel();
  d.termine = [
    T("fest", "gross", "09:00", "13:00"),
    T("entwurf", "pb", "11:00", "12:00", { status: "entwurf" }),
    T("abgesagt", "sitz", "10:00", "14:00", { status: "abgesagt" }),
    T("davor", "halle", "08:00", "10:00"),
    T("nachts", "ps", "22:00", "02:00", { datum: "2027-01-11" }),
  ];
  const neu = (x = {}) => T("neu", null, "10:00", "14:00", x);
  assert.deepEqual([...ra.raumBelegung(d, neu())], [["gross", "belegt 09:00–13:00"], ["pb", "belegt 11:00–12:00 (Entwurf)"]]);
  assert.deepEqual([...ra.raumBelegung(d, neu({ von: "01:00", bis: "03:00" }))], [["ps", "belegt 22:00–02:00 (+1 Tag)"]]);
  assert.equal(ra.raumBelegung(d, neu({ datum: "" })), null);
  assert.equal(ra.raumBelegung(d, neu({ von: "", bis: "" })), null);
  assert.equal(ra.raumBelegung(d, { ...d.termine[0] }).get("gross"), undefined, "der Termin stößt sich nicht an sich selbst");
  // Für jeden Raum: belegt <=> die Warnung käme.
  for (const zeit of [{}, { von: "12:30", bis: "15:00" }, { von: "01:00", bis: "03:00" }, { von: "13:00", bis: "14:00" }]) {
    for (const raum of ["gross", "pb", "sitz", "halle", "ps"]) {
      const x = neu({ ...zeit, raum_id: raum });
      const warnt = k.konflikte({ ...d, termine: [...d.termine, x] }).some((w) => w.art === "raum" && w.termine.includes("neu"));
      assert.equal(ra.raumBelegung(d, x).has(raum), warnt, `${raum} ${JSON.stringify(zeit)}`);
    }
  }
});

test("Wochenplan: Bei einem eigenen Ort steht der Name nicht doppelt", () => {
  const z = raster(beispiel(), "2027-01-11", "raeume").zeilen;
  assert.equal(z.find((x) => x.schluessel === "ps").untertitel, "");
  assert.equal(z.find((x) => x.schluessel === "pb").untertitel, "Haupthaus · 30 Plätze");
});

console.log(`\n${n} Tests bestanden.`);
