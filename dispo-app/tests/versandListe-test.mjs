// Tests für „Zuletzt verschickt“ (src/lib/versandListe.js). Start: node tests/versandListe-test.mjs
import assert from "node:assert/strict";
import * as l from "../src/lib/versandListe.js";
import * as v from "../src/lib/versand.js";
import * as T from "../src/lib/teamstand.js";
import * as st from "../src/lib/stufen.js";
import { neueOrganisation, normalisieren } from "../src/lib/dispo.js";

let n = 0;
const test = async (titel, fn) => {
  await fn();
  n++;
  console.log("  ✓ " + titel);
};
console.log("versandListe.js");

const HEUTE = "2027-01-11"; // Montag
const FP = "a".repeat(64);
function beispiel() {
  const d = neueOrganisation("Freie Bühne", "2026-11-28T10:00:00.000Z", "0.2.0");
  const P = (id, rufname, extra = {}) => ({ id, rufname, name: "", abteilungen: ["Ensemble"], kontakt: { email: `${id}@example.org`, telefon: "" }, sperrtermine: [], archiviert: false, ...extra });
  d.personen = [P("lea", "Lea"), P("kim", "Kim"), P("ben", "Ben"), P("ole", "Ole", { archiviert: true })];
  d.produktionen = [{ id: "p", titel: "Salz im Wind", besetzung: [{ id: "b1", rolle: "Ina", person_id: "lea" }], gruppen: [], szenen: [{ id: "s1", name: "Hafen", rollen: ["b1"] }] }];
  const termin = (id, datum, extra = {}) => ({ id, art: "probe", titel: "", datum, von: "10:00", bis: "14:00", produktion_id: "p", raum_id: null, status: "fest", beteiligte: [{ typ: "person", person_id: "lea" }], hinweis: "", notiz: "", serie: null, ...extra });
  d.termine = [termin("a", "2027-01-12"), termin("e", "2027-01-13", { status: "entwurf" })];
  d.probeplaene = [{ id: "pp1", termin_id: "a", bloecke: [{ id: "bl1", art: "szenen", von: "10:00", bis: "12:00", szenen: ["s1"], titel: "", personen: [], rollen: [], ganz: false, hinweis: "", notiz: "" }] }];
  return d;
}
const verm = (extra = {}) => v.vermerk({ art: "woche", datum: "2027-01-12", fingerabdruck: FP, empfaenger: ["lea", "ben"], weg: "mail", jetzt: "2027-01-11T08:00:00.000Z", id: "1", ...extra });
async function frisch(d, extra) {
  const x = verm(extra);
  return { ...x, fingerabdruck: await v.fingerabdruck(l.blattHeute(d, x, HEUTE)) };
}

await test("Eintragen, als verschickt markieren, verwerfen – Verschicktes bleibt", () => {
  let d = l.eintragen(beispiel(), verm(), HEUTE);
  assert.equal(d.versand.length, 1);
  assert.equal(l.verwerfen(d, "1").versand.length, 0);
  d = l.verschickt(d, "1", "2027-01-11T09:00:00.000Z");
  assert.equal(d.versand[0].verschickt_am, "2027-01-11T09:00:00.000Z");
  assert.equal(l.verwerfen(d, "1").versand.length, 1, "was rausging, bleibt stehen");
});

await test("Sehr alte Vermerke fliegen beim Eintragen raus", () => {
  const alt = verm({ id: "alt", datum: "2025-12-01" });
  const knapp = verm({ id: "knapp", datum: "2026-01-12" }); // Woche bis 18.01.2026 = 358 Tage
  const d = l.eintragen({ ...beispiel(), versand: [alt, knapp] }, verm(), HEUTE);
  assert.deepEqual(d.versand.map((x) => x.id), ["knapp", "1"]);
});

await test("Zuletzt: je Blatt der jüngste, neueste zuerst; früher Verschicktes steht dabei; Probeplan je Produktion", () => {
  const d = beispiel();
  d.versand = [
    { ...verm({ id: "w1", jetzt: "2027-01-08T08:00:00.000Z" }), verschickt_am: "2027-01-08T08:05:00.000Z" },
    verm({ id: "w2", jetzt: "2027-01-10T08:00:00.000Z" }),
    verm({ id: "t", art: "tag", datum: "2027-01-12", jetzt: "2027-01-11T08:00:00.000Z" }),
    verm({ id: "pA", art: "probeplan", optionen: { abgesagte: true, produktion_id: "p" }, jetzt: "2027-01-09T08:00:00.000Z" }),
    verm({ id: "pB", art: "probeplan", optionen: { abgesagte: true, produktion_id: null }, jetzt: "2027-01-09T09:00:00.000Z" }),
  ];
  const z = l.zuletzt(d);
  assert.deepEqual(z.map((e) => e.vermerk.id), ["t", "w2", "pB", "pA"]);
  assert.equal(z[1].davor, "2027-01-08T08:05:00.000Z");
  assert.equal(z[0].davor, null);
});

await test("Kaputte Einträge stören nie", () => {
  const d = { ...beispiel(), versand: [null, 7, {}, { ...verm(), empfaenger: undefined }, { ...verm(), datum: "2027-99-99" }, { ...verm(), art: "fax" }, verm({ id: "gut" })] };
  assert.deepEqual(l.zuletzt(d).map((e) => e.vermerk.id), ["gut"]);
  assert.deepEqual(l.zuletzt({}), []);
  assert.deepEqual(l.zuletzt(undefined), []);
});

await test("Seitdem geändert: gleich bleibt gleich, auch morgen; Termin verschoben = geändert", async () => {
  const d = beispiel();
  for (const extra of [{ art: "woche" }, { art: "tag" }, { art: "probeplan", optionen: { abgesagte: true, produktion_id: "p" } }]) {
    const x = await frisch(d, extra);
    assert.equal((await l.standVon(d, x, HEUTE)).zustand, "vorbereitet", extra.art);
    assert.equal((await l.standVon(d, x, "2027-01-12")).zustand, "vorbereitet", extra.art + " morgen");
    const anders = { ...d, termine: d.termine.map((t) => (t.id === "a" ? { ...t, von: "11:00" } : t)) };
    assert.equal((await l.standVon(anders, x, HEUTE)).zustand, "geaendert", extra.art);
  }
});

await test("Probeplan: Nur ein Block verschoben = geändert, die Wochendispo bleibt gleich", async () => {
  const d = beispiel();
  const plan = await frisch(d, { art: "probeplan", optionen: { abgesagte: true, produktion_id: "p" } });
  const woche = await frisch(d, {});
  const anders = { ...d, probeplaene: d.probeplaene.map((x) => ({ ...x, bloecke: x.bloecke.map((y) => ({ ...y, bis: "12:30" })) })) };
  assert.equal((await l.standVon(anders, plan, HEUTE)).zustand, "geaendert");
  assert.equal((await l.standVon(anders, woche, HEUTE)).zustand, "vorbereitet");
});

await test("Nur Ort oder nur Hinweis geändert = geändert (im Probeplan stehen sie in der Überschrift der Probe)", async () => {
  const d = beispiel();
  d.spielstaetten = [{ id: "st", name: "Halle Nord", raeume: [{ id: "r1", name: "Probebühne 1" }] }];
  for (const extra of [{}, { art: "tag" }, { art: "probeplan", optionen: { abgesagte: true, produktion_id: "p" } }]) {
    const x = await frisch(d, extra);
    for (const neu of [{ raum_id: "r1" }, { hinweis: "Bitte Probenschuhe mitbringen" }]) {
      const anders = { ...d, termine: d.termine.map((t) => (t.id === "a" ? { ...t, ...neu } : t)) };
      assert.equal((await l.standVon(anders, x, HEUTE)).zustand, "geaendert", `${x.art}: ${Object.keys(neu)}`);
    }
  }
});

await test("Es zählen die Häkchen des Vermerks: geänderter Entwurf nur, wenn Entwürfe mitgingen", async () => {
  const d = beispiel();
  const ohne = await frisch(d, {});
  const mit = await frisch(d, { optionen: { entwuerfe: true, abgesagte: true } });
  const anders = { ...d, termine: d.termine.map((t) => (t.id === "e" ? { ...t, von: "11:00" } : t)) };
  assert.equal((await l.standVon(anders, ohne, HEUTE)).zustand, "vorbereitet");
  assert.equal((await l.standVon(anders, mit, HEUTE)).zustand, "geaendert");
});

await test("Vergangenes meldet kein „geändert“; die laufende Woche schon", async () => {
  const d = beispiel();
  const x = { ...verm(), verschickt_am: "2027-01-11T09:00:00.000Z" }; // FP passt nicht
  assert.equal((await l.standVon(d, x, "2027-01-17")).zustand, "geaendert", "Sonntag zählt noch");
  assert.equal((await l.standVon(d, x, "2027-01-18")).zustand, "verschickt");
});

await test("Wochenkopf: nur die Wochendispo genau dieser Woche", async () => {
  const d = beispiel();
  d.versand = [await frisch(d, {}), verm({ id: "t", art: "tag" })];
  assert.equal((await l.wochenStand(d, "2027-01-11", HEUTE)).zustand, "vorbereitet");
  assert.equal(await l.wochenStand(d, "2027-01-18", HEUTE), null);
});

await test("Titel, Empfänger-Namen und „neu verschicken“", () => {
  const d = beispiel();
  assert.ok(l.blattTitel(d, verm()).startsWith("Wochendispo KW 2 ("));
  assert.ok(!l.blattTitel(d, verm()).includes("Freie Bühne"));
  assert.ok(l.blattTitel(d, verm({ optionen: { entwuerfe: true } })).endsWith("– mit Entwürfen"));
  assert.ok(l.blattTitel(d, verm({ art: "probeplan", optionen: { produktion_id: "p" } })).endsWith("Salz im Wind"));
  assert.ok(l.blattTitel(d, verm({ art: "probeplan", optionen: { produktion_id: "weg" } })).endsWith("gelöschte Produktion"));
  assert.equal(l.empfaengerNamen(d, verm({ empfaenger: ["lea", "ben", "fort"] })), "Ben, Lea, 1 gelöschte Person");
  // Letztes Mal Ben und Ole (archiviert), ohne Adresse Kim – jetzt steht Lea auf dem Blatt.
  assert.deepEqual(l.wiederAn(d, verm({ empfaenger: ["ben", "ole"], ohne: ["kim"] })).toSorted(), ["ben", "kim", "lea"]);
});

await test("Strg+Z nimmt Vermerke nicht zurück; alte Daten ohne Liste gehen auf", () => {
  const vorher = beispiel();
  const jetzt = l.eintragen({ ...vorher, termine: [] }, verm(), HEUTE);
  const r = l.mitAktuellemVersand(vorher, jetzt);
  assert.equal(r.termine.length, 2);
  assert.equal(r.versand.length, 1);
  const alt = beispiel();
  delete alt.versand;
  assert.deepEqual(normalisieren(alt).versand, []);
});

await test("Team-Abgleich lässt die Liste in Ruhe, und sie steht in keinem Paket", () => {
  const a = l.eintragen(beispiel(), verm(), HEUTE);
  const gesendet = (d) => st.ausPaketen(st.stufe3Paket(d), st.stufe2Paket(d));
  const team = gesendet({ ...a, termine: a.termine.map((t) => ({ ...t, von: "09:00" })) });
  const r = T.zusammenfuehren(a, gesendet(a), team, { heute: HEUTE });
  assert.equal(r.daten.termine.find((t) => t.id === "a").von, "09:00", "Abgleich hat gearbeitet");
  assert.deepEqual(r.daten.versand, a.versand);
  for (const p of [st.stufe3Paket(a), st.stufe2Paket(a)]) assert.ok(!JSON.stringify(p).includes(FP) && !("versand" in p));
});

console.log(`\n${n} Tests bestanden.`);
