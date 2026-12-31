<script>
  // „Anfragen aus dem Team“ in der Karte „Team“ (nur auf dem Computer, der das
  // Team gegründet hat): Ein anderer Computer möchte ein weiteres Programm ins
  // Team holen (konto.js, CLAUDE.md Grundprinzip 5).
  //
  // liste = offene Anfragen (App.svelte sieht alle zwei Minuten nach),
  // gemeldet(liste) = neuer Stand nach einer Entscheidung.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as kt from "./konto.js";

  let { daten, liste = [], gemeldet } = $props();

  let frage = $state(null); // Anfrage, der zugestimmt werden soll
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");

  async function entscheiden(a, zustimmen) {
    meldung = fehler = "";
    try {
      gemeldet(await kt.anfrageEntscheiden({ daten, aufruf: invoke, id: a.id, zustimmen }));
    } catch (e) {
      // Vielleicht zurückgezogen oder schon beantwortet: Liste auffrischen.
      kt.teamAnfragen(daten, invoke).then(gemeldet).catch(() => {});
      throw e;
    }
    meldung = zustimmen
      ? `Zugestimmt. Auf „${a.computer}“ kann ${kt.PROGRAMM_NAME[a.app]} jetzt sieben Tage lang ins Team geholt werden.`
      : `Abgelehnt. ${kt.PROGRAMM_NAME[a.app]} kommt auf „${a.computer}“ nicht ins Team.`;
  }

  async function zustimmen() {
    await entscheiden(frage, true);
    frage = null;
  }

  async function ablehnen(a) {
    arbeitet = true;
    try {
      await entscheiden(a, false);
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

{#if liste.length}
  <div class="anfragen">
    <h4 id="ta-titel">Anfragen aus dem Team</h4>
    <ul aria-labelledby="ta-titel">
      {#each liste as a (a.id)}
        <li>
          <p><b>{a.computer}</b> möchte <b>{kt.PROGRAMM_NAME[a.app]}</b> ins Team holen <span class="leise">(angefragt am {kt.zeitText(a.angefragt_am)})</span></p>
          <div class="zeile">
            <button class="knopf-2" onclick={() => ((meldung = fehler = ""), (frage = a))} disabled={arbeitet} aria-label={`Zustimmen: ${kt.PROGRAMM_NAME[a.app]} auf ${a.computer}`}>Zustimmen …</button>
            <button class="knopf-2" onclick={() => ablehnen(a)} disabled={arbeitet} aria-label={`Ablehnen: ${kt.PROGRAMM_NAME[a.app]} auf ${a.computer}`}>Ablehnen</button>
          </div>
        </li>
      {/each}
    </ul>
  </div>
{/if}
<div role="status">
  {#if meldung}<p class="erfolg">{meldung}</p>{/if}
</div>
{#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}

{#if frage}
  <Dialog titel={`${kt.PROGRAMM_NAME[frage.app]} auf „${frage.computer}“ ins Team lassen?`} speichern={zustimmen} schliessen={() => (frage = null)} knopf="Ja, zustimmen">
    <p class="text">{kt.PROGRAMM_NAME[frage.app]} bekommt auf diesem anderen Computer einen eigenen Ausweis für euer Team. Stimm nur zu, wenn du den Computer kennst.</p>
    <p class="text">Einladen oder andere sperren kann er damit nicht. Die Zustimmung gilt nur für dieses eine Programm, einmal und sieben Tage lang.</p>
  </Dialog>
{/if}

<style>
  h4{font-size:var(--fs-base, 1rem);margin:0 0 6px}
  .anfragen{border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;margin:0 0 12px;max-width:680px}
  ul{list-style:none;margin:0;padding:0}
  li + li{border-top:1px solid var(--n-rand);margin-top:10px;padding-top:10px}
  li p{margin:0;line-height:1.5;overflow-wrap:anywhere}
  .zeile{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
  .text{max-width:680px;line-height:1.5;margin:0 0 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin:0 0 12px;max-width:680px}
</style>
