// Inhalt eines Zeitplans – reine Logik ohne Fenster, mit `npm test` prüfbar.
// Speichern, Rückgängig und Textänderungen erledigt blattinhalt.js (Yjs).
//
// Karten (Datenstufe 1, bleibt auf dem Computer):
//   phase: {typ, von, bis, ungefaehr}   text = Name; von und bis gehören beide dazu
// Termine, Personen, Räume (B4b) und Varianten (B4c) kommen als weitere Arten
// dazu. Unbekannte Arten bleiben gespeichert, werden aber nicht gezeigt.
//
// Datum immer als "2027-04-05". Gerechnet wird mit denselben Funktionen wie in
// Dispo 3000 (termine.js), damit beide Programme nie verschieden zählen.
import { datumGueltig } from "../../../dispo-app/src/lib/bestand.js";
import { tagNummer, tagAusNummer, tagPlus, wochentag, WOCHENTAGE } from "../../../dispo-app/src/lib/termine.js";
import { Blattinhalt, textSauber } from "./blattinhalt.js";
import { vorschau } from "./tafel.js";

/** `woche`: Beim Ziehen um ganze Wochen rücken, damit Mo–Fr auch Mo–Fr bleibt. */
export const PHASEN_ARTEN = [
  { wert: "konzept", name: "Konzeption", farbe: "#35536b" },
  { wert: "probe", name: "Proben", farbe: "#b8420f", woche: true },
  { wert: "endprobe", name: "Endproben", farbe: "#8f320a", woche: true },
  { wert: "vorstellung", name: "Vorstellungen", farbe: "#216e4e", woche: true },
  { wert: "anderes", name: "Anderes", farbe: "#5d6d78" },
];
export const phasenArt = (typ) => PHASEN_ARTEN.find((a) => a.wert === typ) ?? PHASEN_ARTEN.at(-1);
export const PHASENNAME_MAX = 120;

/** Gültiger Tag in einem Zeitraum, den man planen kann (beim Tippen im Datumsfeld entstehen Jahre wie 0002). */
export const tagOk = (d) => datumGueltig(d) && d >= "2000-01-01" && d <= "2100-12-31";
export const heuteTag = () => new Date().toLocaleDateString("sv"); // "2026-12-20" nach der Uhr dieses Computers

/** Angaben einer Phase prüfen und begrenzen. Unbekannte Art oder kaputtes Datum -> null. */
export function sauber(k) {
  if (k?.art !== "phase" || !tagOk(k.von) || !tagOk(k.bis) || k.bis < k.von) return null;
  return { art: "phase", text: textSauber(k.text, PHASENNAME_MAX), typ: phasenArt(k.typ).wert, von: k.von, bis: k.bis, ungefaehr: k.ungefaehr === true };
}

/** Eingaben aus dem Fenster prüfen. -> { fehler: {name?, von?, bis?}, phase } */
export function phasePruefen(f) {
  const fehler = {}, name = String(f.text ?? "").replace(/\s+/g, " ").trim();
  if (!name) fehler.name = "Bitte gib der Phase einen Namen.";
  else if (name.length > PHASENNAME_MAX) fehler.name = `Der Name ist zu lang (höchstens ${PHASENNAME_MAX} Zeichen).`;
  if (!tagOk(f.von)) fehler.von = "Bitte wähle den ersten Tag.";
  if (!tagOk(f.bis)) fehler.bis = "Bitte wähle den letzten Tag.";
  else if (!fehler.von && f.bis < f.von) fehler.bis = "Das Ende liegt vor dem Anfang.";
  return { fehler, phase: { text: name, typ: f.typ, von: f.von, bis: f.bis, ungefaehr: !!f.ungefaehr } };
}

/**
 * Neue Lage einer Phase, wenn man sie um `tage` zieht.
 * @param {"mitte" | "von" | "bis"} teil  ganze Phase, nur Anfang oder nur Ende
 */
export function gezogen(p, teil, tage) {
  const raster = teil === "mitte" && phasenArt(p.typ).woche ? 7 : 1;
  const t = Math.round(tage / raster) * raster, a = tagNummer(p.von), b = tagNummer(p.bis);
  const von = tagAusNummer(teil === "von" ? Math.min(a + t, b) : teil === "bis" ? a : a + t);
  const bis = tagAusNummer(teil === "bis" ? Math.max(b + t, a) : teil === "von" ? b : b + t);
  return tagOk(von) && tagOk(bis) ? { von, bis } : { von: p.von, bis: p.bis };
}

export class Zeitplan extends Blattinhalt {
  constructor(inhalt) {
    super(inhalt, sauber);
  }

  /** Alle Phasen, die früheste zuerst. */
  phasen = () => [...this._fertig.values()].sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis) || (a.id < b.id ? -1 : 1));

  /** -> Kennung */
  anlegen = (felder) => this._neu({ ...felder, art: "phase" });

  /** Phase ändern, Name und Zeitraum zusammen sind ein Schritt zurück. */
  setzen(id, { text, ...felder }, weiter = false) {
    this._handlung(() => {
      if (text !== undefined) this.text(id, text, true);
      this.aendern({ [id]: felder }, true);
    }, weiter);
  }

  loeschen(id) {
    this._handlung(() => this._karten.delete(id));
  }

  vorschau() {
    const liste = this.phasen();
    if (!liste.length) return null;
    const start = tagNummer(liste[0].von), q = 400 / Math.max(60, ...liste.map((p) => tagNummer(p.bis) - start));
    return vorschau(liste.map((p, i) => ({ art: "farbe", f: phasenArt(p.typ).farbe, x: (tagNummer(p.von) - start) * q, y: i * 34, b: (tagNummer(p.bis) - tagNummer(p.von) + 1) * q, h: 22 })));
  }
}

// ---- Zeitachse ----
const MONATE = ["Jan.", "Feb.", "März", "April", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
const monatPlus = (jahr, monat, n) => new Date(Date.UTC(jahr, monat - 1 + n, 1)).toISOString().slice(0, 10);

/**
 * Welche Monate die Achse zeigt: vor der ersten Phase einer, nach der letzten
 * zwei (Platz zum Ziehen und für die Beschriftung), mindestens neun.
 * @returns {{von: number, bis: number, monate: {n: number, name: string, jahr: string}[]}} Tagesnummern, `bis` gehört nicht mehr dazu
 */
export function bereich(phasen, heute) {
  const erste = phasen.reduce((m, p) => (p.von < m ? p.von : m), phasen[0]?.von ?? heute);
  const letzte = phasen.reduce((m, p) => (p.bis > m ? p.bis : m), phasen[0]?.bis ?? heute);
  const jahr = Number(erste.slice(0, 4)), monat = Number(erste.slice(5, 7));
  const anzahl = Math.max(9, (Number(letzte.slice(0, 4)) - jahr) * 12 + Number(letzte.slice(5, 7)) - monat + 4);
  const monate = Array.from({ length: anzahl }, (_, i) => {
    const d = monatPlus(jahr, monat, i - 1);
    return { n: tagNummer(d), name: MONATE[Number(d.slice(5, 7)) - 1], jahr: d.slice(0, 4) };
  });
  return { von: monate[0].n, bis: tagNummer(monatPlus(jahr, monat, anzahl - 1)), monate };
}

// ---- Texte ----
const kurz = (d, jahr) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.${jahr ? d.slice(0, 4) : ""}`;
/** "5.4. bis 23.4." / "etwa 20.12.2027 bis 14.1.2028"; `jahr`: immer mit Jahr am Ende */
export function spanne(p, jahr = false) {
  const zwei = p.von.slice(0, 4) !== p.bis.slice(0, 4);
  const bis = kurz(p.bis, zwei || jahr);
  return (p.ungefaehr ? "etwa " : "") + (p.von === p.bis ? bis : `${kurz(p.von, zwei)} bis ${bis}`);
}

/** "3 Wochen" (Mo bis Fr, Sa oder So zählt als ganze Woche), sonst "10 Tage" */
export function dauerText(von, bis) {
  const n = tagNummer(bis) - tagNummer(von) + 1;
  const wochen = n % 7 === 0 ? n / 7 : wochentag(von) === 1 && wochentag(bis) >= 5 ? Math.ceil(n / 7) : 0;
  return wochen ? (wochen === 1 ? "1 Woche" : `${wochen} Wochen`) : n === 1 ? "1 Tag" : `${n} Tage`;
}
/** "Mo 5.4. bis Fr 23.4.: 3 Wochen" – das Datumsfeld selbst zeigt keinen Wochentag. */
export const zeitraumText = (von, bis) => `${WOCHENTAGE[wochentag(von) - 1]} ${kurz(von)} bis ${WOCHENTAGE[wochentag(bis) - 1]} ${kurz(bis)}: ${dauerText(von, bis)}`;

// ---- Vorschlag für eine neue Phase ----
const ERKENNEN = [["endprobe", /endprob|hauptprob|generalprob/i], ["probe", /\bprob(e|en)\b|probenblock|probenwoche/i], ["vorstellung", /vorstellung|premiere|aufführung|gastspiel/i], ["konzept", /konzept|recherche|idee/i]];

/**
 * Ausgefülltes Fenster für eine neue Phase, etwa aus dem Text eines Zettels.
 * Beginnt am Montag nach der letzten Phase. Steht im Text eine Dauer
 * („Endproben im Theaterhaus, 10 Tage“), wird sie genommen, sonst zwei Wochen.
 */
export function vorschlag(text, phasen, heute) {
  const name = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, PHASENNAME_MAX);
  const danach = phasen.reduce((m, p) => (p.bis > m ? p.bis : m), heute);
  const von = tagPlus(danach, 8 - wochentag(danach));
  const [, zahl, einheit] = name.match(/(\d{1,3})\s*(tag|woche|monat)/i) ?? [];
  const n = Math.min(Number(zahl) || 0, 120);
  const tage = !n ? 12 : { t: n, w: n * 7 - 2, m: Math.round(n * 30.4) }[einheit[0].toLowerCase()];
  return { text: name, typ: ERKENNEN.find(([, muster]) => muster.test(name))?.[0] ?? (name ? "anderes" : "probe"), von, bis: tagPlus(von, tage - 1), ungefaehr: true };
}
