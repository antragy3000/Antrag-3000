<script>
  // Fenster „Tafel dazu“ und „Blatt bearbeiten“ (mit `blatt`).
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { blattNamePruefen } from "./brainstorm.js";

  let { projekt, blatt = null, speichern, loeschen = null, schliessen } = $props();

  let name = $state(blatt?.name ?? "");
  let fehler = $state("");
  let letztes = $derived(projekt.blaetter.length < 2);

  async function absenden() {
    const n = blattNamePruefen(projekt, name, blatt?.id);
    fehler = n.fehler;
    if (fehler) throw new Error("Bitte den Namen prüfen.");
    await speichern(n.name);
  }
</script>

<Dialog
  titel={blatt ? `Blatt „${blatt.name}“ bearbeiten` : "Tafel dazu"}
  knopf={blatt ? "Speichern" : "Anlegen"}
  speichern={absenden}
  {schliessen}
  archiviert={blatt && !letztes ? false : undefined}
  {loeschen}
  loeschFrage="Das Blatt mit allem darauf endgültig löschen? Das lässt sich nicht rückgängig machen."
>
  {#if !blatt}<p class="leise klein">Ein Projekt kann mehrere Tafeln haben, zum Beispiel eine je Szene.</p>{/if}
  <div class="feld">
    <label for="bf-name">Name</label>
    <input id="bf-name" bind:value={name} autocomplete="off" aria-invalid={!!fehler} aria-describedby={fehler ? "bf-name-f" : undefined} />
    {#if fehler}<p class="fehlertext" id="bf-name-f">{fehler}</p>{/if}
  </div>
  {#if blatt && letztes}<p class="leise klein">Das ist das einzige Blatt, darum lässt es sich nicht löschen.</p>{/if}
</Dialog>
