// Schreibt drei Dateien für den Server (Start: npm run stufe3-schema):
//  1. server/api/src/dispo_stufe3_schema.json – die Stufe-3-Positivliste aus
//     src/lib/stufen.js. Der Server prüft jedes Paket ein zweites Mal dagegen.
//  2. server/api/src/testdaten/dispo_stufe3_beispiel.json – ein echtes Paket,
//     wie Dispo es baut. Die Server-Tests prüfen, dass er es annimmt.
//
//  3. server/api/src/testdaten/dispo_ablauf_erwartet.json – wann laut DISPO wer
//     bei den Proben aus dem Beispiel da ist. Der Server rechnet die
//     Anwesenheitszeit selbst; sein Test vergleicht beides.
//
// WARUM Kopien: Der Server wird in einem eigenen Docker-Bau übersetzt und
// sieht den Dispo-Ordner dort nicht. Der Wächter-Test (tests/stufen-test.mjs)
// schlägt fehl, solange die Liste nicht zu stufen.js passt,
// tests/probeplan-test.mjs, solange eine der drei Dateien veraltet ist.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { STUFE3_SCHEMA, stufe3Paket } from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import * as pp from "../src/lib/probeplan.js";

export const ziel = (pfad) => new URL("../../server/api/src/" + pfad, import.meta.url);
/** Pfad (ab server/api/src) -> Inhalt */
export const DATEIEN = {};

DATEIEN["dispo_stufe3_schema.json"] = JSON.stringify(STUFE3_SCHEMA, null, 2) + "\n";

// Beispiel mit allen Bereichen (auch Stufe-1/2-Angaben – die müssen beim Bauen
// des Pakets wegfallen, sonst lehnt der Server-Test das Paket ab).
const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: ["Ensemble"], kontakt: { email: "lea@example.org", telefon: "0170" }, sperrtermine: [{ id: "s", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "Arzt" }], archiviert: false },
  ...[["max", "Max"], ["kim", "Kim"], ["ole", "Ole"]].map(([id, rufname]) => ({ id, rufname, name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false }))];
d.spielstaetten = [{ id: "s1", name: "Halle Nord", adresse: "Hafenstr. 1", raeume: [{ id: "r1", name: "Saal", art: "buehne", buchbar: true, kapazitaet: 120, rollstuhl: 4, begleitung: 4, merkmale: ["hoeranlage"], archiviert: false }], barrierefrei: { merkmale: ["wc"], anfahrt: "Bus 5", kontakt: { name: "Kim", telefon: "040", email: "bf@example.org" } }, vor_ort: { name: "Haustechnik", telefon: "041", email: "", technik: "", laden: "" }, archiviert: false }];
d.raumsperren = [{ id: "rs1", raum_id: "r1", von_datum: "2027-01-18", bis_datum: "2027-01-22", ganztags: true, von: "", bis: "", grund: "Boden wird erneuert" }];
d.produktionen = [{ id: "p", titel: "Salz im Wind", dauer_min: 90, pause_min: 15, inhaltshinweise: [{ id: "i1", art: "sonstiges", text: "Nebel", zeitpunkt: "Anfang" }], ticketlink: "https://example.org/karten", besetzung: [{ id: "b1", art: "rolle", rolle: "Ina", person_id: "lea" }], gruppen: [{ id: "g1", name: "Chor", rollen: ["b1"] }], szenen: [{ id: "sz1", name: "Am Hafen", seiten: "12–18", dauer_min: 12, rollen: ["b1"] }], archiviert: false }];
const T = (id, status, extra = {}) => ({ id, art: "probe", titel: "Szene 4", datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status, beteiligte: [{ typ: "besetzung", produktion_id: "p" }, { typ: "person", person_id: "lea" }], hinweis: "Probenkleidung", notiz: "intern", oeffentlich: true, gastspiel_id: null, serie: null, ...extra });
d.termine = [T("a", "fest"), T("b", "entwurf"), T("v", "fest", { art: "vorstellung", abendspielleitung_id: "lea", von: "19:30", bis: "21:00", barrierefrei: { angebote: ["uebertitel"], sprachen: ["en"], uebertitel: "Englisch", tastfuehrung: "" } })];
// Zwei Proben mit freigegebenem Ablauf (PP8): „a“ am Tag – Lea erst ab 12:45,
// Kim ist die ganze Probe da, Ole steht in keinem Block. „n“ geht über
// Mitternacht – Lea kommt erst nach 0 Uhr, Kim ist die ganze Probe da UND in
// einem Block.
const wer = (...ids) => ids.map((person_id) => ({ typ: "person", person_id }));
const B = (id, von, bis, extra = {}) => ({ id, art: "block", von, bis, szenen: [], inhalt: "", beteiligte: [], hinweis: "", notiz: "intern", ...extra });
d.termine[0].beteiligte = wer("lea", "max", "kim", "ole");
d.termine.push(T("n", "fest", { art: "endprobe", datum: "2027-01-15", von: "22:00", bis: "02:00", beteiligte: wer("lea", "max", "kim") }));
d.probeplaene = [
  { id: "pa", termin_id: "a", probe_von: "10:00", ganz: wer("kim"), freigegeben_am: "2026-12-18T10:00:00.000Z", geaendert_am: "2026-12-18T10:00:00.000Z", bloecke: [
    B("k1", "10:00", "11:30", { inhalt: "Kampf üben", beteiligte: wer("max"), hinweis: "mit Schuhen" }),
    B("k2", "11:30", "11:45", { art: "pause" }),
    B("k3", "11:45", "13:00", { beteiligte: wer("max") , inhalt: "Text"}),
    B("k4", "12:45", "13:15", { szenen: ["sz1"], hinweis: "Kostüm" }),
    B("k5", "13:15", "13:30", { art: "pause" }),
    B("k6", "13:30", "14:00", { inhalt: "Lied", beteiligte: wer("lea", "max") })] },
  { id: "pn", termin_id: "n", probe_von: "22:00", ganz: wer("kim"), freigegeben_am: "2026-12-18T10:00:00.000Z", geaendert_am: "2026-12-18T10:00:00.000Z", bloecke: [
    B("n1", "22:00", "00:30", { inhalt: "Licht", beteiligte: wer("max") }),
    B("n2", "00:30", "02:00", { szenen: ["sz1"], beteiligte: wer("kim") })] },
];
const org = normalisieren(d);
const paket = stufe3Paket(org, "2026-12-13", { mitAblauf: true });
DATEIEN["testdaten/dispo_stufe3_beispiel.json"] = JSON.stringify(paket, null, 1) + "\n";

// Was Dispo selbst ausrechnet: je Probe und Person die Anwesenheitszeit und
// ihre Blöcke (ohne Pausen). Wer in keinem Block steht, ist die ganze Probe da.
const erwartet = {};
for (const termin of org.termine.filter((t) => paket.termine.some((x) => x.id === t.id && x.ablauf))) {
  const plan = pp.probeplanFinden(org, termin.id);
  const a = pp.abruf(org, termin, plan);
  const zeiten = (ids) => ids.map((id) => pp.blockZeit(plan.bloecke.find((b) => b.id === id)));
  erwartet[termin.id] = Object.fromEntries([
    ...a.personen.map((x) => [x.person.id, { von: x.von, bis: x.bis, ganz: x.ganz, bloecke: zeiten(x.bloecke) }]),
    ...a.ohne.map((p) => [p.id, { von: termin.von, bis: termin.bis, ganz: true, bloecke: [] }]),
  ]);
}
DATEIEN["testdaten/dispo_ablauf_erwartet.json"] = JSON.stringify(erwartet, null, 1) + "\n";

// Nur beim direkten Start schreiben – der Test liest bloß DATEIEN.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  for (const [pfad, inhalt] of Object.entries(DATEIEN)) writeFileSync(ziel(pfad), inhalt);
  console.log("Neu geschrieben in server/api/src: " + Object.keys(DATEIEN).join(", "));
}
