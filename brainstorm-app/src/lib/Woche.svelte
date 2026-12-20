<script>
  // Eine Woche als Tabelle: Zeilen sind Räume, Spalten die sieben Tage. Das
  // Raster und die Tastatur-Wege rechnet Dispo 3000 (plan.js). Dispos eigene
  // Wochenseite passt hier nicht, sie hängt an Versand, Team und Gastspielen.
  //
  // Maus: Termin anklicken öffnet, leere Stelle legt an, Ziehen verschiebt auf
  // einen anderen Tag oder Raum. Tastatur wie in Dispo: Pfeile wandern, Eingabe
  // öffnet, N legt an, Alt+Pfeil verschiebt.
  import { tick } from "svelte";
  import * as p from "../../../dispo-app/src/lib/plan.js";
  import * as t from "../../../dispo-app/src/lib/termine.js";
  import PhasenBalken from "./PhasenBalken.svelte";
  import { kurzText } from "../../../dispo-app/src/lib/konflikte.js";
  import { personenVon } from "./planung.js";
  import { balken } from "./zeitplan.js";

  // neuIn(datum, raumId); verschieben(id, datum, raumId) -> true, wenn verschoben
  // phasen: Balken über den Tagen; phaseAuf(phase) öffnet eine
  // warnungen(termin) -> offene Warnungen des Termins oder null (konflikte.js); vorgelesen wird es mit der Beschreibung
  let { daten, start, heute, phasen, phaseAuf, beschreibung, fortBeschreibung, artKlasse, oeffnen, neuIn, verschieben, warnungen = () => null } = $props();

  let r = $derived(p.raster(daten, start, "raeume"));
  let liste = $derived(p.ziele(r));
  let rahmen = $state(null);
  const zeilenName = (z) => (z.schluessel ? z.titel : "Noch kein Raum");

  // Nur ein Feld hat den Tab-Stopp, von dort wandern die Pfeiltasten.
  let aktiv = $state("");
  let aktivGueltig = $derived(liste.some((x) => x.schluessel === aktiv) ? aktiv : (liste[0]?.schluessel ?? ""));
  async function fokus(schluessel) {
    aktiv = schluessel;
    await tick();
    rahmen?.querySelector(`[data-k="${schluessel}"]`)?.focus();
  }
  /** Einen Termin anspringen, z. B. nach dem Anlegen. */
  export async function zeigen(id) {
    await tick();
    const ziel = liste.find((x) => x.id === id && !x.fortsetzung);
    if (ziel) fokus(ziel.schluessel);
  }

  const neu = (z, s) => neuIn(r.tage[s], r.zeilen[z].schluessel || null);
  async function schieben(id, datum, raum) {
    if (await verschieben(id, datum, raum)) zeigen(id);
  }
  function taste(e, ziel) {
    const pfeil = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key);
    if (pfeil && e.altKey) {
      e.preventDefault();
      const termin = daten.termine.find((x) => x.id === ziel.id);
      if (!termin) return;
      const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0, z = ziel.z + ({ ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0);
      if (r.zeilen[z]) schieben(ziel.id, t.tagPlus(termin.datum, s), s ? undefined : r.zeilen[z].schluessel);
    } else if (pfeil && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const n = p.nachbar(liste, ziel.schluessel, e.key);
      if (n) fokus(n.schluessel);
    } else if (e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      neu(ziel.z, ziel.s);
    }
  }

  let ziehen = $state(null); // Kennung des gezogenen Termins
  function ablegen(e, z, s) {
    e.preventDefault();
    const id = ziehen;
    ziehen = null;
    if (id) schieben(id, r.tage[s], r.zeilen[z].schluessel);
  }
  const wer = (termin) => t.namenKurz(personenVon(daten, termin), 3);
</script>

<div class="rahmen" bind:this={rahmen}>
  <table>
    <caption class="nur-vorleser">Termine nach Raum und Tag, {p.wochenTitel(start)}. Pfeiltasten wandern, Eingabe öffnet, N legt an, Alt und Pfeil verschiebt.</caption>
    <!-- Breiten hier, weil sonst die Balken-Zeile über alle Spalten sie bestimmt. -->
    <colgroup><col class="erste" /><col span="7" /></colgroup>
    <thead>
      {#if balken(phasen, start).zeilen}
        <tr><td class="band" colspan="8"><div><PhasenBalken {phasen} {start} oeffnen={phaseAuf} /></div></td></tr>
      {/if}
      <tr>
        <th scope="col" class="raum">Raum</th>
        {#each r.tage as d (d)}<th scope="col" class:heute={d === heute}><span aria-hidden="true">{p.spaltenText(d)}</span><span class="nur-vorleser">{p.tagLang(d)}</span>{#if d === heute}{" "}heute{/if}</th>{/each}
      </tr>
    </thead>
    <tbody>
      {#each r.zeilen as zeile, z (zeile.schluessel || "ohne")}
        <tr>
          <th scope="row" class="raum">{zeilenName(zeile)}</th>
          {#each zeile.zellen as zelle, s (r.tage[s])}
            {@const fort = zeile.fortsetzungen[s]}
            <td class:ziel={!!ziehen} ondragover={(e) => ziehen && e.preventDefault()} ondrop={(e) => ablegen(e, z, s)}>
              {#each [...fort.map((termin) => ({ termin, f: true })), ...zelle.map((termin) => ({ termin, f: false }))] as { termin, f } (p.zielSchluessel(termin, z, s, f))}
                {@const ks = p.zielSchluessel(termin, z, s, f)}
                {@const w = f ? null : warnungen(termin)}
                <button
                  class="t {artKlasse(termin.art)}"
                  class:fort={f}
                  class:warn={!!w}
                  data-k={ks}
                  tabindex={aktivGueltig === ks ? 0 : -1}
                  aria-label={f ? fortBeschreibung(termin, r.tage[s]) : beschreibung(termin)}
                  draggable={!f}
                  ondragstart={(e) => (e.dataTransfer?.setData("text/plain", termin.id), (ziehen = termin.id))}
                  ondragend={() => (ziehen = null)}
                  onfocus={() => (aktiv = ks)}
                  onclick={() => oeffnen(termin.id)}
                  onkeydown={(e) => taste(e, { schluessel: ks, z, s, id: termin.id })}
                >
                  <b>{f ? `bis ${termin.bis}` : t.zeitText(termin)}</b>
                  <span>{termin.titel || t.artText(termin.art)}</span>
                  {#if f}<small>seit dem Vortag</small>{:else if wer(termin)}<small>{wer(termin)}</small>{/if}
                  {#if w}<small class="wz" aria-hidden="true" title={kurzText(w)}>⚠ {w.length === 1 ? "Warnung" : `${w.length} Warnungen`}</small>{/if}
                </button>
              {/each}
              {#if zelle.length || fort.length}
                <!-- Nicht im Tab-Weg: Mit der Tastatur legt N am selben Tag an. -->
                <button class="frei mehr" tabindex="-1" aria-label={`${zeilenName(zeile)}, ${p.tagLang(r.tage[s])}: weiteren Termin anlegen`} onclick={() => neu(z, s)}><span aria-hidden="true">+</span></button>
              {:else}
                {@const ks = `leer:${z}:${s}`}
                <button
                  class="frei"
                  data-k={ks}
                  tabindex={aktivGueltig === ks ? 0 : -1}
                  aria-label={`${zeilenName(zeile)}, ${p.tagLang(r.tage[s])}: nichts geplant, Eingabe legt einen Termin an`}
                  onfocus={() => (aktiv = ks)}
                  onclick={() => neu(z, s)}
                  onkeydown={(e) => taste(e, { schluessel: ks, z, s, id: null })}
                ><span aria-hidden="true">+ Termin</span></button>
              {/if}
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  /* relative: hält auch die unsichtbaren Vorlese-Texte im scrollbaren Rahmen. */
  .rahmen{position:relative;overflow-x:auto;background:#fff;border:1px solid var(--n-rand);border-radius:12px}
  table{width:100%;min-width:900px;border-collapse:collapse;table-layout:fixed;font-size:var(--fs-sm)}
  th{text-align:left;padding:8px;font-size:var(--fs-xs);color:var(--n-text-2);vertical-align:top}
  th.heute{color:var(--marke-ziegel-dunkel)}
  .raum{position:sticky;left:0;z-index:1;background:#fff}
  tbody th{font-size:var(--fs-sm);color:var(--n-text);border-top:1px solid var(--n-flaeche-3);overflow-wrap:anywhere}
  td{padding:5px;vertical-align:top;border-top:1px solid var(--n-flaeche-3);border-left:1px solid var(--n-flaeche-3)}
  .erste{width:130px}
  .band{padding:0;border:0;border-bottom:1px solid var(--n-flaeche-3)}
  .band div{display:grid;grid-template-columns:130px repeat(7,minmax(0,1fr))}
  td.ziel{outline:1px dashed var(--n-muted);outline-offset:-2px}
  .t{display:block;width:100%;border:2px dotted var(--n-muted);border-radius:6px;background:#fff;padding:4px 7px;margin-bottom:5px;text-align:left;font:inherit;font-size:var(--fs-xs);line-height:1.3;color:var(--n-text);cursor:pointer;overflow-wrap:anywhere}
  .t b,.t span,.t small{display:block}
  .t b{font-variant-numeric:tabular-nums}
  .t small{font-size:inherit;color:var(--n-text-2)}
  .t:hover{border-color:var(--marke-ziegel)}
  .t.vor{background:var(--marke-ziegel-tint);border-color:var(--marke-ziegel)}
  .t.tech{background:var(--n-flaeche-2)}
  .t.reise{border-style:dashed;background:var(--n-flaeche-2)}
  .t.warn{box-shadow:inset 3px 0 0 var(--sig-warnung)}
  .t small.wz{margin-top:3px;font-weight:600;color:var(--sig-warnung-text)}
  .t.fort{border-top:0;border-top-left-radius:0;border-top-right-radius:0}
  .frei{display:block;width:100%;min-height:54px;border:1px dashed transparent;border-radius:6px;background:none;color:transparent;font:inherit;font-size:var(--fs-xs);cursor:pointer}
  .frei.mehr{min-height:26px}
  td:hover>.frei,.frei:focus-visible{border-color:var(--n-muted);color:var(--n-text-2)}
</style>
