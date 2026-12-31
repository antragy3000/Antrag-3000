// ============================================================
// Prüft src/lib/eigeneFoerderung.js: selbst eingetragene Förderungen
// anlegen, ins Formular laden und bearbeiten – ohne die App zu starten.
// Aufruf: npm run eigenefoerderung
// ============================================================

import { neueEigeneFoerderung, eingabeAus, eigeneFoerderungAendern, fristSelbstGeaendert } from "../src/lib/eigeneFoerderung.js";
import { offizielleFristenAus } from "../src/lib/begriffe.js";

let fehler = 0;
function pruefe(ok, was) {
  if (ok) console.log("  ok   " + was);
  else { console.error("  FEHL " + was); fehler++; }
}

const eingabe = {
  name: "  Stadtteilfonds Plagwitz ",
  foerdergeber: "Bürgerverein",
  land: "DE",
  webseite: "https://example.org",
  foerderhoehe: "",
  beschreibung: "Kleine Projekte im Viertel",
  maxAnteil: "50",
  anteilAusnahme: false,
  zeitpunkt: "fristen",
  frist: "2027-03-01",
  einreichOnline: false,
  einreichUrl: "https://soll-weg.example",
  fristHinweis: "",
  dokumente: ["Projektbeschreibung", "  ", "Kostenplan "],
};

console.log("Anlegen");
const f = neueEigeneFoerderung(eingabe, "eigen-1");
pruefe(f.id === "eigen-1" && f.eigen === true, "id und eigen-Marke");
pruefe(f.name === "Stadtteilfonds Plagwitz", "Name ohne Leerzeichen am Rand");
pruefe(f.foerderhoehe_text === "—", "leere Förderhöhe wird zu —");
pruefe(f.max_anteil_prozent === 50, "Höchstanteil als Zahl");
pruefe(f.einreich_url === "", "Online-Adresse nur bei Online-Einreichung");
pruefe(f.fristen.length === 1 && f.fristen[0] === "2027-03-01", "Frist übernommen");
pruefe(f.checkliste_vorschlag.join("|") === "Projektbeschreibung|Kostenplan", "Dokumente ohne leere Einträge");
pruefe(f.weiche_kriterien.zeitpunkt === "fristen", "Zeitpunkt");
pruefe(neueEigeneFoerderung({ ...eingabe, zeitpunkt: "laufend" }, "x").fristen.length === 0, "laufend: keine Frist");

console.log("Ins Formular laden (Hin und zurück)");
const e = eingabeAus(f);
pruefe(e.foerderhoehe === "" && e.maxAnteil === "50" && e.frist === "2027-03-01", "Startwerte");
const nochmal = neueEigeneFoerderung({ ...e, dokumente: f.checkliste_vorschlag }, "eigen-1");
pruefe(JSON.stringify(nochmal) === JSON.stringify(f), "Laden + Speichern ändert nichts");
pruefe(eingabeAus({ fristen: [{ datum: "2027-05-01", hinweis: "x" }] }).frist === "2027-05-01", "Frist in Objekt-Form");

console.log("Bearbeiten");
function projektMit(antragFristen) {
  const ff = neueEigeneFoerderung(eingabe, "eigen-1");
  const antrag = {
    status: "in_bearbeitung",
    offizielleFristen: antragFristen ?? offizielleFristenAus(ff),
    eigeneFristen: [{ datum: "2027-02-01", titel: "Probe" }],
    kontakt: { ansprechpartner: "Frau A", email: "", telefon: "", notiz: "" },
    checkliste: [{ text: "Projektbeschreibung", status: "abgeschlossen", statusFrei: "", datei: "a.pdf" }],
  };
  const abrechnung = { quellen: [
    { id: "q1", typ: "foerderung", foerderId: "eigen-1", name: "Stadtteilfonds Plagwitz" },
    { id: "q2", typ: "foerderung", foerderId: "eigen-1", name: "Fonds (Rate 2)" },
    { id: "q3", typ: "eigenmittel", foerderId: "", name: "Stadtteilfonds Plagwitz" },
  ] };
  return { eigeneFoerderungen: [ff], merkliste: ["eigen-1"], antraege: { "eigen-1": antrag }, abrechnung };
}

let p = projektMit();
let r = eigeneFoerderungAendern(p, "eigen-1", { ...eingabeAus(p.eigeneFoerderungen[0]), name: "Plagwitz-Fonds", frist: "2027-04-15", foerderhoehe: "bis 2.000 €" });
let g = p.eigeneFoerderungen[0];
pruefe(r.ok === true, "gelingt");
pruefe(g.id === "eigen-1" && g.name === "Plagwitz-Fonds" && g.foerderhoehe_text === "bis 2.000 €", "Angaben geändert, gleiche id");
pruefe(g.checkliste_vorschlag.length === 2 && g.harte_kriterien.traegerschaft.length === 3, "Vorschlag und Kriterien bleiben");
pruefe(p.antraege["eigen-1"].offizielleFristen[0] === "2027-04-15", "Einreichfrist des Antrags folgt");
pruefe(p.antraege["eigen-1"].checkliste[0].datei === "a.pdf" && p.antraege["eigen-1"].kontakt.ansprechpartner === "Frau A"
  && p.antraege["eigen-1"].eigeneFristen.length === 1, "Unterlagen, Kontakt, eigene Fristen bleiben");
pruefe(p.merkliste.length === 1, "bleibt gemerkt");
const q = p.abrechnung.quellen;
pruefe(q[0].name === "Plagwitz-Fonds", "Geldquelle mit altem Namen zieht mit");
pruefe(q[1].name === "Fonds (Rate 2)" && q[2].name === "Stadtteilfonds Plagwitz", "selbst benannte / fremde Geldquellen bleiben");

p = projektMit(["2027-03-20"]); // auf der Antrags-Seite selbst korrigiert
pruefe(fristSelbstGeaendert(p.eigeneFoerderungen[0], p.antraege["eigen-1"]), "selbst geänderte Frist erkannt");
eigeneFoerderungAendern(p, "eigen-1", { ...eingabeAus(p.eigeneFoerderungen[0]), frist: "2027-04-15" });
pruefe(p.antraege["eigen-1"].offizielleFristen[0] === "2027-03-20", "selbst geänderte Frist bleibt");
pruefe(p.eigeneFoerderungen[0].fristen[0] === "2027-04-15", "… die Förderung selbst ist geändert");

p = projektMit();
eigeneFoerderungAendern(p, "eigen-1", { ...eingabeAus(p.eigeneFoerderungen[0]), zeitpunkt: "laufend" });
pruefe(p.eigeneFoerderungen[0].fristen.length === 0 && p.eigeneFoerderungen[0].weiche_kriterien.zeitpunkt === "laufend"
  && p.antraege["eigen-1"].offizielleFristen.length === 0, "auf laufend umgestellt: Frist weg");

p = projektMit();
r = eigeneFoerderungAendern(p, "eigen-1", { ...eingabeAus(p.eigeneFoerderungen[0]), name: "   " });
pruefe(r.ok === false && p.eigeneFoerderungen[0].name === "Stadtteilfonds Plagwitz", "leerer Name abgelehnt, nichts geändert");
r = eigeneFoerderungAendern(p, "gibts-nicht", eingabeAus(p.eigeneFoerderungen[0]));
pruefe(r.ok === false, "unbekannte id abgelehnt");

p = projektMit();
delete p.antraege["eigen-1"];
r = eigeneFoerderungAendern(p, "eigen-1", { ...eingabeAus(p.eigeneFoerderungen[0]), name: "Ohne Antrag" });
pruefe(r.ok === true && p.antraege["eigen-1"] === undefined, "ohne Antrag: kein Antrag erfunden");

console.log(fehler ? `\n${fehler} Fehler` : "\nAlles in Ordnung.");
process.exit(fehler ? 1 : 0);
