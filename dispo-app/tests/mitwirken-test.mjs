// Tests für die Handy-Seite „Meine Termine“ (server/mitwirken/logik.js, W3).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../../server/mitwirken/logik.js";
import { TERMIN_ARTEN } from "../src/lib/termine.js";
import * as wl from "../src/lib/weblinks.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("mitwirken/logik.js");

const S = "AAAAAAAAAAAAAAAAAAAAAA";
const K = "BBBBBBBBBBBBBBBBBBBBBB";

test("Schlüssel aus der Adresse: beide geprüft, Unsinn = null", () => {
  assert.deepEqual(L.schluesselAusFragment(`#s=${S}&k=${K}`), { s: S, k: K });
  assert.deepEqual(L.schluesselAusFragment(`#s=${S}`), { s: S, k: null });
  assert.deepEqual(L.schluesselAusFragment("#s=kurz&k=<script>"), { s: null, k: null });
  assert.deepEqual(L.schluesselAusFragment(""), { s: null, k: null });
  assert.deepEqual(L.schluesselAusText(` https://sync.antrag3000.de/mitwirken/#s=${S}&k=${K} `), { s: S, k: K });
  assert.deepEqual(L.schluesselAusText(`s=${S}`), { s: S, k: null });
  assert.equal(L.fragmentVon({ s: S, k: K }), `#s=${S}&k=${K}`);
  assert.equal(L.fragmentVon({ s: S, k: null }), `#s=${S}`);
});

test("Der Link aus Dispo passt zur Handy-Seite", () => {
  const link = { seite_schluessel: S, kalender_schluessel: K };
  const a = wl.adressen(link);
  assert.ok(a.seite.startsWith(`${wl.WEB_BASIS}/mitwirken/#`));
  assert.deepEqual(L.schluesselAusText(a.seite), { s: S, k: K });
  assert.equal(L.kalenderAdressen(wl.WEB_BASIS, K).https, a.kalender);
  // Der Kalender-Link enthält den Seiten-Schlüssel NICHT.
  assert.ok(!a.kalender.includes(S));
});

test("Termin-Arten gleich wie in Dispo", () => {
  assert.deepEqual(L.ARTEN, Object.fromEntries(TERMIN_ARTEN.map((a) => [a.wert, a.text])));
  assert.equal(L.artText("gibtsnicht"), "Termin");
  // Auch das Kalender-Abo (server/api/src/dispo_ics.rs, art_text) nennt sie gleich.
  const rust = readFileSync(new URL("../../server/api/src/dispo_ics.rs", import.meta.url), "utf8");
  const ics = Object.fromEntries([...rust.matchAll(/^\s*"([a-z]+)" => "([^"]+)",$/gm)].map((m) => [m[1], m[2]]));
  assert.deepEqual(ics, L.ARTEN);
});

test("Datum, Zeit, Titel, Ort", () => {
  assert.equal(L.datumLang("2027-01-12"), "Dienstag, 12. Januar 2027");
  assert.equal(L.datumLang("2027-03-28"), "Sonntag, 28. März 2027", "Sommerzeit-Wechsel ohne Verrutschen");
  assert.equal(L.datumLang("kaputt"), "");
  assert.equal(L.datumKurz("2027-07-31"), "31.07.2027");
  assert.equal(L.heuteLokal(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
  assert.equal(L.zeitText({ von: "", bis: "" }), "ganztägig");
  assert.equal(L.zeitText({ von: "10:00", bis: "" }), "ab 10:00");
  assert.equal(L.zeitText({ von: "10:00", bis: "10:00" }), "ab 10:00");
  assert.equal(L.zeitText({ von: "10:00", bis: "14:00" }), "10:00–14:00");
  assert.equal(L.zeitText({ von: "22:00", bis: "01:00" }), "22:00–01:00 (bis zum nächsten Tag)");
  assert.equal(L.titelText({ titel: "", art: "vorstellung", produktion: "Die Möwe" }), "Vorstellung – Die Möwe");
  assert.equal(L.titelText({ titel: "Die Möwe – Premiere", art: "vorstellung", produktion: "Die Möwe" }), "Die Möwe – Premiere");
  assert.equal(L.titelText({ titel: "Szene 4", art: "probe", produktion: "" }), "Szene 4");
  assert.equal(L.ortText({ raum: "Probebühne", spielstaette: "Haupthaus", adresse: "Theaterplatz 1\n12345 Stadt\n" }), "Probebühne, Haupthaus, Theaterplatz 1, 12345 Stadt");
  assert.equal(L.ortText(null), "");
});

test("Nach Tagen: heute zuerst markiert, Frühere getrennt und neueste oben", () => {
  const t = (id, datum, von = "") => ({ id, datum, von, bis: "", titel: id, art: "probe" });
  const g = L.nachTagen([t("b", "2027-01-12", "14:00"), t("a", "2027-01-12", "10:00"), t("x", "2027-01-10"), t("y", "2027-01-05"), t("z", "2027-01-20"), { datum: "kaputt" }, null], "2027-01-12");
  assert.deepEqual(g.kommend.map((x) => x.datum), ["2027-01-12", "2027-01-20"]);
  assert.equal(g.kommend[0].titel, "Heute · Dienstag, 12. Januar 2027");
  assert.deepEqual(g.kommend[0].termine.map((x) => x.id), ["a", "b"]);
  assert.deepEqual(g.frueher.map((x) => x.datum), ["2027-01-10", "2027-01-05"]);
});

test("Kalender-Adressen: webcal öffnet die Kalender-App, https zum Kopieren", () => {
  assert.deepEqual(L.kalenderAdressen("https://sync.antrag3000.de", K), {
    https: `https://sync.antrag3000.de/kalender/${K}.ics`,
    webcal: `webcal://sync.antrag3000.de/kalender/${K}.ics`,
  });
  assert.equal(L.kalenderAdressen("https://x", null), null);
  assert.equal(L.kalenderAdressen("https://x", "kaputt"), null);
});

test("Zustände nach dem Abruf", () => {
  const daten = { format: "dispo-mitwirken", rufname: "Lea", termine: [] };
  const kopie = { daten, geholt_am: "2026-11-29T10:00:00.000Z" };
  assert.equal(L.zustandNach({ status: 200, daten }, null).zustand, "aktuell");
  // 404: Kopie weg (Link gesperrt/abgelaufen/Plan zurückgezogen).
  assert.deepEqual(L.zustandNach({ status: 404 }, kopie), { zustand: "leer", daten: null, kopieBehalten: false });
  // Kein Netz, Bremse, Server-Störung: Kopie zeigen.
  for (const erg of [{ fehler: true }, { status: 429 }, { status: 502 }, { status: 200, daten: { kaputt: true } }]) {
    const z = L.zustandNach(erg, kopie);
    assert.equal(z.zustand, "kopie", JSON.stringify(erg));
    assert.equal(z.kopieBehalten, true);
  }
  assert.equal(L.zustandNach({ fehler: true }, null).zustand, "keine-verbindung");
  assert.equal(L.zustandNach({ fehler: true }, { daten: { unsinn: 1 } }).zustand, "keine-verbindung");
});

test("Speicher auf dem Handy: robust, mehrere Theater, Adresse gewinnt", () => {
  assert.deepEqual(L.speicherLesen(null), { links: {} });
  assert.deepEqual(L.speicherLesen("{kaputt"), { links: {} });
  assert.deepEqual(L.speicherLesen(JSON.stringify({ links: { kurz: { s: "kurz" }, [S]: { s: "anders" } } })), { links: {} });
  const sp = L.speicherLesen(JSON.stringify({ links: { [S]: { s: S, k: K, kopie: null }, fremd: 1 } }));
  assert.deepEqual(Object.keys(sp.links), [S]);
  // Ohne Adresse: der einzige gespeicherte Link.
  assert.deepEqual(L.linkWaehlen("", sp), { s: S, k: K });
  // Adresse ohne k: k aus dem Speicher.
  assert.deepEqual(L.linkWaehlen(`#s=${S}`, sp), { s: S, k: K });
  // Zwei Theater gespeichert, keine Adresse: Auswahl nötig.
  const zwei = { links: { ...sp.links, [K]: { s: K, k: null, kopie: null } } };
  assert.equal(L.linkWaehlen("", zwei), null);
  assert.deepEqual(L.linkWaehlen(`#s=${K}`, zwei), { s: K, k: null });
});

console.log(`  ${n} Tests bestanden.`);
