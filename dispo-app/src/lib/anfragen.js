// Verfügbarkeit anfragen (Web-App W4a).
//
// Die Planenden fragen für einen Zeitraum an („Bitte bis 15.12. für Januar
// eintragen“). Die gefragten Personen sehen die Anfrage auf ihrer Handy-Seite
// (über ihren persönlichen Link) und antworten je Tag – oder je Halbtag
// (Vormittag bis 14 Uhr / ab 14 Uhr) – mit „kann“, „kann nicht“ oder
// „vielleicht“. Die Antworten holt Dispo in den Eingang (W4b, unten).
//
// daten.anfragen = [{ id, von_datum, bis_datum, frist, halbtage, person_ids,
//                     ansprech_id, angelegt_am, beendet_am, gemeldet }]
//   frist       – „Bitte bis … eintragen“. Antworten gehen auch danach noch
//                 (bis der Zeitraum vorbei ist) – lieber spät als gar nicht.
//   ansprech_id – Person, bei der man sich bei Fragen meldet (nur ihr
//                 Rufname erscheint auf der Handy-Seite). Leer = keine.
//   beendet_am  – „Anfrage beenden“: Der Server löscht sie samt Antworten.
//   gemeldet    – der Server kennt den aktuellen Stand (wie bei den Links).
//
// WAS an den Server geht, steht in stufen.js (anfrageMeldung, Wächter-Test):
// Zeitraum, Frist, ganze Tage/Halbtage und Kennungen – kein Freitext, keine
// Sperrtermine, keine Gründe.
//
// WARUM Anfragen nicht mit Strg+Z zurückgehen (mitAktuellenAnfragen): Eine
// Anfrage, die schon auf dem Server und am Handy steht, darf nicht still aus
// Dispo verschwinden – sonst bliebe sie dort stehen, ohne dass man sie hier
// noch beenden könnte.
import { datumGueltig, datumDeutsch, neueId } from "./bestand.js";
import { tagNummer, tagText } from "./termine.js";
import { linkVon, status as linkStatus } from "./weblinks.js";

/** Längster Zeitraum (wie der Server: etwa ein Quartal). */
export const TAGE_MAX = 92;
/** Höchstens so viele offene Anfragen (wie der Server). */
export const ANFRAGEN_MAX = 50;
export const PERSONEN_MAX = 500;
/** Grenze zwischen den Halbtagen. */
export const HALBTAG_GRENZE = "14:00";

const liste = (daten) => daten?.anfragen ?? [];
const personen = (daten) => daten?.personen ?? [];
const person = (daten, id) => personen(daten).find((p) => p.id === id) ?? null;

export const tageAnzahl = (a) => tagNummer(a.bis_datum) - tagNummer(a.von_datum) + 1;
export const offeneAnfragen = (daten) => liste(daten).filter((a) => !a.beendet_am);
export const beendeteAnfragen = (daten) => liste(daten).filter((a) => a.beendet_am);

/**
 * Eingaben prüfen. f = { von_datum, bis_datum, frist, halbtage, person_ids,
 * ansprech_id }. alt = bisheriger Stand beim Ändern (eine Frist, die schon
 * vorbei ist, darf dann bleiben). -> { fehler: {feld: Satz}, wert }
 */
export function anfragePruefen(daten, f, heute, alt = null) {
  const fehler = {};
  const gewaehlt = new Set(Array.isArray(f?.person_ids) ? f.person_ids : []);
  const wert = {
    von_datum: String(f?.von_datum ?? ""),
    bis_datum: String(f?.bis_datum ?? ""),
    frist: String(f?.frist ?? ""),
    halbtage: !!f?.halbtage,
    // Nur Personen, die es gibt und die nicht archiviert sind (Reihenfolge wie im Bestand).
    person_ids: personen(daten)
      .filter((p) => gewaehlt.has(p.id) && !p.archiviert)
      .map((p) => p.id),
    ansprech_id: person(daten, f?.ansprech_id) && !person(daten, f.ansprech_id).archiviert ? f.ansprech_id : "",
  };
  if (!datumGueltig(wert.von_datum)) fehler.von_datum = "Bitte den ersten Tag wählen.";
  else if (!datumGueltig(wert.bis_datum)) fehler.bis_datum = "Bitte den letzten Tag wählen.";
  else if (wert.bis_datum < wert.von_datum) fehler.bis_datum = "Der letzte Tag liegt vor dem ersten.";
  else if (tageAnzahl(wert) > TAGE_MAX) fehler.bis_datum = `Höchstens ${TAGE_MAX} Tage auf einmal – bitte in zwei Anfragen teilen.`;
  else if (wert.bis_datum < heute) fehler.bis_datum = "Der Zeitraum ist schon vorbei.";
  if (!datumGueltig(wert.frist)) fehler.frist = "Bitte eine Frist wählen („bitte bis … eintragen“).";
  else if (datumGueltig(wert.bis_datum) && wert.frist > wert.bis_datum) fehler.frist = "Die Frist liegt nach dem Zeitraum.";
  else if (wert.frist < heute && wert.frist !== alt?.frist) fehler.frist = "Die Frist liegt in der Vergangenheit.";
  if (!wert.person_ids.length) fehler.person_ids = "Bitte mindestens eine Person auswählen.";
  else if (wert.person_ids.length > PERSONEN_MAX) fehler.person_ids = `Höchstens ${PERSONEN_MAX} Personen.`;
  return { fehler, wert };
}

function pruefenOderWerfen(daten, f, heute, alt) {
  const { fehler, wert } = anfragePruefen(daten, f, heute, alt);
  const satz = Object.values(fehler)[0];
  if (satz) throw new Error(satz);
  return wert;
}

/** Neue Anfrage. -> neue daten */
export function anfrageAnlegen(daten, f, heute, id = "an" + neueId()) {
  if (offeneAnfragen(daten).length >= ANFRAGEN_MAX) throw new Error(`Höchstens ${ANFRAGEN_MAX} offene Anfragen – bitte erst alte beenden.`);
  const wert = pruefenOderWerfen(daten, f, heute, null);
  const neu = { id, ...wert, angelegt_am: heute, beendet_am: null, gemeldet: false };
  return { ...daten, anfragen: [...liste(daten), neu] };
}

/** Offene Anfrage ändern. Schon gegebene Antworten, die nicht mehr passen, löscht der Server. */
export function anfrageAendern(daten, id, f, heute) {
  const alt = liste(daten).find((a) => a.id === id && !a.beendet_am);
  if (!alt) throw new Error("Diese Anfrage gibt es nicht (mehr) oder sie ist beendet.");
  const wert = pruefenOderWerfen(daten, f, heute, alt);
  return { ...daten, anfragen: liste(daten).map((a) => (a.id === id ? { ...a, ...wert, gemeldet: false } : a)) };
}

/** Anfrage beenden: verschwindet von den Handy-Seiten, der Server löscht die Antworten. */
export function anfrageBeenden(daten, id, heute) {
  if (!liste(daten).some((a) => a.id === id && !a.beendet_am)) throw new Error("Diese Anfrage gibt es nicht (mehr) oder sie ist schon beendet.");
  return { ...daten, anfragen: liste(daten).map((a) => (a.id === id ? { ...a, beendet_am: heute, gemeldet: false } : a)) };
}

/**
 * Beendete Anfrage ganz aus der Liste nehmen – erst, wenn der Server sie
 * gelöscht hat (gemeldet) oder Dispo mit keinem Team verbunden ist.
 */
export function anfrageEntfernen(daten, id, verbunden) {
  const a = liste(daten).find((x) => x.id === id);
  if (!a?.beendet_am) throw new Error("Nur beendete Anfragen lassen sich entfernen.");
  if (verbunden && !a.gemeldet) throw new Error("Die Anfrage ist noch nicht beim Server gelöscht. Bitte erst „Jetzt melden“.");
  return { ...daten, anfragen: liste(daten).filter((x) => x.id !== id) };
}

/** "offen" | "frist_vorbei" | "vorbei" | "beendet" */
export function zustand(a, heute) {
  if (a.beendet_am) return "beendet";
  if (a.bis_datum < heute) return "vorbei";
  if (a.frist < heute) return "frist_vorbei";
  return "offen";
}

export const zeitraumText = (a) => (a.von_datum === a.bis_datum ? datumDeutsch(a.von_datum) : `${datumDeutsch(a.von_datum)} – ${datumDeutsch(a.bis_datum)}`);

export function zustandText(a, heute) {
  switch (zustand(a, heute)) {
    case "offen":
      return `Bitte bis ${datumDeutsch(a.frist)} eintragen`;
    case "frist_vorbei":
      return `Frist war am ${datumDeutsch(a.frist)} – Antworten gehen noch`;
    case "vorbei":
      return "Zeitraum vorbei – bitte beenden";
    default:
      return `Beendet am ${datumDeutsch(a.beendet_am)}`;
  }
}

/**
 * Wer ist gefragt – und wer kann überhaupt antworten? Antworten geht nur
 * mit einem gültigen Link. -> { mitLink: [person], ohneLink: [person] }
 */
export function gefragte(daten, a, heute) {
  const mitLink = [];
  const ohneLink = [];
  for (const id of a.person_ids ?? []) {
    const p = person(daten, id);
    if (!p) continue;
    (linkStatus(daten, linkVon(daten, id), heute) === "aktiv" ? mitLink : ohneLink).push(p);
  }
  return { mitLink, ohneLink };
}

export const namen = (liste) => liste.map((p) => p.rufname).join(", ");

// ---- Abgleich mit dem Server (wie bei den Links, weblinks.js) ---------------

export const ungemeldet = (daten) => liste(daten).filter((a) => !a.gemeldet);

/** Neue Team-Verbindung, getrennt oder Sicherung eingelesen: alles neu melden. */
export const alleUngemeldet = (daten) => ({ ...daten, anfragen: liste(daten).map((a) => ({ ...a, gemeldet: false })) });

/** Fingerabdruck des gesendeten Stands (gegen Änderungen „unterwegs“). */
export const stand = (a) =>
  a.beendet_am ? "beendet" : [a.von_datum, a.bis_datum, a.frist, a.halbtage ? 1 : 0, (a.person_ids ?? []).join(","), a.ansprech_id ?? ""].join("|");

/** Antwort des Servers übernehmen (gesendet = [{id, stand}], ergebnisse = [{anfrage_id, ergebnis}]). */
export function abgleichAnwenden(daten, gesendet, ergebnisse) {
  const soll = new Map(gesendet.map((g) => [g.id, g.stand]));
  const ok = new Set((ergebnisse ?? []).filter((e) => e?.ergebnis === "ok").map((e) => e.anfrage_id));
  return {
    ...daten,
    anfragen: liste(daten).map((a) => (ok.has(a.id) && soll.get(a.id) === stand(a) ? { ...a, gemeldet: true } : a)),
  };
}

/** Für Strg+Z: Anfragen gehen nicht mit zurück (siehe Kopf der Datei). */
export function mitAktuellenAnfragen(vorher, jetzt) {
  return { ...vorher, anfragen: liste(jetzt) };
}

// ---- Antworten abholen (W4b) -------------------------------------------------
//
// Die Antworten holt Dispo vom Server (team.meldungenAbholen) und legt sie an
// die eigene Anfrage:
//   a.meldungen  = { [person_id]: { antworten: [{tag, teil, wert}], geaendert_am } }
//   a.klaeren    = [person_id]   – „Klären“: nur eine Markierung für Planende
//   a.abgeholt_am = Zeitpunkt des letzten Abholens
// Sie bleiben NUR hier (lokal, verschlüsselt). anfrageMeldung (stufen.js)
// kennt diese Felder nicht – der Wächter-Test prüft das.
//
// WARUM jedes Feld neu gebaut und beim Lesen nochmal geprüft wird: Was vom
// Server kommt, ist fremde Eingabe. Und die Anfrage kann sich hier danach
// ändern (anderer Zeitraum, Halbtage aus, Person nicht mehr gefragt) – dann
// zählen alte Antworten, die nicht mehr passen, nicht mehr.

export const WERTE = ["kann", "vielleicht", "kann_nicht"];
export const WERT_TEXT = { kann: "kann", vielleicht: "vielleicht", kann_nicht: "kann nicht" };

const teileVon = (a) => (a.halbtage ? ["v", "a"] : [""]);
const kurzText = (s, n) => (typeof s === "string" ? s.slice(0, n) : "");

/** Antworten gegen die Anfrage prüfen (Tag im Zeitraum, passender Halbtag, bekannter Wert, je Feld einmal). */
export function antwortenPruefen(a, roh) {
  if (!Array.isArray(roh)) return [];
  const teile = teileVon(a);
  const gesehen = new Set();
  const gut = [];
  for (const x of roh.slice(0, TAGE_MAX * 2 + 2)) {
    const tag = typeof x?.tag === "string" ? x.tag : "";
    const teil = typeof x?.teil === "string" ? x.teil : "";
    const wert = typeof x?.wert === "string" ? x.wert : "";
    if (!datumGueltig(tag) || tag < a.von_datum || tag > a.bis_datum) continue;
    if (!teile.includes(teil) || !WERTE.includes(wert)) continue;
    const k = `${tag}|${teil}`;
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    gut.push({ tag, teil, wert });
  }
  return gut.sort((x, y) => (x.tag === y.tag ? x.teil.localeCompare(y.teil) : x.tag.localeCompare(y.tag)));
}

/** Die Antworten einer Person, die (noch) zur Anfrage passen. */
export function antwortenVon(a, personId) {
  if (!(a.person_ids ?? []).includes(personId)) return [];
  return antwortenPruefen(a, a.meldungen?.[personId]?.antworten);
}

/**
 * Antwort des Servers ({anfragen: [kennung], meldungen: [...]}) einarbeiten.
 * - Anfragen, die der Server kennt: Antworten ersetzen (eine zurückgenommene
 *   Antwort verschwindet so auch hier).
 * - Anfragen, die der Server nicht kennt (z. B. ein anderes Gerät hat den Plan
 *   zurückgezogen): bleiben mit ihren Antworten; offene werden neu gemeldet.
 */
export function meldungenAnwenden(daten, antwort, jetzt, heute) {
  const bekannt = new Set((Array.isArray(antwort?.anfragen) ? antwort.anfragen : []).filter((x) => typeof x === "string"));
  const neu = new Map();
  for (const m of Array.isArray(antwort?.meldungen) ? antwort.meldungen : []) {
    if (typeof m?.anfrage_id !== "string" || typeof m?.person_id !== "string" || !bekannt.has(m.anfrage_id)) continue;
    if (!neu.has(m.anfrage_id)) neu.set(m.anfrage_id, new Map());
    neu.get(m.anfrage_id).set(m.person_id, m);
  }
  return {
    ...daten,
    anfragen: liste(daten).map((a) => {
      if (!bekannt.has(a.id)) {
        const nochmal = a.gemeldet && !a.beendet_am && zustand(a, heute) !== "vorbei";
        return nochmal ? { ...a, gemeldet: false } : a;
      }
      const meldungen = {};
      for (const [pid, m] of neu.get(a.id) ?? []) {
        if (!(a.person_ids ?? []).includes(pid)) continue;
        const antworten = antwortenPruefen(a, m.antworten);
        if (antworten.length) meldungen[pid] = { antworten, geaendert_am: kurzText(m.geaendert_am, 30) };
      }
      return { ...a, meldungen, abgeholt_am: jetzt };
    }),
  };
}

/** „Klären“ an/aus – nur eine Markierung, ändert nichts am Plan. */
export function klaerenUmschalten(daten, anfrageId, personId) {
  return {
    ...daten,
    anfragen: liste(daten).map((a) => {
      if (a.id !== anfrageId) return a;
      const k = new Set(a.klaeren ?? []);
      if (k.has(personId)) k.delete(personId);
      else k.add(personId);
      return { ...a, klaeren: [...k] };
    }),
  };
}

/** Zählung je Wert, plus wie viele Felder noch leer sind. */
export function zaehlung(a, antworten) {
  const z = { kann: 0, vielleicht: 0, kann_nicht: 0, leer: 0 };
  for (const x of antworten) z[x.wert]++;
  z.leer = Math.max(0, tageAnzahl(a) * teileVon(a).length - antworten.length);
  return z;
}

/**
 * Übersicht je Anfrage: wer hat geantwortet, wer fehlt noch, wer kann gar
 * nicht antworten (kein gültiger Link). Wer schon geantwortet hat, zählt als
 * „geantwortet“, auch wenn sein Link inzwischen abgelaufen ist.
 */
export function uebersicht(daten, a, heute) {
  const { mitLink, ohneLink } = gefragte(daten, a, heute);
  const klaeren = new Set(a.klaeren ?? []);
  const geantwortet = [];
  const fehlt = [];
  const keinLink = [];
  for (const p of [...mitLink, ...ohneLink]) {
    const antworten = antwortenVon(a, p.id);
    if (antworten.length) {
      geantwortet.push({ person: p, antworten, geaendert_am: a.meldungen[p.id].geaendert_am, klaeren: klaeren.has(p.id), zaehlung: zaehlung(a, antworten) });
    } else (mitLink.includes(p) ? fehlt : keinLink).push(p);
  }
  const nachName = (x, y) => (x.person ?? x).rufname.localeCompare((y.person ?? y).rufname, "de");
  return { geantwortet: geantwortet.sort(nachName), fehlt: fehlt.sort(nachName), keinLink: keinLink.sort(nachName) };
}

/** "Mo 05.01.2027" bzw. mit Halbtag "Mo 05.01.2027 vormittags" */
export function feldText(x) {
  const t = { "": "", v: " vormittags", a: " ab 14 Uhr" }[x.teil] ?? "";
  return `${tagText(x.tag)}${t}`;
}
