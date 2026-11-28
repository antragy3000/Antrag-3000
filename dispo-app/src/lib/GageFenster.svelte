<script>
  // Fenster "Gage" (Etappe D2e-2): das Geld für ein ganzes Gastspiel.
  // Ob es eine Einnahme oder eine Ausgabe ist, folgt aus dem Gastspiel
  // (gagen.js). Nur dieser Rechner (Datenstufe 1).
  import Dialog from "./Dialog.svelte";
  import * as ga from "./gagen.js";

  let { daten, gastspiel, gage, neu, aendern, schliessen } = $props();

  let entwurf = $state(ga.zumFormular(gage));
  let ff = $state({});
  const richtung = ga.richtung(daten, gage);

  async function speichern() {
    const { fehler, wert } = ga.gagePruefen($state.snapshot(entwurf), daten, new Date().toISOString());
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => ga.gageSetzen(d, wert));
    schliessen();
  }
</script>

<Dialog
  titel={`Gage – ${gastspiel.name}`}
  {speichern}
  {schliessen}
  archiviert={neu ? undefined : false}
  loeschen={async () => { await aendern((d) => ga.gageLoeschen(d, entwurf.id)); schliessen(); }}
  loeschFrage="Gage endgültig löschen? Das Gastspiel selbst bleibt."
>
  <p class="leise klein">
    <span class="datenstufe">nur dieser Rechner</span>
    {richtung === "ausgabe" ? "Diese Gage zahlt ihr der Gastgruppe." : "Diese Gage bekommt ihr vom Gastgeber."} Sie verlässt diesen Rechner nie.
  </p>
  <div class="feld schmal">
    <label for="ga-betrag">Gage in Euro</label>
    <input id="ga-betrag" bind:value={entwurf.betrag} inputmode="decimal" placeholder="z. B. 4.500" autocomplete="off" aria-invalid={!!ff.betrag} aria-describedby={ff.betrag ? "ga-betrag-f" : undefined} />
    {#if ff.betrag}<p class="fehlertext" id="ga-betrag-f">{ff.betrag}</p>{/if}
  </div>

  <fieldset class="feld">
    <legend>Reisekosten</legend>
    <div class="radios">
      {#each ga.REISEKOSTEN as r (r.wert)}
        <label><input type="radio" name="ga-reise" value={r.wert} bind:group={entwurf.reisekosten.art} /> {r.text}</label>
      {/each}
    </div>
    {#if entwurf.reisekosten.art === "pauschal"}
      <div class="feld schmal">
        <label for="ga-reise-betrag">Pauschale in Euro</label>
        <input id="ga-reise-betrag" bind:value={entwurf.reise} inputmode="decimal" autocomplete="off" aria-invalid={!!ff.reise} aria-describedby={ff.reise ? "ga-reise-f" : undefined} />
        {#if ff.reise}<p class="fehlertext" id="ga-reise-f">{ff.reise}</p>{/if}
      </div>
    {/if}
  </fieldset>

  <fieldset class="feld">
    <legend>Vertrag</legend>
    <div class="radios">
      {#each ga.VERTRAG_STATUS as v (v.wert)}
        <label><input type="radio" name="ga-vertrag" value={v.wert} bind:group={entwurf.vertrag.status} /> {v.text}</label>
      {/each}
    </div>
    {#if entwurf.vertrag.status !== "keiner"}
      <div class="feld schmal">
        <label for="ga-vertrag-am">{entwurf.vertrag.status === "unterschrieben" ? "Unterschrieben am" : "Verschickt am"}</label>
        <input id="ga-vertrag-am" type="date" bind:value={entwurf.vertrag.am} aria-invalid={!!ff["vertrag-am"]} aria-describedby={ff["vertrag-am"] ? "ga-vertrag-am-f" : undefined} />
        {#if ff["vertrag-am"]}<p class="fehlertext" id="ga-vertrag-am-f">{ff["vertrag-am"]}</p>{/if}
      </div>
    {/if}
  </fieldset>

  <div class="feld">
    <label for="ga-notiz">Notiz</label>
    <textarea id="ga-notiz" bind:value={entwurf.notiz} rows="2" placeholder="z. B. Zahlung 14 Tage nach Rechnung, Catering übernimmt das Haus"></textarea>
  </div>
</Dialog>

<style>
  .schmal{max-width:240px}
  .radios{display:flex;flex-wrap:wrap;gap:4px 16px;margin-bottom:6px}
  .radios label{display:flex;align-items:center;gap:6px;font-weight:400}
  .radios input{width:auto}
</style>
