<script>
  // Kopfleiste aller performing-soft-Programme (Vorbild: Antrag 3000).
  //
  // Links das Logo und die Organisation (als „auswahl“ hereingereicht, damit
  // jedes Programm seine eigene Auswahl zeigen kann), rechts die Verbindung
  // und „Sperren“. WARUM überall gleich: Wer zwischen den Programmen wechselt,
  // findet Organisation und Sperren immer an derselben Stelle.
  //
  // zeichen     = Bild des Programm-Zeichens
  // name        = erster Teil des Namens („Dispo“), dahinter steht „3000“
  // auswahl     = Snippet, z. B. <OrgAuswahl …/>
  // verbindung  = { klasse: "gruen"|"blau"|"orange"|"rot"|"grau", kurz, text } oder null
  // sperren     = Funktion; null = gerade nicht möglich (dann mit sperrenHinweis)
  import Symbol from "./Symbol.svelte";

  let { zeichen, name, auswahl = null, verbindung = null, sperren = null, sperrenHinweis = "" } = $props();
</script>

<header class="ps-kopf">
  <div class="ps-logo">
    <img class="ps-marke" src={zeichen} alt="" />
    <span class="ps-wort">{name} <span class="ps-zahl">3000</span></span>
  </div>
  {#if auswahl}<div class="ps-auswahl">{@render auswahl()}</div>{/if}
  <div class="ps-rechts">
    {#if verbindung}
      <span class="ps-verbindung" title={verbindung.text || undefined}>
        <span class="ps-punkt {verbindung.klasse}" aria-hidden="true"></span>
        <span class="ps-kurz">{verbindung.kurz}</span>{#if verbindung.text}<span class="ps-vorlesen">: {verbindung.text}</span>{/if}
      </span>
    {/if}
    <button class="ps-sperren" onclick={() => sperren?.()} disabled={!sperren} title={!sperren && sperrenHinweis ? sperrenHinweis : undefined}>
      <Symbol name="sperren" />Sperren
      {#if !sperren && sperrenHinweis}<span class="ps-vorlesen"> – {sperrenHinweis}</span>{/if}
    </button>
  </div>
</header>

<style>
  /* Unter allen Fenstern (Schleier ab z-index 10), über dem Inhalt. */
  .ps-kopf{position:relative;z-index:5;flex:none;display:flex;align-items:center;gap:14px;height:52px;box-sizing:border-box;padding:0 12px 0 14px;background:var(--weiss, var(--n-weiss));border-bottom:1px solid var(--rand, var(--n-rand))}
  .ps-logo{display:flex;align-items:center;gap:8px;flex:none}
  .ps-marke{width:26px;height:26px;display:block}
  .ps-wort{font-family:var(--schrift-serif);font-size:1.1rem;letter-spacing:-.01em;color:var(--text, var(--n-text));white-space:nowrap}
  .ps-zahl{color:var(--prog-akzent)}
  .ps-auswahl{min-width:0}
  .ps-rechts{display:flex;align-items:center;gap:6px;margin-left:auto;flex:none}
  /* Verbindung als Wort, nicht nur als Farbpunkt. */
  .ps-verbindung{display:flex;align-items:center;gap:7px;padding:0 8px;font-size:var(--fs-sm);color:var(--text-muted, var(--n-muted));white-space:nowrap;cursor:default}
  .ps-punkt{width:8px;height:8px;border-radius:50%;flex:none;background:var(--n-muted)}
  .ps-punkt.gruen{background:var(--sig-erfolg)}
  .ps-punkt.blau{background:var(--marke-blau)}
  .ps-punkt.orange{background:#f08c00}
  .ps-punkt.rot{background:var(--sig-gefahr)}
  .ps-sperren{display:flex;align-items:center;gap:6px;margin:0;padding:6px 12px;font:inherit;font-size:var(--fs-sm);font-weight:500;color:var(--text, var(--n-text));background:var(--weiss, var(--n-weiss));border:1px solid var(--rand, var(--n-rand));border-radius:var(--radius);cursor:pointer}
  .ps-sperren:hover:not(:disabled){background:var(--flaeche-2, var(--n-flaeche-2))}
  .ps-sperren:disabled{color:var(--text-muted, var(--n-muted));cursor:default}
  .ps-vorlesen{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  /* Schmales Fenster (800 px): nur der Punkt, das Wort steht im Tooltip und für Vorleseprogramme. */
  @media (max-width:900px){.ps-kurz{display:none}}
</style>
