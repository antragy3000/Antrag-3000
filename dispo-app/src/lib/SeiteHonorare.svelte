<script>
  // Seite "Honorare" (Etappe D2e-1): Vereinbarungen je Person und
  // Produktion, Summen und Vertragsstand. Nur dieser Rechner (Stufe 1).
  import * as b from "./bestand.js";
  import * as h from "./honorare.js";
  import HonorarFenster from "./HonorarFenster.svelte";

  let { daten, aendern } = $props();

  let produktionId = $state(null);
  let mitArchiv = $state(false);
  let gruppen = $derived(h.uebersicht(daten, { produktionId, mitArchiv }));
  let gesamt = $derived(gruppen.reduce((s, g) => s + g.summe, 0));
  let fehlend = $derived(gruppen.reduce((s, g) => s + g.zeilen.filter((z) => z.vertragFehlt).length, 0));
  const auswahl = b.sichtbar(daten.produktionen, true, "titel");

  let fenster = $state(null); // { honorar, neu }
  function neu(personId = null, prodId = null) {
    fenster = { honorar: { ...h.leerHonorar(b.neueId()), person_id: personId, produktion_id: prodId ?? produktionId }, neu: true };
  }
  const zeitraum = (r) => (r.von && r.bis ? (r.von === r.bis ? b.datumDeutsch(r.von) : `${b.datumDeutsch(r.von)} – ${b.datumDeutsch(r.bis)}`) : "–");
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Honorare <span class="datenstufe">nur dieser Rechner</span></h1>
  <button class="knopf" onclick={() => neu()}>+ Vereinbarung</button>
</div>
<p class="einl leise">
  Je Person und Produktion eine Vereinbarung – aus Posten wie „Pauschale“ oder „je Vorstellung“. Tage, Vorstellungen und Stunden zählt Dispo aus den festen
  Terminen. Honorare und Verträge verlassen diesen Rechner nie.
</p>

<div class="filter">
  <div class="feld">
    <label for="hon-prod">Produktion</label>
    <select id="hon-prod" bind:value={produktionId}>
      <option value={null}>alle Produktionen</option>
      {#each auswahl as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
    </select>
  </div>
  <label class="haken"><input type="checkbox" bind:checked={mitArchiv} /> <span>Archivierte Produktionen zeigen</span></label>
</div>

{#if gruppen.length}
  <p class="stand" role="status">
    Zusammen {h.euro(gesamt)}{#if fehlend}{" · "}<span class="fehlt">{fehlend === 1 ? "1 Vertrag fehlt" : `${fehlend} Verträge fehlen`}</span>{/if}.
  </p>
  {#each gruppen as g (g.produktion.id)}
    <section class="gruppe" aria-labelledby={`hon-${g.produktion.id}`}>
      <h2 id={`hon-${g.produktion.id}`}>„{g.produktion.titel}“ <span class="leise klein">{h.euro(g.summe)}</span></h2>
      {#if g.zeilen.length}
        <div class="tabelle-rahmen">
          <table class="tabelle">
            <caption class="nur-vorleser">Honorare für „{g.produktion.titel}“</caption>
            <thead>
              <tr><th scope="col">Person</th><th scope="col">Vereinbarung</th><th scope="col">Zeitraum</th><th scope="col">Vertrag</th><th scope="col" class="zahl">Betrag</th></tr>
            </thead>
            <tbody>
              {#each g.zeilen as z (z.h.id)}
                <tr>
                  <td><button class="textknopf" onclick={() => (fenster = { honorar: z.h, neu: false })} aria-label={`Vereinbarung von ${z.person?.rufname ?? "?"} öffnen`}>{z.person?.rufname ?? "?"}</button></td>
                  <td>{h.postenText(z.r) || "–"}{#if z.r.posten.some((p) => p.eigen)} <span class="chip">eigene Menge</span>{/if}</td>
                  <td>{zeitraum(z.r)}</td>
                  <td>{#if z.vertragFehlt}<span class="fehlt">{h.vertragText(z.h.vertrag)}</span>{:else}{h.vertragText(z.h.vertrag)}{/if}</td>
                  <td class="zahl">{h.euro(z.r.summe)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
      {#if g.ohne.length}
        <div class="ohne">
          <span class="leise klein">Eingeplant, aber noch ohne Vereinbarung:</span>
          {#each g.ohne as p (p.id)}
            <button class="knopf-2 klein-knopf" onclick={() => neu(p.id, g.produktion.id)} aria-label={`Vereinbarung für ${p.rufname} in „${g.produktion.titel}“ anlegen`}>+ {p.rufname}</button>
          {/each}
        </div>
      {/if}
    </section>
  {/each}
{:else}
  <div class="leer">
    <p>Noch keine Honorare. Legt eine Vereinbarung an, sobald jemand in einer Produktion mitarbeitet – Proben- und Vorstellungstage zählt Dispo dann mit.</p>
    <button class="knopf" onclick={() => neu()}>Erste Vereinbarung anlegen</button>
  </div>
{/if}

{#if fenster}
  <HonorarFenster {daten} honorar={fenster.honorar} neu={fenster.neu} {aendern} schliessen={() => (fenster = null)} />
{/if}

<style>
  .einl{max-width:760px;margin:0 0 14px}
  .filter{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:flex-end;max-width:900px}
  .filter .feld{min-width:240px}
  .haken{display:flex;align-items:center;gap:8px;margin-bottom:12px}
  .haken input{width:auto}
  .stand{font-size:var(--fs-sm);color:var(--n-text-2);margin:0 0 10px}
  .fehlt{color:var(--sig-warnung-text);font-weight:600}
  .gruppe{margin:0 0 18px}
  .gruppe h2{font-size:var(--fs-base, 1rem);margin:0 0 6px}
  .zahl{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .ohne{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
  .klein-knopf{padding:2px 10px;font-size:var(--fs-sm)}
</style>
