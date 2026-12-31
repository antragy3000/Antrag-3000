// Tests: Spielplan per Mail und Leute von außerhalb (H3c).
// Start: node tests/spielplanVersand-test.mjs
import assert from "node:assert/strict";
import * as g from "../src/lib/personengruppen.js";
import * as v from "../src/lib/versand.js";
import * as vl from "../src/lib/versandListe.js";
import * as sp from "../src/lib/spielplan.js";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("Spielplan verschicken, Leute von außerhalb");

const HEUTE = "2027-01-11";
const JETZT = "2027-01-11T08:00:00.000Z";
const VON = "2027-01-01";
const opt = (extra = {}) => ({ abgesagte: false, bis: "2027-03-31", ohne: [], ...extra });
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00.000Z", "0.2.0");
  const P = (id, rufname, email = `${id}@example.org`) => ({ id, rufname, name: "", abteilungen: ["Ensemble"], kontakt: { email, telefon: "" }, sperrtermine: [], archiviert: false });
  d.personen = [P("lea", "Lea"), P("kim", "Kim", ""), P("ben", "Ben")];
  d.zeitraeume = [{ id: "z1", name: "Winter", von: VON, bis: "2027-03-31", archiviert: false }];
  d.produktionen = ["p", "q"].map((id) => ({ id, titel: `Stück ${id}`, dauer_min: 90, pause_min: null, inhaltshinweise: [], ticketlink: "https://example.org/karten", besetzung: [], gruppen: [], archiviert: false }));
  d.spielstaetten = [{ id: "s1", name: "Halle Nord", adresse: "Nordweg 1", raeume: [{ id: "r1", name: "Saal", kapazitaet: 80, rollstuhl: 2, begleitung: 2, merkmale: ["hoeranlage"], archiviert: false }], barrierefrei: { merkmale: ["wc"], anfahrt: "Bus 5", kontakt: { name: "Info", telefon: "040", email: "bf@example.org" } }, vor_ort: {}, archiviert: false }];
  const T = (id, datum, extra = {}) => ({ id, art: "vorstellung", titel: "Premiere", datum, von: "19:30", bis: "21:00", produktion_id: "p", raum_id: "r1", status: "fest", beteiligte: [{ typ: "person", person_id: "lea" }], hinweis: "INTERN", notiz: "GEHEIM", serie: null, ...extra });
  d.termine = [T("a", "2027-01-20"), T("b", "2027-02-10", { produktion_id: "q", titel: "" }), T("e", "2027-02-11", { status: "entwurf" }), T("i", "2027-02-12", { oeffentlich: false })];
  d.personengruppen = [
    { id: "presse", name: "Presse", personen: ["kim", "ben"], versand: "einzeln", verteiler: "", fuer: "spielplan", externe: [{ name: "Anna Beispiel", email: "anna@zeitung.example" }, { name: "", email: "redaktion@radio.example" }] },
    { id: "freunde", name: "Freundeskreis", personen: [], versand: "verteiler", verteiler: "freunde@example.org", fuer: "spielplan", externe: [] },
    { id: "leitung", name: "Leitung", personen: ["lea"], versand: "einzeln", verteiler: "" },
  ];
  return d;
}
const abdruck = (d, o = opt(), von = VON) => v.fingerabdruck({ dok: sp.alsDok(sp.auswahlAuswerten(d, { von, ...o, ueberschrift: d.name }, HEUTE).modell) });
const verm = async (d, extra = {}) =>
  v.vermerk({ art: "spielplan", datum: VON, optionen: opt(), fingerabdruck: await abdruck(d), empfaenger: ["ben"], ohne: ["kim"], gruppen: ["freunde"], externe: [{ gruppe_id: "presse", zahl: 2, name: "Presse", adressen: ["x@y.de"] }], weg: "mail", jetzt: JETZT, id: "s1", ...extra });
const zustand = async (d, x, heute = HEUTE) => (await vl.standVon(d, x, heute)).zustand;

await test("Liste einfügen: alle üblichen Schreibweisen, doppelte einmal, Fehler mit Zeilennummer", () => {
  const r = g.externeLesen('Anna Beispiel <anna@zeitung.example>\n\n"Müller, Ben" <ben@radio.example>, Cem <cem@tv.example>\nDora Ohm, dora@blog.example\nemil@web.example\r\nANNA@zeitung.example\nfina@a.example; gabi@a.example\nHanna\thanna@a.example');
  assert.deepEqual(r.falsch, []);
  assert.deepEqual(r.externe, [
    { name: "Anna Beispiel", email: "anna@zeitung.example" },
    { name: "Müller, Ben", email: "ben@radio.example" },
    { name: "Cem", email: "cem@tv.example" },
    { name: "Dora Ohm", email: "dora@blog.example" },
    { name: "", email: "emil@web.example" },
    { name: "", email: "fina@a.example" },
    { name: "", email: "gabi@a.example" },
    { name: "Hanna", email: "hanna@a.example" },
  ]);
  const s = g.externeLesen("Anna\nben@ok.example\nCem <cem@>\nx@y@z.example");
  assert.equal(s.externe.length, 1);
  assert.deepEqual(s.falsch.map((x) => x.slice(0, 7)), ["Zeile 1", "Zeile 3", "Zeile 4"]);
  // Hin und zurück bleibt alles gleich; nichts kann eine zweite Adresse einschleusen.
  assert.deepEqual(g.externeLesen(g.externeText({ externe: r.externe })).externe, r.externe);
  assert.ok(r.externe.every((x) => v.mailOk(x.email)));
});

await test("Gruppe prüfen: Externe nur mit „Nur für den Spielplan“, nie still verworfen; Adresse allein reicht", () => {
  const d = beispiel();
  const f = (extra) => g.gruppePruefen(d, { id: "x", name: "Neu", personen: [], versand: "einzeln", externeText: "anna@zeitung.example", ...extra });
  const gut = f({ fuer: "spielplan" });
  assert.deepEqual(gut.fehler, {});
  assert.deepEqual(gut.wert.externe, [{ name: "", email: "anna@zeitung.example" }]);
  assert.ok(f({ fuer: "alle", personen: ["lea"] }).fehler.fuer);
  assert.ok(f({ fuer: "alle", personen: ["lea"], externeText: "kaputt" }).fehler.fuer);
  assert.ok(f({ fuer: "spielplan", externeText: "kaputt" }).fehler.externe);
  assert.ok(f({ fuer: "spielplan", externeText: " " }).fehler.personen);
  const intern = f({ fuer: "alle", personen: ["lea"], externeText: "" });
  assert.deepEqual([intern.fehler, "externe" in intern.wert, "fuer" in intern.wert], [{}, false, false]);
  // Speichern und wieder laden behält die Liste.
  assert.deepEqual(normalisieren(g.gruppeSetzen(d, gut.wert)).personengruppen.find((x) => x.id === "x"), gut.wert);
});

await test("SPERRE: Bei Dispo, Probeplan und Mappe kommt nie eine Adresse von außerhalb heraus", async () => {
  const d = beispiel();
  // Auch ein Eintrag mit Externen, aber ohne „fuer“ (kaputte Daten), ist gesperrt.
  d.personengruppen.push({ id: "alt", name: "Alt", personen: ["lea"], versand: "verteiler", verteiler: "alt@example.org", externe: [{ name: "", email: "fremd@aussen.example" }] });
  const alle = d.personengruppen.map((x) => x.id);
  for (const art of [...v.ARTEN.filter((x) => x !== "spielplan"), undefined, "neu"]) {
    const e = v.empfaengerMitGruppen(d, ["ben"], alle, art);
    assert.deepEqual(v.adressen([...e.verteiler, ...e.externe.flatMap((x) => x.adressen), ...e.mit]), ["ben@example.org"], String(art));
    assert.deepEqual(v.schnellwahlOptionen(d, art).gruppen.map((x) => x.name), ["Leitung"], String(art));
    assert.deepEqual(v.gruppenFuer(d, { art: "gruppe", wert: "presse" }, art), [], String(art));
  }
  // Die Mappe geht an gar keine Gruppe – auch nicht an einen gewöhnlichen Verteiler.
  d.personengruppen.push({ id: "haus", name: "Haus", personen: [], versand: "verteiler", verteiler: "haus@example.org" });
  assert.deepEqual(v.empfaengerMitGruppen(d, ["ben"], ["haus", "presse"], "mappe").verteiler, []);
  assert.deepEqual(v.empfaengerMitGruppen(d, ["ben"], ["haus", "presse"], "woche").verteiler.map((x) => x.email), ["haus@example.org"]);
  // Alte Dispo an den Verteiler; danach wurde die Gruppe „Nur für den Spielplan“.
  const x = v.vermerk({ art: "woche", datum: "2027-01-12", fingerabdruck: "a".repeat(64), empfaenger: ["lea"], gruppen: ["freunde", "alt"], weg: "mail", jetzt: JETZT });
  assert.deepEqual(vl.wiederGruppen(d, x), []);
  assert.ok(!("externe" in x));
});

await test("Spielplan: Gruppe = Externe und eigene Leute, Verteiler daneben, niemand doppelt, kein Vorschlag", () => {
  const d = beispiel();
  assert.deepEqual(v.vorschlag(d, "spielplan", VON, opt()), []);
  const liste = v.schnellwahlListe(d, "spielplan").map((x) => x.text);
  assert.deepEqual(liste.slice(0, 4), ["Gruppe: Freundeskreis", "Gruppe: Leitung", "Gruppe: Presse", "Ganzes Haus (alle aktiven Personen)"]);
  const e = v.empfaengerMitGruppen(d, ["ben", "lea"], ["presse", "freunde"], "spielplan");
  assert.deepEqual(v.adressen([...e.verteiler, ...e.externe.flatMap((x) => x.adressen), ...e.mit]), ["freunde@example.org", "anna@zeitung.example", "redaktion@radio.example", "ben@example.org", "lea@example.org"]);
  assert.deepEqual(e.ohne.map((x) => x.id), ["kim"]);
  assert.equal(e.durchGruppe.get("ben"), "Presse");
  // Schnellwahl kreuzt die Zeile an, nicht zusätzlich ihre Leute.
  const q = { art: "gruppe", wert: "presse" };
  assert.deepEqual([v.auswahlFuer(d, q, "spielplan", VON, opt()), v.gruppenFuer(d, q, "spielplan")], [[], ["presse"]]);
  assert.deepEqual(v.auswahlFuer(d, { art: "gruppe", wert: "leitung" }, "spielplan", VON, opt()), ["lea"]);
});

await test("Betreff und Text: Zeitraum, für Fremde geeignet – kein „euer Link“, nichts Internes", () => {
  const d = beispiel();
  assert.equal(v.betreffVorschlag(d, "spielplan", VON, opt()), "Spielplan 01.01.2027 bis 31.03.2027 – Freie Bühne");
  const t = v.textVorschlag(d, "spielplan", VON, opt());
  assert.ok(t.startsWith("Guten Tag,") && t.includes("01.01.2027 bis 31.03.2027") && !/Link|INTERN|GEHEIM|@|undefined/.test(t), t);
});

await test("Vermerk: von Externen nur Gruppe und Anzahl, nie Name oder Adresse", async () => {
  const d = beispiel();
  const x = await verm(d);
  assert.deepEqual(Object.keys(x).sort(), ["art", "datum", "empfaenger", "externe", "fingerabdruck", "gruppen", "id", "ohne_adresse", "optionen", "verschickt_am", "vorbereitet_am", "weg"]);
  assert.deepEqual(x.externe, [{ gruppe_id: "presse", zahl: 2 }]);
  assert.deepEqual(x.optionen, { entwuerfe: false, abgesagte: false, bis: "2027-03-31", ohne: [] });
  for (const nie of ["@", "Anna", "Presse", "Freie Bühne"]) assert.ok(!JSON.stringify(x).includes(nie), nie);
  assert.ok(v.vermerkZustand(x, null).text.includes("an 1 Person, 2 Adressen von außerhalb und 1 Verteiler –"));
  assert.ok(v.vermerkZustand({ ...x, empfaenger: [], gruppen: [], externe: [{ gruppe_id: "presse", zahl: 1 }] }, null).text.includes("an 1 Adresse von außerhalb –"));
  assert.equal(vl.empfaengerNamen(d, x), "Verteiler „Freundeskreis“, „Presse“ (2 Adressen von außerhalb), Ben");
  assert.ok(vl.empfaengerNamen(g.gruppeLoeschen(d, "presse"), x).includes("gelöschte Gruppe (2 Adressen"));
  assert.equal(vl.blattTitel(d, x), "Spielplan 01.01.2027 bis 31.03.2027");
});

await test("Wächter: JEDE öffentliche Angabe zählt für „seitdem geändert“ – außer den hier genannten", async () => {
  const d = beispiel();
  Object.assign(d.termine[0], { barrierefrei: ["audiodeskription"] });
  d.produktionen[0].inhaltshinweise = [{ id: "i", art: "sonstiges", text: "Nebel", zeitpunkt: "" }];
  const m = sp.auswahlAuswerten(d, { von: VON, ...opt(), ueberschrift: d.name }, HEUTE).modell;
  const egal = /^(ueberschrift|zeitraum|stand|vorstellungen\.\d+\.(datum|beginn|ende|spielstaette_id)|spielstaetten\.\d+\.raeume\.\d+\.plaetze)$/; // steht anders schon drin oder nicht auf dem PDF
  const pfade = [];
  (function lauf(x, pfad) {
    if (x && typeof x === "object") for (const [k, w] of Object.entries(x)) lauf(w, [...pfad, k]);
    else pfade.push(pfad);
  })(m, []);
  const hash = (x) => v.fingerabdruck({ dok: sp.alsDok(x) });
  const vorher = await hash(m);
  const blind = [];
  for (const pfad of pfade) {
    const neu = structuredClone(m);
    const ziel = pfad.slice(0, -1).reduce((o, k) => o[k], neu);
    const k = pfad.at(-1);
    ziel[k] = typeof ziel[k] === "boolean" ? !ziel[k] : `${ziel[k] ?? ""}§`;
    if ((await hash(neu)) === vorher) blind.push(pfad.join("."));
  }
  assert.ok(pfade.length > 30);
  assert.deepEqual(blind.filter((x) => !egal.test(x)), []);
});

await test("Seitdem geändert: nur Öffentliches zählt, morgen und umbenanntes Haus nicht", async () => {
  const d = beispiel();
  const x = await verm(d);
  const mit = (id, extra) => ({ ...d, termine: d.termine.map((t) => (t.id === id ? { ...t, ...extra } : t)) });
  assert.equal(await zustand(d, x), "vorbereitet");
  assert.equal(await zustand(d, x, "2027-01-12"), "vorbereitet");
  assert.equal(await zustand({ ...d, name: "Neue Bühne" }, x), "vorbereitet");
  assert.equal(await zustand(mit("a", { notiz: "x", hinweis: "y", beteiligte: [] }), x), "vorbereitet");
  assert.equal(await zustand(mit("e", { von: "18:00" }), x), "vorbereitet", "Entwurf steht nicht drauf");
  assert.equal(await zustand(mit("a", { von: "20:00" }), x), "geaendert");
  assert.equal(await zustand(mit("e", { status: "fest" }), x), "geaendert");
  // Abgewählte Produktion: Änderungen daran zählen nicht.
  const ohneQ = await verm(d, { optionen: opt({ ohne: ["q"] }), fingerabdruck: await abdruck(d, opt({ ohne: ["q"] })) });
  assert.equal(await zustand(mit("b", { von: "18:00" }), ohneQ), "vorbereitet");
});

await test("Liste: vorbei nach dem letzten Tag, je Zeitraum und Auswahl ein Eintrag, Kaputtes stört nie", async () => {
  const d = beispiel();
  const x = await verm(d);
  assert.equal(vl.vorbei(d, x, "2027-03-31"), false);
  assert.equal(vl.vorbei(d, x, "2027-04-01"), true);
  const anders = { ...x, id: "s2", optionen: { ...x.optionen, ohne: ["q"] } };
  const gleich = { ...x, id: "s3", vorbereitet_am: "2027-01-12T08:00:00.000Z" };
  const kaputt = [{ ...x, id: "k1", optionen: {} }, { ...x, id: "k2", optionen: undefined }];
  const voll = { ...d, versand: [x, anders, gleich, ...kaputt] };
  assert.deepEqual(vl.zuletzt(voll).map((e) => e.vermerk.id).sort(), ["s2", "s3"]);
  assert.equal(await vl.wochenStand(voll, "2026-12-28", HEUTE), null);
  // Ein langer Zeitraum wird nach seinem ENDE aufgeräumt, nicht nach dem Anfang.
  assert.equal(vl.eintragen({ ...d, versand: [x] }, { ...x, id: "neu" }, "2028-02-01").versand.length, 2);
  assert.equal(vl.eintragen({ ...d, versand: [x] }, { ...x, id: "neu" }, "2028-05-01").versand.length, 1);
});

await test("Neu verschicken: dieselbe Auswahl, dieselben Gruppen mit ihren Adressen von heute", async () => {
  const d = beispiel();
  const x = await verm(d, { optionen: opt({ ohne: ["q"], abgesagte: true }) });
  assert.deepEqual(vl.spielplanAuswahl(d, x), { wahl: "z1", von: VON, bis: "2027-03-31", ueberschrift: "Freie Bühne", abgesagte: true, ohne: ["q"] });
  assert.equal(vl.spielplanAuswahl({ ...d, zeitraeume: [] }, x).wahl, "frei");
  assert.deepEqual(vl.wiederGruppen(d, x).sort(), ["freunde", "presse"]);
  assert.deepEqual(vl.wiederAn(d, x), [], "Ben und Kim sind über die Gruppe dabei");
  assert.deepEqual(vl.wiederAn(g.gruppeLoeschen(d, "presse"), x).sort(), ["ben", "kim"]);
  assert.equal(vl.blattTitel(d, x), "Spielplan 01.01.2027 bis 31.03.2027 · ohne 1 Produktion");
});

await test("Die Adressen von außerhalb: nie lesbar für den Server, verschlossen nur in der Gruppe (S4b) – nie im Vermerk", async () => {
  const d = { ...beispiel(), versand: [await verm(beispiel())] };
  const draussen = /zeitung\.example|radio\.example|Anna Beispiel/;
  const { personengruppen, ...rest } = st.stufe2Paket(d);
  assert.equal(rest.versand.length, 1);
  assert.ok(draussen.test(JSON.stringify(personengruppen)));
  for (const p of [st.stufe3Paket(d), rest]) assert.ok(!draussen.test(JSON.stringify(p)));
});

console.log(`\n${n} Tests bestanden.`);
