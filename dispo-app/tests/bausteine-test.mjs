// Tests für die Bausteine (src/lib/bausteine.js, Fragebogen F1).
// Start: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as b from "../src/lib/bausteine.js";
import * as st from "../src/lib/stufen.js";
import * as T from "../src/lib/teamstand.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("bausteine.js");

const JETZT = "2027-01-02T10:00:00.000Z";
const leer = () => neueOrganisation("Freie Bühne", JETZT, "0.1.0");

test("Ohne Auswahl ist alles sichtbar (alte Daten, Sicherungen, beigetretene Organisationen)", () => {
  const d = leer();
  assert.equal(b.gefragt(d), false);
  for (const x of b.BAUSTEINE) assert.equal(b.sichtbar(d, x.id), true, x.id);
  for (const s of ["spielplan", "gastspiele", "links", "eingang", "berichte", "honorare", "versionen", "zeitraeume", "woche", "termine"]) {
    assert.equal(b.seiteSichtbar(d, s), true, s);
  }
});

test("Abgewählt und leer: Bereich verschwindet; Grundstock bleibt immer", () => {
  const d = b.waehlen(leer(), { gastspiele: false, geld: false, mitwirkende: false });
  assert.equal(b.gefragt(d), true);
  assert.equal(b.seiteSichtbar(d, "gastspiele"), false);
  assert.equal(b.seiteSichtbar(d, "honorare"), false);
  assert.equal(b.seiteSichtbar(d, "links"), false);
  assert.equal(b.seiteSichtbar(d, "eingang"), false);
  assert.equal(b.seiteSichtbar(d, "spielplan"), true, "nicht genannt = an");
  for (const s of ["uebersicht", "woche", "personenplan", "termine", "produktionen", "spielstaetten", "personen", "sicherung", "einstellungen"]) {
    assert.equal(b.seiteSichtbar(d, s), true, s);
  }
  assert.equal(b.zustand(d, "gastspiele"), "aus");
});

test("Abgewählt, aber mit Einträgen: bleibt sichtbar (B1), auch archivierte zählen", () => {
  let d = b.waehlen(leer(), { gastspiele: false, berichte: false, vorstellungen: false, mitwirkende: false, team: false });
  d = { ...d, gastspiele: [{ id: "g", name: "Basel", archiviert: true }], berichte: [{ id: "b" }], weblinks: [{ id: "w", gesperrt: true }] };
  assert.equal(b.zustand(d, "gastspiele"), "aus_mit_daten");
  assert.equal(b.seiteSichtbar(d, "gastspiele"), true);
  assert.equal(b.seiteSichtbar(d, "berichte"), true);
  assert.equal(b.seiteSichtbar(d, "links"), true, "Links auf dem Server dürfen nie unsichtbar werden");
  assert.equal(b.seiteSichtbar(d, "eingang"), true);
  assert.equal(b.sichtbar(d, "vorstellungen"), false);
  d = { ...d, termine: [{ id: "t", art: "vorstellung" }] };
  assert.equal(b.sichtbar(d, "vorstellungen"), true);
  assert.equal(b.sichtbar({ ...d, weblinks: [] }, "team"), false);
  assert.equal(b.sichtbar({ ...d, team: { plan_id: "x" } }, "team"), true, "verbundenes Team bleibt sichtbar");
  assert.match(b.mitDatenText(d, "gastspiele"), /ein Eintrag da ist/);
});

test("Gastspiel nur am Termin zählt auch; Eingang und Anfragen zählen zu den Links", () => {
  const d = b.waehlen(leer(), { gastspiele: false, mitwirkende: false });
  assert.equal(b.sichtbar({ ...d, termine: [{ id: "t", gastspiel_id: "g" }] }, "gastspiele"), true);
  assert.equal(b.sichtbar({ ...d, anfragen: [{ id: "a" }] }, "mitwirkende"), true);
  assert.equal(b.sichtbar({ ...d, berichte_eingang: [{ id: "e" }] }, "mitwirkende"), true);
});

test("Umschalten ändert nur den einen Baustein, Unbekanntes wird abgelehnt", () => {
  let d = b.umschalten(leer(), "versionen", false);
  assert.equal(b.gewaehlt(d, "versionen"), false);
  assert.equal(b.gewaehlt(d, "berichte"), true);
  d = b.umschalten(d, "berichte", false);
  d = b.umschalten(d, "versionen", true);
  assert.equal(b.gewaehlt(d, "versionen"), true);
  assert.equal(b.gewaehlt(d, "berichte"), false);
  assert.throws(() => b.umschalten(d, "gibtsnicht", false), /gibt es nicht/);
  assert.deepEqual(Object.keys(d.anzeige.bausteine).sort(), b.BAUSTEINE.map((x) => x.id).sort());
});

test("Baustein aus einer neueren Version gilt als an; Unsinn in den Daten auch", () => {
  assert.equal(b.gewaehlt({ anzeige: { bausteine: { gastspiele: false } } }, "kommt_noch"), true);
  assert.equal(b.gewaehlt({ anzeige: "kaputt" }, "gastspiele"), true);
  assert.equal(b.gewaehlt({ anzeige: { bausteine: null } }, "gastspiele"), true);
});

test("Die Auswahl übersteht Normalisieren, Sicherung (JSON) und Einarbeiten vom Team", () => {
  const d = b.waehlen(leer(), { gastspiele: false });
  const n2 = normalisieren(JSON.parse(JSON.stringify(d)));
  assert.equal(b.gewaehlt(n2, "gastspiele"), false);
  // Einarbeiten: lokale Felder bleiben, was vom Team kommt, ändert die Auswahl nicht.
  const team = st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(d))), JSON.parse(JSON.stringify(st.stufe2Paket(d))));
  const r = T.zusammenfuehren(n2, T.LEER, team);
  assert.equal(b.gewaehlt(r.daten, "gastspiele"), false);
});

test("Die Auswahl geht nie ans Team (Stufe 1)", () => {
  const d = b.waehlen(leer(), { gastspiele: false, geld: false });
  for (const paket of [st.stufe3Paket(d), st.stufe2Paket(d)]) {
    assert.ok(!JSON.stringify(paket).includes("anzeige"), "anzeige im Paket");
    assert.ok(!JSON.stringify(paket).includes("bausteine"), "bausteine im Paket");
  }
});

test("Jede Seite gehört zu höchstens einem Baustein", () => {
  const alle = b.BAUSTEINE.flatMap((x) => x.seiten);
  assert.equal(new Set(alle).size, alle.length);
  assert.equal(b.bausteinVonSeite("eingang"), "mitwirkende");
  assert.equal(b.bausteinVonSeite("woche"), null);
});

test('Strg+Z holt einen alten Plan zurück, behält aber die aktuelle Auswahl', () => {
  const vorher = { ...leer(), termine: [{ id: 'alt' }] };
  const jetzt = b.umschalten({ ...vorher, termine: [] }, 'gastspiele', false);
  const r = b.mitAktuellerAnzeige(vorher, jetzt);
  assert.deepEqual(r.termine, [{ id: 'alt' }]);
  assert.equal(b.gewaehlt(r, 'gastspiele'), false);
  const ohne = b.mitAktuellerAnzeige(b.umschalten(vorher, 'geld', false), vorher);
  assert.equal('anzeige' in ohne, false);
});

test("Vorlagen nennen jeden Baustein genau einmal; „alles“ zeigt alles", () => {
  const ids = b.BAUSTEINE.map((x) => x.id).sort();
  for (const v of b.VORLAGEN) assert.deepEqual(Object.keys(v.bausteine).sort(), ids, v.id);
  const d = b.waehlen(leer(), b.VORLAGEN.find((v) => v.id === "alles").bausteine);
  for (const x of b.BAUSTEINE) assert.equal(b.gewaehlt(d, x.id), true);
  const p = b.waehlen(leer(), b.VORLAGEN.find((v) => v.id === "proben").bausteine);
  assert.equal(b.seiteSichtbar(p, "spielplan"), false);
  assert.equal(b.seiteSichtbar(p, "woche"), true);
});

test("Fragebogen öffnet sich nur bei neuen, leeren Organisationen von selbst – und nur bis gewählt", () => {
  const d = leer();
  assert.equal(b.vonSelbstFragen(d), true);
  assert.equal(b.vonSelbstFragen({ ...d, team: { plan_id: "x" } }), true, "frisch beigetreten zählt als neu");
  assert.equal(b.vonSelbstFragen({ ...d, personen: [{ id: "p" }] }), false, "wer schon plant, bekommt nur die Karte");
  assert.equal(b.vonSelbstFragen(b.allesZeigen(d)), false);
  assert.equal(b.gefragt(b.allesZeigen(d)), true);
  assert.deepEqual(b.auswahlVon(b.umschalten(d, "geld", false)).geld, false);
  assert.deepEqual(b.auswahlVon(d).geld, true);
});

test("Vorlage „Unabhängiges Festival“: Gastspiele und Spielplan an, die gewählte Vorlage wird gemerkt", () => {
  const v = b.VORLAGEN.find((x) => x.id === "festival");
  assert.ok(v, "Festival-Vorlage fehlt");
  let d = b.waehlen(leer(), v.bausteine, "festival");
  assert.equal(b.seiteSichtbar(d, "gastspiele"), true);
  assert.equal(b.seiteSichtbar(d, "spielplan"), true);
  assert.equal(b.vorlageVon(d), "festival");
  d = b.umschalten(d, "geld", false);
  assert.equal(b.vorlageVon(d), "festival", "Umschalten in den Einstellungen lässt die Vorlage stehen");
  assert.equal(b.vorlageVon(b.waehlen(d, v.bausteine, "")), "");
  assert.equal(b.vorlageVon(b.waehlen(d, v.bausteine, "gibtsnicht")), "");
  assert.equal(b.vorlageVon(leer()), "");
  for (const paket of [st.stufe3Paket(d), st.stufe2Paket(d)]) assert.ok(!JSON.stringify(paket).includes("festival"));
});

test("Felder in Fenstern: weg, wenn Bereich aus – außer es steht schon etwas darin", () => {
  const d = b.waehlen(leer(), { vorstellungen: false, gastspiele: false });
  assert.equal(b.feldZeigen(d, "vorstellungen", ""), false);
  assert.equal(b.feldZeigen(d, "vorstellungen", "  "), false);
  assert.equal(b.feldZeigen(d, "vorstellungen", "https://karten.example"), true);
  assert.equal(b.feldZeigen(d, "gastspiele", { kontakt: { name: "", telefon: "" }, parken: false }), false);
  assert.equal(b.feldZeigen(d, "gastspiele", { kontakt: { name: "", telefon: "0171" } }), true);
  assert.equal(b.feldZeigen(d, "gastspiele", null), false);
  assert.equal(b.feldZeigen(d, "berichte", ""), true, "gewählter Bereich zeigt immer");
  assert.equal(b.feldZeigen(leer(), "vorstellungen", ""), true, "ohne Auswahl alles");
});

test("Projekte aus Antrag 3000 machen den abgewählten Bereich „Zeiträume“ sichtbar (D5-5)", () => {
  const d = b.waehlen(leer(), { zeitraeume: false });
  assert.equal(b.seiteSichtbar(d, "zeitraeume"), false);
  const mit = { ...d, antrag_eingang: { uebergabe_id: "u", erstellt_am: "", organisation: { id: "o", name: "N" }, projekte: [{ id: "p" }], ausgeblendet: [] } };
  assert.equal(b.seiteSichtbar(mit, "zeitraeume"), true);
  assert.equal(b.zustand(mit, "zeitraeume"), "aus_mit_daten");
  assert.match(b.mitDatenText(mit, "zeitraeume"), /Projekte aus Antrag 3000/);
  const zwei = { ...mit, zeitraeume: [{ id: "z1" }, { id: "z2" }] };
  assert.match(b.mitDatenText(zwei, "zeitraeume"), /2 Einträge/);
  assert.equal(b.seiteSichtbar({ ...mit, antrag_eingang: { ...mit.antrag_eingang, projekte: [] } }, "zeitraeume"), false, "ohne Projekte wieder weg");
});

test("Jede Seite im Menü ist ausblendbar oder steht ausdrücklich im Grundstock", () => {
  const app = readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
  const anfang = app.indexOf("const GRUPPEN = [");
  const menue = [...app.slice(anfang, app.indexOf("</script>", anfang)).matchAll(/seite: "([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(menue.length > 10 && menue.includes("probeplan"), "Menü in App.svelte nicht gefunden");
  const fest = b.GRUNDSTOCK.map((g) => g.seite);
  for (const s of menue) assert.notEqual(fest.includes(s), b.bausteinVonSeite(s) !== null, `Seite „${s}“: genau eins von beidem (bausteine.js)`);
  assert.match(b.IMMER_DA, /Pläne & Versand/);
});

test("Probeplan: ausblendbar, bleibt aber mit Abläufen oder Szenen sichtbar", () => {
  // Wer vor diesem Bereich gewählt hat, behält ihn.
  assert.equal(b.seiteSichtbar({ ...leer(), anzeige: { bausteine: { geld: false } } }, "probeplan"), true);
  const d = b.waehlen(leer(), { probeplan: false });
  assert.equal(b.seiteSichtbar(d, "probeplan"), false);
  assert.equal(b.seiteSichtbar({ ...d, probeplaene: [{ id: "pp" }] }, "probeplan"), true);
  assert.equal(b.seiteSichtbar({ ...d, produktionen: [{ id: "p", szenen: [] }, { id: "q" }] }, "probeplan"), false);
  assert.equal(b.seiteSichtbar({ ...d, produktionen: [{ id: "p", szenen: [{ id: "s" }] }] }, "probeplan"), true);
  assert.equal(b.seiteSichtbar(b.waehlen(leer(), b.VORLAGEN.find((v) => v.id === "proben").bausteine), "probeplan"), true);
});

test("Links für Mitwirkende brauchen die Team-Karte: sie bleibt dann sichtbar, mit ehrlichem Grund", () => {
  const d = b.waehlen(leer(), b.VORLAGEN.find((v) => v.id === "tournee").bausteine);
  assert.equal(b.gewaehlt(d, "team"), false);
  assert.equal(b.sichtbar(d, "team"), true);
  assert.equal(b.zustand(d, "team"), "aus_mit_daten");
  assert.match(b.mitDatenText(d, "team"), /Links für Mitwirkende/);
  assert.match(b.mitDatenText({ ...d, team: { plan_id: "x" } }, "team"), /mit einem Team verbunden/);
  assert.equal(b.zustand(b.umschalten(d, "mitwirkende", false), "team"), "aus");
});

test("Laufende Umfragen halten „Links für Mitwirkende“ sichtbar", () => {
  const d = b.waehlen(leer(), { mitwirkende: false });
  assert.equal(b.sichtbar({ ...d, umfragen: [{ id: "u" }] }, "mitwirkende"), true);
});

console.log(`  ${n} Tests bestanden`);
