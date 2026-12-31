<script>
  // „Mit wem?“ im Fenster „Teilen“: alle im Team oder angekreuzte Computer.
  import { auswahlVon, pruefcode } from "./geraete.js";
  import { TEILEN_ARTEN } from "./teilen.js";

  // an: Kennungen der angekreuzten Computer (ohne diesen hier, der ist immer dabei)
  let { daten, art = $bindable(), an = $bindable() } = $props();

  let bekannt = $derived(auswahlVon(daten));
  // Schon dabei, steht aber nicht in der Liste hier: trotzdem zeigen, sonst fiele es niemandem auf.
  let fremde = $derived(an.filter((id) => !bekannt.some((g) => g.id === id)));
</script>

<fieldset class="feld">
  <legend>Mit wem?</legend>
  {#each TEILEN_ARTEN as a (a.wert)}
    <label class="wahl"><input type="radio" name="gw-art" value={a.wert} bind:group={art} /><span><strong>{a.name}</strong>{a.text}</span></label>
  {/each}
</fieldset>
{#if art === "team"}
  <p class="hinweis">Sperrst du einen Computer, gibt ihm der Server nichts mehr. Den Schlüssel behält er. Soll er sicher ausgeschlossen sein, wähle „Bestimmte Geräte“.</p>
{:else}
  <fieldset class="feld">
    <legend>Welche Computer?</legend>
    <ul>
      {#each bekannt as g (g.id)}
        <li>
          {#if g.ich}
            <label class="haken"><input type="checkbox" checked disabled /><span>{g.name} (dieser Computer)</span></label>
          {:else}
            <label class="haken"><input type="checkbox" value={g.id} bind:group={an} aria-describedby={g.achtung ? `gw-${g.id}` : undefined} /><span>{g.name}</span></label>
            {#if g.achtung}<p class="achtung" id={`gw-${g.id}`}>Einen Computer mit diesem Namen kennst du schon, aber mit einem anderen Schlüssel. Vielleicht wurde Brainstorm dort neu eingerichtet. Frag nach, bevor du ihn ankreuzt. Prüfcode: {pruefcode(g.id)}</p>{/if}
          {/if}
        </li>
      {/each}
      {#each fremde as id (id)}
        <li><label class="haken"><input type="checkbox" value={id} bind:group={an} /><span>Unbekannter Computer (Prüfcode {pruefcode(id)})</span></label></li>
      {/each}
    </ul>
    <p class="hinweis">Ein Computer erscheint hier, sobald Brainstorm und Dispo dort einmal mit dem Team verbunden geöffnet waren.</p>
  </fieldset>
{/if}

<style>
  ul{list-style:none;margin:0;padding:0;max-height:260px;overflow:auto}
  p{margin:0 0 12px;line-height:1.5}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm)}
</style>
