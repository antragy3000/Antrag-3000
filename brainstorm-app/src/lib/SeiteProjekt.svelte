<script>
  // Ein geöffnetes Projekt: oben Name und Blätter als Reiter (Entscheidung
  // M2b), darunter das Blatt. Die Inhalte kommen ab B1.
  import { tick } from "svelte";
  import Symbol from "./Symbol.svelte";

  let { projekt, zurueck, bearbeiten } = $props();
  let blattId = $state(projekt.blaetter[0]?.id);
  let blatt = $derived(projekt.blaetter.find((b) => b.id === blattId) ?? projekt.blaetter[0]);
  let titel = $state(null);

  const BALD = {
    tafel: "Hier kommen Zettel, Pfeile, Rahmen und der Stift hin.",
    moodboard: "Hier kommen Bilder, Farben und Stimmungen hin.",
    zeitplan: "Hier kommen Phasen, Termine und Varianten hin.",
  };

  async function gehe(id) {
    blattId = id;
    await tick();
    titel?.focus(); // Vorleseprogramme hören so, wo man jetzt ist
  }
</script>

<div class="zeile">
  <button class="knopf-2" onclick={zurueck}>‹ Alle Projekte</button>
  <div class="wer">
    <strong>{projekt.name}</strong>
    <span class="ort"><Symbol name="schloss" />{projekt.archiviert ? "im Archiv, " : ""}nur auf diesem Computer</span>
  </div>
  <button class="knopf-2" onclick={bearbeiten}>Projekt bearbeiten …</button>
</div>
<nav aria-label="Blätter des Projekts">
  <ul>
    {#each projekt.blaetter as b (b.id)}
      <li><button class="reiter" aria-current={b.id === blatt?.id ? "page" : undefined} onclick={() => gehe(b.id)}><Symbol name={b.art} />{b.name}</button></li>
    {/each}
  </ul>
</nav>
<div class="scroll">
  {#if blatt}
    <div class="leer">
      <h1 tabindex="-1" bind:this={titel}>{blatt.name}</h1>
      <p>{BALD[blatt.art] ?? ""}</p>
      <p class="leise klein">Dieser Teil ist noch nicht gebaut.</p>
    </div>
  {/if}
</div>

<style>
  .zeile{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:9px 16px;background:#fff}
  .wer{margin-right:auto;line-height:1.25;min-width:0}
  .wer strong{display:block;overflow-wrap:anywhere}
  .ort{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);color:var(--n-text-2)}
  .ort :global(svg){width:13px;height:13px}
  nav{flex:none;background:#fff;border-bottom:1px solid var(--n-rand);padding:0 12px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
  ul{list-style:none;margin:0;padding:0;display:flex;min-width:max-content}
  .reiter{display:flex;align-items:center;gap:7px;padding:8px 13px 9px;border:0;border-bottom:3px solid transparent;background:none;font:inherit;color:var(--n-text-2);white-space:nowrap;cursor:pointer}
  .reiter:hover{background:var(--n-flaeche-2)}
  .reiter[aria-current]{border-bottom-color:var(--marke-ziegel);color:var(--marke-ziegel-dunkel);font-weight:600}
  .reiter :global(svg){width:17px;height:17px}
  .reiter:focus-visible{outline-offset:-3px}
  .scroll{flex:1;min-height:0;overflow:auto;padding:20px}
  .leer{max-width:420px;margin:14vh auto 0;text-align:center;color:var(--n-text-2)}
  h1{margin:0 0 6px;font-size:var(--fs-lg);color:var(--n-text)}
  p{margin:0 0 8px}
</style>
