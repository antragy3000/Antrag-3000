<script>
  // Ein geöffnetes Projekt: oben Name und Blätter als Reiter (Entscheidung
  // M2b), darunter das Blatt. Der Zeitplan (B4) fehlt noch.
  import { tick } from "svelte";
  import Symbol from "./Symbol.svelte";
  import Tafel from "./Tafel.svelte";
  import Moodboard from "./Moodboard.svelte";
  import { grenzen } from "./geometrie.js";

  // tafelHolen(blatt) -> offene Tafel oder offenes Moodboard; wirft, wenn es sich nicht lesen lässt
  let { projekt, tafelHolen, bilder, zurueck, bearbeiten, blattDazu, blattBearbeiten, blattId = $bindable() } = $props();
  let blatt = $derived(projekt.blaetter.find((b) => b.id === blattId) ?? projekt.blaetter[0]);
  let titel = $state(null);

  function oeffnen(b) {
    try {
      return { eintrag: tafelHolen(b) };
    } catch (e) {
      return { fehler: e?.message ?? String(e) };
    }
  }

  const BALD = { zeitplan: "Hier kommen Phasen, Termine und Varianten hin." };

  // Vom Moodboard auf eine Tafel: rechts neben alles andere legen und hingehen.
  let tafeln = $derived(projekt.blaetter.filter((b) => b.art === "tafel"));
  /** -> Fehlertext oder "" */
  function aufTafel(id, { art, ...karte }) {
    const { eintrag, fehler } = oeffnen(tafeln.find((b) => b.id === id));
    if (fehler) return "Diese Tafel lässt sich nicht lesen.";
    const g = grenzen(eintrag.doc.karten());
    eintrag.hin = eintrag.doc.anlegen(art, g ? g.x + g.b + 60 : 0, g ? g.y : 0, karte);
    blattId = id;
    return "";
  }

  async function gehe(id) {
    blattId = id;
    await tick();
    titel?.focus(); // Vorleseprogramme hören so, wo man jetzt ist
  }
</script>

<div class="zeile">
  <button class="knopf-2" onclick={zurueck}>‹ Alle Projekte</button>
  <div class="wer">
    <strong>{projekt.name}</strong>
    <span class="ort"><Symbol name="schloss" />{projekt.archiviert ? "im Archiv, " : ""}nur auf diesem Computer</span>
  </div>
  <button class="knopf-2" onclick={bearbeiten}>Projekt bearbeiten …</button>
</div>
<nav aria-label="Blätter des Projekts">
  <ul>
    {#each projekt.blaetter as b (b.id)}
      <li>
        <button class="reiter" aria-current={b.id === blatt?.id ? "page" : undefined} onclick={() => gehe(b.id)}><Symbol name={b.art} />{b.name}</button>
        {#if b.id === blatt?.id}<button class="mehr" aria-label={`Blatt „${b.name}“ umbenennen oder löschen`} title="Umbenennen oder löschen" onclick={() => blattBearbeiten(b)}><Symbol name="mehr" /></button>{/if}
      </li>
    {/each}
    <li><button class="reiter" onclick={blattDazu}><Symbol name="plus" />Blatt dazu</button></li>
  </ul>
</nav>
{#if blatt?.art === "tafel" || blatt?.art === "moodboard"}
  {#key blatt.id}
    {@const t = oeffnen(blatt)}
    <h1 class="nur-vorleser" tabindex="-1" bind:this={titel}>{blatt.name}</h1>
    {#if t.eintrag && blatt.art === "moodboard"}
      <Moodboard eintrag={t.eintrag} name={blatt.name} {bilder} {tafeln} {aufTafel} />
    {:else if t.eintrag}
      <Tafel eintrag={t.eintrag} name={blatt.name} {bilder} />
    {:else}
      <div class="scroll"><div class="fehler" role="alert">Dieses Blatt lässt sich nicht lesen. Es bleibt unverändert gespeichert. ({t.fehler})</div></div>
    {/if}
  {/key}
{:else if blatt}
  <div class="scroll">
    <div class="leer">
      <h1 tabindex="-1" bind:this={titel}>{blatt.name}</h1>
      <p>{BALD[blatt.art] ?? ""}</p>
      <p class="leise klein">Dieser Teil ist noch nicht gebaut.</p>
    </div>
  </div>
{/if}

<style>
  .zeile{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:9px 16px;background:#fff}
  .wer{margin-right:auto;line-height:1.25;min-width:0}
  .wer strong{display:block;overflow-wrap:anywhere}
  .ort{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);color:var(--n-text-2)}
  .ort :global(svg){width:13px;height:13px}
  nav{flex:none;background:#fff;border-bottom:1px solid var(--n-rand);padding:0 12px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
  ul{list-style:none;margin:0;padding:0;display:flex;min-width:max-content}
  li{display:flex;align-items:center}
  .mehr{border:0;background:none;border-radius:6px;padding:4px;margin-left:-8px;cursor:pointer;color:var(--marke-ziegel-dunkel);line-height:0}
  .mehr:hover{background:var(--marke-ziegel-tint)}
  .mehr :global(svg){width:17px;height:17px}
  .reiter{display:flex;align-items:center;gap:7px;padding:8px 13px 9px;border:0;border-bottom:3px solid transparent;background:none;font:inherit;color:var(--n-text-2);white-space:nowrap;cursor:pointer}
  .reiter:hover{background:var(--n-flaeche-2)}
  .reiter[aria-current]{border-bottom-color:var(--marke-ziegel);color:var(--marke-ziegel-dunkel);font-weight:600}
  .reiter :global(svg){width:17px;height:17px}
  .reiter:focus-visible{outline-offset:-3px}
  .scroll{flex:1;min-height:0;overflow:auto;padding:20px}
  .leer{max-width:420px;margin:14vh auto 0;text-align:center;color:var(--n-text-2)}
  h1{margin:0 0 6px;font-size:var(--fs-lg);color:var(--n-text)}
  p{margin:0 0 8px}
</style>
