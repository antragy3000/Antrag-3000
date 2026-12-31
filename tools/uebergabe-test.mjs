// ============================================================
// Übergabe-Test: prüft das Manifest für Papierkram 3000 (src/lib/uebergabe.js)
// ohne die App zu starten. Wichtig: genau die abgesprochenen Felder
// (Uebergabe-Format.md §3), Beträge in Cent, nichts Sensibles zu viel.
//
// Ausfuehren:  npm run uebergabe   (oder: node tools/uebergabe-test.mjs)
// Alle Daten hier sind erfunden.
// ============================================================

import { uebergabeManifest, cent, zeitraumLesen, zeitraumDaten, zeitraumText, echtesDatum, quelleBewilligt, uebergabeDateiname, dateiTyp, uebergabeStand } from "../src/lib/uebergabe.js";

let fehler = 0;
function pruefe(bedingung, beschreibung) {
  if (bedingung) console.log(`  ok   ${beschreibung}`);
  else {
    console.error(`  FEHL ${beschreibung}`);
    fehler++;
  }
}
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const schluessel = (o) => Object.keys(o).sort().join(",");

console.log("Beträge in Cent");
pruefe(cent("1.234,56") === 123456, "1.234,56 -> 123456");
pruefe(cent("80.5") === 8050, "80.5 -> 8050");
pruefe(cent("2.500") === 250000, "2.500 -> 250000");
pruefe(cent("0") === 0 && cent("0,00") === 0, "0 bleibt 0");
pruefe(cent("") === null && cent(null) === null && cent("  ") === null, "leer -> null");
pruefe(cent("abc") === null && cent("12 Euro") === null, "unlesbar -> null");
pruefe(cent("0,1") === 10 && cent("19,99") === 1999, "Rundung ohne Kommafehler");

console.log("Zeitraum");
pruefe(gleich(zeitraumLesen("01.03.2026 – 31.12.2026"), { von: "2026-03-01", bis: "2026-12-31" }), "deutsch");
pruefe(gleich(zeitraumLesen("2026-03-01 bis 2026-12-31"), { von: "2026-03-01", bis: "2026-12-31" }), "ISO");
pruefe(gleich(zeitraumLesen("1.3.2026"), { von: "2026-03-01", bis: null }), "nur Anfang");
pruefe(gleich(zeitraumLesen("Frühjahr 2026"), { von: null, bis: null }), "unlesbar -> null");
pruefe(gleich(zeitraumLesen("31.02.2026 – 01.04.2026"), { von: "2026-04-01", bis: null }), "31. Februar wird übergangen");

console.log("Zeitraum: ausgewählte Daten haben Vorrang");
const zt = "Proben ab 01.01.2027, Premiere 15.05.2027";
pruefe(gleich(zeitraumDaten({ zeitraum: zt, zeitraumVon: "2027-03-01", zeitraumBis: "2027-06-30" }), { von: "2027-03-01", bis: "2027-06-30" }), "Daten schlagen den Text");
pruefe(gleich(zeitraumDaten({ zeitraum: zt, zeitraumVon: "", zeitraumBis: "" }), { von: "2027-01-01", bis: "2027-05-15" }), "ohne Daten: wie bisher aus dem Text");
pruefe(gleich(zeitraumDaten({ zeitraum: zt }), { von: "2027-01-01", bis: "2027-05-15" }), "alte Projekte ohne die Felder: aus dem Text");
pruefe(gleich(zeitraumDaten({ zeitraum: zt, zeitraumVon: "2027-03-01" }), { von: "2027-03-01", bis: null }), "nur Anfang gewählt: Ende offen (nicht aus dem Text gemischt)");
pruefe(gleich(zeitraumDaten({ zeitraumVon: "2027-06-30", zeitraumBis: "2027-03-01" }), { von: "2027-06-30", bis: null }), "Ende vor Anfang: Ende gilt als nicht gesetzt");
pruefe(gleich(zeitraumDaten({ zeitraum: zt, zeitraumVon: "2027-02-31", zeitraumBis: 5 }), { von: "2027-01-01", bis: "2027-05-15" }), "ungültige Daten (31. Feb., Zahl): zurück zum Text");
pruefe(gleich(zeitraumDaten(undefined), { von: null, bis: null }), "kein Formular: nichts");
pruefe(echtesDatum("2027-02-29") === null && echtesDatum("2028-02-29") === "2028-02-29", "Schaltjahr richtig");
pruefe(zeitraumText("2027-03-01", "2027-06-30") === "01.03.2027 – 30.06.2027", "Text aus beiden Daten");
pruefe(zeitraumText("2027-03-01", "") === "ab 01.03.2027" && zeitraumText("", "2027-06-30") === "bis 30.06.2027", "Text mit nur einem Datum");
pruefe(zeitraumText("", "") === "" && zeitraumText("kaputt", null) === "", "ohne gültige Daten: leer");
pruefe(gleich(zeitraumLesen(zeitraumText("2027-03-01", "2027-06-30")), { von: "2027-03-01", bis: "2027-06-30" }), "der gebildete Text liest sich zurück");

console.log("Bewilligt");
const antraege = { f1: { status: "zusage" }, f2: { status: "abgeschickt" } };
pruefe(quelleBewilligt({ typ: "foerderung", foerderId: "f1", soll: "" }, antraege), "Antrag mit Zusage");
pruefe(!quelleBewilligt({ typ: "foerderung", foerderId: "f2", soll: "5.000" }, antraege), "Antrag abgeschickt -> nicht bewilligt");
pruefe(quelleBewilligt({ typ: "foerderung", foerderId: "", soll: "800" }, antraege), "ohne Antrag, mit Soll");
pruefe(!quelleBewilligt({ typ: "foerderung", foerderId: "", soll: "" }, antraege), "ohne Antrag, ohne Soll");
pruefe(!quelleBewilligt({ typ: "eigenmittel", soll: "500" }, antraege), "Eigenmittel nie");

console.log("Manifest");
const projekt = {
  id: "proj-1",
  name: "Hafenklang",
  formular: { zeitraum: "01.03.2026 – 31.12.2026" },
  antraege,
  kfp: {
    kosten: [
      { name: "Honorare", posten: [{ id: "k1", bezeichnung: "Technik", betrag: "2.400" }, { id: "k2", bezeichnung: "Regie", betrag: "" }] },
      { name: "Sachkosten", posten: [{ id: "k3", bezeichnung: "Material", betrag: "300" }] },
    ],
    finanzierung: [],
  },
  abrechnung: {
    sachbericht: "GEHEIMER SACHBERICHT",
    quellen: [
      { id: "q1", typ: "foerderung", foerderId: "f1", name: "Fonds X", soll: "16.000", nachweisFrist: "2027-03-31", sachbericht: "eigener Bericht", dateien: [{ name: "Kontoauszug.pdf", groesse: 10 }] },
      { id: "q2", typ: "eigenmittel", foerderId: "", name: "Eigenmittel", soll: "", nachweisFrist: "" },
    ],
    belege: [
      {
        id: "b1", nr: 1, datum: "2026-11-14", empfaenger: " Lisa Muster ", zweck: "Licht", brutto: "1.200,00", mwst_satz: "19",
        zahlungsart: "ueberweisung", kostenstelle: "k1", status: "zugeordnet", notiz: "",
        dateien: [{ name: "Lisa-Licht.pdf", ext: "pdf", groesse: 111 }, { name: "Lisa-Licht-2.jpg", ext: "jpg", groesse: 222 }],
        zuordnungen: [{ quelleId: "q1", betrag: "1.000" }, { quelleId: "q2", betrag: "200" }, { quelleId: "weg", betrag: "5" }, { quelleId: "q2", betrag: "" }],
      },
      {
        id: "b2", nr: 2, datum: "", empfaenger: "Baumarkt", zweck: "", brutto: "", mwst_satz: "", zahlungsart: "",
        kostenstelle: "geloescht", status: "erfasst", notiz: "Notiz", dateien: [], zuordnungen: [],
      },
      {
        id: "b3", nr: 3, datum: "2026-11-20", empfaenger: "Bäckerei", zweck: "Brot", brutto: "23,50", mwst_satz: "7",
        zahlungsart: "bar", kostenstelle: null, dateien: [{ name: "Brot.png", groesse: 5 }], zuordnungen: [],
      },
    ],
  },
  // Dinge, die NIE in die Übergabe dürfen:
  stammdaten: { iban: "DE00 0000 0000 0000 0000 00" },
};
const { manifest: m, dateien } = uebergabeManifest({
  organisation: { id: "org-1", name: "Freie Bühne" },
  projekt,
  app: { name: "Antrag 3000", version: "0.6.0" },
  jetzt: "2026-11-23T14:05:00.000Z",
  uebergabeId: "uuid-1",
  belegLabel: (b) => ({ b1: "1.1.1", b3: "" })[b.id] ?? "",
});

pruefe(schluessel(m) === "app,belege,dateien,erstellt_am,format,geldquellen,kostenstellen,organisation,projekt,uebergabe_id,version", "oberste Felder genau wie abgesprochen");
pruefe(m.format === "antrag3000-uebergabe" && m.version === 1 && m.uebergabe_id === "uuid-1", "Kennung, Version, ID");
pruefe(gleich(m.projekt, { id: "proj-1", name: "Hafenklang", von: "2026-03-01", bis: "2026-12-31" }), "Projekt mit Zeitraum");
pruefe(gleich(m.organisation, { id: "org-1", name: "Freie Bühne" }), "Organisation");
pruefe(m.kostenstellen.length === 3 && gleich(m.kostenstellen[0], { id: "k1", nummer: "1.1", titel: "Technik", plan_cent: 240000 }), "Kostenstellen mit Nummer und Plan in Cent");
pruefe(m.kostenstellen[1].plan_cent === null && m.kostenstellen[2].nummer === "2.1", "leerer Plan -> null, Nummer je Kategorie");
for (const k of m.kostenstellen) pruefe(schluessel(k) === "id,nummer,plan_cent,titel", `Kostenstelle ${k.nummer}: nur erlaubte Felder`);

const [q1, q2] = m.geldquellen;
pruefe(gleich(q1, { id: "q1", typ: "foerderung", name: "Fonds X", foerderer_id: "f1", bewilligt: true, soll_cent: 1600000, nachweis_frist: "2027-03-31" }), "Förderer mit Zusage");
pruefe(gleich(q2, { id: "q2", typ: "eigenmittel", name: "Eigenmittel", foerderer_id: "", bewilligt: false, soll_cent: null, nachweis_frist: null }), "Eigenmittel ohne Soll");
for (const q of m.geldquellen) pruefe(schluessel(q) === "bewilligt,foerderer_id,id,nachweis_frist,name,soll_cent,typ", `Quelle ${q.id}: nur erlaubte Felder (kein Sachbericht, keine Bankauszüge)`);

const [b1, b2, b3] = m.belege;
pruefe(b1.empfaenger === "Lisa Muster" && b1.brutto_cent === 120000 && b1.nummer === "1.1.1" && b1.nr === 1, "Beleg 1: Werte");
pruefe(gleich(b1.zuordnungen, [{ quelle_id: "q1", betrag_cent: 100000 }, { quelle_id: "q2", betrag_cent: 20000 }]), "Zuordnungen in Cent, ohne gelöschte Quelle und leere Beträge");
pruefe(gleich(b1.dateien, [0, 1]) && gleich(b3.dateien, [2]) && gleich(b2.dateien, []), "Datei-Indizes stimmen, Beleg ohne Datei");
pruefe(b2.brutto_cent === null && b2.datum === null && b2.mwst_satz === "" && b2.zahlungsart === "", "leerer Betrag/Datum/MwSt/Zahlungsart");
pruefe(b2.kostenstelle_id === null && b3.kostenstelle_id === null && b1.kostenstelle_id === "k1", "gelöschte bzw. fehlende Kostenstelle -> null");
pruefe(b2.nummer === "" && b3.nummer === "", "ohne Kostenstelle keine Anzeige-Nummer");
for (const b of m.belege)
  pruefe(schluessel(b) === "brutto_cent,dateien,datum,empfaenger,id,kostenstelle_id,mwst_satz,notiz,nr,nummer,zahlungsart,zuordnungen,zweck", `Beleg ${b.id}: nur erlaubte Felder (kein Status)`);

pruefe(m.dateien.length === 3 && gleich(m.dateien[1], { name: "Lisa-Licht-2.jpg", groesse: 222, typ: "image/jpeg" }), "Dateiliste mit Typ");
pruefe(gleich(dateien, [
  { name: "Lisa-Licht.pdf", beleg: "Beleg 1.1.1" },
  { name: "Lisa-Licht-2.jpg", beleg: "Beleg 1.1.1" },
  { name: "Brot.png", beleg: "Beleg #3" },
]), "Lese-Liste für Rust in derselben Reihenfolge, Label für Fehlermeldungen");

const text = JSON.stringify(m);
for (const verboten of ["GEHEIMER", "eigener Bericht", "Kontoauszug", "DE00", "iban", "sachbericht", "status", "stammdaten"])
  pruefe(!text.toLowerCase().includes(verboten.toLowerCase()), `nichts Verbotenes drin: ${verboten}`);

let geworfen = "";
try {
  uebergabeManifest({ organisation: {}, projekt: { name: "x" }, app: {}, jetzt: "", uebergabeId: "" });
} catch (e) {
  geworfen = e.message;
}
pruefe(geworfen.includes("feste Kennung"), "Projekt ohne ID -> verständlicher Fehler, nichts erfunden");

const leer = uebergabeManifest({ organisation: { id: "o", name: "O" }, projekt: { id: "p", name: "P" }, app: {}, jetzt: "", uebergabeId: "u" });
pruefe(leer.manifest.belege.length === 0 && leer.manifest.geldquellen.length === 0 && leer.dateien.length === 0, "Projekt ohne Abrechnung -> leere Listen");
pruefe(leer.manifest.projekt.von === null, "ohne Zeitraum -> null");

console.log("Dateiname und Typ");
pruefe(uebergabeDateiname("Hafenklang – Klänge am Kai!", "2026-11-23T10:00:00Z") === "Hafenklang-Klaenge-am-Kai_Uebergabe_2026-11-23.a3kuebergabe", "ASCII-Dateiname");
pruefe(uebergabeDateiname("", "2026-11-23") === "Projekt_Uebergabe_2026-11-23.a3kuebergabe", "leerer Name");
pruefe(dateiTyp("a.PDF") === "application/pdf" && dateiTyp("x.heic") === "application/octet-stream", "Typ nach Endung");

console.log("Stand fuer die Automatik (Kopplung)");
{
  const nochmal = uebergabeManifest({
    organisation: { id: "org-1", name: "Freie Bühne" },
    projekt,
    app: { name: "Antrag 3000", version: "0.7.0" },
    jetzt: "2026-11-24T09:00:00.000Z",
    uebergabeId: "uuid-2",
    belegLabel: (b) => ({ b1: "1.1.1", b3: "" })[b.id] ?? "",
  });
  pruefe(uebergabeStand(m, dateien) === uebergabeStand(nochmal.manifest, nochmal.dateien), "andere Kennung/Zeit/Version = gleicher Stand");
  const geaendert = structuredClone(projekt);
  geaendert.abrechnung.belege[0].zweck = "anderer Zweck";
  const g = uebergabeManifest({ organisation: { id: "org-1", name: "Freie Bühne" }, projekt: geaendert, app: {}, jetzt: "", uebergabeId: "u", belegLabel: (b) => ({ b1: "1.1.1", b3: "" })[b.id] ?? "" });
  pruefe(uebergabeStand(m, dateien) !== uebergabeStand(g.manifest, g.dateien), "geänderter Beleg = anderer Stand");
}

// Gegenprobe-Datei für Papierkram (nur auf Wunsch): Das Manifest kommt aus
// genau dieser Funktion; verpackt wird danach in Rust
// (cargo test a3k_beispiel -- --ignored, gleicher Ordner).
if (process.env.UEBERGABE_BEISPIEL_ORDNER) {
  const { writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  writeFileSync(join(process.env.UEBERGABE_BEISPIEL_ORDNER, "a3k-beispiel.manifest.json"), JSON.stringify(m, null, 2));
  console.log("Beispiel-Manifest geschrieben.");
}

console.log(fehler ? `\n${fehler} Fehler.` : "\nAlles in Ordnung.");
process.exit(fehler ? 1 : 0);
