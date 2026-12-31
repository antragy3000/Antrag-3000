// Prüft „Brainstorm kommt ins Team“ (src/lib/team.js) und wacht darüber, dass
// nur die Anmeldung ins Netz geht. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as tm from "../src/lib/team.js";
import * as dk from "../src/lib/dispoKopplung.js";
import * as bs from "../src/lib/brainstorm.js";
import { standPaket } from "../src/lib/teilen.js";
import { ProjektAngaben } from "../src/lib/abgleich.js";

/** Alles, was von einem Projekt ins Paket käme, als durchsuchbarer Text. */
function paketText(p) {
  const a = new ProjektAngaben();
  a.ausProjekt(p);
  const { kopf, teile } = standPaket(p, a.inhalt());
  return JSON.stringify(kopf) + teile.map((t) => Buffer.from(t).toString("latin1")).join("");
}

const T = "2026-12-26T10:00:00.000Z";
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32), organisation: "Freie Bühne" };
const V = { team_name: "Freie Bühne", konto_kennung: "K1", computer: "Laptop Büro", server: "sync", ablauf: "2026-12-27 10:00:00", erstellt_am: "2026-12-26T09:59:00Z" };
const org = () => dk.kopplungSetzen(bs.projektAnlegen(bs.neueOrganisation("Kollektiv", T, "0.1.0"), "Sturm", "buehne", T).daten, K, T);
const GEHEIM = "-----BEGIN PRIVATE KEY-----\nGEHEIM\n-----END PRIVATE KEY-----\n";
const ZUGANG = { adresse: "team.beispiel:8443", server: "https://sync.beispiel", geraet_name: "Laptop Büro", ausweis_pem: `${GEHEIM}-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n` };

/** Ein Computer mit Attrappen für Tresor und Rust-Teil. */
function computer(daten = org(), beitreten = () => ZUGANG) {
  const c = { daten, log: [], schluessel: [], speicherFehler: false };
  c.speichern = async (fn) => {
    if (c.speicherFehler) throw new Error("Platte voll");
    c.daten = fn(c.daten);
    c.log.push("gespeichert");
  };
  c.aufruf = async (cmd, args) => {
    c.log.push(cmd);
    if (cmd === "team_schluessel_neu") return GEHEIM;
    if (cmd === "team_beitreten") {
      assert.deepEqual(Object.keys(args).sort(), ["erstelltAm", "kontoKennung", "kopplungId", "schluessel", "schluesselPem"]);
      c.schluessel.push(args.schluesselPem);
      assert.equal(c.daten.team_anmeldung.schluessel_pem, args.schluesselPem, "Schlüssel muss vor dem Senden im Tresor liegen");
      return beitreten();
    }
    if (cmd === "team_vorschlag_entfernen") return assert.deepEqual(args, { kopplungId: K.kopplung_id });
    throw new Error(`unbekannter Befehl ${cmd}`);
  };
  c.verbinden = () => tm.verbinden({ vorschlag: V, kopplung: K, daten: c.daten, aufruf: c.aufruf, speichern: c.speichern, jetzt: T });
  return c;
}

test("verbinden: Schlüssel speichern, senden, Ausweis speichern, Vorschlag weglegen", async () => {
  const c = computer();
  await c.verbinden();
  assert.deepEqual(c.log, ["team_schluessel_neu", "gespeichert", "team_beitreten", "gespeichert", "team_vorschlag_entfernen"]);
  assert.deepEqual(tm.teamVon(c.daten), { ...ZUGANG, konto_kennung: "K1", team_name: "Freie Bühne", vorschlag: V.erstellt_am, verbunden_am: T, ausweis_am: T });
  assert.equal("team_anmeldung" in c.daten, false);
  assert.equal(tm.vorschlagStand(c.daten, V, new Date(T)), "erledigt");
  assert.equal(tm.statusText(c.daten), "Verbunden mit dem Team „Freie Bühne“ seit 26.12.2026.");
  assert.deepEqual(dk.kopplungVon(c.daten), dk.kopplungVon(org()), "Kopplung unverändert");
});

test("Antwort verloren: zweiter Versuch mit demselben Schlüssel, auch nach Ablauf", async () => {
  let geht = false;
  const c = computer(org(), () => {
    if (!geht) throw new Error("nicht erreichbar");
    return ZUGANG;
  });
  await assert.rejects(c.verbinden(), /nicht erreichbar/);
  assert.equal(tm.teamVon(c.daten), null);
  assert.equal(tm.vorschlagStand(c.daten, V, new Date("2027-01-05")), "unterbrochen");
  geht = true;
  await c.verbinden();
  assert.equal(c.log.filter((x) => x === "team_schluessel_neu").length, 1);
  assert.deepEqual(c.schluessel, [GEHEIM, GEHEIM]);
  assert.ok(tm.teamVon(c.daten));
});

test("lässt sich der Schlüssel nicht speichern, wird nichts gesendet", async () => {
  const c = computer();
  c.speicherFehler = true;
  await assert.rejects(c.verbinden(), /Platte voll/);
  assert.deepEqual(c.log, ["team_schluessel_neu"]);
});

test("ein neuer Vorschlag bekommt einen neuen Schlüssel", async () => {
  const c = computer({ ...org(), team_anmeldung: { konto_kennung: "K1", erstellt_am: "früher", schluessel_pem: "alt" } });
  assert.equal(tm.vorschlagStand(c.daten, V, new Date(T)), "offen");
  await c.verbinden();
  assert.deepEqual(c.schluessel, [GEHEIM]);
});

test("Absage des Servers: abgelaufen, ungültig, schon benutzt – nie „unterbrochen“", async () => {
  for (const [grund, titel] of [["abgelaufen", /ist abgelaufen/], ["ungueltig", /gilt nicht mehr/], ["belegt", /schon benutzt/]]) {
    const c = computer(org(), () => { throw { message: "Text vom Rust-Teil", grund }; });
    const e = await c.verbinden().catch((e) => e);
    assert.equal(e.grund, grund);
    assert.match(e.message, titel);
    assert.equal(tm.vorschlagStand(c.daten, V, new Date(T)), grund);
    assert.match(tm.absage(grund).titel, titel);
    assert.doesNotMatch(JSON.stringify(c.daten.team_anmeldung), /GEHEIM/, "der nutzlose Schlüssel fällt weg");
    if (grund !== "belegt") assert.match(e.message, /„Brainstorm 3000 auch ins Team holen“/, "sagt, wie man einen neuen bekommt");
    // Noch einmal klicken: nichts geht hinaus.
    c.log.length = 0;
    assert.equal((await c.verbinden().catch((e) => e)).grund, grund);
    assert.deepEqual(c.log, []);
    // Ein neuer Vorschlag ist wieder offen, Weglegen räumt auf.
    assert.equal(tm.vorschlagStand(c.daten, { ...V, erstellt_am: "neu" }, new Date(T)), "offen");
    await tm.ablehnen({ kopplung: K, daten: c.daten, aufruf: c.aufruf, speichern: c.speichern });
    assert.equal("team_anmeldung" in c.daten, false);
  }
  for (const s of [null, "offen", "unterbrochen", "toString"]) assert.equal(tm.absage(s), null);
  // Alles andere darf man noch einmal versuchen.
  const c = computer(org(), () => { throw { message: "Zu viele Versuche.", grund: null }; });
  assert.equal((await c.verbinden().catch((e) => e)).message, "Zu viele Versuche.");
  assert.equal(tm.vorschlagStand(c.daten, V, new Date(T)), "unterbrochen");
});

test("Fenster lag offen, bis der Code ablief: nichts wird gesendet", async () => {
  const c = computer();
  const e = await tm.verbinden({ vorschlag: V, kopplung: K, daten: c.daten, aufruf: c.aufruf, speichern: c.speichern, jetzt: "2026-12-27T10:00:01.000Z" }).catch((e) => e);
  assert.equal(e.grund, "abgelaufen");
  assert.deepEqual(c.log, []);
});

test("Stand des Vorschlags", () => {
  assert.equal(tm.vorschlagStand(org(), null), null);
  assert.equal(tm.vorschlagStand(org(), V, new Date("2026-12-27T09:59:59Z")), "offen");
  assert.equal(tm.vorschlagStand(org(), V, new Date("2026-12-27T10:00:00Z")), "abgelaufen");
  assert.equal(tm.vorschlagStand(org(), { ...V, ablauf: "morgen" }, new Date(T)), "abgelaufen");
});

test("ablehnen: legt den Vorschlag weg, sendet nichts, Verbindung bleibt", async () => {
  const c = computer();
  await tm.ablehnen({ kopplung: K, daten: c.daten, aufruf: c.aufruf, speichern: c.speichern });
  assert.deepEqual(c.log, ["team_vorschlag_entfernen"]);
  const team = { ...ZUGANG, konto_kennung: "K1" };
  const d = computer({ ...org(), team, team_anmeldung: { schluessel_pem: "x" } });
  await tm.ablehnen({ kopplung: K, daten: d.daten, aufruf: d.aufruf, speichern: d.speichern });
  assert.equal("team_anmeldung" in d.daten, false);
  assert.deepEqual(d.daten.team, team);
});

test("Verbindung prüfen", async () => {
  const daten = { ...org(), team: { ...ZUGANG, konto_kennung: "K1", team_name: "Freie Bühne" } };
  const mit = (antwort) => tm.pruefen({ daten, aufruf: async (cmd, args) => (assert.deepEqual([cmd, args], ["konto_lesen", { adresse: ZUGANG.adresse, ausweisPem: ZUGANG.ausweis_pem }]), antwort) });
  assert.equal(await mit('{"kennung":"K1","name":"Freie Bühne","app":"brainstorm","programme":["brainstorm","dispo"]}'), "Gleiches Konto ✓ Team „Freie Bühne“. Auf diesem Computer verbunden: Dispo 3000, Brainstorm 3000.");
  await assert.rejects(mit('{"kennung":"K2","app":"brainstorm"}'), /anderen Konto/);
  await assert.rejects(mit('{"kennung":"K1","app":"dispo"}'), /anderen Konto/);
  await assert.rejects(mit("<html>"), /nicht lesbar/);
  await assert.rejects(tm.pruefen({ daten: org(), aufruf: () => assert.fail("darf nicht fragen") }), /nicht mit einem Team/);
});

const AM = (tage) => new Date(new Date(T).getTime() + tage * 86400000);
const BASIS = org();
const imTeam = (mehr = {}) => ({ ...BASIS, team: { ...ZUGANG, konto_kennung: "K1", verbunden_am: T, ausweis_am: T, ...mehr } });

test("Ausweis: wann erneuern, wann nachholen, wann ist es zu spät", () => {
  const stand = (tage, mehr) => tm.ausweisStand(imTeam(mehr), AM(tage));
  assert.deepEqual([0, 44, 45, 88, 89, 90, 179, 180].map((t) => stand(t)), [null, null, "erneuern", "erneuern", "nachholen", "nachholen", "nachholen", "zu spät"]);
  assert.equal(stand(-5), "erneuern", "Uhr verstellt");
  assert.equal(stand(10, { ausweis_am: "kaputt" }), "erneuern");
  assert.equal(stand(50, { ausweis_am: undefined }), "erneuern", "ohne Datum zählt der Tag des Verbindens");
  assert.equal(tm.ausweisStand(org(), AM(50)), null, "ohne Team gibt es nichts zu erneuern");
  assert.equal(tm.ausweisHinweis(imTeam(), AM(50)), "");
  assert.match(tm.ausweisHinweis(imTeam(), AM(100)), /abgelaufen/);
  assert.match(tm.ausweisHinweis(imTeam(), AM(200)), /Mitglieder verwalten.*auch ins Team holen/);
});

test("Ausweis erneuern: neuer Ausweis und neues Datum, sonst bleibt alles", async () => {
  const NEU = "-----BEGIN PRIVATE KEY-----\nN\n-----END PRIVATE KEY-----\n-----BEGIN CERTIFICATE-----\nN\n-----END CERTIFICATE-----\n";
  const lauf = async (tage, { daten = imTeam(), antwort = async () => NEU, dazwischen = (d) => d } = {}) => {
    const c = computer(daten);
    const rufe = [];
    const ergebnis = await tm.ausweisErneuern({ daten: c.daten, jetzt: AM(tage), aufruf: async (cmd, a) => (rufe.push([cmd, a]), antwort()), speichern: (fn) => ((c.daten = dazwischen(c.daten)), c.speichern(fn)) }).catch((e) => e);
    return { ergebnis, rufe, daten: c.daten };
  };
  assert.deepEqual((await lauf(10)).rufe, [], "zu früh: nichts geht ins Netz");
  assert.deepEqual((await lauf(200)).rufe, [], "zu spät: nichts geht ins Netz");
  assert.deepEqual((await lauf(50, { daten: org() })).rufe, [], "nicht im Team: nichts geht ins Netz");
  for (const [tage, nachholen] of [[50, false], [100, true]]) {
    const r = await lauf(tage);
    assert.equal(r.ergebnis, true);
    assert.deepEqual(r.rufe, [["ausweis_erneuern", { adresse: ZUGANG.adresse, server: ZUGANG.server, ausweisPem: ZUGANG.ausweis_pem, nachholen }]]);
    assert.deepEqual(r.daten, imTeam({ ausweis_pem: NEU, ausweis_am: AM(tage).toISOString() }));
    assert.equal(tm.ausweisStand(r.daten, AM(tage + 1)), null);
  }
  const offline = await lauf(50, { antwort: async () => { throw new Error("nicht erreichbar"); } });
  assert.match(offline.ergebnis.message, /nicht erreichbar/);
  assert.deepEqual(offline.daten, imTeam());
  assert.ok((await lauf(50, { antwort: async () => "" })).ergebnis instanceof Error);
  // Während des Wartens getrennt: Der neue Ausweis kommt nicht durch die Hintertür zurück.
  const getrennt = await lauf(50, { dazwischen: tm.ohneTeam });
  assert.equal(getrennt.ergebnis, false);
  assert.equal("team" in getrennt.daten, false);
});

// ---- Trennen und selbst zurück ----
const KONTO = '{"kennung":"K1","name":"Freie Bühne","app":"brainstorm","programme":["brainstorm","dispo"]}';
/** Getrennter Computer; `server` beantwortet die Befehle. */
function getrennter(server, mehr) {
  const c = computer(tm.getrennt(imTeam(mehr)));
  c.rufe = [];
  c.zurueck = (tage = 1) => tm.wiederVerbinden({ daten: c.daten, jetzt: AM(tage), speichern: c.speichern, aufruf: async (cmd, a) => (c.rufe.push([cmd, a]), server(cmd, a, c)) });
  return c;
}

test("Trennen: der Ausweis ruht und wird nirgends benutzt", () => {
  const d = tm.getrennt({ ...imTeam(), team_anmeldung: { schluessel_pem: "x" } });
  assert.deepEqual(d, { ...BASIS, team_ruht: imTeam().team });
  assert.equal(tm.teamVon(d), null);
  assert.ok(tm.ruhendVon(d));
  assert.equal(tm.ausweisStand(d, AM(50)), null, "wird im Hintergrund nicht erneuert");
  assert.match(tm.statusText(d), /^Vom Team.* getrennt/);
  assert.equal(tm.getrennt(BASIS), BASIS);
  assert.equal(tm.getrennt(d), d, "zweimal trennen verliert den Ausweis nicht");
  assert.deepEqual(tm.ohneTeam(d), BASIS, "löschen und Sicherung: auch der ruhende fällt weg");
  for (const p of d.projekte) assert.doesNotMatch(paketText(p), /GEHEIM|BEGIN|team|ausweis/i);
  // Ein liegengebliebener, schon eingelöster Vorschlag fragt nicht noch einmal.
  assert.equal(tm.vorschlagStand(tm.getrennt(imTeam({ vorschlag: V.erstellt_am })), V, new Date(T)), "erledigt");
});

test("Ausweis gelöscht oder „schon benutzt“: erst sperren, dann in Dispo dazuholen", async () => {
  const d = tm.ausweisGeloescht(tm.getrennt(imTeam()));
  assert.deepEqual(d, { ...BASIS, team_belegt: true });
  assert.ok(tm.NOCH_GEFUEHRT.includes(tm.SPERREN), "derselbe Weg wie im Fenster davor");
  assert.ok(tm.NOCH_GEFUEHRT.indexOf(tm.SPERREN) < tm.NOCH_GEFUEHRT.indexOf("auch ins Team holen"), "erst sperren, dann klicken");
  // Kommt danach ein Vorschlag, geht alles wie sonst, und der Vermerk ist weg.
  const c = computer(d);
  assert.equal(tm.vorschlagStand(c.daten, V, new Date(T)), "offen");
  await c.verbinden();
  assert.equal("team_belegt" in c.daten, false);
  assert.deepEqual(tm.ohneTeam(d), BASIS, "kommt nicht mit einer Sicherung herein");
  // Einen „schon benutzten“ Vorschlag weggelegt: derselbe Hinweis. Sonst nicht.
  for (const [grund, belegt] of [["belegt", true], ["abgelaufen", false]]) {
    const x = computer(org(), () => { throw { message: "x", grund }; });
    await x.verbinden().catch(() => {});
    await tm.ablehnen({ kopplung: K, daten: x.daten, aufruf: x.aufruf, speichern: x.speichern });
    assert.equal(!!x.daten.team_belegt, belegt, grund);
  }
});

test("Ohne Verbindung: kein technischer Text am Satz", () => {
  const ordner = new URL("../src-tauri/src/", import.meta.url);
  const rs = (f) => fs.readFileSync(new URL(f, ordner), "utf8");
  for (const n of ["nicht_erreichbar", "nicht_aufbaubar"]) assert.doesNotMatch(rs("team.rs").match(new RegExp(`fn ${n}\\([\\s\\S]*?\\n\\}`))[0], /format!\("[^"]*\{e\}/, n);
  assert.doesNotMatch(rs("aktualisierung.rs").match(/\.download[\s\S]*?\?;/)[0], /\{e\}/);
});

test("Stände holen: in Portionen, und eine eigene Meldung bei „zu groß“", () => {
  const rs = fs.readFileSync(new URL("../src-tauri/src/ablage.rs", import.meta.url), "utf8");
  assert.equal(rs.match(/staende\?seit=\{seit\}[^"]*/g).join(), "staende?seit={seit}&portion=1");
  assert.match(rs, /&staende_pfad\(projekt, seit\)\?, Sendung::Nichts\)\.await\.map_err\(beim_holen\)\?/);
});

test("Wieder verbinden: selbst, mit demselben Ausweis", async () => {
  const c = getrennter(async () => KONTO);
  assert.match(await c.zurueck(), /Gleiches Konto/);
  assert.deepEqual(c.rufe, [["konto_lesen", { adresse: ZUGANG.adresse, ausweisPem: ZUGANG.ausweis_pem }]]);
  assert.deepEqual(c.daten, imTeam());
});

test("Wieder verbinden: gesperrt, offline oder fremdes Konto heißt getrennt bleiben", async () => {
  for (const server of [async () => { throw new Error("erkennt den Ausweis nicht an"); }, async () => { throw new Error("nicht erreichbar"); }, async () => KONTO.replace("K1", "K2")]) {
    const c = getrennter(server);
    const vorher = c.daten;
    await assert.rejects(c.zurueck());
    assert.deepEqual(c.daten, vorher, "bleibt getrennt, später noch einmal möglich");
  }
  await assert.rejects(tm.wiederVerbinden({ daten: BASIS, aufruf: () => assert.fail(), speichern: () => assert.fail() }), /keine getrennte/);
});

test("Wieder verbinden: abgelaufenen Ausweis erst nachholen, zu spät geht nicht", async () => {
  const NEU = ZUGANG.ausweis_pem.replace("\nX\n", "\nNEU\n");
  const c = getrennter(async (cmd, a) => {
    if (cmd === "ausweis_erneuern") return assert.equal(a.nachholen, true), NEU;
    return assert.equal(a.ausweisPem, NEU, "fragt schon mit dem neuen"), KONTO;
  });
  await c.zurueck(100);
  assert.deepEqual(c.rufe.map((r) => r[0]), ["ausweis_erneuern", "konto_lesen"]);
  assert.deepEqual(c.daten, imTeam({ ausweis_pem: NEU, ausweis_am: AM(100).toISOString() }));
  // Nachgeholt, danach riss die Verbindung ab: Der neue Ausweis ist trotzdem gespeichert.
  const d = getrennter(async (cmd) => { if (cmd === "ausweis_erneuern") return NEU; throw new Error("nicht erreichbar"); });
  await assert.rejects(d.zurueck(100), /nicht erreichbar/);
  assert.equal(tm.ruhendVon(d.daten).ausweis_pem, NEU);
  // Gesperrt: Auch der Nachholweg öffnet nichts.
  const g = getrennter(async () => { throw new Error("erneuert den Ausweis nicht"); });
  await assert.rejects(g.zurueck(100), /erneuert den Ausweis nicht/);
  assert.equal(tm.teamVon(g.daten), null);
  const s = getrennter(() => assert.fail("darf nichts senden"));
  await assert.rejects(s.zurueck(200), /Mitglieder verwalten/);
  assert.equal(tm.rueckwegBis(tm.ruhendVon(s.daten)).toISOString(), AM(179).toISOString());
  assert.equal(tm.rueckwegBis({ ausweis_am: "kaputt" }), null);
});

test("Wieder verbinden: inzwischen gelöscht oder neu verbunden gewinnt", async () => {
  const c = getrennter(async (_cmd, _a, c) => ((c.daten = tm.ohneTeam(c.daten)), KONTO));
  await assert.rejects(c.zurueck(), /inzwischen geändert/);
  assert.deepEqual(c.daten, BASIS);
});

test("Trennen, während der Ausweis erneuert wird: auch der neue ruht", async () => {
  const NEU = ZUGANG.ausweis_pem.replace("\nX\n", "\nNEU\n");
  const c = computer(imTeam());
  await tm.ausweisErneuern({ daten: c.daten, jetzt: AM(50), aufruf: async () => ((c.daten = tm.getrennt(c.daten)), NEU), speichern: c.speichern });
  assert.equal(tm.teamVon(c.daten), null);
  assert.equal(tm.ruhendVon(c.daten).ausweis_pem, NEU);
});

test("ein neuer Vorschlag ersetzt den ruhenden Ausweis", async () => {
  const c = computer(tm.getrennt({ ...org(), team: imTeam().team }));
  await c.verbinden();
  assert.ok(tm.teamVon(c.daten));
  assert.equal("team_ruht" in c.daten, false);
});

test("Grundprinzip 6: Ausweis und Schlüssel stehen in keinem geteilten Projekt", async () => {
  const c = computer({ ...org(), team_anmeldung: { schluessel_pem: GEHEIM } });
  await c.verbinden();
  for (const p of c.daten.projekte) assert.doesNotMatch(paketText(p), /GEHEIM|BEGIN|team|ausweis|konto_kennung/i);
});

test("Sicherung und Trennen: Ausweis fällt weg, der Rest bleibt", () => {
  const rein = org();
  assert.deepEqual(tm.ohneTeam({ ...rein, team: ZUGANG, team_anmeldung: { schluessel_pem: GEHEIM } }), rein);
  assert.equal(tm.ohneTeam(rein), rein);
  assert.match(fs.readFileSync(new URL("../src/lib/tresor.js", import.meta.url), "utf8"), /ohneTeam\(ohneKopplung\(normalisieren\(JSON\.parse\(r\.daten\)\)\)\)/);
});

// ---- Wächter: nur die Anmeldung geht ins Netz, und nur aus team.rs ----
test("Rust: nur team.rs geht zum Team-Server, nur zu vier Adressen", () => {
  const ordner = new URL("../src-tauri/src/", import.meta.url);
  // Tests und Kommentare zählen nicht.
  const code = (f) => fs.readFileSync(new URL(f, ordner), "utf8").split(/^#\[cfg\(test\)\]\r?\nmod tests/m)[0].replace(/^\s*\/\/.*$/gm, "");
  for (const f of fs.readdirSync(ordner, { recursive: true }).filter((f) => /\.rs$/.test(f))) {
    if (!/(^|[\\/])(team|ablage|leitung|gast)\.rs$/.test(f)) assert.doesNotMatch(code(f), /reqwest|TcpStream|UdpSocket|hyper::/, f);
  }
  const t = code("team.rs");
  assert.deepEqual([...t.matchAll(/\/api\/[\w/-]+/g)].map((m) => m[0]).sort(), ["/api/ausweis/erneuern", "/api/ausweis/grace", "/api/enroll", "/api/konto"]);
  assert.equal(t.match(/\.send\(\)/g).length, 3);
  // Geteilte Projekte (B7d-3): EIN Sende-Aufruf, und der nimmt nur eine `Sendung`
  // (Pakete darin werden vor dem Senden auf „verschlossen“ geprüft).
  const a = code("ablage.rs");
  assert.deepEqual([...a.matchAll(/\/api\/[\w/-]+/g)].map((m) => m[0]), ["/api/brainstorm/"]);
  assert.equal(a.match(/\.send\(\)/g).length, 1);
  assert.equal(a.match(/\.body\(/g).length, 1);
  // Die stehende Leitung (L2) sendet nichts selbst, sondern nur über ablage.rs.
  const l = code("leitung.rs");
  assert.doesNotMatch(l, /\.send\(\)|\.body\(|\/api\/|\.(get|post|put|request)\(/);
  assert.deepEqual([...l.matchAll(/Sendung::\w+/g)].map((m) => m[0]), ["Sendung::Nichts", "Sendung::Live"]);
  // Links für Gäste (B9): von reqwest nur die Namen der Anfrage-Arten, gesendet wird nur
  // über ablage.rs. Die Adresse der Gast-Seite wird nur angezeigt, nie aufgerufen.
  const g = code("gast.rs");
  assert.deepEqual(g.match(/.*(reqwest|TcpStream|UdpSocket|hyper::).*/g), ["use reqwest::Method;"]);
  assert.doesNotMatch(g, /\.send\(\)|\.body\(|\/api\/|\.(get|post|put|request)\(|Client/);
  assert.deepEqual([...g.matchAll(/Sendung::\w+/g)].map((m) => m[0]), ["Sendung::GastRaum", "Sendung::GastLink", "Sendung::Nichts", "Sendung::Nichts", "Sendung::Nichts"]);
  assert.deepEqual(g.match(/https?:\/\/[^"\s]*/g), ["https://gast.antrag3000.de/"]);
  assert.equal(g.match(/\bSEITE\b/g).length, 2);
  assert.match(a, /let koerper = text\(&s\)\?;/);
  assert.match(t, /json!\(\{ "token": code\.token, "pubkeyPem": oeffentlich_pem, "name": code\.computer\(\), "app": APP \}\)/);
  assert.doesNotMatch(t, /service_ca_pem/, "die CA der Geräte ist nicht die Wurzel des Servers");
});

test("Oberfläche: gesendet wird nur aus team.js; von selbst nur das Erneuern und was beim Koppeln zugesagt wurde", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of fs.readdirSync(src, { recursive: true }).filter((f) => /\.(js|svelte)$/.test(f))) {
    const s = fs.readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8");
    if (!/(^|[\\/])team\.js$/.test(f)) assert.doesNotMatch(s, /["'](team_beitreten|konto_lesen|team_schluessel_neu|ausweis_erneuern)["']/, f);
    if (!/App\.svelte$/.test(f)) assert.doesNotMatch(s, /\.(ausweisErneuern|vonSelbstVerbinden)\(/, f);
    if (!/TeamAbschnitt\.svelte$/.test(f)) assert.doesNotMatch(s, /\.(verbinden|wiederVerbinden|pruefen)\(\{/, f);
  }
  // Im Abschnitt „Team“ hängen beide Aufrufe an Knöpfen.
  const a = fs.readFileSync(new URL("lib/TeamAbschnitt.svelte", src), "utf8");
  assert.doesNotMatch(a, /\$effect|onMount|setInterval/);
});

test("Computer 2: Die Texte nennen auch den Weg über die Zustimmung", () => {
  for (const s of [tm.DAZUHOLEN, tm.absage("abgelaufen").text, tm.absage("ungueltig").text, tm.NOCH_GEFUEHRT]) {
    assert.match(s, /Fehlt der Knopf, wurde das Team auf einem anderen Computer gegründet/);
  }
});

test("VOR DEM BAUEN: Die Namen aus Dispo sind eingesetzt (team.js, DISPO_ANFRAGEN und DISPO_ZUSTIMMEN)", () => {
  assert.doesNotMatch(tm.DAZUHOLEN, /\[OFFEN/);
});

// ---- In einem Schritt: beim Koppeln schon zustimmen ----
const ANGEBOT = { ...K, team: { konto_kennung: "K1", name: "Freie Bühne", sofort: true } };
const frei = () => dk.ohneKopplung(org());
const TAG = 86400000;
const spaeter = (ms) => new Date(new Date(T).getTime() + ms).toISOString();

/** Koppeln wie im Fenster -> {c: Computer, team: was die Bestätigung sagt} */
async function gekoppelt({ daten = frei(), angebot = ANGEBOT, mitTeam = true, beitreten } = {}) {
  const c = computer(daten, beitreten);
  let team;
  const aufruf = async (cmd, a) => (assert.equal(cmd, "dispo_kopplung_bestaetigen"), (team = a.team), null);
  await dk.koppeln({ angebot, mitTeam, org: { id: "o", name: "Kollektiv" }, aufruf, speichern: c.speichern, appVersion: "1", jetzt: T });
  c.log.length = 0;
  c.vonSelbst = (v = V, jetzt = T, kopplung = K) => tm.vonSelbstVerbinden({ vorschlag: v, kopplung, lesen: () => c.daten, aufruf: c.aufruf, speichern: c.speichern, jetzt });
  return { c, team };
}

test("in einem Schritt: zugestimmt, der passende Vorschlag wird ohne Frage angenommen", async () => {
  const { c, team } = await gekoppelt();
  assert.equal(team, true);
  assert.equal(tm.laeuftVonSelbst(c.daten, K, null, new Date(T)), true);
  assert.equal(await c.vonSelbst(), true);
  assert.equal(tm.teamVon(c.daten).konto_kennung, "K1");
  assert.equal(c.daten.team_neu, true);
  assert.equal("team_zusage" in c.daten, false, "verbraucht");
  assert.equal("team_neu" in tm.neuGesehen(c.daten), false);
  c.log.length = 0;
  assert.equal(await c.vonSelbst({ ...V, erstellt_am: "neu" }), false, "kein zweites Mal");
  assert.deepEqual(c.log, []);
});

test("in einem Schritt: ohne Häkchen, ohne Team oder wenn Brainstorm nicht frei ist, wird nichts zugesagt", async () => {
  const team = { ...ZUGANG, konto_kennung: "K9", team_name: "Andere" };
  for (const [was, o, stand] of [
    ["Häkchen aus", { mitTeam: false }, "moeglich"],
    ["älteres Dispo", { angebot: K }, null],
    ["schon in einem Team", { daten: { ...frei(), team } }, "verbunden"],
    ["Verbindung ruht", { daten: { ...frei(), team_ruht: team } }, "ruht"],
    ["Eintrag belegt", { daten: { ...frei(), team_belegt: true } }, "belegt"],
  ]) {
    assert.equal(tm.angebotStand(o.daten ?? frei(), o.angebot ?? ANGEBOT), stand, was);
    const { c, team: gemeldet } = await gekoppelt(o);
    assert.equal(gemeldet, false, was);
    assert.equal("team_zusage" in c.daten, false, was);
    const vorher = structuredClone(c.daten);
    assert.equal(await c.vonSelbst(), false, was);
    assert.deepEqual(c.log, [], was);
    assert.deepEqual(c.daten, vorher, was);
  }
});

test("in einem Schritt: nie bei anderem Konto, anderer Kopplung, abgelaufener Frist oder verstellter Uhr", async () => {
  const { c } = await gekoppelt();
  const spaet = { ...V, ablauf: "2027-12-31 10:00:00" };
  for (const [was, v, jetzt, kopplung] of [
    ["anderes Konto", { ...V, konto_kennung: "K2" }, T, K],
    ["andere Kopplung", V, T, { ...K, kopplung_id: "ef".repeat(16) }],
    ["Frist vorbei", spaet, spaeter(14 * TAG), K],
    ["Uhr zurückgestellt", spaet, spaeter(-TAG), K],
    ["Code abgelaufen", V, spaeter(2 * TAG), K],
  ]) {
    assert.equal(await c.vonSelbst(v, jetzt, kopplung), false, was);
    assert.deepEqual(c.log, [], was);
  }
  assert.equal(tm.vonSelbst(c.daten, K, spaet, new Date(spaeter(14 * TAG - 1))), true, "bis zum Schluss gültig");
  // Inzwischen auf anderem Weg in ein Team gekommen, getrennt oder belegt
  for (const mehr of [{ team: { ...ZUGANG, konto_kennung: "K9" } }, { team_ruht: { ...ZUGANG, konto_kennung: "K9" } }, { team_belegt: true }]) assert.equal(tm.vonSelbst({ ...c.daten, ...mehr }, K, V, new Date(T)), false);
  // Andere Organisation im Angebot genannt als im Vorschlag: Die normale Frage kommt.
  assert.equal(tm.laeuftVonSelbst(c.daten, K, { ...V, konto_kennung: "K2" }, new Date(T)), false);
});

test("in einem Schritt: Netzfehler und abgelaufener Code verbrauchen die Zustimmung nicht", async () => {
  let antwort = () => { throw new Error("nicht erreichbar"); };
  const { c } = await gekoppelt({ beitreten: () => antwort() });
  await assert.rejects(c.vonSelbst(), /nicht erreichbar/);
  assert.equal(tm.vorschlagStand(c.daten, V, new Date(T)), "unterbrochen");
  assert.equal(tm.vonSelbst(c.daten, K, V, new Date(T)), true);
  // Der Server sagt „abgelaufen“: warten, die Datei bleibt liegen, nichts wird noch einmal gesendet.
  antwort = () => { throw { message: "abgelaufen", grund: "abgelaufen" }; };
  assert.equal((await c.vonSelbst().catch((e) => e)).grund, "abgelaufen");
  assert.equal(await c.vonSelbst(), false);
  assert.equal(tm.laeuftVonSelbst(c.daten, K, V, new Date(T)), true);
  assert.ok(!c.log.includes("team_vorschlag_entfernen"));
  // Neuer Code von Dispo: neuer Schlüssel, und es geht weiter.
  antwort = () => ZUGANG;
  assert.equal(await c.vonSelbst({ ...V, erstellt_am: "neu", ablauf: "2026-12-29 10:00:00" }, spaeter(2 * TAG)), true);
  assert.equal(c.log.filter((x) => x === "team_schluessel_neu").length, 2);
});

test("in einem Schritt: Antwort verloren, derselbe Schlüssel geht noch einmal, auch nach Ablauf des Codes", async () => {
  let geht = false;
  const { c } = await gekoppelt({ beitreten: () => { if (!geht) throw new Error("weg"); return ZUGANG; } });
  await assert.rejects(c.vonSelbst());
  geht = true;
  assert.equal(await c.vonSelbst(V, spaeter(3 * TAG)), true);
  assert.deepEqual(c.schluessel, [GEHEIM, GEHEIM]);
  assert.equal(c.log.filter((x) => x === "team_schluessel_neu").length, 1);
});

test("in einem Schritt: „ungueltig“, „belegt“, Nein, Lösen und Sicherung beenden die Zustimmung", async () => {
  for (const grund of ["ungueltig", "belegt"]) {
    const { c } = await gekoppelt({ beitreten: () => { throw { message: "x", grund }; } });
    assert.equal((await c.vonSelbst().catch((e) => e)).grund, grund);
    assert.equal("team_zusage" in c.daten, false, grund);
    assert.equal(tm.vonSelbst(c.daten, K, { ...V, erstellt_am: "neu" }, new Date(T)), false, grund);
    assert.equal(tm.laeuftVonSelbst(c.daten, K, V, new Date(T)), false, "die Absage steht auf der Seite");
  }
  const { c } = await gekoppelt();
  const zurueck = (d, vorschlag) => tm.zusageZurueck({ vorschlag, kopplung: K, daten: d.daten, aufruf: d.aufruf, speichern: d.speichern, jetzt: new Date(T) });
  const zugesagt = c.daten;
  await zurueck(c, V);
  assert.ok(c.log.includes("team_vorschlag_entfernen"));
  assert.equal("team_zusage" in c.daten, false);
  assert.ok(dk.kopplungVon(c.daten), "die Kopplung bleibt");
  // Unterbrochen: Schlüssel und Datei bleiben, sonst wäre man vielleicht ausgesperrt.
  const d = computer({ ...zugesagt, team_anmeldung: { konto_kennung: V.konto_kennung, erstellt_am: V.erstellt_am, schluessel_pem: GEHEIM } });
  await zurueck(d, V);
  assert.deepEqual(d.log, ["gespeichert"]);
  assert.equal(tm.vorschlagStand(d.daten, V, new Date(T)), "unterbrochen");
  assert.equal(tm.vonSelbst(d.daten, K, V, new Date(T)), false);
  for (const weg of [dk.ohneKopplung, tm.ohneTeam, tm.ausweisGeloescht]) assert.equal("team_zusage" in weg(zugesagt), false);
  // Neu gekoppelt, diesmal ohne Häkchen: Die alte Zustimmung zählt nicht weiter.
  const e = await gekoppelt({ daten: zugesagt, mitTeam: false });
  assert.equal("team_zusage" in e.c.daten, false);
});
