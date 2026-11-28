// Namensschild für den Sperrbildschirm.
//
// Der Name der Organisation steht verschlüsselt im Tresor – solange alles
// gesperrt ist, kann Dispo ihn nicht lesen. Damit der Sperrbildschirm
// trotzdem zeigt, WESSEN Planung hier liegt, merken wir uns NUR den Namen
// zusätzlich unverschlüsselt auf diesem Computer (im Speicher des
// App-Fensters). Er verlässt das Gerät nie. Alles andere – Personen,
// Kontakte, Honorare, Termine – bleibt ausschließlich im Tresor.
//
// Gespeichert wird {Tresor-Kennung: Name}. Angezeigt werden nur Namen, deren
// Tresor-Datei es noch gibt; "Neu aufsetzen" löscht das Schild ganz.

export const SCHLUESSEL = "dispo.sperrnamen";

/** Gemerkte Namen lesen -> {id: name}. Nie ein Fehler (Speicher kann fehlen). */
export function lesen(speicher) {
  try {
    const wert = JSON.parse(speicher?.getItem(SCHLUESSEL) ?? "{}");
    return wert && typeof wert === "object" && !Array.isArray(wert) ? wert : {};
  } catch {
    return {};
  }
}

/** Namen der gerade offenen Organisationen dazuschreiben (andere bleiben). */
export function merken(speicher, organisationen) {
  const namen = lesen(speicher);
  for (const o of organisationen) namen[o.id] = o.daten.name;
  try {
    speicher?.setItem(SCHLUESSEL, JSON.stringify(namen));
  } catch {
    // Kein Speicher (z. B. gesperrt): dann eben ohne Namensschild.
  }
}

/** Namen EINER Organisation vergessen (entfernt oder einzeln neu aufgesetzt). */
export function vergessenFuer(speicher, id) {
  const namen = lesen(speicher);
  if (!(id in namen)) return;
  delete namen[id];
  try {
    speicher?.setItem(SCHLUESSEL, JSON.stringify(namen));
  } catch {
    // siehe merken()
  }
}

/** Namensschild ganz entfernen (nach "Neu aufsetzen"). */
export function vergessen(speicher) {
  try {
    speicher?.removeItem(SCHLUESSEL);
  } catch {
    // egal – siehe oben
  }
}

/** Namen zu den vorhandenen Tresor-Dateien, alphabetisch. */
export function namenFuer(namen, ids) {
  return ids
    .map((id) => namen[id])
    .filter((n) => typeof n === "string" && n.trim())
    .sort((a, b) => a.localeCompare(b, "de"));
}
