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
import { dazulegen } from "../src/lib/briefkastenListe.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";
import { berichtFinden } from "../src/lib/berichte.js";
import { sendeStand, nachSenden, teamstandVon } from "../src/lib/teamabgleich.js";
import { stufe2Paket } from "../src/lib/stufen.js";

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
const BK = { id: "bk-1", privat: PRIVAT, oeffentlich: OEFFENTLICH, angelegt_am: "2027-01-01" };
// Ein zweiter, echter Schlüssel (wie von einem anderen Planungsrechner).
const kp2 = await s.kem.deriveKeyPair(IKM.map((x) => x + 100).buffer);
const PAAR_2 = { privat: zuB64u(new Uint8Array(await s.kem.serializePrivateKey(kp2.privateKey))), oeffentlich: zuB64u(new Uint8Array(await s.kem.serializePublicKey(kp2.publicKey))), angelegt_am: "2026-12-01" };
const FP = "ab".repeat(32);
const JETZT = "2027-01-21T09:00:00.000Z";

function grund() {
  const d = normalisieren(neueOrganisation("Freie Bühne", "2027-01-01"));
  d.personen = [{ id: "lea", rufname: "Lea" }];
  d.termine = [{ id: "vor1", art: "vorstellung", status: "fest", datum: "2027-01-20", von: "19:30", bis: "22:00", beteiligte: [] }];
  d.weblinks = [{ id: "wl-1", person_id: "lea", seite_schluessel: "S", kalender_schluessel: "K", seite_fp: FP, gueltig_bis: "2027-07-31", gesperrt_am: null }];
  d.briefkaesten = [BK];
  d.team = { adresse: "x", ausweis_pem: "A", plan_id: "plan-1", geteilt_am: "2027-01-01", plan_urheber: true };
  return d;
}

/** Wie das Handy: Formular prüfen, Inhalt bauen, verschließen. */
async function vomHandy(felder, { termin = "vor1", fassung = 1, eingegangen = "2027-01-20 21:40:00", fp = FP, person = "lea", link = "wl-1", inhaltTermin = termin, oeffentlich = OEFFENTLICH } = {}) {
  const { wert } = L.berichtPruefen({ ...L.berichtLeer({ von: "19:30", bis: "22:00" }), ...felder });
  const v = await B.verschliessen(oeffentlich, L.berichtInhalt(inhaltTermin, wert, "2027-01-20T21:39:00.000Z"), B.bindungText(termin, fp));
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

/** Der Plan wurde gerade erfolgreich gesendet: Der jetzige Stand liegt beim Team. */
const gesendet = (d) => nachSenden(d, JSON.parse(JSON.stringify(sendeStand(d))), (teamstandVon(d).version ?? 0) + 1);

await test("Bindung in Dispo genau wie auf dem Handy; base64url hin und zurück", () => {
  assert.equal(E.bindung("vor1", FP), B.bindungText("vor1", FP));
  assert.deepEqual(Array.from(vonB64u(zuB64u([0, 255, 62, 63, 1]))), [0, 255, 62, 63, 1]);
  assert.throws(() => vonB64u("a+b"));
});

await test("Abholen: öffnen, sicher ablegen, ans Team senden, DANN nur Kennungen als „abgeholt“ melden", async () => {
  const server = { berichte: [await vomHandy({ einlass: "19:00", zuschauer: "98", rollstuhl: "3", vorkommnisse: "Licht fiel aus – „Ä“ 🎭" })] };
  const box = ablage(grund());
  const { aufruf, gemeldet } = aufrufVon(server);
  const r = await E.abholen(box.daten, aufruf, box.speichern, JETZT);
  assert.equal(r.neu, 1);
  assert.equal(box.gespeichert, 1);
  const [e] = E.offene(box.daten);
  assert.deepEqual(e.inhalt, { einlass: "19:00", beginn: "19:30", pause_von: "", pause_bis: "", ende: "22:00", zuschauer: 98, rollstuhl: 3, keine_vorkommnisse: false, vorkommnisse: "Licht fiel aus – „Ä“ 🎭", geschrieben_am: "2027-01-20T21:39:00.000Z" });
  // Der Bericht liegt erst hier, noch nicht beim Team: Der Server behält seine Kopie.
  assert.deepEqual(gemeldet, []);
  assert.equal(e.beim_server, true);
  assert.equal(E.abgeholtNoetig(box.daten), false, "noch nicht gesendet");
  assert.equal(await E.abgeholtNachmelden(box.daten, () => { throw new Error("darf nicht"); }, box.speichern), box.daten);
  // Gesendet: jetzt melden – und danach ist Ruhe.
  box.daten = gesendet(box.daten);
  assert.ok(E.abgeholtNoetig(box.daten));
  await E.abgeholtNachmelden(box.daten, aufruf, box.speichern);
  assert.deepEqual(gemeldet, [{ termin_id: "vor1", person_id: "lea", fassung: 1 }]);
  assert.ok(!E.abgeholtNoetig(box.daten) && !("beim_server" in E.offene(box.daten)[0]));
  assert.ok(!JSON.stringify(stufe2Paket({ ...box.daten, berichte_eingang: [e] })).includes("beim_server"), "der Merker bleibt hier");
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
  await E.abholen(box.daten, aufrufVon(server).aufruf, box.speichern, JETZT);
  box.daten = gesendet(box.daten);
  const r1 = await E.abholen(box.daten, aufrufVon(server, { abgeholtKlappt: false }).aufruf, box.speichern, JETZT);
  assert.match(r1.meldeFehler, /nicht erreichbar/);
  await assert.rejects(E.abgeholtNachmelden(box.daten, aufrufVon(server, { abgeholtKlappt: false }).aufruf, box.speichern), /nicht erreichbar/);
  assert.ok(E.abgeholtNoetig(box.daten), "bleibt offen");
  const zweit = aufrufVon(server);
  const r2 = await E.abholen(box.daten, zweit.aufruf, box.speichern, JETZT);
  assert.equal(r2.neu, 0);
  assert.equal(E.offene(box.daten).length, 1);
  assert.deepEqual(zweit.gemeldet, [{ termin_id: "vor1", person_id: "lea", fassung: 1 }]);
});

await test("Ein anderer Rechner hat den Bericht geholt, kam aber nicht mehr zum Melden: Dieser hier meldet ihn", async () => {
  const server = { berichte: [await vomHandy({ zuschauer: "5" })] };
  const b = ablage(grund());
  await E.abholen(b.daten, aufrufVon(server).aufruf, b.speichern, JETZT);
  const [e] = E.offene(b.daten);
  const { geholt_am: _g, beim_server: _b, ...geteilt } = e;
  const a = ablage(gesendet({ ...grund(), berichte_eingang: [{ ...geteilt, geholt_am: "" }] })); // kam vom Team
  assert.equal(E.abgeholtNoetig(a.daten), false, "kein Anlass, ohne nachzusehen");
  const { aufruf, gemeldet } = aufrufVon(server);
  assert.equal((await E.abholen(a.daten, aufruf, a.speichern, JETZT)).neu, 0);
  assert.equal(gemeldet.length, 1);
});

await test("Plan zurückgezogen und neu geteilt: Die alte Fassung 1 löscht nie die neue Fassung 1", async () => {
  const box = ablage(grund());
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ zuschauer: "5" })] }).aufruf, box.speichern, JETZT);
  box.daten = gesendet(box.daten); // gesendet, aber noch nicht gemeldet; jetzt liegt dort ein neuer Bericht
  const { aufruf, gemeldet } = aufrufVon({ berichte: [await vomHandy({ zuschauer: "99" }, { fassung: 1, eingegangen: "2027-01-21 08:00:00" })] });
  await E.abgeholtNachmelden(box.daten, aufruf, box.speichern);
  assert.deepEqual(gemeldet, []);
  assert.equal(E.abgeholtNoetig(box.daten), false, "der alte liegt dort nicht mehr – nichts mehr zu melden");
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
  assert.deepEqual(zweit.gemeldet, []);
  box.daten = gesendet(box.daten);
  await E.abgeholtNachmelden(box.daten, zweit.aufruf, box.speichern);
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
  const ohne = { ...d, briefkaesten: [] };
  assert.equal((await E.oeffnenAlle(ohne, { berichte: [await vomHandy({})] }, aufruf)).nichtZuOeffnen, 1);
});

await test("Mehrere Schlüssel: der gemerkte zuerst; ohne (oder mit falscher) Kennung alle der Reihe nach", async () => {
  const d = dazulegen(grund(), PAAR_2);
  const id2 = d.briefkaesten[1].id;
  const mitKennung = (bkId) => ({ ...d, weblinks: [bkId ? { ...d.weblinks[0], briefkasten_id: bkId } : d.weblinks[0]] });
  const zaehlen = async (daten, oeffentlich) => {
    const { aufruf } = aufrufVon({ berichte: [] });
    let versuche = 0;
    const r = await E.oeffnenAlle(daten, { berichte: [await vomHandy({ zuschauer: "5" }, { oeffentlich })] }, (b, a) => (versuche++, aufruf(b, a)));
    return [r.neu.length, r.nichtZuOeffnen, versuche];
  };
  assert.deepEqual(await zaehlen(mitKennung("bk-1"), OEFFENTLICH), [1, 0, 1]);
  assert.deepEqual(await zaehlen(mitKennung(id2), PAAR_2.oeffentlich), [1, 0, 1]);
  // Alter Link ohne Kennung: beide Schlüssel gehen.
  assert.equal((await zaehlen(mitKennung(null), OEFFENTLICH))[0], 1);
  assert.equal((await zaehlen(mitKennung(null), PAAR_2.oeffentlich))[0], 1);
  // Kennung passt nicht zum Schlüssel: lieber trotzdem öffnen als den Bericht verlieren.
  assert.deepEqual(await zaehlen(mitKennung("bk-1"), PAAR_2.oeffentlich), [1, 0, 2]);
  // Kein Schlüssel passt: nicht zu öffnen.
  assert.deepEqual(await zaehlen(grund(), PAAR_2.oeffentlich), [0, 1, 1]);
});

await test("Kennung aus Abend, Person, Eingang und Fassung: zwei Rechner, derselbe Eintrag", async () => {
  const bericht = await vomHandy({ zuschauer: "5" });
  const [a, b] = [ablage(grund()), ablage(grund())];
  await E.abholen(a.daten, aufrufVon({ berichte: [bericht] }).aufruf, a.speichern, JETZT);
  await E.abholen(b.daten, aufrufVon({ berichte: [bericht] }).aufruf, b.speichern, "2027-01-21T11:00:00.000Z");
  const [ea, eb] = [E.offene(a.daten)[0], E.offene(b.daten)[0]];
  assert.match(ea.id, /^be-[0-9a-f]{32}$/);
  assert.deepEqual({ ...ea, geholt_am: "" }, { ...eb, geholt_am: "" }, "nur der Zeitpunkt des Abholens ist je Rechner verschieden");
  // Jede der vier Angaben zählt – auch, wenn Zeichen nur die Seite wechseln.
  const z = { termin_id: "a", person_id: "b", eingegangen_am: "2027-01-20 21:40:00", fassung: 1 };
  const kennungen = await Promise.all([z, { ...z, termin_id: "x" }, { ...z, person_id: "x" }, { ...z, eingegangen_am: "2027-01-20 21:40:01" }, { ...z, fassung: 2 }, { ...z, termin_id: "ab", person_id: "" }].map(E.kennungVon));
  assert.equal(new Set(kennungen).size, 6);
  // Ein Eintrag von früher (zufällige Kennung) bleibt und wird nicht doppelt geholt.
  const frueher = ablage({ ...a.daten, berichte_eingang: [{ ...ea, id: "zufall-1" }] });
  assert.equal((await E.abholen(frueher.daten, aufrufVon({ berichte: [bericht] }).aufruf, frueher.speichern, JETZT)).neu, 0);
  assert.deepEqual(E.offene(frueher.daten).map((e) => e.id), ["zufall-1"]);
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

await test("Schon ein Bericht da: Feld für Feld – gleich, ergänzt, bleibt, wählen (nie still vorgewählt)", async () => {
  const d = grund();
  d.berichte = [{ id: "b0", termin_id: "vor1", art: "abend", geaendert_am: "", einlass: "", beginn: "19:30", pause_von: "20:30", pause_bis: "20:45", ende: "22:00", zuschauer: 50, rollstuhl: 2, quelle: "pretix", keine_vorkommnisse: false, vorkommnisse: "Licht" }];
  const box = ablage(d);
  await E.abholen(box.daten, aufrufVon({ berichte: [await vomHandy({ einlass: "19:00", ende: "21:55", zuschauer: "61", vorkommnisse: "Ton fiel aus" })] }).aufruf, box.speichern, JETZT);
  const [e] = E.offene(box.daten);
  assert.equal(E.moeglich(box.daten, e), "vorhanden");
  const v = Object.fromEntries(E.vergleich(box.daten, e).map((z) => [z.feld, [z.art, z.alt, z.neu]]));
  assert.deepEqual(v, {
    einlass: ["ergaenzt", "", "19:00"],
    beginn: ["gleich", "19:30", "19:30"],
    pause: ["bleibt", "20:30–20:45", ""],
    ende: ["waehlen", "22:00", "21:55"],
    zuschauer: ["waehlen", "50", "61"],
    rollstuhl: ["bleibt", "2", ""],
    vorkommnisse: ["waehlen", "Licht", "Ton fiel aus"],
  });
  // Ohne Wahl: kein stilles Vorwählen.
  assert.throws(() => E.zusammenfuehren(box.daten, e.id, { ende: "neu" }, JETZT), /Bitte wählen: Zuschauer:innen, Vorkommnisse/);
  const nachher = E.zusammenfuehren(box.daten, e.id, { ende: "neu", zuschauer: "alt", vorkommnisse: "neu" }, JETZT);
  const b = berichtFinden(nachher, "vor1");
  assert.equal(b.id, "b0", "derselbe Bericht, nur geändert");
  assert.deepEqual([b.einlass, b.beginn, b.pause_von, b.pause_bis, b.ende, b.zuschauer, b.rollstuhl, b.vorkommnisse, b.quelle], ["19:00", "19:30", "20:30", "20:45", "21:55", 50, 2, "Ton fiel aus", "pretix"]);
  assert.equal(E.erledigte(nachher)[0].erledigt, "uebernommen");
  // Zuschauer vom Handy: Quelle wird „von Hand“; passt Rollstuhl nicht mehr dazu, sagt Dispo es.
  const zahl = E.zusammenfuehren(box.daten, e.id, { ende: "alt", zuschauer: "neu", vorkommnisse: "alt" }, JETZT);
  assert.deepEqual([berichtFinden(zahl, "vor1").zuschauer, berichtFinden(zahl, "vor1").quelle], [61, "hand"]);
  const eng = { ...box.daten, berichte: [{ ...d.berichte[0], rollstuhl: 70, zuschauer: 80 }] };
  assert.throws(() => E.zusammenfuehren(eng, e.id, { ende: "alt", zuschauer: "neu", vorkommnisse: "alt" }, JETZT), /So passt es nicht zusammen: Es können nicht mehr Rollstuhl/);
  // „keine Vorkommnisse“ gegen Text: ein Feld, nichts Halbes.
  const keine = { ...box.daten, berichte: [{ ...d.berichte[0], keine_vorkommnisse: true, vorkommnisse: "" }] };
  const z = E.vergleich(keine, e).find((x) => x.feld === "vorkommnisse");
  assert.deepEqual([z.art, z.alt], ["waehlen", "keine"]);
  const k = berichtFinden(E.zusammenfuehren(keine, e.id, { ende: "alt", zuschauer: "alt", vorkommnisse: "neu" }, JETZT), "vor1");
  assert.deepEqual([k.keine_vorkommnisse, k.vorkommnisse], [false, "Ton fiel aus"]);
  // Pause vom Handy: Anfang und Ende kommen zusammen (nie halb).
  const ohnePause = { ...box.daten, berichte: [{ ...d.berichte[0], pause_von: "", pause_bis: "" }] };
  const mitPause = { ...e, inhalt: { ...e.inhalt, pause_von: "20:40", pause_bis: "20:55" } };
  const pz = { ...ohnePause, berichte_eingang: [mitPause] };
  assert.equal(E.vergleich(pz, mitPause).find((x) => x.feld === "pause").art, "ergaenzt");
  const pb = berichtFinden(E.zusammenfuehren(pz, e.id, { ende: "alt", zuschauer: "alt", vorkommnisse: "alt" }, JETZT), "vor1");
  assert.deepEqual([pb.pause_von, pb.pause_bis], ["20:40", "20:55"]);
  const pw = { ...box.daten, berichte_eingang: [mitPause] };
  const pwb = berichtFinden(E.zusammenfuehren(pw, e.id, { pause: "neu", ende: "alt", zuschauer: "alt", vorkommnisse: "alt" }, JETZT), "vor1");
  assert.deepEqual([pwb.pause_von, pwb.pause_bis], ["20:40", "20:55"]);
  // Probenbericht am Termin: nicht mischen.
  const probe = { ...box.daten, berichte: [{ id: "p", termin_id: "vor1", art: "probe", geaendert_am: "", von: "", bis: "", geprobt: "", abwesend: [], punkte: [] }] };
  assert.equal(E.moeglich(probe, e), "probenbericht");
  assert.equal(E.vergleich(probe, e), null);
  assert.throws(() => E.uebernehmen(probe, e.id, JETZT), /schon einen Bericht/);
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
