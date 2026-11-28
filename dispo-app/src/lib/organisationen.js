// Mehrere Organisationen – reine Logik ohne Fenster und Tresor (mit `npm test`
// prüfbar). Vorbild ist Antrag 3000 (src/lib/organisationen.js).
//
// Jede Organisation (Gruppe, Haus, Festival-Team) ist ein EIGENER Tresor mit
// eigener Datei. WARUM getrennt: Jede kann ein eigenes Passwort haben, und sie
// lässt sich als Ganzes sichern oder (später) weitergeben. Haben mehrere
// dasselbe Passwort, öffnet das Entsperren einfach alle davon.
//
// Namen gesperrter Organisationen: Rust kennt nur Zufalls-Kennungen. Den
// Namen kennt die App nur, weil sie ihn fürs Namensschild auf dem
// Sperrbildschirm gemerkt hat (sperrname.js). Fehlt er, steht dort
// NAME_UNBEKANNT.

import { nameBereinigen, NAME_MAX } from "./dispo.js";

export const NAME_UNBEKANNT = "Gesperrte Organisation";

/**
 * Liste für die Auswahl in der Seitenleiste: alle Organisationen auf diesem
 * Computer. Offene mit ihrem Namen aus dem Tresor, gesperrte mit dem
 * gemerkten Namen. Sortiert nach Name.
 * @param {{id: string, daten: any}[]} offene
 * @param {string[]} alleIds  von Rust (tresor_liste)
 * @param {Record<string, string>} gemerkt  {id: name} aus sperrname.js
 * @param {string | null} aktivId
 */
export function orgListe(offene, alleIds, gemerkt, aktivId) {
  const offenNach = new Map(offene.map((o) => [o.id, o]));
  const ids = [...new Set([...alleIds, ...offene.map((o) => o.id)])];
  return ids
    .map((id) => {
      const o = offenNach.get(id);
      const merk = typeof gemerkt?.[id] === "string" ? gemerkt[id].trim() : "";
      return {
        id,
        name: o ? o.daten.name : merk || NAME_UNBEKANNT,
        offen: !!o,
        aktiv: id === aktivId,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "de") || a.id.localeCompare(b.id));
}

/**
 * Name für eine neue oder umbenannte Organisation prüfen.
 * Gleiche Namen sind verboten (sonst wüsste man in der Auswahl nicht, welche
 * welche ist) – Groß-/Kleinschreibung zählt dabei nicht.
 * @returns {{ fehler: string, name: string }}
 */
export function orgNamePruefen(name, liste, eigeneId = null) {
  const roh = String(name ?? "").replace(/\s+/g, " ").trim();
  if (!roh) return { fehler: "Bitte gib der Organisation einen Namen.", name: "" };
  if (roh.length > NAME_MAX) return { fehler: `Der Name ist zu lang (höchstens ${NAME_MAX} Zeichen).`, name: roh };
  const sauber = nameBereinigen(roh);
  const schon = liste.find((e) => e.id !== eigeneId && e.name.toLocaleLowerCase("de") === sauber.toLocaleLowerCase("de"));
  if (schon) return { fehler: `Es gibt schon eine Organisation „${schon.name}“.`, name: sauber };
  return { fehler: "", name: sauber };
}

/**
 * Nach dem Entsperren mit einem weiteren Passwort: nur die Organisationen
 * dazunehmen, die noch NICHT offen sind. Schon offene werden nie mit dem
 * Stand aus der Datei überschrieben (der offene kann neuer sein).
 * @returns {{ alle: {id: string, daten: any}[], neu: {id: string, daten: any}[] }}
 */
export function dazunehmen(offene, geoeffnet) {
  const bekannt = new Set(offene.map((o) => o.id));
  const neu = geoeffnet.filter((o) => !bekannt.has(o.id));
  return { alle: [...offene, ...neu], neu };
}

/**
 * Name für eine eingelesene Sicherung, die es dem Namen nach schon gibt:
 * „Name (Sicherung 28.11.2026)“, falls auch der vergeben ist mit (2), (3) …
 * Gibt es den Namen noch nicht, bleibt er, wie er ist.
 * @param {string} name
 * @param {{id: string, name: string}[]} liste
 * @param {string} datumDeutsch  z. B. "28.11.2026"
 */
export function nameFuerSicherung(name, liste, datumDeutsch) {
  if (!orgNamePruefen(name, liste).fehler) return name;
  for (let i = 1; i < 100; i++) {
    const kandidat = `${name} (Sicherung ${datumDeutsch}${i > 1 ? `, ${i}` : ""})`;
    if (!orgNamePruefen(kandidat, liste).fehler) return kandidat;
  }
  return `${name} (Sicherung)`;
}
