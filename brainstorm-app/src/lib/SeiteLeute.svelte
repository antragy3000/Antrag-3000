<script>
  // „Personen und Räume“ eines Projekts, gültig für alle seine Zeitpläne.
  // Einträge „aus Dispo“ (B6b) hält Brainstorm von selbst aktuell; sie werden
  // in Dispo gepflegt und lassen sich hier nicht ändern.
  import { untrack } from "svelte";
  import Blattleiste from "./Blattleiste.svelte";
  import EintragFenster from "./EintragFenster.svelte";
  import { spanne } from "./zeitplan.js";

  // zaehlen(id): in wie vielen Terminen kommt die Person oder der Raum vor?
  let { eintrag, zaehlen } = $props();
  const leute = untrack(() => eintrag.doc);

  const stand = () => ({ personen: leute.personen(), raeume: leute.raeume(), zurueck: leute.kannZurueck(), vor: leute.kannVor() });
  let s = $state.raw(stand());
  let dispoDa = $derived(s.personen.some((p) => p.dispo) || s.raeume.some((r) => r.dispo));
  $effect(() => leute.beobachten(() => (s = stand())));

  let fenster = $state.raw(null); // {art, eintrag}
  let meldung = $state("");
  let uhr;
  function melde(text) {
    meldung = text;
    clearTimeout(uhr);
    uhr = setTimeout(() => (meldung = ""), 4500);
  }
  const zurueck = () => leute.zurueck() && melde("Rückgängig gemacht.");
  const vor = () => leute.vor() && melde("Wiederholt.");
  function taste(e) {
    if (!(e.ctrlKey || e.metaKey) || document.querySelector(".schleier")) return;
    const tun = { z: e.shiftKey ? vor : zurueck, y: vor }[e.key.toLowerCase()];
    if (tun) e.preventDefault(), tun();
  }
  function fertig(text) {
    fenster = null;
    melde(text);
  }
</script>

<svelte:window onkeydown={taste} />

<Blattleiste name="Personen und Räume bearbeiten" kannZurueck={s.zurueck} kannVor={s.vor} {zurueck} {vor}>
  <button class="knopf-2" onclick={() => (fenster = { art: "raum" })}>Raum dazu</button>
  <button class="knopf" onclick={() => (fenster = { art: "person" })}>Person dazu</button>
</Blattleiste>

<div class="platz">
  <div class="rolle">
    <section>
      <h2>Personen</h2>
      {#if s.personen.length}
        <table>
          <thead><tr><th scope="col">Name</th><th scope="col">Aufgabe</th><th scope="col">Nicht da</th></tr></thead>
          <tbody>
            {#each s.personen as p (p.id)}
              <tr><td>{#if p.dispo}<b>{p.text}</b> <span class="herkunft">aus Dispo</span>{:else}<button class="textknopf" aria-label={`${p.text} ändern`} onclick={() => (fenster = { art: "person", eintrag: p })}>{p.text}</button>{/if}</td><td>{p.aufgabe || "–"}</td><td>{p.weg.map((w) => spanne(w, true)).join(", ") || "–"}</td></tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <p>Noch niemand. Leg die Leute an, die ihr einplanen wollt. Das geht auch direkt beim Termin.</p>
      {/if}
    </section>
    <section>
      <h2>Räume</h2>
      {#if s.raeume.length}
        <ul>{#each s.raeume as r (r.id)}<li>{#if r.dispo}<b>{r.text}</b> <span class="herkunft">aus Dispo</span>{:else}<button class="textknopf" aria-label={`${r.text} ändern`} onclick={() => (fenster = { art: "raum", eintrag: r })}>{r.text}</button>{/if}</li>{/each}</ul>
      {:else}
        <p>Noch kein Raum. Jeder Raum bekommt in der Woche eine eigene Zeile.</p>
      {/if}
    </section>
    <p class="fuss klein">Nur für die Zeitpläne dieses Projekts. Ein Name genügt, Adressen und Kontaktdaten gehören in Dispo 3000.{#if dispoDa}{" "}Einträge „aus Dispo“ pflegst du in Dispo 3000, sie kommen von selbst hierher.{/if}</p>
  </div>
  <div class="meldung" class:da={meldung} role="status">{meldung}</div>
</div>

{#if fenster}
  <EintragFenster art={fenster.art} eintrag={fenster.eintrag ?? null} anzahl={fenster.eintrag ? zaehlen(fenster.eintrag.id) : 0} {leute} {fertig} schliessen={() => (fenster = null)} />
{/if}

<style>
  .platz{flex:1;min-height:0;display:flex;position:relative}
  .rolle{flex:1;min-width:0;overflow:auto;padding:18px;background:#f3f7f6;display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:18px;align-content:start}
  section{background:#fff;border:1px solid var(--n-rand);border-radius:12px;padding:16px 18px;min-width:0}
  h2{margin:0 0 8px;font-size:var(--fs-md)}
  p{margin:0;color:var(--n-text-2)}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px 7px 0;border-bottom:1px solid var(--n-rand);vertical-align:top;overflow-wrap:anywhere}
  th{font-size:var(--fs-xs);color:var(--n-text-2)}
  ul{list-style:none;margin:0;padding:0;font-size:var(--fs-sm)}
  li{padding:7px 0;border-bottom:1px solid var(--n-rand);overflow-wrap:anywhere}
  .textknopf{text-align:left;font-weight:600}
  .herkunft{display:inline-block;margin-left:4px;padding:0 7px;border-radius:999px;background:var(--n-flaeche-3);color:var(--n-text-2);font-size:var(--fs-xs);white-space:nowrap}
  .fuss{grid-column:1/-1}
  @media (max-width:760px){.rolle{grid-template-columns:1fr}}
</style>
