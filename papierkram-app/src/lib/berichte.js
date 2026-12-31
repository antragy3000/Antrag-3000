// ============================================================
// Lesbare Berichte zum Ausdrucken und fürs Archiv (Spezifikation §5):
//   Uebersicht.pdf  – Zusammenfassung: Zahlen je Jahr, Bewegungen je Konto
//   Buchungen.pdf   – alle Buchungen als Tabelle, dazu die Belegliste
//
// Hier entsteht nur der INHALT als einfache Beschreibung (Überschriften,
// Absätze, Tabellen). Das Zeichnen der Seiten macht der Rust-Teil (pdf.rs).
// WARUM getrennt: Der Inhalt lässt sich so ohne PDF testen (stimmen die
// Summen? fehlt eine Buchung?), und Rust bleibt klein.
//
// Ehrliche Begriffe: Es gibt (noch) keine Einnahmen-Überschuss-Rechnung und
// keine Kontostände (kein Anfangsbestand) – deshalb heißt es hier
// „Einnahmen und Ausgaben nach Kategorie“ und „Bewegungen je Konto“.
// ============================================================

import { RECHTSFORMEN, UST_ARTEN, kontoName } from "./buchhaltung.js";
import { RICHTUNGEN, jahre, summen, stornoKarte } from "./journal.js";
import { kategorieTitel } from "./kategorien.js";
import { zuordnungsKarte, groesse, ARTEN, belegNummern } from "./belege.js";
import { euro, datumDE, heute } from "./geld.js";

/** Betrag als Text, der nie zwischen Zahl und € umbricht (geschütztes Leerzeichen). */
const betrag = (cent, vorzeichen = false) => euro(cent, vorzeichen).replace(" €", " €");

/** Wirkung einer Buchung aufs Ergebnis: Einnahme +, Ausgabe −, Umbuchung 0. */
export function wirkung(b) {
  if (b.richtung === "einnahme") return b.betrag_cent;
  if (b.richtung === "ausgabe") return -b.betrag_cent;
  return 0;
}

const standText = (jetzt) => datumDE(heute(new Date(jetzt)));

function kopfzeile(bh, titel, jetzt) {
  return `${bh.name || "Buchhaltung"} · ${titel} · Stand ${standText(jetzt)}`;
}

const HINWEIS_PAPIER = "Ein Ausdruck lässt sich nicht wieder einlesen. Um die Buchhaltung auf einem Computer wiederherzustellen, brauchst du den Archiv-Ordner (z. B. auf dem USB-Stick).";

/** Einnahmen und Ausgaben eines Jahres je Kategorie. -> {einnahmen: [[titel, cent]], ausgaben: [...]} */
export function nachKategorie(journal, jahr) {
  const ein = new Map(), aus = new Map();
  for (const b of journal) {
    if (!String(b.zahlungsdatum ?? "").startsWith(String(jahr))) continue;
    const ziel = b.richtung === "einnahme" ? ein : b.richtung === "ausgabe" ? aus : null;
    if (!ziel) continue;
    const t = b.kategorie ? kategorieTitel(b.kategorie) : "ohne Kategorie";
    ziel.set(t, (ziel.get(t) ?? 0) + b.betrag_cent);
  }
  const liste = (m) => [...m].filter(([, c]) => c !== 0).sort((a, b) => a[0].localeCompare(b[0], "de"));
  return { einnahmen: liste(ein), ausgaben: liste(aus) };
}

/** Geldbewegungen je Konto über alle Jahre. -> [{name, rein, raus}] */
export function kontoBewegungen(bh) {
  const k = new Map((bh.konten ?? []).map((x) => [x.id, { name: kontoName(bh, x.id), rein: 0, raus: 0 }]));
  const buch = (id, cent) => {
    if (!id) return;
    if (!k.has(id)) k.set(id, { name: kontoName(bh, id), rein: 0, raus: 0 });
    const e = k.get(id);
    if (cent >= 0) e.rein += cent; else e.raus += -cent;
  };
  for (const b of bh.journal ?? []) {
    if (b.richtung === "einnahme") buch(b.konto, b.betrag_cent);
    else if (b.richtung === "ausgabe") buch(b.konto, -b.betrag_cent);
    else if (b.richtung === "umbuchung") { buch(b.konto, -b.betrag_cent); buch(b.gegenkonto, b.betrag_cent); }
  }
  return [...k.values()].filter((e) => e.rein || e.raus);
}

/**
 * Übersicht. `kette` = Ergebnis von kettePruefen (optional), `archiv` = Ordnername (optional).
 */
export function uebersichtDok(bh, { jetzt, kette = null, archiv = "" }) {
  const j = bh.journal ?? [];
  const sd = bh.stammdaten ?? {};
  const bloecke = [];
  const T = (spalten, zeilen) => bloecke.push({ art: "tabelle", spalten, zeilen });
  const Z = (zellen, extra = {}) => ({ zellen, ...extra });

  bloecke.push({ art: "ueberschrift", text: "Übersicht" });
  bloecke.push({ art: "text", text: `${bh.name || "Buchhaltung"} · ${RECHTSFORMEN[bh.rechtsform]?.titel ?? ""} · Umsatzsteuer: ${UST_ARTEN[bh.ust?.art]?.titel ?? ""}` });

  const blick = [
    Z(["Stand", standText(jetzt)]),
    Z(["Buchungen", j.length ? `${j.length} (Nr. 1 bis ${j.length})` : "keine"]),
    Z(["Belege", String((bh.belege ?? []).length)]),
  ];
  if (kette) blick.push(Z(["Buchungskette", kette.ok ? "geprüft – keine Buchung wurde verändert" : `FEHLER: ${kette.grund}`]));
  if (j.length) blick.push(Z(["Prüfsumme der letzten Buchung", j.at(-1).hash]));
  if (archiv) blick.push(Z(["Archiv", archiv]));
  T([{ titel: "Auf einen Blick", breite: 45 }, { titel: "", breite: 115 }], blick);

  const sdZeilen = [
    ["Name auf Rechnungen", sd.name], ["Anschrift", [sd.strasse, [sd.plz, sd.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
    ["E-Mail", sd.email], ["Steuernummer", sd.steuernummer], ["USt-IdNr.", sd.ust_id], ["IBAN", sd.iban],
  ].filter(([, w]) => w).map((z) => Z(z));
  if (sdZeilen.length) T([{ titel: "Stammdaten", breite: 45 }, { titel: "", breite: 115 }], sdZeilen);

  for (const jahr of jahre(j)) {
    const s = summen(j, jahr);
    const k = nachKategorie(j, jahr);
    bloecke.push({ art: "zwischen", text: `Jahr ${jahr}` });
    bloecke.push({ art: "klein", text: "Nach Zahlungsdatum. Stornos sind eingerechnet; Umbuchungen zwischen eigenen Konten zählen nicht." });
    const zeilen = [Z(["Einnahmen"], { gruppe: true })];
    for (const [t, c] of k.einnahmen) zeilen.push(Z([t, betrag(c)]));
    zeilen.push(Z(["Summe Einnahmen", betrag(s.einnahmen)], { fett: true }));
    zeilen.push(Z(["Ausgaben"], { gruppe: true }));
    for (const [t, c] of k.ausgaben) zeilen.push(Z([t, betrag(c)]));
    zeilen.push(Z(["Summe Ausgaben", betrag(s.ausgaben)], { fett: true }));
    zeilen.push(Z(["Ergebnis (Einnahmen minus Ausgaben)", betrag(s.ergebnis)], { fett: true }));
    T([{ titel: "Kategorie", breite: 115 }, { titel: "Betrag", breite: 45, rechts: true }], zeilen);
  }

  const kb = kontoBewegungen(bh);
  if (kb.length) {
    bloecke.push({ art: "zwischen", text: "Bewegungen je Konto" });
    bloecke.push({ art: "klein", text: "Alle Jahre zusammen. Das ist kein Kontostand: Was vor der ersten Buchung auf dem Konto war, kennt Papierkram nicht." });
    T([{ titel: "Konto", breite: 55 }, { titel: "Eingänge", breite: 35, rechts: true }, { titel: "Ausgänge", breite: 35, rechts: true }, { titel: "Unterschied", breite: 35, rechts: true }],
      kb.map((e) => Z([e.name, betrag(e.rein), betrag(e.raus), betrag(e.rein - e.raus, true)])));
  }

  bloecke.push({ art: "abstand" });
  bloecke.push({ art: "klein", text: "Diese Übersicht ist keine Steuererklärung und keine Einnahmen-Überschuss-Rechnung (EÜR)." });
  bloecke.push({ art: "klein", text: HINWEIS_PAPIER });
  return { titel: "Übersicht", kopfzeile: kopfzeile(bh, "Übersicht", jetzt), quer: false, bloecke };
}

/** Buchungsliste (Querformat) mit anschließender Belegliste. */
export function buchungslisteDok(bh, { jetzt }) {
  const j = bh.journal ?? [];
  const nummern = belegNummern(bh);
  const karte = zuordnungsKarte(bh);
  const storniertDurch = stornoKarte(j);
  const ersetztDurch = {};
  for (const b of j) if (b.korrektur_von) ersetztDurch[b.korrektur_von] = b.lfdnr;

  const hinweis = (b) => [
    b.storno_von ? `hebt Nr. ${b.storno_von} auf` : "",
    b.korrektur_von ? `ersetzt Nr. ${b.korrektur_von}` : "",
    storniertDurch[b.lfdnr] ? `aufgehoben durch Nr. ${storniertDurch[b.lfdnr]}` : "",
    ersetztDurch[b.lfdnr] ? `ersetzt durch Nr. ${ersetztDurch[b.lfdnr]}` : "",
  ].filter(Boolean).join("; ");

  const bloecke = [
    { art: "ueberschrift", text: "Buchungsliste" },
    { art: "text", text: `${bh.name || "Buchhaltung"} · ${j.length === 1 ? "1 Buchung" : `${j.length} Buchungen`} in der Reihenfolge der Erfassung` },
    { art: "klein", text: "Nichts wird gelöscht: Eine Korrektur steht als Storno (hebt die alte Buchung auf) plus neue Buchung da. Betrag: + mehr Geld, − weniger Geld; Umbuchungen zwischen eigenen Konten ohne Vorzeichen." },
  ];
  if (j.length) {
    bloecke.push({
      art: "tabelle",
      spalten: [
        { titel: "Nr", breite: 11, rechts: true }, { titel: "Bezahlt", breite: 21 }, { titel: "Belegdatum", breite: 21 },
        { titel: "Art", breite: 24 }, { titel: "Was", breite: 58 }, { titel: "Kategorie", breite: 36 },
        { titel: "Konto", breite: 28 }, { titel: "Betrag", breite: 25, rechts: true }, { titel: "Belege", breite: 20 }, { titel: "Hinweis", breite: 33 },
      ],
      zeilen: j.map((b) => ({
        zellen: [
          String(b.lfdnr), datumDE(b.zahlungsdatum), datumDE(b.belegdatum), RICHTUNGEN[b.richtung] ?? b.richtung, b.text ?? "",
          b.kategorie ? kategorieTitel(b.kategorie) : "",
          b.richtung === "umbuchung" ? `${kontoName(bh, b.konto)} → ${kontoName(bh, b.gegenkonto)}` : kontoName(bh, b.konto),
          b.richtung === "umbuchung" ? betrag(b.betrag_cent) : betrag(wirkung(b), true),
          [...(karte[b.lfdnr] ?? [])].map((id) => nummern[id]).sort().join(" "),
          hinweis(b),
        ],
      })),
    });
  }

  const belege = bh.belege ?? [];
  if (belege.length) {
    const zuBuchung = {};
    for (const [lfdnr, ids] of Object.entries(karte)) for (const id of ids) (zuBuchung[id] ??= []).push(Number(lfdnr));
    bloecke.push({ art: "zwischen", text: "Belege" });
    bloecke.push({ art: "klein", text: "Die Dateien liegen im Archiv im Ordner „belege“. Die Prüfsumme zeigt, dass eine Datei unverändert ist." });
    bloecke.push({
      art: "tabelle",
      spalten: [
        { titel: "Beleg", breite: 16 }, { titel: "Datei", breite: 80 }, { titel: "Art", breite: 30 }, { titel: "Größe", breite: 18, rechts: true },
        { titel: "Zu Buchung", breite: 24 }, { titel: "Prüfsumme (SHA-256)", breite: 110 },
      ],
      zeilen: belege.map((b) => ({
        zellen: [
          nummern[b.id], b.name ?? "", b.erechnung ? "E-Rechnung" : ARTEN[b.art] ?? b.art ?? "", groesse(b.groesse ?? 0).replace(" ", " "),
          (zuBuchung[b.id] ?? []).sort((x, y) => x - y).map((n) => `Nr. ${n}`).join(", "), b.sha256,
        ],
      })),
    });
  }
  bloecke.push({ art: "abstand" });
  bloecke.push({ art: "klein", text: HINWEIS_PAPIER });
  return { titel: "Buchungsliste", kopfzeile: kopfzeile(bh, "Buchungsliste", jetzt), quer: true, bloecke };
}
