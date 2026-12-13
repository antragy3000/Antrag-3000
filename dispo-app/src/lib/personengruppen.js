// Personengruppen: eigene Auswahl-Listen aus der Personenliste, z. B.
// „Leitung“ oder „Technik-Kern“ (Plan: docs-intern/dispo-plaene-senden-plan.md,
// H3a, Nutzer 13.12.2026). Eingerichtet auf der Seite „Personen“, gebraucht
// beim Verschicken (Schnellwahl im Versand-Fenster).
//
//   daten.personengruppen: [{ id, name, personen: [person_id], versand, verteiler }]
//
// versand "einzeln" (fehlt = einzeln): jede Person an ihre eigene Adresse.
// versand "verteiler": EINE Mail an die Verteileradresse des Hauses (z. B.
// leitung@…). Wer darauf steht, weiß nur der Mailserver. Die Personen sind
// dann freiwillig – sie sagen Dispo, wer den Plan so schon bekommt.
//
// Nicht zu verwechseln mit den Gruppen einer PRODUKTION („Szene 3“): Die
// zeigen auf Rollen und gehören zu Terminen.
//
// WARUM nur Kennungen, keine Namen oder Adressen: So stimmt die Gruppe auch,
// wenn jemand den Rufnamen oder die Mailadresse wechselt. Wer gelöscht ist,
// fällt still heraus; eine Gruppe verhindert das Löschen einer Person nicht.
//
// Datenstufe (CLAUDE.md Punkt 4): Stufe 1 – bleibt auf diesem Rechner, bis
// der Nutzer sie mit S4b fürs Team freigibt.
import { nameBereinigen } from "./dispo.js";
import { mailOk } from "./mailadresse.js";

const brauchbar = (g) => !!g && typeof g === "object" && typeof g.id === "string" && typeof g.name === "string" && Array.isArray(g.personen);

/** Alle Gruppen, nach Name sortiert. Ein kaputter Eintrag stört die anderen nie. */
export const alleGruppen = (daten) => (Array.isArray(daten?.personengruppen) ? daten.personengruppen.filter(brauchbar) : []).toSorted((a, b) => a.name.localeCompare(b.name, "de"));

/** Geht die Mail an die Verteileradresse statt an jede einzelne Person? */
export const ueberVerteiler = (gruppe) => gruppe?.versand === "verteiler" && mailOk(gruppe.verteiler);

/** Die aktiven Personen einer Gruppe, nach Rufname sortiert (Archivierte und Gelöschte fehlen). */
export const mitglieder = (daten, gruppe) =>
  (daten.personen ?? []).filter((p) => !p.archiviert && gruppe?.personen.includes(p.id)).sort((a, b) => (a.rufname ?? "").localeCompare(b.rufname ?? "", "de"));

/** Formular prüfen -> { fehler: {name?, verteiler?, personen?}, wert } */
export function gruppePruefen(daten, f) {
  const da = new Set((daten.personen ?? []).map((p) => p.id));
  const wert = { id: f.id, name: nameBereinigen(f.name), personen: [...new Set(f.personen ?? [])].filter((id) => da.has(id)), versand: f.versand === "verteiler" ? "verteiler" : "einzeln", verteiler: String(f.verteiler ?? "").trim() };
  const fehler = {};
  if (!wert.name) fehler.name = "Bitte einen Namen eingeben, z. B. „Leitung“.";
  else if (alleGruppen(daten).some((g) => g.id !== wert.id && g.name.toLowerCase() === wert.name.toLowerCase())) fehler.name = "So heißt schon eine andere Gruppe.";
  if (wert.versand === "verteiler") {
    if (!mailOk(wert.verteiler)) fehler.verteiler = wert.verteiler ? "Das sieht nicht nach einer einzelnen Mailadresse aus, z. B. leitung@theater.de." : "Bitte die Verteileradresse eingeben.";
  } else {
    wert.verteiler = ""; // nichts Unsichtbares aufheben
    if (!wert.personen.length) fehler.personen = "Bitte mindestens eine Person ankreuzen.";
  }
  return { fehler, wert };
}

/** Neue Gruppe anlegen oder vorhandene (gleiche id) ersetzen. */
export function gruppeSetzen(daten, gruppe) {
  if (!gruppe?.id) throw new Error("Gruppe ohne Kennung.");
  const alt = alleGruppen(daten);
  const neu = alt.some((g) => g.id === gruppe.id) ? alt.map((g) => (g.id === gruppe.id ? gruppe : g)) : [...alt, gruppe];
  return { ...daten, personengruppen: neu };
}

export const gruppeLoeschen = (daten, id) => ({ ...daten, personengruppen: alleGruppen(daten).filter((g) => g.id !== id) });
