// Tests für „Verfügbarkeit anfragen“ (src/lib/anfragen.js, W4a). Start: npm test
import assert from "node:assert/strict";
import * as anf from "../src/lib/anfragen.js";
import * as wl from "../src/lib/weblinks.js";
import * as tm from "../src/lib/team.js";
import { anfrageMeldung, ANFRAGE_MELDUNG, stufe2Paket, stufe3Paket } from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { readFileSync, readdirSync } from "node:fs";
import { personPruefen } from "../src/lib/bestand.js";
import { sperrenAm } from "../src/lib/termine.js";
import { konflikte, ARTEN } from "../src/lib/konflikte.js";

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
  if (team) d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: HEUTE, plan_id: "plan-abc", version: 3, geteilt_am: HEUTE, plan_urheber: true };
  if (team) d.teamstand = { version: 3 }; // kennt den neuesten Team-Stand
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
    if (befehl === "plan_abfragen") return 3;
    if (befehl === "meldungen_holen") return JSON.stringify({ anfragen: ["an-2"], meldungen: [{ anfrage_id: "an-2", person_id: "lea", antworten: [{ tag: "2027-01-07", teil: "", wert: "kann_nicht" }], geaendert_am: "2026-11-29 12:00:00" }] });
    const melden = JSON.parse(args.meldenJson);
    return JSON.stringify({ ergebnisse: [...args.entfernen.map((id) => ({ anfrage_id: id, ergebnis: "ok" })), ...melden.map((x) => ({ anfrage_id: x.anfrage_id, ergebnis: "ok" }))] });
  };
  const speichern = async (fn) => (d = fn(d));
  await tm.anfragenAbgleichen(d, aufruf, speichern, "2026-11-29T12:30:00.000Z");
  assert.deepEqual(aufrufe.map((a) => a.befehl), ["meldungen_holen", "plan_abfragen", "anfragen_abgleichen"]);
  assert.ok(aufrufe.every((a) => a.args.planId === "plan-abc"));
  assert.deepEqual(aufrufe[2].args.entfernen, ["an-2"]);
  assert.ok(!JSON.stringify(aufrufe[2].args.meldenJson).includes("Arzt"));
  assert.equal(anf.ungemeldet(d).length, 0);
  assert.deepEqual(anf.antwortenVon(d.anfragen[1], "lea").map((x) => x.wert), ["kann_nicht"], "die letzte Antwort ist vor dem Löschen hier angekommen");
  // Nichts offen: kein Aufruf.
  await tm.anfragenAbgleichen(d, aufruf, speichern);
  assert.equal(aufrufe.length, 3);
  // Ohne Team: nichts.
  assert.equal(await tm.anfragenMelden(anf.anfrageAnlegen(beispiel(false), januar(), HEUTE), aufruf), null);
  assert.equal(await tm.meldungenHolen(beispiel(false), aufruf), null);
  // Verbunden, aber Plan nicht geteilt (z. B. nach „Plan zurückziehen“): nichts geht raus, nichts wird geholt.
  const zurueck = anf.anfrageAnlegen(beispiel(), januar(), HEUTE);
  zurueck.team = { ...zurueck.team, version: null, geteilt_am: null };
  assert.equal(await tm.anfragenMelden(zurueck, aufruf), null);
  assert.equal(await tm.meldungenHolen(zurueck, aufruf), null);
  assert.equal(aufrufe.length, 3);
  // Die Seite zeigt das und meldet dann nicht.
  const seite = readFileSync(new URL("../src/lib/SeiteEingang.svelte", import.meta.url), "utf8");
  assert.ok(seite.includes("Der Plan ist gerade nicht geteilt"));
  assert.ok(seite.includes("if (!tm.anfragenNoetig(stand)) return;"));
  assert.equal(tm.anfragenNoetig(zurueck), false);
});

await test("Veralteter Team-Stand: Geändertes wartet aufs Holen, Beenden geht trotzdem; Plan weg: nichts Neues", async () => {
  for (const version of [4, null]) {
    let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
    d = anf.anfrageBeenden(anf.anfrageAnlegen(d, januar(), HEUTE, "an-2"), "an-2", HEUTE);
    const gesendet = [];
    const aufruf = async (befehl, args) => {
      if (befehl === "plan_abfragen") return version; // hier bekannt: 3
      if (befehl === "meldungen_holen") return JSON.stringify({ anfragen: ["an-2"], meldungen: [] });
      gesendet.push(args);
      return JSON.stringify({ ergebnisse: args.entfernen.map((id) => ({ anfrage_id: id, ergebnis: "ok" })) });
    };
    await assert.rejects(tm.anfragenAbgleichen(d, aufruf, async (fn) => (d = fn(d))), (e) => e.message === tm.ERST_HOLEN);
    assert.deepEqual(gesendet.map((a) => [a.meldenJson, a.entfernen]), [["[]", ["an-2"]]]);
    assert.deepEqual(anf.ungemeldet(d).map((a) => a.id), ["an-1"]);
  }
});

await test("Abholen klappt nicht: das Beenden wartet, Änderungen gehen trotzdem raus", async () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.anfrageBeenden(anf.anfrageAnlegen(d, januar(), HEUTE, "an-2"), "an-2", HEUTE);
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    if (befehl === "meldungen_holen") throw new Error("Server nicht erreichbar");
    if (befehl === "plan_abfragen") return 3;
    return JSON.stringify({ ergebnisse: JSON.parse(args.meldenJson).map((x) => ({ anfrage_id: x.anfrage_id, ergebnis: "ok" })) });
  };
  const speichern = async (fn) => (d = fn(d));
  await assert.rejects(tm.anfragenAbgleichen(d, aufruf, speichern), (e) => e.message === tm.ANTWORTEN_WARTEN);
  assert.deepEqual(aufrufe.at(-1).args.entfernen, [], "kein Löschen ohne vorheriges Abholen");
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
  d = anf.abgleichAnwenden(d, gesendet, [{ anfrage_id: "an-1", ergebnis: "fehler" }, { anfrage_id: "an-2", ergebnis: "ok" }], HEUTE);
  assert.deepEqual(anf.ungemeldet(d).map((a) => a.id), ["an-1", "an-2"]);
});

await test("Server sagt „beendet“ beim Melden: gilt auch hier, endgültig – die Antworten bleiben", () => {
  let d = anf.anfrageAnlegen(anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1"), januar(), HEUTE, "an-2");
  d = anf.meldungenAnwenden(d, { anfragen: ["an-1"], meldungen: [{ anfrage_id: "an-1", person_id: "lea", geaendert_am: "x", antworten: [{ tag: "2027-01-05", teil: "", wert: "kann" }] }] }, "x", HEUTE);
  const gesendet = d.anfragen.map((a) => ({ id: a.id, stand: anf.stand(a) }));
  // Inzwischen hier geändert (andere Frist): Beendet bleibt beendet.
  const inzwischen = anf.anfrageAendern(d, "an-1", januar({ frist: "2026-12-20" }), HEUTE);
  for (const stand of [d, inzwischen]) {
    const n = anf.abgleichAnwenden(stand, gesendet, [{ anfrage_id: "an-1", ergebnis: "beendet" }, { anfrage_id: "an-2", ergebnis: "ok" }], "2026-12-01");
    assert.deepEqual([n.anfragen[0].beendet_am, n.anfragen[0].gemeldet], ["2026-12-01", true]);
    assert.equal(anf.antwortenVon(n.anfragen[0], "lea").length, 1);
    assert.equal(n.anfragen[1].beendet_am, null);
    assert.equal(anf.ungemeldet(n).length, 0, "wird nicht noch einmal gemeldet");
    assert.equal(anf.anfrageEntfernen(n, "an-1", true).anfragen.length, 1, "lässt sich danach entfernen");
  }
  // Kommen „ok“ (entfernt) und „beendet“ zusammen, zählt das Ende – in jeder Reihenfolge.
  for (const e of [["ok", "beendet"], ["beendet", "ok"]]) {
    assert.ok(anf.abgleichAnwenden(d, gesendet, e.map((ergebnis) => ({ anfrage_id: "an-1", ergebnis })), HEUTE).anfragen[0].beendet_am);
  }
  // Hier schon beendet: das Datum bleibt, gilt als gemeldet.
  const selbst = anf.anfrageBeenden(d, "an-1", "2026-11-30");
  const n = anf.abgleichAnwenden(selbst, gesendet, [{ anfrage_id: "an-1", ergebnis: "beendet" }], "2026-12-01");
  assert.deepEqual([n.anfragen[0].beendet_am, n.anfragen[0].gemeldet], ["2026-11-30", true]);
});

await test("Abholen nennt beendete Anfragen: Ende eintragen statt neu melden; alter Server wie bisher", () => {
  let d = anf.anfrageAnlegen(anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1"), januar(), HEUTE, "an-2");
  d = { ...d, anfragen: d.anfragen.map((a) => ({ ...a, gemeldet: true, meldungen: { lea: { antworten: [{ tag: "2027-01-05", teil: "", wert: "kann" }], geaendert_am: "x" } } })) };
  const n = anf.meldungenAnwenden(d, { anfragen: [], meldungen: [], anfragen_beendet: ["an-1", "an-fremd", 7] }, "jetzt", "2026-12-01");
  assert.deepEqual(n.anfragen.map((a) => [a.id, a.beendet_am, a.gemeldet]), [["an-1", "2026-12-01", true], ["an-2", null, false]], "an-2 ist nur unbekannt: neu melden");
  assert.equal(anf.antwortenVon(n.anfragen[0], "lea").length, 1);
  assert.equal(n.anfragen.length, 2, "Fremdes kommt nicht dazu");
  // Nochmal holen am nächsten Tag: das Datum bleibt.
  assert.equal(anf.meldungenAnwenden(n, { anfragen: [], anfragen_beendet: ["an-1"] }, "jetzt", "2026-12-02").anfragen[0].beendet_am, "2026-12-01");
  // Server ohne dieses Feld (oder Unsinn darin): wie bisher.
  for (const anfragen_beendet of [undefined, null, "an-1", {}]) {
    assert.deepEqual(anf.meldungenAnwenden(d, { anfragen: [], meldungen: [], anfragen_beendet }, "jetzt", HEUTE).anfragen.map((a) => [a.beendet_am, a.gemeldet]), [[null, false], [null, false]]);
  }
});

await test("Über team.js: meldet ein alter Stand eine beendete Anfrage, trägt Dispo das Ende ein und fragt nicht nach", async () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  let aufrufe = 0;
  const aufruf = async (befehl) => {
    if (befehl === "plan_abfragen") return 3;
    assert.equal(befehl, "anfragen_abgleichen");
    aufrufe++;
    return JSON.stringify({ ergebnisse: [{ anfrage_id: "an-1", ergebnis: "beendet" }] });
  };
  const speichern = async (fn) => (d = fn(d));
  await tm.anfragenAbgleichen(d, aufruf, speichern, "2026-12-01T12:00:00.000Z");
  assert.equal(d.anfragen[0].beendet_am, "2026-12-01");
  await tm.anfragenAbgleichen(d, aufruf, speichern, "2026-12-01T12:05:00.000Z");
  assert.equal(aufrufe, 1);
  // Der Server sagt wirklich genau dieses Wort.
  assert.ok(readFileSync(new URL("../../server/api/src/dispo_anfrage.rs", import.meta.url), "utf8").includes('ergebnis: "beendet" }'));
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
  assert.ok(tv.includes("aendern((d) => buchungenLeeren(vs.alleUngemeldet(anf.alleUngemeldet(d)))"), "Plan zurückgezogen");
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
  // vorschlaege/zusagen: Termin-Zusagen (dispo_vorschlag.rs) – kommen über denselben Abruf mit.
  // anfragen_beendet: Grabsteine (D3b-5a) – Dispo trägt dann das Ende ein (meldungenAnwenden).
  // buchungen: Raumbuchungen vom Handy (R1) – Dispo wertet sie ab R4 aus; bis dahin überlesen.
  assert.deepEqual(felder("MeldungenAntwort"), ["anfragen", "meldungen", "vorschlaege", "zusagen", "anfragen_beendet", "buchungen"]);
  assert.deepEqual(felder("MeldungAus"), ["anfrage_id", "person_id", "antworten", "geaendert_am"]);
  assert.deepEqual(felder("Antwort"), ["tag", "teil", "wert"]);
  // Die Werte sind dieselben wie auf dem Handy und im Server.
  assert.ok(rust.includes(`pub const WERTE: [&str; 3] = ["kann", "kann_nicht", "vielleicht"];`));
  assert.deepEqual([...anf.WERTE].sort(), ["kann", "kann_nicht", "vielleicht"]);
});

await test("Plan zurückziehen holt die Antworten vorher ab", () => {
  const tv = readFileSync(new URL("../src/lib/TeamVerbindung.svelte", import.meta.url), "utf8");
  const f = tv.slice(tv.indexOf("async function zurueckziehenJetzt()"), tv.indexOf("async function trennenJetzt()"));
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


// ---- Übernehmen (W4b-2) ----
const meldung = (anfrageId, personId, antworten) => ({ anfragen: [anfrageId], meldungen: [{ anfrage_id: anfrageId, person_id: personId, geaendert_am: "2026-11-29 12:00:00", antworten }] });
const A = (tag, wert, teil = "") => ({ tag, teil, wert });

await test("Übernehmen: kann nicht -> Sperre, vielleicht -> weiche Sperre, kann -> nichts; Tage am Stück zusammen", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann_nicht"), A("2027-01-08", "kann_nicht"), A("2027-01-09", "vielleicht"), A("2027-01-10", "kann"), A("2027-01-12", "kann_nicht")]), "x", HEUTE);
  const a = d.anfragen[0];
  assert.equal(anf.uebernahmeStand(d, a, "lea"), "neu");
  d = anf.uebernehmen(d, "an-1", "lea");
  const lea = d.personen.find((p) => p.id === "lea");
  assert.equal(lea.sperrtermine[0].grund, "Arzt-GEHEIM", "die eigene Sperre bleibt unberührt");
  assert.deepEqual(anf.istSperren(lea, a), [
    { id: "an-1-lea-2027-01-07", von_datum: "2027-01-07", bis_datum: "2027-01-08", ganztags: true, von: "", bis: "", grund: "", quelle: "anfrage:an-1", weich: false },
    { id: "an-1-lea-2027-01-09", von_datum: "2027-01-09", bis_datum: "2027-01-09", ganztags: true, von: "", bis: "", grund: "", quelle: "anfrage:an-1", weich: true },
    { id: "an-1-lea-2027-01-12", von_datum: "2027-01-12", bis_datum: "2027-01-12", ganztags: true, von: "", bis: "", grund: "", quelle: "anfrage:an-1", weich: false },
  ]);
  assert.equal(anf.uebernahmeStand(d, a, "lea"), "uebernommen");
  // Die übernommenen Sperren überstehen das Speichern der Person (bestand.js).
  const { fehler, wert } = personPruefen(lea);
  assert.deepEqual(fehler, {});
  assert.deepEqual(wert.sperrtermine, lea.sperrtermine);
});

await test("Übernehmen: Halbtage – vormittags bis 14 Uhr, ab 14 Uhr bis 23:59, beide gleich = ganzer Tag", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar({ halbtage: true }), HEUTE, "an-1");
  d = anf.meldungenAnwenden(d, meldung("an-1", "max", [A("2027-01-05", "kann_nicht", "v"), A("2027-01-05", "kann", "a"), A("2027-01-06", "vielleicht", "a"), A("2027-01-07", "kann_nicht", "v"), A("2027-01-07", "kann_nicht", "a")]), "x", HEUTE);
  d = anf.uebernehmen(d, "an-1", "max");
  const s = anf.istSperren(d.personen.find((p) => p.id === "max"), d.anfragen[0]);
  assert.deepEqual(
    s.map((x) => [x.id, x.von_datum, x.ganztags, x.von, x.bis, x.weich]),
    [
      ["an-1-max-2027-01-05-v", "2027-01-05", false, "00:00", "14:00", false],
      ["an-1-max-2027-01-06-a", "2027-01-06", false, "14:00", "23:59", true],
      ["an-1-max-2027-01-07", "2027-01-07", true, "", "", false],
    ],
  );
  // So zeigt der Personenplan es an.
  const max = d.personen.find((p) => p.id === "max");
  assert.deepEqual(sperrenAm(max, "2027-01-05").map((x) => [x.text, x.weich]), [["bis 14:00", false]]);
  assert.deepEqual(sperrenAm(max, "2027-01-06").map((x) => [x.text, x.weich]), [["ab 14:00", true]]);
});

await test("Neu übernehmen ersetzt NUR die eigene Herkunft; gleiche Kennungen behalten „bewusst so“", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.anfrageAnlegen(d, januar({ von_datum: "2027-02-01", bis_datum: "2027-02-28", frist: "2027-01-15" }), HEUTE, "an-2");
  d = anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann_nicht"), A("2027-01-20", "kann_nicht")]), "x", HEUTE);
  d = anf.meldungenAnwenden(d, meldung("an-2", "lea", [A("2027-02-03", "vielleicht")]), "x", HEUTE);
  d = anf.uebernehmen(anf.uebernehmen(d, "an-1", "lea"), "an-2", "lea");
  // Lea ändert: der 20. geht doch, der 21. nicht.
  d = anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann_nicht"), A("2027-01-20", "kann"), A("2027-01-21", "kann_nicht")]), "x", HEUTE);
  assert.equal(anf.uebernahmeStand(d, d.anfragen[0], "lea"), "geaendert");
  assert.deepEqual(anf.nochZuUebernehmen(d, d.anfragen[0]), ["lea"]);
  d = anf.uebernehmen(d, "an-1", "lea");
  const ids = d.personen.find((p) => p.id === "lea").sperrtermine.map((s) => s.id);
  assert.deepEqual(ids, ["s1", "an-2-lea-2027-02-03", "an-1-lea-2027-01-07", "an-1-lea-2027-01-21"], "eigene + an-2 bleiben, an-1 neu");
  // Alles „kann“: die Sperren dieser Anfrage verschwinden.
  d = anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann")]), "x", HEUTE);
  d = anf.alleUebernehmen(d, "an-1");
  assert.deepEqual(d.personen.find((p) => p.id === "lea").sperrtermine.map((s) => s.id), ["s1", "an-2-lea-2027-02-03"]);
  assert.equal(anf.uebernahmeStand(d, d.anfragen[0], "lea"), "nichts");
});

await test("Strg+Z nach dem Übernehmen: Sperren weg, Anfrage zeigt wieder „noch nicht übernommen“", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann_nicht")]), "x", HEUTE);
  const vorher = d;
  const nachher = anf.uebernehmen(d, "an-1", "lea");
  const zurueck = anf.mitAktuellenAnfragen(vorher, nachher);
  assert.equal(anf.istSperren(zurueck.personen.find((p) => p.id === "lea"), zurueck.anfragen[0]).length, 0);
  assert.equal(anf.uebernahmeStand(zurueck, zurueck.anfragen[0], "lea"), "neu");
  // Die Seite nutzt dafür den normalen Verlauf (kein verlauf:false beim Übernehmen).
  const seite = readFileSync(new URL("../src/lib/SeiteEingang.svelte", import.meta.url), "utf8");
  assert.ok(seite.includes("await aendern((d) => anf.uebernehmen(d, a.id, p.id))"));
  assert.ok(seite.includes("await aendern((d) => anf.alleUebernehmen(d, a.id))"));
});

await test("Warnungen: übernommenes „kann nicht“ hart, „vielleicht“ weich – mit fester Kennung", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.meldungenAnwenden(d, meldung("an-1", "max", [A("2027-01-07", "kann_nicht"), A("2027-01-08", "vielleicht")]), "x", HEUTE);
  d = anf.uebernehmen(d, "an-1", "max");
  const termin = (id, datum) => ({ id, art: "probe", titel: "Probe", datum, von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "fest", beteiligte: [{ typ: "person", person_id: "max" }], hinweis: "", notiz: "", serie: null });
  d = { ...d, termine: [termin("t1", "2027-01-07"), termin("t2", "2027-01-08")] };
  const w = konflikte(d).filter((k) => k.personen?.includes("max"));
  const art = Object.fromEntries(w.map((k) => [k.termine[0], k]));
  assert.equal(art.t1.art, "sperre");
  assert.match(art.t1.text, /selbst gemeldet/);
  assert.equal(art.t2.art, "vielleicht");
  assert.match(art.t2.text, /„vielleicht“ gemeldet/);
  assert.equal(art.t2.schluessel, "vielleicht|max|an-1-max-2027-01-08|t2");
  assert.equal(ARTEN.vielleicht, "Vielleicht verfügbar");
});
await test("Anderswo beendet: hier kein Übernehmen und kein „Sperren entfernen“; nie abgeholt heißt nicht „keine Antworten“", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  d = anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann_nicht")]), "x", HEUTE);
  // Ein anderer Rechner hat neuere Antworten übernommen (Sperren kommen vom Team) und beendet.
  const neuer = anf.alleUebernehmen(anf.meldungenAnwenden(d, meldung("an-1", "lea", [A("2027-01-07", "kann_nicht"), A("2027-01-08", "kann_nicht")]), "y", HEUTE), "an-1");
  d = { ...d, personen: neuer.personen };
  assert.equal(anf.uebernahmeStand(d, d.anfragen[0], "lea"), "geaendert", "solange offen: beim nächsten Abholen klärt es sich");
  const weg = anf.meldungenAnwenden(d, { anfragen: [], meldungen: [], anfragen_beendet: ["an-1"] }, "z", HEUTE);
  const a = weg.anfragen[0];
  assert.equal(a.antworten_anderswo, true);
  assert.equal(anf.uebernahmeStand(weg, a, "lea"), "anderswo");
  assert.deepEqual([anf.nochZuUebernehmen(weg, a), anf.ohneAntworten(weg, a)], [[], []]);
  assert.throws(() => anf.uebernehmen(weg, "an-1", "lea"), /anderer Planungsrechner/);
  assert.equal(anf.alleUebernehmen(weg, "an-1"), weg, "der ältere Stand überschreibt die neueren Sperren nicht");
  // Hier beendet, aber ein anderer hat vorher geholt und gelöscht: auch hier nicht.
  const zuspaet = anf.meldungenAnwenden(anf.anfrageBeenden(d, "an-1", HEUTE), { anfragen: [], anfragen_beendet: ["an-1"] }, "z", HEUTE);
  assert.equal(zuspaet.anfragen[0].antworten_anderswo, true);
  // Hier geholt und gelöscht (auch wenn die Bestätigung verloren ging): Übernehmen bleibt.
  const geholt = anf.vollstaendigMerken(anf.meldungenAnwenden(anf.anfrageBeenden(d, "an-1", HEUTE), meldung("an-1", "lea", [A("2027-01-07", "kann_nicht")]), "y", HEUTE), "y");
  const selbst = anf.meldungenAnwenden(geholt, { anfragen: [], anfragen_beendet: ["an-1"] }, "z", HEUTE);
  assert.ok(!selbst.anfragen[0].antworten_anderswo && selbst.anfragen[0].gemeldet);
  assert.equal(anf.uebernahmeStand(selbst, selbst.anfragen[0], "lea"), "geaendert");
  // Nie abgeholt: Die Sperren vom Team sind richtig – kein Knopf zum Entfernen.
  const { abgeholt_am: _1, meldungen: _2, ...ohne } = d.anfragen[0];
  assert.deepEqual(anf.ohneAntworten({ ...d, anfragen: [ohne] }, ohne), []);
  // Der Merker bleibt auf diesem Computer.
  assert.ok(!JSON.stringify([stufe2Paket(weg), stufe3Paket(weg), anfrageMeldung(weg.anfragen)]).includes("antworten_anderswo"));
  assert.ok(!JSON.stringify([stufe2Paket(geholt), stufe3Paket(geholt), anfrageMeldung(geholt.anfragen)]).includes("antworten_voll"));
});

await test("Antworten weg (z. B. Plan neu geteilt): „Alle übernehmen“ löscht übernommene Sperren NICHT", () => {
  let d = anf.anfrageAnlegen(beispiel(), januar(), HEUTE, "an-1");
  const beide = meldung("an-1", "lea", [A("2027-01-07", "kann_nicht")]);
  beide.meldungen.push({ anfrage_id: "an-1", person_id: "max", geaendert_am: "2026-11-29 12:00:00", antworten: [A("2027-01-08", "vielleicht")] });
  d = anf.meldungenAnwenden(d, beide, "x", HEUTE);
  d = anf.alleUebernehmen(d, "an-1");
  // Server kennt die Anfrage, hat aber keine Antworten mehr (neu geteilt).
  d = anf.meldungenAnwenden(d, { anfragen: ["an-1"], meldungen: [] }, "y", HEUTE);
  const a = d.anfragen[0];
  assert.equal(anf.uebernahmeStand(d, a, "lea"), "ohne_antworten");
  assert.deepEqual(anf.nochZuUebernehmen(d, a), []);
  d = anf.alleUebernehmen(d, "an-1");
  assert.equal(anf.istSperren(d.personen.find((p) => p.id === "lea"), a).length, 1, "Sperre bleibt");
  assert.equal(anf.istSperren(d.personen.find((p) => p.id === "max"), a).length, 1, "Sperre bleibt");
  // Sichtbar als eigene Gruppe – auch wer nicht mehr gefragt ist.
  d = anf.anfrageAendern(d, "an-1", januar({ person_ids: ["lea"] }), HEUTE);
  assert.deepEqual(anf.uebersicht(d, d.anfragen[0], HEUTE).ohneAntworten.map((p) => p.id), ["lea", "max"]);
  // Nur der ausdrückliche Knopf entfernt sie – und nur die aus dieser Anfrage.
  d = anf.uebernommeneEntfernen(d, "an-1", "lea");
  assert.deepEqual(d.personen.find((p) => p.id === "lea").sperrtermine.map((s) => s.id), ["s1"]);
  assert.deepEqual(anf.uebersicht(d, d.anfragen[0], HEUTE).ohneAntworten.map((p) => p.id), ["max"]);
});

console.log(`  ${n} Tests bestanden.`);
