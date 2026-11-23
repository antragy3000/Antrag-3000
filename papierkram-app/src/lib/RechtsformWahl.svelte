<script>
  // Drei Karten zur Wahl der Rechtsform (Selbständig / Verein / Gruppe).
  import { RECHTSFORMEN } from "./buchhaltung.js";
  let { wert = $bindable("person") } = $props();
</script>

<div class="wahl" role="radiogroup" aria-label="Rechtsform">
  {#each Object.entries(RECHTSFORMEN) as [k, r]}
    <button type="button" role="radio" aria-checked={wert === k} aria-label={r.titel} class:an={wert === k} onclick={() => (wert = k)}>
      <b>{r.titel}</b><span>{r.text}</span>
    </button>
  {/each}
</div>

<style>
  .wahl{display:grid;gap:8px;margin-bottom:12px}
  button{display:block;text-align:left;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:9px 12px;font:inherit;cursor:pointer;color:var(--n-text)}
  button b{display:block}
  button span{font-size:var(--fs-sm);color:var(--n-muted)}
  button.an{border-color:var(--marke-violett);background:var(--marke-violett-tint);box-shadow:0 0 0 1px var(--marke-violett)}
</style>
