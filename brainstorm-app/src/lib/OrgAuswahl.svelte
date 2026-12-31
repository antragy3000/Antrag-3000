<script>
  // Organisations-Auswahl oben in der Seitenleiste (wie in Dispo 3000).
  // Offene wechselt man mit einem Klick; gesperrte (mit eigenem Passwort)
  // tragen ein Schloss. Ein Klick fragt nach dem Passwort, außer es ist gemerkt.
  // Escape oder Fokus außerhalb klappt die Liste wieder zu.
  import Symbol from "./Symbol.svelte";

  let { liste, schutz, wechseln, oeffnen, neu, bearbeiten, passwort } = $props();

  let offen = $state(false);
  let knopf = $state(null);
  let aktiv = $derived(liste.find((e) => e.aktiv));

  function waehle(fn) {
    offen = false;
    knopf?.focus(); // damit der Fokus nach einem Fenster hierher zurückkehrt
    fn();
  }
  function taste(e) {
    if (e.key !== "Escape" || !offen) return;
    e.stopPropagation();
    offen = false;
    knopf?.focus();
  }
  // Fokus verlässt die Auswahl (Tab weiter, Klick daneben) -> zuklappen.
  function fokusRaus(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) offen = false;
  }
</script>

<svelte:window onclick={(e) => offen && !e.target.closest?.(".org-wahl") && (offen = false)} />

<div class="org-wahl" onkeydown={taste} onfocusout={fokusRaus} role="presentation">
  <button
    bind:this={knopf}
    class="org"
    aria-label={`Organisation: ${aktiv?.name ?? ""}, wechseln oder hinzufügen`}
    aria-expanded={offen}
    aria-controls="org-liste"
    onclick={() => (offen = !offen)}
  >
    <b>{aktiv?.name}</b><span aria-hidden="true">{offen ? "▴" : "▾"}</span>
  </button>
  {#if offen}
    <div class="liste" id="org-liste">
      <ul>
        {#each liste as e (e.id)}
          <li>
            {#if e.aktiv}
              <span class="eintrag an" aria-current="true"><span class="vorn" aria-hidden="true">✓</span>{e.name}</span>
            {:else if e.offen}
              <button class="eintrag" onclick={() => waehle(() => wechseln(e.id))}><span class="vorn"></span>{e.name}</button>
            {:else}
              <button class="eintrag" aria-label={`${e.name}, gesperrt, öffnen`} onclick={() => waehle(() => oeffnen(e))}>
                <span class="vorn"><Symbol name="schloss" /></span>{e.name}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      <div class="aktionen">
        <button class="eintrag" onclick={() => waehle(neu)}>Organisation hinzufügen …</button>
        <button class="eintrag" onclick={() => waehle(bearbeiten)}>„{aktiv?.name}“ umbenennen oder entfernen …</button>
        <button class="eintrag" onclick={() => waehle(passwort)}>{schutz ? "Passwort ändern oder abschalten …" : "Mit Passwort schützen …"}</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .org-wahl{position:relative}
  .org{display:flex;justify-content:space-between;align-items:baseline;gap:8px;width:100%;text-align:left;font:inherit;cursor:pointer;background:#fff;border:1px solid var(--n-muted);border-radius:var(--radius);padding:8px 10px;color:var(--n-text)}
  .org:hover{border-color:var(--marke-ziegel)}
  .org b{font-weight:600;overflow-wrap:anywhere}
  .liste{position:absolute;left:0;right:0;top:calc(100% + 4px);background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);box-shadow:var(--schatten-2);z-index:20;padding:4px;max-height:70vh;overflow:auto}
  ul{list-style:none;margin:0;padding:0}
  .eintrag{display:flex;gap:6px;align-items:baseline;width:100%;text-align:left;font:inherit;font-size:var(--fs-sm);background:none;border:0;border-radius:var(--radius);padding:7px 8px;color:var(--n-text);cursor:pointer;overflow-wrap:anywhere}
  button.eintrag:hover{background:var(--n-flaeche-2)}
  .eintrag.an{font-weight:600;color:var(--marke-ziegel-dunkel);cursor:default}
  .vorn{width:14px;flex:none}
  .vorn :global(svg){width:13px;height:13px;vertical-align:-2px}
  .aktionen{border-top:1px solid var(--n-rand);margin-top:4px;padding-top:4px}
  .aktionen .eintrag{color:var(--marke-ziegel-dunkel)}
</style>
