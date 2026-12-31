<script>
  // Fenster „Zuschauer-Übersicht“ auf „Pläne & Versand“ (H4): nur anzeigen und
  // speichern. Bewusst OHNE Verschicken (siehe internPdf.js).
  import { untrack } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as r from "./berichte.js";
  import { zuschauerBlatt, KOPIE_HINWEIS } from "./internPdf.js";
  import { pdfSpeichern } from "./tresor.js";
  import { internAnzeigen } from "./versandBefehle.js";

  // start: { wahl, von, bis } von der Seite „Berichte“, null = Vorschlag.
  let { daten, heute, start = null, schliessen, gespeichert } = $props();

  let zeitraeume = $derived(r.berichtZeitraeume(daten));
  let auswahl = $state(untrack(() => ({ ...(start ?? r.zeitraumVorschlag(daten, heute)) })));
  let blatt = $derived(zuschauerBlatt(daten, auswahl, heute));
  let summe = $derived(blatt?.modell.summe);

  function zeitraumGewaehlt() {
    const z = zeitraeume.find((x) => x.id === auswahl.wahl);
    if (z) Object.assign(auswahl, { von: z.von, bis: z.bis });
  }
  function pruefen() {
    if (!blatt) throw new Error("Bitte zwei Daten wählen, das Ende nicht vor dem Anfang.");
    return blatt;
  }
  async function anzeigen() {
    const b = pruefen();
    await internAnzeigen(daten, b.dok, b.name);
  }
  async function speichern() {
    const b = pruefen();
    const pfad = await pdfSpeichern(daten, b.dok, b.name);
    if (pfad) gespeichert(pfad);
  }
</script>

<Dialog titel="Zuschauer-Übersicht" knopf="Als PDF speichern …" zweiter={{ text: "Anzeigen", tun: anzeigen }} {speichern} {schliessen}>
  <p class="hinweis klein">Nur intern, für die Leitung. Dispo legt dafür nie eine Mail an.</p>
  <div class="filter">
    <div class="feld">
      <label for="zuf-zr">Zeitraum</label>
      <select id="zuf-zr" bind:value={auswahl.wahl} onchange={zeitraumGewaehlt}>
        {#each zeitraeume as z (z.id)}<option value={z.id}>{z.name}</option>{/each}
        <option value="frei">Eigene Daten</option>
      </select>
    </div>
    <div class="feld">
      <label for="zuf-von">Von</label>
      <input id="zuf-von" type="date" bind:value={auswahl.von} oninput={() => (auswahl.wahl = "frei")} />
    </div>
    <div class="feld">
      <label for="zuf-bis">Bis</label>
      <input id="zuf-bis" type="date" bind:value={auswahl.bis} oninput={() => (auswahl.wahl = "frei")} aria-invalid={!blatt} aria-describedby={!blatt ? "zuf-bis-f" : undefined} />
      {#if !blatt}<p class="fehlertext" id="zuf-bis-f">Bitte zwei Daten wählen, das Ende nicht vor dem Anfang.</p>{/if}
    </div>
  </div>
  <p class="stand" aria-live="polite">
    {#if summe?.vorstellungen}
      {summe.vorstellungen === 1 ? "1 feste Vorstellung" : `${summe.vorstellungen} feste Vorstellungen`} bis heute, zusammen {summe.zuschauer} Zuschauer:innen.{#if summe.mitZahl < summe.vorstellungen}{" "}Bei {summe.vorstellungen - summe.mitZahl} fehlt die Zahl noch.{/if}
    {:else if summe}
      In diesem Zeitraum gab es bis heute keine festen Vorstellungen.
    {/if}
  </p>
  <p class="leise klein">{KOPIE_HINWEIS}</p>
</Dialog>

<style>
  .filter{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0 12px}
  .klein{font-size:var(--fs-sm)}
  .stand{margin:0 0 10px}
</style>
