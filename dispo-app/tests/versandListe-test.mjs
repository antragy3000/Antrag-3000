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

await test("Auf einem anderen Planungsrechner sieht jedes Blatt gleich aus (S4b): gleicher Fingerabdruck, egal wie die Listen sortiert sind", async () => {
  // Gleiche Uhrzeit, zwei Räume, zwei Häuser, zwei Personen mit demselben Rufnamen: Überall entscheidet sonst die Reihenfolge der Liste.
  const d = beispiel();
  const raum = (id, name) => ({ id, name, kapazitaet: 50, rollstuhl: 2, begleitung: 2, merkmale: ["hoeranlage"], art: "buehne", archiviert: false });
  const haus = (id, name, r) => ({ id, name, adresse: name + "str. 1", raeume: r, barrierefrei: { merkmale: ["wc"], anfahrt: "Bus 5", kontakt: { name: "Kim", telefon: "040", email: "bf@example.org" } }, vor_ort: { name: "Haustechnik", telefon: "041", email: "vo@example.org", technik: "Strom 32A", laden: "Rampe" }, archiviert: false });
  d.spielstaetten = [haus("h2", "Zeche", [raum("r3", "Halle")]), haus("h1", "Altes Werk", [raum("r1", "Saal"), raum("r2", "Studio")])];
  d.personen = [...d.personen, { ...d.personen[0], id: "lea2", rufname: d.personen[0].rufname, kontakt: { email: "", telefon: "0999" } }, { ...d.personen[0], id: "lea3", kontakt: { email: "", telefon: "0111" } }];
  // Alles gefüllt, dazu eine offene Rolle, Entwurf und Abgesagtes: Stünde auf einem Blatt
  // etwas, das nur hier bekannt ist (Stufe 1), fiele es unten auf.
  const voll = { dauer_min: 90, pause_min: 15, inhaltshinweise: [{ id: "i1", art: "sonstiges", text: "Nebel", zeitpunkt: "Anfang" }], ticketlink: "https://example.org/karten", gruppen: [{ id: "gr", name: "Chor", rollen: ["b1", "b2"] }], archiviert: false };
  d.produktionen = [{ ...d.produktionen[0], ...voll }, { ...d.produktionen[0], ...voll, id: "p2", titel: "Anderes Stück" }].map((p) => ({ ...p, besetzung: [...p.besetzung, { id: "b2", art: "rolle", rolle: "Offen", person_id: null }], szenen: [{ id: "s1", name: "Hafen", seiten: "1–5", dauer_min: 10, rollen: ["b1", "b2"] }] }));
  d.gastspiele = [{ id: "gs", name: "Tour", richtung: "wir_reisen", produktion_id: "p", spielstaette_id: "h1", kontakt: { name: "Gastgeberin", rolle: "Leitung", telefon: "042", email: "gast@example.org" }, unterkunft: { name: "Hotel", adresse: "Bahnhofstr. 2", telefon: "043", hinweise: "Zimmer 4" }, anreise: "Zug 8:10", rider: "2 Beamer", notiz: "INTERN", archiviert: false }];
  const beteiligte = [{ typ: "abteilung", abteilung: "Ensemble" }, { typ: "besetzung", produktion_id: "p" }, { typ: "gruppe", produktion_id: "p2", gruppe_id: "gr" }]; // in der Reihenfolge der Personenliste
  const t = (id, art, raum_id, produktion_id, status = "fest") => ({ id, art, titel: ["a", "b"].includes(id) ? "Gleicher Titel" : "T " + id, datum: "2027-01-12", von: "19:00", bis: "21:00", produktion_id, raum_id, status, beteiligte, hinweis: "Hinweis " + id, notiz: "INTERN", barrierefrei: { angebote: ["uebertitel"], sprachen: ["en"], uebertitel: "Englisch", tastfuehrung: "18:30" }, oeffentlich: true, gastspiel_id: "gs", serie: null, abendspielleitung_id: "kim" });
  d.termine = [t("z", "vorstellung", "r3", "p2"), t("a", "vorstellung", "r1", "p"), t("m", "probe", "r2", "p"), t("b", "probe", "r1", "p2"), t("y", "vorstellung", "r2", "p", "entwurf"), t("x", "vorstellung", "r1", "p2", "abgesagt"), t("w", "probe", "r3", "p", "entwurf")];
  d.probeplaene = ["m", "b"].map((id) => ({ id: "pp" + id, termin_id: id, probe_von: "19:00", ganz: [], bloecke: [{ id: "bl" + id, art: "block", von: "19:00", bis: "20:00", szenen: ["s1"], inhalt: "I " + id, beteiligte, hinweis: "Schuhe", notiz: "INTERN" }], freigegeben_am: null, geaendert_am: "2027-01-01T10:00:00.000Z" }));
  const andersrum = Object.fromEntries(Object.entries(d).map(([k, x]) => [k, Array.isArray(x) ? x.toReversed() : x]));
  const arten = [
    verm({ id: "1", art: "tag", datum: "2027-01-12" }),
    verm({ id: "2", art: "woche", datum: "2027-01-11" }),
    verm({ id: "3", art: "probeplan", datum: "2027-01-11", optionen: { produktion_id: null } }),
    verm({ id: "4", art: "mappe", datum: "2027-01-12", optionen: { gastspiel_id: "gs", telefon: true } }),
    verm({ id: "5", art: "spielplan", datum: "2027-01-01", optionen: { bis: "2027-03-31", ohne: [] } }),
  ].flatMap((x) => [x, { ...x, id: x.id + "e", optionen: { ...x.optionen, entwuerfe: true, abgesagte: true } }]);
  const inhalt = JSON.stringify(arten.map((x) => (x.art === "mappe" ? "" : l.blattHeute(d, x, HEUTE).dok)));
  for (const was of ["Hinweis a", "Schuhe", "Hafen", "Offen", "Nebel", "(Entwurf)", "ABGESAGT", "Abendspielleitung: Kim"]) assert.ok(inhalt.includes(was), "Prüfung braucht auf einem Blatt: " + was);
  assert.ok(!inhalt.includes("INTERN"));
  for (const x of arten) assert.equal(await l.fingerabdruckHeute(andersrum, x, HEUTE), await l.fingerabdruckHeute(d, x, HEUTE), x.art);
  // Und so kommt es wirklich beim Team an (ohne Stufe-1-Angaben):
  const dort = T.ausTeam(st.ausPaketen(st.stufe3Paket(d), st.stufe2Paket(d)), "2027-01-02T00:00:00.000Z", "0.3.0").daten;
  for (const x of arten) assert.equal(await l.fingerabdruckHeute(dort, x, HEUTE), await l.fingerabdruckHeute(d, x, HEUTE), x.art + " beim Team");
});

await test("Team-Abgleich ändert an gleichen Vermerken nichts; sie gehen nur verschlossen mit (S4b)", () => {
  const a = l.eintragen(beispiel(), verm(), HEUTE);
  const gesendet = (d) => st.ausPaketen(st.stufe3Paket(d), st.stufe2Paket(d));
  const team = gesendet({ ...a, termine: a.termine.map((t) => ({ ...t, von: "09:00" })) });
  const r = T.zusammenfuehren(a, gesendet(a), team, { heute: HEUTE });
  assert.equal(r.daten.termine.find((t) => t.id === "a").von, "09:00", "Abgleich hat gearbeitet");
  assert.deepEqual(r.daten.versand, a.versand);
  assert.ok(!JSON.stringify(st.stufe3Paket(a)).includes(FP) && !("versand" in st.stufe3Paket(a)), "nie lesbar für den Server");
  assert.deepEqual(st.stufe2Paket(a).versand, a.versand);
});

await test("Rechnername am Vermerk; „Doch nicht verschickt“ nur, wo die Mail vorbereitet wurde", () => {
  const x = verm({ rechner: "Büro" });
  assert.ok(v.vermerkZustand(x, null).text.includes("an 2 Personen (Computer „Büro“)"));
  assert.ok(v.vermerkZustand(v.alsVerschickt(x, "2027-01-11T09:00:00.000Z"), null).text.endsWith("(Computer „Büro“)."));
  assert.ok(!("rechner" in verm()), "ohne Team kein Name");
  const im = (name) => ({ ...beispiel(), team: { geraet_name: name } });
  assert.equal(l.verwerfbar(im("Büro"), x), true);
  assert.equal(l.verwerfbar(im("Laptop"), x), false);
  assert.equal(l.verwerfbar(im("Laptop"), verm()), true, "Vermerk von vor S4b");
  assert.equal(l.verwerfbar(beispiel(), x), true, "ohne Team");
  assert.equal(l.verwerfbar(im("Büro"), v.alsVerschickt(x, "2027-01-11T09:00:00.000Z")), false);
});

console.log(`\n${n} Tests bestanden.`);
