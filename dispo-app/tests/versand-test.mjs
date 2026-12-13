// Tests für „Pläne verschicken“ (src/lib/versand.js). Start: node tests/versand-test.mjs
import assert from "node:assert/strict";
import * as v from "../src/lib/versand.js";
import * as a from "../src/lib/ausgabe.js";
import { neueOrganisation } from "../src/lib/dispo.js";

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

const GEHEIM = "GEHEIM-XYZ";
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00.000Z", "0.2.0");
  const P = (id, rufname, abteilungen, email, extra = {}) => ({ id, rufname, name: `${rufname} ${GEHEIM}-name`, abteilungen, kontakt: { email, telefon: `${GEHEIM}-tel` }, sperrtermine: [], archiviert: false, ...extra });
  d.personen = [
    P("lea", "Lea", ["Ensemble"], "lea@example.org"),
    P("kim", "Kim", ["Ensemble"], ""),
    P("ben", "Ben", ["Technik"], "ben@example.org"),
    P("ute", "Ute", ["Technik"], "ute@example"), // unvollständig
    P("ole", "Ole", ["Ensemble"], "ole@example.org", { archiviert: true }),
    P("eva", "Eva", ["Kostüm"], "LEA@example.org"), // gleiche Adresse wie Lea
  ];
  d.spielstaetten = [{ id: "s1", name: "Halle Nord", raeume: [{ id: "r1", name: "Probebühne 2" }] }];
  d.produktionen = [
    { id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: "Ina", person_id: "lea" }, { id: "b2", rolle: "Ole", person_id: "ole" }, { id: "b3", art: "aufgabe", rolle: "Licht", person_id: "ben" }], gruppen: [] },
    { id: "q", titel: "Leer", besetzung: [{ id: "c1", rolle: "X", person_id: "ole" }], gruppen: [] },
  ];
  const T = (id, datum, extra = {}) => ({ id, art: "probe", titel: "", datum, von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status: "fest", beteiligte: [{ typ: "besetzung", produktion_id: "p" }], hinweis: "", notiz: `${GEHEIM}-notiz`, serie: null, ...extra });
  d.termine = [
    T("a", "2027-01-12"),
    T("b", "2027-01-13", { beteiligte: [{ typ: "person", person_id: "kim" }], produktion_id: null }),
    T("c", "2027-01-14", { status: "entwurf", beteiligte: [{ typ: "abteilung", abteilung: "Kostüm" }] }),
    T("d", "2027-01-15", { status: "abgesagt", beteiligte: [{ typ: "person", person_id: "ute" }] }),
    T("e", "2027-01-19", { beteiligte: [{ typ: "abteilung", abteilung: "Technik" }] }), // nächste Woche
  ];
  return d;
}
const JETZT = "2027-01-11T09:30:00.000Z";

console.log("versand.js");

test("Zeitraum: Tag = der Tag, Woche = Montag bis Sonntag", () => {
  assert.deepEqual(v.zeitraum("tag", "2027-01-13"), { von: "2027-01-13", bis: "2027-01-13", schluessel: "2027-01-13" });
  assert.deepEqual(v.zeitraum("woche", "2027-01-13"), { von: "2027-01-11", bis: "2027-01-17", schluessel: "2027-01-11" });
  assert.throws(() => v.zeitraum("monat", "2027-01-13"));
  assert.throws(() => v.zeitraum("tag", "2027-02-30"));
});

test("Vorschlag Tag: Beteiligte des Tages, ohne Archivierte", () => {
  assert.deepEqual(v.vorschlag(beispiel(), "tag", "2027-01-12"), ["ben", "lea"]); // Ole archiviert
  assert.deepEqual(v.vorschlag(beispiel(), "tag", "2027-01-13"), ["kim"]);
});

test("Vorschlag Woche: wie das Blatt – Abgesagte ja, Entwürfe nur auf Wunsch, nächste Woche nicht", () => {
  const d = beispiel();
  assert.deepEqual(v.vorschlag(d, "woche", "2027-01-11"), ["ben", "kim", "lea", "ute"]);
  assert.deepEqual(v.vorschlag(d, "woche", "2027-01-11", { entwuerfe: true, abgesagte: true }), ["ben", "eva", "kim", "lea", "ute"]);
  assert.deepEqual(v.vorschlag(d, "woche", "2027-01-11", { entwuerfe: false, abgesagte: false }), ["ben", "kim", "lea"]);
});

test("Schnellwahl: Ganzes Haus, Abteilung, Produktion", () => {
  const d = beispiel();
  assert.deepEqual(v.schnellwahl(d, { art: "haus" }), ["ben", "eva", "kim", "lea", "ute"]);
  assert.deepEqual(v.schnellwahl(d, { art: "abteilung", wert: "Technik" }), ["ben", "ute"]);
  assert.deepEqual(v.schnellwahl(d, { art: "produktion", wert: "p" }), ["ben", "lea"]);
  assert.throws(() => v.schnellwahl(d, { art: "alles" }));
  const o = v.schnellwahlOptionen(d);
  assert.deepEqual(o.abteilungen, ["Ensemble", "Kostüm", "Technik"]);
  assert.deepEqual(o.produktionen, [{ id: "p", titel: "Salz im Wind" }]); // „Leer“ hat nur Archivierte
});

test("Empfänger: mit/ohne Adresse, kaputte Adresse, gleiche Adresse nur einmal", () => {
  const e = v.empfaenger(beispiel(), ["lea", "kim", "ute", "ole", "eva", "ben"]);
  assert.deepEqual(e.mit.map((x) => x.id), ["ben", "eva", "lea"]);
  // Eva hat Leas Adresse (andere Schreibweise): im Mail-Kopf nur einmal.
  assert.deepEqual(v.adressen(e.mit), ["ben@example.org", "LEA@example.org"]);
  assert.deepEqual(e.ohne, [
    { id: "kim", rufname: "Kim", grund: "keine Mailadresse" },
    { id: "ute", rufname: "Ute", grund: "Mailadresse unvollständig oder mit Sonderzeichen" },
  ]);
  assert.equal(v.adressenText(e.mit), "ben@example.org, LEA@example.org");
  assert.ok(v.mailLink(e.mit, "x", "y").url.startsWith("mailto:?bcc=ben%40example.org,LEA%40example.org&"));
});

test("Mailadresse: nichts, womit man Felder einschleusen kann", () => {
  for (const gut of ["a@b.de", "vor.name+dispo@theater-x.example.org"]) assert.ok(v.mailOk(gut), gut);
  for (const schlecht of ["", "a@b", "a b@c.de", "a@b.de\r\nBcc: x@y.de", "a@b.de,c@d.de", "a@b.de;c@d.de", "<a@b.de>", '"a"@b.de', "a@@b.de", "a@b..de", ".a@b.de", "a@b.de\u0000", "jürgen@b.de", "a@bühne.de", null, 42])
    assert.ok(!v.mailOk(schlecht), String(schlecht));
});

test("Betreff: eine Zeile, Steuerzeichen weg, gekürzt", () => {
  assert.equal(v.betreffSauber("Woche\r\nBcc: boese@x.de"), "Woche Bcc: boese@x.de");
  assert.equal(v.betreffSauber("a\u2028b\tc"), "a b c");
  assert.equal(v.betreffSauber("x".repeat(500)).length, v.BETREFF_MAX);
  assert.equal(v.betreffVorschlag(beispiel(), "woche", "2027-01-13"), "Wochendispo KW 2 (11.–17. Januar 2027) – Freie Bühne");
  assert.equal(v.betreffVorschlag(beispiel(), "tag", "2027-01-13"), "Tagesdispo Mittwoch, 13.01.2027 – Freie Bühne");
});

test("Text: Zeilen bleiben, Steuerzeichen weg; Entwurf-Satz und Warnung nur mit Entwürfen", () => {
  assert.equal(v.textSauber("a\r\nb\rc\u0007d\te"), "a\nb\ncd\te");
  const ohne = v.textVorschlag(beispiel(), "woche", "2027-01-13");
  const mit = v.textVorschlag(beispiel(), "woche", "2027-01-13", { entwuerfe: true, abgesagte: true });
  assert.ok(ohne.includes("Wochendispo für KW 2") && ohne.endsWith("Freie Bühne") && !ohne.includes("Entwurf"));
  assert.ok(mit.includes("noch nicht fest"));
  assert.equal(v.entwurfWarnung({ entwuerfe: false }), "");
  assert.ok(v.entwurfWarnung({ entwuerfe: true }).includes("alle Empfänger"));
});

test("Weg je Mail-Programm; gemerkte Wahl gilt vor der Vermutung", () => {
  assert.deepEqual(v.mailWeg({ system: "windows", eml: "ThunderbirdEML", mailto: "Thunderbird.Url.mailto" }), { weg: "entwurf", programm: "Thunderbird", getestet: true });
  assert.equal(v.mailWeg({ system: "windows", eml: "Outlook.File.eml.15" }).weg, "entwurf");
  assert.equal(v.mailWeg({ system: "windows", eml: "AppXq0fevzme2pys62n3e0fbqa7peapykr8v" }).weg, "ersatz");
  assert.equal(v.mailWeg({ system: "windows", eml: "" }).weg, "ersatz");
  assert.equal(v.mailWeg({ system: "macos", eml: "" }).weg, "entwurf");
  assert.equal(v.mailWeg(null).weg, "ersatz");
  assert.equal(v.mailWeg({ system: "windows", eml: "ThunderbirdEML" }, "ersatz").weg, "ersatz");
  assert.equal(v.mailWeg({ system: "windows", eml: "" }, "entwurf").weg, "entwurf");
  assert.equal(v.mailWeg({ system: "windows", eml: "" }, "quatsch").weg, "ersatz");
});

test("Mail-Link: Bcc + kodiert; zu lang -> ohne Adressen", () => {
  const mit = [{ email: "a@example.org" }, { email: "b@example.org" }];
  const k = v.mailLink(mit, "Wochendispo & Co", "Zeile 1\nZeile 2 ?=&");
  assert.ok(k.mitAdressen);
  assert.ok(k.url.startsWith("mailto:?bcc=a%40example.org,b%40example.org&subject=Wochendispo%20%26%20Co&body="));
  assert.ok(k.url.includes("Zeile%201%0D%0AZeile%202%20%3F%3D%26"));
  assert.ok(!/[\r\n]/.test(k.url));
  const viele = Array.from({ length: 100 }, (_, i) => ({ email: `probe${i}@example.org` }));
  const lang = v.mailLink(viele, "Woche", "Hallo");
  assert.ok(!lang.mitAdressen && !lang.url.includes("bcc=") && lang.url.length <= v.MAILTO_MAX);
  const dreissig = v.mailLink(viele.slice(0, 30), "Woche", "Hallo");
  assert.ok(dreissig.mitAdressen, "30 Adressen passen (Probe S0)");
  assert.ok(!dreissig.textGekuerzt);
});

test("Mail-Link: sehr langer Text mit Umlauten wird gekürzt, bleibt unter der Grenze und gültig", () => {
  const lang = v.mailLink([{ email: "a@example.org" }], "Woche", "Grüße äöü ß „x“ ".repeat(300));
  assert.ok(!lang.mitAdressen && lang.textGekuerzt);
  assert.ok(lang.url.length <= v.MAILTO_MAX, `zu lang: ${lang.url.length}`);
  assert.ok(lang.url.length > v.MAILTO_MAX - 20, "nicht unnötig stark gekürzt");
  assert.doesNotThrow(() => decodeURIComponent(lang.url)); // kein halber Umlaut
});

test("Vorschlag: Abendspielleitung bekommt das Blatt, auch wenn sie nicht unter Beteiligte steht", () => {
  const d = beispiel();
  d.termine.push({ ...d.termine[0], id: "v", art: "vorstellung", datum: "2027-01-16", beteiligte: [], abendspielleitung_id: "kim" });
  assert.deepEqual(v.vorschlag(d, "tag", "2027-01-16"), ["kim"]);
});

test("Fingerabdruck: gleich bei anderem Stand-Datum, anders bei geändertem Termin", async () => {
  const d = beispiel();
  const f1 = await v.fingerabdruck(a.wochenDispo(d, "2027-01-11", a.OPTIONEN_STANDARD, { stand: "2027-01-08" }));
  const f2 = await v.fingerabdruck(a.wochenDispo(d, "2027-01-11", a.OPTIONEN_STANDARD, { stand: "2027-01-10" }));
  assert.match(f1, /^[0-9a-f]{64}$/);
  assert.equal(f1, f2);
  // Gestaltung (Spaltentitel/-breiten, Überschrift) zählt nicht – nur die Zeilen.
  const umgestaltet = a.wochenDispo(d, "2027-01-11", a.OPTIONEN_STANDARD, { stand: "2027-01-10" });
  for (const b of umgestaltet.dok.bloecke) if (b.art === "tabelle") b.spalten = b.spalten.map((s) => ({ ...s, titel: s.titel.toUpperCase(), breite: 1 }));
  umgestaltet.dok.bloecke[0].text = "Neue Überschrift";
  assert.equal(await v.fingerabdruck(umgestaltet), f1);
  d.termine[0].von = "11:00";
  const f3 = await v.fingerabdruck(a.wochenDispo(d, "2027-01-11", a.OPTIONEN_STANDARD, { stand: "2027-01-10" }));
  assert.notEqual(f1, f3);
});

test("Vermerk: nie Adressen, Betreff oder Text (Wächter); verschickt nur einmal", async () => {
  const d = beispiel();
  const ergebnis = a.wochenDispo(d, "2027-01-11", a.OPTIONEN_STANDARD, { stand: "2027-01-10" });
  const fp = await v.fingerabdruck(ergebnis);
  const e = v.empfaenger(d, v.vorschlag(d, "woche", "2027-01-13"));
  const m = v.vermerk({ art: "woche", datum: "2027-01-13", fingerabdruck: fp, empfaenger: e.mit.map((x) => x.id), ohne: e.ohne.map((x) => x.id), weg: "mail", jetzt: JETZT, id: "vs1" });
  assert.equal(m.datum, "2027-01-11");
  assert.deepEqual(m.empfaenger, ["ben", "lea"]); // Eva ist in dieser Woche nicht beteiligt
  assert.deepEqual(m.ohne_adresse, ["kim", "ute"]);
  assert.equal(m.verschickt_am, null);
  const s = JSON.stringify(m);
  assert.ok(!s.includes("@"), "Adresse im Vermerk");
  assert.ok(!s.includes(GEHEIM) && !s.includes("Wochendispo") && !s.includes("Hallo"), "Betreff/Text/Geheimes im Vermerk");
  assert.deepEqual(Object.keys(m).sort(), ["art", "datum", "empfaenger", "fingerabdruck", "gruppen", "id", "ohne_adresse", "optionen", "verschickt_am", "vorbereitet_am", "weg"]);
  const x = v.alsVerschickt(m, "2027-01-11T10:00:00.000Z");
  assert.equal(v.alsVerschickt(x, "2027-01-12T10:00:00.000Z").verschickt_am, "2027-01-11T10:00:00.000Z");
  assert.throws(() => v.vermerk({ art: "woche", datum: "2027-01-13", fingerabdruck: fp, empfaenger: [], weg: "fax", jetzt: JETZT }));
  assert.throws(() => v.vermerk({ art: "woche", datum: "2027-01-13", fingerabdruck: "kurz", empfaenger: [], weg: "mail", jetzt: JETZT }));
});

test("Zustand: nie / vorbereitet / verschickt / seitdem geändert; jüngster Vermerk zählt", () => {
  const fp = "a".repeat(64);
  const alt = v.vermerk({ art: "woche", datum: "2027-01-12", fingerabdruck: fp, empfaenger: ["lea"], weg: "mail", jetzt: "2027-01-10T08:00:00.000Z", id: "1" });
  const neu = v.vermerk({ art: "woche", datum: "2027-01-14", fingerabdruck: fp, empfaenger: ["lea", "ben"], weg: "mail", jetzt: "2027-01-11T08:00:00.000Z", id: "2" });
  const tag = v.vermerk({ art: "tag", datum: "2027-01-12", fingerabdruck: fp, empfaenger: ["lea"], weg: "pdf", jetzt: "2027-01-12T08:00:00.000Z", id: "3" });
  const liste = [alt, neu, tag];
  assert.equal(v.letzterVermerk(liste, "woche", "2027-01-17").id, "2");
  assert.equal(v.letzterVermerk(liste, "tag", "2027-01-12").id, "3");
  assert.equal(v.letzterVermerk(liste, "tag", "2027-01-13"), null);
  assert.equal(v.vermerkZustand(null, fp).zustand, "nie");
  assert.equal(v.vermerkZustand(neu, fp).zustand, "vorbereitet");
  assert.ok(v.vermerkZustand(neu, fp).text.includes("an 2 Personen"));
  const raus = v.alsVerschickt(neu, "2027-01-11T09:00:00.000Z");
  assert.equal(v.vermerkZustand(raus, fp).zustand, "verschickt");
  assert.equal(v.vermerkZustand(raus, "b".repeat(64)).zustand, "geaendert");
  assert.ok(v.vermerkZustand(raus, "b".repeat(64)).text.endsWith("Seitdem geändert."));
});

test("Fenster-Auswahl: Schnellwahl-Liste, Vorschlag/Haus/Niemand, Wechsel des Blatts", () => {
  const d = beispiel();
  const liste = v.schnellwahlListe(d);
  const schl = liste.map((x) => x.schluessel);
  assert.equal(schl[0], "vorschlag");
  assert.ok(schl.includes("haus") && schl.includes("abteilung:Technik") && schl.includes("produktion:p"));
  assert.ok(!schl.includes("produktion:q"), "Produktion nur mit Archivierten nicht anbieten");
  assert.equal(schl.at(-1), "niemand");
  const opt = a.OPTIONEN_STANDARD;
  assert.deepEqual(v.auswahlFuer(d, null, "woche", "2027-01-13", opt), v.vorschlag(d, "woche", "2027-01-13", opt));
  assert.deepEqual(v.auswahlFuer(d, { art: "niemand" }, "woche", "2027-01-13", opt), []);
  assert.ok(!v.auswahlFuer(d, { art: "haus" }, "woche", "2027-01-13", opt).includes("ole"));
  // Schnellwahl gilt weiter, ohne Hinweis
  const haus = v.auswahlNachWechsel(d, { art: "haus" }, "tag", "2027-01-12", opt);
  assert.equal(haus.hinweis, "");
  assert.deepEqual(haus.quelle, { art: "haus" });
  // Häkchen von Hand: zurück zum Vorschlag des NEUEN Blatts, mit Hinweis
  const hand = v.auswahlNachWechsel(d, null, "tag", "2027-01-13", opt);
  assert.deepEqual(hand.ids, v.vorschlag(d, "tag", "2027-01-13", opt));
  assert.deepEqual(hand.quelle, { art: "vorschlag" });
  assert.ok(hand.hinweis.length > 0);
});

test("Mail-Weg merken: nur dieser Rechner, nur Weg + Programm, gilt nur fürs selbe Programm", () => {
  const ablage = new Map();
  const speicher = { getItem: (k) => ablage.get(k) ?? null, setItem: (k, x) => ablage.set(k, String(x)), removeItem: (k) => ablage.delete(k) };
  const tb = { system: "windows", eml: "Thunderbird.Url.mailto", mailto: "" };
  const neuOutlook = { system: "windows", eml: "AppXabc", mailto: "" };
  assert.equal(v.wegLesen(speicher), null);
  v.wegMerken(speicher, "ersatz", tb);
  assert.deepEqual(v.wegLesen(speicher), { weg: "ersatz", eml: "Thunderbird.Url.mailto" });
  assert.equal(v.gemerkterWeg(v.wegLesen(speicher), tb), "ersatz");
  assert.equal(v.gemerkterWeg(v.wegLesen(speicher), neuOutlook), null, "anderes Programm: neu fragen");
  assert.equal(v.mailWeg(tb, v.gemerkterWeg(v.wegLesen(speicher), tb)).weg, "ersatz");
  assert.ok(!ablage.get(v.WEG_SPEICHER).includes("@"), "nie Adressen");
  assert.throws(() => v.wegMerken(speicher, "fax", tb));
  v.wegVergessen(speicher);
  assert.equal(v.wegLesen(speicher), null);
  ablage.set(v.WEG_SPEICHER, "{kaputt");
  assert.equal(v.wegLesen(speicher), null);
  ablage.set(v.WEG_SPEICHER, JSON.stringify({ weg: "fax", eml: "" }));
  assert.equal(v.wegLesen(speicher), null);
  // Speicher gesperrt (z. B. privat): kein Absturz
  const gesperrt = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
  assert.equal(v.wegLesen(gesperrt), null);
  v.wegMerken(gesperrt, "entwurf", tb);
  v.wegVergessen(gesperrt);
  assert.equal(v.wegLesen(null), null);
});

await Promise.all(warten);
console.log(`  ${n} Tests bestanden`);
