// Hinweis auf offene „Anfragen aus dem Team“ (TeamAnfragen.svelte): Text,
// Sprung dorthin und der gemeinsame Stand für alle Stellen mit der Zahl.

/** Die Zahl in Worten. Keine Anfrage: "". */
export const anfragenText = (n) => (n > 0 ? (n === 1 ? "eine offene Anfrage aus dem Team" : `${n} offene Anfragen aus dem Team`) : "");

/**
 * Offene Anfragen beim Server nachlesen und merken.
 *
 * WARUM die laufende Nummer: Wer zustimmt, während noch eine ältere Nachfrage
 * unterwegs ist, bekäme sonst deren alte Liste – die Zahl stünde wieder da.
 *
 * @param {(id: string) => Promise<any[]>} holen
 * @param {(id: string, liste: any[]) => void} setzen
 */
export function anfragenStand(holen, setzen) {
  const nummer = {};
  const gemeldet = (id, liste) => {
    nummer[id] = (nummer[id] ?? 0) + 1;
    setzen(id, liste);
  };
  const nachsehen = async (id) => {
    const meine = (nummer[id] = (nummer[id] ?? 0) + 1);
    try {
      const liste = await holen(id);
      if (nummer[id] === meine) setzen(id, liste);
    } catch {
      // Offline: Der letzte Stand bleibt.
    }
  };
  return { nachsehen, gemeldet };
}

/**
 * Zum Abschnitt „Anfragen aus dem Team“ springen: in den sichtbaren Bereich
 * holen, Fokus auf die Überschrift, kurz hervorheben (Aussehen in
 * TeamAnfragen.svelte). false = gerade keine Anfrage da.
 */
export function zuDenAnfragen(dokument = document) {
  const titel = dokument.getElementById("ta-titel");
  const kasten = titel?.closest(".anfragen");
  if (!titel || !kasten) return false;
  // Ohne sanftes Rollen: gleich da, auch bei „weniger Bewegung“.
  kasten.scrollIntoView({ block: "start" });
  titel.focus({ preventScroll: true });
  // Neu ansetzen, damit es auch beim zweiten Klick aufleuchtet.
  kasten.removeAttribute("data-gezeigt");
  void kasten.offsetWidth;
  kasten.setAttribute("data-gezeigt", "");
  return true;
}
