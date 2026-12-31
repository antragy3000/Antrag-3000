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
//                 Nur ein Merker dieses Computers.
//   antworten_anderswo, antworten_voll – wer nach dem Ende die letzten
//                 Antworten hat (Merker dieses Computers, siehe „Anderswo“ unten).
//
// Die Anfragen sind Stufe 2 (D3b-5c, Nutzer 06.12.2026): Alle Planungsrechner
// sehen dieselben. Nicht geteilt werden die Merker und die abgeholten Antworten.
//
// WAS an den Server geht, steht in stufen.js (anfrageMeldung, Wächter-Test):
// Zeitraum, Frist, ganze Tage/Halbtage und Kennungen – kein Freitext, keine
// Sperrtermine, keine Gründe.
//
// WARUM Anfragen nicht mit Strg+Z zurückgehen (mitAktuellenAnfragen): Eine
// Anfrage, die schon auf dem Server und am Handy steht, darf nicht still aus
// Dispo verschwinden – sonst bliebe sie dort stehen, ohne dass man sie hier
// noch beenden könnte.
import { datumGueltig, datumDeutsch, neueId, QUELLE_ANFRAGE } from "./bestand.js";
import { tagNummer, tagPlus, tagText } from "./termine.js";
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
  if (verbunden && !a.gemeldet) throw new Error("Die Anfrage ist noch nicht beim Server gelöscht. Das holt Dispo von selbst nach – oder „Jetzt melden“.");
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

/**
 * Der Server sagt: Diese Anfrage ist schon beendet (Grabstein, D3b-5a) – von
 * einem anderen Planungsrechner, oder hier vor dem Einlesen einer Sicherung.
 * Dann gilt das auch hier. Die Antworten, die Dispo schon hat, bleiben.
 * Beendet ist endgültig: Auch eine Änderung, die gerade unterwegs war, ändert
 * daran nichts mehr.
 */
const alsBeendet = (a, heute) => (a.beendet_am && a.gemeldet ? a : { ...a, beendet_am: a.beendet_am || heute, gemeldet: true, ...(a.antworten_voll ? {} : { antworten_anderswo: true }) });

/**
 * Antwort des Servers übernehmen (gesendet = [{id, stand}], ergebnisse =
 * [{anfrage_id, ergebnis}]).
 * - "ok": gemeldet – aber nur, wenn die Anfrage inzwischen nicht geändert wurde.
 * - "beendet": siehe alsBeendet. Kommt beides für dieselbe Anfrage, zählt das Ende.
 * - alles andere: bleibt offen und wird beim nächsten Mal wieder versucht.
 */
export function abgleichAnwenden(daten, gesendet, ergebnisse, heute) {
  const soll = new Map(gesendet.map((g) => [g.id, g.stand]));
  const mit = (wert) => new Set((ergebnisse ?? []).filter((e) => e?.ergebnis === wert).map((e) => e.anfrage_id));
  const ok = mit("ok");
  const beendet = mit("beendet");
  return {
    ...daten,
    anfragen: liste(daten).map((a) => {
      if (beendet.has(a.id)) return alsBeendet(a, heute);
      return ok.has(a.id) && soll.get(a.id) === stand(a) ? { ...a, gemeldet: true } : a;
    }),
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
// „meldungen“ und „abgeholt_am“ bleiben NUR hier (lokal, verschlüsselt),
// „klaeren“ sieht das ganze Team. anfrageMeldung (stufen.js) kennt keines
// dieser Felder – der Wächter-Test prüft das. Auch im Team holt
// jeder Planungsrechner die Antworten selbst (D3b-5): Sie liegen auf dem
// Server, bis die Anfrage endet.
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
 * Antwort des Servers ({anfragen: [kennung], meldungen: [...],
 * anfragen_beendet: [kennung]}) einarbeiten.
 * - Anfragen, die der Server als beendet nennt: auch hier beendet – NICHT neu
 *   melden, sonst käme eine beendete Anfrage zurück aufs Handy. (Ein älterer
 *   Server schickt das Feld nicht; dann gilt nur der Rest.)
 * - Anfragen, die der Server kennt: Antworten ersetzen (eine zurückgenommene
 *   Antwort verschwindet so auch hier).
 * - Anfragen, die der Server nicht kennt (z. B. ein anderes Gerät hat den Plan
 *   zurückgezogen): bleiben mit ihren Antworten; offene werden neu gemeldet.
 */
export function meldungenAnwenden(daten, antwort, jetzt, heute) {
  const bekannt = new Set((Array.isArray(antwort?.anfragen) ? antwort.anfragen : []).filter((x) => typeof x === "string"));
  const beendet = new Set((Array.isArray(antwort?.anfragen_beendet) ? antwort.anfragen_beendet : []).filter((x) => typeof x === "string"));
  const neu = new Map();
  for (const m of Array.isArray(antwort?.meldungen) ? antwort.meldungen : []) {
    if (typeof m?.anfrage_id !== "string" || typeof m?.person_id !== "string" || !bekannt.has(m.anfrage_id)) continue;
    if (!neu.has(m.anfrage_id)) neu.set(m.anfrage_id, new Map());
    neu.get(m.anfrage_id).set(m.person_id, m);
  }
  return {
    ...daten,
    anfragen: liste(daten).map((a) => {
      if (beendet.has(a.id)) return alsBeendet(a, heute);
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

/**
 * Direkt vor dem Löschen beim Server: Was dieser Abruf (jetzt) gerade noch
 * von dort bekommen hat, ist hier vollständig – egal, wer die Anfrage beendet
 * hat. WARUM schon vor dem Löschen merken: Geht die Antwort darauf verloren,
 * sagt der Server beim nächsten Mal nur noch „beendet“, nicht durch wen.
 */
export function vollstaendigMerken(daten, jetzt) {
  return {
    ...daten,
    anfragen: liste(daten).map((a) => {
      if (!a.beendet_am || a.gemeldet || a.abgeholt_am !== jetzt) return a;
      const { antworten_anderswo: _, ...rest } = a;
      return { ...rest, antworten_voll: true };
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
      geantwortet.push({ person: p, antworten, geaendert_am: a.meldungen[p.id].geaendert_am, klaeren: klaeren.has(p.id), zaehlung: zaehlung(a, antworten), uebernahme: uebernahmeStand(daten, a, p.id) });
    } else (mitLink.includes(p) ? fehlt : keinLink).push(p);
  }
  const nachName = (x, y) => (x.person ?? x).rufname.localeCompare((y.person ?? y).rufname, "de");
  return { geantwortet: geantwortet.sort(nachName), fehlt: fehlt.sort(nachName), keinLink: keinLink.sort(nachName), ohneAntworten: ohneAntworten(daten, a).sort(nachName) };
}

/** "Mo 05.01.2027" bzw. mit Halbtag "Mo 05.01.2027 vormittags" */
export function feldText(x) {
  const t = { "": "", v: " vormittags", a: " ab 14 Uhr" }[x.teil] ?? "";
  return `${tagText(x.tag)}${t}`;
}

// ---- Übernehmen (W4b-2) -------------------------------------------------------
//
// „Übernehmen“ macht aus den Antworten einer Person Sperrtermine:
//   kann nicht  -> Sperre (harte Warnung „Nicht verfügbar“)
//   vielleicht  -> Sperre mit weich: true (weiche Warnung „Vielleicht“)
//   kann        -> nichts
// Jede so entstandene Sperre trägt quelle = "anfrage:<Kennung>". Beim
// nächsten Übernehmen ersetzt Dispo NUR diese Sperren – selbst eingetragene
// Sperren (Urlaub …) bleiben immer unberührt. Ein Grund wird nie gesetzt.
//
// WARUM feste Kennungen (aus Anfrage, Person, erstem Tag, Halbtag) statt
// zufälliger: (1) Eine bestätigte Warnung („bewusst so“) hängt an der
// Kennung der Sperre – sie bleibt so beim erneuten Übernehmen bestehen.
// (2) „Schon übernommen?“ ist dann ein einfacher Vergleich „soll“ gegen
// „ist“, ohne gespeicherten Merker. Das bleibt auch nach Strg+Z richtig
// (Personen gehen mit zurück, Anfragen nicht).
//
// Halbtage: vormittags = 00:00–14:00, ab 14 Uhr = 14:00–23:59 (ein Tag
// endet in Dispo um 23:59). Sind beide Hälften gleich, wird es ein ganzer Tag.
// Aufeinanderfolgende ganze Tage mit gleicher Antwort werden zu einer Sperre.

export const quelleVon = (a) => QUELLE_ANFRAGE + a.id;
const HALB = { v: { von: "00:00", bis: HALBTAG_GRENZE }, a: { von: HALBTAG_GRENZE, bis: "23:59" } };

/** Die Sperren, die aus den Antworten einer Person folgen. */
export function sollSperren(a, personId) {
  const quelle = quelleVon(a);
  const kennung = (tag, teil) => `${a.id}-${personId}-${tag}${teil ? `-${teil}` : ""}`;
  const jeTag = new Map();
  for (const x of antwortenVon(a, personId)) jeTag.set(x.tag, { ...(jeTag.get(x.tag) ?? {}), [x.teil || "ganz"]: x.wert });
  const ganz = [];
  const halb = [];
  for (const [tag, w] of [...jeTag].sort(([x], [y]) => x.localeCompare(y))) {
    if (!a.halbtage) {
      if (w.ganz !== "kann") ganz.push({ tag, wert: w.ganz });
    } else if (w.v && w.v === w.a) {
      if (w.v !== "kann") ganz.push({ tag, wert: w.v });
    } else {
      for (const teil of ["v", "a"]) if (w[teil] && w[teil] !== "kann") halb.push({ tag, teil, wert: w[teil] });
    }
  }
  // Ganze Tage am Stück mit gleicher Antwort zusammenfassen.
  const strecken = [];
  for (const g of ganz) {
    const letzte = strecken.at(-1);
    if (letzte && letzte.wert === g.wert && tagPlus(letzte.bis, 1) === g.tag) letzte.bis = g.tag;
    else strecken.push({ von: g.tag, bis: g.tag, wert: g.wert });
  }
  const sperren = [
    ...strecken.map((s) => ({ id: kennung(s.von, ""), von_datum: s.von, bis_datum: s.bis, ganztags: true, von: "", bis: "", grund: "", quelle, weich: s.wert === "vielleicht" })),
    ...halb.map((h) => ({ id: kennung(h.tag, h.teil), von_datum: h.tag, bis_datum: h.tag, ganztags: false, von: HALB[h.teil].von, bis: HALB[h.teil].bis, grund: "", quelle, weich: h.wert === "vielleicht" })),
  ];
  return sperren.sort((x, y) => x.von_datum.localeCompare(y.von_datum) || x.von.localeCompare(y.von));
}

/** Die schon übernommenen Sperren dieser Anfrage bei einer Person. */
export const istSperren = (person, a) => (person?.sperrtermine ?? []).filter((s) => s.quelle === quelleVon(a));

const sperrSchluessel = (s) => [s.id, s.von_datum, s.bis_datum, s.ganztags !== false ? 1 : 0, s.von, s.bis, s.weich ? 1 : 0].join("|");
const gleicheSperren = (x, y) => x.map(sperrSchluessel).sort().join("\n") === y.map(sperrSchluessel).sort().join("\n");

// ---- Anderswo (D3b-5d) ---------------------------------------------------------
//
// Jeder Planungsrechner holt die Antworten selbst. Nach dem Beenden holt EINER
// sie ein letztes Mal, dann löscht der Server sie. Auf den ANDEREN liegt
// danach vielleicht nur ein älterer Teil. Würde dort jemand „Übernehmen“
// drücken, ersetzte der ältere Teil die Sperrtermine aus den vollständigen
// Antworten. Darum geht das Übernehmen dann nur auf dem, der sie zuletzt
// geholt hat (antworten_voll). Meist ist das der, auf dem beendet wurde – war
// der gerade offline, hat es ein anderer erledigt.
export const ANDERSWO = "Die letzten Antworten hat ein anderer Planungsrechner abgeholt. Übernehmen geht nur dort.";

/**
 * Stand des Übernehmens für eine Person:
 * "nichts" (nichts zu übernehmen, z. B. überall „kann“), "uebernommen",
 * "neu" (noch nie übernommen), "geaendert" (Antworten haben sich geändert),
 * "ohne_antworten" (übernommene Sperren da, aber gerade keine Antworten),
 * "anderswo" (die letzten Antworten hat ein anderer Planungsrechner, siehe oben).
 *
 * WARUM „ohne_antworten“ eigens: Antworten können hier verschwinden, ohne
 * dass die Person es sich anders überlegt hat (Plan zurückgezogen und neu
 * geteilt, Aufräumen auf dem Server, Person aus der Anfrage genommen). Dann
 * darf „Übernehmen“ ihre Sperren NICHT still löschen – das geht nur mit dem
 * eigenen, ausdrücklichen Knopf „Übernommene Sperren entfernen“.
 */
export function uebernahmeStand(daten, a, personId) {
  if (a.antworten_anderswo) return "anderswo";
  const soll = sollSperren(a, personId);
  const ist = istSperren(person(daten, personId), a);
  if (!antwortenVon(a, personId).length && ist.length) return "ohne_antworten";
  if (gleicheSperren(soll, ist)) return soll.length ? "uebernommen" : "nichts";
  return ist.length ? "geaendert" : "neu";
}

export const UEBERNAHME_TEXT = {
  nichts: "nichts zu übernehmen",
  uebernommen: "übernommen",
  neu: "noch nicht übernommen",
  geaendert: "geändert – neu übernehmen",
  ohne_antworten: "Sperren übernommen, aber keine Antworten mehr da",
  anderswo: "",
};

/**
 * Personen mit übernommenen Sperren dieser Anfrage, aber ohne passende
 * Antworten (auch nicht mehr Gefragte). Nur, wenn dieser Computer die
 * Antworten überhaupt hat: Die Sperrtermine kommen auch vom Team, die
 * Antworten nicht – „keine Antworten“ hieße dann nur „hier nicht abgeholt“.
 */
export function ohneAntworten(daten, a) {
  if (!a.abgeholt_am || a.antworten_anderswo) return [];
  return personen(daten).filter((p) => istSperren(p, a).length && !antwortenVon(a, p.id).length);
}

/** Die aus dieser Anfrage übernommenen Sperren einer Person entfernen (eigene Sperren bleiben). */
export function uebernommeneEntfernen(daten, anfrageId, personId) {
  const a = liste(daten).find((x) => x.id === anfrageId);
  if (!a) throw new Error("Diese Anfrage gibt es nicht mehr.");
  const quelle = quelleVon(a);
  return {
    ...daten,
    personen: personen(daten).map((p) => (p.id === personId ? { ...p, sperrtermine: (p.sperrtermine ?? []).filter((s) => s.quelle !== quelle) } : p)),
  };
}

/** Antworten einer Person als Sperrtermine übernehmen. -> neue daten */
export function uebernehmen(daten, anfrageId, personId) {
  const a = liste(daten).find((x) => x.id === anfrageId);
  if (!a) throw new Error("Diese Anfrage gibt es nicht mehr.");
  if (a.antworten_anderswo) throw new Error(ANDERSWO);
  if (!person(daten, personId)) throw new Error("Diese Person gibt es nicht mehr.");
  const quelle = quelleVon(a);
  const neu = sollSperren(a, personId);
  return {
    ...daten,
    personen: personen(daten).map((p) => (p.id === personId ? { ...p, sperrtermine: [...(p.sperrtermine ?? []).filter((s) => s.quelle !== quelle), ...neu] } : p)),
  };
}

/** Wer bei dieser Anfrage noch (neu) zu übernehmen ist. -> [person_id] */
export function nochZuUebernehmen(daten, a) {
  return (a.person_ids ?? []).filter((pid) => person(daten, pid) && ["neu", "geaendert"].includes(uebernahmeStand(daten, a, pid)));
}

/** Alle offenen Antworten einer Anfrage übernehmen. -> neue daten */
export function alleUebernehmen(daten, anfrageId) {
  const a = liste(daten).find((x) => x.id === anfrageId);
  if (!a) throw new Error("Diese Anfrage gibt es nicht mehr.");
  return nochZuUebernehmen(daten, a).reduce((d, pid) => uebernehmen(d, anfrageId, pid), daten);
}
