// Tests für das gemeinsame Planen (src/lib/teamstand.js, D3b-1). Start: npm test
//
// Zwei Planungsrechner (A und B) werden hier nur nachgespielt: „Senden“ heißt
// – genau wie später über das Netz – Stufe-3- und Stufe-2-Paket bauen, als
// JSON hin und zurück, und daraus den Team-Stand lesen (stufen.ausPaketen).
import assert from "node:assert/strict";
import * as st from "../src/lib/stufen.js";
import * as T from "../src/lib/teamstand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { abweichungen } from "../src/lib/termine.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("teamstand.js");

const termin = (id, extra = {}) => ({
  id, art: "probe", titel: "Probe " + id, datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status: "fest",
  beteiligte: [{ typ: "person", person_id: "lea" }], hinweis: "", notiz: "", serie: null, ...extra,
});

function grund() {
  const d = neueOrganisation("Freie Bühne", "2027-01-01T00:00:00.000Z", "0.3.0");
  d.regeln = { ruhezeit_h: 11, langer_tag_h: 10, tage_am_stueck: 6, reise_puffer_min: 60 };
  d.zeitraeume = [{ id: "z1", name: "Spielzeit", art: "spielzeit", von: "2026-09-01", bis: "2027-07-31", archiviert: false }];
  d.personen = [
    { id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: ["Ensemble"], kontakt: { email: "lea@example.org", telefon: "1" }, sperrtermine: [], archiviert: false },
    { id: "max", rufname: "Max", name: "Max Muster", abteilungen: ["Technik"], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
    { id: "kim", rufname: "Kim", name: "Kim Muster", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
  ];
  d.spielstaetten = [{ id: "s1", name: "Halle", adresse: "Weg 1", raeume: [{ id: "r1", name: "Saal", kapazitaet: 100, rollstuhl: 2, begleitung: 2, merkmale: [], archiviert: false }], vor_ort: { name: "Technik", telefon: "2", email: "", technik: "", laden: "" }, archiviert: false }];
  d.produktionen = [{ id: "p", titel: "Salz", dauer_min: 90, pause_min: 0, ticketlink: "", besetzung: [{ id: "b1", art: "rolle", rolle: "Ina", person_id: "lea" }], gruppen: [], inhaltshinweise: [], archiviert: false }];
  d.serien = [{ id: "se", vorlage: { art: "probe", titel: "Serie", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status: "fest", beteiligte: [], hinweis: "", notiz: "SERIE-NOTIZ", barrierefrei: null, oeffentlich: true, gastspiel_id: null, abendspielleitung_id: null }, muster: { wochentage: [2], von_datum: "2027-01-01", bis_datum: "2027-01-31" }, ausnahmen: [] }];
  d.termine = [
    termin("t1"),
    termin("t2", { serie: { id: "se", tag: "2027-01-12" } }),
    termin("t3", { status: "entwurf", serie: { id: "se", tag: "2027-01-19" } }),
    termin("v1", { art: "vorstellung", von: "19:30", bis: "21:00", abendspielleitung_id: "lea" }),
  ];
  d.berichte = [
    { id: "ba", termin_id: "v1", art: "abend", einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "21:00", zuschauer: 80, rollstuhl: 1, quelle: "hand", keine_vorkommnisse: true, vorkommnisse: "", geaendert_am: "2027-01-12" },
  ];
  return normalisieren(d);
}

/** Wie über das Netz: Pakete bauen, als JSON hin und zurück, Team-Stand lesen. */
const senden = (d) => st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(d))), JSON.parse(JSON.stringify(st.stufe2Paket(d))));
const finde = (d, liste, id) => d[liste].find((e) => e.id === id);
const aendern = (d, liste, id, fn) => ({ ...d, [liste]: d[liste].map((e) => (e.id === id ? fn(e) : e)) });
const gleicherStand = (a, b) => T.standText(st.geteilterStand(a)) === T.standText(st.geteilterStand(b));

test("Hin und zurück über die Pakete ergibt genau den gemeinsamen Stand", () => {
  const d = grund();
  assert.equal(T.standText(senden(d)), T.standText(st.geteilterStand(d)));
  // Serien-Zugehörigkeit fester UND nicht fester Termine kommt mit, die Serien-Notiz nicht.
  const s = senden(d);
  assert.deepEqual(s.listen.termine.find((t) => t.id === "t2").serie, { id: "se", tag: "2027-01-12" });
  assert.deepEqual(s.listen.termine.find((t) => t.id === "t3").serie, { id: "se", tag: "2027-01-19" });
  assert.ok(!JSON.stringify(s).includes("SERIE-NOTIZ"));
  assert.equal(s.org.regeln.ruhezeit_h, 11);
});

test("Fremde Felder in Paketen vom Server fallen weg (Positivliste auch beim Empfang)", () => {
  const d = grund();
  const p3 = st.stufe3Paket(d);
  const p2 = st.stufe2Paket(d);
  p3.termine[0].notiz = "UNTERGESCHOBEN";
  p2.personen[0].iban = "UNTERGESCHOBEN";
  p2.honorare = [{ id: "h" }];
  assert.ok(!JSON.stringify(st.ausPaketen(p3, p2)).includes("UNTERGESCHOBEN"));
  assert.throws(() => st.ausPaketen({ ...p3, format: "x" }, p2));
});

test("Nur das Team hat geändert: übernehmen, eigene Notiz bleibt, nichts zu senden", () => {
  const a = grund();
  const basis = senden(a);
  const hier = aendern(a, "termine", "t1", (t) => ({ ...t, notiz: "nur hier" }));
  const team = senden(aendern(a, "termine", "t1", (t) => ({ ...t, von: "11:00", notiz: "fremde Notiz" })));
  const r = T.zusammenfuehren(hier, basis, team);
  assert.equal(finde(r.daten, "termine", "t1").von, "11:00");
  assert.equal(finde(r.daten, "termine", "t1").notiz, "nur hier");
  assert.deepEqual(r.hinweise, [{ art: "geaendert", liste: "termine", id: "t1" }]);
  assert.deepEqual(r.konflikte, []);
  assert.equal(r.senden, false);
  assert.equal(r.basis, team);
});

test("Nur ich habe geändert: bleibt und muss gesendet werden", () => {
  const a = grund();
  const basis = senden(a);
  const hier = aendern(a, "personen", "max", (p) => ({ ...p, kontakt: { email: "max@example.org", telefon: "" } }));
  const r = T.zusammenfuehren(hier, basis, basis);
  assert.equal(finde(r.daten, "personen", "max").kontakt.email, "max@example.org");
  assert.equal(r.senden, true);
  assert.deepEqual(r.hinweise, []);
});

test("Beide geändert: meins gilt, beide Fassungen sichtbar, Team-Fassung nehmbar", () => {
  const a = grund();
  const basis = senden(a);
  const hier = aendern(a, "termine", "t1", (t) => ({ ...t, raum_id: "r1", von: "09:00", notiz: "meine Notiz" }));
  const team = senden(aendern(a, "termine", "t1", (t) => ({ ...t, von: "12:00" })));
  const r = T.zusammenfuehren(hier, basis, team);
  assert.equal(finde(r.daten, "termine", "t1").von, "09:00");
  assert.equal(r.konflikte.length, 1);
  assert.equal(r.konflikte[0].mein.von, "09:00");
  assert.equal(r.konflikte[0].team.von, "12:00");
  assert.equal(r.senden, true);
  const genommen = T.teamFassungNehmen(r.daten, r.konflikte[0]);
  assert.equal(finde(genommen, "termine", "t1").von, "12:00");
  assert.equal(finde(genommen, "termine", "t1").notiz, "meine Notiz");
});

test("Neu beim Team: kommt dazu (vollständig, wie frisch angelegt)", () => {
  const a = grund();
  const basis = senden(a);
  const team = senden(normalisieren({ ...a, termine: [...a.termine, termin("t9", { titel: "Neu" })] }));
  const r = T.zusammenfuehren(a, basis, team);
  assert.equal(finde(r.daten, "termine", "t9").titel, "Neu");
  assert.ok(finde(r.daten, "termine", "t9").barrierefrei, "normalisiert");
  assert.deepEqual(r.hinweise, [{ art: "neu", liste: "termine", id: "t9" }]);
  assert.equal(r.senden, false);
});

test("Vom Team gelöscht: weg – eine Person verliert dabei ihren Link", () => {
  const a = { ...grund(), weblinks: [{ id: "wl-1", person_id: "kim", seite_schluessel: "S", kalender_schluessel: "K", angelegt_am: "2027-01-01", gueltig_bis: "2027-07-31", gesperrt_am: null }] };
  const basis = senden(a);
  const team = senden({ ...a, personen: a.personen.filter((p) => p.id !== "kim") });
  const r = T.zusammenfuehren(a, basis, team, { heute: "2027-01-20" });
  assert.equal(finde(r.daten, "personen", "kim"), undefined);
  assert.equal(r.daten.weblinks[0].gesperrt_am, "2027-01-20");
  assert.equal(r.daten.weblinks[0].seite_schluessel, undefined);
  assert.equal(r.senden, true, "die Sperre muss zum Team (Links sind seit D3b-5c gemeinsam)");
});

test("Vom Team gelöscht, aber hier gebraucht: archiviert bzw. abgesagt – und geht zurück ans Team", () => {
  const a = {
    ...grund(),
    honorare: [{ id: "h", person_id: "max", produktion_id: "p", posten: [], vertrag: { status: "keiner", am: "" }, von: "", bis: "", notiz: "", geaendert_am: "" }],
    berichte: [...grund().berichte, { id: "bp", termin_id: "t1", art: "probe", von: "10:00", bis: "14:00", geprobt: "", abwesend: [], punkte: [], geaendert_am: "" }],
  };
  const basis = senden(a);
  const team = senden({ ...a, personen: a.personen.filter((p) => p.id !== "max"), termine: a.termine.filter((t) => t.id !== "t1") });
  const r = T.zusammenfuehren(a, basis, team);
  assert.equal(finde(r.daten, "personen", "max").archiviert, true);
  assert.equal(finde(r.daten, "termine", "t1").status, "abgesagt");
  assert.deepEqual(r.hinweise.map((h) => [h.art, h.id, h.gruende]), [["archiviert", "t1", ["1 Probenbericht"]], ["archiviert", "max", ["1 Honorar"]]]);
  assert.equal(r.senden, true);
  assert.ok(finde(r.daten, "berichte", "bp"), "Probenbericht bleibt");
});

test("Ich gelöscht + Team geändert -> zurück; Team gelöscht + ich geändert -> bleibt", () => {
  const a = grund();
  const basis = senden(a);
  const hier = aendern({ ...a, termine: a.termine.filter((t) => t.id !== "t1") }, "personen", "kim", (p) => ({ ...p, rufname: "Kimi" }));
  const team = senden(aendern({ ...a, personen: a.personen.filter((p) => p.id !== "kim") }, "termine", "t1", (t) => ({ ...t, titel: "Wichtig" })));
  const r = T.zusammenfuehren(hier, basis, team);
  assert.equal(finde(r.daten, "termine", "t1").titel, "Wichtig");
  assert.equal(finde(r.daten, "personen", "kim").rufname, "Kimi");
  assert.deepEqual(r.hinweise.map((h) => h.art).sort(), ["behalten", "wiederhergestellt"]);
});

test("Fest -> Entwurf beim Team ist keine Löschung", () => {
  const a = grund();
  const basis = senden(a);
  const team = senden(aendern(a, "termine", "t1", (t) => ({ ...t, status: "entwurf" })));
  const r = T.zusammenfuehren(a, basis, team);
  assert.equal(r.daten.termine.filter((t) => t.id === "t1").length, 1);
  assert.equal(finde(r.daten, "termine", "t1").status, "entwurf");
  assert.deepEqual(r.hinweise, [{ art: "geaendert", liste: "termine", id: "t1" }]);
});

test("Probenberichte bleiben unberührt, Abendberichte kommen vom Team", () => {
  const a = { ...grund(), berichte: [{ id: "bp", termin_id: "t1", art: "probe", von: "", bis: "", geprobt: "geheim", abwesend: [], punkte: [], geaendert_am: "" }] };
  const basis = senden(a);
  const team = senden({ ...a, berichte: [grund().berichte[0]] }); // Team hat einen Abendbericht, keinen Probenbericht
  const r = T.zusammenfuehren(a, basis, team);
  assert.equal(finde(r.daten, "berichte", "bp").geprobt, "geheim");
  assert.equal(finde(r.daten, "berichte", "ba").zuschauer, 80);
});

test("Regeln der Organisation kommen vom Team – der Name bleibt je Computer", () => {
  const a = grund();
  const basis = senden(a);
  const team = senden({ ...a, name: "Neuer Name", regeln: { ...a.regeln, ruhezeit_h: 12 } });
  const r = T.zusammenfuehren(a, basis, team);
  assert.equal(r.daten.name, "Freie Bühne", "Name ist nicht geteilt");
  assert.equal(r.daten.regeln.ruhezeit_h, 12);
});

test("Zwei Rechner wechseln sich ab und landen beim selben Stand – ohne Hin und Her", () => {
  const start = grund();
  let server = senden(start);
  let a = { daten: start, basis: server };
  let b = T.ausTeam(server, "2027-01-02T00:00:00.000Z", "0.3.0");
  b = { daten: b.daten, basis: b.basis };
  assert.ok(gleicherStand(a.daten, b.daten), "B ist nach dem Beitreten gleich");

  // A ändert t1 und Lea, B ändert max und legt einen Termin an, beide ändern t2.
  a.daten = aendern(aendern(a.daten, "termine", "t1", (t) => ({ ...t, von: "08:00" })), "personen", "lea", (p) => ({ ...p, rufname: "Leah" }));
  a.daten = aendern(a.daten, "termine", "t2", (t) => ({ ...t, titel: "A war hier" }));
  b.daten = aendern(b.daten, "personen", "max", (p) => ({ ...p, name: "Maximilian" }));
  b.daten = normalisieren({ ...b.daten, termine: [...b.daten.termine, termin("tb", { titel: "von B" })] });
  b.daten = aendern(b.daten, "termine", "t2", (t) => ({ ...t, titel: "B war hier" }));

  // A sendet zuerst (Server war unverändert).
  server = senden(a.daten);
  a.basis = server;
  // B holt: übernimmt A, behält seins, Konflikt bei t2 (B gewinnt, weil B gleich sendet).
  let r = T.zusammenfuehren(b.daten, b.basis, server);
  assert.equal(r.konflikte.length, 1);
  b = { daten: r.daten, basis: r.basis };
  assert.equal(r.senden, true);
  server = senden(b.daten);
  b.basis = server;
  // A holt und hat jetzt alles.
  r = T.zusammenfuehren(a.daten, a.basis, server);
  assert.deepEqual(r.konflikte, []);
  assert.equal(r.senden, false);
  a = { daten: r.daten, basis: r.basis };
  assert.ok(gleicherStand(a.daten, b.daten), "beide gleich");
  assert.equal(finde(a.daten, "termine", "t2").titel, "B war hier");
  assert.equal(finde(a.daten, "personen", "max").name, "Maximilian");
  assert.equal(finde(b.daten, "personen", "lea").rufname, "Leah");
  // Noch eine Runde: nichts passiert mehr.
  for (const x of [a, b]) {
    const nochmal = T.zusammenfuehren(x.daten, x.basis, server);
    assert.equal(nochmal.senden, false);
    assert.deepEqual(nochmal.hinweise, []);
    assert.deepEqual(nochmal.konflikte, []);
  }
});

test("Beitreten: neue Organisation nur mit gemeinsamen Angaben", () => {
  const a = { ...grund(), honorare: [{ id: "h", person_id: "lea", produktion_id: "p", posten: [], notiz: "GEHEIM" }] };
  const r = T.ausTeam(senden(a), "2027-01-02T00:00:00.000Z", "0.3.0", "Mein Name");
  assert.equal(r.daten.name, "Mein Name", "Name wählt man beim Beitreten selbst");
  assert.equal(r.daten.honorare.length, 0);
  assert.ok(!JSON.stringify(r.daten).includes("GEHEIM") && !JSON.stringify(r.daten).includes("SERIE-NOTIZ"));
  assert.equal(r.daten.termine.length, 4);
  assert.equal(r.senden, false);
});

test("Ohne gemeinsamen Ausgangsstand wird nichts zusammengeführt", () => {
  const a = grund();
  assert.throws(() => T.zusammenfuehren(a, null, senden(a)), /Ausgangsstand/);
  assert.throws(() => T.zusammenfuehren(a, senden(a), null), /unvollständig/);
});

test("Löscht das Team eine Person, die hier gerade eingetragen wurde, bleibt sie", () => {
  const a = grund();
  const basis = senden(a);
  const hier = aendern(a, "termine", "t1", (t) => ({ ...t, beteiligte: [...t.beteiligte, { typ: "person", person_id: "kim" }] }));
  const team = senden({ ...a, personen: a.personen.filter((p) => p.id !== "kim") });
  const r = T.zusammenfuehren(hier, basis, team);
  assert.ok(finde(r.daten, "personen", "kim"), "Kim bleibt");
  assert.deepEqual(r.hinweise, [{ art: "behalten", liste: "personen", id: "kim", gruende: ["1 Termin"] }]);
  assert.equal(r.senden, true);
});

test("Löscht das Team einen Abend, dessen Bericht ich gerade geändert habe, bleiben beide", () => {
  const a = grund();
  const basis = senden(a);
  const hier = aendern(a, "berichte", "ba", (b) => ({ ...b, zuschauer: 99 }));
  const team = senden({ ...a, termine: a.termine.filter((t) => t.id !== "v1"), berichte: [] });
  const r = T.zusammenfuehren(hier, basis, team);
  assert.equal(finde(r.daten, "berichte", "ba").zuschauer, 99);
  assert.ok(finde(r.daten, "termine", "v1"), "Abend bleibt, sonst zeigte der Bericht ins Leere");
});

test("Zwei Abendberichte zum selben Abend: beide Rechner behalten denselben, der andere kommt als Hinweis", () => {
  const a = grund();
  const basis = senden(a);
  const ohne = { ...a, berichte: [] };
  const basis0 = senden(ohne);
  const meiner = { ...ohne, berichte: [{ ...a.berichte[0], id: "bz", zuschauer: 50 }] };
  const team = senden({ ...ohne, berichte: [{ ...a.berichte[0], id: "bb", zuschauer: 60 }] });
  const r = T.zusammenfuehren(meiner, basis0, team);
  assert.deepEqual(r.daten.berichte.map((b) => [b.id, b.zuschauer]), [["bb", 60]]);
  const h = r.hinweise.find((x) => x.art === "doppelt");
  assert.equal(h.id, "bz");
  assert.equal(h.inhalt.zuschauer, 50);
  // Der andere Rechner entscheidet genauso.
  const r2 = T.zusammenfuehren({ ...ohne, berichte: [{ ...a.berichte[0], id: "bb", zuschauer: 60 }] }, basis0, senden(meiner));
  assert.deepEqual(r2.daten.berichte.map((b) => b.id), ["bb"]);
  assert.ok(basis);
});

test("Zwei Termine für denselben Serientag: der zweite wird ein einzelner Termin", () => {
  const a = grund();
  const basis = senden(a);
  const team = senden(normalisieren({ ...a, termine: [...a.termine, termin("t0", { serie: { id: "se", tag: "2027-01-12" } })] }));
  const r = T.zusammenfuehren(a, basis, team);
  assert.equal(finde(r.daten, "termine", "t0").serie?.id, "se");
  assert.equal(finde(r.daten, "termine", "t2").serie, null);
  assert.deepEqual(r.hinweise.find((h) => h.art === "einzeln"), { art: "einzeln", liste: "termine", id: "t2" });
});

test("Beide ändern dieselbe Person: neue Sperrtermine von beiden bleiben", () => {
  const a = grund();
  const basis = senden(a);
  const sperre = (id, tag) => ({ id, von_datum: tag, bis_datum: tag, ganztags: true, von: "", bis: "", grund: "" });
  const hier = aendern(a, "personen", "lea", (p) => ({ ...p, kontakt: { ...p.kontakt, telefon: "999" }, sperrtermine: [sperre("s-mein", "2027-02-01")] }));
  const team = senden(aendern(a, "personen", "lea", (p) => ({ ...p, sperrtermine: [sperre("s-team", "2027-02-02")] })));
  const r = T.zusammenfuehren(hier, basis, team);
  const lea = finde(r.daten, "personen", "lea");
  assert.equal(lea.kontakt.telefon, "999");
  assert.deepEqual(lea.sperrtermine.map((s) => s.id), ["s-mein", "s-team"]);
  assert.equal(r.konflikte.length, 1, "Telefon weicht noch ab");
});

test("Entfernt das Team einen Raum mit Terminen hier, kommt er archiviert zurück", () => {
  const a = grund();
  const basis = senden(a);
  const team = senden(aendern(a, "spielstaetten", "s1", (s) => ({ ...s, raeume: [] })));
  const r = T.zusammenfuehren(a, basis, team);
  const raum = finde(r.daten, "spielstaetten", "s1").raeume.find((x) => x.id === "r1");
  assert.equal(raum.archiviert, true);
  assert.equal(r.senden, true);
});

test("Neuere Paket-Version oder unvollständiger Team-Stand: nichts übernehmen", () => {
  const a = grund();
  const p3 = st.stufe3Paket(a);
  const p2 = st.stufe2Paket(a);
  assert.throws(() => st.ausPaketen({ ...p3, version: st.PAKET_VERSION + 1 }, p2), /neueren Dispo/);
  const team = senden(a);
  const { termine, ...rest } = team.listen;
  assert.throws(() => T.zusammenfuehren(a, team, { ...team, listen: rest }), /unvollständig/);
  assert.ok(termine);
});

test("Ein Stufe-2-Teil kann keine Stufe-3-Felder desselben Eintrags überschreiben", () => {
  const a = grund();
  const p3 = st.stufe3Paket(a);
  const p2 = st.stufe2Paket(a);
  p2.personen[0].rufname = "GEFÄLSCHT";
  p2.termine.push({ ...p3.termine[0], titel: "GEFÄLSCHT" }); // fester Termin im falschen Teil
  const s = JSON.stringify(st.ausPaketen(p3, p2));
  assert.ok(!s.includes("GEFÄLSCHT"));
});

test("Serie auf einem beigetretenen Rechner: Tage gelten nicht als „eigens geändert“", () => {
  const b = T.ausTeam(senden(grund()), "2027-01-02T00:00:00.000Z", "0.3.0").daten;
  const t2 = finde(b, "termine", "t2");
  assert.deepEqual(abweichungen(b, { ...t2, titel: "Serie" }).filter((x) => x === "Notiz"), []);
  assert.deepEqual(abweichungen(b, { ...t2, titel: "Serie", notiz: "" }).filter((x) => x === "Notiz"), []);
});

console.log(`  ${n} Tests grün`);
