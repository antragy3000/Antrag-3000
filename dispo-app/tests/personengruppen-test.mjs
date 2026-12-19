// Tests für Personengruppen (src/lib/personengruppen.js) und ihre Schnellwahl
// beim Verschicken (versand.js). Start: node tests/personengruppen-test.mjs
import assert from "node:assert/strict";
import * as g from "../src/lib/personengruppen.js";
import * as v from "../src/lib/versand.js";
import * as vl from "../src/lib/versandListe.js";
import * as T from "../src/lib/teamstand.js";
import * as st from "../src/lib/stufen.js";
import { loeschen } from "../src/lib/bestand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("personengruppen.js");

const OPT = { entwuerfe: false, abgesagte: true };
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00.000Z", "0.2.0");
  const P = (id, rufname, extra = {}) => ({ id, rufname, name: "", abteilungen: ["Ensemble"], kontakt: { email: `${id}@example.org`, telefon: "" }, sperrtermine: [], archiviert: false, ...extra });
  d.personen = [P("lea", "Lea"), P("kim", "Kim"), P("ben", "Ben"), P("ole", "Ole", { archiviert: true })];
  const termin = (id, datum, wer) => ({ id, art: "probe", titel: "", datum, von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "fest", beteiligte: [{ typ: "person", person_id: wer }], hinweis: "", notiz: "", serie: null });
  d.termine = [termin("a", "2027-01-12", "lea"), termin("b", "2027-01-19", "ben")];
  d.personengruppen = [{ id: "g1", name: "Leitung", personen: ["kim", "ole", "lea", "fort"] }];
  return d;
}

test("Prüfen: Name und Personen Pflicht, Name nur einmal, Unbekannte fallen weg", () => {
  const d = beispiel();
  assert.deepEqual(Object.keys(g.gruppePruefen(d, { id: "x", name: "  ", personen: [] }).fehler), ["name", "personen"]);
  assert.ok(g.gruppePruefen(d, { id: "x", name: "leitung", personen: ["lea"] }).fehler.name);
  assert.deepEqual(g.gruppePruefen(d, { id: "g1", name: "Leitung", personen: ["lea"] }).fehler, {}, "sich selbst darf sie gleich heißen");
  const { fehler, wert } = g.gruppePruefen(d, { id: "x", name: "  Technik   Kern ", personen: ["ben", "ben", "fort"], extra: 1 });
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert, { id: "x", name: "Technik Kern", personen: ["ben"], versand: "einzeln", verteiler: "" });
  assert.ok(g.gruppePruefen(d, { id: "x", name: "Neu", personen: ["fort"] }).fehler.personen);
});

test("Anlegen, ändern, löschen – die Personen bleiben", () => {
  let d = g.gruppeSetzen(beispiel(), { id: "g2", name: "Haus", personen: ["ben"] });
  assert.deepEqual(g.alleGruppen(d).map((x) => x.name), ["Haus", "Leitung"]);
  d = g.gruppeSetzen(d, { id: "g2", name: "Zentrale", personen: ["ben", "kim"] });
  assert.deepEqual(g.alleGruppen(d).map((x) => x.name), ["Leitung", "Zentrale"]);
  d = g.gruppeLoeschen(d, "g2");
  assert.equal(d.personengruppen.length, 1);
  assert.equal(d.personen.length, 4);
});

test("Mitglieder: Archivierte und Gelöschte zählen nicht; Löschen einer Person bleibt möglich", () => {
  const d = beispiel();
  assert.deepEqual(g.mitglieder(d, d.personengruppen[0]).map((p) => p.id), ["kim", "lea"]);
  const ohne = loeschen(d, "personen", "kim", "2027-01-01");
  assert.deepEqual(g.mitglieder(ohne, ohne.personengruppen[0]).map((p) => p.id), ["lea"]);
});

test("Kaputte Einträge und alte Daten ohne Liste stören nie", () => {
  const d = { ...beispiel(), personengruppen: [null, 5, {}, { id: "x", name: "Ohne Liste" }, { id: "gut", name: "Gut", personen: ["lea"] }] };
  assert.deepEqual(g.alleGruppen(d).map((x) => x.id), ["gut"]);
  assert.deepEqual(g.alleGruppen({}), []);
  const alt = beispiel();
  delete alt.personengruppen;
  assert.deepEqual(normalisieren(alt).personengruppen, []);
  assert.ok(v.schnellwahlListe(alt).length);
});

test("Schnellwahl: Gruppe steht drin und wählt die Aktiven; ohne Aktive nicht anbieten; gelöscht = niemand", () => {
  const d = beispiel();
  d.personengruppen.push({ id: "g3", name: "Leer", personen: ["ole"] });
  const e = v.schnellwahlListe(d).find((x) => x.text === "Gruppe: Leitung");
  assert.deepEqual(e.quelle, { art: "gruppe", wert: "g1" });
  assert.deepEqual(v.auswahlFuer(d, e.quelle, "woche", "2027-01-12", OPT), ["kim", "lea"]);
  assert.ok(!v.schnellwahlListe(d).some((x) => x.text === "Gruppe: Leer"));
  assert.deepEqual(v.auswahlFuer(g.gruppeLoeschen(d, "g1"), e.quelle, "woche", "2027-01-12", OPT), []);
});

test("Dazu ankreuzen: Vorschlag + Gruppe gilt weiter, wenn das Blatt wechselt", () => {
  const d = beispiel();
  const q = v.quelleDazu({ art: "vorschlag" }, { art: "gruppe", wert: "g1" });
  assert.deepEqual(v.auswahlFuer(d, q, "woche", "2027-01-12", OPT), ["kim", "lea"], "niemand doppelt");
  const r = v.auswahlNachWechsel(d, q, "woche", "2027-01-19", OPT);
  assert.deepEqual(r.ids, ["ben", "kim", "lea"]);
  assert.equal(r.hinweis, "");
  // dritter Teil dazu, nach „Niemand“, nach Häkchen von Hand
  assert.equal(v.quelleDazu(q, { art: "haus" }).teile.length, 3);
  assert.deepEqual(v.quelleDazu({ art: "niemand" }, { art: "haus" }).teile, [{ art: "haus" }]);
  assert.equal(v.quelleDazu(null, { art: "haus" }), null);
});

test("Doppelte Namen (zwei Computer haben dieselbe Gruppe angelegt) werden genannt", () => {
  const G = (id, name) => ({ id, name, personen: ["lea"], versand: "einzeln", verteiler: "" });
  assert.deepEqual(g.doppelteNamen({ personengruppen: [G("1", "Presse"), G("2", "Leitung"), G("3", "presse"), G("4", "PRESSE")] }).map((x) => x.toLowerCase()), ["presse"]);
  assert.deepEqual(g.doppelteNamen(beispiel()), []);
});

test("Team-Abgleich ändert an gleichen Gruppen nichts; sie gehen nur verschlossen mit (S4b)", () => {
  const a = beispiel();
  a.personengruppen[0].name = "GEHEIME-GRUPPE";
  const gesendet = (d) => st.ausPaketen(st.stufe3Paket(d), st.stufe2Paket(d));
  const team = gesendet({ ...a, termine: a.termine.map((t) => ({ ...t, von: "09:00" })) });
  const r = T.zusammenfuehren(a, gesendet(a), team, { heute: "2027-01-11" });
  assert.equal(r.daten.termine[0].von, "09:00");
  assert.deepEqual(r.daten.personengruppen, a.personengruppen);
  assert.ok(!JSON.stringify(st.stufe3Paket(a)).includes("GEHEIME-GRUPPE"), "nie lesbar für den Server");
  assert.ok(JSON.stringify(st.stufe2Paket(a)).includes("GEHEIME-GRUPPE"));
});

// ---- Verteileradresse ----
const mitVerteiler = () => {
  const d = beispiel();
  d.personengruppen = [
    { id: "g1", name: "Leitung", personen: ["kim", "ole", "lea"], versand: "verteiler", verteiler: "leitung@example.org" },
    { id: "g2", name: "Haus", personen: [], versand: "verteiler", verteiler: "alle@example.org" },
  ];
  return d;
};

test("Verteileradresse: genau EINE saubere Adresse, Personen dann freiwillig; bei „einzeln“ bleibt keine Adresse zurück", () => {
  const d = beispiel();
  const f = (extra) => g.gruppePruefen(d, { id: "x", name: "Neu", personen: [], versand: "verteiler", ...extra });
  assert.ok(f({ verteiler: "" }).fehler.verteiler);
  for (const schlecht of ["leitung", "a@b.de, c@d.de", "a@b.de;c@d.de", "a@b.de\nBcc: x@y.de", "Leitung <a@b.de>"]) assert.ok(f({ verteiler: schlecht }).fehler.verteiler, schlecht);
  const gut = f({ verteiler: "  leitung@example.org " });
  assert.deepEqual(gut.fehler, {});
  assert.equal(gut.wert.verteiler, "leitung@example.org");
  const zurueck = g.gruppePruefen(d, { ...gut.wert, versand: "einzeln", personen: ["lea"] });
  assert.equal(zurueck.wert.verteiler, "");
  assert.ok(!g.ueberVerteiler({ versand: "verteiler", verteiler: "kaputt" }), "kaputte Adresse aus alten Daten nie benutzen");
});

test("Verteiler-Gruppe: eine Adresse statt vieler, niemand doppelt, andere weiter einzeln", () => {
  const d = mitVerteiler();
  const q = v.schnellwahlListe(d).find((x) => x.text === "Gruppe: Leitung").quelle;
  assert.ok(v.schnellwahlListe(d).some((x) => x.text === "Gruppe: Haus"), "auch ohne Personen wählbar");
  assert.deepEqual(v.auswahlFuer(d, q, "woche", "2027-01-12", OPT), []);
  assert.deepEqual(v.gruppenFuer(d, q), ["g1"]);
  assert.deepEqual(v.gruppenFuer(d, v.quelleDazu({ art: "vorschlag" }, q)), ["g1"]);
  const e = v.empfaengerMitGruppen(d, ["lea", "ben"], ["g1", "fort"]);
  assert.deepEqual(v.adressen([...e.verteiler, ...e.mit]), ["leitung@example.org", "ben@example.org"]);
  assert.equal(e.ueber.get("lea"), "Leitung");
  // Ohne Häkchen bei der Gruppe bekommt Lea sie ganz normal.
  assert.deepEqual(v.empfaengerMitGruppen(d, ["lea"], []).mit.map((x) => x.email), ["lea@example.org"]);
  // Wer keine eigene Adresse hat, aber auf dem Verteiler steht, gilt nicht als „ohne Mailadresse“.
  d.personen.find((p) => p.id === "kim").kontakt.email = "";
  assert.deepEqual(v.empfaengerMitGruppen(d, ["kim"], ["g1"]).ohne, []);
});

test("Vermerk nennt den Verteiler nur als Kennung; „Neu verschicken“ nimmt ihn wieder", () => {
  const d = mitVerteiler();
  const x = v.vermerk({ art: "woche", datum: "2027-01-12", fingerabdruck: "a".repeat(64), empfaenger: ["ben"], gruppen: ["g1"], weg: "mail", jetzt: "2027-01-11T08:00:00.000Z", id: "1" });
  assert.ok(!JSON.stringify(x).includes("@"));
  assert.ok(v.vermerkZustand(x, null).text.includes("an 1 Person und 1 Verteiler"));
  assert.ok(v.vermerkZustand({ ...x, empfaenger: [] }, null).text.includes("an 1 Verteiler "));
  assert.ok(v.vermerkZustand({ ...x, gruppen: undefined }, null).text.includes("an 1 Person "), "alte Vermerke ohne Gruppen");
  assert.equal(vl.empfaengerNamen(d, x), "Verteiler „Leitung“, Ben");
  assert.equal(vl.empfaengerNamen(g.gruppeLoeschen(d, "g1"), x), "Verteiler einer gelöschten Gruppe, Ben");
  assert.deepEqual(vl.wiederGruppen(d, x), ["g1"]);
  // Inzwischen auf „einzeln“ umgestellt: dann die Leute selbst.
  const um = g.gruppeSetzen(d, { ...d.personengruppen[0], versand: "einzeln", verteiler: "" });
  assert.deepEqual(vl.wiederGruppen(um, x), []);
  assert.deepEqual(vl.wiederAn(um, x).toSorted(), ["ben", "kim", "lea"]);
});

console.log(`\n${n} Tests bestanden.`);
