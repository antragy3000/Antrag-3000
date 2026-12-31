<script>
  // Eine Karte auf der Tafel: Zettel, Text, Form, Bild, Rahmen oder Zeichnung.
  // Maus und Tasten behandelt Tafel.svelte für alle Karten gemeinsam; hier
  // wird nur gezeigt und getippt.
  import { tick } from "svelte";
  import { TEXT_MAX } from "./blattinhalt.js";
  import { ARTEN, FARBEN, HELLE, schriftVon, SEITEN, STRICHFARBEN } from "./tafel.js";
  import { strichPfad } from "./geometrie.js";

  // groesse: {b, h} während des Ziehens an der Ecke; ecke: Griff zeigen?
  // bildAdresse(Kennung) -> Promise mit der Adresse fürs <img>
  let { k, bildAdresse, an = false, tippt = false, groesse = null, ecke = false, start = false, schreiben, fertig } = $props();

  let b = $derived(groesse?.b ?? k.b);
  let h = $derived(groesse?.h ?? k.h);
  let farbe = $derived(k.art === "strich" ? STRICHFARBEN[k.f][1] : FARBEN[k.f ?? 5][1]);
  let dunkel = $derived(k.art !== "strich" && k.f >= HELLE);
  let name = $derived(`${ARTEN[k.art].name}${k.text ? `: ${k.text}` : k.art === "strich" ? "" : k.art === "bild" ? " ohne Beschreibung" : ", leer"}`);
  let pfad = $derived(k.art === "strich" ? strichPfad(k.punkte, k.dicke) : "");
  // Text und Überschriften wachsen mit dem Inhalt, der Rest hat eine feste Größe.
  let hoehe = $derived(k.art === "text" ? "" : k.art === "zettel" ? `min-height:${h}px;` : `height:${h}px;`);

  // Beim Öffnen: Feld anspringen und alles markieren, damit man gleich lostippt.
  function feld(el) {
    tick().then(() => {
      el.focus({ preventScroll: true });
      el.select();
    });
  }
  // Tippt jemand anderes gleichzeitig in derselben Karte, bleibt der eigene
  // Cursor an seiner Stelle im Text. Ohne das spränge er ans Ende.
  function mitlesen(el, text) {
    el.value = text;
    return {
      update(neu) {
        if (el.value === neu) return;
        const alt = el.value, { selectionStart: von, selectionEnd: bis } = el;
        let a = 0, e = 0;
        while (a < alt.length && a < neu.length && alt[a] === neu[a]) a++;
        while (e < alt.length - a && e < neu.length - a && alt[alt.length - 1 - e] === neu[neu.length - 1 - e]) e++;
        const ort = (n) => (n <= a ? n : Math.max(a, n + (n >= alt.length - e ? neu.length - alt.length : 0)));
        el.value = neu;
        el.setSelectionRange(ort(von), ort(bis));
      },
    };
  }
  function taste(e) {
    if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && !e.isComposing)) {
      e.preventDefault();
      fertig(true);
    }
  }

  // Zwei Schritte, damit das Bild nur bei einem ANDEREN Bild neu aufgebaut
  // wird, nicht bei jedem Verschieben (sonst flackert es).
  let bildId = $derived(k.bild);
  let adresseVom = $derived(bildId && bildAdresse(bildId));
</script>

{#snippet inhalt()}
  <!-- Der Text steht immer in der Seite und gibt dem Feld darüber seine Größe. -->
  <span class="text"><span class="t" class:weg={tippt}>{k.text || "\u00a0"}{tippt ? "\u200b" : ""}</span>{#if tippt}<textarea
        use:mitlesen={k.text}
        use:feld
        aria-label={k.art === "rahmen" ? "Name des Rahmens" : k.art === "bild" ? "Beschreibung des Bildes" : `Text: ${ARTEN[k.art].name}`}
        maxlength={TEXT_MAX}
        oninput={(e) => schreiben(e.currentTarget.value)}
        onkeydown={taste}
        onblur={() => fertig(false)}
      ></textarea>{/if}</span>
{/snippet}

<!-- Beim Tippen ist die Karte nur noch Hülle um das Textfeld, sonst ein Knopf. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="k {k.art} {k.form ?? ''}"
  class:an
  class:dunkel
  class:start
  data-k={k.id}
  tabindex="0"
  role={tippt ? "group" : "button"}
  aria-pressed={tippt ? undefined : an}
  aria-label={name}
  style="left:{k.x}px;top:{k.y}px;width:{b}px;{hoehe}--f:{farbe}{k.schrift || dunkel ? `;color:${schriftVon(k)}` : ""}{k.seite ? `;text-align:${SEITEN[k.seite][1]}` : ""}"
>
  {#if k.art === "strich"}
    <svg width={b} height={h} aria-hidden="true"><path class="breit" d={pfad} /><path d={pfad} /></svg>
  {:else if k.art === "rahmen"}
    <svg class="rand" aria-hidden="true"><rect width="100%" height="100%" rx="10" /></svg>
    <span class="titel" class:mittig={k.seite === 2} class:rechts={k.seite === 3}>{@render inhalt()}</span>
  {:else if k.art === "bild"}
    {#await adresseVom}
      <span class="platz" data-bild-laedt></span>
    {:then adresse}
      <img src={adresse} alt="" draggable="false" />
    {:catch}
      <span class="platz">Bild fehlt</span>
    {/await}
    {#if k.text || tippt}<span class="beschreibung">{@render inhalt()}</span>{/if}
  {:else if k.form === "raute"}
    <svg class="raute" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M50 1L99 50L50 99L1 50z" /></svg>
    {@render inhalt()}
  {:else}
    {@render inhalt()}
  {/if}
  {#if ecke}<span class="ecke" data-ecke aria-hidden="true"></span>{/if}
</div>

<style>
  .k{position:absolute;color:var(--n-text);overflow-wrap:anywhere;white-space:pre-wrap;cursor:move;line-height:1.3}
  .k:focus-visible{outline:calc(3px / var(--z)) solid var(--marke-ziegel);outline-offset:calc(3px / var(--z))}
  .an{outline:calc(2px / var(--z)) solid var(--marke-ziegel);outline-offset:calc(2px / var(--z))}
  .start{outline:calc(3px / var(--z)) dashed var(--marke-ziegel);outline-offset:calc(4px / var(--z))}
  .zettel{background:var(--f);padding:13px 14px;font-size:17px;box-shadow:0 1px 2px rgb(18 58 94/.2),0 6px 14px rgb(18 58 94/.08)}
  .text{position:relative;display:block}
  .k.text{font-size:26px;font-weight:700;line-height:1.2;padding:4px 6px}
  .form{display:grid;place-items:center;text-align:center;padding:14px;font-size:17px;background:var(--f);border:2px solid var(--n-text-2);border-radius:10px}
  .form .text{width:100%}
  .kreis{border-radius:50%;padding:12%}
  .raute{background:none;border:0;border-radius:0;padding:18%}
  svg.raute{position:absolute;inset:0;width:100%;height:100%;padding:0;z-index:-1}
  .k.raute{isolation:isolate}
  svg.raute path{fill:var(--f);stroke:var(--n-text-2);stroke-width:2;vector-effect:non-scaling-stroke}
  /* Rahmen: nur Name und Rand lassen sich greifen. So kann man in einem großen
     Rahmen die Ansicht schieben, ohne ihn aus Versehen zu verrücken. */
  .rahmen{pointer-events:none;border-radius:10px;background:rgb(255 255 255/.55)}
  .rand{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  .rand rect{fill:none;stroke:var(--n-muted);stroke-width:calc(1.5px / var(--z));pointer-events:stroke}
  .titel{position:absolute;left:0;bottom:calc(100% + 4px);max-width:100%;min-width:90px;padding:2px 8px;font-weight:700;font-size:17px;pointer-events:auto;border-radius:6px}
  .titel.mittig,.titel.rechts{right:0;width:fit-content;margin-left:auto}
  .titel.mittig{margin-right:auto}
  .titel:hover{background:rgb(255 255 255/.8)}
  .bild img,.platz{display:block;width:100%;height:100%;border-radius:3px;box-shadow:0 1px 2px rgb(18 58 94/.2),0 6px 14px rgb(18 58 94/.08)}
  .platz{display:grid;place-items:center;background:var(--n-flaeche-3);color:var(--n-text-2);font-size:17px}
  .beschreibung{position:absolute;left:0;top:calc(100% + 5px);width:100%;font-size:15px;padding:0 2px}
  .strich{pointer-events:none;cursor:move}
  .strich svg{display:block;overflow:visible}
  .strich path{fill:var(--f);pointer-events:auto}
  .strich .breit{stroke:transparent;stroke-width:14;fill:none;pointer-events:stroke}
  .ecke{position:absolute;right:calc(-9px / var(--z));bottom:calc(-9px / var(--z));width:calc(18px / var(--z));height:calc(18px / var(--z));background:#fff;border:calc(2px / var(--z)) solid var(--marke-ziegel);border-radius:50%;cursor:nwse-resize;pointer-events:auto}
  /* Weißer Ring unter der Auswahl: So bleibt sie auch über einer dunklen Karte sichtbar. */
  .k.an:not(.rahmen,.strich),.k:focus-visible:not(.rahmen,.strich){box-shadow:0 0 0 calc(6px / var(--z)) #fff}
  .k.start:not(.rahmen,.strich){box-shadow:0 0 0 calc(9px / var(--z)) #fff}
  .weg{visibility:hidden}
  textarea{position:absolute;inset:0;width:100%;height:100%;border:0;padding:0;margin:0;background:none;resize:none;overflow:hidden;font:inherit;color:inherit;text-align:inherit;line-height:inherit;outline:none;white-space:pre-wrap;overflow-wrap:anywhere;cursor:text}
  .dunkel textarea::selection{background:#fff;color:#1a1a1a}
</style>
