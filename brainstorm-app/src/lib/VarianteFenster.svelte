<script>
  // Fenster für eine Variante: neu anlegen (Kopie oder leer) oder ändern
  // (Name, Dafür, Dagegen, Löschen). Eine Variante ist eine ganze Fassung des
  // Zeitplans mit eigenen Phasen und Terminen (zeitplan.js).
  import { untrack } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { PHASENNAME_MAX, VARIANTE_TEXT_MAX, buchstabe } from "./zeitplan.js";

  // neu: {aktuell: Name der gewählten Variante, erste: es gibt noch keine Varianten, nummer: Stelle der neuen}
  // variante: die Karte (beim Ändern), nummer: ihre Stelle; speichern(felder) mit {text, leer, alt} bzw. {text, dafuer, dagegen}
  let { neu = null, variante = null, nummer, speichern, loeschen = null, schliessen } = $props();

  let f = $state(untrack(() => ({ text: variante?.text ?? "", dafuer: variante?.dafuer ?? "", dagegen: variante?.dagegen ?? "", leer: false, alt: "" })));
  const absenden = async () => speichern(neu ? { text: f.text.trim(), leer: f.leer, alt: f.alt.trim() } : { text: f.text.trim(), dafuer: f.dafuer.trim(), dagegen: f.dagegen.trim() });
  const b = untrack(() => buchstabe(nummer));
</script>

<Dialog
  titel={neu ? "Variante dazu" : `Variante ${b} ändern`}
  knopf={neu ? "Anlegen" : "Speichern"}
  speichern={absenden}
  {schliessen}
  archiviert={loeschen ? false : undefined}
  {loeschen}
  loeschFrage={`Variante ${b} samt ihren Phasen und Terminen löschen? Mit Strg+Z kommt sie zurück.`}
>
  {#if neu}
    <p class="klein oben">Eine Variante ist eine zweite Fassung des Zeitplans, zum Beispiel mit einer späteren Premiere. Was du darin änderst, bleibt in ihr. Personen und Räume gelten für alle Varianten.</p>
    {#if neu.erste}
      <div class="feld">
        <label for="va-alt">Was du bisher geplant hast, wird Variante A. Name (freiwillig)</label>
        <input id="va-alt" bind:value={f.alt} maxlength={PHASENNAME_MAX} placeholder="z. B. Premiere im Juni" autocomplete="off" />
      </div>
    {/if}
  {/if}
  <div class="feld">
    <label for="va-name">{neu ? `Name der neuen Variante ${b} (freiwillig)` : "Name (freiwillig)"}</label>
    <input id="va-name" bind:value={f.text} maxlength={PHASENNAME_MAX} placeholder={neu ? "z. B. Premiere im September" : `Variante ${b}`} autocomplete="off" />
  </div>
  {#if neu}
    <fieldset class="feld">
      <legend>Womit fängt sie an?</legend>
      <label class="haken"><input type="radio" name="va-leer" value={false} bind:group={f.leer} /><span>{neu.erste ? "Mit einer Kopie des bisherigen Zeitplans" : `Mit einer Kopie von ${neu.aktuell}`}</span></label>
      <label class="haken"><input type="radio" name="va-leer" value={true} bind:group={f.leer} /><span>Leer, ohne Phasen und Termine</span></label>
    </fieldset>
  {:else}
    <div class="feld">
      <label for="va-dafuer">Dafür spricht</label>
      <textarea id="va-dafuer" bind:value={f.dafuer} maxlength={VARIANTE_TEXT_MAX} rows="3" placeholder="z. B. lange hell, Publikum kann draußen laufen"></textarea>
    </div>
    <div class="feld">
      <label for="va-dagegen">Dagegen spricht</label>
      <textarea id="va-dagegen" bind:value={f.dagegen} maxlength={VARIANTE_TEXT_MAX} rows="3" placeholder="z. B. wenig Zeit für Förderanträge"></textarea>
    </div>
  {/if}
</Dialog>

<style>
  .oben{margin:-6px 0 14px;color:var(--n-text-2)}
  textarea{resize:vertical}
</style>
