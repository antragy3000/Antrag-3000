<script>
  // Organisations-Auswahl für die Kopfleiste (aus Dispo 3000 und Brainstorm
  // 3000 zusammengeführt).
  //
  // Ein Knopf klappt die Liste auf (aria-expanded, wie ein Aufklapp-Menü).
  // Offene Organisationen wechselt man mit einem Klick; gesperrte (mit eigenem
  // Passwort) tragen ein Schloss und öffnen das Passwort-Fenster.
  // Escape oder Fokus außerhalb klappt die Liste wieder zu.
  //
  // liste      = [{ id, name, aktiv, offen }]
  // passwort   = optional: dritter Menüpunkt (Brainstorm: Passwort ist freiwillig)
  // schutz     = hat die aktive Organisation ein Passwort? (nur mit passwort)
  import Symbol from "./Symbol.svelte";

  let { liste, wechseln, oeffnen, neu, bearbeiten, passwort = null, schutz = true } = $props();

  let offen = $state(false);
  let knopf = $state(null);
  let aktiv = $derived(liste.find((e) => e.aktiv));

  function zu(fokus = false) {
    offen = false;
    if (fokus) knopf?.focus();
  }
  // Fokus zurück auf den Knopf, damit er nach einem Fenster hierher zurückkehrt.
  function waehle(fn) {
    zu(true);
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

<svelte:window onclick={(e) => offen && !e.target.closest?.(".ps-org-wahl") && zu()} />

<div class="ps-org-wahl" onkeydown={taste} onfocusout={fokusRaus} role="presentation">
  <button
    bind:this={knopf}
    class="ps-org"
    aria-label={`Organisation: ${aktiv?.name ?? ""} – wechseln oder hinzufügen`}
    aria-expanded={offen}
    aria-controls="ps-org-liste"
    onclick={() => (offen = !offen)}
  >
    <span class="ps-org-name">{aktiv?.name}</span><span class="ps-pfeil" aria-hidden="true">{offen ? "▴" : "▾"}</span>
  </button>
  {#if offen}
    <div class="ps-liste" id="ps-org-liste">
      <p class="ps-titel" aria-hidden="true">Organisationen</p>
      <ul>
        {#each liste as e (e.id)}
          <li>
            {#if e.aktiv}
              <span class="ps-eintrag an" aria-current="true"><span class="ps-vorn" aria-hidden="true">✓</span>{e.name}</span>
            {:else if e.offen}
              <button class="ps-eintrag" onclick={() => waehle(() => wechseln(e.id))}><span class="ps-vorn"></span>{e.name}</button>
            {:else}
              <button class="ps-eintrag" aria-label={`${e.name} – gesperrt, mit eigenem Passwort öffnen`} onclick={() => waehle(() => oeffnen(e))}>
                <span class="ps-vorn"><Symbol name="sperren" /></span>{e.name}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      <div class="ps-aktionen">
        <button class="ps-eintrag" onclick={() => waehle(neu)}>+ Organisation hinzufügen …</button>
        <button class="ps-eintrag" onclick={() => waehle(bearbeiten)}>„{aktiv?.name}“ umbenennen oder entfernen …</button>
        {#if passwort}
          <button class="ps-eintrag" onclick={() => waehle(passwort)}>{schutz ? "Passwort ändern oder abschalten …" : "Mit Passwort schützen …"}</button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .ps-org-wahl{position:relative}
  .ps-org{display:flex;align-items:center;gap:6px;max-width:340px;margin:0;padding:6px 10px;font:inherit;font-weight:600;color:var(--text, var(--n-text));background:none;border:1px solid transparent;border-radius:var(--radius);cursor:pointer}
  .ps-org:hover,.ps-org[aria-expanded="true"]{border-color:var(--rand, var(--n-rand));background:var(--flaeche, var(--n-flaeche))}
  .ps-org-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ps-pfeil{color:var(--prog-dunkel);flex:none;font-weight:400}
  .ps-liste{position:absolute;left:0;top:calc(100% + 4px);min-width:280px;max-width:380px;background:var(--weiss, var(--n-weiss));border:1px solid var(--rand, var(--n-rand));border-radius:var(--radius);box-shadow:var(--schatten-2);z-index:20;padding:4px;max-height:70vh;overflow:auto}
  .ps-titel{margin:4px 8px 2px;font-size:var(--fs-xs);font-weight:600;color:var(--text-muted, var(--n-muted))}
  ul{list-style:none;margin:0;padding:0}
  .ps-eintrag{display:flex;gap:6px;align-items:center;width:100%;text-align:left;font:inherit;font-size:var(--fs-sm);background:none;border:0;border-radius:var(--radius);padding:7px 8px;color:var(--text, var(--n-text));cursor:pointer;overflow-wrap:anywhere}
  button.ps-eintrag:hover{background:var(--flaeche-2, var(--n-flaeche-2))}
  .ps-eintrag.an{font-weight:600;color:var(--prog-dunkel);cursor:default}
  .ps-vorn{display:inline-flex;width:18px;flex:none}
  .ps-aktionen{border-top:1px solid var(--rand, var(--n-rand));margin-top:4px;padding-top:4px}
  .ps-aktionen .ps-eintrag{color:var(--prog-dunkel)}
</style>
