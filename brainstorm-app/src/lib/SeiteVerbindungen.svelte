<script>
  // Seite „Verbindungen“ (seit B6a): Kopplung mit Dispo 3000 auf DIESEM
  // Computer. Später kommt hier auch das Team dazu (Teilen, B7c).
  //
  // Die Kopplung geht nicht übers Internet: Beide Programme tauschen
  // verschlüsselte Dateien über Ordner auf diesem Computer aus. Brainstorm
  // funktioniert auch ganz ohne Dispo.
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import * as dk from "./dispoKopplung.js";

  // speichern(fn): ändert die offene Organisation und speichert sie
  let { org, daten, speichern, version } = $props();

  let kopplung = $derived(dk.kopplungVon(daten));
  let dispoDa = $state(true);
  let fenster = $state(null); // "koppeln" | "loesen"
  let code = $state(""); // nur bis das Fenster zugeht – nirgends gespeichert
  let codeFehler = $state("");
  let meldung = $state("");

  const nachsehen = async () => (dispoDa = await invoke("dispo_da").catch(() => false));
  onMount(nachsehen);

  function oeffnen() {
    code = codeFehler = meldung = "";
    fenster = "koppeln";
  }

  async function koppeln() {
    codeFehler = "";
    if (!code.trim()) {
      codeFehler = "Bitte gib den Code aus Dispo ein.";
      throw new Error(codeFehler);
    }
    // Fehler (z. B. „Der Code passt nicht“) zeigt das Fenster selbst an und bleibt offen.
    const name = await dk.koppeln({ code, org: { id: org.id, name: daten.name }, aufruf: invoke, speichern, appVersion: version, jetzt: new Date().toISOString() });
    code = "";
    fenster = null;
    meldung = `Gekoppelt mit Dispo 3000${name ? ` (Planung „${name}“)` : ""}.`;
  }

  async function loesen() {
    await speichern((d) => dk.ohneKopplung(d));
    fenster = null;
    meldung = "Die Kopplung ist gelöst. Löse sie auch in Dispo unter „Einstellungen“ → „Verbindungen“.";
  }
</script>

<div class="kopf"><h1 tabindex="-1">Verbindungen</h1></div>
<div class="scroll">
  <p>Brainstorm funktioniert auch ganz allein. Verbindungen zu anderen Programmen sind freiwillig.</p>

  <section aria-labelledby="vb-dispo">
    <h2 id="vb-dispo">Dispo 3000</h2>
    <p>Mit Dispo 3000 auf diesem Computer gekoppelt, kann Brainstorm später Personen und Räume aus Dispo übernehmen und gemeinsam mit Dispo ins Team kommen. Die beiden Programme tauschen dafür verschlüsselte Dateien auf diesem Computer aus, nichts davon geht ins Internet.</p>
    <p class="status"><b>{dk.statusText(daten)}</b></p>
    {#if kopplung}
      <button class="knopf-2" onclick={() => ((meldung = ""), (fenster = "loesen"))}>Kopplung lösen …</button>
    {:else if dispoDa}
      <button class="knopf" onclick={oeffnen}>Mit Dispo 3000 koppeln …</button>
    {:else}
      <p class="hinweis">Dispo 3000 ist auf diesem Computer nicht eingerichtet (oder wurde noch nie gestartet).</p>
      <button class="knopf-2" onclick={nachsehen}>Noch einmal nachsehen</button>
    {/if}
    <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
  </section>
</div>

{#if fenster === "koppeln"}
  <Dialog titel="Mit Dispo 3000 koppeln" knopf="Koppeln" speichern={koppeln} schliessen={() => (fenster = null)}>
    <ol class="schritte">
      <li>Öffne Dispo 3000 und dort „Einstellungen“ → „Verbindungen“.</li>
      <li>Klicke auf „Mit Brainstorm 3000 koppeln“. Dispo zeigt einen Code mit 12 Zeichen.</li>
      <li>Gib den Code hier ein.</li>
    </ol>
    <div class="feld">
      <label for="vb-code">Code aus Dispo</label>
      <input id="vb-code" bind:value={code} autocomplete="off" spellcheck="false" placeholder="z. B. ABCD-EFGH-JKMN" aria-invalid={!!codeFehler} aria-describedby={codeFehler ? "vb-code-f" : undefined} />
      {#if codeFehler}<p class="fehlertext" id="vb-code-f">{codeFehler}</p>{/if}
    </div>
    <p class="hinweis">Gekoppelt wird „{daten.name}“. Hast du mehrere Organisationen, koppelt jede für sich.</p>
  </Dialog>
{:else if fenster === "loesen"}
  <Dialog titel="Kopplung mit Dispo 3000 lösen" knopf="Kopplung lösen" speichern={loesen} schliessen={() => (fenster = null)}>
    <p>Brainstorm vergisst dann den gemeinsamen Schlüssel. Deine Projekte bleiben, wie sie sind.</p>
    <p class="hinweis">Löse die Kopplung danach auch in Dispo. Koppeln kannst du jederzeit wieder.</p>
  </Dialog>
{/if}

<style>
  .kopf{flex:none;background:#fff;border-bottom:1px solid var(--n-rand);padding:16px 20px;min-height:67px;display:flex;align-items:center}
  h1{font-size:var(--fs-xl);margin:0}
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  .scroll{flex:1;min-height:0;overflow:auto;padding:20px}
  .scroll > *{max-width:680px}
  p{margin:0 0 12px;line-height:1.5}
  .schritte{margin:0 0 14px;padding-left:20px;line-height:1.5}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;overflow-wrap:anywhere}
</style>
