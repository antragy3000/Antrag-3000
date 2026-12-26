<script>
  // Fenster „Neues Projekt“ und „Projekt bearbeiten“ (mit `projekt`).
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { laeuft } from "./geteilt.js";
  import { VORLAGEN, projektNamePruefen } from "./brainstorm.js";

  // speichern(name, vorlage); archivieren und loeschen nur beim Bearbeiten
  let { daten, projekt = null, speichern, archivieren = null, loeschen = null, schliessen } = $props();

  let name = $state(projekt?.name ?? "");
  let vorlage = $state(VORLAGEN[0].wert);
  let fehler = $state("");

  async function absenden() {
    const n = projektNamePruefen(daten, name, projekt?.id);
    fehler = n.fehler;
    if (fehler) throw new Error("Bitte den Namen prüfen.");
    await speichern(n.name, vorlage);
  }
</script>

<Dialog
  titel={projekt ? `„${projekt.name}“ bearbeiten` : "Neues Projekt"}
  knopf={projekt ? "Speichern" : "Anlegen"}
  speichern={absenden}
  {schliessen}
  archiviert={projekt ? projekt.archiviert : undefined}
  {archivieren}
  {loeschen}
  loeschFrage={laeuft(projekt) ? "Das Projekt auf diesem Computer löschen? Bei den anderen und auf dem Server bleibt es. Willst du es auch dort löschen, beende zuerst das Teilen." : "Das Projekt mit allen Blättern endgültig löschen? Das lässt sich nicht rückgängig machen."}
>
  {#if !projekt}<p class="text">Es bleibt auf diesem Computer.</p>{/if}
  <div class="feld">
    <label for="pf-name">Name</label>
    <input id="pf-name" bind:value={name} autocomplete="off" placeholder="Arbeitstitel genügt" aria-invalid={!!fehler} aria-describedby={fehler ? "pf-name-f" : undefined} />
    {#if fehler}<p class="fehlertext" id="pf-name-f">{fehler}</p>{/if}
  </div>
  {#if !projekt}
    <fieldset class="feld">
      <legend>Womit fängst du an?</legend>
      {#each VORLAGEN as v (v.wert)}
        <label class="wahl"><input type="radio" name="pf-vorlage" value={v.wert} bind:group={vorlage} /><span><strong>{v.name}</strong>{v.text}</span></label>
      {/each}
    </fieldset>
  {/if}
</Dialog>

<style>
  .text{margin:0 0 14px;color:var(--n-text-2)}
</style>
