<script>
  // Knopfzeile über Moodboard, Zeitplan, Personen und Räumen: links Rückgängig, Wiederholen und
  // Bedienung, rechts die Knöpfe des Blatts (children). Auf der Tafel schwebt
  // das Gleiche über der Fläche, darum hat sie eine eigene.
  let { name, kannZurueck, kannVor, zurueck, vor, hilfe = null, children } = $props();
</script>

<div class="oben" role="toolbar" aria-label={name}>
  <button class="klein-knopf" disabled={!kannZurueck} onclick={zurueck} title="Strg+Z">Rückgängig</button>
  <button class="klein-knopf" disabled={!kannVor} onclick={vor} title="Strg+Y">Wiederholen</button>
  {#if hilfe}<button class="klein-knopf" onclick={hilfe}>Bedienung</button>{/if}
  <span class="luecke"></span>
  {@render children()}
</div>

<style>
  .oben{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:8px 14px;background:#fff;border-bottom:1px solid var(--n-rand)}
  .oben :global(.knopf),.oben :global(.knopf-2){padding:6px 13px;font-size:var(--fs-sm)}
  .luecke{flex:1}
  .klein-knopf{font:inherit;font-size:var(--fs-sm);color:var(--n-text);border:0;background:none;border-radius:6px;padding:6px 10px;cursor:pointer}
  .klein-knopf:hover:not(:disabled){background:var(--n-flaeche-2)}
  .klein-knopf:disabled{color:var(--n-muted);opacity:.65;cursor:default}
</style>
