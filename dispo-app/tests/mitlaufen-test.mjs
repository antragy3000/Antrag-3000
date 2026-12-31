// Tests für das automatische Senden (src/lib/mitlaufen.js). Start: npm test
// Ohne Netz und ohne echte Wartezeit: Server-Attrappe + falsche Uhr.
import assert from "node:assert/strict";
import * as tm from "../src/lib/team.js";
import * as st from "../src/lib/stufen.js";
import * as ta from "../src/lib/teamabgleich.js";
import { mitlaufen, statusText, kopfStatus, zeitText, holenAktiv, WARTEN_MS, NOCHMAL_MS } from "../src/lib/mitlaufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import * as vs from "../src/lib/vorschlaege.js";
import * as anf from "../src/lib/anfragen.js";
import * as bn from "../src/lib/benachrichtigung.js";
import * as wl from "../src/lib/weblinks.js";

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

/** Server-Stand aus den Daten eines Rechners (wie nach dessen Sendung). */
const serverAus = (d, version) => ({ version, p3: JSON.parse(JSON.stringify(st.stufe3Paket(d))), p2: JSON.parse(JSON.stringify(st.stufe2Paket(d))) });

/**
 * Aufbau wie in App.svelte: speichern() ändert die Daten und ruft danach
 * pruefen() auf (dort macht das ein $effect bei jeder Änderung).
 * teilenAntwort(args, nr) -> Antwort-Text (oder wirft). Angenommenes merkt
 * sich die Attrappe als Server-Stand; plan_holen und plan_abfragen liefern
 * ihn. Startet der Rechner mit einer Version, liegt genau sein Stand auf dem
 * Server und ist auch seine Basis (abgeglichen).
 */
function aufbau(start, teilenAntwort = (args, nr) => JSON.stringify({ version: (args.basisVersion ?? 0) + 1, konflikt: false }), { holen, sonst, neues } = {}) {
  if (Number.isInteger(start.team?.version) && !start.teamstand) start = { ...start, teamstand: { basis: ta.sendeStand(start), version: start.team.version } };
  const orgs = { A: start };
  const aufrufe = [];
  const status = {};
  const gemeldet = []; // Benachrichtigungen (Push A2): [id, zaehlung]
  const uhr = falscheUhr();
  const srv = { stand: Number.isInteger(start.team?.version) ? serverAus(start, start.team.version) : null };
  let nr = 0;
  const aufruf = async (befehl, args) => {
    aufrufe.push({ befehl, args });
    if (befehl === "ausweis_erneuern") return "-----BEGIN CERTIFICATE-----\nNEU\n-----END CERTIFICATE-----\n";
    if (befehl === "plan_teilen") {
      const text = await teilenAntwort(args, ++nr);
      const a = JSON.parse(text);
      if (!a.konflikt) srv.stand = { version: a.version, p3: JSON.parse(args.paketJson), p2: JSON.parse(args.stufe2Json) };
      return text;
    }
    if (befehl === "plan_holen") {
      if (holen) return holen(args);
      return srv.stand ? { art: "geoeffnet", version: srv.stand.version, stufe3: srv.stand.p3, stufe2: srv.stand.p2 } : { art: "nichts" };
    }
    if (befehl === "plan_abfragen") return srv.stand?.version ?? null;
    if (befehl === "team_schluessel_neu") return SCHLUESSEL;
    if (sonst) return sonst(befehl, args);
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
    neues: (id, z) => {
      gemeldet.push([id, z]);
      if (neues) return neues(id, z);
    },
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
  /** Was ins Netz ging, ohne das Holen (das vor jedem Senden kommt). */
  const befehle = () => aufrufe.map((x) => x.befehl).filter((b) => b !== "plan_holen");
  return { orgs, aufrufe, status, uhr, m, aendern, teilenAufrufe, befehle, srv, gemeldet };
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
  assert.deepEqual(a.befehle(), ["team_schluessel_neu", "plan_teilen"]);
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

await test("Konflikt: NIE überschreiben – neu holen, einarbeiten (auch Gelöschtes), dann senden", async () => {
  let a;
  a = await aufbauAktuell({}, (args, nr) => {
    if (nr === 1) {
      // Ein anderer Planungsrechner hat inzwischen gesendet: Termin c neu, Entwurf b gelöscht.
      const anderer = { ...beispiel(), termine: [...beispiel().termine.filter((t) => t.id !== "b"), { ...beispiel().termine[0], id: "c", titel: "Von B" }] };
      a.srv.stand = serverAus(anderer, 7);
      return JSON.stringify({ version: 7, konflikt: true });
    }
    return JSON.stringify({ version: args.basisVersion + 1, konflikt: false });
  });
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  assert.deepEqual(a.teilenAufrufe().map((x) => x.args.basisVersion), [1, 7], "zweiter Versuch erst nach neuem Holen");
  assert.equal(a.orgs.A.team.version, 8);
  assert.equal(a.orgs.A.termine.find((t) => t.id === "a").von, "11:00", "eigene Änderung bleibt");
  assert.ok(a.orgs.A.termine.find((t) => t.id === "c"), "Neues vom Team ist da");
  assert.equal(a.orgs.A.termine.find((t) => t.id === "b"), undefined, "Gelöschtes vom Team bleibt weg");
  assert.equal(a.status.A.art, "aktuell");
  assert.deepEqual(a.uhr.offen(), []);
  assert.ok(ta.teamstandVon(a.orgs.A).hinweise.length > 0, "Karte „Änderungen vom Team“ hat etwas");
});

await test("Dauernd Konflikt: höchstens RUNDEN_MAX Versuche, dann später wieder – auch „Senden und holen“ überschreibt nicht", async () => {
  let a;
  a = await aufbauAktuell({}, () => {
    a.srv.stand = serverAus(beispiel(), a.srv.stand.version + 1); // jemand war wieder schneller
    return JSON.stringify({ version: a.srv.stand.version, konflikt: true });
  });
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, tm.RUNDEN_MAX);
  assert.equal(a.status.A.art, "konflikt");
  assert.match(statusText(a.status.A, a.orgs.A.team, HEUTE), /überschrieben wird nichts/);
  assert.deepEqual(a.uhr.offen(), [NOCHMAL_MS[0]], "später wieder, nicht in einer Schleife");
  const vorher = a.teilenAufrufe().length;
  const erg = await a.m.teilen("A");
  assert.equal(erg.art, "konflikt");
  assert.equal(a.teilenAufrufe().length - vorher, tm.RUNDEN_MAX);
  assert.ok(a.teilenAufrufe().every((x, i) => i === 0 || x.args.basisVersion > 1), "immer auf dem zuletzt geholten Stand");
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
  await a.aendern((d) => ta.mitAktuellemTeamstand(tm.mitAktuellemTeam(alt, d), d)); // wie App.svelte: Team UND Team-Stand bleiben
  await a.uhr.los();
  assert.equal(a.teilenAufrufe().length, 2);
  assert.equal(JSON.parse(a.teilenAufrufe()[1].args.paketJson).termine[0].von, "10:00");

  // Geändert und vor Ablauf der 10 Sekunden zurückgenommen: nichts senden.
  const b = await aufbauAktuell();
  const vorher = b.orgs.A;
  await b.aendern((d) => termin(d, "a", { von: "11:00" }));
  b.orgs.A = ta.mitAktuellemTeamstand(tm.mitAktuellemTeam(vorher, b.orgs.A), b.orgs.A); // ohne pruefen: der Wecker läuft noch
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
  assert.deepEqual(a.befehle(), ["ausweis_erneuern", "plan_teilen"]);
  assert.match(a.orgs.A.team.ausweis_pem, /NEU/);
  assert.equal(a.orgs.A.team.ausweis_am, HEUTE);
  assert.deepEqual(a.uhr.offen(), []);
});

await test("Erstes „Plan teilen“ von Hand schaltet das Mitlaufen ein", async () => {
  const a = aufbau(beispiel({ geteilt_am: null, version: null }));
  const erg = await a.m.teilen("A");
  await ruhe();
  assert.equal(erg.art, "gesendet");
  assert.equal(a.teilenAufrufe()[0].args.basisVersion, null, "Plan neu angelegt");
  assert.equal(a.orgs.A.team.geteilt_am, HEUTE);
  assert.equal(a.status.A.art, "aktuell");
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS]);
});

await test("„Senden und holen“ wartet eine laufende Sendung ab und schaltet den Wecker aus", async () => {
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
  assert.deepEqual(a.teilenAufrufe().map((x) => x.args.basisVersion), [1], "nacheinander; danach war nichts mehr zu senden");
  assert.equal((await hand).art, "aktuell");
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

await test("„Plan teilen“ liefert den gespeicherten Stand mit (für Links und Anfragen danach)", async () => {
  const a = aufbau(beispiel({ geteilt_am: null, version: null }));
  const erg = await a.m.teilen("A");
  assert.equal(erg.daten, a.orgs.A);
  assert.equal(erg.daten.team.geteilt_am, HEUTE);
});

/** Ein beigetretener Rechner (leer, eigener Name, noch ohne Team-Stand). */
function beigetreten() {
  const leer = neueOrganisation("Tablet-Bühne", "2026-11-30T10:00:00.000Z", "0.2.0");
  return tm.beigetreteneOrganisation(leer, { einladung: { plan_id: "plan-abc" }, team_schluessel: SCHLUESSEL }, { adresse: "team.antrag3000.de:8443", geraet_name: "Tablet", ausweis_pem: AUSWEIS }, HEUTE);
}

await test("Wer fragt nach (holenAktiv): geteilt immer, beigetreten auch vorher, Gründer vor dem Teilen nicht", () => {
  assert.ok(holenAktiv(beispiel().team));
  assert.ok(!holenAktiv(beispiel({ geteilt_am: null, version: null }).team), "Gründer, noch nicht geteilt");
  assert.ok(holenAktiv(beigetreten().team), "beigetreten, wartet auf den ersten Stand");
  assert.ok(!holenAktiv({ ...beigetreten().team, team_schluessel: null }), "ohne Schlüssel lässt sich nichts öffnen");
  assert.ok(!holenAktiv(null));
});

await test("Takt (abfragen): Nummer vom alten Team gemerkt = trotzdem holen, danach nur noch nachfragen", async () => {
  const a = await aufbauAktuell();
  a.orgs.A = { ...a.orgs.A, teamstand: { ...a.orgs.A.teamstand, version: 50 } };
  a.m.abfragen("A");
  await ruhe();
  assert.ok(a.aufrufe.some((x) => x.befehl === "plan_holen"), "kleinere Nummer als gemerkt wird geholt");
  assert.equal(a.orgs.A.teamstand.version, 1);
  const n = a.aufrufe.filter((x) => x.befehl === "plan_holen").length;
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.aufrufe.filter((x) => x.befehl === "plan_holen").length, n, "kein Dauer-Holen");
});

await test("Getrennt oder neu verbunden: TeamVerbindung.svelte vergisst den Stand des alten Teams", async () => {
  const quelle = await (await import("node:fs/promises")).readFile(new URL("../src/lib/TeamVerbindung.svelte", import.meta.url), "utf8");
  assert.match(quelle.slice(quelle.indexOf("const verbindungSetzen"), quelle.indexOf("function oeffnen")), /teamstandVergessen\(/);
});

await test("Takt (abfragen): gleiche Nummer = nur nachfragen; neuere = holen + einarbeiten; keine Wecker", async () => {
  const a = await aufbauAktuell();
  a.m.abfragen("A");
  await ruhe();
  assert.deepEqual(a.aufrufe.map((x) => x.befehl), ["plan_abfragen"], "der große Stand wird nicht geholt");
  // Ein anderer Rechner sendet: Termin c neu.
  a.srv.stand = serverAus({ ...beispiel(), termine: [...beispiel().termine, { ...beispiel().termine[0], id: "c", titel: "Von B" }] }, 2);
  a.m.abfragen("A");
  await ruhe();
  assert.deepEqual(a.aufrufe.map((x) => x.befehl), ["plan_abfragen", "plan_abfragen", "plan_holen"]);
  assert.ok(a.orgs.A.termine.find((t) => t.id === "c"), "eingearbeitet");
  assert.equal(a.orgs.A.team.version, 2);
  assert.equal(a.teilenAufrufe().length, 0, "nichts Eigenes – nichts gesendet");
  assert.deepEqual(a.uhr.offen(), [], "der Takt benutzt die Uhr des Mitlaufens nicht");
  assert.equal(a.status.A.art, "aktuell");
  // Offline: still, kein Fehler, kein Wecker.
  const b = await aufbauAktuell();
  const echt = b.aufrufe.push.bind(b.aufrufe);
  b.aufrufe.push = (e) => {
    echt(e);
    if (e.befehl === "plan_abfragen") throw new Error("Server nicht erreichbar");
  };
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.uhr.offen(), []);
  assert.equal(b.status.A ?? null, null);
});

await test("Takt mit eigener Änderung: sendet gleich mit (auf dem neuen Stand)", async () => {
  const a = await aufbauAktuell();
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  assert.deepEqual(a.uhr.offen(), [WARTEN_MS]);
  a.srv.stand = serverAus(termin(beispiel(), "b", { titel: "Entwurf von B" }), 2);
  a.m.abfragen("A");
  await ruhe();
  assert.deepEqual(a.teilenAufrufe().map((x) => x.args.basisVersion), [2]);
  assert.equal(a.orgs.A.termine.find((t) => t.id === "b").titel, "Entwurf von B");
  assert.deepEqual(a.uhr.offen(), []);
});

await test("Beigetreten: der Takt holt den ersten Stand, danach läuft das Mitlaufen – ohne Hin und Her", async () => {
  const a = aufbau(beigetreten());
  a.m.pruefen("A");
  await ruhe();
  assert.equal(a.aufrufe.length, 0);
  a.m.abfragen("A");
  await ruhe();
  assert.deepEqual(a.aufrufe.map((x) => x.befehl), ["plan_abfragen"], "noch kein Plan auf dem Server");
  a.srv.stand = serverAus(beispiel(), 3);
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.orgs.A.termine.length, 2, "Plan angekommen");
  assert.ok(tm.sendenErlaubt(a.orgs.A.team) && a.orgs.A.team.geteilt_am);
  assert.equal(a.teilenAufrufe().length, 0, "anderer Name allein ist keine Änderung");
  assert.deepEqual(a.uhr.offen(), []);
  await a.aendern((d) => termin(d, "a", { von: "08:00" }));
  await a.uhr.los();
  assert.deepEqual(a.teilenAufrufe().map((x) => x.args.basisVersion), [3]);
});

await test("Zurückgezogen: der Takt merkt es – Hinweis bleibt stehen, nichts wird mehr gesendet", async () => {
  const a = await aufbauAktuell();
  a.srv.stand = null; // der Gründer-Rechner hat zurückgezogen
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.orgs.A.team.geteilt_am, null);
  assert.equal(a.orgs.A.team.version, null);
  assert.equal(a.status.A.art, "zurueckgezogen");
  assert.match(statusText(a.status.A, a.orgs.A.team, HEUTE), /zurückgezogen/);
  await a.aendern((d) => termin(d, "a", { von: "11:00" }));
  assert.deepEqual(a.uhr.offen(), []);
  assert.equal(a.status.A.art, "zurueckgezogen", "Hinweis bleibt nach einer Änderung");
  assert.equal(a.teilenAufrufe().length, 0);
  // Danach fragt der Gründer-Rechner nicht weiter (nicht geteilt).
  const vorher = a.aufrufe.length;
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.aufrufe.length, vorher);
});

await test("Beigetreten + zurückgezogen: Hinweis, weiter nachfragen, neu geteilt -> wieder da; nie selbst gesendet", async () => {
  const a = aufbau(beigetreten());
  a.srv.stand = serverAus(beispiel(), 3);
  a.m.abfragen("A");
  await ruhe();
  assert.ok(a.orgs.A.team.geteilt_am);
  a.srv.stand = null; // der Gründer-Rechner zieht zurück
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.status.A.art, "zurueckgezogen");
  assert.equal(a.orgs.A.team.geteilt_am, null);
  const vorher = a.aufrufe.filter((x) => x.befehl === "plan_abfragen").length;
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.aufrufe.filter((x) => x.befehl === "plan_abfragen").length, vorher + 1, "fragt weiter nach");
  assert.equal(a.status.A.art, "zurueckgezogen", "Hinweis bleibt");
  // Neu geteilt (Server zählt weiter), mit einer Änderung.
  a.srv.stand = serverAus(termin(beispiel(), "a", { titel: "Neu geteilt" }), 5);
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.orgs.A.termine.find((t) => t.id === "a").titel, "Neu geteilt");
  assert.ok(a.orgs.A.team.geteilt_am);
  assert.equal(a.status.A.art, "aktuell");
  assert.equal(a.teilenAufrufe().length, 0, "der beigetretene Rechner hat nie selbst gesendet");
});

await test("„Nach Plan suchen“: nichts da -> kein_plan und Hinweis bleibt; wieder geteilt -> sofort da, nie selbst angelegt", async () => {
  const a = aufbau(beigetreten());
  a.srv.stand = null;
  assert.equal((await a.m.suchen("A")).art, "kein_plan", "noch nie geteilt");
  assert.equal(a.orgs.A.team.geteilt_am ?? null, null);
  a.srv.stand = serverAus(beispiel(), 3);
  assert.equal((await a.m.suchen("A")).art, "aktuell");
  await ruhe();
  assert.ok(a.orgs.A.team.geteilt_am, "erster Plan übernommen");
  a.srv.stand = null; // der Gründer-Rechner zieht zurück
  a.m.abfragen("A");
  await ruhe();
  assert.equal((await a.m.suchen("A")).art, "kein_plan");
  assert.equal(a.status.A.art, "zurueckgezogen", "Hinweis bleibt");
  a.srv.stand = serverAus(termin(beispiel(), "a", { titel: "Neu geteilt" }), 5);
  assert.equal((await a.m.suchen("A")).art, "aktuell");
  await ruhe();
  assert.equal(a.orgs.A.termine.find((t) => t.id === "a").titel, "Neu geteilt");
  assert.equal(a.status.A.art, "aktuell");
  assert.equal(a.teilenAufrufe().length, 0, "Suchen legt nie einen Plan an");
});

await test("„Nach Plan suchen“: offline kommt der Fehler beim Knopf an; festgehalten passiert nichts", async () => {
  const a = aufbau(beigetreten(), undefined, { holen: async () => { throw new Error("offline"); } });
  await assert.rejects(a.m.suchen("A"), /offline/);
  assert.deepEqual(a.uhr.offen(), [], "ohne geteilten Plan kein Wecker");
  const frei = await a.m.anhalten("A");
  assert.equal(await a.m.suchen("A"), null);
  frei();
});

await test("Festgehalten: der Takt holt nichts", async () => {
  const a = await aufbauAktuell();
  const frei = await a.m.anhalten("A");
  a.srv.stand = serverAus(beispiel(), 5);
  a.m.abfragen("A");
  await ruhe();
  assert.equal(a.aufrufe.length, 0);
  frei();
});

await test("Nicht zu öffnen: angehalten, Änderungen senden nichts; neuer Server-Stand beim Takt -> neuer Versuch", async () => {
  let kaputt = true;
  const a = await aufbauAktuell({}, undefined);
  const a2 = aufbau(a.orgs.A, undefined, { holen: () => (kaputt ? { art: "nicht_zu_oeffnen", version: 2, grund: "Mit einem anderen Team-Schlüssel verschlossen." } : { art: "geoeffnet", version: a2.srv.stand.version, stufe3: a2.srv.stand.p3, stufe2: a2.srv.stand.p2 }) });
  await a2.aendern((d) => termin(d, "a", { von: "11:00" }));
  await a2.uhr.los();
  assert.equal(a2.status.A.art, "nicht_zu_oeffnen");
  assert.match(statusText(a2.status.A, a2.orgs.A.team, HEUTE), /anderen Team-Schlüssel/);
  assert.equal(a2.teilenAufrufe().length, 0);
  await a2.aendern((d) => termin(d, "a", { von: "12:00" }));
  assert.deepEqual(a2.uhr.offen(), [], "angehalten");
  // Gleiche Nummer beim nächsten Takt: nicht wieder den ganzen Stand holen.
  const geholt = () => a2.aufrufe.filter((x) => x.befehl === "plan_holen").length;
  const vorher = geholt();
  a2.srv.stand = { ...a2.srv.stand, version: 2 };
  a2.m.abfragen("A");
  await ruhe();
  assert.equal(geholt(), vorher, "kaputte Nummer 2 nicht nochmal geholt");
  kaputt = false;
  a2.srv.stand = { ...a2.srv.stand, version: 3 };
  a2.m.abfragen("A");
  await ruhe();
  assert.equal(a2.teilenAufrufe().length, 1, "neuer Stand -> wieder versucht");
  assert.equal(a2.status.A.art, "aktuell");
});

// ---- Terminvorschläge (Zusagen einholen, V4; seit D3b-5e geteilt) ----
// Reihenfolge: erst der Plan (mit dem Vorschlag, verschlüsselt), dann nachsehen,
// ob das noch der neueste Stand ist, dann der Vorschlag für die Handys.
const GESENDET = ["plan_teilen", "plan_abfragen", "vorschlaege_abgleichen"];

const mitVorschlag = (d) => vs.vorschlagAnlegen(d, "b", { frist: "2027-01-05", person_ids: ["lea"], ansprech_id: "" }, HEUTE, "vs1");
/** Server-Attrappe für Vorschläge: antwort(args) -> ergebnis je Kennung ("ok"/"fehler") oder wirft. */
const vsServer = (antwort = () => "ok") => (befehl, args) => {
  if (befehl === "vorschlaege_abgleichen") {
    const ids = [...JSON.parse(args.meldenJson).map((m) => m.vorschlag_id), ...args.entfernen];
    const e = antwort(args);
    return JSON.stringify({ ergebnisse: ids.map((vorschlag_id) => ({ vorschlag_id, ergebnis: e })) });
  }
  if (befehl === "meldungen_holen") return JSON.stringify({ anfragen: [], meldungen: [], vorschlaege: ["vs1"], zusagen: [{ vorschlag_id: "vs1", person_id: "lea", wert: "komme", fassung: "2027-01-13|10:00|14:00|", geaendert_am: "2026-11-30 20:00:00" }] });
  throw new Error("unerwartet: " + befehl);
};

await test("Vorschlag neu: die Automatik schickt ihn erst ans Team, dann auf die Handys", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  await b.aendern(mitVorschlag);
  assert.deepEqual(b.uhr.offen(), [WARTEN_MS]);
  await b.uhr.los();
  assert.deepEqual(b.befehle(), GESENDET);
  const v = b.orgs.A.vorschlaege[0];
  assert.equal(v.gemeldet_stand, vs.stand(b.orgs.A, v, HEUTE));
  assert.equal(b.status.A.art, "aktuell");
  assert.deepEqual(b.uhr.offen(), [], "danach Ruhe");
});

await test("Entwurf mit Vorschlag verschoben (z. B. im Wochenplan): Plan UND Vorschlag gehen raus", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  await b.aendern((d) => termin(d, "b", { von: "11:00" }));
  await b.uhr.los();
  assert.deepEqual(b.befehle(), [...GESENDET, ...GESENDET]);
  assert.match(JSON.parse(b.aufrufe.at(-1).args.meldenJson)[0].von, /11:00/);
  assert.deepEqual(b.uhr.offen(), []);
});

await test("Server lehnt den Vorschlag ab: kein Hin und Her – erst eine Änderung schickt neu", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer(() => "fehler") });
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  const v = b.orgs.A.vorschlaege[0];
  assert.equal(v.gemeldet_stand, "");
  assert.ok(vs.abgelehnt(b.orgs.A, v, HEUTE));
  assert.deepEqual(b.uhr.offen(), [], "kein neuer Wecker");
  b.m.pruefen("A");
  await ruhe();
  assert.deepEqual(b.uhr.offen(), []);
  await b.aendern((d) => vs.vorschlagAendern(d, "vs1", { frist: "2027-01-06", person_ids: ["lea"], ansprech_id: "" }, HEUTE));
  assert.deepEqual(b.uhr.offen(), [WARTEN_MS], "geändert: wieder ein Versuch");
});

await test("Offline beim Vorschlag: wachsende Pausen, der Plan bleibt „aktuell“", async () => {
  let klappt = false;
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, {
    sonst: vsServer(() => {
      if (!klappt) throw new Error("Server nicht erreichbar");
      return "ok";
    }),
  });
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  assert.equal(b.status.A.art, "aktuell");
  assert.deepEqual(b.uhr.offen(), [NOCHMAL_MS[0]]);
  b.m.pruefen("A");
  await ruhe();
  assert.deepEqual(b.uhr.offen(), [NOCHMAL_MS[0]], "Prüfen stellt den Wecker nicht vor");
  await b.uhr.los();
  assert.deepEqual(b.uhr.offen(), [NOCHMAL_MS[1]]);
  klappt = true;
  await b.uhr.los();
  assert.deepEqual(b.uhr.offen(), []);
  assert.equal(vs.zuMelden(b.orgs.A, HEUTE).length, 0);
});

await test("Termin fest gemacht: erst Zu-/Absagen abholen, dann den Vorschlag beim Server entfernen", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  await b.aendern((d) => termin(d, "b", { status: "fest" }));
  await b.uhr.los();
  assert.deepEqual(b.befehle().slice(GESENDET.length), ["plan_teilen", "meldungen_holen", "plan_abfragen", "vorschlaege_abgleichen"]);
  assert.deepEqual(b.aufrufe.at(-1).args.entfernen, ["vs1"]);
  const v = b.orgs.A.vorschlaege[0];
  assert.equal(v.gemeldet_stand, vs.WEG);
  assert.equal(v.antworten.lea.wert, "komme", "die Zusage bleibt hier");
});

await test("Festgehalten (Zurückziehen läuft): kein Vorschlag geht raus, erst nach dem Freigeben", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  const freigeben = await b.m.anhalten("A");
  await b.aendern(mitVorschlag);
  assert.deepEqual(b.uhr.offen(), []);
  assert.deepEqual(b.befehle(), []);
  freigeben();
  await ruhe();
  assert.deepEqual(b.uhr.offen(), [WARTEN_MS]);
});

await test("Takt: holt Zu- und Absagen, solange ein Vorschlag läuft – sonst nicht", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.befehle(), ["plan_abfragen"], "ohne Vorschlag: nichts abholen");
  await b.aendern(mitVorschlag);
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.befehle().slice(1), ["plan_abfragen"], "noch nicht beim Server: nichts abholen");
  await b.uhr.los(); // meldet den Vorschlag
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.befehle().slice(-2), ["meldungen_holen", "plan_abfragen"]);
  assert.equal(b.orgs.A.vorschlaege[0].antworten.lea.wert, "komme");
  assert.deepEqual(b.uhr.offen(), [], "Abholen stellt keinen Wecker");
  // Gleiche Antwort beim nächsten Takt: kein Senden, kein Abgleich, kein Wecker
  // (gespeichert wird nur „zuletzt abgeholt“ – ohne Strg+Z-Verlauf).
  const vorher = b.befehle().length;
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.befehle().slice(vorher), ["meldungen_holen", "plan_abfragen"]);
  assert.deepEqual(b.uhr.offen(), []);
  assert.equal(b.status.A.art, "aktuell");
});

await test("Auch ein beigetretener Rechner meldet Vorschläge – sobald sie im Team-Stand liegen", async () => {
  const a = await aufbauAktuell({ plan_urheber: false, eigentuemer: false, stand_uebernommen_am: "2026-11-29" }, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  assert.equal(tm.vorschlaegeNoetig(mitVorschlag(b.orgs.A), HEUTE), false, "erst muss der Plan raus");
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  assert.deepEqual(b.befehle(), GESENDET);
  assert.equal(tm.zusagenHolenNoetig(b.orgs.A, HEUTE), true);
  const imStand = (team) => { const d = mitVorschlag(beispiel(team)); return { ...d, teamstand: { basis: ta.sendeStand(d), version: 1 } }; };
  assert.equal(tm.vorschlaegeNoetig(imStand(), HEUTE), true);
  assert.equal(tm.vorschlaegeNoetig(imStand({ geteilt_am: null }), HEUTE), false, "nicht geteilt");
  assert.equal(tm.vorschlaegeNoetig(imStand({ plan_urheber: false, eigentuemer: false }), HEUTE), false, "Team-Stand noch nicht eingearbeitet");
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
  assert.match(statusText({ art: "konflikt" }, team, HEUTE), /versucht es von selbst wieder/);
  assert.doesNotMatch(statusText({ art: "konflikt" }, team, HEUTE), /Senden und holen/, "„Senden und holen“ überschreibt nicht mehr");
  assert.equal(statusText({ art: "wartet" }, { ...team, geteilt_am: null }, HEUTE), "", "nicht geteilt: kein Satz");
  // Zustände vom Holen stehen auch ohne laufendes Senden da.
  assert.match(statusText({ art: "zurueckgezogen" }, { ...team, geteilt_am: null }, HEUTE), /zurückgezogen/);
  assert.match(statusText({ art: "alter_stand" }, { ausweis_pem: AUSWEIS }, HEUTE), /muss ihn einmal neu senden/);
  assert.match(statusText({ art: "alter_stand" }, team, HEUTE), /Senden und holen/);
  assert.match(statusText({ art: "nicht_zu_oeffnen", text: "Anderer Schlüssel." }, team, HEUTE), /Anderer Schlüssel\. Bis das geklärt ist/);
  assert.equal(statusText({ art: "zurueckgezogen" }, null, HEUTE), "");
});

// ---- Benachrichtigungen (Push A2) ----

await test("Benachrichtigung: neue Zusage wird EINMAL gemeldet, dieselbe beim nächsten Takt nicht", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: vsServer() });
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.gemeldet, [["A", { zusagen: 1, anfragen: 0, berichte: 0 }]]);
  b.m.abfragen("A");
  await ruhe();
  assert.equal(b.gemeldet.length, 1, "nichts Neues – keine zweite Meldung");
  assert.deepEqual(b.uhr.offen(), [], "Abholen stellt keinen Wecker");
});

const mitAnfrage = (d) => {
  const neu = anf.anfrageAnlegen(d, { von_datum: "2027-01-12", bis_datum: "2027-01-14", frist: "2027-01-05", halbtage: false, person_ids: ["lea"], ansprech_id: "" }, HEUTE, "an1");
  return { ...neu, anfragen: neu.anfragen.map((x) => ({ ...x, gemeldet: true })) };
};
const anfServer = () => (befehl) => {
  if (befehl === "meldungen_holen") return JSON.stringify({ anfragen: ["an1"], meldungen: [{ anfrage_id: "an1", person_id: "lea", antworten: [{ tag: "2027-01-12", teil: "", wert: "kann" }], geaendert_am: "2026-11-30 20:00:00" }], vorschlaege: [], zusagen: [] });
  throw new Error("unerwartet: " + befehl);
};

await test("Benachrichtigung: Antworten auf Anfragen holt der Takt nur, wenn die Meldung dafür an ist", async () => {
  const a = await aufbauAktuell({}, undefined);
  // Die Anfrage selbst ist schon geteilt (Stufe 2) – hier geht es um die Antworten.
  const mit = mitAnfrage(a.orgs.A);
  mit.team = { ...mit.team, geteilt_stand: await tm.paketStand(mit) };
  const b = aufbau(mit, undefined, { sonst: anfServer() });
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.befehle(), ["meldungen_holen", "plan_abfragen"]);
  assert.deepEqual(b.gemeldet, [["A", { zusagen: 0, anfragen: 1, berichte: 0 }]]);
  assert.equal(b.orgs.A.anfragen[0].meldungen.lea.antworten.length, 1, "Antwort liegt im Eingang");
  assert.deepEqual(b.uhr.offen(), [], "Antworten bleiben je Computer: nichts wird neu geteilt");

  const aus = aufbau(bn.setzen(mitAnfrage(a.orgs.A), "anfragen", false), undefined, { sonst: anfServer() });
  aus.m.abfragen("A");
  await ruhe();
  assert.deepEqual(aus.befehle(), ["plan_abfragen"], "Meldung aus: erst der Eingang holt ab");
  assert.deepEqual(aus.gemeldet, []);
});

await test("Benachrichtigung: Zu-/Absagen-Meldung aus – abgeholt wird trotzdem (Warnungen), gemeldet nur die Zählung", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(bn.setzen(a.orgs.A, "zusagen", false), undefined, { sonst: vsServer() });
  await b.aendern(mitVorschlag);
  await b.uhr.los();
  b.m.abfragen("A");
  await ruhe();
  assert.equal(b.orgs.A.vorschlaege[0].antworten.lea.wert, "komme");
  // Die Automatik zählt; ob daraus eine Meldung wird, entscheidet sammelMeldung (Schalter).
  assert.equal(bn.sammelMeldung(b.orgs.A, b.gemeldet[0][1]), null);
});

const BK = { id: "bk-1", privat: "A".repeat(43), oeffentlich: "B" + "A".repeat(86), angelegt_am: "2026-11-01" };
const mitVorstellung = (d, datum) => ({
  ...d,
  briefkaesten: [BK],
  termine: [...d.termine, { id: "v1", art: "vorstellung", titel: "Premiere", datum, von: "19:30", bis: "22:00", produktion_id: null, raum_id: null, status: "fest", beteiligte: [], hinweis: "", notiz: "", serie: null, abendspielleitung_id: "lea" }],
});
const berServer = () => (befehl) => {
  if (befehl === "berichte_holen") return JSON.stringify({ berichte: [] });
  throw new Error("unerwartet: " + befehl);
};

await test("Benachrichtigung: Abendberichte holt der Takt nur nach einer Vorstellung (bis 8 Tage) und mit Schalter an", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(mitVorstellung(a.orgs.A, "2026-11-22"), undefined, { sonst: berServer() });
  b.m.abfragen("A");
  await ruhe();
  assert.deepEqual(b.befehle(), ["berichte_holen", "plan_abfragen"], "8 Tage her: noch holen");
  assert.deepEqual(b.gemeldet, [], "nichts Neues, keine Meldung");

  const alt = aufbau(mitVorstellung(a.orgs.A, "2026-11-21"), undefined, { sonst: berServer() });
  alt.m.abfragen("A");
  await ruhe();
  assert.deepEqual(alt.befehle(), ["plan_abfragen"], "9 Tage her: nicht mehr");

  const kuenftig = aufbau(mitVorstellung(a.orgs.A, "2026-12-01"), undefined, { sonst: berServer() });
  kuenftig.m.abfragen("A");
  await ruhe();
  assert.deepEqual(kuenftig.befehle(), ["plan_abfragen"], "Vorstellung erst morgen: nichts holen");

  const aus = aufbau(bn.setzen(mitVorstellung(a.orgs.A, "2026-11-30"), "berichte", false), undefined, { sonst: berServer() });
  aus.m.abfragen("A");
  await ruhe();
  assert.deepEqual(aus.befehle(), ["plan_abfragen"], "Schalter aus: erst der Eingang holt ab");
});

await test("Benachrichtigung geht schief (wirft oder Promise lehnt ab): der Takt läuft weiter", async () => {
  for (const neues of [() => { throw new Error("kaputt"); }, () => Promise.reject(new Error("kaputt"))]) {
    const a = await aufbauAktuell({}, undefined);
    const b = aufbau(mitAnfrage(a.orgs.A), undefined, { sonst: anfServer(), neues });
    b.m.abfragen("A");
    await ruhe();
    assert.deepEqual(b.befehle(), ["meldungen_holen", "plan_abfragen"]);
    assert.equal(b.gemeldet.length, 1);
  }
});

// ---- Links und Anfragen nachmelden (D3b-5d) ----

/** Server-Attrappe: antwort(befehl) -> Ergebnis je Kennung oder wirft. */
const nachServer = (antwort = () => "ok") => (befehl, args) => {
  const e = antwort(befehl);
  const melden = args.meldenJson ? JSON.parse(args.meldenJson) : [];
  if (befehl === "links_abgleichen") return JSON.stringify({ ergebnisse: [...melden.map((m) => m.link_id), ...args.sperren].map((link_id) => ({ link_id, ergebnis: e })) });
  if (befehl === "anfragen_abgleichen") return JSON.stringify({ ergebnisse: [...melden.map((m) => m.anfrage_id), ...args.entfernen].map((anfrage_id) => ({ anfrage_id, ergebnis: e })) });
  throw new Error("unerwartet: " + befehl);
};
const mitBeidem = (d) => {
  const x = mitAnfrage(wl.linkAnlegen(d, "lea", HEUTE, "2027-06-30"));
  return { ...x, anfragen: x.anfragen.map((a) => ({ ...a, gemeldet: false })) };
};

await test("Neuer Link und neue Anfrage: erst der Plan, dann beides – danach Ruhe", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: nachServer() });
  await b.aendern(mitBeidem);
  assert.deepEqual(b.uhr.offen(), [WARTEN_MS]);
  await b.uhr.los();
  assert.deepEqual(b.befehle(), ["plan_teilen", "links_abgleichen", "plan_abfragen", "anfragen_abgleichen"]);
  assert.deepEqual([wl.ungemeldet(b.orgs.A).length, anf.ungemeldet(b.orgs.A).length], [0, 0]);
  assert.deepEqual(b.uhr.offen(), []);
});

await test("Server nimmt Link und Anfrage nicht an: kein Hin und Her – „Senden und holen“ versucht es neu", async () => {
  const a = await aufbauAktuell({}, undefined);
  let e = "fehler";
  const b = aufbau(a.orgs.A, undefined, { sonst: nachServer(() => e) });
  await b.aendern(mitBeidem);
  await b.uhr.los();
  assert.deepEqual(b.uhr.offen(), []);
  b.m.pruefen("A");
  await ruhe();
  assert.deepEqual(b.uhr.offen(), []);
  const vorher = b.befehle().length;
  e = "ok";
  const r = await b.m.teilen("A");
  assert.deepEqual(b.befehle().slice(vorher), ["links_abgleichen", "plan_abfragen", "anfragen_abgleichen"]);
  assert.equal(wl.ungemeldet(r.daten).length, 0, "das Ergebnis enthält schon das Nachgemeldete");
});

await test("Offline beim Nachmelden: Anfragen gehen trotz Fehler bei den Links raus; wachsende Pausen", async () => {
  const a = await aufbauAktuell({}, undefined);
  let klappt = false;
  const b = aufbau(a.orgs.A, undefined, { sonst: nachServer((befehl) => { if (!klappt && befehl === "links_abgleichen") throw new Error("offline"); return "ok"; }) });
  await b.aendern(mitBeidem);
  await b.uhr.los();
  assert.equal(b.status.A.art, "aktuell");
  assert.equal(anf.ungemeldet(b.orgs.A).length, 0);
  assert.deepEqual(b.uhr.offen(), [NOCHMAL_MS[0]]);
  await b.uhr.los();
  assert.deepEqual(b.uhr.offen(), [NOCHMAL_MS[1]]);
  klappt = true;
  await b.uhr.los();
  assert.deepEqual([b.uhr.offen(), wl.ungemeldet(b.orgs.A).length], [[], 0]);
});

await test("Festgehalten oder nicht geteilt: Links und Anfragen gehen nicht von selbst raus", async () => {
  const a = await aufbauAktuell({}, undefined);
  const b = aufbau(a.orgs.A, undefined, { sonst: nachServer() });
  await b.m.anhalten("A");
  await b.aendern(mitBeidem);
  assert.deepEqual([b.uhr.offen(), b.befehle()], [[], []]);
  const c = aufbau(beispiel({ version: null, geteilt_am: null }), undefined, { sonst: nachServer() });
  await c.aendern(mitBeidem);
  assert.deepEqual([c.uhr.offen(), c.befehle()], [[], []]);
});

await test("Kopfleiste: Punkt und Wort passen zum Zustand", async () => {
  assert.equal(kopfStatus(null, null, HEUTE), null);
  const nichtGeteilt = { ausweis_pem: AUSWEIS, geteilt_am: null, plan_urheber: true };
  assert.deepEqual(kopfStatus(null, nichtGeteilt, HEUTE).klasse, "grau");
  const geteilt = { ausweis_pem: AUSWEIS, geteilt_am: "2026-11-29", plan_urheber: true };
  const ok = kopfStatus(null, geteilt, HEUTE);
  assert.deepEqual([ok.klasse, ok.kurz], ["gruen", "Plan geteilt"]);
  assert.match(ok.text, /zuletzt geteilt am 29.11.2026/);
  assert.equal(kopfStatus({ art: "sendet" }, geteilt, HEUTE).klasse, "blau");
  const f = kopfStatus({ art: "fehler", text: "Server nicht erreichbar" }, geteilt, HEUTE);
  assert.deepEqual([f.klasse, f.kurz], ["orange", "Noch nicht gesendet"]);
  assert.match(f.text, /Server nicht erreichbar/);
  assert.equal(kopfStatus({ art: "zurueckgezogen" }, geteilt, HEUTE).klasse, "rot");
});

console.log(`  ${n} Tests bestanden.`);
