<script>
  // Fläche zum Hineinziehen von Belegen, plus Knopf "Datei wählen" (falls
  // Ziehen nicht klappt). Gibt vorbereitete Dateien an `dazu(dateien)`
  // weiter – gespeichert wird woanders.
  import { dateiVorbereiten } from "./belege.js";

  let { dazu, klein = false } = $props();

  let ueber = $state(false);
  let fehler = $state("");
  let arbeitet = $state(false);
  let feld = $state(null);

  async function nehmen(liste) {
    fehler = "";
    const dateien = [...(liste ?? [])];
    if (!dateien.length) return;
    arbeitet = true;
    const fertig = [];
    const probleme = [];
    for (const d of dateien) {
      try { fertig.push(await dateiVorbereiten(d.name, new Uint8Array(await d.arrayBuffer()))); }
      catch (e) { probleme.push(e.message ?? String(e)); }
    }
    arbeitet = false;
    if (probleme.length) fehler = probleme.join(" ");
    if (fertig.length) {
      try { await dazu(fertig); } catch (e) { fehler = "Das hat nicht geklappt: " + (e.message ?? e); }
    }
  }

  function ablegen(e) {
    e.preventDefault();
    ueber = false;
    nehmen(e.dataTransfer?.files);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ablage" class:klein class:ueber
  ondragover={(e) => { e.preventDefault(); ueber = true; }}
  ondragleave={() => (ueber = false)}
  ondrop={ablegen}>
  {#if arbeitet}
    <span class="leise">Wird gelesen …</span>
  {:else}
    {#if !klein}<b>Rechnung oder Foto hier hineinziehen</b><span class="leise">PDF, Foto oder E-Rechnung (XRechnung, ZUGFeRD)</span>{/if}
    <button type="button" class="knopf-2" onclick={() => feld.click()}>{klein ? "+ Beleg hinzufügen" : "Datei wählen"}</button>
  {/if}
  <input bind:this={feld} type="file" multiple hidden aria-label="Beleg-Datei wählen" accept=".pdf,.xml,.jpg,.jpeg,.png,.webp,.gif,application/pdf,image/*,text/xml,application/xml"
    onchange={(e) => { nehmen(e.currentTarget.files); e.currentTarget.value = ""; }} />
  {#if fehler}<div class="fehler">{fehler}</div>{/if}
</div>

<style>
  .ablage{border:2px dashed var(--n-rand);border-radius:var(--radius-gross);padding:18px;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;font-size:var(--fs-sm);background:#fff}
  .ablage.ueber{border-color:var(--marke-violett-knopf);background:var(--marke-violett-tint)}
  .ablage.klein{padding:8px;border-width:1px;flex-direction:row;justify-content:center}
  .ablage b{color:var(--n-text-2)}
  .ablage button{margin-top:4px}
  .klein button{margin:0;padding:6px 12px}
  .fehler{text-align:left;margin-top:6px}
</style>
