// Honorare an Papierkram 3000 (D5-10, Bauplan docs-intern/dispo-d5-bauplan.md
// §4.3, „Weg 5“) – reine Logik ohne Fenster, darum mit `npm test` prüfbar
// (tests/papierkramBruecke-test.mjs).
//
// WAS: Papierkram 3000 (die Buchhaltung) soll abgerechnete Honorare als
// Vorschlag „noch zu buchen“ bekommen, damit niemand sie abtippen muss.
// Dispo schickt dafür IMMER DEN GANZEN STAND aller abgerechneten Honorare
// der Planung. Was fehlt, heißt für Papierkram „zurückgenommen“.
//
// WARUM der ganze Stand statt einzelner Meldungen: So kann nichts
// „verloren gehen“. Eine zurückgenommene Abrechnung fehlt einfach in der
// nächsten Fassung – Papierkram merkt das ohne eigene Lösch-Nachricht.
// Darum gilt hier streng:
//   - JEDE gültige Abrechnung kommt mit – auch bei archivierten Personen
//     oder Produktionen, auch ohne Namen. Keine Obergrenze für die Anzahl.
//   - Eine leere Liste ist eine gültige Nachricht (die letzte Abrechnung
//     wurde zurückgenommen).
//   - Feste Reihenfolge (abgerechnet_am, dann id): Ein unveränderter Stand
//     ergibt denselben Inhalt.
//
// Datenstufe 1: Das alles verlässt den Rechner NIE übers Netz. Es geht ab
// D5-12 verschlüsselt ins Postfach von Papierkram auf DIESEM Computer.
//
// POSITIVLISTE – nur diese Felder gehen hinaus (§4.3):
//   Abrechnung (id, Betrag, Leistungszeitraum, Datum, Zweck), Person (id und
//   VOLLER Name – fürs Buchen braucht Papierkram den echten Namen; fehlt er,
//   der Rufname), Produktion (id, Titel), Projekt aus Antrag 3000 (id, Name).
// NIE: Vertrag/Vertragsstand, Notiz, Kontakt, Bankdaten, Steuer-/KSK-Angaben,
//   Sperrgründe, Rollen, Termine, Posten im Einzelnen (nur der fertige Zweck).
import { abrechnungPruefen } from "./honorare.js";

export const FORMAT = "dispo3000-honorare";
export const VERSION = 1;

// Längen in echten Zeichen (Papierkram prüft dieselben Grenzen, D5-11).
export const MAX = { id: 200, name: 200, zweck: 300, version: 40 };

const kurz = (s, max) => [...String(s ?? "")].slice(0, max).join("");
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Alle gültigen Abrechnungen der Planung, in fester Reihenfolge. */
export function abrechnungenListe(daten) {
  const personen = new Map((daten?.personen ?? []).filter(istObjekt).map((p) => [p.id, p]));
  const produktionen = new Map((daten?.produktionen ?? []).filter(istObjekt).map((p) => [p.id, p]));
  const liste = [];
  for (const h of daten?.honorare ?? []) {
    if (!istObjekt(h)) continue;
    const a = abrechnungPruefen(h.abrechnung);
    if (!a) continue;
    const person = personen.get(h.person_id);
    const produktion = produktionen.get(h.produktion_id);
    liste.push({
      id: kurz(a.id, MAX.id),
      honorar_id: kurz(h.id, MAX.id),
      person: { id: kurz(h.person_id, MAX.id), name: kurz((person?.name || "").trim() || (person?.rufname || "").trim(), MAX.name) },
      produktion: { id: kurz(h.produktion_id, MAX.id), name: kurz((produktion?.titel || "").trim(), MAX.name) },
      projekt: a.projekt_id ? { id: kurz(a.projekt_id, MAX.id), name: kurz(a.projekt_name, MAX.name) } : null,
      betrag_cent: a.betrag_cent,
      leistung_von: a.von,
      leistung_bis: a.bis,
      abgerechnet_am: a.am,
      zweck: kurz(a.zweck, MAX.zweck),
    });
  }
  return liste.sort((x, y) => x.abgerechnet_am.localeCompare(y.abgerechnet_am) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/**
 * Das Manifest – genau diese Felder, nichts sonst (Positivliste, §4.3).
 * organisation = {id, name} der Dispo-Planung; app = {version}.
 */
export function honorareManifest(daten, { jetzt, uebergabeId, organisation, app }) {
  return {
    format: FORMAT,
    version: VERSION,
    uebergabe_id: uebergabeId,
    erstellt_am: jetzt,
    app: { name: "Dispo 3000", version: kurz(app?.version, MAX.version) },
    organisation: { id: kurz(organisation?.id, MAX.id), name: kurz(organisation?.name, MAX.name) },
    abrechnungen: abrechnungenListe(daten),
    dateien: [],
  };
}
