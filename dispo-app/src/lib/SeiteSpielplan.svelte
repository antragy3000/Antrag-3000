<script>
  // Seite "Spielplan" (Etappe D2b): der öffentliche Spielplan für Website
  // und Presse – Auswahl und Vorschau. Anzeigen und Speichern (PDF, Webseite,
  // Tabelle) passiert seit H2c auf „Pläne & Versand“; der Sprung dorthin
  // nimmt die Auswahl mit.
  //
  // Die Vorschau unten zeigt GENAU das Modell, aus dem alle drei Dateien
  // entstehen (spielplan.js). Was dort nicht steht, steht auch in keiner
  // Datei. Personen kommen nie vor; Entwürfe und als „nicht öffentlich“
  // markierte Vorstellungen auch nicht.
  import { untrack } from "svelte";
  import SpielplanAuswahl from "./SpielplanAuswahl.svelte";
  import * as sp from "./spielplan.js";

  // zuVersand(ziel): Sprung zu „Pläne & Versand“, Spielplan-Fenster mit dieser Auswahl offen.
  let { daten, heute, zuVersand } = $props();

  let auswahl = $state(untrack(() => sp.auswahlVorschlag(daten, heute)));
  let ergebnis = $derived(sp.auswahlAuswerten(daten, auswahl, heute));
  let modell = $derived(ergebnis.modell);
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Öffentlicher Spielplan</h1>
</div>
<p class="einl">Für eure Website und die Presse: alle festen, öffentlichen Vorstellungen mit Ort, Barrierefreiheit, Inhaltshinweisen und Ticketlink. Namen von Mitwirkenden, Proben und interne Notizen stehen nie darin.</p>

<SpielplanAuswahl {daten} bind:auswahl {ergebnis} />

<div class="aktionen">
  <button class="knopf" disabled={!modell} aria-describedby="spl-weiter-h" onclick={() => zuVersand({ art: "spielplan", auswahl: $state.snapshot(auswahl) })}>Anzeigen oder speichern …</button>
  <span class="leise" id="spl-weiter-h">als PDF, Webseite, Tabelle oder per Mail – auf „Pläne &amp; Versand“, mit dieser Auswahl.</span>
</div>

{#if modell}
  <section class="vorschau" aria-labelledby="spl-vorschau">
    <h2 id="spl-vorschau">Vorschau – genau das steht in den Dateien</h2>
    {#if sp.fehltText(ergebnis.fehlt)}<p class="hinweis">Nicht dabei: {sp.fehltText(ergebnis.fehlt)}.</p>{/if}
    <p class="leise">Spielplan – {modell.ueberschrift} · {modell.zeitraum}</p>
    {#if modell.vorstellungen.length}
      <div class="tabelle-rahmen">
        <table class="tabelle">
          <caption class="nur-vorleser">Vorstellungen</caption>
          <thead><tr><th scope="col">Wann</th><th scope="col">Was</th><th scope="col">Wo</th><th scope="col">Barrierefrei</th></tr></thead>
          <tbody>
            {#each modell.vorstellungen as v, i (i)}
              <tr class:abgesagt={v.abgesagt}>
                <td>{v.tag}<br />{v.zeit}</td>
                <td>{#if v.abgesagt}<b>Abgesagt:</b> {/if}{v.produktion || "Vorstellung"}{#if v.titel}<br /><span class="leise">{v.titel}</span>{/if}</td>
                <td>{[v.raum, v.spielstaette].filter(Boolean).join(" · ") || "–"}</td>
                <td>{v.angebote || "–"}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p>In diesem Zeitraum sind keine öffentlichen Vorstellungen geplant.</p>
    {/if}

    {#if modell.produktionen.length}
      <h3>Die Stücke</h3>
      <ul class="liste">
        {#each modell.produktionen as p, i (i)}
          <li>
            <b>{p.titel}</b>{#if p.dauer} ({p.dauer}){/if}
            {#if p.inhaltshinweise.length}<br />Inhaltshinweise: {p.inhaltshinweise.join(" · ")}{/if}
            <br />Tickets: {p.ticketlink || "kein Link (Seite Produktionen)"}
          </li>
        {/each}
      </ul>
    {/if}
    {#if modell.spielstaetten.length}
      <h3>Spielstätten und Barrierefreiheit</h3>
      <ul class="liste">
        {#each modell.spielstaetten as s, i (i)}
          <li>
            <b>{s.name}</b>{#if s.adresse} – {s.adresse.replace(/\n/g, ", ")}{/if}
            <br />Barrierefreiheit: {s.merkmale || "keine Angaben (Seite Spielstätten)"}
            {#each sp.raumZeilen(s) as z, j (j)}<br />{z}{/each}
            {#if s.anfahrt}<br />Anfahrt: {s.anfahrt.replace(/\n/g, " ")}{/if}
            {#if s.kontakt.name || s.kontakt.telefon || s.kontakt.email}<br />Fragen zur Barrierefreiheit: {[s.kontakt.name, s.kontakt.telefon, s.kontakt.email].filter(Boolean).join(" · ")} <span class="leise">(nicht in der CSV)</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .einl{max-width:760px;margin:0 0 14px}
  .aktionen{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
  .vorschau{margin-top:18px}
  .vorschau h2{font-size:var(--fs-md);margin:0 0 6px}
  .vorschau h3{font-size:var(--fs-base, 1rem);margin:18px 0 6px}
  .abgesagt td{text-decoration:line-through}
  .abgesagt td b{text-decoration:none}
  .liste{margin:0;padding-left:18px;font-size:var(--fs-sm)}
  .liste li{margin:0 0 8px}
</style>
