<script>
  // Seite "Spielstätten": die Bibliothek aller Orte mit ihren Räumen,
  // über Zeiträume hinweg wiederverwendet. (Barrierefreiheit und Technik je
  // Spielstätte kommen in Etappe D2.)
  import * as b from "./bestand.js";
  import Dialog from "./Dialog.svelte";

  let { daten, aendern } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});

  let liste = $derived(b.sichtbar(daten.spielstaetten, mitArchiv));
  let archivZahl = $derived(daten.spielstaetten.filter((s) => s.archiviert).length);

  function oeffnen(s) {
    neu = !s;
    ff = {};
    entwurf = s
      ? JSON.parse(JSON.stringify({ ...s, raeume: s.raeume.map((r) => ({ ...r, kapazitaet: r.kapazitaet ?? "" })) }))
      : { id: b.neueId(), name: "", adresse: "", raeume: [{ id: b.neueId(), name: "", kapazitaet: "" }], archiviert: false };
  }
  const zu = () => (entwurf = null);

  function raumDazu() {
    entwurf.raeume.push({ id: b.neueId(), name: "", kapazitaet: "" });
  }
  function raumWeg(i) {
    entwurf.raeume.splice(i, 1);
  }

  async function speichern() {
    const { fehler, wert } = b.spielstaettePruefen(entwurf);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => b.eintragSetzen(d, "spielstaetten", wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Spielstätten</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={() => oeffnen(null)}>+ Spielstätte</button>
</div>

{#if !liste.length}
  <div class="leer">
    <p>Hier stehen alle Orte, an denen ihr probt und spielt – mit ihren Räumen, z. B. „Studio 1“ und „Probebühne“.</p>
    <button class="knopf" onclick={() => oeffnen(null)}>Erste Spielstätte anlegen</button>
  </div>
{:else}
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Name</th><th scope="col">Adresse</th><th scope="col">Räume (Plätze)</th></tr></thead>
      <tbody>
        {#each liste as s (s.id)}
          <tr class:archiviert={s.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(s)}>{s.name}</button>{#if s.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td class="adresse">{s.adresse}</td>
            <td>
              {#each s.raeume.filter((r) => !r.archiviert) as r (r.id)}
                <span class="chip">{r.name}{r.kapazitaet != null ? ` (${r.kapazitaet})` : ""}</span>
              {:else}<span class="leise">–</span>{/each}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if entwurf}
  <Dialog
    titel={neu ? "Neue Spielstätte" : `${entwurf.name || "Spielstätte"} bearbeiten`}
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : entwurf.archiviert}
    archivieren={async () => { await aendern((d) => b.archivieren(d, "spielstaetten", entwurf.id, !entwurf.archiviert)); zu(); }}
    loeschen={async () => { await aendern((d) => b.loeschen(d, "spielstaetten", entwurf.id)); zu(); }}
    gebrauchtIn={neu ? [] : b.verweise(daten, "spielstaetten", entwurf.id)}
  >
    <div class="feld">
      <label for="sp-name">Name</label>
      <input id="sp-name" bind:value={entwurf.name} placeholder="z. B. Kampnagel" autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "sp-name-f" : undefined} />
      {#if ff.name}<p class="fehlertext" id="sp-name-f">{ff.name}</p>{/if}
    </div>
    <div class="feld">
      <label for="sp-adr">Adresse</label>
      <textarea id="sp-adr" bind:value={entwurf.adresse} rows="2"></textarea>
    </div>
    <fieldset class="feld">
      <legend>Räume</legend>
      <div class="unterliste">
        {#each entwurf.raeume as r, i (r.id)}
          <div class="unterzeile raum">
            <div>
              <input class="eingabe" bind:value={r.name} aria-label={`Raum ${i + 1}: Name`} placeholder="Name des Raums" autocomplete="off" aria-invalid={!!ff[`raum-${i}`]} />
            </div>
            <div><input class="eingabe" bind:value={r.kapazitaet} inputmode="numeric" aria-label={`Raum ${i + 1}: Plätze`} placeholder="Plätze" /></div>
            <button type="button" class="symbolknopf" aria-label={`Raum ${i + 1}${r.name ? ` „${r.name}“` : ""} entfernen`} onclick={() => raumWeg(i)}>✕</button>
          </div>
          {#if ff[`raum-${i}`]}<p class="fehlertext">{ff[`raum-${i}`]}</p>{/if}
        {/each}
      </div>
      {#if ff.raeume}<p class="fehlertext">{ff.raeume}</p>{/if}
      <button type="button" class="knopf-2" onclick={raumDazu}>+ Raum</button>
    </fieldset>
  </Dialog>
{/if}

<style>
  .raum{grid-template-columns:1fr 110px 38px}
  .adresse{white-space:pre-line}
</style>
