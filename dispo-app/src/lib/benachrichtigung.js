// Benachrichtigungen am Bildschirm (Push A1, Plan docs-intern/dispo-push-bauplan.md).
//
// Wofür: Dispo gibt Bescheid, wenn beim Abholen etwas NEUES ankommt
// (Zu-/Absagen, Antworten auf Anfragen, Abendberichte). Die Meldung zeigt das
// Betriebssystem; den Befehl dafür hat nur Rust (benachrichtigung.rs).
//
// Diese Datei enthält nur REGELN (kein Rust, keine Oberfläche):
// - welche Arten es gibt und ob sie an sind (Standard: an),
// - die Probe-Meldung.
//
// WARUM der Name „Benachrichtigung“ und nicht „Meldung“: „Meldungen“ sind in
// Dispo schon das, was Handys an den Server melden (anfragen.js, /meldungen).
//
// Datenstufe: Die Schalter stehen in der verschlüsselten Planung
// (daten.benachrichtigungen) – neues Feld, also Stufe 1. Es steht in keiner
// Positivliste (stufen.js) und wird darum nie geteilt.
//
// Was IN eine Meldung gehört: so wenig wie möglich. Windows hebt Meldungen im
// Info-Center auf – außerhalb des Tresors. Darum nennt sie nur, WAS neu ist
// („2 neue Antworten“), keine Namen und keine Inhalte.

export const ARTEN = [
  { id: "zusagen", name: "Zu- und Absagen", text: "Antworten auf Terminvorschläge (komme / kann nicht)." },
  { id: "anfragen", name: "Antworten auf Verfügbarkeitsanfragen", text: "Wenn jemand über den Link gemeldet hat, wann die Person kann." },
  { id: "berichte", name: "Neue Abendberichte", text: "Wenn die Abendspielleitung einen Bericht geschickt hat." },
];
const IDS = new Set(ARTEN.map((a) => a.id));

// Die Probe-Meldung aus den Einstellungen.
export const PROBE = { titel: "Dispo 3000", text: "Probe: So sieht eine Meldung von Dispo aus." };

/**
 * Gespeicherten Stand säubern. Fehlende oder kaputte Werte heißen „an“.
 * Andere Schlüssel (z. B. spätere Erinnerungen) bleiben unangetastet, damit
 * eine ältere Dispo sie nicht still löscht.
 */
export function normalisieren(b) {
  const roh = b && typeof b === "object" && !Array.isArray(b) ? b : {};
  const neu = { ...roh };
  for (const id of IDS) neu[id] = roh[id] !== false;
  return neu;
}

/** Ist diese Art an? (Ohne gespeicherten Stand: ja.) */
export function an(daten, id) {
  if (!IDS.has(id)) return false;
  return daten?.benachrichtigungen?.[id] !== false;
}

/** Eine Art an- oder ausschalten. Gibt NEUE Daten zurück. */
export function setzen(daten, id, wert) {
  if (!IDS.has(id)) throw new Error("Diese Art von Meldung gibt es nicht.");
  return { ...daten, benachrichtigungen: { ...normalisieren(daten?.benachrichtigungen), [id]: !!wert } };
}
