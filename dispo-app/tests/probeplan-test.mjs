// Tests für den Probeplan (src/lib/probeplan.js) und die Szenen an der
// Produktion (bestand.js). Start: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as pp from "../src/lib/probeplan.js";
import * as t from "../src/lib/termine.js";
import * as b from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { stufe3Paket, stufe2Paket } from "../src/lib/stufen.js";
import * as ts from "../src/lib/teamstand.js";
import * as st from "../src/lib/stufen.js";
import { DATEIEN, ziel } from "../tools/stufe3-schema.mjs";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("probeplan.js");

const P = (id, rufname, extra = {}) => ({ id, rufname, name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false, ...extra });

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-12-11T10:00:00Z", "0.2.0");
  d.personen = [P("ana", "Ana"), P("ben", "Ben"), P("cem", "Cem"), P("dora", "Dora"), P("kim", "Kim", { abteilungen: ["Technik"] })];
  d.produktionen = [
    {
      id: "p",
      titel: "Salz im Wind",
      besetzung: [
        { id: "r1", art: "rolle", rolle: "Ina", person_id: "ana" },
        { id: "r2", art: "rolle", rolle: "Tom", person_id: "ben" },
        { id: "r3", art: "rolle", rolle: "Wirt", person_id: "cem" },
        { id: "r4", art: "rolle", rolle: "Bote", person_id: null },
        { id: "r5", art: "rolle", rolle: "Mara", person_id: "dora" },
      ],
      gruppen: [],
      szenen: [
        { id: "s3", name: "Szene 3 – Am Hafen", seiten: "12–18", dauer_min: 8, rollen: ["r1", "r2", "r3", "r4"] },
        { id: "s5", name: "Szene 5 – Kampf", seiten: "", dauer_min: null, rollen: ["r2", "r5"] },
      ],
    },
    { id: "q", titel: "Anderes Stück", besetzung: [], gruppen: [], szenen: [] },
  ];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", ...extra });
  d.termine = [
    // Probe 10–14 mit Ana, Ben, Cem (nicht Dora).
    T("pr1", "2027-01-18", { beteiligte: [{ typ: "person", person_id: "ana" }, { typ: "person", person_id: "ben" }, { typ: "person", person_id: "cem" }] }),
    T("pr2", "2027-01-19", { von: "11:00", bis: "15:00" }),
    T("ep", "2027-01-21", { art: "endprobe", von: "18:00", bis: "22:00" }),
    T("v1", "2027-01-22", { art: "vorstellung", von: "19:30", bis: "21:00" }),
    T("nacht", "2027-01-23", { von: "22:00", bis: "02:00" }),
    T("andere", "2027-01-20", { produktion_id: "q", beteiligte: [] }),
  ];
  return normalisieren(d);
}

let zaehler = 0;
const neueId = () => `x${++zaehler}`;
const termin = (d, id) => d.termine.find((x) => x.id === id);
const B = (id, von, bis, extra = {}) => ({ id, art: "block", von, bis, szenen: [], inhalt: "", beteiligte: [], hinweis: "", notiz: "", ...extra });

function ablauf(d) {
  const tr = termin(d, "pr1");
  return {
    ...pp.leerProbeplan("plan1", tr),
    bloecke: [
      B("b2", "10:30", "12:00", { szenen: ["s3"], inhalt: "Szene 3 stellen", hinweis: "mit Kostüm", notiz: "Licht fragen" }),
      B("b1", "10:00", "10:30", { inhalt: "Warm-up", beteiligte: [{ typ: "besetzung", produktion_id: "p" }] }),
      { ...B("b3", "12:00", "12:45"), art: "pause" },
      B("b4", "12:45", "14:00", { szenen: ["s5"], inhalt: "Kampf" }),
    ],
  };
}

// ---- Szenen an der Produktion ----------------------------------------------------

test("Szenen: geprüft, Rollen nur aus der Besetzung, leere Namen und doppelte Namen sind Fehler", () => {
  const d = beispiel();
  const p = d.produktionen[0];
  const ok = b.produktionPruefen(p, d.personen);
  assert.deepEqual(ok.fehler, {});
  assert.deepEqual(ok.wert.szenen[0], { id: "s3", name: "Szene 3 – Am Hafen", seiten: "12–18", dauer_min: 8, rollen: ["r1", "r2", "r3", "r4"] });
  const kaputt = b.produktionPruefen({ ...p, szenen: [{ id: "a", name: "", rollen: ["gibtsnicht"] }, { id: "b", name: "X", dauer_min: "lang" }, { id: "c", name: "x" }] }, d.personen);
  assert.match(kaputt.fehler["szene-0"], /Namen/);
  assert.match(kaputt.fehler["szene-1"], /Dauer/);
  assert.match(kaputt.fehler.szenen, /gleich/);
  assert.deepEqual(kaputt.wert.szenen[0].rollen, []);
});

test("Szenen: alte Daten ohne Szenen bekommen eine leere Liste", () => {
  const d = neueOrganisation("Alt", "2026-12-11T10:00:00Z", "0.1.0");
  d.produktionen = [{ id: "p", titel: "Alt", besetzung: [], gruppen: [] }];
  delete d.probeplaene;
  const n2 = normalisieren(d);
  assert.deepEqual(n2.produktionen[0].szenen, []);
  assert.deepEqual(n2.probeplaene, []);
});

test("Szenen: eine Szene aus einem Probeplan lässt sich nicht still entfernen", () => {
  let d = beispiel();
  d = pp.speichern(d, pp.probeplanPruefen(ablauf(d), d, termin(d, "pr1")).wert, "2026-12-11T10:00:00Z").daten;
  const ohne = { ...d.produktionen[0], szenen: [d.produktionen[0].szenen[1]] };
  assert.throws(() => b.eintragSetzen(d, "produktionen", ohne), /Szene „Szene 3 – Am Hafen“ wird noch gebraucht: Probeplan am 18\.01\.2027/);
  // Szene 5 ist auch gebraucht, Szene 3 bleibt: dann geht es nicht.
  const nurDrei = { ...d.produktionen[0], szenen: [d.produktionen[0].szenen[0]] };
  assert.throws(() => b.eintragSetzen(d, "produktionen", nurDrei), /Szene 5/);
});

// ---- Blöcke und Prüfen ------------------------------------------------------------

test("Prüfen: Blöcke nach Beginn sortiert, Pause ohne Szenen/Beteiligte, unbekannte Szenen weg", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  const f = ablauf(d);
  f.bloecke[0].szenen.push("fremd");
  f.bloecke[2].szenen = ["s3"];
  const { fehler, wert } = pp.probeplanPruefen(f, d, tr);
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.bloecke.map((x) => x.id), ["b1", "b2", "b3", "b4"]);
  assert.deepEqual(wert.bloecke[1].szenen, ["s3"]);
  assert.deepEqual(wert.bloecke[2].szenen, []);
  assert.equal(wert.bloecke[2].art, "pause");
});

test("Prüfen: kaputte Zeit, gleiche Zeit und leerer Block sind Fehler", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  const { fehler } = pp.probeplanPruefen({ id: "p", bloecke: [B("a", "10", "11:00", { inhalt: "x" }), B("c", "11:00", "11:00", { inhalt: "x" }), B("e", "11:00", "12:00")] }, d, tr);
  assert.match(fehler["block-a"], /Uhrzeit/);
  assert.match(fehler["block-c"], /gleich/);
  assert.match(fehler["block-e"], /Szene, einen Inhalt/);
  const viele = Array.from({ length: pp.MAX_BLOECKE + 1 }, (_, i) => B(`v${i}`, "10:00", "10:30", { inhalt: "x" }));
  assert.match(pp.probeplanPruefen({ id: "p", bloecke: viele }, d, tr).fehler.bloecke, /Höchstens/);
});

test("Neuer Block: schließt an den letzten an, höchstens bis Probenende", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  const leer = pp.leerProbeplan("p", tr);
  assert.deepEqual([pp.neuerBlock("n", tr, leer).von, pp.neuerBlock("n", tr, leer).bis], ["10:00", "11:00"]);
  const plan = { ...leer, bloecke: [B("a", "10:00", "13:30", { inhalt: "x" })] };
  const n2 = pp.neuerBlock("n", tr, plan);
  assert.deepEqual([n2.von, n2.bis], ["13:30", "14:00"]);
  assert.deepEqual([pp.neuerBlock("n", tr, plan, "pause").von, pp.neuerBlock("n", tr, plan, "pause").bis], ["13:30", "14:00"]);
});

test("Über Mitternacht: Block um 00:30 gehört zum Folgetag", () => {
  const d = beispiel();
  const tr = termin(d, "nacht");
  const s = pp.blockSpanne(tr, B("a", "00:30", "01:30"));
  const probe = t.zeitspanne(tr);
  assert.ok(s.beginn > probe.beginn && s.ende <= probe.ende);
  assert.equal(pp.hinweise(d, tr, { bloecke: [B("a", "00:30", "01:30", { inhalt: "x" })] }).filter((h) => h.art === "ausserhalb").length, 0);
});

// ---- Abruf je Person ----------------------------------------------------------------

test("Abruf: je Person erste bis letzte eigene Blockzeit; Szenen lösen über Rollen auf", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  const plan = pp.probeplanPruefen(ablauf(d), d, tr).wert;
  const a = pp.abruf(d, tr, plan);
  const kurz = Object.fromEntries(a.personen.map((x) => [x.person.rufname, `${x.von}–${x.bis}`]));
  assert.deepEqual(kurz, { Ana: "10:00–12:00", Ben: "10:00–14:00", Cem: "10:00–12:00", Dora: "10:00–14:00" });
  assert.deepEqual(pp.abrufVon(d, tr, plan, "ben").bloecke, ["b1", "b2", "b4"]);
  assert.equal(pp.abrufVon(d, tr, plan, "kim"), null);
});

test("Abruf: ohne Block ist alles leer; wer bei der Probe ist, aber in keinem Block, steht unter „ohne“", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  assert.deepEqual(pp.abruf(d, tr, { bloecke: [] }), { personen: [], ohne: [] });
  const plan = { bloecke: [B("x", "10:00", "11:00", { beteiligte: [{ typ: "person", person_id: "ana" }] })] };
  assert.deepEqual(pp.abruf(d, tr, plan).ohne.map((p) => p.rufname), ["Ben", "Cem"]);
});

test("Die ganze Probe da: voller Abruf, nicht „ohne“, wird dazugenommen, zählt nicht doppelt", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  // Kim (Technik) ist nicht bei der Probe; Ana steht zusätzlich in einem Block.
  const f = { id: "pl", ganz: [{ typ: "abteilung", abteilung: "Technik" }, { typ: "person", person_id: "ana" }], bloecke: [B("x", "11:00", "12:00", { beteiligte: [{ typ: "person", person_id: "ana" }, { typ: "person", person_id: "ben" }] })] };
  const { fehler, wert } = pp.probeplanPruefen(f, d, tr);
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.ganz, f.ganz);
  const a = pp.abruf(d, tr, wert);
  const kurz = Object.fromEntries(a.personen.map((x) => [x.person.rufname, `${x.von}–${x.bis}${x.ganz ? " ganz" : ""}`]));
  assert.deepEqual(kurz, { Ana: "10:00–14:00 ganz", Kim: "10:00–14:00 ganz", Ben: "11:00–12:00" });
  assert.deepEqual(a.ohne.map((p) => p.rufname), ["Cem"]);
  const h = pp.hinweise(d, tr, wert);
  assert.deepEqual(h.filter((x) => x.art === "dazu").map((x) => x.person_id), ["kim"]);
  assert.deepEqual(h.filter((x) => x.art === "doppelt"), []);
  const r = pp.speichern(d, wert, "2027-01-10T10:00:00Z");
  assert.deepEqual(r.dazu.map((p) => p.rufname), ["Kim"]);
  assert.ok(termin(r.daten, "pr1").beteiligte.some((e) => e.person_id === "kim"));
  // Nur „ganz“, keine Blöcke: Plan bleibt gespeichert, Abruf nicht leer.
  const nurGanz = pp.probeplanPruefen({ id: "pl2", ganz: [{ typ: "person", person_id: "cem" }], bloecke: [] }, d, tr).wert;
  assert.equal(pp.speichern(d, nurGanz, "x").daten.probeplaene.length, 1);
  assert.deepEqual(pp.abruf(d, tr, nurGanz).personen.map((x) => x.person.rufname), ["Cem"]);
  assert.equal(pp.planKurz(nurGanz), "nur „ganze Probe“");
  // Alte Pläne ohne Feld: kein Fehler, leer.
  assert.deepEqual(pp.probeplanPruefen({ id: "alt", bloecke: [] }, d, tr).wert.ganz, []);
  assert.deepEqual(pp.leerProbeplan("n", tr).ganz, []);
  // Übernehmen kopiert „ganz“ (tief).
  const ziel = termin(d, "pr2");
  const k = pp.uebernehmen(d, tr, wert, ziel, neueId);
  assert.deepEqual(k.ganz, wert.ganz);
  assert.notEqual(k.ganz, wert.ganz);
});

test("Übernehmen: Quellen – erst gleiche Produktion, dann zeitlich nah; ohne leere und ohne die Probe selbst", () => {
  const d = beispiel();
  const plan = (id, terminId, extra = {}) => ({ id, termin_id: terminId, probe_von: "10:00", ganz: [], bloecke: [B("b" + id, "10:00", "11:00", { inhalt: "x" })], freigegeben_am: null, geaendert_am: "", ...extra });
  d.probeplaene = [plan("1", "pr1"), plan("2", "ep"), plan("3", "andere"), plan("4", "pr2", { bloecke: [] }), plan("5", "weg")];
  const ziel = termin(d, "pr2");
  assert.deepEqual(pp.quellenFuer(d, ziel).map((q) => q.termin.id), ["pr1", "ep", "andere"]);
  assert.deepEqual(pp.quellenFuer(d, termin(d, "pr1")).map((q) => q.termin.id), ["ep", "andere"]);
  assert.equal(pp.quellenFuer(d, ziel, 1).length, 1);
});

test("Team löscht eine Probe: ihr Ablauf geht mit (kein verwaister Probeplan), andere bleiben", () => {
  const d = beispiel();
  const plan = (id, terminId) => ({ id, termin_id: terminId, probe_von: "10:00", ganz: [], bloecke: [B("b" + id, "10:00", "11:00", { inhalt: "y" })], freigegeben_am: null, geaendert_am: "" });
  d.probeplaene = [plan("1", "pr1"), plan("2", "pr2")];
  assert.deepEqual(ts.hierGebraucht(d, "termine", "pr1"), [], "Ablauf hält die Probe nicht fest");
  const paket = (x) => st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(x))), JSON.parse(JSON.stringify(st.stufe2Paket(x))));
  const basis = paket(d);
  const team = paket({ ...d, termine: d.termine.filter((x) => x.id !== "pr1") });
  const r = ts.zusammenfuehren(d, basis, team, { heute: "2027-01-10" });
  assert.equal(r.daten.termine.some((x) => x.id === "pr1"), false);
  assert.deepEqual(r.daten.probeplaene.map((p) => p.termin_id), ["pr2"]);
});

test("Übernehmen aus anderer Produktion: Besetzung/Gruppen von dort fallen weg, Personen und Abteilungen bleiben", () => {
  const d = beispiel();
  const quelle = termin(d, "andere");
  const plan = { id: "q", termin_id: "andere", probe_von: "10:00", ganz: [{ typ: "besetzung", produktion_id: "q" }, { typ: "person", person_id: "kim" }],
    bloecke: [B("x", "10:00", "11:00", { inhalt: "y", beteiligte: [{ typ: "gruppe", produktion_id: "q", gruppe_id: "g" }, { typ: "abteilung", abteilung: "Technik" }] })] };
  const k = pp.uebernehmen(d, quelle, plan, termin(d, "pr1"), neueId);
  assert.deepEqual(k.ganz, [{ typ: "person", person_id: "kim" }]);
  assert.deepEqual(k.bloecke[0].beteiligte, [{ typ: "abteilung", abteilung: "Technik" }]);
  // Gleiche Produktion: alles bleibt.
  const k2 = pp.uebernehmen(d, termin(d, "pr2"), { ...plan, termin_id: "pr2", ganz: [{ typ: "besetzung", produktion_id: "p" }] }, termin(d, "pr1"), neueId);
  assert.deepEqual(k2.ganz, [{ typ: "besetzung", produktion_id: "p" }]);
});

// ---- Hinweise ----------------------------------------------------------------------------

test("Hinweise: außerhalb, doppelt, dazu, offen, ohne", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  const plan = {
    bloecke: [
      B("a", "09:00", "10:30", { beteiligte: [{ typ: "person", person_id: "ana" }] }),
      B("c", "10:00", "11:00", { szenen: ["s3"] }),
    ],
  };
  const h = pp.hinweise(d, tr, plan);
  const arten = (x) => h.filter((y) => y.art === x).map((y) => y.text);
  assert.equal(arten("ausserhalb").length, 1);
  assert.match(arten("ausserhalb")[0], /09:00–10:30 liegt außerhalb der Probe \(10:00–14:00\)/);
  assert.deepEqual(arten("doppelt"), ["Ana steht gleichzeitig in zwei Blöcken (09:00–10:30 und 10:00–11:00)."]);
  assert.deepEqual(arten("offen"), ["Noch nicht besetzt: Bote („Szene 3 – Am Hafen“)."]);
  assert.deepEqual(arten("dazu"), []);
  const mitDora = { bloecke: [B("d", "12:00", "13:00", { szenen: ["s5"] })] };
  assert.deepEqual(
    pp.hinweise(d, tr, mitDora).filter((y) => y.art === "dazu").map((y) => y.text),
    ["Dora ist noch nicht bei der Probe – wird beim Speichern dazugenommen."],
  );
  assert.deepEqual(
    pp.hinweise(d, tr, mitDora).filter((y) => y.art === "ohne").map((y) => y.text),
    ["Ana ist bei der Probe, aber in keinem Block.", "Cem ist bei der Probe, aber in keinem Block."],
  );
});

test("Hinweise: Sperrtermin in der Blockzeit – ohne Grund", () => {
  const d = beispiel();
  d.personen = d.personen.map((p) => (p.id === "cem" ? { ...p, sperrtermine: [{ id: "s", von_datum: "2027-01-18", bis_datum: "2027-01-18", ganztags: false, von: "11:00", bis: "12:00", grund: "Arzt, geheim" }] } : p));
  const tr = termin(d, "pr1");
  const plan = pp.probeplanPruefen(ablauf(d), d, tr).wert;
  const h = pp.hinweise(d, tr, plan).filter((x) => x.art === "sperre");
  assert.deepEqual(h.map((x) => x.text), ["Cem kann nicht während 10:30–12:00 (Sperrtermin)."]);
  assert.ok(!JSON.stringify(pp.hinweise(d, tr, plan)).includes("Arzt"));
});

// ---- Speichern ---------------------------------------------------------------------------

test("Speichern: Personen aus Blöcken kommen zur Probe dazu; leerer Plan wird entfernt", () => {
  let d = beispiel();
  const tr = termin(d, "pr1");
  const plan = pp.probeplanPruefen(ablauf(d), d, tr).wert;
  const r = pp.speichern(d, plan, "2026-12-11T12:00:00Z");
  assert.deepEqual(r.dazu.map((p) => p.rufname), ["Dora"]);
  d = r.daten;
  assert.ok(termin(d, "pr1").beteiligte.some((e) => e.typ === "person" && e.person_id === "dora"));
  assert.equal(pp.probeplanFinden(d, "pr1").geaendert_am, "2026-12-11T12:00:00Z");
  assert.equal(pp.fehlendeBeteiligte(d, termin(d, "pr1"), pp.probeplanFinden(d, "pr1")).length, 0);
  // Zweites Speichern ersetzt, legt nicht doppelt an.
  d = pp.speichern(d, { ...pp.probeplanFinden(d, "pr1"), bloecke: plan.bloecke.slice(0, 1) }, "2026-12-11T13:00:00Z").daten;
  assert.equal(d.probeplaene.length, 1);
  assert.equal(pp.probeplanFinden(d, "pr1").bloecke.length, 1);
  d = pp.speichern(d, { ...pp.probeplanFinden(d, "pr1"), bloecke: [] }, "2026-12-11T14:00:00Z").daten;
  assert.equal(d.probeplaene.length, 0);
  assert.throws(() => pp.speichern(d, { ...plan, termin_id: "gibtsnicht" }, "x"), /gibt es nicht/);
});

test("Freigeben: erstes Datum bleibt; nur mit Block; leerer Plan bleibt, solange er freigegeben ist", () => {
  let d = beispiel();
  const plan = pp.probeplanPruefen(ablauf(d), d, termin(d, "pr1")).wert;
  assert.throws(() => pp.freigabeSetzen(d, "pr1", true, "x"), /noch keinen gespeicherten Ablauf/);
  const nurGanz = pp.speichern(d, { ...plan, bloecke: [], ganz: [{ typ: "person", person_id: "ana" }] }, "x").daten;
  assert.throws(() => pp.freigabeSetzen(nurGanz, "pr1", true, "x"), /mindestens einen Block/);
  d = pp.freigabeSetzen(pp.speichern(d, plan, "x").daten, "pr1", true, "2026-12-11");
  assert.equal(pp.probeplanFinden(pp.freigabeSetzen(d, "pr1", true, "2026-12-12"), "pr1").freigegeben_am, "2026-12-11");
  const leer = pp.speichern(d, { ...plan, bloecke: [] }, "y").daten;
  assert.equal(pp.probeplanFinden(leer, "pr1").freigegeben_am, "2026-12-11");
  assert.equal(pp.freigabeSetzen(leer, "pr1", false).probeplaene.length, 0, "leer und zurückgezogen: weg");
  assert.equal(pp.probeplanFinden(pp.freigabeSetzen(d, "pr1", false), "pr1").freigegeben_am, null);
});

test("Speichern ändert die Freigabe nie – ein älterer Entwurf nimmt sie nicht zurück und gibt nichts frei", () => {
  let d = beispiel();
  const plan = pp.probeplanPruefen(ablauf(d), d, termin(d, "pr1")).wert;
  d = pp.speichern(d, { ...plan, freigegeben_am: "2026-12-01" }, "x").daten;
  assert.equal(pp.probeplanFinden(d, "pr1").freigegeben_am, null, "Entwurf kann nicht freigeben");
  const frei = pp.freigabeSetzen(d, "pr1", true, "2026-12-11");
  assert.equal(pp.probeplanFinden(pp.speichern(frei, { ...plan, freigegeben_am: null }, "y").daten, "pr1").freigegeben_am, "2026-12-11");
  assert.equal(pp.probeplanFinden(pp.speichern(d, { ...plan, freigegeben_am: "2026-12-11" }, "y").daten, "pr1").freigegeben_am, null, "im Team zurückgezogen bleibt zurückgezogen");
});

// ---- Was der Server vom Ablauf sieht (PP7, Stufe 3) ------------------------------------

/** Fester Plan zum Nachrechnen: pr1 mit Szene 3, Pause und einem freien Block. */
function freigegeben(um = {}) {
  let d = beispiel();
  d = { ...d, termine: d.termine.map((x) => (x.id === "pr1" ? { ...x, beteiligte: [...x.beteiligte, { typ: "person", person_id: "kim" }] } : x)) };
  const plan = {
    ...pp.leerProbeplan("pl", termin(d, "pr1")),
    bloecke: [
      B("k2", "12:00", "14:00", { inhalt: "Kampf", beteiligte: [{ typ: "person", person_id: "ben" }], hinweis: "mit Schuhen", notiz: "GEHEIM-Notiz" }),
      B("pa", "11:30", "12:00", { art: "pause" }),
      B("k1", "10:00", "11:30", { szenen: ["s3", "gibtsnicht"] }),
    ],
  };
  d = pp.freigabeSetzen(pp.speichern(d, plan, "x").daten, "pr1", true, "2026-12-11T10:00:00Z");
  return { ...d, termine: d.termine.map((x) => (x.id === "pr1" ? { ...x, ...um } : x)) };
}
const AN = { mitAblauf: true };
const paketTermin = (d, id = "pr1", an = AN) => stufe3Paket(d, "2026-12-18", an).termine.find((x) => x.id === id);

test("Stufe 3: freigegebener Ablauf einer festen Probe – genau diese Felder, Personen nur als Kennung", () => {
  assert.deepEqual(paketTermin(freigegeben()).ablauf, {
    ganz: ["kim"], // bei der Probe, aber in keinem Block
    bloecke: [
      { id: "k1", art: "block", von: "10:00", bis: "11:30", szenen: [{ id: "s3", name: "Szene 3 – Am Hafen" }], inhalt: "", hinweis: "", personen: ["ana", "ben", "cem"] },
      { id: "pa", art: "pause", von: "11:30", bis: "12:00", szenen: [], inhalt: "", hinweis: "", personen: [] },
      { id: "k2", art: "block", von: "12:00", bis: "14:00", szenen: [], inhalt: "Kampf", hinweis: "mit Schuhen", personen: ["ben"] },
    ],
  });
  const s = JSON.stringify(stufe3Paket(freigegeben(), "2026-12-18", AN));
  for (const g of ["GEHEIM-Notiz", "Szene 5", "12–18", "freigegeben_am", "probe_von"]) assert.ok(!s.includes(g), g + " im Stufe-3-Paket");
});

test("Stufe 3: ohne Freigabe, als Entwurf, abgesagt, keine Probe, verschoben oder ohne Block – kein Ablauf", () => {
  const ohne = (d, was) => assert.ok(!JSON.stringify(stufe3Paket(d, "2026-12-18", AN)).includes('"ablauf"'), was);
  ohne(pp.freigabeSetzen(freigegeben(), "pr1", false), "nicht freigegeben");
  for (const status of ["entwurf", "abgesagt"]) ohne(freigegeben({ status }), status);
  ohne(freigegeben({ art: "vorstellung" }), "keine Probe mehr");
  ohne(freigegeben({ von: "11:00", bis: "15:00" }), "verschoben, Blöcke noch auf der alten Zeit");
  assert.ok(paketTermin(freigegeben({ datum: "2027-01-25" })).ablauf, "anderer Tag, gleiche Uhrzeit: Blöcke gehen mit");
  ohne(freigegeben({ ablauf: { bloecke: [{ id: "x", inhalt: "y" }] }, status: "entwurf" }), "fremdes Feld am Termin");
  const fremd = freigegeben({ ablauf: { ganz: [], bloecke: [{ id: "x", inhalt: "FREMD" }] } });
  assert.ok(!JSON.stringify([stufe3Paket(fremd, "2026-12-18", AN), stufe3Paket(fremd, "2026-12-18"), stufe2Paket(fremd)]).includes("FREMD"), "Feld am Termin zählt nie");
  const d = freigegeben();
  const pausen = { ...d, probeplaene: d.probeplaene.map((p) => ({ ...p, bloecke: p.bloecke.filter((b) => b.art === "pause") })) };
  ohne(pausen, "nur eine Pause");
});

test("Stufe 3: Wer nicht (mehr) bei der Probe steht, fehlt auch in den Blöcken", () => {
  const d = freigegeben({ beteiligte: [{ typ: "person", person_id: "ana" }] });
  const a = paketTermin(d).ablauf;
  assert.deepEqual(a.bloecke.map((b) => b.personen), [["ana"], [], []]);
  assert.deepEqual(a.ganz, []);
});

test("Schalter an (so wird ausgeliefert); aus: Paket wie ohne Ablauf; Version 3 nur mit Ablauf", () => {
  assert.equal(pp.ABLAUF_SENDEN, true);
  assert.equal(pp.FREIGABE_SICHTBAR, true);
  const d = freigegeben();
  const nie = { ...d, probeplaene: [] };
  assert.deepEqual(stufe3Paket(d, "2026-12-18"), stufe3Paket(d, "2026-12-18", AN), "Vorgabe = mit Ablauf");
  assert.deepEqual(stufe3Paket(d, "2026-12-18", { mitAblauf: false }), stufe3Paket(nie, "2026-12-18"));
  assert.deepEqual(stufe3Paket(pp.freigabeSetzen(d, "pr1", false), "2026-12-18", AN), stufe3Paket(nie, "2026-12-18"), "nichts freigegeben: auch mit Schalter dasselbe");
  assert.equal(stufe3Paket(d, "2026-12-18", AN).version, 3);
  assert.ok(stufe3Paket(nie, "2026-12-18", AN).version < 3);
});

test("Ablauf nur, solange das Handy die Probe noch zeigt (30 Tage) – sonst wüchse das Paket ohne Ende", () => {
  const d = freigegeben();
  const datum = termin(d, "pr1").datum;
  const am = (heute) => stufe3Paket(d, heute).termine.find((x) => x.id === "pr1");
  for (const n of [-300, 0, 30, 31]) assert.ok(am(t.tagPlus(datum, n)).ablauf, n + " Tage danach: noch dabei");
  assert.ok(!("ablauf" in am(t.tagPlus(datum, 32))));
  assert.equal(am(t.tagPlus(datum, 32)).id, "pr1", "der Termin selbst bleibt");
  const rust = readFileSync(ziel("dispo_oeffentlich.rs"), "utf8");
  assert.ok(Number(rust.match(/TAGE_ZURUECK: i64 = (\d+);/)[1]) < st.ABLAUF_TAGE_ZURUECK, "mindestens so lange, wie das Handy zurückschaut");
});

test("Server-Dateien sind aktuell (sonst: npm run stufe3-schema)", () => {
  // Der Server-Test vergleicht SEINE Anwesenheitszeiten mit den hier
  // berechneten. Das gilt nur, solange die Dateien zum heutigen Code passen.
  for (const [pfad, inhalt] of Object.entries(DATEIEN)) assert.equal(readFileSync(ziel(pfad), "utf8").replaceAll("\r\n", "\n"), inhalt, pfad);
});

test("Team: „ablauf“ wird nie zu Plandaten; wer keine Abläufe sendet, nimmt Version 3 nicht an", () => {
  const d = freigegeben();
  const p3 = JSON.parse(JSON.stringify(stufe3Paket(d, "2026-12-18", AN)));
  const p2 = JSON.parse(JSON.stringify(stufe2Paket(d)));
  assert.throws(() => st.ausPaketen(p3, p2, { mitAblauf: false }), /neueren Dispo/);
  assert.ok(st.ausPaketen(p3, p2), "Vorgabe: nimmt sie an");
  // … auch dann nicht, wenn PAKET_VERSION (Stufe 2) später auf 3 steigt: Die Grenzen sind getrennt.
  const quelle = readFileSync(new URL("../src/lib/stufen.js", import.meta.url), "utf8");
  assert.ok(quelle.includes("const hoechste3 = mitAblauf ? ABLAUF_VERSION : ABLAUF_VERSION - 1;") && quelle.includes("const ABLAUF_VERSION = 3;"));
  const team = st.ausPaketen(p3, p2, AN);
  assert.ok(team.listen.termine.every((x) => !("ablauf" in x) && !("personen" in x)));
  assert.deepEqual(team.listen, st.geteilterStand(d).listen, "Runde ergibt denselben gemeinsamen Stand");
  assert.equal(team.listen.produktionen.find((p) => p.id === "p").szenen.length, 2, "Szenen-Liste bleibt vollständig");
});

test("Termin löschen nimmt den Probeplan mit; Serie: Tage mit Probeplan sind „wichtig“", () => {
  let d = beispiel();
  d = pp.speichern(d, pp.probeplanPruefen(ablauf(d), d, termin(d, "pr1")).wert, "jetzt").daten;
  assert.ok(t.hatProbeplan(d, "pr1"));
  const ohne = t.terminLoeschen(d, "pr1");
  assert.equal(ohne.probeplaene.length, 0);
  // Serie mit Probeplan an einem Entwurfs-Tag
  let s = beispiel();
  const vorlage = { ...t.neuerTermin("sv", "2027-02-01", "p"), status: "entwurf" };
  s = t.serieAnlegen(s, vorlage, { wochentage: [1], von_datum: "2027-02-01", bis_datum: "2027-02-15" }, neueId);
  const tag1 = s.termine.find((x) => x.serie && x.datum === "2027-02-08");
  s = pp.speichern(s, { ...pp.leerProbeplan("sp", tag1), bloecke: [B("q", "10:00", "11:00", { inhalt: "x" })] }, "jetzt").daten;
  const r = t.serienPlan(s, tag1.serie.id, { loeschen: true, ab: "2027-02-01" }, neueId);
  assert.ok(r.wichtig.some((x) => x.id === tag1.id), "Tag mit Probeplan ist wichtig");
  assert.equal(r.daten.probeplaene.length, 0);
});

// ---- Verschieben und Übernehmen ---------------------------------------------------------

test("Verschieben: Probe von 10 auf 11 Uhr – Versatz 60, alle Blöcke rücken mit", () => {
  const d = beispiel();
  const tr = termin(d, "pr1");
  const plan = pp.probeplanPruefen(ablauf(d), d, tr).wert;
  assert.equal(pp.versatz(tr, plan), 0);
  assert.equal(plan.probe_von, "10:00");
  const spaeter = { ...tr, von: "11:00", bis: "15:00" };
  assert.equal(pp.versatz(spaeter, plan), 60);
  // Ablauf beginnt absichtlich später: kein Versatz, solange die Probe bleibt.
  assert.equal(pp.versatz(tr, { ...plan, bloecke: plan.bloecke.slice(1) }), 0);
  // Über Mitternacht: 22:00 -> 23:30 = 90 Minuten, nicht „00:30 ist früher“.
  assert.equal(pp.versatz({ ...tr, von: "23:30" }, { probe_von: "22:00", bloecke: [B("n", "00:30", "01:00")] }), 90);
  assert.equal(pp.versatz({ ...tr, von: "00:30" }, { probe_von: "23:30", bloecke: [B("n", "00:30", "01:00")] }), 60);
  const neu = pp.verschieben(plan, 60);
  assert.deepEqual(neu.bloecke.map(pp.blockZeit), ["11:00–11:30", "11:30–13:00", "13:00–13:45", "13:45–15:00"]);
  assert.equal(pp.versatz(tr, { bloecke: [] }), null);
});

test("Übernehmen: gleiche Produktion behält Szenen, andere nicht; neue Kennungen", () => {
  const d = beispiel();
  const quelle = termin(d, "pr1");
  const plan = pp.probeplanPruefen(ablauf(d), d, quelle).wert;
  const ziel = termin(d, "pr2"); // 11–15, gleiche Produktion
  const k = pp.uebernehmen(d, quelle, plan, ziel, neueId);
  assert.equal(k.termin_id, "pr2");
  assert.deepEqual(k.bloecke.map(pp.blockZeit), ["11:00–11:30", "11:30–13:00", "13:00–13:45", "13:45–15:00"]);
  assert.deepEqual(k.bloecke[1].szenen, ["s3"]);
  assert.ok(k.bloecke.every((x) => !plan.bloecke.some((y) => y.id === x.id)));
  assert.equal(k.probe_von, "11:00");
  // Erster Block 30 Minuten nach Probenbeginn: der Abstand bleibt.
  const spaeterLos = { ...plan, bloecke: plan.bloecke.slice(1) };
  assert.deepEqual(pp.uebernehmen(d, quelle, spaeterLos, ziel, neueId).bloecke.map(pp.blockZeit)[0], "11:30–13:00");
  const fremd = pp.uebernehmen(d, quelle, plan, termin(d, "andere"), neueId);
  assert.deepEqual(fremd.bloecke[1].szenen, []);
  // Original unverändert (tiefe Kopie)
  k.bloecke[0].beteiligte.push({ typ: "person", person_id: "kim" });
  assert.equal(plan.bloecke[0].beteiligte.length, 1);
});

// ---- Listen -----------------------------------------------------------------------------------

test("Listen: Proben und Endproben einer Woche, optional je Produktion", () => {
  const d = beispiel();
  assert.deepEqual(pp.probenIm(d, { von: "2027-01-18", bis: "2027-01-24" }).map((x) => x.id), ["pr1", "pr2", "andere", "ep", "nacht"]);
  assert.deepEqual(pp.probenIm(d, { von: "2027-01-18", bis: "2027-01-24", produktionId: "p" }).map((x) => x.id), ["pr1", "pr2", "ep", "nacht"]);
  assert.deepEqual(pp.probenIm(d, { von: "kaputt", bis: "2027-01-24" }), []);
  assert.ok(!pp.istProbe(termin(d, "v1")));
  assert.equal(pp.planKurz(null), "noch kein Ablauf");
  assert.equal(pp.planKurz({ bloecke: [B("a", "10:00", "11:00"), { ...B("b", "11:00", "12:00"), art: "pause" }] }), "1 Block");
});

// ---- Datenstufe: Stufe 2, interne Notiz Stufe 1 (PP6) --------------------------------------------

test("Stufe 2: Ablauf und Szenen nur im verschlossenen Paket, die interne Notiz in keinem", () => {
  let d = beispiel();
  d = pp.speichern(d, pp.probeplanPruefen(ablauf(d), d, termin(d, "pr1")).wert, "jetzt").daten;
  const p3 = JSON.stringify(stufe3Paket(d));
  const p2 = JSON.stringify(stufe2Paket(d));
  for (const inhalt of ["Szene 3 stellen", "mit Kostüm", "Am Hafen", "probeplaene", "szenen"]) {
    assert.ok(!p3.includes(inhalt), `Stufe 3 (lesbar) enthält ${inhalt}`);
    assert.ok(p2.includes(inhalt), `Stufe 2 fehlt ${inhalt}`);
  }
  assert.ok(JSON.stringify(d).includes("Licht fragen"), "Beispiel hat eine interne Notiz");
  assert.ok(!p3.includes("Licht fragen") && !p2.includes("Licht fragen"), "interne Notiz bleibt hier");
});

console.log(`  ${n} Tests bestanden.`);
