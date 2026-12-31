<script>
  // Status-Leiste der Antrags-Seite. Zeigt den EINEN gespeicherten Status
  // als Weg (in Bearbeitung → abgeschickt → Entscheidung). Die Kette selbst
  // ist fest (CLAUDE.md); die Leiste ist nur eine Ansicht davon – es gibt
  // keine Historie und keine Daten je Schritt. Geändert wird über das Menü
  // „Status ändern". „anderer Status" ersetzt den Weg durch den freien Text.
  import { ANTRAG_STATUS, ANTRAG_STANDARD } from "$lib/status";

  let {
    antrag,
    aendern,
    // Nach einer Zusage: ein Zusatz-Schritt „Abrechnung" (Verweis, kein Status).
    zuAbrechnung = null,
  } = $props();

  let status = $derived(antrag?.status ?? ANTRAG_STANDARD);
  let menuOffen = $state(false);
  /** @type {HTMLElement | null} */
  let huelle = $state(null);

  // Schritt-Zustand: "fertig" | "jetzt" | "" (noch nicht erreicht)
  let schritt1 = $derived(status === "in_bearbeitung" ? "jetzt" : "fertig");
  let schritt2 = $derived(status === "abgeschickt" ? "jetzt" : status === "in_bearbeitung" ? "" : "fertig");
  let entscheidung = $derived(
    status === "zusage"
      ? { klasse: "fertig", text: "Zusage erhalten" }
      : status === "absage"
        ? { klasse: "rot", text: "Absage erhalten" }
        : status === "nachbessern"
          ? { klasse: "gelb", text: "muss nachgebessert werden" }
          : { klasse: "", text: "Entscheidung" }
  );

  /** @param {string} key */
  function setzen(key) {
    menuOffen = false;
    if (key === status) return;
    antrag.status = key;
    aendern();
  }

  /** @param {MouseEvent} e */
  function aussenKlick(e) {
    if (menuOffen && huelle && !huelle.contains(/** @type {Node} */ (e.target))) menuOffen = false;
  }
  /** @param {KeyboardEvent} e */
  function taste(e) {
    if (menuOffen && e.key === "Escape") menuOffen = false;
  }
</script>

<svelte:window onclick={aussenKlick} onkeydown={taste} />

<div class="weg" aria-label="Stand des Antrags">
  {#if status === "anderer"}
    <label class="eigen">
      <span>Eigener Status:</span>
      <input
        type="text"
        placeholder="Status frei beschriften …"
        bind:value={antrag.statusFrei}
        onchange={aendern}
      />
    </label>
  {:else}
    <ol>
      <li class={schritt1} aria-current={schritt1 === "jetzt" ? "step" : undefined}>
        <span class="punkt" aria-hidden="true">{#if schritt1 === "fertig"}✓{/if}</span>in Bearbeitung
      </li>
      <li class={schritt2} aria-current={schritt2 === "jetzt" ? "step" : undefined}>
        <span class="punkt" aria-hidden="true">{#if schritt2 === "fertig"}✓{/if}</span>abgeschickt
      </li>
      <li class={entscheidung.klasse} aria-current={entscheidung.klasse && status !== "zusage" ? "step" : undefined}>
        <span class="punkt" aria-hidden="true">{#if status === "zusage"}✓{/if}</span>{entscheidung.text}
      </li>
      {#if status === "zusage" && zuAbrechnung}
        <li class="jetzt danach" aria-current="step">
          <span class="punkt" aria-hidden="true"></span>
          <button type="button" class="weg-link" onclick={zuAbrechnung}>Abrechnung</button>
        </li>
      {/if}
    </ol>
  {/if}

  <div class="menu-huelle" bind:this={huelle}>
    <button
      type="button"
      class="aendern"
      aria-haspopup="true"
      aria-expanded={menuOffen}
      onclick={() => (menuOffen = !menuOffen)}
    >
      Status ändern ▾
    </button>
    {#if menuOffen}
      <div class="menu" role="menu">
        {#each ANTRAG_STATUS as s (s.key)}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={s.key === status}
            class:aktiv={s.key === status}
            onclick={() => setzen(s.key)}
          >
            <span class="haken" aria-hidden="true">{s.key === status ? "✓" : ""}</span>{s.key === "anderer" ? "anderer Status (frei beschriften)" : s.label}
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .weg {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
    margin: 0 0 16px;
    padding: 9px 12px;
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 12px;
    box-shadow: var(--schatten-1);
  }
  ol {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    row-gap: 6px;
    flex: 1 1 0;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.88rem;
    color: var(--text-muted);
    white-space: nowrap;
  }
  li + li::before {
    content: "";
    width: 18px;
    height: 2px;
    margin: 0 8px;
    background: var(--rand);
    flex: none;
  }
  li.fertig + li::before {
    background: var(--akzent-hell);
  }
  .punkt {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    flex: none;
    box-sizing: border-box;
    border: 2px solid var(--rand);
    border-radius: 50%;
    background: var(--weiss);
    font-size: 0.7rem;
    font-weight: 700;
    line-height: 1;
  }
  li.fertig {
    color: var(--text-2);
  }
  li.fertig .punkt {
    background: var(--akzent);
    border-color: var(--akzent);
    color: var(--auf-farbe, #fff);
  }
  li.jetzt {
    color: var(--akzent-text);
    font-weight: 600;
  }
  li.jetzt .punkt,
  li.gelb .punkt,
  li.rot .punkt {
    box-shadow: 0 0 0 3px var(--akzent-bg);
  }
  li.jetzt .punkt {
    border-color: var(--akzent);
  }
  li.jetzt .punkt::after,
  li.gelb .punkt::after,
  li.rot .punkt::after {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
  }
  li.gelb {
    color: var(--warnung-text);
    font-weight: 600;
  }
  li.gelb .punkt {
    border-color: var(--warnung-text);
    box-shadow: 0 0 0 3px var(--warnung-bg);
  }
  li.rot {
    color: var(--gefahr-text);
    font-weight: 600;
  }
  li.rot .punkt {
    border-color: var(--gefahr-text);
    box-shadow: 0 0 0 3px var(--gefahr-bg);
  }
  li.danach {
    font-weight: 400;
  }
  .weg-link {
    width: auto;
    margin: 0;
    padding: 0;
    font: inherit;
    color: var(--akzent-text);
    background: none;
    border: 0;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .eigen {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 260px;
    min-width: 0;
    font-size: 0.9rem;
    color: var(--text-2);
  }
  .eigen input {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 5px 8px;
    font-weight: 600;
  }
  .menu-huelle {
    position: relative;
    margin-left: auto;
    flex: none;
  }
  .aendern {
    width: auto;
    margin: 0;
    padding: 5px 11px;
    font-size: 0.86rem;
    font-weight: 500;
    color: var(--text);
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
  }
  .aendern:hover {
    background: var(--flaeche-2b);
  }
  .menu {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    z-index: 6;
    display: flex;
    flex-direction: column;
    min-width: 250px;
    padding: 4px;
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 10px;
    box-shadow: var(--schatten-2);
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    margin: 0;
    padding: 7px 10px;
    font-size: 0.9rem;
    text-align: left;
    color: var(--text);
    background: none;
    border: 0;
    border-radius: 6px;
    cursor: pointer;
  }
  .menu button:hover {
    background: var(--flaeche-2b);
  }
  .menu button.aktiv {
    font-weight: 600;
    color: var(--akzent-text);
  }
  .haken {
    width: 14px;
    flex: none;
  }
</style>
