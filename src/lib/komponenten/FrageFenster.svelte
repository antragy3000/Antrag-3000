<script>
  // Zeigt Rückfragen und Hinweise aus $lib/frage.js, eine nach der anderen.
  // Einmal in +page.svelte eingebunden, liegt über allen anderen Fenstern.
  // Der Fokus steht beim Öffnen auf dem Fenster selbst (dialog.js): Enter löst
  // nichts aus, der erste Tab-Schritt führt zu „Abbrechen“.
  import { alsDialog } from "$lib/dialog.js";
  import { offeneFragen, aufteilen } from "$lib/frage.js";
</script>

{#each $offeneFragen.slice(0, 1) as f (f)}
  {@const t = aufteilen(f.text)}
  <div class="schleier">
    <div class="dialog" use:alsDialog={{ schliessen: () => f.fertig(false) }} aria-describedby={t.rest ? "frage-text" : undefined}>
      <h2>{t.titel}</h2>
      {#if t.rest}<p id="frage-text">{t.rest}</p>{/if}
      <div class="knoepfe">
        {#if f.ja}
          <button class="zweit" onclick={() => f.fertig(false)}>Abbrechen</button>
          <button class="primaer" onclick={() => f.fertig(true)}>{f.ja}</button>
        {:else}
          <button class="primaer" onclick={() => f.fertig(false)}>OK</button>
        {/if}
      </div>
    </div>
  </div>
{/each}

<style>
  .schleier {
    position: fixed;
    inset: 0;
    background: var(--schatten-xl);
    display: grid;
    place-items: center;
    padding: 24px;
    z-index: 100;
  }
  .dialog {
    background: var(--weiss);
    border-radius: 14px;
    padding: 24px;
    width: 100%;
    max-width: 480px;
    max-height: 100%;
    box-sizing: border-box;
    overflow-y: auto;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 1.1rem;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
    font-size: 0.93rem;
    line-height: 1.55;
    color: var(--text-2);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .knoepfe {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
  }
  button {
    padding: 9px 16px;
    font-size: 0.92rem;
    font-weight: 600;
    font-family: inherit;
    border-radius: 8px;
    cursor: pointer;
  }
  .primaer {
    color: var(--auf-farbe);
    background: var(--akzent);
    border: 2px solid var(--akzent);
  }
  .primaer:hover {
    background: var(--akzent-d);
    border-color: var(--akzent-d);
  }
  .zweit {
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
  }
  .zweit:hover {
    border-color: var(--akzent);
  }
</style>
