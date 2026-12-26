// Prüft „Brainstorm kommt ins Team“ (src/lib/team.js) und wacht darüber, dass
// nur die Anmeldung ins Netz geht. Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as tm from "../src/lib/team.js";
import * as dk from "../src/lib/dispoKopplung.js";
import * as bs from "../src/lib/brainstorm.js";
import { standPaket } from "../src/lib/teilen.js";

const T = "2026-12-26T10:00:00.000Z";
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32), organisation: "Freie Bühne" };
const V = { team_name: "Freie Bühne", konto_kennung: "K1", computer: "Laptop Büro", server: "sync", ablauf: "2026-12-27 10:00:00", erstellt_am: "2026-12-26T09:59:00Z" };
const org = () => dk.kopplungSetzen(bs.projektAnlegen(bs.neueOrganisation("Kollektiv", T, "0.1.0"), "Sturm", "buehne", T).daten, K, T);
const GEHEIM = "-----BEGIN PRIVATE KEY-----\nGEHEIM\n-----END PRIVATE KEY-----\n";
const ZUGANG = { adresse: "team.beispiel:8443", geraet_name: "Laptop Büro", ausweis_pem: `${GEHEIM}-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n` };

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
  assert.deepEqual(tm.teamVon(c.daten), { ...ZUGANG, konto_kennung: "K1", team_name: "Freie Bühne", vorschlag: V.erstellt_am, verbunden_am: T });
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

test("Grundprinzip 6: Ausweis und Schlüssel stehen in keinem geteilten Projekt", async () => {
  const c = computer({ ...org(), team_anmeldung: { schluessel_pem: GEHEIM } });
  await c.verbinden();
  for (const p of c.daten.projekte) assert.doesNotMatch(JSON.stringify(standPaket(p)), /GEHEIM|BEGIN|team|ausweis|konto_kennung/i);
});

test("Sicherung und Trennen: Ausweis fällt weg, der Rest bleibt", () => {
  const rein = org();
  assert.deepEqual(tm.ohneTeam({ ...rein, team: ZUGANG, team_anmeldung: { schluessel_pem: GEHEIM } }), rein);
  assert.equal(tm.ohneTeam(rein), rein);
  assert.match(fs.readFileSync(new URL("../src/lib/tresor.js", import.meta.url), "utf8"), /ohneTeam\(ohneKopplung\(normalisieren\(JSON\.parse\(r\.daten\)\)\)\)/);
});

// ---- Wächter: nur die Anmeldung geht ins Netz, und nur aus team.rs ----
test("Rust: nur team.rs geht ins Netz, nur zu zwei Adressen", () => {
  const ordner = new URL("../src-tauri/src/", import.meta.url);
  // Tests und Kommentare zählen nicht.
  const code = (f) => fs.readFileSync(new URL(f, ordner), "utf8").split(/^#\[cfg\(test\)\]\r?\nmod tests/m)[0].replace(/^\s*\/\/.*$/gm, "");
  for (const f of fs.readdirSync(ordner, { recursive: true }).filter((f) => /\.rs$/.test(f))) {
    if (!/(^|[\\/])team\.rs$/.test(f)) assert.doesNotMatch(code(f), /reqwest|TcpStream|UdpSocket|hyper::/, f);
  }
  const t = code("team.rs");
  assert.deepEqual([...t.matchAll(/\/api\/[\w/-]+/g)].map((m) => m[0]).sort(), ["/api/enroll", "/api/konto"]);
  assert.equal(t.match(/\.send\(\)/g).length, 2);
  assert.match(t, /json!\(\{ "token": code\.token, "pubkeyPem": oeffentlich_pem, "name": code\.computer\(\), "app": APP \}\)/);
  assert.doesNotMatch(t, /service_ca_pem/, "die CA der Geräte ist nicht die Wurzel des Servers");
});

test("Oberfläche: gesendet wird nur aus team.js, nie von selbst", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of fs.readdirSync(src, { recursive: true }).filter((f) => /\.(js|svelte)$/.test(f))) {
    const s = fs.readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8");
    if (!/(^|[\\/])team\.js$/.test(f)) assert.doesNotMatch(s, /["'](team_beitreten|konto_lesen|team_schluessel_neu)["']/, f);
    if (!/TeamAbschnitt\.svelte$/.test(f)) assert.doesNotMatch(s, /\.(verbinden|pruefen)\(\{/, f);
  }
  // Im Abschnitt „Team“ hängen beide Aufrufe an Knöpfen.
  const a = fs.readFileSync(new URL("lib/TeamAbschnitt.svelte", src), "utf8");
  assert.doesNotMatch(a, /\$effect|onMount|setInterval/);
});
