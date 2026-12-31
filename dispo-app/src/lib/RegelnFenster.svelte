<script>
  // Fenster "Grenzwerte für Warnungen": Ruhezeit, langer Tag, Tage am Stück,
  // Puffer zwischen Ankunft und Aufbau beim Gastspiel.
  // Gilt für die ganze Organisation (alle Produktionen). Die Werte sind
  // Vorschläge aus dem Konzept, keine Rechtsberatung – darum einstellbar.
  // Dieselben Felder stehen auch auf der Seite Einstellungen (RegelnFelder).
  import Dialog from "./Dialog.svelte";
  import RegelnFelder from "./RegelnFelder.svelte";
  import * as k from "./konflikte.js";

  let { daten, aendern, schliessen } = $props();

  let felder = $state(null);

  async function speichern() {
    const wert = felder.pruefen();
    await aendern((d) => k.regelnSetzen(d, wert));
    schliessen();
  }
</script>

<Dialog titel="Grenzwerte für Warnungen" {speichern} {schliessen}>
  <p class="einl">Dispo warnt, wenn eine Person diese Werte überschreitet. Verboten wird nichts.</p>
  <RegelnFelder bind:this={felder} {daten} />
</Dialog>

<style>
  .einl{margin:0 0 12px}
</style>
