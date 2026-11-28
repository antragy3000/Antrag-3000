<script>
  // Organisations-Auswahl oben in der Seitenleiste.
  //
  // Ein Knopf klappt die Liste auf (aria-expanded, wie ein Aufklapp-Menü).
  // Offene Organisationen wechselt man mit einem Klick; gesperrte (mit eigenem
  // Passwort) tragen ein Schloss und öffnen das Passwort-Fenster.
  // Escape oder Fokus außerhalb klappt die Liste wieder zu.
  let { liste, wechseln, oeffnen, neu, bearbeiten } = $props();

  let offen = $state(false);
  let knopf = $state(null);
  let aktiv = $derived(liste.find((e) => e.aktiv));

  function zu(fokus = false) {
    offen = false;
    if (fokus) knopf?.focus();
  }
  function waehle(fn) {
    zu();
    fn();
  }
  function taste(e) {
    if (e.key === "Escape" && offen) {
      e.stopPropagation();
      zu(true);
    }
  }
  // Fokus verlässt die Auswahl (Tab weiter, Klick daneben) -> zuklappen.
  function fokusRaus(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) offen = false;
  }
</script>

<svelte:window onclick={(e) => offen && !e.target.closest?.(".org-wahl") && zu()} />

<div class="org-wahl" onkeydown={taste} onfocusout={fokusRaus} role="presentation">
  <button
    bind:this={knopf}
    class="org"
    aria-label={`Organisation: ${aktiv?.name ?? ""} – wechseln oder hinzufügen`}
    aria-expanded={offen}
    aria-controls="org-liste"
    onclick={() => (offen = !offen)}
  >
    <span class="art">Organisation</span>
    <span class="name"><b>{aktiv?.name}</b><span class="pfeil" aria-hidden="true">{offen ? "▴" : "▾"}</span></span>
  </button>
  {#if offen}
    <div class="liste" id="org-liste">
      <ul>
        {#each liste as e (e.id)}
          <li>
            {#if e.aktiv}
              <span class="eintrag an" aria-current="true"><span aria-hidden="true">✓</span> {e.name}</span>
            {:else if e.offen}
              <button class="eintrag" onclick={() => waehle(() => wechseln(e.id))}><span class="platz" aria-hidden="true"></span> {e.name}</button>
            {:else}
              <button class="eintrag" aria-label={`${e.name} – gesperrt, mit eigenem Passwort öffnen`} onclick={() => waehle(() => oeffnen(e))}>
                <span aria-hidden="true">🔒</span> {e.name}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      <div class="aktionen">
        <button class="eintrag" onclick={() => waehle(neu)}>+ Organisation hinzufügen</button>
        <button class="eintrag" onclick={() => waehle(bearbeiten)}>„{aktiv?.name}“ umbenennen oder entfernen …</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .org-wahl{position:relative}
  .org{width:100%;text-align:left;font:inherit;cursor:pointer;background:var(--marke-beere-tint);border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px;color:var(--n-text)}
  .org:hover{border-color:var(--marke-beere)}
  .art{display:block;font-size:var(--fs-xs);color:var(--marke-beere-dunkel);text-transform:uppercase;font-weight:600;letter-spacing:.04em}
  .name{display:flex;justify-content:space-between;gap:6px;align-items:baseline}
  .name b{overflow-wrap:anywhere}
  .pfeil{color:var(--marke-beere-dunkel);flex:none}
  .liste{position:absolute;left:0;right:0;top:calc(100% + 4px);background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);box-shadow:var(--schatten-2);z-index:20;padding:4px}
  ul{list-style:none;margin:0;padding:0}
  .eintrag{display:flex;gap:6px;align-items:baseline;width:100%;text-align:left;font:inherit;font-size:var(--fs-sm);background:none;border:0;border-radius:var(--radius);padding:7px 8px;color:var(--n-text);cursor:pointer;overflow-wrap:anywhere}
  button.eintrag:hover{background:var(--n-flaeche-2)}
  .eintrag.an{font-weight:600;color:var(--marke-beere-dunkel);cursor:default}
  .platz{display:inline-block;width:.8em}
  .aktionen{border-top:1px solid var(--n-rand);margin-top:4px;padding-top:4px}
  .aktionen .eintrag{color:var(--marke-beere-dunkel)}
</style>
