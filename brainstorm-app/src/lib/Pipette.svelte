<script>
  // Fenster „Pipette“: Farben direkt aus dem Bild holen. Mit der Maus klicken
  // oder mit den Pfeiltasten das Kreuz bewegen und Eingabe drücken.
  import { onMount } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { FARBEN_MAX } from "./moodboard.js";
  import { farbname, mittel } from "./farben.js";
  import { aufFlaeche } from "./bildlager.js";

  // reihen: [{id, name}]; fertig(farben, reiheId | null)
  let { k, bildAdresse, reihen, fertig, schliessen } = $props();

  let flaeche = $state(null);
  let bereit = $state(false);
  let ort = $state.raw({ x: 0.5, y: 0.5 }); // Kreuz, Anteil der Breite und Höhe
  let farbe = $state(null); // Farbe unter dem Kreuz
  let farben = $state.raw([]);
  let ziel = $state("");
  let fehler = $state("");
  let ansage = $state("");
  let stift;

  onMount(async () => {
    try {
      stift = await aufFlaeche(await bildAdresse(k.bild), 1200, flaeche);
      bereit = true;
      lesen();
    } catch {
      fehler = "Das Bild lässt sich nicht öffnen.";
    }
  });

  function lesen() {
    const { width: b, height: h } = flaeche;
    const x = Math.min(b - 1, Math.floor(ort.x * b)), y = Math.min(h - 1, Math.floor(ort.y * h));
    farbe = mittel(stift.getImageData(Math.max(0, x - 1), Math.max(0, y - 1), 3, 3).data);
  }
  function hin(x, y) {
    ort = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    if (bereit) lesen();
  }
  function maus(e) {
    const r = flaeche.getBoundingClientRect();
    hin((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  }
  function nehmen() {
    if (!farbe) return;
    if (farben.includes(farbe)) return (ansage = "Diese Farbe hast du schon.");
    if (farben.length >= FARBEN_MAX) return (ansage = `Mehr als ${FARBEN_MAX} Farben passen nicht in eine Farbreihe.`);
    farben = [...farben, farbe];
    ansage = `${farbname(farbe)} genommen.`;
  }
  function taste(e) {
    const r = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (r) {
      const s = e.shiftKey ? 0.05 : 0.01;
      hin(ort.x + r[0] * s, ort.y + r[1] * s);
      ansage = farbe ? farbname(farbe) : "durchsichtig";
    } else if (e.key === "Enter" || e.key === " ") nehmen();
    else return;
    e.preventDefault();
  }
  function absenden() {
    if (!farben.length) throw new Error("Klick erst im Bild auf eine Farbe.");
    fertig(farben, ziel || null);
  }
</script>

<Dialog titel="Pipette" knopf={ziel ? "In die Farbreihe legen" : "Farbreihe anlegen"} speichern={absenden} {schliessen}>
  <p class="leise klein" id="pi-hilfe">Klick auf eine Stelle im Bild, um ihre Farbe zu nehmen. Mit der Tastatur: Pfeiltasten bewegen das Kreuz, Eingabe nimmt die Farbe.</p>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  <div class="bild">
    <!-- role="application": Vorleseprogramme reichen die Pfeiltasten an uns weiter. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="rahmen" role="application" aria-label={`Bild${k.text ? ` „${k.text}“` : ""}, Farbe wählen`} aria-describedby="pi-hilfe" tabindex="0" onpointermove={maus} onpointerdown={(e) => (maus(e), nehmen())} onkeydown={taste}>
      <canvas bind:this={flaeche}></canvas>
      {#if bereit}<span class="kreuz" style="left:{ort.x * 100}%;top:{ort.y * 100}%;background:{farbe ?? 'transparent'}"></span>{/if}
    </div>
  </div>
  <div class="genommen">
    <span class="jetzt"><span class="unterm-kreuz" style="background:{farbe ?? 'transparent'}"></span>{farbe ? `${farbname(farbe)}, ${farbe}` : "durchsichtig"}</span>
    <ul aria-label="Genommene Farben">
      {#each farben as f (f)}
        <li><button type="button" style="background:{f}" aria-label={`${farbname(f)} wieder entfernen`} title="Wieder entfernen" onclick={() => (farben = farben.filter((x) => x !== f))}></button></li>
      {/each}
    </ul>
  </div>
  <p class="nur-vorleser" role="status">{ansage}</p>
  {#if reihen.length}
    <div class="feld">
      <label for="pi-ziel">Wohin?</label>
      <select id="pi-ziel" bind:value={ziel}>
        <option value="">in eine neue Farbreihe</option>
        {#each reihen as r (r.id)}<option value={r.id}>zu „{r.name}“</option>{/each}
      </select>
    </div>
  {/if}
</Dialog>

<style>
  .bild{text-align:center;margin-bottom:12px}
  .rahmen{position:relative;display:inline-block;line-height:0;cursor:crosshair;touch-action:none;max-width:100%}
  canvas{max-width:100%;max-height:48vh;border-radius:6px}
  .kreuz{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1.5px #123a5e,inset 0 0 0 1.5px #123a5e;pointer-events:none}
  .genommen{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;min-height:40px;margin-bottom:12px;font-size:var(--fs-sm)}
  .jetzt{display:flex;align-items:center;gap:8px;min-width:210px}
  .unterm-kreuz{width:34px;height:34px;border-radius:6px;border:1px solid var(--n-muted)}
  ul{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0}
  li button{width:34px;height:34px;border-radius:6px;border:1px solid var(--n-muted);cursor:pointer;padding:0;display:block}
</style>
