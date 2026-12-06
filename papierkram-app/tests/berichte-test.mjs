// Tests für die Berichte Übersicht und Buchungsliste (node tests/berichte-test.mjs).
import assert from "node:assert/strict";
import { neueBuchhaltung } from "../src/lib/buchhaltung.js";
import { buchen, korrigieren, stornieren, summen } from "../src/lib/journal.js";
import { belegeEintragen, zuordnen } from "../src/lib/belege.js";
import { uebersichtDok, buchungslisteDok, nachKategorie, kontoBewegungen, wirkung, euerDok, euerJahre } from "../src/lib/berichte.js";
import { euer, euerEintraege, elsterBetrag } from "../src/lib/euer.js";
import { jahresangabenSetzen } from "../src/lib/jahresangaben.js";
import { normalisieren } from "../src/lib/buchhaltung.js";
import { tabellen } from "../src/lib/archiv.js";

let ok = 0;
async function test(name, fn) {
  try { await fn(); ok++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.message); process.exitCode = 1; }
}
const T = "2026-11-23T10:00:00.000Z";
const E = (richtung, betrag, datum, text, kategorie, extra = {}) => ({ richtung, betrag_cent: betrag, zahlungsdatum: datum, belegdatum: datum, text, kategorie, konto: "bank", gegenkonto: "", ust_schluessel: "ku", ...extra });
const cent = (text) => Math.round(Number(text.replace(/[^\d,−-]/g, "").replace("−", "-").replace(",", ".")) * 100);

/** Zwei Jahre, Korrektur, Storno, Umbuchung, Beleg. */
async function beispiel() {
  let bh = neueBuchhaltung({ name: "Freie Bühne Nord", rechtsform: "verein" }, T, "0.1.0");
  bh = await buchen(bh, E("einnahme", 500000, "2025-12-30", "Förderung Stadt", "zuschuss"), T);       // 1
  bh = await buchen(bh, E("ausgabe", 1250, "2026-01-05", "Farben", "material"), T);                     // 2
  bh = await korrigieren(bh, 2, E("ausgabe", 1350, "2026-01-05", "Farben (richtig)", "material"), T);   // 3 Storno, 4 neu
  bh = await buchen(bh, E("einnahme", 123456789, "2026-03-01", "Riesig " + "x".repeat(120), "eintritt"), T); // 5
  bh = await stornieren(bh, 5, T);                                                                       // 6
  bh = await buchen(bh, E("umbuchung", 20000, "2026-04-01", "Bargeld abheben", null, { gegenkonto: "kasse" }), T); // 7
  bh = belegeEintragen(bh, [{ id: "aaaaaaaaaaaaaaaa", name: "Rechnung.pdf", art: "pdf", typ: "application/pdf", groesse: 2048, sha256: "a".repeat(64) }], T, "0.1.0");
  bh = zuordnen(bh, ["aaaaaaaaaaaaaaaa"], 4, T, "0.1.0");
  return bh;
}

const tabellenVon = (dok) => dok.bloecke.filter((b) => b.art === "tabelle");

await test("Wirkung: Einnahme +, Ausgabe −, Storno dreht um, Umbuchung 0", () => {
  assert.equal(wirkung({ richtung: "einnahme", betrag_cent: 100 }), 100);
  assert.equal(wirkung({ richtung: "ausgabe", betrag_cent: 100 }), -100);
  assert.equal(wirkung({ richtung: "ausgabe", betrag_cent: -100 }), 100);
  assert.equal(wirkung({ richtung: "umbuchung", betrag_cent: 100 }), 0);
});

await test("Übersicht: Summen je Jahr = summen() und = Summe der Kategorien", async () => {
  const bh = await beispiel();
  const dok = uebersichtDok(bh, { jetzt: T, kette: { ok: true } });
  assert.equal(dok.quer, false);
  const texte = dok.bloecke.filter((b) => b.art === "zwischen").map((b) => b.text);
  assert.deepEqual(texte, ["Jahr 2026", "Jahr 2025", "Bewegungen je Konto"]);
  for (const jahr of [2026, 2025]) {
    const s = summen(bh.journal, jahr);
    const k = nachKategorie(bh.journal, jahr);
    assert.equal(k.einnahmen.reduce((a, [, c]) => a + c, 0), s.einnahmen, `Einnahmen ${jahr}`);
    assert.equal(k.ausgaben.reduce((a, [, c]) => a + c, 0), s.ausgaben, `Ausgaben ${jahr}`);
  }
  // 2026: Riesen-Einnahme storniert -> 0, Kategorie verschwindet; Ausgabe 13,50
  assert.deepEqual(nachKategorie(bh.journal, 2026), { einnahmen: [], ausgaben: [["Material und Ausstattung", 1350]] });
  const t2026 = tabellenVon(dok)[1]; // nach „Auf einen Blick“ (keine Stammdaten)
  const zeile = (t) => t2026.zeilen.find((z) => z.zellen[0] === t).zellen[1];
  assert.equal(cent(zeile("Summe Ausgaben")), 1350);
  assert.equal(cent(zeile("Ergebnis (Einnahmen minus Ausgaben)")), -1350);
  assert.ok(zeile("Summe Ausgaben").includes(" €"), "kein Umbruch zwischen Zahl und €");
  // Prüfsumme und Kette stehen drin
  assert.ok(JSON.stringify(dok).includes(bh.journal.at(-1).hash));
  assert.ok(JSON.stringify(dok).includes("keine Buchung wurde verändert"));
  // ehrliche Begriffe
  assert.ok(!/Kontostand:|EÜR\)?\s*$/.test(dok.bloecke.filter((b) => b.art === "zwischen").map((b) => b.text).join(" ")));
});

await test("Bewegungen je Konto: Umbuchung zählt auf beiden Seiten, Summe passt", async () => {
  const bh = await beispiel();
  const kb = Object.fromEntries(kontoBewegungen(bh).map((e) => [e.name, e]));
  assert.deepEqual(kb.Bankkonto, { name: "Bankkonto", rein: 500000 + 1250 + 123456789, raus: 1250 + 1350 + 123456789 + 20000 });
  assert.deepEqual(kb.Barkasse, { name: "Barkasse", rein: 20000, raus: 0 });
  // Gesamtbewegung = Ergebnis aller Jahre (Umbuchungen heben sich auf)
  const gesamt = Object.values(kb).reduce((a, e) => a + e.rein - e.raus, 0);
  assert.equal(gesamt, summen(bh.journal).ergebnis);
});

await test("Buchungsliste: jede Nr. genau einmal, Beträge mit Vorzeichen, Hinweise", async () => {
  const bh = await beispiel();
  const dok = buchungslisteDok(bh, { jetzt: T });
  assert.equal(dok.quer, true);
  const [buch, belege] = tabellenVon(dok);
  assert.deepEqual(buch.zeilen.map((z) => z.zellen[0]), bh.journal.map((b) => String(b.lfdnr)));
  for (const z of buch.zeilen) assert.equal(z.zellen.length, buch.spalten.length);
  const nr = (n) => buch.zeilen[n - 1].zellen;
  assert.equal(nr(1)[7], "+5.000,00 €");
  assert.equal(nr(2)[7], "−12,50 €");
  assert.equal(nr(3)[7], "+12,50 €"); // Storno einer Ausgabe
  assert.equal(nr(5)[7], "+1.234.567,89 €");
  assert.equal(nr(7)[7], "200,00 €"); // Umbuchung ohne Vorzeichen
  assert.equal(nr(7)[6], "Bankkonto → Barkasse");
  assert.equal(nr(2)[9], "aufgehoben durch Nr. 3; ersetzt durch Nr. 4");
  assert.equal(nr(3)[9], "hebt Nr. 2 auf");
  assert.equal(nr(4)[9], "ersetzt Nr. 2");
  assert.equal(nr(4)[8], "B0001");
  assert.equal(nr(5)[9], "aufgehoben durch Nr. 6");
  // Summe der Vorzeichen-Beträge = Ergebnis
  const s = buch.zeilen.filter((z, i) => bh.journal[i].richtung !== "umbuchung").reduce((a, z) => a + cent(z.zellen[7]), 0);
  assert.equal(s, summen(bh.journal).ergebnis);
  // Belegliste
  assert.deepEqual(belege.zeilen[0].zellen.slice(0, 5), ["B0001", "Rechnung.pdf", "PDF", "2 KB", "Nr. 4"]);
});

await test("Buchungsliste und CSV nennen dieselben Belegnummern", async () => {
  const bh = await beispiel();
  const csv = tabellen(bh).find((t) => t.datei === "buchungen.csv");
  const liste = tabellenVon(buchungslisteDok(bh, { jetzt: T }))[0];
  assert.deepEqual(liste.zeilen.map((z) => z.zellen[8]), csv.zeilen.map((z) => z[csv.spalten.findIndex((x) => x.name === "Belege")]));
});

await test("Leere Buchhaltung: Berichte entstehen trotzdem, ohne leere Tabellen", () => {
  const bh = neueBuchhaltung({ name: "", rechtsform: "person" }, T, "0.1.0");
  const ue = uebersichtDok(bh, { jetzt: T });
  const li = buchungslisteDok(bh, { jetzt: T });
  assert.ok(ue.kopfzeile.startsWith("Buchhaltung · Übersicht · Stand "));
  assert.equal(tabellenVon(li).length, 0);
  for (const t of [...tabellenVon(ue), ...tabellenVon(li)]) assert.ok(t.zeilen.length > 0);
  assert.ok(li.bloecke.some((b) => b.text?.includes("lässt sich nicht wieder einlesen")));
});

// ---------- EÜR je Jahr (P8d) ----------

/** Selbständige Person mit Umsatzsteuer, Buchungen 2025 und 2026, Jahresangaben 2026. */
async function euerBeispiel(angaben = { homeoffice_tage: 100, arbeitszimmer_monate: 4, km_privatauto: 1000, atelier_km: 10, atelier_tage: 100, atelier_tickets_cent: 4900, geschaeftskonto: true }) {
  let bh = neueBuchhaltung({ name: "Atelier Beispiel" }, T, "0.1.0");
  bh = normalisieren({ ...bh, ust: { ...bh.ust, art: "regel" } });
  bh = await buchen(bh, E("einnahme", 119000, "2026-03-01", "Honorar", "honorar_ein", { ust_schluessel: "19" }), T);
  bh = await buchen(bh, E("ausgabe", 11900, "2026-03-02", "Essen mit Kurator", "bewirtung", { ust_schluessel: "19" }), T);
  bh = await buchen(bh, E("ausgabe", 5243, "2026-03-03", "Monatskarte", "fahrten", { ust_schluessel: "7" }), T);
  bh = await buchen(bh, E("ausgabe", 107100, "2026-03-04", "Kamera", "technik", { ust_schluessel: "19" }), T); // über 800 € netto
  bh = await buchen(bh, E("umbuchung", 50000, "2026-04-01", "an mich", null, { gegenkonto: "privat", ust_schluessel: null }), T);
  bh = await buchen(bh, E("einnahme", 30000, "2025-05-01", "Gage", "honorar_ein", { ust_schluessel: "19" }), T);
  if (angaben) bh = jahresangabenSetzen(bh, 2026, angaben, T, "0.1.0").bh;
  return bh;
}
const tabellenVonDok = (d) => d.bloecke.filter((b) => b.art === "tabelle");
const feldZeilen = (d) => tabellenVonDok(d).filter((t) => t.spalten[1]?.titel === "Kz").flatMap((t) => t.zeilen);

await test("EÜR-PDF: jede Kennzahl und jeder Betrag wie auf der Seite (gleiche Rechnung)", async () => {
  const bh = await euerBeispiel();
  const d = euerDok(bh, 2026, { jetzt: "2027-02-01T10:00:00.000Z" });
  const e = euer(bh, 2026);
  const erwartet = euerEintraege([...e.einnahmen, ...e.ausgaben, ...e.gewinn, ...e.zusatz]);
  const zeilen = feldZeilen(d);
  assert.equal(zeilen.length, erwartet.length);
  for (const z of erwartet) {
    const p = zeilen.find((x) => x.zellen[1] === (z.kz ?? "") && x.zellen[0] === String(z.zeile) && x.zellen[2].startsWith(z.titel + (z.spalte ? ` – ${z.spalte}` : "")));
    assert.ok(p, `Zeile ${z.zeile} Kz ${z.kz}`);
    if (z.cent) assert.equal(p.zellen[3], `${elsterBetrag(z.cent)} €`, `Betrag Kz ${z.kz}`);
  }
  const text = JSON.stringify(d);
  assert.ok(text.includes("selbst eintragen"), "Kz 162 Arbeitszimmer");
  assert.ok(text.includes("ohne Minus eintragen"), "Zeile 73");
  assert.ok(text.includes("Kamera"), "Gerät über 800 € in der Liste");
  assert.ok(text.includes("Homeoffice-Tage"), "Jahresangaben stehen drin");
  assert.ok(feldZeilen(d).some((z) => z.zellen[1] === "122" && z.zellen[3] === "500,00 €"), "Entnahme 500 €");
  assert.equal(d.titel, "EÜR 2026");
  assert.equal(d.quer, false);
  // Spaltenbreiten wie die Übersicht (160 mm, A4 hoch); jede Zeile so viele Zellen wie Spalten
  for (const t of tabellenVonDok(d)) assert.equal(t.spalten.reduce((s, x) => s + x.breite, 0), 160);
  for (const t of tabellenVonDok(d)) for (const z of t.zeilen) assert.equal(z.zellen.length, t.spalten.length);
});

await test("EÜR-PDF: laufendes Jahr vorläufig, abgeschlossenes nicht", async () => {
  const bh = await euerBeispiel();
  const lauf = euerDok(bh, 2026, { jetzt: T });
  assert.equal(lauf.titel, "EÜR 2026 (vorläufig)");
  assert.ok(lauf.bloecke.some((b) => b.art === "zwischen" && b.text.startsWith("Vorläufig")));
  const fertig = euerDok(bh, 2025, { jetzt: T });
  assert.ok(!JSON.stringify(fertig).includes("Vorläufig"));
});

await test("EÜR-PDF: Jahr ohne eigenen Vordruck – Warnung im Titel, oben und bei der Quelle (nie still)", async () => {
  const bh = await euerBeispiel();
  assert.equal(euerDok(bh, 2026, { jetzt: "2027-02-01T10:00:00.000Z" }).titel, "EÜR 2026", "2026 ist geprüft");
  const alt = euerDok(bh, 2025, { jetzt: T }); // 2025 hat keinen eigenen Block -> Zeilen aus 2026
  assert.equal(alt.titel, "EÜR 2025 (Zeilen aus Vordruck 2026)");
  assert.ok(alt.bloecke.some((b) => b.art === "zwischen" && b.text === "Achtung: Zeilen und Pauschalen aus dem Vordruck 2026"));
  assert.ok(alt.bloecke.at(-1).text.includes("das ist der Vordruck 2026, nicht 2025"));
  assert.equal(euerDok(bh, 2027, { jetzt: T }).titel, "EÜR 2027 (vorläufig) (Zeilen aus Vordruck 2026)");
});

await test("EÜR-Jahre: mit Buchungen oder Jahresangaben, leere Angaben zählen nicht", async () => {
  let bh = await euerBeispiel();
  assert.deepEqual(euerJahre(bh), [2025, 2026]);
  bh = jahresangabenSetzen(bh, 2024, { homeoffice_tage: 5 }, T, "0.1.0").bh;
  bh = jahresangabenSetzen(bh, 2023, { homeoffice_tage: 0 }, T, "0.1.0").bh; // nichts eingetragen
  assert.deepEqual(euerJahre(bh), [2024, 2025, 2026]);
  assert.deepEqual(euerJahre(neueBuchhaltung({ name: "leer" }, T, "0.1.0")), []);
});

await test("EÜR-PDF: offene Bankkonto-Frage, Verein und GbR mit eigenem Hinweis", async () => {
  const offen = euerDok(await euerBeispiel({ homeoffice_tage: 10 }), 2026, { jetzt: T });
  assert.ok(JSON.stringify(offen).includes("Frage zum Bankkonto"));
  assert.ok(!feldZeilen(offen).some((z) => z.zellen[1] === "122"));
  const verein = euerDok(await beispiel(), 2026, { jetzt: T });
  assert.ok(JSON.stringify(verein).includes("ACHTUNG, Verein"));
  assert.ok(!verein.bloecke.some((b) => b.text === "3. Ermittlung des Gewinns"));
  let gbr = neueBuchhaltung({ name: "Duo", rechtsform: "gbr" }, T, "0.1.0");
  gbr = await buchen(gbr, E("einnahme", 10000, "2026-02-01", "Gage", "honorar_ein"), T);
  const g = JSON.stringify(euerDok(gbr, 2026, { jetzt: T }));
  assert.ok(g.includes("Anlage SE"));
  assert.ok(!g.includes("Angaben ohne Buchung"));
});

console.log(`\n${ok} Tests bestanden.`);
