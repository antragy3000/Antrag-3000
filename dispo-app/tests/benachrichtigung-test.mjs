// Tests für die Benachrichtigungs-Schalter (src/lib/benachrichtigung.js, Push A1).
// Start: npm test
import assert from "node:assert/strict";
import * as bn from "../src/lib/benachrichtigung.js";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = (titel, fn) => {
  fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("benachrichtigung.js");

const JETZT = "2027-01-02T10:00:00.000Z";
const leer = () => neueOrganisation("Freie Bühne", JETZT, "0.1.0");

test("Ohne gespeicherten Stand ist alles an (alte Daten, Sicherungen)", () => {
  const d = leer();
  assert.equal("benachrichtigungen" in d, false);
  for (const a of bn.ARTEN) assert.equal(bn.an(d, a.id), true, a.id);
  assert.equal(bn.an(d, "gibt-es-nicht"), false);
});

test("Umschalten ändert nur die eine Art und gibt neue Daten zurück", () => {
  const d = leer();
  const neu = bn.setzen(d, "berichte", false);
  assert.equal("benachrichtigungen" in d, false, "alte Daten unverändert");
  assert.equal(bn.an(neu, "berichte"), false);
  assert.equal(bn.an(neu, "zusagen"), true);
  assert.equal(bn.an(bn.setzen(neu, "berichte", true), "berichte"), true);
  assert.throws(() => bn.setzen(d, "werbung", true), /gibt es nicht/);
});

test("Normalisieren: Kaputtes heißt „an“, spätere Schlüssel bleiben", () => {
  assert.deepEqual(bn.normalisieren(null), { zusagen: true, anfragen: true, berichte: true });
  assert.deepEqual(bn.normalisieren([false]), { zusagen: true, anfragen: true, berichte: true });
  const b = bn.normalisieren({ zusagen: false, anfragen: "nein", tagesplan: { an: true } });
  assert.equal(b.zusagen, false);
  assert.equal(b.anfragen, true, "nur ausdrückliches false schaltet aus");
  assert.deepEqual(b.tagesplan, { an: true });
});

test("Beim Öffnen (dispo.js normalisieren) bleibt der Stand erhalten", () => {
  const d = bn.setzen(leer(), "anfragen", false);
  const wieder = normalisieren(JSON.parse(JSON.stringify(d)));
  assert.equal(bn.an(wieder, "anfragen"), false);
  assert.equal("benachrichtigungen" in normalisieren(leer()), false, "ohne Umschalten kein neues Feld");
});

test("Wächter: Die Schalter gehen nie mit auf den Server (Stufe 1)", () => {
  const d = bn.setzen(leer(), "zusagen", false);
  for (const paket of [st.stufe3Paket(d), st.stufe2Paket(d), st.geteilterStand(d)]) {
    assert.equal(JSON.stringify(paket).includes("benachrichtigungen"), false);
  }
});

test("Probe-Meldung ist kurz und nennt nichts aus der Planung", () => {
  assert.ok(bn.PROBE.titel.length <= 80 && bn.PROBE.text.length <= 300);
});

// ---- A2: Neues zählen, Sammel-Meldung ----

const mitAntworten = (zusagen, meldungen, eingang) => ({
  ...leer(),
  vorschlaege: [{ id: "vs1", antworten: zusagen }],
  anfragen: [{ id: "an1", meldungen }],
  berichte_eingang: eingang,
});

test("Neues zählen: neue und geänderte Antworten, neue offene Berichte – Gleiches nicht", () => {
  const vorher = mitAntworten({ lea: { wert: "komme", fassung: "f1", geaendert_am: "1" } }, { lea: { antworten: [1], geaendert_am: "1" } }, [{ id: "b1", erledigt: "" }]);
  assert.deepEqual(bn.neuesZaehlen(vorher, vorher), { zusagen: 0, anfragen: 0, berichte: 0 });
  const nachher = mitAntworten(
    { lea: { wert: "kann_nicht", fassung: "f1", geaendert_am: "2" }, max: { wert: "komme", fassung: "f1", geaendert_am: "2" } },
    { lea: { antworten: [1], geaendert_am: "1" }, max: { antworten: [2], geaendert_am: "2" } },
    [{ id: "b1", erledigt: "" }, { id: "b2", erledigt: "" }, { id: "b3", erledigt: "ja" }],
  );
  assert.deepEqual(bn.neuesZaehlen(vorher, nachher), { zusagen: 2, anfragen: 1, berichte: 1 });
  assert.deepEqual(bn.neuesZaehlen(null, null), { zusagen: 0, anfragen: 0, berichte: 0 });
});

test("Sammel-Meldung: eine für alles, Einzahl/Mehrzahl, nur eingeschaltete Arten, ohne Namen", () => {
  const d = leer();
  assert.equal(bn.sammelMeldung(d, { zusagen: 0, anfragen: 0, berichte: 0 }), null);
  const m = bn.sammelMeldung(d, { zusagen: 1, anfragen: 2, berichte: 1 });
  assert.equal(m.titel, "Freie Bühne");
  assert.equal(m.text, "1 neue Zu- oder Absage · 2 neue Antworten auf Anfragen · 1 neuer Abendbericht – im Eingang.");
  assert.equal(m.ziel, "eingang");
  assert.ok(bn.ZIELE.includes(m.ziel));
  assert.equal(bn.sammelMeldung(d, { zusagen: 3, anfragen: 1, berichte: 2 }).text, "3 neue Zu- und Absagen · 1 neue Antwort auf eine Anfrage · 2 neue Abendberichte – im Eingang.");
  const teilweise = bn.setzen(bn.setzen(d, "zusagen", false), "berichte", false);
  assert.equal(bn.sammelMeldung(teilweise, { zusagen: 5, anfragen: 0, berichte: 5 }), null);
  assert.equal(bn.sammelMeldung(teilweise, { zusagen: 5, anfragen: 1, berichte: 5 }).text, "1 neue Antwort auf eine Anfrage – im Eingang.");
  const gross = bn.sammelMeldung({ ...d, name: "X".repeat(200) }, { zusagen: 9999, anfragen: 9999, berichte: 9999 });
  assert.ok(gross.titel.length <= 80 && gross.text.length <= 300, "passt in die Grenzen von Rust");
});

// ---- A3: Erinnerungen an Tages- und Wochenplan ----

// Mi 13.01.2027 (KW 2). Morgen = Do 14.01.; nächste Woche = 18.–24.01. (KW 3).
const MI = "2027-01-13";
const termin = (id, datum, status = "fest") => ({ id, art: "probe", titel: "Geheim", datum, von: "10:00", bis: "12:00", produktion_id: null, raum_id: null, status, beteiligte: [], hinweis: "", notiz: "", serie: null });
const mitTerminen = (...t) => ({ ...leer(), termine: t });

test("Erinnerungen: aus als Standard, gesäuberte Werte", () => {
  const d = leer();
  assert.deepEqual(bn.erinnerung(d, "tagesplan"), { an: false, uhr: "17:00" });
  assert.deepEqual(bn.erinnerung(d, "wochenplan"), { an: false, tag: 4, uhr: "12:00" });
  const kaputt = { ...d, benachrichtigungen: { tagesplan: { an: "ja", uhr: "25:00" }, wochenplan: { an: true, tag: 9, uhr: "7:5" } } };
  assert.deepEqual(bn.erinnerung(kaputt, "tagesplan"), { an: false, uhr: "17:00" });
  assert.deepEqual(bn.erinnerung(kaputt, "wochenplan"), { an: true, tag: 4, uhr: "12:00" });
  assert.throws(() => bn.erinnerung(d, "monatsplan"), /gibt es nicht/);
  assert.throws(() => bn.erinnerungSetzen(d, "tagesplan", { uhr: "abends" }, MI, "09:00"), /Uhrzeit/);
  assert.throws(() => bn.erinnerungSetzen(d, "wochenplan", { tag: 8 }, MI, "09:00"), /Wochentag/);
});

test("Tagesplan: ab der Uhrzeit fällig, nur mit festen Terminen morgen, einmal am Tag, ohne Details", () => {
  let d = bn.erinnerungSetzen(mitTerminen(termin("a", "2027-01-14"), termin("b", "2027-01-14", "entwurf")), "tagesplan", { an: true, uhr: "17:00" }, MI, "09:00");
  assert.deepEqual(bn.faellig(d, MI, "16:59"), []);
  const f = bn.faellig(d, MI, "17:00");
  assert.equal(f.length, 1);
  assert.equal(f[0].art, "tagesplan");
  assert.equal(f[0].ziel, "versand");
  assert.equal(f[0].titel, "Freie Bühne");
  assert.equal(f[0].text, "Erinnerung: Tagesplan für morgen (Do 14.01.2027) prüfen und verschicken – 1 fester Termin.");
  assert.ok(!f[0].text.includes("Geheim"), "kein Titel eines Termins");
  assert.ok(f[0].text.length <= 300);
  d = bn.erinnert(d, ["tagesplan"], MI);
  assert.deepEqual(bn.faellig(d, MI, "18:00"), [], "heute schon erinnert");
  assert.equal(bn.faellig(d, "2027-01-14", "17:30").length, 0, "Fr 15.01. ist leer: keine Erinnerung");
  const nurEntwurf = bn.erinnerungSetzen(mitTerminen(termin("b", "2027-01-14", "entwurf")), "tagesplan", { an: true }, MI, "09:00");
  assert.deepEqual(bn.faellig(nurEntwurf, MI, "17:00"), [], "nur Entwürfe: nichts zu verschicken");
});

test("Tagesplan: nachholen bis 4 Stunden danach, nicht mitten in der Nacht", () => {
  const d = bn.erinnerungSetzen(mitTerminen(termin("a", "2027-01-14")), "tagesplan", { an: true, uhr: "17:00" }, MI, "09:00");
  assert.equal(bn.faellig(d, MI, "21:00").length, 1);
  assert.equal(bn.faellig(d, MI, "21:01").length, 0);
});

test("Einschalten nach der Uhrzeit: erste Erinnerung erst morgen", () => {
  const d = bn.erinnerungSetzen(mitTerminen(termin("a", "2027-01-14"), termin("c", "2027-01-15")), "tagesplan", { an: true, uhr: "17:00" }, MI, "18:00");
  assert.deepEqual(bn.faellig(d, MI, "18:01"), []);
  assert.equal(bn.faellig(d, "2027-01-14", "17:00").length, 1);
});

test("Wochenplan: nur am gewählten Wochentag, für die nächste Woche", () => {
  const d = bn.erinnerungSetzen(mitTerminen(termin("a", "2027-01-18"), termin("b", "2027-01-24"), termin("c", "2027-01-25")), "wochenplan", { an: true, tag: 3, uhr: "12:00" }, "2027-01-11", "09:00");
  assert.deepEqual(bn.faellig(d, "2027-01-12", "12:00"), [], "Dienstag: nicht dran");
  const f = bn.faellig(d, MI, "12:00");
  assert.equal(f.length, 1);
  assert.equal(f[0].text, "Erinnerung: Wochenplan für nächste Woche (KW 3) prüfen und verschicken – 2 feste Termine.");
  const so = bn.erinnerungSetzen(d, "wochenplan", { tag: 7 }, "2027-01-11", "09:00");
  assert.equal(bn.faellig(so, "2027-01-17", "12:00")[0].text, "Erinnerung: Wochenplan für nächste Woche (KW 3) prüfen und verschicken – 2 feste Termine.", "Sonntag: die Woche ab morgen");
});

test("Beides an, beides fällig: zwei Erinnerungen; Vermerk für beide", () => {
  let d = mitTerminen(termin("a", "2027-01-14"), termin("b", "2027-01-19"));
  d = bn.erinnerungSetzen(d, "tagesplan", { an: true, uhr: "12:00" }, "2027-01-11", "09:00");
  d = bn.erinnerungSetzen(d, "wochenplan", { an: true, tag: 3, uhr: "12:00" }, "2027-01-11", "09:00");
  const f = bn.faellig(d, MI, "12:30");
  assert.deepEqual(f.map((x) => x.art), ["tagesplan", "wochenplan"]);
  assert.deepEqual(bn.faellig(bn.erinnert(d, f.map((x) => x.art), MI), MI, "12:31"), []);
  assert.equal(bn.an(d, "zusagen"), true, "die anderen Schalter bleiben");
});

test("Strg+Z nimmt Schalter und Erinnerungen nicht mit zurück", () => {
  const vorher = leer();
  const jetzt = bn.erinnert(bn.setzen(vorher, "berichte", false), ["tagesplan"], MI);
  const zurueck = bn.mitAktuellenBenachrichtigungen({ ...vorher, termine: [] }, jetzt);
  assert.equal(bn.an(zurueck, "berichte"), false);
  assert.equal(zurueck.benachrichtigungen.erinnert.tagesplan, MI);
  assert.equal("benachrichtigungen" in bn.mitAktuellenBenachrichtigungen(jetzt, vorher), false);
});

test("Wächter: Erinnerungs-Einstellungen gehen nie auf den Server", () => {
  const d = bn.erinnert(bn.erinnerungSetzen(mitTerminen(termin("a", "2027-01-14")), "tagesplan", { an: true, uhr: "06:30" }, MI, "05:00"), ["wochenplan"], MI);
  for (const paket of [st.stufe3Paket(d), st.stufe2Paket(d), st.geteilterStand(d)]) {
    const s = JSON.stringify(paket);
    assert.ok(!s.includes("06:30") && !s.includes("erinnert") && !s.includes("benachrichtigungen"));
  }
});

console.log(`  ${n} Tests grün.`);
