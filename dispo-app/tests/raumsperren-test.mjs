// Tests für Raumsperren (RL2): eintragen, anzeigen, warnen, im Team teilen.
// Start: npm test
import assert from "node:assert/strict";
import * as b from "../src/lib/bestand.js";
import * as ra from "../src/lib/raeume.js";
import * as k from "../src/lib/konflikte.js";
import * as st from "../src/lib/stufen.js";
import * as T from "../src/lib/teamstand.js";
import { bezeichnung, unterschiede } from "../src/lib/teamabgleich.js";
import { raster } from "../src/lib/plan.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("Raumsperren");

const termin = (id, raum_id, datum, von, bis, x = {}) => ({ id, art: "probe", titel: id, datum, von, bis, produktion_id: null, raum_id, status: "fest", beteiligte: [], hinweis: "", notiz: "", serie: null, ...x });
const sperre = (id, raum_id, von_datum, bis_datum, x = {}) => ({ id, raum_id, von_datum, bis_datum, ganztags: true, von: "", bis: "", grund: "", ...x });
function beispiel() {
  const d = neueOrganisation("Test", "2026-12-13T10:00:00.000Z", "0.2.0");
  d.spielstaetten = [
    { id: "haus", name: "Haupthaus", adresse: "", raeume: [{ id: "gross", name: "Große Bühne" }, { id: "pb", name: "Probebühne 1" }] },
    { id: "sued", name: "Proberaum Süd", adresse: "Gartenstr. 8", raeume: [{ id: "ps", name: "Proberaum Süd" }] },
  ];
  d.raumsperren = [sperre("s1", "ps", "2027-01-18", "2027-01-22", { grund: "Boden wird erneuert" }), sperre("s2", "gross", "2027-01-19", "2027-01-19", { ganztags: false, von: "14:00", bis: "18:00" })];
  return normalisieren(d);
}
const senden = (d) => st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(d))), JSON.parse(JSON.stringify(st.stufe2Paket(d))));

test("Ältere Daten ohne Raumsperren bekommen eine leere Liste, Kaputtes fällt weg", () => {
  const { raumsperren, ...alt } = neueOrganisation("A", "2026-01-01", "0.1.0");
  assert.deepEqual(raumsperren, []);
  assert.deepEqual(normalisieren(alt).raumsperren, []);
  assert.deepEqual(normalisieren({ ...alt, raumsperren: [null, "x", { id: "a" }, { id: "b", raum_id: "r" }] }).raumsperren, []);
});

test("Prüfen: Fehler nennen die Zeile, gültige Zeilen behalten ihren Raum", () => {
  const { fehler } = ra.sperrenPruefen([sperre("a", "pb", "", ""), sperre("b", "pb", "2027-01-05", "2027-01-04"), sperre("c", "pb", "2027-01-05", "2027-01-05", { ganztags: false })]);
  assert.match(fehler["sperre-0"], /^Sperre 1: .*ersten Tag/);
  assert.match(fehler["sperre-1"], /^Sperre 2: .*vor dem ersten/);
  assert.match(fehler["sperre-2"], /^Sperre 3: .*Uhrzeiten/);
  const gut = ra.sperrenPruefen([{ ...sperre("a", "pb", "2027-01-05", ""), grund: "  Wasser  schaden ", quelle: "anfrage:x" }]);
  assert.deepEqual(gut, { fehler: {}, wert: [sperre("a", "pb", "2027-01-05", "2027-01-05", { grund: "Wasser schaden" })] });
});

test("Speichern ersetzt nur, was im Formular stand – Neues vom Team bleibt", () => {
  const d = beispiel();
  const vomTeam = { ...d, raumsperren: [...d.raumsperren, sperre("team", "ps", "2027-02-01", "2027-02-01")] };
  const neu = ra.sperrenSetzen(vomTeam, ["s1"], [sperre("neu", "ps", "2027-03-01", "2027-03-02")]);
  assert.deepEqual(neu.raumsperren.map((s) => s.id), ["s2", "team", "neu"]);
  // Eine Sperre für einen Raum, den es nicht (mehr) gibt, wird nicht angelegt.
  assert.deepEqual(ra.sperrenSetzen(d, [], [sperre("x", "weg", "2027-03-01", "2027-03-02")]).raumsperren.length, 2);
});

test("Warnung „Raum gesperrt“ – nur bei Überschneidung, abgesagt zählt nicht", () => {
  const d = beispiel();
  d.termine = [
    termin("Leseprobe", "ps", "2027-01-22", "19:00", "22:00"),
    termin("danach", "ps", "2027-01-23", "10:00", "12:00"),
    termin("vorher", "gross", "2027-01-19", "10:00", "14:00"), // endet genau zum Beginn
    termin("drin", "gross", "2027-01-19", "17:00", "19:00"),
    termin("weg", "ps", "2027-01-20", "10:00", "12:00", { status: "abgesagt" }),
    termin("andere", "pb", "2027-01-20", "10:00", "12:00"),
  ];
  const w = k.konflikte(d).filter((x) => x.art === "raumsperre");
  assert.deepEqual(w.map((x) => [x.termine[0], x.wert]), [["drin", 60], ["Leseprobe", 180]]);
  assert.equal(w[1].kurz, "Raum gesperrt");
  assert.match(w[1].text, /^Proberaum Süd ist vom Mo 18\.01\.2027 bis Fr 22\.01\.2027 gesperrt \(Boden wird erneuert\), aber für „Leseprobe“ am Fr 22\.01\.2027/);
  // „bewusst so“ gilt für genau dieses Paar aus Sperre und Termin.
  const q = k.quittieren(d, w[1], "ok", "2027-01-01");
  assert.deepEqual(k.offene(k.konflikte(q)).map((x) => x.termine[0]), ["drin"]);
});

test("Über Nacht in einen gesperrten Tag hinein wird auch gewarnt", () => {
  const d = beispiel();
  d.termine = [termin("Nacht", "ps", "2027-01-17", "22:00", "02:00")];
  assert.equal(k.konflikte(d).filter((x) => x.art === "raumsperre").length, 1);
  assert.equal(ra.raumBelegung({ ...d, termine: [] }, d.termine[0]).get("ps"), "gesperrt bis 22.01.");
});

test("Raum-Auswahl: „gesperrt“ mit Ende oder Uhrzeit, zusammen mit „belegt“", () => {
  const d = beispiel();
  d.termine = [termin("x", "gross", "2027-01-19", "15:00", "16:00")];
  const m = ra.raumBelegung(d, termin("neu", null, "2027-01-19", "13:00", "17:00"));
  assert.equal(m.get("ps"), "gesperrt bis 22.01.");
  assert.equal(m.get("gross"), "gesperrt 14:00–18:00, belegt 15:00–16:00");
  assert.equal(m.has("pb"), false);
  assert.equal(ra.raumBelegung(d, termin("neu", null, "2027-01-22", "13:00", "17:00")).get("ps"), "gesperrt");
  assert.equal(ra.raumBelegung(d, termin("neu", null, "2027-01-19", "10:00", "14:00")).has("gross"), false);
});

test("Seite: laufende und kommende Sperren, kurz geschrieben", () => {
  const d = beispiel();
  assert.equal(ra.sperrHinweis(d, "ps", "2027-01-22"), "gesperrt 18.–22.01.2027");
  assert.equal(ra.sperrHinweis(d, "ps", "2027-01-23"), "");
  d.raumsperren.push(sperre("s0", "ps", "2027-01-05", "2027-01-05"));
  assert.equal(ra.sperrHinweis(d, "ps", "2026-12-13"), "gesperrt 05.01.2027 und 1 weitere");
  assert.equal(ra.sperreZeit(sperre("a", "x", "2026-12-28", "2027-01-03")), "28.12.2026–03.01.2027");
  assert.equal(ra.sperreZeit(sperre("a", "x", "2027-01-28", "2027-02-03")), "28.01.–03.02.2027");
  assert.equal(ra.sperreZeit(d.raumsperren[1]), "19.01.2027, 14:00–18:00");
});

test("Wochenplan: gesperrte Tage je Raum, mit Grund – auch ohne Termin", () => {
  const z = raster(beispiel(), "2027-01-18", "raeume").zeilen;
  const ps = z.find((x) => x.schluessel === "ps");
  assert.deepEqual(ps.sperren.map((x) => x[0] ?? ""), ["ganztägig", "ganztägig", "ganztägig", "ganztägig", "ganztägig", "", ""]);
  assert.deepEqual(ps.gruende[0], ["Boden wird erneuert"]);
  assert.deepEqual(z.find((x) => x.schluessel === "gross").sperren[1], ["14:00–18:00"]);
});

test("Raum weg = Sperre weg; Sperren verhindern das Löschen nicht", () => {
  const d = beispiel();
  assert.deepEqual(ra.raumLoeschen(d, "ps").raumsperren.map((s) => s.id), ["s2"]);
  assert.deepEqual(b.loeschen(d, "spielstaetten", "haus").raumsperren.map((s) => s.id), ["s1"]);
  const haus = { ...d.spielstaetten[0], raeume: d.spielstaetten[0].raeume.filter((r) => r.id !== "gross") };
  assert.deepEqual(b.eintragSetzen(d, "spielstaetten", haus).raumsperren.map((s) => s.id), ["s1"]);
  // Archivieren lässt sie stehen.
  assert.equal(ra.raumArchivieren(d, "ps", true).raumsperren.length, 2);
});

test("Umziehen an einen eigenen Ort behält die Sperre", () => {
  const d = beispiel();
  d.raumsperren.push(sperre("s3", "pb", "2027-01-05", "2027-01-05"));
  const e = ra.raumSpeichern(d, { ...ra.raumFormular(d, "pb"), wo: ra.EIGEN, adresse: "Weg 2" });
  assert.deepEqual(e.fehler, {});
  assert.equal(normalisieren(e.daten).raumsperren.length, 3);
});

// ---- Team ----

test("Wächter: nur Sperren buchbarer Räume gehen zum Server – ohne Grund, nie vergangene", () => {
  const d = beispiel();
  const raum = (id) => d.spielstaetten.flatMap((s) => s.raeume).find((r) => r.id === id);
  raum("ps").buchbar = true;
  d.raumsperren = [
    { ...sperre("s1", "ps", "2027-01-18", "2027-01-22", { grund: "Boden wird erneuert" }), notiz: "NEU-GEHEIM" },
    sperre("alt", "ps", "2026-12-01", "2027-01-19", { grund: "Läuft noch" }),
    sperre("vorbei", "ps", "2026-12-01", "2027-01-18", { grund: "Vorbei" }),
    sperre("kaputt", "ps", "2027-02-30", "2027-02-30"),
    sperre("fremd", "pb", "2027-01-18", "2027-01-22", { grund: "Anderer Raum" }),
  ];
  const p3 = st.stufe3Paket(d, "2027-01-19");
  assert.deepEqual(p3.raumsperren.map((s) => s.id), ["s1", "alt"]);
  assert.deepEqual(Object.keys(p3.raumsperren[0]).sort(), ["bis", "bis_datum", "ganztags", "id", "raum_id", "von", "von_datum"]);
  for (const g of ["Boden", "Läuft noch", "NEU-GEHEIM", "Anderer Raum", "grund"]) assert.ok(!JSON.stringify(p3).includes(g), g);
  assert.equal(p3.version, 2);
  // Archiviert oder Häkchen aus: nichts mehr davon.
  raum("ps").archiviert = true;
  assert.ok(!("raumsperren" in st.stufe3Paket(d, "2027-01-19")));
  Object.assign(raum("ps"), { archiviert: false, buchbar: false });
  assert.ok(!("raumsperren" in st.stufe3Paket(d, "2027-01-19")));
  // Planungsrechner lesen die Sperren nur aus Stufe 2 (dort mit Grund).
  raum("ps").buchbar = true;
  const team = st.ausPaketen(st.stufe3Paket(d, "2027-01-19"), st.stufe2Paket(d));
  assert.equal(team.listen.raumsperren.length, 5);
  assert.equal(team.listen.raumsperren[0].grund, "Boden wird erneuert");
  assert.ok(team.listen.spielstaetten.some((s) => s.raeume.some((r) => r.buchbar === true)));
});

test("Wächter: ohne buchbare Räume steht im Stufe-3-Paket keine Sperre und kein Grund", () => {
  const p3 = JSON.stringify(st.stufe3Paket(beispiel()));
  assert.ok(!p3.includes("raumsperren") && !p3.includes("Boden wird erneuert") && !p3.includes("2027-01-18"));
  assert.equal(st.stufe2Paket(beispiel()).raumsperren[0].grund, "Boden wird erneuert");
  assert.ok(!("notiz" in st.stufe2Paket({ ...beispiel(), raumsperren: [{ ...sperre("a", "ps", "2027-01-01", "2027-01-01"), notiz: "x" }] }).raumsperren[0]));
});

test("Paket-Version 2 nur, solange es Raumsperren gibt – eine ältere Dispo lehnt ab", () => {
  assert.equal(st.stufe2Paket(beispiel()).version, 2);
  assert.equal(st.stufe2Paket({ ...beispiel(), raumsperren: [] }).version, 1);
});

test("Ein früher gemerkter gemeinsamer Stand (ohne Raumsperren) gilt weiter", () => {
  const ohne = { ...beispiel(), raumsperren: [] };
  const basis = senden(ohne);
  delete basis.listen.raumsperren; // so liegt er nach der Aktualisierung in daten.teamstand
  const r = T.zusammenfuehren(beispiel(), basis, senden(ohne));
  assert.equal(r.daten.raumsperren.length, 2);
  assert.equal(r.senden, true);
  const neu = T.zusammenfuehren(ohne, basis, senden(beispiel()));
  assert.deepEqual(neu.hinweise.map((h) => `${h.art} ${h.liste}`), ["neu raumsperren", "neu raumsperren"]);
  // Fehlt eine ALTE Liste, ist der Stand wirklich unvollständig.
  const { termine, ...rest } = basis.listen;
  assert.ok(termine);
  assert.throws(() => T.zusammenfuehren(ohne, { ...basis, listen: rest }, senden(ohne)), /neu mit dem Team verbinden/);
});

test("Älteres Paket ohne die Liste heißt „nicht angegeben“ – leere Liste heißt gelöscht", () => {
  const d = beispiel();
  const p2 = JSON.parse(JSON.stringify(st.stufe2Paket(d)));
  delete p2.raumsperren;
  const r = T.zusammenfuehren(d, senden(d), st.ausPaketen(st.stufe3Paket(d), { ...p2, version: 1 }));
  assert.equal(r.daten.raumsperren.length, 2);
  assert.equal(r.senden, true, "geht beim nächsten Senden wieder ans Team");
  assert.deepEqual(Object.keys(r.basis), ["org", "listen"]);
  const leer = T.zusammenfuehren(d, senden(d), senden({ ...d, raumsperren: [] }));
  assert.deepEqual(leer.daten.raumsperren, []);
  assert.equal(leer.senden, false);
});

test("Team löscht den Raum, hier gerade gesperrt: Sperre geht mit, beide Rechner werden einig", () => {
  const d = { ...beispiel(), raumsperren: [] };
  const basis = senden(d);
  const team = senden(ra.raumLoeschen(d, "ps"));
  const ich = T.zusammenfuehren({ ...d, raumsperren: [sperre("s9", "ps", "2027-01-01", "2027-01-01")] }, basis, team);
  assert.deepEqual(ich.daten.raumsperren, []);
  assert.equal(ich.senden, false);
});

test("Hinweise und Konflikte benennen die Sperre lesbar", () => {
  const d = beispiel();
  assert.equal(bezeichnung("raumsperren", d.raumsperren[0], d), "Sperre Proberaum Süd vom Mo 18.01.2027 bis Fr 22.01.2027");
  const u = unterschiede(d.raumsperren[0], { ...d.raumsperren[0], bis_datum: "2027-01-29" }, d);
  assert.deepEqual(u, [{ feld: "bis_datum", name: "Letzter Tag", mein: "22.01.2027", team: "29.01.2027" }]);
});

console.log(`\n${n} Tests bestanden.`);
