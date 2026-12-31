<script>
  // Ein geöffnetes Projekt: oben Name und Blätter als Reiter (Entscheidung
  // M2b), darunter das Blatt.
  import { tick } from "svelte";
  import Symbol from "./Symbol.svelte";
  import Tafel from "./Tafel.svelte";
  import Moodboard from "./Moodboard.svelte";
  import SeiteLeute from "./SeiteLeute.svelte";
  import Zeitplan from "./Zeitplan.svelte";
  import { LEUTE } from "./brainstorm.js";
  import { grenzen } from "./geometrie.js";
  import { endeVon, laeuft, teilenText } from "./geteilt.js";
  import { zuschauerText } from "./live.js";
  import { heuteTag } from "./tage.js";
  import { vorschlag } from "./zeitplan.js";

  // tafelHolen(blatt) -> offenes Blatt (offeneTafeln.js); wirft, wenn es sich nicht lesen lässt
  // blattAnlegen(name, art) -> Kennung des neuen Blatts (zeigt es noch nicht)
  // teilen: öffnet das Fenster „Teilen“; null, solange es das noch nicht gibt
  // wieder: holt das Projekt noch einmal, wenn es nach dem Ende wieder geteilt wird; sonst null
  // live: {leute: [{nr, name, farbe, blatt, zeiger}], zuschauer: Anzahl, zeiger(ort)} beim gleichzeitigen Arbeiten, sonst null
  let { projekt, teilen = null, teilenFehler = "", wieder = null, live = null, tafelHolen, bilder, zurueck, bearbeiten, blattDazu, blattAnlegen, blattBearbeiten, blattId = $bindable() } = $props();
  let blatt = $derived(projekt.blaetter.find((b) => b.id === blattId) ?? projekt.blaetter[0]);
  let leuteOffen = $derived(blattId === LEUTE);
  let titel = $state(null);
  let hierDabei = $derived(live?.leute.filter((p) => p.blatt === blatt?.id) ?? []);
  const woIst = (id) => (id === LEUTE ? "Personen und Räume" : projekt.blaetter.find((b) => b.id === id)?.name);

  function oeffnen(b) {
    try {
      return { eintrag: tafelHolen(b) };
    } catch (e) {
      return { fehler: e?.message ?? String(e) };
    }
  }

  // Personen und Räume gehören dem Projekt, nicht einem Blatt.
  const leuteHolen = () => oeffnen({ id: LEUTE, art: LEUTE, inhalt: projekt.leute?.inhalt });
  const zaehlen = (id) => plaene.reduce((n, b) => n + (oeffnen(b).eintrag?.doc.alleTermine().filter((x) => x.raum === id || x.wer.includes(id)).length ?? 0), 0);

  // Vom Moodboard auf eine Tafel: rechts neben alles andere legen und hingehen.
  let tafeln = $derived(projekt.blaetter.filter((b) => b.art === "tafel"));
  /** -> Fehlertext oder "" */
  function aufTafel(id, { art, ...karte }) {
    const { eintrag, fehler } = oeffnen(tafeln.find((b) => b.id === id));
    if (fehler) return "Diese Tafel lässt sich nicht lesen.";
    const g = grenzen(eintrag.doc.karten());
    eintrag.hin = eintrag.doc.anlegen(art, g ? g.x + g.b + 60 : 0, g ? g.y : 0, karte);
    blattId = id;
    return "";
  }

  // Von der Tafel in einen Zeitplan (Knopf an der Karte oder Ziehen auf den Reiter).
  let reiterZiel = $state(null); // Kennung des Zeitplans, über dessen Reiter gerade eine Karte schwebt
  let plaene = $derived(projekt.blaetter.filter((b) => b.art === "zeitplan"));
  const planVon = (id) => plaene.find((b) => b.id === id);
  const plan = {
    get liste() {
      return plaene;
    },
    vorschlag: (text, id) => vorschlag(text, planVon(id) ? (oeffnen(planVon(id)).eintrag?.doc.phasen() ?? []) : [], heuteTag()),
    async eintragen(phase, id) {
      if (!id) {
        let name = "Zeitplan";
        for (let i = 2; projekt.blaetter.some((b) => b.name.toLocaleLowerCase("de") === name.toLocaleLowerCase("de")); i++) name = `Zeitplan ${i}`;
        id = await blattAnlegen(name, "zeitplan");
      }
      const { eintrag, fehler } = oeffnen(planVon(id));
      if (fehler) throw new Error("Dieser Zeitplan lässt sich nicht lesen.");
      eintrag.hin = eintrag.doc.anlegen(phase);
      blattId = id;
    },
    ueber: (id) => (reiterZiel = id),
  };

  async function gehe(id) {
    blattId = id;
    await tick();
    titel?.focus(); // Vorleseprogramme hören so, wo man jetzt ist
  }
</script>

<div class="zeile">
  <button class="knopf-2" onclick={zurueck}>‹ Alle Projekte</button>
  <div class="wer">
    <strong>{projekt.name}</strong>
    <span class="ort"><Symbol name={laeuft(projekt) ? "leute" : "schloss"} />{projekt.archiviert ? "im Archiv, " : ""}{teilenText(projekt)}{laeuft(projekt) && teilenFehler ? ", gerade nicht abgeglichen" : ""}</span>
  </div>
  <!-- Immer da, damit Vorleseprogramme das Kommen und Gehen ansagen. -->
  <div class="dabei" aria-live="polite">
    {#if live?.leute.length}
      <span class="nur-vorleser">Gerade dabei:</span>
      {#each live.leute as p (p.nr)}<span class="person" style="background:{p.farbe}">{p.name}{#if p.blatt !== (leuteOffen ? LEUTE : blatt?.id) && woIst(p.blatt)}{" "}<span class="wo">auf „{woIst(p.blatt)}“</span>{/if}</span>{/each}
    {/if}
    {#if live?.zuschauer}<span class="person zuschauer">{zuschauerText(live.zuschauer)}</span>{/if}
  </div>
  {#if teilen}<button class="knopf-2" onclick={teilen}>Teilen …</button>{/if}
  <button class="knopf-2" onclick={bearbeiten}>Projekt bearbeiten …</button>
</div>
{#if endeVon(projekt)}
  <div class="ende">
    {#if wieder}
      <span><b>Dieses Projekt wird wieder mit dir geteilt.</b> Du siehst hier noch deine eigene Kopie. Beim Holen bleibt sie daneben erhalten.</span>
      <button class="knopf-2" onclick={wieder}>Geteiltes Projekt holen</button>
    {:else}<span><b>Nicht mehr geteilt.</b> Das hier ist deine eigene Kopie. Was du änderst, bleibt auf diesem Computer.</span>{/if}
  </div>
{/if}
{#if projekt.unbekannt?.length}
  <p class="neuer" role="status">
    {projekt.unbekannt.length === 1 ? `Ein Blatt${projekt.unbekannt[0].name ? ` („${projekt.unbekannt[0].name}“)` : ""} wurde mit einer neueren Fassung angelegt und lässt sich hier noch nicht anzeigen. Es bleibt erhalten.` : `${projekt.unbekannt.length} Blätter wurden mit einer neueren Fassung angelegt und lassen sich hier noch nicht anzeigen. Sie bleiben erhalten.`}
  </p>
{/if}
<nav aria-label="Blätter des Projekts">
  <ul>
    {#each projekt.blaetter as b (b.id)}
      <li>
        <button class="reiter" class:ziel={reiterZiel === b.id} data-zeitplan={b.art === "zeitplan" ? b.id : undefined} aria-current={!leuteOffen && b.id === blatt?.id ? "page" : undefined} onclick={() => gehe(b.id)}><Symbol name={b.art} />{b.name}</button>
        {#if !leuteOffen && b.id === blatt?.id}<button class="mehr" aria-label={`Blatt „${b.name}“ umbenennen oder löschen`} title="Umbenennen oder löschen" onclick={() => blattBearbeiten(b)}><Symbol name="mehr" /></button>{/if}
      </li>
    {/each}
    <li><button class="reiter" onclick={blattDazu}><Symbol name="plus" />Blatt dazu</button></li>
    {#if plaene.length}<li class="rechts"><button class="reiter" aria-current={leuteOffen ? "page" : undefined} onclick={() => gehe(LEUTE)}><Symbol name="leute" />Personen und Räume</button></li>{/if}
  </ul>
</nav>
{#if leuteOffen}
  {@const l = leuteHolen()}
  <h1 class="nur-vorleser" tabindex="-1" bind:this={titel}>Personen und Räume</h1>
  {#if l.eintrag}<SeiteLeute eintrag={l.eintrag} {zaehlen} />{:else}<div class="scroll"><div class="fehler" role="alert">Personen und Räume lassen sich nicht lesen. Sie bleiben unverändert gespeichert. ({l.fehler})</div></div>{/if}
{:else if blatt}
  {#key blatt.id}
    {@const t = oeffnen(blatt)}
    <h1 class="nur-vorleser" tabindex="-1" bind:this={titel}>{blatt.name}</h1>
    {#if t.eintrag && blatt.art === "moodboard"}
      <Moodboard eintrag={t.eintrag} name={blatt.name} projekt={projekt.name} {bilder} {tafeln} {aufTafel} leute={hierDabei} zeiger={live?.zeiger} />
    {:else if t.eintrag && blatt.art === "zeitplan"}
      {@const l = leuteHolen()}
      {#if l.eintrag}<Zeitplan eintrag={t.eintrag} leute={l.eintrag.doc} name={blatt.name} projekt={projekt.name} />{:else}<div class="scroll"><div class="fehler" role="alert">Personen und Räume dieses Projekts lassen sich nicht lesen. Alles bleibt unverändert gespeichert. ({l.fehler})</div></div>{/if}
    {:else if t.eintrag}
      <Tafel eintrag={t.eintrag} name={blatt.name} projekt={projekt.name} {bilder} {plan} leute={hierDabei} zeiger={live?.zeiger} />
    {:else}
      <div class="scroll"><div class="fehler" role="alert">Dieses Blatt lässt sich nicht lesen. Es bleibt unverändert gespeichert. ({t.fehler})</div></div>
    {/if}
  {/key}
{/if}

<style>
  .ende{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;padding:8px 20px;background:var(--sig-warnung-bg);color:var(--sig-warnung-text);font-size:var(--fs-sm);line-height:1.4}
  .neuer{flex:none;margin:0;padding:6px 20px;background:var(--n-flaeche-2);color:var(--n-text-2);font-size:var(--fs-sm);line-height:1.4}
  .zeile{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:9px 16px;background:#fff}
  .wer{margin-right:auto;line-height:1.25;min-width:0}
  .wer strong{display:block;overflow-wrap:anywhere}
  .dabei{display:flex;flex-wrap:wrap;gap:5px}
  .person{padding:2px 10px;border-radius:12px;color:#fff;font-size:var(--fs-xs);font-weight:600;overflow-wrap:anywhere}
  .wo{font-weight:400}
  .zuschauer{padding:1px 9px;border:1px solid var(--n-rand-2);color:var(--n-text-2)}
  .ort{display:inline-flex;align-items:center;gap:5px;font-size:var(--fs-xs);color:var(--n-text-2)}
  .ort :global(svg){width:13px;height:13px}
  nav{flex:none;background:#fff;border-bottom:1px solid var(--n-rand);padding:0 12px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}
  ul{list-style:none;margin:0;padding:0;display:flex;min-width:max-content}
  .rechts{margin-left:auto}
  li{display:flex;align-items:center}
  .mehr{border:0;background:none;border-radius:6px;padding:4px;margin-left:-8px;cursor:pointer;color:var(--marke-ziegel-dunkel);line-height:0}
  .mehr:hover{background:var(--marke-ziegel-tint)}
  .mehr :global(svg){width:17px;height:17px}
  .reiter{display:flex;align-items:center;gap:7px;padding:8px 13px 9px;border:0;border-bottom:3px solid transparent;background:none;font:inherit;color:var(--n-text-2);white-space:nowrap;cursor:pointer}
  .reiter:hover{background:var(--n-flaeche-2)}
  .reiter[aria-current]{border-bottom-color:var(--marke-ziegel);color:var(--marke-ziegel-dunkel);font-weight:600}
  .reiter.ziel{background:var(--marke-ziegel-tint);box-shadow:inset 0 0 0 2px var(--marke-ziegel)}
  .reiter :global(svg){width:17px;height:17px}
  .reiter:focus-visible{outline-offset:-3px}
  .scroll{flex:1;min-height:0;overflow:auto;padding:20px}
</style>
