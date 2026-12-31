<script>
  // Die kleine Zahl „hier wartet etwas“ – überall gleich, damit man sie am Ziel
  // wiedererkennt (Seitenleiste, Überschrift des Abschnitts).
  // text = dasselbe in Worten fürs Vorleseprogramm; weglassen, wenn der Knopf
  // drumherum es schon sagt.
  let { zahl, text = "" } = $props();
</script>

{#if text}<span class="ps-zahl" aria-hidden="true">{zahl}</span><span class="ps-vorlesen">, {text}</span>{:else}<span class="ps-zahl">{zahl}</span>{/if}

<style>
  .ps-zahl{display:inline-block;box-sizing:border-box;min-width:20px;padding:1px 6px;border-radius:10px;text-align:center;font-size:var(--fs-xs);font-weight:600;line-height:normal;background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border:1px solid var(--sig-warnung-rand)}
  .ps-vorlesen{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
