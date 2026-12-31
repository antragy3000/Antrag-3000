<script>
  // Winziges Abbild einer Tafel für die Projektübersicht (nur Kästen, kein Text).
  import { FARBEN, STRICHFARBEN } from "./tafel.js";
  let { v } = $props();
</script>

<svg viewBox="0 0 {v.b} {v.h}" aria-hidden="true">
  {#each v.k as [art, x, y, b, h, f], i (i)}
    {#if art === "rahmen"}<rect class="rahmen" {x} {y} width={b} height={h} rx="2" />
    {:else if art === "kreis"}<ellipse class="form" cx={x + b / 2} cy={y + h / 2} rx={b / 2} ry={h / 2} fill={FARBEN[f]?.[1]} />
    {:else if art === "raute"}<path class="form" d="M{x + b / 2} {y}L{x + b} {y + h / 2}L{x + b / 2} {y + h}L{x} {y + h / 2}z" fill={FARBEN[f]?.[1]} />
    {:else if art === "bild"}<rect {x} {y} width={b} height={h} fill="#9fb4bb" /><path d="M{x} {y + h}L{x + b * 0.35} {y + h * 0.45}L{x + b * 0.6} {y + h * 0.75}L{x + b * 0.75} {y + h * 0.6}L{x + b} {y + h}z" fill="#6f8a94" />
    {:else if art === "farbe"}<rect {x} {y} width={b} height={h} fill={f} />
    {:else if art === "text"}<rect {x} y={y + h * 0.3} width={b * 0.7} height={Math.max(1, h * 0.4)} fill="var(--n-text-2)" />
    {:else if art === "strich"}<path d="M{x} {y + h * 0.6}Q{x + b * 0.3} {y} {x + b / 2} {y + h / 2}T{x + b} {y + h * 0.4}" fill="none" stroke={STRICHFARBEN[f]?.[1]} stroke-width="1.5" />
    {:else}<rect class={art === "rechteck" ? "form" : "zettel"} {x} {y} width={b} height={h} fill={FARBEN[f]?.[1]} />{/if}
  {/each}
</svg>

<style>
  svg{width:100%;height:100%;display:block;background:#f3f7f6}
  .rahmen{fill:#fff;stroke:var(--n-muted);stroke-width:.7}
  .form{stroke:var(--n-text-2);stroke-width:.7}
  .zettel{stroke:rgb(18 58 94/.25);stroke-width:.5}
</style>
