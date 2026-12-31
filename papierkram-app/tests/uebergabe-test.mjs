// Tests für die Übergabe aus Antrag 3000 (node tests/uebergabe-test.mjs).
//
// ALLE Daten hier sind ERFUNDEN. Die Verschlüsselung selbst prüfen die
// Rust-Tests (uebergabe.rs); hier geht es um das, was Papierkram mit dem
// entschlüsselten Inhalt macht.
import assert from "node:assert/strict";
import { neueBuchhaltung, normalisieren } from "../src/lib/buchhaltung.js";
import { buchen, stornieren } from "../src/lib/journal.js";
import { belegeEintragen, belegeZu, sha256Hex } from "../src/lib/belege.js";
import { archivJson } from "../src/lib/archiv.js";
import { wiederherstellen } from "../src/lib/einlesen.js";
import {
  inhaltZerlegen, manifestPruefen, vorschau, abzulegendeDateien, uebernehmen, mitDateienUebernehmen, nochZuBuchen, hinweise, hinweisErledigt,
  buchungsEntwurf, belegBuchen, belegVerknuepfen, passendeBuchungen, erwarteteEinnahmen, belegZustand,
} from "../src/lib/uebergabe.js";
import { codeFuerKopfzeile } from "../src/lib/tresor.js";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.stack ?? e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const T2 = "2026-11-24T10:00:00.000Z";
const V = "0.1.0";
const utf8 = (s) => new TextEncoder().encode(s);

// ---------- erfundene Übergabe ----------

function manifest(aenderung = (m) => m) {
  const m = {
    format: "antrag3000-uebergabe", version: 1, uebergabe_id: "u-1", erstellt_am: T,
    app: { name: "Antrag 3000", version: "0.6.0" },
    organisation: { id: "org-1", name: "Freie Bühne Nord e. V." },
    projekt: { id: "proj-1", name: "Hafenklang", von: "2026-03-01", bis: null },
    kostenstellen: [{ id: "k1", nummer: "1.2", titel: "Honorare Technik", plan_cent: 240000 }],
    geldquellen: [
      { id: "q1", typ: "foerderung", name: "Fonds Erfunden", foerderer_id: "f7", bewilligt: true, soll_cent: 1600000, nachweis_frist: "2027-03-31" },
      { id: "q2", typ: "foerderung", name: "Kulturamt", foerderer_id: "", bewilligt: false, soll_cent: null, nachweis_frist: null },
      { id: "q3", typ: "eigenmittel", name: "Eigenmittel", foerderer_id: "", bewilligt: false, soll_cent: 50000, nachweis_frist: null },
    ],
    belege: [
      { id: "b1", nr: 1, nummer: "1.2.1", datum: "2026-11-14", empfaenger: "Lisa Muster", zweck: "Lichtdesign", brutto_cent: 120000, mwst_satz: "19",
        zahlungsart: "ueberweisung", kostenstelle_id: "k1", notiz: "", zuordnungen: [{ quelle_id: "q1", betrag_cent: 120000 }], dateien: [0, 1] },
      { id: "b2", nr: 2, nummer: "", datum: "2026-11-15", empfaenger: "Baumarkt", zweck: "Gaffa", brutto_cent: 4790, mwst_satz: "",
        zahlungsart: "bar", kostenstelle_id: null, notiz: "", zuordnungen: [], dateien: [2] },
      { id: "b3", nr: 3, nummer: "", datum: null, empfaenger: "Bäckerei", zweck: "", brutto_cent: null, mwst_satz: "7",
        zahlungsart: "", kostenstelle_id: null, notiz: "ohne Betrag", zuordnungen: [], dateien: [] },
    ],
    dateien: [
      { name: "Licht.pdf", groesse: 0, typ: "application/pdf" },
      { name: "Licht-2.png", groesse: 0, typ: "image/png" },
      { name: "Gaffa.pdf", groesse: 0, typ: "application/pdf" },
    ],
  };
  return aenderung(m);
}
const DATEIEN = [utf8("%PDF-1.4 Licht"), utf8("\x89PNG Licht 2"), utf8("%PDF-1.4 Gaffa")];

/** So liefert Rust den entschlüsselten Inhalt. */
function inhalt(m, dateien = DATEIEN) {
  const mm = { ...m, dateien: m.dateien.map((d, i) => ({ ...d, groesse: dateien[i].length })) };
  const json = utf8(JSON.stringify(mm));
  const teile = [new Uint8Array(4), json, ...dateien];
  new DataView(teile[0].buffer).setUint32(0, json.length, false);
  const aus = new Uint8Array(teile.reduce((s, t) => s + t.length, 0));
  let pos = 0;
  for (const t of teile) { aus.set(t, pos); pos += t.length; }
  return aus;
}

/** Wie die App: Inhalt zerlegen, fehlende Dateien "ablegen", übernehmen. */
async function oeffnenUndUebernehmen(bh, m, dateien = DATEIEN, jetzt = T) {
  const { manifest: mm, dateien: bytes } = inhaltZerlegen(inhalt(m, dateien));
  const shas = await Promise.all(bytes.map((b) => sha256Hex(b)));
  const v = vorschau(bh, mm, shas);
  const idx = abzulegendeDateien(bh, mm, shas);
  const metas = idx.map((i) => ({ id: `pk-${shas[i].slice(0, 8)}`, name: mm.dateien[i].name, art: "pdf", typ: mm.dateien[i].typ, groesse: bytes[i].length, sha256: shas[i] }));
  // Genau der Weg von Knopf UND Automatik (mitDateienUebernehmen) …
  const r = mitDateienUebernehmen(bh, mm, idx, metas, jetzt, V);
  // … und er ist gleich dem Weg „von Hand“ (Dateien eintragen, dann übernehmen).
  const vonHand = uebernehmen(belegeEintragen(bh, metas, jetzt, V), mm, new Map(idx.map((i, n) => [i, metas[n]])), jetzt, V);
  assert.deepEqual(r, vonHand);
  return { v, ...r, idx };
}

const neu = () => neueBuchhaltung({ name: "Test", rechtsform: "verein" }, T, V);
const eintrag = (bh, id) => bh.a3k_belege.find((e) => e.id === id);

// ---------- Tests ----------

await test("Inhalt zerlegen: Manifest und Dateien genau getrennt", () => {
  const { manifest: m, dateien } = inhaltZerlegen(inhalt(manifest()));
  assert.equal(m.projekt.name, "Hafenklang");
  assert.equal(dateien.length, 3);
  assert.deepEqual([...dateien[2]], [...DATEIEN[2]]);
  const kaputt = inhalt(manifest());
  assert.throws(() => inhaltZerlegen(kaputt.subarray(0, kaputt.length - 1)), /fehlerhaft/);
  assert.throws(() => inhaltZerlegen(new Uint8Array([0, 0, 0, 9, 1])), /fehlerhaft/);
});

await test("Manifest wird streng geprüft", () => {
  assert.throws(() => manifestPruefen({ ...manifest(), format: "x" }), /keine Übergabe/);
  assert.throws(() => manifestPruefen({ ...manifest(), version: 2 }), /neueren Version/);
  assert.throws(() => manifestPruefen(manifest((m) => { m.belege[1].dateien = [7]; return m; })), /Datei, die es nicht gibt/);
  assert.throws(() => manifestPruefen(manifest((m) => { m.belege[1].dateien = [0]; return m; })), /Datei, die es nicht gibt/);
  assert.throws(() => manifestPruefen(manifest((m) => { m.belege[1].id = "b1"; return m; })), /doppelt/);
  assert.throws(() => manifestPruefen(manifest((m) => { m.belege[0].brutto_cent = 12.5; return m; })), /ungültiger Betrag/);
  assert.throws(() => manifestPruefen(manifest((m) => { delete m.belege; return m; })), /„belege“/);
  const lang = manifestPruefen(manifest((m) => { m.belege[0].zweck = "x".repeat(5000); m.belege[0].zuordnungen.push({ quelle_id: "weg", betrag_cent: 1 }); return m; }));
  assert.equal(lang.belege[0].zweck.length, 300);
  assert.equal(lang.belege[0].zuordnungen.length, 1, "Zuordnung zu unbekannter Quelle fällt weg");
});

await test("Erste Übergabe: Vorschau alles neu, Übernehmen bucht NICHTS", async () => {
  const bh = neu();
  const { v, bh: d, zahlen } = await oeffnenUndUebernehmen(bh, manifest());
  assert.equal(v.neu.length, 3);
  assert.equal(v.neueDateien, 3);
  assert.equal(v.projektNeu, true);
  assert.deepEqual(v.foerderungen.map((q) => q.id), ["q1"]);
  assert.deepEqual(zahlen, { neu: 3, geaendert: 0, unveraendert: 0, geloescht: 0, dateien: 3 });
  assert.equal(d.journal.length, 0, "nichts gebucht");
  assert.equal(d.belege.length, 3, "Dateien abgelegt");
  assert.equal(nochZuBuchen(d).length, 3);
  assert.equal(d.projekte[0].name, "Hafenklang");
  assert.deepEqual(erwarteteEinnahmen(d).map((q) => [q.name, q.soll_cent, q.projekt]), [["Fonds Erfunden", 1600000, "Hafenklang"]]);
  assert.equal(d.uebergaben.length, 1);
  assert.equal(d.protokoll.at(-1).was, "uebergabe");
});

await test("Dieselbe Übergabe noch einmal: alles unverändert, keine Dateien doppelt", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  const r = await oeffnenUndUebernehmen(bh, manifest());
  assert.equal(r.v.unveraendert.length, 3);
  assert.equal(r.v.neueDateien, 0);
  assert.equal(r.idx.length, 0);
  assert.equal(r.bh.belege.length, 3);
  assert.equal(r.zahlen.unveraendert, 3);
});

await test("Buchungs-Entwurf: Zahlungsdatum LEER, Konto nach Zahlungsart, Steuer nach Art", async () => {
  const { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  const e1 = buchungsEntwurf(bh, eintrag(bh, "b1"));
  assert.equal(e1.zahlungsdatum, "");
  assert.equal(e1.belegdatum, "2026-11-14");
  assert.equal(e1.betrag_cent, 120000);
  assert.equal(e1.konto, "bank");
  assert.equal(e1.ust_schluessel, "ku", "Kleinunternehmer");
  assert.equal(e1.text, "Lisa Muster – Lichtdesign");
  assert.equal(buchungsEntwurf(bh, eintrag(bh, "b2")).konto, "kasse");
  const regel = { ...bh, ust: { ...bh.ust, art: "regel" } };
  assert.equal(buchungsEntwurf(regel, eintrag(bh, "b1")).ust_schluessel, "19");
  assert.equal(buchungsEntwurf(regel, eintrag(bh, "b2")).ust_schluessel, "", "leerer Satz -> Mensch wählt");
});

await test("Buchen: Dateien hängen an der Buchung, Beleg verschwindet von „Noch zu buchen“", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  const e = { ...buchungsEntwurf(bh, eintrag(bh, "b1")), zahlungsdatum: "2026-11-20", kategorie: "honorar_aus" };
  bh = await belegBuchen(bh, "b1", "proj-1", e, T, V);
  assert.equal(bh.journal.length, 1);
  assert.equal(bh.journal[0].herkunft, "uebergabe");
  assert.equal(belegeZu(bh, 1).length, 2);
  assert.equal(nochZuBuchen(bh).length, 2);
  await assert.rejects(belegBuchen(bh, "b1", "proj-1", e, T, V), /schon gebucht/);
});

await test("Schon gebucht (z. B. aus dem Kontoauszug): Vorschlag + verknüpfen statt doppelt", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  bh = await buchen(bh, { richtung: "ausgabe", betrag_cent: 120000, zahlungsdatum: "2026-12-10", text: "Überweisung Muster", kategorie: "honorar_aus", ust_schluessel: "ku", konto: "bank" }, T);
  bh = await buchen(bh, { richtung: "ausgabe", betrag_cent: 120000, zahlungsdatum: "2027-02-10", text: "viel später", kategorie: "honorar_aus", ust_schluessel: "ku", konto: "bank" }, T);
  const p = passendeBuchungen(bh, eintrag(bh, "b1"));
  assert.deepEqual(p.map((x) => x.nr), [1], "nur innerhalb von 45 Tagen");
  bh = belegVerknuepfen(bh, "b1", "proj-1", 1, T, V);
  assert.equal(belegZustand(bh, eintrag(bh, "b1")).status, "gebucht");
  assert.equal(belegeZu(bh, 1).length, 2);
  assert.equal(passendeBuchungen(bh, eintrag(bh, "b1")).length, 0, "Nr. 1 ist vergeben");
  assert.throws(() => belegVerknuepfen(bh, "b2", "proj-1", 1, T, V), /schon zu einem anderen/);
});

await test("Geändert VOR dem Buchen: Stand wird einfach aktualisiert", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  const r = await oeffnenUndUebernehmen(bh, manifest((m) => { m.belege[1].brutto_cent = 5000; return m; }), DATEIEN, T2);
  assert.equal(r.v.geaendert.length, 1);
  assert.deepEqual(r.v.geaendert[0].unterschiede.map((u) => [u.titel, u.alt, u.neu]), [["Betrag", 4790, 5000]]);
  assert.equal(r.v.geaendert[0].gebucht, null);
  assert.equal(eintrag(r.bh, "b2").stand.brutto_cent, 5000);
  assert.equal(hinweise(r.bh).length, 0);
});

await test("Geändert NACH dem Buchen: nur Hinweis, Buchung bleibt, „Zur Kenntnis genommen“", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  bh = await belegBuchen(bh, "b1", "proj-1", { ...buchungsEntwurf(bh, eintrag(bh, "b1")), zahlungsdatum: "2026-11-20", kategorie: "honorar_aus" }, T, V);
  const geaendert = manifest((m) => { m.belege[0].brutto_cent = 125000; return m; });
  const r = await oeffnenUndUebernehmen(bh, geaendert, DATEIEN, T2);
  assert.equal(r.v.geaendert[0].gebucht, 1);
  assert.equal(r.bh.journal.length, 1, "nichts neu gebucht");
  assert.equal(r.bh.journal[0].betrag_cent, 120000, "Gebuchtes unverändert");
  assert.equal(eintrag(r.bh, "b1").stand.brutto_cent, 120000);
  const h = hinweise(r.bh);
  assert.equal(h.length, 1);
  assert.deepEqual(h[0].unterschiede.map((u) => [u.alt, u.neu]), [[120000, 125000]]);
  // Noch einmal dieselbe geänderte Übergabe: weiterhin derselbe EINE Hinweis.
  const r2 = await oeffnenUndUebernehmen(r.bh, geaendert, DATEIEN, T2);
  assert.equal(r2.v.unveraendert.length, 3, "schon gesehen");
  assert.equal(hinweise(r2.bh).length, 1);
  const fertig = hinweisErledigt(r2.bh, "b1", "proj-1", T2, V);
  assert.equal(hinweise(fertig).length, 0);
  assert.equal(eintrag(fertig, "b1").stand.brutto_cent, 125000);
});

await test("Neue Datei an gebuchtem Beleg kommt an die Buchung", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  bh = await belegBuchen(bh, "b2", "proj-1", { ...buchungsEntwurf(bh, eintrag(bh, "b2")), zahlungsdatum: "2026-11-15", kategorie: "material" }, T, V);
  const m = manifest((x) => { x.belege[1].dateien = [2, 3]; x.dateien.push({ name: "Gaffa-2.pdf", groesse: 0, typ: "application/pdf" }); return x; });
  const r = await oeffnenUndUebernehmen(bh, m, [...DATEIEN, utf8("%PDF-1.4 Gaffa Rückseite")], T2);
  assert.equal(r.v.geaendert[0].dateien, 1);
  assert.equal(r.idx.length, 1);
  assert.equal(belegeZu(r.bh, 1).length, 2);
});

await test("In Antrag 3000 gelöscht: ungebucht verschwindet, gebucht -> Hinweis", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  bh = await belegBuchen(bh, "b1", "proj-1", { ...buchungsEntwurf(bh, eintrag(bh, "b1")), zahlungsdatum: "2026-11-20", kategorie: "honorar_aus" }, T, V);
  const ohne = manifest((m) => { m.belege = [m.belege[2]]; m.dateien = []; return m; });
  const r = await oeffnenUndUebernehmen(bh, ohne, [], T2);
  assert.equal(r.v.geloescht.length, 2);
  assert.equal(r.zahlen.geloescht, 2);
  assert.deepEqual(nochZuBuchen(r.bh).map((e) => e.id), ["b3"]);
  assert.deepEqual(hinweise(r.bh).map((h) => [h.art, h.eintrag.id]), [["geloescht", "b1"]]);
  assert.equal(r.bh.journal.length, 1);
  const fertig = hinweisErledigt(r.bh, "b1", "proj-1", T2, V);
  assert.equal(hinweise(fertig).length, 0);
  // Wieder in Antrag 3000 aufgetaucht -> zählt als geändert, ist wieder da.
  const r2 = await oeffnenUndUebernehmen(fertig, manifest(), DATEIEN, T2);
  assert.equal(nochZuBuchen(r2.bh).length, 2);
});

await test("Storno einer gebuchten Übergabe -> Beleg ist wieder zu buchen", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  bh = await belegBuchen(bh, "b2", "proj-1", { ...buchungsEntwurf(bh, eintrag(bh, "b2")), zahlungsdatum: "2026-11-15", kategorie: "material" }, T, V);
  bh = await stornieren(bh, 1, T);
  assert.equal(belegZustand(bh, eintrag(bh, "b2")).status, "offen");
  assert.equal(nochZuBuchen(bh).length, 3);
});

await test("Zwei Projekte bleiben getrennt", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  const zwei = manifest((m) => { m.projekt = { id: "proj-2", name: "Zweites", von: null, bis: null }; m.belege = [m.belege[2]]; m.dateien = []; m.geldquellen = []; return m; });
  const r = await oeffnenUndUebernehmen(bh, zwei, []);
  assert.equal(r.v.geloescht.length, 0, "Belege von Projekt 1 gelten nicht als gelöscht");
  assert.equal(r.bh.a3k_belege.length, 4);
  assert.equal(r.bh.projekte.length, 2);
  assert.equal(erwarteteEinnahmen(r.bh).length, 1);
});

await test("Ältere Buchhaltung bekommt leere Listen; Archiv nimmt alles mit", async () => {
  const alt = normalisieren({ name: "Alt", journal: [] });
  assert.deepEqual([alt.projekte, alt.geldquellen, alt.a3k_belege, alt.uebergaben], [[], [], [], []]);
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest());
  bh = await belegBuchen(bh, "b1", "proj-1", { ...buchungsEntwurf(bh, eintrag(bh, "b1")), zahlungsdatum: "2026-11-20", kategorie: "honorar_aus" }, T, V);
  const json = JSON.parse(archivJson({ ...bh, beleg_schluessel: "geheim" }, { jetzt: T, appVersion: V, belegDateien: [] }));
  const zurueck = wiederherstellen({ bh: json.buchhaltung, info: { erstellt_am: T, buchungen: 1, belege: 3, pruefsumme: "x" } }, { jetzt: T, appVersion: V, schluessel: "neu" });
  for (const feld of ["projekte", "geldquellen", "a3k_belege", "uebergaben"]) assert.deepEqual(zurueck[feld], bh[feld], feld);
  assert.equal(nochZuBuchen(zurueck).length, 2);
});

await test("Ältere Übergabe nach neuerer wird erkannt; gleiche Übergabe zweimal auch", async () => {
  let { bh } = await oeffnenUndUebernehmen(neu(), manifest((m) => ({ ...m, uebergabe_id: "u-2", erstellt_am: T2 })));
  const { manifest: alt } = inhaltZerlegen(inhalt(manifest()));
  const v = vorschau(bh, alt, []);
  assert.equal(v.veraltet, true, "u-1 (T) ist älter als die übernommene u-2 (T2)");
  const { manifest: gleich } = inhaltZerlegen(inhalt(manifest((m) => ({ ...m, uebergabe_id: "u-2", erstellt_am: T2 }))));
  const v2 = vorschau(bh, gleich, []);
  assert.equal(v2.veraltet, false);
  assert.equal(v2.schonUebernommen, true);
  // Anderes Projekt ist davon unabhängig.
  const { manifest: anders } = inhaltZerlegen(inhalt(manifest((m) => ({ ...m, projekt: { ...m.projekt, id: "proj-9" } }))));
  assert.equal(vorschau(bh, anders, []).veraltet, false);
});

await test("Code aus Mail/Word: Striche und Leerzeichen werden kopfzeilentauglich", () => {
  assert.equal(codeFuerKopfzeile("7kq2–m9xa–4trb"), "7kq2-m9xa-4trb");
  assert.equal(codeFuerKopfzeile(" 7KQ2 M9XA 4TRB​ "), "7KQ2M9XA4TRB");
  // Unbekannte Sonderzeichen -> "?", damit Rust verständlich „falsches Format“ meldet.
  assert.equal(codeFuerKopfzeile("7KQ2-M9XÄ-4TRB"), "7KQ2-M9X?-4TRB");
  assert.doesNotThrow(() => new Headers({ code: codeFuerKopfzeile("Ä–ß€") }));
});

console.log(`\n${ok} Tests bestanden.`);
