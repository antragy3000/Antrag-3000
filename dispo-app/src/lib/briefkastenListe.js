// Die Schlüsselliste des Briefkastens (D3b-5) – reine Funktionen, ohne
// Verschlüsselung und ohne andere Dateien. WARUM eine eigene Datei: Auch
// dispo.js (Umstellung alter Daten) und weblinks.js (neuer Link) brauchen sie;
// über briefkasten.js liefen die Dateien im Kreis.
//
// daten.briefkaesten = [{ id, privat, oeffentlich, angelegt_am }]
//
// WARUM eine Liste: Jede Planung legt beim Öffnen ihr eigenes Schlüsselpaar
// an. Planen mehrere Computer zusammen, gibt es also mehrere – und jeder davon
// kann schon in Links stehen. Regeln:
//  - Es kommen nur Schlüssel dazu, nie wird einer gelöscht oder ersetzt (sonst
//    ließen sich Berichte, die damit verschlossen wurden, nie mehr öffnen).
//  - Neue Links tragen den ÄLTESTEN Schlüssel – auf allen Computern derselbe.
//  - Jeder Link merkt sich die Kennung seines Schlüssels (briefkasten_id).

// 32 Byte privat = 43 Zeichen; 65 Byte öffentlich (beginnt mit 0x04) = 87 Zeichen, erstes „B“.
const PRIVAT = /^[A-Za-z0-9_-]{43}$/;
const OEFFENTLICH = /^B[A-Za-z0-9_-]{86}$/;

/** Ist das ein brauchbares Schlüsselpaar? */
export const gueltig = (bk) => !!bk && typeof bk === "object" && PRIVAT.test(bk.privat ?? "") && OEFFENTLICH.test(bk.oeffentlich ?? "");

/**
 * Kennung eines Schlüssels, aus seinem ÖFFENTLICHEN Teil (kein Geheimnis).
 * WARUM nicht zufällig: Kommt derselbe Schlüssel auf zwei Wegen (Sicherung,
 * anderer Computer), bekommt er überall dieselbe Kennung.
 */
export const kennung = (oeffentlich) => "bk-" + oeffentlich.slice(2, 26);

const liste = (daten) => (Array.isArray(daten?.briefkaesten) ? daten.briefkaesten : []);

/**
 * Alle brauchbaren Schlüssel, der älteste zuerst. Bei gleichem Tag entscheidet
 * die Kennung – so kommen alle Computer zur selben Reihenfolge.
 */
export function schluesselListe(daten) {
  const platz = (b) => `${b.angelegt_am || "9999"}|${b.id}`;
  return liste(daten)
    .filter((b) => gueltig(b) && typeof b.id === "string")
    .toSorted((a, b) => (platz(a) < platz(b) ? -1 : platz(a) > platz(b) ? 1 : 0));
}

/** Der Schlüssel für neue Links – oder null (noch keiner angelegt). */
export const aeltester = (daten) => schluesselListe(daten)[0] ?? null;

/** Einen Schlüssel dazulegen (schon da: nichts ändert sich). -> neue daten */
export function dazulegen(daten, paar) {
  if (!gueltig(paar)) throw new Error("Das ist kein brauchbarer Briefkasten-Schlüssel.");
  const id = kennung(paar.oeffentlich);
  if (liste(daten).some((b) => b?.id === id)) return daten;
  return { ...daten, briefkaesten: [...liste(daten), { id, privat: paar.privat, oeffentlich: paar.oeffentlich, angelegt_am: paar.angelegt_am ?? "" }] };
}

/**
 * Der Schlüssel, den ein Link trägt (für die Adresse zum Kopieren). WARUM
 * nicht einfach „der älteste“: Der Link wird bei jedem Kopieren neu gebaut.
 * Er muss immer denselben Schlüssel tragen wie beim ersten Mal.
 */
export function fuerLink(daten, link) {
  if (link?.briefkasten_id) return schluesselListe(daten).find((b) => b.id === link.briefkasten_id) ?? null;
  return aeltester(daten);
}

/**
 * Mit welchen Schlüsseln lässt sich ein Bericht über diesen Link öffnen?
 * Zuerst der gemerkte, dann alle übrigen (ältere Links haben keine Kennung).
 * Schaden kann das nicht: Mit dem falschen Schlüssel geht ein Bericht nicht auf.
 */
export function zumOeffnen(daten, link) {
  const alle = schluesselListe(daten);
  return [...alle.filter((b) => b.id === link?.briefkasten_id), ...alle.filter((b) => b.id !== link?.briefkasten_id)];
}

/** Links ohne Kennung bekommen die des einzigen Schlüssels, den es bisher gab. */
export const linksStempeln = (daten, id) => ({
  ...daten,
  weblinks: (Array.isArray(daten?.weblinks) ? daten.weblinks : []).map((l) => (l && typeof l === "object" && !l.briefkasten_id ? { ...l, briefkasten_id: id } : l)),
});

/**
 * Umstellung alter Daten (dispo.js, normalisieren – auch für Sicherungen):
 * Bis D3b-5 gab es genau einen Schlüssel im Feld „briefkasten“. Wirft nie –
 * ein Fehler hier darf das Öffnen des Tresors nicht verhindern.
 *  - Liste noch leer: Der alte Schlüssel kommt hinein, und alle Links merken
 *    ihn sich (einen anderen konnten sie nicht tragen).
 *  - Liste schon da (eine ältere Dispo hat die Datei zwischendurch geöffnet
 *    und einen neuen Schlüssel angelegt): Er kommt dazu; welche Links ihn
 *    tragen, ist offen – darum bleiben sie, wie sie sind.
 */
export function umstellen(daten) {
  if (!("briefkasten" in daten)) return daten;
  const { briefkasten, ...rest } = daten;
  if (!gueltig(briefkasten)) return rest;
  const neu = dazulegen(rest, briefkasten);
  return schluesselListe(rest).length ? neu : linksStempeln(neu, kennung(briefkasten.oeffentlich));
}
