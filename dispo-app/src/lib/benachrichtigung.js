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

// ---- Was ist neu? (A2) --------------------------------------------------------
//
// Verglichen wird der Stand direkt vor und nach dem Einarbeiten – INNERHALB
// desselben Speicherns (mitlaufen.js). So zählt eine Antwort nur einmal, auch
// wenn gleichzeitig jemand im Eingang „abholen“ drückt.

// Wohin ein Klick auf die Meldung führt (Seiten in App.svelte). Rust nimmt
// nur diese Werte an (benachrichtigung.rs).
export const ZIELE = ["eingang", "versand"];

const listeVon = (daten, name) => (Array.isArray(daten?.[name]) ? daten[name] : []);
const nachId = (daten, name) => new Map(listeVon(daten, name).map((x) => [x?.id, x]));
const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Neue oder geänderte Antworten zählen. -> { zusagen, anfragen, berichte }
 * - zusagen: je Person und Vorschlag eine neue oder geänderte Zu-/Absage,
 * - anfragen: je Person und Anfrage eine neue oder geänderte Antwort,
 * - berichte: neue Einträge im Abendbericht-Eingang (noch nicht erledigt).
 */
export function neuesZaehlen(vorher, nachher) {
  const z = { zusagen: 0, anfragen: 0, berichte: 0 };
  const vAlt = nachId(vorher, "vorschlaege");
  for (const v of listeVon(nachher, "vorschlaege")) {
    const alt = vAlt.get(v?.id)?.antworten ?? {};
    for (const [pid, a] of Object.entries(v?.antworten ?? {})) if (!gleich(alt[pid], a)) z.zusagen++;
  }
  const aAlt = nachId(vorher, "anfragen");
  for (const a of listeVon(nachher, "anfragen")) {
    const alt = aAlt.get(a?.id)?.meldungen ?? {};
    for (const [pid, m] of Object.entries(a?.meldungen ?? {})) if (!gleich(alt[pid], m)) z.anfragen++;
  }
  const bAlt = nachId(vorher, "berichte_eingang");
  for (const b of listeVon(nachher, "berichte_eingang")) if (!b?.erledigt && !bAlt.has(b?.id)) z.berichte++;
  return z;
}

const TEILE = {
  zusagen: (n) => (n === 1 ? "1 neue Zu- oder Absage" : `${n} neue Zu- und Absagen`),
  anfragen: (n) => (n === 1 ? "1 neue Antwort auf eine Anfrage" : `${n} neue Antworten auf Anfragen`),
  berichte: (n) => (n === 1 ? "1 neuer Abendbericht" : `${n} neue Abendberichte`),
};

/**
 * EINE Sammel-Meldung bauen – nur für eingeschaltete Arten, ohne Namen und
 * ohne Inhalte. -> null (nichts zu melden) oder { titel, text, ziel }
 */
export function sammelMeldung(daten, zaehlung) {
  const teile = ARTEN.filter((a) => an(daten, a.id) && (zaehlung?.[a.id] ?? 0) > 0).map((a) => TEILE[a.id](zaehlung[a.id]));
  if (!teile.length) return null;
  const name = typeof daten?.name === "string" && daten.name.trim() ? daten.name.trim() : "Dispo 3000";
  return { titel: name.slice(0, 80), text: `${teile.join(" · ")} – im Eingang.`, ziel: "eingang" };
}
