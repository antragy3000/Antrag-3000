<script>
  // Eine Karte im Moodboard: Bild mit Titel, Farbreihe oder Notiz. Klick wählt
  // sie aus, bearbeitet wird daneben (MoodAngaben.svelte).
  import { ARTEN } from "./moodboard.js";
  import { FARBEN, HELLE, schriftVon } from "./tafel.js";
  import { farbname } from "./farben.js";

  // marke: "davor" | "danach" | "" – wohin beim Ziehen abgelegt würde; markeFarbe: zieht jemand anderes, dessen Farbe
  // bei: [{name, farbe}] andere, die diese Karte gerade gewählt haben
  let { k, bildAdresse, an, bei = [], fest = false, gezogen, marke, markeFarbe = undefined, waehlen, schreiben, ziehen, ziehEnde } = $props();

  // Zwei Schritte, damit das Bild nur bei einem ANDEREN Bild neu aufgebaut
  // wird, nicht bei jeder Änderung (sonst flackert es).
  let bildId = $derived(k.bild);
  let adresseVom = $derived(bildId && bildAdresse(bildId));
  let name = $derived.by(() => {
    if (k.art === "farben") return `Farbreihe${k.text ? ` „${k.text}“` : ""}: ${k.farben.map(farbname).join(", ")}`;
    return ARTEN[k.art] + (k.text ? `: ${k.text}` : k.art === "bild" ? " ohne Titel" : ", leer");
  });
</script>

<button
  class="k {k.art} {marke}"
  class:an
  class:gezogen
  class:bei={bei.length}
  style:--bei={bei[0]?.farbe}
  style:--balken={markeFarbe}
  data-k={k.id}
  aria-label={name + (bei.length ? `, gerade gewählt von ${bei.map((p) => p.name).join(" und ")}` : "")}
  aria-pressed={an}
  draggable={!fest}
  onclick={waehlen}
  ondblclick={schreiben}
  ondragstart={ziehen}
  ondragend={ziehEnde}
  style:background={k.art === "notiz" ? FARBEN[k.f][1] : undefined}
  style:color={k.art === "notiz" && k.f >= HELLE ? schriftVon({ f: k.f }) : undefined}
>
  {#if bei.length}<span class="wer" aria-hidden="true">{bei.map((p) => p.name).join(", ")}</span>{/if}
  {#if k.art === "bild"}
    <span class="foto" style="aspect-ratio:{k.b}/{k.h}">
      {#await adresseVom}
        <span data-bild-laedt></span>
      {:then adresse}
        <img src={adresse} alt="" draggable="false" decoding="async" />
      {:catch}
        <span class="fehlt">Bild fehlt</span>
      {/await}
    </span>
    {#if k.text}<span class="titel">{k.text}</span>{/if}
  {:else if k.art === "farben"}
    <span class="reihe">{#each k.farben as f, i (i)}<span style="background:{f}"></span>{/each}</span>
    {#if k.text}<span class="titel">{k.text}</span>{/if}
  {:else if k.text}{k.text}{:else}<span class="nichts" class:hell={k.f >= HELLE}>Leere Notiz</span>{/if}
</button>

<style>
  .k{display:block;position:relative;width:100%;margin:0 0 14px;padding:0;border:0;background:#fff;border-radius:6px;font:inherit;color:var(--n-text);text-align:left;cursor:pointer;break-inside:avoid;box-shadow:0 1px 2px rgb(18 58 94/.16)}
  .k.an{outline:3px solid var(--marke-ziegel);outline-offset:2px}
  .k:focus-visible{outline:3px solid var(--marke-ziegel);outline-offset:2px;box-shadow:0 0 0 2px #fff,0 0 0 7px var(--marke-ziegel-tint)}
  .k.bei:not(.an){outline:3px solid var(--bei);outline-offset:2px}
  .wer{position:absolute;z-index:1;right:4px;top:4px;padding:1px 7px;border-radius:9px;background:var(--bei);color:#fff;font-size:var(--fs-xs);font-weight:600}
  .gezogen{opacity:.45}
  /* Balken dort, wo die gezogene Karte landen würde. Innen, weil er am Spaltenrand sonst in die nächste Spalte rutscht. */
  .davor::before,.danach::after{content:"";position:absolute;z-index:1;left:0;right:0;height:6px;background:var(--balken,var(--marke-ziegel));box-shadow:0 0 0 2px #fff}
  .davor::before{top:0}
  .danach::after{bottom:0}
  .foto{display:block;width:100%;background:var(--n-flaeche-3);border-radius:6px;overflow:hidden}
  img{display:block;width:100%;height:100%;object-fit:cover}
  .fehlt{display:grid;place-items:center;height:100%;color:var(--n-text-2)}
  .titel{display:block;padding:8px 11px 10px;font-size:var(--fs-sm);overflow-wrap:anywhere;white-space:pre-wrap}
  .reihe{display:flex;height:120px;border-radius:6px;overflow:hidden}
  .reihe span{flex:1}
  .notiz{padding:14px 15px;border-radius:4px;font-size:17px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere}
  .nichts{color:var(--n-text-2);font-style:italic}
  .nichts.hell{color:inherit}
</style>
