<script>
  // „Zustimmung anfragen …“ – für einen Computer, der das Team nicht gegründet
  // hat (Einstellungen › Verbindungen, bei Antrag 3000 und Brainstorm 3000).
  //
  // stand = kontoStand() dieses Programms (konto.js). Nach jeder Änderung
  // meldet gemeldet({ konto, anfragen }) den neuen Stand an die Karte zurück.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as kt from "./konto.js";

  let { daten, app, stand, gemeldet } = $props();

  let name = $derived(kt.PROGRAMM_NAME[app]);
  let fragen = $derived(["anfragen", "abgelehnt", "abgelaufen"].includes(stand.zustand));
  let fenster = $state(false);
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");

  // Fehler zeigt das Fenster selbst (Dialog.svelte), es bleibt dann offen.
  async function anfragen() {
    meldung = fehler = "";
    gemeldet(await kt.anfragen({ daten, aufruf: invoke, app }));
    fenster = false;
    meldung = "Angefragt. Sag am besten kurz Bescheid: Zugestimmt wird in Dispo auf dem Computer, der das Team gegründet hat, unter „Einstellungen“ → „Team“.";
  }

  async function zurueckziehen() {
    meldung = fehler = "";
    arbeitet = true;
    try {
      gemeldet(await kt.anfrageZurueckziehen({ daten, aufruf: invoke, id: stand.anfrage.id }));
      meldung = "Anfrage zurückgezogen.";
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

{#if fragen}
  <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (fenster = true))}>{stand.zustand === "anfragen" ? "Zustimmung anfragen …" : "Noch einmal anfragen …"}</button>
{:else if stand.zustand === "angefragt"}
  <button class="knopf-2" onclick={zurueckziehen} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Anfrage zurückziehen"}</button>
{/if}
<div role="status">
  {#if meldung && (fragen || stand.zustand === "angefragt")}<p class="erfolg">{meldung}</p>{/if}
</div>
{#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}

{#if fenster}
  <Dialog titel={`Zustimmung für ${name} anfragen?`} speichern={anfragen} schliessen={() => (fenster = false)} knopf="Ja, anfragen">
    <p class="text">{name} soll auf diesem Computer mit ins Team. Darüber entscheidet, wer das Team gegründet hat. Dort erscheint deine Anfrage in Dispo unter „Einstellungen“ → „Team“.</p>
    <p class="text">Der Team-Server erfährt dafür nur, welches Programm auf welchem Computer dazukommen soll. Stimmt der andere Computer zu, hast du sieben Tage Zeit, {name} hier ins Team zu holen.</p>
  </Dialog>
{/if}

<style>
  .text{max-width:680px;line-height:1.5;margin:0 0 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:6px 0 0;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin-top:6px;max-width:680px}
</style>
