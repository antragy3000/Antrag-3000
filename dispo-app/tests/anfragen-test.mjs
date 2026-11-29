// Tests für „Verfügbarkeit anfragen“ (src/lib/anfragen.js, W4a). Start: npm test
import assert from "node:assert/strict";
import * as anf from "../src/lib/anfragen.js";
import * as wl from "../src/lib/weblinks.js";
import * as tm from "../src/lib/team.js";
import { anfrageMeldung, ANFRAGE_MELDUNG } from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { readFileSync, readdirSync } from "node:fs";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("anfragen.js");

const HEUTE = "2026-11-29";
const AUSWEIS = "-----BEGIN PRIVATE KEY-----\nGEHEIM\n-----END PRIVATE KEY-----\n-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";
const person = (id, rufname, extra = {}) => ({ id, rufname, name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false, ...extra });
function beispiel(team = true) {
  const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
  d.personen = [
    person("lea", "Lea", { sperrtermine: [{ id: "s1", von_datum: "2027-01-05", bis_datum: "2027-01-05", ganztags: true, von: "", bis: "", grund: "Arzt-GEHEIM" }] }),
    person("max", "Max"),
    person("alt", "Alt", { archiviert: true }),
    person("mia", "Mia"),
  ];
  if (team) d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: HEUTE, plan_id: "plan-abc", version: 3, geteilt_am: HEUTE };
  return normalisieren(d);
}
const januar = (extra = {}) => ({ von_datum: "2027-01-01", bis_datum: "2027-01-31", frist: "2026-12-15", halbtage: false, person_ids: ["lea", "max"], ansprech_id: "mia", ...extra });

await test("Neue Organisation hat eine leere Liste; alte Daten bekommen sie", () => {
  assert.deepEqual(neueOrganisation("X", "2026-11-29T10:00:00.000Z", "0.2.0").anfragen, []);
  const alt = neueOrganisation("X", "2026-11-29T10:00:00.000Z", "0.2.0");
  delete alt.anfragen;
  assert.deepEqual(normalisieren(alt).anfragen, []);
});

await test("Prüfen: Zeitraum, Frist, Personen, Ansprechperson", () => {
  const d = beispiel();
  const ok = anf.anfragePruefen(d, januar(), HEUTE);
  assert.deepEqual(ok.fehler, {});
  assert.deepEqual(ok.wert.person_ids, ["lea", "max"]);
  const f = (x) => Object.keys(anf.anfragePruefen(d, januar(x), HEUTE).fehler);
  assert.deepEqual(f({ bis_datum: "2026-12-31" }), ["bis_datum"], "Ende vor Anfang");
  assert.deepEqual(f({ bis_datum: "2027-04-03" }), ["bis_datum"], "mehr als 92 Tage");
  assert.deepEqual(f({ bis_datum: "2027-04-02" }), [], "genau 92 Tage");
  assert.deepEqual(f({ von_datum: "2026-11-01", bis_datum: "2026-11-28", frist: "2026-11-20" }), ["bis_datum", "frist"], "Zeitraum vorbei");
  assert.deepEqual(f({ frist: "2027-02-01" }), ["frist"], "Frist nach dem Zeitraum");
  assert.deepEqual(f({ frist: "2026-11-28" }), ["frist"], "Frist vorbei");
  assert.deepEqual(f({ person_ids: [] }), ["person_ids"]);
  assert.deepEqual(f({ person_ids: ["alt", "gibtsnicht"] }), ["person_ids"], "archiviert/unbekannt zählt nicht");
  assert.equal(anf.anfragePruefen(d, januar({ ansprech_id: "alt" }), HEUTE).wert.ansprech_id, "", "archivierte Ansprechperson fällt weg");
  // Beim Ändern darf eine schon vergangene Frist stehen bleiben.
  const alt = { ...januar(), frist: "2026-11-20" };
  assert.deepEqual(Object.keys(anf.anfragePruefen(d, alt, HEUTE, alt).fehler), []);
});

await test("Anlegen, ändern, beenden, entfernen – mit gemeldet-Stand", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  const a = d.anfragen[0];
  assert.equal(a.gemeldet, false);
  assert.equal(a.angelegt_am, HEUTE);
  assert.equal(anf.zustand(a, HEUTE), "offen");
  assert.equal(anf.zustandText(a, HEUTE), "Bitte bis 15.12.2026 eintragen");
  assert.equal(anf.zustand(a, "2026-12-20"), "frist_vorbei");
  assert.equal(anf.zustand(a, "2027-02-01"), "vorbei");
  assert.equal(anf.zeitraumText(a), "01.01.2027 – 31.01.2027");
  assert.throws(() => anf.anfrageAnlegen(d, januar({ person_ids: [] }), HEUTE), /mindestens eine Person/);
  d = { ...d, anfragen: d.anfragen.map((x) => ({ ...x, gemeldet: true })) };
  d = anf.anfrageAendern(d, "an-1", januar({ halbtage: true }), HEUTE);
  assert.equal(d.anfragen[0].halbtage, true);
  assert.equal(d.anfragen[0].gemeldet, false, "Änderung muss neu gemeldet werden");
  assert.throws(() => anf.anfrageEntfernen(d, "an-1", true), /Nur beendete/);
  d = anf.anfrageBeenden(d, "an-1", HEUTE);
  assert.equal(anf.offeneAnfragen(d).length, 0);
  assert.equal(anf.zustand(d.anfragen[0], HEUTE), "beendet");
  assert.throws(() => anf.anfrageAendern(d, "an-1", januar(), HEUTE));
  assert.throws(() => anf.anfrageBeenden(d, "an-1", HEUTE));
  // Verbunden, aber beim Server noch nicht gelöscht: bleibt.
  assert.throws(() => anf.anfrageEntfernen(d, "an-1", true), /noch nicht beim Server/);
  assert.equal(anf.anfrageEntfernen(d, "an-1", false).anfragen.length, 0, "ohne Team: geht");
});

await test("Höchstens 50 offene Anfragen", () => {
  let d = beispiel();
  for (let i = 0; i < anf.ANFRAGEN_MAX; i++) d = anf.anfrageAnlegen(d, januar(), HEUTE, `an-${i}`);
  assert.throws(() => anf.anfrageAnlegen(d, januar(), HEUTE, "zu-viel"), /Höchstens 50/);
  d = anf.anfrageBeenden(d, "an-0", HEUTE);
  assert.doesNotThrow(() => anf.anfrageAnlegen(d, januar(), HEUTE, "wieder-platz"));
});

await test("Wer ist gefragt – und wer hat keinen gültigen Link?", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = wl.linkAnlegen(d, "lea", HEUTE, "2027-07-31");
  const g = anf.gefragte(d, d.anfragen[0], HEUTE);
  assert.deepEqual(g.mitLink.map((p) => p.id), ["lea"]);
  assert.deepEqual(g.ohneLink.map((p) => p.id), ["max"]);
  assert.equal(anf.namen(g.ohneLink), "Max");
});

await test("Wächter: die Anfrage-Meldung hat genau die erlaubten Felder – keine Sperrtermine, keine Gründe", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.anfrageBeenden(anf.anfrageAnlegen(d, januar(), HEUTE, "an-2"), "an-2", HEUTE);
  // Eine kaputte Oberfläche hätte Zusatzfelder angehängt:
  d.anfragen[0] = { ...d.anfragen[0], notiz: "NOTIZ-GEHEIM", grund: "GRUND-GEHEIM", sperrtermine: d.personen[0].sperrtermine, frist: { x: "OBJ-GEHEIM" } };
  const m = anfrageMeldung(anf.ungemeldet(d));
  assert.equal(m.melden.length, 1);
  assert.deepEqual(Object.keys(m.melden[0]).sort(), [...ANFRAGE_MELDUNG].sort());
  assert.deepEqual(m.entfernen, ["an-2"]);
  assert.equal(m.melden[0].frist, null, "Objekt statt Wert -> leer");
  const alles = JSON.stringify(m);
  for (const geheim of ["GEHEIM", "Arzt", "sperrtermine", "angelegt_am", "gemeldet", "Lea", "Max"]) assert.ok(!alles.includes(geheim), "in der Meldung: " + geheim);
  assert.deepEqual(m.melden[0].personen, ["lea", "max"]);
  assert.equal(m.melden[0].ansprech_id, "mia");
});

await test("Melden über team.js: vor dem Beenden erst abholen, dann ein Aufruf", async () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.anfrageBeenden(anf.anfrageAnlegen(d, januar(), HEUTE, "an-2"), "an-2", HEUTE);
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    if (befehl === "meldungen_holen") return JSON.stringify({ anfragen: ["an-2"], meldungen: [{ anfrage_id: "an-2", person_id: "lea", antworten: [{ tag: "2027-01-07", teil: "", wert: "kann_nicht" }], geaendert_am: "2026-11-29 12:00:00" }] });
    const melden = JSON.parse(args.meldenJson);
    return JSON.stringify({ ergebnisse: [...args.entfernen.map((id) => ({ anfrage_id: id, ergebnis: "ok" })), ...melden.map((x) => ({ anfrage_id: x.anfrage_id, ergebnis: "ok" }))] });
  };
  const speichern = async (fn) => (d = fn(d));
  await tm.anfragenAbgleichen(d, aufruf, speichern, "2026-11-29T12:30:00.000Z");
  assert.deepEqual(aufrufe.map((a) => a.befehl), ["meldungen_holen", "anfragen_abgleichen"]);
  assert.equal(aufrufe[0].args.planId, "plan-abc");
  assert.equal(aufrufe[1].args.planId, "plan-abc");
  assert.deepEqual(aufrufe[1].args.entfernen, ["an-2"]);
  assert.ok(!JSON.stringify(aufrufe[1].args.meldenJson).includes("Arzt"));
  assert.equal(anf.ungemeldet(d).length, 0);
  assert.deepEqual(anf.antwortenVon(d.anfragen[1], "lea").map((x) => x.wert), ["kann_nicht"], "die letzte Antwort ist vor dem Löschen hier angekommen");
  // Nichts offen: kein Aufruf.
  await tm.anfragenAbgleichen(d, aufruf, speichern);
  assert.equal(aufrufe.length, 2);
  // Ohne Team: nichts.
  assert.equal(await tm.anfragenMelden(anf.anfrageAnlegen(beispiel(false), januar(), HEUTE), aufruf), null);
  assert.equal(await tm.meldungenHolen(beispiel(false), aufruf), null);
  // Verbunden, aber Plan nicht geteilt (z. B. nach „Plan zurückziehen“): nichts geht raus, nichts wird geholt.
  const zurueck = anf.anfrageAnlegen(beispiel(), januar(), HEUTE);
  zurueck.team = { ...zurueck.team, version: null, geteilt_am: null };
  assert.equal(await tm.anfragenMelden(zurueck, aufruf), null);
  assert.equal(await tm.meldungenHolen(zurueck, aufruf), null);
  assert.equal(aufrufe.length, 2);
  // Die Seite zeigt das und meldet dann nicht.
  const seite = readFileSync(new URL("../src/lib/SeiteEingang.svelte", import.meta.url), "utf8");
  assert.ok(seite.includes("Der Plan ist gerade nicht geteilt"));
  assert.ok(seite.includes("!stand.team?.geteilt_am"));
});

await test("Abholen klappt nicht: das Beenden wartet, Änderungen gehen trotzdem raus", async () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.anfrageBeenden(anf.anfrageAnlegen(d, januar(), HEUTE, "an-2"), "an-2", HEUTE);
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    if (befehl === "meldungen_holen") throw new Error("Server nicht erreichbar");
    return JSON.stringify({ ergebnisse: JSON.parse(args.meldenJson).map((x) => ({ anfrage_id: x.anfrage_id, ergebnis: "ok" })) });
  };
  const speichern = async (fn) => (d = fn(d));
  await tm.anfragenAbgleichen(d, aufruf, speichern);
  assert.deepEqual(aufrufe[1].args.entfernen, [], "kein Löschen ohne vorheriges Abholen");
  assert.deepEqual(anf.ungemeldet(d).map((a) => a.id), ["an-2"]);
});

await test("Abgeholte Antworten: neu gebaut, geprüft, nur für gefragte Personen", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar({ halbtage: true }), HEUTE, "an-1");
  d = anf.anfrageAnlegen(d, januar(), HEUTE, "an-2");
  d.anfragen = d.anfragen.map((a) => ({ ...a, gemeldet: true }));
  const roh = {
    anfragen: ["an-1", "fremd"],
    meldungen: [
      {
        anfrage_id: "an-1",
        person_id: "lea",
        geaendert_am: "2026-11-29 12:00:00" + "x".repeat(100),
        antworten: [
          { tag: "2027-01-05", teil: "v", wert: "kann_nicht", notiz: "FREITEXT-GEHEIM" },
          { tag: "2027-01-05", teil: "v", wert: "kann" }, // doppelt: erste gilt
          { tag: "2027-01-05", teil: "", wert: "kann" }, // ganzer Tag bei Halbtagen: passt nicht
          { tag: "2027-02-01", teil: "a", wert: "kann" }, // außerhalb
          { tag: "2027-01-06", teil: "a", wert: "egal" }, // unbekannter Wert
          { tag: "2027-01-06", teil: "a", wert: "vielleicht" },
          "kaputt",
        ],
      },
      { anfrage_id: "an-1", person_id: "mia", antworten: [{ tag: "2027-01-05", teil: "v", wert: "kann" }] }, // nicht gefragt
      { anfrage_id: "fremd", person_id: "lea", antworten: [{ tag: "2027-01-05", teil: "", wert: "kann" }] }, // anderes Gerät
    ],
  };
  d = anf.meldungenAnwenden(d, roh, "2026-11-29T12:30:00.000Z", HEUTE);
  const a = d.anfragen[0];
  assert.deepEqual(Object.keys(a.meldungen), ["lea"]);
  assert.deepEqual(a.meldungen.lea.antworten, [
    { tag: "2027-01-05", teil: "v", wert: "kann_nicht" },
    { tag: "2027-01-06", teil: "a", wert: "vielleicht" },
  ]);
  assert.equal(a.meldungen.lea.geaendert_am.length, 30);
  assert.ok(!JSON.stringify(d).includes("FREITEXT"));
  assert.equal(a.abgeholt_am, "2026-11-29T12:30:00.000Z");
  assert.ok(!d.anfragen.some((x) => x.id === "fremd"));
  // an-2 kennt der Server nicht mehr (anderes Gerät hat zurückgezogen): neu melden.
  assert.equal(d.anfragen[1].gemeldet, false);
  assert.equal(d.anfragen[0].gemeldet, true);
  // Eine zurückgenommene Antwort verschwindet beim nächsten Abholen.
  d = anf.meldungenAnwenden(d, { anfragen: ["an-1"], meldungen: [] }, "2026-11-29T13:00:00.000Z", HEUTE);
  assert.deepEqual(d.anfragen[0].meldungen, {});
  // Ändern behält die Antworten – beim Lesen zählt nur, was noch passt.
  d = anf.meldungenAnwenden(d, roh, "2026-11-29T13:30:00.000Z", HEUTE);
  d = anf.anfrageAendern(d, "an-1", januar({ halbtage: false }), HEUTE);
  assert.ok(d.anfragen[0].meldungen.lea, "bleibt gespeichert");
  assert.deepEqual(anf.antwortenVon(d.anfragen[0], "lea"), [], "Halbtag-Antworten passen nicht mehr zu ganzen Tagen");
  d = anf.anfrageAendern(d, "an-1", januar({ halbtage: true, person_ids: ["max"] }), HEUTE);
  assert.deepEqual(anf.antwortenVon(d.anfragen[0], "lea"), [], "Lea nicht mehr gefragt");
});

await test("Übersicht: geantwortet, fehlt noch, ohne Link – und Klären", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar({ person_ids: ["lea", "max", "mia"] }), HEUTE, "an-1");
  d = wl.linkAnlegen(d, "lea", HEUTE, "2027-07-31");
  d = wl.linkAnlegen(d, "max", HEUTE, "2027-07-31");
  d = anf.meldungenAnwenden(
    d,
    { anfragen: ["an-1"], meldungen: [{ anfrage_id: "an-1", person_id: "lea", geaendert_am: "2026-11-29 12:00:00", antworten: [{ tag: "2027-01-05", teil: "", wert: "kann_nicht" }, { tag: "2027-01-06", teil: "", wert: "kann" }] }] },
    "2026-11-29T12:30:00.000Z",
    HEUTE,
  );
  let u = anf.uebersicht(d, d.anfragen[0], HEUTE);
  assert.deepEqual(u.geantwortet.map((g) => g.person.id), ["lea"]);
  assert.deepEqual(u.fehlt.map((p) => p.id), ["max"]);
  assert.deepEqual(u.keinLink.map((p) => p.id), ["mia"]);
  assert.deepEqual(u.geantwortet[0].zaehlung, { kann: 1, vielleicht: 0, kann_nicht: 1, leer: 29 });
  assert.equal(u.geantwortet[0].klaeren, false);
  d = anf.klaerenUmschalten(d, "an-1", "lea");
  assert.equal(anf.uebersicht(d, d.anfragen[0], HEUTE).geantwortet[0].klaeren, true);
  d = anf.klaerenUmschalten(d, "an-1", "lea");
  assert.equal(anf.uebersicht(d, d.anfragen[0], HEUTE).geantwortet[0].klaeren, false);
  // Leas Link ist inzwischen nicht mehr gültig: ihre Antwort zählt weiter.
  d = { ...d, weblinks: [] };
  u = anf.uebersicht(d, d.anfragen[0], HEUTE);
  assert.deepEqual(u.geantwortet.map((g) => g.person.id), ["lea"]);
  assert.deepEqual(u.keinLink.map((p) => p.id), ["max", "mia"]);
  assert.equal(anf.feldText({ tag: "2027-01-05", teil: "v" }), "Di 05.01.2027 vormittags");
});

await test("Wächter: eine Anfrage MIT Antworten meldet trotzdem nur die erlaubten Felder", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.meldungenAnwenden(d, { anfragen: ["an-1"], meldungen: [{ anfrage_id: "an-1", person_id: "lea", geaendert_am: "x", antworten: [{ tag: "2027-01-05", teil: "", wert: "kann_nicht" }] }] }, "2026-11-29T12:30:00.000Z", HEUTE);
  d = anf.klaerenUmschalten(d, "an-1", "lea");
  const m = anfrageMeldung(anf.ungemeldet(d));
  assert.deepEqual(Object.keys(m.melden[0]).sort(), [...ANFRAGE_MELDUNG].sort());
  const text = JSON.stringify(m);
  for (const wort of ["meldungen", "kann_nicht", "klaeren", "abgeholt_am"]) assert.ok(!text.includes(wort), wort);
});

await test("Antwort „fehler“ oder Änderung unterwegs: bleibt offen", () => {
  let d = anf.anfrageAnlegen(anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1"), januar(), HEUTE, "an-2");
  const gesendet = d.anfragen.map((a) => ({ id: a.id, stand: anf.stand(a) }));
  d = anf.anfrageAendern(d, "an-2", januar({ frist: "2026-12-20" }), HEUTE); // während des Sendens geändert
  d = anf.abgleichAnwenden(d, gesendet, [{ anfrage_id: "an-1", ergebnis: "fehler" }, { anfrage_id: "an-2", ergebnis: "ok" }]);
  assert.deepEqual(anf.ungemeldet(d).map((a) => a.id), ["an-1", "an-2"]);
});

await test("Strg+Z und neue Verbindung: Anfragen bleiben, werden neu gemeldet", () => {
  const vorher = beispiel();
  const jetzt = { ...anf.anfrageAnlegen(vorher, januar(), HEUTE, "an-1"), anfragen: [] };
  jetzt.anfragen = [{ ...anf.anfrageAnlegen(vorher, januar(), HEUTE, "an-1").anfragen[0], gemeldet: true }];
  const zurueck = anf.mitAktuellenAnfragen(vorher, jetzt);
  assert.deepEqual(zurueck.anfragen.map((a) => a.id), ["an-1"], "Strg+Z nimmt die Anfrage nicht weg");
  assert.equal(anf.alleUngemeldet(jetzt).anfragen[0].gemeldet, false);
  // Die App nutzt beides (App.svelte, TeamVerbindung.svelte, tresor.js).
  const app = readFileSync(new URL("../src/App.svelte", import.meta.url), "utf8");
  assert.ok(app.includes("mitAktuellenAnfragen(mitAktuellenLinks("));
  const tv = readFileSync(new URL("../src/lib/TeamVerbindung.svelte", import.meta.url), "utf8");
  assert.ok(tv.includes("anf.alleUngemeldet(wl.alleUngemeldet(d))"), "neue Verbindung");
  assert.ok(tv.includes("aendern((d) => anf.alleUngemeldet(d)"), "Plan zurückgezogen");
  assert.ok(readFileSync(new URL("../src/lib/tresor.js", import.meta.url), "utf8").includes("anfragenUngemeldet(alleUngemeldet("));
});

await test("Anfragen gehen NUR über team.js raus", () => {
  const dateien = (ordner) =>
    readdirSync(new URL(ordner, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dateien(`${ordner}${e.name}/`) : /\.(js|svelte)$/.test(e.name) ? [`${ordner}${e.name}`] : [],
    );
  for (const befehl of ["anfragen_abgleichen", "meldungen_holen"]) {
    const treffer = dateien("../src/").filter((p) => readFileSync(new URL(p, import.meta.url), "utf8").includes(befehl));
    assert.deepEqual(treffer, ["../src/lib/team.js"], befehl);
  }
  // Der Befehl ist in Rust angemeldet (sonst lehnt die echte App den Aufruf ab).
  assert.ok(readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8").includes("team::meldungen_holen,"));
  assert.ok(readFileSync(new URL("../src/lib/team.js", import.meta.url), "utf8").includes("anfrageMeldung(offen)"));
});

await test("Abholen passt zum Server: gleiche Feldnamen (dispo_anfrage.rs)", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_anfrage.rs", import.meta.url), "utf8");
  const felder = (name) => [...rust.match(new RegExp(`pub struct ${name} \\{([\\s\\S]*?)\\n\\}`))[1].matchAll(/pub ([a-z_]+):/g)].map((m) => m[1]);
  assert.deepEqual(felder("MeldungenAntwort"), ["anfragen", "meldungen"]);
  assert.deepEqual(felder("MeldungAus"), ["anfrage_id", "person_id", "antworten", "geaendert_am"]);
  assert.deepEqual(felder("Antwort"), ["tag", "teil", "wert"]);
  // Die Werte sind dieselben wie auf dem Handy und im Server.
  assert.ok(rust.includes(`pub const WERTE: [&str; 3] = ["kann", "kann_nicht", "vielleicht"];`));
  assert.deepEqual([...anf.WERTE].sort(), ["kann", "kann_nicht", "vielleicht"]);
});

await test("Plan zurückziehen holt die Antworten vorher ab", () => {
  const tv = readFileSync(new URL("../src/lib/TeamVerbindung.svelte", import.meta.url), "utf8");
  const f = tv.slice(tv.indexOf("async function zurueckziehen()"), tv.indexOf("async function trennen()"));
  assert.ok(f.indexOf("tm.meldungenAbholen(") > 0 && f.indexOf("tm.meldungenAbholen(") < f.indexOf("tm.planZurueckziehen("));
});

await test("Gleiche Grenzen wie der Server (dispo_anfrage.rs)", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_anfrage.rs", import.meta.url), "utf8");
  const zahl = (name) => Number(rust.match(new RegExp(`pub const ${name}: [a-z0-9]+ = (\\d+);`))[1]);
  assert.equal(zahl("TAGE_MAX"), anf.TAGE_MAX);
  assert.equal(zahl("ANFRAGEN_MAX"), anf.ANFRAGEN_MAX);
  assert.equal(zahl("PERSONEN_MAX"), anf.PERSONEN_MAX);
  // Server: Zeitraum < TAGE_MAX Tage Abstand = höchstens TAGE_MAX Tage.
  assert.ok(rust.includes("tage_zwischen(von, bis) < TAGE_MAX"));
});

console.log(`  ${n} Tests bestanden.`);
