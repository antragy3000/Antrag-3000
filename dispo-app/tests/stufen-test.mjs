// Wächter-Test für die Datenstufen (src/lib/stufen.js). Start: npm test
//
// WAS er prüft: Kein Feld aus Stufe 1 gerät in ein Paket, und kein Feld aus
// Stufe 2 in das (für den Server lesbare) Stufe-3-Paket.
//
// WIE: Statt einzelne Felder von Hand mit „GEHEIM“ zu füllen (dann prüft man
// nur, woran man gedacht hat), bekommt JEDER Text im Beispiel eine Marke mit
// seinem Pfad, z. B. «gastspiele[].notiz». Danach steht fest, welche Pfade in
// welchem Paket auftauchen – und das wird mit der Liste unten verglichen.
// Ändert jemand die Stufe eines Textfeldes, schlägt der Test fehl und zeigt
// den Unterschied. Zahlen und ja/nein-Werte tragen keine Marke; für sie prüft
// der Test die Geldbeträge und die genaue Liste der Paket-Teile. Zusätzlich bekommt jedes Objekt in jeder Tiefe ein unbekanntes
// Feld „neu_x“ – es darf in keinem Paket landen (neue Felder = Stufe 1).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("stufen.js");

// ---- Beispiel mit allen Feldern, die es heute gibt ------------------------------
const termin = (id, status, extra = {}) => ({
  id,
  art: "probe",
  titel: "Szene 4",
  datum: "2027-01-12",
  von: "10:00",
  bis: "14:00",
  produktion_id: "p",
  raum_id: "r1",
  status,
  beteiligte: [{ typ: "besetzung", produktion_id: "p" }, { typ: "gruppe", produktion_id: "p", gruppe_id: "g1" }, { typ: "abteilung", abteilung: "Technik" }, { typ: "person", person_id: "lea" }],
  hinweis: "Probenkleidung",
  notiz: "intern",
  barrierefrei: { angebote: ["uebertitel"], sprachen: ["en"], uebertitel: "Englisch", tastfuehrung: "18:30" },
  oeffentlich: true,
  gastspiel_id: "gx",
  serie: { id: "se", tag: "2027-01-12" },
  ...extra,
});

function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
  // Verknüpfung mit einem Projekt aus Antrag 3000 (D5-5): Stufe 1.
  d.zeitraeume = [{ id: "z1", name: "Spielzeit", art: "spielzeit", von: "2026-09-01", bis: "2027-07-31", archiviert: false, antrag: { projekt_id: "PROJ-GEHEIM", name: "Hafenklang", produktionen: ["p"], gesehen_stand: { titel: "Hafenklang", von: "2027-03-01", bis: "2027-06-30" } } }];
  d.personen = [
    {
      id: "lea",
      rufname: "Lea",
      name: "Lea Muster",
      abteilungen: ["Ensemble"],
      kontakt: { email: "lea@example.org", telefon: "0170" },
      sperrtermine: [{ id: "s", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: false, von: "09:00", bis: "12:00", grund: "Arzt" }, { id: "s2", von_datum: "2027-01-13", bis_datum: "2027-01-13", ganztags: true, von: "", bis: "", grund: "", quelle: "anfrage:an-1", weich: true }],
      archiviert: false,
    },
  ];
  d.spielstaetten = [
    {
      id: "s1",
      name: "Halle Nord",
      adresse: "Hafenstr. 1",
      raeume: [{ id: "r1", name: "Saal", kapazitaet: 120, rollstuhl: 4, begleitung: 4, merkmale: ["hoeranlage"], archiviert: false }],
      barrierefrei: { merkmale: ["wc"], anfahrt: "Bus 5", kontakt: { name: "Kim", telefon: "040", email: "bf@example.org" } },
      vor_ort: { name: "Haustechnik", telefon: "041", email: "vo@example.org", technik: "Strom 32A", laden: "Rampe hinten" },
      archiviert: false,
    },
  ];
  d.produktionen = [
    {
      id: "p",
      titel: "Salz im Wind",
      dauer_min: 90,
      pause_min: 15,
      inhaltshinweise: [{ id: "i1", art: "sonstiges", text: "Nebel", zeitpunkt: "Anfang" }],
      ticketlink: "https://example.org/karten",
      besetzung: [{ id: "b1", art: "rolle", rolle: "Ina", person_id: "lea" }],
      gruppen: [{ id: "g1", name: "Chor", rollen: ["b1"] }],
      szenen: [{ id: "sz1", name: "Am Hafen", seiten: "12–18", dauer_min: 12, rollen: ["b1"] }],
      archiviert: false,
    },
  ];
  d.termine = [
    termin("fest1", "fest"),
    termin("entw1", "entwurf"),
    termin("abg1", "abgesagt"),
    termin("vor1", "fest", { art: "vorstellung", von: "19:30", bis: "21:00" }),
  ];
  d.serien = [{ id: "se", vorlage: { ...termin("x", "fest"), id: undefined }, muster: { tage: ["mo"], von_datum: "2027-01-01", bis_datum: "2027-02-01" }, ausnahmen: ["2027-01-19"] }];
  d.quittungen = [{ schluessel: "k", grund: "bewusst so", wert: 1, am: "2027-01-01" }];
  d.regeln = { max_tag_std: 10 };
  d.gastspiele = [
    {
      id: "gx",
      name: "Tour",
      richtung: "wir_reisen",
      produktion_id: "p",
      spielstaette_id: "s1",
      kontakt: { name: "Gastgeberin", rolle: "Leitung", telefon: "042", email: "gast@example.org" },
      unterkunft: { name: "Hotel", adresse: "Bahnhofstr. 2", telefon: "043", hinweise: "Zimmer 4" },
      anreise: "Zug 8:10",
      rider: "2 Beamer",
      notiz: "intern",
      archiviert: false,
    },
  ];
  d.honorare = [{ id: "h", person_id: "lea", produktion_id: "p", posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654, menge: null }], vertrag: { status: "unterschrieben", am: "2027-01-01" }, von: "", bis: "", notiz: "intern", geaendert_am: "", abrechnung: { id: "ab", am: "2027-01-12", betrag_cent: 654321, von: "2027-01-01", bis: "2027-01-10", zweck: "Pauschale", projekt_id: "PROJ-GEHEIM", projekt_name: "Projekt" } }];
  // Raumsperren (RL2): ganz Stufe 2.
  d.raumsperren = [{ id: "rs1", raum_id: "r1", von_datum: "2027-01-18", bis_datum: "2027-01-22", ganztags: false, von: "09:00", bis: "18:00", grund: "Boden" }];
  d.gagen = [{ id: "ga", gastspiel_id: "gx", betrag_cent: 876543, reisekosten: { art: "pauschal", betrag_cent: 765432 }, vertrag: { status: "keiner", am: "" }, notiz: "intern", geaendert_am: "" }];
  d.berichte = [
    { id: "bp", termin_id: "fest1", art: "probe", von: "10:00", bis: "14:00", geprobt: "Szene 4", abwesend: [{ person_id: "lea", wie: "fehlte" }], punkte: [{ id: "pk", text: "Requisite", erledigt: false }], geaendert_am: "2027-01-12" },
    { id: "ba", termin_id: "vor1", art: "abend", einlass: "19:00", beginn: "19:30", pause_von: "20:15", pause_bis: "20:30", ende: "21:05", zuschauer: 98765, rollstuhl: 3, quelle: "hand", keine_vorkommnisse: false, vorkommnisse: "Licht fiel aus", geaendert_am: "2027-01-12" },
    { id: "bz", termin_id: "fest1", art: "zukunft", text: "unbekannte Berichtsart" },
  ];
  d.versionen = [
    {
      id: "vx",
      name: "Variante B",
      ausschnitt: { von: "2027-01-01", bis: "2027-03-31", produktionen: ["p"], raeume: ["r1"] },
      grundlage: "plan",
      angelegt_am: "2026-11-29",
      status: "offen",
      archiviert: false,
      basis: [termin("fest1", "fest")],
      termine: [termin("vt", "fest", { art: "vorstellung", oeffentlich: true })],
    },
  ];
  // Team-Zugang (privater Geräte-Schlüssel!) – darf in keinem Paket stehen.
  // Links für Mitwirkende samt Schlüsseln: Stufe 2 seit D3b-5c (Nutzer
  // 06.12.2026) – nie in Stufe 3 und nie in einer Meldung an den Server.
  d.weblinks = [{ id: "wl-1", person_id: "lea", seite_schluessel: "SEITE", kalender_schluessel: "KAL", seite_fp: "FP", angelegt_am: "2026-11-29", gueltig_bis: "2027-07-31", gesperrt_am: "2027-01-02", gemeldet: true, briefkasten_id: "BK-KENNUNG" }];
  // Anfragen: geteilt ohne die Merker und Antworten, die jeder Computer selbst holt.
  // (antworten_* und beim_server sind echt true – hier Text, weil markieren() nur Texte markiert.)
  d.anfragen = [{ id: "an-1", von_datum: "2027-01-12", bis_datum: "2027-01-20", frist: "2027-01-05", halbtage: true, person_ids: ["lea"], ansprech_id: "lea", angelegt_am: "2026-12-01", beendet_am: "2027-01-21", gemeldet: true, klaeren: ["lea"], abgeholt_am: "2027-01-06", antworten_voll: "ja", antworten_anderswo: "ja", meldungen: { lea: { antworten: [{ tag: "2027-01-12", teil: "v", wert: "kann_nicht" }], geaendert_am: "2027-01-04" } } }];
  // Terminvorschlag (D3b-5e): geteilt ohne Antworten und Merker.
  d.vorschlaege = [{ id: "vs-1", termin_id: "entw1", person_ids: ["lea"], frist: "2027-01-05", ansprech_id: "lea", angelegt_am: "2026-12-01", beendet_am: "2026-12-30", gemeldet_stand: "weg", abgelehnt_stand: "alt", abgeholt_am: "2027-01-06", antworten_anderswo: "ja", antworten: { lea: { wert: "komme", fassung: "2027-01-12|10:00|14:00|", geaendert_am: "2027-01-04" } } }];
  // Probeplan (PP6): geteilt ohne die interne Notiz der Blöcke.
  d.probeplaene = [{ id: "pp1", termin_id: "fest1", probe_von: "10:00", ganz: [{ typ: "abteilung", abteilung: "Regie" }], bloecke: [{ id: "bl1", art: "block", von: "10:00", bis: "11:30", szenen: ["sz1"], inhalt: "Auftritt", beteiligte: [{ typ: "abteilung", abteilung: "Technik" }], hinweis: "Schuhe", notiz: "Text sitzt nicht" }], freigegeben_am: "2027-01-10T08:00:00.000Z", geaendert_am: "2027-01-09T08:00:00.000Z" }];
  // Briefkasten für Abendberichte (W5): die ganze Schlüsselliste, Stufe 2.
  d.briefkaesten = [{ id: "BK-KENNUNG", privat: "PRIVAT", oeffentlich: "OEFFENTLICH", angelegt_am: "2026-11-30" }];
  // Geöffnete Abendberichte vom Handy (W5-4): Stufe 2 (ohne „geholt_am“).
  d.berichte_eingang = [{ id: "be1", termin_id: "vor1", person_id: "lea", link_id: "wl-1", fassung: 2, eingegangen_am: "2026-11-30 21:40:00", geholt_am: "2026-11-30T22:00:00.000Z", beim_server: "ja", inhalt: { einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "21:45", zuschauer: 123456, rollstuhl: 2, keine_vorkommnisse: false, vorkommnisse: "Licht", geschrieben_am: "2026-11-30T21:39:00.000Z" }, erledigt: "verworfen", erledigt_am: "2026-12-01" }];
  // „Zuletzt verschickt“ (S4): seit S4b Stufe 2. Betreff, Text und Adressen gehören nie hinein – hier
  // stehen sie absichtlich, um zu prüfen, dass sie auch dann nicht mitgingen.
  d.versand = [{ id: "vs1", rechner: "Büro", betreff: "BETREFF-GEHEIM", text: "MAILTEXT-GEHEIM", adressen: ["ADRESSE-GEHEIM"], art: "woche", datum: "2027-01-11", optionen: { entwuerfe: false, abgesagte: true }, fingerabdruck: "FINGER", empfaenger: ["lea"], ohne_adresse: ["kim"], gruppen: ["pg1"], weg: "mail", vorbereitet_am: "2027-01-11T08:00:00.000Z", verschickt_am: "2027-01-11T09:00:00.000Z" },
    { id: "vs2", art: "mappe", datum: "2027-01-14", optionen: { entwuerfe: false, abgesagte: true, gastspiel_id: "gx", telefon: true }, fingerabdruck: "FINGER2", empfaenger: ["lea"], ohne_adresse: ["kim"], gruppen: [], gastgeber: true, weg: "mail", vorbereitet_am: "2027-01-11T08:00:00.000Z", verschickt_am: "2027-01-11T09:00:00.000Z" },
    { id: "vs3", art: "spielplan", datum: "2027-01-01", optionen: { entwuerfe: false, abgesagte: true, bis: "2027-03-31", ohne: ["p"] }, fingerabdruck: "FINGER3", empfaenger: ["lea"], ohne_adresse: ["kim"], gruppen: ["pg1"], externe: [{ gruppe_id: "pg1", zahl: 34 }], weg: "mail", vorbereitet_am: "2027-01-11T08:00:00.000Z", verschickt_am: "2027-01-11T09:00:00.000Z" }];
  // Personengruppen (H3a): seit S4b Stufe 2.
  d.personengruppen = [{ id: "pg1", name: "Leitung", personen: ["lea"], versand: "verteiler", verteiler: "leitung@example.org", fuer: "spielplan", externe: [{ name: "Anna Extern", email: "anna@zeitung.example" }] }];
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: "SCHLUESSEL", ca_pem: "", ausweis_am: "2026-11-29", plan_id: "plan-x", version: 3, geteilt_am: "2026-11-29", team_schluessel: { id: "TS-ID", wert: "TS-WERT" }, plan_urheber: true };
  // Kopplung mit Antrag 3000 (D5-3): Schlüssel und Partner – nur auf diesem Computer.
  d.verbindungen = { antrag: { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32), status: "gekoppelt", angeboten_am: "2026-12-05", gekoppelt_am: "2026-12-05", partner: { id: "org-a3k", name: "Freie Bühne Nord" } } };
  // Förderfristen aus Antrag 3000 (D5-6a): bis D5-6b Stufe 1.
  d.foerderfristen = [{ id: "z1|f|f1|of|2027-01-15", zeitraum_id: "z1", datum: "2027-01-15", art: "foerderung", titel: "Fonds", untertitel: "Ausgabe 1" }];
  // Projekte aus Antrag 3000 (D5-5): die ganze letzte Nachricht – Stufe 1.
  d.antrag_eingang = {
    uebergabe_id: "u-1", erstellt_am: "2026-12-05", geholt_am: "2026-12-05", organisation: { id: "org-a3k", name: "Freie Bühne Nord" }, ausgeblendet: ["proj-2"],
    projekte: [{ id: "PROJ-GEHEIM", name: "Hafenklang", titel: "Hafenklang am Wasser", von: "2027-03-01", bis: null, zeitraum_text: "März bis Juni", ort_text: "Kampnagel", beteiligte_text: "Ensemble", archiviert: false,
      fristen: [{ id: "FRIST-GEHEIM", datum: "2027-01-15", art: "foerderung", titel: "Fonds", untertitel: "Abgabe" }] }],
  };
  // Team-Stand (D3b-4): Basis, Hinweise, Konflikte – nur auf diesem Computer.
  d.teamstand = { basis: { org: {}, listen: { termine: [{ id: "t", titel: "BASIS" }] } }, version: 2, runde: 1, geholt_am: "2027-01-02", hinweise: [{ art: "geaendert", liste: "termine", id: "t", titel: "H" }], konflikte: [{ liste: "termine", id: "t", titel: "K", mein: { titel: "M" }, team: { titel: "T" } }] };
  return normalisieren(d);
}

// Werte, an denen die Pakete Entscheidungen treffen, bleiben echt.
const ECHT = new Set(["id", "status", "art", "typ", "format"]);
const echt = (k) => ECHT.has(k) || k.endsWith("_id");

/** Jeder Text wird zu «pfad» (Listen als []). */
function markieren(x, pfad = "") {
  if (typeof x === "string") return `«${pfad}»`;
  if (Array.isArray(x)) return x.map((y) => markieren(y, pfad + "[]"));
  if (x && typeof x === "object") {
    const raus = {};
    for (const [k, v] of Object.entries(x)) raus[k] = echt(k) && typeof v === "string" ? v : markieren(v, pfad ? `${pfad}.${k}` : k);
    return raus;
  }
  return x;
}

/** In jedes Objekt (jede Tiefe) ein unbekanntes Feld legen. */
function unbekannteFelder(x) {
  if (Array.isArray(x)) return x.map(unbekannteFelder);
  if (x && typeof x === "object") {
    const raus = { neu_x: "NEU-GEHEIM", neu_y: { a: "NEU-GEHEIM" }, neu_z: ["NEU-GEHEIM"] };
    for (const [k, v] of Object.entries(x)) raus[k] = unbekannteFelder(v);
    return raus;
  }
  return x;
}

const marken = (paket) => [...new Set([...JSON.stringify(paket).matchAll(/«([^»]*)»/g)].map((m) => m[1]))].sort();

// ---- Die erwartete Zuteilung (Positivliste, als Text zum Nachlesen) ----------------
// Was hier steht, darf in das jeweilige Paket. Alles andere ist Stufe 1.
const ERWARTET_3 = [
  "name",
  "personen[].abteilungen[]",
  "personen[].rufname",
  "produktionen[].besetzung[].rolle",
  "produktionen[].gruppen[].name",
  "produktionen[].gruppen[].rollen[]",
  "produktionen[].inhaltshinweise[].text",
  "produktionen[].inhaltshinweise[].zeitpunkt",
  "produktionen[].ticketlink",
  "produktionen[].titel",
  "spielstaetten[].adresse",
  "spielstaetten[].barrierefrei.anfahrt",
  "spielstaetten[].barrierefrei.kontakt.email",
  "spielstaetten[].barrierefrei.kontakt.name",
  "spielstaetten[].barrierefrei.kontakt.telefon",
  "spielstaetten[].barrierefrei.merkmale[]",
  "spielstaetten[].name",
  "spielstaetten[].raeume[].merkmale[]",
  "spielstaetten[].raeume[].name",
  "termine[].barrierefrei.angebote[]",
  "termine[].barrierefrei.sprachen[]",
  "termine[].barrierefrei.tastfuehrung",
  "termine[].barrierefrei.uebertitel",
  "termine[].beteiligte[].abteilung",
  "termine[].bis",
  "termine[].datum",
  "termine[].hinweis",
  "termine[].titel",
  "termine[].von",
];
const ERWARTET_2 = [
  // Mitwirkende fürs ganze Team (D3b-5c) – CLAUDE.md, Nutzer 06.12.2026.
  "anfragen[].angelegt_am",
  "anfragen[].beendet_am",
  "anfragen[].bis_datum",
  "anfragen[].frist",
  "anfragen[].klaeren[]",
  "anfragen[].person_ids[]",
  "anfragen[].von_datum",
  "berichte_eingang[].eingegangen_am",
  "berichte_eingang[].erledigt",
  "berichte_eingang[].erledigt_am",
  "berichte_eingang[].inhalt.beginn",
  "berichte_eingang[].inhalt.einlass",
  "berichte_eingang[].inhalt.ende",
  "berichte_eingang[].inhalt.geschrieben_am",
  "berichte_eingang[].inhalt.pause_bis",
  "berichte_eingang[].inhalt.pause_von",
  "berichte_eingang[].inhalt.vorkommnisse",
  "briefkaesten[].angelegt_am",
  "briefkaesten[].oeffentlich",
  "briefkaesten[].privat",
  "weblinks[].angelegt_am",
  "weblinks[].gesperrt_am",
  "weblinks[].gueltig_bis",
  "weblinks[].kalender_schluessel",
  "weblinks[].seite_fp",
  "weblinks[].seite_schluessel",
  // Probepläne und Szenen (PP6) – CLAUDE.md, Nutzer 11.12./13.12.2026.
  "probeplaene[].bloecke[].beteiligte[].abteilung",
  "probeplaene[].bloecke[].bis",
  "probeplaene[].bloecke[].hinweis",
  "probeplaene[].bloecke[].inhalt",
  "probeplaene[].bloecke[].szenen[]",
  "probeplaene[].bloecke[].von",
  "probeplaene[].freigegeben_am",
  "probeplaene[].ganz[].abteilung",
  "probeplaene[].geaendert_am",
  "probeplaene[].probe_von",
  "produktionen[].szenen[].name",
  "produktionen[].szenen[].rollen[]",
  "produktionen[].szenen[].seiten",
  "berichte[].beginn",
  "berichte[].einlass",
  "berichte[].ende",
  "berichte[].geaendert_am",
  "berichte[].pause_bis",
  "berichte[].pause_von",
  "berichte[].quelle",
  "berichte[].vorkommnisse",
  "gastspiele[].anreise",
  "gastspiele[].kontakt.email",
  "gastspiele[].kontakt.name",
  "gastspiele[].kontakt.rolle",
  "gastspiele[].kontakt.telefon",
  "gastspiele[].name",
  "gastspiele[].richtung",
  "gastspiele[].rider",
  "gastspiele[].unterkunft.adresse",
  "gastspiele[].unterkunft.hinweise",
  "gastspiele[].unterkunft.name",
  "gastspiele[].unterkunft.telefon",
  "personen[].kontakt.email",
  "personen[].kontakt.telefon",
  "personen[].name",
  "personen[].sperrtermine[].bis",
  "personen[].sperrtermine[].bis_datum",
  "personen[].sperrtermine[].grund",
  "personen[].sperrtermine[].quelle",
  "personen[].sperrtermine[].von",
  "personen[].sperrtermine[].von_datum",
  // Raumsperren (RL2) – CLAUDE.md „Raumbuchung“, Nutzer 13.12.2026.
  "raumsperren[].bis",
  "raumsperren[].bis_datum",
  "raumsperren[].grund",
  "raumsperren[].von",
  "raumsperren[].von_datum",
  // Serien, Zeiträume (und Regeln, nur Zahlen) seit D3b – Nutzer 04.12.2026.
  "serien[].ausnahmen[]",
  "serien[].muster.bis_datum",
  "serien[].muster.von_datum",
  "serien[].vorlage.barrierefrei.angebote[]",
  "serien[].vorlage.barrierefrei.sprachen[]",
  "serien[].vorlage.barrierefrei.tastfuehrung",
  "serien[].vorlage.barrierefrei.uebertitel",
  "serien[].vorlage.beteiligte[].abteilung",
  "serien[].vorlage.bis",
  "serien[].vorlage.hinweis",
  "serien[].vorlage.titel",
  "serien[].vorlage.von",
  "spielstaetten[].vor_ort.email",
  "spielstaetten[].vor_ort.laden",
  "spielstaetten[].vor_ort.name",
  "spielstaetten[].vor_ort.technik",
  "spielstaetten[].vor_ort.telefon",
  "termine[].barrierefrei.angebote[]",
  "termine[].barrierefrei.sprachen[]",
  "termine[].barrierefrei.tastfuehrung",
  "termine[].barrierefrei.uebertitel",
  "termine[].beteiligte[].abteilung",
  "termine[].bis",
  "termine[].datum",
  "termine[].hinweis",
  "termine[].serie.tag",
  "termine[].titel",
  "termine[].von",
  "versionen[].angelegt_am",
  "versionen[].ausschnitt.bis",
  "versionen[].ausschnitt.produktionen[]",
  "versionen[].ausschnitt.raeume[]",
  "versionen[].ausschnitt.von",
  "versionen[].basis[].barrierefrei.angebote[]",
  "versionen[].basis[].barrierefrei.sprachen[]",
  "versionen[].basis[].barrierefrei.tastfuehrung",
  "versionen[].basis[].barrierefrei.uebertitel",
  "versionen[].basis[].beteiligte[].abteilung",
  "versionen[].basis[].bis",
  "versionen[].basis[].datum",
  "versionen[].basis[].hinweis",
  "versionen[].basis[].titel",
  "versionen[].basis[].von",
  "versionen[].grundlage",
  "versionen[].name",
  "versionen[].termine[].barrierefrei.angebote[]",
  "versionen[].termine[].barrierefrei.sprachen[]",
  "versionen[].termine[].barrierefrei.tastfuehrung",
  "versionen[].termine[].barrierefrei.uebertitel",
  "versionen[].termine[].beteiligte[].abteilung",
  "versionen[].termine[].bis",
  "versionen[].termine[].datum",
  "versionen[].termine[].hinweis",
  "versionen[].termine[].titel",
  "versionen[].termine[].von",
  "zeitraeume[].bis",
  "zeitraeume[].name",
  "zeitraeume[].von",
  // „Zuletzt verschickt“ und Personengruppen (S4b) – CLAUDE.md „Pläne verschicken“, Nutzer 18.12.2026.
  "personengruppen[].externe[].email",
  "personengruppen[].externe[].name",
  "personengruppen[].fuer",
  "personengruppen[].name",
  "personengruppen[].personen[]",
  "personengruppen[].versand",
  "personengruppen[].verteiler",
  "versand[].fingerabdruck",
  "versand[].empfaenger[]",
  "versand[].ohne_adresse[]",
  "versand[].gruppen[]",
  "versand[].vorbereitet_am",
  "versand[].verschickt_am",
  "versand[].datum",
  "versand[].optionen.bis",
  "versand[].optionen.ohne[]",
  "versand[].rechner",
  "versand[].weg",
  "vorschlaege[].angelegt_am",
  "vorschlaege[].beendet_am",
  "vorschlaege[].frist",
  "vorschlaege[].person_ids[]",
];

// Stichproben, die NIE in einem Paket stehen dürfen (Stufe 1).
const STUFE_1 = [
  "termine[].notiz",
  "versionen[].termine[].notiz",
  "versionen[].basis[].notiz",
  "gastspiele[].notiz",
  "honorare[].notiz",
  "honorare[].abrechnung.zweck", // D5-9: eingefrorene Abrechnung
  "honorare[].abrechnung.projekt_name",
  "gagen[].notiz",
  "berichte[].geprobt",
  "berichte[].punkte[].text",
  "berichte[].text",
  "quittungen[].grund",
  "serien[].vorlage.notiz",
  "angelegt_am",
  "app_version",
  "team.ausweis_pem",
  "team.adresse",
  "team.geraet_name", // nur hier in „team“ – am Vermerk geht der Name bewusst mit (versand[].rechner, S4b)
  "teamstand.basis.listen.termine[].titel",
  "teamstand.hinweise[].titel",
  "teamstand.konflikte[].titel",
  "teamstand.konflikte[].team.titel",
  "teamstand.geholt_am",
  // Team-Schlüssel (D3b): verschließt Stufe 2 – darf selbst nie mit. (Die
  // Kennung ist kein Geheimnis – sie steht im Kopf jedes Blocks.)
  "team.team_schluessel.wert",
  // Merker und Antworten, die jeder Computer selbst holt (D3b-5c, 5d).
  "berichte_eingang[].geholt_am",
  "berichte_eingang[].beim_server",
  "anfragen[].abgeholt_am",
  "anfragen[].antworten_voll",
  "anfragen[].antworten_anderswo",
  "anfragen[].meldungen.lea.antworten[].tag",
  "anfragen[].meldungen.lea.antworten[].wert",
  "anfragen[].meldungen.lea.geaendert_am",
  // Dasselbe bei Terminvorschlägen (D3b-5e).
  "vorschlaege[].gemeldet_stand",
  "vorschlaege[].abgelehnt_stand",
  "vorschlaege[].abgeholt_am",
  "vorschlaege[].antworten_anderswo",
  "vorschlaege[].antworten.lea.wert",
  "vorschlaege[].antworten.lea.fassung",
  "vorschlaege[].antworten.lea.geaendert_am",
  "probeplaene[].bloecke[].notiz", // interne Notiz im Probeplan
  // Kopplung mit Antrag 3000 (D5-3): der Schlüssel öffnet das Postfach.
  "verbindungen.antrag.schluessel",
  "verbindungen.antrag.angeboten_am",
  "verbindungen.antrag.gekoppelt_am",
  "verbindungen.antrag.partner.name",
  // Projekte aus Antrag 3000 (D5-5) und die Verknüpfung am Zeitraum.
  "antrag_eingang.organisation.name",
  "antrag_eingang.ausgeblendet[]",
  "antrag_eingang.projekte[].titel",
  "antrag_eingang.projekte[].ort_text",
  "antrag_eingang.projekte[].beteiligte_text",
  "antrag_eingang.projekte[].fristen[].titel",
  "antrag_eingang.projekte[].fristen[].datum",
  "zeitraeume[].antrag.name",
  "zeitraeume[].antrag.produktionen[]",
  "zeitraeume[].antrag.gesehen_stand.titel",
  // Förderfristen (D5-6a). Mit D5-6b wandern sie nach ERWARTET_2 (Entscheidung 5B).
  "foerderfristen[].titel",
  "foerderfristen[].untertitel",
  "foerderfristen[].datum",
];

const DRUCKEN = process.env.STUFEN_DRUCKEN === "1";
const d = markieren(beispiel());
const p3 = st.stufe3Paket(d);
const p2 = st.stufe2Paket(d);
if (DRUCKEN) console.log(JSON.stringify({ stufe3: marken(p3), stufe2: marken(p2) }, null, 1));

test("Stufe 3 enthält genau die freigegebenen Felder", () => {
  assert.deepEqual(marken(p3), [...ERWARTET_3].sort());
});

test("Stufe 2 enthält genau die freigegebenen Felder", () => {
  assert.deepEqual(marken(p2), [...ERWARTET_2].sort());
});

test("Nichts aus Stufe 2 steht im Stufe-3-Paket", () => {
  const nur2 = ERWARTET_2.filter((x) => !ERWARTET_3.includes(x) && !x.startsWith("versionen[]") && !x.startsWith("termine[]"));
  assert.ok(nur2.length > 20, "Prüfliste zu kurz");
  for (const x of nur2) assert.ok(!marken(p3).includes(x), "Stufe 2 im Stufe-3-Paket: " + x);
});

test("Stufe-1-Felder stehen in keinem Paket (auch nicht in Versionen oder Serien)", () => {
  // Das Beispiel muss sie wirklich enthalten – sonst prüft der Test nichts.
  const alleMarken = marken(d);
  for (const x of STUFE_1) {
    assert.ok(alleMarken.includes(x), "Beispiel enthält nicht: " + x);
    assert.ok(!marken(p3).includes(x) && !marken(p2).includes(x), "Stufe 1 in einem Paket: " + x);
  }
});

test("Antrag-3000-Kennungen (nicht markiert, weil *_id/id) stehen in keinem Paket", () => {
  assert.ok(JSON.stringify(d).includes("PROJ-GEHEIM") && JSON.stringify(d).includes("FRIST-GEHEIM"), "Beispiel enthält die Kennungen");
  for (const p of [p3, p2]) for (const g of ["PROJ-GEHEIM", "FRIST-GEHEIM", "antrag_eingang", "gesehen_stand"]) assert.ok(!JSON.stringify(p).includes(g), g + " im Paket");
});

// Was lesbar an den Server geht (außer dem Stufe-3-Paket): die Meldungen.
const offeneLinks = beispiel().weblinks.map((l) => ({ ...l, gesperrt_am: null }));
const meldungen = {
  stufe3Paket: st.stufe3Paket(beispiel(), "2027-01-01"),
  "stufe3Paket ohne Freigabe": st.stufe3Paket({ ...beispiel(), probeplaene: beispiel().probeplaene.map((p) => ({ ...p, freigegeben_am: null })) }, "2027-01-01"),
  linkMeldung: await st.linkMeldung(offeneLinks, async () => "ab".repeat(32)),
  linkSperre: await st.linkMeldung(beispiel().weblinks, async () => "ab".repeat(32)),
  anfrageMeldung: st.anfrageMeldung(beispiel().anfragen.map((a) => ({ ...a, beendet_am: null }))),
  vorschlagMeldung: st.vorschlagMeldung({ ...beispiel(), vorschlaege: [{ id: "v1", termin_id: "entw1", person_ids: ["lea"], frist: "2027-01-05", ansprech_id: "lea" }] }, [{ id: "v1", termin_id: "entw1", person_ids: ["lea"], frist: "2027-01-05", ansprech_id: "lea" }], "2027-01-01"),
  abgeholtMeldung: st.abgeholtMeldung(beispiel().berichte_eingang),
};

test("Link-Schlüssel, Briefkasten, Eingang, Anfragen und Probepläne: NUR im verschlossenen Paket, nie lesbar", () => {
  const b = beispiel();
  const geheim = {
    "Seiten-Schlüssel": b.weblinks[0].seite_schluessel,
    "Kalender-Schlüssel": b.weblinks[0].kalender_schluessel,
    "Kennung des Briefkasten-Schlüssels": "BK-KENNUNG",
    "Briefkasten privat": "PRIVAT",
    "Briefkasten öffentlich": "OEFFENTLICH",
    "Zuschauer aus dem Eingang": "123456",
    "Text aus dem Eingang": "Licht\"",
    "Inhalt eines Blocks": "Auftritt",
    "Hinweis eines Blocks": "Schuhe",
    Szene: "Am Hafen",
    "Fingerabdruck eines verschickten Blatts": "FINGER2",
    "Planungsrechner am Vermerk": "Büro",
    "Name einer Personengruppe": "Leitung",
    Verteileradresse: "leitung@example.org",
    "Name von außerhalb": "Anna Extern",
    "Adresse von außerhalb": "anna@zeitung.example",
  };
  const verschlossen = JSON.stringify(st.stufe2Paket(b));
  assert.equal(meldungen.linkMeldung.melden.length, 1, "Prüfung braucht einen gemeldeten Link");
  assert.deepEqual(meldungen.linkSperre.sperren, ["wl-1"]);
  assert.equal(meldungen.anfrageMeldung.melden.length, 1);
  assert.equal(meldungen.vorschlagMeldung.melden.length, 1);
  assert.equal(meldungen.abgeholtMeldung.length, 1);
  for (const [was, wert] of Object.entries(geheim)) {
    assert.ok(verschlossen.includes(wert), was + " fehlt im verschlossenen Paket");
    // Einzige Ausnahme (CLAUDE.md „Probeplan“): Inhalt, Hinweis und Szenen-Name
    // eines FREIGEGEBENEN Ablaufs stehen lesbar in termine[].ablauf – sonst nirgends.
    const imAblauf = ["Inhalt eines Blocks", "Hinweis eines Blocks", "Szene"].includes(was);
    for (const [name, m] of Object.entries(meldungen)) {
      const lesbar = JSON.stringify(m, (k, v) => (imAblauf && name === "stufe3Paket" && k === "ablauf" ? undefined : v));
      assert.ok(!lesbar.includes(wert), `${was} steht lesbar in ${name}`);
    }
  }
  for (const [name, m] of Object.entries({ ...meldungen, stufe2Paket: st.stufe2Paket(b) })) assert.ok(!JSON.stringify(m).includes("Text sitzt nicht"), "interne Block-Notiz in " + name);
});

test("Zuletzt verschickt: nie Betreff, Mail-Text oder Adressen – auch nicht im verschlossenen Paket", () => {
  const b = beispiel();
  assert.ok(JSON.stringify(b.versand).includes("BETREFF-GEHEIM"), "Beispiel enthält sie");
  for (const [name, m] of Object.entries({ ...meldungen, stufe2Paket: st.stufe2Paket(b) })) for (const g of ["BETREFF-GEHEIM", "MAILTEXT-GEHEIM", "ADRESSE-GEHEIM"]) assert.ok(!JSON.stringify(m).includes(g), g + " in " + name);
  // Leute von außerhalb: im Vermerk nur Gruppe und Anzahl.
  assert.deepEqual(st.stufe2Paket(b).versand.find((x) => x.id === "vs3").externe, [{ gruppe_id: "pg1", zahl: 34 }]);
});

test("„Abgeholt“-Meldung: nur Abend, Person und Fassung – nie Inhalt", () => {
  const m = st.abgeholtMeldung([...d.berichte_eingang, { termin_id: "x", person_id: "y", fassung: "1" }, null]);
  assert.equal(m.length, 1);
  assert.deepEqual(Object.keys(m[0]), st.ABGEHOLT_MELDUNG);
  assert.ok(!JSON.stringify(m).includes("Licht"));
});

test("Unbekannte neue Felder sind automatisch Stufe 1 – in jeder Tiefe", () => {
  const voll = unbekannteFelder(beispiel());
  for (const paket of [st.stufe3Paket(voll), st.stufe2Paket(voll)]) {
    const s = JSON.stringify(paket);
    assert.ok(!s.includes("NEU-GEHEIM") && !s.includes("neu_"), "Neues Feld im Paket: " + s.slice(Math.max(0, s.indexOf("neu_") - 60), s.indexOf("neu_") + 40));
  }
});

test("Geldbeträge und Honorare, Gagen, Quittungen fehlen ganz; Regeln nur bekannte Grenzwerte", () => {
  const b = beispiel();
  const s3 = JSON.stringify(st.stufe3Paket(b));
  const s2 = JSON.stringify(st.stufe2Paket(b));
  for (const s of [s3, s2]) for (const zahl of ["987654", "876543", "765432", "654321"]) assert.ok(!s.includes(zahl), "Betrag im Paket: " + zahl);
  assert.deepEqual(Object.keys(st.stufe3Paket(b)).sort(), ["format", "name", "personen", "produktionen", "spielstaetten", "termine", "version"]);
  assert.deepEqual(Object.keys(st.stufe2Paket(b)).sort(), ["anfragen", "berichte", "berichte_eingang", "briefkaesten", "format", "gastspiele", "personen", "personengruppen", "probeplaene", "produktionen", "raumsperren", "regeln", "serien", "spielstaetten", "termin_serien", "termine", "versand", "version", "versionen", "vorschlaege", "weblinks", "zeitraeume"]);
  // Regeln (D3b): nur die bekannten Grenzwerte – ein unbekannter Schlüssel nicht.
  assert.ok(!s2.includes("max_tag_std") && !s3.includes("regeln"));
  // Zuschauerzahl des Abends: team-verschlüsselt, nicht für den Server lesbar.
  assert.ok(s2.includes("98765") && !s3.includes("98765"));
});

test("Stufe 3: nur feste Termine des gültigen Plans", () => {
  const b = beispiel();
  const ids = st.stufe3Paket(b).termine.map((t) => t.id).sort();
  assert.deepEqual(ids, ["fest1", "vor1"], "kein Entwurf, nichts Abgesagtes, kein Termin aus einer Version");
  const t = st.stufe3Paket(b).termine.find((x) => x.id === "fest1");
  assert.equal(t.notiz, undefined);
  assert.equal(t.serie, undefined);
  assert.equal(t.gastspiel_id, "gx");
  assert.equal(t.beteiligte.length, 4);
});

test("Stufe 2: Entwürfe und Abgesagtes, Versionen, nur Abendberichte", () => {
  const b = beispiel();
  const p = st.stufe2Paket(b);
  assert.deepEqual(p.termine.map((t) => t.id).sort(), ["abg1", "entw1"]);
  assert.deepEqual(p.berichte.map((x) => x.id), ["ba"], "kein Probenbericht, keine unbekannte Berichtsart");
  assert.equal(p.versionen[0].termine[0].id, "vt");
  assert.equal(p.versionen[0].termine[0].notiz, undefined);
  // Stufe-2-Einträge tragen ihre Kennung, aber keine Stufe-3-Angaben doppelt.
  assert.deepEqual(Object.keys(p.personen[0]).sort(), ["id", "kontakt", "name", "sperrtermine"]);
  assert.deepEqual(Object.keys(p.spielstaetten[0]).sort(), ["id", "vor_ort"]);
  assert.deepEqual(Object.keys(p.produktionen[0]).sort(), ["id", "szenen"]);
  // Merker dieses Computers gehen nicht mit.
  assert.ok(!("gemeldet" in p.weblinks[0]) && !("gemeldet" in p.anfragen[0]));
});

test("Paket-Version: 2 bzw. 3 (S4b, D3b-5e), sobald etwas Neues darin steht – sonst 1 (ältere Dispo versteht es)", () => {
  const leer = { ...beispiel(), raumsperren: [], weblinks: [], briefkaesten: [], anfragen: [], berichte_eingang: [], probeplaene: [], versand: [], personengruppen: [], vorschlaege: [], produktionen: [{ id: "p", titel: "x", szenen: [] }] };
  assert.equal(st.stufe2Paket(leer).version, 1);
  const voll = beispiel();
  for (const l of st.NEUE_LISTEN) assert.equal(st.stufe2Paket({ ...leer, [l]: voll[l] }).version, ["versand", "personengruppen", "vorschlaege"].includes(l) ? 3 : 2, l);
  assert.equal(st.stufe2Paket(voll).version, 3);
  assert.equal(st.stufe3Paket(leer).version < 3, true, "S4b ändert an Stufe 3 nichts");
  assert.equal(st.stufe2Paket({ ...leer, produktionen: voll.produktionen }).version, 2, "szenen");
});

test("Kaputte oder leere Daten ergeben leere Pakete statt Fehler", () => {
  for (const x of [undefined, null, {}, { personen: "x", termine: [null, 3, "a"], berichte: [null] }]) {
    const p3x = st.stufe3Paket(x);
    const p2x = st.stufe2Paket(x);
    assert.deepEqual(p3x.termine, []);
    assert.deepEqual(p3x.personen, []);
    assert.deepEqual(p2x.berichte, []);
  }
  // Ein Objekt, wo ein einfacher Wert stehen sollte, wird nicht mitgenommen.
  const b = beispiel();
  b.personen[0].rufname = { versteckt: "NEU-GEHEIM" };
  assert.ok(!JSON.stringify(st.stufe3Paket(b)).includes("NEU-GEHEIM"));
});

test("Der Server prüft gegen dieselbe Liste (dispo_stufe3_schema.json)", () => {
  // Der Server hat eine Kopie der Stufe-3-Liste. Weichen sie ab, lehnt er
  // entweder gültige Pakete ab oder lässt Felder durch, die Dispo nie sendet.
  // Neu erzeugen: siehe Kopf von server/api/src/dispo.rs.
  const server = JSON.parse(readFileSync(new URL("../../server/api/src/dispo_stufe3_schema.json", import.meta.url), "utf8"));
  assert.deepEqual(server, st.STUFE3_SCHEMA, "Server-Liste weicht von stufen.js ab");
  // Und jedes Paket hat genau die Teile, die die Liste kennt.
  // (raumsperren nur, wenn ein Raum buchbar ist – raumsperren-test.mjs).
  assert.deepEqual([...Object.keys(st.stufe3Paket(beispiel())), "raumsperren"].sort(), Object.keys(st.STUFE3_SCHEMA).sort());
});

test("Freigegebener Ablauf (PP7): nur die Felder aus CLAUDE.md – auch mit unbekannten Feldern und ohne Notiz", () => {
  const voll = unbekannteFelder(beispiel());
  const paket = st.stufe3Paket(voll, "2026-12-18", { mitAblauf: true });
  const a = paket.termine.find((t) => t.id === "fest1").ablauf;
  assert.deepEqual(Object.keys(a).sort(), ["bloecke", "ganz"]);
  assert.deepEqual(Object.keys(a.bloecke[0]).sort(), ["art", "bis", "hinweis", "id", "inhalt", "personen", "szenen", "von"]);
  assert.deepEqual(a.bloecke[0].szenen, [{ id: "sz1", name: "Am Hafen" }]);
  const s = JSON.stringify(paket);
  for (const g of ["NEU-GEHEIM", "neu_", "Text sitzt nicht", "12–18"]) assert.ok(!s.includes(g), g + " im Paket");
  assert.ok(paket.produktionen.every((p) => !("szenen" in p)), "die Szenen-Liste der Produktion bleibt Stufe 2");
  assert.ok(!JSON.stringify(st.stufe3Paket(voll, "2026-12-18", { mitAblauf: false })).includes('"ablauf"'), "Schalter aus: kein Ablauf");
});

test("Stufe 3: je fester Termin die Kennungen der Beteiligten (für den Link einer Person)", () => {
  const d = beispiel();
  const p = st.stufe3Paket(d);
  for (const t of p.termine) assert.ok(Array.isArray(t.personen), "personen fehlt bei " + t.id);
  // Besetzung, Gruppe und ausdrückliche Wahl zeigen alle auf Lea – sie steht nur einmal drin.
  assert.ok(p.termine.some((t) => JSON.stringify(t.personen) === '["lea"]'));
  // Ohne Beteiligte: leere Liste, kein Fehler.
  d.termine = [{ ...d.termine.find((t) => t.status === "fest"), beteiligte: [] }];
  assert.deepEqual(st.stufe3Paket(d).termine[0].personen, []);
  // Im Stufe-2-Paket (Entwürfe, Versionen) steht die Liste nicht. (Personengruppen
  // haben ein eigenes Feld „personen“ – die sind hier nicht gemeint.)
  const { personengruppen: _, ...p2 } = st.stufe2Paket(beispiel());
  assert.ok(!JSON.stringify(p2).includes('"personen":["'));
});

// Link-Meldung (W2): wird hier gebaut, damit der Wächter sie sieht.
const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
const lmLinks = [
  { id: "wl-1", person_id: "lea", seite_schluessel: "SEITE-GEHEIM", kalender_schluessel: "KAL-GEHEIM", angelegt_am: "2026-11-29", gueltig_bis: "2027-07-31", gesperrt_am: null, gemeldet: false, neues_feld: "NEU-GEHEIM", notiz: { x: "OBJ-GEHEIM" } },
  { id: "wl-2", person_id: "max", angelegt_am: "2026-11-01", gueltig_bis: "2027-07-31", gesperrt_am: "2026-11-29", gemeldet: false },
];
const lm = await st.linkMeldung(lmLinks, sha);

test("Link-Meldung: je Link genau die erlaubten Felder, nie ein Schlüssel", () => {
  assert.equal(lm.melden.length, 1);
  assert.deepEqual(Object.keys(lm.melden[0]).sort(), [...st.LINK_MELDUNG].sort());
  assert.deepEqual(lm.sperren, ["wl-2"]);
  const alles = JSON.stringify(lm);
  for (const geheim of ["SEITE-GEHEIM", "KAL-GEHEIM", "NEU-GEHEIM", "OBJ-GEHEIM", "angelegt_am"]) assert.ok(!alles.includes(geheim), "in der Link-Meldung: " + geheim);
  assert.match(lm.melden[0].seite_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(lm.melden[0].seite_hash, lm.melden[0].kalender_hash);
});

test("Link-Meldung: nur stufen.js baut sie (team.js nutzt linkMeldung)", () => {
  const quelle = readFileSync(new URL("../src/lib/team.js", import.meta.url), "utf8");
  assert.ok(quelle.includes("linkMeldung(offen, sha256Hex)"));
  assert.ok(!/seite_hash\s*:/.test(quelle), "team.js baut die Meldung selbst");
});

test("Übernommenes „vielleicht“ bleibt in Stufe 2 weich – und steht nie in Stufe 3", () => {
  const b = beispiel();
  const p2 = st.stufe2Paket(b).personen.find((p) => p.id === "lea");
  const s2 = p2.sperrtermine.find((s) => s.id === "s2");
  assert.equal(s2.weich, true, "sonst wäre es auf einem anderen Gerät ein hartes „kann nicht“");
  assert.equal(s2.quelle, "anfrage:an-1");
  assert.ok(!("quelle" in p2.sperrtermine.find((s) => s.id === "s")), "eigene Sperren bekommen keine Zusatzfelder");
  assert.ok(!JSON.stringify(st.stufe3Paket(b)).includes("anfrage:an-1"));
});

console.log(`  ${n} Tests bestanden.`);
