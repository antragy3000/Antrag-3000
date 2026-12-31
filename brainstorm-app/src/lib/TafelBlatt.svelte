<script>
  // Die Tafel zum Festhalten (B5b): alle Karten in voller Größe, ohne
  // Auswahl und Griffe, genau so wie auf dem Bildschirm (dieselbe Karte.svelte).
  // Erst wird ungefähr gelegt, dann der wirkliche Platz gemessen – Zettel
  // wachsen mit ihrem Text, Rahmen haben ihren Namen darüber. Danach steht
  // data-fertig am Blatt (Festhalten.svelte wartet darauf).
  import { tick } from "svelte";
  import Karte from "./Karte.svelte";
  import { grenzen, kante } from "./geometrie.js";

  // karten: die festzuhaltenden Karten (unterste zuerst), pfeile: [{id, von, nach}]
  // nachweise: Map Kennung -> {nr} für die kleinen Nummern an den Bildern
  let { karten, pfeile, bildAdresse, nachweise } = $props();

  const RAND = 24;
  const g0 = grenzen(karten) ?? { x: 0, y: 0, b: 400, h: 200 };
  // Erst großzügig, damit nichts abgeschnitten gemessen wird.
  let lage = $state({ x: g0.x - 200, y: g0.y - 200, b: g0.b + 400, h: g0.h + 400 });
  let fertig = $state(false);
  let blatt = $state(null);

  const je = new Map(karten.map((k) => [k.id, k]));
  const linien = pfeile.filter((p) => je.has(p.von) && je.has(p.nach)).map((p) => ({ id: p.id, d: kante(je.get(p.von), je.get(p.nach)) }));
  const rahmen = karten.filter((k) => k.art === "rahmen"), uebrige = karten.filter((k) => k.art !== "rahmen");

  $effect(() => {
    if (!blatt) return;
    (async () => {
      await document.fonts.ready;
      await tick();
      const b0 = blatt.getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const el of blatt.querySelectorAll(".welt *:not(svg.linien)")) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
      }
      if (x0 === Infinity) ({ x: x0, y: y0 } = { x: b0.left, y: b0.top }), (x1 = x0 + 400), (y1 = y0 + 200);
      // Bildschirm-Punkte -> Tafel-Punkte (das Blatt beginnt bei lage.x, lage.y)
      const wx = (v) => v - b0.left + lage.x, wy = (v) => v - b0.top + lage.y;
      lage = { x: Math.floor(wx(x0)) - RAND, y: Math.floor(wy(y0)) - RAND, b: Math.ceil(x1 - x0) + 2 * RAND, h: Math.ceil(y1 - y0) + 2 * RAND };
      await tick();
      fertig = true;
    })();
  });
</script>

<div class="tafel-blatt" bind:this={blatt} style="width:{lage.b}px;height:{lage.h}px" data-fertig={fertig ? "" : undefined}>
  <div class="welt" style="transform:translate({-lage.x}px,{-lage.y}px)">
    {#each rahmen as k (k.id)}<Karte {k} {bildAdresse} />{/each}
    <svg class="linien" aria-hidden="true">
      <defs><marker id="spitze-ausgabe" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker></defs>
      {#each linien as p (p.id)}<path class="linie" d={p.d} marker-end="url(#spitze-ausgabe)" />{/each}
    </svg>
    {#each uebrige as k (k.id)}<Karte {k} {bildAdresse} />{/each}
    {#each uebrige.filter((k) => nachweise.has(k.id)) as k (k.id)}
      <span class="nr" style="left:{k.x + 6}px;top:{k.y + 6}px">{nachweise.get(k.id).nr}</span>
    {/each}
  </div>
</div>

<style>
  .tafel-blatt{position:relative;overflow:hidden;background:#fff}
  .welt{position:absolute;left:0;top:0;--z:1}
  .linien{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible}
  .linie{fill:none;stroke:var(--n-text-2);stroke-width:3}
  marker path{fill:var(--n-text-2)}
  .nr{position:absolute;min-width:22px;height:22px;padding:0 5px;border-radius:11px;background:#fff;color:var(--n-text);font-size:13px;font-weight:700;line-height:22px;text-align:center;box-shadow:0 0 0 1px var(--n-text-2)}
</style>
