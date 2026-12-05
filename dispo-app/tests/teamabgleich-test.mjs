// Tests für das Einarbeiten des Team-Stands (src/lib/teamabgleich.js,
// D3b-4 lokaler Teil). Start: npm test
// „Senden“ und „Holen“ werden wie in teamstand-test.mjs nachgespielt: Pakete
// bauen, als JSON hin und zurück, Team-Stand lesen.
import assert from "node:assert/strict";
import * as st from "../src/lib/stufen.js";
import * as T from "../src/lib/teamstand.js";
import * as ta from "../src/lib/teamabgleich.js";
import { sendenErlaubt, beigetreteneOrganisation } from "../src/lib/team.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("teamabgleich.js");

const JETZT = "2027-01-02T10:00:00.000Z";
const termin = (id, extra = {}) => ({
  id, art: "probe", titel: "Probe " + id, datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status: "fest",
  beteiligte: [{ typ: "person", person_id: "lea" }], hinweis: "", notiz: "", serie: null, ...extra,
});
function grund() {
  const d = neueOrganisation("Freie Bühne", "2027-01-01T00:00:00.000Z", "0.3.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: { email: "lea@example.org", telefon: "1" }, sperrtermine: [], archiviert: false }];
  d.spielstaetten = [{ id: "s1", name: "Halle", adresse: "Weg 1", raeume: [{ id: "r1", name: "Saal", kapazitaet: 100, rollstuhl: 2, begleitung: 2, merkmale: [], archiviert: false }], archiviert: false }];
  d.produktionen = [{ id: "p", titel: "Salz", dauer_min: 90, pause_min: 0, ticketlink: "", besetzung: [], gruppen: [], inhaltshinweise: [], archiviert: false }];
  d.termine = [termin("t1"), termin("t2"), termin("t3", { titel: "Weg damit" })];
  d.team = { adresse: "x", ausweis_pem: "A", plan_id: "plan-1", plan_urheber: true, stand_uebernommen_am: null };
  return normalisieren(d);
}
const senden = (d) => st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(d))), JSON.parse(JSON.stringify(st.stufe2Paket(d))));
const finde = (d, liste, id) => d[liste].find((e) => e.id === id);
const aendern = (d, liste, id, fn) => ({ ...d, [liste]: d[liste].map((e) => (e.id === id ? fn(e) : e)) });
const gleicherStand = (a, b) => T.standText(st.geteilterStand(a)) === T.standText(st.geteilterStand(b));

/** A teilt, A merkt sich den gesendeten Stand als Basis. */
function geteilt() {
  const a = grund();
  const stand = ta.sendeStand(a);
  return { a: ta.nachSenden(a, stand, 1), server: senden(a) };
}

test("Beitreten: leere Organisation bekommt den Plan, EIN Hinweis, darf danach senden", () => {
  const { server } = geteilt();
  const leer = beigetreteneOrganisation(neueOrganisation("Mein Name", JETZT, "0.3.0"), { einladung: { plan_id: "plan-1" }, team_schluessel: { id: "0".repeat(32), wert: "1".repeat(64) } }, { ausweis_pem: "-----BEGIN CERTIFICATE-----" }, "2027-01-02");
  assert.ok(!sendenErlaubt(leer.team));
  const r = ta.einarbeiten(leer, server, { version: 1, jetzt: JETZT });
  assert.ok(gleicherStand(r.daten, grund()), "gemeinsamer Stand ist da");
  assert.equal(r.daten.name, "Mein Name", "eigener Name bleibt");
  const ts = ta.teamstandVon(r.daten);
  assert.deepEqual(ts.hinweise.map((h) => h.art), ["erster_stand"]);
  assert.match(ts.hinweise[0].titel, /^\d+ Einträge$/);
  assert.equal(ts.version, 1);
  assert.equal(ts.runde, 1);
  assert.equal(T.standText(ts.basis), T.standText(server));
  assert.equal(r.daten.team.stand_uebernommen_am, JETZT);
  assert.ok(sendenErlaubt(r.daten.team), "erst jetzt darf er senden");
  assert.equal(r.senden, false, "nichts Eigenes zu senden");
});

test("Ohne Basis geht nichts Eigenes verloren (nie den eigenen Stand als Basis)", () => {
  // Gründer hat lokal mehr als der Server (z. B. erster Abgleich nach dem Gründen).
  const a = { ...grund(), termine: [...grund().termine, termin("nur-hier")] };
  const server = senden(grund());
  const r = ta.einarbeiten(a, server, { version: 1, jetzt: JETZT });
  assert.ok(finde(r.daten, "termine", "nur-hier"), "eigener Termin bleibt");
  assert.equal(r.senden, true, "und geht dann ans Team");
});

test("Team ändert und löscht: Hinweise mit Namen – auch für Gelöschtes", () => {
  const { a, server: s0 } = geteilt();
  const b = T.ausTeam(s0, JETZT, "0.3.0").daten;
  let bNeu = aendern(b, "termine", "t1", (t) => ({ ...t, von: "09:00" }));
  bNeu = { ...bNeu, termine: bNeu.termine.filter((t) => t.id !== "t3") };
  const r = ta.einarbeiten(a, senden(bNeu), { version: 2, jetzt: JETZT });
  const h = ta.teamstandVon(r.daten).hinweise;
  assert.deepEqual(h.map((x) => [x.art, x.titel]).sort(), [["geaendert", "Probe t1 am 12.01.2027, 09:00 Uhr"], ["geloescht", "Weg damit am 12.01.2027, 10:00 Uhr"]].sort());
  assert.equal(finde(r.daten, "termine", "t1").von, "09:00");
  assert.equal(finde(r.daten, "termine", "t3"), undefined);
});

test("Konflikt: meine Fassung gilt, Team-Fassung wählbar und umkehrbar, erst „Erledigt“ entfernt", () => {
  const { a, server: s0 } = geteilt();
  const hier = aendern(a, "termine", "t1", (t) => ({ ...t, titel: "Meins" }));
  const team = senden(aendern(T.ausTeam(s0, JETZT, "0.3.0").daten, "termine", "t1", (t) => ({ ...t, titel: "Teams" })));
  const r = ta.einarbeiten(hier, team, { version: 2, jetzt: JETZT });
  assert.equal(r.konflikte, 1);
  assert.equal(r.senden, true);
  assert.equal(finde(r.daten, "termine", "t1").titel, "Meins");
  const [k] = ta.teamstandVon(r.daten).konflikte;
  assert.equal(ta.konfliktZustand(r.daten, k), "mein");
  assert.deepEqual(ta.unterschiede(k.mein, k.team, r.daten).map((u) => [u.name, u.mein, u.team]), [["Titel", "Meins", "Teams"]]);
  const key = ta.konfliktSchluessel(k);
  let d = ta.fassungWaehlen(r.daten, key, "team");
  assert.equal(finde(d, "termine", "t1").titel, "Teams");
  assert.equal(ta.konfliktZustand(d, ta.teamstandVon(d).konflikte[0]), "team", "bleibt sichtbar");
  // Strg+Z: Plan zurück, Team-Stand bleibt – die Anzeige stimmt trotzdem (abgeleitet).
  const zurueck = ta.mitAktuellemTeamstand(r.daten, d);
  assert.equal(ta.konfliktZustand(zurueck, k), "mein");
  d = ta.fassungWaehlen(d, key, "mein");
  assert.equal(finde(d, "termine", "t1").titel, "Meins", "umkehrbar");
  d = ta.konfliktAusblenden(d, key);
  assert.equal(ta.teamstandVon(d).konflikte.length, 0);
  assert.throws(() => ta.fassungWaehlen(d, key, "team"), /nicht mehr/);
  // Notiz am Termin (Stufe 1) bleibt bei jeder Wahl.
  const mitNotiz = aendern(r.daten, "termine", "t1", (t) => ({ ...t, notiz: "PRIVAT" }));
  assert.equal(finde(ta.fassungWaehlen(mitNotiz, key, "team"), "termine", "t1").notiz, "PRIVAT");
});

test("Konflikt nach späteren Änderungen: „weiter“ bzw. „weg“ – Gelöschtes kommt nicht zurück", () => {
  const { a, server: s0 } = geteilt();
  const hier = aendern(a, "termine", "t1", (t) => ({ ...t, titel: "Meins" }));
  const team = senden(aendern(T.ausTeam(s0, JETZT, "0.3.0").daten, "termine", "t1", (t) => ({ ...t, titel: "Teams" })));
  const r = ta.einarbeiten(hier, team, { version: 2, jetzt: JETZT });
  const [k] = ta.teamstandVon(r.daten).konflikte;
  const weiter = aendern(r.daten, "termine", "t1", (t) => ({ ...t, von: "07:00" }));
  assert.equal(ta.konfliktZustand(weiter, k), "weiter");
  const weg = { ...r.daten, termine: r.daten.termine.filter((t) => t.id !== "t1") };
  assert.equal(ta.konfliktZustand(weg, k), "weg");
  assert.throws(() => ta.fassungWaehlen(weg, ta.konfliktSchluessel(k), "team"), /nicht mehr/);
  // Ein neuer Konflikt zum selben Eintrag ersetzt den alten (kein Doppel).
  const nochmal = ta.einarbeiten(aendern(r.daten, "termine", "t1", (t) => ({ ...t, titel: "Meins 2" })), senden(aendern(T.ausTeam(team, JETZT, "0.3.0").daten, "termine", "t1", (t) => ({ ...t, titel: "Teams 2" }))), { version: 3, jetzt: JETZT });
  const ks = ta.teamstandVon(nochmal.daten).konflikte;
  assert.equal(ks.length, 1);
  assert.equal(ks[0].team.titel, "Teams 2");
});

test("Konflikte werden nie gekürzt", () => {
  const { a } = geteilt();
  const alt = Array.from({ length: 400 }, (_, i) => ({ liste: "termine", id: "x" + i, mein: {}, team: {}, titel: "x", gewaehlt: "mein" }));
  const d = { ...a, teamstand: { ...ta.teamstandVon(a), konflikte: alt } };
  const r = ta.einarbeiten(d, senden(a), { version: 2, jetzt: JETZT });
  assert.equal(ta.teamstandVon(r.daten).konflikte.length, 400);
});

test("Alte oder gleiche Version: nichts eingearbeitet (überholte Antwort)", () => {
  const { a, server } = geteilt();
  for (const v of [1, 0, 1.5]) {
    const r = ta.einarbeiten(a, server, { version: v, jetzt: JETZT });
    assert.equal(r.veraltet, true);
    assert.equal(r.daten, a);
  }
});

test("Nach dem Senden: Basis = was gesendet wurde (vorher festgehalten)", () => {
  const { a } = geteilt();
  const vorher = ta.sendeStand(a);
  const spaeter = aendern(a, "termine", "t1", (t) => ({ ...t, titel: "Inzwischen geändert" }));
  const d = ta.nachSenden(spaeter, vorher, 2);
  assert.equal(T.standText(ta.teamstandVon(d).basis), T.standText(vorher), "nicht der spätere Stand");
  assert.equal(ta.teamstandVon(d).version, 2);
  assert.equal(ta.nachSenden(d, ta.sendeStand(d), 1), d, "ältere Antwort ändert nichts");
  // Die spätere Änderung gilt beim nächsten Abgleich als meine (geht raus), nicht als Team-Löschung.
  const r = ta.einarbeiten(d, senden(a), { version: 3, jetzt: JETZT });
  assert.equal(finde(r.daten, "termine", "t1").titel, "Inzwischen geändert");
  assert.equal(r.senden, true);
});

test("Hinweise: einfache höchstens MAX_HINWEISE, doppelte Abendberichte bleiben immer", () => {
  const { a } = geteilt();
  const viele = Array.from({ length: ta.MAX_HINWEISE + 50 }, (_, i) => ({ art: "geaendert", liste: "termine", id: "h" + i, titel: "h" }));
  const doppelt = { art: "doppelt", liste: "berichte", id: "b9", titel: "Abendbericht", inhalt: { zuschauer: 7 } };
  const d = { ...a, teamstand: { ...ta.teamstandVon(a), hinweise: [...viele, doppelt] } };
  const r = ta.einarbeiten(d, senden(a), { version: 2, jetzt: JETZT });
  const h = ta.teamstandVon(r.daten).hinweise;
  assert.equal(h.filter((x) => !x.inhalt).length, ta.MAX_HINWEISE);
  assert.ok(h.includes(doppelt) || h.some((x) => x.id === "b9"), "doppelter Bericht bleibt");
  const gelesen = ta.hinweiseAusblenden(r.daten);
  assert.deepEqual(ta.teamstandVon(gelesen).hinweise.map((x) => x.id), ["b9"], "„Gelesen“ lässt den Bericht stehen");
  assert.equal(ta.teamstandVon(ta.hinweiseAusblenden(gelesen, "berichte:b9")).hinweise.length, 0);
});

test("Strg+Z geht nicht über ein Einarbeiten zurück; der Team-Stand bleibt beim Rückgängig aktuell", () => {
  const { a, server } = geteilt();
  const vorher = aendern(a, "termine", "t1", (t) => ({ ...t, titel: "lokal" }));
  const nachher = ta.einarbeiten(vorher, server, { version: 2, jetzt: JETZT }).daten;
  assert.ok(!ta.rueckgaengigErlaubt(vorher, nachher));
  const lokal = aendern(nachher, "termine", "t2", (t) => ({ ...t, titel: "noch lokaler" }));
  assert.ok(ta.rueckgaengigErlaubt(nachher, lokal), "innerhalb einer Runde geht es");
  const ausgeblendet = ta.hinweiseAusblenden(lokal);
  assert.equal(ta.mitAktuellemTeamstand(nachher, ausgeblendet).teamstand, ausgeblendet.teamstand);
});

test("Der Team-Stand bleibt beim Speichern (normalisieren) und steht in keinem Paket", () => {
  const { a, server } = geteilt();
  const d = ta.einarbeiten(aendern(a, "termine", "t1", (t) => ({ ...t, titel: "X" })), server, { version: 2, jetzt: JETZT }).daten;
  assert.deepEqual(normalisieren(JSON.parse(JSON.stringify(d))).teamstand, JSON.parse(JSON.stringify(d.teamstand)));
  for (const p of [st.stufe3Paket(d), st.stufe2Paket(d)]) assert.ok(!("teamstand" in p) && !JSON.stringify(p).includes("geholt_am"));
});

test("Die Kopplung mit Antrag 3000 bleibt beim Einarbeiten (D5-3, Stufe 1)", () => {
  const { a, server } = geteilt();
  const kopplung = { antrag: { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32), status: "gekoppelt", angeboten_am: JETZT, gekoppelt_am: JETZT, partner: { id: "o", name: "N" } } };
  const teamNeu = senden(aendern(grund(), "termine", "t2", (t) => ({ ...t, titel: "Vom Team" })));
  const r = ta.einarbeiten({ ...a, verbindungen: kopplung }, teamNeu, { version: 2, jetzt: JETZT });
  assert.equal(finde(r.daten, "termine", "t2").titel, "Vom Team", "Team-Änderung ist da");
  assert.deepEqual(r.daten.verbindungen, kopplung, "Kopplung unverändert");
});

test("Verknüpfung mit Antrag 3000 am Zeitraum und der Eingang bleiben beim Einarbeiten – auch im Konflikt (D5-5, Stufe 1)", () => {
  const mitZeitraum = (d) => ({ ...d, zeitraeume: [{ id: "z1", name: "Hafenklang", art: "projekt", von: "2027-03-01", bis: "2027-06-30", archiviert: false }] });
  const a0 = mitZeitraum(grund());
  const a = ta.nachSenden(a0, ta.sendeStand(a0), 1);
  const s0 = senden(a0);
  const antrag = { projekt_id: "proj-1", name: "Hafenklang", produktionen: ["p"], gesehen_stand: { titel: "Hafenklang", von: "2027-03-01", bis: "2027-06-30" } };
  const eingang = { uebergabe_id: "u-1", erstellt_am: JETZT, geholt_am: JETZT, organisation: { id: "o", name: "N" }, projekte: [], ausgeblendet: [] };
  const verknuepft = { ...aendern(a, "zeitraeume", "z1", (z) => ({ ...z, antrag })), antrag_eingang: eingang };
  assert.ok(gleicherStand(verknuepft, a), "Verknüpfen ist keine Änderung für das Team");
  // Team benennt denselben Zeitraum um – sauber eingearbeitet.
  const team1 = senden(aendern(T.ausTeam(s0, JETZT, "0.3.0").daten, "zeitraeume", "z1", (z) => ({ ...z, name: "Hafenklang (Team)" })));
  const r1 = ta.einarbeiten(verknuepft, team1, { version: 2, jetzt: JETZT });
  assert.equal(finde(r1.daten, "zeitraeume", "z1").name, "Hafenklang (Team)");
  assert.deepEqual(finde(r1.daten, "zeitraeume", "z1").antrag, antrag);
  assert.deepEqual(r1.daten.antrag_eingang, eingang);
  // Konflikt: hier und im Team umbenannt; die Team-Fassung wählen.
  const hier = aendern(verknuepft, "zeitraeume", "z1", (z) => ({ ...z, name: "Meins" }));
  const r2 = ta.einarbeiten(hier, team1, { version: 2, jetzt: JETZT });
  assert.equal(r2.konflikte, 1);
  assert.deepEqual(finde(r2.daten, "zeitraeume", "z1").antrag, antrag);
  const [k] = ta.teamstandVon(r2.daten).konflikte;
  const d = ta.fassungWaehlen(r2.daten, ta.konfliktSchluessel(k), "team");
  assert.equal(finde(d, "zeitraeume", "z1").name, "Hafenklang (Team)");
  assert.deepEqual(finde(d, "zeitraeume", "z1").antrag, antrag, "Team-Fassung gewählt: Verknüpfung bleibt");
  for (const p of [st.stufe3Paket(d), st.stufe2Paket(d)]) assert.ok(!JSON.stringify(p).includes("proj-1"));
  // Spiegelfall: Verknüpfung nach dem Konflikt hier geändert, dann „meine Fassung“.
  const neuLink = { ...antrag, produktionen: [] };
  const spaeter = aendern(d, "zeitraeume", "z1", (z) => ({ ...z, antrag: neuLink }));
  const mein = ta.fassungWaehlen(spaeter, ta.konfliktSchluessel(k), "mein");
  assert.equal(finde(mein, "zeitraeume", "z1").name, "Meins");
  assert.deepEqual(finde(mein, "zeitraeume", "z1").antrag, neuLink, "die aktuelle Verknüpfung bleibt");
});

console.log(`  ${n} Tests grün`);
