// Tests für das automatische Senden (src/lib/mitlaufen.js). Start: npm test
// Ohne Netz und ohne echte Wartezeit: Server-Attrappe + falsche Uhr.
import assert from "node:assert/strict";
import * as tm from "../src/lib/team.js";
import { mitlaufen, statusText, zeitText, WARTEN_MS, NOCHMAL_MS } from "../src/lib/mitlaufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("mitlaufen.js");

const HEUTE = "2026-11-30";
const SCHLUESSEL = { id: "0123456789abcdef0123456789abcdef", wert: "ab".repeat(32) };
const AUSWEIS = "-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";

function beispiel(team = {}) {
  const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: {}, sperrtermine: [], archiviert: false }];
  d.termine = [
    { id: "a", art: "probe", titel: "Szene 4", datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "fest", beteiligte: [], hinweis: "", notiz: "", serie: null },
    { id: "b", art: "probe", titel: "Entwurf", datum: "2027-01-13", von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "entwurf", beteiligte: [], hinweis: "", notiz: "", serie: null },
  ];
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: "2026-11-29", plan_id: "plan-abc", version: 1, geteilt_am: "2026-11-29", plan_urheber: true, team_schluessel: SCHLUESSEL, ...team };
  return normalisieren(d);
}

const termin = (d, id, felder) => ({ ...d, termine: d.termine.map((t) => (t.id === id ? { ...t, ...felder } : t)) });

/**
 * Warten, bis die Automatik nichts mehr prüft oder sendet. WARUM nicht nur
 * „ein paar Runden warten“: Der Fingerabdruck (crypto.subtle) braucht echte
 * Zeit – sonst wird der Test zufällig rot.
 */
let jetzigeAutomatik = null;
// Höchstens 300 ms: Manche Tests halten eine Sendung absichtlich fest (Tor).
async function ruhe() {
  for (let i = 0; i < 3; i++) {
    await Promise.race([jetzigeAutomatik?.leerlauf(), new Promise((r) => setTimeout(r, 300))]);
    await new Promise((r) => setImmediate(r));
  }
}

/** Uhr zum Vorspulen: Wecker laufen nur auf Befehl. */
function falscheUhr() {
  let nr = 0;
  const wecker = new Map();
  return {
    setTimeout(fn, ms) {
      wecker.set(++nr, { fn, ms });
      return nr;
    },
    clearTimeout(id) {
      wecker.delete(id);
    },
    offen: () => [...wecker.values()].map((w) => w.ms),
    ids: () => [...wecker.keys()],
    async los() {
      const [id, w] = [...wecker.entries()][0] ?? [];
      if (!id) throw new Error("kein Wecker gestellt");
      wecker.delete(id);
      w.fn();
      await ruhe();
    },
  };
}

/**
 * Aufbau wie in App.svelte: speichern() ändert die Daten und ruft danach
 * pruefen() auf (dort macht das ein $effect bei jeder Änderung).
 * teilenAntwort(args, nr) -> Antwort-Text (oder wirft).
 */
function aufbau(start, teilenAntwort = (args, nr) => JSON.stringify({ version: (args.basisVersion ?? 0) + 1, konflikt: false })) {
  const orgs = { A: start };
  const aufrufe = [];
  const status = {};
  const uhr = falscheUhr();
  let nr = 0;
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    if (befehl === "ausweis_erneuern") return "-----BEGIN CERTIFICATE-----\nNEU\n-----END CERTIFICATE-----\n";
    if (befehl === "plan_teilen") return teilenAntwort(args, ++nr);
    if (befehl === "team_schluessel_neu") return SCHLUESSEL;
    throw new Error("unerwartet: " + befehl);
  };
  let m;
  const speichern = async (id, fn) => {
    if (!orgs[id]) throw new Error("Diese Planung ist nicht mehr geöffnet.");
    orgs[id] = await fn(orgs[id]);
    m.pruefen(id);
    return orgs[id];
  };
  m = mitlaufen({
    lesen: (id) => orgs[id] ?? null,
    speichern,
    aufruf,
    heute: () => HEUTE,
    melden: (id, s) => (status[id] = s),
    uhr,
    jetzt: () => "2026-11-30T21:41:00.000Z",
  });
  jetzigeAutomatik = m;
  /** Eine Änderung wie im Programm: Daten setzen, dann prüfen. */
  const aendern = async (fn) => {
    orgs.A = fn(orgs.A);
    m.pruefen("A");
    await ruhe();
  };
  const teilenAufrufe = () => aufrufe.filter((a) => a.befehl === "plan_teilen");
  return { orgs, aufrufe, status, uhr, m, aendern, teilenAufrufe };
}

await test("Darf nicht senden (beigetreten, Team-Stand fehlt): still, nichts geht raus", async () => {
  const a = aufbau(beispiel({ plan_urheber: false, eigentuemer: false }));
  a.m.pruefen("A");
  await ruhe();
  assert.deepEqual(a.uhr.offen(), []);
  assert.equal(a.status.A ?? null, null, "keine Fehler-Anzeige");
  assert.equal(a.aufrufe.length, 0);
  assert.equal(statusText(null, a.orgs.A.team, "2026-12-04"), "");
});

await test("Nicht geteilt: nichts geht raus, keine Anzeige", async () => {
  const a = aufbau(beispiel({ geteilt_am: null, version: null }));
  a.m.pruefen("A");
  await ruhe();
  assert.deepEqual(a.uhr.offen(), []);
  assert.equal(a.status.A, null);
  assert.equal(a.aufrufe.length, 0);
});

await test("Geteilt + Paket neu: nach 10 Sekunden genau eine Sendung, danach ist Ruhe", async () => {
  const a = aufbau(beispiel());
  a.m.pruefen("A");
  await ruhe();
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS]);
  assert.equal(a.status.A.art, "wartet");
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 1);
  assert.equal(a.teilenAufrufe()[0].args.basisVersion, 1);
  const team = a.orgs.A.team;
  assert.equal(team.version, 2);
  assert.equal(team.geteilt_stand, await tm.paketStand(a.orgs.A));
  assert.equal(team.gesendet_um, "2026-11-30T21:41:00.000Z");
  assert.deepEqual(a.status.A, { art: "aktuell", um: "2026-11-30T21:41:00.000Z" });
  assert.deepEqual(a.uhr.offen(), [], "kein neuer Wecker nach dem eigenen Speichern");
});

/** Ein Aufbau, der schon einmal gesendet hat (Server und Computer gleich). */
async function aufbauAktuell(team = {}, antwort) {
  const d = beispiel(team);
  d.team.geteilt_stand = await tm.paketStand(d);
  return aufbau(d, antwort);
}

await test("Nur Stufe 1 geändert (interne Notiz, Honorar): nichts wird gesendet", async () => {
  const a = await aufbauAktuell();
  await a.aendern((d) => termin(d, "a", { notiz: "nur intern" }));
  await a.aendern((d) => ({ ...d, honorare: [{ id: "h", person_id: "x", posten: [], notiz: "geheim" }] }));
  assert.deepEqual(a.uhr.offen(), []);
  assert.equal(a.status.A.art, "aktuell");
  assert.equal(a.aufrufe.length, 0);
});

await test("Entwurf oder Kontakt geändert (Stufe 2): wird verschlossen mitgesendet", async () => {
  for (const aenderung of [(d) => termin(d, "b", { titel: "Entwurf geändert" }), (d) => ({ ...d, personen: d.personen.map((p) => ({ ...p, kontakt: { telefon: "0170" } })) })]) {
    const a = await aufbauAktuell();
    await a.aendern(aenderung);
    assert.deepEqual(a.uhr.offen(), [WARTEN_MS]);
    await a.uhr.los();
    assert.equal(a.teilenAufrufe().length, 1);
    const args = a.teilenAufrufe()[0].args;
    assert.equal(JSON.parse(args.stufe2Json).format, "dispo-stufe2");
    assert.deepEqual(args.teamSchluessel, SCHLUESSEL);
  }
});

await test("Gründer-Rechner von vor D3b (ohne Schlüssel): Schlüssel ist gespeichert, BEVOR gesendet wird – und bleibt", async () => {
  const a = aufbau(beispiel({ team_schluessel: null }));
  let beimSenden = "nicht gesendet";
  const alt = a.aufrufe.push.bind(a.aufrufe);
  a.aufrufe.push = (e) => {
    if (e.befehl === "plan_teilen") beimSenden = a.orgs.A.team.team_schluessel;
    return alt(e);
  };
  a.m.pruefen("A");
  await ruhe();
  await a.uhr.los();
  assert.deepEqual(a.aufrufe.map((x) => x.befehl), ["team_schluessel_neu", "plan_teilen"]);
  assert.deepEqual(beimSenden, SCHLUESSEL, "schon im Tresor, als gesendet wurde");
  assert.deepEqual(a.orgs.A.team.team_schluessel, SCHLUESSEL, "nach dem Speichern der Sendung noch da");
  assert.equal(a.orgs.A.team.version, 2);
});

await test("Fünf Änderungen hintereinander: eine Sendung mit dem letzten Stand", async () => {
  const a = await aufbauAktuell();
  for (const zeit of ["11:00", "12:00", "13:00", "14:00", "15:00"]) await a.aendern((d) => termin(d, "a", { von: zeit }));
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS], "immer nur ein Wecker");
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 1);
  assert.equal(JSON.parse(a.teilenAufrufe()[0].args.paketJson).termine[0].von, "15:00");
});

await test("Nicht-Teilbares während des Wartens verschiebt den Wecker NICHT", async () => {
  const a = await aufbauAktuell();
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  const vorher = a.uhr.ids();
  await a.aendern((d) => termin(d, "a", { notiz: "x" }));
  await a.aendern((d) => termin(d, "a", { notiz: "y" }));
  assert.deepEqual(a.uhr.ids(), vorher);
});

await test("Änderung während einer Sendung: danach genau eine weitere", async () => {
  let freigeben;
  const tor = new Promise((r) => (freigeben = r));
  const a = await aufbauAktuell({}, async (args, nr) => {
    if (nr === 1) await tor;
    return JSON.stringify({ version: (args.basisVersion ?? 0) + 1, konflikt: false });
  });
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los(); // Sendung 1 hängt am Tor
  assert.equal(a.status.A.art, "sendet");
  await a.aendern((d) => termin(d, "a", { von: "12:00" }));
  await a.aendern((d) => termin(d, "a", { von: "13:00" }));
  assert.deepEqual(a.uhr.offen(), [], "während der Sendung kein zweiter Wecker");
  freigeben();
  await ruhe();
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS], "eine Nachprüfung");
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 2);
  assert.equal(JSON.parse(a.teilenAufrufe()[1].args.paketJson).termine[0].von, "13:00");
  assert.equal(a.orgs.A.team.version, 3);
  assert.deepEqual(a.uhr.offen(), []);
});

await test("Konflikt: automatisch NIE überschreiben, anhalten; „Jetzt senden“ überschreibt", async () => {
  const a = await aufbauAktuell({}, (args) => JSON.stringify(args.basisVersion === 1 ? { version: 7, konflikt: true } : { version: 8, konflikt: false }));
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 1, "kein zweiter Versuch mit der Server-Version");
  assert.equal(a.status.A.art, "konflikt");
  assert.equal(a.orgs.A.team.version, 1, "nichts übernommen");
  await a.aendern((d) => termin(d, "a", { von: "12:00" }));
  assert.deepEqual(a.uhr.offen(), [], "angehalten: weitere Änderungen senden nichts");
  const erg = await a.m.teilen("A");
  await ruhe();
  assert.equal(erg.ueberschrieben, true);
  assert.deepEqual(a.teilenAufrufe().map((x) => x.args.basisVersion), [1, 1, 7]);
  assert.equal(a.orgs.A.team.version, 8);
  assert.equal(a.status.A.art, "aktuell");
  await a.aendern((d) => termin(d, "a", { von: "13:00" }));
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS], "danach läuft es wieder automatisch");
});

await test("Zurückziehen, während eine Sendung wartet: es geht nichts mehr raus", async () => {
  const a = await aufbauAktuell();
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.m.anhalten("A");
  assert.deepEqual(a.uhr.offen(), []);
  await a.aendern((d) => ({ ...d, team: { ...d.team, version: null, geteilt_am: null } }));
  assert.equal(a.status.A, null);
  assert.equal(a.aufrufe.length, 0);

  // Auch ohne anhalten: Feuert ein alter Wecker nach dem Zurückziehen, sendet er nicht.
  const b = await aufbauAktuell();
  await b.aendern((d) => termin(d, "a", { von: "11:00" }));
  b.orgs.A = { ...b.orgs.A, team: { ...b.orgs.A.team, geteilt_am: null } };
  await b.uhr.los();
  assert.equal(b.aufrufe.length, 0);
});

await test("Getrennt während der Sendung: die Verbindung wird nicht wiederbelebt", async () => {
  let freigeben;
  const tor = new Promise((r) => (freigeben = r));
  const a = await aufbauAktuell({}, async (args) => {
    await tor;
    return JSON.stringify({ version: 2, konflikt: false });
  });
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  const { team, ...ohne } = a.orgs.A;
  a.orgs.A = ohne;
  freigeben();
  await ruhe();
  assert.equal(a.orgs.A.team, undefined);
  assert.deepEqual(a.uhr.offen(), []);
});

await test("Strg+Z: zurück auf einen älteren Stand wird gesendet, zurück auf den gesendeten nicht", async () => {
  const a = await aufbauAktuell();
  const alt = a.orgs.A;
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 1);
  // Strg+Z: Plan zurück, Team bleibt (wie App.svelte mit mitAktuellemTeam).
  await a.aendern((d) => tm.mitAktuellemTeam(alt, d));
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 2);
  assert.equal(JSON.parse(a.teilenAufrufe()[1].args.paketJson).termine[0].von, "10:00");

  // Geändert und vor Ablauf der 10 Sekunden zurückgenommen: nichts senden.
  const b = await aufbauAktuell();
  const vorher = b.orgs.A;
  await b.aendern((d) => termin(d, "a", { von: "11:00" }));
  b.orgs.A = tm.mitAktuellemTeam(vorher, b.orgs.A); // ohne pruefen: der Wecker läuft noch
  await b.uhr.los();
  assert.equal(b.aufrufe.length, 0);
  assert.equal(b.status.A.art, "aktuell");
});

await test("Gesperrt: nichts wird gesendet, alle Wecker sind aus", async () => {
  const a = await aufbauAktuell();
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.m.alleAnhalten();
  assert.deepEqual(a.uhr.offen(), []);
  delete a.orgs.A; // Tresor zu
  a.m.pruefen("A");
  await ruhe();
  assert.equal(a.aufrufe.length, 0);
});

await test("Offline: wachsende Pausen, Änderungen verkürzen sie nicht; danach wieder normal", async () => {
  let klappt = false;
  const a = await aufbauAktuell({}, (args) => {
    if (!klappt) throw new Error("Server nicht erreichbar");
    return JSON.stringify({ version: 2, konflikt: false });
  });
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  assert.equal(a.status.A.art, "fehler");
  assert.match(statusText(a.status.A, a.orgs.A.team, HEUTE), /Server nicht erreichbar/);
  assert.deepEqual(a.uhr.offen(), [NOCHMAL_MS[0]]);
  await a.aendern((d) => termin(d, "a", { von: "12:00" }));
  assert.deepEqual(a.uhr.offen(), [NOCHMAL_MS[0]], "Änderung stellt den Wecker nicht vor");
  await a.uhr.los();
  assert.deepEqual(a.uhr.offen(), [NOCHMAL_MS[1]]);
  for (let i = 0; i < 4; i++) await a.uhr.los();
  assert.deepEqual(a.uhr.offen(), [NOCHMAL_MS.at(-1)], "höchstens alle 10 Minuten");
  klappt = true;
  await a.uhr.los();
  assert.equal(a.status.A.art, "aktuell");
  assert.deepEqual(a.uhr.offen(), []);
  await a.aendern((d) => termin(d, "a", { von: "13:00" }));
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS], "wieder der normale Abstand");
});

await test("Alter Ausweis: wird beim automatischen Senden erneuert und sofort gemerkt", async () => {
  const a = await aufbauAktuell({ ausweis_am: "2026-10-01" });
  a.m.pruefen("A");
  await ruhe();
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS], "auch ohne Änderung: Erneuern fällig");
  await a.uhr.los();
  assert.deepEqual(a.aufrufe.map((x) => x.befehl), ["ausweis_erneuern", "plan_teilen"]);
  assert.match(a.orgs.A.team.ausweis_pem, /NEU/);
  assert.equal(a.orgs.A.team.ausweis_am, HEUTE);
  assert.deepEqual(a.uhr.offen(), []);
});

await test("Erstes „Plan teilen“ von Hand schaltet das Mitlaufen ein", async () => {
  const a = aufbau(beispiel({ geteilt_am: null, version: null }));
  const erg = await a.m.teilen("A");
  await ruhe();
  assert.equal(erg.ueberschrieben, false);
  assert.equal(a.orgs.A.team.geteilt_am, HEUTE);
  assert.equal(a.status.A.art, "aktuell");
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS]);
});

await test("„Jetzt senden“ wartet eine laufende Sendung ab und schaltet den Wecker aus", async () => {
  let freigeben;
  const tor = new Promise((r) => (freigeben = r));
  const a = await aufbauAktuell({}, async (args, nr) => {
    if (nr === 1) await tor;
    return JSON.stringify({ version: (args.basisVersion ?? 0) + 1, konflikt: false });
  });
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  const hand = a.m.teilen("A");
  freigeben();
  await hand;
  await ruhe();
  assert.deepEqual(a.teilenAufrufe().map((x) => x.args.basisVersion), [1, 2], "nacheinander, nicht gleichzeitig");
  assert.deepEqual(a.uhr.offen(), []);
});

await test("Festhalten (Zurückziehen läuft): Speichern stellt keinen Wecker, erst nach dem Freigeben", async () => {
  const a = await aufbauAktuell();
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  const freigeben = await a.m.anhalten("A");
  assert.deepEqual(a.uhr.offen(), []);
  // Während des Zurückziehens wird gespeichert (abgeholte Antworten) – und das Paket ist neu:
  await a.aendern((d) => termin(d, "a", { von: "12:00" }));
  assert.deepEqual(a.uhr.offen(), [], "festgehalten: kein Wecker");
  assert.equal(a.aufrufe.length, 0);
  freigeben();
  await ruhe();
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS], "nach dem Freigeben (Zurückziehen fehlgeschlagen): wieder normal");
  freigeben(); // zweimal freigeben schadet nicht
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 1);

  // Freigeben nach erfolgreichem Zurückziehen: nichts geht raus.
  const b = await aufbauAktuell();
  await b.aendern((d) => termin(d, "a", { von: "11:00" }));
  const frei = await b.m.anhalten("A");
  b.orgs.A = { ...b.orgs.A, team: { ...b.orgs.A.team, version: null, geteilt_am: null } };
  frei();
  await ruhe();
  assert.deepEqual(b.uhr.offen(), []);
  assert.equal(b.aufrufe.length, 0);
});

await test("Konflikt hält immer an – auch wenn die offene Stufe 3 gleich aussieht (Stufe 2 ist verschlossen)", async () => {
  // Früher: gleiche Stufe 3 = kein Konflikt. Seit D3b-3 nicht mehr – der
  // verschlossene Block lässt sich nicht vergleichen. Schritt 4 holt dann ab.
  const a = await aufbauAktuell({}, (args) => JSON.stringify({ version: 4, konflikt: true, aktuell: JSON.parse(args.paketJson) }));
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 1, "nicht überschrieben");
  assert.equal(a.status.A.art, "konflikt");
  assert.equal(a.orgs.A.team.version, 1, "Nummer bleibt");
});

await test("„Plan teilen“ liefert den gespeicherten Stand mit (für Links und Anfragen danach)", async () => {
  const a = aufbau(beispiel({ geteilt_am: null, version: null }));
  const erg = await a.m.teilen("A");
  assert.equal(erg.daten, a.orgs.A);
  assert.equal(erg.daten.team.geteilt_am, HEUTE);
});

await test("Anzeige: Uhrzeit, Datum und Sätze", () => {
  const iso = new Date(2026, 10, 30, 9, 5).toISOString();
  assert.equal(zeitText(iso, "2026-11-30"), "um 09:05 Uhr");
  assert.equal(zeitText(iso, "2026-12-01"), "am 30.11. um 09:05 Uhr");
  assert.equal(zeitText("kaputt", HEUTE), "");
  const team = { ausweis_pem: AUSWEIS, geteilt_am: "2026-11-30", gesendet_um: iso, plan_urheber: true };
  assert.equal(statusText(null, team, "2026-11-30"), "Plan zuletzt gesendet um 09:05 Uhr.");
  assert.equal(statusText({ art: "aktuell" }, { ...team, gesendet_um: undefined }, HEUTE), "Plan zuletzt geteilt am 30.11.2026.");
  assert.match(statusText({ art: "wartet" }, team, HEUTE), /in wenigen Sekunden/);
  assert.match(statusText({ art: "konflikt" }, team, HEUTE), /Jetzt senden/);
  assert.equal(statusText({ art: "wartet" }, { ...team, geteilt_am: null }, HEUTE), "", "nicht geteilt: kein Satz");
});

console.log(`  ${n} Tests bestanden.`);
