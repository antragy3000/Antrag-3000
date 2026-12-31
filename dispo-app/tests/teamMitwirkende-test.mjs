// Tests für D3b-5c und PP6: Links, Briefkasten-Schlüssel, Anfragen, Eingang,
// Probepläne und Szenen gemeinsam (teamMitwirkende.js, teamstand.js, stufen.js).
// Start: npm test
//
// Wie in teamstand-test.mjs und gemeinsam-test.mjs: „Senden“ baut die echten
// Pakete und liest sie wieder; der Server ist eine Attrappe (teamserver.mjs).
import assert from "node:assert/strict";
import * as st from "../src/lib/stufen.js";
import * as T from "../src/lib/teamstand.js";
import * as ta from "../src/lib/teamabgleich.js";
import * as tm from "../src/lib/team.js";
import * as wl from "../src/lib/weblinks.js";
import * as anf from "../src/lib/anfragen.js";
import * as bkl from "../src/lib/briefkastenListe.js";
import { MITWIRKENDE_LISTEN } from "../src/lib/teamMitwirkende.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import * as vl from "../src/lib/versandListe.js";
import * as vs from "../src/lib/versand.js";
import * as vor from "../src/lib/vorschlaege.js";
import * as pg from "../src/lib/personengruppen.js";
import { teamServer, computer } from "./teamserver.mjs";
import { mitlaufen } from "../src/lib/mitlaufen.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("Mitwirkende und Probepläne fürs ganze Team");

const HEUTE = "2027-01-02";
const SCHLUESSEL = { id: "0123456789abcdef0123456789abcdef", wert: "ab".repeat(32) };
const ZERT = "-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";
const paar = (z, am) => {
  const p = { privat: z.repeat(43), oeffentlich: "B" + z.repeat(86), angelegt_am: am };
  return { id: bkl.kennung(p.oeffentlich), ...p };
};
const link = (id, person, extra = {}) => ({ id, person_id: person, seite_schluessel: "S-" + id, kalender_schluessel: "K-" + id, seite_fp: "fp-" + id, briefkasten_id: paar("a", "").id, angelegt_am: "2026-12-01", gueltig_bis: "2027-07-31", gesperrt_am: null, gemeldet: true, ...extra });
const anfrage = (id, extra = {}) => ({ id, von_datum: "2027-02-01", bis_datum: "2027-02-10", frist: "2027-01-20", halbtage: false, person_ids: ["lea", "max"], ansprech_id: "", angelegt_am: "2026-12-20", beendet_am: null, gemeldet: true, ...extra });
const bericht = (id, fassung, extra = {}) => ({ id, termin_id: "v1", person_id: "lea", link_id: "wl-lea", fassung, eingegangen_am: `2027-01-01 22:0${fassung}:00`, geholt_am: "2027-01-01T22:10:00.000Z", inhalt: { einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "21:00", zuschauer: 80, rollstuhl: null, keine_vorkommnisse: true, vorkommnisse: "", geschrieben_am: "" }, erledigt: "", erledigt_am: "", ...extra });
const block = (id, von, bis, extra = {}) => ({ id, art: "block", von, bis, szenen: ["sz1"], inhalt: "", beteiligte: [], hinweis: "", notiz: "", ...extra });
const plan = (id, termin_id, bloecke, extra = {}) => ({ id, termin_id, probe_von: "10:00", ganz: [], bloecke, freigegeben_am: null, geaendert_am: "2027-01-01T10:00:00.000Z", ...extra });
const verm = (id, extra = {}) => vs.vermerk({ art: "tag", datum: "2027-01-12", fingerabdruck: "a".repeat(64), empfaenger: ["lea", "max"], weg: "mail", rechner: "A", jetzt: "2027-01-02T08:00:00.000Z", id, ...extra });
const gruppe = (id, name, extra = {}) => ({ id, name, personen: ["lea"], versand: "einzeln", verteiler: "", ...extra });
const PRESSE = { fuer: "spielplan", externe: [{ name: "Anna Extern", email: "anna@zeitung.example" }, { name: "", email: "kultur@radio.example" }] };
const termin = (id, extra = {}) => ({ id, art: "probe", titel: "Probe " + id, datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: "p", raum_id: null, status: "fest", beteiligte: [], hinweis: "", notiz: "", serie: null, ...extra });

function grund() {
  const d = neueOrganisation("Freie Bühne", "2027-01-01T00:00:00.000Z", "0.3.0");
  const person = (id, rufname) => ({ id, rufname, name: rufname + " Muster", abteilungen: [], kontakt: { email: "", telefon: "" }, sperrtermine: [], archiviert: false });
  d.personen = [person("lea", "Lea"), person("max", "Max"), person("kim", "Kim")];
  d.produktionen = [{ id: "p", titel: "Salz", dauer_min: 90, pause_min: 0, ticketlink: "", besetzung: [], gruppen: [], inhaltshinweise: [], szenen: [{ id: "sz1", name: "Am Hafen", seiten: "1–5", dauer_min: 10, rollen: [] }], archiviert: false }];
  d.termine = [termin("t1"), termin("t2", { status: "entwurf" }), termin("v1", { art: "vorstellung", von: "19:30", bis: "21:00", abendspielleitung_id: "lea" })];
  d.weblinks = [link("wl-lea", "lea")];
  d.briefkaesten = [paar("a", "2026-12-01")];
  d.anfragen = [anfrage("an1")];
  d.probeplaene = [plan("pp1", "t1", [block("bl1", "10:00", "11:00", { notiz: "nur hier" })])];
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "A", ausweis_pem: ZERT, ca_pem: "", ausweis_am: "2027-01-01", plan_id: "plan-1", version: null, geteilt_am: null, eigentuemer: true, plan_urheber: true, team_schluessel: SCHLUESSEL, stand_uebernommen_am: null };
  return normalisieren(d);
}
const pakete = (d) => [st.stufe3Paket(d), st.stufe2Paket(d)].map((p) => JSON.parse(JSON.stringify(p)));
const senden = (d) => st.ausPaketen(...pakete(d));
const finde = (d, liste, id) => d[liste].find((e) => e.id === id);
const aendern = (d, liste, id, felder) => ({ ...d, [liste]: d[liste].map((e) => (e.id === id ? { ...e, ...(typeof felder === "function" ? felder(e) : felder) } : e)) });
const stand = (d) => T.standText(st.geteilterStand(d));
const zusammen = (hier, basis, dort) => T.zusammenfuehren(hier, basis, senden(dort), { heute: HEUTE });

const SONST = { meldungen_holen: '{"anfragen":[],"meldungen":[]}' };
async function rechner(anzahl = 2) {
  const server = teamServer();
  const alle = [computer(server, "A", grund())];
  assert.equal((await alle[0].abgleichen({ teilen: true })).art, "gesendet");
  for (let i = 1; i < anzahl; i++) {
    const leer = neueOrganisation("Rechner " + i, "2027-01-02T00:00:00.000Z", "0.3.0");
    const d = tm.beigetreteneOrganisation(leer, { einladung: { plan_id: "plan-1" }, team_schluessel: SCHLUESSEL }, { adresse: "team.antrag3000.de:8443", geraet_name: "R" + i, ausweis_pem: ZERT }, HEUTE);
    const c = computer(server, "BCD"[i - 1], d, { sonst: SONST });
    await c.abgleichen();
    alle.push(c);
  }
  return [server, ...alle];
}
async function bisRuhe(...alle) {
  for (let i = 0; i < 12; i++) {
    const art = [];
    for (const r of alle) art.push((await r.abgleichen()).art);
    if (art.every((x) => x === "aktuell")) {
      for (const r of alle) assert.equal(stand(r.daten), stand(alle[0].daten), "nach der Ruhe haben alle denselben Stand");
      return i;
    }
  }
  assert.fail("keine Ruhe – die Computer schicken sich gegenseitig ihren Stand");
}

// ---- Hin und zurück, lokale Merker ------------------------------------------------

await test("Beitreten: alles kommt an – ohne die Merker und Notizen des anderen Computers", async () => {
  const [, a, b] = await rechner();
  assert.equal(stand(a.daten), stand(b.daten));
  const l = finde(b.daten, "weblinks", "wl-lea");
  assert.equal(l.seite_schluessel, "S-wl-lea", "B kann den Link kopieren");
  assert.equal(l.gemeldet, false, "B weiß nicht, ob der Server ihn kennt – nochmal melden schadet nicht");
  assert.equal(finde(b.daten, "anfragen", "an1").gemeldet, false);
  assert.deepEqual(finde(b.daten, "produktionen", "p").szenen.map((s) => s.name), ["Am Hafen"]);
  assert.equal(finde(b.daten, "probeplaene", "pp1").bloecke[0].notiz, "", "interne Notiz bleibt bei A");
  assert.equal(finde(a.daten, "probeplaene", "pp1").bloecke[0].notiz, "nur hier");
  assert.equal(bkl.aeltester(b.daten).id, bkl.aeltester(a.daten).id, "beide nehmen für neue Links denselben Schlüssel");
});

await test("Merker und Antworten bleiben je Computer, auch wenn das Team den Eintrag ändert", () => {
  const a = { ...grund(), anfragen: [anfrage("an1", { meldungen: { lea: { antworten: [{ tag: "2027-02-01", teil: "", wert: "kann" }], geaendert_am: "x" } }, abgeholt_am: "2027-01-01" })] };
  const nurKlaeren = zusammen(a, senden(a), aendern(a, "anfragen", "an1", { klaeren: ["lea"] }));
  const x = finde(nurKlaeren.daten, "anfragen", "an1");
  assert.deepEqual(x.klaeren, ["lea"]);
  assert.ok(x.meldungen.lea && x.abgeholt_am, "abgeholte Antworten bleiben");
  assert.equal(x.gemeldet, true, "„Klären“ geht den Server nichts an");
  assert.deepEqual(nurKlaeren.hinweise, []);
  const frist = zusammen(a, senden(a), aendern(a, "anfragen", "an1", { frist: "2027-01-25" }));
  assert.equal(finde(frist.daten, "anfragen", "an1").gemeldet, false, "anderer Stand: nochmal melden");
  assert.ok(finde(frist.daten, "anfragen", "an1").meldungen.lea);
  assert.deepEqual(frist.hinweise, [{ art: "geaendert", liste: "anfragen", id: "an1" }]);
});

// ---- Briefkasten ---------------------------------------------------------------------

await test("Briefkasten-Schlüssel: kommen nur dazu, gehen nie verloren", () => {
  const a = grund();
  const basis = senden(a);
  const dort = { ...a, briefkaesten: [paar("b", "2026-11-01")] }; // Team hat meinen nicht (mehr) und einen neuen
  const r = zusammen(a, basis, dort);
  assert.deepEqual(r.daten.briefkaesten.map((x) => x.angelegt_am).sort(), ["2026-11-01", "2026-12-01"]);
  assert.equal(r.senden, true, "mein Schlüssel geht wieder ans Team");
  assert.deepEqual(r.hinweise, [], "reine Technik: kein Hinweis");
  const hierWeg = zusammen({ ...a, briefkaesten: [] }, basis, a);
  assert.equal(hierWeg.daten.briefkaesten.length, 1, "hier fehlend heißt nicht gelöscht");
});

// ---- Links -----------------------------------------------------------------------------

await test("Gesperrter Link: bleibt gesperrt – egal wer sperrt und was der andere gleichzeitig ändert", () => {
  const a = grund();
  const basis = senden(a);
  const gesperrt = wl.linkSperren(a, "wl-lea", HEUTE);
  const verlaengert = wl.ablaufSetzen(a, "wl-lea", "2027-12-31", HEUTE);
  for (const [hier, dort] of [[gesperrt, verlaengert], [verlaengert, gesperrt], [a, gesperrt], [gesperrt, a]]) {
    const r = zusammen(hier, basis, dort);
    const l = finde(r.daten, "weblinks", "wl-lea");
    assert.equal(l.gesperrt_am, HEUTE);
    assert.ok(!("seite_schluessel" in l) && !("kalender_schluessel" in l), "Schlüssel sind weg");
    assert.equal(l.seite_fp, "fp-wl-lea", "Fingerabdruck bleibt: Berichte von unterwegs gehen noch auf");
    assert.equal(l.gemeldet, false, "die Sperre muss zum Server");
    assert.deepEqual(r.konflikte, []);
  }
});

await test("Link verschwindet nie durch das Team (z. B. nach einer alten Sicherung dort)", () => {
  const a = wl.linkSperren(grund(), "wl-lea", HEUTE);
  const r = zusammen(a, senden(a), { ...a, weblinks: [] });
  assert.equal(r.daten.weblinks.length, 1);
  assert.equal(r.senden, true);
});

await test("… und der eigene Stand geht danach wirklich wieder ans Team (nicht „schon gesendet“)", async () => {
  const [server, a, b] = await rechner();
  await bisRuhe(a, b);
  // Das Team verliert den Link: Ein Computer schickt einen Stand ohne ihn.
  await b.speichern((d) => ({ ...d, weblinks: [], teamstand: { ...d.teamstand, basis: { ...d.teamstand.basis, listen: { ...d.teamstand.basis.listen, weblinks: [] } } } }));
  assert.equal((await b.abgleichen()).art, "gesendet");
  assert.deepEqual(server.zeile().stufe2.weblinks, []);
  assert.equal((await a.abgleichen()).art, "gesendet", "A hat genau seinen alten Stand – muss aber senden");
  assert.equal(server.zeile().stufe2.weblinks.length, 1);
  await bisRuhe(a, b);
  assert.equal(b.daten.weblinks.length, 1);
});

await test("„Gültig bis“ auf beiden geändert: der frühere Tag, ohne Konflikt-Karte", () => {
  const a = grund();
  const basis = senden(a);
  const x = wl.ablaufSetzen(a, "wl-lea", "2027-03-01", HEUTE);
  const y = wl.ablaufSetzen(a, "wl-lea", "2027-05-01", HEUTE);
  for (const r of [zusammen(x, basis, y), zusammen(y, basis, x)]) {
    assert.equal(finde(r.daten, "weblinks", "wl-lea").gueltig_bis, "2027-03-01");
    assert.deepEqual(r.konflikte, []);
  }
});

await test("Zwei Computer stellen gleichzeitig einen Link für dieselbe Person aus: einer bleibt, einer wird gesperrt", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => wl.linkAnlegen(d, "kim", HEUTE, "2027-06-30"));
  await b.speichern((d) => wl.linkAnlegen(d, "kim", HEUTE, "2027-06-30"));
  const vonA = wl.linkVon(a.daten, "kim").id;
  await bisRuhe(a, b);
  for (const c of [a, b]) {
    const kims = c.daten.weblinks.filter((l) => l.person_id === "kim");
    assert.equal(kims.length, 2);
    assert.deepEqual(kims.filter((l) => !l.gesperrt_am).map((l) => l.id), [vonA], "der schon beim Team liegende bleibt");
  }
  const h = ta.teamstandVon(b.daten).hinweise.find((x) => x.art === "link_doppelt");
  assert.match(h.titel, /Kim/);
});

await test("Umstieg: Der beim Server gemeldete Link bleibt, nicht der nie gemeldete des anderen Computers", () => {
  const a = { ...grund(), weblinks: [link("wl-z", "kim", { angelegt_am: "2026-12-20", gemeldet: true })] };
  const dort = { ...a, weblinks: [link("wl-a", "kim", { angelegt_am: "2026-12-01" })] };
  const r = zusammen(a, { ...senden(a), listen: { ...senden(a).listen, weblinks: [] } }, dort);
  assert.deepEqual(r.daten.weblinks.filter((l) => !l.gesperrt_am).map((l) => l.id), ["wl-z"]);
});

// ---- Anfragen ----------------------------------------------------------------------------

await test("Beendete Anfrage kommt nicht zurück, auch wenn der andere sie gleichzeitig ändert", () => {
  const a = grund();
  const basis = senden(a);
  const beendet = anf.anfrageBeenden(a, "an1", HEUTE);
  const geaendert = aendern(a, "anfragen", "an1", { frist: "2027-01-28", gemeldet: false });
  for (const [hier, dort] of [[beendet, geaendert], [geaendert, beendet], [a, beendet]]) {
    const r = zusammen(hier, basis, dort);
    assert.equal(finde(r.daten, "anfragen", "an1").beendet_am, HEUTE);
    assert.deepEqual(r.konflikte, []);
  }
  // Auf einem schon aufgeräumten: ganz weg schlägt alles.
  assert.deepEqual(zusammen(geaendert, basis, { ...a, anfragen: [] }).daten.anfragen, []);
  assert.deepEqual(zusammen({ ...a, anfragen: [] }, basis, beendet).daten.anfragen, []);
});

await test("Offene Anfrage auf beiden geändert: Konflikt zum Wählen – aber eine beendete weckt er nicht auf", () => {
  const a = grund();
  const basis = senden(a);
  const hier = { ...aendern(a, "anfragen", "an1", { frist: "2027-01-28" }), teamstand: { basis, version: 1 } };
  const dort = senden(aendern(a, "anfragen", "an1", { person_ids: ["lea"] }));
  const r = ta.einarbeiten(hier, dort, { version: 2, heute: HEUTE });
  const [k] = ta.teamstandVon(r.daten).konflikte;
  assert.equal(k.liste, "anfragen");
  assert.ok(!/unbekannt|Eintrag/.test(k.titel), k.titel);
  const gewaehlt = ta.fassungWaehlen(r.daten, ta.konfliktSchluessel(k), "team");
  assert.deepEqual(finde(gewaehlt, "anfragen", "an1").person_ids, ["lea"]);
  assert.equal(finde(gewaehlt, "anfragen", "an1").gemeldet, false);
  const vorbei = anf.anfrageBeenden(r.daten, "an1", HEUTE);
  assert.throws(() => ta.fassungWaehlen(vorbei, ta.konfliktSchluessel(k), "team"), /beendet/);
});

await test("„Klären“ von beiden bleibt", () => {
  const a = grund();
  const r = zusammen(aendern(a, "anfragen", "an1", { klaeren: ["max"] }), senden(a), aendern(a, "anfragen", "an1", { klaeren: ["lea"] }));
  assert.deepEqual(finde(r.daten, "anfragen", "an1").klaeren, ["lea", "max"]);
  assert.deepEqual(r.konflikte, []);
});

// ---- Eingang -------------------------------------------------------------------------------

await test("Derselbe Bericht auf beiden geholt: ein Eintrag – auch mit alter, zufälliger Kennung", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => ({ ...d, berichte_eingang: [bericht("zufall-alt", 1)] }));
  await b.speichern((d) => ({ ...d, berichte_eingang: [bericht("be-neu", 1)] }));
  await bisRuhe(a, b);
  for (const c of [a, b]) assert.equal(c.daten.berichte_eingang.length, 1);
});

await test("Neuere Fassung ersetzt den offenen Bericht; erledigt bleibt erledigt", () => {
  const a = { ...grund(), berichte_eingang: [bericht("be1", 1)] };
  const basis = senden(a);
  const neu = zusammen(a, { ...basis, listen: { ...basis.listen, berichte_eingang: [] } }, { ...a, berichte_eingang: [bericht("be2", 2)] });
  assert.deepEqual(neu.daten.berichte_eingang.map((e) => e.id), ["be2"]);
  const uebernommen = { ...a, berichte_eingang: [bericht("be1", 1, { erledigt: "uebernommen", erledigt_am: "2027-01-02T09:00:00.000Z" })] };
  const verworfen = { ...a, berichte_eingang: [bericht("be1", 1, { erledigt: "verworfen", erledigt_am: "2027-01-02T08:00:00.000Z" })] };
  for (const [hier, dort] of [[a, uebernommen], [uebernommen, a], [uebernommen, verworfen], [verworfen, uebernommen]]) {
    const r = zusammen(hier, basis, dort);
    assert.equal(r.daten.berichte_eingang[0].erledigt, "uebernommen");
    assert.equal(r.daten.berichte_eingang[0].geholt_am, "2027-01-01T22:10:00.000Z", "Merker bleibt");
    assert.deepEqual(r.konflikte, []);
  }
});

await test("Aufgeräumter alter Bericht kommt nicht vom anderen Computer zurück", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => ({ ...d, berichte_eingang: [bericht("be1", 1, { erledigt: "uebernommen", erledigt_am: "2026-10-01T00:00:00.000Z" })] }));
  await bisRuhe(a, b);
  assert.equal(b.daten.berichte_eingang.length, 1);
  await a.speichern((d) => ({ ...d, berichte_eingang: [] }));
  await bisRuhe(a, b);
  assert.equal(b.daten.berichte_eingang.length, 0);
});

// ---- Probepläne und Szenen (PP6) --------------------------------------------------------------

await test("Probeplan: Änderung vom Team kommt an, die eigene Block-Notiz bleibt", () => {
  const a = grund();
  const dort = aendern(a, "probeplaene", "pp1", { ganz: [{ typ: "person", person_id: "kim" }], bloecke: [block("bl1", "10:00", "11:30", { notiz: "fremd" }), block("bl2", "11:30", "12:00")] });
  const r = zusammen(a, senden(a), dort);
  const p = finde(r.daten, "probeplaene", "pp1");
  assert.deepEqual(p.bloecke.map((b) => [b.id, b.bis, b.notiz]), [["bl1", "11:30", "nur hier"], ["bl2", "12:00", ""]]);
  assert.deepEqual(p.ganz, [{ typ: "person", person_id: "kim" }]);
  for (const f of ["termin_id", "probe_von", "freigegeben_am", "geaendert_am"]) assert.ok(f in p, f);
});

await test("Zwei legen gleichzeitig einen Ablauf zur selben Probe an: einer bleibt, der andere ist wählbar", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => ({ ...d, probeplaene: [...d.probeplaene, plan("pp-x", "t2", [block("x", "10:00", "11:00", { inhalt: "von A" })])] }));
  await b.speichern((d) => ({ ...d, probeplaene: [...d.probeplaene, plan("pp-b", "t2", [block("b", "10:00", "12:00", { inhalt: "von B", notiz: "B intern" })])] }));
  await bisRuhe(a, b);
  for (const c of [a, b]) assert.equal(c.daten.probeplaene.filter((p) => p.termin_id === "t2").length, 1, "nur ein Ablauf je Probe");
  const gilt = b.daten.probeplaene.find((p) => p.termin_id === "t2");
  assert.equal(gilt.id, "pp-b");
  assert.equal(gilt.bloecke[0].notiz, "B intern");
  const k = ta.teamstandVon(b.daten).konflikte.find((x) => x.liste === "probeplaene");
  assert.equal(k.team.bloecke[0].inhalt, "von A", "der andere Ablauf ist nicht verloren");
  assert.deepEqual(ta.teamstandVon(b.daten).hinweise.filter((h) => h.liste === "probeplaene" && h.art === "neu" && h.id !== "pp1"), [], "kein zweiter Hinweis auf einen Ablauf, den es nicht mehr gibt");
  const gewaehlt = ta.fassungWaehlen(b.daten, ta.konfliktSchluessel(k), "team");
  const blockDort = gewaehlt.probeplaene.find((p) => p.termin_id === "t2").bloecke[0];
  assert.deepEqual([blockDort.inhalt, blockDort.notiz], ["von A", ""]);
  // Hin und zurück: Die eigene interne Notiz ist wieder da – und bleibt auf diesem Computer.
  const zurueck = ta.fassungWaehlen(gewaehlt, ta.konfliktSchluessel(k), "mein");
  assert.equal(zurueck.probeplaene.find((p) => p.termin_id === "t2").bloecke[0].notiz, "B intern");
  for (const d of [gewaehlt, zurueck]) assert.ok(!JSON.stringify(pakete(d)).includes("B intern"), "Notiz geht nie ans Team");
  assert.ok(ta.unterschiede(k.mein, k.team, b.daten).find((u) => u.feld === "bloecke").team.includes("von A"), "Unterschied ist lesbar");
});

await test("Team löscht eine Probe: Ablauf geht mit – außer er wurde hier gerade geändert", () => {
  const a = grund();
  const basis = senden(a);
  const dort = { ...a, termine: a.termine.filter((t) => t.id !== "t1"), probeplaene: [] };
  const weg = zusammen(a, basis, dort);
  assert.equal(finde(weg.daten, "termine", "t1"), undefined);
  assert.deepEqual(weg.daten.probeplaene, []);
  // Auch wenn im Paket des Teams noch der (unveränderte) Ablauf steht.
  const rest = zusammen(a, basis, { ...dort, probeplaene: a.probeplaene });
  assert.equal(finde(rest.daten, "termine", "t1"), undefined);
  assert.deepEqual(rest.daten.probeplaene, []);
  const r = zusammen(aendern(a, "probeplaene", "pp1", { probe_von: "09:00" }), basis, dort);
  assert.ok(finde(r.daten, "termine", "t1") && finde(r.daten, "probeplaene", "pp1"), "beide bleiben");
  assert.deepEqual(r.hinweise.find((h) => h.liste === "termine").gruende, ["1 Probeplan"]);
});

// ---- Umstieg ------------------------------------------------------------------------------------

/** Pakete, wie sie eine ältere Dispo schickt. "v1" = vor den Raumsperren, "rl2" = Version 2 nur mit Raumsperren. */
function alt(d, art) {
  const [p3, p2] = pakete(d);
  for (const l of ["weblinks", "briefkaesten", "anfragen", "berichte_eingang", "probeplaene", "produktionen", ...(art === "v1" ? ["raumsperren"] : [])]) delete p2[l];
  p2.version = art === "v1" ? 1 : 2;
  return st.ausPaketen(p3, p2);
}
/** Gemerkter gemeinsamer Stand, wie ihn eine ältere Dispo gespeichert hat. */
function alteBasis(d, art) {
  const s = JSON.parse(JSON.stringify(st.geteilterStand(d)));
  for (const l of ["weblinks", "briefkaesten", "anfragen", "berichte_eingang", "probeplaene", ...(art === "v1" ? ["raumsperren"] : [])]) delete s.listen[l];
  for (const p of s.listen.produktionen) delete p.szenen;
  return s;
}
const inhalt = (d) => Object.fromEntries(["weblinks", "briefkaesten", "anfragen", "berichte_eingang", "probeplaene"].map((l) => [l, d[l]]));

for (const art of ["v1", "rl2"]) {
  await test(`Umstieg (${art}): Was im alten Paket fehlt, ist „nicht angegeben“ – nichts wird gelöscht, kein Scheinkonflikt`, () => {
    const a = { ...grund(), berichte_eingang: [bericht("be1", 1)] };
    const geaendert = aendern(a, "produktionen", "p", { titel: "Salz im Wind" });
    for (const basis of [alteBasis(a, art), JSON.parse(JSON.stringify(st.geteilterStand(a)))]) {
      const r = T.zusammenfuehren(a, basis, alt(geaendert, art), { heute: HEUTE });
      assert.deepEqual(inhalt(r.daten), inhalt(a), "alles Eigene ist noch da");
      assert.equal(finde(r.daten, "produktionen", "p").titel, "Salz im Wind", "die Änderung des Teams kommt trotzdem an");
      assert.deepEqual(finde(r.daten, "produktionen", "p").szenen, a.produktionen[0].szenen, "Szenen bleiben");
      assert.deepEqual(r.konflikte, []);
      assert.deepEqual(r.hinweise, [{ art: "geaendert", liste: "produktionen", id: "p" }]);
      assert.equal(r.senden, true, "der eigene Teil geht jetzt ans Team");
    }
  });
}

await test("Umstieg: ein Computer ohne Szenen verdrängt die Szenen des anderen nicht", () => {
  const a = grund();
  const ohne = aendern(a, "produktionen", "p", { szenen: [] });
  // B (ohne Szenen) bekommt das erste neue Paket von A.
  const r = T.zusammenfuehren(ohne, alteBasis(ohne, "v1"), senden(a), { heute: HEUTE });
  assert.equal(finde(r.daten, "produktionen", "p").szenen.length, 1);
  assert.deepEqual(r.konflikte, []);
});

await test("Umstieg: Nichts Neues eingetragen – kein Hin und Her mit einer älteren Dispo", () => {
  const leer = { ...aendern(grund(), "produktionen", "p", { szenen: [] }), weblinks: [], briefkaesten: [], anfragen: [], berichte_eingang: [], probeplaene: [] };
  assert.equal(T.zusammenfuehren(leer, alteBasis(leer, "v1"), alt(leer, "v1"), { heute: HEUTE }).senden, false);
});

await test("Eine leere Liste heißt dagegen leer: Szenen und Probeplan lassen sich löschen", () => {
  const a = grund();
  const r = zusammen(a, senden(a), { ...aendern(a, "produktionen", "p", { szenen: [] }), probeplaene: [] });
  assert.deepEqual(finde(r.daten, "produktionen", "p").szenen, []);
  assert.deepEqual(r.daten.probeplaene, []);
});

// ---- Nichts Geheimes am Bildschirm, Ruhe bei beliebiger Reihenfolge ------------------------------------

/** Zufall mit festem Anfang: Ein Fehler lässt sich so genau nachspielen. */
// ---- Zuletzt verschickt und Personengruppen (S4b) --------------------------------------------

await test("Vermerk und Personengruppe kommen vollständig beim anderen Computer an – ohne Meldungs-Lärm", async () => {
  const [server, a, b] = await rechner();
  const mappe = verm("v2", { art: "mappe", optionen: { gastspiel_id: "gs", telefon: true, abgesagte: true }, gastgeber: true });
  const spielplan = verm("v3", { art: "spielplan", optionen: { bis: "2027-03-31", ohne: ["p"] }, gruppen: ["g1"], externe: [{ gruppe_id: "g1", zahl: 2 }], ohne: ["kim"] });
  await a.speichern((d) => [verm("v1"), mappe, spielplan].reduce((x, y) => vl.eintragen(x, y, HEUTE), pg.gruppeSetzen(d, gruppe("g1", "Presse", PRESSE))));
  await bisRuhe(a, b);
  const nachId = (x) => x.toSorted((p, q) => (p.id < q.id ? -1 : 1));
  assert.deepEqual(nachId(b.daten.versand), nachId(a.daten.versand));
  assert.deepEqual(b.daten.personengruppen, a.daten.personengruppen);
  assert.ok(pg.nurSpielplan(b.daten.personengruppen[0]), "die Sperre „nur Spielplan“ reist mit");
  const h = ta.teamstandVon(b.daten).hinweise;
  assert.deepEqual(h.filter((x) => x.liste === "versand"), []);
  assert.equal(h.find((x) => x.liste === "personengruppen").titel, "Personengruppe „Presse“");
  assert.equal(server.zeile().stufe2.version, 3);
});

await test("Gelöschte Gruppe bleibt gelöscht – auch beim anderen Computer, ohne Hin und Her", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => pg.gruppeSetzen(pg.gruppeSetzen(d, gruppe("g1", "Presse", PRESSE)), gruppe("g2", "Leitung")));
  await bisRuhe(a, b);
  await a.speichern((d) => pg.gruppeLoeschen(d, "g1"));
  await bisRuhe(a, b);
  for (const c of [a, b]) assert.deepEqual(c.daten.personengruppen.map((g) => g.id), ["g2"]);
  for (const l of Object.keys(st.GETEILT)) assert.ok(MITWIRKENDE_LISTEN.has(l) || T.LOESCH_REIHENFOLGE.includes(l), l + ": Löschungen vom Team kämen nie an");
});

await test("Gruppe auf beiden geändert: Konflikt mit lesbaren Fassungen, „fuer“ und „externe“ immer zusammen", () => {
  const a = pg.gruppeSetzen(grund(), gruppe("g1", "Presse"));
  const dort = pg.gruppeSetzen(a, gruppe("g1", "Presse", PRESSE));
  const hier = pg.gruppeSetzen(a, gruppe("g1", "Presse neu", { personen: ["lea", "kim"] }));
  const r = zusammen(hier, senden(a), dort);
  const k = r.konflikte.find((x) => x.liste === "personengruppen");
  assert.ok(k);
  const u = Object.fromEntries(ta.unterschiede(k.mein, k.team, r.daten).map((x) => [x.name, [x.mein, x.team]]));
  assert.deepEqual(u, { Name: ["Presse neu", "Presse"], Personen: ["Lea, Kim", "Lea"], Wofür: ["–", "nur für den Spielplan"], "Von außerhalb": ["–", "Anna Extern <anna@zeitung.example>, kultur@radio.example"] });
  assert.deepEqual(T.teamFassungNehmen(r.daten, k).personengruppen, [dort.personengruppen[0]]);
});

await test("„Ist verschickt“: gilt überall, die früheste Zeit bleibt, und es schlägt „doch nicht verschickt“", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => vl.eintragen(vl.eintragen(d, verm("v1"), HEUTE), verm("v2"), HEUTE));
  await bisRuhe(a, b);
  await a.speichern((d) => vl.verschickt(d, "v1", "2027-01-02T10:00:00.000Z"));
  await b.speichern((d) => vl.verschickt(d, "v1", "2027-01-02T09:00:00.000Z"));
  // v2: A wirft weg, B weiß es besser.
  await a.speichern((d) => vl.verwerfen(d, "v2"));
  await b.speichern((d) => vl.verschickt(d, "v2", "2027-01-02T09:30:00.000Z"));
  await bisRuhe(a, b);
  for (const c of [a, b]) {
    assert.equal(finde(c.daten, "versand", "v1").verschickt_am, "2027-01-02T09:00:00.000Z");
    assert.equal(finde(c.daten, "versand", "v2").verschickt_am, "2027-01-02T09:30:00.000Z");
    assert.deepEqual(ta.teamstandVon(c.daten).konflikte, []);
  }
});

await test("Weggeworfen oder nach einem Jahr aufgeräumt: kommt vom anderen Computer nicht zurück", async () => {
  const [, a, b] = await rechner();
  await a.speichern((d) => ({ ...d, versand: [verm("weg"), vs.alsVerschickt(verm("alt", { datum: "2026-01-12" }), "2026-01-11T08:00:00.000Z")] }));
  await bisRuhe(a, b);
  assert.equal(b.daten.versand.length, 2);
  await a.speichern((d) => vl.verwerfen(d, "weg"));
  await b.speichern((d) => vl.eintragen(d, verm("neu", { rechner: "R1" }), "2027-02-01"));
  await bisRuhe(a, b);
  for (const c of [a, b]) assert.deepEqual(c.daten.versand.map((x) => x.id), ["neu"]);
});

await test("Umstieg auf S4b: Beide Computer hatten schon eigene Gruppen und Vermerke – nichts geht verloren", async () => {
  const [, a, b] = await rechner();
  // So sieht ein gemerkter gemeinsamer Stand aus 0.2.0 aus: ohne die beiden Listen.
  const alt = (d, name) => {
    const { versand: _, personengruppen: __, ...listen } = d.teamstand.basis.listen;
    return { ...d, teamstand: { ...d.teamstand, basis: { ...d.teamstand.basis, listen } }, versand: [verm("v-" + name)], personengruppen: [gruppe("g-" + name, "Leitung")] };
  };
  await a.speichern((d) => alt(d, "a"));
  await b.speichern((d) => alt(d, "b"));
  await bisRuhe(a, b);
  for (const c of [a, b]) {
    assert.deepEqual(c.daten.versand.map((x) => x.id).sort(), ["v-a", "v-b"]);
    assert.deepEqual(c.daten.personengruppen.map((x) => x.id).sort(), ["g-a", "g-b"]);
    assert.deepEqual(pg.doppelteNamen(c.daten), ["Leitung"], "Hinweis statt stillem Zusammenlegen");
  }
});

await test("Umstieg auf S4b: Ein Paket aus 0.2.0 sagt nichts über die neuen Listen – es löscht sie nicht", () => {
  const a = vl.eintragen(pg.gruppeSetzen(grund(), gruppe("g1", "Presse", PRESSE)), verm("v1"), HEUTE);
  const [p3, p2] = pakete({ ...a, versand: [], personengruppen: [] });
  delete p2.versand;
  delete p2.personengruppen;
  assert.equal(p2.version, 2);
  const r = T.zusammenfuehren(a, senden(a), st.ausPaketen(p3, p2), { heute: HEUTE });
  assert.deepEqual([r.daten.versand, r.daten.personengruppen], [a.versand, a.personengruppen]);
  assert.equal(r.senden, true, "geht danach wieder ans Team");
  // Und eine Dispo 0.2.0 (höchstens Version 2) nimmt unser Paket nicht an, statt die Listen zu verlieren.
  assert.ok(pakete(a)[1].version > 2);
});

await test("Größe: ein volles Jahr „Zuletzt verschickt“ passt bequem in den verschlossenen Block (Server: 4 MB)", () => {
  const leute = Array.from({ length: 60 }, () => crypto.randomUUID());
  const versand = Array.from({ length: 420 }, () => ({ ...verm(crypto.randomUUID(), { empfaenger: leute }), verschickt_am: "2027-01-02T10:00:00.000Z" }));
  const groesse = JSON.stringify(st.stufe2Paket({ ...grund(), versand })).length;
  assert.ok(groesse < 1_300_000, `${groesse} Zeichen`);
});

function zufall(start) {
  let x = start;
  return (k) => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return Math.floor((x / 2147483648) * k);
  };
}

await test("200 zufällige Abläufe mit drei Computern: immer Ruhe, immer derselbe Stand, gesperrt und beendet bleiben es", async () => {
  for (let lauf = 1; lauf <= 200; lauf++) {
    const w = zufall(lauf * 7919);
    const [, ...alle] = await rechner(3);
    const gesperrt = new Set();
    const beendet = new Set();
    const schluessel = new Set();
    const verschickt = new Set();
    let nr = 0;
    const tun = [
      (d) => { const l = wl.linkVon(d, "lea"); if (!l) return d; gesperrt.add(l.id); return wl.linkSperren(d, l.id, HEUTE); },
      (d) => { const p = ["lea", "max", "kim"][w(3)]; return wl.linkVon(d, p) ? d : wl.linkAnlegen(d, p, HEUTE, "2027-06-30"); },
      (d) => { const l = wl.linkVon(d, "lea"); return l ? wl.ablaufSetzen(d, l.id, ["2027-03-01", "2027-04-01", "2027-05-01"][w(3)], HEUTE) : d; },
      (d) => { const b = paar("bcdefgh"[w(7)], "2026-12-0" + (1 + w(9))); schluessel.add(b.id); return bkl.dazulegen(d, b); },
      (d) => { const a = anf.offeneAnfragen(d)[0]; if (!a) return d; beendet.add(a.id); return anf.anfrageBeenden(d, a.id, HEUTE); },
      (d) => { const a = anf.offeneAnfragen(d)[0]; return a ? aendern(d, "anfragen", a.id, { frist: "2027-01-2" + w(9), gemeldet: false }) : d; },
      (d) => (d.anfragen[0] ? anf.klaerenUmschalten(d, d.anfragen[0].id, ["lea", "max"][w(2)]) : d),
      (d) => ({ ...d, berichte_eingang: [...d.berichte_eingang.filter((e) => e.erledigt), bericht(`be${lauf}-${++nr}`, 1 + w(3))] }),
      (d) => ({ ...d, berichte_eingang: d.berichte_eingang.map((e) => (e.erledigt ? e : { ...e, erledigt: ["uebernommen", "verworfen"][w(2)], erledigt_am: `2027-01-02T0${w(9)}:00:00.000Z` })) }),
      (d) => ({ ...d, probeplaene: [...d.probeplaene.filter((p) => p.termin_id !== "t2"), plan(`pp${w(1000)}`, "t2", [block("b" + ++nr, "10:00", "11:00", { inhalt: "n" + nr })])] }),
      (d) => ({ ...d, probeplaene: d.probeplaene.filter((p) => p.termin_id !== "t2") }),
      (d) => aendern(d, "produktionen", "p", (p) => ({ szenen: [...p.szenen, { id: "sz" + ++nr, name: "Szene " + nr, seiten: "", dauer_min: null, rollen: [] }] })),
      (d) => ({ ...d, termine: d.termine.filter((t) => t.id !== "t2"), probeplaene: d.probeplaene.filter((p) => p.termin_id !== "t2") }),
      // S4b – häufiger als der Rest, damit sich die drei Computer wirklich in die Quere kommen.
      (d) => vl.eintragen(d, verm("vm" + ++nr, { datum: ["2026-01-12", "2027-01-12"][w(2)] }), ["2027-01-02", "2027-02-01"][w(2)]),
      ...[1, 2].map(() => (d) => { const x = d.versand[w(d.versand.length || 1)]; if (!x) return d; if (x.datum > "2026-06") verschickt.add(x.id); return vl.verschickt(d, x.id, `2027-01-02T0${w(9)}:00:00.000Z`); }),
      (d) => (d.versand.length ? vl.verwerfen(d, d.versand[w(d.versand.length)].id) : d),
      ...[1, 2].map(() => (d) => pg.gruppeSetzen(d, gruppe("gr" + w(3), "Gruppe " + ++nr, w(2) ? PRESSE : {}))),
      (d) => pg.gruppeLoeschen(d, "gr" + w(3)),
    ];
    for (let i = 0; i < 20; i++) {
      const c = alle[w(3)];
      if (w(3)) await c.speichern(tun[w(tun.length)]);
      else await c.abgleichen();
    }
    try {
      await bisRuhe(...alle);
    } catch (e) {
      throw new Error(`Lauf ${lauf}: ${e.message}`);
    }
    for (const c of alle) {
      const d = c.daten;
      for (const id of gesperrt) assert.ok(finde(d, "weblinks", id)?.gesperrt_am, `Lauf ${lauf}: ${id} wieder offen`);
      for (const id of beendet) assert.ok(finde(d, "anfragen", id)?.beendet_am, `Lauf ${lauf}: ${id} wieder offen`);
      for (const id of verschickt) assert.ok(finde(d, "versand", id)?.verschickt_am, `Lauf ${lauf}: ${id} ging raus und ist verschwunden`);
      for (const g of d.personengruppen) assert.equal(!!g.externe, g.fuer === "spielplan", `Lauf ${lauf}: Gruppe halb von hier, halb von dort`);
      for (const id of schluessel) assert.ok(finde(d, "briefkaesten", id), `Lauf ${lauf}: Schlüssel verloren`);
      const aktiv = d.weblinks.filter((l) => !l.gesperrt_am).map((l) => l.person_id);
      assert.equal(new Set(aktiv).size, aktiv.length, `Lauf ${lauf}: zwei gültige Links für eine Person`);
      const proben = d.probeplaene.map((p) => p.termin_id);
      assert.equal(new Set(proben).size, proben.length, `Lauf ${lauf}: zwei Abläufe für eine Probe`);
      // Konflikte zeigen beide Fassungen am Bildschirm – nie von Listen mit Geheimnissen.
      const k = ta.teamstandVon(d).konflikte;
      assert.ok(k.every((x) => !MITWIRKENDE_LISTEN.has(x.liste) || x.liste === "anfragen"), `Lauf ${lauf}: Konflikt mit Geheimnis`);
      assert.equal(new Set(k.map(ta.konfliktSchluessel)).size, k.length, `Lauf ${lauf}: doppelte Konflikt-Kennung`);
    }
  }
});

// ---- Melden und Abholen von jedem Computer (D3b-5d) ------------------------------------

/** Die echte Automatik (mitlaufen.js) auf einem Computer. Wecker laufen nicht; gesendet wird mit senden(). */
function automatik(c) {
  const m = mitlaufen({ lesen: () => c.daten, speichern: (_id, fn) => c.speichern(fn), aufruf: c.aufruf, heute: () => HEUTE, uhr: { setTimeout: () => 1, clearTimeout: () => {} }, jetzt: () => "2027-01-02T10:00:00.000Z" });
  c.senden = async () => {
    const r = await m.teilen("x").catch((e) => ({ art: "fehler", text: e.message }));
    await m.leerlauf();
    return r;
  };
  c.takt = async () => {
    await m.abfragen("x");
    await m.leerlauf();
  };
  return c;
}
/** Das Handy schickt einen Abendbericht (nächste Fassung). */
function vomHandy(server, zuschauer, minute) {
  const alt = server.berichte.get("v1|lea");
  const inhalt = { format: "dispo-abendbericht", version: 1, termin_id: "v1", einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "21:00", zuschauer, rollstuhl: null, keine_vorkommnisse: true, vorkommnisse: "", geschrieben_am: "" };
  const b = { termin_id: "v1", person_id: "lea", link_id: "wl-lea", fassung: (alt?.fassung ?? 0) + 1, enc: "QUFB", text: Buffer.from(JSON.stringify(inhalt)).toString("base64url"), eingegangen_am: `2027-01-01 22:${String(minute).padStart(2, "0")}:00` };
  server.berichte.set("v1|lea", b);
  return b;
}
/** Antworten aller Personen als vergleichbarer Text. */
const kurzAntworten = (m) => JSON.stringify(Object.entries(m ?? {}).map(([p, x]) => [p, x.antworten]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
async function mitHandy(anzahl) {
  const server = teamServer();
  const d = aendern(grund(), "termine", "v1", { datum: "2027-01-01" });
  const alle = [automatik(computer(server, "A", { ...d, weblinks: d.weblinks.map((l) => ({ ...l, gemeldet: false })), anfragen: d.anfragen.map((a) => ({ ...a, gemeldet: false })) }))];
  assert.equal((await alle[0].senden()).art, "gesendet");
  for (let i = 1; i < anzahl; i++) {
    const leer = neueOrganisation("Rechner " + i, "2027-01-02T00:00:00.000Z", "0.3.0");
    const neu = tm.beigetreteneOrganisation(leer, { einladung: { plan_id: "plan-1" }, team_schluessel: SCHLUESSEL }, { adresse: "team.antrag3000.de:8443", geraet_name: "R" + i, ausweis_pem: ZERT }, HEUTE);
    const c = automatik(computer(server, "BCD"[i - 1], neu));
    await c.senden();
    alle.push(c);
  }
  // „Abgeholt“ löscht die Kopie: Der Bericht MUSS dann im verschlossenen Block liegen.
  // Verstöße sammeln statt werfen: Einen Fehler hielte die Automatik für „offline“.
  server.verstoesse = [];
  server.beobachten.abgeholt = (wer, b) => {
    const da = server.zeile().stufe2.berichte_eingang.some((e) => e.termin_id === b.termin_id && e.person_id === b.person_id && e.fassung === b.fassung && e.eingegangen_am === b.eingegangen_am);
    if (!da) server.verstoesse.push(`${wer} lässt einen Bericht löschen, der nicht im Team-Stand liegt`);
  };
  // Beenden löscht Antworten: Wer beendet, muss sie alle haben.
  server.geloescht = new Map(); // Anfrage -> Antworten beim Löschen
  server.beobachten.beenden = (wer, id, antworten) => {
    if (server.anfragen.has(id)) server.geloescht.set(id, kurzAntworten(Object.fromEntries(antworten)));
    const hier = finde(alle.find((_, i) => "ABCD"[i] === wer).daten, "anfragen", id);
    for (const [p, x] of antworten) if (JSON.stringify(hier?.meldungen?.[p]?.antworten) !== JSON.stringify(x.antworten)) server.verstoesse.push(`${wer} lässt Antworten löschen, die es nicht hat`);
  };
  return [server, ...alle];
}

await test("B legt einen Link an und sperrt einen: Die Automatik von B meldet beides, ohne den Gründer-Rechner", async () => {
  const [server, , b] = await mitHandy(2);
  await b.speichern((d) => wl.linkAnlegen(wl.linkSperren(d, "wl-lea", HEUTE), "max", HEUTE, "2027-06-30"));
  await b.senden();
  assert.equal(server.links.get("wl-lea").gesperrt, true);
  assert.equal(server.links.get(wl.linkVon(b.daten, "max").id).gesperrt, false);
  assert.equal(wl.ungemeldet(b.daten).length, 0);
  assert.deepEqual([...new Set(server.log.filter((x) => x.befehl === "links_abgleichen").map((x) => x.wer))], ["A", "B"]);
});

await test("B holt einen Abendbericht: erst ans Team, dann „abgeholt“ – A hat ihn danach auch, niemand doppelt", async () => {
  const [server, a, b] = await mitHandy(2);
  vomHandy(server, 80, 1);
  await b.takt();
  assert.equal(b.daten.berichte_eingang[0].inhalt.zuschauer, 80);
  assert.ok(server.berichte.get("v1|lea").text, "der Server hat seine Kopie noch");
  await b.senden();
  assert.equal(server.berichte.get("v1|lea").text, null, "jetzt darf er löschen");
  assert.deepEqual(server.verstoesse, []);
  await a.senden();
  assert.deepEqual(a.daten.berichte_eingang.map((e) => e.inhalt.zuschauer), [80]);
  // Beide holen gleichzeitig: ein Eintrag.
  vomHandy(server, 90, 2);
  await Promise.all([a.takt(), b.takt()]);
  await a.senden(); await b.senden(); await a.senden();
  for (const c of [a, b]) assert.deepEqual(c.daten.berichte_eingang.filter((e) => !e.erledigt).map((e) => e.inhalt.zuschauer), [90]);
});

await test("B beendet As Anfrage: B holt vorher die Antworten; A sieht „anderswo beendet“ und überschreibt nichts", async () => {
  const [server, a, b] = await mitHandy(2);
  const antwort = (...tage) => ({ antworten: tage.map((tag) => ({ tag, teil: "", wert: "kann_nicht" })), geaendert_am: "2027-01-01 10:00:00" });
  server.anfragen.get("an1").antworten.set("lea", antwort("2027-02-01"));
  await a.takt(); // A hat den ersten Stand
  server.anfragen.get("an1").antworten.set("lea", antwort("2027-02-01", "2027-02-05"));
  await b.speichern((d) => anf.anfrageBeenden(d, "an1", HEUTE));
  await b.senden();
  assert.ok(server.grab.has("an1"));
  assert.deepEqual(server.verstoesse, []);
  assert.equal(anf.uebernahmeStand(b.daten, finde(b.daten, "anfragen", "an1"), "lea"), "neu");
  await b.speichern((d) => anf.alleUebernehmen(d, "an1"));
  await b.senden();
  await a.senden();
  const hier = finde(a.daten, "anfragen", "an1");
  assert.equal(anf.uebernahmeStand(a.daten, hier, "lea"), "anderswo");
  assert.equal(finde(a.daten, "personen", "lea").sperrtermine.length, 2);
  // Entfernen geht von jedem Computer – für alle.
  await a.speichern((d) => anf.anfrageEntfernen(d, "an1", true));
  await a.senden();
  await b.senden();
  assert.deepEqual([a.daten.anfragen, b.daten.anfragen], [[], []]);
});

await test("Zwei legen gleichzeitig einen Link für Max an: einer gilt, die Sperre des anderen erreicht den Server", async () => {
  const [server, a, b] = await mitHandy(2);
  for (const c of [a, b]) {
    await c.speichern((d) => wl.linkAnlegen(d, "max", HEUTE, "2027-06-30"));
    await c.speichern(() => c.daten);
  }
  await a.senden(); await b.senden(); await a.senden(); await b.senden();
  const gueltig = a.daten.weblinks.filter((l) => l.person_id === "max" && !l.gesperrt_am);
  assert.equal(gueltig.length, 1);
  assert.deepEqual([...server.links].filter(([id, l]) => id !== "wl-lea" && !l.gesperrt).map(([id]) => id), [gueltig[0].id]);
});

await test("150 zufällige Abläufe mit drei Computern, Handys und Aussetzern: nichts geht verloren, der Server passt am Ende", async () => {
  for (let lauf = 1; lauf <= 150; lauf++) {
    const w = zufall(lauf * 104729);
    const [server, ...alle] = await mitHandy(3);
    let offline = true;
    const fehlversuch = new Set(); // Löschen kam nicht an, gleich nach dem Abholen
    for (const c of alle) {
      const echt = c.aufruf;
      const wackelig = async (befehl, args) => {
        const aus = offline && befehl !== "bericht_oeffnen" ? w(16) : 9;
        if (aus < 2) {
          // Manchmal kommt der Aufruf an, aber die Antwort geht verloren.
          if (aus === 1 && befehl !== "plan_teilen") await echt(befehl, args);
          else if (befehl === "anfragen_abgleichen") for (const id of args.entfernen) fehlversuch.add(`${alle.indexOf(c)}|${id}`);
          throw new Error("Server nicht erreichbar");
        }
        return echt(befehl, args);
      };
      c.aufruf = wackelig;
      automatik(c);
    }
    let letzte = null;
    let minute = 0;
    const gesperrt = new Set();
    const beendet = new Set();
    const tun = [
      (d) => { const p = ["max", "kim"][w(2)]; return wl.linkVon(d, p) ? d : wl.linkAnlegen(d, p, HEUTE, "2027-06-30"); },
      (d) => { const l = wl.linkVon(d, ["max", "kim"][w(2)]); if (!l) return d; gesperrt.add(l.id); return wl.linkSperren(d, l.id, HEUTE); },
      (d) => { const l = wl.linkVon(d, "lea"); return l ? wl.ablaufSetzen(d, l.id, ["2027-03-01", "2027-04-01", "2027-05-01"][w(3)], HEUTE) : d; },
      (d) => { const a = anf.offeneAnfragen(d)[0]; if (!a || w(3)) return d; beendet.add(a.id); return anf.anfrageBeenden(d, a.id, HEUTE); },
      (d) => { const a = anf.offeneAnfragen(d)[0]; return a ? aendern(d, "anfragen", a.id, { frist: "2027-01-2" + w(9), gemeldet: false }) : d; },
      (d) => anf.anfrageAnlegen(d, { von_datum: "2027-02-01", bis_datum: "2027-02-10", frist: "2027-01-20", halbtage: false, person_ids: ["lea", "max"], ansprech_id: "" }, HEUTE, `an-${lauf}-${d.anfragen.length}-${w(1e6)}`),
      (d) => ({ ...d, berichte_eingang: d.berichte_eingang.map((e) => (e.erledigt ? e : { ...e, erledigt: "uebernommen", erledigt_am: "2027-01-02T09:00:00.000Z" })) }),
    ];
    for (let i = 0; i < 25; i++) {
      const c = alle[w(3)];
      const was = w(6);
      if (was === 0) letzte = vomHandy(server, 10 + i, ++minute);
      else if (was === 1) for (const a of server.anfragen.values()) a.antworten.set(["lea", "max"][w(2)], { antworten: [{ tag: "2027-02-0" + (1 + w(9)), teil: "", wert: ["kann", "kann_nicht"][w(2)] }], geaendert_am: "2027-01-01 10:00:" + (10 + i) });
      else if (was === 2) await c.takt();
      else if (was === 3) await c.senden();
      else await c.speichern(tun[w(tun.length)]);
    }
    offline = false;
    const zeile = `Lauf ${lauf}`;
    for (let i = 0; i < 6; i++) for (const c of alle) { await c.takt(); await c.senden(); }
    assert.deepEqual(server.verstoesse, [], zeile);
    const vorher = server.log.length;
    for (const c of alle) assert.equal((await c.senden()).art, "aktuell", `${zeile}: keine Ruhe`);
    assert.ok(server.log.slice(vorher).every((x) => x.befehl === "plan_holen"), `${zeile}: es wird immer weiter gemeldet`);
    for (const c of alle) {
      const d = c.daten;
      assert.equal(stand(d), stand(alle[0].daten), zeile);
      assert.deepEqual([wl.ungemeldet(d).length, anf.ungemeldet(d).length, d.berichte_eingang.filter((e) => e.beim_server).length], [0, 0, 0], zeile);
      if (letzte) assert.ok(d.berichte_eingang.some((e) => e.eingegangen_am === letzte.eingegangen_am), `${zeile}: letzter Bericht fehlt`);
      for (const l of d.weblinks) assert.deepEqual([server.links.get(l.id).gesperrt, l.gesperrt_am ? null : server.links.get(l.id).gueltig_bis], [!!l.gesperrt_am, l.gesperrt_am ? null : l.gueltig_bis], `${zeile}: ${l.id}`);
      for (const a of d.anfragen) assert.equal(server.anfragen.get(a.id)?.meldung.frist ?? null, a.beendet_am ? null : a.frist, `${zeile}: ${a.id}`);
    }
    // Übernehmen darf nur, wer genau die letzten Antworten hat – und irgendwer darf es immer.
    for (const [id, antworten] of server.geloescht) {
      const frei = alle.filter((c) => !finde(c.daten, "anfragen", id).antworten_anderswo);
      assert.ok(frei.some((c) => kurzAntworten(finde(c.daten, "anfragen", id).meldungen) === antworten), `${zeile}: niemand kann ${id} übernehmen`);
      for (const c of frei) if (!fehlversuch.has(`${alle.indexOf(c)}|${id}`)) assert.equal(kurzAntworten(finde(c.daten, "anfragen", id).meldungen), antworten, `${zeile}: ${"ABC"[alle.indexOf(c)]} übernimmt ältere Antworten`);
    }
    for (const id of gesperrt) assert.ok(server.links.get(id)?.gesperrt !== false, `${zeile}: ${id} beim Server noch gültig`);
    for (const id of beendet) assert.ok(!server.anfragen.has(id), `${zeile}: ${id} beim Server noch offen`);
    assert.ok([...server.berichte.values()].every((b) => !b.text), `${zeile}: Kopie liegt noch beim Server`);
  }
});

// ---- Terminvorschläge von jedem Computer (D3b-5e) ----------------------------------------

const wahl = (extra = {}) => ({ frist: "2027-01-10", person_ids: ["lea", "max"], ansprech_id: "", ...extra });
const status = (d, id, s) => aendern(d, "termine", id, { status: s });
const laufende = (d) => d.vorschlaege.filter((v) => vor.laeuft(vor.zustand(d, v, HEUTE)));
const kurzZusagen = (m) => JSON.stringify(Object.entries(m ?? {}).map(([p, x]) => [p, x.wert, x.fassung]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
const zusagen = (server, id, person, wert) => {
  const v = server.vorschlaege.get(id);
  const t = v.meldung;
  v.antworten.set(person, { wert, fassung: `${t.datum}|${t.von}|${t.bis}|${t.raum_id ?? ""}`, geaendert_am: "2027-01-01 10:00:00" });
};
/** Beobachtet, ob etwas beim Server landet, was nicht im Team-Stand steht. */
function vorschlagWaechter(server, alle) {
  const imTeam = (id) => {
    const z = server.zeile();
    const d = { vorschlaege: z.stufe2.vorschlaege ?? [], termine: [...z.stufe3.termine.map((t) => ({ ...t, status: "fest" })), ...z.stufe2.termine] };
    const v = d.vorschlaege.find((x) => x.id === id);
    return { v, t: d.termine.find((x) => x.id === v?.termin_id) };
  };
  server.beobachten.vorschlag = (wer, m) => {
    const { v, t } = imTeam(m.vorschlag_id);
    if (!v || v.beendet_am || t?.status !== "entwurf") server.verstoesse.push(`${wer} meldet ${m.vorschlag_id}, der im Team-Stand nicht läuft`);
    else if (t.von !== m.von || v.frist !== m.frist) server.verstoesse.push(`${wer} meldet ${m.vorschlag_id} mit altem Stand`);
  };
  server.beobachten.vorschlagWeg = (wer, id, antworten) => {
    if (!server.vorschlaege.has(id)) return;
    const { v, t } = imTeam(id);
    if (v && !v.beendet_am && t?.status === "entwurf") server.verstoesse.push(`${wer} löscht ${id}, der im Team-Stand läuft`);
    const hier = finde(alle.find((_, i) => "ABCD"[i] === wer).daten, "vorschlaege", id);
    const gefragt = [...antworten].filter(([p]) => !hier || hier.person_ids.includes(p)); // nicht mehr Gefragte zählen nicht
    if (kurzZusagen(hier?.antworten) !== kurzZusagen(Object.fromEntries(gefragt))) server.verstoesse.push(`${wer} löscht Zusagen zu ${id}, die es nicht hat`);
  };
}

await test("B fragt Zusagen an, A holt sie auch und macht fest: weg vom Server, Antworten bleiben bei beiden", async () => {
  const [server, a, b] = await mitHandy(2);
  vorschlagWaechter(server, [a, b]);
  await b.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vs1"));
  await b.senden();
  assert.deepEqual([...server.vorschlaege.keys()], ["vs1"]);
  zusagen(server, "vs1", "lea", "komme");
  await a.senden();
  await a.takt();
  await b.takt();
  for (const c of [a, b]) assert.equal(finde(c.daten, "vorschlaege", "vs1").antworten.lea.wert, "komme");
  zusagen(server, "vs1", "max", "kann_nicht"); // noch nicht abgeholt
  await a.speichern((d) => status(d, "t2", "fest"));
  await a.senden();
  assert.equal(server.vorschlaege.size, 0);
  assert.equal(finde(a.daten, "vorschlaege", "vs1").antworten.max.wert, "kann_nicht", "vor dem Löschen geholt");
  await b.senden();
  await b.takt();
  assert.equal(server.vorschlaege.size, 0, "B bringt ihn nicht zurück aufs Handy");
  const vb = finde(b.daten, "vorschlaege", "vs1");
  assert.deepEqual([vb.antworten.lea.wert, vb.antworten.max, vb.antworten_anderswo], ["komme", undefined, true], "B weiß, dass es nicht alles hat");
  // Doch wieder Entwurf (Strg+Z): läuft wieder, von jedem Computer aus.
  await b.speichern((d) => status(d, "t2", "entwurf"));
  await b.senden();
  await a.senden();
  assert.deepEqual([...server.vorschlaege.keys()], ["vs1"]);
  assert.deepEqual(server.verstoesse, []);
});

await test("Melden und Löschen warten, bis der Stand beim Team liegt – auch beim Knopf „Jetzt melden“", async () => {
  const [server, a, b] = await mitHandy(2);
  vorschlagWaechter(server, [a, b]);
  await a.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vs1"));
  const direkt = (c) => tm.vorschlaegeAbgleichen(c.daten, c.aufruf, c.speichern, HEUTE);
  assert.equal(tm.vorschlaegeNoetig(a.daten, HEUTE), false);
  await direkt(a);
  assert.equal(server.vorschlaege.size, 0);
  await a.senden();
  assert.equal(server.vorschlaege.size, 1);
  await b.senden();
  // A beendet; B hat davon noch nichts mitbekommen und will direkt melden.
  await a.speichern((d) => vor.vorschlagBeenden(d, "vs1", HEUTE));
  await a.senden();
  assert.equal(server.vorschlaege.size, 0);
  await b.speichern((d) => aendern(d, "vorschlaege", "vs1", { gemeldet_stand: "" }));
  await assert.rejects(direkt(b), (e) => e.message === tm.ERST_HOLEN);
  assert.equal(server.vorschlaege.size, 0);
  assert.deepEqual(server.verstoesse, []);
});

await test("Beide fragen gleichzeitig für denselben Entwurf: einer gilt, der andere ist beendet – mit Hinweis", async () => {
  const [server, a, b] = await mitHandy(2);
  vorschlagWaechter(server, [a, b]);
  await a.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vsA"));
  await b.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl({ person_ids: ["kim"] }), HEUTE, "vsB"));
  await b.senden(); await a.senden(); await b.senden(); await a.senden();
  assert.deepEqual([...server.vorschlaege.keys()], ["vsB"]);
  for (const c of [a, b]) assert.deepEqual(laufende(c.daten).map((v) => v.id), ["vsB"]);
  assert.ok(ta.teamstandVon(a.daten).hinweise.some((h) => /gleichzeitig Zusagen/.test(ta.hinweisText ? ta.hinweisText(h) : JSON.stringify(h)) || h.art === "vorschlag_doppelt"));
  assert.deepEqual(server.verstoesse, []);
});

await test("A räumt den beendeten Vorschlag weg, B macht den Termin wieder zum Entwurf: Er bleibt und läuft", async () => {
  const [server, a, b] = await mitHandy(2);
  vorschlagWaechter(server, [a, b]);
  await a.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vs1"));
  await a.senden();
  await a.speichern((d) => status(d, "t2", "fest"));
  await a.senden(); await b.senden(); await b.takt(); await b.senden();
  await a.speichern((d) => vor.vorschlagEntfernen(d, "vs1", true, HEUTE));
  assert.equal(a.daten.vorschlaege.length, 0);
  await b.speichern((d) => status(d, "t2", "entwurf"));
  await b.senden(); await a.senden(); await b.senden(); await a.senden();
  for (const c of [a, b]) assert.deepEqual(laufende(c.daten).map((v) => v.id), ["vs1"]);
  assert.deepEqual([...server.vorschlaege.keys()], ["vs1"]);
  // Ohne Wiederkommen: weggeräumt heißt bei allen weggeräumt.
  await b.speichern((d) => vor.vorschlagBeenden(d, "vs1", HEUTE));
  await b.senden();
  await b.speichern((d) => vor.vorschlagEntfernen(d, "vs1", true, HEUTE));
  await b.senden(); await a.senden();
  assert.deepEqual([a.daten.vorschlaege, b.daten.vorschlaege, server.vorschlaege.size], [[], [], 0]);
  assert.deepEqual(server.verstoesse, []);
});

await test("Beide ändern denselben offenen Vorschlag: Nachfrage wie bei Anfragen; beendet schlägt geändert", async () => {
  const [server, a, b] = await mitHandy(2);
  vorschlagWaechter(server, [a, b]);
  await a.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vs1"));
  await a.senden(); await b.senden();
  await a.speichern((d) => vor.vorschlagAendern(d, "vs1", wahl({ frist: "2027-01-08" }), HEUTE));
  await b.speichern((d) => vor.vorschlagAendern(d, "vs1", wahl({ frist: "2027-01-09" }), HEUTE));
  await a.senden(); await b.senden();
  const k = ta.teamstandVon(b.daten).konflikte;
  assert.deepEqual(k.map((x) => [x.liste, x.id]), [["vorschlaege", "vs1"]]);
  assert.equal(server.vorschlaege.get("vs1").meldung.frist, "2027-01-09", "erst einmal gilt die eigene");
  await b.speichern((d) => T.teamFassungNehmen(d, k[0]));
  await b.senden();
  assert.equal(server.vorschlaege.get("vs1").meldung.frist, "2027-01-08");
  await a.speichern((d) => vor.vorschlagBeenden(d, "vs1", HEUTE));
  await b.speichern((d) => vor.vorschlagAendern(d, "vs1", wahl({ frist: "2027-01-07" }), HEUTE));
  await a.senden(); await b.senden();
  assert.ok(finde(b.daten, "vorschlaege", "vs1").beendet_am);
  assert.throws(() => T.teamFassungNehmen(b.daten, k[0]), /Dieser Terminvorschlag ist inzwischen beendet/);
  assert.equal(server.vorschlaege.size, 0);
  assert.deepEqual(server.verstoesse, []);
});

await test("Umstieg auf 5e, B zuerst: Was beim Gründer schon auf den Handys steht, geht Bs nie angekommenem Vorschlag vor", async () => {
  const [server, a, b] = await mitHandy(2);
  await a.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vsA"));
  // So war es unter 0.2.0: direkt beim Server, nicht im Team-Stand.
  server.vorschlaege.set("vsA", { meldung: st.vorschlagMeldung(a.daten, a.daten.vorschlaege, HEUTE).melden[0], antworten: new Map() });
  zusagen(server, "vsA", "lea", "komme");
  await a.speichern((d) => ({ ...d, vorschlaege: d.vorschlaege.map((v) => ({ ...v, gemeldet_stand: vor.stand(d, v, HEUTE) })) }));
  await a.takt();
  await b.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl({ person_ids: ["kim"] }), HEUTE, "vsB"));
  vorschlagWaechter(server, [a, b]);
  await b.senden(); await a.senden(); await b.senden(); await a.senden();
  for (const c of [a, b]) assert.deepEqual(laufende(c.daten).map((x) => x.id), ["vsA"]);
  assert.equal(finde(a.daten, "vorschlaege", "vsA").antworten.lea.wert, "komme");
  assert.deepEqual([...server.vorschlaege.keys()], ["vsA"]);
  assert.deepEqual(server.verstoesse, []);
});

await test("Umstieg auf 5e: Der Gründer bringt seine laufenden Vorschläge mit, mit einem alten Paket geht keiner verloren", async () => {
  const [server, a, b] = await mitHandy(2);
  vorschlagWaechter(server, [a, b]);
  await a.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vsA"));
  await a.senden();
  zusagen(server, "vsA", "lea", "komme");
  await a.takt();
  // Stand wie unter 0.2.0: gemeldet und beantwortet, im Team-Stand steht aber keine Liste.
  const basis = JSON.parse(JSON.stringify(st.geteilterStand(a.daten)));
  delete basis.listen.vorschlaege;
  const [p3, p2] = pakete(a.daten);
  delete p2.vorschlaege;
  const r = T.zusammenfuehren(a.daten, basis, st.ausPaketen(p3, p2), { heute: HEUTE });
  assert.deepEqual(r.daten.vorschlaege, a.daten.vorschlaege);
  assert.equal(r.senden, true, "die Liste geht jetzt ans Team");
  // Auch B hatte für denselben Termin schon einen angelegt, der nie ankam.
  await b.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl({ person_ids: ["kim"] }), HEUTE, "vsB"));
  await a.senden(); await b.senden(); await a.senden();
  for (const c of [a, b]) assert.deepEqual(laufende(c.daten).map((x) => x.id), ["vsA"]);
  assert.equal(finde(a.daten, "vorschlaege", "vsA").antworten.lea.wert, "komme");
  assert.deepEqual([...server.vorschlaege.keys()], ["vsA"]);
  assert.deepEqual(server.verstoesse, []);
});

await test("Seltene Fälle: hin und zurück verschoben, vom Server verloren, weggeräumt und gleichzeitig neu gemeldet", async () => {
  const [server, a, b, c] = await mitHandy(3);
  vorschlagWaechter(server, [a, b, c]);
  const um = (z) => (d) => aendern(d, "termine", "t2", { von: z });
  const beimServer = () => server.vorschlaege.get("vs1")?.meldung.von;
  await b.speichern((d) => vor.vorschlagAnlegen(d, "t2", wahl(), HEUTE, "vs1"));
  await b.senden();
  // B hat 10:00 gemeldet, A verschiebt auf 11:00. B bekommt das nur mit (ohne
  // selbst zu melden) und schiebt zurück: Das muss wieder aufs Handy.
  await a.senden();
  await a.speichern(um("11:00"));
  await a.senden();
  assert.equal(beimServer(), "11:00");
  await b.abgleichen();
  await b.speichern(um("10:00"));
  await b.senden();
  assert.equal(beimServer(), "10:00");
  // Der Server kennt ihn nicht mehr (z. B. alte Sicherung): Jeder bringt ihn zurück.
  await a.senden();
  server.vorschlaege.clear();
  await a.takt(); await a.senden();
  assert.equal(beimServer(), "10:00");
  // Alle haben ihn als beendet und gelöscht. C räumt ihn weg; B macht den Termin
  // zum Entwurf und meldet ihn wieder, C macht ihn gleichzeitig (wieder) fest.
  await a.speichern((d) => status(d, "t2", "fest"));
  for (const x of [a, b, c, b, c]) await x.senden();
  await c.speichern((d) => status(vor.vorschlagEntfernen(d, "vs1", true, HEUTE), "t2", "entwurf"));
  await c.speichern((d) => status(d, "t2", "fest"));
  await b.speichern((d) => status(d, "t2", "entwurf"));
  await b.senden();
  assert.equal(beimServer(), "10:00");
  await b.speichern((d) => status(d, "t2", "fest"));
  await b.abgleichen(); // der Plan ist durch, das Löschen beim Server noch nicht
  await c.senden();
  assert.deepEqual(c.daten.vorschlaege, []);
  assert.equal(server.vorschlaege.size, 0, "C löscht ihn vorsichtshalber noch einmal");
  assert.equal(c.daten.team.vorschlaege_weg, undefined, "und merkt sich, dass das erledigt ist");
  await b.senden(); await a.senden();
  assert.deepEqual([a.daten.vorschlaege, b.daten.vorschlaege, server.vorschlaege.size], [[], [], 0]);
  assert.deepEqual(server.verstoesse, []);
});

await test("200 zufällige Abläufe mit Vorschlägen, drei Computern, Handys und Aussetzern: Am Handy steht genau, was läuft", async () => {
  const gezaehlt = { geloescht: 0, zurueck: 0, doppelt: 0, konflikt: 0 };
  for (let lauf = 1; lauf <= 200; lauf++) {
    const w = zufall(lauf * 15485863);
    const [server, ...alle] = await mitHandy(3);
    vorschlagWaechter(server, alle);
    const weg = server.beobachten.vorschlagWeg;
    server.beobachten.vorschlagWeg = (...x) => { if (server.vorschlaege.has(x[1])) gezaehlt.geloescht++; weg(...x); };
    let offline = true;
    for (const c of alle) {
      const echt = c.aufruf;
      c.aufruf = async (befehl, args) => {
        const aus = offline && befehl !== "bericht_oeffnen" ? w(16) : 9;
        if (aus < 2) {
          if (aus === 1) await echt(befehl, args); // angekommen, Antwort verloren
          throw new Error("Server nicht erreichbar");
        }
        return echt(befehl, args);
      };
      automatik(c);
    }
    let nr = 0;
    const T2 = ["t2", "t3"];
    const einer = (d, passt) => { const l = d.vorschlaege.filter((v) => passt(vor.zustand(d, v, HEUTE), v)); return l[w(l.length || 1)]; };
    const versuchen = (fn) => (d) => { try { return fn(d); } catch { return d; } }; // was die Oberfläche nicht zulässt
    const tun = [
      ...[1, 2].map(() => versuchen((d) => vor.vorschlagAnlegen(d, T2[w(2)], wahl({ person_ids: [["lea"], ["lea", "max"], ["kim"]][w(3)] }), HEUTE, `vs-${lauf}-${++nr}`))),
      ...[1, 2, 3].map(() => versuchen((d) => vor.vorschlagAendern(d, einer(d, (z) => vor.laeuft(z)).id, wahl({ frist: "2027-01-0" + (5 + w(4)) }), HEUTE))),
      versuchen((d) => vor.vorschlagBeenden(d, einer(d, (z) => vor.laeuft(z)).id, HEUTE)),
      versuchen((d) => vor.vorschlagEntfernen(d, einer(d, (z) => !vor.laeuft(z)).id, true, HEUTE)),
      ...[1, 2].map(() => (d) => aendern(d, "termine", T2[w(2)], { von: ["10:00", "11:00", "12:00"][w(3)] })),
      ...[1, 2].map(() => (d) => { const id = T2[w(2)]; const t = finde(d, "termine", id); if (!t) return d; if (t.status === "fest") gezaehlt.zurueck++; return status(d, id, t.status === "fest" ? "entwurf" : "fest"); }),
      (d) => (w(4) ? d : { ...d, termine: d.termine.filter((t) => t.id !== "t3") }),
    ];
    await alle[0].speichern((d) => ({ ...d, termine: [...d.termine, termin("t3", { status: "entwurf", datum: "2027-01-14" })] }));
    for (let i = 0; i < 30; i++) {
      const c = alle[w(3)];
      const was = w(7);
      if (was === 0) { const ids = [...server.vorschlaege.keys()]; if (ids.length) { const id = ids[w(ids.length)]; const p = server.vorschlaege.get(id).meldung.personen; zusagen(server, id, p[w(p.length)], ["komme", "kann_nicht"][w(2)]); } }
      else if (was === 1) await c.takt();
      else if (was < 4) await c.senden();
      else if (was === 4 && !w(3)) await tm.vorschlaegeAbgleichen(c.daten, c.aufruf, c.speichern, HEUTE).catch(() => {});
      else await c.speichern(tun[w(tun.length)]);
    }
    offline = false;
    const zeile = `Lauf ${lauf}`;
    for (let i = 0; i < 6; i++) for (const c of alle) { await c.takt(); await c.senden(); }
    assert.deepEqual(server.verstoesse, [], zeile);
    const vorher = server.log.length;
    for (const c of alle) assert.equal((await c.senden()).art, "aktuell", `${zeile}: keine Ruhe`);
    assert.ok(server.log.slice(vorher).every((x) => x.befehl === "plan_holen"), `${zeile}: es wird immer weiter gemeldet`);
    for (const c of alle) {
      const d = c.daten;
      assert.equal(stand(d), stand(alle[0].daten), zeile);
      assert.equal(vor.zuMelden(d, HEUTE).length, 0, `${zeile}: noch etwas zu melden`);
      const l = laufende(d);
      assert.deepEqual([...server.vorschlaege.keys()].sort(), l.map((v) => v.id).sort(), `${zeile}: Handy und Dispo zeigen Verschiedenes`);
      const offen = d.vorschlaege.filter((v) => !v.beendet_am).map((v) => v.termin_id);
      assert.equal(new Set(offen).size, offen.length, `${zeile}: zwei Vorschläge für einen Termin`);
      for (const v of l) {
        const s = server.vorschlaege.get(v.id);
        assert.deepEqual([s.meldung.von, s.meldung.frist, s.meldung.personen], [finde(d, "termine", v.termin_id).von, v.frist, v.person_ids], zeile);
        assert.equal(kurzZusagen(v.antworten), kurzZusagen(Object.fromEntries(s.antworten)), `${zeile}: Zusagen fehlen`);
      }
      const ts = ta.teamstandVon(d);
      gezaehlt.doppelt += ts.hinweise.filter((h) => h.art === "vorschlag_doppelt").length;
      gezaehlt.konflikt += ts.konflikte.filter((k) => k.liste === "vorschlaege").length;
    }
  }
  for (const [was, zahl] of Object.entries(gezaehlt)) assert.ok(zahl > 5, `kommt im Zufallstest kaum vor: ${was} (${zahl})`);
});

console.log(`  ${n} Tests grün`);
