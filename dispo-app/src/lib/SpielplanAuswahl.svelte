<script>
  // Die Auswahl für den öffentlichen Spielplan: Zeitraum, Überschrift,
  // Produktionen, abgesagte Vorstellungen. EIN Baustein für die Seite
  // „Spielplan“ (mit Vorschau) und das Fenster auf „Pläne & Versand“ (H2c) –
  // so können beide nie Verschiedenes anbieten.
  //
  // auswahl: aus spielplan.auswahlVorschlag(); ergebnis: spielplan.auswahlAuswerten().
  import * as sp from "./spielplan.js";

  let { daten, auswahl = $bindable(), ergebnis, kennung = "spl" } = $props();

  let zeitraeume = $derived(sp.zeitraumListe(daten));

  function zeitraumGewaehlt() {
    const z = zeitraeume.find((x) => x.id === auswahl.wahl);
    if (z) {
      auswahl.von = z.von;
      auswahl.bis = z.bis;
    }
  }
  function produktionUmschalten(id, an) {
    auswahl.ohne = an ? auswahl.ohne.filter((x) => x !== id) : [...auswahl.ohne, id];
  }
</script>

<div class="filter">
  <div class="feld">
    <label for="{kennung}-zr">Zeitraum</label>
    <select id="{kennung}-zr" bind:value={auswahl.wahl} onchange={zeitraumGewaehlt}>
      {#each zeitraeume as z (z.id)}<option value={z.id}>{z.name}</option>{/each}
      <option value="frei">Eigene Daten</option>
    </select>
  </div>
  <div class="feld">
    <label for="{kennung}-von">Von</label>
    <input id="{kennung}-von" type="date" bind:value={auswahl.von} oninput={() => (auswahl.wahl = "frei")} />
  </div>
  <div class="feld">
    <label for="{kennung}-bis">Bis</label>
    <input id="{kennung}-bis" type="date" bind:value={auswahl.bis} oninput={() => (auswahl.wahl = "frei")} aria-invalid={!ergebnis.gueltig} aria-describedby={!ergebnis.gueltig ? `${kennung}-bis-f` : undefined} />
    {#if !ergebnis.gueltig}<p class="fehlertext" id="{kennung}-bis-f">Bitte zwei Daten wählen, das Ende nicht vor dem Anfang.</p>{/if}
  </div>
  <div class="feld breit">
    <label for="{kennung}-titel">Überschrift</label>
    <input id="{kennung}-titel" bind:value={auswahl.ueberschrift} placeholder={daten.name} autocomplete="off" />
  </div>
</div>

<div class="filter2">
  {#if ergebnis.kandidaten.length > 1}
    <fieldset class="feld">
      <legend>Produktionen</legend>
      <div class="haken-liste">
        {#each ergebnis.kandidaten as p (p.id)}
          <label><input type="checkbox" checked={!auswahl.ohne.includes(p.id)} onchange={(e) => produktionUmschalten(p.id, e.currentTarget.checked)} /> {p.titel}</label>
        {/each}
      </div>
    </fieldset>
  {/if}
  <label class="haken"><input type="checkbox" bind:checked={auswahl.abgesagte} /> <span>Abgesagte Vorstellungen zeigen (als „Abgesagt“)</span></label>
</div>

<style>
  .filter{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 12px;max-width:900px}
  .filter .breit{grid-column:span 2}
  @media (max-width:560px){.filter .breit{grid-column:auto}}
  .filter2{margin:4px 0 12px}
</style>
