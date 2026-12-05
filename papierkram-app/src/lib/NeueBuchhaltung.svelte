<script>
  // Fenster "Neue Buchhaltung": Name, Rechtsform und Passwort.
  //
  // Passwort: entweder DASSELBE wie die gerade offene Buchhaltung (dann
  // oeffnet ein Entsperren beide) oder ein EIGENES (dann bleibt sie getrennt
  // zu). Beim "selben" Passwort wird es zur Sicherheit noch einmal eingegeben
  // und geprueft – sonst laege bei einem Tippfehler unbemerkt ein anderes
  // Passwort auf der neuen Buchhaltung.
  import * as tresor from "./tresor.js";
  import { alsDialog } from "../../../src/lib/dialog.js";
  import RechtsformWahl from "./RechtsformWahl.svelte";

  let { aktiv, appVersion, fertig, abbrechen } = $props();

  let name = $state("");
  let rechtsform = $state("person");
  let art = $state("gleich"); // "gleich" | "eigen"
  let pw = $state("");
  let pw2 = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);

  async function anlegen(e) {
    e.preventDefault();
    fehler = "";
    if (!name.trim()) return (fehler = "Bitte gib der Buchhaltung einen Namen.");
    if (art === "eigen" && pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
    arbeitet = true;
    try {
      if (art === "gleich" && !(await tresor.passwortPruefen(aktiv.id, pw)))
        throw `Das ist nicht das Passwort von „${aktiv.daten.name}“.`;
      fertig(await tresor.erstellen(pw, { name, rechtsform }, appVersion));
    } catch (e) {
      fehler = String(e);
    } finally {
      pw = pw2 = "";
      arbeitet = false;
    }
  }
</script>

<div class="schleier">
  <form class="fenster" onsubmit={anlegen} use:alsDialog={{ schliessen: arbeitet ? null : abbrechen }}>
    <h2>Neue Buchhaltung</h2>
    <div class="feld"><label for="nb-name">Name</label><input id="nb-name" bind:value={name} placeholder="z. B. Theaterverein Freie Bühne" /></div>
    <div class="feld"><span class="titel">Wer bucht hier?</span></div>
    <RechtsformWahl bind:wert={rechtsform} />

    <div class="feld"><span class="titel">Passwort</span></div>
    <div class="pw-art" onchange={() => (fehler = "")}>
      <label><input type="radio" bind:group={art} value="gleich" /> Dasselbe wie „{aktiv.daten.name}“ <small>Ein Passwort öffnet beide.</small></label>
      <label><input type="radio" bind:group={art} value="eigen" /> Ein eigenes Passwort <small>Bleibt getrennt verschlossen, z. B. für einen Verein, den auch jemand anderes betreut.</small></label>
    </div>
    {#if art === "gleich"}
      <div class="feld"><label for="nb-pw">Passwort von „{aktiv.daten.name}“ zur Bestätigung</label><input id="nb-pw" type="password" bind:value={pw} /></div>
    {:else}
      <div class="feld"><label for="nb-pw1">Neues Passwort (mind. 8 Zeichen)</label><input id="nb-pw1" type="password" bind:value={pw} /></div>
      <div class="feld"><label for="nb-pw2">Passwort wiederholen</label><input id="nb-pw2" type="password" bind:value={pw2} /></div>
      <div class="hinweis">Auch dieses Passwort kann niemand wiederherstellen. Schreib es dir sicher auf.</div>
    {/if}

    {#if fehler}<div class="fehler">{fehler}</div>{/if}
    <div class="knoepfe">
      <button type="button" class="knopf-2" onclick={abbrechen}>Abbrechen</button>
      <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Anlegen"}</button>
    </div>
  </form>
</div>

<style>
  .pw-art{display:grid;gap:8px;margin-bottom:12px}
  .pw-art label{display:block;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px;cursor:pointer}
  .pw-art small{display:block;color:var(--n-muted);margin-left:22px}
</style>
