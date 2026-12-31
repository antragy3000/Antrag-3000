// Hält die Team-Zeile auf den Karten „Antrag 3000“ und „Brainstorm 3000“
// aktuell (Einstellungen › Verbindungen).
//
// WARUM: Verbunden wird im ANDEREN Programm. Dispo erfährt davon nichts und
// muss beim Server nachsehen – sonst steht hier weiter „auch ins Team holen“,
// obwohl das Programm längst im Team ist (Nutzer 30.12.2026).
//
// Nachgesehen wird: gleich zu Beginn, sobald man ins Dispo-Fenster zurückkommt,
// jede Minute, bis das Programm im Team ist, und nach einem Vorschlag eine
// Viertelstunde lang alle zehn Sekunden. Gefragt wird nur nach dem Konto und den
// eigenen Anfragen, wie bisher.

export const TAKT_MS = 10_000;
export const RUHIG_MS = 60_000;
export const EILIG_MS = 15 * 60_000;

/**
 * @param {{ lesen: () => Promise<any>, setzen: (stand: any) => void, zustand: () => string,
 *   fenster?: any, uhr?: () => number, takt?: typeof setInterval, taktAus?: typeof clearInterval }} o
 *   lesen: Stand beim Server holen (wirft offline), zustand: kontoStand().zustand von jetzt
 */
export function kontoWaechter({ lesen, setzen, zustand, fenster = window, uhr = Date.now, takt = setInterval, taktAus = clearInterval }) {
  let nummer = 0; // nur die neueste Antwort zählt
  let zuletzt = uhr();
  let eiligBis = 0;
  let aus = false;

  async function nachsehen() {
    const meine = ++nummer;
    zuletzt = uhr();
    try {
      const stand = await lesen();
      if (!aus && meine === nummer) setzen(stand);
    } catch {
      // Offline: Der letzte Stand bleibt stehen.
    }
  }
  const schlag = () => {
    if (zustand() === "verbunden") return;
    if (uhr() - zuletzt >= (uhr() < eiligBis ? TAKT_MS : RUHIG_MS)) return nachsehen();
  };
  const zurueck = () => nachsehen();

  const uhrwerk = takt(schlag, TAKT_MS);
  fenster.addEventListener("focus", zurueck);
  nachsehen();
  return {
    nachsehen,
    /** Einen Stand übernehmen, den ein Klick gerade geholt hat. */
    melden(stand) {
      nummer++;
      setzen(stand);
    },
    /** Dem anderen Programm liegt jetzt ein Vorschlag vor: öfter nachsehen. */
    vorgeschlagen() {
      eiligBis = uhr() + EILIG_MS;
    },
    stopp() {
      aus = true;
      taktAus(uhrwerk);
      fenster.removeEventListener("focus", zurueck);
    },
  };
}
