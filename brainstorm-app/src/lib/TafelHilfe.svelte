<script>
  // Fenster „Bedienung“: was Maus und Tasten auf der Tafel tun.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";

  let { schliessen } = $props();

  const MAUS = [
    ["Ansicht schieben", "leere Fläche ziehen, oder mittlere Maustaste"],
    ["Größer und kleiner", "Mausrad"],
    ["Neuer Zettel", "Doppelklick auf die leere Fläche"],
    ["Text ändern", "Doppelklick auf die Karte, beim Bild die Beschreibung"],
    ["Bilder", "auf die Tafel ziehen, mit Strg + V einfügen oder links „Bild“"],
    ["Mehrere auswählen", "Umschalt halten und klicken, oder mit Umschalt einen Kasten aufziehen"],
    ["Rahmen bewegen", "am Namen oder am Rand ziehen, der Inhalt kommt mit"],
  ];
  const TASTEN = [
    ["Tab", "zur nächsten Karte"],
    ["Eingabe", "Text ändern, und fertig mit Tippen"],
    ["Umschalt + Eingabe", "neue Zeile beim Tippen"],
    ["Leertaste", "Karte auswählen oder abwählen"],
    ["Pfeiltasten", "Karte bewegen (mit Alt ganz fein)"],
    ["Umschalt + Pfeiltasten", "Größe ändern"],
    ["Umschalt + F10", "zu den Knöpfen der Karte, Esc führt zurück"],
    ["Entf", "löschen"],
    ["Strg + Z, Strg + Y", "rückgängig, wiederholen"],
    ["Strg + C, X, V, D", "kopieren, ausschneiden, einfügen, verdoppeln"],
    ["Strg + A", "alles auswählen"],
    ["Strg + F", "suchen, Eingabe springt weiter"],
    ["Strg + Plus, Minus, 0", "größer, kleiner, alles zeigen"],
  ];
</script>

<Dialog titel="Bedienung der Tafel" knopf="Schließen" ohneAbbrechen speichern={schliessen} {schliessen}>
  {#each [["Mit der Maus", MAUS], ["Mit der Tastatur", TASTEN]] as [titel, liste] (titel)}
    <h3>{titel}</h3>
    <dl>
      {#each liste as [a, b] (a)}<div><dt>{a}</dt><dd>{b}</dd></div>{/each}
    </dl>
  {/each}
  <p class="leise klein">Die Tafel speichert von selbst.</p>
</Dialog>

<style>
  h3{margin:0 0 4px;font-size:var(--fs-basis)}
  dl{margin:0 0 16px;font-size:var(--fs-sm)}
  dl div{display:grid;grid-template-columns:170px 1fr;gap:10px;padding:4px 0;border-top:1px solid var(--n-flaeche-3)}
  dt{font-weight:600}
  dd{margin:0;color:var(--n-text-2)}
  p{margin:0 0 12px}
</style>
