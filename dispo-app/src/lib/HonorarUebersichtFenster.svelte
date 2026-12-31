<script>
  // Fenster „Honorar-Übersicht“ auf „Pläne & Versand“ (H4): nur anzeigen und
  // speichern. Honorare und Gagen sind Stufe 1 – hier gibt es NIE einen
  // Verschicken-Knopf (siehe internPdf.js).
  import { untrack } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import { euro } from "./honorare.js";
  import { honorarBlatt, KOPIE_HINWEIS } from "./internPdf.js";
  import { pdfSpeichern } from "./tresor.js";
  import { internAnzeigen } from "./versandBefehle.js";

  // start: Kennung der auf der Seite „Honorare“ gewählten Produktion, null = alle.
  let { daten, heute, start = null, schliessen, gespeichert } = $props();

  let produktionen = $derived(b.sichtbar(daten.produktionen, true, "titel"));
  let produktionId = $state(untrack(() => (daten.produktionen.some((p) => p.id === start) ? start : null)));
  let blatt = $derived(honorarBlatt(daten, produktionId, heute));
  let summen = $derived(blatt.modell.summen);
  let leer = $derived(!blatt.modell.gruppen.length && !blatt.modell.gagen.length);

  const anzeigen = () => internAnzeigen(daten, blatt.dok, blatt.name);
  async function speichern() {
    const pfad = await pdfSpeichern(daten, blatt.dok, blatt.name);
    if (pfad) gespeichert(pfad);
  }
</script>

<Dialog titel="Honorar-Übersicht" knopf="Als PDF speichern …" zweiter={{ text: "Anzeigen", tun: anzeigen }} {speichern} {schliessen}>
  <p class="hinweis klein">Vertraulich, nur für die Leitung: Honorare und Gagen aus Gastspielen. Dispo legt dafür nie eine Mail an.</p>
  <div class="feld">
    <label for="huf-prod">Produktion</label>
    <select id="huf-prod" bind:value={produktionId}>
      <option value={null}>alle Produktionen</option>
      {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
    </select>
  </div>
  <p class="stand" aria-live="polite">
    {#if leer}
      Hier sind noch keine Honorare oder Gagen eingetragen.
    {:else}
      Honorare zusammen: {euro(summen.honorare)}.{#if summen.einnahmen}{" "}Gagen, die ihr bekommt: {euro(summen.einnahmen)}.{/if}{#if summen.ausgaben}{" "}Gagen, die ihr zahlt: {euro(summen.ausgaben)}.{/if}
    {/if}
  </p>
  <p class="leise klein">{KOPIE_HINWEIS} Gespeicherte PDFs sind nicht verschlüsselt – leg sie nur dort ab, wo sie niemand sonst öffnet.</p>
</Dialog>

<style>
  .klein{font-size:var(--fs-sm)}
  .stand{margin:0 0 10px}
</style>
