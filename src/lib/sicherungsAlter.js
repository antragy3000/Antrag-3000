// Wie lange ist die letzte Sicherung her? Für die Seitenleiste und die
// Erinnerung auf der Übersicht.
//
// Warum das wichtig ist: Der Tresor liegt NUR auf diesem Gerät. Geht der
// Rechner kaputt, ist ohne Sicherung alles weg. Darum erinnert die App, wenn
// die letzte Sicherung zu lange her ist.
//
// Im Tresor steht dazu `sicherung = { zuletzt, beobachtetSeit }` (beides
// "JJJJ-MM-TT" oder ""). `beobachtetSeit` ist der Tag, an dem die App
// angefangen hat mitzuzählen. Ältere Tresore wissen nicht, wann zuletzt
// gesichert wurde; ohne diesen Tag würden sie sofort warnen, obwohl die
// letzte Sicherung vielleicht erst gestern war.
//
// Bewusst ohne Imports, damit `npm run sicherungsalter` die Datei direkt
// prüfen kann.

/** Ab so vielen Tagen erinnert die App (Entscheidung 23.11.2026). */
export const ERINNERN_AB_TAGEN = 30;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** "JJJJ-MM-TT" des Tages in Ortszeit. @param {Date} dt */
export function heuteIso(dt = new Date()) {
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const t = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${m}-${t}`;
}

/**
 * Ganze Tage von `iso` bis `heute` (Kalendertage, Ortszeit).
 * @param {string} iso  @param {Date} heute
 */
function tageSeit(iso, heute) {
  const [j, m, t] = iso.split("-").map(Number);
  const von = new Date(j, m - 1, t);
  const bis = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate());
  return Math.round((bis.getTime() - von.getTime()) / 86400000);
}

/**
 * Ergänzt fehlende Angaben (ältere Tresore) und meldet, ob sich etwas
 * geändert hat. Überschreibt nie einen vorhandenen gültigen Wert.
 * @param {any} daten  @param {Date} heute
 */
export function sicherungVorbereiten(daten, heute = new Date()) {
  if (!daten || typeof daten !== "object") return false;
  let veraendert = false;
  if (!daten.sicherung || typeof daten.sicherung !== "object" || Array.isArray(daten.sicherung)) {
    daten.sicherung = { zuletzt: "", beobachtetSeit: "" };
    veraendert = true;
  }
  const s = daten.sicherung;
  if (typeof s.zuletzt !== "string" || (s.zuletzt && !ISO.test(s.zuletzt))) {
    s.zuletzt = "";
    veraendert = true;
  }
  if (typeof s.beobachtetSeit !== "string" || !ISO.test(s.beobachtetSeit)) {
    s.beobachtetSeit = heuteIso(heute);
    veraendert = true;
  }
  return veraendert;
}

/**
 * Was die Seitenleiste zeigt.
 * @param {any} sicherung  `{ zuletzt, beobachtetSeit }` aus dem Tresor
 * @returns {{ text: string, faellig: boolean, tage: number | null }}
 *   text: kurze Zeile unter „Sicherung"; faellig: gelb + Erinnerung;
 *   tage: Tage seit der letzten Sicherung (null = noch nie)
 */
export function sicherungsAlter(sicherung, heute = new Date(), grenze = ERINNERN_AB_TAGEN) {
  const zuletzt = typeof sicherung?.zuletzt === "string" && ISO.test(sicherung.zuletzt) ? sicherung.zuletzt : "";
  if (zuletzt) {
    const tage = Math.max(0, tageSeit(zuletzt, heute));
    const text = tage === 0 ? "heute gesichert" : tage === 1 ? "zuletzt gestern" : `zuletzt vor ${tage} Tagen`;
    return { text, faellig: tage >= grenze, tage };
  }
  const seit = typeof sicherung?.beobachtetSeit === "string" && ISO.test(sicherung.beobachtetSeit) ? sicherung.beobachtetSeit : "";
  const beobachtet = seit ? Math.max(0, tageSeit(seit, heute)) : 0;
  return { text: "noch keine Sicherung", faellig: beobachtet >= grenze, tage: null };
}
