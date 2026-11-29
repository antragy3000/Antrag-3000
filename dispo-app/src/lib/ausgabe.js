// Tages- und Wochendispo als PDF (Etappe D1f).
//
// Wofür: Aushang und Mail an alle (Konzept, „Ausgaben“). Das Blatt geht also
// an MITWIRKENDE – darum gilt eine POSITIV-LISTE: Aufs Papier kommt nur, was
// hier ausdrücklich steht:
//   Datum, Zeit, Art, Produktion, Titel, Raum · Spielstätte, Rufnamen der
//   Beteiligten, noch offene Rollen, Hinweis für Mitwirkende, Status
//   (abgesagt / Entwurf als Wort).
// NIE: interne Notiz, Warnungen und ihre Texte, Sperrtermine und
// Abwesenheitsgründe, „bewusst so“-Begründungen, Kontaktdaten, volle Namen.
// Ein neues Feld erscheint also nicht „aus Versehen“ auf dem Aushang.
//
// Standard: nur feste Termine (Entwürfe sehen nur die Planenden) und
// abgesagte als „ABGESAGT“ (wer den alten Plan kennt, soll es merken).
// Das PDF zeichnet Rust (pdf.rs, geteilt mit Papierkram 3000).
import { datumDeutsch } from "./bestand.js";
import * as t from "./termine.js";
import { wocheTage, kalenderwoche, wochenTitel, tagLang } from "./plan.js";

export const OPTIONEN_STANDARD = { entwuerfe: false, abgesagte: true };

// Spaltenbreiten sind Verhältnisse (pdf.rs rechnet sie auf die Seite um).
const SPALTEN = [
  { titel: "Zeit", breite: 15 },
  { titel: "Was", breite: 30 },
  { titel: "Ort", breite: 24 },
  { titel: "Wer", breite: 34 },
  { titel: "Hinweis", breite: 30 },
];

/** Welche Termine aufs Blatt dürfen. */
export function termineFuer(daten, von, bis, { entwuerfe, abgesagte } = OPTIONEN_STANDARD) {
  return t
    .sortiert(daten.termine)
    .filter((x) => x.datum >= von && x.datum <= bis)
    .filter((x) => x.status === "fest" || (entwuerfe && x.status === "entwurf") || (abgesagte && x.status === "abgesagt"));
}

/** Eine Tabellenzeile – NUR die freigegebenen Felder. */
// mitTag: In der Wochendispo steht der Wochentag mit in der Zeit-Spalte –
// bricht ein Tag über die Seite um, weiß man auch oben auf Seite 2, welcher
// Tag gemeint ist (die Tages-Zwischenzeile wiederholt sich dort nicht).
export function terminZeile(daten, x, mitTag = false) {
  const prod = daten.produktionen.find((p) => p.id === x.produktion_id);
  const marke = x.status === "abgesagt" ? "ABGESAGT – " : x.status === "entwurf" ? "(Entwurf) " : "";
  const leitung = t.abendspielleitungName(daten, x);
  const was = [`${marke}${t.artText(x.art)}${prod ? ` · ${prod.titel}` : ""}`, x.titel, leitung ? `Abendspielleitung: ${leitung}` : ""].filter(Boolean).join("\n");
  const wer = t.beteiligteAufloesen(daten, x.beteiligte);
  // Offene Rollen der eigenen Produktion ohne den (schon genannten) Titel.
  const offen = wer.offen.map((o) => (prod ? o.replace(` („${prod.titel}“)`, "") : o));
  const werText = [wer.personen.map((p) => p.rufname).join(", "), offen.length ? `noch offen: ${offen.join(", ")}` : ""]
    .filter(Boolean)
    .join("\n");
  const zeit = (mitTag ? `${t.WOCHENTAGE[t.wochentag(x.datum) - 1]} ` : "") + t.zeitText(x);
  return { zellen: [zeit, was, t.raumText(daten, x.raum_id) || "–", werText || "–", x.hinweis || ""] };
}

// Kleine Zeile unter dem Titel: erklärt, was auf dem Blatt steht. Steht
// OBEN, damit sie nicht allein auf eine neue Seite rutscht.
const hinweisZeile = ({ entwuerfe, abgesagte }, stand) =>
  [
    `Stand: ${datumDeutsch(stand)}.`,
    entwuerfe ? "Feste Termine und Entwürfe („(Entwurf)“ = noch nicht fest)." : "Nur feste Termine.",
    abgesagte ? "ABGESAGT = fällt aus." : "",
    "Änderungen vorbehalten.",
  ]
    .filter(Boolean)
    .join(" ");

/** Tagesdispo: ein Tag, Hochformat. -> { dok, name, anzahl } */
export function tagesDispo(daten, datum, optionen = OPTIONEN_STANDARD, { stand }) {
  const termine = termineFuer(daten, datum, datum, optionen);
  const bloecke = [
    { art: "ueberschrift", text: `Tagesdispo – ${tagLang(datum)}` },
    { art: "text", text: daten.name },
    { art: "klein", text: hinweisZeile(optionen, stand) },
    { art: "abstand" },
  ];
  if (termine.length) bloecke.push({ art: "tabelle", spalten: SPALTEN, zeilen: termine.map((x) => terminZeile(daten, x)) });
  else bloecke.push({ art: "text", text: "An diesem Tag ist nichts geplant." });
  return {
    dok: { titel: `Tagesdispo ${datumDeutsch(datum)}`, kopfzeile: `${daten.name} · Tagesdispo ${datumDeutsch(datum)} · Stand ${datumDeutsch(stand)}`, quer: false, bloecke },
    name: `Tagesdispo ${datum} ${daten.name}`,
    anzahl: termine.length,
  };
}

/** Wochendispo: Montag bis Sonntag, Querformat, je Tag eine Zwischenzeile. */
export function wochenDispo(daten, start, optionen = OPTIONEN_STANDARD, { stand }) {
  const tage = wocheTage(start);
  const termine = termineFuer(daten, tage[0], tage[6], optionen);
  const kw = kalenderwoche(start);
  const zeilen = [];
  for (const d of tage) {
    zeilen.push({ zellen: [tagLang(d)], gruppe: true });
    const amTag = termine.filter((x) => x.datum === d);
    if (amTag.length) zeilen.push(...amTag.map((x) => terminZeile(daten, x, true)));
    else zeilen.push({ zellen: ["", "nichts geplant", "", "", ""] });
  }
  // Das Kalenderjahr der KW ist das Jahr ihres Donnerstags.
  const kwJahr = t.tagPlus(start, 3).slice(0, 4);
  return {
    dok: {
      titel: `Wochendispo KW ${kw}`,
      kopfzeile: `${daten.name} · Wochendispo KW ${kw} (${wochenTitel(start)}) · Stand ${datumDeutsch(stand)}`,
      quer: true,
      bloecke: [
        { art: "ueberschrift", text: `Wochendispo KW ${kw} – ${wochenTitel(start)}` },
        { art: "text", text: daten.name },
        { art: "klein", text: hinweisZeile(optionen, stand) },
        { art: "abstand" },
        { art: "tabelle", spalten: SPALTEN, zeilen },
      ],
    },
    name: `Wochendispo ${kwJahr}-KW${String(kw).padStart(2, "0")} ${daten.name}`,
    anzahl: termine.length,
  };
}
