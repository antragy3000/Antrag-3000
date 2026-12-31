<!-- Hinweis auf einem Blatt, wenn Karten darauf nicht gezeigt werden können (blattinhalt.js, `unlesbar`).
     WARUM: Sie bleiben gespeichert. Ohne Hinweis hielte man sie für gelöscht. -->
<script>
  let { anzahl } = $props();
</script>

<p class="unlesbar" role="status" hidden={!anzahl}>
  {#if anzahl}{anzahl === 1 ? "Eine Karte lässt" : `${anzahl} Karten lassen`} sich nicht anzeigen: beschädigt oder aus einer neueren Version. Gelöscht ist nichts.{/if}
</p>

<style>
  .unlesbar{position:absolute;left:12px;bottom:12px;max-width:min(420px,calc(100% - 24px));margin:0;padding:8px 12px;border:1px solid var(--n-rand-2);border-radius:8px;background:var(--n-flaeche);color:var(--n-text);font-size:var(--fs-sm);pointer-events:none;z-index:4}
  .unlesbar[hidden]{display:none}
</style>
