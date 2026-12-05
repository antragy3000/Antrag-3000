// Termin vorschlagen und Zusagen einholen (V1).
//
// Die Disposition legt einen Termin als ENTWURF an (Datum, Uhrzeit, Ort) und
// fragt die Beteiligten: „Kommst du?“ Sie antworten auf ihrer Handy-Seite mit
// „Ich komme“ oder „Ich kann nicht“ (kein Freitext). Dispo zeigt den Rücklauf;
// fest macht den Termin immer die Disposition selbst (Nutzer 05.12.2026: D1).
//
// daten.vorschlaege = [{ id, termin_id, frist, person_ids, ansprech_id,
//                        angelegt_am, beendet_am, gemeldet_stand }]
//   termin_id      – der Entwurf. Datum, Uhrzeit, Ort, Titel … stehen NUR am
//                    Termin; der Vorschlag liest sie beim Senden dort ab. So
//                    gibt es nie zwei Fassungen derselben Angabe.
//   person_ids     – wer gefragt wird. Beim Anlegen aus den Beteiligten
//                    vorbelegt, danach fest (wer später dazukommt, wird
//                    angezeigt, aber nicht von selbst gefragt).
//   gemeldet_stand – Fingerabdruck dessen, was der Server zuletzt bestätigt
//                    hat. WARUM ein Fingerabdruck statt „gemeldet: ja/nein“:
//                    Ändert jemand am Termin Datum, Uhrzeit oder Ort (auch per
//                    Strg+Z), muss der Vorschlag neu raus – ohne dass jede
//                    Stelle, die Termine ändert, daran denken muss.
//
// WAS an den Server geht, steht in stufen.js (vorschlagMeldung, Wächter-Test
// in tests/vorschlaege-test.mjs) – freigegeben in CLAUDE.md Punkt 4,
// Ergänzung „Zusagen einholen“ (05.12.2026). Die interne Notiz nie.
//
// WARUM Vorschläge nicht mit Strg+Z zurückgehen (mitAktuellenVorschlaegen):
// Ein Vorschlag, der schon auf dem Handy steht, darf nicht still aus Dispo
// verschwinden – sonst ließe er sich hier nicht mehr beenden. (Wie W4.)
import { datumGueltig, datumDeutsch, neueId } from "./bestand.js";
import { beteiligteAufloesen, tagPlus } from "./termine.js";

/** Höchstens so viele offene Vorschläge (der Server prüft dasselbe). */
export const VORSCHLAEGE_MAX = 100;
export const PERSONEN_MAX = 500;
/** Standard-Frist: in einer Woche – aber spätestens am Tag vor dem Termin. */
export const FRIST_TAGE = 7;

const liste = (daten) => daten?.vorschlaege ?? [];
const personen = (daten) => daten?.personen ?? [];
const person = (daten, id) => personen(daten).find((p) => p.id === id) ?? null;
const termin = (daten, id) => (daten?.termine ?? []).find((t) => t.id === id) ?? null;

export const terminVon = (daten, v) => termin(daten, v?.termin_id);
/** Der laufende (nicht beendete) Vorschlag zu einem Termin – höchstens einer. */
export const zuTermin = (daten, terminId) => liste(daten).find((v) => v.termin_id === terminId && !v.beendet_am) ?? null;
export const offeneVorschlaege = (daten) => liste(daten).filter((v) => !v.beendet_am);

/**
 * Taugt dieser Termin für einen Vorschlag? -> "" oder ein Satz, warum nicht.
 * Nur gespeicherte Entwürfe im gültigen Plan, nicht vorbei, nicht Teil einer
 * Serie (Serien kommen später – eine Serien-Änderung würde sonst still
 * viele Vorschläge gleichzeitig ändern).
 */
export function geeignet(daten, t, heute) {
  if (!t || !termin(daten, t.id)) return "Bitte den Termin zuerst speichern.";
  if (t.status !== "entwurf") return "Zusagen einholen geht nur bei Entwürfen.";
  if (t.serie) return "Für Termine einer Serie geht das noch nicht.";
  if (!datumGueltig(t.datum) || t.datum < heute) return "Der Termin ist schon vorbei.";
  return "";
}

/** Wer laut Beteiligten dabei ist (nicht archiviert) – Vorschlag fürs Fragen. */
export function beteiligteIds(daten, t) {
  try {
    return beteiligteAufloesen(daten, Array.isArray(t?.beteiligte) ? t.beteiligte : [])
      .personen.filter((p) => !p.archiviert)
      .map((p) => p.id);
  } catch {
    return [];
  }
}

/** Beteiligte, die (noch) nicht gefragt sind – z. B. später dazugekommen. */
export const nichtGefragt = (daten, v) => {
  const gefragt = new Set(v?.person_ids ?? []);
  return beteiligteIds(daten, terminVon(daten, v)).filter((id) => !gefragt.has(id));
};

/** Frist-Vorschlag: heute + FRIST_TAGE, aber höchstens der Tag vor dem Termin (nie vor heute). */
export function standardFrist(t, heute) {
  let f = tagPlus(heute, FRIST_TAGE);
  const vorher = tagPlus(t.datum, -1);
  if (f > vorher) f = vorher;
  return f < heute ? heute : f;
}

/**
 * Eingaben prüfen. f = { frist, person_ids, ansprech_id }. alt = bisheriger
 * Stand beim Ändern (eine vergangene Frist darf dann bleiben).
 * -> { fehler: {feld: Satz}, wert }
 */
export function vorschlagPruefen(daten, t, f, heute, alt = null) {
  const fehler = {};
  const gewaehlt = new Set(Array.isArray(f?.person_ids) ? f.person_ids : []);
  const a = person(daten, f?.ansprech_id);
  const wert = {
    frist: String(f?.frist ?? ""),
    // Nur Personen, die es gibt und die nicht archiviert sind (Reihenfolge wie im Bestand).
    person_ids: personen(daten)
      .filter((p) => gewaehlt.has(p.id) && !p.archiviert)
      .map((p) => p.id),
    ansprech_id: a && !a.archiviert ? a.id : "",
  };
  if (!datumGueltig(wert.frist)) fehler.frist = "Bitte eine Frist wählen („bitte bis … antworten“).";
  else if (t && datumGueltig(t.datum) && wert.frist > t.datum) fehler.frist = "Die Frist liegt nach dem Termin.";
  else if (wert.frist < heute && wert.frist !== alt?.frist) fehler.frist = "Die Frist liegt in der Vergangenheit.";
  if (!wert.person_ids.length) fehler.person_ids = "Bitte mindestens eine Person auswählen.";
  else if (wert.person_ids.length > PERSONEN_MAX) fehler.person_ids = `Höchstens ${PERSONEN_MAX} Personen.`;
  return { fehler, wert };
}

function pruefenOderWerfen(daten, t, f, heute, alt) {
  const { fehler, wert } = vorschlagPruefen(daten, t, f, heute, alt);
  const satz = Object.values(fehler)[0];
  if (satz) throw new Error(satz);
  return wert;
}

/** Neuer Vorschlag für einen gespeicherten Entwurf. -> neue daten */
export function vorschlagAnlegen(daten, terminId, f, heute, id = "vs" + neueId()) {
  const t = termin(daten, terminId);
  const warum = geeignet(daten, t, heute);
  if (warum) throw new Error(warum);
  if (zuTermin(daten, terminId)) throw new Error("Für diesen Termin werden schon Zusagen eingeholt.");
  if (offeneVorschlaege(daten).length >= VORSCHLAEGE_MAX) throw new Error(`Höchstens ${VORSCHLAEGE_MAX} offene Vorschläge – bitte erst alte beenden.`);
  const wert = pruefenOderWerfen(daten, t, f, heute, null);
  const neu = { id, termin_id: terminId, ...wert, angelegt_am: heute, beendet_am: null, gemeldet_stand: "" };
  return { ...daten, vorschlaege: [...liste(daten), neu] };
}

/** Frist, Gefragte oder Ansprechperson ändern. -> neue daten */
export function vorschlagAendern(daten, id, f, heute) {
  const alt = liste(daten).find((v) => v.id === id && !v.beendet_am);
  if (!alt) throw new Error("Diesen Vorschlag gibt es nicht (mehr) oder er ist beendet.");
  const wert = pruefenOderWerfen(daten, terminVon(daten, alt), f, heute, alt);
  return { ...daten, vorschlaege: liste(daten).map((v) => (v.id === id ? { ...v, ...wert } : v)) };
}

/** Vorschlag beenden: verschwindet von den Handy-Seiten (der Termin bleibt, wie er ist). */
export function vorschlagBeenden(daten, id, heute) {
  if (!liste(daten).some((v) => v.id === id && !v.beendet_am)) throw new Error("Diesen Vorschlag gibt es nicht (mehr) oder er ist schon beendet.");
  return { ...daten, vorschlaege: liste(daten).map((v) => (v.id === id ? { ...v, beendet_am: heute } : v)) };
}

/**
 * „offen“ | „frist_vorbei“ – läuft (steht am Handy)
 * „beendet“ | „fest“ | „abgesagt“ | „termin_weg“ | „vorbei“ – läuft nicht mehr.
 * WARUM abgeleitet statt gespeichert: Macht jemand den Termin im
 * Termin-Fenster fest, sagt ihn ab oder löscht ihn, endet der Vorschlag von
 * selbst – ohne dass das Termin-Fenster davon wissen muss.
 */
export function zustand(daten, v, heute) {
  if (v.beendet_am) return "beendet";
  const t = terminVon(daten, v);
  if (!t) return "termin_weg";
  if (t.status === "fest") return "fest";
  if (t.status === "abgesagt") return "abgesagt";
  if (t.datum < heute) return "vorbei";
  if (v.frist < heute) return "frist_vorbei";
  return "offen";
}
export const laeuft = (z) => z === "offen" || z === "frist_vorbei";

export function zustandText(daten, v, heute) {
  switch (zustand(daten, v, heute)) {
    case "offen":
      return `Bitte bis ${datumDeutsch(v.frist)} antworten`;
    case "frist_vorbei":
      return `Frist war am ${datumDeutsch(v.frist)} – Antworten gehen noch`;
    case "fest":
      return "Termin ist fest – Anfrage beendet";
    case "abgesagt":
      return "Termin abgesagt – Anfrage beendet";
    case "termin_weg":
      return "Termin gelöscht – Anfrage beendet";
    case "vorbei":
      return "Termin ist vorbei – Anfrage beendet";
    default:
      return `Beendet am ${datumDeutsch(v.beendet_am)}`;
  }
}

/**
 * Beendeten Vorschlag aus der Liste nehmen – erst, wenn der Server ihn
 * gelöscht hat oder Dispo mit keinem Team verbunden ist.
 */
export function vorschlagEntfernen(daten, id, verbunden, heute) {
  const v = liste(daten).find((x) => x.id === id);
  if (!v) throw new Error("Diesen Vorschlag gibt es nicht (mehr).");
  if (laeuft(zustand(daten, v, heute))) throw new Error("Der Vorschlag läuft noch – bitte erst beenden.");
  if (verbunden && v.gemeldet_stand !== WEG) throw new Error("Der Vorschlag ist noch nicht beim Server gelöscht. Bitte erst „Jetzt melden“.");
  return { ...daten, vorschlaege: liste(daten).filter((x) => x.id !== id) };
}

// ---- Fassung und Abgleich mit dem Server ------------------------------------

/**
 * Die „Fassung“ eines Vorschlags: Datum, Uhrzeit und Ort. Jede Antwort gilt
 * für genau eine Fassung – ändert sich eine davon, verfallen die alten
 * Antworten („geändert – bitte neu antworten“). Titel, Hinweis oder Frist zu
 * ändern lässt die Antworten stehen.
 */
export const fassung = (t) => [t?.datum ?? "", t?.von ?? "", t?.bis ?? "", t?.raum_id ?? ""].join("|");

/** Stand „vom Server gelöscht“. */
export const WEG = "weg";

/** Fingerabdruck dessen, was an den Server gehen muss (WEG = entfernen). */
export function stand(daten, v, heute) {
  if (!laeuft(zustand(daten, v, heute))) return WEG;
  const t = terminVon(daten, v);
  return [fassung(t), t.art, t.titel ?? "", t.produktion_id ?? "", t.hinweis ?? "", v.frist, (v.person_ids ?? []).join(","), v.ansprech_id ?? ""].join("¦");
}

/** Vorschläge, deren Stand der Server noch nicht kennt. */
export const ungemeldet = (daten, heute) => liste(daten).filter((v) => v.gemeldet_stand !== stand(daten, v, heute));

/** Neue Team-Verbindung, getrennt oder Sicherung eingelesen: alles neu melden. */
export const alleUngemeldet = (daten) => ({ ...daten, vorschlaege: liste(daten).map((v) => ({ ...v, gemeldet_stand: "" })) });

/**
 * Antwort des Servers übernehmen. gesendet = [{id, stand}] (was beim Senden
 * galt), ergebnisse = [{vorschlag_id, ergebnis}]. Nur wenn der Stand
 * „unterwegs“ gleich geblieben ist, gilt er als gemeldet.
 */
export function abgleichAnwenden(daten, gesendet, ergebnisse, heute) {
  const soll = new Map(gesendet.map((g) => [g.id, g.stand]));
  const ok = new Set((ergebnisse ?? []).filter((e) => e?.ergebnis === "ok").map((e) => e.vorschlag_id));
  return {
    ...daten,
    vorschlaege: liste(daten).map((v) => {
      const jetzt = stand(daten, v, heute);
      return ok.has(v.id) && soll.get(v.id) === jetzt ? { ...v, gemeldet_stand: jetzt } : v;
    }),
  };
}

/** Für Strg+Z: Vorschläge gehen nicht mit zurück (siehe Kopf der Datei). */
export function mitAktuellenVorschlaegen(vorher, jetzt) {
  return { ...vorher, vorschlaege: liste(jetzt) };
}
