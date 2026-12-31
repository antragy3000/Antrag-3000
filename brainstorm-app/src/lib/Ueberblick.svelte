<script>
  // Die Grobplanung: Phasen als Balken auf einer Zeitachse, die
  // früheste oben, darunter die Vorstellungstage als Rauten. Ziehen verschiebt
  // eine Phase samt ihren Terminen, an den Enden ziehen ändert die Länge,
  // Anklicken wählt sie aus und zeigt ihre Knöpfe, Doppelklick springt in die
  // Feinplanung. Zoomen macht die Achse gröber oder feiner. Alles geht auch mit
  // der Tastatur.
  import { tick, untrack } from "svelte";
  import { tagAusNummer, tagNummer } from "../../../dispo-app/src/lib/termine.js";
  import { tagLang, wochenStart, wochenTitel } from "../../../dispo-app/src/lib/plan.js";
  import { heuteTag } from "./tage.js";
  import { zoomFaktor } from "./zoomgeste.js";
  import { ZOOM, bereich, dauerText, gezogen, phasenArt, raster, spanne, verschiebung } from "./zeitplan.js";

  // tage: [{datum, anzahl}] mit Vorstellungen; zahlen: Phase -> Anzahl ihrer Termine
  // stufe: Bildpunkte je Tag, null = alles zeigen; merk.schub: wie weit nach rechts gerollt
  // gewandert(n): Satz „3 Termine sind mitgewandert.“ oder ""
  // warnZahlen: Phase -> Anzahl offener Warnungen ihrer Termine
  let { plan, phasen, tage, zahlen, warnZahlen = new Map(), name, melde, gewandert, phaseAuf, phaseWeg, zurWoche, stufe = $bindable(null), merk } = $props();

  let liste = $state(null);
  const element = (id) => liste?.querySelector(`[data-phase="${id}"]`);
  /** Phase anspringen; ohne Kennung die Fläche, damit der Fokus nicht verloren geht. */
  export async function zeigen(id) {
    await tick();
    const el = element(id);
    if (!el) return liste?.focus();
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // ---- Achse ----
  // Während des Ziehens bleibt die Achse stehen, sonst liefe sie unter der Maus weg.
  const LINKS = 199; // davor: Rand 18, Linie 1, Namensspalte 180
  let sichtBreite = $state(0), geschoben = $state(0);
  let frei = $derived(Math.max(240, sichtBreite - LINKS - 19)); // so breit ist die Achse, wenn alles ins Bild passt
  let alle = $derived([...phasen, ...tage.map(({ datum }) => ({ von: datum, bis: datum }))]);
  let achse = $derived(bereich(alle, heuteTag(), stufe ? frei / stufe : 0));
  let proTag = $derived(stufe ?? frei / (achse.bis - achse.von));
  let bahnBreite = $derived((achse.bis - achse.von) * proTag);
  // Das Stück der Achse, das zu sehen ist; links verdeckt es die Namensspalte.
  let sicht = $derived({ von: Math.max(0, geschoben - 19), bis: Math.min(bahnBreite, geschoben + sichtBreite - LINKS) });
  let linien = $derived(raster(achse, proTag, achse.von + (sicht.von - 300) / proTag, achse.von + (sicht.bis + 300) / proTag));
  const pos = (n) => (100 * (n - achse.von)) / (achse.bis - achse.von);
  const lage = (p) => {
    const l = pos(tagNummer(p.von)), r = pos(tagNummer(p.bis) + 1);
    return { l, r };
  };
  const ansage = (p) => `${p.text}${phasenArt(p.typ).name === p.text ? "" : `, ${phasenArt(p.typ).name}`}, ${spanne(p, true)}, ${dauerText(p.von, p.bis)}${zahlen.get(p.id) ? `, ${terminZahl(p)}` : ""}${warnZahlen.get(p.id) ? `, ${warnZahl(p)}` : ""}`;
  const warnZahl = (p) => (warnZahlen.get(p.id) === 1 ? "1 Warnung" : `${warnZahlen.get(p.id)} Warnungen`);
  const terminZahl = (p) => (zahlen.get(p.id) === 1 ? "1 Termin" : `${zahlen.get(p.id)} Termine`);

  /** Das Datum steht unter dem Anfang des Balkens, oder unter dem ersten Stück, das zu sehen ist. */
  function datenLinks({ l, r }) {
    const links = (l / 100) * bahnBreite;
    return Math.max(links, Math.min(sicht.von + 6, (r / 100) * bahnBreite - 170));
  }

  // ---- Zoom ----
  /** Um welche Stelle gezoomt wird: die gewählte Phase, sonst die nächste an der Bildmitte. */
  function zoomStelle() {
    const mitte = (LINKS + sichtBreite) / 2, x = (n) => LINKS + (n - achse.von) * proTag - liste.scrollLeft;
    const stellen = alle
      .map((p) => ({ id: p.id, a: Math.max(180, x(tagNummer(p.von))), b: Math.min(sichtBreite, x(tagNummer(p.bis) + 1)) }))
      .filter(({ a, b }) => a < b)
      .map(({ id, a, b }) => ({ id, x: (a + b) / 2 }));
    return (stellen.find((s) => s.id && s.id === gewaehlt) ?? stellen.sort((a, b) => Math.abs(a.x - mitte) - Math.abs(b.x - mitte))[0])?.x ?? mitte;
  }
  /** Feiner (f > 1) oder gröber (f < 1). Der Tag an der Stelle x bleibt dabei stehen. */
  export async function zoom(f, x = null) {
    if (zug || !liste || !alle.length) return;
    x ??= zoomStelle();
    const ganz = bereich(alle, heuteTag());
    const neu = Math.min(ZOOM.max, Math.max(Math.min(ZOOM.min, frei / (ganz.bis - ganz.von)), proTag * f));
    if (neu === proTag) return;
    const tag = (liste.scrollLeft + x - LINKS) / proTag;
    stufe = neu;
    await tick();
    liste.scrollLeft = tag * neu + LINKS - x;
  }
  export const alles = () => (stufe = null);
  // Strg + Mausrad, auch Zwei-Finger-Zoom. Von Hand angemeldet, weil nur so
  // preventDefault sicher erlaubt ist. Ohne Strg rollt das Mausrad wie gewohnt.
  function mausrad(el) {
    const fn = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoom(zoomFaktor(e), Math.max(180, e.clientX - el.getBoundingClientRect().left));
    };
    el.addEventListener("wheel", fn, { passive: false });
    return { destroy: () => el.removeEventListener("wheel", fn) };
  }
  // Beim Zurückkommen aus der Feinplanung wieder an derselben Stelle.
  $effect(() => {
    if (liste && sichtBreite) untrack(() => {
      if (merk.schub) liste.scrollLeft = merk.schub;
      merk.schub = 0;
    });
  });
  $effect(() => () => (merk.schub = geschoben));

  // Vorstellungstage, je Woche ein Knopf: Er führt in die Woche, und einzelne
  // Rauten lägen bei vielen Monaten zu dicht für die Maus.
  let wochen = $derived.by(() => {
    const je = new Map();
    for (const v of tage) je.set(wochenStart(v.datum), [...(je.get(wochenStart(v.datum)) ?? []), v]);
    return [...je].map(([start, liste]) => {
      const n = liste.map((v) => tagNummer(v.datum)), weit = n.at(-1) - n[0], anzahl = liste.reduce((s, v) => s + v.anzahl, 0);
      return {
        start,
        l: pos(n[0] + 0.5),
        b: pos(n.at(-1)) - pos(n[0]),
        rauten: n.map((x) => (weit ? (x - n[0]) / weit : 0)),
        text: `${anzahl === 1 ? "1 Vorstellung" : `${anzahl} Vorstellungen`}, ${liste.length === 1 ? tagLang(liste[0].datum) : wochenTitel(start)}`,
      };
    });
  });

  // ---- Ziehen ----
  let zug = $state.raw(null); // {id, teil, x, proTag, von, bis, bewegt} während des Ziehens
  let schluck = false; // Klick am Ende eines Ziehens zählt nicht, auch nicht als halber Doppelklick
  function runter(e, p) {
    schluck = false;
    if (e.button) return;
    zug = { id: p.id, teil: e.target.dataset.teil ?? "mitte", x: e.clientX, proTag: e.currentTarget.parentElement.clientWidth / (achse.bis - achse.von), von: p.von, bis: p.bis };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function bewegen(e, p) {
    if (zug?.id !== p.id) return;
    if (!schluck && Math.abs(e.clientX - zug.x) < 4) return; // Zittern beim Klicken ist kein Ziehen
    schluck = true;
    if (!zug.bewegt) zug = { ...zug, bewegt: true };
    const neu = gezogen(p, zug.teil, (e.clientX - zug.x) / zug.proTag);
    if (neu.von !== zug.von || neu.bis !== zug.bis) zug = { ...zug, ...neu };
  }
  function hoch(p) {
    const z = zug;
    zug = null;
    if (z && (z.von !== p.von || z.bis !== p.bis)) verschieben(p, z);
  }

  // ---- Auswahl ----
  // Der Klick wählt nur aus. So muss er nicht abwarten, ob es ein Doppelklick
  // wird. Auch der Fokus wählt aus, damit Tab zu den Knöpfen der Phase führt.
  let gewaehlt = $state(null); // Kennung der Phase

  // Ihre Knöpfe stehen neben dem Balken: rechts, sonst links, und wenn er das
  // ganze Bild füllt, an seinem rechten Ende.
  let leisteBreite = $state(0);
  function leisteLinks({ l, r }) {
    const links = (l / 100) * bahnBreite, rechts = (r / 100) * bahnBreite, abstand = 12, { von, bis } = sicht;
    if (rechts >= von && rechts + abstand + leisteBreite <= bis - 4) return rechts + abstand;
    if (links <= bis && links - abstand - leisteBreite >= von + 4) return links - abstand - leisteBreite;
    return Math.max(von + 4, Math.min(rechts, bis) - abstand - leisteBreite);
  }
  function klick(e, p) {
    if (!e.detail) return phaseAuf(p); // Eingabetaste
    gewaehlt = p.id;
    if (e.detail > 1 && !schluck) zurWoche(p.von);
  }
  function daneben(e) {
    if (liste?.contains(e.target) && !e.target.closest(".phase,.leiste")) gewaehlt = null;
  }

  // `mit`: Kennungen der Termine, die mitwandern
  function verschieben(p, { von, bis }, mit = plan.termineZu(p.id), weiter = false) {
    const ganz = verschiebung(p, { von, bis }) !== 0;
    plan.phaseSetzen(p.id, { von, bis }, mit, weiter);
    melde(`${p.text}: ${spanne({ ...p, von, bis })}, ${dauerText(von, bis)}.${ganz ? gewandert(mit.length) : ""}`);
    tick().then(() => {
      // Wechselt die Phase den Platz in der Liste, verliert sie den Fokus.
      if (document.activeElement === document.body) element(p.id)?.focus({ preventScroll: true });
    });
  }

  // ---- Tastatur ----
  let letztes = { id: null, uhr: 0, mit: [] };
  function taste(e) {
    if (e.defaultPrevented || document.querySelector(".schleier") || e.target.closest?.("input,textarea,select")) return;
    const t = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      const tun = { "+": () => zoom(1.5), "=": () => zoom(1.5), "-": () => zoom(1 / 1.5), 0: alles }[t];
      if (tun) e.preventDefault(), tun();
      return;
    }
    if (t === "escape" && zug) return void (zug = null); // schluck bleibt an: Loslassen öffnet nichts
    if (t === "escape" && gewaehlt) {
      // Der Fokus geht von den Knöpfen zurück auf die Phase, erst danach abwählen.
      if (e.target.closest?.(".leiste")) element(gewaehlt)?.focus({ preventScroll: true });
      return void (gewaehlt = null);
    }
    const p = plan.karte(e.target.closest?.("[data-phase]")?.dataset.phase);
    if (!p || zug) return;
    if (t === "delete" || t === "backspace") {
      e.preventDefault();
      return phaseWeg(p.id);
    }
    const r = { arrowleft: -1, arrowright: 1 }[t];
    if (!r) return;
    e.preventDefault();
    const neu = gezogen(p, e.shiftKey ? "bis" : "mitte", e.shiftKey || !phasenArt(p.typ).woche ? r : r * 7);
    if (neu.von === p.von && neu.bis === p.bis) return;
    // Mehrmals schnell hintereinander ist ein Schritt zurück. Dabei wandern immer
    // dieselben Termine mit, auch wenn die Phase unterwegs eine andere überdeckt.
    const jetzt = Date.now(), weiter = letztes.id === p.id && jetzt - letztes.uhr < 900;
    const mit = weiter ? letztes.mit : plan.termineZu(p.id);
    verschieben(p, neu, mit, weiter);
    letztes = { id: p.id, uhr: jetzt, mit };
    zeigen(p.id);
  }
</script>

<svelte:window onkeydown={taste} onpointerdown={daneben} />

  <div class="rolle" bind:this={liste} use:mausrad bind:clientWidth={sichtBreite} onscroll={() => (geschoben = liste.scrollLeft)} role="group" aria-label={`Zeitplan „${name}“, ${phasen.length === 1 ? "1 Phase" : `${phasen.length} Phasen`}`} tabindex="-1">
    {#if phasen.length || tage.length}
      <div class="achse" style="width:{bahnBreite + 182}px">
        <div class="gitter" aria-hidden="true">
          {#each linien.enden as n (n)}<span class="ende" style="left:{pos(n)}%;width:{2 * proTag}px"></span>{/each}
          {#each linien.tage as d (d.n)}<span style="left:{pos(d.n)}%"></span>{/each}
          {#each linien.linien as l (l.n)}<span class="stark" class:oben={l.name} style="left:{pos(l.n)}%"></span>{/each}
        </div>
        <div class="zeile kopf" aria-hidden="true">
          <div class="name">{tagAusNummer(Math.floor(achse.von + sicht.von / proTag)).slice(0, 4)}</div>
          <div class="bahn" class:zwei={linien.tage.length}>
            {#each linien.monate as m (m.n)}<span class="monat" style="left:{pos(m.n)}%;width:{(m.bis - m.n) * proTag}px"><span>{m.text}</span></span>{/each}
            {#each linien.tage as d (d.n)}<span class="tag" class:montag={d.montag} style="left:{pos(d.n)}%">{d.text}</span>{/each}
          </div>
        </div>
        <ul>
          {#each phasen as p (p.id)}
            {@const z = zug?.id === p.id ? { ...p, von: zug.von, bis: zug.bis } : p}
            {@const o = lage(z)}
            {@const art = phasenArt(p.typ)}
            <li class="zeile">
              <div class="name">{p.text}{#if art.name.toLowerCase() !== p.text.toLowerCase()}<small>{art.name}</small>{/if}{#if zahlen.get(p.id)}<small>{terminZahl(p)}</small>{/if}{#if warnZahlen.get(p.id)}<small class="wz"><span aria-hidden="true">⚠</span> {warnZahl(p)}</small>{/if}</div>
              <div class="bahn">
                <button
                  class="phase"
                  class:ungefaehr={p.ungefaehr}
                  class:gewaehlt={gewaehlt === p.id}
                  class:zieht={zug?.id === p.id && zug.bewegt}
                  data-phase={p.id}
                  aria-label={ansage(z)}
                  style="left:{o.l}%;width:{o.r - o.l}%;--f:{art.farbe}"
                  onpointerdown={(e) => runter(e, p)}
                  onpointermove={(e) => bewegen(e, p)}
                  onpointerup={() => hoch(p)}
                  onpointercancel={() => (zug = null)}
                  onfocus={() => (gewaehlt = p.id)}
                  onclick={(e) => klick(e, p)}
                ><span class="rand" data-teil="von"></span><span class="rand rechts" data-teil="bis"></span></button>
                <span class="daten" aria-hidden="true" style="left:{datenLinks(o)}px">{spanne(z)}</span>
                {#if gewaehlt === p.id && !zug?.bewegt}
                  <div class="leiste" bind:offsetWidth={leisteBreite} style="left:{leisteLinks(o)}px">
                    <button aria-label={`${p.text} bearbeiten`} onclick={() => phaseAuf(p)}>Bearbeiten</button>
                    <button aria-label={`Feinplanung für ${p.text}`} onclick={() => zurWoche(p.von)}>Feinplanung</button>
                  </div>
                {/if}
              </div>
            </li>
          {/each}
          {#if tage.length}
            <li class="zeile">
              <div class="name">Vorstellungstage<small>{tage.length === 1 ? "1 Tag" : `${tage.length} Tage`}</small></div>
              <div class="bahn">
                {#each wochen as w (w.start)}
                  <button class="rauten" style="left:calc({w.l}% - 13px);width:calc({w.b}% + 26px);--f:{phasenArt('vorstellung').farbe}" title={w.text} aria-label={`${w.text}, zur Woche`} onclick={() => zurWoche(w.start)}>{#each w.rauten as x (x)}<span style="left:calc(13px + (100% - 26px) * {x})"></span>{/each}</button>
                {/each}
              </div>
            </li>
          {/if}
        </ul>
      </div>
      <p class="leise klein">Phase ziehen verschiebt sie samt ihren Terminen, Proben immer um ganze Wochen. An den Enden ziehen ändert die Länge, Anklicken wählt sie aus, Doppelklick springt in die Feinplanung. Gestrichelt heißt: noch ungefähr. Eine Raute ist ein Tag mit Vorstellung, Anklicken zeigt die Woche. Strg + Mausrad zoomt.</p>
    {:else}
      <div class="leer"><strong>Noch keine Phase</strong><span>Leg oben mit „Phase dazu“ eine erste an, zum Beispiel „Proben“.<br />Oder wähle auf der Tafel einen Zettel und dann „In den Zeitplan“.</span></div>
    {/if}
  </div>

<style>
  .rolle{flex:1;min-width:0;overflow:auto;padding:18px;background:#f3f7f6;position:relative}
  .rolle:focus{outline:none}
  /* clip statt hidden: Die Namen links sollen beim Schieben stehen bleiben (sticky). */
  .achse{position:relative;background:#fff;border:1px solid var(--n-rand);border-radius:12px;overflow:clip}
  ul{list-style:none;margin:0;padding:0}
  .zeile{position:relative;display:grid;grid-template-columns:180px 1fr;border-top:1px solid var(--n-flaeche-3)}
  .kopf{border-top:0}
  .name{position:sticky;left:-18px;z-index:2;background:#fff;border-right:1px solid var(--n-rand);padding:9px 14px;font-weight:600;font-size:var(--fs-sm);overflow-wrap:anywhere;line-height:1.3}
  .name small{display:block;font-weight:400;font-size:var(--fs-xs);color:var(--n-text-2)}
  .name small.wz{color:var(--sig-warnung-text);font-weight:600}
  .bahn{position:relative;min-height:74px}
  .kopf .bahn{min-height:36px}
  .kopf .bahn.zwei{min-height:58px}
  /* Eine Lage Linien für alle Zeilen, hinter den Balken. */
  .gitter{position:absolute;top:0;bottom:0;left:180px;right:0}
  .gitter span{position:absolute;top:36px;bottom:0;border-left:1px solid var(--n-flaeche-2)}
  .gitter .stark{border-color:var(--n-rand)}
  .gitter .oben{top:0}
  .gitter .ende{border:0;background:var(--n-flaeche)}
  .monat{position:absolute;top:0;font-size:var(--fs-sm);font-weight:600;color:var(--n-text-2);white-space:nowrap}
  /* Der Monat bleibt neben der Namensspalte stehen, solange er zu sehen ist. */
  .monat span{position:sticky;left:162px;display:inline-block;padding:8px}
  .tag{position:absolute;top:34px;padding-left:5px;font-size:var(--fs-xs);color:var(--n-text-2);white-space:nowrap;font-variant-numeric:tabular-nums}
  .tag.montag{font-weight:600;padding-right:2px;background:#fff}
  .phase{position:absolute;top:9px;height:34px;min-width:6px;border:0;border-radius:7px;padding:0;background:var(--f);cursor:grab;touch-action:none;scroll-margin:60px 240px 60px 200px}
  .phase:hover{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--f)}
  .gewaehlt{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--n-text)}
  .phase:focus-visible{z-index:1;box-shadow:none}
  .zieht{cursor:grabbing;box-shadow:var(--schatten-3)}
  .ungefaehr{background:repeating-linear-gradient(135deg,#fff 0 7px,color-mix(in srgb,var(--f) 18%,#fff) 7px 14px);border:2px dashed var(--f)}
  .rand{position:absolute;top:0;bottom:0;left:0;width:min(10px,25%);cursor:ew-resize}
  .rand.rechts{left:auto;right:0}
  .daten{position:absolute;top:47px;font-size:13px;color:var(--n-text-2);white-space:nowrap;pointer-events:none;font-variant-numeric:tabular-nums;background:#fff;padding:0 3px 0 1px;border-radius:3px}
  .leiste{position:absolute;top:8px;height:36px;z-index:1;display:flex;gap:2px;padding:3px;background:#fff;border:1px solid var(--n-rand);border-radius:9px;box-shadow:var(--schatten-3)}
  .leiste button{padding:0 11px;border:0;border-radius:6px;background:none;color:var(--marke-ziegel-dunkel);font:inherit;font-size:var(--fs-sm);font-weight:600;white-space:nowrap;cursor:pointer}
  .leiste button:focus-visible{outline-offset:-2px}
  .leiste button:hover{background:var(--n-flaeche-2)}
  .rauten{position:absolute;top:22px;height:30px;padding:0;border:0;border-radius:6px;background:none;cursor:pointer}
  .rauten span{position:absolute;top:7px;width:13px;height:13px;margin-left:-6.5px;background:var(--f);border:1px solid #fff;transform:rotate(45deg)}
  .rauten:hover{background:var(--n-flaeche-2)}
  p{margin:10px 0 0;max-width:820px;position:sticky;left:0}
  p.leise{color:var(--n-text-2)}
  .leer{position:absolute;inset:0;display:grid;place-content:center;text-align:center;gap:6px;pointer-events:none;color:var(--n-text-2);padding:20px}
  .leer strong{font-size:var(--fs-lg);color:var(--n-text)}
</style>
