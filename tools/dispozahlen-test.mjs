// ============================================================
// Test: Zahlen von Dispo 3000 für den Sachbericht (src/lib/dispoZahlen.js,
// Phase D5-8) – ohne die App zu starten. Rust wird durch eine Attrappe
// ersetzt. Der Sender ist ECHT: manifestBauen aus Dispo 3000
// (dispo-app/src/lib/sachberichtZahlen.js), damit beide Seiten zusammenpassen.
//
// Ausfuehren:  npm run dispozahlen   (oder: node tools/dispozahlen-test.mjs)
// Alle Daten hier sind erfunden.
// ============================================================

import { zahlenPruefen, zahlenVon, abholen, eintragen, vorschlagText, regelText, anhaengen } from "../src/lib/dispoZahlen.js";
import { manifestBauen } from "../dispo-app/src/lib/sachberichtZahlen.js";
import { ausgabeBefuellen } from "../src/lib/ausgaben.js";
import { boardAusTresor } from "../src/lib/sync.js";

let fehler = 0;
function pruefe(bedingung, beschreibung) {
  if (bedingung) console.log(`  ok   ${beschreibung}`);
  else {
    console.error(`  FEHL ${beschreibung}`);
    fehler++;
  }
}
function wirft(fn, muster) {
  try {
    fn();
    return false;
  } catch (e) {
    return muster.test(String(e?.message ?? e));
  }
}

const HEUTE = "2027-07-02";
const OPT = { heute: HEUTE, jetzt: "2027-07-02T10:00:00.000Z", uebergabeId: "u-1", organisation: { id: "org-dispo", name: "Freie Bühne" }, app: { version: "0.3.0" } };
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32) };

// ---- Dispo-Daten (so, wie Dispo sie hat) ----
const vorstellung = (id, datum, extra = {}) => ({ id, art: "vorstellung", titel: "", datum, von: "19:30", bis: "21:30", produktion_id: "p", raum_id: "k2", status: "fest", barrierefrei: { angebote: [], sprachen: [], uebertitel: "", tastfuehrung: "" }, gastspiel_id: null, ...extra });
function dispoDaten() {
  return {
    zeitraeume: [{ id: "z1", name: "Hafenklang", art: "projekt", von: "2027-03-01", bis: "2027-07-31", archiviert: false, antrag: { projekt_id: "proj-1", name: "Hafenklang", produktionen: ["p"], gesehen_stand: null } }],
    produktionen: [{ id: "p", titel: "Hafenklang" }],
    spielstaetten: [{ id: "kn", name: "Kampnagel", raeume: [{ id: "k2", name: "k2" }, { id: "k6", name: "k6" }] }, { id: "lz", name: "Lofft Leipzig", raeume: [] }],
    gastspiele: [{ id: "gx", name: "Leipzig", spielstaette_id: "lz" }],
    termine: [
      vorstellung("v1", "2027-05-04", { barrierefrei: { angebote: ["audiodeskription", "uebertitel"], sprachen: ["en"], uebertitel: "", tastfuehrung: "" } }),
      vorstellung("v2", "2027-05-05", { raum_id: "k6" }),
      vorstellung("v3", "2027-06-29", { raum_id: null, gastspiel_id: "gx" }),
      vorstellung("v4", "2027-07-10"),
      { id: "pr1", art: "probe", datum: "2027-03-02", produktion_id: "p", status: "fest" },
      { id: "pr2", art: "endprobe", datum: "2027-04-28", produktion_id: "p", status: "fest" },
    ],
    berichte: [
      { termin_id: "v1", art: "abend", zuschauer: 1143 },
      { termin_id: "v2", art: "abend", zuschauer: 98 },
    ],
  };
}
const nachricht = (d = dispoDaten(), opt = OPT) => JSON.stringify(manifestBauen(d, d.zeitraeume[0], opt));

console.log("Echte Nachricht aus Dispo prüfen");
{
  const r = zahlenPruefen(nachricht());
  pruefe(r.projekt_id === "proj-1", "Projekt-Kennung gelesen");
  const z = r.zahlen;
  pruefe(z.vorstellungen.anzahl === 4 && z.vorstellungen.gespielt === 3 && z.vorstellungen.geplant === 1, "Vorstellungen gespielt/geplant");
  pruefe(z.zuschauer.summe === 1241 && z.zuschauer.mit_zahl === 2 && z.zuschauer.ohne_zahl === 1, "Zuschauer mit Lücke");
  pruefe(z.orte.length === 2 && z.orte[0].name === "Kampnagel" && z.orte[0].raeume.join() === "k2,k6", "Orte");
  pruefe(z.barrierefreiheit.map((b) => b.text).join("|") === "Audiodeskription|Übertitel Englisch", "Barrierefreiheit");
  pruefe(z.proben.von === "2027-03-02" && z.proben.probentage === 2, "Proben");
  pruefe(!("format" in z) && !("dateien" in z) && !("app" in z) && !("projekt_id" in z), "Kopf wird nicht gespeichert");
}

console.log("Grenzfall vom echten Sender: viel, lang, leer");
{
  const d = dispoDaten();
  d.zeitraeume[0].antrag.produktionen = []; // keine angehakt -> alle
  d.zeitraeume[0].name = "Z".repeat(500);
  d.produktionen[0].titel = "P".repeat(500);
  d.spielstaetten[0].name = "S".repeat(500);
  d.berichte = [];
  d.termine = Array.from({ length: 1005 }, (_, i) => vorstellung(`viel-${i}`, "2027-04-01", { von: "" }));
  let r = null;
  try {
    r = zahlenPruefen(nachricht(d));
  } catch (e) {
    console.error("    ", e.message);
  }
  pruefe(r !== null, "1005 Vorstellungen, 500-Zeichen-Namen, ohne Proben/Zahlen/Produktion werden angenommen");
  pruefe(r?.zahlen.vorstellungen.liste.length === 1000 && r?.zahlen.vorstellungen.anzahl === 1005, "Liste gekürzt, Anzahl vollständig");
  pruefe(r?.zahlen.zuschauer.summe === null && r?.zahlen.proben.von === null && r?.zahlen.produktionen.length === 0, "null und leer erlaubt");
  pruefe(vorschlagText({ ...r.zahlen, empfangen_am: "", neu: true }).includes("1.005 Vorstellungen") && !vorschlagText({ ...r.zahlen, empfangen_am: "", neu: true }).includes("zwischen"), "keine Zeitspanne, wenn die Liste gekürzt ist");
  pruefe(regelText({ ...r.zahlen, empfangen_am: "", neu: true }).includes("alle Produktionen"), "Regel nennt „alle Produktionen“");
}

console.log("Strenge Prüfung");
{
  const gut = JSON.parse(nachricht());
  const mit = (fn) => {
    const m = structuredClone(gut);
    fn(m);
    return JSON.stringify(m);
  };
  pruefe(wirft(() => zahlenPruefen("kein json"), /fehlerhaft/), "kein JSON");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.format = "dispo3000-honorare"))), /nicht von Dispo/), "fremdes Format");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.version = 2))), /neueren Dispo-Version/), "neuere Version: eigene Meldung");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.dateien = [{ groesse: 1 }]))), /dateien/), "Dateien abgelehnt");
  pruefe(wirft(() => zahlenPruefen(mit((m) => delete m.projekt_id)), /projekt_id/), "ohne Projekt-Kennung");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.vorstellungen.anzahl = "4"))), /anzahl/), "Zahl als Text");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.vorstellungen.gespielt = 9))), /vorstellungen/), "Zähler passen nicht zusammen");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.zuschauer.ohne_zahl = 0))), /zuschauer/), "Zuschauer-Zähler passen nicht");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.zuschauer.summe = null))), /summe/), "Summe fehlt trotz Zahlen");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.stand = "2027-13-45"))), /stand/), "falsches Datum");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.vorstellungen.liste[0].beginn = "abends"))), /beginn/), "falsche Uhrzeit");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.orte[0].name = "x".repeat(301)))), /orte.name/), "zu langer Ort");
  pruefe(wirft(() => zahlenPruefen(mit((m) => (m.orte = null))), /orte/), "Liste fehlt");
  const r = zahlenPruefen(mit((m) => {
    m.honorare = [{ betrag_cent: 987654, name: "GEHEIM" }];
    m.vorstellungen.liste[0].notiz = "GEHEIM";
    m.orte[0].adresse = "GEHEIM";
  }));
  pruefe(!JSON.stringify(r).includes("GEHEIM") && !JSON.stringify(r).includes("987654"), "unbekannte Felder werden nicht übernommen");
}

console.log("Gespeicherte Zahlen lesen");
{
  const z = zahlenPruefen(nachricht()).zahlen;
  pruefe(zahlenVon({ dispoZahlen: { ...z, empfangen_am: "2027-07-02T10:00:00Z", neu: true } })?.neu === true, "gültig: mit „neu“");
  pruefe(zahlenVon({}) === null && zahlenVon(null) === null, "keine Zahlen: null");
  pruefe(zahlenVon({ dispoZahlen: { ...z, orte: "kaputt" } }) === null, "präpariert (Weitergabe-Datei): null statt Absturz");
  pruefe(zahlenVon({ dispoZahlen: { ...z, neu: "ja" } })?.neu === false, "„neu“ nur bei true");
}

console.log("Abholen (Attrappe statt Rust)");
{
  const z1 = nachricht(dispoDaten(), { ...OPT, uebergabeId: "u-1" });
  const z2 = nachricht(dispoDaten(), { ...OPT, uebergabeId: "u-2" });
  const andere = nachricht({ ...dispoDaten(), zeitraeume: [{ ...dispoDaten().zeitraeume[0], antrag: { projekt_id: "weg", name: "", produktionen: [], gesehen_stand: null } }] });
  const dateien = {
    "a-alt.a3kpost": { geaendert: 1, json: z1 },
    "a-neu.a3kpost": { geaendert: 2, json: z2 },
    "a-weg.a3kpost": { geaendert: 3, json: andere },
    "a-kaputt.a3kpost": { geaendert: 4, json: "{}" },
    "a-neuer.a3kpost": { geaendert: 5, fehler: "Diese Nachricht stammt aus einer neueren Dispo-Version. Bitte beide Programme aktualisieren." },
  };
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    if (befehl === "dispo_postfach_liste") return Object.entries(dateien).map(([name, d]) => ({ name, teil: "x", groesse: 1, geaendert: d.geaendert }));
    if (befehl === "dispo_postfach_oeffnen") {
      const d = dateien[args.name];
      if (d.fehler) throw d.fehler;
      return d.json;
    }
    throw new Error("unbekannt: " + befehl);
  };
  const daten = { projekte: [{ id: "proj-1", name: "Hafenklang", abrechnung: { sachbericht: "Alter Text" } }] };
  const r = await abholen({ daten, kopplung: K, aufruf, jetzt: "2027-07-02T11:00:00Z" });
  pruefe(aufrufe[0].befehl === "dispo_postfach_liste" && aufrufe[0].args.kopplungId === K.kopplung_id, "Liste mit kopplungId");
  pruefe(aufrufe.filter((a) => a.befehl === "dispo_postfach_oeffnen").every((a) => a.args.kopplungId === K.kopplung_id && a.args.schluessel === K.schluessel && a.args.name), "Öffnen mit kopplungId, schluessel, name");
  pruefe(r.neu.length === 1 && r.neu[0].name === "a-neu.a3kpost" && r.neu[0].eintrag.uebergabe_id === "u-2", "neueste Datei je Projekt gewinnt");
  pruefe(r.entfernen.sort().join() === "a-alt.a3kpost,a-kaputt.a3kpost,a-weg.a3kpost", "ältere, kaputte und fremde Dateien werden entfernt");
  pruefe(!r.entfernen.includes("a-neuer.a3kpost") && r.fehler.some((f) => f.includes("neueren")), "neuere Version bleibt liegen, Meldung für die Karte");
  pruefe(r.fehler.some((f) => f.includes("nicht (mehr) gibt")), "Meldung: Projekt fehlt");
  pruefe(daten.projekte[0].dispoZahlen === undefined, "abholen selbst ändert nichts");
  eintragen(daten, r.neu);
  pruefe(zahlenVon(daten.projekte[0])?.uebergabe_id === "u-2" && daten.projekte[0].dispoZahlen.neu === true && daten.projekte[0].dispoZahlen.empfangen_am === "2027-07-02T11:00:00Z", "eingetragen, als neu markiert");
  pruefe(daten.projekte[0].abrechnung.sachbericht === "Alter Text", "Sachbericht bleibt unberührt");
  // Zweiter Durchgang: Datei ließ sich nicht löschen -> nichts Neues, nichts speichern.
  delete dateien["a-alt.a3kpost"], delete dateien["a-weg.a3kpost"], delete dateien["a-kaputt.a3kpost"], delete dateien["a-neuer.a3kpost"];
  const r2 = await abholen({ daten, kopplung: K, aufruf, jetzt: "2027-07-02T12:00:00Z" });
  pruefe(r2.neu.length === 0 && r2.entfernen.join() === "a-neu.a3kpost", "schon übernommen: nur aufräumen (kein Speichern, keine Schleife)");
  const r3 = await abholen({ daten, kopplung: null, aufruf, jetzt: "" });
  pruefe(r3.neu.length === 0 && r3.entfernen.length === 0, "ohne Kopplung: nichts");
}

console.log("Vorschlagstext");
{
  const z = { ...zahlenPruefen(nachricht()).zahlen, empfangen_am: "", neu: false };
  const t = vorschlagText(z);
  pruefe(t.includes("fanden zwischen dem 04.05.2027 und dem 29.06.2027 3 Vorstellungen statt"), "gespielte Vorstellungen mit Zeitspanne");
  pruefe(!t.includes("Insgesamt") && t.includes("Für 2 dieser Vorstellungen sind 1.241 Zuschauer*innen erfasst; für 1 liegt noch keine Zahl vor."), "Lücke: nie „insgesamt“");
  pruefe(t.includes("1 weitere Vorstellung ist geplant (Stand 02.07.2027)."), "geplant getrennt, mit Stand");
  pruefe(t.includes("Spielorte: Kampnagel (k2, k6) und Lofft Leipzig."), "Orte");
  pruefe(t.includes("Barrierefreie Angebote: Audiodeskription (1 Vorstellung), Übertitel Englisch (1 Vorstellung)."), "Barrierefreiheit");
  pruefe(t.includes("Probenzeitraum: 02.03.2027 bis 28.04.2027 (2 Probentage)."), "Proben");
  const voll = { ...z, zuschauer: { summe: 1241, mit_zahl: 3, ohne_zahl: 0 } };
  pruefe(vorschlagText(voll).includes("Insgesamt kamen 1.241 Zuschauer*innen."), "alle Zahlen da: „insgesamt“");
  const keine = { ...z, zuschauer: { summe: null, mit_zahl: 0, ohne_zahl: 3 } };
  pruefe(vorschlagText(keine).includes("Zuschauerzahlen liegen noch nicht vor."), "keine Zahlen");
  const nurGeplant = { ...z, vorstellungen: { ...z.vorstellungen, gespielt: 0, geplant: 4 }, zuschauer: { summe: null, mit_zahl: 0, ohne_zahl: 0 } };
  pruefe(vorschlagText(nurGeplant).startsWith("Geplant sind 4 Vorstellungen (Stand 02.07.2027)."), "nur geplant");
  const leer = { ...z, vorstellungen: { anzahl: 0, gespielt: 0, geplant: 0, liste: [] }, zuschauer: { summe: null, mit_zahl: 0, ohne_zahl: 0 }, orte: [], barrierefreiheit: [], proben: { von: null, bis: null, probentage: 0 } };
  pruefe(vorschlagText(leer) === "Laut Disposition fanden im Zeitraum keine Vorstellungen statt.", "nichts gezählt");
  pruefe(regelText(z) === "Gezählt in Dispo: Produktion „Hafenklang“ im Zeitraum „Hafenklang“ (01.03.2027 bis 31.07.2027), Stand 02.07.2027.", "Regel-Zeile");
  pruefe(vorschlagText(null) === "" && regelText(null) === "", "ohne Zahlen: leer");
}

console.log("Anhängen statt ersetzen");
pruefe(anhaengen("", "Neu.") === "Neu.", "leerer Text: nur Vorschlag");
pruefe(anhaengen("Alt.\n\n  ", "Neu.") === "Alt.\n\nNeu.", "alter Text bleibt, Vorschlag unten");

console.log("Wohin die Zahlen NICHT gehen");
{
  const z = { ...zahlenPruefen(nachricht()).zahlen, empfangen_am: "", neu: true };
  const quelle = { id: "alt", name: "Hafenklang 2027", formular: {}, kfp: { kosten: [], finanzierung: [] }, bausteine: [], merkliste: [], antraege: {}, dispoZahlen: z };
  const neu = ausgabeBefuellen({ id: "neu", name: "Hafenklang 2028", formular: {}, kfp: { kosten: [], finanzierung: [] }, merkliste: [], antraege: {}, abrechnung: { sachbericht: "", belege: [], quellen: [] } }, quelle, { texte: true, kostenplan: true, merkliste: true }, () => []);
  pruefe(neu.dispoZahlen === undefined, "neue Ausgabe übernimmt die Zahlen nicht");
  const board = JSON.stringify(boardAusTresor({ stammdaten: {}, projekte: [{ ...quelle, abrechnung: { sachbericht: "", belege: [], quellen: [] } }] }, {}));
  pruefe(!board.includes("Kampnagel") && !board.includes("1241"), "nicht im Team-Board");
}

if (fehler) {
  console.error(`\n${fehler} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log("\nAlle Prüfungen bestanden.");
