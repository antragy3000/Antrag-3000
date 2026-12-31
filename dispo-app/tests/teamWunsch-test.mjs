// Tests für „auch mit dem Team verbinden“ beim Koppeln (src/lib/teamWunsch.js).
// Start: npm test. Alle Daten erfunden, der Server ist eine Attrappe.
import assert from "node:assert/strict";
import * as tw from "../src/lib/teamWunsch.js";
import * as vb from "../src/lib/verbindungen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("teamWunsch.js");

const JETZT = "2026-12-30T17:00:00.000Z";
const T0 = Date.parse(JETZT);
const STUNDE = 3_600_000;
const BK = { kopplung_id: "ef".repeat(16), schluessel: "12".repeat(32) };
const WUNSCH = { konto_kennung: "KONTO1", name: "Freie Bühne", sofort: true };
const mitTeam = () => ({ ...neueOrganisation("Freie Bühne", JETZT, "0.5.1"), team: { adresse: "team.example:8443", ausweis_pem: "AUSWEIS", ca_pem: "", plan_id: "p", geraet_name: "Laptop" } });
const angeboten = (wunsch = WUNSCH) => vb.wunschSetzen(vb.brainstormAngebotSetzen(mitTeam(), BK, JETZT), BK.kopplung_id, wunsch);
const ok = (extra = {}) =>
  JSON.stringify({ format: "brainstorm3000-dispo-ok", version: 1, kopplung_id: BK.kopplung_id, organisation: { id: "bs", name: "Ideen" }, app: { name: "Brainstorm 3000", version: "0.3.0" }, erstellt_am: JETZT, dateien: [], ...extra });
/** Wie App.svelte: Bestätigung suchen, dann speichern. */
async function koppeln(d, okJson) {
  const r = await vb.bestaetigungSuchen(d, async (b) => (b === "brainstorm_post_liste" ? [{ name: "x", teil: "ok" }] : okJson), "brainstorm");
  return vb.gekoppeltSetzen(d, r.kopplung_id, r.partner, JETZT, "brainstorm", r.auch_team === true);
}
const zeit = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");

/** Attrappe: Server + Brainstorms Ordner. gruender/anfrage/programme lassen sich ändern. */
function welt(daten, extra = {}) {
  const s = { daten, gruender: true, kennung: "KONTO1", programme: ["dispo"], anfrage: null, datei: null, codes: 0, aufrufe: [], zeit: T0, offline: false, vorAntwort: {}, ...extra };
  s.aufruf = async (befehl, args) => {
    s.aufrufe.push(befehl);
    if (befehl === "brainstorm_konto_code_liegt") return s.datei !== null;
    if (befehl === "brainstorm_konto_code_entfernen") return void (s.datei = null);
    if (befehl === "brainstorm_konto_code_ablegen") return void (s.datei = JSON.parse(args.manifest));
    if (s.offline) throw new Error("Server nicht erreichbar");
    await s.vorAntwort[befehl]?.();
    if (befehl === "konto_lesen") return JSON.stringify({ kennung: s.kennung, name: "Freie Bühne", computer: "Laptop", gruender: s.gruender, programme: s.programme, app: "dispo" });
    if (befehl === "programm_anfragen_lesen") return s.anfrage === "alt" ? null : JSON.stringify({ eigene: s.anfrage ? [s.anfrage] : [], team: [] });
    if (befehl === "programm_anfrage_stellen") return void (s.anfrage = { id: `ANF${s.aufrufe.length}`, app: args.app, zustand: "offen", angefragt_am: zeit(s.zeit), gilt_bis: null });
    if (befehl === "programm_anfrage_zurueckziehen") return void (s.anfrage?.id === args.id && (s.anfrage = null));
    if (befehl === "programm_code") return JSON.stringify({ token: `CODE${++s.codes}`, ablauf: "ablauf" in s ? s.ablauf : zeit(s.zeit + 24 * STUNDE), service_ca_pem: "-----BEGIN CERTIFICATE-----" });
    throw new Error("unerwartet " + befehl);
  };
  s.o = { lesen: () => s.daten, aendern: async (fn) => (s.daten = fn(s.daten)), aufruf: s.aufruf };
  s.schritt = () => tw.schritt({ ...s.o, jetzt: s.zeit });
  s.zahl = (b) => s.aufrufe.filter((a) => a === b).length;
  return s;
}
const gewuenscht = () => koppeln(angeboten(), ok({ team: true }));

await test("Was ins Angebot kommt: nur, wenn es wirklich ginge", () => {
  const k = (x = {}) => ({ kennung: "KONTO1", name: "Freie Bühne", computer: "", gruender: true, programme: ["dispo"], app: "dispo", ...x });
  const an = (zustand) => ({ eigene: zustand ? [{ id: "A", app: "brainstorm", zustand, angefragt_am: "", gilt_bis: "" }] : [], team: [] });
  assert.deepEqual(tw.angebotTeam({ konto: k(), anfragen: null }), WUNSCH);
  assert.equal(tw.angebotTeam({ konto: k({ gruender: false }), anfragen: an() }).sofort, false);
  assert.equal(tw.angebotTeam({ konto: k({ gruender: false }), anfragen: an("zugestimmt") }).sofort, true);
  assert.equal(tw.angebotTeam({ konto: k({ gruender: false }), anfragen: null }), null, "Server kennt Anfragen nicht");
  assert.equal(tw.angebotTeam({ konto: k({ programme: ["dispo", "brainstorm"] }), anfragen: null }), null, "Eintrag belegt / schon im Team");
  assert.equal(tw.angebotTeam(null), null, "offline oder kein Team");
});

await test("Altes Brainstorm (0.2.1), Häkchen dort aus oder anderes Team: nur gekoppelt", async () => {
  for (const extra of [{}, { team: false }, { team: "true" }, { team: 1 }, { team: { konto_kennung: "KONTO1" } }]) {
    const d = await koppeln(angeboten(), ok(extra));
    assert.equal(vb.brainstormVon(d).status, vb.GEKOPPELT);
    assert.equal(tw.wunschVon(d), null, JSON.stringify(extra));
    const w = welt(d);
    assert.equal(await w.schritt(), "nichts");
    assert.deepEqual(w.aufrufe, [], "nichts ans Netz");
  }
});

await test("Häkchen in Dispo aus: auch ein Ja von Brainstorm ändert nichts", async () => {
  const d = await koppeln(angeboten(null), ok({ team: true }));
  assert.equal(tw.wunschVon(d), null);
  assert.equal("auch_team" in vb.brainstormVon(d), false);
});

await test("Neuer Code ohne Häkchen nimmt den früheren Wunsch zurück", () => {
  const d = vb.wunschSetzen(angeboten(), BK.kopplung_id, null);
  assert.equal("auch_team" in vb.brainstormVon(d), false);
  assert.equal(vb.wunschSetzen(d, "ab".repeat(16), WUNSCH), d, "andere Kopplung: nichts");
});

await test("Der Wunsch übersteht Speichern und Laden, Antrag bekommt nie einen", async () => {
  const d = await gewuenscht();
  assert.deepEqual(tw.wunschVon(normalisieren(JSON.parse(JSON.stringify(d)))), { konto_kennung: "KONTO1", name: "Freie Bühne", angefragt: false, ablauf: "" });
  assert.equal(tw.wunschVon(tw.ohneWunsch(d)), null, "Sicherung einlesen");
  assert.equal(vb.brainstormVon(tw.ohneWunsch(d)).status, vb.GEKOPPELT);
  const a = vb.gekoppeltSetzen(vb.angebotSetzen(mitTeam(), BK, JETZT), BK.kopplung_id, { id: "a", name: "A" }, JETZT);
  assert.equal("auch_team" in vb.antragVon(a), false);
});

await test("Gründer-Computer: Code sofort ablegen, dann warten, dann fertig", async () => {
  const w = welt(await gewuenscht());
  assert.equal(await w.schritt(), "abgelegt");
  assert.equal(w.datei.fuer_app, "brainstorm");
  assert.equal(w.datei.konto_kennung, "KONTO1");
  assert.equal(await w.schritt(), "wartet");
  assert.equal(w.codes, 1, "kein zweiter Code");
  assert.match(tw.wunschText(w.daten, "anbieten"), /Öffne Brainstorm/);
  w.programme = ["dispo", "brainstorm"];
  assert.equal(await w.schritt(), "im_team");
  assert.equal(tw.wunschVon(w.daten), null);
  // Später gesperrt: Dispo holt Brainstorm nicht von selbst zurück.
  w.programme = ["dispo"];
  assert.equal(await w.schritt(), "nichts");
});

await test("Anderer Computer: einmal anfragen, nach der Zustimmung selbst ablegen", async () => {
  const w = welt(await gewuenscht(), { gruender: false });
  assert.equal(await w.schritt(), "angefragt");
  assert.equal(await w.schritt(), "wartet");
  assert.equal(w.zahl("programm_anfrage_stellen"), 1);
  assert.equal(w.codes, 0, "ohne Zustimmung kein Code");
  w.anfrage = { ...w.anfrage, zustand: "zugestimmt", gilt_bis: zeit(T0 + 7 * 24 * STUNDE) };
  assert.equal(await w.schritt(), "abgelegt");
  assert.equal(w.zahl("programm_anfrage_stellen"), 1);
});

await test("Abgelehnt, zurückgezogen oder Zustimmung abgelaufen: Schluss, nie von selbst neu fragen", async () => {
  for (const ende of ["abgelehnt", "abgelaufen", null]) {
    const w = welt(await gewuenscht(), { gruender: false });
    await w.schritt();
    w.anfrage = ende && { ...w.anfrage, zustand: ende };
    assert.equal(await w.schritt(), "beendet", String(ende));
    assert.equal(await w.schritt(), "nichts");
    assert.equal(w.zahl("programm_anfrage_stellen"), 1);
  }
});

await test("Früher abgelehnt, jetzt neu gekoppelt mit Häkchen: Das ist eine neue Bitte", async () => {
  const w = welt(await gewuenscht(), { gruender: false, anfrage: { id: "ALT", app: "brainstorm", zustand: "abgelehnt", angefragt_am: zeit(T0), gilt_bis: null } });
  assert.equal(await w.schritt(), "angefragt");
});

await test("24-Stunden-Code abgelaufen: neu, solange die alte Datei noch liegt", async () => {
  const w = welt(await gewuenscht());
  await w.schritt();
  w.zeit = T0 + 25 * STUNDE;
  assert.equal(await w.schritt(), "abgelegt");
  assert.equal(w.datei.token, "CODE2");
  assert.equal(await w.schritt(), "wartet");
  // „Nicht verbinden“ in Brainstorm nimmt die Datei weg: nichts nachlegen.
  w.datei = null;
  assert.equal(await w.schritt(), "beendet");
  assert.equal(w.codes, 2);
});

await test("Unlesbarer Ablauf: nicht jede Minute ein neuer Code", async () => {
  const w = welt(await gewuenscht(), { ablauf: "irgendwann" });
  await w.schritt();
  w.zeit += STUNDE;
  assert.equal(await w.schritt(), "wartet");
  assert.equal(w.codes, 1);
});

await test("Nach 14 Tagen ist Schluss, ohne den Server zu fragen", async () => {
  const w = welt(await gewuenscht(), { zeit: T0 + tw.FRIST_MS });
  assert.equal(await w.schritt(), "beendet");
  assert.deepEqual(w.aufrufe, []);
});

await test("Dispo ist inzwischen in einem anderen Team: nichts anfragen, nichts ablegen", async () => {
  for (const gruender of [true, false]) {
    const w = welt(await gewuenscht(), { kennung: "KONTO2", gruender });
    assert.equal(await w.schritt(), "beendet");
    assert.equal(w.codes + w.zahl("programm_anfrage_stellen"), 0);
  }
});

await test("Eintrag inzwischen belegt, alter Server: sauber beendet", async () => {
  const belegt = welt(await gewuenscht(), { programme: ["dispo", "brainstorm"] });
  assert.equal(await belegt.schritt(), "im_team");
  assert.equal(belegt.codes, 0);
  const alt = welt(await gewuenscht(), { gruender: false, anfrage: "alt" });
  assert.equal(await alt.schritt(), "beendet");
});

await test("Offline bleibt der Wunsch stehen und geht später weiter", async () => {
  const w = welt(await gewuenscht(), { offline: true });
  await assert.rejects(w.schritt(), /nicht erreichbar/);
  assert.ok(tw.wunschVon(w.daten));
  w.offline = false;
  assert.equal(await w.schritt(), "abgelegt");
});

const loesen = async (w) => {
  const vorher = w.daten;
  w.daten = vb.brainstormLoesen(w.daten);
  return tw.aufraeumen({ daten: vorher, aufruf: w.aufruf });
};
await test("Lösen bei wartender Anfrage: Anfrage und Code sind weg", async () => {
  for (const zustand of ["offen", "zugestimmt"]) {
    const w = welt(await gewuenscht(), { gruender: false });
    await w.schritt();
    w.anfrage.zustand = zustand;
    w.datei = {};
    assert.deepEqual(await loesen(w), { anfrageUnklar: false, codeBleibt: false });
    assert.equal(w.anfrage, null);
    assert.equal(w.datei, null);
    assert.equal(await w.schritt(), "nichts");
  }
});

await test("Der Code bleibt liegen, wenn der Server „im Team“ meldet, 409 antwortet oder schweigt", async () => {
  // Antwort an Brainstorm verloren: Der Server führt es schon, die Datei liegt noch.
  const w = welt(await gewuenscht());
  await w.schritt();
  const datei = w.datei;
  w.programme = ["dispo", "brainstorm"];
  assert.equal(await tw.codeLiegt({ daten: w.daten, aufruf: w.aufruf }), true, "Warnung beim Lösen");
  assert.equal(await w.schritt(), "im_team");
  assert.equal(w.datei, datei);
  assert.deepEqual(await loesen(w), { anfrageUnklar: false, codeBleibt: true });
  assert.equal(w.datei, datei);
  // 409 beim neuen Code (zwischen Nachsehen und Holen verbunden)
  const k = welt(await gewuenscht());
  await k.schritt();
  const alt = k.datei;
  k.zeit = T0 + 25 * STUNDE;
  k.vorAntwort.programm_code = () => {
    throw new Error("Dieses Programm ist auf diesem Computer schon mit dem Team verbunden.");
  };
  await assert.rejects(k.schritt(), /schon mit dem Team/);
  assert.equal(k.datei, alt);
  assert.ok(tw.wunschVon(k.daten), "der nächste Schritt sieht „im Team“");
  // Offline weiß Dispo es nicht: liegen lassen und sagen.
  const o = welt(await gewuenscht(), { gruender: false, datei: {}, offline: true });
  assert.deepEqual(await loesen(o), { anfrageUnklar: true, codeBleibt: true });
  assert.ok(o.datei);
});

await test("Hört Dispo auf, sagt die Karte warum", async () => {
  const grund = async (vorher, extra, nachher) => {
    const w = welt(await gewuenscht(), extra);
    if (vorher) await w.schritt();
    nachher(w);
    assert.equal(await w.schritt(), "beendet");
    const geladen = normalisieren(JSON.parse(JSON.stringify(w.daten)));
    assert.equal(tw.endeText(geladen, "verbunden"), "");
    return tw.endeText(geladen, "anbieten");
  };
  const g = { gruender: false };
  assert.match(await grund(true, g, (w) => (w.anfrage.zustand = "abgelehnt")), /abgelehnt/);
  assert.match(await grund(true, g, (w) => (w.anfrage.zustand = "abgelaufen")), /Zustimmung ist abgelaufen/);
  assert.match(await grund(true, g, (w) => (w.anfrage = null)), /zurückgezogen, oder .* gesperrt/);
  assert.match(await grund(true, {}, (w) => (w.datei = null)), /nicht mehr in Brainstorms Ordner/);
  assert.match(await grund(false, {}, (w) => (w.zeit += tw.FRIST_MS)), /14 Tage/);
  assert.match(await grund(false, {}, (w) => (w.kennung = "KONTO2")), /anderen Team/);
  assert.match(await grund(false, { gruender: false, anfrage: "alt" }, () => {}), /Update/);
  assert.equal(tw.endeText(await gewuenscht(), "anbieten"), "");
});

await test("Karte nennt den Grund nur einmal, wenn ihn schon die Konto-Zeile sagt", async () => {
  for (const [z, wort] of [["abgelehnt", /abgelehnt/], ["abgelaufen", /abgelaufen/]]) {
    const d = await gewuenscht(), w = vb.wunschSetzen(d, vb.brainstormVon(d).kopplung_id, null, z);
    assert.match(tw.endeText(w, z), /nicht mehr von selbst/);
    assert.doesNotMatch(tw.endeText(w, z), wort);
    assert.match(tw.endeText(w, "anfragen"), wort); // Konto-Zeile sagt es nicht: dann hier
  }
});

await test("Gelöst, während der Server antwortet: nichts bleibt liegen", async () => {
  const mitten = async (befehl, extra) => {
    const w = welt(await gewuenscht(), extra);
    w.vorAntwort[befehl] = () => void (w.daten = vb.brainstormLoesen(w.daten));
    assert.equal(await w.schritt(), "nichts", befehl);
    return w;
  };
  assert.equal((await mitten("konto_lesen", {})).codes, 0);
  assert.equal((await mitten("programm_code", {})).datei, null);
  assert.equal((await mitten("programm_anfrage_stellen", { gruender: false })).anfrage, null, "gleich wieder zurückgezogen");
});

await test("Während der Anfrage gesperrt: Die Anfrage bleibt, danach geht es ohne zweite weiter", async () => {
  const w = welt(await gewuenscht(), { gruender: false });
  const d = w.daten;
  w.vorAntwort.programm_anfrage_stellen = () => void (w.daten = null);
  assert.equal(await w.schritt(), "angefragt");
  w.daten = d;
  assert.equal(await w.schritt(), "wartet");
  assert.equal(tw.wunschVon(w.daten).angefragt, true);
  assert.equal(w.zahl("programm_anfrage_stellen"), 1);
});

await test("Hintergrund: jede Minute, nie doppelt zugleich, Schlüssel fürs Teilen vormerken", async () => {
  const w = welt(await gewuenscht());
  const gemeldet = [];
  const neu = () => tw.wunschLaeufer({ lesen: () => w.daten, aendern: (_id, fn) => w.o.aendern(fn), aufruf: w.aufruf, erwarten: () => gemeldet.push("erwarten"), imTeam: () => gemeldet.push("im Team"), uhr: () => w.zeit });
  let l = neu();
  await Promise.all([l.jetzt("a"), l.jetzt("a")]);
  assert.equal(w.codes, 1);
  await l.takt("a");
  assert.equal(w.zahl("konto_lesen"), 2, "innerhalb der Minute keine neue Runde");
  l = neu(); // Dispo neu gestartet, der Code liegt noch
  await l.takt("a");
  w.zeit += tw.TAKT_MS;
  await l.takt("a");
  assert.deepEqual(gemeldet, ["erwarten", "erwarten"]);
  w.programme = ["dispo", "brainstorm"];
  await l.jetzt("a");
  assert.equal(gemeldet.at(-1), "im Team");
  w.offline = true;
  await l.jetzt("a"); // kein Wunsch mehr, wirft nicht
  // Scheitert ein Versuch (offline, Computer gesperrt), erfährt es die Karte.
  const f = welt(await gewuenscht(), { offline: true });
  const texte = [];
  const lf = tw.wunschLaeufer({ lesen: () => f.daten, aendern: (_id, fn) => f.o.aendern(fn), aufruf: f.aufruf, erwarten() {}, imTeam() {}, fehler: (_id, x) => texte.push(x), uhr: () => f.zeit });
  await lf.jetzt("a");
  f.offline = false;
  await lf.jetzt("a");
  assert.deepEqual(texte, ["Server nicht erreichbar", ""]);
});

console.log(`\n${n} Prüfungen bestanden.`);
