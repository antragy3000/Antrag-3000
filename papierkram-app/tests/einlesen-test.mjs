// Tests für "Archiv einlesen" (node tests/einlesen-test.mjs): Hin- und Rückweg.
import assert from "node:assert/strict";
import { neueBuchhaltung } from "../src/lib/buchhaltung.js";
import { buchen, korrigieren, kettePruefen, summen, hashBerechnen } from "../src/lib/journal.js";
import { sha256Hex, belegeEintragen, zuordnen, zuordnungsKarte } from "../src/lib/belege.js";
import { archivErstellen, archivStatus } from "../src/lib/archiv.js";
import { pruefsummenLesen, archivPruefen, wiederherstellen, einlesenFertig, belegeUebernehmen, neuerSchluessel, schonDa } from "../src/lib/einlesen.js";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const enc = new TextEncoder();
const entwurf = (betrag, text = "Farben") => ({ richtung: "ausgabe", betrag_cent: betrag, zahlungsdatum: "2026-11-20", belegdatum: null, text, kategorie: "material", konto: "bank", gegenkonto: "", ust_schluessel: "ku" });

/** Buchhaltung bauen, Archiv in eine Map schreiben. */
async function archiv() {
  let bh = neueBuchhaltung({ name: "Freie Bühne Nord", rechtsform: "person" }, T, "0.1.0");
  bh = await buchen(bh, entwurf(1250), T);
  bh = await korrigieren(bh, 1, entwurf(1350, "Holz"), T);
  const inhalt = { aaaaaaaaaaaaaaaa: enc.encode("%PDF Rechnung"), bbbbbbbbbbbbbbbb: enc.encode("Foto") };
  const metas = [];
  for (const [id, bytes] of Object.entries(inhalt)) metas.push({ id, name: id + ".pdf", art: "pdf", typ: "application/pdf", groesse: bytes.length, sha256: await sha256Hex(bytes) });
  bh = belegeEintragen(bh, metas, T, "0.1.0");
  bh = zuordnen(bh, ["aaaaaaaaaaaaaaaa"], 1, T, "0.1.0");
  bh = zuordnen(bh, ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"], 3, T, "0.1.0");
  bh.beleg_schluessel = "f".repeat(64);
  const dateien = new Map();
  await archivErstellen(bh, { jetzt: T, appVersion: "0.1.0", ordner: "A", schreiben: async (p, b) => dateien.set(p, b), belegLesen: async (b) => inhalt[b.id], pdf: async (d) => new TextEncoder().encode("%PDF " + d.titel) });
  const lesen = async (p) => { if (!dateien.has(p)) throw new Error("fehlt"); return dateien.get(p); };
  return { bh, dateien, lesen, inhalt };
}

await test("Hin und zurück: gleiche Buchungen, Kette intakt, gleiche Summen, Belege gleich", async () => {
  const { bh, lesen, inhalt } = await archiv();
  const g = await archivPruefen({ lesen });
  assert.deepEqual([g.info.buchungen, g.info.belege, g.info.name], [3, 2, "Freie Bühne Nord"]);
  const neu = wiederherstellen(g, { jetzt: "2026-12-01T09:00:00.000Z", appVersion: "0.1.1", schluessel: neuerSchluessel(), ordner: "E:/Papierkram-Archiv_X" });
  assert.deepEqual(neu.journal, bh.journal);
  // Das eingelesene Archiv zählt als letztes Archiv (keine falsche Erinnerung)
  assert.deepEqual(neu.archive.at(-1), { wann: g.info.erstellt_am, bis_lfdnr: 3, belege: 2, pruefsumme: g.info.pruefsumme, ort: "E:", pfad: "E:/Papierkram-Archiv_X", eingelesen: true });
  assert.equal(archivStatus(neu, "2027-03-01T09:00:00.000Z").faellig, false);
  assert.ok((await kettePruefen(neu.journal)).ok);
  for (const b of neu.journal) assert.equal(await hashBerechnen(b), b.hash);
  assert.deepEqual(summen(neu.journal, 2026), summen(bh.journal, 2026));
  assert.deepEqual(neu.belege, bh.belege);
  assert.deepEqual(zuordnungsKarte(neu), zuordnungsKarte(bh));
  assert.notEqual(neu.beleg_schluessel, bh.beleg_schluessel);
  assert.match(neu.beleg_schluessel, /^[0-9a-f]{64}$/);
  assert.equal(neu.protokoll.at(-1).was, "aus_archiv");
  assert.ok(neu.einlesen_offen);
  // Belege übernehmen: jede mit alter ID und richtigem Inhalt
  const abgelegt = new Map();
  const zahl = await belegeUebernehmen(g, { lesen, ablegen: async (id, bytes) => { abgelegt.set(id, bytes); return true; } });
  assert.equal(zahl, 2);
  for (const [id, bytes] of Object.entries(inhalt)) assert.deepEqual(abgelegt.get(id), bytes);
  assert.equal(einlesenFertig(neu).einlesen_offen, undefined);
});

await test("Fortsetzen: schon vorhandene Belege werden übersprungen", async () => {
  const { lesen } = await archiv();
  const g = await archivPruefen({ lesen });
  const zahl = await belegeUebernehmen(g, { lesen, ablegen: async (id) => id !== "aaaaaaaaaaaaaaaa" });
  assert.equal(zahl, 1);
});

await test("Veränderte oder fehlende Datei: nichts wird eingelesen", async () => {
  const a = await archiv();
  const beleg = [...a.dateien.keys()].find((p) => p.startsWith("belege/"));
  a.dateien.set(beleg, enc.encode("manipuliert"));
  await assert.rejects(archivPruefen({ lesen: a.lesen }), /verändert.*nichts eingelesen/s);
  const b = await archiv();
  b.dateien.delete("daten/buchungen.csv");
  await assert.rejects(archivPruefen({ lesen: b.lesen }), /buchungen\.csv fehlt/);
});

await test("Buchung im JSON verändert (mit passender neuer Prüfsumme): Hash-Kette fällt auf", async () => {
  const a = await archiv();
  const j = JSON.parse(new TextDecoder().decode(a.dateien.get("daten/papierkram.json")));
  j.buchhaltung.journal[0].betrag_cent = 1;
  const neu = enc.encode(JSON.stringify(j));
  a.dateien.set("daten/papierkram.json", neu);
  // Täter rechnet auch pruefsummen.sha256 neu
  const zeilen = new TextDecoder().decode(a.dateien.get("pruefsummen.sha256")).trim().split("\n").map((z) => z.split("  "));
  const text = (await Promise.all(zeilen.map(async ([s, p]) => `${p === "daten/papierkram.json" ? await sha256Hex(neu) : s}  ${p}`))).join("\n") + "\n";
  a.dateien.set("pruefsummen.sha256", enc.encode(text));
  await assert.rejects(archivPruefen({ lesen: a.lesen }), /Nr\. 1 wurde nachträglich verändert/);
});

await test("Kein Archiv / neuere Version / kaputte Prüfsummen-Datei", async () => {
  await assert.rejects(archivPruefen({ lesen: async () => { throw new Error("x"); } }), /kein Papierkram-Archiv/);
  assert.throws(() => pruefsummenLesen("abc  x\n"), /beschädigt/);
  assert.throws(() => pruefsummenLesen(`${"a".repeat(64)}  LIESMICH.txt\n`), /papierkram\.json/);
  const a = await archiv();
  const j = JSON.parse(new TextDecoder().decode(a.dateien.get("daten/papierkram.json")));
  j.version = 99;
  const neu = enc.encode(JSON.stringify(j));
  a.dateien.set("daten/papierkram.json", neu);
  const text = new TextDecoder().decode(a.dateien.get("pruefsummen.sha256")).replace(/^[0-9a-f]{64}(?=  daten\/papierkram\.json$)/m, await sha256Hex(neu));
  a.dateien.set("pruefsummen.sha256", enc.encode(text));
  await assert.rejects(archivPruefen({ lesen: a.lesen }), /neueren Papierkram-Version/);
});

await test("Erkennt angefangenes Einlesen und gleichnamige Buchhaltung", async () => {
  const { lesen } = await archiv();
  const g = await archivPruefen({ lesen });
  const neu = wiederherstellen(g, { jetzt: T, appVersion: "0.1.0", schluessel: neuerSchluessel() });
  const r = schonDa([{ id: "x", daten: neu }], g.info);
  assert.equal(r.fortsetzen.id, "x");
  assert.equal(r.gleich.id, "x");
  assert.deepEqual(schonDa([{ id: "y", daten: einlesenFertig({ ...neu, name: "Anders" }) }], g.info), { fortsetzen: undefined, gleich: undefined });
});

console.log(`\n${ok} Tests bestanden.`);
