// Tests für „Termin vorschlagen und Zusagen einholen“ (src/lib/vorschlaege.js)
// und den Wächter für vorschlagMeldung (stufen.js). Start: npm test
// Läuft auch vor jedem Bau (npm run waechter).
import assert from "node:assert/strict";
import * as vs from "../src/lib/vorschlaege.js";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { readFileSync } from "node:fs";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("vorschlaege.js");

const HEUTE = "2026-12-05";
const person = (id, rufname, extra = {}) => ({ id, rufname, name: "Voller Name " + rufname, abteilungen: [], kontakt: { email: "geheim@example.org", telefon: "0170" }, sperrtermine: [], archiviert: false, ...extra });
const termin = (id, extra = {}) => ({
  id,
  art: "probe",
  titel: "Probe Szene 3",
  datum: "2026-12-20",
  von: "10:00",
  bis: "14:00",
  produktion_id: "p1",
  raum_id: "r1",
  status: "entwurf",
  beteiligte: [{ typ: "person", person_id: "lea" }, { typ: "person", person_id: "max" }],
  hinweis: "Bitte Textbuch mitbringen",
  notiz: "INTERN-GEHEIM",
  serie: null,
  ...extra,
});
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-12-05T10:00:00.000Z", "0.2.0");
  d.personen = [person("lea", "Lea"), person("max", "Max"), person("mia", "Mia"), person("alt", "Alt", { archiviert: true })];
  d.termine = [termin("t1"), termin("t2", { status: "fest" }), termin("t3", { serie: { id: "s", tag: "2026-12-20" } }), termin("t4", { datum: "2026-12-01" })];
  return normalisieren(d);
}
const angaben = (extra = {}) => ({ frist: "2026-12-12", person_ids: ["lea", "max"], ansprech_id: "mia", ...extra });
const mitVorschlag = () => vs.vorschlagAnlegen(beispiel(), "t1", angaben(), HEUTE, "vs1");

test("Neue Organisation hat eine leere Liste; alte Daten bekommen sie", () => {
  assert.deepEqual(neueOrganisation("X", "2026-12-05T10:00:00.000Z", "0.2.0").vorschlaege, []);
  const alt = neueOrganisation("X", "2026-12-05T10:00:00.000Z", "0.2.0");
  delete alt.vorschlaege;
  assert.deepEqual(normalisieren(alt).vorschlaege, []);
});

test("Geeignet sind nur gespeicherte, kommende Entwürfe ohne Serie", () => {
  const d = beispiel();
  const t = (id) => d.termine.find((x) => x.id === id);
  assert.equal(vs.geeignet(d, t("t1"), HEUTE), "");
  assert.match(vs.geeignet(d, t("t2"), HEUTE), /Entwürfen/);
  assert.match(vs.geeignet(d, t("t3"), HEUTE), /Serie/);
  assert.match(vs.geeignet(d, t("t4"), HEUTE), /vorbei/);
  assert.match(vs.geeignet(d, termin("neu"), HEUTE), /speichern/);
});

test("Vorbelegung: Beteiligte ohne Archivierte; Standard-Frist", () => {
  const d = beispiel();
  const t = { ...termin("x"), beteiligte: [{ typ: "person", person_id: "lea" }, { typ: "person", person_id: "alt" }] };
  assert.deepEqual(vs.beteiligteIds(d, t), ["lea"]);
  assert.equal(vs.standardFrist(termin("x"), HEUTE), "2026-12-12", "eine Woche");
  assert.equal(vs.standardFrist(termin("x", { datum: "2026-12-08" }), HEUTE), "2026-12-07", "Tag vor dem Termin");
  assert.equal(vs.standardFrist(termin("x", { datum: "2026-12-05" }), HEUTE), HEUTE, "nie vor heute");
});

test("Prüfen: Frist, Personen, Ansprechperson", () => {
  const d = beispiel();
  const t = d.termine[0];
  assert.deepEqual(vs.vorschlagPruefen(d, t, angaben(), HEUTE).fehler, {});
  const f = (x) => Object.keys(vs.vorschlagPruefen(d, t, angaben(x), HEUTE).fehler);
  assert.deepEqual(f({ frist: "" }), ["frist"]);
  assert.deepEqual(f({ frist: "2026-12-21" }), ["frist"], "Frist nach dem Termin");
  assert.deepEqual(f({ frist: "2026-12-20" }), [], "Frist am Termintag geht");
  assert.deepEqual(f({ frist: "2026-12-04" }), ["frist"], "Frist vorbei");
  assert.deepEqual(f({ person_ids: ["alt", "gibtsnicht"] }), ["person_ids"], "archiviert/unbekannt zählt nicht");
  assert.equal(vs.vorschlagPruefen(d, t, angaben({ ansprech_id: "alt" }), HEUTE).wert.ansprech_id, "");
  // Beim Ändern darf eine schon vergangene Frist stehen bleiben.
  assert.deepEqual(Object.keys(vs.vorschlagPruefen(d, t, angaben({ frist: "2026-12-01" }), HEUTE, { frist: "2026-12-01" }).fehler), []);
});

test("Anlegen, nur einer je Termin, Ändern, Beenden", () => {
  const d = mitVorschlag();
  assert.equal(d.vorschlaege.length, 1);
  assert.equal(vs.zuTermin(d, "t1").id, "vs1");
  assert.throws(() => vs.vorschlagAnlegen(d, "t1", angaben(), HEUTE, "vs2"), /schon/);
  assert.throws(() => vs.vorschlagAnlegen(d, "t2", angaben(), HEUTE, "vs2"), /Entwürfen/);
  const g = vs.vorschlagAendern(d, "vs1", angaben({ person_ids: ["lea"] }), HEUTE);
  assert.deepEqual(g.vorschlaege[0].person_ids, ["lea"]);
  const b = vs.vorschlagBeenden(g, "vs1", HEUTE);
  assert.equal(b.vorschlaege[0].beendet_am, HEUTE);
  assert.equal(vs.zuTermin(b, "t1"), null);
  assert.throws(() => vs.vorschlagAendern(b, "vs1", angaben(), HEUTE), /beendet/);
  // Nach dem Beenden darf derselbe Termin neu gefragt werden.
  assert.equal(vs.vorschlagAnlegen(b, "t1", angaben(), HEUTE, "vs2").vorschlaege.length, 2);
});

test("Zustand folgt dem Termin (fest, abgesagt, gelöscht, vorbei, Frist)", () => {
  const d = mitVorschlag();
  const v = d.vorschlaege[0];
  const mit = (t) => ({ ...d, termine: d.termine.map((x) => (x.id === "t1" ? { ...x, ...t } : x)) });
  assert.equal(vs.zustand(d, v, HEUTE), "offen");
  assert.equal(vs.zustand(d, v, "2026-12-13"), "frist_vorbei");
  assert.equal(vs.zustand(d, v, "2026-12-21"), "vorbei");
  assert.equal(vs.zustand(mit({ status: "fest" }), v, HEUTE), "fest");
  assert.equal(vs.zustand(mit({ status: "abgesagt" }), v, HEUTE), "abgesagt");
  assert.equal(vs.zustand({ ...d, termine: d.termine.filter((x) => x.id !== "t1") }, v, HEUTE), "termin_weg");
  for (const z of ["offen", "frist_vorbei"]) assert.ok(vs.laeuft(z));
  for (const z of ["beendet", "fest", "abgesagt", "termin_weg", "vorbei"]) assert.ok(!vs.laeuft(z));
});

test("Gemeldet-Stand: Änderungen am Termin melden neu, „unterwegs“ geändert zählt nicht", () => {
  const d = mitVorschlag();
  assert.equal(vs.ungemeldet(d, HEUTE).length, 1, "neu = ungemeldet");
  const gesendet = vs.ungemeldet(d, HEUTE).map((v) => ({ id: v.id, stand: vs.stand(d, v, HEUTE) }));
  const ok = [{ vorschlag_id: "vs1", ergebnis: "ok" }];
  const g = vs.abgleichAnwenden(d, gesendet, ok, HEUTE);
  assert.equal(vs.ungemeldet(g, HEUTE).length, 0);
  // Uhrzeit am Termin geändert -> neu melden (auch ohne dass das Termin-Fenster davon weiß).
  const spaeter = { ...g, termine: g.termine.map((x) => (x.id === "t1" ? { ...x, von: "11:00" } : x)) };
  assert.equal(vs.ungemeldet(spaeter, HEUTE).length, 1);
  // Während des Sendens geändert: Server-OK gilt nicht für den neuen Stand.
  assert.equal(vs.ungemeldet(vs.abgleichAnwenden(spaeter, gesendet, ok, HEUTE), HEUTE).length, 1);
  // Fehler vom Server: bleibt ungemeldet.
  assert.equal(vs.ungemeldet(vs.abgleichAnwenden(d, gesendet, [{ vorschlag_id: "vs1", ergebnis: "fehler" }], HEUTE), HEUTE).length, 1);
  // Alles neu melden (neue Verbindung, Sicherung).
  assert.equal(vs.ungemeldet(vs.alleUngemeldet(g), HEUTE).length, 1);
});

test("Fassung: nur Datum, Uhrzeit und Ort – nicht Titel oder Hinweis", () => {
  const t = termin("t1");
  assert.equal(vs.fassung(t), "2026-12-20|10:00|14:00|r1");
  assert.equal(vs.fassung({ ...t, titel: "anders", hinweis: "anders" }), vs.fassung(t));
  assert.notEqual(vs.fassung({ ...t, raum_id: "r2" }), vs.fassung(t));
  assert.notEqual(vs.fassung({ ...t, bis: "15:00" }), vs.fassung(t));
  // Vertrag mit dem Server (dispo_vorschlag.rs, vertrag_mit_dispo): leere Werte = leer.
  assert.equal(vs.fassung({ datum: "2026-12-21", von: null, bis: undefined, raum_id: null }), "2026-12-21|||");
});

test("Beendet -> wird entfernt gemeldet; Entfernen aus der Liste erst nach dem Server", () => {
  const b = vs.vorschlagBeenden(mitVorschlag(), "vs1", HEUTE);
  const v = b.vorschlaege[0];
  assert.equal(vs.stand(b, v, HEUTE), vs.WEG);
  assert.throws(() => vs.vorschlagEntfernen(mitVorschlag(), "vs1", true, HEUTE), /läuft/);
  assert.throws(() => vs.vorschlagEntfernen(b, "vs1", true, HEUTE), /Server/);
  assert.equal(vs.vorschlagEntfernen(b, "vs1", false, HEUTE).vorschlaege.length, 0, "ohne Team gleich");
  const g = vs.abgleichAnwenden(b, [{ id: "vs1", stand: vs.WEG }], [{ vorschlag_id: "vs1", ergebnis: "ok" }], HEUTE);
  assert.equal(vs.vorschlagEntfernen(g, "vs1", true, HEUTE).vorschlaege.length, 0);
});

test("Strg+Z: Vorschläge gehen nicht mit zurück", () => {
  const vorher = beispiel();
  const jetzt = mitVorschlag();
  assert.deepEqual(vs.mitAktuellenVorschlaegen(vorher, jetzt).vorschlaege, jetzt.vorschlaege);
});

test("Die Gefragten stehen fest; neu Beteiligte werden nur angezeigt", () => {
  const d = vs.vorschlagAnlegen(beispiel(), "t1", angaben({ person_ids: ["lea"] }), HEUTE, "vs1");
  assert.deepEqual(vs.nichtGefragt(d, d.vorschlaege[0]), ["max"]);
});

// ---- Wächter: was an den Server geht ----------------------------------------

test("WÄCHTER: Meldung enthält genau die freigegebenen Felder – nie Notiz, Beteiligte, Kontakte", () => {
  const d = mitVorschlag();
  const m = st.vorschlagMeldung(d, vs.ungemeldet(d, HEUTE), HEUTE);
  assert.equal(m.melden.length, 1);
  assert.deepEqual(m.entfernen, []);
  assert.deepEqual(Object.keys(m.melden[0]), st.VORSCHLAG_MELDUNG);
  assert.deepEqual(m.melden[0], {
    vorschlag_id: "vs1",
    termin_id: "t1",
    art: "probe",
    titel: "Probe Szene 3",
    datum: "2026-12-20",
    von: "10:00",
    bis: "14:00",
    raum_id: "r1",
    produktion_id: "p1",
    hinweis: "Bitte Textbuch mitbringen",
    frist: "2026-12-12",
    personen: ["lea", "max"],
    ansprech_id: "mia",
  });
  const text = JSON.stringify(m);
  for (const g of ["INTERN-GEHEIM", "notiz", "beteiligte", "geheim@example.org", "Voller Name", "serie", "gemeldet_stand", "angelegt_am"]) assert.ok(!text.includes(g), g + " in der Meldung");
});

test("WÄCHTER: Positivliste – genau diese Felder, keins mehr (bewusste Änderung = Nutzer fragen)", () => {
  assert.deepEqual(st.VORSCHLAG_MELDUNG, ["vorschlag_id", "termin_id", "art", "titel", "datum", "von", "bis", "raum_id", "produktion_id", "hinweis", "frist", "personen", "ansprech_id"]);
});

test("WÄCHTER: Neue Felder am Termin oder Vorschlag gehen NICHT von selbst mit", () => {
  const d = mitVorschlag();
  d.termine = d.termine.map((t) => (t.id === "t1" ? { ...t, neu_x: "NEU-GEHEIM", barrierefrei: { angebote: ["NEU-GEHEIM"] } } : t));
  d.vorschlaege = d.vorschlaege.map((v) => ({ ...v, neu_y: "NEU-GEHEIM" }));
  const text = JSON.stringify(st.vorschlagMeldung(d, d.vorschlaege, HEUTE));
  assert.ok(!text.includes("NEU-GEHEIM"));
});

test("WÄCHTER: Kaputte Werte werden leer, nie Objekte", () => {
  const d = mitVorschlag();
  d.termine = d.termine.map((t) => (t.id === "t1" ? { ...t, titel: { boese: "OBJEKT-GEHEIM" }, hinweis: ["OBJEKT-GEHEIM"], raum_id: null } : t));
  d.vorschlaege = d.vorschlaege.map((v) => ({ ...v, person_ids: ["lea", { x: "OBJEKT-GEHEIM" }] }));
  const m = st.vorschlagMeldung(d, d.vorschlaege, HEUTE).melden[0];
  assert.equal(m.titel, "");
  assert.equal(m.hinweis, "");
  assert.equal(m.raum_id, "");
  assert.deepEqual(m.personen, ["lea"]);
  assert.ok(!JSON.stringify(m).includes("OBJEKT-GEHEIM"));
});

test("WÄCHTER: Nicht laufende Vorschläge gehen nur als Kennung zum Entfernen raus", () => {
  const d = mitVorschlag();
  const fest = { ...d, termine: d.termine.map((t) => (t.id === "t1" ? { ...t, status: "fest" } : t)) };
  assert.deepEqual(st.vorschlagMeldung(fest, fest.vorschlaege, HEUTE), { melden: [], entfernen: ["vs1"] });
  const weg = { ...d, termine: [] };
  assert.deepEqual(st.vorschlagMeldung(weg, weg.vorschlaege, HEUTE), { melden: [], entfernen: ["vs1"] });
});

test("WÄCHTER: Die Vorschlags-Liste steht in keinem Plan-Paket; der Entwurf bleibt Stufe 2", () => {
  const d = mitVorschlag();
  const p3 = st.stufe3Paket(d);
  const p2 = st.stufe2Paket(d);
  for (const p of [p3, p2]) {
    assert.ok(!("vorschlaege" in p));
    assert.ok(!JSON.stringify(p).includes("vs1"), "Vorschlags-Kennung im Paket");
    assert.ok(!JSON.stringify(p).includes("2026-12-12"), "Frist im Paket");
  }
  assert.ok(!p3.termine.some((t) => t.id === "t1"), "Entwurf mit Vorschlag darf nicht ins Stufe-3-Paket");
  assert.ok(p2.termine.some((t) => t.id === "t1"), "Entwurf bleibt im Stufe-2-Paket");
});

test("Die App benutzt Strg+Z-Schutz und Neu-Melden (App, Team-Verbindung, Sicherung)", () => {
  const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.ok(lies("../src/App.svelte").includes("mitAktuellenVorschlaegen(mitAktuellenAnfragen("), "Strg+Z");
  const tv = lies("../src/lib/TeamVerbindung.svelte");
  assert.ok(tv.includes("vs.alleUngemeldet(anf.alleUngemeldet(wl.alleUngemeldet(d)))"), "neue Verbindung");
  assert.ok(tv.includes("aendern((d) => vs.alleUngemeldet(anf.alleUngemeldet(d))"), "Plan zurückgezogen");
  assert.ok(lies("../src/lib/tresor.js").includes("vorschlaegeUngemeldet(anfragenUngemeldet("), "Sicherung");
});

console.log(`  ${n} Tests bestanden`);
