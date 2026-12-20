<script>
  // Der Zeitplan im Überblick: Phasen als Balken auf einer Zeitachse, die
  // früheste oben. Ziehen verschiebt, an den Enden ziehen ändert die Länge,
  // Anklicken öffnet das Fenster. Alles geht auch mit der Tastatur.
  // Woche, Termine und Warnungen kommen mit B4b und B4c.
  import { tick, untrack } from "svelte";
  import Blattleiste from "./Blattleiste.svelte";
  import PhaseFenster from "./PhaseFenster.svelte";
  import TafelHilfe from "./TafelHilfe.svelte";
  import { tagNummer } from "../../../dispo-app/src/lib/termine.js";
  import { bereich, dauerText, gezogen, heuteTag, phasenArt, spanne, vorschlag } from "./zeitplan.js";

  // eintrag kommt aus offeneTafeln.js: {doc, hin}; hin = gerade von der Tafel gekommene Phase
  let { eintrag, name } = $props();
  const plan = untrack(() => eintrag.doc);

  let phasen = $state.raw(plan.phasen());
  let kannZurueck = $state(plan.kannZurueck());
  let kannVor = $state(plan.kannVor());
  $effect(() =>
    plan.beobachten(() => {
      phasen = plan.phasen();
      kannZurueck = plan.kannZurueck();
      kannVor = plan.kannVor();
    }),
  );

  let meldung = $state("");
  let meldUhr;
  function melde(t) {
    meldung = t;
    clearTimeout(meldUhr);
    meldUhr = setTimeout(() => (meldung = ""), 4500);
  }

  let liste = $state(null);
  let hilfe = $state(false);
  let fenster = $state.raw(null); // {phase} = ändern, {neu} = anlegen
  const element = (id) => liste?.querySelector(`[data-phase="${id}"]`);
  async function zeigen(id) {
    await tick();
    element(id)?.focus({ preventScroll: true });
    element(id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  $effect(() => {
    const id = untrack(() => eintrag.hin);
    if (!liste || !id) return;
    eintrag.hin = null;
    untrack(() => melde("Als Phase eingetragen."));
    zeigen(id);
  });

  // ---- Achse ----
  // Während des Ziehens bleibt die Achse stehen, sonst liefe sie unter der Maus weg.
  let achse = $derived(bereich(phasen, heuteTag()));
  const pos = (n) => (100 * (n - achse.von)) / (achse.bis - achse.von);
  const lage = (p) => {
    const l = pos(tagNummer(p.von)), r = pos(tagNummer(p.bis) + 1);
    return { l, r };
  };
  const ansage = (p) => `${p.text}, ${phasenArt(p.typ).name}, ${spanne(p, true)}, ${dauerText(p.von, p.bis)}`;

  // ---- Anlegen, Ändern, Löschen ----
  function speichern(felder) {
    const id = fenster.neu ? plan.anlegen(felder) : fenster.phase.id;
    if (!fenster.neu) plan.setzen(id, felder);
    melde(fenster.neu ? "Phase eingetragen." : "Gespeichert.");
    fenster = null;
    zeigen(id);
  }
  function weg(id) {
    const i = phasen.findIndex((p) => p.id === id), naechste = phasen[i + 1] ?? phasen[i - 1];
    plan.loeschen(id);
    fenster = null;
    melde("Phase gelöscht. Strg+Z holt sie zurück.");
    if (naechste) zeigen(naechste.id);
    else tick().then(() => liste?.focus());
  }
  function zurueck() {
    if (plan.zurueck()) melde("Rückgängig gemacht.");
  }
  function vor() {
    if (plan.vor()) melde("Wiederholt.");
  }

  // ---- Ziehen ----
  let zug = $state.raw(null); // {id, teil, x, proTag, von, bis, bewegt} während des Ziehens
  let schluck = false; // Klick am Ende eines Ziehens öffnet kein Fenster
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
  function verschieben(p, { von, bis }, weiter = false) {
    plan.setzen(p.id, { von, bis }, weiter);
    melde(`${p.text}: ${spanne({ ...p, von, bis })}, ${dauerText(von, bis)}.`);
    tick().then(() => {
      // Wechselt die Phase den Platz in der Liste, verliert sie den Fokus.
      if (document.activeElement === document.body) element(p.id)?.focus({ preventScroll: true });
    });
  }

  // ---- Tastatur ----
  let letztes = { id: null, uhr: 0 };
  function taste(e) {
    if (e.defaultPrevented || hilfe || fenster || document.querySelector(".schleier") || e.target.closest?.("input,textarea,select")) return;
    const t = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      const tun = { z: () => (e.shiftKey ? vor() : zurueck()), y: vor }[t];
      if (tun) e.preventDefault(), tun();
      return;
    }
    if (t === "escape" && zug) return void (zug = null); // schluck bleibt an: Loslassen öffnet nichts
    const p = plan.karte(e.target.closest?.("[data-phase]")?.dataset.phase);
    if (!p || zug) return;
    if (t === "delete" || t === "backspace") {
      e.preventDefault();
      return weg(p.id);
    }
    const r = { arrowleft: -1, arrowright: 1 }[t];
    if (!r) return;
    e.preventDefault();
    const neu = gezogen(p, e.shiftKey ? "bis" : "mitte", e.shiftKey || !phasenArt(p.typ).woche ? r : r * 7);
    if (neu.von === p.von && neu.bis === p.bis) return;
    // Mehrmals schnell hintereinander ist ein Schritt zurück.
    const jetzt = Date.now();
    verschieben(p, neu, letztes.id === p.id && jetzt - letztes.uhr < 900);
    letztes = { id: p.id, uhr: jetzt };
    zeigen(p.id);
  }
</script>

<svelte:window onkeydown={taste} />

<Blattleiste name="Zeitplan bearbeiten" {kannZurueck} {kannVor} {zurueck} {vor} hilfe={() => (hilfe = true)}>
  <button class="knopf" onclick={() => (fenster = { neu: vorschlag("", phasen, heuteTag()) })}>Phase dazu</button>
</Blattleiste>

<div class="platz">
  <div class="rolle" bind:this={liste} role="group" aria-label={`Zeitplan „${name}“, ${phasen.length === 1 ? "1 Phase" : `${phasen.length} Phasen`}`} tabindex="-1">
    {#if phasen.length}
      {#snippet gitter()}{#each achse.monate as m (m.n)}<span class="monat" style="left:{pos(m.n)}%"></span>{/each}{/snippet}
      <div class="achse" style="min-width:{180 + achse.monate.length * 90}px">
        <div class="zeile kopf" aria-hidden="true">
          <div class="name">{achse.monate[0].jahr}</div>
          <div class="bahn">
            {#each achse.monate as m, i (m.n)}<span class="monat" style="left:{pos(m.n)}%">{m.name}{#if i && m.name === "Jan."}{" "}{m.jahr}{/if}</span>{/each}
          </div>
        </div>
        <ul>
          {#each phasen as p (p.id)}
            {@const z = zug?.id === p.id ? { ...p, von: zug.von, bis: zug.bis } : p}
            {@const o = lage(z)}
            {@const art = phasenArt(p.typ)}
            <li class="zeile">
              <div class="name">{p.text}{#if art.name.toLowerCase() !== p.text.toLowerCase()}<small>{art.name}</small>{/if}</div>
              <div class="bahn">
                {@render gitter()}
                <button
                  class="phase"
                  class:ungefaehr={p.ungefaehr}
                  class:zieht={zug?.id === p.id && zug.bewegt}
                  data-phase={p.id}
                  aria-label={ansage(z)}
                  style="left:{o.l}%;width:{o.r - o.l}%;--f:{art.farbe}"
                  onpointerdown={(e) => runter(e, p)}
                  onpointermove={(e) => bewegen(e, p)}
                  onpointerup={() => hoch(p)}
                  onpointercancel={() => (zug = null)}
                  onclick={(e) => (schluck && e.detail ? null : (fenster = { phase: p }))}
                ><span class="rand" data-teil="von"></span><span class="rand rechts" data-teil="bis"></span></button>
                <span class="daten" aria-hidden="true" style="left:{o.l}%">{spanne(z)}</span>
              </div>
            </li>
          {/each}
        </ul>
      </div>
      <p class="leise klein">Phase ziehen verschiebt sie, Proben immer um ganze Wochen. An den Enden ziehen ändert die Länge, Anklicken öffnet sie. Gestrichelt heißt: noch ungefähr.</p>
    {:else}
      <div class="leer"><strong>Noch keine Phase</strong><span>Leg oben mit „Phase dazu“ eine erste an, zum Beispiel „Proben“.<br />Oder wähle auf der Tafel einen Zettel und dann „In den Zeitplan“.</span></div>
    {/if}
  </div>
  <div class="meldung" class:da={meldung} role="status">{meldung}</div>
</div>

{#if hilfe}<TafelHilfe art="zeitplan" schliessen={() => (hilfe = false)} />{/if}
{#if fenster?.neu}
  <PhaseFenster titel="Phase dazu" knopf="Eintragen" phase={fenster.neu} {speichern} schliessen={() => (fenster = null)} />
{:else if fenster}
  <PhaseFenster titel="Phase ändern" phase={fenster.phase} {speichern} loeschen={() => weg(fenster.phase.id)} schliessen={() => (fenster = null)} />
{/if}

<style>
  .platz{flex:1;min-height:0;display:flex;position:relative}
  .rolle{flex:1;min-width:0;overflow:auto;padding:18px;background:#f3f7f6;position:relative}
  .rolle:focus{outline:none}
  /* clip statt hidden: Die Namen links sollen beim Schieben stehen bleiben (sticky). */
  .achse{background:#fff;border:1px solid var(--n-rand);border-radius:12px;overflow:clip}
  ul{list-style:none;margin:0;padding:0}
  .zeile{display:grid;grid-template-columns:180px 1fr;border-top:1px solid var(--n-flaeche-3)}
  .kopf{border-top:0}
  .name{position:sticky;left:-18px;z-index:2;background:#fff;border-right:1px solid var(--n-rand);padding:9px 14px;font-weight:600;font-size:var(--fs-sm);overflow-wrap:anywhere;line-height:1.3}
  .name small{display:block;font-weight:400;font-size:var(--fs-xs);color:var(--n-text-2)}
  .bahn{position:relative;min-height:74px}
  .kopf .bahn{min-height:36px}
  .monat{position:absolute;top:0;bottom:0;border-left:1px solid var(--n-flaeche-3)}
  .kopf .monat{padding:8px;font-size:var(--fs-sm);font-weight:600;color:var(--n-text-2);white-space:nowrap}
  .phase{position:absolute;top:9px;height:34px;min-width:6px;border:0;border-radius:7px;padding:0;background:var(--f);cursor:grab;touch-action:none;scroll-margin:60px 170px 60px 200px}
  .phase:hover{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--f)}
  .phase:focus-visible{z-index:1}
  .zieht{cursor:grabbing;box-shadow:var(--schatten-3)}
  .ungefaehr{background:repeating-linear-gradient(135deg,#fff 0 7px,color-mix(in srgb,var(--f) 18%,#fff) 7px 14px);border:2px dashed var(--f)}
  .rand{position:absolute;top:0;bottom:0;left:0;width:min(10px,25%);cursor:ew-resize}
  .rand.rechts{left:auto;right:0}
  .daten{position:absolute;top:47px;font-size:13px;color:var(--n-text-2);white-space:nowrap;pointer-events:none;font-variant-numeric:tabular-nums;background:#fff;padding:0 3px 0 1px;border-radius:3px}
  p{margin:10px 0 0;max-width:820px;position:sticky;left:0}
  p.leise{color:var(--n-text-2)}
  .leer{position:absolute;inset:0;display:grid;place-content:center;text-align:center;gap:6px;pointer-events:none;color:var(--n-text-2);padding:20px}
  .leer strong{font-size:var(--fs-lg);color:var(--n-text)}
</style>
