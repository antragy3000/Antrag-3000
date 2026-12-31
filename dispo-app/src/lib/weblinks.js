// Persönliche Links für Mitwirkende (D3, Web-App, Schritt W1).
//
// Jede Person kann einen eigenen Link bekommen. Wer ihn hat, sieht die
// eigenen Termine im Handy-Browser (server/mitwirken). Der Seiten-Link trägt
// BEIDE Schlüssel hinter # (#s=…&k=…), damit die Handy-Seite das
// Kalender-Abo anbieten kann; der Kalender-Link (…/kalender/<k>.ics) nur
// den Kalender-Schlüssel. Beim Server angemeldet wird nur ein Fingerabdruck
// (team.js, sobald Dispo mit einem Team verbunden ist).
//
// daten.weblinks = [{ id, person_id, seite_schluessel, kalender_schluessel,
//                     angelegt_am, gueltig_bis, gesperrt_am, gemeldet,
//                     seite_fp, briefkasten_id }]
// gemeldet = der Server kennt den aktuellen Stand dieses Eintrags (W2). Jede
// Änderung setzt es zurück; team.js meldet beim nächsten Abgleich nach.
// seite_fp = Fingerabdruck (briefkasten.js). briefkasten_id = welchen
// Briefkasten-Schlüssel der Link trägt (briefkastenListe.js); fehlt sie, gab
// es beim Anlegen noch keinen – nachruesten trägt sie nach.
//
// WARUM zwei Schlüssel: Den Kalender-Link liest das Kalender-Programm des
// Handys (z. B. Google oder Apple), oft auf deren Servern. Der darf nur lesen.
// Der Seiten-Link darf später auch melden („kann nicht“). Leakt der
// Kalender-Link, kann damit niemand Meldungen schicken.
//
// WARUM gesperrte Links stehen bleiben („Grabstein“, ohne Schlüssel): Mit
// mehreren Dispo-Geräten im Team muss der Server später erfahren, WELCHER
// Link gesperrt ist (per Kennung). Ein einfach gelöschter Eintrag würde von
// einem anderen Gerät, das ihn noch kennt, wieder zum Leben erweckt.
//
// Die Schlüssel sind Stufe 2 (D3b-5c, Nutzer 06.12.2026): Alle Planungsrechner
// des Teams haben sie, auf dem Server liegen sie nur im verschlossenen Block.
// Lesbar bekommt er nur einen Fingerabdruck (SHA-256) davon. „gemeldet“ bleibt
// je Computer. Was beim Einarbeiten gilt, steht in teamMitwirkende.js.
import { datumGueltig, datumDeutsch, linkGrabstein } from "./bestand.js";
import { tagPlus } from "./termine.js";
import { aeltester } from "./briefkastenListe.js";

/** Wo die Web-App später liegt. Das genaue Link-Format legt W3 fest. */
export const WEB_BASIS = "https://sync.antrag3000.de";

const zufallStandard = (n) => crypto.getRandomValues(new Uint8Array(n));

/** 128 Bit Zufall, als kurzer Text für Links (Base64url, 22 Zeichen). */
export function neuerSchluessel(zufall = zufallStandard) {
  const b = zufall(16);
  if (!(b instanceof Uint8Array) || b.length !== 16) throw new Error("Zufallszahlen fehlen.");
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Kennung eines Link-Eintrags (kein Geheimnis). */
const neueLinkId = (zufall) => "wl-" + Array.from(zufall(9), (x) => x.toString(16).padStart(2, "0")).join("");

const liste = (daten) => daten?.weblinks ?? [];
const person = (daten, id) => (daten?.personen ?? []).find((p) => p.id === id) ?? null;

/**
 * Vorschlag für „gültig bis“: Ende des Zeitraums, in dem heute liegt (sonst
 * des nächsten), sonst in einem halben Jahr. Lässt sich je Link ändern.
 */
export function standardAblauf(daten, heute) {
  const z = (daten?.zeitraeume ?? []).filter((x) => !x.archiviert && datumGueltig(x.bis) && x.bis >= heute).toSorted((a, b) => (a.von < b.von ? -1 : 1));
  const jetzt = z.find((x) => x.von <= heute) ?? z[0];
  return jetzt?.bis ?? tagPlus(heute, 182);
}

/** Der (nicht gesperrte) Link einer Person – oder null. */
export const linkVon = (daten, personId) => liste(daten).find((l) => l.person_id === personId && !l.gesperrt_am) ?? null;

/** "aktiv" | "abgelaufen" | "archiviert" (Person) | "gesperrt" | "keiner" */
export function status(daten, link, heute) {
  if (!link) return "keiner";
  if (link.gesperrt_am) return "gesperrt";
  if (person(daten, link.person_id)?.archiviert) return "archiviert";
  if (!datumGueltig(link.gueltig_bis) || link.gueltig_bis < heute) return "abgelaufen";
  return "aktiv";
}

/** Nur diese Links darf W2 an den Server melden. */
export const aktiveLinks = (daten, heute) => liste(daten).filter((l) => status(daten, l, heute) === "aktiv");

function ablaufPruefen(datum, heute) {
  if (!datumGueltig(datum)) throw new Error("Bitte ein gültiges Datum für „gültig bis“ wählen.");
  if (datum < heute) throw new Error("„Gültig bis“ liegt in der Vergangenheit.");
}

/** Neuen Link für eine Person anlegen. -> neue daten */
export function linkAnlegen(daten, personId, heute, gueltigBis = standardAblauf(daten, heute), zufall = zufallStandard) {
  const p = person(daten, personId);
  if (!p) throw new Error("Diese Person gibt es nicht mehr.");
  if (p.archiviert) throw new Error("Für archivierte Personen gibt es keinen Link.");
  if (linkVon(daten, personId)) throw new Error(`${p.rufname} hat schon einen Link.`);
  ablaufPruefen(gueltigBis, heute);
  const neu = {
    id: neueLinkId(zufall),
    person_id: personId,
    seite_schluessel: neuerSchluessel(zufall),
    kalender_schluessel: neuerSchluessel(zufall),
    angelegt_am: heute,
    gueltig_bis: gueltigBis,
    gesperrt_am: null,
    gemeldet: false,
  };
  const bk = aeltester(daten);
  if (bk) neu.briefkasten_id = bk.id;
  return { ...daten, weblinks: [...liste(daten), neu] };
}

/** Link sperren: Schlüssel weg, Eintrag bleibt als Grabstein. */
export function linkSperren(daten, linkId, heute) {
  if (!liste(daten).some((l) => l.id === linkId && !l.gesperrt_am)) throw new Error("Diesen Link gibt es nicht (mehr).");
  return { ...daten, weblinks: liste(daten).map((l) => (l.id === linkId ? linkGrabstein(l, heute) : l)) };
}

/** Alten Link sperren und gleich einen neuen ausstellen (gleiches „gültig bis“). */
export function linkErneuern(daten, linkId, heute, zufall = zufallStandard) {
  const alt = liste(daten).find((l) => l.id === linkId && !l.gesperrt_am);
  if (!alt) throw new Error("Diesen Link gibt es nicht (mehr).");
  const bis = datumGueltig(alt.gueltig_bis) && alt.gueltig_bis >= heute ? alt.gueltig_bis : standardAblauf(daten, heute);
  return linkAnlegen(linkSperren(daten, linkId, heute), alt.person_id, heute, bis, zufall);
}

/** „Gültig bis“ ändern (auch, um einen abgelaufenen Link zu verlängern). */
export function ablaufSetzen(daten, linkId, datum, heute) {
  if (!liste(daten).some((l) => l.id === linkId && !l.gesperrt_am)) throw new Error("Diesen Link gibt es nicht (mehr).");
  ablaufPruefen(datum, heute);
  return { ...daten, weblinks: liste(daten).map((l) => (l.id === linkId ? { ...l, gueltig_bis: datum, gemeldet: false } : l)) };
}

/**
 * Die Adressen zum Weitergeben. Gebaut erst hier, gespeichert werden nur die
 * Schlüssel – so kann sich das Format bis W3 noch ändern. Der Seiten-Schlüssel
 * steht hinter „#“: Dieser Teil geht nie an einen Server (auch nicht in
 * dessen Protokolle); die Web-App liest ihn im Browser.
 */
export function adressen(link, briefkasten = null) {
  if (!link?.seite_schluessel) return null;
  return {
    // Beide Schlüssel hinter # (geht nie an einen Server): Die Handy-Seite
    // braucht den Kalender-Schlüssel für „Kalender abonnieren“. Umgekehrt
    // öffnet der Kalender-Link die Seite NICHT.
    // b = öffentlicher Teil des Briefkastens (W5, briefkasten.js): damit kann
    // die Abendspielleitung Berichte verschließen, aber keine lesen. Nie im
    // Kalender-Link.
    seite: `${WEB_BASIS}/mitwirken/#s=${link.seite_schluessel}&k=${link.kalender_schluessel}` + (briefkasten ? `&b=${briefkasten}` : ""),
    kalender: `${WEB_BASIS}/kalender/${link.kalender_schluessel}.ics`,
  };
}

/** Datum, an dem zuletzt ein Link dieser Person gesperrt wurde – oder null. */
export const letzteSperre = (daten, personId) =>
  liste(daten)
    .filter((l) => l.person_id === personId && l.gesperrt_am)
    .map((l) => l.gesperrt_am)
    .sort()
    .at(-1) ?? null;

/** Text für die Liste. */
export function statusText(daten, link, heute, personId = link?.person_id) {
  switch (status(daten, link, heute)) {
    case "aktiv":
      return `Link gültig bis ${datumDeutsch(link.gueltig_bis)}`;
    case "abgelaufen":
      return `Link abgelaufen am ${datumDeutsch(link.gueltig_bis)}`;
    case "archiviert":
      return "Person archiviert – Link ruht";
    default: {
      const am = personId ? letzteSperre(daten, personId) : null;
      return am ? `Kein Link (zuletzt gesperrt am ${datumDeutsch(am)})` : "Kein Link";
    }
  }
}

// ---- Abgleich mit dem Server (W2) ------------------------------------------

/** Einträge, deren aktueller Stand dem Server noch fehlt. */
export const ungemeldet = (daten) => liste(daten).filter((l) => !l.gemeldet);

/** Gesperrte Links, deren Sperre noch nicht beim Server ist (der alte Link geht dort noch!). */
export const sperreOffen = (daten) => liste(daten).filter((l) => l.gesperrt_am && !l.gemeldet);

/** Rufnamen zu Links (für Warnungen), z. B. „Lea, Tom“. */
export const namenVon = (daten, links) =>
  links.map((l) => (daten?.personen ?? []).find((p) => p.id === l.person_id)?.rufname ?? "gelöschte Person").join(", ");

/**
 * Darf die Team-Verbindung getrennt werden? Ist eine Sperre noch nicht beim
 * Server, würde sie nach dem Trennen nie mehr ankommen – der alte Link
 * funktionierte weiter. Dann nur mit ausdrücklichem „trotzdem“.
 * -> "" (ok) oder Fehlertext
 */
export function trennenHindernis(daten, trotzdem) {
  const offen = sperreOffen(daten);
  if (!offen.length || trotzdem) return "";
  return `Die Sperre für ${namenVon(daten, offen)} ist noch nicht beim Server angekommen. Bitte erst „Jetzt melden“ (Team › Links für Mitwirkende) – oder „Trotzdem trennen“ ankreuzen.`;
}

/** Angemeldete, gültige Links (für die Warnung beim Trennen). */
export const angemeldet = (daten) => liste(daten).filter((l) => !l.gesperrt_am && l.gemeldet);

/** Neue Team-Verbindung (oder getrennt): alles muss neu gemeldet werden. */
export const alleUngemeldet = (daten) => ({ ...daten, weblinks: liste(daten).map((l) => ({ ...l, gemeldet: false })) });

/** Fingerabdruck des Stands, der gesendet wurde (gegen Änderungen „unterwegs“). */
export const stand = (l) => (l.gesperrt_am ? "gesperrt" : `${l.gueltig_bis}|${l.seite_schluessel}`);

/**
 * Antwort des Servers übernehmen. `gesendet` = [{ id, stand }].
 * - "ok": gemeldet – aber nur, wenn der Eintrag inzwischen nicht geändert wurde.
 * - "gesperrt": Der Server kennt den Link nur noch als gesperrt (z. B. nach
 *   einer alten Sicherung) – dann sperren wir ihn auch hier.
 * - alles andere: bleibt offen und wird beim nächsten Mal wieder versucht.
 */
export function abgleichAnwenden(daten, gesendet, ergebnisse, heute) {
  const sollStand = new Map(gesendet.map((g) => [g.id, g.stand]));
  const antwort = new Map();
  for (const e of ergebnisse ?? []) {
    // Bei „sperren + melden“ derselben Kennung zählt die Sperre.
    if (antwort.get(e.link_id) !== "gesperrt") antwort.set(e.link_id, e.ergebnis);
  }
  return {
    ...daten,
    weblinks: liste(daten).map((l) => {
      const a = antwort.get(l.id);
      if (!a || sollStand.get(l.id) !== stand(l)) return l;
      if (a === "ok") return { ...l, gemeldet: true };
      if (a === "gesperrt") return { ...linkGrabstein(l, heute), gemeldet: true };
      return l;
    }),
  };
}

/**
 * Für Strg+Z: Links (wie die Team-Verbindung) gehen NICHT mit zurück.
 * WARUM: Sonst wäre ein gesperrter (vielleicht weitergegebener) Link nach
 * zweimal Strg+Z still wieder gültig.
 */
export function mitAktuellenLinks(vorher, jetzt) {
  return { ...vorher, weblinks: liste(jetzt) };
}
