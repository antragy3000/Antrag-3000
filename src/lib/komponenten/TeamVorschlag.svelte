<script>
  // Karte „Auch mit dem Team verbinden?“ (K2b) auf der Seite Stammdaten & Team.
  // Erscheint nur, wenn Dispo 3000 auf diesem Computer einen Vorschlag
  // hingelegt hat. Vor dem Klick auf „Verbinden“ geht nichts ins Netz.
  //
  // Die Logik steckt in $lib/teamKonto.js (getestet) und im Objekt `team`, das
  // +page.svelte übergibt:
  //   team = { daten, vorschlag, fehler, verbinden(v), ablehnen(), pruefen(erwartet) }
  import { alsDialog } from "$lib/dialog.js";
  import { vorschlagStand, absage as absageZu, ablaufZeit, ruhendVon, istBelegt, SPERREN } from "$lib/teamKonto.js";

  let { team } = $props();

  let uhr = $state(new Date()); // wird bei jedem Klick gestellt, falls die Seite lange offen blieb
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");
  /** Der Vorschlag, wie er im Fenster steht (es gilt, was man gelesen hat). */
  let fenster = $state(/** @type {any} */ (null));
  let fensterFehler = $state("");

  const v = $derived(team.vorschlag);
  const stand = $derived(vorschlagStand(team.daten, v, uhr));
  const absage = $derived(absageZu(stand));
  const ruht = $derived(ruhendVon(team.daten));
  const teamName = $derived(v?.team_name ? `Team „${v.team_name}“` : "Team aus Dispo");

  /** @param {Date | null} d */
  const zeit = (d) => d?.toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) ?? "";
  /** @param {any} e */
  const text = (e) => String(e?.message ?? e);

  function fragen() {
    uhr = new Date();
    meldung = fehler = fensterFehler = "";
    // Gerade abgelaufen? Die Karte sagt es, ein Fenster hilft nicht.
    if (!absageZu(vorschlagStand(team.daten, v, uhr))) fenster = v;
  }

  async function verbinden() {
    arbeitet = true;
    fensterFehler = "";
    try {
      await team.verbinden(fenster);
    } catch (e) {
      uhr = new Date();
      // Endgültig: Fenster zu, die Karte sagt, warum und wie es weitergeht.
      // Alles andere steht im Fenster, für einen neuen Versuch.
      if (/** @type {any} */ (e)?.grund) fenster = null;
      else fensterFehler = text(e);
      arbeitet = false;
      return;
    }
    fenster = null;
    meldung = "Verbunden.";
    await pruefen(); // zeigt gleich, ob der neue Ausweis wirklich gilt
  }

  async function pruefen(erwartet = "") {
    arbeitet = true;
    fehler = "";
    try {
      meldung = (await team.pruefen(erwartet)).text;
    } catch (e) {
      fehler = text(e);
    } finally {
      arbeitet = false;
    }
  }

  async function ablehnen() {
    meldung = fehler = "";
    arbeitet = true;
    try {
      await team.ablehnen();
      meldung = `Der Vorschlag ist weggelegt.${istBelegt(team.daten) ? "" : " In Dispo kannst du ihn jederzeit neu schicken."}`;
    } catch (e) {
      fehler = text(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

{#if (v && stand !== "erledigt") || meldung || fehler || team.fehler}
  <section class="vorschlag" aria-labelledby="tk-titel">
    {#if !v || stand === "erledigt"}
      <h2 id="tk-titel">Team aus Dispo 3000</h2>
    {:else if absage}
      <h2 id="tk-titel">Der Vorschlag für das {teamName} {absage.titel}</h2>
      <p>{absage.text}{#if stand === "belegt"}{" "}{ruht && (!ruht.kontoKennung || ruht.kontoKennung === v.konto_kennung) ? "Klicke unten bei „Mein Gerät“ auf „Wieder verbinden“." : SPERREN}{/if}</p>
      <div class="knoepfe"><button class="zweit" onclick={ablehnen} disabled={arbeitet}>Weglegen</button></div>
    {:else if stand === "verbunden"}
      <h2 id="tk-titel">Dispo schlägt das {teamName} vor</h2>
      <p>
        Diese Organisation ist schon mit einem Team verbunden. Daran ändert sich nichts. Ob es
        dasselbe Team ist, weiß nur der Team-Server.
      </p>
      <div class="knoepfe">
        <button class="zweit" onclick={() => pruefen(v.konto_kennung)} disabled={arbeitet}>{arbeitet ? "Wird geprüft …" : "Dasselbe Team?"}</button>
        <button class="zweit" onclick={ablehnen} disabled={arbeitet}>Weglegen</button>
      </div>
    {:else if stand === "unterbrochen"}
      <h2 id="tk-titel">Die Anmeldung beim {teamName} wurde unterbrochen</h2>
      <p>Versuch es noch einmal. Klappt es weiterhin nicht, leg den Vorschlag weg und hol Antrag 3000 in Dispo neu ins Team.</p>
      <div class="knoepfe">
        <button class="primaer" onclick={fragen} disabled={arbeitet}>Noch einmal versuchen …</button>
        <button class="zweit" onclick={ablehnen} disabled={arbeitet}>Weglegen</button>
      </div>
    {:else}
      <h2 id="tk-titel">Auch mit dem {teamName} verbinden?</h2>
      <p>Der Vorschlag kommt aus Dispo 3000 und gilt bis {zeit(ablaufZeit(v.ablauf))} Uhr. Bis du zustimmst, wird nichts gesendet.</p>
      <div class="knoepfe">
        <button class="primaer" onclick={fragen} disabled={arbeitet}>Verbinden …</button>
        <button class="zweit" onclick={ablehnen} disabled={arbeitet}>Nicht jetzt</button>
      </div>
    {/if}
    {#if team.fehler}<p class="fehler" role="alert">Vorschlag aus Dispo: {team.fehler}</p>{/if}
    <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
    {#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
  </section>
{/if}

{#if fenster}
  <div class="schleier">
    <div class="dialog" use:alsDialog={{ schliessen: arbeitet ? null : () => (fenster = null) }}>
      <h2>Auch mit dem Team verbinden?</h2>
      <p>
        Antrag 3000 meldet sich beim Team-Server an und bekommt einen eigenen Ausweis für das
        Team „{fenster.team_name}“. Die Betriebsart steht danach auf „Team“.
      </p>
      <p>
        <strong>Verbinden ist noch nicht Teilen.</strong> Projektnamen, Förder-Status und Fristen
        gehen erst ans Team, wenn du unten „Synchronisieren starten“ klickst.
      </p>
      <p><strong>Das wird jetzt gesendet</strong> (an {fenster.server}):</p>
      <ul>
        <li>der Einmal-Code aus Dispo</li>
        <li>der Name dieses Computers: „{fenster.computer}“</li>
        <li>dass es um Antrag 3000 geht</li>
        <li>der öffentliche Teil eines neuen Schlüssels. Der geheime Teil bleibt hier.</li>
      </ul>
      {#if ruht}
        <p class="achtung">
          Hier liegt noch ein getrennter Ausweis{ruht.teamName ? ` für das Team „${ruht.teamName}“` : ""}.
          Er wird beim Verbinden gelöscht.
        </p>
      {/if}
      {#if fensterFehler}<p class="fehler" role="alert">{fensterFehler}</p>{/if}
      <div class="knoepfe rechts">
        <button class="zweit" onclick={() => (fenster = null)} disabled={arbeitet}>Abbrechen</button>
        <button class="primaer" onclick={verbinden} disabled={arbeitet}>{arbeitet ? "Wird verbunden …" : "Verbinden"}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .vorschlag {
    margin-bottom: 16px;
    background: var(--weiss);
    border: 2px solid var(--akzent);
    border-radius: 12px;
    padding: 20px 22px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 1.1rem;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0 0 12px;
    font-size: 0.93rem;
    line-height: 1.55;
    color: var(--text-2);
    overflow-wrap: anywhere;
  }
  ul {
    margin: 0 0 12px;
    padding-left: 20px;
    font-size: 0.93rem;
    line-height: 1.55;
    color: var(--text-2);
  }
  .knoepfe {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .knoepfe.rechts {
    justify-content: flex-end;
    margin-top: 18px;
  }
  p.erfolg {
    margin: 12px 0 0;
    color: var(--erfolg-text);
    font-weight: 600;
  }
  p.fehler {
    margin: 12px 0 0;
    color: var(--gefahr-text);
    font-weight: 600;
  }
  .achtung {
    background: var(--warnung-bg3);
    color: var(--text);
    border-radius: 8px;
    padding: 8px 10px;
  }
  .schleier {
    position: fixed;
    inset: 0;
    background: var(--schatten-xl);
    display: grid;
    place-items: center;
    padding: 24px;
    z-index: 30;
  }
  .dialog {
    background: var(--weiss);
    border-radius: 14px;
    padding: 24px;
    width: 100%;
    max-width: 520px;
    max-height: 100%;
    box-sizing: border-box;
    overflow-y: auto;
  }
  button.primaer,
  button.zweit {
    padding: 9px 16px;
    font-size: 0.92rem;
    font-weight: 600;
    font-family: inherit;
    border-radius: 8px;
    cursor: pointer;
  }
  button.primaer {
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
  }
  button.primaer:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  button.zweit {
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
  }
  button.zweit:hover:not(:disabled) {
    border-color: var(--akzent);
  }
  button:disabled {
    cursor: default;
    opacity: 0.7;
  }
</style>
