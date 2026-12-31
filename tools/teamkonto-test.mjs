// ============================================================
// Test „Antrag 3000 im selben Team wie Dispo“ (src/lib/teamKonto.js), ohne die
// App zu starten: Rust, Server und Tresor sind Attrappen.
//
// Ausfuehren:  npm run teamkonto   (oder: node tools/teamkonto-test.mjs)
// Alle Daten hier sind erfunden.
// ============================================================

import * as tk from "../src/lib/teamKonto.js";
import { readFileSync } from "node:fs";

// Ausschnitt von frischerTresor() (tresorFormat.js lädt Vite-Module und läuft
// darum nicht direkt in Node; siehe organisationen-test.mjs).
const frischerTresor = () => ({ modus: "einzel", sync: null, teamKonto: null });

let fehler = 0;
function pruefe(bedingung, beschreibung) {
  if (bedingung) console.log(`  ok   ${beschreibung}`);
  else {
    console.error(`  FEHL ${beschreibung}`);
    fehler++;
  }
}
async function fang(fn) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e;
  }
}

const JETZT = "2026-12-26T12:00:00.000Z";
const v = { team_name: "Freie Bühne", konto_kennung: "K1", computer: "Laptop Büro", server: "https://sync.example", ablauf: "2026-12-27 12:00:00", erstellt_am: "2026-12-26T11:00:00Z" };
const kopplung = { kopplung_id: "ab".repeat(16), schluessel: "cd".repeat(32) };
const INFO = { adresse: "team.example:8443", geraet_name: "Laptop Büro", ausweis_pem: "KEY1\nBEGIN CERTIFICATE eins", ca_pem: "CA" };

/** Eine Welt aus Tresor, Rust und Server. `platte` = was wirklich gespeichert ist. */
function welt(daten = {}) {
  const w = {
    daten: { ...frischerTresor(), ...structuredClone(daten) },
    platte: null,
    offen: true,
    speicherFehler: 0, // so viele Speichervorgänge scheitern
    ablauf: [],
    netzAntwort: async (/** @type {string} */ cmd, /** @type {any} */ args) => (cmd === "team_beitreten" ? INFO : args),
  };
  w.speichern = tk.sicherSpeichern(async (fn) => {
    if (!w.offen) return false;
    fn(w.daten);
    if (w.speicherFehler-- > 0) throw new Error("Platte voll");
    w.platte = structuredClone(w.daten);
    w.ablauf.push(w.daten.sync ? "ausweis gespeichert" : "gespeichert");
    return true;
  });
  w.aufruf = async (cmd) => {
    w.ablauf.push(cmd);
    if (cmd === "team_schluessel_neu") return `SCHLUESSEL-${w.ablauf.length}`;
  };
  w.netz = async (cmd, args) => {
    w.ablauf.push(cmd);
    w.letzte = args;
    return w.netzAntwort(cmd, args);
  };
  w.verbinden = (jetzt = JETZT) => tk.verbinden({ vorschlag: v, kopplung, daten: w.daten, aufruf: w.aufruf, netz: w.netz, speichern: w.speichern, jetzt });
  return w;
}
const absagen = (grund) => async () => {
  throw Object.assign(new Error("x"), { grund });
};

console.log("Verbinden");
{
  const w = welt();
  pruefe(tk.vorschlagStand(w.daten, null) === null && tk.vorschlagStand(w.daten, v, new Date(JETZT)) === "offen", "kein Vorschlag / offener Vorschlag");
  await w.verbinden();
  pruefe(w.ablauf.join(" > ") === "team_schluessel_neu > gespeichert > team_beitreten > ausweis gespeichert > team_vorschlag_entfernen", "Reihenfolge: Schlüssel speichern, einlösen, Ausweis speichern, erst dann den Vorschlag löschen");
  pruefe(w.letzte.schluesselPem === "SCHLUESSEL-1" && w.letzte.enrollUrl === v.server && w.letzte.kontoKennung === "K1", "gesendet wird mit dem gespeicherten Schlüssel, an den gezeigten Server");
  const s = w.platte.sync;
  pruefe(s.ausweisPem === INFO.ausweis_pem && s.caPem === "CA" && s.adresse === INFO.adresse && s.geraetName === "Laptop Büro", "Zugang wie bisher aufgebaut");
  pruefe(s.kontoKennung === "K1" && s.teamName === "Freie Bühne" && s.ausweisErneuertAm === JETZT, "Konto gemerkt, Uhr fürs Erneuern läuft");
  pruefe(w.platte.modus === "team" && w.platte.teamKonto === null, "Betriebsart „Team“, nichts Angefangenes übrig");
  pruefe(tk.vorschlagStand(w.daten, v) === "erledigt", "derselbe Vorschlag gilt als erledigt, auch wenn das Löschen nicht klappte");
  pruefe(tk.vorschlagStand(w.daten, { ...v, erstellt_am: "später" }, new Date(JETZT)) === "verbunden", "neuer Vorschlag bei bestehender Verbindung: nur Hinweis");
}

console.log("Eingelöst, aber nicht gespeichert");
{
  const w = welt();
  w.netzAntwort = async () => {
    throw new Error("WLAN weg");
  };
  pruefe((await fang(() => w.verbinden()))?.message === "WLAN weg", "Antwort verloren: Fehler");
  const schluessel = w.platte.teamKonto.anmeldung.schluessel_pem;
  pruefe(!!schluessel && !w.ablauf.includes("team_vorschlag_entfernen"), "Schlüssel liegt im Tresor, der Vorschlag bleibt");
  // App neu gestartet, Vorschlag inzwischen abgelaufen: Es geht trotzdem weiter.
  const w2 = welt(w.platte);
  pruefe(tk.vorschlagStand(w2.daten, v, new Date("2026-12-30T00:00:00Z")) === "unterbrochen", "nach Neustart und Ablauf: „unterbrochen“");
  await w2.verbinden("2026-12-30T00:00:00.000Z");
  pruefe(w2.letzte.schluesselPem === schluessel && !w2.ablauf.includes("team_schluessel_neu") && !!w2.platte.sync, "zweiter Versuch mit demselben Schlüssel klappt");

  // Ausweis kam an, ließ sich aber nicht speichern.
  const w3 = welt(w.platte);
  w3.speicherFehler = 1;
  pruefe((await fang(() => w3.verbinden()))?.message === "Platte voll", "Speichern scheitert: Fehler");
  pruefe(w3.daten.sync === null && w3.daten.modus === "einzel" && w3.daten.teamKonto.anmeldung.schluessel_pem === schluessel, "die App tut nicht so, als wäre sie verbunden; der Schlüssel bleibt");
  pruefe(!w3.ablauf.includes("team_vorschlag_entfernen"), "der Vorschlag bleibt liegen");
  await w3.verbinden();
  pruefe(w3.letzte.schluesselPem === schluessel && !!w3.platte.sync, "danach klappt es mit demselben Schlüssel");

  // Schon der Schlüssel ließ sich nicht speichern: nichts senden.
  const w4 = welt();
  w4.speicherFehler = 1;
  await fang(() => w4.verbinden());
  pruefe(!w4.ablauf.includes("team_beitreten") && w4.daten.teamKonto === null, "Schlüssel nicht gespeichert: nichts gesendet, nichts gemerkt");
  // Organisation inzwischen gesperrt.
  const w5 = welt();
  w5.offen = false;
  pruefe(/nicht mehr geöffnet/.test((await fang(() => w5.verbinden()))?.message) && !w5.ablauf.includes("team_beitreten"), "Organisation nicht mehr offen: nichts gesendet");
}

console.log("Absagen");
for (const [grund, muster] of [["abgelaufen", /abgelaufen.*24 Stunden/], ["ungueltig", /gilt nicht mehr/], ["belegt", /schon benutzt/]]) {
  const w = welt();
  w.netzAntwort = absagen(grund);
  const e = await fang(() => w.verbinden());
  pruefe(e?.grund === grund && muster.test(e.message), `${grund}: eigene Meldung`);
  pruefe(w.platte.teamKonto.anmeldung.absage === grund && !JSON.stringify(w.platte).includes("SCHLUESSEL"), `${grund}: gemerkt, der wertlose Schlüssel ist weg`);
  pruefe(tk.vorschlagStand(w.daten, v, new Date(JETZT)) === grund, `${grund}: gilt auch nach einem Neustart`);
  pruefe(tk.vorschlagStand(w.daten, { ...v, erstellt_am: "neu" }, new Date(JETZT)) === "offen", `${grund}: ein neuer Vorschlag ist wieder offen`);
  await tk.ablehnen({ kopplung, daten: w.daten, aufruf: w.aufruf, speichern: w.speichern });
  pruefe(tk.istBelegt(w.daten) === (grund === "belegt"), `${grund}: Weglegen${grund === "belegt" ? " merkt, dass der Server noch einen Eintrag führt" : " räumt auf"}`);
}
{
  const w = welt();
  const e = await fang(() => w.verbinden("2026-12-28T00:00:00.000Z"));
  pruefe(e?.grund === "abgelaufen" && w.ablauf.length === 0, "nach der Uhr hier abgelaufen: gar nicht erst senden");
  pruefe(tk.vorschlagStand(w.daten, { ...v, ablauf: "Unsinn" }) === "abgelaufen", "unlesbare Frist: abgelaufen");
  await tk.ablehnen({ kopplung, daten: w.daten, aufruf: w.aufruf, speichern: w.speichern });
  pruefe(w.ablauf.join() === "team_vorschlag_entfernen", "„Nicht jetzt“: nur weglegen, nichts speichern, nichts senden");
}

console.log("Schon in einem anderen Team");
{
  const alt = { adresse: "x", ausweisPem: "CERTIFICATE alt", caPem: "" };
  const w = welt({ sync: alt, modus: "team" });
  pruefe(tk.vorschlagStand(w.daten, v, new Date(JETZT)) === "verbunden", "nur Hinweis");
  pruefe(/schon mit einem Team/.test((await fang(() => w.verbinden()))?.message) && w.ablauf.length === 0, "Verbinden wird abgelehnt, nichts gesendet");
  // Während des Wartens per Einladung verbunden: nicht überschreiben.
  const w2 = welt();
  w2.netzAntwort = async () => {
    w2.daten.sync = { ...alt };
    return INFO;
  };
  await fang(() => w2.verbinden());
  pruefe(w2.daten.sync.ausweisPem === "CERTIFICATE alt", "inzwischen anders verbunden: der andere Zugang bleibt");

  const konto = (k) => async () => (typeof k === "string" ? k : JSON.stringify({ app: "antrag", programme: ["antrag", "dispo", "fremd"], ...k }));
  w.netzAntwort = konto({ kennung: "K1", name: "Freie Bühne" });
  const gleich = await tk.pruefen({ daten: w.daten, erwartet: "K1", netz: w.netz });
  pruefe(gleich.gleich === true && gleich.text === "Gleiches Konto ✓ Team „Freie Bühne“. Auf diesem Computer verbunden: Antrag 3000, Dispo 3000.", "dasselbe Team: „Gleiches Konto ✓“");
  w.netzAntwort = konto({ kennung: "K2", name: "Anderes" });
  const anders = await tk.pruefen({ daten: w.daten, erwartet: "K1", netz: w.netz });
  pruefe(anders.gleich === false && /anderen Team: „Anderes“.*bleibt alles/.test(anders.text), "anderes Team: Hinweis");
  pruefe((await tk.pruefen({ daten: w.daten, netz: w.netz })).gleich === null, "ohne Vergleich: nur „Verbunden“");
  w.netzAntwort = konto("");
  pruefe((await tk.pruefen({ daten: w.daten, erwartet: "K1", netz: w.netz })).gleich === null, "älterer eigener Server: ehrlich „kennt es noch nicht“");
  w.netzAntwort = konto("{kaputt");
  pruefe(/nicht lesbar/.test((await fang(() => tk.pruefen({ daten: w.daten, netz: w.netz })))?.message), "kaputte Antwort: Fehler");
  w.netzAntwort = konto({ kennung: "K1", app: "dispo" });
  pruefe(/anderen Programms/.test((await fang(() => tk.pruefen({ daten: w.daten, netz: w.netz })))?.message), "Ausweis eines anderen Programms: Fehler");
}

console.log("Trennen, wieder verbinden, löschen");
{
  const verbunden = async () => {
    const w = welt();
    await w.verbinden();
    await w.speichern(tk.trennen);
    w.ablauf.length = 0;
    w.netzAntwort = async (cmd) => (cmd === "konto_lesen" ? JSON.stringify({ kennung: "K1", name: "Freie Bühne", app: "antrag", programme: ["antrag"] }) : "KEY2\nBEGIN CERTIFICATE zwei");
    w.wieder = (jetzt) => tk.wiederVerbinden({ daten: w.daten, netz: w.netz, speichern: w.speichern, publicUrl: "https://ersatz.example", jetzt: new Date(jetzt) });
    return w;
  };
  let w = await verbunden();
  pruefe(w.platte.sync === null && tk.ruhendVon(w.daten)?.ausweisPem === INFO.ausweis_pem, "getrennt: Ausweis ruht, wird nicht benutzt");
  pruefe(tk.rueckwegBis(tk.ruhendVon(w.daten))?.toISOString().slice(0, 10) === "2027-06-23", "Rückweg 179 Tage nach dem letzten Ausweis");
  pruefe(/Gleiches Konto ✓/.test(await w.wieder("2027-01-10")) && w.platte.sync.kontoKennung === "K1" && w.platte.teamKonto === null, "wieder verbunden, sobald der Server zustimmt");
  pruefe(w.ablauf[0] === "konto_lesen", "erst fragen, dann gelten lassen");

  w = await verbunden();
  await w.wieder("2027-04-10");
  pruefe(w.ablauf[0] === "ausweis_grace_erneuern" && w.platte.sync.ausweisPem.includes("zwei"), "abgelaufen: erst einen neuen Ausweis nachholen");
  w = await verbunden();
  pruefe(/zu lange abgelaufen/.test((await fang(() => w.wieder("2027-07-01")))?.message) && w.ablauf.length === 0, "nach 180 Tagen: klare Meldung, nichts gesendet");
  w = await verbunden();
  w.netzAntwort = async () => {
    throw new Error("gesperrt");
  };
  pruefe((await fang(() => w.wieder("2027-01-10")))?.message === "gesperrt" && !!tk.ruhendVon(w.daten), "gesperrt: der Ausweis ruht weiter");
  w = await verbunden();
  w.netzAntwort = async () => JSON.stringify({ kennung: "K9", app: "antrag" });
  pruefe(/anderen Konto/.test((await fang(() => w.wieder("2027-01-10")))?.message) && !!tk.ruhendVon(w.daten), "plötzlich anderes Konto: nicht verbinden");

  // Zugang von früher, ohne Datum: Vielleicht ist er nur abgelaufen.
  w = welt({ sync: { adresse: "x", ausweisPem: "CERTIFICATE alt", caPem: "" } });
  await w.speichern(tk.trennen);
  pruefe(tk.rueckwegBis(tk.ruhendVon(w.daten)) === null, "ohne Datum: keine Frist behaupten");
  let mal = 0;
  w.netzAntwort = async (cmd) => {
    if (cmd !== "konto_lesen") return "CERTIFICATE neu";
    if (mal++ === 0) throw new Error("abgewiesen");
    return JSON.stringify({ kennung: "K5", app: "antrag" });
  };
  await tk.wiederVerbinden({ daten: w.daten, netz: w.netz, speichern: w.speichern, publicUrl: "https://ersatz.example", jetzt: new Date(JETZT) });
  pruefe(w.platte.sync.ausweisPem === "CERTIFICATE neu", "ohne Datum: ein Nachhol-Versuch");

  w = await verbunden();
  await w.speichern(tk.ausweisLoeschen);
  pruefe(tk.istBelegt(w.daten) && !JSON.stringify(w.platte).includes("CERTIFICATE"), "gelöscht nach Verbindung über Dispo: kein Ausweis mehr, Eintrag beim Server gemerkt");
  await w.speichern((d) => tk.zugangSetzen(d, INFO));
  pruefe(!tk.istBelegt(w.daten) && !!w.daten.sync, "neue Einladung hebt das auf");
  w = welt({ sync: { adresse: "x", ausweisPem: "CERTIFICATE alt" } });
  await w.speichern(tk.trennen);
  await w.speichern(tk.ausweisLoeschen);
  pruefe(!tk.istBelegt(w.daten) && w.daten.teamKonto === null, "gelöscht nach Einladung: nichts blockiert");

  // Erneuert, während getrennt wurde: der neue Ausweis geht nicht verloren.
  w = await verbunden();
  tk.ausweisErsetzen(w.daten, INFO.ausweis_pem, "CERTIFICATE neu", JETZT);
  pruefe(tk.ruhendVon(w.daten).ausweisPem === "CERTIFICATE neu", "erneuerter Ausweis landet auch beim ruhenden Zugang");
  tk.ausweisErsetzen(w.daten, "fremd", "CERTIFICATE x", JETZT);
  pruefe(tk.ruhendVon(w.daten).ausweisPem === "CERTIFICATE neu", "ein anderer Ausweis wird nie ersetzt");
}

console.log("Tresor-Format");
{
  const quelle = readFileSync(new URL("../src/lib/tresorFormat.js", import.meta.url), "utf8");
  pruefe(/^ {4}teamKonto: null,/m.test(quelle) && /if \(d\.teamKonto === undefined\)/.test(quelle), "neue Tresore haben das Feld, ältere bekommen es");
}

console.log(fehler ? `\n${fehler} Prüfung(en) fehlgeschlagen.` : "\nAlles in Ordnung.");
process.exit(fehler ? 1 : 0);
