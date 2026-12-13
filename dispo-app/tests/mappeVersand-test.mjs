// Tests: Gastspiel-Mappe per Mail (H3b) – Empfänger, Text, Vermerk, „seitdem geändert“.
// Start: node tests/mappeVersand-test.mjs
import assert from "node:assert/strict";
import * as v from "../src/lib/versand.js";
import * as vl from "../src/lib/versandListe.js";
import * as gp from "../src/lib/gastspielPdf.js";
import { neueOrganisation } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("Gastspiel-Mappe verschicken");

const HEUTE = "2027-01-11";
const opt = (extra = {}) => ({ entwuerfe: false, abgesagte: true, telefon: false, gastspiel_id: "gx", ...extra });
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00.000Z", "0.2.0");
  const P = (id, rufname, extra = {}) => ({ id, rufname, name: "", abteilungen: ["Ensemble"], kontakt: { email: `${id}@example.org`, telefon: `0170-${id}` }, sperrtermine: [], archiviert: false, ...extra });
  d.personen = [P("lea", "Lea"), P("kim", "Kim"), P("ben", "Ben"), P("ute", "Ute"), P("eva", "Eva"), P("ole", "Ole", { archiviert: true })];
  d.spielstaetten = [{ id: "sp", name: "Halle Nord", adresse: "Nordweg 1", raeume: [], vor_ort: { name: "Tom", telefon: "1", email: "", laden: "Hof", technik: "" } }];
  d.gastspiele = [{ id: "gx", name: "Leipzig, Januar 2027", richtung: "auswaerts", produktion_id: null, spielstaette_id: "sp", kontakt: { name: "Maja Muster", rolle: "Produktion", telefon: "0341", email: "maja@example.net" }, unterkunft: { name: "Hotel Alt", adresse: "", telefon: "", hinweise: "" }, anreise: "Bus 8 Uhr", rider: "16 A", notiz: "GEHEIM", archiviert: false }];
  const T = (id, datum, wer, extra = {}) => ({ id, art: "probe", titel: "", datum, von: "10:00", bis: "14:00", produktion_id: null, raum_id: null, gastspiel_id: "gx", status: "fest", beteiligte: wer.map((person_id) => ({ typ: "person", person_id })), hinweis: "", notiz: "", serie: null, ...extra });
  d.termine = [
    T("a", "2027-01-14", ["lea", "ole"]),
    T("b", "2027-01-15", ["kim"], { art: "vorstellung", abendspielleitung_id: "ute" }),
    T("c", "2027-01-16", ["ben"], { status: "entwurf" }),
    T("d", "2027-01-16", ["eva"], { status: "abgesagt" }),
    T("e", "2027-01-14", ["eva"], { gastspiel_id: null }),
  ];
  return d;
}
const modell = (d, o = opt(), stand = HEUTE) => gp.mappeModell(d, "gx", o, { stand });
async function verm(d, o = opt(), extra = {}) {
  return v.vermerk({ art: "mappe", datum: "2027-01-14", optionen: o, fingerabdruck: await v.fingerabdruckMappe(modell(d, o)), empfaenger: ["lea", "kim"], gastgeber: true, weg: "mail", jetzt: "2027-01-11T08:00:00.000Z", id: "m1", ...extra });
}
const zustand = async (d, x, heute = HEUTE) => (await vl.standVon(d, x, heute)).zustand;

await test("Vorschlag = wer auf der Mappe mitreist: Entwürfe nur mit Häkchen, Abgesagte und Fremde nie", () => {
  const d = beispiel();
  assert.deepEqual(v.vorschlag(d, "mappe", "2027-01-14", opt()).toSorted(), ["kim", "lea", "ute"]);
  assert.deepEqual(v.vorschlag(d, "mappe", "2027-01-14", opt({ entwuerfe: true })).toSorted(), ["ben", "kim", "lea", "ute"]);
  // Alle, die auf dem Blatt unter „Reisendes Team“ stehen (aktive), sind dabei.
  const namen = modell(d).team.map((p) => p.rufname).filter((x) => x !== "Ole");
  const ids = v.vorschlag(d, "mappe", "2027-01-14", opt());
  for (const x of namen) assert.ok(ids.includes(x.toLowerCase()), x);
  assert.deepEqual(v.vorschlag(d, "mappe", "2027-01-14", opt({ gastspiel_id: "weg" })), []);
});

await test("Gastgeber: Adresse streng geprüft, ohne Adresse ein Grund", () => {
  const d = beispiel();
  assert.deepEqual(v.gastgeberFuer(d, opt()), { name: "Maja Muster", email: "maja@example.net" });
  d.gastspiele[0].kontakt.email = "maja@example.net,boese@example.net";
  assert.ok(!v.gastgeberFuer(d, opt()).email && v.gastgeberFuer(d, opt()).grund);
  d.gastspiele[0].kontakt.email = "";
  assert.ok(v.gastgeberFuer(d, opt()).grund.startsWith("keine Mailadresse"));
  assert.equal(v.gastgeberFuer(d, opt({ gastspiel_id: "weg" })), null);
});

await test("Betreff und Text: Name, Zeitraum, „nicht weitergeben“; nie Notiz, Adressen oder der Web-Link-Satz", () => {
  const d = beispiel();
  assert.equal(v.betreffVorschlag(d, "mappe", "2027-01-14", opt()), "Gastspiel-Mappe Leipzig, Januar 2027 – Freie Bühne");
  const t = v.textVorschlag(d, "mappe", "2027-01-14", opt());
  assert.ok(t.includes("(14.01.2027 – 15.01.2027)"), "Zeitraum wie auf der Mappe, ohne Entwurfs-Tag: " + t);
  assert.ok(t.includes("nicht weitergeben") && !t.includes("Entwurf") && !t.includes("Link") && !t.includes("GEHEIM") && !t.includes("@"));
  assert.ok(v.textVorschlag(d, "mappe", "2027-01-14", opt({ entwuerfe: true })).includes("„(Entwurf)“"));
  assert.ok(v.textVorschlag(d, "mappe", "2027-01-14", opt({ entwuerfe: true })).includes("(14.01.2027 – 16.01.2027)"));
});

await test("Vermerk: nur Kennungen und „Gastgeber ja/nein“, Häkchen bleiben erhalten", async () => {
  const d = beispiel();
  const x = await verm(d, opt({ telefon: true }));
  assert.deepEqual(x.optionen, { entwuerfe: false, abgesagte: true, gastspiel_id: "gx", telefon: true });
  assert.equal(x.gastgeber, true);
  const s = JSON.stringify(x);
  for (const nie of ["@", "Maja", "Leipzig", "Hotel", "0170"]) assert.ok(!s.includes(nie), nie);
  assert.ok(v.vermerkZustand(x, null).text.includes("an den Gastgeber und 2 Personen"));
  assert.ok(v.vermerkZustand({ ...x, empfaenger: [] }, null).text.includes("an den Gastgeber –"));
  assert.equal(vl.empfaengerNamen(d, x), "Gastgeber, Kim, Lea");
});

await test("Seitdem geändert: auch wenn NUR Hotel, Anreise, Rider, Kontakt oder Spielstätte anders sind", async () => {
  const d = beispiel();
  const x = await verm(d);
  assert.equal(await zustand(d, x), "vorbereitet");
  assert.equal(await zustand(d, x, "2027-01-13"), "vorbereitet", "morgen dasselbe");
  const mitG = (extra) => ({ ...d, gastspiele: [{ ...d.gastspiele[0], ...extra }] });
  for (const extra of [{ unterkunft: { name: "Hotel Neu" } }, { anreise: "Bus 9 Uhr" }, { rider: "32 A" }, { kontakt: { ...d.gastspiele[0].kontakt, telefon: "0999" } }]) assert.equal(await zustand(mitG(extra), x), "geaendert", JSON.stringify(extra));
  assert.equal(await zustand({ ...d, spielstaetten: [{ ...d.spielstaetten[0], adresse: "Südweg 2" }] }, x), "geaendert");
  assert.equal(await zustand({ ...d, termine: d.termine.map((t) => (t.id === "a" ? { ...t, von: "11:00" } : t)) }, x), "geaendert");
  // Was nicht auf der Mappe steht, ändert nichts.
  assert.equal(await zustand(mitG({ notiz: "anders" }), x), "vorbereitet");
  const telefon = { ...d, personen: d.personen.map((p) => ({ ...p, kontakt: { ...p.kontakt, telefon: "neu" } })) };
  assert.equal(await zustand(telefon, x), "vorbereitet", "Nummern standen nicht drauf");
  assert.equal(await zustand(telefon, await verm(d, opt({ telefon: true }))), "geaendert", "Nummern standen drauf");
});

await test("Liste: je Gastspiel ein Eintrag, auch wenn es sich verschiebt; Titel wie im Betreff", async () => {
  let d = beispiel();
  d = vl.eintragen(d, await verm(d), HEUTE);
  d = vl.verschickt(d, "m1", "2027-01-11T09:00:00.000Z");
  d = vl.eintragen(d, await verm(d, opt(), { id: "m2", datum: "2027-01-20", jetzt: "2027-01-12T08:00:00.000Z" }), HEUTE);
  const z = vl.zuletzt(d);
  assert.deepEqual(z.map((e) => e.vermerk.id), ["m2"]);
  assert.equal(z[0].davor, "2027-01-11T09:00:00.000Z");
  assert.equal(vl.blattTitel(d, z[0].vermerk), "Gastspiel-Mappe Leipzig, Januar 2027");
});

await test("Vorbei richtet sich nach dem Gastspiel von heute; gelöscht oder ohne Termine stürzt nichts ab", async () => {
  const d = beispiel();
  const x = await verm(d);
  assert.equal(vl.vorbei(d, x, "2027-01-16"), false, "letzter nicht abgesagter Tag (Entwurf am 16.)");
  assert.equal(vl.vorbei(d, x, "2027-01-17"), true);
  const spaeter = { ...d, termine: d.termine.map((t) => ({ ...t, datum: "2027-05-01" })) };
  assert.equal(vl.vorbei(spaeter, x, "2027-01-17"), false, "verschoben: wieder aktuell");
  assert.equal(await zustand(spaeter, x, "2027-01-17"), "geaendert");
  const ohneTermine = { ...d, termine: [] };
  assert.equal(vl.vorbei(ohneTermine, x, "2027-06-01"), false, "noch in Planung");
  assert.equal(await zustand(ohneTermine, x, "2027-06-01"), "geaendert");
  const weg = { ...d, termine: [], gastspiele: [] };
  assert.equal(vl.vorbei(weg, x, HEUTE), true);
  assert.equal(await zustand(weg, x), "vorbereitet");
  assert.ok(vl.blattTitel(weg, x).includes("gelöschtes Gastspiel"));
  // Nächstes Jahr noch einmal: Ein Vermerk zu einem verlegten Gastspiel darf nicht wegaufgeräumt werden.
  const jahr = { ...d, versand: [x], termine: d.termine.map((t) => ({ ...t, datum: "2028-06-01" })) };
  assert.equal(vl.eintragen(jahr, { ...x, id: "neu" }, "2028-05-01").versand.length, 2);
});

await test("Neu verschicken: alle vom letzten Mal und das Reiseteam von heute", async () => {
  const d = beispiel();
  const x = await verm(d, opt(), { empfaenger: ["eva"], ohne: ["lea"] });
  assert.deepEqual(vl.wiederAn(d, x).toSorted(), ["eva", "kim", "lea", "ute"]);
});

await test("Wächter: JEDE Angabe der Mappe zählt – außer den hier genannten", async () => {
  // Neues Feld im Modell? Dann gehört es in gastspielPdf.mappeInhalt oder bewusst hierher.
  const egal = new Set(["organisation", "stand", "zeitraum", "anzahl", "entwuerfeFehlen", "mitTelefon", "entwuerfe", "abgesagte", "tage.0.tag", "tage.1.tag", "tage.2.tag"]);
  const d = beispiel();
  Object.assign(d.gastspiele[0].unterkunft, { adresse: "Altweg 3", telefon: "0342", hinweise: "Schlüssel beim Pförtner" });
  Object.assign(d.spielstaetten[0].vor_ort, { email: "tom@example.net", technik: "8 Züge" });
  const m = modell(d, opt({ entwuerfe: true, telefon: true }));
  const pfade = [];
  (function lauf(x, pfad) {
    if (x && typeof x === "object") for (const [k, w] of Object.entries(x)) lauf(w, [...pfad, k]);
    else pfade.push(pfad);
  })(m, []);
  const vorher = await v.fingerabdruckMappe(m);
  const blind = [];
  for (const pfad of pfade) {
    const neu = structuredClone(m);
    const ziel = pfad.slice(0, -1).reduce((o, k) => o[k], neu);
    ziel[pfad.at(-1)] = ziel[pfad.at(-1)] + "§";
    if ((await v.fingerabdruckMappe(neu)) === vorher) blind.push(pfad.join("."));
  }
  assert.ok(pfade.length > 30, "Beispiel zu leer");
  assert.deepEqual(blind.filter((x) => !egal.has(x)), []);
});

await test("Nur an den Gastgeber geht; die Wochenansicht verwechselt die Mappe nicht mit der Dispo", async () => {
  const d = beispiel();
  const x = await verm(d, opt(), { empfaenger: [] });
  assert.deepEqual([x.empfaenger, x.gastgeber], [[], true]);
  const mitMappe = { ...d, versand: [{ ...x, datum: "2027-01-11" }] }; // genau der Montag der Woche
  assert.equal(await vl.wochenStand(mitMappe, "2027-01-11", HEUTE), null);
  assert.equal(v.letzterVermerk(mitMappe.versand, "woche", "2027-01-11"), null);
  assert.equal(v.letzterVermerk(mitMappe.versand, "tag", "2027-01-11"), null);
});

await test("Vertrag: Der Fingerabdruck der Dispo-Blätter ist unverändert", async () => {
  const blatt = { dok: { bloecke: [{ art: "text", text: "egal" }, { art: "tabelle", zeilen: [{ zellen: ["10:00", "Probe"] }, { zellen: ["Mo"], gruppe: true }] }] } };
  const { createHash } = await import("node:crypto");
  assert.equal(await v.fingerabdruck(blatt), createHash("sha256").update('["dispo-blatt-1",[["10:00","Probe"],["Mo"]]]').digest("hex"));
});

console.log(`\n${n} Tests bestanden.`);
