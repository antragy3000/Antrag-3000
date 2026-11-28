<script>
  // Seite "Berichte" (Etappe D2c): Proben- und Abendberichte schreiben.
  // Die Liste zeigt vergangene feste Proben, Endproben und Vorstellungen –
  // mit oder ohne Bericht. Alles bleibt nur auf diesem Rechner.
  import * as r from "./berichte.js";
  import * as t from "./termine.js";
  import { datumGueltig } from "./bestand.js";
  import BerichtFenster from "./BerichtFenster.svelte";

  let { daten, aendern, heute } = $props();

  // Vorschlag: der Zeitraum, in dem heute liegt, sonst der zuletzt begonnene,
  // sonst die letzten 3 Monate.
  const zeitraeume = daten.zeitraeume.filter((z) => !z.archiviert).toSorted((a, b) => (a.von < b.von ? -1 : 1));
  const start = zeitraeume.find((z) => z.von <= heute && z.bis >= heute) ?? zeitraeume.findLast((z) => z.von <= heute) ?? null;
  let wahl = $state(start?.id ?? "frei");
  let von = $state(start?.von ?? t.tagPlus(heute, -90));
  let bis = $state(start?.bis ?? heute);
  let art = $state("alle");
  let nurFehlende = $state(false);
  let offen = $state(null); // Termin, dessen Bericht gerade bearbeitet wird

  function zeitraumGewaehlt() {
    const z = zeitraeume.find((x) => x.id === wahl);
    if (z) {
      von = z.von;
      bis = z.bis;
    }
  }

  let gueltig = $derived(datumGueltig(von) && datumGueltig(bis) && von <= bis);
  let zeilen = $derived(gueltig ? r.berichtListe(daten, { von, bis, heute, art, nurFehlende }) : []);
  let alle = $derived(gueltig ? r.berichtListe(daten, { von, bis, heute, art }) : []);
  let fehlen = $derived(alle.filter((z) => !z.bericht).length);
  let summe = $derived(gueltig ? r.zuschauerSumme(daten, von, bis) : null);
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Berichte</h1>
</div>
<p class="einl">Nach jeder Probe und Vorstellung kurz festhalten, was war: Proben- und Abendberichte. Sie bleiben nur auf diesem Rechner. <span class="datenstufe">nur dieser Rechner</span></p>

<div class="filter">
  <div class="feld">
    <label for="br-zr">Zeitraum</label>
    <select id="br-zr" bind:value={wahl} onchange={zeitraumGewaehlt}>
      {#each zeitraeume as z (z.id)}<option value={z.id}>{z.name}</option>{/each}
      <option value="frei">Eigene Daten</option>
    </select>
  </div>
  <div class="feld">
    <label for="br-von">Von</label>
    <input id="br-von" type="date" bind:value={von} oninput={() => (wahl = "frei")} />
  </div>
  <div class="feld">
    <label for="br-bis">Bis</label>
    <input id="br-bis" type="date" bind:value={bis} oninput={() => (wahl = "frei")} aria-invalid={!gueltig} aria-describedby={!gueltig ? "br-bis-f" : undefined} />
    {#if !gueltig}<p class="fehlertext" id="br-bis-f">Bitte zwei Daten wählen, das Ende nicht vor dem Anfang.</p>{/if}
  </div>
  <div class="feld">
    <label for="br-art">Welche</label>
    <select id="br-art" bind:value={art}>
      <option value="alle">Alle Berichte</option>
      {#each r.BERICHT_ARTEN as a (a.wert)}<option value={a.wert}>{a.text}e</option>{/each}
    </select>
  </div>
</div>
<label class="haken"><input type="checkbox" bind:checked={nurFehlende} /> <span>Nur Termine ohne Bericht</span></label>

{#if gueltig}
  <p class="stand" role="status">
    {#if alle.length}
      {fehlen ? `${zahl(fehlen, "Bericht fehlt", "Berichte fehlen")} noch.` : "Alle Berichte geschrieben."}
    {/if}
    {#if summe?.berichte}
      Publikum laut {zahl(summe.berichte, "Abendbericht", "Abendberichten")}: {summe.zuschauer} Zuschauer:innen{summe.mitZahl < summe.berichte ? ` (nur ${summe.mitZahl} davon mit Zahl)` : ""}.
    {/if}
  </p>
{/if}

{#if gueltig && zeilen.length}
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <caption class="nur-vorleser">Termine und ihre Berichte, neueste zuerst</caption>
      <thead><tr><th scope="col">Wann</th><th scope="col">Termin</th><th scope="col">Bericht</th><th scope="col"><span class="nur-vorleser">Aktion</span></th></tr></thead>
      <tbody>
        {#each zeilen as z (z.termin.id)}
          <tr>
            <td>{t.tagText(z.termin.datum)}<br /><span class="leise">{t.zeitText(z.termin)}</span></td>
            <td>{t.terminTitel(daten, z.termin)}{#if z.termin.status !== "fest"} <span class="chip">{t.statusText(z.termin.status)}</span>{/if}</td>
            <td>
              {r.berichtArtText(z.art)}<br />
              {#if z.bericht}<span class="leise">{r.berichtKurz(z.bericht)}</span>{:else}<span class="fehlt">fehlt noch</span>{/if}
            </td>
            <td class="aktion">
              <button class={z.bericht ? "knopf-2" : "knopf"} onclick={() => (offen = z.termin)} aria-label={`${z.bericht ? "Öffnen" : "Schreiben"}: ${r.berichtArtText(z.art)} vom ${t.tagText(z.termin.datum)}`}>
                {z.bericht ? "Öffnen" : "Schreiben"}
              </button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if gueltig}
  <div class="leer">
    <p>
      {#if nurFehlende && alle.length}Zu allen Terminen in diesem Zeitraum gibt es schon einen Bericht.
      {:else}In diesem Zeitraum gibt es bis heute keine festen Proben oder Vorstellungen. Berichte schreibt ihr zu Terminen, die schon stattgefunden haben.{/if}
    </p>
  </div>
{/if}

{#if offen}
  <BerichtFenster {daten} termin={offen} {aendern} schliessen={() => (offen = null)} />
{/if}

<style>
  .einl{max-width:760px;margin:0 0 14px}
  .filter{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 12px;max-width:900px}
  .stand{font-size:var(--fs-sm);color:var(--n-text-2);margin:0 0 10px}
  .stand:empty{margin:0}
  .fehlt{color:var(--sig-warnung-text);font-weight:600;font-size:var(--fs-sm)}
  .aktion{text-align:right;white-space:nowrap}
</style>
