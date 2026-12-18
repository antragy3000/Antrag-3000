// Konflikte und Regeln (Etappe D1e).
//
// Dispo WARNT nur – es verbietet nichts. Im Theater gibt es gute Gründe für
// einen langen Tag oder eine knappe Pause; dann bestätigt man die Warnung als
// „bewusst so“ (mit freiwilliger Begründung) und sie verschwindet aus der
// Liste der offenen Warnungen.
//
// WARUM Warnungen nicht gespeichert, sondern jedes Mal ausgerechnet werden:
// Sie hängen an allem (Besetzung, Gruppen, Abteilungen, Zeiten, Räumen).
// Ändert sich etwas, stimmen sie sofort – ohne dass etwas veralten kann.
// Gespeichert wird nur die Bestätigung „bewusst so“ (daten.quittungen).
//
// Geprüft wird über ALLE Termine (nicht nur die sichtbare Woche): Ruhezeit
// von Sonntag auf Montag oder sieben Tage am Stück gehen über Wochen- und
// Zeitraum-Grenzen. Abgesagte Termine zählen nicht, Entwürfe schon.
//
// Regeln (Werte aus dem Konzept, Vorschläge – keine Rechtsberatung):
// - Doppelbelegung Person: eine Person in zwei Terminen gleichzeitig.
// - Raum doppelt belegt: zwei Termine gleichzeitig im selben Raum.
// - Raum gesperrt (RL2): Termin fällt in eine Sperre seines Raums (Reparatur,
//   Bühnenbild steht …).
// - Raum am Handy gebucht (R4): Termin überschneidet die Buchung einer
//   Mitwirkenden im selben Raum. Der Server verhindert das nur andersherum
//   (Buchen auf einen festen Termin); Entwürfe kennt er nicht, und geplant
//   wird auch nach dem Buchen. Wer Vorrang hat, entscheidet die Disposition.
// - Ruhezeit: weniger als 11 Std. zwischen dem Ende eines Tages und dem
//   Beginn des nächsten. Gemeint ist die Pause ZWISCHEN den Tagen – eine
//   Mittagspause zwischen zwei Proben am selben Tag zählt nicht.
// - Langer Tag: mehr als 10 Std. Termine an einem Tag (Überschneidungen
//   werden nur einmal gezählt; Pausen zählen nicht mit).
// - Kein freier Tag: mehr als 6 Tage am Stück Termine.
// - Nicht verfügbar: Termin fällt in einen Sperrtermin der Person (D1e-2),
//   auch einen aus einer Verfügbarkeits-Anfrage übernommenen („kann nicht“).
// - Vielleicht verfügbar (W4b-2): Termin fällt in ein übernommenes
//   „vielleicht“ (Sperre mit weich: true) – eine weiche Warnung.
// - Hat abgesagt (Zusagen einholen, V4b): Jemand hat auf einen
//   Terminvorschlag „Ich kann nicht“ geantwortet – zur jetzigen Zeit und am
//   jetzigen Ort – und steht trotzdem bei den Beteiligten. Gilt auch nach dem
//   Festmachen, solange Dispo die Antwort kennt.
// - Reise knapp (D2d-2): Bei einem Gastspiel endet eine Anreise erst, wenn
//   der Aufbau am Gastspielort schon begonnen hat.
// Die Grenzwerte sind je Organisation einstellbar (daten.regeln) und gelten
// für alle Produktionen.
// Ein Termin, der über Mitternacht geht, gehört zu dem Tag, an dem er beginnt.
import { datumGueltig, mehrzeilig } from "./bestand.js";
import * as t from "./termine.js";
import { rueckmeldung, fassung, terminVon } from "./vorschlaege.js";
import * as bu from "./buchungen.js";

// reise_puffer_min: so viel Zeit soll zwischen Ankunft und Aufbau liegen (0 = nur „zu spät“ warnen).
export const REGELN_STANDARD = { ruhezeit_h: 11, langer_tag_h: 10, tage_am_stueck: 6, reise_puffer_min: 60 };

export const ARTEN = {
  sperre: "Nicht verfügbar",
  vielleicht: "Vielleicht verfügbar",
  absage: "Hat abgesagt",
  person: "Doppelbelegung",
  raum: "Raum doppelt belegt",
  raumsperre: "Raum gesperrt",
  buchung: "Raum am Handy gebucht",
  ruhe: "Ruhezeit zu kurz",
  lang: "Langer Tag",
  frei: "Kein freier Tag",
  reise: "Reise knapp",
};
const REIHENFOLGE = Object.keys(ARTEN);

/** Die geltenden Grenzwerte (einstellbar über daten.regeln, siehe regelnPruefen). */
export function regeln(daten) {
  const r = { ...REGELN_STANDARD };
  for (const [k, v] of Object.entries(daten?.regeln ?? {})) if (k in r && Number.isFinite(v) && (v > 0 || (k === "reise_puffer_min" && v === 0))) r[k] = v;
  r.tage_am_stueck = Math.max(1, Math.floor(r.tage_am_stueck)); // ganze Tage
  return r;
}

// Erlaubte Bereiche fürs Einstellen.
export const REGELN_GRENZEN = { ruhezeit_h: [1, 24], langer_tag_h: [1, 24], tage_am_stueck: [1, 14], reise_puffer_min: [0, 600] };

/** Formular -> {fehler, wert}. Kommazahlen wie „10,5“ sind erlaubt (außer bei Tagen). */
export function regelnPruefen(f) {
  const fehler = {};
  const wert = {};
  for (const [k, [min, max]] of Object.entries(REGELN_GRENZEN)) {
    const roh = String(f?.[k] ?? "").trim().replace(",", ".");
    const n = roh === "" ? NaN : Number(roh);
    if (!Number.isFinite(n) || n < min || n > max) fehler[k] = `Bitte eine Zahl von ${min} bis ${max} eingeben.`;
    else if (k === "tage_am_stueck" && !Number.isInteger(n)) fehler[k] = "Bitte ganze Tage angeben.";
    else if (k === "reise_puffer_min" && !Number.isInteger(n)) fehler[k] = "Bitte ganze Minuten angeben.";
    else wert[k] = n;
  }
  return { fehler, wert };
}

/** Grenzwerte speichern. */
export const regelnSetzen = (daten, wert) => ({ ...daten, regeln: { ...wert } });

/** 10.5 -> "10,5" (für Anzeige und Formular) */
export const zahlText = (n) => String(n).replace(".", ",");

/** Grenzwerte -> Formularfelder (Text, Komma statt Punkt). */
export const regelnFormular = (r) => ({
  ruhezeit_h: zahlText(r.ruhezeit_h),
  langer_tag_h: zahlText(r.langer_tag_h),
  tage_am_stueck: String(r.tage_am_stueck),
  reise_puffer_min: String(r.reise_puffer_min),
});

/** 570 -> "9 Std. 30 Min." */
export function dauerText(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (!h) return `${m} Min.`;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

// Minuten seit "Tag 0" -> "Di 12.01.2027, 23:30"
function zeitpunkt(absMin) {
  const datum = t.tagAusNummer(Math.floor(absMin / 1440));
  const m = ((absMin % 1440) + 1440) % 1440;
  return `${t.tagText(datum)}, ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// Alle (nicht überlappenden) Paare aus einer nach Beginn sortierten Liste.
function ueberschneidungen(liste, fn) {
  for (let i = 0; i < liste.length; i++) {
    for (let j = i + 1; j < liste.length && liste[j].beginn < liste[i].ende; j++) {
      fn(liste[i], liste[j], Math.min(liste[i].ende, liste[j].ende) - liste[j].beginn);
    }
  }
}

// Summe der Zeit, ohne Überschneidungen doppelt zu zählen.
function vereinigt(liste) {
  let summe = 0;
  let bis = -Infinity;
  for (const e of liste) {
    if (e.ende <= bis) continue;
    summe += e.ende - Math.max(e.beginn, bis);
    bis = e.ende;
  }
  return summe;
}

const nachBeginn = (a, b) => a.beginn - b.beginn || a.ende - b.ende || a.t.id.localeCompare(b.t.id);

/**
 * Alle Warnungen.
 * -> [{ schluessel, art, kurz, text, datum, termine: [ids], personen: [ids],
 *       raum_id, wert, quittung: {grund, am} | null, schlimmer: bool,
 *       buchung_id? (nur bei art "buchung") }]
 * schluessel: bleibt gleich, solange es um dieselben Termine/Personen geht –
 *   daran hängt die Bestätigung „bewusst so“.
 * wert: die gemessene Größe (Minuten bzw. Tage). Wird es schlimmer als beim
 *   Bestätigen, ist die Warnung wieder offen (schlimmer: true).
 */
export function konflikte(daten) {
  const rg = regeln(daten);
  const titel = (x) => t.terminTitel(daten, x);
  const name = (id) => (daten.personen ?? []).find((p) => p.id === id)?.rufname ?? "?";
  const liste = [];

  const eintraege = (daten.termine ?? [])
    .filter((x) => x.status !== "abgesagt" && datumGueltig(x.datum) && t.zeitGueltig(x.von) && t.zeitGueltig(x.bis))
    .map((x) => ({ t: x, ...t.zeitspanne(x) }))
    .sort(nachBeginn);

  // ---- Räume ----
  const jeRaum = new Map();
  for (const e of eintraege) if (e.t.raum_id) jeRaum.set(e.t.raum_id, [...(jeRaum.get(e.t.raum_id) ?? []), e]);
  for (const [raum, l] of jeRaum) {
    ueberschneidungen(l, (a, b, min) => {
      liste.push({
        schluessel: `raum|${raum}|${[a.t.id, b.t.id].sort().join("|")}`,
        art: "raum",
        text: `${t.raumText(daten, raum) || "Ein Raum"} ist am ${t.tagText(b.t.datum)} doppelt belegt: „${titel(a.t)}“ (${t.zeitText(a.t)}) und „${titel(b.t)}“ (${t.zeitText(b.t)}).`,
        datum: a.t.datum,
        termine: [a.t.id, b.t.id],
        personen: [],
        raum_id: raum,
        wert: min,
      });
    });
  }

  for (const s of daten.raumsperren ?? []) {
    if (!t.sperreGueltig(s)) continue;
    const sp = t.sperrSpanne(s);
    for (const e of jeRaum.get(s.raum_id) ?? []) {
      const min = Math.min(e.ende, sp.ende) - Math.max(e.beginn, sp.beginn);
      if (min <= 0) continue;
      liste.push({
        schluessel: `raumsperre|${s.id}|${e.t.id}`,
        art: "raumsperre",
        text: `${t.raumText(daten, s.raum_id) || "Ein Raum"} ist ${t.sperrText(s)} gesperrt${s.grund ? ` (${s.grund})` : ""}, aber für „${titel(e.t)}“ am ${t.tagText(e.t.datum)} (${t.zeitText(e.t)}) eingeplant.`,
        datum: e.t.datum,
        termine: [e.t.id],
        personen: [],
        raum_id: s.raum_id,
        wert: min,
      });
    }
  }

  for (const g of bu.gebuchte(daten)) {
    const sp = t.zeitspanne(g);
    for (const e of jeRaum.get(g.raum_id) ?? []) {
      const min = Math.min(e.ende, sp.ende) - Math.max(e.beginn, sp.beginn);
      if (min <= 0) continue;
      liste.push({
        schluessel: `buchung|${g.id}|${e.t.id}`,
        art: "buchung",
        text: `${bu.raumName(daten, g)} ist am ${t.tagText(g.datum)} (${bu.zeitText(g)}) von ${bu.personName(daten, g)} am Handy gebucht (${bu.anlassText(g)}), aber für „${titel(e.t)}“ (${t.zeitText(e.t)}) eingeplant.`,
        datum: e.t.datum,
        termine: [e.t.id],
        personen: [],
        raum_id: g.raum_id,
        wert: min,
        buchung_id: g.id,
      });
    }
  }

  // ---- Personen ----
  const jePerson = new Map();
  for (const e of eintraege) {
    for (const p of t.beteiligteAufloesen(daten, e.t.beteiligte).personen) jePerson.set(p.id, [...(jePerson.get(p.id) ?? []), e]);
  }

  // Doppelbelegung: EINE Warnung je Terminpaar, mit allen betroffenen Personen.
  const paare = new Map();
  for (const [pid, l] of jePerson) {
    ueberschneidungen(l, (a, b, min) => {
      const k = [a.t.id, b.t.id].sort().join("|");
      if (!paare.has(k)) paare.set(k, { a, b, min, personen: [] });
      paare.get(k).personen.push(pid);
    });
  }
  for (const [k, { a, b, min, personen }] of paare) {
    const ids = [...personen].sort();
    const namen = ids.map(name).sort((x, y) => x.localeCompare(y, "de"));
    const wer = namen.length > 4 ? `${namen.slice(0, 4).join(", ")} und ${namen.length - 4} weitere` : namen.join(", ");
    liste.push({
      schluessel: `person|${k}|${ids.join(",")}`,
      art: "person",
      text: `${wer} ${namen.length === 1 ? "ist" : "sind"} am ${t.tagText(b.t.datum)} gleichzeitig eingeplant: „${titel(a.t)}“ (${t.zeitText(a.t)}) und „${titel(b.t)}“ (${t.zeitText(b.t)}).`,
      datum: a.t.datum,
      termine: [a.t.id, b.t.id],
      personen: ids,
      raum_id: null,
      wert: min,
    });
  }

  // Nicht verfügbar: Termin überschneidet einen Sperrtermin der Person.
  for (const [pid, l] of jePerson) {
    const p = (daten.personen ?? []).find((x) => x.id === pid);
    for (const s of p?.sperrtermine ?? []) {
      if (!t.sperreGueltig(s)) continue;
      const sp = t.sperrSpanne(s);
      for (const e of l) {
        const min = Math.min(e.ende, sp.ende) - Math.max(e.beginn, sp.beginn);
        if (min <= 0) continue;
        // „vielleicht“ aus einer Anfrage: eigene, weichere Warnung (W4b-2).
        const weich = s.weich === true;
        const wo = `„${titel(e.t)}“ am ${t.tagText(e.t.datum)} (${t.zeitText(e.t)})`;
        liste.push({
          schluessel: `${weich ? "vielleicht" : "sperre"}|${pid}|${s.id}|${e.t.id}`,
          art: weich ? "vielleicht" : "sperre",
          text: weich
            ? `${name(pid)} hat ${t.sperrText(s)} „vielleicht“ gemeldet und ist bei ${wo} eingeplant – bitte kurz nachfragen.`
            : `${name(pid)} kann ${t.sperrText(s)} nicht${s.grund ? ` (${s.grund})` : s.quelle ? " (selbst gemeldet)" : ""}, ist aber bei ${wo} eingeplant.`,
          datum: e.t.datum,
          termine: [e.t.id],
          personen: [pid],
          raum_id: null,
          wert: min,
        });
      }
    }
  }

  // Hat abgesagt: Antwort „Ich kann nicht“ auf einen Terminvorschlag (V4b).
  const gezaehlt = new Set(eintraege.map((e) => e.t.id));
  const schonAbsage = new Set();
  for (const v of daten.vorschlaege ?? []) {
    const x = terminVon(daten, v);
    if (!x || !gezaehlt.has(x.id)) continue; // abgesagt, gelöscht oder ohne gültige Zeit
    const dabei = new Set(t.beteiligteAufloesen(daten, x.beteiligte).personen.map((p) => p.id));
    for (const pid of rueckmeldung(daten, v).kann_nicht) {
      const schluessel = `absage|${pid}|${x.id}|${fassung(x)}`;
      if (!dabei.has(pid) || schonAbsage.has(schluessel)) continue;
      schonAbsage.add(schluessel);
      liste.push({
        schluessel,
        art: "absage",
        text: `${name(pid)} hat auf den Vorschlag „${titel(x)}“ am ${t.tagText(x.datum)} (${t.zeitText(x)}) mit „Ich kann nicht“ geantwortet, steht aber bei den Beteiligten.`,
        datum: x.datum,
        termine: [x.id],
        personen: [pid],
        raum_id: null,
        wert: 0,
      });
    }
  }

  // Ruhezeit, langer Tag, freier Tag: je Person nach Tagen.
  for (const [pid, l] of jePerson) {
    const tage = new Map();
    for (const e of l) tage.set(e.t.datum, [...(tage.get(e.t.datum) ?? []), e]);
    const folge = [...tage.keys()].sort().map((datum) => {
      const es = tage.get(datum);
      const letzter = es.reduce((x, y) => (y.ende > x.ende ? y : x));
      return { datum, es, erster: es[0], letzter, beginn: es[0].beginn, ende: letzter.ende };
    });

    for (const g of folge) {
      const summe = vereinigt(g.es);
      if (summe > rg.langer_tag_h * 60) {
        liste.push({
          schluessel: `lang|${pid}|${g.datum}`,
          art: "lang",
          text: `${name(pid)} ist am ${t.tagText(g.datum)} ${dauerText(summe)} eingeplant (Vorschlag: höchstens ${dauerText(rg.langer_tag_h * 60)}).`,
          datum: g.datum,
          termine: g.es.map((e) => e.t.id),
          personen: [pid],
          raum_id: null,
          wert: summe,
        });
      }
    }

    for (let i = 1; i < folge.length; i++) {
      const vor = folge[i - 1];
      const nach = folge[i];
      const luecke = nach.beginn - vor.ende;
      // Negativ = Überschneidung; das ist schon eine Doppelbelegung.
      if (luecke < 0 || luecke >= rg.ruhezeit_h * 60) continue;
      liste.push({
        schluessel: `ruhe|${pid}|${vor.letzter.t.id}|${nach.erster.t.id}`,
        art: "ruhe",
        text: `${name(pid)} hat nur ${dauerText(luecke)} Pause zwischen „${titel(vor.letzter.t)}“ (Ende ${zeitpunkt(vor.ende)}) und „${titel(nach.erster.t)}“ (${zeitpunkt(nach.beginn)}). Vorschlag: mindestens ${dauerText(rg.ruhezeit_h * 60)}`, // dauerText endet schon mit „Std.“/„Min.“
        datum: nach.datum,
        termine: [vor.letzter.t.id, nach.erster.t.id],
        personen: [pid],
        raum_id: null,
        wert: luecke,
      });
    }

    // Läufe aufeinanderfolgender Tage; EINE Warnung je Lauf.
    let s = 0;
    for (let i = 1; i <= folge.length; i++) {
      const weiter = i < folge.length && t.tagNummer(folge[i].datum) === t.tagNummer(folge[i - 1].datum) + 1;
      if (weiter) continue;
      const lauf = folge.slice(s, i);
      s = i;
      if (lauf.length <= rg.tage_am_stueck) continue;
      const erst = lauf[0].datum;
      const letzt = lauf[lauf.length - 1].datum;
      liste.push({
        schluessel: `frei|${pid}|${erst}`,
        art: "frei",
        text: `${name(pid)} hat ${lauf.length} Tage am Stück Termine (${t.tagText(erst)} bis ${t.tagText(letzt)}), ohne freien Tag. Vorschlag: höchstens ${rg.tage_am_stueck}.`,
        datum: lauf[rg.tage_am_stueck].datum,
        // Markiert werden die Termine ab dem Tag, an dem es zu viel wird.
        termine: lauf.slice(rg.tage_am_stueck).flatMap((g) => g.es.map((e) => e.t.id)),
        personen: [pid],
        raum_id: null,
        wert: lauf.length,
      });
    }
  }

  // ---- Reise knapp (Gastspiele) ----
  // Anker = erster Aufbau des Gastspiels (gibt es keinen: der erste Termin,
  // der keine Reise ist). Jede Reise, die VOR dem Anker beginnt, ist eine
  // Anreise; endet sie erst nach seinem Beginn, kommt man zu spät. Endet sie
  // weniger als den Puffer (Grenzwert reise_puffer_min) davor, ist es knapp.
  // wert = Ankunft minus Anker-Beginn in Minuten (größer = schlimmer, wie früher).
  // Reisen Technik und Ensemble getrennt (keine gemeinsamen Personen), ist
  // das kein Problem – dann keine Warnung.
  const jeGastspiel = new Map();
  for (const e of eintraege) if (e.t.gastspiel_id) jeGastspiel.set(e.t.gastspiel_id, [...(jeGastspiel.get(e.t.gastspiel_id) ?? []), e]);
  const ids = (x) => t.beteiligteAufloesen(daten, x.beteiligte).personen.map((p) => p.id);
  for (const [gid, l] of jeGastspiel) {
    const anker = l.find((e) => e.t.art === "aufbau") ?? l.find((e) => e.t.art !== "reise");
    if (!anker) continue;
    const vorOrt = ids(anker.t);
    for (const r of l) {
      if (r.t.art !== "reise" || r.beginn >= anker.beginn || r.ende <= anker.beginn - rg.reise_puffer_min) continue;
      const reisende = ids(r.t);
      if (reisende.length && vorOrt.length && !reisende.some((p) => vorOrt.includes(p))) continue;
      const betroffen = (reisende.length ? reisende.filter((p) => !vorOrt.length || vorOrt.includes(p)) : vorOrt).sort();
      const spaet = r.ende - anker.beginn;
      liste.push({
        schluessel: `reise|${gid}|${r.t.id}|${anker.t.id}`,
        art: "reise",
        text:
          spaet > 0
            ? `Ankunft laut Reise „${titel(r.t)}“: ${zeitpunkt(r.ende)}. „${titel(anker.t)}“ beginnt am Gastspielort aber schon ${zeitpunkt(anker.beginn)} – ${dauerText(spaet)} zu spät.`
            : `Ankunft laut Reise „${titel(r.t)}“: ${zeitpunkt(r.ende)}. „${titel(anker.t)}“ beginnt am Gastspielort ${zeitpunkt(anker.beginn)} – ${spaet === 0 ? "ohne Puffer" : `nur ${dauerText(-spaet)} Puffer`} (Vorschlag: mindestens ${dauerText(rg.reise_puffer_min)}).`,
        datum: anker.t.datum,
        termine: [r.t.id, anker.t.id],
        personen: betroffen,
        raum_id: null,
        wert: spaet,
      });
    }
  }

  // Bestätigungen „bewusst so“ zuordnen.
  const q = new Map((daten.quittungen ?? []).map((x) => [x.schluessel, x]));
  for (const k of liste) {
    k.kurz = ARTEN[k.art];
    const b = q.get(k.schluessel);
    const schlimmer = b ? (k.art === "ruhe" ? k.wert < b.wert : k.wert > b.wert) : false;
    k.quittung = b && !schlimmer ? { grund: b.grund ?? "", am: b.am ?? "" } : null;
    k.schlimmer = schlimmer;
  }
  return liste.sort((a, b) => a.datum.localeCompare(b.datum) || REIHENFOLGE.indexOf(a.art) - REIHENFOLGE.indexOf(b.art) || a.schluessel.localeCompare(b.schluessel));
}

export const offene = (liste) => liste.filter((k) => !k.quittung);

/** Termin-Id -> [Warnungen] (für Markierungen im Plan und in der Liste). */
export function jeTermin(liste) {
  const m = new Map();
  for (const k of liste) for (const id of k.termine) m.set(id, [...(m.get(id) ?? []), k]);
  return m;
}

/** Nur Warnungen, die einen dieser Termine betreffen. */
export function zuTerminen(liste, ids) {
  const s = new Set(ids);
  return liste.filter((k) => k.termine.some((id) => s.has(id)));
}

/** "Doppelbelegung, Langer Tag" – kurz, für Markierungen und Vorleseprogramme. */
export const kurzText = (ks) => [...new Set(ks.map((k) => k.kurz))].join(", ");

/**
 * Warnungen für einen Termin, der noch nicht gespeichert ist (Termin-Fenster):
 * so, als wäre er schon gespeichert.
 */
export function fuerEntwurf(daten, termin) {
  if (!termin?.id) return [];
  return zuTerminen(konflikte(t.terminSetzen(daten, termin)), [termin.id]);
}

/**
 * Warnungen nach einer Änderung an mehreren Terminen (Vorschau einer Serie):
 * Wie viele der gegebenen Termine hätten eine offene Warnung?
 */
export function terminMitWarnung(daten, ids) {
  const m = jeTermin(offene(konflikte(daten)));
  return ids.filter((id) => m.has(id)).length;
}

/**
 * Warnung als „bewusst so“ bestätigen.
 * Die Begründung ist interne Planungs-Information (Datenstufe 1: nur dieser
 * Computer) – sie kann Persönliches enthalten („krank gewesen“) und darf nie
 * in den Web-Link oder auf einen Server.
 * Bestätigungen zu Warnungen, die es nicht mehr gibt, räumt diese Funktion
 * gleich mit auf.
 */
export function quittieren(daten, k, grund, am) {
  const da = new Set(konflikte(daten).map((x) => x.schluessel));
  const quittungen = (daten.quittungen ?? []).filter((x) => x.schluessel !== k.schluessel && da.has(x.schluessel));
  quittungen.push({ schluessel: k.schluessel, grund: mehrzeilig(grund, 300), wert: k.wert, am });
  return { ...daten, quittungen };
}

/** Bestätigung zurücknehmen: Die Warnung ist wieder offen. */
export function quittungAufheben(daten, schluessel) {
  return { ...daten, quittungen: (daten.quittungen ?? []).filter((x) => x.schluessel !== schluessel) };
}
