// Tests für „Termin vorschlagen und Zusagen einholen“ (src/lib/vorschlaege.js)
// und den Wächter für vorschlagMeldung (stufen.js). Start: npm test
// Läuft auch vor jedem Bau (npm run waechter).
import assert from "node:assert/strict";
import * as vs from "../src/lib/vorschlaege.js";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { readFileSync } from "node:fs";
import * as tm from "../src/lib/team.js";
import * as ta from "../src/lib/teamabgleich.js";
import * as kf from "../src/lib/konflikte.js";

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

test("WÄCHTER: Die Vorschlags-Liste steht nur im Stufe-2-Paket, ohne Antworten und Merker; der Entwurf bleibt Stufe 2", () => {
  const d = mitVorschlag();
  Object.assign(d.vorschlaege[0], { gemeldet_stand: "MERKER-GEHEIM", abgelehnt_stand: "MERKER-GEHEIM", abgeholt_am: "MERKER-GEHEIM", antworten_anderswo: true, antworten: { lea: { wert: "ANTWORT-GEHEIM", fassung: "x" } } });
  const p3 = st.stufe3Paket(d);
  const p2 = st.stufe2Paket(d);
  assert.ok(!("vorschlaege" in p3));
  assert.ok(!JSON.stringify(p3).includes("vs1"), "Vorschlags-Kennung im Stufe-3-Paket");
  assert.ok(!JSON.stringify(p3).includes("2026-12-12"), "Frist im Stufe-3-Paket");
  assert.deepEqual(Object.keys(p2.vorschlaege[0]).sort(), ["angelegt_am", "ansprech_id", "beendet_am", "frist", "id", "person_ids", "termin_id"]);
  for (const p of [p3, p2]) assert.ok(!/MERKER-GEHEIM|ANTWORT-GEHEIM|antworten/.test(JSON.stringify(p)));
  assert.ok(!p3.termine.some((t) => t.id === "t1"), "Entwurf mit Vorschlag darf nicht ins Stufe-3-Paket");
  assert.ok(p2.termine.some((t) => t.id === "t1"), "Entwurf bleibt im Stufe-2-Paket");
});

test("Die App benutzt Strg+Z-Schutz und Neu-Melden (App, Team-Verbindung, Sicherung)", () => {
  const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.ok(lies("../src/App.svelte").includes("mitAktuellenVorschlaegen(mitAktuellenAnfragen("), "Strg+Z");
  const tv = lies("../src/lib/TeamVerbindung.svelte");
  assert.ok(tv.includes("vs.alleUngemeldet(anf.alleUngemeldet(wl.alleUngemeldet(d)))"), "neue Verbindung");
  assert.ok(tv.includes("aendern((d) => buchungenLeeren(vs.alleUngemeldet(anf.alleUngemeldet(d)))"), "Plan zurückgezogen");
  assert.ok(lies("../src/lib/tresor.js").includes("vorschlaegeUngemeldet(anfragenUngemeldet("), "Sicherung");
});

// ---- V4: Melden und Antworten abholen ------------------------------------------

const F1 = "2026-12-20|10:00|14:00|r1";
const zusage = (person_id, wert, fassung = F1, extra = {}) => ({ vorschlag_id: "vs1", person_id, wert, fassung, geaendert_am: "2026-12-06 10:00:00", ...extra });
const gemeldet = () => {
  const d = mitVorschlag();
  return { ...d, vorschlaege: d.vorschlaege.map((v) => ({ ...v, gemeldet_stand: vs.stand(d, v, HEUTE) })) };
};

test("Vom Server abgelehnt: genau dieser Stand geht nicht noch einmal raus", () => {
  const d = mitVorschlag();
  const gesendet = [{ id: "vs1", stand: vs.stand(d, d.vorschlaege[0], HEUTE) }];
  const ab = vs.abgleichAnwenden(d, gesendet, [{ vorschlag_id: "vs1", ergebnis: "fehler" }], HEUTE);
  assert.ok(vs.abgelehnt(ab, ab.vorschlaege[0], HEUTE));
  assert.equal(vs.ungemeldet(ab, HEUTE).length, 1, "zählt als nicht gemeldet");
  assert.equal(vs.zuMelden(ab, HEUTE).length, 0, "aber geht nicht noch einmal raus");
  const geaendert = vs.vorschlagAendern(ab, "vs1", angaben({ frist: "2026-12-13" }), HEUTE);
  assert.equal(vs.zuMelden(geaendert, HEUTE).length, 1, "nach einer Änderung wieder");
  const ok = vs.abgleichAnwenden(geaendert, [{ id: "vs1", stand: vs.stand(geaendert, geaendert.vorschlaege[0], HEUTE) }], [{ vorschlag_id: "vs1", ergebnis: "ok" }], HEUTE);
  assert.equal(ok.vorschlaege[0].abgelehnt_stand, "");
  assert.equal(vs.alleUngemeldet(ab).vorschlaege[0].abgelehnt_stand, "", "neue Verbindung: alles neu versuchen");
});

test("Antworten einarbeiten: nur gefragte Personen, nur erlaubte Werte, gekürzt", () => {
  const d = gemeldet();
  const antwort = {
    vorschlaege: ["vs1", 7],
    zusagen: [
      zusage("lea", "komme"),
      zusage("max", "kann_nicht", F1, { geaendert_am: "x".repeat(99), extra: "<b>" }),
      zusage("mia", "komme"), // nicht gefragt
      zusage("lea", "vielleicht", F1, { vorschlag_id: "vs1" }), // überschreibt nicht mit Unsinn? -> fällt weg
      zusage("max", "komme", 3),
      { vorschlag_id: "fremd", person_id: "lea", wert: "komme", fassung: F1 },
      null,
    ],
  };
  const g = vs.zusagenAnwenden(d, antwort, "2026-12-06T10:00:00.000Z", HEUTE);
  const v = g.vorschlaege[0];
  assert.deepEqual(Object.keys(v.antworten).sort(), ["lea", "max"]);
  assert.deepEqual(v.antworten.lea, { wert: "komme", fassung: F1, geaendert_am: "2026-12-06 10:00:00" });
  assert.equal(v.antworten.max.wert, "kann_nicht");
  assert.equal(v.antworten.max.geaendert_am.length, 30);
  assert.ok(!("extra" in v.antworten.max));
  assert.equal(v.abgeholt_am, "2026-12-06T10:00:00.000Z");
  // Zurückgenommen (Server hat keine Antwort mehr): verschwindet auch hier.
  assert.deepEqual(vs.zusagenAnwenden(g, { vorschlaege: ["vs1"], zusagen: [] }, "später", HEUTE).vorschlaege[0].antworten, {});
});

test("Antworten einarbeiten: alter Server ohne Feld = nichts anfassen; unbekannt = behalten und neu melden", () => {
  const d = vs.zusagenAnwenden(gemeldet(), { vorschlaege: ["vs1"], zusagen: [zusage("lea", "komme")] }, "t1", HEUTE);
  assert.equal(vs.zusagenAnwenden(d, { anfragen: [], meldungen: [] }, "t2", HEUTE), d, "Server von vor V2");
  const weg = vs.zusagenAnwenden(d, { vorschlaege: [], zusagen: [] }, "t2", HEUTE);
  assert.equal(weg.vorschlaege[0].antworten.lea.wert, "komme", "Antworten bleiben");
  assert.equal(weg.vorschlaege[0].gemeldet_stand, "", "laufender Vorschlag wird neu gemeldet");
  const beendet = vs.vorschlagBeenden(d, "vs1", HEUTE);
  const b = { ...beendet, vorschlaege: beendet.vorschlaege.map((v) => ({ ...v, gemeldet_stand: vs.WEG })) };
  assert.equal(vs.zusagenAnwenden(b, { vorschlaege: [], zusagen: [] }, "t2", HEUTE).vorschlaege[0].gemeldet_stand, vs.WEG, "beendet bleibt gelöscht");
});

test("Rücklauf: kommt, kann nicht, fehlt – und Antworten zur alten Zeit", () => {
  const d = vs.zusagenAnwenden(gemeldet(), { vorschlaege: ["vs1"], zusagen: [zusage("lea", "komme"), zusage("max", "kann_nicht")] }, "t", HEUTE);
  assert.deepEqual(vs.rueckmeldung(d, d.vorschlaege[0]), { komme: ["lea"], kann_nicht: ["max"], fehlt: [], alt: [] });
  const verschoben = { ...d, termine: d.termine.map((t) => (t.id === "t1" ? { ...t, von: "11:00" } : t)) };
  assert.deepEqual(vs.rueckmeldung(verschoben, verschoben.vorschlaege[0]), { komme: [], kann_nicht: [], fehlt: [], alt: [{ id: "lea", wert: "komme" }, { id: "max", wert: "kann_nicht" }] });
  const dazu = vs.vorschlagAendern(d, "vs1", angaben({ person_ids: ["lea", "max", "mia"] }), HEUTE);
  assert.deepEqual(vs.rueckmeldung(dazu, dazu.vorschlaege[0]).fehlt, ["mia"]);
  const ohneTermin = { ...d, termine: [] };
  assert.deepEqual(vs.rueckmeldung(ohneTermin, ohneTermin.vorschlaege[0]).komme, ["lea"], "Termin gelöscht: Antworten zählen, wie sie sind");
});

test("Warnung „Hat abgesagt“: nur zur jetzigen Zeit, nur wer noch dabei ist, „bewusst so“ möglich", () => {
  const d = vs.zusagenAnwenden(gemeldet(), { vorschlaege: ["vs1"], zusagen: [zusage("lea", "komme"), zusage("max", "kann_nicht")] }, "t", HEUTE);
  const absagen = (x) => kf.konflikte(x).filter((k) => k.art === "absage");
  const w = absagen(d);
  assert.equal(w.length, 1);
  assert.deepEqual([w[0].personen, w[0].termine], [["max"], ["t1"]]);
  assert.match(w[0].text, /Max hat auf den Vorschlag „.*“ am .* mit „Ich kann nicht“ geantwortet/);
  assert.equal(kf.ARTEN.absage, "Hat abgesagt");
  const ohneMax = { ...d, termine: d.termine.map((t) => (t.id === "t1" ? { ...t, beteiligte: [{ typ: "person", person_id: "lea" }] } : t)) };
  assert.equal(absagen(ohneMax).length, 0, "nicht mehr dabei");
  const verschoben = { ...d, termine: d.termine.map((t) => (t.id === "t1" ? { ...t, von: "11:00" } : t)) };
  assert.equal(absagen(verschoben).length, 0, "zur alten Zeit zählt nicht");
  const fest = { ...d, termine: d.termine.map((t) => (t.id === "t1" ? { ...t, status: "fest" } : t)) };
  assert.equal(absagen(fest).length, 1, "auch nach dem Festmachen");
  const abgesagt = { ...d, termine: d.termine.map((t) => (t.id === "t1" ? { ...t, status: "abgesagt" } : t)) };
  assert.equal(absagen(abgesagt).length, 0);
  const zweimal = { ...d, vorschlaege: [...d.vorschlaege, { ...d.vorschlaege[0], id: "vs9", beendet_am: HEUTE }] };
  assert.equal(absagen(zweimal).length, 1, "nicht doppelt");
  const quittiert = kf.quittieren(d, w[0], "", HEUTE);
  assert.equal(kf.offene(absagen(quittiert)).length, 0, "bewusst so");
});

test("Abgesagte herausnehmen: Einzelne fallen weg, nur die betroffene Besetzung wird aufgelöst", () => {
  const d = beispiel();
  d.produktionen = [
    { id: "p1", titel: "Die Möwe", besetzung: [{ id: "z1", rolle: "Nina", person_id: "lea" }, { id: "z2", rolle: "Kostja", person_id: "max" }], gruppen: [] },
    { id: "p2", titel: "Andere", besetzung: [{ id: "z3", rolle: "A", person_id: "mia" }], gruppen: [] },
  ];
  const direkt = vs.ohnePersonen(d, [{ typ: "person", person_id: "lea" }, { typ: "person", person_id: "max" }], ["max"]);
  assert.deepEqual(direkt, { beteiligte: [{ typ: "person", person_id: "lea" }], aufgeloest: [] });
  const gruppe = vs.ohnePersonen(d, [{ typ: "besetzung", produktion_id: "p1" }, { typ: "besetzung", produktion_id: "p2" }, { typ: "person", person_id: "mia" }], ["max"]);
  assert.deepEqual(gruppe.aufgeloest, [{ typ: "besetzung", produktion_id: "p1" }]);
  assert.deepEqual(gruppe.beteiligte, [{ typ: "person", person_id: "lea" }, { typ: "besetzung", produktion_id: "p2" }, { typ: "person", person_id: "mia" }], "p2 bleibt, Mia bleibt einzeln");
  assert.deepEqual(vs.ohnePersonen(d, null, ["max"]), { beteiligte: [], aufgeloest: [] });
});

test("Erinnerungs-Satz: Termin und Frist, ohne Namen", () => {
  const d = mitVorschlag();
  const v = d.vorschlaege[0];
  const satz = vs.erinnerungText(d, v, HEUTE);
  assert.match(satz, /^Kurze Erinnerung: Bitte sag auf deiner Dispo-Seite bis 12.12.2026 zu oder ab – .* am So 20.12.2026, 10:00–14:00 Uhr. Danke!$/);
  assert.ok(!/Lea|Max|INTERN/.test(satz));
  assert.doesNotMatch(vs.erinnerungText(d, v, "2026-12-13"), /bis/, "Frist vorbei: ohne „bis“");
  assert.equal(vs.erinnerungText({ ...d, termine: [] }, v, HEUTE), "");
});

const team = { ausweis_pem: "AUSWEIS", adresse: "x:8443", plan_id: "plan-1", version: 1, geteilt_am: "2026-12-01", plan_urheber: true, stand_uebernommen_am: "2026-12-01", team_schluessel: { id: "0123456789abcdef0123456789abcdef", wert: "ab".repeat(32) } };
/** Alles liegt schon so beim Team (vs.imTeamStand). */
const geteilt = (d) => ({ ...d, teamstand: { basis: ta.sendeStand(d), version: 1 } });
let m = 0;
async function testAsync(titel, fn) {
  await fn();
  m++;
  console.log("  ✓ " + titel);
}

await testAsync("Melden: nur die Positivliste geht raus, abgelehnte Vorschläge halten die anderen nicht auf", async () => {
  let d = { ...mitVorschlag(), team };
  d = vs.vorschlagAnlegen({ ...d, termine: [...d.termine, termin("t5")] }, "t5", angaben(), HEUTE, "vs2");
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    if (befehl === "plan_abfragen") return 1; // noch der neueste Stand
    aufrufe.push({ befehl, args });
    return JSON.stringify({ ergebnisse: [{ vorschlag_id: "vs1", ergebnis: "fehler" }, { vorschlag_id: "vs2", ergebnis: "ok" }] });
  };
  let stand = d;
  const speichern = async (fn) => (stand = await fn(stand));
  assert.equal(await tm.vorschlaegeAbgleichen(d, aufruf, speichern, HEUTE), d, "liegt noch nicht beim Team: wartet");
  assert.equal(aufrufe.length, 0);
  d = stand = geteilt(d);
  await tm.vorschlaegeAbgleichen(d, aufruf, speichern, HEUTE);
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0].befehl, "vorschlaege_abgleichen");
  const gesendet = JSON.parse(aufrufe[0].args.meldenJson);
  assert.deepEqual(Object.keys(gesendet[0]), st.VORSCHLAG_MELDUNG);
  assert.ok(!aufrufe[0].args.meldenJson.includes("INTERN-GEHEIM"));
  assert.ok(vs.abgelehnt(stand, stand.vorschlaege[0], HEUTE));
  assert.equal(stand.vorschlaege[1].gemeldet_stand, vs.stand(stand, stand.vorschlaege[1], HEUTE));
  assert.equal(await tm.vorschlaegeAbgleichen(stand, aufruf, speichern, HEUTE), stand, "nichts mehr zu tun");
  assert.equal(aufrufe.length, 1);
});

await testAsync("Entfernen wartet, wenn die Zu- und Absagen vorher nicht abgeholt werden können", async () => {
  let d = { ...gemeldet(), team };
  d = geteilt(vs.vorschlagBeenden(d, "vs1", HEUTE));
  const befehle = [];
  const aufruf = async (befehl) => {
    befehle.push(befehl);
    throw new Error("Server nicht erreichbar");
  };
  await assert.rejects(tm.vorschlaegeAbgleichen(d, aufruf, async (fn) => fn(d), HEUTE), (e) => e.message === tm.VORSCHLAG_WARTET);
  assert.deepEqual(befehle, ["meldungen_holen"], "kein Entfernen ohne vorheriges Abholen");
});

await testAsync("Vorschläge gehen NUR über team.js raus; der Befehl ist in Rust angemeldet", async () => {
  const { readdirSync } = await import("node:fs");
  const dateien = (ordner) =>
    readdirSync(new URL(ordner, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dateien(`${ordner}${e.name}/`) : /.(js|svelte)$/.test(e.name) ? [`${ordner}${e.name}`] : [],
    );
  const treffer = dateien("../src/").filter((p) => readFileSync(new URL(p, import.meta.url), "utf8").includes("vorschlaege_abgleichen"));
  assert.deepEqual(treffer, ["../src/lib/team.js"]);
  assert.ok(readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8").includes("team::vorschlaege_abgleichen,"));
  assert.ok(readFileSync(new URL("../src/lib/team.js", import.meta.url), "utf8").includes("vorschlagMeldung(daten, offen, heute)"));
  // Melden nur mit dem neuesten Team-Stand (D3b-5e).
  assert.match(readFileSync(new URL("../src/lib/team.js", import.meta.url), "utf8"), /export async function vorschlaegeAbgleichen[\s\S]*?standNeuester\(stand, aufruf\)\)\) throw new Error\(ERST_HOLEN\);[\s\S]*?vorschlaegeMelden\(/);
});

await testAsync("Gleiche Felder wie der Rust-Teil in Dispo und der Server (Vertrag)", async () => {
  const felder = (datei, name) => {
    const text = readFileSync(new URL(datei, import.meta.url), "utf8");
    const block = text.match(new RegExp(`struct ${name} \\{([\\s\\S]*?)\\r?\\n\\}`))[1];
    return [...block.matchAll(/^\s*(?:pub )?([a-z_]+):/gm)].map((x) => x[1]);
  };
  assert.deepEqual(felder("../src-tauri/src/team.rs", "VorschlagMelden"), st.VORSCHLAG_MELDUNG);
  assert.deepEqual(felder("../../server/api/src/dispo_vorschlag.rs", "VorschlagMelden"), st.VORSCHLAG_MELDUNG);
  assert.deepEqual(felder("../../server/api/src/dispo_vorschlag.rs", "ZusageAus"), ["vorschlag_id", "person_id", "wert", "fassung", "geaendert_am"]);
  const rs = readFileSync(new URL("../../server/api/src/dispo_vorschlag.rs", import.meta.url), "utf8");
  assert.ok(rs.includes('format!("{datum}|{von}|{bis}|{raum_id}")'), "Fassung wie vorschlaege.fassung");
  assert.equal(vs.fassung({ datum: "2026-12-20", von: "10:00", bis: "14:00", raum_id: "r1" }), F1);
});

test("Kurz-Zählung für die Terminliste (V6b)", () => {
  const d = mitVorschlag();
  const v = d.vorschlaege[0];
  assert.deepEqual(vs.kurzZaehlung(d, "t1", HEUTE), { gesendet: false, komme: 0, kann_nicht: 0, offen: 2 });
  v.gemeldet_stand = vs.stand(d, v, HEUTE);
  const f = vs.fassung(d.termine.find((x) => x.id === "t1"));
  v.antworten = { lea: { wert: "komme", fassung: f }, max: { wert: "kann_nicht", fassung: "alt" } };
  assert.deepEqual(vs.kurzZaehlung(d, "t1", HEUTE), { gesendet: true, komme: 1, kann_nicht: 0, offen: 1 }, "alte Zeit zählt als offen");
  assert.equal(vs.kurzZaehlung(d, "t2", HEUTE), null, "ohne Anfrage");
  const fest = { ...d, termine: d.termine.map((x) => (x.id === "t1" ? { ...x, status: "fest" } : x)) };
  assert.equal(vs.kurzZaehlung(fest, "t1", HEUTE), null, "fest: keine Symbole mehr");
});

console.log(`  ${n + m} Tests bestanden`);
