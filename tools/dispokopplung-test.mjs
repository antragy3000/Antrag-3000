// ============================================================
// Test der Kopplung mit Dispo 3000 (src/lib/dispoKopplung.js), ohne die
// App zu starten: Rust wird durch eine Attrappe ersetzt, die nur
// mitschreibt, was gefragt wurde.
//
// Ausfuehren:  npm run dispokopplung   (oder: node tools/dispokopplung-test.mjs)
// Alle Daten hier sind erfunden.
// ============================================================

import { kopplungPruefen, kopplungAusAngebot, abdruck, abgleichen, statusText } from "../src/lib/dispoKopplung.js";
import { projekteManifest, projekteStand } from "../src/lib/dispoBruecke.js";

let fehler = 0;
function pruefe(bedingung, beschreibung) {
  if (bedingung) console.log(`  ok   ${beschreibung}`);
  else {
    console.error(`  FEHL ${beschreibung}`);
    fehler++;
  }
}
async function wirft(fn, muster) {
  try {
    await fn();
    return false;
  } catch (e) {
    return muster.test(String(e?.message ?? e));
  }
}

const ID = "ab".repeat(16);
const SCHLUESSEL = "cd".repeat(32);
const JETZT = "2026-12-05T10:00:00.000Z";

console.log("Gespeicherte Kopplung prüfen");
{
  const k = kopplungPruefen({ kopplung_id: ID, schluessel: SCHLUESSEL, organisation: "Freie Bühne", gekoppelt_am: JETZT, fremd: "x" });
  pruefe(k?.kopplung_id === ID && k.schluessel === SCHLUESSEL && k.organisation === "Freie Bühne", "gültige Kopplung bleibt");
  pruefe(k && !("fremd" in k) && k.gesendet === "", "unbekannte Felder fallen weg, noch nichts gesendet");
  pruefe(kopplungPruefen(null) === null && kopplungPruefen(undefined) === null, "fehlt: nicht gekoppelt (alte Tresore)");
  pruefe(kopplungPruefen({ kopplung_id: "zz", schluessel: SCHLUESSEL }) === null, "kaputte Kennung: nicht gekoppelt");
  pruefe(kopplungPruefen({ kopplung_id: ID, schluessel: "kurz" }) === null, "kaputter Schlüssel: nicht gekoppelt");
  pruefe(kopplungPruefen({ kopplung_id: ID.toUpperCase(), schluessel: SCHLUESSEL }) === null, "nur Kleinbuchstaben (wie Rust sie schreibt)");
  pruefe(kopplungPruefen({ kopplung_id: ID, schluessel: SCHLUESSEL, gesendet: "nicht-hex" }).gesendet === "", "kaputte Prüfsumme -> neu senden");
}

console.log("Antwort von Rust übernehmen");
{
  const k = kopplungAusAngebot({ kopplung_id: ID, schluessel: SCHLUESSEL, organisation: "🎭".repeat(300) }, JETZT);
  pruefe([...k.organisation].length === 200 && k.organisation === "🎭".repeat(200), "Name aus Dispo auf 200 Zeichen gekürzt (Emoji heil)");
  pruefe(k.gekoppelt_am === JETZT && k.gesendet === "", "Zeitpunkt gemerkt, noch nichts gesendet");
  pruefe(await wirft(() => kopplungAusAngebot({ kopplung_id: ID }, JETZT), /fehlerhaft/), "unvollständige Antwort -> klare Meldung");
  pruefe(await wirft(() => kopplungAusAngebot(null, JETZT), /fehlerhaft/), "leere Antwort -> klare Meldung");
}

console.log("Statuszeile");
pruefe(statusText(null) === "Nicht gekoppelt.", "nicht gekoppelt");
pruefe(
  statusText({ kopplung_id: ID, schluessel: SCHLUESSEL, organisation: "Freie Bühne", gekoppelt_am: JETZT }) ===
    "Gekoppelt mit Dispo 3000 („Freie Bühne“) seit 05.12.2026.",
  "gekoppelt mit Name und Datum"
);
pruefe(statusText({ kopplung_id: ID, schluessel: SCHLUESSEL }) === "Gekoppelt mit Dispo 3000.", "ohne Name und Datum");

console.log("Abgleichen (mit Attrappe statt Rust)");
{
  const manifest = projekteManifest({
    organisation: { id: "org-1", name: "Freie Bühne Nord" },
    projekte: [{ id: "p1", name: "Hafenklang", formular: { projekttitel: "Hafenklang", zeitraum: "01.03.2027 – 30.06.2027" } }],
    foerderungen: [],
    app: { name: "Antrag 3000", version: "0.8.0" },
    jetzt: JETZT,
    uebergabeId: "uuid-1",
  });
  const k = kopplungPruefen({ kopplung_id: ID, schluessel: SCHLUESSEL, organisation: "Freie Bühne" });
  const attrappe = (da = true) => {
    const aufrufe = [];
    const aufruf = async (befehl, args) => {
      aufrufe.push([befehl, args]);
      if (befehl === "dispo_da") return da;
      if (befehl === "dispo_projekte_senden") return `${ID}-projekte.a3kpost`;
      throw new Error("unbekannter Befehl " + befehl);
    };
    return { aufrufe, aufruf };
  };

  const a = attrappe();
  const r = await abgleichen({ kopplung: k, manifest, aufruf: a.aufruf });
  pruefe(r.neu && r.da && r.gesendet, "neuer Stand -> gesendet");
  pruefe(r.stand === (await abdruck(projekteStand(manifest))) && /^[0-9a-f]{64}$/.test(r.stand), "Prüfsumme des Stands zurück");
  const senden = a.aufrufe.find((x) => x[0] === "dispo_projekte_senden");
  pruefe(
    senden && senden[1].kopplungId === ID && senden[1].schluessel === SCHLUESSEL && JSON.parse(senden[1].manifest).projekte[0].id === "p1",
    "Rust bekommt Kennung, Schlüssel und das Manifest als Text"
  );
  pruefe(Object.keys(senden[1]).sort().join(",") === "kopplungId,manifest,schluessel", "genau die Namen, die dispo.rs erwartet");

  const b = attrappe();
  const r2 = await abgleichen({ kopplung: { ...k, gesendet: r.stand }, manifest: { ...manifest, uebergabe_id: "uuid-2", erstellt_am: "später" }, aufruf: b.aufruf });
  pruefe(!r2.neu && !r2.gesendet && b.aufrufe.length === 0, "gleicher Stand -> nichts gesendet, Rust gar nicht gefragt");

  const c = attrappe(false);
  const r3 = await abgleichen({ kopplung: k, manifest, aufruf: c.aufruf });
  pruefe(r3.neu && r3.da === false && !r3.gesendet, "Dispo nicht auf diesem Computer -> nichts gesendet");
  pruefe(!c.aufrufe.some((x) => x[0] === "dispo_projekte_senden"), "… und kein Senden versucht");

  const kaputtDa = async (befehl) => {
    if (befehl === "dispo_da") throw new Error("weg");
    throw new Error("darf nicht senden");
  };
  const r4 = await abgleichen({ kopplung: k, manifest, aufruf: kaputtDa });
  pruefe(r4.da === false && !r4.gesendet, "Fehler bei der Suche nach Dispo -> wie „nicht da“");

  const sendFehler = async (befehl) => {
    if (befehl === "dispo_da") return true;
    throw new Error("Platte voll");
  };
  pruefe(await wirft(() => abgleichen({ kopplung: k, manifest, aufruf: sendFehler }), /Platte voll/), "Fehler beim Senden kommt beim Aufrufer an");
  pruefe(await wirft(() => abgleichen({ kopplung: null, manifest, aufruf: a.aufruf }), /Nicht mit Dispo/), "ohne Kopplung -> klare Meldung");
}

if (fehler) {
  console.error(`\n${fehler} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log("\nAlles grün.");
