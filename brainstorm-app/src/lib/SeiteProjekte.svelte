<script>
  // Übersicht: alle Projekte der Organisation als Kacheln. Das Bild oben zeigt
  // vorerst, welche Blätter drin sind; mit der Tafel (B1) kommt eine Vorschau.
  import { projektListe, wannText } from "./brainstorm.js";
  import Symbol from "./Symbol.svelte";

  let { daten, oeffnen, neu } = $props();
  let archiv = $state(false);
  let imArchiv = $derived(projektListe(daten, true).length);
  let zeigeArchiv = $derived(archiv && imArchiv > 0);
  let liste = $derived(projektListe(daten, zeigeArchiv));
</script>

<div class="kopf">
  <h1 tabindex="-1">{zeigeArchiv ? "Archiv" : "Projekte"}</h1>
  {#if imArchiv}
    <button class="knopf-2" onclick={() => (archiv = !archiv)}>{zeigeArchiv ? "Zurück zu den Projekten" : `Archiv (${imArchiv})`}</button>
  {/if}
  {#if !zeigeArchiv}<button class="knopf" onclick={neu}>Neues Projekt</button>{/if}
</div>
<div class="scroll">
  {#if liste.length}
    <ul>
      {#each liste as p (p.id)}
        <li>
          <button class="projekt" onclick={() => oeffnen(p.id)}>
            <span class="blaetter">{#each p.blaetter as b (b.id)}<Symbol name={b.art} />{/each}</span>
            <span class="text">
              <strong>{p.name}</strong>
              <span class="leise klein">zuletzt: {wannText(p.geaendert_am)}</span>
              <span class="ort"><Symbol name="schloss" />nur auf diesem Computer</span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="leer">
      <h2>{imArchiv ? "Gerade kein offenes Projekt" : "Noch kein Projekt"}</h2>
      <p>Ein Projekt sammelt alles zu einem Vorhaben: Ideen, Bilder und den Zeitplan.</p>
      <button class="knopf" onclick={neu}>Projekt anlegen</button>
    </div>
  {/if}
</div>

<style>
  .kopf{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:12px 20px;background:#fff;border-bottom:1px solid var(--n-rand)}
  h1{font-size:var(--fs-lg);line-height:1.2;margin:0 auto 0 0}
  .scroll{flex:1;min-height:0;overflow:auto;padding:20px}
  ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px;max-width:1150px}
  .projekt{display:flex;flex-direction:column;width:100%;height:100%;text-align:left;font:inherit;color:inherit;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:0;overflow:hidden;cursor:pointer}
  .projekt:hover{border-color:var(--marke-ziegel)}
  .blaetter{display:flex;align-items:center;justify-content:center;gap:20px;height:104px;background:var(--marke-ziegel-tint);color:var(--marke-ziegel)}
  .blaetter :global(svg){width:34px;height:34px}
  .text{display:flex;flex-direction:column;gap:1px;padding:11px 14px 13px}
  strong{font-size:var(--fs-md);overflow-wrap:anywhere}
  .ort{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);color:var(--n-text-2)}
  .ort :global(svg){width:13px;height:13px}
  .leer{max-width:420px;margin:12vh auto 0;text-align:center;color:var(--n-text-2)}
  .leer h2{margin:0 0 6px;font-size:var(--fs-lg);color:var(--n-text)}
  .leer p{margin:0 0 16px}
</style>
