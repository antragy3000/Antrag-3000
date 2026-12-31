// Tests für Wochen- und Personenplan (src/lib/plan.js). Start: npm test
import assert from "node:assert/strict";
import * as p from "../src/lib/plan.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};

function beispiel() {
  const d = neueOrganisation("Test", "2026-11-28T10:00:00.000Z", "0.2.0");
  d.personen = [
    { id: "lea", rufname: "Lea", abteilungen: ["Ensemble"] },
    { id: "tom", rufname: "Tom", abteilungen: ["Technik"] },
    { id: "alt", rufname: "Alt", abteilungen: [], archiviert: true },
    { id: "weg", rufname: "Weg", abteilungen: [], archiviert: true },
  ];
  d.spielstaetten = [
    { id: "s", name: "Halle Nord", raeume: [{ id: "r1", name: "Probebühne 2" }, { id: "r2", name: "Studio", kapazitaet: 80 }, { id: "r3", name: "Lager", archiviert: true }] },
  ];
  d.produktionen = [{ id: "p", titel: "Salz", besetzung: [{ id: "b1", rolle: "Ina", person_id: "lea" }], gruppen: [] }];
  const t = (id, datum, von, extra = {}) => ({ id, art: "probe", titel: "", datum, von, bis: "14:00", produktion_id: "p", raum_id: "r1", status: "fest", beteiligte: [{ typ: "besetzung", produktion_id: "p" }], hinweis: "", notiz: "", serie: null, ...extra });
  d.termine = [
    t("a", "2027-01-12", "10:00"),
    t("b", "2027-01-12", "08:00", { raum_id: "r2", beteiligte: [{ typ: "abteilung", abteilung: "Technik" }] }),
    t("c", "2027-01-13", "10:00", { status: "entwurf", raum_id: null, produktion_id: null }),
    t("d", "2027-01-14", "10:00", { status: "abgesagt" }),
    t("e", "2027-01-15", "10:00", { raum_id: "r3", beteiligte: [{ typ: "person", person_id: "alt" }] }),
    t("f", "2027-01-19", "10:00"), // nächste Woche
  ];
  return d;
}

console.log("plan.js");

test("Wochenanfang, Kalenderwoche und Titel", () => {
  assert.equal(p.wochenStart("2027-01-14"), "2027-01-11");
  assert.equal(p.wochenStart("2027-01-17"), "2027-01-11"); // Sonntag gehört zur Woche davor
  assert.equal(p.wochenStart("2027-01-11"), "2027-01-11");
  assert.equal(p.kalenderwoche("2027-01-11"), 2);
  assert.equal(p.kalenderwoche("2027-01-03"), 53); // gehört noch zu 2026
  assert.equal(p.kalenderwoche("2026-12-31"), 53);
  assert.equal(p.kalenderwoche("2026-01-01"), 1);
  assert.equal(p.wochenTitel("2027-01-11"), "11.–17. Januar 2027");
  assert.equal(p.wochenTitel("2027-06-28"), "28. Juni – 4. Juli 2027");
  assert.equal(p.wochenTitel("2026-12-28"), "28. Dezember 2026 – 3. Januar 2027");
  assert.equal(p.spaltenText("2027-01-11"), "Mo 11.1.");
  assert.equal(p.tagLang("2027-01-11"), "Montag, 11.01.2027");
});

test("Räume: aktive Räume + benutzte archivierte + Ohne Raum; Filter Entwurf/abgesagt", () => {
  const r = p.raster(beispiel(), "2027-01-11", "raeume");
  assert.deepEqual(r.zeilen.map((z) => z.titel), ["Probebühne 2", "Studio", "Lager", "Ohne Raum"]);
  assert.equal(r.zeilen[1].untertitel, "Halle Nord · 80 Plätze");
  const zelle = (z, s) => r.zeilen[z].zellen[s].map((t) => t.id);
  assert.deepEqual(zelle(0, 1), ["a"]);
  assert.deepEqual(zelle(1, 1), ["b"]);
  assert.deepEqual(zelle(3, 2), ["c"], "Entwurf ohne Raum");
  assert.deepEqual(zelle(0, 3), [], "abgesagt ausgeblendet");
  const ohneEntwurf = p.raster(beispiel(), "2027-01-11", "raeume", { entwuerfe: false, abgesagte: true });
  assert.deepEqual(ohneEntwurf.zeilen[3].zellen[2], []);
  assert.deepEqual(ohneEntwurf.zeilen[0].zellen[3].map((t) => t.id), ["d"]);
  // Nächste Woche ist nicht drin
  assert.ok(!r.zeilen.some((z) => z.zellen.flat().some((t) => t.id === "f")));
});

test("Produktionen: je Produktion eine Zeile plus Ohne Produktion", () => {
  const r = p.raster(beispiel(), "2027-01-11", "produktionen");
  assert.deepEqual(r.zeilen.map((z) => z.titel), ["Salz", "Ohne Produktion"]);
  assert.deepEqual(r.zeilen[0].zellen[1].map((t) => t.id), ["b", "a"], "nach Beginn sortiert");
  assert.deepEqual(r.zeilen[1].zellen[2].map((t) => t.id), ["c"]);
});

test("Personenplan: wer ist wann dabei, archivierte nur wenn eingeteilt", () => {
  const r = p.raster(beispiel(), "2027-01-11", "personen");
  assert.deepEqual(r.zeilen.map((z) => z.titel), ["Alt", "Lea", "Tom"]);
  const lea = r.zeilen.find((z) => z.titel === "Lea");
  // a = Besetzung, c = Entwurf ebenfalls mit Besetzung; d abgesagt -> nicht drin
  assert.deepEqual(lea.zellen.map((c) => c.map((t) => t.id)), [[], ["a"], ["c"], [], [], [], []]);
  const tom = r.zeilen.find((z) => z.titel === "Tom");
  assert.deepEqual(tom.zellen[1].map((t) => t.id), ["b"]);
  assert.equal(tom.untertitel, "Technik");
});

test("Personenplan zeigt Sperrtermine je Tag", () => {
  const d = beispiel();
  d.personen[0].sperrtermine = [
    { id: "s1", von_datum: "2027-01-12", bis_datum: "2027-01-13", ganztags: true, von: "", bis: "", grund: "" },
    { id: "s2", von_datum: "2027-01-15", bis_datum: "2027-01-15", ganztags: false, von: "14:00", bis: "18:00", grund: "" },
    { id: "s3", von_datum: "2027-01-16", bis_datum: "2027-01-17", ganztags: false, von: "20:00", bis: "09:00", grund: "" },
  ];
  const lea = p.raster(d, "2027-01-11", "personen").zeilen.find((z) => z.titel === "Lea");
  assert.deepEqual(lea.sperren, [[], ["ganztägig"], ["ganztägig"], [], ["14:00–18:00"], ["ab 20:00"], ["bis 09:00"]]);
  assert.ok(p.raster(d, "2027-01-11", "raeume").zeilen.every((z) => !(z.sperren ?? []).flat().length)); // dort nur Raumsperren (RL2)
  // Übernommenes „vielleicht“ (W4b-2) steht getrennt – es ist nur weich.
  d.personen[0].sperrtermine.push({ id: "s4", von_datum: "2027-01-11", bis_datum: "2027-01-11", ganztags: false, von: "14:00", bis: "23:59", grund: "", quelle: "anfrage:an-1", weich: true });
  const lea2 = p.raster(d, "2027-01-11", "personen").zeilen.find((z) => z.titel === "Lea");
  assert.deepEqual(lea2.sperren[0], []);
  assert.deepEqual(lea2.vielleicht, [["ab 14:00"], [], [], [], [], [], []]);
});

test("Über Nacht: Fortsetzung am Folgetag, auch von Sonntag in den Montag", () => {
  const d = beispiel();
  d.termine.push(
    { ...d.termine[0], id: "n", datum: "2027-01-13", von: "20:00", bis: "02:00" }, // Mi -> Do
    { ...d.termine[0], id: "so", datum: "2027-01-10", von: "22:00", bis: "01:00" }, // So davor -> Mo
    { ...d.termine[0], id: "mitt", datum: "2027-01-14", von: "20:00", bis: "00:00" }, // endet genau um Mitternacht
    { ...d.termine[0], id: "ent", datum: "2027-01-15", von: "23:00", bis: "03:00", status: "entwurf" },
    { ...d.termine[0], id: "abg", datum: "2027-01-15", von: "21:00", bis: "01:00", status: "abgesagt" },
    { ...d.termine[0], id: "letzt", datum: "2027-01-17", von: "22:00", bis: "02:00" }, // So -> Mo der nächsten Woche
  );
  const r = p.raster(d, "2027-01-11", "raeume");
  const fort = r.zeilen[0].fortsetzungen.map((c) => c.map((t) => t.id));
  assert.deepEqual(fort, [["so"], [], [], ["n"], [], ["ent"], []]);
  // Die Zellen selbst enthalten nur am Tag beginnende Termine (Sonntag davor nicht).
  assert.deepEqual(r.zeilen[0].zellen[0], []);
  assert.deepEqual(r.zeilen[0].zellen[2].map((t) => t.id), ["n"]);
  assert.deepEqual(r.zeilen[0].zellen[6].map((t) => t.id), ["letzt"]);
  // Filter gelten auch für Fortsetzungen
  const ohne = p.raster(d, "2027-01-11", "raeume", { entwuerfe: false, abgesagte: true });
  assert.deepEqual(ohne.zeilen[0].fortsetzungen[5].map((t) => t.id), ["abg"]);
  // Personenplan: Fortsetzung bei der beteiligten Person (Besetzung Lea)
  const lea = p.raster(d, "2027-01-11", "personen").zeilen.find((z) => z.titel === "Lea");
  assert.deepEqual(lea.fortsetzungen[3].map((t) => t.id), ["n"]);
  // Tastatur: Schlüssel eindeutig, Fortsetzung vor den eigenen Terminen der Zelle
  const l = p.ziele(r);
  assert.equal(new Set(l.map((x) => x.schluessel)).size, l.length);
  const doSpalte = l.filter((x) => x.s === 3 && x.z === 0);
  assert.deepEqual(doSpalte.map((x) => [x.id, !!x.fortsetzung]), [["n", true], ["mitt", false]], "erst Fortsetzung, dann eigener Termin");
  const start = l.find((x) => x.id === "n" && !x.fortsetzung).schluessel;
  assert.equal(p.nachbar(l, start, "ArrowRight").fortsetzung, true, "→ führt zur Fortsetzung am Folgetag");
});

test("Zeitstrahl: Blöcke je Tag, Gleichzeitiges in Spuren, Nacht geteilt", () => {
  const d = beispiel();
  d.termine.push(
    { ...d.termine[0], id: "n", datum: "2027-01-13", von: "20:00", bis: "02:00" },
    { ...d.termine[0], id: "so", datum: "2027-01-10", von: "22:00", bis: "01:00" },
    { ...d.termine[0], id: "x", datum: "2027-01-12", von: "14:00", bis: "16:00" }, // beginnt, wenn a endet
    { ...d.termine[0], id: "kaputt", datum: "2027-01-12", von: "", bis: "" },
  );
  const z = p.zeitstrahl(d, "2027-01-11");
  const ids = (s) => z.spalten[s].map((b) => b.termin.id);
  // Di: b 08–14, a 10–14 überschneiden sich -> 2 Spuren; x 14–16 beginnt danach -> eigene Gruppe
  assert.deepEqual(ids(1), ["b", "a", "x"]);
  const [b, a, x] = z.spalten[1];
  assert.deepEqual([b.spur, b.spuren, a.spur, a.spuren, x.spur, x.spuren], [0, 2, 1, 2, 0, 1]);
  assert.deepEqual([a.beginn, a.ende], [600, 840]);
  // Über Nacht: Mi bis 24:00 (weiter), Do 0:00–2:00 (Fortsetzung); Sonntag davor -> Montag
  const n1 = z.spalten[2].find((b) => b.termin.id === "n");
  assert.deepEqual([n1.beginn, n1.ende, n1.weiter, n1.fortsetzung], [1200, 1440, true, false]);
  const n2 = z.spalten[3].find((b) => b.termin.id === "n");
  assert.deepEqual([n2.beginn, n2.ende, n2.fortsetzung], [0, 120, true]);
  assert.deepEqual(ids(0), ["so"]);
  // Stunden: wegen der Nacht ab 0 Uhr, bis mindestens 22 bzw. 24 Uhr
  assert.deepEqual([z.vonStunde, z.bisStunde], [0, 24]);
  // Ohne Nacht: Standardbereich 8–22
  const ruhig = p.zeitstrahl(beispiel(), "2027-01-11");
  assert.deepEqual([ruhig.vonStunde, ruhig.bisStunde], [8, 22]);
  // Abgesagt/Entwurf-Filter wie im Raster
  assert.deepEqual(ruhig.spalten[2].map((b) => b.termin.id), ["c"]);
  assert.deepEqual(p.zeitstrahl(beispiel(), "2027-01-11", { entwuerfe: false }).spalten[2], []);
  assert.deepEqual(p.zeitstrahl(beispiel(), "2027-01-11", { abgesagte: true }).spalten[3].map((b) => b.termin.id), ["d"]);
  // Schlüssel eindeutig
  const l = p.zeitZiele(z);
  assert.equal(new Set(l.map((x) => x.schluessel)).size, l.length);
});

test("Zeitstrahl: Uhrzeit verschieben behält die Dauer", () => {
  const x = { von: "10:00", bis: "12:30" };
  assert.deepEqual(p.zeitVerschoben(x, 14 * 60), { von: "14:00", bis: "16:30" });
  assert.deepEqual(p.zeitVerschoben(x, 14 * 60 + 7), { von: "14:00", bis: "16:30" }, "auf 15 Minuten gerundet");
  assert.deepEqual(p.zeitVerschoben(x, 14 * 60 + 8), { von: "14:15", bis: "16:45" });
  assert.deepEqual(p.zeitVerschoben(x, -90), { von: "00:00", bis: "02:30" }, "nicht vor Mitternacht");
  assert.deepEqual(p.zeitVerschoben(x, 23 * 60), { von: "23:00", bis: "01:30" }, "über Nacht -> bis am Folgetag");
  assert.deepEqual(p.zeitVerschoben(x, 2000), { von: "23:45", bis: "02:15" }, "nicht nach 23:45");
  assert.deepEqual(p.zeitVerschoben({ von: "22:00", bis: "01:00" }, 20 * 60), { von: "20:00", bis: "23:00" }, "Nachttermin wird zum Abendtermin");
  assert.equal(p.beginnMinuten({ von: "09:45" }), 585);
});

test("Zeitstrahl: Länge ändern behält den Beginn", () => {
  const x = { von: "10:00", bis: "12:00" };
  assert.equal(p.endeMinuten(x), 720);
  assert.equal(p.endeMinuten({ von: "22:00", bis: "01:00" }), 1500, "über Nacht");
  assert.deepEqual(p.dauerGeaendert(x, 13 * 60 + 20), { von: "10:00", bis: "13:15" }, "auf 15 Minuten gerundet");
  assert.deepEqual(p.dauerGeaendert(x, 9 * 60), { von: "10:00", bis: "10:15" }, "mindestens 15 Minuten");
  assert.deepEqual(p.dauerGeaendert(x, 24 * 60), { von: "10:00", bis: "00:00" }, "bis Mitternacht");
  assert.deepEqual(p.dauerGeaendert(x, 26 * 60), { von: "10:00", bis: "02:00" }, "über Nacht verlängert");
  assert.deepEqual(p.dauerGeaendert(x, 40 * 60), { von: "10:00", bis: "09:45" }, "höchstens knapp 24 Stunden");
  assert.deepEqual(p.dauerGeaendert({ von: "22:00", bis: "01:00" }, 1440 + 120), { von: "22:00", bis: "02:00" });
});

test("Zeitstrahl: neuen Termin aufziehen", () => {
  assert.deepEqual(p.zeitGezogen(10 * 60 + 5, 12 * 60 + 40), { von: "10:00", bis: "12:45" });
  assert.deepEqual(p.zeitGezogen(760, 600), { von: "10:00", bis: "12:45" }, "auch von unten nach oben");
  assert.deepEqual(p.zeitGezogen(600, 603), { von: "10:00", bis: "10:15" }, "mindestens 15 Minuten");
  assert.deepEqual(p.zeitGezogen(1300, 1600), { von: "21:45", bis: "00:00" }, "höchstens bis Mitternacht");
  assert.deepEqual(p.zeitGezogen(-30, 20), { von: "00:00", bis: "00:15" });
  assert.deepEqual(p.zeitGezogen(1439, 1440), { von: "23:45", bis: "00:00" });
});

test("Zeitstrahl: Pfeiltasten", () => {
  const d = beispiel();
  d.termine.push({ ...d.termine[0], id: "spaet", datum: "2027-01-15", von: "13:00", bis: "15:00" });
  const l = p.zeitZiele(p.zeitstrahl(d, "2027-01-11"));
  const k = (id) => l.find((x) => x.termin.id === id).schluessel;
  assert.equal(p.zeitNachbar(l, k("b"), "ArrowDown").termin.id, "a");
  assert.equal(p.zeitNachbar(l, k("b"), "ArrowUp").termin.id, "b", "oben bleibt stehen");
  assert.equal(p.zeitNachbar(l, k("a"), "ArrowRight").termin.id, "c", "nächster Tag mit Terminen");
  // Fr hat e (10:00) und spaet (13:00): von c (Mi 10:00) über leeren Do zum ähnlichsten Beginn
  assert.equal(p.zeitNachbar(l, k("c"), "ArrowRight").termin.id, "e");
  assert.equal(p.zeitNachbar(l, k("b"), "ArrowLeft").termin.id, "b", "links nichts mehr");
  assert.equal(p.zeitNachbar(l, "weg", "ArrowDown"), l[0]);
});

test("Personenplan: 14 Tage, Auswahl nach Besetzung/Abteilung, frei je Tag", () => {
  const d = beispiel();
  d.personen[1].sperrtermine = [{ id: "s", von_datum: "2027-01-18", bis_datum: "2027-01-18", ganztags: false, von: "18:00", bis: "20:00", grund: "" }];
  const r = p.raster(d, "2027-01-11", "personen", { tage: p.PERSONENPLAN_TAGE });
  assert.equal(r.tage.length, 14);
  assert.equal(r.tage[13], "2027-01-24");
  const lea = r.zeilen.find((z) => z.titel === "Lea");
  assert.deepEqual(lea.zellen[8].map((t) => t.id), ["f"], "Termin der zweiten Woche");
  // frei je Tag (Alt, Lea, Tom): Di beide eingeteilt außer Alt; Do nur abgesagt -> frei; Mo 18. Tom gesperrt (stundenweise)
  const frei = p.freiJeTag(r);
  assert.deepEqual(frei[0], { frei: 3, von: 3 });
  assert.deepEqual(frei[1], { frei: 1, von: 3 });
  assert.deepEqual(frei[3], { frei: 3, von: 3 }, "abgesagt zählt nicht");
  assert.deepEqual(frei[7], { frei: 2, von: 3 }, "stundenweise Sperre = nicht frei");
  // Entwürfe ausgeblendet -> Lea am Mi frei
  assert.equal(p.freiJeTag(p.raster(d, "2027-01-11", "personen", { tage: 14, entwuerfe: false }))[2].frei, 3);
  assert.equal(frei[2].frei, 2);
  // Auswahl: nur Besetzung von Salz bzw. Abteilung Technik
  assert.deepEqual(p.raster(d, "2027-01-11", "personen", { tage: 14, wer: { typ: "besetzung", produktion_id: "p" } }).zeilen.map((z) => z.titel), ["Lea"]);
  assert.deepEqual(p.raster(d, "2027-01-11", "personen", { wer: { typ: "abteilung", abteilung: "Technik" } }).zeilen.map((z) => z.titel), ["Tom"]);
  // Tastatur reicht bis zum 14. Tag, dort bleibt sie stehen
  const l = p.ziele(r);
  const rand = l.find((x) => x.s === 13 && x.z === 0).schluessel;
  assert.equal(p.nachbar(l, rand, "ArrowRight").schluessel, rand);
  assert.equal(p.nachbar(l, l.find((x) => x.s === 12 && x.z === 0).schluessel, "ArrowRight").s, 13);
  // Titel und KW über zwei Wochen
  assert.equal(p.wochenTitel("2027-01-11", 14), "11.–24. Januar 2027");
  assert.equal(p.kwText("2027-01-11", 14), "KW 2–3");
  assert.equal(p.kwText("2027-01-11"), "KW 2");
  // Woche kennt „Personen“ nicht mehr als Ansicht
  assert.deepEqual(p.MODI.map((m) => m.wert), ["raeume", "produktionen"]);
  assert.equal(p.modusText("personen"), "Personen");
});

test("Übersicht: Termine eines Tages mit Nacht, nächste Vorstellungen", () => {
  const d = beispiel();
  d.termine.push(
    { ...d.termine[0], id: "nacht", datum: "2027-01-11", von: "22:00", bis: "01:00" },
    { ...d.termine[0], id: "v1", art: "vorstellung", datum: "2027-01-12", von: "19:30", bis: "21:30" },
    { ...d.termine[0], id: "v0", art: "vorstellung", datum: "2027-01-10", von: "19:30", bis: "21:30" }, // vorbei
    { ...d.termine[0], id: "vx", art: "vorstellung", datum: "2027-01-13", von: "19:30", bis: "21:30", status: "abgesagt" },
    { ...d.termine[0], id: "v2", art: "vorstellung", datum: "2027-01-20", von: "18:00", bis: "20:00", status: "entwurf" },
  );
  const di = p.termineAm(d, "2027-01-12");
  assert.deepEqual(di.map((x) => [x.termin.id, x.fortsetzung]), [["nacht", true], ["b", false], ["a", false], ["v1", false]]);
  assert.deepEqual(p.termineAm(d, "2027-01-14"), [], "nur Abgesagtes -> leer");
  assert.deepEqual(p.naechsteVorstellungen(d, "2027-01-12").map((t) => t.id), ["v1", "v2"]);
  assert.deepEqual(p.naechsteVorstellungen(d, "2027-01-12", 1).map((t) => t.id), ["v1"]);
});

test("Tastatur: Pfeile wandern durchs Raster", () => {
  const r = p.raster(beispiel(), "2027-01-11", "raeume");
  const l = p.ziele(r);
  // Spalte Di (1): Zeile 0 Termin a, Zeile 1 Termin b, Zeile 2 leer, Zeile 3 leer
  const start = l.find((x) => x.id === "a").schluessel;
  assert.equal(p.nachbar(l, start, "ArrowDown").id, "b");
  assert.equal(p.nachbar(l, start, "ArrowUp").id, "a", "oben bleibt stehen");
  const links = p.nachbar(l, start, "ArrowLeft");
  assert.deepEqual([links.z, links.s, links.id], [0, 0, null], "Mo, gleiche Zeile, frei");
  const rechts = p.nachbar(l, start, "ArrowRight");
  assert.deepEqual([rechts.z, rechts.s], [0, 2]);
  assert.equal(p.nachbar(l, "gibtsnicht", "ArrowDown"), l[0]);
  const so = l.find((x) => x.s === 6 && x.z === 0).schluessel;
  assert.equal(p.nachbar(l, so, "ArrowRight").schluessel, so, "am Rand bleibt stehen");
});

console.log(`\n${n} Tests bestanden.`);
