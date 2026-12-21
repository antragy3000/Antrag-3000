// Prüft die Kopplung mit Dispo 3000 (src/lib/dispoKopplung.js). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as dk from "../src/lib/dispoKopplung.js";
import * as bs from "../src/lib/brainstorm.js";
import { standPaket } from "../src/lib/teilen.js";

const T = "2026-12-21T10:00:00.000Z";
const K = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32), organisation: "Freie Bühne" };
const org = () => bs.projektAnlegen(bs.neueOrganisation("Kollektiv", T, "0.1.0"), "Sturm", "buehne", T).daten;

/** Attrappe für invoke: merkt sich die Aufrufe, prüft die Argument-Namen. */
function attrappe(antworten = {}) {
  const aufrufe = [];
  const aufruf = async (cmd, args) => {
    aufrufe.push([cmd, args]);
    if (cmd === "dispo_kopplung_annehmen") {
      assert.deepEqual(Object.keys(args), ["code"]);
      if (antworten.fehler) throw new Error(antworten.fehler);
      return K;
    }
    if (cmd === "dispo_kopplung_bestaetigen") {
      assert.deepEqual(Object.keys(args).sort(), ["appVersion", "jetzt", "kopplungId", "organisation", "schluessel"]);
      return null;
    }
    throw new Error(`unbekannter Befehl ${cmd}`);
  };
  return { aufruf, aufrufe };
}

test("koppeln: erst im Tresor speichern, dann bestätigen", async () => {
  let daten = org();
  const reihenfolge = [];
  const { aufruf, aufrufe } = attrappe();
  const name = await dk.koppeln({
    code: "ABCD-EFGH-JKMN",
    org: { id: "org1", name: daten.name },
    aufruf: async (c, a) => (reihenfolge.push(c), aufruf(c, a)),
    speichern: async (fn) => ((daten = fn(daten)), reihenfolge.push("gespeichert")),
    appVersion: "0.1.0",
    jetzt: T,
  });
  assert.equal(name, "Freie Bühne");
  assert.deepEqual(reihenfolge, ["dispo_kopplung_annehmen", "gespeichert", "dispo_kopplung_bestaetigen"]);
  assert.deepEqual(aufrufe[1][1].organisation, { id: "org1", name: "Kollektiv" });
  assert.deepEqual(dk.kopplungVon(daten), { ...K, gekoppelt_am: T });
  assert.equal(dk.statusText(daten), "Gekoppelt mit Dispo 3000 (Planung „Freie Bühne“) seit 21.12.2026.");
});

test("falscher Code: nichts wird gespeichert", async () => {
  let daten = org();
  const { aufruf } = attrappe({ fehler: "Der Code passt nicht." });
  await assert.rejects(
    dk.koppeln({ code: "x", org: { id: "o", name: "n" }, aufruf, speichern: async (fn) => (daten = fn(daten)), appVersion: "1", jetzt: T }),
    /passt nicht/,
  );
  assert.equal(dk.kopplungVon(daten), null);
  assert.equal(dk.statusText(daten), "Nicht gekoppelt.");
});

test("eine zweite, andere Kopplung braucht erst Lösen; dieselbe noch einmal geht", () => {
  const d = dk.kopplungSetzen(org(), K, T);
  assert.throws(() => dk.kopplungSetzen(d, { ...K, kopplung_id: "ef".repeat(16) }, T), /schon mit Dispo/);
  assert.ok(dk.kopplungSetzen(d, K, T));
  assert.throws(() => dk.kopplungSetzen(org(), { ...K, schluessel: "kaputt" }, T), /fehlerhaft/);
  const geloest = dk.ohneKopplung(d);
  assert.equal("dispo" in geloest, false);
  assert.equal(dk.kopplungVon(geloest), null);
});

test("Wächter: der Kopplungs-Schlüssel steht in keinem geteilten Projekt", () => {
  const d = dk.kopplungSetzen(org(), K, T);
  const p = d.projekte[0];
  const { kopf, teile } = standPaket({ ...p, dispo: d.dispo });
  const alles = JSON.stringify(kopf) + teile.map((t) => Buffer.from(t).toString("latin1")).join("");
  assert.ok(!alles.includes(K.schluessel));
  assert.ok(!alles.includes(K.kopplung_id));
});
