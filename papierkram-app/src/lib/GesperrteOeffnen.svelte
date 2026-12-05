<script>
  // Fenster "Weitere Buchhaltung öffnen": für Buchhaltungen mit eigenem
  // Passwort. Die schon offenen bleiben dabei offen.
  import * as tresor from "./tresor.js";
  import { alsDialog } from "../../../src/lib/dialog.js";

  let { anzahl, fertig, abbrechen, vergessen } = $props();
  let pw = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);

  async function oeffnen(e) {
    e.preventDefault();
    fehler = ""; arbeitet = true;
    // fertig() meldet, ob wirklich eine noch verschlossene dazukam.
    try {
      if (!fertig(await tresor.entsperren(pw)))
        fehler = "Mit diesem Passwort ist keine weitere Buchhaltung verschlossen.";
    }
    catch (e) { fehler = String(e); }
    finally { pw = ""; arbeitet = false; }
  }
</script>

<div class="schleier">
  <form class="fenster" onsubmit={oeffnen} use:alsDialog={{ schliessen: arbeitet ? null : abbrechen }}>
    <h2>Weitere Buchhaltung öffnen</h2>
    <p class="leise">{anzahl === 1 ? "Eine Buchhaltung ist" : `${anzahl} Buchhaltungen sind`} noch verschlossen, weil sie ein eigenes Passwort {anzahl === 1 ? "hat" : "haben"}. Gib das Passwort ein – die offenen bleiben offen.</p>
    <div class="feld"><label for="go-pw">Passwort</label><input id="go-pw" type="password" bind:value={pw} /></div>
    {#if fehler}<div class="fehler">{fehler}</div>{/if}
    <button type="button" class="link-knopf" onclick={vergessen}>Passwort vergessen?</button>
    <div class="knoepfe">
      <button type="button" class="knopf-2" onclick={abbrechen}>Abbrechen</button>
      <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Öffnen"}</button>
    </div>
  </form>
</div>

<style>
  .link-knopf{display:block;margin:0 0 12px;padding:0;background:none;border:0;font:inherit;font-size:var(--fs-sm);color:var(--marke-violett-dunkel);cursor:pointer;text-decoration:underline}
</style>
