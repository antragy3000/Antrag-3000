// Schreibt zwei Dateien für den Server (Start: npm run stufe3-schema):
//  1. server/api/src/dispo_stufe3_schema.json – die Stufe-3-Positivliste aus
//     src/lib/stufen.js. Der Server prüft jedes Paket ein zweites Mal dagegen.
//  2. server/api/src/testdaten/dispo_stufe3_beispiel.json – ein echtes Paket,
//     wie Dispo es baut. Die Server-Tests prüfen, dass er es annimmt.
//
// WARUM Kopien: Der Server wird in einem eigenen Docker-Bau übersetzt und
// sieht den Dispo-Ordner dort nicht. Der Wächter-Test (tests/stufen-test.mjs)
// schlägt fehl, solange die Liste nicht zu stufen.js passt.
import { writeFileSync } from "node:fs";
import { STUFE3_SCHEMA, stufe3Paket } from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

const ziel = (pfad) => new URL("../../server/api/src/" + pfad, import.meta.url);

writeFileSync(ziel("dispo_stufe3_schema.json"), JSON.stringify(STUFE3_SCHEMA, null, 2) + "\n");

// Beispiel mit allen Bereichen (auch Stufe-1/2-Angaben – die müssen beim Bauen
// des Pakets wegfallen, sonst lehnt der Server-Test das Paket ab).
const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: ["Ensemble"], kontakt: { email: "lea@example.org", telefon: "0170" }, sperrtermine: [{ id: "s", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "Arzt" }], archiviert: false }];
d.spielstaetten = [{ id: "s1", name: "Halle Nord", adresse: "Hafenstr. 1", raeume: [{ id: "r1", name: "Saal", art: "buehne", buchbar: true, kapazitaet: 120, rollstuhl: 4, begleitung: 4, merkmale: ["hoeranlage"], archiviert: false }], barrierefrei: { merkmale: ["wc"], anfahrt: "Bus 5", kontakt: { name: "Kim", telefon: "040", email: "bf@example.org" } }, vor_ort: { name: "Haustechnik", telefon: "041", email: "", technik: "", laden: "" }, archiviert: false }];
d.raumsperren = [{ id: "rs1", raum_id: "r1", von_datum: "2027-01-18", bis_datum: "2027-01-22", ganztags: true, von: "", bis: "", grund: "Boden wird erneuert" }];
d.produktionen = [{ id: "p", titel: "Salz im Wind", dauer_min: 90, pause_min: 15, inhaltshinweise: [{ id: "i1", art: "sonstiges", text: "Nebel", zeitpunkt: "Anfang" }], ticketlink: "https://example.org/karten", besetzung: [{ id: "b1", art: "rolle", rolle: "Ina", person_id: "lea" }], gruppen: [{ id: "g1", name: "Chor", rollen: ["b1"] }], archiviert: false }];
const T = (id, status, extra = {}) => ({ id, art: "probe", titel: "Szene 4", datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status, beteiligte: [{ typ: "besetzung", produktion_id: "p" }, { typ: "person", person_id: "lea" }], hinweis: "Probenkleidung", notiz: "intern", oeffentlich: true, gastspiel_id: null, serie: null, ...extra });
d.termine = [T("a", "fest"), T("b", "entwurf"), T("v", "fest", { art: "vorstellung", abendspielleitung_id: "lea", von: "19:30", bis: "21:00", barrierefrei: { angebote: ["uebertitel"], sprachen: ["en"], uebertitel: "Englisch", tastfuehrung: "" } })];
writeFileSync(ziel("testdaten/dispo_stufe3_beispiel.json"), JSON.stringify(stufe3Paket(normalisieren(d), "2026-12-13"), null, 1) + "\n");

console.log("Neu geschrieben: server/api/src/dispo_stufe3_schema.json und testdaten/dispo_stufe3_beispiel.json");
