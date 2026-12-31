<script>
  // Die Phasen der Grobplanung als Balken über einer Woche. Liefert Elemente für
  // ein Raster mit acht Spalten (Beschriftung, dann Mo bis So), damit die
  // Balken in Tabelle und Zeitstrahl genau über ihren Tagen liegen.
  import { balken, phasenArt, spanne } from "./zeitplan.js";

  let { phasen, start, oeffnen } = $props();
  let b = $derived(balken(phasen, start));
</script>

{#if b.zeilen}
  <div class="titel" style="grid-row:1/span {b.zeilen}">Phasen</div>
  {#each b.liste as x (x.phase.id)}
    <button
      class="balken"
      class:ungefaehr={x.phase.ungefaehr}
      class:vorher={x.vorher}
      class:nachher={x.nachher}
      style="grid-column:{x.s + 2}/{x.e + 3};grid-row:{x.zeile + 1};--f:{phasenArt(x.phase.typ).farbe}"
      title={`${x.phase.text}, ${spanne(x.phase, true)}`}
      aria-label={`Phase ${x.phase.text}, ${spanne(x.phase, true)}, ändern`}
      onclick={() => oeffnen(x.phase)}
    >{#if x.vorher}<span aria-hidden="true">‹</span>{/if}<b>{x.phase.text}</b>{#if x.nachher}<span class="ende" aria-hidden="true">›</span>{/if}</button>
  {/each}
{/if}

<style>
  .titel{grid-column:1;position:sticky;left:0;z-index:1;background:#fff;padding:7px 8px;font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2);text-align:left}
  .balken{min-width:0;margin:4px 3px;display:flex;gap:6px;align-items:center;border:2px solid var(--f);border-radius:6px;padding:2px 8px;background:var(--f);color:#fff;font:inherit;font-size:var(--fs-xs);line-height:1.3;text-align:left;cursor:pointer}
  .balken b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  .ende{margin-left:auto}
  .vorher{margin-left:0;border-top-left-radius:0;border-bottom-left-radius:0}
  .nachher{margin-right:0;border-top-right-radius:0;border-bottom-right-radius:0}
  .ungefaehr{background:color-mix(in srgb,var(--f) 10%,#fff);border-style:dashed;color:var(--n-text)}
  .balken:hover{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--f)}
</style>
