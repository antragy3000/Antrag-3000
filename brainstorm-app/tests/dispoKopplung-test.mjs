// Prüft die Kopplung mit Dispo 3000 (src/lib/dispoKopplung.js). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as dk from "../src/lib/dispoKopplung.js";
import * as bs from "../src/lib/brainstorm.js";
import { TEILEN_FREIGESCHALTET } from "../src/lib/geteilt.js";
import { standPaket } from "../src/lib/teilen.js";
import { ProjektAngaben } from "../src/lib/abgleich.js";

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
      assert.deepEqual(Object.keys(args).sort(), ["appVersion", "jetzt", "kopplungId", "organisation", "schluessel", "team"]);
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
  const ruf = async (c, a) => (reihenfolge.push(c), aufruf(c, a));
  const name = await dk.koppeln({
    angebot: await dk.angebotOeffnen({ code: "ABCD-EFGH-JKMN", aufruf: ruf }),
    mitTeam: true, // dieses Angebot nennt kein Team, also wird auch nichts zugesagt
    org: { id: "org1", name: daten.name },
    aufruf: ruf,
    speichern: async (fn) => ((daten = fn(daten)), reihenfolge.push("gespeichert")),
    appVersion: "0.1.0",
    jetzt: T,
  });
  assert.equal(name, "Freie Bühne");
  assert.deepEqual(reihenfolge, ["dispo_kopplung_annehmen", "gespeichert", "dispo_kopplung_bestaetigen"]);
  assert.deepEqual(aufrufe[1][1].organisation, { id: "org1", name: "Kollektiv" });
  assert.equal(aufrufe[1][1].team, false);
  assert.equal("team_zusage" in daten, false);
  assert.deepEqual(dk.kopplungVon(daten), { ...K, gekoppelt_am: T });
  assert.equal(dk.statusText(daten), "Gekoppelt mit Dispo 3000 (Planung „Freie Bühne“) seit 21.12.2026.");
});

test("falscher Code: nichts wird gespeichert", async () => {
  const daten = org();
  const { aufruf } = attrappe({ fehler: "Der Code passt nicht." });
  await assert.rejects(dk.angebotOeffnen({ code: "x", aufruf }), /passt nicht/);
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
  const angaben = new ProjektAngaben();
  angaben.ausProjekt({ ...p, dispo: d.dispo });
  const { kopf, teile } = standPaket({ ...p, dispo: d.dispo }, angaben.inhalt());
  const alles = JSON.stringify(kopf) + teile.map((t) => Buffer.from(t).toString("latin1")).join("");
  assert.ok(!alles.includes(K.schluessel));
  assert.ok(!alles.includes(K.kopplung_id));
});

// Der Schalter DISPO_FREIGESCHALTET (26.12.2026): Beide Stellungen sind
// durchgeklickt. Hier wird festgehalten, dass NICHTS an ihm vorbeiführt.
test("Schalter: Dispo an, und nichts führt an ihm vorbei", () => {
  // Aus git ausgepackt (so baut das Veröffentlichungs-Skript) haben die Dateien Windows-Zeilenenden.
  const lies = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.equal(dk.DISPO_FREIGESCHALTET, true, "seit Brainstorm 0.2.0, zusammen mit Dispo 0.5.0");
  assert.equal(TEILEN_FREIGESCHALTET, true, "Teilen seit 0.3.0");
  const app = lies("App.svelte");
  // Nachsehen läuft nur im Takt-Effekt, und der hört beim Schalter sofort auf.
  assert.match(app, /\$effect\(\(\) => \{\s*if \(!dk\.DISPO_FREIGESCHALTET \|\| phase !== "offen"\) return;\s*const alle = [^\n]*dispoNachsehen\(o\.id\), teamNachsehen\(o\.id\)/);
  assert.equal(app.match(/dispoNachsehen\(/g).length, 2, "Definition und Takt");
  assert.equal(app.match(/teamNachsehen\(/g).length, 3, "Definition, Takt und die Seite Verbindungen");
  assert.match(app, /const v = dk\.DISPO_FREIGESCHALTET && aktiv && teamEingang/);
  // Auf der Seite stehen beide Abschnitte im eingeschalteten Zweig, sonst nur der Hinweis.
  const seite = lies("lib/SeiteVerbindungen.svelte").split("</script>")[1];
  const [, an, aus] = seite.match(/\{#if dk\.DISPO_FREIGESCHALTET\}([\s\S]*?)\n  \{:else\}\n  <p>([\s\S]*?)\n  \{\/if\}/);
  assert.ok(an.includes('id="vb-dispo"') && an.includes("<TeamAbschnitt"));
  assert.match(an, /Dispo 3000 ab Version 0\.5\.0/);
  assert.match(aus, /^Die Verbindung mit Dispo 3000 kommt mit einem späteren Update\.<\/p>$/);
});
