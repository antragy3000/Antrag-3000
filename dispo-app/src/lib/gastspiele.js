// Gastspiele (Etappe D2d): die eigene Gruppe spielt an einem fremden Ort.
//
// Ein Gastspiel bündelt Termine (Reise, Aufbau, Proben, Vorstellungen,
// Abbau) über das Feld termin.gastspiel_id. Dazu kommen die Angaben, die man
// unterwegs braucht: Ansprechperson des Gastgebers, Unterkunft, Anreise,
// Technik-Rider (als Text – Dateien anhängen kommt später).
//
// WARUM kein eigenes von/bis: Anreise und Abreise ergeben sich aus den
// zugeordneten Terminen. Ein zweites, gespeichertes Datum würde mit der
// Zeit vom echten Ablauf abweichen.
//
// Datenstufe: Kontakt, Unterkunft und Notiz sind „nur für Planende“. Sie
// liegen als eigene Unterobjekte (kontakt, unterkunft) vor, damit sie mit
// dem Team-Abgleich (D3) als Ganzes verschlüsselt werden können.
import { text, mehrzeilig, datumDeutsch, versionStellen } from "./bestand.js";
import { sortiert } from "./termine.js";

// Richtung (vorbereitet für den Gastgeber-/Festival-Modus, D6):
//   "auswaerts" = wir gastieren woanders (bisher die einzige Art),
//   "zu_uns"    = eine andere Gruppe kommt zu uns (kommt mit D6).
// Daraus folgt u. a., ob die Gage eine Einnahme oder eine Ausgabe ist
// (gagen.js) – die Gage selbst speichert keine Richtung, damit beides nie
// auseinanderlaufen kann.
export const RICHTUNGEN = [
  { wert: "auswaerts", text: "Wir gastieren" },
  { wert: "zu_uns", text: "Gruppe kommt zu uns" },
];
export const richtungGueltig = (w) => (RICHTUNGEN.some((r) => r.wert === w) ? w : "auswaerts");

export const leerKontakt = () => ({ name: "", rolle: "", telefon: "", email: "" });
export const leerUnterkunft = () => ({ name: "", adresse: "", telefon: "", hinweise: "" });

/** Neues, leeres Gastspiel. */
export function leerGastspiel(id) {
  return { id, name: "", richtung: "auswaerts", produktion_id: null, spielstaette_id: null, kontakt: leerKontakt(), unterkunft: leerUnterkunft(), anreise: "", rider: "", notiz: "", archiviert: false };
}

const mailOk = (s) => !s || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** Formular -> {fehler, wert}. fehler ist {feld: "Satz für Menschen"}. */
export function gastspielPruefen(f, daten) {
  const fehler = {};
  const k = f.kontakt ?? {};
  const u = f.unterkunft ?? {};
  const wert = {
    id: f.id,
    name: text(f.name),
    richtung: richtungGueltig(f.richtung),
    produktion_id: (daten.produktionen ?? []).some((p) => p.id === f.produktion_id) ? f.produktion_id : null,
    spielstaette_id: (daten.spielstaetten ?? []).some((s) => s.id === f.spielstaette_id) ? f.spielstaette_id : null,
    kontakt: { name: text(k.name, 80), rolle: text(k.rolle, 80), telefon: text(k.telefon, 40), email: text(k.email) },
    unterkunft: { name: text(u.name), adresse: mehrzeilig(u.adresse, 300), telefon: text(u.telefon, 40), hinweise: mehrzeilig(u.hinweise, 600) },
    anreise: mehrzeilig(f.anreise, 1000),
    rider: mehrzeilig(f.rider, 2000),
    notiz: mehrzeilig(f.notiz, 1000),
    archiviert: !!f.archiviert,
  };
  if (!wert.name) fehler.name = "Bitte gib dem Gastspiel einen Namen, z. B. „Leipzig, Januar 2027“.";
  if (!mailOk(wert.kontakt.email)) fehler.email = "Die Mailadresse sieht unvollständig aus.";
  return { fehler, wert };
}

// ---- Ändern: geben neue Daten zurück ---------------------------------------

/** Hinzufügen oder ersetzen (gleiche id). */
export function gastspielSetzen(daten, g) {
  if (!g?.id) throw new Error("Gastspiel ohne Kennung.");
  const alt = daten.gastspiele ?? [];
  const gastspiele = alt.some((x) => x.id === g.id) ? alt.map((x) => (x.id === g.id ? g : x)) : [...alt, g];
  return { ...daten, gastspiele };
}

export function gastspielArchivieren(daten, id, archiviert = true) {
  if (!(daten.gastspiele ?? []).some((x) => x.id === id)) throw new Error("Dieses Gastspiel gibt es nicht (mehr).");
  return { ...daten, gastspiele: daten.gastspiele.map((x) => (x.id === id ? { ...x, archiviert } : x)) };
}

/** Wo wird das Gastspiel gebraucht? -> lesbare Stellen; leer = darf weg. */
export function gastspielVerweise(daten, id) {
  const stellen = [];
  const tage = (daten.termine ?? []).filter((t) => t.gastspiel_id === id).map((t) => t.datum).sort();
  if (tage.length) stellen.push(`${tage.length} ${tage.length === 1 ? "Termin" : "Termine"} (${tage.length === 1 ? "am" : "ab"} ${datumDeutsch(tage[0])})`);
  for (const s of daten.serien ?? []) {
    if (s.vorlage?.gastspiel_id === id) stellen.push(`Vorlage einer Terminserie ab ${datumDeutsch(s.muster?.von_datum)}`);
  }
  stellen.push(...versionStellen(daten, (t) => t.gastspiel_id === id));
  // Gage (D2e-2, nur dieser Rechner) – genannt wird nur, DASS es eine gibt.
  if ((daten.gagen ?? []).some((x) => x.gastspiel_id === id)) stellen.push("Gage-Vereinbarung");
  return stellen;
}

/** Löschen – nur ohne zugeordnete Termine. */
export function gastspielLoeschen(daten, id) {
  const stellen = gastspielVerweise(daten, id);
  if (stellen.length) throw new Error(`Wird noch gebraucht: ${stellen.join("; ")}. Du kannst das Gastspiel stattdessen archivieren.`);
  return { ...daten, gastspiele: (daten.gastspiele ?? []).filter((x) => x.id !== id) };
}

// ---- Anzeigen ---------------------------------------------------------------

/** Termine des Gastspiels, nach Zeit sortiert (abgesagte nur auf Wunsch). */
export function gastspielTermine(daten, id, { abgesagte = true } = {}) {
  return sortiert((daten.termine ?? []).filter((t) => t.gastspiel_id === id && (abgesagte || t.status !== "abgesagt")));
}

/** Erster und letzter Tag aus den (nicht abgesagten) Terminen. -> {von, bis} | null */
export function gastspielSpanne(daten, id) {
  const tage = gastspielTermine(daten, id, { abgesagte: false }).map((t) => t.datum);
  return tage.length ? { von: tage[0], bis: tage.at(-1) } : null;
}

/** "14.01.2027 – 17.01.2027" oder "noch keine Termine". */
export function spanneText(s) {
  if (!s) return "noch keine Termine";
  return s.von === s.bis ? datumDeutsch(s.von) : `${datumDeutsch(s.von)} – ${datumDeutsch(s.bis)}`;
}

/**
 * Welches Gastspiel ist wohl gemeint (Vorauswahl für die Mappe)? Das laufende
 * oder das nächste; sonst eins ohne Termine (noch in Planung); sonst das
 * jüngste vergangene. -> Kennung | null
 */
export function gastspielVorschlag(daten, heute) {
  const alle = gastspielAuswahl(daten).map((g) => ({ g, s: gastspielSpanne(daten, g.id) }));
  const kommend = alle.filter((x) => x.s && x.s.bis >= heute).sort((a, b) => a.s.von.localeCompare(b.s.von));
  return (kommend[0] ?? alle[0])?.g.id ?? null;
}

/** Auswahl fürs Termin-Fenster: nicht archivierte (plus die gerade gewählte), neueste zuerst. */
export function gastspielAuswahl(daten, aktuell = null) {
  return (daten.gastspiele ?? [])
    .filter((g) => !g.archiviert || g.id === aktuell)
    .map((g) => ({ g, s: gastspielSpanne(daten, g.id) }))
    .sort((a, b) => (b.s?.von ?? "9999").localeCompare(a.s?.von ?? "9999") || a.g.name.localeCompare(b.g.name, "de"))
    .map((x) => x.g);
}
