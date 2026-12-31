<script>
  // Fenster „Tafel dazu“ und „Blatt bearbeiten“ (mit `blatt`).
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { untrack } from "svelte";
  import { blattNamePruefen, blattNameVorschlag, BLATT_DAZU } from "./brainstorm.js";

  let { projekt, blatt = null, speichern, loeschen = null, schliessen } = $props();

  let art = $state("tafel");
  let name = $state(untrack(() => blatt?.name ?? blattNameVorschlag(projekt, art)));
  let selbst = false; // Name selbst getippt? Dann nicht mehr anfassen.
  let fehler = $state("");
  function artGewaehlt() {
    if (selbst) return;
    name = blattNameVorschlag(projekt, art);
    fehler = "";
  }
  let letztes = $derived(projekt.blaetter.length < 2);

  async function absenden() {
    const n = blattNamePruefen(projekt, name, blatt?.id);
    fehler = n.fehler;
    if (fehler) throw new Error("Bitte den Namen prüfen.");
    await speichern(n.name, art);
  }
</script>

<Dialog
  titel={blatt ? `Blatt „${blatt.name}“ bearbeiten` : "Blatt dazu"}
  knopf={blatt ? "Speichern" : "Anlegen"}
  speichern={absenden}
  {schliessen}
  archiviert={blatt && !letztes ? false : undefined}
  {loeschen}
  loeschFrage="Das Blatt mit allem darauf endgültig löschen? Das lässt sich nicht rückgängig machen."
>
  {#if !blatt}
    <p class="leise klein">Ein Projekt kann mehrere Blätter jeder Art haben, zum Beispiel ein Moodboard je Akt.</p>
    <fieldset class="feld">
      <legend>Art</legend>
      {#each BLATT_DAZU as a (a.wert)}<label class="wahl"><input type="radio" name="bf-art" value={a.wert} bind:group={art} onchange={artGewaehlt} /><span><strong>{a.name}</strong>{a.text}</span></label>{/each}
    </fieldset>
  {/if}
  <div class="feld">
    <label for="bf-name">Name</label>
    <input id="bf-name" bind:value={name} oninput={() => (selbst = !!name.trim())} autocomplete="off" aria-invalid={!!fehler} aria-describedby={fehler ? "bf-name-f" : undefined} />
    {#if fehler}<p class="fehlertext" id="bf-name-f">{fehler}</p>{/if}
  </div>
  {#if blatt && letztes}<p class="leise klein">Das ist das einzige Blatt, darum lässt es sich nicht löschen.</p>{/if}
</Dialog>
