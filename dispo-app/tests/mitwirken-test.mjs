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
// Öffentlicher Briefkasten-Teil (Form wie echt: 87 Zeichen, beginnt mit B).
const BK = "B" + "x".repeat(86);

test("Schlüssel aus der Adresse: beide geprüft, Unsinn = null", () => {
  assert.deepEqual(L.schluesselAusFragment(`#s=${S}&k=${K}`), { s: S, k: K, b: null });
  assert.deepEqual(L.schluesselAusFragment(`#s=${S}`), { s: S, k: null, b: null });
  assert.deepEqual(L.schluesselAusFragment("#s=kurz&k=<script>"), { s: null, k: null, b: null });
  assert.deepEqual(L.schluesselAusFragment(""), { s: null, k: null, b: null });
  // Briefkasten: nur in genau der richtigen Form.
  assert.deepEqual(L.schluesselAusFragment(`#s=${S}&k=${K}&b=${BK}`), { s: S, k: K, b: BK });
  for (const kaputt of [BK.slice(1), "A" + BK.slice(1), BK + "x", BK.slice(0, -1) + "+"]) assert.equal(L.schluesselAusFragment(`#s=${S}&b=${kaputt}`).b, null, kaputt);
  assert.deepEqual(L.schluesselAusText(` https://sync.antrag3000.de/mitwirken/#s=${S}&k=${K} `), { s: S, k: K, b: null });
  assert.deepEqual(L.schluesselAusText(`s=${S}`), { s: S, k: null, b: null });
  assert.equal(L.fragmentVon({ s: S, k: K }), `#s=${S}&k=${K}`);
  assert.equal(L.fragmentVon({ s: S, k: null }), `#s=${S}`);
  assert.equal(L.fragmentVon({ s: S, k: K, b: BK }), `#s=${S}&k=${K}&b=${BK}`);
});

test("Der Link aus Dispo passt zur Handy-Seite", () => {
  const link = { seite_schluessel: S, kalender_schluessel: K };
  const a = wl.adressen(link);
  assert.ok(a.seite.startsWith(`${wl.WEB_BASIS}/mitwirken/#`));
  assert.deepEqual(L.schluesselAusText(a.seite), { s: S, k: K, b: null });
  assert.equal(L.kalenderAdressen(wl.WEB_BASIS, K).https, a.kalender);
  // Mit Briefkasten: steht im Seiten-Link, NIE im Kalender-Link.
  const mit = wl.adressen(link, BK);
  assert.deepEqual(L.schluesselAusText(mit.seite), { s: S, k: K, b: BK });
  assert.equal(mit.kalender, a.kalender);
  assert.ok(!mit.kalender.includes(BK));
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
  assert.deepEqual(L.leitung({ abendspielleitung: true, abendspielleitung_name: "Lea" }), { text: "Du leitest diesen Abend (Abendspielleitung).", ich: true });
  assert.deepEqual(L.leitung({ abendspielleitung: false, abendspielleitung_name: " Pia " }), { text: "Abendspielleitung: Pia", ich: false });
  assert.equal(L.leitung({ abendspielleitung: false, abendspielleitung_name: "" }), null);
  assert.equal(L.leitung({ abendspielleitung: "ja" }), null, "nur echtes true");
  assert.equal(L.leitung({ abendspielleitung_name: 5 }), null);
  assert.equal(L.leitung({}), null);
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
  const sp = L.speicherLesen(JSON.stringify({ links: { [S]: { s: S, k: K, b: BK, kopie: null }, fremd: 1 } }));
  assert.deepEqual(Object.keys(sp.links), [S]);
  // Ohne Adresse: der einzige gespeicherte Link.
  assert.deepEqual(L.linkWaehlen("", sp), { s: S, k: K, b: BK });
  // Adresse ohne k und b (alter Link): beides aus dem Speicher.
  assert.deepEqual(L.linkWaehlen(`#s=${S}`, sp), { s: S, k: K, b: BK });
  // Neuer Briefkasten im Link gewinnt.
  const BK2 = "B" + "y".repeat(86);
  assert.equal(L.linkWaehlen(`#s=${S}&b=${BK2}`, sp).b, BK2);
  // Kaputter Briefkasten im Speicher fällt weg.
  assert.equal(L.speicherLesen(JSON.stringify({ links: { [S]: { s: S, b: "<script>" } } })).links[S].b, null);
  // Zwei Theater gespeichert, keine Adresse: Auswahl nötig.
  const zwei = { links: { ...sp.links, [K]: { s: K, k: null, kopie: null } } };
  assert.equal(L.linkWaehlen("", zwei), null);
  assert.deepEqual(L.linkWaehlen(`#s=${K}`, zwei), { s: K, k: null, b: null });
});

// ---- W4: Verfügbarkeit melden
const ANF = { id: "an-1", von_datum: "2027-01-30", bis_datum: "2027-02-02", frist: "2026-12-15", halbtage: false, ansprechperson: "Mia", antworten: [], gespeichert_am: "" };

test("Anfrage: Tage über den Monatswechsel, Halbtage, Kurz-Datum", () => {
  assert.deepEqual(L.tageVon(ANF), ["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"]);
  assert.deepEqual(L.tageVon({ ...ANF, bis_datum: "2027-01-01" }), [], "Ende vor Anfang");
  assert.equal(L.tageVon({ von_datum: "2027-01-01", bis_datum: "2030-01-01" }).length, 100, "Schutz gegen Unsinn");
  assert.deepEqual(L.teileVon(ANF), [""]);
  assert.deepEqual(L.teileVon({ ...ANF, halbtage: true }), ["v", "a"]);
  assert.equal(L.tagKurz("2027-01-30"), "Sa 30.01.");
  assert.deepEqual(L.anfrageText(ANF, "2026-11-29"), { zeitraum: "30.01.2027 bis 02.02.2027", frist: "Bitte bis Di 15.12.2026 eintragen." });
  assert.match(L.anfrageText(ANF, "2026-12-16").frist, /Frist ist vorbei/);
  assert.deepEqual(L.anfragenVon({ anfragen: [ANF, null, { id: 1 }, { ...ANF, id: "x", von_datum: "kaputt" }] }), [ANF]);
  assert.deepEqual(L.anfragenVon({}), [], "ältere Kopie ohne Anfragen");
});

test("Antworten: nur Passendes, sortiert, Fortschritt, „alle leeren: kann“", () => {
  const roh = [
    { tag: "2027-02-01", teil: "", wert: "kann_nicht" },
    { tag: "2027-01-30", teil: "", wert: "kann" },
    { tag: "2027-03-01", teil: "", wert: "kann" }, // außerhalb
    { tag: "2027-01-31", teil: "v", wert: "kann" }, // Halbtag bei ganzen Tagen
    { tag: "2027-01-31", teil: "", wert: "<b>" }, // unbekannter Wert
  ];
  const k = L.antwortKarte(ANF, roh);
  assert.deepEqual(k, { "2027-02-01|": "kann_nicht", "2027-01-30|": "kann" });
  assert.deepEqual(L.antwortListe(ANF, k), [
    { tag: "2027-01-30", teil: "", wert: "kann" },
    { tag: "2027-02-01", teil: "", wert: "kann_nicht" },
  ]);
  assert.deepEqual(L.fortschritt(ANF, k), { fertig: 2, alle: 4 });
  const voll = L.leereSetzen(ANF, k, "kann");
  assert.equal(voll["2027-02-01|"], "kann_nicht", "Gesetztes bleibt");
  assert.deepEqual(L.fortschritt(ANF, voll), { fertig: 4, alle: 4 });
  assert.ok(L.karteGleich(ANF, k, { ...k, "2027-03-01|": "kann" }), "Unpassendes zählt nicht");
  assert.ok(!L.karteGleich(ANF, k, voll));
  assert.deepEqual(L.fortschritt({ ...ANF, halbtage: true }, {}), { fertig: 0, alle: 8 });
});

test("Nach dem Senden eingeklappt: Kurzfassung und wann die Karte zu ist", () => {
  const k = { "2027-01-30|": "kann", "2027-01-31|": "kann", "2027-02-01|": "kann_nicht" };
  assert.equal(L.kurzfassung(ANF, k), "2 × kann · 1 × kann nicht · 1 offen");
  assert.equal(L.kurzfassung(ANF, L.leereSetzen(ANF, k, "vielleicht")), "2 × kann · 1 × vielleicht · 1 × kann nicht");
  assert.equal(L.kurzfassung(ANF, {}), "4 offen");
  // Noch nichts gesendet: offen.
  assert.ok(!L.eingeklappt(ANF, k, {}));
  // Gesendet, nichts Neues auf dem Handy: zu.
  assert.ok(L.eingeklappt(ANF, k, { ...k }));
  // Gesendet, aber auf dem Handy schon wieder geändert (Entwurf): offen.
  assert.ok(!L.eingeklappt(ANF, { ...k, "2027-02-01|": "kann" }, k));
});

test("Antworten: gleiche Werte und Halbtage wie der Server (dispo_anfrage.rs)", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_anfrage.rs", import.meta.url), "utf8");
  const liste = (name) => JSON.parse(rust.match(new RegExp(`pub const ${name}: \\[&str; \\d\\] = (\\[[^\\]]*\\]);`))[1]);
  assert.deepEqual([...L.WERTE].sort(), liste("WERTE").sort());
  assert.deepEqual(L.teileVon({ halbtage: true }), liste("TEILE_HALB"));
});

test("Senden: was die Person danach liest", () => {
  assert.equal(L.sendeErgebnis({ status: 200 }).ok, true);
  for (const st of [404, 410, 422]) assert.equal(L.sendeErgebnis({ status: st }).neuLaden, true, String(st));
  for (const erg of [{ fehler: true }, { status: 429 }, { status: 502 }]) {
    const e = L.sendeErgebnis(erg);
    assert.equal(e.ok, false);
    assert.ok(!e.neuLaden);
    assert.match(e.text, /bleiben auf diesem Handy/);
  }
  assert.equal(L.serverZeit("2026-11-29 13:05:00"), "2026-11-29T13:05:00Z");
  assert.equal(L.serverZeit(""), "");
  assert.equal(L.serverZeit("<b>"), "");
});

test("Entwürfe auf dem Handy: nur gültige Felder bleiben", () => {
  const sp = L.speicherLesen(
    JSON.stringify({
      links: {
        [S]: { s: S, k: K, kopie: null, entwuerfe: { "an-1": { karte: { "2027-01-30|": "kann", "2027-01-30|v": "vielleicht", x: "kann", "2027-01-31|": "boese" } }, "<b>": { karte: {} }, "an-2": "kaputt" } },
      },
    }),
  );
  assert.deepEqual(sp.links[S].entwuerfe, { "an-1": { karte: { "2027-01-30|": "kann", "2027-01-30|v": "vielleicht" } } });
  // Ältere Speicher ohne Entwürfe: leer statt Fehler.
  assert.deepEqual(L.speicherLesen(JSON.stringify({ links: { [S]: { s: S } } })).links[S].entwuerfe, {});
});

console.log(`  ${n} Tests bestanden.`);
