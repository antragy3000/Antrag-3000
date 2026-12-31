// Tests für das Probeplan-Blatt (src/lib/probeplanPdf.js) und das
// Verschicken als Art „probeplan“ (versand.js). Start: npm test
import assert from "node:assert/strict";
import * as pdf from "../src/lib/probeplanPdf.js";
import * as v from "../src/lib/versand.js";
import * as t from "../src/lib/termine.js";
import { OPTIONEN_STANDARD } from "../src/lib/ausgabe.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const warten = [];
const test = (titel, fn) => {
  const r = fn();
  const fertig = () => {
    n++;
    console.log("  ✓ " + titel);
  };
  if (r?.then) warten.push(r.then(fertig));
  else fertig();
};
console.log("probeplanPdf.js");

const GEHEIM = "GEHEIM-XYZ";
const P = (id, rufname, extra = {}) => ({
  id,
  rufname,
  name: `${rufname} ${GEHEIM}-name`,
  abteilungen: [],
  kontakt: { email: `${id}@example.org`, telefon: `${GEHEIM}-tel` },
  sperrtermine: [{ id: `sp-${id}`, von_datum: "2027-01-18", bis_datum: "2027-01-18", ganztags: false, von: "10:00", bis: "11:00", grund: `${GEHEIM}-grund`, weich: false }],
  archiviert: false,
  ...extra,
});

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-12-11T10:00:00Z", "0.2.0");
  d.personen = [P("ana", "Ana"), P("ben", "Ben"), P("cem", "Cem"), P("dora", "Dora"), P("kim", "Kim"), P("ole", "Ole", { archiviert: true }), P("rea", "Rea")];
  d.spielstaetten = [{ id: "s1", name: "Halle Nord", raeume: [{ id: "r1", name: "Probebühne 2" }] }];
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
        { id: "r6", art: "rolle", rolle: "Geist", person_id: "ole" },
      ],
      gruppen: [],
      szenen: [
        { id: "s3", name: "Szene 3 – Am Hafen", seiten: "", dauer_min: null, rollen: ["r1", "r2", "r3", "r4"] },
        { id: "s5", name: "Szene 5 – Kampf", seiten: "", dauer_min: null, rollen: ["r2", "r5"] },
      ],
    },
    { id: "q", titel: "Anderes Stück", besetzung: [{ id: "q1", art: "rolle", rolle: "X", person_id: "kim" }], gruppen: [], szenen: [] },
  ];
  const T = (id, datum, extra = {}) => ({ ...t.neuerTermin(id, datum, "p"), status: "fest", raum_id: "r1", notiz: `${GEHEIM}-terminnotiz`, ...extra });
  const leute = (...ids) => ids.map((person_id) => ({ typ: "person", person_id }));
  d.termine = [
    // Mo: Probe 10–14 mit Ana, Ben, Cem (nicht Dora – die kommt über Szene 5 dazu).
    T("pr1", "2027-01-18", { beteiligte: leute("ana", "ben", "cem"), hinweis: "Bitte pünktlich" }),
    // Di: Probe ohne Ablauf.
    T("pr2", "2027-01-19", { von: "11:00", bis: "15:00", beteiligte: leute("ana", "ben") }),
    // Mi: andere Produktion.
    T("andere", "2027-01-20", { produktion_id: "q", beteiligte: leute("kim") }),
    // Do: Entwurf, Fr: abgesagt (mit Ablauf), Sa: Vorstellung (kein Probenblatt).
    T("entw", "2027-01-21", { status: "entwurf", beteiligte: leute("rea") }),
    T("abg", "2027-01-22", { status: "abgesagt", beteiligte: leute("cem") }),
    T("v1", "2027-01-23", { art: "vorstellung", von: "19:30", bis: "21:00", beteiligte: leute("ana") }),
    // So: Nachtprobe 22–02.
    T("nacht", "2027-01-24", { von: "22:00", bis: "02:00", beteiligte: leute("ben") }),
  ];
  const B = (id, von, bis, extra = {}) => ({ id, art: "block", von, bis, szenen: [], inhalt: "", beteiligte: [], hinweis: "", notiz: `${GEHEIM}-blocknotiz`, ...extra });
  const plan = (id, terminId, probeVon, bloecke, ganz = []) => ({ id, termin_id: terminId, probe_von: probeVon, ganz, bloecke, freigegeben_am: null, geaendert_am: "2027-01-10T10:00:00Z" });
  d.probeplaene = [
    plan(
      "pl1",
      "pr1",
      "10:00",
      [
        B("b2", "10:30", "12:00", { szenen: ["s3"], inhalt: "Szene 3 stellen", hinweis: "mit Kostüm" }),
        B("b1", "10:00", "10:30", { inhalt: "Warm-up", beteiligte: leute("ana", "ben", "cem") }),
        { ...B("b3", "12:00", "12:45"), art: "pause" },
        B("b4", "12:45", "14:00", { szenen: ["s5"], inhalt: "Kampf" }),
      ],
      leute("kim"),
    ),
    plan("pl-abg", "abg", "10:00", [B("x1", "10:00", "11:00", { inhalt: "fällt aus", beteiligte: leute("cem") })]),
    plan("pl-n", "nacht", "22:00", [B("n2", "00:30", "02:00", { inhalt: "Nach Mitternacht" }), B("n1", "22:00", "23:00", { inhalt: "Vor Mitternacht", beteiligte: leute("ben") })]),
  ];
  return normalisieren(d);
}

const MONTAG = "2027-01-18";
const STAND = { stand: "2027-01-15" };
const zeilenVon = (e) => e.dok.bloecke.find((b) => b.art === "tabelle")?.zeilen ?? [];
const texte = (e) => zeilenVon(e).map((z) => z.zellen.join(" | "));

test("Blatt einer Produktion: Titel, nur ihre Proben (keine Vorstellung, kein Entwurf), Tage ohne Probe fehlen", () => {
  const e = pdf.probeplanBlatt(beispiel(), MONTAG, "p", undefined, STAND);
  assert.equal(e.dok.quer, true);
  assert.match(e.dok.bloecke[0].text, /^Probeplan KW 3 – Salz im Wind$/);
  assert.equal(e.name, "Probeplan 2027-KW03 Salz im Wind Freie Bühne");
  assert.equal(e.anzahl, 4); // pr1, pr2, abg, nacht
  const tage = zeilenVon(e).filter((z) => z.gruppe).map((z) => z.zellen[0]);
  assert.equal(tage.length, 4);
  assert.ok(!texte(e).some((s) => s.includes("Anderes Stück") || s.includes("Vorstellung") || s.includes("Entwurf")));
});

// Jede Probe beginnt mit einer Überschrift über die ganze Breite (Tag, Zeit, Ort).
const ueberschrift = (z, tag) => z.findIndex((s) => s.startsWith(tag));

test("Ablauf: Überschrift mit Hinweis, Blöcke (mit allen, die immer da sind), Anwesenheitszeiten", () => {
  const e = pdf.probeplanBlatt(beispiel(), MONTAG, "p", undefined, STAND);
  const z = texte(e);
  const i = ueberschrift(z, "Montag");
  // Die Probe ist eine Überschrift, keine Zeile mit „10:00–14:00“ in der Zeit-Spalte.
  assert.equal(z[i], "Montag, 18.01.2027 · Probe 10:00–14:00 · Probebühne 2 · Halle Nord · Hinweis: Bitte pünktlich");
  assert.equal(zeilenVon(e)[i].gruppe, true);
  // Keine eigene Zeile „die ganze Probe da“: Kim steht in jedem Block (Nutzer 12.12.2026).
  assert.ok(!z.some((s) => s.includes("Die ganze Probe da")));
  assert.equal(z[i + 1], "10:00–10:30 | Warm-up | Ana, Ben, Cem, Kim | ");
  assert.equal(z[i + 2], "10:30–12:00 | Szene 3 – Am Hafen\nSzene 3 stellen | Ana, Ben, Cem, Kim\nnoch offen: Bote („Szene 3 – Am Hafen“) | mit Kostüm");
  assert.equal(z[i + 3], "12:00–12:45 | Pause |  | ");
  assert.equal(z[i + 4], "12:45–14:00 | Szene 5 – Kampf\nKampf | Ben, Dora, Kim | ");
  // Ben ist durch seine Blöcke die ganze Zeit da, Kim steht bei „die ganze Probe da“.
  assert.equal(z[i + 5], " | Anwesenheitszeiten | 10:00–14:00 (ganze Probe): Ben, Kim\n10:00–12:00: Ana, Cem\n12:45–14:00: Dora | ");
});

test("Wer bei der Probe, aber in keinem Block ist, steht in jedem Block und ist die ganze Probe da", () => {
  const d = beispiel();
  d.termine.find((x) => x.id === "pr1").beteiligte.push({ typ: "person", person_id: "rea" });
  const z = texte(pdf.probeplanBlatt(d, MONTAG, "p", undefined, STAND));
  const i = ueberschrift(z, "Montag");
  assert.equal(z[i + 1], "10:00–10:30 | Warm-up | Ana, Ben, Cem, Kim, Rea | ");
  assert.equal(z[i + 3], "12:00–12:45 | Pause |  | ", "in der Pause steht niemand");
  const anw = z.find((s) => s.includes("| Anwesenheitszeiten |"));
  assert.ok(anw.includes("10:00–14:00 (ganze Probe): Ben, Kim, Rea"));
  assert.ok(!anw.includes("in keinem Block"));
});

test("Blöcke, aber niemand eingeteilt: alle in jedem Block, Anwesenheitszeiten = ganze Probe", () => {
  const d = beispiel();
  d.probeplaene.push({ id: "pl2", termin_id: "pr2", probe_von: "11:00", ganz: [], freigegeben_am: null, geaendert_am: "x", bloecke: [{ id: "k2", art: "block", von: "12:30", bis: "13:30", szenen: [], inhalt: "kampf2", beteiligte: [], hinweis: "", notiz: "" }] });
  const z = texte(pdf.probeplanBlatt(d, MONTAG, "p", undefined, STAND));
  const i = ueberschrift(z, "Dienstag");
  assert.equal(z[i + 1], "12:30–13:30 | kampf2 | Ana, Ben | ");
  // Sonst sähe es so aus, als kämen Ana und Ben erst um 12:30.
  assert.equal(z[i + 2], " | Anwesenheitszeiten | 11:00–15:00 (ganze Probe): Ana, Ben | ");
});

test("Probe ohne Ablauf: alle Beteiligten die ganze Probe", () => {
  const z = texte(pdf.probeplanBlatt(beispiel(), MONTAG, "p", undefined, STAND));
  const i = ueberschrift(z, "Dienstag");
  assert.equal(z[i], "Dienstag, 19.01.2027 · Probe 11:00–15:00 · Probebühne 2 · Halle Nord");
  assert.equal(z[i + 1], " | Noch kein Ablauf in Blöcken –\nalle die ganze Probe da | Ana, Ben | ");
});

test("Abgesagte Probe: ABGESAGT, ohne ihren Ablauf; ohne Häkchen gar nicht", () => {
  const z = texte(pdf.probeplanBlatt(beispiel(), MONTAG, "p", undefined, STAND));
  const i = ueberschrift(z, "Freitag");
  assert.match(z[i], /ABGESAGT – Probe 10:00–14:00/);
  assert.equal(z[i + 1], " | Fällt aus | Cem | ");
  assert.ok(!z.some((s) => s.includes("fällt aus |")), "Blöcke der abgesagten Probe fehlen");
  assert.ok(!z[i + 2].includes("|"));
  const ohne = texte(pdf.probeplanBlatt(beispiel(), MONTAG, "p", { entwuerfe: false, abgesagte: false }, STAND));
  assert.ok(!ohne.some((s) => s.includes("ABGESAGT")));
});

test("Entwürfe nur mit Häkchen, dann als „(Entwurf)“", () => {
  const z = texte(pdf.probeplanBlatt(beispiel(), MONTAG, "p", { entwuerfe: true, abgesagte: true }, STAND));
  assert.ok(z.some((s) => s.includes("(Entwurf) Probe 10:00–14:00")));
});

test("Über Mitternacht: der Block vor Mitternacht steht zuerst", () => {
  const z = texte(pdf.probeplanBlatt(beispiel(), MONTAG, "p", undefined, STAND));
  const i = ueberschrift(z, "Sonntag");
  assert.ok(z[i].includes("Probe 22:00–02:00 (+1 Tag)"));
  assert.ok(z[i + 1].startsWith("22:00–23:00 | Vor Mitternacht"));
  assert.ok(z[i + 2].startsWith("00:30–02:00 | Nach Mitternacht"));
});

test("Alle Produktionen: auch die andere, Titel sagt es", () => {
  const e = pdf.probeplanBlatt(beispiel(), MONTAG, null, undefined, STAND);
  assert.match(e.dok.bloecke[0].text, /– alle Produktionen$/);
  assert.ok(texte(e).some((s) => s.includes("Anderes Stück")));
});

test("Leere Woche: ein Satz statt Tabelle", () => {
  const e = pdf.probeplanBlatt(beispiel(), "2027-02-01", "p", undefined, STAND);
  assert.equal(e.anzahl, 0);
  assert.ok(e.dok.bloecke.some((b) => b.text === "In dieser Woche ist keine Probe geplant."));
});

test("Positiv-Liste: keine Notizen, Sperrgründe, Kontakte, vollen Namen auf dem Blatt", () => {
  const alles = JSON.stringify(pdf.probeplanBlatt(beispiel(), MONTAG, null, { entwuerfe: true, abgesagte: true }, STAND));
  assert.ok(!alles.includes(GEHEIM), "geheimer Text auf dem Blatt");
  assert.ok(!alles.includes("@example.org"));
  assert.ok(!alles.includes("Sperr"));
});

// ---- Verschicken (versand.js, Art „probeplan“) ---------------------------------------

test("Versand: Zeitraum wie die Woche, unbekannte Art weiter abgelehnt", () => {
  assert.deepEqual(v.zeitraum("probeplan", "2027-01-20"), { von: MONTAG, bis: "2027-01-24", schluessel: MONTAG });
  assert.throws(() => v.zeitraum("monat", "2027-01-20"));
});

test("Versand: Vorschlag = Beteiligte + alle aus Blöcken und „ganze Probe“, ohne Archivierte", () => {
  const d = beispiel();
  // Dora steht nur über Szene 5 im Ablauf, Kim nur bei „ganze Probe“.
  assert.deepEqual(v.vorschlag(d, "probeplan", MONTAG, { ...OPTIONEN_STANDARD, produktion_id: "p" }), ["ana", "ben", "cem", "dora", "kim"]);
  // Die Rea (nur im Entwurf) kommt erst mit Häkchen „Entwürfe“ dazu.
  assert.ok(v.vorschlag(d, "probeplan", MONTAG, { entwuerfe: true, abgesagte: true, produktion_id: "p" }).includes("rea"));
  // Alle Produktionen: auch Kim aus dem anderen Stück (ist schon drin) – Ole (archiviert) nie.
  assert.ok(!v.vorschlag(d, "probeplan", MONTAG, { ...OPTIONEN_STANDARD, produktion_id: null }).includes("ole"));
  // Tag und Woche bleiben, wie sie waren.
  assert.deepEqual(v.vorschlag(d, "tag", "2027-01-19"), ["ana", "ben"]);
});

test("Versand: Betreff und Text nennen Probeplan, Woche und Produktion", () => {
  const d = beispiel();
  const o = { ...OPTIONEN_STANDARD, produktion_id: "p" };
  assert.equal(v.betreffVorschlag(d, "probeplan", "2027-01-20", o), "Probeplan KW 3 (18.–24. Januar 2027) · Salz im Wind – Freie Bühne");
  const text = v.textVorschlag(d, "probeplan", "2027-01-20", o);
  assert.match(text, /anbei der Probeplan für KW 3 \(18\.–24\. Januar 2027\) – Salz im Wind\./);
  assert.ok(text.includes("Unter „Anwesenheitszeiten“ steht, wer wann da sein muss."));
  assert.ok(!text.includes("Abruf"));
  // Den Ablauf zeigt der persönliche Link noch nicht (erst PP9) – kein Verweis darauf.
  assert.ok(!/Link/.test(text));
  assert.match(v.textVorschlag(d, "woche", "2027-01-20"), /über euren Link/);
  assert.match(v.betreffVorschlag(d, "probeplan", "2027-01-20", { ...o, produktion_id: null }), /^Probeplan KW 3 \(18\.–24\. Januar 2027\) – Freie Bühne$/);
  assert.match(v.betreffVorschlag(d, "woche", "2027-01-20"), /^Wochendispo KW 3/);
});

test("Versand: Vermerk merkt sich die Produktion – zwei Stücke derselben Woche werden nicht verwechselt", () => {
  const fp = "a".repeat(64);
  const mk = (prod, jetzt) => v.vermerk({ art: "probeplan", datum: "2027-01-20", optionen: { ...OPTIONEN_STANDARD, produktion_id: prod }, fingerabdruck: fp, empfaenger: ["ana"], weg: "mail", jetzt, id: `v-${prod}` });
  const a = mk("p", "2027-01-15T10:00:00Z");
  const b = mk("q", "2027-01-16T10:00:00Z");
  assert.equal(a.optionen.produktion_id, "p");
  assert.equal(v.letzterVermerk([a, b], "probeplan", MONTAG, "p").id, "v-p");
  assert.equal(v.letzterVermerk([a, b], "probeplan", MONTAG, "q").id, "v-q");
  assert.equal(v.letzterVermerk([a, b], "probeplan", MONTAG, null), null);
  // Wochendispo-Vermerke bekommen kein Produktions-Feld.
  const w = v.vermerk({ art: "woche", datum: MONTAG, fingerabdruck: fp, empfaenger: [], weg: "pdf", jetzt: "x" });
  assert.deepEqual(Object.keys(w.optionen), ["entwuerfe", "abgesagte"]);
});

test("Fingerabdruck: eine Änderung am Ablauf ändert ihn, ein anderer Stand nicht", async () => {
  const d = beispiel();
  const vorher = await v.fingerabdruck(pdf.probeplanBlatt(d, MONTAG, "p", undefined, STAND));
  assert.equal(await v.fingerabdruck(pdf.probeplanBlatt(d, MONTAG, "p", undefined, { stand: "2027-01-17" })), vorher);
  d.probeplaene[0].bloecke[0].inhalt = "Szene 3 anders";
  assert.notEqual(await v.fingerabdruck(pdf.probeplanBlatt(d, MONTAG, "p", undefined, STAND)), vorher);
});

await Promise.all(warten);
console.log(`  ${n} Tests bestanden`);
