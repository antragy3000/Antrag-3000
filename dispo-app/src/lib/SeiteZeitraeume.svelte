<script>
  // Seite "Zeiträume": der Rahmen, in dem geplant wird (Spielzeit, Projekt).
  // Festivals kommen als eigene Art in Etappe D6.
  import * as b from "./bestand.js";
  import Dialog from "./Dialog.svelte";
  import AntragProjekte from "./AntragProjekte.svelte";
  import ZahlenFenster from "./ZahlenFenster.svelte";
  import { zeitraumZahlenMoeglich } from "./sachberichtZahlen.js";

  let { daten, aendern, org, heute } = $props();

  // „Zahlen an Antrag 3000“ (D5-7): Zeitraum, dessen Vorschau offen ist.
  let zahlenFuer = $state(null);

  let mitArchiv = $state(false);
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});
  // Verknüpfung mit Antrag 3000 (D5-5): beim Lösen gemerkt, bis gespeichert ist.
  let antragGeloest = $state(null);
  let produktionen = $derived(daten.produktionen.filter((p) => !p.archiviert || entwurf?.antrag?.produktionen.includes(p.id)));

  // Neueste zuerst: nach Anfangsdatum absteigend.
  let liste = $derived(daten.zeitraeume.filter((z) => mitArchiv || !z.archiviert).slice().sort((x, y) => y.von.localeCompare(x.von)));
  let mitZahlen = $derived(liste.some((z) => zeitraumZahlenMoeglich(daten, z)));
  let archivZahl = $derived(daten.zeitraeume.filter((z) => z.archiviert).length);
  const artText = (w) => b.ZEITRAUM_ARTEN.find((a) => a.wert === w)?.text ?? w;

  function oeffnen(z) {
    neu = !z;
    ff = {};
    antragGeloest = null;
    // Tiefe Kopie: Die Produktionen der Verknüpfung (Liste) würden sonst
    // schon beim Anklicken im Plan geändert – vor dem Speichern.
    entwurf = z ? $state.snapshot(z) : { id: b.neueId(), name: "", art: "saison", von: "", bis: "", archiviert: false };
  }
  const zu = () => (entwurf = null);

  async function speichern() {
    const { fehler, wert } = b.zeitraumPruefen(entwurf);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => b.eintragSetzen(d, "zeitraeume", wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Zeiträume</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={() => oeffnen(null)}>+ Zeitraum</button>
</div>

<AntragProjekte {daten} {aendern} />

{#if !liste.length}
  <div class="leer">
    <p>Ein Zeitraum ist der Rahmen deiner Planung: eine Spielzeit (z. B. September bis Juli) oder ein einzelnes Projekt.</p>
    <button class="knopf" onclick={() => oeffnen(null)}>Ersten Zeitraum anlegen</button>
  </div>
{:else}
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Name</th><th scope="col">Art</th><th scope="col">Von</th><th scope="col">Bis</th>{#if mitZahlen}<th scope="col">Antrag 3000</th>{/if}</tr></thead>
      <tbody>
        {#each liste as z (z.id)}
          <tr class:archiviert={z.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(z)}>{z.name}</button>{#if z.antrag} <span class="chip">aus Antrag 3000</span>{/if}{#if z.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td>{artText(z.art)}</td>
            <td>{b.datumDeutsch(z.von)}</td>
            <td>{b.datumDeutsch(z.bis)}</td>
            {#if mitZahlen}
              <td>{#if zeitraumZahlenMoeglich(daten, z)}<button class="knopf-2 klein" onclick={() => (zahlenFuer = z.id)} aria-label={`Zahlen an Antrag 3000 senden: ${z.name}`}>Zahlen an Antrag 3000 …</button>{/if}</td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if zahlenFuer}
  {@const zz = daten.zeitraeume.find((z) => z.id === zahlenFuer)}
  {#if zz}<ZahlenFenster {daten} zeitraum={zz} {org} {heute} schliessen={() => (zahlenFuer = null)} />{/if}
{/if}

{#if entwurf}
  <Dialog
    titel={neu ? "Neuer Zeitraum" : `${entwurf.name || "Zeitraum"} bearbeiten`}
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : entwurf.archiviert}
    archivieren={async () => { await aendern((d) => b.archivieren(d, "zeitraeume", entwurf.id, !entwurf.archiviert)); zu(); }}
    loeschen={async () => { await aendern((d) => b.loeschen(d, "zeitraeume", entwurf.id)); zu(); }}
    gebrauchtIn={neu ? [] : b.verweise(daten, "zeitraeume", entwurf.id)}
  >
    <div class="feld">
      <label for="zr-name">Name</label>
      <input id="zr-name" bind:value={entwurf.name} placeholder="z. B. Spielzeit 2026/27" autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "zr-name-f" : undefined} />
      {#if ff.name}<p class="fehlertext" id="zr-name-f">{ff.name}</p>{/if}
    </div>
    <fieldset class="feld">
      <legend>Art</legend>
      <div class="haken-liste">
        {#each b.ZEITRAUM_ARTEN as a (a.wert)}
          <label><input type="radio" name="zr-art" value={a.wert} bind:group={entwurf.art} /> {a.text}</label>
        {/each}
      </div>
    </fieldset>
    <div class="zwei">
      <div class="feld">
        <label for="zr-von">Von</label>
        <input id="zr-von" type="date" bind:value={entwurf.von} aria-invalid={!!ff.von} aria-describedby={ff.von ? "zr-von-f" : undefined} />
        {#if ff.von}<p class="fehlertext" id="zr-von-f">{ff.von}</p>{/if}
      </div>
      <div class="feld">
        <label for="zr-bis">Bis</label>
        <input id="zr-bis" type="date" bind:value={entwurf.bis} aria-invalid={!!ff.bis} aria-describedby={ff.bis ? "zr-bis-f" : undefined} />
        {#if ff.bis}<p class="fehlertext" id="zr-bis-f">{ff.bis}</p>{/if}
      </div>
    </div>
    {#if entwurf.antrag}
      <fieldset class="feld antrag-feld">
        <legend>Aus Antrag 3000{entwurf.antrag.name ? `: Projekt „${entwurf.antrag.name}“` : ""}</legend>
        {#if produktionen.length}
          <p class="leise klein">Welche Produktionen gehören zu diesem Projekt?</p>
          <div class="haken-liste">
            {#each produktionen as p (p.id)}
              <label><input type="checkbox" value={p.id} bind:group={entwurf.antrag.produktionen} /> {p.titel}</label>
            {/each}
          </div>
        {/if}
        <button type="button" class="knopf-2 loesen" onclick={() => ((antragGeloest = entwurf.antrag), (entwurf.antrag = null))}>Verknüpfung lösen</button>
      </fieldset>
    {:else if antragGeloest}
      <p class="hinweis" role="status">
        Die Verknüpfung mit Antrag 3000 wird beim Speichern gelöst. Der Zeitraum selbst bleibt.
        <button type="button" class="textknopf" onclick={() => ((entwurf.antrag = antragGeloest), (antragGeloest = null))}>Doch behalten</button>
      </p>
    {/if}
  </Dialog>
{/if}

<style>
  .antrag-feld{border-top:1px solid var(--n-flaeche-3);padding-top:10px}
  .antrag-feld .haken-liste{margin-bottom:10px}
  .loesen{margin-top:4px}
</style>
