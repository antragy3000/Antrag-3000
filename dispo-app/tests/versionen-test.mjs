// Tests für Dispoplan-Versionen (src/lib/versionen.js). Start: npm test
import assert from "node:assert/strict";
import * as v from "../src/lib/versionen.js";
import * as t from "../src/lib/termine.js";
import * as b from "../src/lib/bestand.js";
import * as g from "../src/lib/gastspiele.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("versionen.js");

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00Z", "0.2.0");
  d.personen = [{ id: "lea", rufname: "Lea", abteilungen: [], archiviert: false }];
  d.spielstaetten = [{ id: "s1", name: "Halle", raeume: [{ id: "r1", name: "Saal" }, { id: "r2", name: "Studio" }] }];
  d.produktionen = [
    { id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: "Ina", person_id: "lea" }], gruppen: [] },
    { id: "q", titel: "Nachtfahrt", besetzung: [], gruppen: [] },
  ];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", raum_id: "r1", ...extra });
  d.termine = [
    T("a", "2027-02-01"),
    T("b", "2027-02-03", { serie: { id: "se", tag: "2027-02-03" } }),
    T("c", "2027-02-12", { art: "vorstellung", von: "19:30", bis: "21:00" }),
    T("q1", "2027-02-01", { produktion_id: "q", beteiligte: [], raum_id: "r2" }),
    T("drau", "2027-03-05"),
  ];
  d.serien = [{ id: "se", vorlage: t.vorlageAus(d.termine[1]), muster: { wochentage: [3], von_datum: "2027-02-03", bis_datum: "2027-02-03" }, ausnahmen: [] }];
  d.berichte = [{ id: "be", termin_id: "a", art: "probe" }];
  d.quittungen = [];
  return d;
}
const A = { von: "2027-02-01", bis: "2027-02-28", produktionen: ["p"], raeume: [] };
const anlegen = (d, extra = {}) => {
  const { fehler, wert } = v.versionPruefen({ id: "v1", name: "B: später", grundlage: "plan", ausschnitt: A, ...extra }, d, "2026-11-29");
  assert.deepEqual(fehler, {});
  return v.versionSetzen(d, wert);
};
const ohneVersionen = (d) => ({ ...d, versionen: undefined });

test("Anlegen: Kopie im Ausschnitt, gleiche Kennungen, ohne Serie; basis = Stand beim Anlegen", () => {
  const d = anlegen(beispiel());
  const ver = v.versionFinden(d, "v1");
  assert.deepEqual(ver.termine.map((x) => x.id), ["a", "b", "c"]);
  assert.ok(ver.termine.every((x) => x.serie === null));
  assert.deepEqual(ver.basis.map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(ver.basis[1].serie, { id: "se", tag: "2027-02-03" }, "basis bleibt unverändert");
  assert.equal(ver.status, "offen");
  assert.equal(v.ausschnittText(d, ver.ausschnitt), "01.02.2027 – 28.02.2027 · „Salz im Wind“");
});

test("Anlegen leer und als Kopie einer Version; Fehler für Namen und Tage", () => {
  let d = anlegen(beispiel());
  const leer = v.versionPruefen({ id: "v2", name: "C", grundlage: "leer", ausschnitt: A }, d).wert;
  assert.deepEqual(leer.termine, []);
  assert.equal(leer.basis.length, 3, "auch eine leere Version merkt sich den Stand");
  const k2 = v.versionPruefen({ id: "v3", name: "D", grundlage: "version", von_version: "v1" }, d).wert;
  assert.deepEqual(k2.termine.map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(k2.ausschnitt, A);
  assert.ok(v.versionPruefen({ id: "v4", name: "b: SPÄTER", grundlage: "leer", ausschnitt: A }, d).fehler.name, "doppelter Name");
  assert.ok(v.versionPruefen({ id: "v4", name: " ", grundlage: "leer", ausschnitt: A }, d).fehler.name);
  assert.ok(v.versionPruefen({ id: "v4", name: "X", grundlage: "leer", ausschnitt: { von: "2027-02-10", bis: "2027-02-01" } }, d).fehler.bis);
  assert.ok(v.versionPruefen({ id: "v4", name: "X", grundlage: "version", von_version: "gibtsnicht" }, d).fehler.von_version);
});

test("Sicht: Plan außerhalb des Ausschnitts + Version; ohne Berichte", () => {
  const d = anlegen(beispiel());
  const s = v.sicht(d, "v1");
  assert.deepEqual(s.termine.map((x) => x.id).sort(), ["a", "b", "c", "drau", "q1"]);
  assert.equal(s.termine.find((x) => x.id === "b").serie, null);
  assert.deepEqual(s.berichte, []);
});

test("Bearbeiten ändert den gültigen Plan NIE (speichern, verschieben, löschen, neu)", () => {
  const d0 = anlegen(beispiel());
  const vorher = JSON.stringify(ohneVersionen(d0));
  let d = d0;
  // verschieben
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "c"), datum: "2027-02-19" }))(d);
  // löschen (Serien-Termin und Termin mit Bericht)
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "b"))(d);
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "a"))(d);
  // neu
  d = v.inVersion("v1", (s) => t.terminSetzen(s, t.neuerTermin("neu1", "2027-02-08", "p")))(d);
  // Versuch, einen Plan-Termin außerhalb zu ändern: wird verworfen
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "drau"), titel: "geändert" }))(d);
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "q1"))(d);
  assert.equal(JSON.stringify(ohneVersionen(d)), vorher);
  const ver = v.versionFinden(d, "v1");
  assert.deepEqual(ver.termine.map((x) => [x.id, x.datum]), [["c", "2027-02-19"], ["neu1", "2027-02-08"]]);
  assert.equal(ver.basis.length, 3);
});

test("Zahlen: Warnungen gegen den Rest des Plans, Probentage, Vorstellungen", () => {
  let d = anlegen(beispiel());
  assert.deepEqual(v.planZahlen(d, A), { warnungen: 0, probentage: 2, vorstellungen: 1, termine: 3 });
  // Doppelbelegung mit einem Plan-Termin AUSSERHALB des Ausschnitts (andere Produktion, gleicher Raum)
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "a"), raum_id: "r2" }))(d);
  const z = v.versionZahlen(d, "v1");
  assert.equal(z.warnungen, 1);
  assert.equal(v.versionWarnungen(d, "v1")[0].kurz, "Raum doppelt belegt");
  assert.deepEqual(v.planZahlen(d, A).warnungen, 0, "der Plan selbst bleibt ohne Warnung");
  // abgesagt zählt nicht
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "c"), status: "abgesagt" }))(d);
  assert.equal(v.versionZahlen(d, "v1").vorstellungen, 0);
});

test("Umbenennen und Archivieren; Ausschnitt bleibt", () => {
  let d = anlegen(beispiel());
  d = v.versionAendern(d, "v1", { name: "  B: neu  ", archiviert: true });
  const ver = v.versionFinden(d, "v1");
  assert.equal(ver.name, "B: neu");
  assert.equal(ver.archiviert, true);
  assert.deepEqual(ver.ausschnitt, A);
  assert.throws(() => v.versionAendern(d, "v1", { name: "" }));
});

test("Löschschutz: Termine in Versionen zählen mit (Person, Raum, Produktion, Gastspiel)", () => {
  let d = beispiel();
  d.gastspiele = [g.leerGastspiel("g1")];
  d = anlegen(d);
  // Ein neuer Termin nur in der Version: anderer Raum, Gastspiel
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...t.neuerTermin("x", "2027-02-20", "p"), raum_id: "r2", gastspiel_id: "g1", beteiligte: [{ typ: "person", person_id: "lea" }] }))(d);
  d.termine = d.termine.filter((x) => x.raum_id !== "r2");
  assert.ok(b.verweise(d, "personen", "lea").some((x) => x.startsWith("Version „B: später“")));
  assert.ok(b.raumVerweise(d, "r2").includes("Version „B: später“ (1 Termin)"));
  assert.ok(b.verweise(d, "produktionen", "p").some((x) => x.startsWith("Version „B: später“")));
  assert.ok(g.gastspielVerweise(d, "g1").includes("Version „B: später“ (1 Termin)"));
});

test("Vergleich: neu, verschoben (mit vorher), geändert, entfernt – über die Kennung", () => {
  let d = anlegen(beispiel());
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "c"), datum: "2027-02-19" }))(d);
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "a"), titel: "Neu betitelt" }))(d);
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "b"))(d);
  d = v.inVersion("v1", (s) => t.terminSetzen(s, t.neuerTermin("n1", "2027-02-08", "p")))(d);
  const L = v.seite(d, "plan", v.versionFinden(d, "v1").ausschnitt);
  const R = v.seite(d, "v1");
  assert.equal(L.name, "Gültiger Plan");
  assert.deepEqual(L.termine.map((x) => x.id), ["a", "b", "c"]);
  const x = v.vergleich(L.termine, R.termine);
  assert.deepEqual(Object.fromEntries([...x.marken].map(([id, m]) => [id, m.art])), { a: "geaendert", c: "verschoben", n1: "neu" });
  assert.deepEqual(x.entfernt.map((y) => y.id), ["b"]);
  assert.deepEqual(x.zaehler, { neu: 1, verschoben: 1, geaendert: 1, entfernt: 1 });
  assert.equal(v.vorherText(d, x.marken.get("c").vorher, R.termine.find((y) => y.id === "c")), "vorher 12.02.");
  // Serie allein ist kein Unterschied (Kopien haben nie eine)
  assert.ok(!v.vergleich([d.termine[1]], [{ ...d.termine[1], serie: null }]).marken.size);
});

test("Übertragen: aus dem Plan nur kopieren; entfernter Plan-Termin kommt als derselbe zurück", () => {
  let d = anlegen(beispiel());
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "b"))(d);
  const vorher = JSON.stringify(ohneVersionen(d));
  let i = 0;
  const id = () => `neu${++i}`;
  assert.throws(() => v.uebertragen(d, { von: "plan", nach: "v1", terminId: "b", verschieben: true }, id), /nur kopieren/);
  d = v.uebertragen(d, { von: "plan", nach: "v1", terminId: "b" }, id);
  assert.ok(v.versionFinden(d, "v1").termine.some((x) => x.id === "b" && x.serie === null), "gleiche Kennung");
  // nochmal: jetzt gibt es b schon -> zusätzlicher Termin mit neuer Kennung
  d = v.uebertragen(d, { von: "plan", nach: "v1", terminId: "b" }, id);
  assert.ok(v.hatTermin(d, "v1", "neu1"));
  // ersetzen: gleiche Kennung, kein weiterer Termin
  const n = v.versionFinden(d, "v1").termine.length;
  d = v.uebertragen(d, { von: "plan", nach: "v1", terminId: "a", ersetzen: true }, id);
  assert.equal(v.versionFinden(d, "v1").termine.length, n);
  // Plan-Termin AUSSERHALB des Ausschnitts bekommt eine neue Kennung
  d = v.uebertragen(d, { von: "plan", nach: "v1", terminId: "drau" }, id);
  assert.ok(v.hatTermin(d, "v1", "neu2") && !v.hatTermin(d, "v1", "drau"));
  assert.equal(v.sicht(d, "v1").termine.filter((x) => x.id === "drau").length, 1);
  assert.equal(JSON.stringify(ohneVersionen(d)), vorher, "der gültige Plan bleibt");
});

test("Übertragen zwischen Versionen: kopieren und verschieben; archiviert = Ziel gesperrt", () => {
  let d = anlegen(beispiel());
  d = v.versionSetzen(d, v.versionPruefen({ id: "v2", name: "C", grundlage: "leer", ausschnitt: A }, d).wert);
  let i = 0;
  const id = () => `x${++i}`;
  d = v.uebertragen(d, { von: "v1", nach: "v2", terminId: "c" }, id);
  assert.ok(v.hatTermin(d, "v1", "c") && v.hatTermin(d, "v2", "c"));
  d = v.uebertragen(d, { von: "v1", nach: "v2", terminId: "a", verschieben: true }, id);
  assert.ok(!v.hatTermin(d, "v1", "a") && v.hatTermin(d, "v2", "a"));
  // verschieben, obwohl das Ziel die Kennung schon hat: ersetzt dort, keine Doppelung
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "c"), datum: "2027-02-19" }))(d);
  d = v.uebertragen(d, { von: "v1", nach: "v2", terminId: "c", verschieben: true }, id);
  assert.ok(!v.hatTermin(d, "v1", "c"));
  assert.deepEqual(v.versionFinden(d, "v2").termine.filter((x) => x.id === "c").map((x) => x.datum), ["2027-02-19"]);
  assert.equal(i, 0, "keine neue Kennung");
  d = v.versionAendern(d, "v2", { archiviert: true });
  assert.throws(() => v.uebertragen(d, { von: "v1", nach: "v2", terminId: "b" }, id), /archiviert/);
  assert.throws(() => v.uebertragen(d, { von: "v1", nach: "v1", terminId: "b" }, id));
});

const FEST = { jetzt: "2026-11-29T12:00:00Z", heute: "2026-11-29" };
const ids = () => {
  let i = 0;
  return () => `f${++i}`;
};

test("Festlegen ohne Konflikt: verschoben, geändert, neu, gelöscht (Serie + Bericht); Sicherung; Version archiviert", () => {
  let d = anlegen(beispiel());
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "c"), datum: "2027-02-19" }))(d);
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "b"), titel: "Szene 4" }))(d);
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "a"))(d);
  d = v.inVersion("v1", (s) => t.terminSetzen(s, t.neuerTermin("n1", "2027-02-08", "p")))(d);
  d = { ...d, probeplaene: [{ id: "pl", termin_id: "a", probe_von: "10:00", ganz: [], bloecke: [], freigegeben_am: null, geaendert_am: "" }] };
  const plan = v.festlegenPlan(d, "v1");
  assert.deepEqual(plan.schritte.map((x) => [x.id, !!x.probeplan]), [["a", true], ["b", false], ["n1", false], ["c", false]], "Ablauf wird beim Löschen genannt");
  assert.deepEqual(plan.schritte.map((x) => [x.id, x.art, x.konflikt, x.lage, x.bericht]), [
    ["a", "loeschen", null, true, true],
    ["b", "aendern", null, false, false],
    ["n1", "neu", null, true, false],
    ["c", "aendern", null, true, false],
  ]);
  assert.deepEqual(v.festlegenZaehler(plan.schritte), { neu: 1, verschoben: 1, geaendert: 1, entfernt: 1 });
  assert.deepEqual(plan.personen.map((x) => x.rufname), ["Lea"]);
  const vorher = beispiel().termine;
  const e = v.festlegen(d, "v1", {}, { ...FEST, neueId: ids() });
  // Plan
  assert.deepEqual(e.termine.map((x) => [x.id, x.datum]).sort(), [["b", "2027-02-03"], ["c", "2027-02-19"], ["drau", "2027-03-05"], ["n1", "2027-02-08"], ["q1", "2027-02-01"]]);
  assert.equal(e.termine.find((x) => x.id === "b").titel, "Szene 4");
  assert.deepEqual(e.termine.find((x) => x.id === "b").serie, { id: "se", tag: "2027-02-03" }, "bleibt in der Serie");
  assert.deepEqual(e.berichte, [], "Bericht des gelöschten Termins ist weg");
  assert.deepEqual(e.probeplaene, [], "Ablauf des gelöschten Termins ist weg");
  // Sicherung
  const sich = e.versionen.find((x) => x.name === "Stand vor „B: später“ (29.11.2026)");
  assert.ok(sich && !sich.archiviert && sich.sicherung);
  assert.deepEqual(sich.termine.map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(sich.basis.map((x) => x.id).sort(), ["b", "c", "n1"], "Ausgangsstand = Plan nach dem Festlegen");
  assert.ok(sich.termine.every((x) => x.serie === null));
  assert.deepEqual(sich.termine.map((x) => x.datum), vorher.filter((x) => ["a", "b", "c"].includes(x.id)).map((x) => x.datum));
  // Version
  const ver = v.versionFinden(e, "v1");
  assert.equal(ver.status, "festgelegt");
  assert.ok(ver.archiviert);
  assert.equal(ver.festgelegt_am, FEST.jetzt);
  assert.throws(() => v.festlegen(e, "v1", {}, { ...FEST, neueId: ids() }), /archiviert/);
  // Sicherung festlegen = alter Stand zurück (a wieder da, n1 wieder weg; nur der Bericht bleibt verloren)
  // Eigene Kennungen (z1, z2 …): sonst bekäme die neue Sicherung dieselbe wie die alte.
  const zIds = (() => { let i = 0; return () => `z${++i}`; })();
  const z = v.festlegen(e, sich.id, {}, { ...FEST, neueId: zIds });
  assert.deepEqual(z.termine.map((x) => [x.id, x.datum, x.titel]).sort(), [["a", "2027-02-01", ""], ["b", "2027-02-03", ""], ["c", "2027-02-12", ""], ["drau", "2027-03-05", ""], ["q1", "2027-02-01", ""]]);
  assert.deepEqual(z.termine.find((x) => x.id === "b").serie, { id: "se", tag: "2027-02-03" });
  assert.ok(z.versionen.some((x) => x.name === "Stand vor dem Zurückholen (29.11.2026)"), "Sicherung der Sicherung heißt verständlich");
  assert.equal(v.sicherungsName(z, { name: "B: später" }, "2026-11-29"), "Stand vor „B: später“ (29.11.2026), 2. Mal", "gleicher Name am selben Tag");
});

test("Festlegen mit Konflikten: Plan inzwischen geändert / gelöscht; Wahl je Termin; später dazugekommene bleiben", () => {
  let d = anlegen(beispiel());
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "c"), datum: "2027-02-19" }))(d);
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "b"), titel: "aus Version" }))(d);
  d = v.inVersion("v1", (s) => t.terminLoeschen(s, "a"))(d);
  // Inzwischen im Plan: c geändert, b gelöscht, a geändert, neuer Termin im Ausschnitt
  d = t.terminSetzen(d, { ...d.termine.find((x) => x.id === "c"), von: "20:00" });
  d = t.terminLoeschen(d, "b");
  d = t.terminSetzen(d, { ...d.termine.find((x) => x.id === "a"), titel: "im Plan geändert" });
  d = t.terminSetzen(d, { ...t.neuerTermin("spaet", "2027-02-10", "p") });
  const plan = v.festlegenPlan(d, "v1");
  assert.deepEqual(plan.schritte.map((x) => [x.id, x.art, x.konflikt]), [
    ["a", "loeschen", "geaendert"],
    ["b", "neu", "geloescht"],
    ["c", "aendern", "geaendert"],
  ]);
  assert.equal(plan.spaeter, 1);
  assert.throws(() => v.festlegen(d, "v1", { a: "version" }, { ...FEST, neueId: ids() }), /bei 2 Terminen wählen/);
  const e = v.festlegen(d, "v1", { a: "plan", b: "version", c: "version" }, { ...FEST, neueId: ids() });
  assert.equal(e.termine.find((x) => x.id === "a").titel, "im Plan geändert", "Plan behalten");
  assert.equal(e.termine.find((x) => x.id === "b").titel, "aus Version", "wieder angelegt");
  assert.deepEqual([e.termine.find((x) => x.id === "c").datum, e.termine.find((x) => x.id === "c").von], ["2027-02-19", "19:30"], "Version gilt");
  assert.ok(e.termine.some((x) => x.id === "spaet"), "später dazugekommen bleibt");
});

test("Festlegen: gleicher neuer Termin in zwei Versionen -> beim zweiten Festlegen wird gefragt", () => {
  let d = anlegen(beispiel());
  d = v.inVersion("v1", (s) => t.terminSetzen(s, t.neuerTermin("n1", "2027-02-08", "p")))(d);
  d = v.versionSetzen(d, v.versionPruefen({ id: "v2", name: "C", grundlage: "version", von_version: "v1" }, d).wert);
  d = v.festlegen(d, "v1", {}, { ...FEST, neueId: ids() });
  d = v.inVersion("v2", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "n1"), datum: "2027-02-09" }))(d);
  const plan = v.festlegenPlan(d, "v2");
  assert.deepEqual(plan.schritte.map((x) => [x.id, x.art, x.konflikt]), [["n1", "aendern", "geaendert"]]);
  const e = v.festlegen(d, "v2", { n1: "version" }, { ...FEST, neueId: ids() });
  assert.equal(e.termine.find((x) => x.id === "n1").datum, "2027-02-09");
});

test("Festlegen: aus dem Ausschnitt hinausgeschoben – die Sicherung holt ihn zurück", () => {
  let d = anlegen(beispiel());
  d = v.inVersion("v1", (s) => t.terminSetzen(s, { ...s.termine.find((x) => x.id === "a"), datum: "2027-03-10" }))(d);
  d = v.festlegen(d, "v1", {}, { ...FEST, neueId: ids() });
  assert.equal(d.termine.find((x) => x.id === "a").datum, "2027-03-10");
  const sich = d.versionen.find((x) => x.sicherung);
  assert.ok(sich.basis.some((x) => x.id === "a"), "auch außerhalb des Ausschnitts im Ausgangsstand");
  d = v.festlegen(d, sich.id, {}, { ...FEST, neueId: ids() });
  assert.equal(d.termine.find((x) => x.id === "a").datum, "2027-02-01");
  assert.equal(d.termine.filter((x) => x.id === "a").length, 1);
});

test("Festlegen: unveränderte Version ändert nichts; gleich() ignoriert Reihenfolge, leere Felder und Serie", () => {
  let d = anlegen(beispiel());
  d = t.terminSetzen(d, { ...d.termine.find((x) => x.id === "c"), titel: "im Plan" });
  assert.deepEqual(v.festlegenPlan(d, "v1").schritte, [], "Version hat nichts geändert -> Plan bleibt");
  assert.ok(v.gleich({ a: 1, b: null, serie: { id: 1 } }, { b: undefined, a: 1 }));
  assert.ok(!v.gleich({ a: 1 }, { a: 2 }));
});

console.log(`\n${n} Tests bestanden.`);
