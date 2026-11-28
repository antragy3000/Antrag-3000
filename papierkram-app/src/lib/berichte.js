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
//   EUER_<Jahr>.pdf – Einnahmen-Überschuss-Rechnung je Jahr als Ausfüllhilfe
//                     für die Anlage EÜR (P8d; Rechnung in euer.js)
//
// Ehrliche Begriffe: Die Übersicht ist keine EÜR (die steht je Jahr in einer
// eigenen Datei) und kennt keine Kontostände (kein Anfangsbestand) – deshalb
// heißt es dort „Einnahmen und Ausgaben nach Kategorie“ und „Bewegungen je Konto“.
// ============================================================

import { RECHTSFORMEN, UST_ARTEN, kontoName } from "./buchhaltung.js";
import { RICHTUNGEN, jahre, summen, stornoKarte } from "./journal.js";
import { kategorieTitel } from "./kategorien.js";
import { zuordnungsKarte, groesse, ARTEN, belegNummern } from "./belege.js";
import { euro, datumDE, heute } from "./geld.js";
import { euer, euerEintraege, elsterBetrag } from "./euer.js";
import { LEER as LEERE_ANGABEN, JAHRESANGABEN_NAMEN, jahresangabenFuer, jahresangabeLesbar } from "./jahresangaben.js";
import { anlagenJahre, GRUPPEN, ABGANG_ARTEN } from "./anlagen.js";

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
  bloecke.push({ art: "klein", text: "Diese Übersicht ist keine Steuererklärung. Die Einnahmen-Überschuss-Rechnung (EÜR) steht je Jahr in einer eigenen Datei (EUER_<Jahr>.pdf)." });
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

// ---------- EÜR je Jahr (P8d) ----------

/** Hat ein Jahr Jahresangaben (irgendein Feld nicht leer)? */
const mitAngaben = (bh, jahr) => {
  const a = bh.jahresangaben?.[String(jahr)];
  return Boolean(a) && Object.keys(LEERE_ANGABEN).some((k) => a[k] !== undefined && a[k] !== LEERE_ANGABEN[k]);
};

/**
 * Jahre, für die es eine EÜR gibt: mit Buchungen (Zahlungsdatum), Jahresangaben
 * oder AfA. Aufsteigend. AfA allein zählt nur ab dem ersten Papierkram-Jahr
 * (erste Buchung bzw. Anlegen der Buchhaltung) bis zum Jahr von `jetzt`.
 */
export function euerJahre(bh, jetzt = new Date().toISOString()) {
  const gebucht = jahre(bh.journal ?? []);
  const erstes = Math.min(...gebucht, Number(String(bh.angelegt_am ?? jetzt).slice(0, 4)) || Infinity);
  const js = new Set([...gebucht, ...anlagenJahre(bh, erstes, Number(heute(new Date(jetzt)).slice(0, 4)))]);
  for (const j of Object.keys(bh.jahresangaben ?? {})) if (mitAngaben(bh, j)) js.add(Number(j));
  return [...js].filter(Boolean).sort((a, b) => a - b);
}

/**
 * EÜR eines Jahres als Ausfüllhilfe für die Anlage EÜR – derselbe Inhalt wie
 * die Seite „EÜR“ (gleiche Rechnung euer.js, gleiche Einträge euerEintraege).
 * Läuft das Jahr noch (laut `jetzt`), steht oben „vorläufig“.
 */
export function euerDok(bh, jahr, { jetzt }) {
  const e = euer(bh, jahr);
  const bloecke = [];
  const K = (text) => bloecke.push({ art: "klein", text });
  const T = (spalten, zeilen) => bloecke.push({ art: "tabelle", spalten, zeilen });
  const Z = (zellen, extra = {}) => ({ zellen, ...extra });
  const laufend = Number(heute(new Date(jetzt)).slice(0, 4)) <= e.jahr;
  // Kein geprüfter Vordruck für dieses Jahr: Zeilen/Sätze aus einem anderen Jahr – so deutlich wie „vorläufig“.
  const fremd = !e.vordruck.amtlich;
  const titel = `EÜR ${e.jahr}${[laufend && "vorläufig", fremd && `Zeilen aus Vordruck ${e.vordruck.jahr}`].filter(Boolean).map((x) => ` (${x})`).join("")}`;

  bloecke.push({ art: "ueberschrift", text: `Einnahmen-Überschuss-Rechnung ${e.jahr}` });
  bloecke.push({ art: "text", text: `${bh.name || "Buchhaltung"} · ${RECHTSFORMEN[bh.rechtsform]?.titel ?? ""} · Umsatzsteuer: ${UST_ARTEN[bh.ust?.art]?.titel ?? ""}` });
  if (laufend) bloecke.push({ art: "zwischen", text: `Vorläufig – das Jahr ${e.jahr} läuft noch (Stand ${standText(jetzt)})` });
  if (fremd) {
    bloecke.push({ art: "zwischen", text: `Achtung: Zeilen und Pauschalen aus dem Vordruck ${e.vordruck.jahr}` });
    K(`Für ${e.jahr} ist in Papierkram noch kein geprüfter Vordruck hinterlegt. ${e.vordruck.hinweis} Auch die Pauschalen (z. B. je Kilometer oder Homeoffice-Tag) sind die von ${e.vordruck.jahr} – bitte mit der Anleitung ${e.jahr} vergleichen.`);
  }
  K("Ausfüllhilfe für die „Anlage EÜR“: Zeilen und Kennzahlen (Kz) wie auf dem Vordruck, Beträge so, wie ELSTER sie will. " +
    "Es zählt das Datum, an dem das Geld geflossen ist. Maßgeblich ist, was du in ELSTER abgegeben hast – heb dessen Ausdruck mit auf. Papierkram ist keine Steuerberatung.");
  if (e.koerperschaft) K("ACHTUNG, Verein: nur zur Übersicht. Ein gemeinnütziger Verein füllt die Anlage EÜR nur für seinen steuerpflichtigen wirtschaftlichen Geschäftsbetrieb aus – getrennt nach Bereichen. Diese Zahlen bitte nicht so in ELSTER übertragen.");

  const blick = [
    Z(["Einnahmen", betrag(e.summe_einnahmen_cent)]),
    Z(["Ausgaben (abziehbar)", betrag(-e.summe_ausgaben_cent)]),
    Z([e.koerperschaft ? "Überschuss" : e.gewinn_cent >= 0 ? "Gewinn" : "Verlust", betrag(e.gewinn_cent)], { fett: true }),
    Z(["Buchungen in diesem Jahr", String(e.anzahl)]),
  ];
  T([{ titel: "Auf einen Blick", breite: 115 }, { titel: "", breite: 45, rechts: true }], blick);

  // Felder wie auf dem Vordruck
  const was = (z) => [
    z.titel + (z.spalte ? ` – ${z.spalte}` : ""),
    z.vergleich ? "rechnet ELSTER selbst aus – zum Vergleichen" : z.teile.length ? "aus: " + z.teile.map((t) => `${t.titel} (${betrag(t.cent)})`).join(" · ") : "",
    z.schluessel === "bewirtung" && z.spalte === "abziehbar" ? "70 % abziehbar, 30 % nicht (Gesetz)." : "",
    z.schluessel === "arbeitszimmer" && z.spalte === "nicht abziehbar" ? "Deine echten Kosten für das Arbeitszimmer (Anteil an Miete, Nebenkosten, Strom …) – die kennt Papierkram nicht." : "",
    z.minus ? "Wird abgezogen – in ELSTER ohne Minus eintragen." : "",
  ].filter(Boolean).join("\n");
  const eintrag = (z) =>
    z.schluessel === "arbeitszimmer" && z.spalte === "nicht abziehbar" && !z.cent ? "selbst eintragen"
      : z.cent || z.vergleich ? `${elsterBetrag(z.cent)} €` : "leer lassen";
  const SPALTEN = [{ titel: "Zeile", breite: 13, rechts: true }, { titel: "Kz", breite: 13 }, { titel: "Was", breite: 104 }, { titel: "Eintragen", breite: 30, rechts: true }];
  const felder = (ueberschrift, zeilen) => {
    bloecke.push({ art: "zwischen", text: ueberschrift });
    T(SPALTEN, euerEintraege(zeilen).map((z) => Z([String(z.zeile), z.kz ?? "", was(z), eintrag(z)], { fett: z.vergleich })));
  };
  felder("1. Betriebseinnahmen", e.einnahmen);
  felder("2. Betriebsausgaben", e.ausgaben);
  if (!e.koerperschaft) felder("3. Ermittlung des Gewinns", e.gewinn);
  if (e.zusatz) felder("5. Zusätzliche Angaben: Entnahmen und Einlagen", e.zusatz);
  else if (e.jahresangaben) {
    bloecke.push({ art: "zwischen", text: "5. Zusätzliche Angaben: Entnahmen und Einlagen" });
    K("Noch offen: Papierkram rechnet die Zeilen 107 und 108 aus, sobald auf der Seite „EÜR“ die Frage zum Bankkonto beantwortet ist.");
  }

  // Angaben ohne Buchung
  if (e.jahresangaben) {
    const a = jahresangabenFuer(bh, e.jahr);
    const zeilen = Object.keys(LEERE_ANGABEN)
      .filter((k) => k === "geschaeftskonto" || a[k] !== LEERE_ANGABEN[k])
      .map((k) => Z([JAHRESANGABEN_NAMEN[k] ?? k, jahresangabeLesbar(k, a[k])]));
    bloecke.push({ art: "zwischen", text: "Angaben ohne Buchung" });
    K("Auf der Seite „EÜR“ eingetragen; daraus stammen die Pauschalen oben. Nachweise (Kalender, Fahrtenliste, Reisebelege) bitte aufheben.");
    T([{ titel: "Angabe", breite: 115 }, { titel: "Wert", breite: 45, rechts: true }], zeilen);
  }

  // Anlagenverzeichnis und Anlage AVEÜR
  const an = e.anlagen;
  if (an.gueter.length) {
    bloecke.push({ art: "zwischen", text: "Anlage AVEÜR (Anlageverzeichnis)" });
    K("Gehört zur Anlage EÜR und wird in ELSTER mit ihr abgegeben. Leere Felder leer lassen.");
    const zeilen = [];
    for (const g of an.felder) {
      zeilen.push(Z(["", "", g.titel, ""], { fett: true }));
      for (const z of g.zeilen) zeilen.push(Z([String(z.zeile), z.kz, z.titel, z.cent ? `${elsterBetrag(z.cent)} €` : "leer lassen"]));
    }
    if (an.summe_afa_beweglich) {
      const s = an.summe_afa_beweglich;
      zeilen.push(Z([String(s.zeile), s.kz, s.titel, `${elsterBetrag(s.cent)} €`], { fett: true }));
    }
    T(SPALTEN, zeilen);
    bloecke.push({ art: "zwischen", text: `Anlagenverzeichnis ${e.jahr} (Geräte über 800 €)` });
    K("Das laufend zu führende Verzeichnis (§ 4 Abs. 3 Satz 5 EStG): je Gerät Kaufdatum, Kaufpreis, Nutzungsdauer, AfA und Restwert. Linear, im Kaufjahr ab dem Kaufmonat.");
    T([{ titel: "Gerät", breite: 52 }, { titel: "Gekauft", breite: 20 }, { titel: "Kaufpreis", breite: 24, rechts: true }, { titel: "Jahre", breite: 12, rechts: true },
      { titel: `AfA ${e.jahr}`, breite: 26, rechts: true }, { titel: "Restwert", breite: 26, rechts: true }],
      an.gueter.map(({ anlage: a, werte: w, buchung }) => Z([
        [a.bezeichnung, GRUPPEN[a.gruppe]?.titel, buchung ? `Buchung Nr. ${buchung}${buchung !== a.quelle_lfdnr ? ` (korrigiert, vorher Nr. ${a.quelle_lfdnr})` : ""}` : "ohne Buchung in Papierkram",
          a.abgang ? `${ABGANG_ARTEN[a.abgang.art]} am ${datumDE(a.abgang.datum)}${w.abgang ? `, Restwert ${betrag(w.abgang)} in Zeile 39` : ""}` : ""].filter(Boolean).join("\n"),
        datumDE(a.anschaffung), betrag(a.ak_cent), a.sofort ? "1 (ganz)" : String(a.nutzungsdauer), betrag(w.afa), betrag(w.ende),
      ])));
  }

  // Hinweise
  const liste = (ueberschrift, text, buchungen) => {
    bloecke.push({ art: "zwischen", text: ueberschrift });
    K(text);
    T([{ titel: "Nr", breite: 13, rechts: true }, { titel: "Datum", breite: 22 }, { titel: "Was", breite: 95 }, { titel: "Betrag", breite: 30, rechts: true }],
      buchungen.map((x) => Z([String(x.lfdnr), datumDE(x.datum), x.text ?? "", betrag(x.cent)])));
  };
  if (e.anlage.buchungen.length) liste("Geräte über 800 € – noch nicht im Anlagenverzeichnis",
    `Sie zählen oben NICHT in die Ausgaben (${betrag(e.anlage.cent)}): Solche Geräte werden über mehrere Jahre abgesetzt. Bitte auf der Seite „EÜR“ als Anlagegut erfassen – dann rechnet Papierkram die AfA aus.`,
    e.anlage.buchungen);
  if (an.aufgehoben.length) {
    bloecke.push({ art: "zwischen", text: "Anlagegüter zu aufgehobenen Buchungen" });
    K(`Die Buchung zu diesen Anlagegütern wurde aufgehoben (Storno); sie zählen darum nicht mehr: ${an.aufgehoben.map((a) => `${a.bezeichnung} (Buchung Nr. ${a.quelle_lfdnr})`).join(", ")}. Bitte auf der Seite „EÜR“ löschen.`);
  }
  if (e.preis_anders.length) {
    bloecke.push({ art: "zwischen", text: "Kaufpreis im Anlagenverzeichnis anders als in der Buchung" });
    K(`${e.preis_anders.map((x) => `${x.bezeichnung}: im Verzeichnis ${betrag(x.ak_cent)}, Buchung Nr. ${x.lfdnr} ${betrag(Math.abs(x.cent))}`).join("; ")}. Ist das gewollt (z. B. Lieferung dazugerechnet), ist alles gut. Die Buchung selbst zählt nicht als Ausgabe – ist der Kaufpreis im Verzeichnis niedriger, wird der Unterschied nirgends abgesetzt.`);
  }
  if (e.gwg_pruefen.length) liste("Bitte prüfen: Technik über 800 €",
    "Liegt der Preis OHNE Umsatzsteuer (steht auf der Rechnung) über 800 €, gehört sie nicht in Zeile 37, sondern ins Anlagenverzeichnis.", e.gwg_pruefen);
  if (e.zehn_tage.length) liste("Umsatzsteuer Anfang Januar",
    `Zahlungen an das Finanzamt (oder Erstattungen) vom 1. bis 10. Januar gehören ins Vorjahr, wenn sie für das Vorjahr waren und in diesen 10 Tagen fällig waren. Papierkram verschiebt das nicht selbst.`,
    e.zehn_tage.map((z) => ({ ...z, text: `${z.text ?? ""} – ${z.gehoert === "vorjahr" ? `steht in ${e.jahr}, gehört vielleicht zu ${e.jahr - 1}` : `steht in ${e.jahr + 1}, gehört vielleicht noch zu ${e.jahr}`}` })));
  const pruefen = [
    ...e.pruefen.map((p) => `${p.titel} (Zeile ${p.zeile}, ${betrag(p.cent)}): ${p.text}`),
    ...(e.jahresangaben?.hinweise ?? []),
  ];
  if (pruefen.length) {
    bloecke.push({ art: "zwischen", text: "Bitte prüfen" });
    for (const p of pruefen) K("• " + p);
  }

  bloecke.push({ art: "abstand" });
  K("Nicht eingetragen: steuerfreie Stipendien (Zeile 80), Ausgaben-Pauschale für Schreibende oder Nebentätigkeit (Zeile 24), Verpflegung im Ausland; " +
    "beim Anlagenverzeichnis: Auto im Betriebsvermögen, Sammelposten, degressive AfA, Sonderabschreibungen, Gebäude." +
    (e.gesellschaft ? " Bei einer GbR gibt jede:r Beteiligte Homeoffice, Fahrten mit dem privaten Auto, den Weg zum Atelier sowie Entnahmen und Einlagen selbst an (Anlage SE bzw. Feststellungserklärung)." : ""));
  K(`Quelle der Zeilen und Kennzahlen: ${e.vordruck.quelle}${fremd ? ` – das ist der Vordruck ${e.vordruck.jahr}, nicht ${e.jahr}` : ""}.`);
  return { titel, kopfzeile: kopfzeile(bh, titel, jetzt), quer: false, bloecke };
}
