<script>
  // Seite „Verbindungen“, unter dem Team: Stand der geteilten Projekte, der
  // Schlüssel aus Dispo und die Computer des Teams („Teilen ohne Einladung“).
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { ANDERER_PLAN, auswahlVon, ersetzbar, KEIN_SCHLUESSEL, postLage, pruefcode, teamSchluesselVon } from "./geraete.js";
  import { laeuft, PASSWORT_PFLICHT } from "./geteilt.js";

  // post: { post, fehler } – ein ANDERER Schlüssel aus Dispo, der noch im Postfach liegt (App.svelte)
  // tun: { wiederHolen(), ersetzen(post, beimServer) } aus App.svelte
  let { daten, schutz, stand = null, post = null, tun } = $props();

  let zahl = $derived(daten.projekte.filter(laeuft).length);
  let hatSchluessel = $derived(!!teamSchluesselVon(daten));
  let anders = $derived(!!post?.post && postLage(daten, post.post) === "anders");
  let ersetzen = $derived(anders && ersetzbar(daten, post.post, stand?.beimServer));
  let fehlen = $derived(stand?.fehlen?.length ?? 0);
  let gesperrt = $derived(PASSWORT_PFLICHT && !schutz);
  let geraete = $derived(auswahlVon(daten));
  let fragen = $state(false);
  let meldung = $state("");
  let fehler = $state("");

  async function wiederHolen() {
    meldung = fehler = "";
    try {
      await tun.wiederHolen();
      meldung = "Die fehlenden Projekte werden geholt.";
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }
  async function ersetzenJa() {
    await tun.ersetzen(post.post, stand.beimServer);
    fragen = false;
    meldung = "Brainstorm benutzt jetzt den Schlüssel deines Teams.";
  }
</script>

<section aria-labelledby="vb-teilen">
  <h2 id="vb-teilen">Geteilte Projekte</h2>
  <p class="status"><b>{zahl === 0 ? "Kein Projekt ist geteilt." : zahl === 1 ? "1 Projekt ist geteilt." : `${zahl} Projekte sind geteilt.`}</b></p>
  <p>Teilen kannst du ein Projekt, wenn es geöffnet ist, mit dem Knopf „Teilen …“. Alles andere bleibt auf diesem Computer.</p>
  {#if gesperrt}<p class="achtung">Lege zuerst links oben bei der Organisation ein Passwort fest. Es schützt auch die Schlüssel der geteilten Projekte.</p>{/if}
  {#if anders}
    <p class="achtung">{ersetzen ? "Dispo hat für dein Team einen anderen Schlüssel als Brainstorm." : ANDERER_PLAN}</p>
    {#if ersetzen}<div class="reihe"><button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fragen = true))}>Schlüssel ersetzen …</button></div>{/if}
  {:else if !hatSchluessel}<p class="achtung">{KEIN_SCHLUESSEL}</p>{/if}
  {#if post?.fehler}<div class="fehler" role="alert">Team-Schlüssel aus Dispo: {post.fehler}</div>{/if}
  {#if fehlen}
    <div class="reihe"><button class="knopf-2" onclick={wiederHolen}>{fehlen === 1 ? "1 fehlendes Projekt" : `${fehlen} fehlende Projekte`} holen</button></div>
    <p class="hinweis">Dein Team teilt noch Projekte, die du hier gelöscht hast oder nur als eigene Kopie hast. Deine Kopien bleiben beim Holen erhalten.</p>
  {/if}
  <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  {#if stand?.fehler && !(anders && stand.fehler === ANDERER_PLAN) && !(!hatSchluessel && stand.fehler === KEIN_SCHLUESSEL)}<div class="fehler" role="alert">Beim letzten Abgleich: {stand.fehler}</div>{/if}
  {#if stand?.projekte?.[""]}<div class="fehler" role="alert">Geräteliste: {stand.projekte[""]}</div>{/if}

  {#if hatSchluessel && geraete.length}
    <h3>Computer in deinem Team mit Brainstorm</h3>
    <ul>
      {#each geraete as g (g.id)}
        <li>
          <b>{g.name}</b>{g.ich ? " (dieser Computer)" : ""}<br /><span class="hinweis">Prüfcode {pruefcode(g.id)}</span>
          {#if g.achtung}<p class="achtung">Neuer Schlüssel: Einen Computer mit diesem Namen kennst du schon. Vielleicht wurde Brainstorm dort neu eingerichtet. Frag nach, bevor du mit ihm teilst.</p>{/if}
        </li>
      {/each}
    </ul>
    <p class="hinweis">Willst du sichergehen, vergleicht den Prüfcode am Telefon: Er muss auf beiden Computern gleich sein.</p>
    <p class="hinweis">Ist ein Computer verloren gegangen, sperre ihn in Dispo unter „Einstellungen“ → „Verbindungen“, und zwar beide Einträge: Dispo und Brainstorm. Nimm ihn danach bei deinen geteilten Projekten heraus.</p>
  {/if}
</section>

{#if fragen}
  <Dialog titel="Schlüssel ersetzen" knopf="Schlüssel ersetzen" speichern={ersetzenJa} schliessen={() => (fragen = false)}>
    <p>Brainstorm nimmt dann den Schlüssel, den Dispo auf diesem Computer bereitgelegt hat. Er ist derselbe, den dein Team benutzt.</p>
    <p class="hinweis">Deine Projekte bleiben, wie sie sind.</p>
  </Dialog>
{/if}

<style>
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  h3{font-size:15px;margin:18px 0 8px}
  p{margin:0 0 12px;line-height:1.5}
  ul{list-style:none;margin:0 0 12px;padding:0}
  li{padding:8px 0;border-top:1px solid var(--n-rand);overflow-wrap:anywhere}
  li .achtung{margin:6px 0 0}
  .reihe{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);overflow-wrap:anywhere}
</style>
