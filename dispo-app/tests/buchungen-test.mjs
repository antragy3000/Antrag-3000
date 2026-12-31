// Tests für Raumbuchungen vom Handy in Dispo (R4): buchungen.js, team.js,
// mitlaufen.js, konflikte.js, plan.js. Start: npm test
// Der Server ist eine Attrappe (teamserver.mjs) mit denselben Antworten wie
// server/api/src/dispo_buchung.rs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as bu from "../src/lib/buchungen.js";
import * as tm from "../src/lib/team.js";
import * as ta from "../src/lib/teamabgleich.js";
import * as st from "../src/lib/stufen.js";
import * as k from "../src/lib/konflikte.js";
import * as bst from "../src/lib/bausteine.js";
import { raster } from "../src/lib/plan.js";
import { mitlaufen } from "../src/lib/mitlaufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { teamServer, computer } from "./teamserver.mjs";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("Raumbuchungen vom Handy (R4)");

const HEUTE = "2027-01-02";
const TAG = "2027-01-12"; // Dienstag
const SCHLUESSEL = { id: "0123456789abcdef0123456789abcdef", wert: "ab".repeat(32) };
const ZERT = "-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";

const termin = (id, extra = {}) => ({ id, art: "probe", titel: "Probe " + id, datum: TAG, von: "10:00", bis: "14:00", produktion_id: null, raum_id: "pb", status: "fest", beteiligte: [], hinweis: "", notiz: "", serie: null, ...extra });
/** Wie der Server sie liefert (BuchungAus). */
const vomServer = (id, extra = {}) => ({ buchung_id: id, raum_id: "pb", datum: TAG, von: "12:00", bis: "15:00", person_id: "lea", anlass: "einzelprobe", zustand: "gebucht", angelegt_am: "2027-01-01 09:30:00", ...extra });
const gespeichert = (id, extra = {}) => bu.normalisieren([vomServer(id, extra)])[0];

function grund({ buchbar = true, termine = [], buchungen = [], team = {} } = {}) {
  const d = neueOrganisation("Freie Bühne", "2027-01-01T00:00:00.000Z", "0.3.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false }];
  const raum = (id, name, extra = {}) => ({ id, name, kapazitaet: null, rollstuhl: null, begleitung: null, merkmale: [], archiviert: false, ...extra });
  d.spielstaetten = [{ id: "haus", name: "Stadttheater", adresse: "", archiviert: false, raeume: [raum("pb", "Probebühne", buchbar === null ? {} : { buchbar }), raum("saal", "Saal")] }];
  d.termine = termine;
  d.buchungen = buchungen;
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "A", ausweis_pem: ZERT, ca_pem: "", ausweis_am: "2027-01-01", plan_id: "plan-1", version: null, geteilt_am: "2027-01-01", eigentuemer: true, plan_urheber: true, team_schluessel: SCHLUESSEL, stand_uebernommen_am: null, ...team };
  return normalisieren(d);
}

await test("Abholen ersetzt die Kopie; kennt der Server das Feld nicht, bleibt alles", () => {
  const d = grund({ buchungen: [gespeichert("alt")] });
  const neu = bu.anwenden(d, { buchungen: [vomServer("b1"), vomServer("b2", { zustand: "abgesagt" })] });
  assert.deepEqual(neu.buchungen.map((b) => [b.id, b.zustand]), [["b1", "gebucht"], ["b2", "abgesagt"]], "am Handy abgesagte fallen weg");
  assert.equal(bu.anwenden(d, {}), d);
  assert.equal(bu.anwenden(d, null), d);
  assert.equal(bu.anwenden(neu, { buchungen: [vomServer("b1"), vomServer("b2", { zustand: "abgesagt" })] }), neu, "nichts Neues: dasselbe Objekt, also kein Speichern");
});

await test("Kaputtes fällt weg, ein unbekannter Anlass nicht (sonst sähe der Raum frei aus)", () => {
  const kaputt = [null, 7, vomServer(""), vomServer("x", { raum_id: 3 }), vomServer("x", { datum: "12.01.2027" }), vomServer("x", { von: "9 Uhr" }), vomServer("x", { von: "15:00", bis: "12:00" }), vomServer("x", { zustand: "vielleicht" }), vomServer("y".repeat(65))];
  const d = bu.anwenden(grund(), { buchungen: [...kaputt, vomServer("gut", { anlass: "yoga", mehr: "Feld" })] });
  assert.deepEqual(d.buchungen.map((b) => b.id), ["gut"]);
  assert.equal(bu.anlassText(d.buchungen[0]), "Sonstiges");
  assert.ok(!("mehr" in d.buchungen[0]));
  // Öffnen des Tresors: nie ein Fehler, ältere Daten ohne die Liste gehen auf.
  const { buchungen: _, ...ohne } = grund();
  assert.deepEqual(normalisieren(ohne).buchungen, []);
  assert.deepEqual(normalisieren({ ...ohne, buchungen: [null, "x", gespeichert("b1")] }).buchungen, [gespeichert("b1")]);
});

await test("Abgesagt ist endgültig: eine ältere Antwort kehrt es nicht um", () => {
  const d = bu.absageAnwenden(grund({ buchungen: [gespeichert("b1"), gespeichert("b2")] }), "b1", "ok");
  assert.deepEqual(bu.anwenden(d, { buchungen: [vomServer("b1"), vomServer("b2")] }).buchungen.map((b) => b.zustand), ["abgesagt", "gebucht"]);
  assert.deepEqual(bu.absageAnwenden(d, "b2", "fehlt").buchungen.map((b) => b.id), ["b1"]);
});

await test("Listen: kommende nach Zeit, abgesagte getrennt, ohne geteilten Plan keine", () => {
  const buchungen = [gespeichert("c", { datum: "2027-01-14" }), gespeichert("b", { von: "14:00" }), gespeichert("a"), gespeichert("vorbei", { datum: "2027-01-01" }), gespeichert("weg", { zustand: "abgesagt" })];
  const d = grund({ buchungen });
  assert.deepEqual(bu.kommende(d, HEUTE).map((b) => b.id), ["a", "b", "c"]);
  assert.deepEqual(bu.abgesagte(d, HEUTE).map((b) => b.id), ["weg"]);
  const ohne = { ...d, team: { ...d.team, geteilt_am: null } };
  assert.deepEqual(bu.gebuchte(ohne), []);
  assert.deepEqual(k.konflikte({ ...ohne, termine: [termin("t")] }), []);
  assert.equal(bst.eintraege(d, "mitwirkende"), 5, "der Bereich gilt als benutzt");
  assert.match(bu.kurzText(d, buchungen[2]), /12\.01\.2027, 12:00–15:00 · .*Probebühne/);
  assert.match(bu.personName({ ...d, personen: [] }, buchungen[0]), /nicht mehr im Plan/);
});

await test("Wird nur abgeholt, wenn ein Raum buchbar ist oder einmal war", () => {
  assert.equal(tm.buchungenHolenNoetig(grund()), true);
  assert.equal(tm.buchungenHolenNoetig(grund({ buchbar: false })), true, "Häkchen wieder aus: Bestehende gelten weiter");
  assert.equal(tm.buchungenHolenNoetig(grund({ buchbar: null })), false, "nie angefasst");
  assert.equal(tm.buchungenHolenNoetig(grund({ team: { geteilt_am: null } })), false);
  assert.equal(tm.buchungenHolenNoetig(grund({ team: { plan_urheber: false, eigentuemer: false } })), false, "neu im Team, noch ohne Plan");
  assert.equal(tm.buchungenHolenNoetig(grund({ team: { plan_urheber: false, eigentuemer: false, stand_uebernommen_am: "2027-01-01" } })), true, "jeder Planungsrechner");
});

await test("Warnung: Termin auf einer gebuchten Zeit im selben Raum – auch Entwurf", () => {
  const mit = (t, b = {}) => k.konflikte(grund({ termine: [t], buchungen: [gespeichert("b1", b)] })).filter((w) => w.art === "buchung");
  const [w] = mit(termin("t1"));
  assert.equal(w.buchung_id, "b1");
  assert.equal(w.wert, 120, "12–14 Uhr");
  assert.deepEqual(w.termine, ["t1"]);
  assert.match(w.text, /Probebühne.*12:00–15:00.*von Lea am Handy gebucht \(Einzelprobe\).*„Probe t1“/);
  assert.equal(mit(termin("t1", { status: "entwurf" })).length, 1);
  assert.equal(mit(termin("t1", { datum: "2027-01-11", von: "20:00", bis: "12:30" })).length, 1, "vom Vortag herein");
  for (const [was, t, b] of [
    ["endet, wenn sie beginnt", termin("t1", { bis: "12:00" })],
    ["beginnt, wenn sie endet", termin("t1", { von: "15:00", bis: "16:00" })],
    ["anderer Raum", termin("t1", { raum_id: "saal" })],
    ["anderer Tag", termin("t1", { datum: "2027-01-13" })],
    ["Termin abgesagt", termin("t1", { status: "abgesagt" })],
    ["Buchung abgesagt", termin("t1"), { zustand: "abgesagt" }],
  ])
    assert.deepEqual(mit(t, b), [], was);
  // Vor dem Speichern im Termin-Fenster und mit „Bewusst so“.
  const d = grund({ buchungen: [gespeichert("b1")] });
  assert.deepEqual(k.fuerEntwurf(d, termin("neu")).map((x) => x.art), ["buchung"]);
  const bewusst = k.quittieren({ ...d, termine: [termin("t1")] }, w, "mit Lea geklärt", HEUTE);
  assert.equal(k.offene(k.konflikte(bewusst)).length, 0);
});

await test("Wochenplan: in der Zeile des Raums, ausblendbar, sonst nirgends", () => {
  const d = grund({ buchungen: [gespeichert("b1"), gespeichert("weg", { zustand: "abgesagt" }), gespeichert("spaeter", { datum: "2027-01-19" })] });
  const zeile = (r, id) => r.zeilen.find((z) => z.schluessel === id);
  const r = raster(d, "2027-01-11", "raeume");
  assert.deepEqual(zeile(r, "pb").buchungen.map((l) => l.map((b) => b.id)), [[], ["b1"], [], [], [], [], []]);
  assert.ok(zeile(r, "saal").buchungen.every((l) => !l.length));
  assert.deepEqual(zeile(r, "pb").zellen.flat(), [], "eine Buchung ist kein Termin");
  assert.ok(zeile(raster(d, "2027-01-11", "raeume", { buchungen: false }), "pb").buchungen.every((l) => !l.length));
  assert.ok(raster(d, "2027-01-11", "personen").zeilen.every((z) => !z.buchungen));
  // Archivierter Raum: nur zu sehen, solange dort etwas gebucht ist.
  d.spielstaetten[0].raeume[0].archiviert = true;
  assert.ok(zeile(raster(d, "2027-01-11", "raeume"), "pb"));
  assert.ok(!zeile(raster(d, "2027-01-25", "raeume"), "pb"));
});

await test("Wächter: Buchungen stehen in keinem Paket und lösen kein Senden aus", async () => {
  const d = grund({ buchungen: [gespeichert("buchung-geheim", { anlass: "vorsprechen" })] });
  const pakete = JSON.stringify([st.stufe3Paket(d), st.stufe2Paket(d)]);
  assert.ok(!/buchung-geheim|vorsprechen|"buchungen"/.test(pakete));
  assert.equal(await tm.paketStand(d), await tm.paketStand({ ...d, buchungen: [] }));
  // Und der Team-Abgleich lässt sie in Ruhe.
  const e = ta.einarbeiten(d, st.ausPaketen(...JSON.parse(pakete)), { version: 1, jetzt: "2027-01-02T10:00:00.000Z", heute: HEUTE });
  assert.deepEqual(e.daten.buchungen, d.buchungen);
});

await test("Strg+Z, Zurückziehen", () => {
  const vorher = grund({ buchungen: [gespeichert("b1")] });
  const jetzt = bu.absageAnwenden(vorher, "b1", "ok");
  assert.equal(bu.mitAktuellenBuchungen(vorher, jetzt).buchungen[0].zustand, "abgesagt", "Rückgängig holt keine abgesagte zurück");
  assert.deepEqual(tm.zurueckgezogenMerken(vorher).buchungen, [], "ein anderer Computer hat zurückgezogen");
  assert.deepEqual(bu.leeren(vorher).buchungen, []);
  // Beide Wege in TeamVerbindung (Zurückziehen, Trennen/Verbinden) leeren; Strg+Z in App.svelte behält den Stand.
  const quelle = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  assert.equal(quelle("lib/TeamVerbindung.svelte").split("buchungenLeeren(").length - 1, 2);
  assert.match(quelle("App.svelte"), /return mitAktuellenBuchungen\(.*aktuell\);/);
});

/** Ein Planungsrechner mit geteiltem Plan an der Server-Attrappe. */
async function rechner() {
  const server = teamServer();
  const c = computer(server, "A", grund({ team: { geteilt_am: null } }));
  assert.equal((await c.abgleichen({ teilen: true })).art, "gesendet");
  let gespeichert = 0;
  const speichern = c.speichern;
  c.speichern = (fn) => (gespeichert++, speichern(fn));
  c.gespeichert = () => gespeichert;
  return [server, c];
}

await test("Absagen: erst der Server, dann die Kopie", async () => {
  const [server, c] = await rechner();
  server.buchungen.set("b1", vomServer("b1"));
  server.buchungen.set("b2", vomServer("b2", { datum: "2027-01-13" }));
  await tm.meldungenAbholen(c.daten, c.aufruf, c.speichern);
  assert.equal(c.daten.buchungen.length, 2, "kommen mit den Antworten");
  const r = await tm.buchungAbsagen(c.daten, c.aufruf, "b1", c.speichern);
  assert.equal(r.ergebnis, "ok");
  assert.equal(server.buchungen.get("b1").zustand, "abgesagt");
  assert.equal(bu.finden(c.daten, "b1").zustand, "abgesagt");
  assert.deepEqual(server.log.at(-1).args.absagen, ["b1"]);
  // Die Person war schneller: Es gibt sie nicht mehr.
  server.buchungen.delete("b2");
  assert.equal((await tm.buchungAbsagen(c.daten, c.aufruf, "b2", c.speichern)).ergebnis, "fehlt");
  assert.equal(bu.finden(c.daten, "b2"), null);
});

await test("Absagen ohne Netz oder mit kaputter Antwort: Buchung bleibt, der Satz sagt es", async () => {
  const d = grund({ buchungen: [gespeichert("b1")] });
  const nie = () => assert.fail("darf nicht speichern");
  await assert.rejects(tm.buchungAbsagen(d, async () => { throw "Server nicht erreichbar"; }, "b1", nie), /Nicht abgesagt, die Buchung gilt weiter: Server nicht erreichbar/);
  for (const antwort of ["", "{}", '{"ergebnisse":[{"buchung_id":"b2","ergebnis":"ok"}]}', '{"ergebnisse":[{"buchung_id":"b1","ergebnis":"morgen"}]}'])
    await assert.rejects(tm.buchungAbsagen(d, async () => antwort, "b1", nie), /nicht lesbar/);
  await assert.rejects(tm.buchungAbsagen({ ...d, team: { ...d.team, geteilt_am: null } }, nie, "b1", nie), /nicht geteilt/);
});

await test("Der Takt holt von selbst ab – und speichert nur, wenn sich etwas geändert hat", async () => {
  const [server, c] = await rechner();
  const gemeldet = [];
  const wecker = { setTimeout: () => 1, clearTimeout: () => {} };
  const m = mitlaufen({ lesen: () => c.daten, speichern: (id, fn) => c.speichern(fn), aufruf: c.aufruf, heute: () => HEUTE, neues: (id, z) => gemeldet.push(z), uhr: wecker });
  const takt = async () => {
    const vorher = c.gespeichert();
    await m.abfragen("A");
    return c.gespeichert() - vorher;
  };
  assert.equal(await takt(), 0, "noch keine Buchung");
  server.buchungen.set("b1", vomServer("b1"));
  assert.equal(await takt(), 1);
  assert.equal(c.daten.buchungen[0].id, "b1");
  assert.equal(await takt(), 0, "nichts Neues: der Tresor wird nicht neu geschrieben");
  server.buchungen.clear(); // am Handy abgesagt
  assert.equal(await takt(), 1);
  assert.deepEqual(c.daten.buchungen, []);
  assert.deepEqual(gemeldet, [], "keine Windows-Meldung (noch nicht vereinbart)");
  // Ohne Netz: wirft nie.
  server.vorDem("A", "meldungen_holen", () => { throw new Error("offline"); });
  assert.equal(await takt(), 0);
});

await test("Anlässe heißen wie auf dem Handy und beim Server", async () => {
  const handy = await import("../../server/mitwirken/logik.js");
  assert.deepEqual(bu.ANLASS_TEXT, handy.ANLASS_TEXT);
  const rust = readFileSync(new URL("../../server/api/src/dispo_buchung.rs", import.meta.url), "utf8");
  assert.deepEqual(Object.keys(bu.ANLASS_TEXT), JSON.parse(rust.match(/pub const ANLAESSE: \[&str; \d+\] = (\[[^\]]*\])/)[1]));
});

console.log(`  ${n} Tests bestanden.`);
