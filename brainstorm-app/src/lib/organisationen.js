// Mehrere Organisationen – reine Logik, mit `npm test` prüfbar. Gleiches
// Verhalten wie in Dispo 3000 (dispo-app/src/lib/organisationen.js). Nicht von
// dort eingebunden, weil die Datei dort den ganzen Dispo-Datenkern mitzieht.
//
// Jede Organisation ist ein EIGENER Tresor mit eigener Datei: Jede kann ein
// eigenes Passwort haben. Haben mehrere dasselbe, öffnet es alle davon.
// Rust kennt nur Zufalls-Kennungen. Namen gesperrter Organisationen kommen
// vom Namensschild (sperrname.js); fehlt er, steht dort NAME_UNBEKANNT.
import { nameBereinigen, namePruefen, NAME_MAX } from "./brainstorm.js";
import { kopplungVon } from "./dispoKopplung.js";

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
 * Kann diese Organisation heißen wie die Planung in Dispo? Der Name ist der
 * Stand vom KOPPELN: Wird die Planung in Dispo später umbenannt, erfährt
 * Brainstorm das nicht. Heißt eine gesperrte Organisation ohne Namensschild
 * genauso, lässt sich das erst nach dem Öffnen sehen.
 * @param {{id: string, name: string}[]} liste  orgListe, auch gesperrte
 * @returns {{ art: "keiner" | "gleich" | "vergeben" | "uebernehmen", name: string }}
 */
export function nameAusDispo(daten, liste, id) {
  const name = nameBereinigen(kopplungVon(daten)?.organisation).trim(); // nach dem Kürzen kann hinten ein Leerzeichen stehen
  if (!name) return { art: "keiner", name: "" };
  if (name === daten.name) return { art: "gleich", name };
  return { art: orgNamePruefen(name, liste, id).fehler ? "vergeben" : "uebernehmen", name };
}

/** Den Namen übernehmen, dem jemand zugestimmt hat. Wirft, wenn das inzwischen nicht mehr passt. */
export function nameUebernehmen(daten, liste, id, name) {
  const n = nameAusDispo(daten, liste, id);
  if (n.art === "vergeben") throw new Error(`Es gibt schon eine Organisation „${n.name}“.`);
  if (n.art !== "uebernehmen" || n.name !== name) throw new Error("Der Name hat sich inzwischen geändert.");
  return { ...daten, name };
}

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
