<script>
  // Seite "Termine": alle Termine als Liste, nach Tagen gruppiert – die
  // einfache, gut vorlesbare Ansicht neben dem Wochenplan. Oben stehen die
  // Warnungen (Doppelbelegung, Ruhezeit …) für die gezeigte Auswahl.
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import * as vs from "./vorschlaege.js";
  import TerminFenster from "./TerminFenster.svelte";
  import Warnungen from "./Warnungen.svelte";

  let { daten, aendern, heute } = $props();

  // Filter: Zeitraum (oder alle) und ob Vergangenes mit angezeigt wird.
  let zeitraeume = $derived(daten.zeitraeume.filter((z) => !z.archiviert).slice().sort((x, y) => y.von.localeCompare(x.von)));
  const startZeitraum = () => daten.zeitraeume.find((z) => !z.archiviert && z.von <= heute && heute <= z.bis)?.id ?? "";
  let zeitraumId = $state(startZeitraum());
  let vergangene = $state(false);
  let zr = $derived(daten.zeitraeume.find((z) => z.id === zeitraumId) ?? null);
  let tage = $derived(t.nachTagen(daten.termine, { von: zr?.von, bis: zr?.bis, ab: vergangene ? null : heute }));
  let versteckt = $derived(vergangene ? 0 : t.nachTagen(daten.termine, { von: zr?.von, bis: zr?.bis }).reduce((n, x) => n + (x.datum < heute ? x.termine.length : 0), 0));

  let alle = $derived(k.konflikte(daten));
  let marken = $derived(k.jeTermin(k.offene(alle)));
  let sichtbar = $derived(k.zuTerminen(alle, tage.flatMap((x) => x.termine.map((y) => y.id))));
  const oeffnen = (id) => {
    const termin = daten.termine.find((x) => x.id === id);
    if (termin) offen = { termin, neu: false };
  };

  let offen = $state(null); // {termin, neu}
  function neuerTermin() {
    // Vorschlag: heute (bzw. Beginn des gewählten Zeitraums, wenn der später liegt)
    // und die einzige aktive Produktion, falls es nur eine gibt.
    const datum = zr && zr.von > heute ? zr.von : heute;
    const aktive = daten.produktionen.filter((p) => !p.archiviert);
    offen = { termin: t.neuerTermin(b.neueId(), datum, aktive.length === 1 ? aktive[0].id : null), neu: true };
  }

  const wer = (termin) => t.beteiligteAufloesen(daten, termin.beteiligte);
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Termine</h1>
  <div class="filter">
    <label for="te-zr" class="filter-label">Zeitraum</label>
    <select id="te-zr" class="eingabe" bind:value={zeitraumId}>
      <option value="">Alle Termine</option>
      {#each zeitraeume as z (z.id)}<option value={z.id}>{z.name}</option>{/each}
    </select>
    <label class="archiv-schalter"><input type="checkbox" bind:checked={vergangene} /> Vergangene zeigen{#if versteckt} ({versteckt}){/if}</label>
  </div>
  <button class="knopf" onclick={neuerTermin}>+ Termin</button>
</div>

{#if !tage.length}
  <div class="leer">
    {#if daten.termine.length}
      <p>In dieser Auswahl gibt es keine Termine{#if versteckt}, nur {versteckt} vergangene{/if}.</p>
    {:else}
      <p>Ein Termin ist alles, was im Plan steht: Probe, Vorstellung, Aufbau, Reise, Besprechung …</p>
    {/if}
    <button class="knopf" onclick={neuerTermin}>{daten.termine.length ? "Termin anlegen" : "Ersten Termin anlegen"}</button>
  </div>
{:else}
  <Warnungen {daten} liste={sichtbar} {aendern} {heute} {oeffnen} ueberschrift="Warnungen in dieser Auswahl" leer="Keine Warnungen in dieser Auswahl." />
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Zeit</th><th scope="col">Termin</th><th scope="col">Raum</th><th scope="col">Beteiligte</th><th scope="col">Status</th></tr></thead>
      {#each tage as tag (tag.datum)}
        <tbody>
          <tr class="tag"><th scope="colgroup" colspan="5">{t.tagText(tag.datum)}{#if tag.datum === heute} <span class="chip">heute</span>{/if}</th></tr>
          {#each tag.termine as termin (termin.id)}
            {@const w = wer(termin)}
            {@const zz = vs.kurzZaehlung(daten, termin.id, heute)}
            <tr class:abgesagt={termin.status === "abgesagt"}>
              <td class="zeit">{t.zeitText(termin)}</td>
              <td>
                <button class="textknopf" onclick={() => (offen = { termin, neu: false })}>{t.terminTitel(daten, termin)}</button>
                {#if t.abendspielleitungName(daten, termin)}<span class="leitung">Abendspielleitung: {t.abendspielleitungName(daten, termin)}</span>{/if}
                {#if termin.serie}<span class="chip serie">Serie{t.abweichungen(daten, termin).length ? " · eigens geändert" : ""}</span>{/if}
                {#if marken.get(termin.id)}<span class="chip warn">⚠ {k.kurzText(marken.get(termin.id))}</span>{/if}
              </td>
              <td>{t.raumText(daten, termin.raum_id) || "–"}</td>
              <td>
                {#if w.personen.length}{t.namenKurz(w.personen)}{:else if !w.offen.length}<span class="leise">–</span>{/if}
                {#if w.offen.length}<span class="chip warn">{w.offen.length === 1 ? "1 Rolle offen" : `${w.offen.length} Rollen offen`}</span>{/if}
              </td>
              <td>
                <span class="chip st-{termin.status}">{t.statusText(termin.status)}</span>
                <!-- V6b: laufende Anfrage „Zusagen einholen“ – Symbole für die Augen,
                     ganze Wörter fürs Vorleseprogramm. -->
                {#if zz}
                  <span class="zusagen-mini" title={zz.gesendet ? `Zusagen: ${zz.komme} kommen · ${zz.kann_nicht} kann nicht · ${zz.offen} ohne Antwort` : "Anfrage noch nicht beim Server"}>
                    {#if zz.gesendet}
                      <span class="nur-vorleser">Zusagen: </span>
                      <span class="z-komme"><span aria-hidden="true">✓</span> {zz.komme}<span class="nur-vorleser">{" "}{zz.komme === 1 ? "kommt" : "kommen"},</span></span>
                      <span class="z-nicht"><span aria-hidden="true">✗</span> {zz.kann_nicht}<span class="nur-vorleser">{" "}{zz.kann_nicht === 1 ? "kann" : "können"} nicht,</span></span>
                      <span class="z-offen"><span aria-hidden="true">?</span> {zz.offen}<span class="nur-vorleser">{" "}ohne Antwort</span></span>
                    {:else}
                      <span class="z-offen">Anfrage wird gesendet</span>
                    {/if}
                  </span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      {/each}
    </table>
  </div>
{/if}

{#if offen}
  <TerminFenster {daten} termin={offen.termin} neu={offen.neu} {aendern} schliessen={() => (offen = null)} />
{/if}

<style>
  .zusagen-mini{display:flex;gap:10px;margin-top:4px;font-size:var(--fs-sm);white-space:nowrap}
  .z-komme{color:var(--sig-erfolg-text);font-weight:600}
  .z-nicht{color:var(--sig-gefahr-text);font-weight:600}
  .z-offen{color:var(--n-text-2)}
  .filter{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}
  .filter select{width:auto;min-width:200px}
  .filter-label{font-size:var(--fs-sm);font-weight:600;color:var(--n-text);margin:0 -6px 0 0}
  .tag th{background:var(--n-flaeche-2);color:var(--n-text);font-size:var(--fs-sm);padding:8px 12px}
  .zeit{white-space:nowrap;font-variant-numeric:tabular-nums}
  .abgesagt td:not(:last-child){text-decoration:line-through;color:var(--n-text-2)}
  .serie{margin:0 0 0 6px}
  .leitung{display:block;font-size:var(--fs-sm);color:var(--n-text-2)}
  .warn{background:var(--sig-warnung-bg);color:var(--sig-warnung-text)}
  .st-fest{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text)}
  .st-entwurf{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel)}
  .st-abgesagt{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text)}
</style>
