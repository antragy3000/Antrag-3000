// Tests für die Team-Verbindung (src/lib/team.js). Start: npm test
// Ohne Netz: Die Rust-Aufrufe werden durch eine Attrappe ersetzt, die
// mitschreibt, was gesendet worden wäre.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as tm from "../src/lib/team.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("team.js");

const SCHLUESSEL = { id: "0123456789abcdef0123456789abcdef", wert: "ab".repeat(32) };
const AUSWEIS = "-----BEGIN PRIVATE KEY-----\nGEHEIMER-SCHLUESSEL\n-----END PRIVATE KEY-----\n-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";
function beispiel(team = {}) {
  const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: { email: "lea@example.org", telefon: "0170-GEHEIM" }, sperrtermine: [], archiviert: false }];
  d.termine = [
    { id: "a", art: "probe", titel: "Szene 4", datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "fest", beteiligte: [], hinweis: "", notiz: "NOTIZ-GEHEIM", serie: null },
    { id: "b", art: "probe", titel: "Entwurf", datum: "2027-01-13", von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "entwurf", beteiligte: [], hinweis: "", notiz: "", serie: null },
  ];
  d.honorare = [{ id: "h", person_id: "lea", posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654 }], notiz: "" }];
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: "2026-11-29", plan_id: "plan-abc", version: null, geteilt_am: null, plan_urheber: true, team_schluessel: SCHLUESSEL, ...team };
  return normalisieren(d);
}

/** Attrappe für invoke: antwortet nach Plan und schreibt alles mit. */
function attrappe(antworten = {}) {
  const aufrufe = [];
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    const a = antworten[befehl];
    if (a instanceof Error) throw a;
    return typeof a === "function" ? a(args, aufrufe) : a;
  };
  return { aufruf, aufrufe };
}

await test("Plan-Kennung passt zur Regel des Servers", () => {
  const id = tm.neuePlanId();
  assert.match(id, /^plan-[0-9a-f]{24}$/);
  assert.notEqual(tm.neuePlanId(), id);
});

await test("Zugang aus der Server-Antwort", () => {
  const z = tm.zugangAus({ adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "" }, "2026-11-29", "plan-x");
  assert.deepEqual(z, { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: "2026-11-29", plan_id: "plan-x", version: null, geteilt_am: null, eigentuemer: false, team_schluessel: null, plan_urheber: false, stand_uebernommen_am: null });
  const mit = tm.zugangAus({ ausweis_pem: AUSWEIS }, "2026-11-29", "plan-x", true, { team_schluessel: SCHLUESSEL, plan_urheber: true });
  assert.deepEqual(mit.team_schluessel, SCHLUESSEL);
  assert.equal(mit.plan_urheber, true);
  assert.throws(() => tm.zugangAus({ ausweis_pem: AUSWEIS }, "2026-11-29", "plan-x", false, { team_schluessel: { id: "x", wert: "y" } }), /Team-Schlüssel/);
  assert.equal(tm.zugangAus({ ausweis_pem: AUSWEIS }, "2026-11-29", "plan-x", true).eigentuemer, true);
  assert.throws(() => tm.zugangAus({ ausweis_pem: "" }, "2026-11-29"));
  assert.ok(tm.verbunden({ team: z }));
  assert.ok(!tm.verbunden({}));
});

await test("Das offene Paket ist NUR Stufe 3 – nie Ausweis, Kontakte, Notizen, Honorare, Entwürfe", async () => {
  const { aufruf, aufrufe } = attrappe({ plan_teilen: JSON.stringify({ version: 1, konflikt: false, aktuell: null }) });
  const erg = await tm.planTeilen(beispiel(), aufruf, "2026-11-30");
  assert.equal(aufrufe.length, 1);
  const { befehl, args } = aufrufe[0];
  assert.equal(befehl, "plan_teilen");
  assert.equal(args.planId, "plan-abc");
  assert.equal(args.basisVersion, null);
  const paket = JSON.parse(args.paketJson);
  assert.equal(paket.format, "dispo-stufe3");
  assert.deepEqual(paket.termine.map((t) => t.id), ["a"]);
  for (const geheim of ["GEHEIMER-SCHLUESSEL", "0170-GEHEIM", "NOTIZ-GEHEIM", "987654", "Lea Muster", "Entwurf", "team", "plan-abc"]) {
    assert.ok(!args.paketJson.includes(geheim), "im Paket: " + geheim);
  }
  assert.equal(erg.team.version, 1);
  assert.equal(erg.team.geteilt_am, "2026-11-30");
  assert.equal(erg.konflikt, undefined);
});

await test("Teilen schickt Stufe 2 nur als Text für den Verschluss – mit dem Team-Schlüssel, ohne Stufe 1", async () => {
  const { aufruf, aufrufe } = attrappe({ plan_teilen: JSON.stringify({ version: 1, konflikt: false }) });
  await tm.planTeilen(beispiel(), aufruf, "2026-11-30");
  const { args } = aufrufe[0];
  assert.deepEqual(args.teamSchluessel, SCHLUESSEL);
  const zwei = JSON.parse(args.stufe2Json);
  assert.equal(zwei.format, "dispo-stufe2");
  assert.deepEqual(zwei.termine.map((t) => t.id), ["b"], "der Entwurf steht im Block");
  for (const geheim of ["GEHEIMER-SCHLUESSEL", "NOTIZ-GEHEIM", "987654", "honorare", "plan-abc"]) {
    assert.ok(!args.stufe2Json.includes(geheim), "Stufe 1 im Block: " + geheim);
  }
  assert.ok(!args.paketJson.includes("dispo-stufe2"), "Block-Inhalt nicht im offenen Paket");
});

await test("Gründer-Rechner ohne Schlüssel: Schlüssel anlegen, ZUERST speichern, dann senden", async () => {
  const { aufruf, aufrufe } = attrappe({ team_schluessel_neu: SCHLUESSEL, plan_teilen: JSON.stringify({ version: 1, konflikt: false }) });
  const gemerkt = [];
  const erg = await tm.planTeilen(beispiel({ team_schluessel: null }), aufruf, "2026-11-30", async (t) => {
    gemerkt.push(t);
    aufrufe.push({ befehl: "(gespeichert)" });
  });
  assert.deepEqual(aufrufe.map((a) => a.befehl), ["team_schluessel_neu", "(gespeichert)", "plan_teilen"]);
  assert.deepEqual(gemerkt[0].team_schluessel, SCHLUESSEL);
  assert.deepEqual(aufrufe[2].args.teamSchluessel, SCHLUESSEL);
  assert.deepEqual(erg.team.team_schluessel, SCHLUESSEL, "der Schlüssel bleibt in der Verbindung");
  // Beigetretener Rechner (darf senden), aber ohne Schlüssel: nichts geht raus.
  const b = attrappe({ team_schluessel_neu: SCHLUESSEL, plan_teilen: JSON.stringify({ version: 1, konflikt: false }) });
  const ohne = beispiel({ team_schluessel: null, plan_urheber: false, stand_uebernommen_am: "2026-12-04T10:00:00Z" });
  await assert.rejects(() => tm.planTeilen(ohne, b.aufruf, "2026-12-04"), /neu einladen/);
  assert.deepEqual(b.aufrufe, []);
});

await test("Konflikt beim automatischen Senden ist immer ein Konflikt (auch bei gleicher Stufe 3)", async () => {
  const { aufruf, aufrufe } = attrappe({ plan_teilen: (a) => JSON.stringify({ version: 4, konflikt: true, aktuell: JSON.parse(a.paketJson) }) });
  const erg = await tm.planTeilen(beispiel({ version: 2 }), aufruf, "2026-11-30");
  assert.equal(erg.konflikt, true);
  assert.equal(aufrufe.length, 1, "nicht überschrieben");
});

await test("Fingerabdruck merkt auch reine Stufe-2-Änderungen (Entwurf)", async () => {
  const a = beispiel();
  const b = { ...a, termine: a.termine.map((t) => (t.id === "b" ? { ...t, titel: "Entwurf neu" } : t)) };
  assert.equal(tm.paketText(a), tm.paketText(b), "Stufe 3 gleich");
  assert.notEqual(await tm.paketStand(a), await tm.paketStand(b));
  const { aufruf } = attrappe({ plan_teilen: JSON.stringify({ version: 1, konflikt: false }) });
  const erg = await tm.planTeilen(a, aufruf, "2026-11-30");
  assert.equal(erg.team.geteilt_stand, await tm.paketStand(a), "gesendeter Stand = berechneter Stand");
});

await test("Hat ein anderes Gerät inzwischen geteilt: NIE überschreiben (auch nicht von Hand)", async () => {
  const { aufruf, aufrufe } = attrappe({
    plan_teilen: (args) => JSON.stringify(args.basisVersion === 2 ? { version: 5, konflikt: true } : { version: 6, konflikt: false }),
  });
  // 2 = unser letzter Stand; der Server ist schon bei 5.
  const erg = await tm.planTeilen(beispiel({ version: 2 }), aufruf, "2026-11-30");
  assert.deepEqual(aufrufe.map((a) => a.args.basisVersion), [2], "kein zweiter Versuch mit der Server-Version");
  assert.equal(erg.konflikt, true);
  // Kein Weg im Code sendet mit der Version aus einer Konflikt-Antwort.
  assert.ok(!readFileSync(new URL("../src/lib/team.js", import.meta.url), "utf8").includes("senden(antwort.version"));
});

await test("Alter Ausweis: erst erneuern und sofort merken, dann teilen", async () => {
  const { aufruf, aufrufe } = attrappe({
    ausweis_erneuern: "NEUER-AUSWEIS",
    plan_teilen: JSON.stringify({ version: 1, konflikt: false }),
  });
  const gemerkt = [];
  const erg = await tm.planTeilen(beispiel({ ausweis_am: "2026-10-01" }), aufruf, "2026-11-30", async (t) => gemerkt.push(t.ausweis_pem));
  assert.deepEqual(aufrufe.map((a) => a.befehl), ["ausweis_erneuern", "plan_teilen"]);
  assert.equal(aufrufe[1].args.ausweisPem, "NEUER-AUSWEIS", "mit dem neuen Ausweis geteilt");
  assert.deepEqual(gemerkt, ["NEUER-AUSWEIS"]);
  assert.equal(erg.team.ausweis_am, "2026-11-30");

  // Teilen scheitert nach dem Erneuern: der neue Ausweis ist trotzdem gemerkt.
  const b = attrappe({ ausweis_erneuern: "NEU-2", plan_teilen: new Error("Server weg") });
  const g2 = [];
  await assert.rejects(tm.planTeilen(beispiel({ ausweis_am: "2026-10-01" }), b.aufruf, "2026-11-30", async (t) => g2.push(t.ausweis_pem)));
  assert.deepEqual(g2, ["NEU-2"]);

  // Erneuern scheitert: nichts wird geteilt.
  const c = attrappe({ ausweis_erneuern: new Error("abgelaufen") });
  await assert.rejects(tm.planTeilen(beispiel({ ausweis_am: "2026-01-01" }), c.aufruf, "2026-11-30"));
  assert.deepEqual(c.aufrufe.map((a) => a.befehl), ["ausweis_erneuern"]);
});

await test("Erneuern ab Tag 45", () => {
  assert.ok(!tm.erneuernNoetig({ ausweis_am: "2026-11-01" }, "2026-12-15"));
  assert.ok(tm.erneuernNoetig({ ausweis_am: "2026-11-01" }, "2026-12-16"));
  assert.ok(tm.erneuernNoetig({}, "2026-12-16"));
});

await test("Ohne Team kein Senden", async () => {
  const { aufruf, aufrufe } = attrappe();
  const d = beispiel();
  delete d.team;
  await assert.rejects(tm.planTeilen(d, aufruf, "2026-11-30"));
  await assert.rejects(tm.planZurueckziehen(d, aufruf));
  assert.equal(aufrufe.length, 0);
});

await test("Strg+Z nimmt den Plan zurück, nicht die Team-Verbindung", () => {
  const vorher = { ...beispiel(), team: undefined, name: "Alt" };
  delete vorher.team;
  const jetzt = beispiel({ version: 7 });
  const zurueck = tm.mitAktuellemTeam(vorher, jetzt);
  assert.equal(zurueck.name, "Alt");
  assert.equal(zurueck.team.version, 7);
  // Und umgekehrt: Verbindung getrennt -> ein Strg+Z holt den alten Ausweis nicht zurück.
  const getrennt = { ...jetzt };
  delete getrennt.team;
  assert.equal("team" in tm.mitAktuellemTeam(jetzt, getrennt), false);
});

await test("Zurückziehen und Einladen gehen über den Ausweis", async () => {
  const { aufruf, aufrufe } = attrappe({ plan_zurueckziehen: null, einladung_erstellen: { ablauf: "2026-12-01", code: "K7QF-3MXA-9TPR" }, team_schluessel_neu: SCHLUESSEL });
  const t = await tm.planZurueckziehen(beispiel({ version: 3, geteilt_am: "2026-11-29" }), aufruf);
  assert.equal(t.version, null);
  assert.equal(t.geteilt_am, null);
  assert.equal(t.ausweis_pem, AUSWEIS, "Verbindung bleibt");
  // Ältere Verbindung ohne Schlüssel: Er entsteht, wird ZUERST gespeichert, dann eingeladen.
  const gemerkt = [];
  const erg = await tm.einladen(beispiel({ team_schluessel: null }), aufruf, "Tablet", "C:/x.dispoeinladung", async (t) => {
    gemerkt.push(t);
    aufrufe.push({ befehl: "(gespeichert)" });
  });
  assert.equal(erg.code, "K7QF-3MXA-9TPR");
  assert.deepEqual(aufrufe.map((a) => a.befehl), ["plan_zurueckziehen", "team_schluessel_neu", "(gespeichert)", "einladung_erstellen"]);
  assert.deepEqual(gemerkt[0].team_schluessel, SCHLUESSEL);
  const e = aufrufe[3].args;
  assert.equal(e.enrollUrl, tm.STANDARD.teamUrl);
  assert.equal(e.planId, "plan-abc", "Einladung nennt denselben Plan");
  assert.deepEqual(e.teamSchluessel, SCHLUESSEL, "Einladung trägt den Team-Schlüssel");
  assert.equal(e.orgName, "Freie Bühne");
  // Mit Schlüssel: kein neuer.
  const zwei = attrappe({ einladung_erstellen: { ablauf: "", code: "X" } });
  await tm.einladen(beispiel({ team_schluessel: SCHLUESSEL }), zwei.aufruf, "Tablet", "C:/y", async () => assert.fail("nichts zu speichern"));
  assert.deepEqual(zwei.aufrufe.map((a) => a.befehl), ["einladung_erstellen"]);
});

await test("Sende-Sperre: Ein beigetretener Computer sendet nichts, bis er den Team-Stand hat", async () => {
  // Wer darf: wer den Plan angelegt hat, ältere Eigentümer, oder nach dem Holen.
  assert.ok(tm.sendenErlaubt({ plan_urheber: true }));
  assert.ok(tm.sendenErlaubt({ eigentuemer: true }));
  assert.ok(tm.sendenErlaubt({ stand_uebernommen_am: "2026-12-04T10:00:00Z" }));
  // Fehlt die Angabe, bleibt es gesperrt (nicht offen).
  for (const t of [null, {}, { plan_urheber: "ja" }, { eigentuemer: false, plan_urheber: false, stand_uebernommen_am: null }]) assert.ok(!tm.sendenErlaubt(t));
  const { aufruf, aufrufe } = attrappe({ plan_teilen: JSON.stringify({ version: 1, konflikt: false }) });
  const neu = beispiel({ plan_urheber: false, eigentuemer: false, stand_uebernommen_am: null, team_schluessel: null });
  await assert.rejects(() => tm.planTeilen(neu, aufruf, "2026-12-04"), /noch nicht bekommen/);
  assert.equal(aufrufe.length, 0, "nichts gesendet – auch kein Ausweis erneuert");
  // Ohne Schlüssel (ältere Verbindung): ehrlich sagen, dass hier nichts mehr ankommt.
  assert.match(tm.zustandText(neu.team, "2026-12-04"), /ohne Team-Schlüssel.*neu einladen/);
  // Mit Schlüssel (frisch beigetreten): der Plan kommt noch.
  assert.match(tm.zustandText({ ...neu.team, team_schluessel: SCHLUESSEL }, "2026-12-04"), /kommt, sobald/);
  // Ohne geteilt_am holt und meldet auch sonst nichts (Berichte, Anfragen).
  assert.equal(neu.team.geteilt_am, null);
});

await test("Beitreten: neue Organisation mit Plan und Schlüssel aus der Einladung", () => {
  const leer = neueOrganisation("Theater Blau", "2026-12-04T10:00:00Z", "0.2.0");
  const versiegelt = { einladung: { plan_id: "plan-team" }, org_name: "Theater Blau", team_schluessel: SCHLUESSEL };
  const d = tm.beigetreteneOrganisation(leer, versiegelt, { adresse: "team.antrag3000.de:8443", geraet_name: "Tablet", ausweis_pem: AUSWEIS }, "2026-12-04");
  assert.equal(d.name, "Theater Blau");
  assert.equal(d.team.plan_id, "plan-team");
  assert.deepEqual(d.team.team_schluessel, SCHLUESSEL);
  assert.equal(d.team.eigentuemer, false);
  assert.equal(d.team.plan_urheber, false);
  assert.ok(!tm.sendenErlaubt(d.team), "darf erst nach dem Holen senden");
  assert.deepEqual(d.termine, [], "die Planung selbst ist leer");
  // Kaputter Schlüssel -> gar keine Organisation.
  assert.throws(() => tm.beigetreteneOrganisation(leer, { ...versiegelt, team_schluessel: { id: "1", wert: "2" } }, { ausweis_pem: AUSWEIS }, "2026-12-04"));
});

await test("Alte Einladungen: aus Antrag ja, alte Dispo-Einladung ohne Schlüssel nein", () => {
  assert.doesNotThrow(() => tm.klartextEinladungPruefen({ typ: "antrag3000-einladung" }));
  assert.throws(() => tm.klartextEinladungPruefen({ plan_id: "plan-abc" }), /neue Einladung/);
});

await test("Team-Schlüssel: nur wer den Plan angelegt hat, legt einen an – nie einen zweiten", async () => {
  const { aufruf, aufrufe } = attrappe({ team_schluessel_neu: SCHLUESSEL });
  // Beigetretener Computer ohne Schlüssel: kein eigener (sonst zwei im Team).
  await assert.rejects(() => tm.schluesselSicherstellen({ plan_urheber: false }, aufruf, async () => {}), /neu einladen/);
  assert.equal(aufrufe.length, 0);
  // Vorhandener bleibt.
  const mit = { plan_urheber: true, team_schluessel: SCHLUESSEL };
  assert.equal(await tm.schluesselSicherstellen(mit, aufruf, async () => assert.fail()), mit);
  // Übernehmen: nur in dieselbe Verbindung, nie über einen vorhandenen.
  const d = beispiel({ team_schluessel: null });
  const neu = { ...d.team, team_schluessel: SCHLUESSEL };
  assert.deepEqual(tm.schluesselUebernehmen(d, neu).team.team_schluessel, SCHLUESSEL);
  assert.equal(tm.schluesselUebernehmen(d, { ...neu, plan_id: "plan-anderer" }), d);
  const schonDa = beispiel({ team_schluessel: { id: "f".repeat(32), wert: "e".repeat(64) } });
  assert.equal(tm.schluesselUebernehmen(schonDa, neu), schonDa);
});

await test("Strg+Z dreht den Team-Schlüssel nicht zurück", () => {
  const vorher = beispiel({ team_schluessel: null });
  const jetzt = beispiel({ team_schluessel: SCHLUESSEL });
  assert.deepEqual(tm.mitAktuellemTeam(vorher, jetzt).team.team_schluessel, SCHLUESSEL);
});

await test("Sende-Sperre gilt für ALLE Wege: neu beigetreten nichts; mit Team-Stand alles außer Zurückziehen; Sperren immer", async () => {
  const wl = await import("../src/lib/weblinks.js");
  const vs = await import("../src/lib/vorschlaege.js");
  const ta = await import("../src/lib/teamabgleich.js");
  const anf = await import("../src/lib/anfragen.js");
  const eingang = await import("../src/lib/berichtEingang.js");
  const { teamServer, computer } = await import("./teamserver.mjs");
  const zaehler = attrappe({
    links_abgleichen: (a) => JSON.stringify({ ergebnisse: a.sperren.map((id) => ({ link_id: id, ergebnis: "ok" })) }),
    anfragen_abgleichen: JSON.stringify({ ergebnisse: [] }),
    meldungen_holen: JSON.stringify({ meldungen: [] }),
    berichte_holen: JSON.stringify({ berichte: [] }),
    vorschlaege_abgleichen: JSON.stringify({ ergebnisse: [] }),
    plan_zurueckziehen: null,
  });
  // c) beigetreten UND Team-Stand schon eingearbeitet: darf seit D3b-5d alles
  // wie der Gründer-Rechner – außer Zurückziehen. Hergestellt über den echten Ablauf, nicht von Hand.
  const server = teamServer();
  const gruenderRechner = computer(server, "A", beispiel());
  assert.equal((await gruenderRechner.abgleichen({ teilen: true })).art, "gesendet");
  const neu = tm.beigetreteneOrganisation(neueOrganisation("Tablet", "2026-12-05T10:00:00Z", "0.2.0"), { einladung: { plan_id: "plan-abc" }, team_schluessel: SCHLUESSEL }, { adresse: "team.antrag3000.de:8443", geraet_name: "Tablet", ausweis_pem: AUSWEIS }, "2026-12-05");
  const beigetreten = computer(server, "B", neu);
  assert.equal((await beigetreten.abgleichen()).art, "aktuell");
  const c = beigetreten.daten;
  assert.ok(tm.sendenErlaubt(c.team) && c.team.geteilt_am && !tm.gruender(c.team), "Ausgangslage c");
  // a) frisch beigetreten (nicht geteilt), b) ältere Verbindung, die schon geteilt hatte, c) siehe oben
  for (const extra of [{}, { geteilt_am: "2026-11-29", version: 3 }, { ...c.team }]) {
    zaehler.aufrufe.length = 0;
    let d = beispiel({ plan_urheber: false, eigentuemer: false, ...extra });
    d.personen.push({ id: "max", rufname: "Max", name: "", abteilungen: [], kontakt: {}, sperrtermine: [], archiviert: false });
    d = wl.linkAnlegen(wl.linkAnlegen(d, "lea", "2026-11-29"), "max", "2026-11-29");
    d = anf.anfrageAnlegen(d, { von_datum: "2027-01-01", bis_datum: "2027-01-31", frist: "2026-12-15", halbtage: false, person_ids: ["lea"], ansprech_id: "" }, "2026-11-29");
    const mitTeamStand = !!extra.stand_uebernommen_am;
    assert.deepEqual([tm.linksNoetig(d), tm.anfragenNoetig(d), tm.mitwirkendeErlaubt(d.team)], Array(3).fill(mitTeamStand));
    if (mitTeamStand) {
      assert.equal((await tm.linksMelden(d, zaehler.aufruf)).gesendet.length, 2);
      assert.equal((await tm.anfragenMelden(d, zaehler.aufruf)).gesendet.length, 1);
      assert.ok(await tm.meldungenHolen(d, zaehler.aufruf));
      assert.equal((await eingang.abholen(d, zaehler.aufruf, async (fn) => fn(d))).neu, 0);
      assert.deepEqual(zaehler.aufrufe.map((a) => a.befehl), ["links_abgleichen", "anfragen_abgleichen", "meldungen_holen", "berichte_holen"]);
      zaehler.aufrufe.length = 0;
    } else {
      // Neuer Link: wird NICHT angemeldet.
      assert.equal(await tm.linksMelden(d, zaehler.aufruf), null);
      assert.equal(await tm.anfragenMelden(d, zaehler.aufruf), null);
      assert.equal(await eingang.abholen(d, zaehler.aufruf, async (fn) => fn(d)), null);
      assert.equal(await tm.meldungenHolen(d, zaehler.aufruf), null);
    }
    const mitVs = vs.vorschlagAnlegen(d, "b", { frist: "2026-12-15", person_ids: ["lea"], ansprech_id: "" }, "2026-11-29");
    const vsGeteilt = { ...mitVs, teamstand: { basis: ta.sendeStand(mitVs), version: mitVs.team.version } };
    assert.equal(await tm.vorschlaegeMelden(mitVs, zaehler.aufruf, "2026-11-29"), null, "noch nicht im Team-Stand");
    if (mitTeamStand) {
      assert.equal((await tm.vorschlaegeMelden(vsGeteilt, zaehler.aufruf, "2026-11-29")).gesendet.length, 1);
      assert.deepEqual(zaehler.aufrufe.splice(0).map((a) => a.befehl), ["vorschlaege_abgleichen"]);
    } else {
      assert.equal(await tm.vorschlaegeMelden(vsGeteilt, zaehler.aufruf, "2026-11-29"), null);
      assert.equal(await tm.vorschlaegeAbgleichen(vsGeteilt, zaehler.aufruf, async (fn) => fn(vsGeteilt), "2026-11-29"), vsGeteilt);
    }
    await assert.rejects(() => tm.planZurueckziehen(d, zaehler.aufruf), /gegründet hat/);
    assert.deepEqual(zaehler.aufrufe, [], "nichts gesendet");
    // Sperren geht immer durch – und beim neuen Computer nur die Sperre.
    if (mitTeamStand) continue;
    d = wl.linkSperren(d, wl.linkVon(d, "max").id, "2026-11-29");
    const r = await tm.linksMelden(d, zaehler.aufruf);
    assert.equal(zaehler.aufrufe.length, 1);
    assert.deepEqual(JSON.parse(zaehler.aufrufe[0].args.meldenJson), []);
    assert.equal(zaehler.aufrufe[0].args.sperren.length, 1);
    assert.deepEqual(r.gesendet.map((g) => g.id), [wl.linkVon(d, "max")?.id ?? d.weblinks.find((l) => l.gesperrt_am).id]);
  }
});

await test("Der Plan geht NUR über planTeilen raus (kein zweiter Weg im Code)", () => {
  const dateien = (ordner) =>
    readdirSync(new URL(ordner, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dateien(`${ordner}${e.name}/`) : /\.(js|svelte)$/.test(e.name) ? [`${ordner}${e.name}`] : [],
    );
  for (const befehl of ["plan_teilen", "plan_holen", "links_abgleichen"]) {
    const treffer = dateien("../src/").filter((p) => readFileSync(new URL(p, import.meta.url), "utf8").includes(befehl));
    assert.deepEqual(treffer, ["../src/lib/team.js"], befehl);
  }
  // Wächter Stufe 2 (CLAUDE.md): Den Klartext des Stufe-2-Pakets baut nur
  // stufen.js, und nur team.js reicht ihn weiter – an plan_teilen, wo Rust
  // ihn verschließt. Kein anderer Weg darf ihn anfassen.
  const wer = (wort) => dateien("../src/").filter((p) => readFileSync(new URL(p, import.meta.url), "utf8").includes(wort)).sort();
  assert.deepEqual(wer("stufe2Paket"), ["../src/lib/stufen.js", "../src/lib/team.js"]);
  assert.deepEqual(wer("stufe2Text"), ["../src/lib/team.js"]);
  assert.deepEqual(wer("stufe2Json"), ["../src/lib/team.js"]);
});

await test("Links melden: nur Fingerabdrücke, Sperren als Kennung, nichts doppelt", async () => {
  const wl = await import("../src/lib/weblinks.js");
  let d = beispiel();
  d.personen.push({ id: "max", rufname: "Max", name: "", abteilungen: [], kontakt: {}, sperrtermine: [], archiviert: false });
  d = wl.linkAnlegen(wl.linkAnlegen(d, "lea", "2026-11-29"), "max", "2026-11-29");
  const lea = wl.linkVon(d, "lea");
  d = wl.linkSperren(d, wl.linkVon(d, "max").id, "2026-11-29");
  const { aufruf, aufrufe } = attrappe({ links_abgleichen: (a) => JSON.stringify({ ergebnisse: [...a.sperren.map((id) => ({ link_id: id, ergebnis: "ok" })), ...JSON.parse(a.meldenJson).map((m) => ({ link_id: m.link_id, ergebnis: "ok" }))] }) });
  const r = await tm.linksMelden(d, aufruf);
  assert.equal(aufrufe.length, 1);
  const args = aufrufe[0].args;
  assert.equal(args.planId, "plan-abc");
  const melden = JSON.parse(args.meldenJson);
  assert.equal(melden.length, 1);
  assert.equal(melden[0].seite_hash, await tm.sha256Hex(lea.seite_schluessel));
  assert.match(melden[0].kalender_hash, /^[0-9a-f]{64}$/);
  const alles = JSON.stringify(args);
  assert.ok(!alles.includes(lea.seite_schluessel) && !alles.includes(lea.kalender_schluessel), "kein Schlüssel im Aufruf");
  assert.equal(args.sperren.length, 1);
  // Übernehmen: danach ist nichts mehr offen – und es wird nicht erneut gesendet.
  const nachher = wl.abgleichAnwenden(d, r.gesendet, r.ergebnisse, "2026-11-29");
  assert.equal(wl.ungemeldet(nachher).length, 0);
  assert.equal(await tm.linksMelden(nachher, aufruf), null);
  assert.equal(aufrufe.length, 1);
  // Ohne Team: nichts.
  const ohne = { ...d };
  delete ohne.team;
  assert.equal(await tm.linksMelden(ohne, aufruf), null);
});

await test("Melden scheitert (offline): die Sperre bleibt sichtbar offen", async () => {
  const wl = await import("../src/lib/weblinks.js");
  let d = wl.linkAnlegen(beispiel(), "lea", "2026-11-29");
  d = wl.linkSperren(d, wl.linkVon(d, "lea").id, "2026-11-29");
  const { aufruf } = attrappe({ links_abgleichen: new Error("Server nicht erreichbar") });
  await assert.rejects(tm.linksMelden(d, aufruf));
  assert.equal(wl.sperreOffen(d).length, 1);
});

await test("Melden + speichern (linksAbgleichen); offline vor dem Trennen bleibt das Hindernis", async () => {
  const wl = await import("../src/lib/weblinks.js");
  let d = wl.linkAnlegen(beispiel(), "lea", "2026-11-29");
  d = wl.linkSperren(d, wl.linkVon(d, "lea").id, "2026-11-29");
  const speichern = async (fn) => (d = fn(d));
  // Offline: wirft, nichts gespeichert, Trennen nur mit „trotzdem“.
  const weg = attrappe({ links_abgleichen: new Error("Server nicht erreichbar") });
  await assert.rejects(tm.linksAbgleichen(d, weg.aufruf, "2026-11-29", speichern));
  assert.notEqual(wl.trennenHindernis(d, false), "");
  // Online: gespeichert, danach kein Hindernis.
  const da = attrappe({ links_abgleichen: (a) => JSON.stringify({ ergebnisse: a.sperren.map((id) => ({ link_id: id, ergebnis: "ok" })) }) });
  const nachher = await tm.linksAbgleichen(d, da.aufruf, "2026-11-29", speichern);
  assert.equal(nachher, d);
  assert.equal(wl.trennenHindernis(d, false), "");
  // Nichts offen: kein Aufruf, Daten unverändert zurück.
  assert.equal(await tm.linksAbgleichen(d, da.aufruf, "2026-11-29", speichern), d);
  assert.equal(da.aufrufe.length, 1);
});

await test("Fingerabdruck wie auf dem Server (SHA-256 von „abc“)", async () => {
  // Dieselbe bekannte Antwort prüft server/api/src/dispo_oeffentlich.rs.
  assert.equal(await tm.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

await test("Anzeige-Text", () => {
  assert.equal(tm.zustandText(null, "2026-11-30"), "Nicht mit einem Team verbunden.");
  assert.match(tm.zustandText(beispiel().team, "2026-11-30"), /Verbunden als „Laptop“\. Plan noch nicht geteilt\./);
  // Beigetreten, Plan gerade nicht da (z. B. zurückgezogen): nicht „noch nicht“.
  const mit = { ...beispiel().team, eigentuemer: false, plan_urheber: false, stand_uebernommen_am: "2026-11-29" };
  assert.ok(tm.sendenErlaubt(mit));
  assert.match(tm.zustandText(mit, "2026-11-30"), /Gerade ist kein Plan geteilt\./);
  assert.match(tm.zustandText(beispiel({ geteilt_am: "2026-11-30" }).team, "2026-11-30"), /automatisch aktuell gehalten/);
  assert.match(tm.zustandText(beispiel({ ausweis_am: "2026-08-01" }).team, "2026-11-30"), /läuft bald ab/);
});

console.log(`  ${n} Tests bestanden.`);
