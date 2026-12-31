// Inhalt eines Zeitplans – reine Logik ohne Fenster, mit `npm test` prüfbar.
// Speichern, Rückgängig und Textänderungen erledigt blattinhalt.js (Yjs).
//
// Karten (Datenstufe 1, bleibt auf dem Computer):
//   phase:  {typ, von, bis, ungefaehr}             text = Name; von und bis gehören beide dazu
//   termin: {typ, datum, von, bis, raum, wer, serie} text = Titel; raum und wer sind Kennungen (leute.js)
//   serie:  {vorlage, muster, ausnahmen}            wie in Dispo 3000, siehe planung.js
//   quittung: {schluessel, grund, wert, am}         eine Warnung, als „bewusst so“ bestätigt (konflikte.js)
//   variante: {nr, dafuer, dagegen}                 text = Name; eine ganze Fassung des Zeitplans (B4c)
// Unbekannte Arten bleiben gespeichert, werden aber nicht gezeigt.
//
// VARIANTEN: Phasen, Termine, Serien und Bestätigungen tragen `v`, die
// Kennung ihrer Variante. Solange es keine Variante gibt, fehlt `v` und alles
// gehört zur einzigen Fassung. Die erste Kopie macht aus dem Bisherigen
// Variante A. Eine unbekannte `v` zählt zur ersten Variante, so geht nie etwas
// verloren. Personen und Räume gelten für alle Varianten (leute.js).
//
// Datum immer als "2027-04-05". Gerechnet wird mit denselben Funktionen wie in
// Dispo 3000 (termine.js), damit beide Programme nie verschieden zählen.
import { TERMIN_ARTEN, musterPruefen, tagNummer, tagAusNummer, tagPlus, wochentag, zeitGueltig, WOCHENTAGE } from "../../../dispo-app/src/lib/termine.js";
import { Blattinhalt, textSauber } from "./blattinhalt.js";
import { neueId } from "./kennung.js";
import { phaseVon, serieAusDispo, serieZuDispo, terminAusDispo, terminZuDispo, termineSchieben } from "./planung.js";
import { tagOk } from "./tage.js";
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

const kennung = (v) => typeof v === "string" && /^[a-z0-9]{16}$/.test(v);

/** Felder, die eine Variante hat (Name, Dafür, Dagegen), und die Arten, die zu einer Variante gehören. */
export const VARIANTE_TEXT_MAX = 600;
const TEILE = new Set(["phase", "termin", "serie", "quittung"]);
/** `v` übernehmen, wenn es eine Kennung ist; sonst fehlt das Feld (wie vor den Varianten). */
const mitV = (roh, k) => (k && kennung(roh?.v) ? { ...k, v: roh.v } : k);

/** Was ein Termin und die Vorlage einer Serie gemeinsam haben, oder null. */
function terminKern(k) {
  if (!TERMIN_ARTEN.some((a) => a.wert === k?.typ) || !zeitGueltig(k.von) || !zeitGueltig(k.bis) || k.von === k.bis) return null;
  return { typ: k.typ, text: textSauber(k.text, PHASENNAME_MAX), von: k.von, bis: k.bis, raum: kennung(k.raum) ? k.raum : "", wer: [...new Set((Array.isArray(k.wer) ? k.wer : []).filter(kennung))].slice(0, 300) };
}

/** Angaben einer Karte prüfen und begrenzen. Unbekannte Art oder kaputtes Datum -> null. */
export function sauber(k) {
  if (k?.art === "variante") return { art: "variante", text: textSauber(k.text, PHASENNAME_MAX), nr: Number.isInteger(k.nr) && k.nr >= 0 ? k.nr : 0, dafuer: textSauber(k.dafuer, VARIANTE_TEXT_MAX), dagegen: textSauber(k.dagegen, VARIANTE_TEXT_MAX) };
  return mitV(k, teil(k));
}
function teil(k) {
  if (k?.art === "termin") {
    const kern = terminKern(k);
    const serie = kennung(k.serie?.id) && tagOk(k.serie.tag) ? { id: k.serie.id, tag: k.serie.tag } : null;
    return kern && tagOk(k.datum) ? { art: "termin", ...kern, datum: k.datum, serie } : null;
  }
  if (k?.art === "serie") {
    const vorlage = terminKern(k.vorlage), { fehler, wert } = musterPruefen(k.muster);
    return vorlage && !Object.keys(fehler).length ? { art: "serie", text: "", vorlage, muster: wert, ausnahmen: (Array.isArray(k.ausnahmen) ? k.ausnahmen : []).filter(tagOk) } : null;
  }
  if (k?.art === "quittung") {
    const schluessel = textSauber(k.schluessel, 600);
    return schluessel && Number.isFinite(k.wert) ? { art: "quittung", text: "", schluessel, grund: textSauber(k.grund, 300), wert: k.wert, am: tagOk(k.am) ? k.am : "" } : null;
  }
  if (k?.art !== "phase" || !tagOk(k.von) || !tagOk(k.bis) || k.bis < k.von) return null;
  return { art: "phase", text: textSauber(k.text, PHASENNAME_MAX), typ: phasenArt(k.typ).wert, von: k.von, bis: k.bis, ungefaehr: k.ungefaehr === true };
}

/** Eingaben aus dem Fenster prüfen. Ohne Namen heißt die Phase wie ihre Art, nur „Anderes“ braucht einen. -> { fehler: {name?, von?, bis?}, phase } */
export function phasePruefen(f) {
  const fehler = {}, name = String(f.text ?? "").replace(/\s+/g, " ").trim();
  const art = phasenArt(f.typ);
  if (!name && art.wert === "anderes") fehler.name = "Bitte gib der Phase einen Namen.";
  else if (name.length > PHASENNAME_MAX) fehler.name = `Der Name ist zu lang (höchstens ${PHASENNAME_MAX} Zeichen).`;
  if (!tagOk(f.von)) fehler.von = "Bitte wähle den ersten Tag.";
  if (!tagOk(f.bis)) fehler.bis = "Bitte wähle den letzten Tag.";
  else if (!fehler.von && f.bis < f.von) fehler.bis = "Das Ende liegt vor dem Anfang.";
  return { fehler, phase: { text: name || art.name, typ: f.typ, von: f.von, bis: f.bis, ungefaehr: !!f.ungefaehr } };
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

/**
 * Phasen einer Woche als Balken über den sieben Tagen. Was sich überschneidet,
 * kommt in eine eigene Zeile. s und e: erster und letzter Tag (0 = Montag);
 * vorher, nachher: Die Phase geht über die Woche hinaus.
 * -> {zeilen, liste: [{phase, s, e, zeile, vorher, nachher}]}
 */
export function balken(phasen, montag) {
  const null_ = tagNummer(montag), frei = []; // je Zeile: letzter belegter Tag
  const liste = phasen
    .map((phase) => ({ phase, a: tagNummer(phase.von) - null_, b: tagNummer(phase.bis) - null_ }))
    .filter((x) => x.a <= 6 && x.b >= 0)
    .map(({ phase, a, b }) => {
      const s = Math.max(0, a), e = Math.min(6, b);
      let zeile = frei.findIndex((bis) => bis < s);
      if (zeile < 0) zeile = frei.length;
      frei[zeile] = e;
      return { phase, s, e, zeile, vorher: a < 0, nachher: b > 6 };
    });
  return { zeilen: frei.length, liste };
}

/** Um wie viele Tage ist die ganze Phase verschoben? 0, wenn sie kürzer oder länger wurde. */
export function verschiebung(alt, neu) {
  const a = tagNummer(neu.von ?? alt.von) - tagNummer(alt.von);
  return a === tagNummer(neu.bis ?? alt.bis) - tagNummer(alt.bis) ? a : 0;
}

/** "A", "B" … – der Buchstabe einer Variante nach ihrer Stelle. */
export const buchstabe = (i) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
/** "A: Premiere im Juni", ohne Namen "Variante A". */
export const variantenName = (v, i) => (v?.text ? `${buchstabe(i)}: ${v.text}` : `Variante ${buchstabe(i)}`);

export class Zeitplan extends Blattinhalt {
  constructor(inhalt) {
    super(inhalt, sauber);
  }

  /** Die gewählte Variante (Kennung). null oder unbekannt = die erste. Nicht gespeichert, das merkt sich die Ansicht. */
  variante = null;
  /** Alle Varianten in ihrer Reihenfolge; leer, solange es keine gibt. */
  varianten = () => [...this._fertig.values()].filter((k) => k.art === "variante").sort((a, b) => a.nr - b.nr || (a.id < b.id ? -1 : 1));
  /** Kennung der Variante, die `v` meint, oder null, wenn es keine Varianten gibt. */
  aktiveVariante(v = this.variante) {
    const vs = this.varianten();
    return vs.some((x) => x.id === v) ? v : (vs[0]?.id ?? null);
  }
  #alle(art, v = this.variante) {
    const alle = [...this._fertig.values()].filter((k) => k.art === art), vs = this.varianten();
    if (!vs.length) return alle;
    const ids = new Set(vs.map((x) => x.id)), ziel = this.aktiveVariante(v);
    return alle.filter((k) => (ids.has(k.v) ? k.v : vs[0].id) === ziel);
  }
  /** Was neue Karten mitbekommen, damit sie in der gewählten Variante landen. */
  #v = () => (this.aktiveVariante() ? { v: this.aktiveVariante() } : {});
  termine = (v) => this.#alle("termin", v);
  /** Termine aller Varianten, etwa um zu zählen, wo eine Person vorkommt. */
  alleTermine = () => [...this._fertig.values()].filter((k) => k.art === "termin");
  serien = (v) => this.#alle("serie", v);
  quittungen = (v) => this.#alle("quittung", v);

  /** Alle Phasen, die früheste zuerst. */
  phasen = (v) => this.#alle("phase", v).sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis) || (a.id < b.id ? -1 : 1));

  /** -> Kennung */
  anlegen = (felder) => this._neu({ ...felder, art: "phase", ...this.#v() });

  /**
   * Neue Variante, eine Kopie von `von` (Kennung, null = die erste) oder leer.
   * Gibt es noch keine, wird das Bisherige zu Variante A. Ein Schritt zurück. -> Kennung
   */
  varianteDazu(name, { leer = false, von = this.variante } = {}) {
    const vs = this.varianten(), erste = vs.length ? null : neueId(), id = neueId();
    const quelle = leer ? [] : [...TEILE].flatMap((art) => this.#alle(art, von));
    const nr = vs.length ? Math.max(...vs.map((x) => x.nr)) + 1 : 1;
    // Neue Kennungen für die Kopien; die Serie und die Schlüssel der Bestätigungen zeigen dann auf sie.
    const neu = new Map(quelle.map((k) => [k.id, neueId()]));
    const um = (s) => s.replace(/[a-z0-9]{16}/g, (x) => neu.get(x) ?? x);
    this._handlung(() => {
      if (erste) {
        this._setzen(erste, sauber({ art: "variante", text: "", nr: 0 }));
        for (const k of this._fertig.values()) if (TEILE.has(k.art)) this._karten.get(k.id).set("v", erste);
      }
      this._setzen(id, sauber({ art: "variante", text: name, nr }));
      for (const { id: alt, ...k } of quelle) {
        const kopie = { ...k, v: id };
        if (kopie.serie) kopie.serie = { ...kopie.serie, id: neu.get(kopie.serie.id) ?? kopie.serie.id };
        if (kopie.art === "quittung") kopie.schluessel = um(kopie.schluessel);
        this._setzen(neu.get(alt), sauber(kopie));
      }
    });
    return id;
  }

  /** Variante samt allem, was zu ihr gehört, löschen. Die letzte bleibt. */
  varianteLoeschen(id) {
    if (this.varianten().length < 2 || !this.varianten().some((x) => x.id === id)) return;
    const weg = [...TEILE].flatMap((art) => this.#alle(art, id));
    this._handlung(() => {
      for (const k of weg) this._karten.delete(k.id);
      this._karten.delete(id);
    });
  }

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

  /**
   * Termine und Serien auf den Stand `neu` bringen (Dispo-Form, etwa das
   * Ergebnis von serienPlan). Geschrieben wird nur, was sich wirklich geändert
   * hat; alles zusammen ist ein Schritt zurück. Mit `quittungen` auch die
   * Bestätigungen „bewusst so“ (Ergebnis von quittieren in konflikte.js).
   */
  uebernehmen({ termine, serien, quittungen }, weiter = false) {
    const neu = new Map([...termine.map((t) => [t.id, terminAusDispo(t)]), ...serien.map((s) => [s.id, serieAusDispo(s)])]);
    this._handlung(() => {
      for (const { id } of [...this.termine(), ...this.serien()]) if (!neu.has(id)) this._karten.delete(id);
      for (const [id, roh] of neu) {
        if (this.karte(id)) this.setzen(id, roh, true);
        else {
          const k = sauber({ ...roh, ...this.#v() });
          if (!k) throw new Error("Dieser Termin lässt sich nicht speichern.");
          this._setzen(id, k);
        }
      }
      if (Array.isArray(quittungen)) this.#quittungenSetzen(quittungen);
    }, weiter);
  }
  #quittungenSetzen(liste) {
    const neu = new Map(liste.map((q) => [q.schluessel, sauber({ ...q, art: "quittung" })]));
    for (const q of this.quittungen()) {
      const soll = neu.get(q.schluessel);
      neu.delete(q.schluessel);
      if (!soll) this._karten.delete(q.id);
      else if (soll.grund !== q.grund || soll.wert !== q.wert || soll.am !== q.am) this.aendern({ [q.id]: { grund: soll.grund, wert: soll.wert, am: soll.am } }, true);
    }
    for (const k of neu.values()) if (k) this._setzen(neueId(), { ...k, ...this.#v() });
  }

  /** Kennungen der Termine, die zu einer Phase gehören. */
  termineZu(id) {
    const phasen = this.phasen();
    return this.termine().filter((t) => phaseVon(phasen, t.typ, t.datum)?.id === id).map((t) => t.id);
  }

  /** Phase ändern und die Termine `mit` um gleich viele Tage verschieben. Ein Schritt zurück. */
  phaseSetzen(id, felder, mit = [], weiter = false) {
    const tage = verschiebung(this.karte(id), felder);
    this._handlung(() => {
      this.setzen(id, felder, true);
      if (tage && mit.length) this.uebernehmen(termineSchieben({ termine: this.termine().map(terminZuDispo), serien: this.serien().map(serieZuDispo) }, mit, tage, neueId), true);
    }, weiter);
  }

  /** Tage mit Vorstellung, jeder einmal: [{datum, anzahl}] */
  vorstellungstage(v) {
    const je = new Map();
    for (const t of this.termine(v)) if (t.typ === "vorstellung") je.set(t.datum, (je.get(t.datum) ?? 0) + 1);
    return [...je].sort(([a], [b]) => a.localeCompare(b)).map(([datum, anzahl]) => ({ datum, anzahl }));
  }

  vorschau() {
    const tage = this.vorstellungstage().map(({ datum }) => ({ typ: "vorstellung", von: datum, bis: datum, tag: true }));
    const liste = [...this.phasen(), ...tage];
    if (!liste.length) return null;
    const unten = this.phasen().length; // alle Vorstellungstage in einer Zeile
    const start = Math.min(...liste.map((p) => tagNummer(p.von))), q = 400 / Math.max(60, ...liste.map((p) => tagNummer(p.bis) - start));
    return vorschau(liste.map((p, i) => ({ art: "farbe", f: phasenArt(p.typ).farbe, x: (tagNummer(p.von) - start) * q, y: Math.min(i, unten) * 34, b: p.tag ? 8 : (tagNummer(p.bis) - tagNummer(p.von) + 1) * q, h: 22 })));
  }
}

// ---- Zeitachse ----
const MONATE = ["Jan.", "Feb.", "März", "April", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
const monatPlus = (jahr, monat, n) => new Date(Date.UTC(jahr, monat - 1 + n, 1)).toISOString().slice(0, 10);

/**
 * Welche Monate die Achse zeigt: vor der ersten Phase einer, nach der letzten
 * zwei (Platz zum Ziehen und für die Beschriftung), mindestens neun. Reicht
 * das nicht für `tage` Tage, geht die Achse nach hinten genau so weit: So füllt
 * sie auch weit herausgezoomt das Bild.
 * @returns {{von: number, bis: number, monate: {n: number, name: string, jahr: string}[]}} Tagesnummern, `bis` gehört nicht mehr dazu
 */
export function bereich(phasen, heute, tage = 0) {
  const erste = phasen.reduce((m, p) => (p.von < m ? p.von : m), phasen[0]?.von ?? heute);
  const letzte = phasen.reduce((m, p) => (p.bis > m ? p.bis : m), phasen[0]?.bis ?? heute);
  const jahr = Number(erste.slice(0, 4)), monat = Number(erste.slice(5, 7));
  const mindestens = Math.max(9, (Number(letzte.slice(0, 4)) - jahr) * 12 + Number(letzte.slice(5, 7)) - monat + 4);
  let anzahl = mindestens;
  const ende = () => tagNummer(monatPlus(jahr, monat, anzahl - 1)), start = tagNummer(monatPlus(jahr, monat, -1));
  while (ende() - start < tage && anzahl < 600) anzahl++;
  const monate = Array.from({ length: anzahl }, (_, i) => {
    const d = monatPlus(jahr, monat, i - 1);
    return { n: tagNummer(d), name: MONATE[Number(d.slice(5, 7)) - 1], jahr: d.slice(0, 4) };
  });
  return { von: monate[0].n, bis: Math.max(start + tage, tagNummer(monatPlus(jahr, monat, mindestens - 1))), monate };
}

/** Wie weit man zoomen kann, in Bildpunkten je Tag: von mehreren Jahren bis zu gut zwei Wochen. */
export const ZOOM = { min: 0.5, max: 60 };

/**
 * Beschriftung und Linien der Achse, je nach Zoom: grob nur einzelne Monate
 * oder Jahre, feiner jede Woche (Datum des Montags), ganz fein jeder Tag.
 * Wochen und Tage nur zwischen `von` und `bis`, dem sichtbaren Stück.
 * -> {monate: [{n, bis, text}], linien: [{n, name}], tage: [{n, text, montag}], enden: [n der Samstage]}
 */
export function raster(achse, proTag, von, bis) {
  const monat = proTag * 30.4, schritt = [1, 3, 6].find((s) => s * monat >= 50) ?? 12;
  const monate = achse.monate
    .map((m, i) => ({ ...m, i, k: MONATE.indexOf(m.name) }))
    .filter((m) => m.k % schritt === 0)
    .map((m) => ({ n: m.n, text: m.k || !m.i ? m.name : schritt < 12 && schritt * monat >= 84 ? `${m.name} ${m.jahr}` : m.jahr }));
  monate.forEach((m, i) => (m.bis = monate[i + 1]?.n ?? achse.bis));
  const benannt = new Set(monate.map((m) => m.n)); // Linien ohne Namen gehen nicht durch die Beschriftung
  const linien = achse.monate.map(({ n }) => ({ n, name: benannt.has(n) })).filter((l) => l.name || monat >= 20);
  const tage = [], enden = [];
  if (proTag >= 5)
    for (let n = Math.max(achse.von, Math.floor(von)); n < Math.min(achse.bis, bis); n++) {
      const datum = tagAusNummer(n), w = wochentag(datum);
      if (w === 6) enden.push(n);
      if (w === 1 || proTag >= 22) tage.push({ n, text: `${proTag >= 46 ? `${WOCHENTAGE[w - 1]} ` : ""}${Number(datum.slice(8, 10))}.`, montag: w === 1 });
    }
  return { monate, linien, tage, enden };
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
