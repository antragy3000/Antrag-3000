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

const AUSWEIS = "-----BEGIN PRIVATE KEY-----\nGEHEIMER-SCHLUESSEL\n-----END PRIVATE KEY-----\n-----BEGIN CERTIFICATE-----\nZERT\n-----END CERTIFICATE-----\n";
function beispiel(team = {}) {
  const d = neueOrganisation("Freie Bühne", "2026-11-29T10:00:00.000Z", "0.2.0");
  d.personen = [{ id: "lea", rufname: "Lea", name: "Lea Muster", abteilungen: [], kontakt: { email: "lea@example.org", telefon: "0170-GEHEIM" }, sperrtermine: [], archiviert: false }];
  d.termine = [
    { id: "a", art: "probe", titel: "Szene 4", datum: "2027-01-12", von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "fest", beteiligte: [], hinweis: "", notiz: "NOTIZ-GEHEIM", serie: null },
    { id: "b", art: "probe", titel: "Entwurf", datum: "2027-01-13", von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, status: "entwurf", beteiligte: [], hinweis: "", notiz: "", serie: null },
  ];
  d.honorare = [{ id: "h", person_id: "lea", posten: [{ id: "x", einheit: "pauschal", satz_cent: 987654 }], notiz: "" }];
  d.team = { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: "2026-11-29", plan_id: "plan-abc", version: null, geteilt_am: null, ...team };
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
  assert.deepEqual(z, { adresse: "team.antrag3000.de:8443", geraet_name: "Laptop", ausweis_pem: AUSWEIS, ca_pem: "", ausweis_am: "2026-11-29", plan_id: "plan-x", version: null, geteilt_am: null, eigentuemer: false });
  assert.equal(tm.zugangAus({ ausweis_pem: AUSWEIS }, "2026-11-29", "plan-x", true).eigentuemer, true);
  assert.throws(() => tm.zugangAus({ ausweis_pem: "" }, "2026-11-29"));
  assert.ok(tm.verbunden({ team: z }));
  assert.ok(!tm.verbunden({}));
});

await test("Teilen schickt NUR das Stufe-3-Paket – nie Ausweis, Kontakte, Notizen, Honorare, Entwürfe", async () => {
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
  assert.equal(erg.ueberschrieben, false);
});

await test("Hat ein anderes Gerät inzwischen geteilt: überschreiben und melden", async () => {
  const { aufruf, aufrufe } = attrappe({
    plan_teilen: (args) => JSON.stringify(args.basisVersion === 2 ? { version: 5, konflikt: true } : { version: 6, konflikt: false }),
  });
  // 2 = unser letzter Stand; der Server ist schon bei 5.
  const erg = await tm.planTeilen(beispiel({ version: 2 }), aufruf, "2026-11-30");
  assert.deepEqual(aufrufe.map((a) => a.args.basisVersion), [2, 5]);
  assert.equal(erg.team.version, 6);
  assert.equal(erg.ueberschrieben, true);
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
  const { aufruf, aufrufe } = attrappe({ plan_zurueckziehen: null, einladung_erstellen: { ablauf: "2026-12-01" } });
  const t = await tm.planZurueckziehen(beispiel({ version: 3, geteilt_am: "2026-11-29" }), aufruf);
  assert.equal(t.version, null);
  assert.equal(t.geteilt_am, null);
  assert.equal(t.ausweis_pem, AUSWEIS, "Verbindung bleibt");
  await tm.einladen(beispiel(), aufruf, "Tablet", "C:/x.a3keinladung");
  assert.deepEqual(aufrufe.map((a) => a.befehl), ["plan_zurueckziehen", "einladung_erstellen"]);
  assert.equal(aufrufe[1].args.enrollUrl, tm.STANDARD.teamUrl);
  assert.equal(aufrufe[1].args.planId, "plan-abc", "Einladung nennt denselben Plan");
  assert.equal(tm.planIdAusEinladung({ plan_id: "plan-abc" }), "plan-abc");
  assert.match(tm.planIdAusEinladung({}), /^plan-[0-9a-f]{24}$/, "Einladung aus Antrag: neuer Plan");
  assert.match(tm.planIdAusEinladung({ plan_id: "../x" }), /^plan-/);
});

await test("Der Plan geht NUR über planTeilen raus (kein zweiter Weg im Code)", () => {
  const dateien = (ordner) =>
    readdirSync(new URL(ordner, import.meta.url), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? dateien(`${ordner}${e.name}/`) : /\.(js|svelte)$/.test(e.name) ? [`${ordner}${e.name}`] : [],
    );
  for (const befehl of ["plan_teilen", "links_abgleichen"]) {
    const treffer = dateien("../src/").filter((p) => readFileSync(new URL(p, import.meta.url), "utf8").includes(befehl));
    assert.deepEqual(treffer, ["../src/lib/team.js"], befehl);
  }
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
  assert.match(tm.zustandText(beispiel({ geteilt_am: "2026-11-30" }).team, "2026-11-30"), /zuletzt geteilt am 30\.11\.2026/);
  assert.match(tm.zustandText(beispiel({ ausweis_am: "2026-08-01" }).team, "2026-11-30"), /läuft bald ab/);
});

console.log(`  ${n} Tests bestanden.`);
