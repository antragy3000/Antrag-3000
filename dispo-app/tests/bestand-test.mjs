// Tests fuer den Bestand (src/lib/bestand.js) und die Umstellung alter Daten.
import assert from "node:assert/strict";
import * as b from "../src/lib/bestand.js";
import { FORMAT, neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

const leer = () => neueOrganisation("Test", "2026-11-28T10:00:00.000Z", "0.2.0");

console.log("Umstellung alter Daten");

test("D0-Daten (Version 1) öffnen und bekommen leere Listen", () => {
  const d0 = { format: FORMAT, version: 1, name: "Kollektiv Nordlicht", angelegt_am: "2026-11-28T10:00:00Z", app_version: "0.1.0" };
  const d = normalisieren(d0);
  assert.equal(d.version, 2);
  assert.equal(d.name, "Kollektiv Nordlicht");
  for (const l of b.LISTEN) assert.deepEqual(d[l], []);
  assert.equal(d0.version, 1, "Original bleibt unverändert");
});

test("Fehlende Unterlisten werden ergänzt, ohne das Original zu ändern", () => {
  const alt = { ...leer(), spielstaetten: [{ id: "s1", name: "Halle" }], produktionen: [{ id: "p1", titel: "X" }], personen: [{ id: "a", rufname: "Ana" }] };
  const d = normalisieren(alt);
  assert.deepEqual(d.spielstaetten[0].raeume, []);
  assert.deepEqual(d.produktionen[0].besetzung, []);
  assert.deepEqual(d.personen[0].kontakt, { email: "", telefon: "" });
  assert.equal(alt.spielstaetten[0].raeume, undefined);
});

console.log("\nbestand.js");

test("Kennungen sind 16 Zeichen und verschieden", () => {
  const ids = new Set(Array.from({ length: 200 }, b.neueId));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^[a-z0-9]{16}$/);
});

test("Datum: nur echte Kalendertage", () => {
  assert.ok(b.datumGueltig("2027-02-28"));
  assert.ok(b.datumGueltig("2028-02-29"));
  assert.ok(!b.datumGueltig("2027-02-29"));
  assert.ok(!b.datumGueltig("28.02.2027"));
  assert.ok(!b.datumGueltig(""));
  assert.equal(b.datumDeutsch("2026-11-28"), "28.11.2026");
});

test("Zeitraum: Name und Daten Pflicht, Ende nicht vor Anfang", () => {
  assert.deepEqual(Object.keys(b.zeitraumPruefen({ name: "", von: "", bis: "" }).fehler).sort(), ["bis", "name", "von"]);
  assert.ok(b.zeitraumPruefen({ name: "X", von: "2027-03-01", bis: "2027-02-01" }).fehler.bis);
  const { fehler, wert } = b.zeitraumPruefen({ id: "z", name: " Spielzeit  2026/27 ", art: "unsinn", von: "2026-09-01", bis: "2027-07-15" });
  assert.deepEqual(fehler, {});
  assert.equal(wert.name, "Spielzeit 2026/27");
  assert.equal(wert.art, "saison");
});

test("Person: Rufname Pflicht, Kontakt getrennt, nur bekannte Abteilungen", () => {
  assert.ok(b.personPruefen({ rufname: " " }).fehler.rufname);
  assert.ok(b.personPruefen({ rufname: "Ana", kontakt: { email: "ana@" } }).fehler.email);
  const { fehler, wert } = b.personPruefen({ id: "a", rufname: "Ana", abteilungen: ["Technik", "Hacker"], kontakt: { email: "ana@example.org" } });
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.abteilungen, ["Technik"]);
  assert.deepEqual(wert.kontakt, { email: "ana@example.org", telefon: "" });
});

test("Spielstätte: Räume brauchen Namen, Plätze als ganze Zahl, keine doppelten Namen", () => {
  const f = (raeume) => b.spielstaettePruefen({ name: "Halle", raeume }).fehler;
  assert.ok(f([{ name: "" }])["raum-0"]);
  assert.ok(f([{ name: "Saal", kapazitaet: "12,5" }])["raum-0"]);
  assert.ok(f([{ name: "Saal" }, { name: "saal" }]).raeume);
  const { fehler, wert } = b.spielstaettePruefen({ id: "s", name: "Halle", adresse: " Hafenstr. 1 \n\n 20457  Hamburg ", raeume: [{ id: "r", name: "Saal", kapazitaet: "250" }, { id: "r2", name: "Foyer", kapazitaet: "" }] });
  assert.deepEqual(fehler, {});
  assert.equal(wert.adresse, "Hafenstr. 1\n20457 Hamburg");
  assert.equal(wert.raeume[0].kapazitaet, 250);
  assert.equal(wert.raeume[1].kapazitaet, null);
});

test("Produktion: Besetzung verweist nur auf vorhandene Personen", () => {
  const personen = [{ id: "a", rufname: "Ana" }];
  const { fehler, wert } = b.produktionPruefen(
    { id: "p", titel: "Mar Aberto", dauer_min: "95", pause_min: "", besetzung: [{ id: "1", rolle: "Inês", person_id: "a" }, { id: "2", rolle: "Chor", person_id: "weg" }] },
    personen,
  );
  assert.deepEqual(fehler, {});
  assert.equal(wert.dauer_min, 95);
  assert.equal(wert.pause_min, null);
  assert.equal(wert.besetzung[1].person_id, null);
  assert.ok(b.produktionPruefen({ titel: "X", besetzung: [{ rolle: "", person_id: null }] }).fehler["besetzung-0"]);
  assert.ok(b.produktionPruefen({ titel: "X", dauer_min: "1,5" }).fehler.dauer_min);
});

test("Eintrag setzen fügt hinzu bzw. ersetzt und ändert die alten Daten nicht", () => {
  const d0 = leer();
  const d1 = b.eintragSetzen(d0, "personen", { id: "a", rufname: "Ana" });
  const d2 = b.eintragSetzen(d1, "personen", { id: "a", rufname: "Anna" });
  assert.equal(d0.personen.length, 0);
  assert.equal(d1.personen[0].rufname, "Ana");
  assert.deepEqual(d2.personen, [{ id: "a", rufname: "Anna" }]);
  assert.throws(() => b.eintragSetzen(d0, "termine", { id: "x" }), /Unbekannte Liste/);
  assert.throws(() => b.eintragSetzen(d0, "personen", { rufname: "ohne id" }), /ohne Kennung/);
});

test("Person in einer Besetzung: nicht löschbar, aber archivierbar", () => {
  let d = b.eintragSetzen(leer(), "personen", { id: "a", rufname: "Ana" });
  d = b.eintragSetzen(d, "produktionen", { id: "p", titel: "Mar Aberto", besetzung: [{ id: "1", rolle: "Inês", person_id: "a" }] });
  assert.deepEqual(b.verweise(d, "personen", "a"), ["Besetzung „Mar Aberto“ (Inês)"]);
  assert.throws(() => b.loeschen(d, "personen", "a"), /Wird noch gebraucht: Besetzung „Mar Aberto“/);
  const arch = b.archivieren(d, "personen", "a");
  assert.equal(arch.personen[0].archiviert, true);
  assert.equal(b.archivieren(arch, "personen", "a", false).personen[0].archiviert, false);
  // Ohne Besetzung darf sie weg:
  const ohne = b.eintragSetzen(d, "produktionen", { id: "p", titel: "Mar Aberto", besetzung: [] });
  assert.deepEqual(b.loeschen(ohne, "personen", "a").personen, []);
});

test("Sichtbar: sortiert, Archiv nur auf Wunsch", () => {
  const l = [{ name: "Ölmühle" }, { name: "Atelier", archiviert: true }, { name: "Zeche" }];
  assert.deepEqual(b.sichtbar(l, false).map((e) => e.name), ["Ölmühle", "Zeche"]);
  assert.deepEqual(b.sichtbar(l, true).map((e) => e.name), ["Atelier", "Ölmühle", "Zeche"]);
  assert.equal(b.dauerText(105), "1 h 45 min");
  assert.equal(b.dauerText(60), "1 h");
});

console.log(`\n${n} Tests bestanden.`);
