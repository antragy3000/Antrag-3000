<script>
  // Kurzes Fenster für einen Probe- oder Besprechungsraum (RL1): Name, Art,
  // Personenzahl, wo er liegt, Barrierefreiheit. Publikums-Angaben (Rollstuhl-
  // und Begleitplätze, Anfahrt) stehen nur im Fenster der Spielstätte.
  // Prüfen und Einsetzen: raeume.js.
  import * as b from "./bestand.js";
  import * as ra from "./raeume.js";
  import * as t from "./termine.js";
  import * as pub from "./publikum.js";
  import * as bst from "./bausteine.js";
  import Dialog from "./Dialog.svelte";
  import Raumsperren from "./Raumsperren.svelte";

  let { daten, aendern, raumId = null, art = "probe", schliessen } = $props();

  // Wie die übrigen Fenster: Das Formular startet einmal mit dem Stand beim Öffnen.
  // svelte-ignore state_referenced_locally
  const neu = !raumId;
  // svelte-ignore state_referenced_locally
  let f = $state(ra.raumFormular(daten, raumId, art));
  let ff = $state({});
  // Sperren dieses Raums (RL2) – gespeichert zusammen mit dem Raum.
  // svelte-ignore state_referenced_locally
  const sperrenVorher = neu ? [] : ra.sperrenVon(daten, raumId);
  let sperren = $state(JSON.parse(JSON.stringify(sperrenVorher)));

  // svelte-ignore state_referenced_locally
  const alt = raumId ? t.raumFinden(daten, raumId) : null;
  const warBuchbar = ra.buchbar(alt?.raum);
  const hausArchiviert = !!alt?.spielstaette.archiviert && !b.istEigenerOrt(alt.spielstaette);
  let gebrauchtIn = $derived(neu ? [] : ra.raumGebraucht(daten, raumId));
  // Häuser zur Wahl; das jetzige auch, wenn es archiviert ist.
  let orte = $derived(b.sichtbar(ra.haeuser(daten, true).filter((s) => !s.archiviert || s.id === f.wo), true));
  let artText = $derived(b.RAUM_ARTEN.find((a) => a.k === f.art).text);

  function merkmal(k, an) {
    f.merkmale = an ? [...f.merkmale, k] : f.merkmale.filter((x) => x !== k);
  }

  async function speichern() {
    const form = $state.snapshot(f);
    const sp = ra.sperrenPruefen($state.snapshot(sperren));
    ff = { ...ra.raumSpeichern(daten, form).fehler, ...sp.fehler };
    if (Object.keys(ff).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => {
      // Noch einmal mit dem neuesten Stand: Der Team-Abgleich kann inzwischen etwas geändert haben.
      const e = ra.raumSpeichern(d, form);
      if (!e.daten) throw new Error(Object.values(e.fehler)[0]);
      return ra.sperrenSetzen(e.daten, sperrenVorher.map((s) => s.id), sp.wert);
    });
    schliessen();
  }
</script>

<Dialog
  titel={neu ? `Neuer Raum: ${artText}` : `${f.name || "Raum"} bearbeiten`}
  {speichern}
  {schliessen}
  archiviert={neu || hausArchiviert ? undefined : !!(alt?.raum.archiviert || alt?.spielstaette.archiviert)}
  archivieren={async () => { await aendern((d) => ra.raumArchivieren(d, raumId, !(alt.raum.archiviert || alt.spielstaette.archiviert))); schliessen(); }}
  loeschen={async () => { await aendern((d) => ra.raumLoeschen(d, raumId)); schliessen(); }}
  {gebrauchtIn}
>
  {#if hausArchiviert}<p class="hinweis">Das Haus „{alt.spielstaette.name}“ ist archiviert. Hol zuerst das Haus zurück, dann ist auch dieser Raum wieder wählbar.</p>{/if}
  <div class="feld">
    <label for="ra-name">Name</label>
    <input id="ra-name" bind:value={f.name} placeholder={f.art === "besprechung" ? "z. B. Sitzungszimmer" : "z. B. Probebühne 1"} autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "ra-name-f" : undefined} />
    {#if ff.name}<p class="fehlertext" id="ra-name-f">{ff.name}</p>{/if}
  </div>
  <div class="zwei">
    <div class="feld">
      <label for="ra-art">Art</label>
      <select id="ra-art" bind:value={f.art}>
        {#each b.RAUM_ARTEN as a (a.k)}<option value={a.k}>{a.text}</option>{/each}
      </select>
    </div>
    <div class="feld">
      <label for="ra-platz">Platz für (Personen)</label>
      <input id="ra-platz" bind:value={f.kapazitaet} inputmode="numeric" autocomplete="off" aria-invalid={!!ff.kapazitaet} aria-describedby={ff.kapazitaet ? "ra-platz-f" : undefined} />
      {#if ff.kapazitaet}<p class="fehlertext" id="ra-platz-f">{ff.kapazitaet}</p>{/if}
    </div>
  </div>
  <div class="feld">
    <label for="ra-wo">Wo?</label>
    <select id="ra-wo" bind:value={f.wo} disabled={gebrauchtIn.length > 0} aria-invalid={!!ff.wo} aria-describedby={ff.wo ? "ra-wo-f" : gebrauchtIn.length ? "ra-wo-h" : undefined}>
      {#if f.wo === ""}<option value="">– bitte wählen –</option>{/if}
      {#each orte as s (s.id)}<option value={s.id}>{s.name}{s.archiviert ? " (archiviert)" : ""}</option>{/each}
      <option value={ra.EIGEN}>eigener Ort mit eigener Adresse</option>
    </select>
    {#if ff.wo}<p class="fehlertext" id="ra-wo-f">{ff.wo}</p>
    {:else if gebrauchtIn.length}<p class="leise klein eng" id="ra-wo-h">Fest, weil der Raum schon gebraucht wird. Zieht ihr um, leg einen neuen Raum an.</p>{/if}
  </div>
  {#if f.wo === ra.EIGEN}
    <div class="feld">
      <label for="ra-adr">Adresse</label>
      <textarea id="ra-adr" bind:value={f.adresse} rows="2"></textarea>
    </div>
  {/if}
  <fieldset class="feld">
    <legend>Barrierefreiheit</legend>
    <div class="haken-liste">
      {#each pub.RAUM_MERKMALE as m (m.k)}
        <label><input type="checkbox" checked={f.merkmale.includes(m.k)} onchange={(e) => merkmal(m.k, e.currentTarget.checked)} /> {m.text}</label>
      {/each}
    </div>
  </fieldset>
  <!-- Nur mit „Links für Mitwirkende“ – oder wenn der Raum schon freigegeben ist. -->
  {#if bst.feldZeigen(daten, "mitwirkende", warBuchbar)}
  <fieldset class="feld">
    <legend>Buchen am Handy</legend>
    <div class="haken-liste">
      <label><input type="checkbox" bind:checked={f.buchbar} aria-describedby="ra-buch-h" /> Mitwirkende dürfen diesen Raum buchen</label>
    </div>
    <p class="leise klein eng" id="ra-buch-h">{ra.BUCHBAR_HILFE}</p>
    {#if warBuchbar && !f.buchbar}<p class="hinweis eng" role="status">{ra.BUCHBAR_AUS}</p>{/if}
  </fieldset>
  {/if}
  <Raumsperren bind:sperren bind:ff raeume={[{ id: f.id, text: f.name, buchbar: f.buchbar }]} />
</Dialog>

<style>
  .eng{margin:4px 0 0}
</style>
