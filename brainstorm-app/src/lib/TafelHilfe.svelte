<script>
  // Fenster „Bedienung“: was Maus und Tasten auf Tafel, Moodboard und Zeitplan tun.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";

  let { art = "tafel", schliessen } = $props();

  const TAFEL_MAUS = [
    ["Ansicht schieben", "leere Fläche ziehen, oder mittlere Maustaste"],
    ["Größer und kleiner", "Mausrad"],
    ["Neuer Zettel", "Doppelklick auf die leere Fläche"],
    ["Text ändern", "Doppelklick auf die Karte, beim Bild die Beschreibung"],
    ["Bilder", "auf die Tafel ziehen, mit Strg + V einfügen oder links „Bild“"],
    ["Mehrere auswählen", "Umschalt halten und klicken, oder mit Umschalt einen Kasten aufziehen"],
    ["Rahmen bewegen", "am Namen oder am Rand ziehen, der Inhalt kommt mit"],
    ["In den Zeitplan", "Zettel oben auf den Reiter „Zeitplan“ ziehen, oder Zettel auswählen und „In den Zeitplan“"],
  ];
  const TAFEL_TASTEN = [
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
  const MOOD_MAUS = [
    ["Bilder", "hierher ziehen, mit Strg + V einfügen oder „Bild dazu“"],
    ["Angaben ändern", "Karte anklicken, daneben steht alles dazu"],
    ["Reihenfolge ändern", "Karte an eine andere Stelle ziehen"],
    ["Frei anordnen", "geht auf der Tafel: Karte auswählen, „Auf die Tafel legen“"],
  ];
  const MOOD_TASTEN = [
    ["Tab", "zur nächsten Karte"],
    ["Leertaste", "Karte auswählen"],
    ["Eingabe", "zu den Angaben der Karte, Esc führt zurück"],
    ["Pfeiltasten", "Karte nach vorn oder hinten rücken"],
    ["Entf", "aus dem Moodboard nehmen"],
    ["Strg + Z, Strg + Y", "rückgängig, wiederholen"],
    ["Strg + C, X, V", "kopieren, ausschneiden, einfügen, auch von und zur Tafel"],
  ];
  const PLAN_MAUS = [
    ["Neue Phase", "„Phase dazu“, oder auf der Tafel einen Zettel auf den Reiter ziehen"],
    ["Verschieben", "Balken ziehen, Proben und Vorstellungen immer um ganze Wochen"],
    ["Länger oder kürzer", "am linken oder rechten Ende ziehen"],
    ["Ändern oder löschen", "Balken anklicken"],
  ];
  const PLAN_TASTEN = [
    ["Tab", "zur nächsten Phase"],
    ["Eingabe", "Phase öffnen"],
    ["Pfeil links, rechts", "Phase verschieben"],
    ["Umschalt + Pfeil", "letzten Tag verschieben"],
    ["Entf", "löschen"],
    ["Esc beim Ziehen", "abbrechen"],
    ["Strg + Z, Strg + Y", "rückgängig, wiederholen"],
  ];
  const TEXTE = {
    tafel: ["Bedienung der Tafel", TAFEL_MAUS, TAFEL_TASTEN, "Die Tafel"],
    moodboard: ["Bedienung des Moodboards", MOOD_MAUS, MOOD_TASTEN, "Das Moodboard"],
    zeitplan: ["Bedienung des Zeitplans", PLAN_MAUS, PLAN_TASTEN, "Der Zeitplan"],
  };
  let [titel, maus, tasten, was] = $derived(TEXTE[art]);
</script>

<Dialog {titel} knopf="Schließen" ohneAbbrechen speichern={schliessen} {schliessen}>
  {#each [["Mit der Maus", maus], ["Mit der Tastatur", tasten]] as [womit, liste] (womit)}
    <h3>{womit}</h3>
    <dl>
      {#each liste as [a, b] (a)}<div><dt>{a}</dt><dd>{b}</dd></div>{/each}
    </dl>
  {/each}
  <p class="leise klein">{was} speichert von selbst.</p>
</Dialog>

<style>
  h3{margin:0 0 4px;font-size:var(--fs-basis)}
  dl{margin:0 0 16px;font-size:var(--fs-sm)}
  dl div{display:grid;grid-template-columns:170px 1fr;gap:10px;padding:4px 0;border-top:1px solid var(--n-flaeche-3)}
  dt{font-weight:600}
  dd{margin:0;color:var(--n-text-2)}
  p{margin:0 0 12px}
</style>
