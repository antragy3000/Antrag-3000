// Tests für Abendberichte vom Handy im Eingang (src/lib/berichtEingang.js, W5-4).
// Start: npm test. Verschlossen wird mit der echten Handy-Bibliothek
// (server/mitwirken/briefkasten.js); geöffnet wird statt mit Rust mit
// derselben Bibliothek – der Rust-Test (briefkasten.rs) prüft, dass Rust
// genau das auch kann. So ist der ganze Weg Handy → Dispo echt verschlüsselt.
import assert from "node:assert/strict";
import * as B from "../../server/mitwirken/briefkasten.js";
import * as L from "../../server/mitwirken/logik.js";
import * as E from "../src/lib/berichtEingang.js";
import { zuB64u, vonB64u } from "../src/lib/briefkasten.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { berichtFinden } from "../src/lib/berichte.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("berichtEingang.js");

const utf8 = (s) => new TextEncoder().encode(s);
const IKM = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const s = B.suite();
const kp = await s.kem.deriveKeyPair(IKM.buffer);
const PRIVAT = zuB64u(new Uint8Array(await s.kem.serializePrivateKey(kp.privateKey)));
const OEFFENTLICH = zuB64u(new Uint8Array(await s.kem.serializePublicKey(kp.publicKey)));
const FP = "ab".repeat(32);
const JETZT = "2027-01-21T09:00:00.000Z";

function grund() {
  const d = normalisieren(neueOrganisation("Freie Bühne", "2027-01-01"));
  d.personen = [{ id: "lea", rufname: "Lea" }];
  d.termine = [{ id: "vor1", art: "vorstellung", status: "fest", datum: "2027-01-20", von: "19:30", bis: "22:00", beteiligte: [] }];
  d.weblinks = [{ id: "wl-1", person_id: "lea", seite_schluessel: "S", kalender_schluessel: "K", seite_fp: FP, gueltig_bis: "2027-07-31", gesperrt_am: null }];
  d.briefkasten = { privat: PRIVAT, oeffentlich: OEFFENTLICH, angelegt_am: "2027-01-01" };
  d.team = { adresse: "x", ausweis_pem: "A", plan_id: "plan-1", geteilt_am: "2027-01-01" };
  return d;
}

/** Wie das Handy: Formular prüfen, Inhalt bauen, verschließen. */
async function vomHandy(felder, { termin = "vor1", fassung = 1, eingegangen = "2027-01-20 21:40:00", fp = FP, person = "lea", link = "wl-1", inhaltTermin = termin } = {}) {
  const { wert } = L.berichtPruefen({ ...L.berichtLeer({ von: "19:30", bis: "22:00" }), ...felder });
  const v = await B.verschliessen(OEFFENTLICH, L.berichtInhalt(inhaltTermin, wert, "2027-01-20T21:39:00.000Z"), B.bindungText(termin, fp));
  return { termin_id: termin, person_id: person, link_id: link, fassung, enc: v.enc, text: v.text, eingegangen_am: eingegangen };
}

/** Rust-Ersatz für bericht_oeffnen + Server-Attrappe. */
function aufrufVon(server, { abgeholtKlappt = true } = {}) {
  const gemeldet = [];
  const aufruf = async (befehl, a) => {
    if (befehl === "berichte_holen") return JSON.stringify({ berichte: server.berichte });
    if (befehl === "berichte_abgeholt") {
      if (!abgeholtKlappt) throw new Error("Server nicht erreichbar");
      gemeldet.push(...JSON.parse(a.abgeholtJson));
      return JSON.stringify({ ergebnisse: [] });
    }
    if (befehl === "bericht_oeffnen") {
      const sk = await s.kem.deserializePrivateKey(Uint8Array.from(a.privat).buffer);
      const ctx = await s.createRecipientContext({ recipientKey: sk, enc: Uint8Array.from(a.enc).buffer, info: utf8(B.INFO) });
      return new TextDecoder().decode(await ctx.open(Uint8Array.from(a.text).buffer, utf8(a.bindung)));
    }
    throw new Error("unbekannt: " + befehl);
  };
  return { aufruf, gemeldet };
}

/** speichern wie App.aendern: fn auf den aktuellen Stand, dann merken. */
function ablage(d) {
  const box = { daten: d, gespeichert: 0 };
  box.speichern = async (fn) => {
    box.daten = await fn(box.daten);
    box.gespeichert++;
    return box.daten;
  };
  return box;
}

await test("Bindung in Dispo genau wie auf dem Handy; base64url hin und zurück", () => {
  assert.equal(E.bindung("vor1", FP), B.bindungText("vor1", FP));
  assert.deepEqual(Array.from(vonB64u(zuB64u([0, 255, 62, 63, 1]))), [0, 255, 62, 63, 1]);
  assert.throws(() => vonB64u("a+b"));
});

await test("Abholen: öffnen, sicher ablegen, DANN nur Kennungen als „abgeholt“ melden", async () => {
  const server = { berichte: [await vomHandy({ einlass: "19:00", zuschauer: "98", rollstuhl: "3", vorkommnisse: "Licht fiel aus – „Ä“ 🎭" })] };
  const box = ablage(grund());
  const { aufruf, gemeldet } = aufrufVon(server);
  const r = await E.abholen(box.daten, aufruf, box.speichern, JETZT);
  assert.equal(r.neu, 1);
  assert.equal(box.gespeichert, 1);
  const [e] = E.offene(box.daten);
  assert.deepEqual(e.inhalt, { einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "22:00", zuschauer: 98, rollstuhl: 3, keine_vorkommnisse: false, vorkommnisse: "Licht fiel aus – „Ä“ 🎭", geschrieben_am: "2027-01-20T21:39:00.000Z" });
  assert.deepEqual(gemeldet, [{ termin_id: "vor1", person_id: "lea", fassung: 1 }]);
  assert.equal(E.kurz(e), "98 Zuschauer:innen · Vorkommnisse");
});

await test("Speichern klappt nicht: nichts als „abgeholt“ gemeldet", async () => {
  const server = { berichte: [await vomHandy({ zuschauer: "5" })] };
  const { aufruf, gemeldet } = aufrufVon(server);
  await assert.rejects(E.abholen(grund(), aufruf, async () => { throw new Error("Tresor voll"); }, JETZT));
  assert.deepEqual(gemeldet, []);
});

await test("Melden schlägt fehl: beim nächsten Abholen kein Doppel, aber neue Meldung", async () => {
  const server = { berichte: [await vomHandy({ zuschauer: "5" })] };
  const box = ablage(grund());
  const r1 = await E.abholen(box.daten, aufrufVon(server, { abgeholtKlappt: false }).aufruf, box.speichern, JETZT);
  assert.match(r1.meldeFehler, /nicht erreichbar/);
  const zweit = aufrufVon(server);
  const r2 = await E.abholen(box.daten, zweit.aufruf, box.speichern, JETZT);
  assert.equal(r2.neu, 0);
  assert.equal(E.offene(box.daten).length, 1);
  assert.deepEqual(zweit.gemeldet, [{ termin_id: "vor1", person_id: "lea", fassung: 1 }]);
});

await test("Korrektur ersetzt den offenen Bericht; nach Neu-Teilen (Fassung wieder 1) auch", async () => {
  const box = ablage(grund());
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ zuschauer: "5" }, { fassung: 3 })] }).aufruf, box.speichern, JETZT);
  // Plan zurückgezogen und neu geteilt: Fassung fängt bei 1 an, ist aber später eingegangen.
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ zuschauer: "7" }, { fassung: 1, eingegangen: "2027-01-21 08:00:00" })] }).aufruf, box.speichern, JETZT);
  const offen = E.offene(box.daten);
  assert.equal(offen.length, 1);
  assert.equal(offen[0].inhalt.zuschauer, 7);
  // Ein erledigter bleibt neben einer neuen Korrektur stehen.
  box.daten = E.uebernehmen(box.daten, offen[0].id, JETZT);
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ zuschauer: "9" }, { fassung: 2, eingegangen: "2027-01-21 10:00:00" })] }).aufruf, box.speichern, JETZT);
  assert.equal(E.erledigte(box.daten).length, 1);
  assert.equal(E.offene(box.daten)[0].inhalt.zuschauer, 9);
  assert.equal(E.moeglich(box.daten, E.offene(box.daten)[0]), "vorhanden", "Feld-Wahl folgt in W5-4b");
});

await test("Korrektur in derselben Sekunde (höhere Fassung): wird geöffnet, ersetzt, erst dann gemeldet", async () => {
  const box = ablage(grund());
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ zuschauer: "5" }, { fassung: 1 })] }).aufruf, box.speichern, JETZT);
  const zweit = aufrufVon({ berichte: [await vomHandy({ zuschauer: "6" }, { fassung: 2 })] });
  const r = await E.abholen(box.daten, zweit.aufruf, box.speichern, JETZT);
  assert.equal(r.neu, 1);
  assert.deepEqual(E.offene(box.daten).map((e) => [e.fassung, e.inhalt.zuschauer]), [[2, 6]]);
  assert.deepEqual(zweit.gemeldet, [{ termin_id: "vor1", person_id: "lea", fassung: 2 }]);
});

await test("Nicht zu öffnen: fremder Link, falsche Person, anderer Schlüssel – nie gemeldet", async () => {
  const d = grund();
  const anderes = await (async () => {
    const z = await vomHandy({ zuschauer: "1" }, { termin: "vor1", eingegangen: "2027-01-20 22:00:00" });
    return { ...z, enc: z.enc.slice(0, -4) + "AAAA" };
  })();
  const server = {
    berichte: [
      await vomHandy({}, { link: "wl-fremd", eingegangen: "a" }),
      await vomHandy({}, { person: "max", eingegangen: "b" }),
      await vomHandy({}, { fp: "cd".repeat(32), eingegangen: "c" }),
      anderes,
    ],
  };
  const box = ablage(d);
  const { aufruf, gemeldet } = aufrufVon(server);
  const r = await E.abholen(box.daten, aufruf, box.speichern, JETZT);
  assert.equal(r.nichtZuOeffnen, 4);
  assert.equal(r.neu, 0);
  assert.deepEqual(gemeldet, []);
  // Ohne eigenen Briefkasten-Schlüssel ebenso.
  const ohne = { ...d, briefkasten: null };
  assert.equal((await E.oeffnenAlle(ohne, { berichte: [await vomHandy({})] }, aufruf)).nichtZuOeffnen, 1);
});

await test("Geöffnet, aber Inhalt passt nicht (anderer Abend drin, Unsinn): kaputt, nicht gemeldet", async () => {
  const server = { berichte: [await vomHandy({}, { inhaltTermin: "vor2" })] };
  const { aufruf, gemeldet } = aufrufVon(server);
  const box = ablage(grund());
  const r = await E.abholen(box.daten, aufruf, box.speichern, JETZT);
  assert.equal(r.kaputt, 1);
  assert.deepEqual(gemeldet, []);
  assert.equal(E.inhaltLesen("kein json", "vor1"), null);
  assert.equal(E.inhaltLesen(JSON.stringify({ format: "dispo-abendbericht", version: 1, termin_id: "vor1", einlass: "25:00", keine_vorkommnisse: false }), "vor1"), null);
  assert.equal(E.inhaltLesen(JSON.stringify({ format: "dispo-abendbericht", version: 1, termin_id: "vor1", zuschauer: -1, keine_vorkommnisse: false }), "vor1"), null);
  const ok = E.inhaltLesen(JSON.stringify({ format: "dispo-abendbericht", version: 1, termin_id: "vor1", keine_vorkommnisse: true, vorkommnisse: "weg", boese: "<script>" }), "vor1");
  assert.equal(ok.vorkommnisse, "");
  assert.equal(ok.boese, undefined, "nur bekannte Felder");
  // Kaputte Server-Zeilen werden gar nicht erst geöffnet.
  assert.deepEqual(await E.oeffnenAlle(grund(), { berichte: [{ termin_id: "a b" }, null, "x"] }, aufruf), { neu: [], nichtZuOeffnen: 0, kaputt: 0 });
});

await test("Übernehmen: wird Abendbericht (gleiche Prüfung wie Dispo); Strg+Z behält den Eingang", async () => {
  const box = ablage(grund());
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ einlass: "19:00", zuschauer: "98", keine_vorkommnisse: true })] }).aufruf, box.speichern, JETZT);
  const vorher = box.daten;
  const [e] = E.offene(vorher);
  assert.equal(E.moeglich(vorher, e), "uebernehmen");
  const nachher = E.uebernehmen(vorher, e.id, JETZT);
  const b = berichtFinden(nachher, "vor1");
  assert.equal(b.art, "abend");
  assert.equal(b.zuschauer, 98);
  assert.equal(b.einlass, "19:00");
  assert.equal(b.keine_vorkommnisse, true);
  assert.equal(E.offene(nachher).length, 0);
  assert.equal(E.erledigte(nachher)[0].erledigt, "uebernommen");
  // Strg+Z: Bericht weg, Eingang bleibt wie jetzt – und lässt sich wieder öffnen.
  const rueck = E.mitAktuellemEingang(vorher, nachher);
  assert.equal(berichtFinden(rueck, "vor1"), null);
  assert.equal(E.erledigte(rueck).length, 1);
  const wieder = E.wiederOeffnen(rueck, e.id);
  assert.equal(E.moeglich(wieder, E.offene(wieder)[0]), "uebernehmen");
  // Schon ein Bericht da: nicht still ersetzen.
  assert.throws(() => E.uebernehmen(E.wiederOeffnen(nachher, e.id), e.id, JETZT), /schon einen Bericht/);
  // Termin gelöscht: nur verwerfen.
  const ohne = { ...vorher, termine: [] };
  assert.equal(E.moeglich(ohne, e), "ohne_termin");
  assert.throws(() => E.uebernehmen(ohne, e.id, JETZT), /nur verwerfen/);
  const weg = E.verwerfen(ohne, e.id, JETZT);
  assert.equal(E.erledigte(weg)[0].erledigt, "verworfen");
});

await test("Speichern und Laden behält den Eingang; alte Erledigte fallen nach 60 Tagen weg", async () => {
  const box = ablage(grund());
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ zuschauer: "5" })] }).aufruf, box.speichern, JETZT);
  const geladen = normalisieren(JSON.parse(JSON.stringify(box.daten)));
  assert.deepEqual(geladen.berichte_eingang, box.daten.berichte_eingang);
  assert.deepEqual(normalisieren(neueOrganisation("X", "2027-01-01")).berichte_eingang, []);
  const erledigt = E.verwerfen(geladen, E.offene(geladen)[0].id, "2027-01-21T09:00:00.000Z");
  assert.equal(E.einarbeiten(erledigt, [], "2027-03-01T00:00:00.000Z").berichte_eingang.length, 1, "noch keine 60 Tage");
  assert.equal(E.einarbeiten(erledigt, [], "2027-03-23T00:00:00.000Z").berichte_eingang.length, 0, "über 60 Tage");
});

await test("Nicht geteilt: kein Netz-Aufruf", async () => {
  const d = grund();
  d.team = { ...d.team, geteilt_am: "" };
  assert.equal(await E.abholen(d, () => { throw new Error("darf nicht"); }, async () => d), null);
});

console.log(`${n} Tests bestanden.`);
