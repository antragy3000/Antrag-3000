// Raumbuchungen vom Handy (R4): was Mitwirkende über ihren Link gebucht haben.
//
// daten.buchungen = [{ id, raum_id, datum, von, bis, person_id, anlass,
//                      zustand: "gebucht" | "abgesagt", angelegt_am }]
//
// Die Wahrheit liegt auf dem Server (server/api/src/dispo_buchung.rs): Dort
// wird gebucht, und dort entscheidet sich, ob ein Raum frei ist. Hier steht nur
// eine KOPIE, die jedes Abholen ganz ersetzt (team.js, meldungenAbholen).
// WARUM überhaupt eine Kopie: Wochenplan und Warnungen brauchen sie auch ohne Netz.
//
// Datenstufe: Die Liste steht in keinem Paket (stufen.js) – jeder
// Planungsrechner holt sie selbst (Wächter in tests/buchungen-test.mjs).
//
// WARUM Absagen nur mit Netz geht und nichts „für später“ gemerkt wird: Die
// Person am Handy soll sich darauf verlassen können, dass ihre Buchung gilt,
// bis der Server sie absagt. „Hier schon abgesagt, dort noch nicht“ gibt es nicht.
import { datumGueltig } from "./bestand.js";
import { raumText, tagText, zeitGueltig } from "./termine.js";

/** Anlässe – dieselben Texte wie auf dem Handy (logik.js, Test vergleicht). */
export const ANLASS_TEXT = { besprechung: "Besprechung", einzelprobe: "Einzelprobe", vorsprechen: "Vorsprechen", sonstiges: "Sonstiges" };
export const anlassText = (b) => ANLASS_TEXT[b?.anlass] ?? "Sonstiges";

const ZUSTAENDE = ["gebucht", "abgesagt"];
const kennung = (s) => typeof s === "string" && s.length > 0 && s.length <= 64;
const kurz = (s) => String(s ?? "").slice(0, 30);

/**
 * Einen Eintrag prüfen. -> sauberer Eintrag oder null (kaputt).
 * Ein unbekannter Anlass (neuerer Server) wirft die Buchung NICHT weg: Sonst
 * sähe ein belegter Raum hier frei aus.
 */
function eintrag(x) {
  if (!x || typeof x !== "object") return null;
  const id = x.buchung_id ?? x.id; // Server bzw. gespeichert
  if (![id, x.raum_id, x.person_id].every(kennung) || !datumGueltig(x.datum) || !zeitGueltig(x.von) || !zeitGueltig(x.bis)) return null;
  if (x.von >= x.bis || !ZUSTAENDE.includes(x.zustand)) return null;
  return { id, raum_id: x.raum_id, datum: x.datum, von: x.von, bis: x.bis, person_id: x.person_id, anlass: kurz(x.anlass), zustand: x.zustand, angelegt_am: kurz(x.angelegt_am) };
}

/** Gespeicherte Liste säubern (beim Öffnen des Tresors – wirft nie). */
export const normalisieren = (l) => (Array.isArray(l) ? l.map(eintrag).filter(Boolean) : []);

const nachZeit = (a, b) => a.datum.localeCompare(b.datum) || a.von.localeCompare(b.von) || a.id.localeCompare(b.id);

/**
 * Bekannte Buchungen. Ohne geteilten Plan keine: Mit „Plan zurückziehen“
 * löscht sie auch der Server.
 */
export const alle = (daten) => (daten?.team?.geteilt_am ? (daten.buchungen ?? []) : []);
/** Nur die gültigen (nicht abgesagten), nach Tag und Uhrzeit. */
export const gebuchte = (daten) => alle(daten).filter((b) => b.zustand === "gebucht").toSorted(nachZeit);
export const kommende = (daten, heute) => gebuchte(daten).filter((b) => b.datum >= heute);
/** Kommende, die die Disposition abgesagt hat (bis der Tag vorbei ist). */
export const abgesagte = (daten, heute) =>
  alle(daten)
    .filter((b) => b.zustand === "abgesagt" && b.datum >= heute)
    .toSorted(nachZeit);
export const finden = (daten, id) => alle(daten).find((b) => b.id === id) ?? null;

/**
 * Kann es Buchungen geben? Ja, sobald das Häkchen „buchbar“ an irgendeinem
 * Raum schon einmal gesetzt wurde – auch wenn es jetzt aus ist: Bestehende
 * Buchungen gelten weiter, und dieser Rechner kennt sie vielleicht noch nicht.
 */
export const moeglich = (daten) => alle(daten).length > 0 || (daten?.spielstaetten ?? []).some((s) => (s?.raeume ?? []).some((r) => r && Object.hasOwn(r, "buchbar")));

/**
 * Antwort von /meldungen einarbeiten: Die Liste vom Server ersetzt die Kopie.
 * Kennt der Server das Feld nicht (ältere Version), bleibt alles, wie es ist.
 * Was hier schon „abgesagt“ ist, bleibt es: Absagen ist endgültig – eine
 * Antwort, die noch von vor der Absage unterwegs war, darf es nicht umkehren.
 * -> dasselbe daten-Objekt, wenn sich nichts ändert (dann muss nichts
 *    gespeichert werden).
 */
export function anwenden(daten, antwort) {
  if (!Array.isArray(antwort?.buchungen)) return daten;
  const bisher = daten.buchungen ?? [];
  const weg = new Set(bisher.filter((b) => b.zustand === "abgesagt").map((b) => b.id));
  const neu = normalisieren(antwort.buchungen).map((b) => (weg.has(b.id) ? { ...b, zustand: "abgesagt" } : b));
  return JSON.stringify(neu) === JSON.stringify(bisher) ? daten : { ...daten, buchungen: neu };
}

/** Nach dem Absagen: "ok" = abgesagt, "fehlt" = gibt es beim Server nicht mehr. */
export const absageAnwenden = (daten, id, ergebnis) => ({
  ...daten,
  buchungen: (daten.buchungen ?? []).filter((b) => ergebnis !== "fehlt" || b.id !== id).map((b) => (b.id === id ? { ...b, zustand: "abgesagt" } : b)),
});

/** Plan zurückgezogen oder Verbindung getrennt: Die Kopie wird mit gelöscht. */
export const leeren = (daten) => (daten?.buchungen?.length ? { ...daten, buchungen: [] } : daten);

/** Strg+Z: Buchungen gehen nicht mit zurück – der Server weiß davon ja nichts. */
export const mitAktuellenBuchungen = (vorher, jetzt) => ({ ...vorher, buchungen: jetzt?.buchungen ?? [] });

// ---- Texte ----

export const personName = (daten, b) => (daten?.personen ?? []).find((p) => p.id === b?.person_id)?.rufname ?? "jemand, der nicht mehr im Plan ist";
export const raumName = (daten, b) => raumText(daten, b?.raum_id) || "Raum, den es nicht mehr gibt";
export const zeitText = (b) => `${b.von}–${b.bis}`;
/** „Mo 11.01.2027, 10:00–12:00 · Probebühne“ – für Überschriften und Knöpfe. */
export const kurzText = (daten, b) => `${tagText(b.datum)}, ${zeitText(b)} · ${raumName(daten, b)}`;

/** Buchungen eines Tages, auf Wunsch nur eines Raums. */
export const amTag = (liste, datum, raumId = null) => liste.filter((b) => b.datum === datum && (raumId === null || b.raum_id === raumId));
