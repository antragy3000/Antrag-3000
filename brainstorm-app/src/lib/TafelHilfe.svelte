<script>
  // Fenster „Bedienung“: was Maus und Tasten auf Tafel, Moodboard und Zeitplan tun.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";

  let { art = "tafel", schliessen } = $props();

  const TAFEL_MAUS = [
    ["Ansicht schieben", "leere Fläche ziehen, oder mittlere Maustaste"],
    ["Größer und kleiner", "Mausrad, oder zwei Finger auf dem Trackpad"],
    ["Neuer Zettel", "Doppelklick auf die leere Fläche"],
    ["Text ändern", "Doppelklick auf die Karte, beim Bild die Beschreibung"],
    ["Farben", "Karte auswählen; der farbige Punkt öffnet die Farben der Karte, der Knopf „A“ die Schriftfarben"],
    ["Text ausrichten", "Karte auswählen; die drei Knöpfe mit den Linien stellen den Text links, in die Mitte oder rechts"],
    ["Bilder", "auf die Tafel ziehen, mit Strg + V einfügen oder links „Bild“"],
    ["Mehrere auswählen", "Umschalt halten und klicken, oder mit Umschalt einen Kasten aufziehen"],
    ["Rahmen bewegen", "am Namen oder am Rand ziehen, der Inhalt kommt mit"],
    ["Pfeil ziehen", "links „Pfeil“, dann von Karte zu Karte ziehen; an den kleinen Punkten setzt er genau dort an"],
    ["Pfeil anders ansetzen", "Pfeil anklicken und einen der beiden Kreise am Kartenrand entlang ziehen; in die Karte gezogen heißt wieder automatisch"],
    ["In den Zeitplan", "Zettel oben auf den Reiter „Zeitplan“ ziehen, oder Zettel auswählen und „In den Zeitplan“"],
  ];
  const TAFEL_TASTEN = [
    ["Tab", "zur nächsten Karte"],
    ["Eingabe", "Text ändern, und fertig mit Tippen"],
    ["Umschalt + Eingabe", "neue Zeile beim Tippen"],
    ["Leertaste", "Karte auswählen oder abwählen"],
    ["Pfeiltasten", "Karte bewegen (mit Alt ganz fein)"],
    ["Umschalt + Pfeiltasten", "Größe ändern"],
    ["Umschalt + F10", "zu den Knöpfen der Karte oder des Pfeils, Esc führt zurück; beim Pfeil stehen dort „Anfang“ und „Spitze“"],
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
    ["Gröber oder feiner", "− und + über dem Zeitplan, Strg + Mausrad, oder zwei Finger auf dem Trackpad"],
    ["Phase ändern oder löschen", "anklicken, dann „Bearbeiten“"],
    ["Termin ändern oder löschen", "anklicken"],
    ["Von grob zu fein", "Doppelklick auf eine Phase, oder anklicken und „Feinplanung“"],
    ["Neuer Termin", "„Termin dazu“, oder in der Feinplanung eine leere Stelle anklicken"],
    ["Termin aufziehen", "im Zeitstrahl über eine leere Stelle ziehen, von Beginn bis Ende"],
    ["Viele Termine auf einmal", "Phase bearbeiten, dann „Termine daraus machen“"],
    ["Termin verschieben", "ziehen; im Zeitstrahl ändert der untere Rand die Länge"],
    ["Zweite Fassung durchspielen", "„Variante dazu“, dann oben zwischen den Varianten wechseln"],
    ["Varianten nebeneinander", "„Vergleichen“, dort auch Dafür und Dagegen"],
  ];
  const PLAN_TASTEN = [
    ["Grobplanung: Tab", "zur nächsten Phase und zu ihren Knöpfen"],
    ["Pfeil links, rechts", "Phase verschieben"],
    ["Umschalt + Pfeil", "letzten Tag der Phase verschieben"],
    ["Strg + Plus, Minus, 0", "feiner, gröber, alles zeigen"],
    ["Feinplanung: Pfeile", "von Termin zu Termin"],
    ["N", "Termin an diesem Tag anlegen"],
    ["Alt + Pfeil", "Termin verschieben (Tag, Raum oder Uhrzeit)"],
    ["Umschalt + Alt + Pfeil auf, ab", "im Zeitstrahl kürzer, länger"],
    ["Eingabe", "öffnen"],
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
