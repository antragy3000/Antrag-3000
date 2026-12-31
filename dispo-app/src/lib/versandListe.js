// „Zuletzt verschickt“ (Plan: docs-intern/dispo-plaene-senden-plan.md, S4).
//
// Dispo merkt sich, welches Blatt wann an wen vorbereitet oder verschickt
// wurde, und erkennt, ob es sich seitdem geändert hat. Wie EIN Vermerk
// aussieht, steht in versand.js (vermerk, alsVerschickt, fingerabdruck,
// vermerkZustand) – hier die LISTE daten.versand.
//
// Datenstufe (CLAUDE.md Punkt 4, „Pläne verschicken“, 18.12.2026): Stufe 2 –
// verlässt das Gerät nur team-verschlüsselt, für die Planungsrechner des Teams.
// Nie Adressen, Betreff oder Text, nur Kennungen. Wie zwei Rechner sich
// einigen, steht in teamMitwirkende.js.
//
// WARUM der Vermerk nicht mit Strg+Z zurückgeht: Eine abgeschickte Mail
// lässt sich nicht zurückholen – also darf Rückgängig auch nicht so tun,
// als wäre sie nie rausgegangen (wie bei Links und Anfragen).
import { datumGueltig } from "./bestand.js";
import { tagPlus } from "./termine.js";
import { wochenStart } from "./plan.js";
import { tagesDispo, wochenDispo } from "./ausgabe.js";
import { probeplanBlatt } from "./probeplanPdf.js";
import { mappeModell } from "./gastspielPdf.js";
import { gastspielSpanne } from "./gastspiele.js";
import { alsDok, auswahlAuswerten, zeitraumListe } from "./spielplan.js";
import * as v from "./versand.js";
import { alleGruppen, mitglieder, alsZeile } from "./personengruppen.js";

// So lange nach dem letzten Tag des Blatts bleibt ein Vermerk stehen. Wer
// wann welchen Plan bekam, braucht danach niemand mehr.
export const AUFHEBEN_TAGE = 365;

/** Nur brauchbare Einträge: Ein kaputter darf nie die ganze Seite leeren. */
const brauchbar = (x) =>
  !!x && typeof x === "object" && typeof x.id === "string" && v.ARTEN.includes(x.art) && datumGueltig(x.datum) && Array.isArray(x.empfaenger) && typeof x.vorbereitet_am === "string" &&
  (x.art !== "spielplan" || (datumGueltig(x.optionen?.bis) && x.optionen.bis >= x.datum));
const liste = (daten) => (Array.isArray(daten?.versand) ? daten.versand.filter(brauchbar) : []);

const gastspielVon = (daten, x) => (daten.gastspiele ?? []).find((g) => g.id === x.optionen?.gastspiel_id);

/** Letzter Tag, um den es auf dem Blatt geht. Ein Gastspiel kann sich verschieben – es gilt seine heutige Spanne. */
export const letzterTag = (daten, x) => (x.art === "mappe" ? gastspielSpanne(daten, x.optionen?.gastspiel_id)?.bis : x.art === "spielplan" ? x.optionen.bis : null) ?? v.zeitraum(x.art, x.datum).bis;
/**
 * Liegt das Blatt ganz in der Vergangenheit? Dann ist „geändert“ egal. Ein
 * Gastspiel ohne Termine ist noch in Planung, ein gelöschtes ist vorbei.
 */
export function vorbei(daten, x, heute) {
  if (x.art === "mappe") {
    if (!gastspielVon(daten, x)) return true;
    if (!gastspielSpanne(daten, x.optionen.gastspiel_id)) return false;
  }
  return letzterTag(daten, x) < heute;
}

/** Neuen Vermerk eintragen; sehr alte fliegen dabei raus. */
export function eintragen(daten, vermerk, heute) {
  const grenze = tagPlus(heute, -AUFHEBEN_TAGE);
  return { ...daten, versand: [...liste(daten).filter((x) => letzterTag(daten, x) >= grenze), vermerk] };
}

/** „Ist verschickt“ geklickt. */
export const verschickt = (daten, id, jetzt) => ({ ...daten, versand: liste(daten).map((x) => (x.id === id ? v.alsVerschickt(x, jetzt) : x)) });

/**
 * „Doch nicht verschickt“: Vermerk weg. Nur solange er nicht als verschickt
 * markiert ist – was rausging, soll man nicht verschwinden lassen können.
 */
export const verwerfen = (daten, id) => ({ ...daten, versand: liste(daten).filter((x) => x.id !== id || x.verschickt_am) });

/**
 * Darf man hier „Doch nicht verschickt“ klicken? Seit S4b verschwindet der
 * Eintrag damit für das ganze Team – also nur dort, wo die Mail vorbereitet
 * wurde: Nur da weiß jemand, ob der Entwurf weggeworfen ist. (Ohne Namen:
 * Vermerk von vor S4b oder ohne Team.)
 */
export const verwerfbar = (daten, x) => !x.verschickt_am && (!x.rechner || !daten?.team || x.rechner === daten.team.geraet_name);

/** Für Strg+Z: Der Plan geht zurück, die Vermerke bleiben (siehe Kopf der Datei). */
export const mitAktuellemVersand = (vorher, jetzt) => ({ ...vorher, versand: jetzt?.versand ?? [] });

/** Dasselbe Blatt = Art + Tag bzw. Woche, beim Probeplan auch die Produktion; bei der Mappe das Gastspiel. */
function blattKennung(x) {
  if (x.art === "mappe") return `mappe|${x.optionen?.gastspiel_id}`;
  if (x.art === "spielplan") return `spielplan|${x.datum}|${x.optionen.bis}|${(x.optionen.ohne ?? []).toSorted().join(",")}`;
  return `${x.art}|${x.datum}|${x.art === "probeplan" ? x.optionen?.produktion_id ?? "" : ""}`;
}

/**
 * Spielplan-Vermerk -> Auswahl für das Fenster (wie spielplan.auswahlVorschlag).
 * Die Überschrift ist freier Text und steht darum nicht im Vermerk: Es gilt
 * wieder der Name des Hauses.
 */
export function spielplanAuswahl(daten, x) {
  const { bis, ohne, abgesagte } = x.optionen;
  return { wahl: zeitraumListe(daten).find((z) => z.von === x.datum && z.bis === bis)?.id ?? "frei", von: x.datum, bis, ueberschrift: daten.name ?? "", abgesagte: !!abgesagte, ohne: [...(ohne ?? [])] };
}

/**
 * Je Blatt der jüngste Vermerk, neueste zuerst. `davor` = wann dasselbe
 * Blatt früher schon verschickt wurde (wichtig, wenn der jüngste Entwurf
 * noch nicht raus ist), sonst null.
 * -> [{ vermerk, davor }]
 */
export function zuletzt(daten) {
  const alle = liste(daten).toSorted((a, b) => b.vorbereitet_am.localeCompare(a.vorbereitet_am));
  const raus = new Map();
  for (const x of alle) {
    const k = blattKennung(x);
    const da = raus.get(k);
    if (!da) raus.set(k, { vermerk: x, davor: null });
    else if (!da.davor && !da.vermerk.verschickt_am && x.verschickt_am) da.davor = x.verschickt_am;
  }
  return [...raus.values()];
}

/** Das Blatt, wie es HEUTE aussähe – mit den Häkchen des Vermerks (Mappe: mappeModell). */
export function blattHeute(daten, x, heute) {
  const stand = { stand: heute };
  if (x.art === "tag") return tagesDispo(daten, x.datum, x.optionen, stand);
  if (x.art === "spielplan") return { dok: alsDok(auswahlAuswerten(daten, spielplanAuswahl(daten, x), heute).modell) };
  if (x.art === "woche") return wochenDispo(daten, wochenStart(x.datum), x.optionen, stand);
  return probeplanBlatt(daten, wochenStart(x.datum), x.optionen?.produktion_id ?? null, x.optionen, stand);
}

/** Fingerabdruck des Blatts, wie es heute aussähe. */
export const fingerabdruckHeute = (daten, x, heute) =>
  x.art === "mappe" ? v.fingerabdruckMappe(mappeModell(daten, x.optionen.gastspiel_id, x.optionen, { stand: heute })) : v.fingerabdruck(blattHeute(daten, x, heute));

/** "Wochendispo KW 50 (7.–13. Dezember 2026)" – wie im Betreff, ohne den Namen der Gruppe. */
export function blattTitel(daten, x) {
  if (x.art === "mappe" && !gastspielVon(daten, x)) return "Gastspiel-Mappe · gelöschtes Gastspiel";
  const weg = x.art === "probeplan" && x.optionen?.produktion_id && !(daten.produktionen ?? []).some((p) => p.id === x.optionen.produktion_id);
  return v.betreffVorschlag({ ...daten, name: "" }, x.art, x.datum, x.optionen) + (weg ? " · gelöschte Produktion" : "") + (x.art === "spielplan" && x.optionen.ohne?.length ? ` · ohne ${x.optionen.ohne.length === 1 ? "1 Produktion" : `${x.optionen.ohne.length} Produktionen`}` : "") + (x.optionen?.entwuerfe ? " – mit Entwürfen" : "");
}

/**
 * Stand eines Vermerks -> { zustand, text } wie versand.vermerkZustand.
 * „Seitdem geändert“ nur, solange das Blatt nicht vorbei ist.
 */
export async function standVon(daten, x, heute) {
  return v.vermerkZustand(x, vorbei(daten, x, heute) ? null : await fingerabdruckHeute(daten, x, heute));
}

/** Der jüngste Vermerk der Wochendispo mit Stand (fürs Wochenplan-Kopf), sonst null. */
export async function wochenStand(daten, montag, heute) {
  const x = zuletzt(daten).find((e) => e.vermerk.art === "woche" && e.vermerk.datum === montag)?.vermerk;
  return x ? await standVon(daten, x, heute) : null;
}

/** Rufnamen der Empfänger, sortiert (Verteiler-Gruppen vorn); wer inzwischen gelöscht ist, wird nur gezählt. */
export function empfaengerNamen(daten, x) {
  const namen = x.empfaenger.map((id) => (daten.personen ?? []).find((p) => p.id === id)?.rufname);
  const da = namen.filter(Boolean).sort((a, b) => a.localeCompare(b, "de"));
  const weg = namen.length - da.length;
  const gruppen = (x.gruppen ?? []).map((id) => {
    const g = alleGruppen(daten).find((e) => e.id === id);
    return g ? `Verteiler „${g.name}“` : "Verteiler einer gelöschten Gruppe";
  });
  const externe = (x.externe ?? []).map((e) => {
    const name = alleGruppen(daten).find((g) => g.id === e.gruppe_id)?.name;
    return `${name ? `„${name}“` : "gelöschte Gruppe"} (${e.zahl === 1 ? "1 Adresse" : `${e.zahl} Adressen`} von außerhalb)`;
  });
  return [x.gastgeber ? "Gastgeber" : "", ...gruppen, ...externe, ...da, weg ? (weg === 1 ? "1 gelöschte Person" : `${weg} gelöschte Personen`) : ""].filter(Boolean).join(", ");
}

/**
 * „Neu verschicken“: alle vom letzten Mal (auch die ohne Adresse – vielleicht
 * gibt es inzwischen eine) und dazu, wer jetzt neu auf dem Blatt steht.
 * Archivierte Personen nie. -> [person_id]
 */
export function wiederAn(daten, x) {
  // Gruppe läuft inzwischen nicht mehr über den Verteiler (oder ist jetzt nur
  // noch für den Spielplan): ihre eigenen Leute einzeln.
  const einzeln = alleGruppen(daten).filter((g) => x.gruppen?.includes(g.id) && !alsZeile(g, v.regeln(x.art).extern)).flatMap((g) => mitglieder(daten, g).map((p) => p.id));
  // Wer über eine wieder angekreuzte Gruppe dabei ist, braucht kein eigenes Häkchen.
  const durchGruppe = v.empfaengerMitGruppen(daten, [], wiederGruppen(daten, x), x.art).durchGruppe;
  const gewollt = new Set([...einzeln, ...x.empfaenger, ...(x.ohne_adresse ?? []), ...v.vorschlag(daten, x.art, x.datum, x.optionen)]);
  return (daten.personen ?? []).filter((p) => !p.archiviert && gewollt.has(p.id) && !durchGruppe.has(p.id)).map((p) => p.id);
}

/** „Neu verschicken“: die Gruppen, die auch heute als eine Zeile stehen (Verteiler, Externe). -> [gruppe_id] */
export function wiederGruppen(daten, x) {
  const damals = new Set([...(x.gruppen ?? []), ...(x.externe ?? []).map((e) => e.gruppe_id)]);
  return alleGruppen(daten).filter((g) => damals.has(g.id) && alsZeile(g, v.regeln(x.art).extern)).map((g) => g.id);
}
