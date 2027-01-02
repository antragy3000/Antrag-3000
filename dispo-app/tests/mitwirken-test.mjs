// Tests für die Handy-Seite „Meine Termine“ (server/mitwirken/logik.js, W3).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { createHash } from "node:crypto";
import * as L from "../../server/mitwirken/logik.js";
import { TERMIN_ARTEN } from "../src/lib/termine.js";
import { RAUM_ARTEN } from "../src/lib/bestand.js";
import * as wl from "../src/lib/weblinks.js";
import { berichtPruefen as dispoPruefen } from "../src/lib/berichte.js";

let n = 0;
// Asynchrone Tests (geben ein Versprechen zurück) mit `await test(…)` aufrufen.
const test = (titel, fn) => {
  const fertig = () => {
    n++;
    console.log("  ✓ " + titel);
  };
  const r = fn();
  if (r && typeof r.then === "function") return r.then(fertig);
  fertig();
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

// ---- Probenablauf (PP9) ---------------------------------------------------------

const probeMit = (ablauf, rest = {}) => ({ id: "a", art: "probe", titel: "Szene 4", datum: "2027-01-12", von: "10:00", bis: "14:00", ...rest, ablauf });
const blk = (von, bis, rest = {}) => ({ art: "block", von, bis, szenen: [], inhalt: "", hinweis: "", ...rest });

test("Probenablauf: eigene Zeit groß, Gesamtzeit im Satz, eigene Blöcke", () => {
  const t = probeMit({ von: "12:45", bis: "14:00", folgetag: false, ganz: false, bloecke: [
    blk("12:45", "13:15", { szenen: ["Am Hafen", "Der Brief"], inhalt: " Stellen ", hinweis: "Kostüm" }), { ...blk("13:15", "13:30"), art: "pause" }, blk("13:30", "14:00")] });
  assert.equal(L.eigeneZeitText(t), "12:45–14:00");
  assert.deepEqual(L.anwesenheit(t), { text: "Deine Anwesenheitszeit", gesamt: "Probe insgesamt: 10:00–14:00" });
  assert.deepEqual(L.ablaufVon(t).bloecke, [
    { zeit: "12:45–13:15", pause: false, was: "Am Hafen, Der Brief – Stellen", hinweis: "Kostüm" },
    { zeit: "13:15–13:30", pause: true, was: "Pause", hinweis: "" },
    { zeit: "13:30–14:00", pause: false, was: "Probe", hinweis: "" },
  ]);
  const gleich = probeMit({ von: "10:00", bis: "14:00", folgetag: false, ganz: false, bloecke: [blk("10:00", "14:00")] });
  assert.equal(L.anwesenheit(gleich).gesamt, "", "Gesamtzeit nur, wenn sie anders ist");
  const ganz = probeMit({ von: "10:00", bis: "14:00", folgetag: false, ganz: true, bloecke: [] });
  assert.equal(L.eigeneZeitText(ganz), "10:00–14:00");
  assert.deepEqual(L.anwesenheit(ganz), { text: "Du bist die ganze Probe da.", gesamt: "" });
});

test("Probenablauf über Mitternacht: es steht dabei, sortiert nach der eigenen Zeit", () => {
  const nacht = { von: "22:00", bis: "02:00", art: "endprobe" };
  const spaet = probeMit({ von: "00:30", bis: "02:00", folgetag: true, ganz: false, bloecke: [blk("00:30", "02:00")] }, { ...nacht, id: "spaet" });
  const frueh = probeMit({ von: "22:00", bis: "00:30", folgetag: false, ganz: false, bloecke: [blk("22:00", "00:30")] }, { ...nacht, id: "frueh" });
  assert.equal(L.eigeneZeitText(spaet), "00:30–02:00 (nach Mitternacht)");
  assert.equal(L.eigeneZeitText(frueh), "22:00–00:30 (bis zum nächsten Tag)");
  assert.equal(L.anwesenheit(spaet).gesamt, "Probe insgesamt: 22:00–02:00 (bis zum nächsten Tag)");
  // Probe ab 10:00, selbst erst 12:45 dran: steht nach der Besprechung um 11:00.
  const mittag = probeMit({ von: "12:45", bis: "14:00", folgetag: false, ganz: false, bloecke: [blk("12:45", "14:00")] }, { id: "mittag" });
  const besprechung = { id: "elf", art: "besprechung", datum: "2027-01-12", von: "11:00", bis: "11:30" };
  const g = L.nachTagen([spaet, mittag, frueh, besprechung], "2027-01-12");
  assert.deepEqual(g.kommend[0].termine.map((x) => x.id), ["elf", "mittag", "frueh", "spaet"]);
});

test("Probenablauf fehlt oder ist kaputt: alles wie früher, ganze Probe", () => {
  const gut = { von: "12:45", bis: "14:00", folgetag: false, ganz: false, bloecke: [blk("12:45", "14:00")] };
  assert.ok(L.ablaufVon(probeMit(gut)));
  for (const t of [
    { ...probeMit(gut), ablauf: undefined },
    probeMit(null),
    probeMit("x"),
    probeMit([]),
    probeMit({ ...gut, von: "25:00" }),
    probeMit({ ...gut, bis: "" }),
    probeMit({ ...gut, bloecke: null }),
    probeMit({ ...gut, bloecke: [blk("12:45", "7 Uhr")] }),
    probeMit({ ...gut, bloecke: [null] }),
    probeMit(gut, { art: "vorstellung" }),
  ]) {
    assert.equal(L.ablaufVon(t), null, JSON.stringify(t.ablauf));
    assert.equal(L.eigeneZeitText(t), "10:00–14:00");
    assert.equal(L.anwesenheit(t), null);
  }
  assert.equal(L.ablaufVon(null), null);
  assert.equal(L.eigeneZeitText({ von: "", bis: "" }), "ganztägig");
});

test("Kalender-Adressen: webcal öffnet die Kalender-App, https zum Kopieren", () => {
  assert.deepEqual(L.kalenderAdressen("https://sync.antrag3000.de", K), {
    https: `https://sync.antrag3000.de/kalender/${K}.ics`,
    webcal: `webcal://sync.antrag3000.de/kalender/${K}.ics`,
  });
  assert.equal(L.kalenderAdressen("https://x", null), null);
  assert.equal(L.kalenderAdressen("https://x", "kaputt"), null);
});

test("Kurze Wartung: nur mit 503 UND eigener Kopfzeile, Name wie im Caddyfile", () => {
  const antwort = (status, kopf = {}) => new Response(null, { status, headers: kopf });
  assert.deepEqual(L.ausAntwort(antwort(503, { "X-A3K-Wartung": "1" })), { status: 503, wartung: true });
  assert.deepEqual(L.ausAntwort(antwort(503)), { status: 503 });
  assert.deepEqual(L.ausAntwort(antwort(502)), { status: 502 });
  assert.deepEqual(L.ausAntwort(antwort(200, { "X-A3K-Wartung": "1" })), { status: 200 }, "200 sind immer echte Daten");
  const caddy = readFileSync(new URL("../../server/Caddyfile.netcup", import.meta.url), "utf8");
  assert.match(caddy, /handle_errors 502 504 \{\s*header \{\s*X-A3K-Wartung "1"/);
  // Jeder Eingang (Block ganz links, ohne die Bausteine in Klammern) bindet sie
  // genau einmal ein: Programme mit Ausweis, Handy und Updates, Gäste von Brainstorm.
  const eingaenge = [...caddy.replaceAll("\r", "").matchAll(/^([^\s#({][^\n]*|\{\$[^\n]*) \{\n([\s\S]*?)^\}/gm)];
  assert.deepEqual(eingaenge.map((e) => e[1]), [":8443", "{$SYNC_DOMAIN}, sync.performingsoft.de", "gast.antrag3000.de, gast.performingsoft.de"]);
  for (const [, name, inhalt] of eingaenge) assert.equal(inhalt.match(/^\timport wartung$/gm)?.length, 1, `Eingang ${name}`);
  // seite.js: jede Antwort geht durch ausAntwort, sonst fehlt der Hinweis dort.
  const seite = readFileSync(new URL("../../server/mitwirken/seite.js", import.meta.url), "utf8");
  assert.equal(seite.match(/await fetch\(/g).length, seite.match(/L\.ausAntwort\(r\)/g).length);
});

test("Kurze Wartung: nach fünf Minuten gilt es als Störung", () => {
  const w = { status: 503, wartung: true };
  assert.equal(L.wartungGilt(w, 0, 1e12), true);
  assert.equal(L.wartungGilt(w, 1e12, 1e12 + L.WARTUNG_MAX_MS - 1), true);
  assert.equal(L.wartungGilt(w, 1e12, 1e12 + L.WARTUNG_MAX_MS), false);
  for (const e of [{ status: 503 }, { status: 200 }, { fehler: true }, null]) assert.equal(L.wartungGilt(e, 0, 1e12), false);
});

test("Kurze Wartung: Kopie bleibt, Texte ruhig und ohne falsche Behauptung", () => {
  const w = { status: 503, wartung: true };
  const kopie = { daten: { format: "dispo-mitwirken", rufname: "Lea", termine: [] }, geholt_am: "2026-11-29T10:00:00.000Z" };
  const z = L.zustandNach(w, kopie, new Date("2026-11-30T09:00:00.000Z"));
  assert.equal(z.zustand, "kopie");
  assert.equal(z.kopieBehalten, true);
  assert.match(L.wartungHinweis(z), /gerade aktualisiert\. Du siehst den Stand vom 29\.11\.2026/);
  assert.match(L.wartungHinweis(L.zustandNach(w, null)), /meist nur kurz/);
  assert.match(L.wartungHinweis(L.zustandNach(w, kopie, new Date("2027-02-01T09:00:00.000Z"))), /zu alt/);
  // Ob etwas ankam, ist unklar (Absturz mitten in der Anfrage): nie „nicht gesendet“ o. Ä.
  const texte = [L.sendeErgebnis(w), L.berichtSendeErgebnis(w), L.zusageSendeErgebnis(w, "komme"), L.buchenErgebnis({ ...w, daten: null }, 3), L.absagenErgebnis(w), L.pushErgebnis(w, true)];
  for (const e of texte) {
    assert.ok(e.text.startsWith(L.WARTUNG_TEXT), e.text);
    assert.ok(!/Nicht (gesendet|gebucht|abgesagt)|Verbindung/.test(e.text), e.text);
    assert.ok(!e.ok && !e.weg && !e.verworfen && !e.neuLaden && !e.neu, "Entwurf bleibt, kein Neuladen");
  }
  assert.ok(L.raeumeFehlerText(w).startsWith(L.WARTUNG_TEXT));
});

test("Zustände nach dem Abruf", () => {
  const daten = { format: "dispo-mitwirken", rufname: "Lea", termine: [] };
  const kopie = { daten, geholt_am: "2026-11-29T10:00:00.000Z" };
  const jetzt = new Date("2026-11-30T09:00:00.000Z");
  assert.equal(L.zustandNach({ status: 200, daten }, null).zustand, "aktuell");
  // 404: Kopie weg (Link gesperrt/abgelaufen/Plan zurückgezogen).
  assert.deepEqual(L.zustandNach({ status: 404 }, kopie, jetzt), { zustand: "leer", daten: null, kopieBehalten: false });
  // Kein Netz, Bremse, Server-Störung: Kopie zeigen.
  for (const erg of [{ fehler: true }, { status: 429 }, { status: 502 }, { status: 200, daten: { kaputt: true } }]) {
    const z = L.zustandNach(erg, kopie, jetzt);
    assert.equal(z.zustand, "kopie", JSON.stringify(erg));
    assert.equal(z.kopieBehalten, true);
  }
  assert.equal(L.zustandNach({ fehler: true }, null).zustand, "keine-verbindung");
  assert.equal(L.zustandNach({ fehler: true }, { daten: { unsinn: 1 } }).zustand, "keine-verbindung");
});

test("Kopie ohne Netz: höchstens 14 Tage und nie über den Link-Ablauf hinaus (W3 Schritt 2)", () => {
  assert.equal(L.KOPIE_TAGE, 14);
  const daten = { format: "dispo-mitwirken", rufname: "Lea", termine: [], gueltig_bis: "2027-06-30" };
  const kopie = { daten, geholt_am: "2026-12-01T10:00:00.000Z" };
  const um = (iso) => new Date(iso);
  assert.equal(L.kopieFrisch(kopie, um("2026-12-01T10:00:00.000Z")), true);
  assert.equal(L.kopieFrisch(kopie, um("2026-12-15T10:00:00.000Z")), true, "genau 14 Tage");
  assert.equal(L.kopieFrisch(kopie, um("2026-12-15T10:00:01.000Z")), false, "eine Sekunde drüber");
  // Uhr des Handys verstellt (Kopie „aus der Zukunft“): bis 1 Tag Spielraum, dann nicht mehr trauen.
  assert.equal(L.kopieFrisch(kopie, um("2026-11-30T12:00:00.000Z")), true);
  assert.equal(L.kopieFrisch(kopie, um("2026-11-29T12:00:00.000Z")), false);
  // Link läuft ab: Ablauftag selbst gilt noch (wie beim Server), danach nicht mehr.
  const kurz = { daten: { ...daten, gueltig_bis: "2026-12-05" }, geholt_am: "2026-12-01T10:00:00.000Z" };
  assert.equal(L.kopieFrisch(kurz, new Date(2026, 11, 5, 23, 0)), true);
  assert.equal(L.kopieFrisch(kurz, new Date(2026, 11, 6, 0, 30)), false);
  // Unsinn: nie zeigen.
  for (const k of [null, {}, { daten }, { daten, geholt_am: "gestern" }]) assert.equal(L.kopieFrisch(k, um("2026-12-02T00:00:00.000Z")), false, JSON.stringify(k));
  // Ohne gueltig_bis (ältere Kopie): nur das Alter zählt.
  assert.equal(L.kopieFrisch({ daten: { ...daten, gueltig_bis: undefined }, geholt_am: kopie.geholt_am }, um("2026-12-10T00:00:00.000Z")), true);

  // zustandNach: abgelaufene Kopie wird nicht gezeigt und gelöscht – mit Netz zählt sie nicht.
  const spaet = um("2026-12-20T10:00:00.000Z");
  assert.deepEqual(L.zustandNach({ fehler: true }, kopie, spaet), { zustand: "zu-alt", daten: null, geholt_am: kopie.geholt_am, kopieBehalten: false });
  assert.equal(L.zustandNach({ status: 502 }, kopie, spaet).zustand, "zu-alt");
  assert.equal(L.zustandNach({ status: 200, daten }, kopie, spaet).zustand, "aktuell");
  assert.equal(L.zustandNach({ status: 404 }, kopie, spaet).zustand, "leer");

  // Der Datenschutz-Text der Seite nennt dieselbe Frist.
  const html = readFileSync(new URL("../../server/mitwirken/index.html", import.meta.url), "utf8");
  assert.ok(html.includes(`höchstens ${L.KOPIE_TAGE} Tage`), "index.html nennt die Frist");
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

test("Beantwortete Anfragen kommen nach unten (zugeklappt wie „Frühere Termine“)", () => {
  const gesendet = { ...ANF, id: "an-g", antworten: [{ tag: "2027-01-30", teil: "", wert: "kann" }] };
  const neu = { ...ANF, id: "an-n", antworten: [] };
  const geaendert = { ...ANF, id: "an-e", antworten: [{ tag: "2027-01-30", teil: "", wert: "kann" }] };
  const t = L.anfragenTeilen([gesendet, neu, geaendert], { "an-e": { karte: { "2027-01-30|": "kann_nicht" } } });
  assert.deepEqual(t.offen.map((a) => a.id), ["an-n", "an-e"], "nichts gesendet oder Ungesendetes wartet: oben");
  assert.deepEqual(t.erledigt.map((a) => a.id), ["an-g"]);
  assert.deepEqual(L.anfragenTeilen(undefined, undefined), { offen: [], erledigt: [] });
  const html = readFileSync(new URL("../../server/mitwirken/index.html", import.meta.url), "utf8");
  for (const id of ["anfragen-erledigt-box", "vorschlaege-erledigt-box"]) assert.match(html, new RegExp(`<details id="${id}" class="frueher erledigt" hidden>`));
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

// ---- W5: Abendbericht
const VOR = { id: "vor1", art: "vorstellung", datum: "2027-01-20", von: "19:30", bis: "22:00", abendspielleitung: true, titel: "", produktion: "Die Möwe" };

test("Abendbericht: nur eigene Vorstellungen, vom Tag selbst bis 7 Tage danach", () => {
  assert.equal(L.berichtOffen(VOR, "2027-01-19"), false);
  assert.equal(L.berichtOffen(VOR, "2027-01-20"), true);
  assert.equal(L.berichtOffen(VOR, "2027-01-27"), true);
  assert.equal(L.berichtOffen(VOR, "2027-01-28"), false);
  assert.equal(L.berichtOffen({ ...VOR, abendspielleitung: false }, "2027-01-21"), false, "nicht meine Leitung");
  assert.equal(L.berichtOffen({ ...VOR, art: "probe" }, "2027-01-21"), false, "keine Vorstellung");
  assert.equal(L.berichtOffen({ ...VOR, id: "a b" }, "2027-01-21"), false, "kaputte Kennung");
  assert.equal(L.tagPlus("2027-12-28", 7), "2028-01-04");
  assert.equal(L.tagPlus("2028-02-25", 7), "2028-03-03", "Schaltjahr");
  assert.deepEqual(L.berichtLeer(VOR), { einlass: "", beginn: "19:30", pause_von: "", pause_bis: "", ende: "22:00", zuschauer: "", rollstuhl: "", vorkommnisse: "", keine_vorkommnisse: false });
  // Karten: offene Abende und solche mit nicht abgeholtem Bericht.
  const daten = { termine: [VOR, { ...VOR, id: "alt", datum: "2027-01-02" }, { ...VOR, id: "fremd", abendspielleitung: false }] };
  assert.deepEqual(L.berichtAbende(daten, {}, "2027-01-21").map((t) => t.id), ["vor1"]);
  // Frist vorbei: nur ein gesendeter, nicht abgeholter Bericht hält die Karte.
  assert.deepEqual(L.berichtAbende(daten, { alt: { felder: L.berichtLeer(VOR) } }, "2027-01-21").map((t) => t.id), ["vor1"]);
  const gesendet = { felder: null, gesendet: { felder: L.berichtLeer(VOR), fassung: 1, eingegangen_am: "" }, abgeholt_fassung: 0 };
  assert.deepEqual(L.berichtAbende(daten, { alt: gesendet }, "2027-01-21").map((t) => t.id), ["alt", "vor1"]);
});

test("Abendbericht aufräumen: Entwurf bis Fristende, Kopie bis abgeholt, Abend weg = alles weg", () => {
  const f = L.berichtLeer(VOR);
  const daten = { termine: [VOR] };
  const entwurf = { felder: f, gesendet: null, abgeholt_fassung: 0 };
  const kopie = { felder: null, gesendet: { felder: f, fassung: 1, eingegangen_am: "" }, abgeholt_fassung: 0 };
  const abgeholt = { felder: null, gesendet: null, abgeholt_fassung: 3 };
  // In der Frist: alles bleibt, gleiches Objekt.
  const drin = { vor1: entwurf };
  assert.deepEqual(L.berichteAufraeumen(drin, daten, "2027-01-27"), { eintraege: drin, geaendert: false });
  // Frist vorbei: Entwurf und „abgeholt“-Merker weg, gesendete Kopie bleibt (ohne Entwurf darüber).
  assert.deepEqual(L.berichteAufraeumen({ vor1: entwurf }, daten, "2027-01-28"), { eintraege: {}, geaendert: true });
  assert.deepEqual(L.berichteAufraeumen({ vor1: abgeholt }, daten, "2027-01-28"), { eintraege: {}, geaendert: true });
  assert.deepEqual(L.berichteAufraeumen({ vor1: kopie }, daten, "2027-01-28"), { eintraege: { vor1: kopie }, geaendert: false });
  assert.deepEqual(L.berichteAufraeumen({ vor1: { ...kopie, felder: { ...f, zuschauer: "9" } } }, daten, "2027-01-28").eintraege, { vor1: kopie });
  // Abend steht nicht mehr in den Terminen (30 Tage vorbei oder gestrichen): auch die Kopie geht.
  assert.deepEqual(L.berichteAufraeumen({ vor1: kopie, weg: kopie }, daten, "2027-01-21"), { eintraege: { vor1: kopie }, geaendert: true });
  // Im Briefkasten liegt einer von einem anderen Gerät: nicht als „neu“ zeigen.
  const z = L.berichtZustand(null, { termin_id: "vor1", fassung: 1, eingegangen_am: "2027-01-20 21:40:00", abgeholt_am: "" });
  assert.equal(z.zustand, "fremd");
  assert.match(z.text, /anderen Gerät/);
});

test("Abendbericht prüfen: gleiche Regeln wie in Dispo (berichte.js)", () => {
  const dispoDaten = { termine: [{ id: "vor1", art: "vorstellung" }] };
  const faelle = [
    { einlass: "19:00", beginn: "19:30", pause_von: "20:15", pause_bis: "20:30", ende: "21:05", zuschauer: "98", rollstuhl: "3", vorkommnisse: " Licht fiel aus \r\n", keine_vorkommnisse: false },
    { einlass: "7 Uhr", beginn: "", pause_von: "20:15", pause_bis: "", ende: "25:00", zuschauer: "-1", rollstuhl: "x", vorkommnisse: "", keine_vorkommnisse: false },
    { einlass: "", beginn: "23:30", pause_von: "", pause_bis: "", ende: "00:45", zuschauer: "5", rollstuhl: "6", vorkommnisse: "wird verworfen", keine_vorkommnisse: true },
    { einlass: "", beginn: "", pause_von: "", pause_bis: "", ende: "", zuschauer: " 12 ", rollstuhl: "", vorkommnisse: "", keine_vorkommnisse: false },
  ];
  for (const f of faelle) {
    const h = L.berichtPruefen(f);
    const d = dispoPruefen({ ...f, id: "b1", termin_id: "vor1", art: "abend" }, dispoDaten, "");
    assert.deepEqual(Object.keys(h.fehler).sort(), Object.keys(d.fehler).sort(), JSON.stringify(f));
    for (const k of ["einlass", "beginn", "pause_von", "pause_bis", "ende", "zuschauer", "rollstuhl", "keine_vorkommnisse", "vorkommnisse"]) {
      if (!h.fehler[k]) assert.deepEqual(h.wert[k], d.wert[k], `${k} in ${JSON.stringify(f)}`);
    }
  }
  const lang = L.berichtPruefen({ vorkommnisse: "x".repeat(L.VORKOMMNISSE_MAX + 1) });
  assert.ok(lang.fehler.vorkommnisse);
  const inhalt = L.berichtInhalt("vor1", L.berichtPruefen(faelle[0]).wert, "2027-01-20T21:30:00.000Z");
  assert.equal(inhalt.format, "dispo-abendbericht");
  assert.equal(inhalt.termin_id, "vor1");
  assert.equal(inhalt.zuschauer, 98);
});

test("Abendbericht: Kopie bleibt, bis Dispo GENAU diese (oder eine neuere) Fassung hat", () => {
  const f = L.berichtLeer(VOR);
  const e = { felder: null, gesendet: { felder: f, fassung: 2, eingegangen_am: "2027-01-20 21:40:00" }, abgeholt_fassung: 0 };
  assert.equal(L.berichtZustand(e, null).zustand, "gesendet");
  // Fehlt auf dem Server (z. B. Plan kurz zurückgezogen): Kopie bleibt!
  assert.equal(L.berichtAbgleichen(e, undefined), e);
  // Ältere Fassung abgeholt: Kopie bleibt.
  assert.equal(L.berichtAbgleichen(e, { termin_id: "vor1", fassung: 1, abgeholt_am: "2027-01-21 08:00:00" }), e);
  // Noch nicht abgeholt: bleibt.
  assert.equal(L.berichtAbgleichen(e, { termin_id: "vor1", fassung: 2, abgeholt_am: "" }), e);
  // Abgeholt: Kopie weg.
  const weg = L.berichtAbgleichen(e, { termin_id: "vor1", fassung: 2, abgeholt_am: "2027-01-21 08:00:00" });
  assert.deepEqual(weg, { felder: null, gesendet: null, abgeholt_fassung: 2 });
  assert.equal(L.berichtZustand(weg, { abgeholt_am: "2027-01-21 08:00:00" }).zustand, "abgeholt");
  // Entwurf: geändert gegenüber dem Gesendeten.
  assert.equal(L.berichtZustand({ ...e, felder: { ...f, zuschauer: "5" } }, null).zustand, "entwurf");
  assert.equal(L.berichtZustand({ ...e, felder: { ...f } }, null).zustand, "gesendet", "gleich wie gesendet = kein Entwurf");
  assert.equal(L.berichtZustand(null, null).zustand, "neu");
});

test("Abendbericht im Handy-Speicher: robust, Unsinn fällt weg", () => {
  const roh = {
    links: {
      [S]: {
        s: S,
        berichte: {
          vor1: { felder: { zuschauer: "5", boese: "<script>", keine_vorkommnisse: "ja" }, gesendet: { felder: {}, fassung: 1, eingegangen_am: "2027-01-20 21:40:00" } },
          "a b": { felder: {} },
          leer: { felder: null, gesendet: { fassung: "x" } },
          kaputt: "Unsinn",
        },
      },
    },
  };
  const b = L.speicherLesen(JSON.stringify(roh)).links[S].berichte;
  assert.deepEqual(Object.keys(b), ["vor1"]);
  assert.equal(b.vor1.felder.zuschauer, "5");
  assert.ok(!("boese" in b.vor1.felder));
  assert.equal(b.vor1.felder.keine_vorkommnisse, false);
  assert.equal(b.vor1.gesendet.fassung, 1);
  assert.deepEqual(L.speicherLesen(JSON.stringify({ links: { [S]: { s: S } } })).links[S].berichte, {});
  // Server-Stand: nur gültige Einträge.
  assert.deepEqual(L.berichteVon({ berichte: [{ termin_id: "vor1", fassung: 1 }, { termin_id: "x y", fassung: 1 }, { termin_id: "v", fassung: 0 }, null] }), [{ termin_id: "vor1", fassung: 1 }]);
  assert.deepEqual(L.berichteVon({}), []);
});

test("Abendbericht senden: was die Person danach liest", () => {
  assert.equal(L.berichtSendeErgebnis({ status: 200 }).ok, true);
  for (const st of [410, 404]) assert.equal(L.berichtSendeErgebnis({ status: st }).neuLaden, true);
  for (const st of [429, 413, 422, 507]) assert.ok(/Handy|kürzen/.test(L.berichtSendeErgebnis({ status: st }).text), String(st));
  assert.match(L.berichtSendeErgebnis({ fehler: true }).text, /keine Verbindung/);
});

// ---- Als App auf den Startbildschirm (W3 Schritt 2) ---------------------------
const MW = new URL("../../server/mitwirken/", import.meta.url);
// Frisch ausgecheckt haben die Dateien unter Windows \r\n – für die Textproben egal.
const mwText = (datei) => readFileSync(new URL(datei, MW), "utf8").replaceAll("\r\n", "\n");
/** Breite/Höhe aus dem PNG-Kopf (IHDR) – ohne Bild-Bibliothek. */
function pngGroesse(datei) {
  const b = readFileSync(new URL(datei, MW));
  assert.equal(b.toString("latin1", 1, 4), "PNG", `${datei} ist kein PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test("iPhone/iPad bekommt keine App-Beschreibung, alle anderen schon (Entscheidung 1A)", () => {
  const apple = [
    { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", standalone: false },
    { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1" },
    // iPad mit „Desktop-Website anfordern“: meldet sich als Mac, hat aber Touch.
    { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15", maxTouchPoints: 5 },
  ];
  const andere = [
    { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36", maxTouchPoints: 5 },
    { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15", maxTouchPoints: 0 },
    { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
    {},
  ];
  for (const n of apple) assert.equal(L.mitManifest(n), false, n.userAgent);
  for (const n of andere) assert.equal(L.mitManifest(n), true, n.userAgent ?? "leer");
  assert.equal(L.alsAppGeoeffnet(true, undefined), true);
  assert.equal(L.alsAppGeoeffnet(false, true), true);
  assert.equal(L.alsAppGeoeffnet(false, undefined), false);
});

test("manifest.json: Startadresse OHNE Link-Schlüssel, Name Dispo, Symbole passen", () => {
  const roh = mwText("manifest.json");
  const m = JSON.parse(roh);
  // Der Link darf nie in der App-Beschreibung stehen (Chrome schickt sie an Google).
  assert.ok(!/[#?&][skb]=/.test(roh), "kein #s=/k=/b= in manifest.json");
  for (const f of ["start_url", "scope", "id"]) assert.ok(!/[#?]/.test(m[f]), `${f} ohne # und ?`);
  assert.equal(m.start_url, "/mitwirken/");
  assert.equal(m.scope, "/mitwirken/");
  assert.equal(m.id, "/mitwirken/");
  assert.equal(m.short_name, "Dispo");
  assert.equal(m.display, "standalone");
  assert.equal(m.theme_color, "#a3266f");
  assert.equal(m.lang, "de");
  const zwecke = new Set();
  for (const i of m.icons) {
    const [b, h] = pngGroesse(i.src);
    assert.equal(`${b}x${h}`, i.sizes, i.src);
    assert.equal(i.type, "image/png");
    zwecke.add(`${i.purpose}:${i.sizes}`);
  }
  for (const z of ["any:192x192", "any:512x512", "maskable:512x512"]) assert.ok(zwecke.has(z), z);
  assert.deepEqual(pngGroesse("apple-touch-icon.png"), [180, 180]);
});

test("index.html: Manifest nur per seite.js, iPhone-Angaben, CSP gleich wie in Caddy", () => {
  const html = mwText("index.html");
  // Fest eingebaut wäre es auch auf dem iPhone da – und dort verlöre die App den Link.
  assert.ok(!/rel=["']manifest["']/.test(html), "kein festes <link rel=manifest>");
  assert.ok(mwText("seite.js").includes('m.href = "manifest.json"'));
  assert.ok(html.includes('rel="apple-touch-icon" href="apple-touch-icon.png"'));
  assert.ok(html.includes('name="apple-mobile-web-app-title" content="Dispo"'));
  // CSP: dieselben Regeln in der Seite und in Caddy (Caddy zusätzlich frame-ancestors,
  // das geht nur als Kopfzeile).
  const seite = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
  const caddy = readFileSync(new URL("../../server/Caddyfile.netcup", import.meta.url), "utf8").match(/Content-Security-Policy "([^"]+)"/)[1];
  assert.equal(caddy, `${seite}; frame-ancestors 'none'`);
  for (const r of ["manifest-src 'self'", "worker-src 'self'", "default-src 'none'"]) assert.ok(seite.includes(r), r);
  // Kalender-Adresse: in der installierten App immer offen und kopierbar (Nutzerwunsch 05.12.2026).
  const js = mwText("seite.js");
  assert.ok(js.includes('$("kopie-box").hidden = !app;') && js.includes("const app = alsApp();"));
  // „Kalender abonnieren“ gibt es in der App nicht (Handy-Test Android 05.12.2026: webcal:, neues
  // Fenster und intent: – nichts ging). Dort stattdessen: einmal im Browser abonnieren oder kopieren.
  assert.ok(js.includes('$("webcal").hidden = app;') && js.includes('$("abo-app").hidden = !app;') && js.includes('$("abo-browser").hidden = app;'));
  assert.ok(!/_blank|intent:/.test(js), "keine Umwege mehr, die auf dem Handy nichts tun");
  assert.ok(/id="abo-app"[^>]*hidden/.test(html) && html.includes("Kalenderabo hinzufügen") && html.includes("einmal im Browser"));
  assert.ok(/<b>Tipp:<\/b> Den Kalender am besten vorher hier im Browser abonnieren/.test(html));
  assert.ok(/<label for="kopie-feld">[^<]+<\/label>\s*<input id="kopie-feld" type="text" readonly/.test(html));
  // „Link vergessen“ weist auf dem iPhone auf das App-Symbol hin (dort steckt der Link mit drin).
  assert.ok(/L\.istApple\(navigator\) \? " Hast du die Seite als App/.test(js));
  // Gespeicherte Links lassen sich direkt in der Auswahl entfernen – mit Vorlese-Namen und Rückfrage.
  assert.ok(js.includes("weg.onclick = () => linkVergessen(l.s);") && js.includes('weg.setAttribute("aria-label", `„${name}“ von diesem Handy entfernen`);'));
  assert.ok(/function linkVergessen\(s\) \{[\s\S]*?if \(!confirm\(/.test(js), "nie ohne Rückfrage löschen");
});

// sw.js in einer kleinen Nachbildung laden: self, caches und fetch sind Attrappen.
function swLaden({ netz = "ok" } = {}) {
  const lauscher = {};
  const ablage = new Map();
  const protokoll = { geholt: [], gemerkt: [] };
  const antwort = (text, ok = true) => ({ ok, text, clone() { return this; } });
  const kontext = {
    URL,
    setTimeout,
    console,
    self: {
      registration: { scope: "https://sync.antrag3000.de/mitwirken/" },
      addEventListener: (art, f) => (lauscher[art] = f),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => ({
        match: async (k) => ablage.get(k),
        put: async (k, r) => {
          protokoll.gemerkt.push(k);
          ablage.set(k, r);
        },
      }),
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async (adresse, opt) => {
      protokoll.geholt.push({ adresse, opt });
      if (netz === "aus") throw new TypeError("offline");
      return antwort(`netz:${adresse}`);
    },
  };
  vm.runInNewContext(readFileSync(new URL("sw.js", MW), "utf8") + "\n;globalThis.__HUELLE = HUELLE;", kontext);
  return {
    lauscher,
    ablage,
    protokoll,
    HUELLE: Array.from(kontext.__HUELLE),
    setzeNetz: (n) => (netz = n),
    /** Eine Anfrage durch den fetch-Lauscher schicken -> Antwort oder null (nicht angefasst). */
    async anfrage(url, method = "GET") {
      let p = null;
      lauscher.fetch({ request: { url, method }, respondWith: (x) => (p = x) });
      return p ? await p : null;
    },
  };
}

test("Service Worker: Hülle = genau die Dateien im Ordner, sonst nichts (W3 Schritt 2c)", () => {
  const sw = swLaden();
  const ordner = readdirSync(MW).filter((d) => d !== "sw.js" && d !== "index.html").sort();
  assert.deepEqual(sw.HUELLE.filter((d) => d !== "./").sort(), ordner, "HUELLE in sw.js an den Ordner anpassen");
  assert.ok(sw.HUELLE.includes("./"), "die Seite selbst");
  const quelle = readFileSync(new URL("sw.js", MW), "utf8");
  // Keine Hintergrund-Abfragen, keine Nachrichten an ihn, kein Speicher mit Persönlichem.
  // (Push B2: „push“ und „notificationclick“ sind seit dem Einschalten der Meldungen erlaubt.)
  for (const verboten of [/addEventListener\(\s*["'](sync|periodicsync|message|pushsubscriptionchange)/, /localStorage|indexedDB/, /importScripts|import\s*\(/])
    assert.ok(!verboten.test(quelle), String(verboten));
  // Seite meldet ihn an, ohne Umweg über den Browser-Zwischenspeicher.
  assert.ok(mwText("seite.js").includes('register("sw.js", { scope: "./", updateViaCache: "none" })'));
});

await test("Service Worker: fasst nur die Hülle an – nie Termine, Antworten, Berichte, Kalender", async () => {
  const sw = swLaden();
  const S = "https://sync.antrag3000.de";
  for (const [url, methode] of [
    [`${S}/mitwirken/daten`, "GET"],
    [`${S}/mitwirken/antwort`, "POST"],
    [`${S}/mitwirken/bericht`, "POST"],
    [`${S}/mitwirken/zusage`, "POST"],
    [`${S}/mitwirken/seite.js`, "POST"],
    [`${S}/kalender/${"A".repeat(22)}.ics`, "GET"],
    [`${S}/mitwirken/unbekannt.js`, "GET"],
    [`${S}/mitwirken/sw.js`, "GET"],
    [`${S}/api/dispo-oeffentlich/seite`, "GET"],
    [`https://anderswo.example/mitwirken/seite.js`, "GET"],
  ])
    assert.equal(await sw.anfrage(url, methode), null, `${methode} ${url}`);
  // Die Seite selbst – auch mit ?… – landet immer unter derselben Adresse ohne ? und #.
  for (const url of [`${S}/mitwirken/`, `${S}/mitwirken/index.html`, `${S}/mitwirken/?utm=x`]) assert.ok(await sw.anfrage(url), url);
  assert.ok(await sw.anfrage(`${S}/mitwirken/seite.js?v=2`));
  assert.deepEqual([...new Set(sw.protokoll.gemerkt)].sort(), [`${S}/mitwirken/`, `${S}/mitwirken/seite.js`]);
  for (const { adresse, opt } of sw.protokoll.geholt) {
    assert.ok(!/[?#]/.test(adresse), adresse);
    assert.equal(opt.credentials, "omit");
    assert.equal(opt.headers, undefined, "keine eigenen Kopfzeilen (kein X-Dispo-Link)");
  }
});

await test("Service Worker: mit Netz neueste Fassung, ohne Netz die gemerkte", async () => {
  const sw = swLaden();
  const seite = "https://sync.antrag3000.de/mitwirken/";
  // Erster Besuch mit Netz: vom Server, wird gemerkt.
  assert.equal((await sw.anfrage(seite)).text, `netz:${seite}`);
  // Ohne Netz: die gemerkte Fassung.
  sw.setzeNetz("aus");
  assert.equal((await sw.anfrage(seite)).text, `netz:${seite}`);
  // Nie gemerkt und kein Netz: Fehler wie ohne Helfer (Browser zeigt „offline“).
  await assert.rejects(sw.anfrage("https://sync.antrag3000.de/mitwirken/hpke.js"));
  // Installieren merkt die ganze Hülle auf einmal.
  sw.setzeNetz("ok");
  let warten;
  sw.lauscher.install({ waitUntil: (p) => (warten = p) });
  await warten;
  assert.equal(new Set(sw.protokoll.gemerkt).size, sw.HUELLE.length);
});

// ---- Meldungen aufs Handy (Push B2) ------------------------------------------------

const KZ = createHash("sha256").update(S).digest("hex").slice(0, 16);

test("Meldungen: Arten gleich wie im Server und in sw.js", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_push.rs", import.meta.url), "utf8");
  const arten = rust.match(/pub const ARTEN: \[&str; \d+\] = \[([^\]]*)\]/)[1].split(",").map((x) => x.trim().replace(/"/g, ""));
  assert.deepEqual(Object.keys(L.MELDUNG_TEXT), arten);
  const sw = mwText("sw.js");
  for (const [a, t] of Object.entries(L.MELDUNG_TEXT)) assert.ok(sw.includes(`  ${a}: "${t}",`), a);
  // Kürzel-Länge wie im Server.
  assert.equal(Number(rust.match(/pub const LINK_ZEICHEN: usize = (\d+);/)[1]), 16);
});

await test("Meldungen: Kürzel aus #m= findet den richtigen gemerkten Link", async () => {
  const hex = async (t) => createHash("sha256").update(t).digest("hex");
  const links = { [S]: { s: S, k: K, b: null }, [K]: { s: K, k: null, b: null } };
  assert.equal(L.kuerzelAusFragment(`#m=${KZ}`), KZ);
  for (const f of ["", "#m=", "#m=ABCDEF0123456789", "#m=0123", `#s=${S}`, "#m=0123456789abcdef0"]) assert.equal(L.kuerzelAusFragment(f), null, f);
  assert.equal(await L.linkZumKuerzel(links, KZ, hex), links[S]);
  assert.equal(await L.linkZumKuerzel(links, createHash("sha256").update(K).digest("hex").slice(0, 16), hex), links[K]);
  assert.equal(await L.linkZumKuerzel(links, "0".repeat(16), hex), null);
  assert.equal(await L.linkZumKuerzel(links, "kaputt", hex), null);
  assert.equal(await L.linkZumKuerzel(links, KZ, async () => { throw new Error("kein crypto"); }), null);
});

test("Meldungen: Server-Schlüssel, Abo-Daten, gemerkter Stand", () => {
  const schl = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url");
  assert.ok(L.pushSchluesselOk(schl));
  for (const x of ["", undefined, "A".repeat(87), schl + "=", "kein schlüssel", Buffer.alloc(65, 7).toString("base64url")]) assert.ok(!L.pushSchluesselOk(x), String(x));
  assert.deepEqual([...L.base64urlBytes("AQID_-8")], [1, 2, 3, 255, 239]);
  assert.ok(L.gleicheBytes(L.base64urlBytes(schl).buffer, L.base64urlBytes(schl)));
  assert.ok(!L.gleicheBytes(null, L.base64urlBytes(schl)));
  // „=“ am Ende weg (der Server will base64url ohne Auffüllen).
  assert.deepEqual(L.aboAus({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "BAbc==", auth: "xyz=" } }), { adresse: "https://fcm.googleapis.com/x", p256dh: "BAbc", auth: "xyz" });
  assert.equal(L.aboAus({ endpoint: "http://x", keys: { p256dh: "a", auth: "b" } }), null);
  assert.equal(L.aboAus({ endpoint: "https://x" }), null);
  // Gemerkter Eintrag je Link – kaputtes fällt weg, alte Speicher ohne Feld: aus.
  const roh = { links: { [S]: { s: S, push: { adresse: "https://fcm.googleapis.com/x", am: "2026-12-12T10:00:00Z" } }, [K]: { s: K, push: { adresse: "javascript:1" } } } };
  const sp = L.speicherLesen(JSON.stringify(roh));
  assert.deepEqual(sp.links[S].push, { adresse: "https://fcm.googleapis.com/x", am: "2026-12-12T10:00:00Z" });
  assert.equal(sp.links[K].push, null);
  assert.equal(L.speicherLesen(JSON.stringify({ links: { [S]: { s: S } } })).links[S].push, null);
  // Ein Abo für alle Links: nur beenden, wenn kein anderer Link es braucht.
  assert.ok(L.pushAnderswoAn(sp.links, K));
  assert.ok(!L.pushAnderswoAn(sp.links, S));
  // Einmal am Tag beim Server auffrischen (er kann die Adresse gelöscht haben).
  const jetzt = new Date("2026-12-12T12:00:00Z");
  assert.ok(!L.pushAuffrischen("2026-12-12T08:00:00Z", jetzt));
  assert.ok(L.pushAuffrischen("2026-12-11T11:00:00Z", jetzt));
  for (const x of ["", undefined, "kaputt", "2027-01-01T00:00:00Z"]) assert.ok(L.pushAuffrischen(x, jetzt), String(x));
  for (const [erg, ok] of [[{ status: 204 }, true], [{ fehler: true }, false], [{ status: 404 }, false], [{ status: 422 }, false], [{ status: 429 }, false], [{ status: 500 }, false]])
    assert.equal(L.pushErgebnis(erg, true).ok, ok, JSON.stringify(erg));
});

/** sw.js mit Attrappen für Meldungen laden. */
function swMitMeldungen({ fenster = [] } = {}) {
  const lauscher = {};
  const protokoll = { gezeigt: [], geoeffnet: [], nachricht: [], vorne: 0 };
  const kontext = {
    URL,
    setTimeout,
    console,
    self: {
      registration: { scope: "https://sync.antrag3000.de/mitwirken/", showNotification: async (titel, opt) => protokoll.gezeigt.push({ titel, ...opt }) },
      addEventListener: (art, f) => (lauscher[art] = f),
      clients: {
        claim: async () => {},
        matchAll: async () => fenster.map((url) => ({ url, focus: async () => protokoll.vorne++, postMessage: (m) => protokoll.nachricht.push(m) })),
        openWindow: async (url) => protokoll.geoeffnet.push(url),
      },
    },
    caches: { open: async () => ({}), keys: async () => [] },
    fetch: async () => ({ ok: true }),
  };
  vm.runInNewContext(mwText("sw.js"), kontext);
  const warten = async (art, e) => {
    let p;
    lauscher[art]({ ...e, waitUntil: (x) => (p = x) });
    await p;
  };
  return {
    protokoll,
    push: (inhalt) => warten("push", { data: inhalt === undefined ? null : { json: () => (typeof inhalt === "string" ? JSON.parse(inhalt) : inhalt) } }),
    tippen: (data) => warten("notificationclick", { notification: { data, close: () => {} } }),
  };
}

await test("Meldungen: sw.js zeigt nur Arten aus der festen Liste, nie Text aus der Meldung", async () => {
  const sw = swMitMeldungen();
  await sw.push({ v: 1, link: KZ, arten: ["termin_neu", "anfrage_neu", "termin_neu"], titel: "Die Möwe", ort: "Haupthaus" });
  await sw.push({ v: 1, link: "<b>", arten: ["<img>", "vorschlag_geaendert", "toString"] });
  await sw.push("{kaputt");
  await sw.push(undefined);
  await sw.push({ arten: "termin_neu" });
  const [a, b, c, d, e] = sw.protokoll.gezeigt;
  assert.equal(a.titel, "Dispo 3000");
  assert.equal(a.body, "Neuer Termin · Neue Anfrage – zum Ansehen antippen.");
  assert.equal(JSON.stringify(a.data), JSON.stringify({ link: KZ }));
  assert.equal(a.tag, `dispo-${KZ}`);
  assert.equal(b.body, "Terminvorschlag geändert – zum Ansehen antippen.");
  assert.equal(JSON.stringify(b.data), JSON.stringify({ link: "" }), "kaputtes Kürzel fällt weg");
  // Immer etwas zeigen – sonst nimmt der Browser die Erlaubnis zurück.
  for (const x of [c, d, e]) assert.equal(x.body, "Neues von deiner Disposition – zum Ansehen antippen.");
  assert.equal(sw.protokoll.gezeigt.length, 5);
  const alles = JSON.stringify(sw.protokoll.gezeigt);
  for (const nie of ["Möwe", "Haupthaus", "<b>", "<img>"]) assert.ok(!alles.includes(nie), nie);
});

await test("Meldungen: Antippen öffnet die Seite mit #m= oder holt die offene nach vorn", async () => {
  const B = "https://sync.antrag3000.de/mitwirken/";
  let sw = swMitMeldungen();
  await sw.tippen({ link: KZ });
  assert.deepEqual(sw.protokoll.geoeffnet, [`${B}#m=${KZ}`]);
  sw = swMitMeldungen();
  await sw.tippen({ link: "javascript:alert(1)" });
  await sw.tippen(null);
  assert.deepEqual(sw.protokoll.geoeffnet, [B, B], "ohne gültiges Kürzel nur die Seite");
  sw = swMitMeldungen({ fenster: ["https://anderswo.example/", `${B}#s=${S}`] });
  await sw.tippen({ link: KZ });
  assert.equal(sw.protokoll.vorne, 1);
  assert.equal(JSON.stringify(sw.protokoll.nachricht), JSON.stringify([{ art: "dispo-meldung", link: KZ }]));
  assert.deepEqual(sw.protokoll.geoeffnet, []);
});

test("Meldungen: Seite – Erlaubnis zuerst, Link nur im Kopf, Abmelden vor dem Vergessen", () => {
  const js = mwText("seite.js");
  assert.ok(/async function pushEin\(s, schluessel\) \{\s*\/\/[^\n]*\n\s*let erlaubnis = Notification\.permission;\s*if \(erlaubnis === "default"\) erlaubnis = await Notification\.requestPermission\(\);/.test(js), "requestPermission als erstes await");
  assert.ok(js.includes("userVisibleOnly: true"));
  assert.ok(/fetch\("push", \{[\s\S]*?headers: \{ "X-Dispo-Link": s, "Content-Type": "application\/json" \}[\s\S]*?credentials: "omit"/.test(js));
  assert.ok(/async function linkVergessen\(s\) \{[\s\S]*?pushSenden\(s, \{ an: false[\s\S]*?delete sp\.links\[s\]/.test(js), "erst abmelden, dann vergessen");
  assert.ok(js.includes("push: alt?.push ?? null"), "Neuladen behält „an“");
  const html = mwText("index.html");
  assert.ok(html.includes('<button id="push-knopf" type="button" class="knopf-2" aria-describedby="push-stand">'));
  assert.ok(html.includes("<b>Meldungen aufs Handy</b>"), "Datenschutz-Text");
});

// ---- Terminvorschläge: zu- oder absagen (V3) ---------------------------------------

const FA = "2026-12-20|10:00|14:00|r1";
const VS = { id: "v-1", termin_id: "t-1", art: "probe", titel: "Szene 3", datum: "2026-12-20", von: "10:00", bis: "14:00", hinweis: "", produktion: "Die Möwe", ort: null, frist: "2026-12-12", ansprechperson: "Mia", fassung: FA, antwort: "", frueher: "", gespeichert_am: "" };

test("Vorschläge: nur gültige aus der Antwort, ältere Kopien ohne Feld", () => {
  assert.deepEqual(L.vorschlaegeVon({}), []);
  assert.deepEqual(L.vorschlaegeVon({ vorschlaege: "x" }), []);
  const kaputt = [null, { ...VS, id: "a b" }, { ...VS, datum: "20.12." }, { ...VS, frist: "" }, { ...VS, fassung: 3 }, { ...VS, antwort: "vielleicht" }, { ...VS, frueher: "<b>" }];
  assert.deepEqual(L.vorschlaegeVon({ vorschlaege: [VS, ...kaputt] }), [VS]);
});

test("Vorschläge: Frist-Satz, auch nach der Frist geht antworten", () => {
  assert.equal(L.vorschlagFristText(VS, "2026-12-05"), "Bitte bis Sa 12.12.2026 antworten.");
  assert.equal(L.vorschlagFristText(VS, "2026-12-12"), "Bitte bis Sa 12.12.2026 antworten.");
  assert.match(L.vorschlagFristText(VS, "2026-12-13"), /Frist ist vorbei – antworten geht aber noch/);
});

test("Vorschläge: Zustand – neu, gesendet, geändert, ungesendet", () => {
  assert.deepEqual(L.zusageZustand(VS, null), { gewaehlt: "", zustand: "neu", text: "Noch keine Antwort." });
  const gesendet = L.zusageZustand({ ...VS, antwort: "komme", gespeichert_am: "2026-12-05 09:00:00" }, null);
  assert.equal(gesendet.zustand, "gesendet");
  assert.equal(gesendet.gewaehlt, "komme");
  assert.match(gesendet.text, /„Ich komme“ – gesendet am /);
  const geaendert = L.zusageZustand({ ...VS, frueher: "kann_nicht" }, null);
  assert.equal(geaendert.zustand, "geaendert");
  assert.equal(geaendert.gewaehlt, "", "alte Antwort gilt nicht mehr – nichts gedrückt");
  assert.match(geaendert.text, /Vorher hattest du „Ich kann nicht“ geantwortet – bitte neu antworten/);
  // Ungesendet gewinnt – aber nur zur selben Fassung und wenn anders als gesendet.
  const offen = L.zusageZustand(VS, { wert: "kann_nicht", fassung: FA });
  assert.deepEqual([offen.zustand, offen.gewaehlt], ["offen", "kann_nicht"]);
  assert.equal(L.zusageZustand(VS, { wert: "komme", fassung: "alt" }).zustand, "neu", "verschoben: Entwurf gilt nicht");
  assert.equal(L.zusageZustand({ ...VS, antwort: "komme" }, { wert: "komme", fassung: FA }).zustand, "gesendet");
  const zurueck = L.zusageZustand({ ...VS, antwort: "komme" }, { wert: "", fassung: FA });
  assert.deepEqual([zurueck.zustand, zurueck.gewaehlt], ["offen", ""]);
  assert.match(zurueck.text, /zurücknehmen/);
});

test("Vorschläge: beantwortete nach unten, offene und geänderte oben", () => {
  const g = { ...VS, id: "v-g", antwort: "komme" };
  const t = L.vorschlaegeTeilen([g, VS, { ...VS, id: "v-f", frueher: "komme" }, { ...VS, id: "v-o", antwort: "komme" }], { "v-o": { wert: "kann_nicht", fassung: FA } });
  assert.deepEqual(t.offen.map((v) => v.id), ["v-1", "v-f", "v-o"], "neu, geändert, ungesendet: oben");
  assert.deepEqual(t.erledigt.map((v) => v.id), ["v-g"]);
});

test("Vorschläge: Ungesendetes aufräumen und robust lesen", () => {
  const e = { "v-1": { wert: "komme", fassung: FA }, "v-weg": { wert: "komme", fassung: FA }, "v-2": { wert: "komme", fassung: "alt" } };
  const a = L.zusagenAufraeumen(e, [VS, { ...VS, id: "v-2" }]);
  assert.equal(a.geaendert, true);
  assert.deepEqual(a.eintraege, { "v-1": { wert: "komme", fassung: FA } });
  const ohne = { "v-1": { wert: "komme", fassung: FA } };
  assert.equal(L.zusagenAufraeumen(ohne, [VS]).eintraege, ohne, "nichts geändert: dasselbe Objekt");
  assert.deepEqual(L.zusagenAufraeumen({ "v-1": { wert: "komme", fassung: FA } }, [{ ...VS, antwort: "komme" }]).eintraege, {}, "schon gesendet");
  // Speicher auf dem Handy
  const roh = { links: { [S]: { s: S, zusagen: { "v-1": { wert: "kann_nicht", fassung: FA, extra: 1 }, "a b": { wert: "komme", fassung: FA }, "v-3": { wert: "vielleicht", fassung: FA }, "v-4": { wert: "", fassung: FA } } } } };
  assert.deepEqual(L.speicherLesen(JSON.stringify(roh)).links[S].zusagen, { "v-1": { wert: "kann_nicht", fassung: FA }, "v-4": { wert: "", fassung: FA } });
  assert.deepEqual(L.speicherLesen(JSON.stringify({ links: { [S]: { s: S } } })).links[S].zusagen, {});
});

test("Vorschläge: Sende-Ergebnisse – wann die Antwort auf dem Handy bleibt", () => {
  assert.equal(L.zusageSendeErgebnis({ status: 200 }, "komme").text, "Gesendet. Danke!");
  assert.equal(L.zusageSendeErgebnis({ status: 200 }, "").text, "Antwort zurückgenommen.");
  for (const st of [409, 410, 422]) assert.equal(L.zusageSendeErgebnis({ status: st }).verworfen, true, String(st));
  for (const e of [{ status: 429 }, { fehler: true }, { status: 500 }, { status: 404 }]) assert.ok(!L.zusageSendeErgebnis(e).verworfen, JSON.stringify(e));
  assert.match(L.zusageSendeErgebnis({ fehler: true }).text, /bleibt auf diesem Handy/);
  assert.match(L.zusageSendeErgebnis({ status: 409 }).text, /geändert/);
});

test("Vorschläge: Seite sendet nur Kennung, Fassung und Wert – Schlüssel nur in der Kopfzeile", () => {
  const js = mwText("seite.js");
  assert.ok(js.includes('fetch("zusage"'));
  assert.ok(js.includes("JSON.stringify({ vorschlag_id: v.id, fassung: v.fassung, wert })"));
  assert.ok(js.includes('"X-Dispo-Link": s'));
  assert.ok(!/innerHTML/.test(js), "nur textContent");
  const html = mwText("index.html");
  assert.ok(html.includes('id="vorschlaege"') && html.includes("Terminvorschläge"));
  assert.ok(html.indexOf('id="vorschlaege"') < html.indexOf('id="termine"'), "Vorschläge oben");
  assert.match(html, /„Ich komme“ oder\s+„Ich kann nicht“, ohne Begründung/, "Datenschutz nennt die Antwort");
});

test("Vorschläge: Handy passt zum Server (dispo_vorschlag.rs)", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_vorschlag.rs", import.meta.url), "utf8");
  const felder = (name) => [...rust.match(new RegExp(`struct ${name} \\{([\\s\\S]*?)\\r?\\n\\}`))[1].matchAll(/^\s+(?:pub )?([a-z_]+):/gm)].map((m) => m[1]);
  // Was die Seite sendet = genau, was der Server liest.
  assert.deepEqual(felder("ZusageSenden"), ["vorschlag_id", "fassung", "wert"]);
  // Was der Server zeigt (geaendert_am bleibt beim Server: serde(skip)).
  assert.ok(/#\[serde\(skip\)\]\s+pub geaendert_am/.test(rust));
  const sicht = felder("VorschlagOeffentlich").filter((f) => f !== "geaendert_am");
  assert.deepEqual(sicht.sort(), Object.keys(VS).sort());
  // Gleiche Antwort-Wörter.
  assert.ok(rust.includes(`pub const WERTE: [&str; 2] = ["${L.ZUSAGE_WERTE.join('", "')}"];`));
});

// ---- Räume buchen (R3) -------------------------------------------------------------

const RB_HEUTE = "2027-01-04"; // ein Montag
const frueh = new Date(2027, 0, 4, 7, 0); // vor Beginn der Buchungszeit
const RAUM = {
  id: "sz",
  ort: { spielstaette: "Haupthaus", raum: "Sitzungszimmer", adresse: "Theaterplatz 1" },
  art: "besprechung",
  belegt: [
    { datum: "2027-01-05", von: "10:00", bis: "12:00", rufname: "", eigene: false },
    { datum: "2027-01-05", von: "14:00", bis: "15:00", rufname: "Max", eigene: false },
    { datum: "2027-01-05", von: "20:30", bis: "22:00", rufname: "Lea", eigene: true },
  ],
};
const RB = { format: "dispo-raeume", version: 1, erster_tag: RB_HEUTE, letzter_tag: "2027-03-01", von: "08:00", bis: "22:00", schritt_min: 15, dauer_max_min: 240, offen: 1, offen_max: 3, anlaesse: Object.keys(L.ANLASS_TEXT), raeume: [RAUM] };

test("Räume: Tagesplan mit Lücken, Rufname nur bei Buchungen", () => {
  assert.deepEqual(
    L.tagesPlan(RB, RAUM, "2027-01-05", frueh).map((p) => `${p.zeit} ${p.text}`),
    ["08:00–10:00 frei", "10:00–12:00 belegt", "12:00–14:00 frei", "14:00–15:00 Max", "15:00–20:30 frei", "20:30–22:00 deine Buchung"],
  );
  assert.deepEqual(L.tagesPlan(RB, RAUM, "2027-01-06", frueh), [{ zeit: "08:00–22:00", art: "frei", text: "frei" }]);
  // Ein fester Termin über einer Buchung: beide stehen da, nichts Freies dazwischen erfunden.
  const doppelt = { ...RAUM, belegt: [{ datum: "2027-01-05", von: "09:00", bis: "13:00", rufname: "" }, { datum: "2027-01-05", von: "10:00", bis: "11:00", rufname: "Max" }] };
  assert.deepEqual(L.tagesPlan(RB, doppelt, "2027-01-05", frueh).map((p) => p.zeit), ["08:00–09:00", "09:00–13:00", "10:00–11:00", "13:00–22:00"]);
});

test("Räume: Anfangs- und Endzeiten passen immer in eine Lücke", () => {
  const von = L.vonZeiten(RB, RAUM, "2027-01-05", frueh);
  assert.ok(von.includes("09:45") && !von.includes("10:00") && !von.includes("11:45") && von.includes("12:00") && von.at(-1) === "20:15");
  assert.deepEqual(L.bisZeiten(RB, RAUM, "2027-01-05", "09:30"), ["09:45", "10:00"], "bis zur nächsten Belegung");
  assert.equal(L.bisZeiten(RB, RAUM, "2027-01-05", "15:00").at(-1), "19:00", "höchstens vier Stunden");
  assert.equal(L.bisZeiten(RB, RAUM, "2027-01-06", "21:00").at(-1), "22:00", "Ende der Buchungszeit");
  // Termine beginnen nicht immer auf der Viertelstunde: nie in die Belegung hinein.
  const krumm = { ...RAUM, belegt: [{ datum: "2027-01-05", von: "10:05", bis: "11:50", rufname: "" }] };
  assert.ok(!L.vonZeiten(RB, krumm, "2027-01-05", frueh).some((z) => z >= "10:00" && z < "12:00"));
  assert.equal(L.bisZeiten(RB, krumm, "2027-01-05", "09:00").at(-1), "10:00");
  // Rechenprobe: Jede angebotene Kombination überschneidet sich mit nichts.
  for (const r of [RAUM, krumm])
    for (const v of L.vonZeiten(RB, r, "2027-01-05", frueh)) {
      const bis = L.bisZeiten(RB, r, "2027-01-05", v);
      assert.ok(bis.length, v);
      for (const b of bis) assert.ok(!r.belegt.some((x) => x.von < b && v < x.bis), `${v}–${b}`);
    }
});

test("Räume: heute keine vergangenen Stunden, kurz nach Mitternacht kein „gestern“", () => {
  const leer = { ...RAUM, belegt: [{ datum: RB_HEUTE, von: "08:00", bis: "09:00", rufname: "Max" }] };
  const zehnNach = new Date(2027, 0, 4, 10, 10);
  assert.equal(L.vonZeiten(RB, leer, RB_HEUTE, zehnNach)[0], "10:00", "die laufende Viertelstunde geht noch");
  assert.deepEqual(L.tagesPlan(RB, leer, RB_HEUTE, zehnNach).map((p) => p.zeit), ["10:00–22:00"], "Vorbei ist vorbei");
  assert.deepEqual(L.vonZeiten(RB, leer, RB_HEUTE, new Date(2027, 0, 4, 22, 30)), []);
  assert.deepEqual(L.tagesPlan(RB, leer, RB_HEUTE, new Date(2027, 0, 4, 22, 30)), []);
  // Server noch im alten Tag (UTC): erster_tag ist gestern.
  assert.deepEqual(L.buchTage(RB, "2027-01-05"), { von: "2027-01-05", bis: "2027-03-01" });
  assert.ok(!L.buchTagOk(RB, RB_HEUTE, "2027-01-05") && L.buchTagOk(RB, "2027-03-01", "2027-01-05") && !L.buchTagOk(RB, "2027-03-02", RB_HEUTE) && !L.buchTagOk(RB, "", RB_HEUTE));
});

test("Räume: kaputte Belegung gilt nie als „frei“", () => {
  assert.equal(L.raeumeLesen(RB), RB);
  for (const kaputt of [null, {}, { ...RB, format: "x" }, { ...RB, schritt_min: 0 }, { ...RB, raeume: [{ ...RAUM, belegt: [{ datum: "2027-01-05", von: "25:00", bis: "26:00" }] }] }, { ...RB, raeume: [{ id: "sz" }] }]) assert.equal(L.raeumeLesen(kaputt), null);
});

test("Räume: eigene Buchungen – ab heute, sortiert, robust; ältere Kopien ohne Feld", () => {
  const b = (id, datum, von, zustand = "gebucht") => ({ id, ort: null, datum, von, bis: "23:00", anlass: "sonstiges", zustand });
  const d = { buchungen: [b("c", "2027-01-06", "10:00"), b("a", "2027-01-05", "12:00", "abgesagt"), b("alt", "2027-01-03", "10:00"), b("x", "2027-01-05", "kaputt"), null, b("y", "2027-01-05", "10:00", "?")] };
  assert.deepEqual(L.buchungenVon(d, RB_HEUTE).map((x) => x.id), ["a", "c"]);
  assert.deepEqual(L.buchungenVon({}, RB_HEUTE), []);
  assert.deepEqual(L.buchungenVon(null, RB_HEUTE), []);
  assert.equal(L.buchungZeit({ datum: "2027-01-05", von: "10:00", bis: "11:00" }), "Di 05.01.2027, 10:00–11:00");
  assert.equal(L.raumName(RAUM.ort), "Sitzungszimmer, Haupthaus");
  assert.equal(L.raumName({ raum: "", spielstaette: "Halle Nord", adresse: "Weg 1" }), "Halle Nord");
  assert.equal(L.raumName(null), "Raum nicht mehr im Plan");
  assert.deepEqual([L.dauerText("10:00", "10:45"), L.dauerText("10:00", "11:00"), L.dauerText("10:00", "11:30")], ["45 Min.", "1 Std.", "1 Std. 30 Min."]);
});

test("Räume: was die Person nach dem Buchen und Absagen liest", () => {
  assert.deepEqual(L.buchenErgebnis({ status: 200, daten: { id: "abc" } }, 3), { ok: true, text: "" });
  assert.equal(L.buchenErgebnis({ status: 200, daten: null }, 3).ok, false, "ohne Kennung nicht als gebucht zeigen");
  assert.match(L.buchenErgebnis({ status: 409, daten: { grund: "belegt" } }, 3).text, /inzwischen belegt/);
  assert.match(L.buchenErgebnis({ status: 409, daten: { grund: "zu_viele" } }, 3).text, /schon 3 kommende/);
  for (const st of [409, 410, 422]) assert.equal(L.buchenErgebnis({ status: st }, 3).neu, "zeiten");
  assert.equal(L.buchenErgebnis({ status: 404 }, 3).neu, "seite");
  // Ohne Antwort nie „nicht gebucht“ behaupten.
  for (const e of [{ fehler: true }, { status: 500 }]) assert.ok(!/Nicht gebucht/.test(L.buchenErgebnis(e, 3).text) && /Vielleicht/.test(L.buchenErgebnis(e, 3).text));
  assert.ok(L.absagenErgebnis({ status: 200 }).weg && L.absagenErgebnis({ status: 410 }).weg);
  for (const e of [{ fehler: true }, { status: 429 }, { status: 404 }, { status: 500 }]) assert.equal(L.absagenErgebnis(e).weg, false);
});

test("Räume: Handy passt zum Server (dispo_buchung.rs)", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_buchung.rs", import.meta.url), "utf8");
  const felder = (text) => [...text.matchAll(/^\s+(?:pub )?([a-z_]+):/gm)].map((m) => m[1]);
  const struct = (name) => felder(rust.match(new RegExp(`struct ${name} \\{([\\s\\S]*?)\\r?\\n\\}`))[1]).sort();
  assert.deepEqual(struct("Raeume"), Object.keys(RB).sort());
  assert.deepEqual(struct("RaumOeffentlich"), Object.keys(RAUM).sort());
  assert.deepEqual(struct("Belegt"), Object.keys(RAUM.belegt[0]).sort());
  assert.deepEqual(struct("EigeneBuchung"), ["anlass", "bis", "datum", "id", "ort", "von", "zustand"]);
  assert.deepEqual([...rust.match(/pub const ANLAESSE[^=]*= \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]), Object.keys(L.ANLASS_TEXT));
  assert.deepEqual(L.RAUM_ART_TEXT, Object.fromEntries(RAUM_ARTEN.map((a) => [a.k, a.text])));
  // Gesendet wird genau, was der Server liest (ein Feld mehr = abgelehnt).
  assert.ok(rust.includes("Buchen { raum_id: String, datum: String, von: String, bis: String, anlass: String }") && rust.includes("Absagen { buchung_id: String }"));
  const js = mwText("seite.js");
  assert.ok(js.includes('raumAnfrage("buchung", s, { aktion: "buchen", ...w })') && /const w = \{ raum_id: [^,]+, datum: [^,]+, von: [^,]+, bis: [^,]+, anlass: [^,]+ \};/.test(js));
  assert.ok(js.includes('raumAnfrage("buchung", s, { aktion: "absagen", buchung_id: b.id })'));
});

test("Probenablauf: Handy passt zum Server (dispo_oeffentlich.rs, dispo_ics.rs)", () => {
  const rust = readFileSync(new URL("../../server/api/src/dispo_oeffentlich.rs", import.meta.url), "utf8");
  const felder = (name) => {
    const rumpf = rust.match(new RegExp(`pub struct ${name} \\{([^}]*)\\}`))[1];
    return [...rumpf.matchAll(/(#\[serde\(skip\)\]\s*)?pub (\w+):/g)].filter((m) => !m[1]).map((m) => m[2]);
  };
  assert.deepEqual(felder("AblaufOeffentlich"), ["von", "bis", "folgetag", "ganz", "bloecke"]);
  assert.deepEqual(felder("BlockOeffentlich"), ["art", "von", "bis", "szenen", "inhalt", "hinweis"]);
  const ics = readFileSync(new URL("../../server/api/src/dispo_ics.rs", import.meta.url), "utf8");
  for (const wort of ["Du bist die ganze Probe da", "Deine Anwesenheitszeit", "Probe insgesamt: "]) {
    assert.ok(ics.includes(wort), `Kalender: ${wort}`);
    assert.ok(mwText("logik.js").includes(wort), `Handy: ${wort}`);
  }
  // Texte vom Server nie als HTML.
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(mwText("seite.js")));
});

test("Räume: Rufnamen anderer bleiben nie auf dem Handy, ohne buchbaren Raum passiert nichts", () => {
  const js = mwText("seite.js");
  const teil = js.slice(js.indexOf("// ---- Räume: eigene Buchungen"), js.indexOf("// ---- Meldungen aufs Handy (Push B2)"));
  // Gespeichert wird in diesem Teil nur an einer Stelle: die eigenen Buchungen in der Kopie.
  assert.equal(teil.split("speicherSchreiben(").length - 1, 1);
  assert.ok(/function buchungenInKopie\(s, aendern\) \{[^}]*d\.buchungen = aendern\([^}]*speicherSchreiben\(sp\);\s*\}/.test(teil));
  assert.ok(!/localStorage|caches/.test(teil));
  // Belegung holen: nur beim Aufklappen, nach einer Änderung oder wenn die Karte offen ist.
  assert.ok(teil.includes('const darf = netz === "frisch" && daten.raum_buchen === true;') && teil.includes("if (!darf) raumVergessen();"));
  assert.ok(teil.includes('if (darf && $("raum-buchen").open) raumHolen(link.s);'));
  assert.ok(/zeigeNur\([\s\S]{0,600}raeumeVerstecken\(\);/.test(js), "weg, sobald die Termine weg sind");
  assert.ok(teil.includes("if (nr !== raumAbruf || aktuell?.s !== s) return;"), "Antwort für einen anderen Link verwerfen");
  // Der Helfer merkt sich die Antworten nicht.
  for (const weg of ["raeume", "buchung"]) assert.ok(!mwText("sw.js").includes(`"${weg}"`), "sw.js fasst sie nicht an");
  const html = mwText("index.html");
  assert.match(html, /<section id="raeume"[^>]*hidden>/);
  assert.match(html, /<details id="raum-buchen" hidden>/);
  // Vor dem Buchen steht, was andere sehen (CLAUDE.md „Raumbuchung“).
  assert.ok(html.indexOf("<b>Andere Mitwirkende sehen</b> deinen Rufnamen") > 0 && html.indexOf("<b>Andere Mitwirkende sehen</b>") < html.indexOf('type="submit" class="knopf" aria-describedby="rb-sichtbar"'));
  assert.ok(html.includes("<b>Räume buchen</b>") && !html.includes("nichts über andere"), "Datenschutz-Text");
  // Alte index.html + neues seite.js (schlechter Empfang): Termine müssen trotzdem kommen.
  assert.ok(teil.includes('const raeumeDa = !!$("raeume");') && teil.split("if (!raeumeDa) return;").length === 3 && teil.includes("if (raeumeDa) {\n"));
  for (const d of ["seite.js", "logik.js"]) assert.ok(!/\.at\(/.test(mwText(d)), "ältere iPhones kennen .at() nicht");
  // Kein freies Textfeld in der Karte.
  const karte = html.slice(html.indexOf('<section id="raeume"'), html.indexOf('<section id="termine"'));
  assert.deepEqual([...karte.matchAll(/<(input|textarea)[^>]*>/g)].map((m) => m[0]), ['<input id="rb-tag" type="date" />']);
});

console.log(`  ${n} Tests bestanden.`);
