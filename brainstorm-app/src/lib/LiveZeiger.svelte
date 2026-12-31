<script>
  // Mauszeiger der anderen auf der Tafel. Liegt über der Fläche und fängt keine Klicks ab.
  let { leute, sicht } = $props();
</script>

<div class="zeiger-lage" aria-hidden="true">
  {#each leute.filter((p) => p.zeiger?.x !== undefined) as p (p.nr)}
    <div class="z" style="--f:{p.farbe};transform:translate({p.zeiger.x * sicht.z + sicht.x}px,{p.zeiger.y * sicht.z + sicht.y}px)">
      <svg width="18" height="20" viewBox="0 0 18 20"><path d="M2 1.5 15.5 11 9 12.2 5.6 18z" /></svg><span>{p.name}</span>
    </div>
  {/each}
</div>

<style>
  .zeiger-lage{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:5}
  .z{position:absolute;left:-2px;top:-1px;transition:transform .09s linear}
  svg{display:block;fill:var(--f);stroke:#fff;stroke-width:1.5}
  span{position:absolute;left:15px;top:15px;padding:1px 7px;border-radius:9px;background:var(--f);color:#fff;font-size:var(--fs-xs);font-weight:600;white-space:nowrap}
  @media (prefers-reduced-motion:reduce){.z{transition:none}}
</style>
