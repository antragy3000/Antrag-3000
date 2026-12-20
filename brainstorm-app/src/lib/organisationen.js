// Mehrere Organisationen – reine Logik, mit `npm test` prüfbar. Gleiches
// Verhalten wie in Dispo 3000 (dispo-app/src/lib/organisationen.js). Nicht von
// dort eingebunden, weil die Datei dort den ganzen Dispo-Datenkern mitzieht.
//
// Jede Organisation ist ein EIGENER Tresor mit eigener Datei: Jede kann ein
// eigenes Passwort haben. Haben mehrere dasselbe, öffnet es alle davon.
// Rust kennt nur Zufalls-Kennungen. Namen gesperrter Organisationen kommen
// vom Namensschild (sperrname.js); fehlt er, steht dort NAME_UNBEKANNT.
import { namePruefen, NAME_MAX } from "./brainstorm.js";

export const NAME_UNBEKANNT = "Gesperrte Organisation";

/**
 * Alle Organisationen auf diesem Computer, nach Namen sortiert.
 * @param {{id: string, daten: any}[]} offene
 * @param {string[]} alleIds  von Rust (tresor_liste)
 * @param {Record<string, string>} gemerkt  {id: name}
 * @param {string | null} aktivId
 */
export function orgListe(offene, alleIds, gemerkt, aktivId) {
  const offenNach = new Map(offene.map((o) => [o.id, o]));
  return [...new Set([...alleIds, ...offenNach.keys()])]
    .map((id) => {
      const o = offenNach.get(id);
      const merk = typeof gemerkt?.[id] === "string" ? gemerkt[id].trim() : "";
      return { id, name: o ? o.daten.name : merk || NAME_UNBEKANNT, offen: !!o, aktiv: id === aktivId };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "de") || a.id.localeCompare(b.id));
}

export const orgNamePruefen = (name, liste, eigeneId = null) =>
  namePruefen(name, liste, eigeneId, {
    leer: "Bitte gib der Organisation einen Namen.",
    schon: (o) => `Es gibt schon eine Organisation „${o.name}“.`,
  });

/**
 * Nach dem Entsperren mit einem weiteren Passwort: nur dazunehmen, was noch
 * NICHT offen ist. Offene werden nie mit dem Stand aus der Datei überschrieben.
 */
export function dazunehmen(offene, geoeffnet) {
  const bekannt = new Set(offene.map((o) => o.id));
  const neu = geoeffnet.filter((o) => !bekannt.has(o.id));
  return { alle: [...offene, ...neu], neu };
}

/**
 * Name für eine eingelesene Sicherung, die es dem Namen nach schon gibt:
 * „Name (Sicherung 20.12.2026)“, falls auch der vergeben ist mit 2, 3 …
 */
export function nameFuerSicherung(name, liste, datum) {
  const frei = (n) => !orgNamePruefen(n, liste).fehler;
  if (frei(name)) return name;
  for (let i = 1; ; i++) {
    const zusatz = ` (Sicherung ${datum}${i > 1 ? `, ${i}` : ""})`;
    const n = name.slice(0, NAME_MAX - zusatz.length).trim() + zusatz;
    if (frei(n)) return n;
  }
}
