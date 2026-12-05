// Tests für Förderfristen aus Antrag 3000 (src/lib/fristen.js, D5-6a).
// Start: npm test. Alle Daten erfunden.
import assert from "node:assert/strict";
import * as fr from "../src/lib/fristen.js";
import * as ae from "../src/lib/antragEingang.js";
import * as vb from "../src/lib/verbindungen.js";
import * as st from "../src/lib/stufen.js";
import * as ta from "../src/lib/teamabgleich.js";
import * as T from "../src/lib/teamstand.js";
import * as sp from "../src/lib/spielplan.js";
import { wochenDispo, tagesDispo, OPTIONEN_STANDARD } from "../src/lib/ausgabe.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("fristen.js");

const JETZT = "2026-12-05T10:00:00.000Z";
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32) };
const G = "GEHEIM-FRIST";
const frist = (id, datum, art = "foerderung", titel = "Fonds Darstellende Künste") => ({ id, datum, art, titel, untertitel: "" });
const projekt = (id, fristen, extra = {}) => ({ id, name: id, titel: "", von: "2027-03-01", bis: "2027-06-30", zeitraum_text: "", ort_text: "", beteiligte_text: "", archiviert: false, fristen, ...extra });
const manifest = (projekte, uid = "u-1") => ({ format: "antrag3000-projekte", version: 1, uebergabe_id: uid, erstellt_am: JETZT, organisation: { id: "org-a3k", name: "A3K" }, projekte, dateien: [] });

function grund() {
  let d = neueOrganisation("Freie Bühne", JETZT, "0.3.0");
  d = vb.angebotSetzen(d, K, JETZT);
  d = vb.gekoppeltSetzen(d, K.kopplung_id, { id: "org-a3k", name: "A3K" }, JETZT);
  d.zeitraeume = [{ id: "s", name: "Spielzeit", art: "saison", von: "2026-09-01", bis: "2027-07-31", archiviert: false }];
  d = ae.eingangSetzen(
    d,
    K.kopplung_id,
    ae.manifestPruefen(
      manifest([
        projekt("proj-1", [frist("f|f1|of|2027-01-15", "2027-01-15"), frist("i|i1", "2027-01-12", "intern", "Probenplan an Team"), frist("n|q1", "2027-09-30", "nachweis", "Fonds")]),
        projekt("proj-2", [frist("f|f9|of|2027-01-20", "2027-01-20", "foerderung", "Nicht verknüpft")]),
      ]),
    ),
    JETZT,
  );
  return d;
}
const verknuepft = (d = grund()) => ae.uebernehmen(d, ae.eingangVon(d).projekte[0], { modus: "neu", id: "z1", name: "Hafenklang", von: "2027-03-01", bis: "2027-06-30", produktionen: [] }).daten;

test("Nur Fristen verknüpfter Projekte, sortiert, Kennung mit Zeitraum", () => {
  assert.deepEqual(fr.fristenAbleiten(grund()), [], "noch nichts verknüpft");
  const f = fr.fristenAbleiten(verknuepft());
  assert.deepEqual(f.map((x) => x.id), ["z1|i|i1", "z1|f|f1|of|2027-01-15", "z1|n|q1"]);
  assert.deepEqual(f[0], { id: "z1|i|i1", zeitraum_id: "z1", datum: "2027-01-12", art: "intern", titel: "Probenplan an Team", untertitel: "" });
  assert.ok(!f.some((x) => x.titel === "Nicht verknüpft"));
});

test("Nötig nur auf dem gekoppelten Rechner mit gelesenem Stand; Setzen ist stabil", () => {
  const d = verknuepft();
  assert.equal(fr.fristenNoetig(d), true);
  const mit = fr.fristenSetzen(d);
  assert.equal(mit.foerderfristen.length, 3);
  assert.equal(fr.fristenNoetig(mit), false);
  assert.equal(fr.fristenSetzen(mit), mit, "nichts zu tun -> dieselben Daten");
  // Nach dem Speichern (normalisieren) immer noch gleich – sonst liefe das endlos.
  assert.equal(fr.fristenNoetig(normalisieren(JSON.parse(JSON.stringify(mit)))), false);
  // Ohne Kopplung (z. B. ab D5-6b ein anderer Planungsrechner) nie anfassen.
  const fremd = { ...mit, verbindungen: undefined };
  delete fremd.verbindungen;
  delete fremd.antrag_eingang;
  assert.equal(fr.fristenNoetig(fremd), false);
  assert.equal(fr.fristenSetzen(fremd).foerderfristen.length, 3);
  // Gekoppelt, aber noch nichts gelesen: nicht leeren.
  const ohneEingang = { ...mit };
  delete ohneEingang.antrag_eingang;
  assert.equal(fr.fristenNoetig(ohneEingang), false);
});

test("Neue Nachricht, gelöste Verknüpfung, archivierter Zeitraum: Liste folgt", () => {
  let d = fr.fristenSetzen(verknuepft());
  d = ae.eingangSetzen(d, K.kopplung_id, ae.manifestPruefen(manifest([projekt("proj-1", [frist("f|f1|of|2027-02-01", "2027-02-01")])], "u-2")), JETZT);
  assert.equal(fr.fristenNoetig(d), true);
  d = fr.fristenSetzen(d);
  assert.deepEqual(d.foerderfristen.map((x) => x.datum), ["2027-02-01"]);
  const arch = fr.fristenSetzen({ ...d, zeitraeume: d.zeitraeume.map((z) => (z.id === "z1" ? { ...z, archiviert: true } : z)) });
  assert.deepEqual(arch.foerderfristen, []);
  const los = fr.fristenSetzen(ae.verknuepfungLoesen(d, "z1"));
  assert.deepEqual(los.foerderfristen, []);
});

test("Kopplung lösen leert die Liste (niemand hält sie mehr aktuell)", () => {
  const d = fr.fristenSetzen(verknuepft());
  assert.deepEqual(vb.loesen(d).foerderfristen, []);
});

test("Strg+Z nach „Kopplung lösen“ holt keine alten Fristen zurück", () => {
  const vorher = fr.fristenSetzen(verknuepft());
  const geaendert = { ...vorher, name: "Umbenannt" }; // irgendeine Änderung im Verlauf
  const geloest = vb.loesen(geaendert); // nicht im Verlauf
  // App.svelte rueckgaengig: Plan = vorher, aktuelle Kopplung/Eingang/Fristen bleiben.
  const zurueck = fr.mitAktuellenFristen(ae.mitAktuellemAntragEingang(vb.mitAktuellenVerbindungen(vorher, geloest), geloest), geloest);
  assert.equal(zurueck.name, "Freie Bühne");
  assert.deepEqual(zurueck.foerderfristen, []);
  assert.equal(fr.fristenNoetig(zurueck), false, "ohne Kopplung bleibt es leer");
  // Gekoppelt: Rückgängig eines Übernehmens -> Liste wird neu gebaut (ohne die Fristen).
  const ohneLink = grund();
  const mitLink = fr.fristenSetzen(verknuepft(ohneLink));
  const undo = fr.mitAktuellenFristen(ae.mitAktuellemAntragEingang(vb.mitAktuellenVerbindungen(ohneLink, mitLink), mitLink), mitLink);
  assert.equal(fr.fristenNoetig(undo), true);
  assert.deepEqual(fr.fristenSetzen(undo).foerderfristen, []);
});

test("Anzeige: je Tag, die nächsten ab heute, Text mit Art", () => {
  const d = fr.fristenSetzen(verknuepft());
  assert.equal(fr.fristenAm(d, "2027-01-15").length, 1);
  const jeTag = fr.fristenJeTag(d, ["2027-01-11", "2027-01-12", "2027-01-15"]);
  assert.deepEqual([...jeTag.keys()], ["2027-01-12", "2027-01-15"]);
  assert.deepEqual(fr.naechsteFristen(d, "2027-01-13", 5).map((x) => x.datum), ["2027-01-15", "2027-09-30"]);
  assert.equal(fr.naechsteFristen(d, "2027-01-01", 1).length, 1);
  assert.equal(fr.fristText(d.foerderfristen[0]), "Interne Frist: Probenplan an Team");
  assert.equal(fr.fristText({ art: "foerderung", titel: "Fonds", untertitel: "Ausgabe 2" }), "Förderfrist: Fonds (Ausgabe 2)");
  assert.equal(fr.zeitraumName(d, d.foerderfristen[0]), "Hafenklang");
});

test("Normalisieren: Kaputtes und Doppeltes fällt still weg", () => {
  const gut = { id: "z1|a", zeitraum_id: "z1", datum: "2027-01-15", art: "foerderung", titel: "X", untertitel: "" };
  const liste = fr.fristenNormalisieren([gut, { ...gut }, { ...gut, id: "b", art: "termin" }, { ...gut, id: "c", datum: "2027-02-30" }, { ...gut, id: "d", titel: 5 }, null, { ...gut, id: "e", fremd: G }]);
  assert.deepEqual(liste.map((x) => x.id), ["z1|a", "e"]);
  assert.ok(!JSON.stringify(liste).includes(G));
  assert.deepEqual(normalisieren({ ...neueOrganisation("A", JETZT, "0"), foerderfristen: "kaputt" }).foerderfristen, []);
});

// Fristen sind (bis D5-6b) Stufe 1 und nie Termine: keine Ausgabe darf sie zeigen.
function mitGeheimerFrist() {
  const d = fr.fristenSetzen(verknuepft());
  d.foerderfristen = d.foerderfristen.map((f) => ({ ...f, titel: `${G}-${f.titel}`, untertitel: G }));
  d.produktionen = [{ id: "p", titel: "Salz", besetzung: [], gruppen: [], inhaltshinweise: [], ticketlink: "", archiviert: false }];
  d.spielstaetten = [{ id: "s1", name: "Halle", adresse: "", raeume: [{ id: "r1", name: "Saal", kapazitaet: 100, merkmale: [] }], barrierefrei: {}, vor_ort: {} }];
  d.termine = [{ id: "t", art: "vorstellung", titel: "", datum: "2027-01-15", von: "19:30", bis: "21:00", produktion_id: "p", raum_id: "r1", status: "fest", beteiligte: [], hinweis: "", notiz: "", serie: null, oeffentlich: true }];
  return normalisieren(d);
}

test("Stufe 1: Fristen stehen in keinem Paket (Team-Stand, Web-Link, Kalender-Abo)", () => {
  const d = mitGeheimerFrist();
  assert.ok(JSON.stringify(d).includes(G), "Marker sind wirklich da");
  for (const p of [st.stufe3Paket(d), st.stufe2Paket(d)]) {
    const s = JSON.stringify(p);
    assert.ok(!s.includes(G) && !s.includes("foerderfristen") && !s.includes("Probenplan"), "Frist im Paket");
  }
});

test("Fristen stehen nie in der Dispo als PDF und nie im Spielplan", () => {
  const d = mitGeheimerFrist();
  for (const s of [
    JSON.stringify(wochenDispo(d, "2027-01-11", OPTIONEN_STANDARD, { stand: "x" })),
    JSON.stringify(wochenDispo(d, "2027-01-11", { entwuerfe: true, abgesagte: true }, { stand: "x" })),
    JSON.stringify(tagesDispo(d, "2027-01-15", OPTIONEN_STANDARD, { stand: "x" })),
  ]) {
    assert.ok(s.includes("19:30"), "Termin ist auf dem Blatt");
    assert.ok(!s.includes(G) && !s.includes("Probenplan"), "Frist auf dem Blatt");
  }
  const m = sp.spielplanModell(d, { von: "2027-01-01", bis: "2027-12-31", ueberschrift: "Spielplan", stand: "x" });
  for (const s of [JSON.stringify(m), JSON.stringify(sp.alsDok(m)), sp.alsHtml(m), sp.alsCsv(m)]) {
    assert.ok(!s.includes(G) && !s.includes("Probenplan"), "Frist im Spielplan");
  }
});

test("Team-Abgleich lässt die Fristen dieses Rechners stehen", () => {
  const a0 = mitGeheimerFrist();
  const a = ta.nachSenden(a0, ta.sendeStand(a0), 1);
  const s0 = st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(a0))), JSON.parse(JSON.stringify(st.stufe2Paket(a0))));
  const team = T.ausTeam(s0, JETZT, "0.3.0").daten;
  const teamNeu = st.ausPaketen(
    JSON.parse(JSON.stringify(st.stufe3Paket({ ...team, termine: team.termine.map((x) => ({ ...x, hinweis: "Vom Team" })) }))),
    JSON.parse(JSON.stringify(st.stufe2Paket({ ...team, termine: team.termine.map((x) => ({ ...x, hinweis: "Vom Team" })) }))),
  );
  const r = ta.einarbeiten(a, teamNeu, { version: 2, jetzt: JETZT });
  assert.equal(r.daten.termine[0].hinweis, "Vom Team");
  assert.deepEqual(r.daten.foerderfristen, a.foerderfristen);
});

console.log(`${n} Tests bestanden.`);
