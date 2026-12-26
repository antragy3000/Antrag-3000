// Prüft Personen und Räume aus Dispo 3000 (src/lib/dispoLeute.js, Leute.ausDispo). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as dl from "../src/lib/dispoLeute.js";
import { Leute } from "../src/lib/leute.js";

const KID = "ab".repeat(16);
const manifest = (extra = {}) => ({
  format: "dispo3000-leute",
  version: 1,
  kopplung_id: KID,
  erstellt_am: "2026-12-21T18:00:00.000Z",
  personen: [
    { id: "p1", rufname: "Lea", aufgabe: "Bühne, Licht", weg: [{ von: "2027-01-10", bis: "2027-01-12" }] },
    { id: "p2", rufname: "Ben", aufgabe: "", weg: [] },
  ],
  raeume: [{ id: "r1", name: "Theater Nord · Probebühne" }],
  dateien: [],
  ...extra,
});
const liste = (extra) => dl.listePruefen(JSON.stringify(manifest(extra)), KID);

test("gültige Liste wird angenommen", () => {
  const l = liste();
  assert.equal(l.personen.length, 2);
  assert.deepEqual(l.raeume, [{ id: "r1", name: "Theater Nord · Probebühne" }]);
});

test("streng: fremde Felder, Gründe, Kontakte, falsche Kopplung werden abgelehnt", () => {
  const p = manifest().personen[0];
  for (const kaputt of [
    { grund: "Urlaub" },
    { personen: [{ ...p, name: "Lea Müller" }] },
    { personen: [{ ...p, kontakt: { email: "x@y" } }] },
    { personen: [{ ...p, weg: [{ von: "2027-01-10", bis: "2027-01-12", grund: "Urlaub" }] }] },
    { personen: [{ ...p, weg: [{ von: "2027-01-12", bis: "2027-01-10" }] }] },
    { personen: [p, { ...p }] }, // doppelte Kennung
    { personen: [{ ...p, id: "../x" }] },
    { personen: [{ ...p, rufname: " " }] },
    { personen: [{ ...p, rufname: "x".repeat(201) }] },
    { raeume: [{ id: "r1", name: "Saal", notiz: "Schlüssel beim Hausmeister" }] },
    { kopplung_id: "cd".repeat(16) },
    { format: "dispo3000-zahlen" },
    { dateien: [{ groesse: 1 }] },
    { personen: Array.from({ length: dl.PERSONEN_MAX + 1 }, (_, i) => ({ id: `p${i}`, rufname: `P${i}`, aufgabe: "", weg: [] })) },
  ]) {
    assert.throws(() => liste(kaputt), /fehlerhaft/, JSON.stringify(kaputt).slice(0, 80));
  }
  assert.throws(() => liste({ version: 2 }), /neueren/);
  assert.throws(() => dl.listePruefen("kein json", KID), /fehlerhaft/);
});

test("einspielen: neu, nachziehen, verknüpfen, nichts im Strg+Z", () => {
  const l = new Leute();
  const eigeneLea = l.anlegen("person", "lea", { aufgabe: "alt" });
  const eigenerRaum = l.anlegen("raum", "Foyer");
  assert.equal(l.ausDispo(liste()), 3); // Lea verknüpft, Ben und Probebühne neu
  const lea = l.karte(eigeneLea);
  assert.equal(lea.dispo, "p1");
  assert.equal(lea.text, "Lea");
  assert.equal(lea.aufgabe, "Bühne, Licht");
  assert.deepEqual(lea.weg, [{ von: "2027-01-10", bis: "2027-01-12" }]);
  assert.deepEqual(l.personen().map((p) => p.text), ["Ben", "Lea"]);
  assert.deepEqual(l.raeume().map((r) => [r.text, r.dispo ?? null]), [["Foyer", null], ["Theater Nord · Probebühne", "r1"]]);
  assert.equal(l.karte(eigenerRaum).dispo, undefined);
  // Noch einmal dasselbe: nichts ändert sich.
  assert.equal(l.ausDispo(liste()), 0);
  // Strg+Z nimmt nur die eigenen Schritte zurück, nicht den Abgleich.
  l.zurueck();
  l.zurueck();
  assert.deepEqual(l.personen().map((p) => p.text), ["Ben"], "Ben aus Dispo bleibt; das Anlegen der eigenen Lea war ein eigener Schritt");
  assert.deepEqual(l.raeume().map((r) => r.text), ["Theater Nord · Probebühne"]);
  // Der nächste Abgleich bringt Lea aus Dispo zurück.
  assert.equal(l.ausDispo(liste()), 1);
  assert.deepEqual(l.personen().map((p) => [p.text, p.dispo]), [["Ben", "p2"], ["Lea", "p1"]]);
});

test("Änderungen in Dispo kommen an; was dort fehlt, bleibt als eigene Person", () => {
  const l = new Leute();
  l.ausDispo(liste());
  const ben = l.personen().find((p) => p.text === "Ben").id;
  const neu = liste({
    personen: [{ id: "p1", rufname: "Lea M.", aufgabe: "Ton", weg: [] }],
    raeume: [],
  });
  assert.equal(l.ausDispo(neu), 3); // Lea geändert, Ben und Raum entknüpft
  const lea = l.personen().find((p) => p.dispo === "p1");
  assert.deepEqual([lea.text, lea.aufgabe, lea.weg], ["Lea M.", "Ton", []]);
  assert.equal(l.karte(ben).text, "Ben");
  assert.equal(l.karte(ben).dispo, undefined);
  assert.equal(l.raeume()[0].dispo, undefined);
});

test("gleicher Name bei einer anderen Karte bekommt einen Zusatz", () => {
  const l = new Leute();
  l.ausDispo(liste());
  // Dispo hat jetzt zwei verschiedene „Ben“ (z. B. nach Umbenennen).
  const zwei = liste({ personen: [{ id: "p2", rufname: "Ben", aufgabe: "", weg: [] }, { id: "p3", rufname: "Ben", aufgabe: "", weg: [] }] });
  l.ausDispo(zwei);
  assert.deepEqual(l.personen().filter((p) => p.dispo).map((p) => p.text).sort(), ["Ben", "Ben (Dispo)"]);
  assert.equal(l.ausDispo(zwei), 0, "stabil beim nächsten Mal");
});

test("in alle Projekte, archivierte nicht", () => {
  const docs = new Map();
  const leuteVon = (p) => docs.get(p.id) ?? (docs.set(p.id, new Leute()), docs.get(p.id));
  const projekte = [{ id: "a" }, { id: "b" }, { id: "c", archiviert: true }];
  assert.equal(dl.inProjekte(projekte, liste(), leuteVon), 2);
  assert.equal(docs.get("a").personen().length, 2);
  assert.equal(docs.has("c"), false);
  assert.equal(dl.inProjekte(projekte, liste(), leuteVon), 0);
  // Ein kaputtes Projekt hält die anderen nicht auf.
  const kaputt = (p) => (p.id === "a" ? (() => { throw new Error("kaputt"); })() : leuteVon(p));
  assert.equal(dl.inProjekte([{ id: "a" }, { id: "d" }], liste(), kaputt), 1);
});
