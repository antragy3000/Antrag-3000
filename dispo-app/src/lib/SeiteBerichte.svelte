<script>
  // Seite "Berichte" (Etappe D2c): Proben- und Abendberichte schreiben.
  // Die Liste zeigt vergangene feste Proben, Endproben und Vorstellungen –
  // mit oder ohne Bericht. Probenberichte bleiben auf diesem
  // Rechner (Stufe 1), Abendberichte gehen verschlüsselt ans Team (Stufe 2).
  import * as r from "./berichte.js";
  import * as t from "./termine.js";
  import { datumGueltig } from "./bestand.js";
  import BerichtFenster from "./BerichtFenster.svelte";
  import * as bp from "./berichtPdf.js";
  import { pdfSpeichern } from "./tresor.js";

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
  // PDF speichern (D2c-2): ein Bericht oder die Zuschauer-Übersicht.
  let meldung = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);
  async function pdf(dok, name) {
    meldung = "";
    fehler = "";
    arbeitet = true;
    try {
      const pfad = await pdfSpeichern(dok, name);
      if (pfad) meldung = `Gespeichert: ${pfad}`;
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
  function berichtPdf(termin) {
    const m = bp.berichtModell(daten, termin.id, { stand: heute });
    if (m) pdf(bp.berichtDok(m), `${m.artText} ${termin.datum} ${t.terminTitel(daten, termin)}`);
  }
  function uebersichtPdf() {
    pdf(bp.uebersichtDok(bp.uebersichtModell(daten, { von, bis, heute, stand: heute })), `Zuschauer-Übersicht ${von} bis ${bis}`);
  }
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Berichte</h1>
  <button class="knopf-2" disabled={!gueltig || arbeitet} onclick={uebersichtPdf}>Zuschauer-Übersicht als PDF …</button>
</div>
<p class="einl">Nach jeder Probe und Vorstellung kurz festhalten, was war: Proben- und Abendberichte. Probenberichte bleiben nur auf diesem Rechner. Abendberichte bekommen auch die anderen Planungsrechner deines Teams, verschlüsselt.</p>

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

<p class="meldung-text" role="status">{meldung}</p>
{#if fehler}<p class="fehlertext" role="alert">{fehler}</p>{/if}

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
              {#if z.bericht}
                <button class="knopf-2" disabled={arbeitet} onclick={() => berichtPdf(z.termin)} aria-label={`PDF: ${r.berichtArtText(z.art)} vom ${t.tagText(z.termin.datum)}`}>PDF …</button>
              {/if}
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
  .aktion button + button{margin-left:6px}
  .meldung-text{font-size:var(--fs-sm);color:var(--n-text-2);margin:8px 0}
  .meldung-text:empty{margin:0}
</style>
