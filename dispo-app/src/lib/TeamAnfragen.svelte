<script>
  // „Anfragen aus dem Team“ in der Karte „Team“ (nur auf dem Computer, der das
  // Team gegründet hat): Ein anderer Computer möchte ein weiteres Programm ins
  // Team holen (konto.js, CLAUDE.md Grundprinzip 5).
  //
  // liste = offene Anfragen (App.svelte sieht alle zwei Minuten nach),
  // gemeldet(liste) = neuer Stand nach einer Entscheidung.
  import { tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import Zahl from "../../../gemeinsam/oberflaeche/Zahl.svelte";
  import * as kt from "./konto.js";
  import { anfragenText } from "./anfragenHinweis.js";

  let { daten, liste = [], gemeldet } = $props();

  let frage = $state(null); // Anfrage, der zugestimmt werden soll
  let arbeitet = $state(false);
  let entscheidet = false; // eine Antwort ist gerade unterwegs zum Server
  let meldung = $state("");
  let fehler = $state("");
  let titel = $state(null);
  let meldungFeld = $state(null);

  // Verschwindet eine Anfrage, verschwinden auch ihre Knöpfe. Stand der Fokus
  // dort, geht er zur Überschrift oder zur Meldung statt verloren.
  async function fokusHalten() {
    await tick();
    if (document.activeElement === document.body) (titel ?? meldungFeld)?.focus({ preventScroll: true });
  }

  // Alle weg, ohne dass hier entschieden wurde: kurz sagen, warum.
  let vorher = 0;
  $effect(() => {
    const jetzt = liste.length;
    if (jetzt > vorher) meldung = ""; // neue Anfrage: die alte Antwort nicht mehr danebenstehen lassen
    if (vorher && !jetzt && !entscheidet && !frage && !meldung && !fehler) {
      meldung = "Die Anfrage ist nicht mehr offen: zurückgezogen, abgelaufen oder schon beantwortet.";
    }
    if (jetzt < vorher && !frage) fokusHalten();
    vorher = jetzt;
  });

  async function entscheiden(a, zustimmen) {
    meldung = fehler = "";
    entscheidet = true;
    try {
      gemeldet(await kt.anfrageEntscheiden({ daten, aufruf: invoke, id: a.id, zustimmen }));
    } catch (e) {
      // Vielleicht zurückgezogen oder schon beantwortet: Liste auffrischen.
      kt.teamAnfragen(daten, invoke).then(gemeldet).catch(() => {});
      throw e;
    } finally {
      entscheidet = false;
    }
    meldung = zustimmen
      ? `Zugestimmt. Auf „${a.computer}“ kann ${kt.PROGRAMM_NAME[a.app]} jetzt sieben Tage lang ins Team geholt werden.`
      : `Abgelehnt. ${kt.PROGRAMM_NAME[a.app]} kommt auf „${a.computer}“ nicht ins Team.`;
  }

  async function zustimmen() {
    await entscheiden(frage, true);
    frage = null;
    fokusHalten();
  }

  async function ablehnen(a) {
    arbeitet = true;
    try {
      await entscheiden(a, false);
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
      fokusHalten();
    }
  }
</script>

{#if liste.length}
  <div class="anfragen">
    <h4 id="ta-titel" bind:this={titel} tabindex="-1">Anfragen aus dem Team <Zahl zahl={liste.length} text={anfragenText(liste.length)} /></h4>
    <ul aria-labelledby="ta-titel">
      {#each liste as a (a.id)}
        <li>
          <p><span class="neu">Neu</span> <b>{a.computer}</b> möchte <b>{kt.PROGRAMM_NAME[a.app]}</b> ins Team holen <span class="leise">(angefragt am {kt.zeitText(a.angefragt_am)})</span></p>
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
  {#if meldung}<p class="erfolg" bind:this={meldungFeld} tabindex="-1">{meldung}</p>{/if}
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
  .anfragen{scroll-margin-top:16px}
  /* Nach dem Sprung hierher (anfragenHinweis.js) kurz hervorheben. */
  .anfragen:global([data-gezeigt]){animation:aufleuchten 2.4s ease-out}
  @keyframes aufleuchten{0%,60%{background:var(--marke-beere-tint);box-shadow:0 0 0 3px var(--marke-beere-dunkel)}100%{background:transparent;box-shadow:0 0 0 3px transparent}}
  /* Weniger Bewegung gewünscht: nur ein ruhiger Rahmen, ohne Ausblenden. */
  @media (prefers-reduced-motion:reduce){.anfragen:global([data-gezeigt]){animation:rahmen 2.4s step-end}}
  @keyframes rahmen{0%{box-shadow:0 0 0 3px var(--marke-beere-dunkel)}100%{box-shadow:none}}
  .neu{display:inline-block;margin-right:4px;padding:0 8px;border-radius:999px;font-size:var(--fs-xs);font-weight:700;background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border:1px solid var(--sig-warnung-rand)}
  ul{list-style:none;margin:0;padding:0}
  li + li{border-top:1px solid var(--n-rand);margin-top:10px;padding-top:10px}
  li p{margin:0;line-height:1.5;overflow-wrap:anywhere}
  .zeile{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
  .text{max-width:680px;line-height:1.5;margin:0 0 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin:0 0 12px;max-width:680px}
</style>
