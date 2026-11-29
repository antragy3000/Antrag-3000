// Tests für die Links für Mitwirkende (src/lib/weblinks.js). Start: npm test
import assert from "node:assert/strict";
import * as wl from "../src/lib/weblinks.js";
import * as b from "../src/lib/bestand.js";
import { mitAktuellemTeam } from "../src/lib/team.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { readFileSync } from "node:fs";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("weblinks.js");

const HEUTE = "2026-11-29";
/** Vorhersagbarer „Zufall“: jedes Mal andere Bytes. */
function zaehler(start = 1) {
  let i = start;
  return (k) => Uint8Array.from({ length: k }, () => i++ % 256);
}
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
  d.zeitraeume = [
    { id: "z0", name: "Alt", art: "saison", von: "2025-09-01", bis: "2026-07-31", archiviert: false },
    { id: "z1", name: "Spielzeit", art: "saison", von: "2026-09-01", bis: "2027-07-31", archiviert: false },
  ];
  d.personen = [
    { id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
    { id: "max", rufname: "Max", name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false },
  ];
  return normalisieren(d);
}

test("Schlüssel: 128 Bit, für Links geeignet, nie gleich", () => {
  const s = wl.neuerSchluessel();
  assert.match(s, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(wl.neuerSchluessel(), s);
  assert.throws(() => wl.neuerSchluessel(() => new Uint8Array(8)));
});

test("Ältere Daten ohne Liste bekommen eine leere", () => {
  const d = beispiel();
  delete d.weblinks;
  assert.deepEqual(normalisieren(d).weblinks, []);
});

test("Gültig bis: Ende des laufenden Zeitraums, sonst halbes Jahr", () => {
  assert.equal(wl.standardAblauf(beispiel(), HEUTE), "2027-07-31");
  assert.equal(wl.standardAblauf({ ...beispiel(), zeitraeume: [] }, HEUTE), "2027-05-30");
  // Zwischen zwei Zeiträumen: der nächste.
  assert.equal(wl.standardAblauf(beispiel(), "2026-08-15"), "2027-07-31");
});

test("Anlegen: zwei verschiedene Schlüssel, nur ein Link je Person", () => {
  const d = wl.linkAnlegen(beispiel(), "lea", HEUTE, undefined, zaehler());
  const l = wl.linkVon(d, "lea");
  assert.match(l.id, /^wl-[0-9a-f]{18}$/);
  assert.notEqual(l.seite_schluessel, l.kalender_schluessel);
  assert.equal(l.gueltig_bis, "2027-07-31");
  assert.equal(wl.status(d, l, HEUTE), "aktiv");
  assert.throws(() => wl.linkAnlegen(d, "lea", HEUTE), /schon einen Link/);
  assert.throws(() => wl.linkAnlegen(d, "gibtsnicht", HEUTE));
  assert.throws(() => wl.linkAnlegen(beispiel(), "max", HEUTE, "2026-01-01"), /Vergangenheit/);
  assert.throws(() => wl.linkAnlegen(beispiel(), "max", HEUTE, "kaputt"));
});

test("Adressen: Schlüssel nur hinter #, Kalender eigener Schlüssel", () => {
  const l = wl.linkVon(wl.linkAnlegen(beispiel(), "lea", HEUTE), "lea");
  const a = wl.adressen(l);
  assert.equal(a.seite, `${wl.WEB_BASIS}/mitwirken/#s=${l.seite_schluessel}&k=${l.kalender_schluessel}`);
  assert.ok(a.kalender.includes(l.kalender_schluessel) && !a.kalender.includes(l.seite_schluessel));
  assert.equal(wl.adressen(null), null);
});

test("Sperren lässt einen Grabstein ohne Schlüssel", () => {
  let d = wl.linkAnlegen(beispiel(), "lea", HEUTE);
  const l = wl.linkVon(d, "lea");
  d = wl.linkSperren(d, l.id, "2026-12-01");
  assert.equal(d.weblinks.length, 1);
  assert.deepEqual(d.weblinks[0], { id: l.id, person_id: "lea", angelegt_am: HEUTE, gueltig_bis: l.gueltig_bis, gesperrt_am: "2026-12-01", gemeldet: false });
  assert.equal(wl.linkVon(d, "lea"), null);
  assert.equal(wl.adressen(d.weblinks[0]), null);
  assert.throws(() => wl.linkSperren(d, l.id, HEUTE), /nicht \(mehr\)/);
  assert.equal(wl.aktiveLinks(d, HEUTE).length, 0);
});

test("Erneuern: alter Link gesperrt, neuer mit neuen Schlüsseln und gleichem Ablauf", () => {
  let d = wl.linkAnlegen(beispiel(), "lea", HEUTE, "2027-03-01");
  const alt = wl.linkVon(d, "lea");
  d = wl.linkErneuern(d, alt.id, HEUTE);
  const neu = wl.linkVon(d, "lea");
  assert.notEqual(neu.id, alt.id);
  assert.notEqual(neu.seite_schluessel, alt.seite_schluessel);
  assert.notEqual(neu.kalender_schluessel, alt.kalender_schluessel);
  assert.equal(neu.gueltig_bis, "2027-03-01");
  assert.equal(d.weblinks.length, 2);
  assert.ok(!JSON.stringify(d.weblinks).includes(alt.seite_schluessel), "alter Schlüssel ist weg");
});

test("Abgelaufen und verlängern; archivierte Person ruht", () => {
  let d = wl.linkAnlegen(beispiel(), "lea", HEUTE, "2026-12-31");
  const l = wl.linkVon(d, "lea");
  assert.equal(wl.status(d, l, "2027-01-01"), "abgelaufen");
  assert.deepEqual(wl.aktiveLinks(d, "2027-01-01"), []);
  d = wl.ablaufSetzen(d, l.id, "2027-06-30", "2027-01-01");
  assert.equal(wl.status(d, wl.linkVon(d, "lea"), "2027-01-01"), "aktiv");
  assert.throws(() => wl.ablaufSetzen(d, l.id, "2026-12-01", "2027-01-01"));
  const arch = b.archivieren(d, "personen", "lea");
  assert.equal(wl.status(arch, wl.linkVon(arch, "lea"), HEUTE), "archiviert");
  assert.deepEqual(wl.aktiveLinks(arch, HEUTE), []);
  assert.throws(() => wl.linkAnlegen(b.archivieren(beispiel(), "personen", "max"), "max", HEUTE), /archivierte/);
});

test("Person löschen sperrt ihren Link (kein hängender gültiger Link)", () => {
  let d = wl.linkAnlegen(wl.linkAnlegen(beispiel(), "lea", HEUTE), "max", HEUTE);
  d = b.loeschen(d, "personen", "lea", "2026-12-02");
  const lea = d.weblinks.find((l) => l.person_id === "lea");
  assert.equal(lea.gesperrt_am, "2026-12-02");
  assert.equal(lea.seite_schluessel, undefined);
  assert.equal(wl.status(d, wl.linkVon(d, "max"), HEUTE), "aktiv", "andere bleiben");
});

test("Strg+Z: Sperren, Termin ändern, zweimal zurück – Link bleibt gesperrt", () => {
  // So macht es App.svelte: Link-Änderungen kommen nicht in den Verlauf, und
  // jedes Rückgängig übernimmt Team + Links vom aktuellen Stand.
  const rueck = (vorher, aktuell) => wl.mitAktuellenLinks(mitAktuellemTeam(vorher, aktuell), aktuell);
  const verlauf = [];
  const s0 = wl.linkAnlegen(beispiel(), "lea", HEUTE); // Anlegen: nicht im Verlauf
  const l = wl.linkVon(s0, "lea");
  verlauf.push(s0); // irgendeine normale Änderung davor
  const s1 = { ...s0, name: "Umbenannt" };
  const s2 = wl.linkSperren(s1, l.id, HEUTE); // nicht im Verlauf
  verlauf.push(s2);
  const s3 = { ...s2, termine: [{ id: "t" }] };
  const z1 = rueck(verlauf.pop(), s3);
  const z2 = rueck(verlauf.pop(), z1);
  assert.equal(z2.name, "Freie Bühne", "der Plan ist zurück");
  assert.equal(wl.linkVon(z2, "lea"), null, "der gesperrte Link bleibt gesperrt");
  assert.equal(z2.weblinks[0].gesperrt_am, HEUTE);
});

test("Anzeige", () => {
  const d = wl.linkAnlegen(beispiel(), "lea", HEUTE, "2027-07-31");
  assert.equal(wl.statusText(d, wl.linkVon(d, "lea"), HEUTE), "Link gültig bis 31.07.2027");
  assert.equal(wl.statusText(d, null, HEUTE), "Kein Link");
  const gesperrt = wl.linkSperren(d, wl.linkVon(d, "lea").id, "2026-12-03");
  assert.equal(wl.statusText(gesperrt, null, HEUTE, "lea"), "Kein Link (zuletzt gesperrt am 03.12.2026)");
  assert.equal(wl.statusText(d, wl.linkVon(d, "lea"), "2027-08-01"), "Link abgelaufen am 31.07.2027");
});

test("W2: jede Änderung ist erst einmal „nicht gemeldet“", () => {
  let d = wl.linkAnlegen(beispiel(), "lea", HEUTE);
  const id = wl.linkVon(d, "lea").id;
  assert.equal(wl.ungemeldet(d).length, 1);
  d = { ...d, weblinks: d.weblinks.map((l) => ({ ...l, gemeldet: true })) };
  assert.equal(wl.ungemeldet(d).length, 0);
  assert.equal(wl.angemeldet(d).length, 1);
  assert.equal(wl.ungemeldet(wl.ablaufSetzen(d, id, "2027-01-31", HEUTE)).length, 1, "verlängert");
  const gesperrt = wl.linkSperren(d, id, HEUTE);
  assert.equal(wl.sperreOffen(gesperrt).length, 1, "Sperre noch nicht beim Server");
  assert.equal(wl.sperreOffen(b.loeschen(d, "personen", "lea", HEUTE)).length, 1, "Person gelöscht");
  assert.equal(wl.ungemeldet(wl.alleUngemeldet(d)).length, 1, "neue Team-Verbindung");
});

test("W2: Antwort des Servers übernehmen – nur, was unterwegs nicht geändert wurde", () => {
  let d = wl.linkAnlegen(wl.linkAnlegen(beispiel(), "lea", HEUTE), "max", HEUTE);
  const lea = wl.linkVon(d, "lea");
  const max = wl.linkVon(d, "max");
  const gesendet = [lea, max].map((l) => ({ id: l.id, stand: wl.stand(l) }));
  // Während der Server antwortet, sperrt jemand Max' Link.
  const inzwischen = wl.linkSperren(d, max.id, HEUTE);
  const neu = wl.abgleichAnwenden(inzwischen, gesendet, [{ link_id: lea.id, ergebnis: "ok" }, { link_id: max.id, ergebnis: "ok" }], HEUTE);
  assert.equal(wl.linkVon(neu, "lea").gemeldet, true);
  assert.equal(neu.weblinks.find((l) => l.id === max.id).gemeldet, false, "Sperre muss noch raus");
  // Fehler: bleibt offen.
  const f = wl.abgleichAnwenden(d, gesendet, [{ link_id: lea.id, ergebnis: "fehler" }], HEUTE);
  assert.equal(wl.linkVon(f, "lea").gemeldet, false);
  // Server kennt den Link nur noch gesperrt (alte Sicherung): auch hier sperren.
  const g = wl.abgleichAnwenden(d, gesendet, [{ link_id: lea.id, ergebnis: "gesperrt" }], HEUTE);
  assert.equal(wl.linkVon(g, "lea"), null);
  const grab = g.weblinks.find((l) => l.id === lea.id);
  assert.equal(grab.seite_schluessel, undefined);
  assert.equal(grab.gemeldet, true);
});

test("Trennen mit offener Sperre nur mit „trotzdem“", () => {
  let d = wl.linkAnlegen(beispiel(), "lea", HEUTE);
  assert.equal(wl.trennenHindernis(d, false), "", "nur neuer Link offen: kein Hindernis");
  d = wl.linkSperren(d, wl.linkVon(d, "lea").id, HEUTE);
  assert.match(wl.trennenHindernis(d, false), /Lea/);
  assert.equal(wl.trennenHindernis(d, true), "");
  // Gemeldet: kein Hindernis mehr.
  const g = wl.abgleichAnwenden(d, d.weblinks.map((l) => ({ id: l.id, stand: wl.stand(l) })), d.weblinks.map((l) => ({ link_id: l.id, ergebnis: "ok" })), HEUTE);
  assert.equal(wl.trennenHindernis(g, false), "");
});

test("Sicherung einlesen: Links werden neu gemeldet (Server kennt Sperren von später)", () => {
  // Stand in der Sicherung: Leas Link gültig und „gemeldet“.
  let d = wl.linkAnlegen(beispiel(), "lea", HEUTE);
  const lea = wl.linkVon(d, "lea");
  d = wl.abgleichAnwenden(d, [{ id: lea.id, stand: wl.stand(lea) }], [{ link_id: lea.id, ergebnis: "ok" }], HEUTE);
  assert.equal(wl.ungemeldet(d).length, 0);
  // Nach dem Einlesen: wieder offen …
  const eingelesen = wl.alleUngemeldet(d);
  assert.equal(wl.ungemeldet(eingelesen).length, 1);
  // … und der Server antwortet „gesperrt“ (seit der Sicherung gesperrt).
  const l = wl.ungemeldet(eingelesen)[0];
  const nachher = wl.abgleichAnwenden(eingelesen, [{ id: l.id, stand: wl.stand(l) }], [{ link_id: l.id, ergebnis: "gesperrt" }], HEUTE);
  assert.equal(wl.linkVon(nachher, "lea"), null, "toter Link nicht mehr als gültig gezeigt");
  // Der Einlese-Weg nutzt das wirklich.
  const quelle = readFileSync(new URL("../src/lib/tresor.js", import.meta.url), "utf8");
  const teil = quelle.slice(quelle.indexOf("export async function sicherungLesen"), quelle.indexOf("export async function erstellenAus"));
  assert.ok(teil.includes("return alleUngemeldet(normalisieren("), "sicherungLesen meldet Links neu");
});

console.log(`  ${n} Tests bestanden.`);
