<script>
  // Zeitplan als PDF (B5a): Wochenplan (eine oder mehrere Wochen) oder
  // Überblick (Phasen, Vorstellungen, Dafür/Dagegen). Was aufs Blatt darf,
  // steht in ausgabe.js; Rust zeichnet das PDF und fragt, wohin damit.
  import { untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { kalenderwoche, wochenStart } from "../../../dispo-app/src/lib/plan.js";
  import { ueberblick, wochenPruefen, wochenplan } from "./ausgabe.js";
  import { heuteTag } from "./tage.js";
  import { variantenName } from "./zeitplan.js";

  // art: "woche" oder "ueberblick" (Vorauswahl), woche: Montag der gezeigten Woche,
  // projekt: Name fürs Blatt, fertig(pfad): nach dem Speichern
  let { plan, leute, art, woche, projekt, fertig, schliessen } = $props();

  const varianten = untrack(() => plan.varianten());
  const ALLE = "alle";
  let f = $state(untrack(() => ({ art, von: woche ?? wochenStart(heuteTag()), bis: woche ?? wochenStart(heuteTag()), v: plan.aktiveVariante() ?? null })));
  let wochen = $derived(wochenPruefen(f.von, f.bis));
  let welche = $derived(f.v === ALLE ? varianten.map((x) => x.id) : [f.v]);
  let wochenAnsage = $derived(wochen.fehler || (wochen.wochen === 1 ? `KW ${kalenderwoche(wochen.von)}, eine Woche.` : `KW ${kalenderwoche(wochen.von)} bis KW ${kalenderwoche(wochen.bis)}, ${wochen.wochen} Wochen.`));

  async function absenden() {
    const stand = heuteTag();
    let a;
    if (f.art === "woche") {
      if (wochen.fehler) throw new Error(wochen.fehler);
      a = wochenplan(plan, leute, { von: wochen.von, bis: wochen.bis, v: f.v === ALLE ? null : f.v, projekt, stand });
    } else a = ueberblick(plan, leute, { varianten: welche, projekt, stand });
    const pfad = await invoke("pdf_speichern", { dok: JSON.stringify(a.dok), name: a.name });
    if (pfad) fertig(pfad); // abgebrochen: Fenster bleibt offen
  }
  // Beim Wochenplan gibt es kein „alle Varianten“: Termine zweier Fassungen gehören nicht auf ein Blatt.
  $effect(() => {
    if (f.art === "woche" && f.v === ALLE) f.v = plan.aktiveVariante();
  });
</script>

<Dialog titel="Als PDF speichern" knopf="Speichern …" speichern={absenden} {schliessen}>
  <fieldset class="feld">
    <legend>Was soll aufs Blatt?</legend>
    <label class="haken"><input type="radio" name="pdf-art" value="woche" bind:group={f.art} /><span>Wochenplan: jeder Tag mit Zeit, Art, Raum und Beteiligten</span></label>
    <label class="haken"><input type="radio" name="pdf-art" value="ueberblick" bind:group={f.art} /><span>Überblick: Phasen, Vorstellungen{varianten.length > 1 ? ", Dafür und Dagegen" : ""}</span></label>
  </fieldset>
  {#if f.art === "woche"}
    <div class="zwei">
      <div class="feld">
        <label for="pdf-von">Erste Woche</label>
        <input id="pdf-von" type="date" bind:value={f.von} aria-describedby="pdf-wochen" />
      </div>
      <div class="feld">
        <label for="pdf-bis">Letzte Woche</label>
        <input id="pdf-bis" type="date" bind:value={f.bis} aria-describedby="pdf-wochen" />
      </div>
    </div>
    <p class={["klein", wochen.fehler && "fehler-text"]} id="pdf-wochen" aria-live="polite">Ein beliebiger Tag der Woche genügt. {wochenAnsage}</p>
  {/if}
  {#if varianten.length > 1}
    <div class="feld">
      <label for="pdf-variante">Variante</label>
      <select id="pdf-variante" bind:value={f.v}>
        {#each varianten as v, i (v.id)}<option value={v.id}>{variantenName(v, i)}</option>{/each}
        {#if f.art === "ueberblick"}<option value={ALLE}>Alle Varianten untereinander</option>{/if}
      </select>
    </div>
  {/if}
  <p class="klein">Auf dem Blatt steht, dass es ein Entwurf ist. Warnungen, Abwesenheiten und Begründungen zu „bewusst so“ kommen nicht darauf.</p>
</Dialog>

<style>
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .fehler-text{color:var(--sig-gefahr-text)}
</style>
