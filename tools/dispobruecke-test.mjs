// ============================================================
// Dispo-Brücke-Test: prüft das Manifest „antrag3000-projekte“ für
// Dispo 3000 (src/lib/dispoBruecke.js) ohne die App zu starten.
// Wichtig: genau die abgesprochenen Felder (docs-intern/dispo-d5-bauplan.md
// §4.1), Fristen aller drei Arten, und NICHTS Sensibles – überall, wo
// Sensibles in die Funktion hineinfließt, steht hier das Wort GEHEIM; es
// darf im Ergebnis nirgends auftauchen.
//
// Ausfuehren:  npm run dispobruecke   (oder: node tools/dispobruecke-test.mjs)
// Alle Daten hier sind erfunden.
// ============================================================

import { projekteManifest, projekteStand, FORMAT, VERSION, MAX } from "../src/lib/dispoBruecke.js";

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

// Fester „heute“-Tag, damit der Test jedes Jahr gleich läuft.
const HEUTE = new Date(2026, 11, 5); // 05.12.2026

// Organisation: mit allem, was im Tresor an Sensiblem hängt (Stammdaten,
// Bank, Steuer, Kopplungs-Schlüssel). Gelesen werden dürfen nur id + name.
const organisation = {
  id: "org-1",
  name: "Freie Bühne Nord e. V.",
  stammdaten: {
    person: { vorname: "GEHEIM-Vorname", nachname: "GEHEIM-Nachname" },
    kontakt: { strasse: "GEHEIM-Straße 1", email: "geheim@example.org GEHEIM" },
    bank: { iban: "DE00 GEHEIM 0000", bic: "GEHEIMXX" },
    steuer: { steuernummer: "GEHEIM-StNr" },
  },
  papierkram: { schluessel: "GEHEIM-Schluessel" },
};

const foerderungen = [
  { id: "f1", name: "Fonds Darstellende Künste", fristen: ["2027-01-15", "03-01"], foerdersumme: "GEHEIM-Summe", notiz: "GEHEIM-Notiz" },
  { id: "f2", name: "Stadt-Atelier", fristen: [] },
  { id: "f3", name: "Nicht gemerkt", fristen: ["2027-02-02"] },
];

function projektMitAllem(extra = {}) {
  return {
    id: "proj-1",
    name: "Hafenklang",
    erstellt: "2026-10-01",
    archiviert: false,
    merkliste: ["f1", "f2", "gibt-es-nicht"],
    formular: {
      projekttitel: "Hafenklang – ein Abend am Wasser",
      kurzbeschreibung: "GEHEIM-Kurzbeschreibung",
      beschreibung: "GEHEIM-Beschreibung",
      ziele: "GEHEIM-Ziele",
      zeitraum: "01.03.2027 – 30.06.2027",
      ort: "Hamburg, Kampnagel",
      beteiligte: "Ensemble Nord, Lisa Muster",
      _eigeneFelder: [{ id: "e1", beschriftung: "GEHEIM-Feld", typ: "input", wert: "GEHEIM-Wert" }],
    },
    kfp: {
      kosten: [{ name: "GEHEIM-Kosten", posten: [{ id: "k1", bezeichnung: "GEHEIM-Posten", betrag: "9.999" }] }],
      finanzierung: [{ name: "GEHEIM-Finanzierung", betrag: "8.888" }],
    },
    antraege: {
      f2: {
        status: "GEHEIM-Status",
        notiz: "GEHEIM-Antragsnotiz",
        offizielleFristen: ["2027-02-01"],
        // Zweimal dieselbe eigene Frist -> nur einmal im Manifest.
        eigeneFristen: [{ datum: "2027-01-20", titel: "Budget fertig" }, { datum: "2027-01-20", titel: "Budget fertig" }],
      },
    },
    interneFristen: [{ id: "i1", datum: "2027-02-10", titel: "Probenplan an Team" }, { id: "i2", datum: "", titel: "ohne Datum" }],
    abrechnung: {
      sachbericht: "GEHEIM-Sachbericht",
      quellen: [
        { id: "q1", typ: "foerderung", name: "Fonds DaKü", soll: "GEHEIM-12.000", nachweisFrist: "2027-09-30", sachbericht: "GEHEIM-Quellenbericht" },
        { id: "q2", typ: "eigenmittel", name: "Eigenmittel", soll: "500", nachweisFrist: "" },
      ],
      belege: [{ id: "b1", empfaenger: "GEHEIM-Empfänger", brutto: "123", zweck: "GEHEIM-Zweck" }],
    },
    arbeitsdokumente: [{ id: "a1", url: "https://cryptpad.example/GEHEIM" }],
    ablageUrl: "https://ablage.example/GEHEIM",
    eigeneFoerderungen: [{ id: "ef1", name: "GEHEIM-Eigene" }],
    dispoZahlen: { geheim: "GEHEIM-DispoZahlen" },
    ...extra,
  };
}

const archiviert = {
  id: "proj-alt",
  name: "Altes Stück",
  archiviert: true,
  merkliste: ["f1"],
  formular: { projekttitel: "Altes Stück", zeitraum: "2025-01-01 bis 2025-06-30" },
};
const ohneZeitraum = {
  id: "proj-2",
  name: "Sommerfest",
  archiviert: false,
  merkliste: [],
  formular: { projekttitel: "", zeitraum: "Frühjahr 2027", ort: "", beteiligte: "" },
};

const eingabe = {
  organisation,
  projekte: [projektMitAllem(), archiviert, ohneZeitraum],
  foerderungen,
  app: { name: "Antrag 3000", version: "0.8.0" },
  jetzt: "2026-12-05T10:00:00.000Z",
  uebergabeId: "uuid-1",
  heute: HEUTE,
};
const m = projekteManifest(eingabe);

console.log("Rahmen");
pruefe(m.format === FORMAT && FORMAT === "antrag3000-projekte", "Format antrag3000-projekte");
pruefe(m.version === VERSION && VERSION === 1, "Version 1");
pruefe(schluessel(m) === "app,dateien,erstellt_am,format,organisation,projekte,uebergabe_id,version", "genau die Felder der obersten Ebene");
pruefe(gleich(m.dateien, []), "dateien: [] (Pflicht für das Postfach-Format)");
pruefe(gleich(m.organisation, { id: "org-1", name: "Freie Bühne Nord e. V." }), "Organisation nur id + name");
pruefe(gleich(m.app, { name: "Antrag 3000", version: "0.8.0" }), "App-Angabe");
pruefe(m.uebergabe_id === "uuid-1" && m.erstellt_am === "2026-12-05T10:00:00.000Z", "Kennung + Zeitpunkt");

console.log("Projekte");
pruefe(m.projekte.length === 2, "archiviertes Projekt fehlt (nur nicht archivierte gehen hinüber)");
pruefe(!m.projekte.some((p) => p.id === "proj-alt"), "proj-alt nicht dabei");
pruefe(m.projekte.every((p) => p.archiviert === false), "archiviert ist immer false");
const p1 = m.projekte.find((p) => p.id === "proj-1");
pruefe(
  schluessel(p1) === "archiviert,beteiligte_text,bis,fristen,id,name,ort_text,titel,von,zeitraum_text",
  "genau die Felder je Projekt"
);
pruefe(p1.name === "Hafenklang" && p1.titel === "Hafenklang – ein Abend am Wasser", "Name + Titel");
pruefe(p1.von === "2027-03-01" && p1.bis === "2027-06-30", "Zeitraum lesbar -> von/bis");
pruefe(p1.zeitraum_text === "01.03.2027 – 30.06.2027", "Zeitraum auch als Text");
pruefe(p1.ort_text === "Hamburg, Kampnagel" && p1.beteiligte_text === "Ensemble Nord, Lisa Muster", "Ort + Beteiligte als Hinweistext (Frage 4A)");
const p2 = m.projekte.find((p) => p.id === "proj-2");
pruefe(p2.von === null && p2.bis === null, "Zeitraum unlesbar -> null (Dispo fragt nach)");
pruefe(p2.zeitraum_text === "Frühjahr 2027" && p2.titel === "", "Freitext bleibt, leerer Titel ist \"\"");
pruefe(gleich(p2.fristen, []), "Projekt ohne Merkliste/Fristen -> leere Liste");

console.log("Fristen");
const arten = new Set(p1.fristen.map((f) => f.art));
pruefe(arten.has("foerderung") && arten.has("intern") && arten.has("nachweis"), "alle drei Arten dabei");
pruefe(!arten.has("team"), "keine Team-Fristen");
pruefe(p1.fristen.every((f) => schluessel(f) === "art,datum,id,titel,untertitel"), "genau die Felder je Frist (ohne ziel/projektName)");
pruefe(p1.fristen.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.datum)), "Datum immer JJJJ-MM-TT");
const ids = p1.fristen.map((f) => f.id);
pruefe(new Set(ids).size === ids.length, "keine doppelten Kennungen");
pruefe(p1.fristen.filter((f) => f.untertitel === "Budget fertig").length === 1, "doppelt eingetragene eigene Frist nur einmal");
pruefe(ids.includes("f|f1|of|2027-01-15"), "offizielle Frist der gemerkten Förderung");
pruefe(ids.includes("f|f1|of|2027-03-01"), "wiederkehrende Frist (MM-TT) -> nächstes Datum ab heute");
pruefe(ids.includes("f|f2|of|2027-02-01"), "offizielle Frist aus dem Antrag (ersetzt Katalog-Fristen)");
pruefe(!ids.some((i) => i.startsWith("f|f3|")), "nicht gemerkte Förderung bringt keine Fristen");
const intern = p1.fristen.find((f) => f.art === "intern");
pruefe(intern?.titel === "Probenplan an Team" && intern?.datum === "2027-02-10", "interne Frist mit Titel");
pruefe(p1.fristen.filter((f) => f.art === "intern").length === 1, "interne Frist ohne Datum fällt weg");
const nachweis = p1.fristen.find((f) => f.art === "nachweis");
pruefe(nachweis?.titel === "Fonds DaKü" && nachweis?.datum === "2027-09-30", "Verwendungsnachweis je Geldquelle");
pruefe(nachweis?.untertitel === "Verwendungsnachweis fällig", "Nachweis-Untertitel");
pruefe(
  gleich(p1.fristen.map((f) => f.datum), [...p1.fristen.map((f) => f.datum)].sort()),
  "nach Datum sortiert"
);

console.log("Nichts Sensibles (GEHEIM-Marker)");
const eingabeText = JSON.stringify(eingabe);
pruefe(eingabeText.includes("GEHEIM"), "Eingabe enthält GEHEIM-Marker (Test ist nicht leer)");
for (const marke of [
  "GEHEIM-Kurzbeschreibung", "GEHEIM-Beschreibung", "GEHEIM-Ziele", "GEHEIM-Sachbericht", "GEHEIM-Kosten",
  "GEHEIM-Finanzierung", "DE00 GEHEIM 0000", "GEHEIM-Vorname", "GEHEIM-Status", "GEHEIM-Quellenbericht",
]) {
  pruefe(eingabeText.includes(marke), `Marker „${marke}“ steht in der Eingabe`);
}
const text = JSON.stringify(m);
pruefe(!text.includes("GEHEIM"), "kein GEHEIM im Manifest");
pruefe(!text.includes("9.999") && !text.includes("8.888") && !text.includes("12.000"), "keine Beträge (KFP, Soll)");
pruefe(!/iban|kfp|sachbericht|beschreibung|stammdaten|status|soll|belege|ablage|arbeitsdok/i.test(text), "keine verräterischen Feldnamen");

console.log("Längen und Fehler");
const lang = projekteManifest({
  ...eingabe,
  projekte: [projektMitAllem({ name: "N".repeat(500), formular: { projekttitel: "T".repeat(900), beteiligte: "B".repeat(5000), ort: "O".repeat(3000), zeitraum: "Z".repeat(900) } })],
});
const pl = lang.projekte[0];
pruefe(
  pl.name.length === MAX.name && pl.titel.length === MAX.titel && pl.beteiligte_text.length === MAX.beteiligte_text &&
    pl.ort_text.length === MAX.ort_text && pl.zeitraum_text.length === MAX.zeitraum_text,
  "zu lange Texte werden gekürzt"
);
let meldung = "";
try {
  projekteManifest({ ...eingabe, projekte: [{ name: "Ohne Kennung", formular: {} }] });
} catch (e) {
  meldung = e.message;
}
pruefe(meldung.includes("Ohne Kennung") && meldung.includes("keine feste Kennung"), "Projekt ohne ID -> klare Meldung");
let ohneIdArchiv = true;
try {
  projekteManifest({ ...eingabe, projekte: [{ name: "Alt ohne ID", archiviert: true }] });
} catch {
  ohneIdArchiv = false;
}
pruefe(ohneIdArchiv, "archiviertes Projekt ohne ID stört nicht");
const leer = projekteManifest({ organisation: null, projekte: undefined, foerderungen: undefined, app: null, jetzt: "", uebergabeId: "" });
pruefe(gleich(leer.projekte, []) && leer.organisation.id === "" && leer.app.name === "Antrag 3000", "leere Eingaben -> leeres, gültiges Manifest");

console.log("Ausgewählter Zeitraum");
{
  const mitDaten = projekteManifest({
    ...eingabe,
    projekte: [{ id: "pz", name: "Z", formular: { zeitraum: "Frühjahr bis Sommer 2027", zeitraumVon: "2027-03-01", zeitraumBis: "2027-06-30" } }],
  }).projekte[0];
  pruefe(mitDaten.von === "2027-03-01" && mitDaten.bis === "2027-06-30", "ausgewählte Daten gehen als von/bis mit");
  pruefe(mitDaten.zeitraum_text === "Frühjahr bis Sommer 2027", "der Text geht unverändert als Hinweis mit");
  pruefe(!("zeitraumVon" in mitDaten) && !("zeitraumBis" in mitDaten), "keine neuen Feldnamen im Manifest");
}

console.log("Eigene Förderungen je Projekt");
{
  // Jedes Projekt löst seine EIGENEN Förderungen selbst auf – auch wenn die
  // App gerade ein anderes Projekt offen hat (D5-4).
  const pa = {
    id: "pa", name: "A", merkliste: ["eigen-a", "geist-a"], formular: {},
    eigeneFoerderungen: [{ id: "eigen-a", name: "Kulturtopf A", fristen: ["2027-04-01"] }],
    katalogGhosts: [{ id: "geist-a", name: "Alter Fonds", fristen: ["2027-05-01"] }],
  };
  const pb = {
    id: "pb", name: "B", merkliste: ["eigen-b", "eigen-a"], formular: {},
    eigeneFoerderungen: [{ id: "eigen-b", name: "Kulturtopf B", fristen: ["2027-06-01"] }],
  };
  const mm = projekteManifest({ ...eingabe, projekte: [pa, pb] });
  const fa = mm.projekte[0].fristen.map((f) => f.id);
  const fb = mm.projekte[1].fristen.map((f) => f.id);
  pruefe(fa.includes("f|eigen-a|of|2027-04-01"), "eigene Förderung von Projekt A");
  pruefe(fa.includes("f|geist-a|of|2027-05-01"), "„nicht mehr im Katalog“-Förderung von Projekt A");
  pruefe(fb.includes("f|eigen-b|of|2027-06-01"), "eigene Förderung von Projekt B");
  pruefe(!fb.some((i) => i.includes("eigen-a")), "fremde eigene Förderung (von A) zählt bei B nicht");
}

console.log("Stand (für die Automatik)");
const m2 = projekteManifest({ ...eingabe, jetzt: "2026-12-06T08:00:00.000Z", uebergabeId: "uuid-2", app: { name: "Antrag 3000", version: "0.9.0" } });
pruefe(projekteStand(m) === projekteStand(m2), "gleich trotz neuer Kennung, Zeit und App-Version");
const anderTitel = projekteManifest({ ...eingabe, projekte: [projektMitAllem({ formular: { ...projektMitAllem().formular, projekttitel: "Neuer Titel" } }), archiviert, ohneZeitraum] });
pruefe(projekteStand(m) !== projekteStand(anderTitel), "anderer Titel -> anderer Stand");
const andereFrist = projekteManifest({ ...eingabe, projekte: [projektMitAllem({ interneFristen: [{ id: "i1", datum: "2027-02-11", titel: "Probenplan an Team" }] }), archiviert, ohneZeitraum] });
pruefe(projekteStand(m) !== projekteStand(andereFrist), "andere Frist -> anderer Stand");
const geheimAnders = projekteManifest({ ...eingabe, projekte: [projektMitAllem({ abrechnung: { ...projektMitAllem().abrechnung, sachbericht: "GEHEIM-neu" } }), archiviert, ohneZeitraum] });
pruefe(projekteStand(m) === projekteStand(geheimAnders), "geänderter Sachbericht -> gleicher Stand (wird nicht gesendet)");
pruefe(!projekteStand(m).includes("uuid-1") && !projekteStand(m).includes("0.8.0"), "Stand ohne Kennung und Version");

if (fehler) {
  console.error(`\n${fehler} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log("\nAlles grün.");
