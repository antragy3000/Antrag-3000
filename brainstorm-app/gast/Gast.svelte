<script>
  // Die Seite für Gäste ohne Programm (B9): erst Name und Code, dann die
  // freigegebenen Blätter. Alles bleibt in diesem Tab; gemerkt wird nichts.
  import { tick, untrack } from "svelte";
  import Moodboard from "../src/lib/Moodboard.svelte";
  import Symbol from "../src/lib/Symbol.svelte";
  import Tafel from "../src/lib/Tafel.svelte";
  import { codeFeld } from "../../gemeinsam/oberflaeche/codeFeld.js";
  import { GAST_CODE, codeLesen, codeWert, linkLesen } from "../src/lib/gastlink.js";
  import { grenzen } from "../src/lib/geometrie.js";
  import { LIVE_FREIGESCHALTET, NAME_MAX, zuschauerText } from "../src/lib/live.js";
  import { GastNetz } from "./netz.js";
  import { Gastraum } from "./gastraum.js";

  const link = linkLesen(location.hash);
  // Ein anderer Link in derselben Adresszeile lädt von allein nicht neu.
  window.addEventListener("hashchange", () => location.reload());

  let name = $state(link?.name ?? "");
  let code = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);
  let raum = $state.raw(null);
  let s = $state.raw(null); // stand aus gastraum.js
  let blattId = $state(null);
  let bilderNeu = $state(0);
  let titel = $state(null);
  let codeEingabe = $state(null);

  // Am Handy ist die Tafel noch nicht zum Bearbeiten gedacht.
  // Quer gehalten ist ein Handy breit wie ein kleines Fenster, aber sehr niedrig.
  let breite = $state(innerWidth);
  let hoehe = $state(innerHeight);
  const FINGER = matchMedia("(pointer: coarse)").matches;
  let handy = $derived(FINGER && (breite < 720 || hoehe < 500));
  let klein = $derived(breite < 720 || handy);
  let nurLesen = $derived(s?.recht !== "bearbeiten" || klein);
  let blatt = $derived(s?.blaetter.find((b) => b.id === blattId) ?? s?.blaetter[0]);
  let hierDabei = $derived(s?.leute.filter((p) => p.blatt === blatt?.id) ?? []);
  const wo = (id) => s.blaetter.find((b) => b.id === id)?.name;
  let bilder = $derived.by(() => ({ org: "gast", adresse: (id) => (bilderNeu, raum.bildAdresse(id)), ablegen: raum?.bildAblegen }));
  let bis = $derived(s?.bis ? new Date(s.bis).toLocaleDateString("de-DE", { day: "numeric", month: "long" }) : "");

  async function beitreten(e) {
    e.preventDefault();
    if (arbeitet) return;
    fehler = !name.trim() ? "Bitte trag deinen Namen ein." : !codeLesen(code) ? "Der Code hat sechs Zeichen, zum Beispiel K7Q-F3M." : "";
    if (fehler) return;
    arbeitet = true;
    try {
      const r = new Gastraum({ netz: new GastNetz(link, await codeWert(link.schluessel, link.id, code)), name: name.trim(), live: LIVE_FREIGESCHALTET, melden: (x) => (s = x) });
      await r.start();
      raum = r;
      s = r.stand;
      code = "";
      await tick();
      titel?.focus();
    } catch (err) {
      fehler = err.message;
      if (err.uebrig) fehler += err.uebrig === 1 ? " Noch 1 Versuch, dann ist der Link gesperrt." : ` Noch ${err.uebrig} Versuche, dann ist der Link gesperrt.`;
      if (err.status === 410) fehler += " Vielleicht ist er abgelaufen oder gesperrt. Frag nach einem neuen.";
      codeEingabe?.focus();
    }
    arbeitet = false;
  }

  let blattJetzt = $derived(blatt?.id);
  $effect(() => {
    if (raum && blattJetzt) raum.blattSetzen(blattJetzt);
  });
  // Bilder, die noch unterwegs waren, nach jeder Runde mit Neuem noch einmal versuchen.
  let liste = $derived(s?.blaetter); // ändert sich nicht bei jeder Mausbewegung der anderen
  $effect(() => {
    liste;
    untrack(() => bilderNeu++);
  });
  $effect(() => {
    if (raum && s && blatt) raum.blatt(blatt.id).doc.nurLesen = nurLesen;
  });

  function vorDemSchliessen(e) {
    if (s?.offen) e.preventDefault(); // der Browser fragt nach
  }
  const gleichSenden = () => document.hidden && s?.offen && raum.runde();

  let tafeln = $derived(s?.blaetter.filter((b) => b.art === "tafel") ?? []);
  function aufTafel(id, { art, ...karte }) {
    const e = raum.blatt(id), g = grenzen(e.doc.karten());
    e.hin = e.doc.anlegen(art, g ? g.x + g.b + 60 : 0, g ? g.y : 0, karte);
    blattId = id;
    return "";
  }
</script>

<svelte:window bind:innerWidth={breite} bind:innerHeight={hoehe} onbeforeunload={vorDemSchliessen} />
<svelte:document onvisibilitychange={gleichSenden} />

{#if !link || s?.zu}
  <main class="mitte">
    <div class="kasten">
      <p class="marke">Brainstorm 3000</p>
      <h1>{link ? "Dieser Link gilt nicht mehr" : "Dieser Link ist unvollständig"}</h1>
      <p>{link ? "Er ist abgelaufen, oder die Zusammenarbeit wurde beendet. Bitte frag die Person, von der du ihn hast, nach einem neuen." : "Beim Kopieren ist etwas verloren gegangen. Bitte öffne den Link noch einmal vollständig aus der Nachricht."}</p>
      <p class="klein"><a href="./datenschutz.html" target="_blank" rel="noopener">Datenschutz und Impressum</a></p>
    </div>
  </main>
{:else if !raum}
  <main class="mitte">
    <form class="kasten" onsubmit={beitreten} novalidate>
      <p class="marke">Brainstorm 3000</p>
      <h1>Zusammen an einem Blatt arbeiten</h1>
      <p>Du brauchst dafür kein Programm und kein Konto, nur den Code, den man dir getrennt vom Link gesagt hat.</p>
      <div class="feld"><label for="g-name">Dein Name</label><input id="g-name" maxlength={NAME_MAX} autocomplete="off" bind:value={name} /></div>
      <div class="feld"><label for="g-code">Code</label><input id="g-code" class="code" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-describedby={fehler ? "g-fehler" : undefined} bind:this={codeEingabe} bind:value={code} use:codeFeld={GAST_CODE} /></div>
      {#if fehler}<div class="fehler" id="g-fehler" role="alert">{fehler}</div>{/if}
      <button class="knopf" disabled={arbeitet}>{arbeitet ? "Wird geöffnet …" : "Öffnen"}</button>
      <p class="klein leise">Die anderen sehen deinen Namen, deinen Mauszeiger und was du änderst. Mit einem Link nur zum Ansehen sehen sie bloß, dass jemand zusieht. Alles wird in deinem Browser verschlüsselt; der Server kann es nicht lesen. Er sieht, wann du den Link benutzt und wie viel du schickst, und kurz deine Internet-Adresse, um Missbrauch zu verhindern.</p>
      <p class="klein"><a href="./datenschutz.html" target="_blank" rel="noopener">Datenschutz und Impressum</a></p>
    </form>
  </main>
{:else}
  <div class="seite" class:handy>
    <header>
      <strong>Brainstorm 3000</strong>
      <span class="ort">{nurLesen ? (klein && s.recht === "bearbeiten" ? (handy ? "Am Handy nur ansehen, " : "Auf kleinen Bildschirmen nur ansehen, ") : "Nur ansehen, ") : ""}bis {bis}</span>
      <span class="ort" role="status">{s.fehler ? `Nicht gespeichert: ${s.fehler} Lass die Seite offen.` : nurLesen ? "" : s.offen ? "Wird gespeichert …" : "Gespeichert"}</span>
      <div class="dabei" aria-live="polite">
        {#if s.leute.length}
          <span class="nur-vorleser">Gerade dabei:</span>
          {#each s.leute as p (p.nr)}<span class="person" style="background:{p.farbe}">{p.name}{#if p.blatt !== blatt?.id && wo(p.blatt)}{" "}<span class="wo">auf „{wo(p.blatt)}“</span>{/if}</span>{/each}
        {/if}
        {#if s.zuschauer}<span class="person zuschauer">{zuschauerText(s.zuschauer)}</span>{/if}
      </div>
    </header>
    {#if s.blaetter.length > 1}
      <nav aria-label="Blätter">
        {#each s.blaetter as b (b.id)}<button class="reiter" aria-current={b.id === blatt.id ? "page" : undefined} onclick={() => (blattId = b.id)}><Symbol name={b.art} />{b.name}</button>{/each}
      </nav>
    {/if}
    <main class="blatt">
      {#if blatt}
        {#key blatt.id}
          {@const eintrag = raum.blatt(blatt.id)}
          <h1 class="nur-vorleser" tabindex="-1" bind:this={titel}>{blatt.name}</h1>
          {#if blatt.art === "moodboard"}
            <Moodboard {eintrag} name={blatt.name} {bilder} {tafeln} {aufTafel} leute={hierDabei} zeiger={raum.zeiger} gast {nurLesen} />
          {:else}
            <Tafel {eintrag} name={blatt.name} {bilder} leute={hierDabei} zeiger={raum.zeiger} gast {nurLesen} {handy} />
          {/if}
        {/key}
      {:else}
        <p class="warten" role="status">Hier liegt noch nichts. Sobald die Person, die dich eingeladen hat, Brainstorm geöffnet hat, erscheinen die Blätter von selbst.</p>
      {/if}
    </main>
  </div>
{/if}

<style>
  .mitte{min-height:100%;display:grid;place-items:center;padding:20px}
  .kasten{background:#fff;border-radius:var(--radius-gross);box-shadow:var(--schatten-3);padding:26px 28px;max-width:460px;width:100%}
  .kasten h1{font-size:var(--fs-lg);margin:0 0 10px}
  .kasten p{margin:0 0 14px;line-height:1.5}
  .kasten p:last-child{margin:16px 0 0}
  .marke{color:var(--marke-ziegel-dunkel);font-weight:600;font-size:var(--fs-sm)}
  .kasten a{color:var(--marke-ziegel-dunkel)}
  .code{text-transform:uppercase;letter-spacing:.12em;font-size:var(--fs-lg)!important}
  :global(#app){height:100%}
  .seite{height:100vh;height:100dvh;display:flex;flex-direction:column}
  header{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding:9px 16px;background:#fff;border-bottom:1px solid var(--n-rand)}
  .ort{font-size:var(--fs-xs);color:var(--n-text-2)}
  .dabei{display:flex;flex-wrap:wrap;gap:5px;margin-left:auto}
  .person{padding:2px 10px;border-radius:12px;color:#fff;font-size:var(--fs-xs);font-weight:600;overflow-wrap:anywhere}
  .wo{font-weight:400}
  .zuschauer{padding:1px 9px;border:1px solid var(--n-rand-2);color:var(--n-text-2)}
  nav{flex:none;display:flex;background:#fff;border-bottom:1px solid var(--n-rand);padding:0 12px;overflow-x:auto}
  .reiter{display:flex;align-items:center;gap:7px;padding:8px 13px 9px;border:0;border-bottom:3px solid transparent;background:none;font:inherit;color:var(--n-text-2);white-space:nowrap;cursor:pointer}
  .reiter[aria-current]{border-bottom-color:var(--marke-ziegel);color:var(--marke-ziegel-dunkel);font-weight:600}
  .reiter :global(svg){width:17px;height:17px}
  .reiter:focus-visible{outline-offset:-3px}
  .blatt{flex:1;min-height:0;display:flex;flex-direction:column;position:relative}
  /* Handy: eine schmale Kopfzeile, große Knöpfe, so viel Platz wie möglich für das Blatt. */
  .handy header{flex-wrap:nowrap;padding:6px 12px;min-height:32px;overflow-x:auto;scrollbar-width:none}
  .handy header strong{display:none}
  .handy .ort,.handy .person{white-space:nowrap;flex:none}
  .handy .dabei{flex-wrap:nowrap}
  .handy nav{padding:0 4px;scrollbar-width:none}
  .handy .reiter{min-height:44px;font-size:16px}
  @media (orientation:landscape){
    .seite.handy{display:grid;grid-template:auto minmax(0,1fr)/minmax(0,1fr) auto}
    .handy nav{order:-1}
    .handy header{max-width:45vw;border-bottom:1px solid var(--n-rand)}
    .handy .blatt{grid-column:1/-1}
  }
  /* Unter 16 px vergrößert das iPhone die ganze Seite, sobald man ins Feld tippt. */
  @media (pointer:coarse){
    .kasten input{font-size:16px;min-height:44px}
    .kasten .knopf{font-size:16px;min-height:48px;width:100%;margin-bottom:14px}
    .kasten a{display:inline-block;padding:12px 0}
  }
  .warten{margin:auto;padding:24px;max-width:420px;text-align:center;line-height:1.5}
</style>
