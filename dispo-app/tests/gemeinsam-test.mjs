// Tests fürs gemeinsame Planen über den Server (D3b-4b): holen ->
// einarbeiten -> senden, mit ZWEI simulierten Planungsrechnern und einer
// Server-Attrappe (tests/teamserver.mjs). Start: npm test
//
// Geprüft wird vor allem: Nichts geht verloren (auch kein Löschen), niemand
// überschreibt blind, und nach dem Abgleich ist RUHE (kein Hin und Her).
import assert from "node:assert/strict";
import * as st from "../src/lib/stufen.js";
import * as T from "../src/lib/teamstand.js";
import * as ta from "../src/lib/teamabgleich.js";
import * as tm from "../src/lib/team.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { teamServer, computer } from "./teamserver.mjs";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("gemeinsam planen (holen + einarbeiten + senden)");

const SCHLUESSEL = { id: "0123456789abcdef0123456789abcdef", wert: "ab".repeat(32) };
const FREMD = { id: "f".repeat(32), wert: "e".repeat(64) };
const ZERT = "-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";
const termin = (id, extra = {}) => ({
  id, art: "probe", titel: "Probe " + id, datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: "r1", status: "fest",
  beteiligte: [{ typ: "person", person_id: "lea" }], hinweis: "", notiz: "", serie: null, ...extra,
});

/** Gründer-Rechner A mit einem Plan (noch nicht geteilt). */
function gruenderDaten() {
  const d = neueOrganisation("Freie Bühne", "2027-01-01T00:00:00.000Z", "0.3.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: { email: "lea@example.org", telefon: "1" }, sperrtermine: [], archiviert: false }];
  d.spielstaetten = [{ id: "s1", name: "Halle", adresse: "Weg 1", raeume: [{ id: "r1", name: "Saal", kapazitaet: 100, rollstuhl: 2, begleitung: 2, merkmale: [], archiviert: false }], archiviert: false }];
  d.produktionen = [{ id: "p", titel: "Salz", dauer_min: 90, pause_min: 0, ticketlink: "", besetzung: [], gruppen: [], inhaltshinweise: [], archiviert: false }];
  d.termine = [termin("t1"), termin("t2"), termin("t3", { titel: "Weg damit" }), termin("e1", { status: "entwurf", titel: "Entwurf" })];
  d.honorare = [{ id: "h", person_id: "lea", posten: [{ id: "x", einheit: "pauschal", satz_cent: 50000 }], notiz: "nur A" }];
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop A", ausweis_pem: ZERT, ca_pem: "", ausweis_am: "2027-01-01", plan_id: "plan-1", version: null, geteilt_am: null, eigentuemer: true, plan_urheber: true, team_schluessel: SCHLUESSEL, stand_uebernommen_am: null };
  return normalisieren(d);
}

/** Beigetretener Rechner B: neue, leere Organisation mit eigenem Namen. */
function beigetreten(name = "Bühne (Tablet)", schluessel = SCHLUESSEL) {
  const leer = neueOrganisation(name, "2027-01-02T00:00:00.000Z", "0.3.0");
  return tm.beigetreteneOrganisation(leer, { einladung: { plan_id: "plan-1" }, team_schluessel: schluessel }, { adresse: "team.antrag3000.de:8443", geraet_name: "Tablet B", ausweis_pem: ZERT }, "2027-01-02");
}

const finde = (d, id) => d.termine.find((t) => t.id === id);
const aendern = (d, id, felder) => ({ ...d, termine: d.termine.map((t) => (t.id === id ? { ...t, ...felder } : t)) });
const stand = (d) => T.standText(st.geteilterStand(d));

/** A teilt, B tritt bei und holt: die übliche Ausgangslage. */
async function zweiRechner({ nameB } = {}) {
  const server = teamServer();
  const a = computer(server, "A", gruenderDaten());
  assert.equal((await a.abgleichen({ teilen: true })).art, "gesendet");
  const b = computer(server, "B", beigetreten(nameB));
  assert.equal((await b.abgleichen()).art, "aktuell");
  return { server, a, b };
}

/** Beide gleichen ab, bis nichts mehr gesendet wird (höchstens 6 Runden). */
async function bisRuhe(...rechner) {
  for (let i = 0; i < 6; i++) {
    const art = [];
    for (const r of rechner) art.push((await r.abgleichen()).art);
    if (art.every((x) => x === "aktuell")) return i;
  }
  assert.fail("keine Ruhe nach 6 Runden");
}

await test("Rundreise: was gesendet wird, kommt als derselbe gemeinsame Stand an", () => {
  const d = gruenderDaten();
  const zurueck = st.ausPaketen(JSON.parse(JSON.stringify(st.stufe3Paket(d))), JSON.parse(JSON.stringify(st.stufe2Paket(d))));
  assert.equal(T.standText(zurueck), T.standText(ta.sendeStand(d)));
});

await test("Erstes Teilen: Gesendetes wird die Basis (nachTeilen -> nachSenden)", async () => {
  const server = teamServer();
  const a = computer(server, "A", gruenderDaten());
  const r = await a.abgleichen({ teilen: true });
  assert.equal(r.art, "gesendet");
  assert.equal(server.gesendet("A")[0].args.basisVersion, null, "Plan neu angelegt");
  const ts = ta.teamstandVon(a.daten);
  assert.equal(ts.version, 1);
  assert.equal(T.standText(ts.basis), stand(a.daten), "Basis = genau der gesendete Stand");
  assert.equal(a.daten.team.version, 1);
  assert.equal(a.daten.team.geteilt_stand, await tm.paketStand(a.daten));
  // Danach: holen, nichts Neues, nichts zu senden.
  assert.equal((await a.abgleichen()).art, "aktuell");
  assert.equal(server.gesendet().length, 1);
});

await test("Ohne „Plan teilen“ legt niemand einen Plan an", async () => {
  const server = teamServer();
  const a = computer(server, "A", gruenderDaten());
  assert.equal((await a.abgleichen()).art, "kein_plan");
  const b = computer(server, "B", beigetreten());
  assert.equal((await b.abgleichen()).art, "kein_plan");
  // Ein beigetretener Rechner auch nicht von Hand (er sendete ohne Basis).
  await assert.rejects(() => b.abgleichen({ teilen: true }), /gegründet hat/);
  assert.equal(server.gesendet().length, 0);
});

await test("Beitreten: B bekommt den Plan, darf danach senden – und sendet NICHT von selbst (anderer Name)", async () => {
  const { server, a, b } = await zweiRechner({ nameB: "Ganz anderer Name" });
  assert.equal(stand(b.daten), stand(a.daten), "gemeinsamer Stand angekommen");
  assert.equal(b.daten.name, "Ganz anderer Name");
  assert.ok(tm.sendenErlaubt(b.daten.team));
  assert.equal(b.daten.team.version, 1);
  assert.ok(b.daten.team.geteilt_am, "B hält den Plan ab jetzt mit aktuell");
  assert.equal(b.daten.team.geteilt_stand, await tm.paketStand(b.daten), "Name zählt nicht als Änderung");
  assert.ok(!tm.gruender(b.daten.team));
  assert.deepEqual(b.daten.honorare, [], "Stufe 1 von A kommt nie an");
  assert.equal(await bisRuhe(a, b), 0);
  assert.equal(server.gesendet().length, 1, "kein Hin und Her");
});

await test("Gleichzeitig: A löscht, B ändert und legt an – nichts geht verloren, Gelöschtes bleibt weg, dann Ruhe", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = { ...a.daten, termine: a.daten.termine.filter((t) => t.id !== "t3") };
  a.daten = aendern(a.daten, "t2", { notiz: "Notiz nur bei A" }); // Stufe 1
  b.daten = aendern(b.daten, "t1", { von: "09:00" });
  b.daten = { ...b.daten, termine: [...b.daten.termine, termin("t9", { titel: "Neu von B" })] };
  b.daten = aendern(b.daten, "e1", { titel: "Entwurf von B" }); // Stufe 2
  // B sendet zuerst, A danach (A muss erst holen und einarbeiten).
  assert.equal((await b.abgleichen()).art, "gesendet");
  const ra = await a.abgleichen();
  assert.equal(ra.art, "gesendet");
  assert.ok(ra.neu > 0, "A hat Änderungen vom Team eingearbeitet");
  await bisRuhe(a, b);
  for (const d of [a.daten, b.daten]) {
    assert.equal(finde(d, "t3"), undefined, "gelöscht bleibt gelöscht");
    assert.equal(finde(d, "t1").von, "09:00");
    assert.equal(finde(d, "t9").titel, "Neu von B");
    assert.equal(finde(d, "e1").titel, "Entwurf von B");
  }
  assert.equal(stand(a.daten), stand(b.daten));
  assert.equal(finde(a.daten, "t2").notiz, "Notiz nur bei A", "Stufe 1 bleibt");
  assert.ok(!finde(b.daten, "t2").notiz, "A's Notiz kommt bei B nicht an");
  const vorher = server.gesendet().length;
  await bisRuhe(a, b);
  assert.equal(server.gesendet().length, vorher, "danach Ruhe");
});

await test("Konflikt: B sendet zwischen A's Holen und A's Senden – A holt neu, arbeitet ein, sendet; nichts überschrieben", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = aendern(a.daten, "t1", { titel: "Titel von A" });
  b.daten = aendern(b.daten, "t2", { titel: "Titel von B" });
  server.vorDem("A", "plan_teilen", async () => assert.equal((await b.abgleichen()).art, "gesendet"));
  const schon = server.gesendet("A").length;
  const r = await a.abgleichen();
  assert.equal(r.art, "gesendet");
  const vonA = server.gesendet("A").slice(schon);
  assert.equal(vonA.length, 2, "erster Versuch Konflikt, zweiter klappt");
  assert.equal(server.log.filter((x) => x.wer === "A" && x.befehl === "plan_holen").length, 3, "vor dem zweiten Versuch neu geholt");
  await bisRuhe(a, b);
  for (const d of [a.daten, b.daten]) {
    assert.equal(finde(d, "t1").titel, "Titel von A");
    assert.equal(finde(d, "t2").titel, "Titel von B");
  }
});

await test("Dauernd Konflikt: höchstens RUNDEN_MAX Versuche, dann „konflikt“ – nie überschreiben", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = aendern(a.daten, "t1", { titel: "A will" });
  let i = 0;
  for (let k = 0; k < tm.RUNDEN_MAX; k++) {
    server.vorDem("A", "plan_teilen", async () => {
      b.daten = aendern(b.daten, "t2", { titel: "B " + ++i });
      await b.abgleichen();
    });
  }
  const schon = server.gesendet("A").length;
  const r = await a.abgleichen();
  assert.equal(r.art, "konflikt");
  assert.equal(server.gesendet("A").length - schon, tm.RUNDEN_MAX);
  assert.ok(server.gesendet("A").slice(schon).every((x) => Number.isInteger(x.args.basisVersion)), "immer mit Basis");
  assert.equal(server.zeile().stufe3.termine.find((t) => t.id === "t1").titel, "Probe t1", "A hat nichts überschrieben");
  // Beim nächsten Mal (ohne Störung) klappt es, mit allem von B.
  assert.equal((await a.abgleichen()).art, "gesendet");
  assert.equal(finde(a.daten, "t2").titel, "B " + i);
});

await test("Änderung während des Holens geht nicht verloren", async () => {
  const { server, a, b } = await zweiRechner();
  b.daten = aendern(b.daten, "t2", { titel: "von B" });
  await b.abgleichen();
  server.vorDem("A", "plan_holen", async () => {
    a.daten = aendern(a.daten, "t1", { titel: "während des Holens" });
  });
  assert.equal((await a.abgleichen()).art, "gesendet");
  assert.equal(finde(a.daten, "t1").titel, "während des Holens");
  assert.equal(finde(a.daten, "t2").titel, "von B");
  await bisRuhe(a, b);
  assert.equal(finde(b.daten, "t1").titel, "während des Holens");
});

await test("A benennt die Organisation um, während B's Änderung ankommt: Umbenennen wird trotzdem gesendet", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = { ...a.daten, name: "Freie Bühne Neu" };
  b.daten = aendern(b.daten, "t2", { titel: "von B" });
  await b.abgleichen();
  assert.equal((await a.abgleichen()).art, "gesendet", "Name ist nicht verschluckt");
  assert.ok(JSON.stringify(server.zeile().stufe3).includes("Freie Bühne Neu"), "Handy-Seite zeigt den neuen Namen");
  const vorher = server.gesendet().length;
  assert.equal(await bisRuhe(a, b), 0);
  assert.equal(server.gesendet().length, vorher, "B schickt seinen Namen nicht zurück");
  assert.notEqual(b.daten.name, "Freie Bühne Neu", "Name bleibt je Computer");
});

await test("Zurückziehen kommt an: B merkt es, sendet nichts mehr – auch nicht mit dem Stand von vorher", async () => {
  const { server, a, b } = await zweiRechner();
  b.daten = aendern(b.daten, "t1", { titel: "B ändert" });
  // B hat geholt, A zieht zurück, DANN sendet B (mit alter Version).
  server.vorDem("B", "plan_teilen", async () => {
    a.daten = { ...a.daten, team: await tm.planZurueckziehen(a.daten, a.aufruf) };
  });
  const r = await b.abgleichen();
  assert.equal(r.art, "zurueckgezogen");
  assert.equal(server.zeile(), null, "Plan bleibt weg");
  assert.equal(b.daten.team.geteilt_am, null);
  assert.equal(b.daten.team.version, null);
  assert.ok(ta.teamstandVon(b.daten).basis, "Basis bleibt für später");
  // Danach: nichts mehr, und von Hand auch nicht (B ist nicht der Gründer).
  assert.equal((await b.abgleichen()).art, "kein_plan");
  await assert.rejects(() => b.abgleichen({ teilen: true }), /gegründet hat/);
  assert.equal(server.zeile(), null);
  assert.equal(finde(b.daten, "t1").titel, "B ändert", "B's eigene Planung bleibt");
});

await test("Neu geteilt nach Zurückziehen: B holt wieder (Server zählt weiter) und gleicht richtig ab", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = { ...a.daten, team: await tm.planZurueckziehen(a.daten, a.aufruf) };
  assert.equal((await b.abgleichen()).art, "zurueckgezogen");
  a.daten = { ...a.daten, termine: a.daten.termine.filter((t) => t.id !== "t2") };
  assert.equal((await a.abgleichen({ teilen: true })).art, "gesendet");
  assert.equal(server.zeile().version, 2, "Zähler läuft weiter");
  assert.equal((await b.abgleichen()).art, "aktuell");
  assert.equal(finde(b.daten, "t2"), undefined, "Löschen von A kommt an");
  assert.ok(b.daten.team.geteilt_am);
});

await test("Alt-Plan ohne Block: B arbeitet nichts ein und sendet nichts; A (Gründer) ersetzt ihn", async () => {
  const server = teamServer();
  const a = computer(server, "A", { ...gruenderDaten(), team: { ...gruenderDaten().team, version: 3, geteilt_am: "2026-12-01" } });
  server.altZeile(3, st.stufe3Paket(gruenderDaten()));
  const b = computer(server, "B", beigetreten());
  assert.equal((await b.abgleichen()).art, "alter_stand");
  assert.deepEqual(b.daten.termine, []);
  assert.ok(!tm.sendenErlaubt(b.daten.team));
  const r = await a.abgleichen();
  assert.equal(r.art, "gesendet");
  assert.equal(server.gesendet("A")[0].args.basisVersion, 3);
  assert.ok(server.zeile().stufe2, "jetzt mit Block");
  assert.equal((await b.abgleichen()).art, "aktuell");
  assert.equal(stand(b.daten), stand(a.daten));
});

await test("Nicht zu öffnen (fremder Schlüssel, neueres Format): nichts eingearbeitet, nichts gesendet", async () => {
  const { server, a } = await zweiRechner();
  const c = computer(server, "C", beigetreten("C", FREMD));
  const r = await c.abgleichen();
  assert.equal(r.art, "nicht_zu_oeffnen");
  assert.match(r.grund, /anderen Team-Schlüssel/);
  assert.deepEqual(c.daten.termine, []);
  assert.equal(c.daten.team.stand_uebernommen_am, null);
  // Neueres Paket-Format: ebenfalls nicht übernehmen.
  const roh = server.zeile();
  roh.stufe2.version = 99;
  const d = computer(server, "D", beigetreten());
  const r2 = await d.abgleichen();
  assert.equal(r2.art, "nicht_zu_oeffnen");
  assert.match(r2.grund, /neueren Dispo-Version/);
  assert.deepEqual(d.daten.termine, []);
  assert.equal(server.gesendet().length, 1, "nur das erste Teilen von A");
  assert.ok(a);
});

await test("Getrennt während des Holens: nichts wird gespeichert oder gesendet", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = aendern(a.daten, "t1", { titel: "neu" });
  await a.abgleichen();
  server.vorDem("B", "plan_holen", async () => {
    b.daten = { ...b.daten, team: undefined };
  });
  const vorher = b.daten.termine;
  assert.equal((await b.abgleichen()).art, "getrennt");
  assert.equal(b.daten.termine, vorher);
});

/** A war lange in einem alten Team und gründet dann ein neues; B tritt dort bei. */
async function nachAltemTeam({ vergessen }) {
  const alt = teamServer();
  const vorher = computer(alt, "A", gruenderDaten());
  await vorher.abgleichen({ teilen: true });
  for (let i = 0; i < 6; i++) {
    vorher.daten = aendern(vorher.daten, "t1", { titel: "alt " + i });
    assert.equal((await vorher.abgleichen()).art, "gesendet");
  }
  assert.equal(ta.teamstandVon(vorher.daten).version, 7);
  const server = teamServer();
  const d = vergessen ? ta.teamstandVergessen(vorher.daten) : vorher.daten;
  const a = computer(server, "A", { ...d, team: { ...gruenderDaten().team, plan_id: "plan-neu" } });
  assert.equal((await a.abgleichen({ teilen: true })).art, "gesendet");
  const b = computer(server, "B", beigetreten());
  b.daten = { ...b.daten, team: { ...b.daten.team, plan_id: "plan-neu" } };
  assert.equal((await b.abgleichen()).art, "aktuell");
  return { server, a, b };
}

await test("Neues Team nach einem alten: die alte Stand-Nummer zählt nicht mehr (Nutzerfund 20.12.)", async () => {
  const { a, b } = await nachAltemTeam({ vergessen: true });
  assert.equal(ta.teamstandVon(a.daten).version, 1);
  b.daten = { ...aendern(b.daten, "t2", { titel: "von B" }), termine: aendern(b.daten, "t2", { titel: "von B" }).termine.filter((t) => t.id !== "t3") };
  assert.equal((await b.abgleichen()).art, "gesendet");
  a.daten = aendern(a.daten, "t1", { titel: "von A" });
  assert.equal((await a.abgleichen()).art, "gesendet");
  assert.equal(finde(a.daten, "t2").titel, "von B");
  assert.equal(finde(a.daten, "t3"), undefined, "Löschen von B kommt an");
  await bisRuhe(a, b);
  assert.equal(stand(a.daten), stand(b.daten));
});

await test("Schon festgefahren (bis 0.3.0): heilt beim nächsten Abgleich, nichts geht verloren", async () => {
  // runden = so oft sendet B, bevor A abgleicht: Server-Nummer unter, GLEICH
  // und über der alten (7). Gleich ist der heikle Fall: sieht aus wie bekannt.
  for (const runden of [1, 5, 6, 7, 9]) {
    const { server, a, b } = await nachAltemTeam({ vergessen: false });
    assert.ok(ta.standFremd(a.daten), "Ausgangslage wie auf dem Rechner des Nutzers");
    for (let i = 1; i <= runden; i++) {
      b.daten = aendern(b.daten, "t2", { titel: "B " + i });
      assert.equal((await b.abgleichen()).art, "gesendet");
    }
    b.daten = { ...b.daten, termine: [...b.daten.termine, termin("bneu", { titel: "neu von B" })] };
    assert.equal((await b.abgleichen()).art, "gesendet");
    a.daten = { ...a.daten, termine: [...a.daten.termine, termin("aneu", { titel: "neu von A" })] };
    assert.equal((await a.abgleichen()).art, "gesendet", `${runden} Runden`);
    assert.ok(!ta.standFremd(a.daten));
    assert.equal(ta.teamstandVon(a.daten).version, server.zeile().version);
    assert.equal(a.daten.honorare[0].notiz, "nur A");
    // t2: beide Fassungen bleiben sichtbar (hier gilt die eigene, die von B steht im Konflikt).
    assert.equal(ta.teamstandVon(a.daten).konflikte.find((k) => k.id === "t2").team.titel, "B " + runden);
    await bisRuhe(a, b);
    for (const d of [a.daten, b.daten]) assert.ok(finde(d, "aneu") && finde(d, "bneu"), "Neues von beiden da");
    assert.equal(stand(a.daten), stand(b.daten));
  }
});

await test("Server-Nummer kleiner als bekannt (z. B. Server aus Sicherung): Fehlendes gilt nie als gelöscht", async () => {
  const { server, a } = await zweiRechner();
  const frueher = JSON.parse(JSON.stringify(server.zeile()));
  for (const id of ["x1", "x2"]) {
    a.daten = { ...a.daten, termine: [...a.daten.termine, termin(id)] };
    await a.abgleichen();
  }
  Object.assign(server.zeile(), frueher);
  assert.equal((await a.abgleichen()).art, "gesendet");
  assert.ok(finde(a.daten, "x1") && finde(a.daten, "x2"));
  assert.ok(JSON.stringify(server.zeile().stufe3).includes("x2"), "steht wieder beim Team");
  assert.equal((await a.abgleichen()).art, "aktuell", "danach Ruhe");
});

await test("Nur holen (Takt): arbeitet ein, sendet aber nie", async () => {
  const { server, a, b } = await zweiRechner();
  a.daten = aendern(a.daten, "t1", { titel: "neu von A" });
  b.daten = aendern(b.daten, "t2", { titel: "neu von B" });
  await a.abgleichen();
  const r = await b.abgleichen({ nurHolen: true });
  assert.equal(r.art, "aktuell");
  assert.equal(finde(b.daten, "t1").titel, "neu von A");
  assert.equal(server.gesendet("B").length, 0);
  assert.equal((await b.abgleichen()).art, "gesendet", "B's eigene Änderung geht beim nächsten Senden raus");
});

await test("planHolen: kaputte Antworten werfen statt etwas einzuarbeiten; ohne Schlüssel kein Holen", async () => {
  const d = gruenderDaten();
  for (const antwort of [null, {}, { art: "geoeffnet" }, { art: "geoeffnet", version: 0, stufe3: {}, stufe2: {} }, { art: "ohne_block" }, { art: "irgendwas", version: 2 }]) {
    await assert.rejects(() => tm.planHolen(d, async () => antwort), /nicht lesbar/, JSON.stringify(antwort));
  }
  // Kaputtes Paket im geöffneten Block: nicht zu öffnen, nicht einarbeiten.
  const h = await tm.planHolen(d, async () => ({ art: "geoeffnet", version: 2, stufe3: { format: "anders" }, stufe2: {} }));
  assert.equal(h.art, "nicht_zu_oeffnen");
  assert.equal(h.team, undefined);
  let gefragt = false;
  await assert.rejects(() => tm.planHolen({ ...d, team: { ...d.team, team_schluessel: null } }, async () => (gefragt = true)), /Team-Schlüssel/);
  assert.equal(gefragt, false);
});

console.log(`  ${n} Tests grün`);
