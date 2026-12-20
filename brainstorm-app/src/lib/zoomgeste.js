// Zwei-Finger-Zoom auf dem Trackpad und Strg + Mausrad.
//
// Windows meldet die Zwei-Finger-Geste als Mausrad mit gedrückter Strg-Taste. Damit
// sie überhaupt ankommt, steht in tauri.conf.json "zoomHotkeysEnabled": Ohne das
// verwirft das Programmfenster sie. Der Schalter würde aber auch das ganze
// Fenster vergrößern lassen, samt allen Knöpfen; das verhindert fensterZoomSperren.

/**
 * Wie stark ein Schritt zoomt. Die Geste kommt in vielen kleinen Schritten
 * (100 heißt: 2,7-mal so groß, so folgt das Bild den Fingern), das Mausrad in
 * wenigen großen. Darum ist ein einzelner Schritt gedeckelt.
 */
export function zoomFaktor({ deltaY, deltaMode }) {
  const weg = deltaY * (deltaMode ? 0.33 : 0.01);
  return Math.exp(-Math.sign(weg) * Math.min(Math.abs(weg), 0.25));
}

/** Nur Tafel und Zeitplan zoomen, nie das ganze Fenster. Einmal beim Start aufrufen. */
export function fensterZoomSperren(fenster) {
  fenster.addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), { passive: false });
  // Strg + Plus, Minus, 0: Tafel und Zeitplan sollen die Tasten zuerst bekommen,
  // und sie übergehen Tasten, die schon jemand erledigt hat. Darum meldet sich
  // die Sperre erst während des Tastendrucks an und kommt so als Letzte dran.
  fenster.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || !["+", "=", "-", "0"].includes(e.key)) return;
    const sperre = () => e.preventDefault();
    fenster.addEventListener("keydown", sperre);
    setTimeout(() => fenster.removeEventListener("keydown", sperre));
  }, true);
}
