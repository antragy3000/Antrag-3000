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
  assert.equal(d.version, 3);
  assert.equal(d.name, "Kollektiv Nordlicht");
  for (const l of b.LISTEN) assert.deepEqual(d[l], []);
  assert.deepEqual(d.termine, []);
  assert.equal(d0.version, 1, "Original bleibt unverändert");
});

test("Fehlende Unterlisten werden ergänzt, ohne das Original zu ändern", () => {
  const alt = { ...leer(), spielstaetten: [{ id: "s1", name: "Halle" }], produktionen: [{ id: "p1", titel: "X" }], personen: [{ id: "a", rufname: "Ana" }] };
  const d = normalisieren(alt);
  assert.deepEqual(d.spielstaetten[0].raeume, []);
  assert.deepEqual(d.produktionen[0].besetzung, []);
  assert.deepEqual(d.produktionen[0].gruppen, []);
  const mitBesetzung = normalisieren({ ...alt, personen: [{ id: "t", rufname: "Tom", abteilungen: ["Technik"] }], produktionen: [{ id: "p1", titel: "X", besetzung: [{ id: "1", rolle: "Licht", person_id: "t" }, { id: "2", rolle: "Ina", person_id: null }] }] });
  assert.deepEqual(mitBesetzung.produktionen[0].besetzung.map((z) => z.art), ["aufgabe", "rolle"], "alte Besetzung bekommt eine Art");
  assert.deepEqual(d.personen[0].kontakt, { email: "", telefon: "" });
  assert.deepEqual(d.personen[0].sperrtermine, [], "Personen aus D1a–D1e-1 bekommen eine leere Sperrtermin-Liste");
  assert.equal(d.regeln, undefined, "Grenzwerte bleiben ungesetzt (dann gelten die Vorschläge)");
  assert.equal(alt.spielstaetten[0].raeume, undefined);
  assert.equal(alt.personen[0].sperrtermine, undefined);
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
  assert.deepEqual(wert.sperrtermine, []);
});

test("Person: Sperrtermine prüfen (ganztägig, mit Uhrzeit, letzter Tag)", () => {
  const p = (sperrtermine) => b.personPruefen({ id: "a", rufname: "Ana", sperrtermine });
  // Nur erster Tag: letzter Tag = erster Tag; ganztägig ist Standard; Grund bereinigt
  const { fehler, wert } = p([{ id: "s1", von_datum: "2027-01-12", grund: "  Urlaub  " }]);
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.sperrtermine, [{ id: "s1", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "Urlaub" }]);
  // Uhrzeiten werden bei ganztägig verworfen
  assert.equal(p([{ id: "s", von_datum: "2027-01-12", ganztags: true, von: "10:00", bis: "12:00" }]).wert.sperrtermine[0].von, "");
  assert.match(p([{ von_datum: "" }]).fehler["sperre-0"], /ersten Tag/);
  assert.match(p([{ von_datum: "2027-01-12", bis_datum: "2027-01-10" }]).fehler["sperre-0"], /vor dem ersten/);
  assert.match(p([{ von_datum: "2027-01-12", ganztags: false, von: "14:00" }]).fehler["sperre-0"], /beide Uhrzeiten/);
  assert.match(p([{ von_datum: "2027-01-12", ganztags: false, von: "14:00", bis: "12:00" }]).fehler["sperre-0"], /Ende liegt vor/);
  // über mehrere Tage darf das Ende früher am Tag liegen
  assert.deepEqual(p([{ id: "s", von_datum: "2027-01-12", bis_datum: "2027-01-13", ganztags: false, von: "14:00", bis: "12:00" }]).fehler, {});
  // Neue Sperrtermine bekommen eine Kennung
  assert.ok(p([{ von_datum: "2027-01-12" }]).wert.sperrtermine[0].id);
  // Aus einer Anfrage übernommen (W4b-2): Herkunft und „weich“ bleiben beim Speichern.
  assert.deepEqual(p([{ id: "x", von_datum: "2027-01-12", quelle: "anfrage:an-1", weich: true }]).wert.sperrtermine[0], { id: "x", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "", quelle: "anfrage:an-1", weich: true });
  // Fremde Herkunft oder „weich“ ohne Herkunft: verworfen (eigene Sperren bleiben hart).
  assert.deepEqual(Object.keys(p([{ id: "x", von_datum: "2027-01-12", quelle: "irgendwas", weich: true }]).wert.sperrtermine[0]).sort(), ["bis", "bis_datum", "ganztags", "grund", "id", "von", "von_datum"]);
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

test("Besetzung: Rollen und Aufgaben getrennt, Auswahl nach Abteilung", () => {
  const personen = [
    { id: "a", rufname: "Ana", abteilungen: ["Ensemble"] },
    { id: "t", rufname: "Tom", abteilungen: ["Technik"] },
    { id: "m", rufname: "Mia", abteilungen: ["Regie", "Ensemble"] },
    { id: "o", rufname: "Ole", abteilungen: [] },
    { id: "x", rufname: "Xaver", abteilungen: ["Technik"], archiviert: true },
  ];
  // Raten bei alten Daten
  assert.equal(b.besetzungArt({ person_id: "a" }, personen), "rolle");
  assert.equal(b.besetzungArt({ person_id: "t" }, personen), "aufgabe");
  assert.equal(b.besetzungArt({ person_id: "m" }, personen), "rolle", "auch auf der Bühne -> Rolle");
  assert.equal(b.besetzungArt({ person_id: "o" }, personen), "rolle");
  assert.equal(b.besetzungArt({ person_id: null }, personen), "rolle");
  assert.equal(b.besetzungArt({ art: "aufgabe", person_id: "a" }, personen), "aufgabe", "gesetzte Art gilt");
  // Prüfung behält die Art und zählt je Art
  const { fehler, wert } = b.produktionPruefen(
    { titel: "X", besetzung: [{ id: "1", art: "rolle", rolle: "Medea" }, { id: "2", art: "aufgabe", rolle: "Licht" }, { id: "3", art: "aufgabe", rolle: "", person_id: null }] },
    personen,
  );
  assert.deepEqual(wert.besetzung.map((z) => z.art), ["rolle", "aufgabe", "aufgabe"]);
  assert.match(fehler["besetzung-2"], /^Aufgabe 2 ist leer/);
  // Auswahl nach Abteilung
  const g = (art, akt) => b.personenNachAbteilung(personen, art, akt).map((x) => [x.abteilung, x.personen.map((p) => p.id)]);
  assert.deepEqual(g("rolle"), [["Ensemble", ["a", "m"]], ["Regie", ["m"]], ["Technik", ["t"]], ["Ohne Abteilung", ["o"]]]);
  assert.deepEqual(g("aufgabe"), [["Regie", ["m"]], ["Technik", ["t"]], ["Ensemble", ["a", "m"]], ["Ohne Abteilung", ["o"]]]);
  assert.deepEqual(g("aufgabe", "x")[1], ["Technik", ["t", "x"]], "archiviert nur, wenn schon eingetragen");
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

test("D1a-Daten (Version 2) bekommen Termine und Gruppen, Original bleibt", () => {
  const v2 = { format: FORMAT, version: 2, name: "X", zeitraeume: [], personen: [], spielstaetten: [], produktionen: [{ id: "p", titel: "A", besetzung: [] }] };
  const d = normalisieren(v2);
  assert.equal(d.version, 3);
  assert.deepEqual(d.termine, []);
  assert.deepEqual(d.produktionen[0].gruppen, []);
  assert.equal(v2.termine, undefined);
  assert.equal(v2.produktionen[0].gruppen, undefined);
});

test("Produktion: Gruppen zeigen nur auf Rollen der eigenen Besetzung", () => {
  const { fehler, wert } = b.produktionPruefen({
    id: "p",
    titel: "Salz",
    besetzung: [{ id: "r1", rolle: "Ina" }, { id: "r2", rolle: "Ole" }],
    gruppen: [{ id: "g", name: " Szene  3 ", rollen: ["r1", "weg", "r1"] }],
  });
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.gruppen, [{ id: "g", name: "Szene 3", rollen: ["r1"] }]);
  assert.ok(b.produktionPruefen({ titel: "X", gruppen: [{ id: "g", name: "" }] }).fehler["gruppe-0"]);
  assert.ok(b.produktionPruefen({ titel: "X", gruppen: [{ id: "g", name: "A" }, { id: "h", name: "a" }] }).fehler.gruppen);
});

test("Termine schützen Raum, Produktion, Person und Gruppe vor dem Löschen", () => {
  let d = leer();
  d = b.eintragSetzen(d, "personen", { id: "a", rufname: "Ana" });
  d = b.eintragSetzen(d, "spielstaetten", { id: "s", name: "Halle", raeume: [{ id: "r", name: "Saal" }, { id: "r2", name: "Foyer" }] });
  d = b.eintragSetzen(d, "produktionen", { id: "p", titel: "Salz", besetzung: [], gruppen: [{ id: "g", name: "Szene 3", rollen: [] }] });
  d = {
    ...d,
    termine: [
      { id: "t1", datum: "2027-01-13", raum_id: "r", produktion_id: null, beteiligte: [{ typ: "person", person_id: "a" }] },
      { id: "t2", datum: "2027-01-12", raum_id: null, produktion_id: null, beteiligte: [{ typ: "gruppe", produktion_id: "p", gruppe_id: "g" }] },
    ],
  };
  assert.deepEqual(b.verweise(d, "personen", "a"), ["1 Termin (am 13.01.2027)"]);
  assert.deepEqual(b.verweise(d, "produktionen", "p"), ["1 Termin (am 12.01.2027)"]);
  assert.deepEqual(b.verweise(d, "spielstaetten", "s"), ["1 Termin (am 13.01.2027)"]);
  assert.throws(() => b.loeschen(d, "personen", "a"), /Wird noch gebraucht: 1 Termin/);
  // Ungebrauchten Raum darf man entfernen, gebrauchten nicht:
  assert.doesNotThrow(() => b.eintragSetzen(d, "spielstaetten", { id: "s", name: "Halle", raeume: [{ id: "r", name: "Saal" }] }));
  assert.throws(() => b.eintragSetzen(d, "spielstaetten", { id: "s", name: "Halle", raeume: [{ id: "r2", name: "Foyer" }] }), /Raum „Saal“ wird noch gebraucht/);
  // Gebrauchte Gruppe darf nicht verschwinden:
  assert.throws(() => b.eintragSetzen(d, "produktionen", { id: "p", titel: "Salz", besetzung: [], gruppen: [] }), /Gruppe „Szene 3“ wird noch gebraucht/);
  // Mehrere Termine: "ab" frühestem Datum
  d = { ...d, termine: [...d.termine, { id: "t3", datum: "2027-01-02", raum_id: "r", beteiligte: [] }] };
  assert.deepEqual(b.raumVerweise(d, "r"), ["2 Termine (ab 02.01.2027)"]);
});

test("Sichtbar: sortiert, Archiv nur auf Wunsch", () => {
  const l = [{ name: "Ölmühle" }, { name: "Atelier", archiviert: true }, { name: "Zeche" }];
  assert.deepEqual(b.sichtbar(l, false).map((e) => e.name), ["Ölmühle", "Zeche"]);
  assert.deepEqual(b.sichtbar(l, true).map((e) => e.name), ["Atelier", "Ölmühle", "Zeche"]);
  assert.equal(b.dauerText(105), "1 h 45 min");
  assert.equal(b.dauerText(60), "1 h");
});

console.log(`\n${n} Tests bestanden.`);
