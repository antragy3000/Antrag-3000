<script>
  // Seite „Verbindungen“ (seit B6a): Kopplung mit Dispo 3000 auf DIESEM
  // Computer und seit B7c das Team (TeamAbschnitt.svelte).
  //
  // Die Kopplung geht nicht übers Internet: Beide Programme tauschen
  // verschlüsselte Dateien über Ordner auf diesem Computer aus. Brainstorm
  // funktioniert auch ganz ohne Dispo.
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import TeamAbschnitt from "./TeamAbschnitt.svelte";
  import TeilenAbschnitt from "./TeilenAbschnitt.svelte";
  import { teamVon } from "./team.js";
  import * as dk from "./dispoKopplung.js";
  import { nameAusDispo } from "./organisationen.js";

  // speichern(fn): ändert die offene Organisation und speichert sie
  // abgleich: letzter Stand der Personen und Räume aus Dispo (App.svelte, B6b)
  // teilen: { stand, tun } für „Geteilte Projekte“; null, solange es das noch nicht gibt
  // schutz, teamEingang, teamNachsehen: für den Abschnitt „Team“
  // liste: alle Organisationen; nameUebernehmen(id, name): benennt eine um (App.svelte)
  let { org, liste, nameUebernehmen, daten, speichern, version, abgleich = null, schutz, teamEingang = null, teamNachsehen, teilen = null } = $props();
  const uhrzeit = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  let kopplung = $derived(dk.kopplungVon(daten));
  let dispoName = $derived(nameAusDispo(daten, liste, org.id));
  let dispoDa = $state(true);
  let fenster = $state(null); // "koppeln" | "loesen" | {name: Name aus Dispo, dem man zustimmen soll}
  let code = $state(""); // nur bis das Fenster zugeht – nirgends gespeichert
  let codeFehler = $state("");
  let meldung = $state("");

  const nachsehen = async () => (dispoDa = await invoke("dispo_da").catch(() => false));
  if (dk.DISPO_FREIGESCHALTET) onMount(nachsehen);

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

  async function umbenennen() {
    await nameUebernehmen(org.id, fenster.name);
    meldung = `Diese Organisation heißt jetzt „${fenster.name}“.`;
    fenster = null;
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

  {#if dk.DISPO_FREIGESCHALTET}
  <section aria-labelledby="vb-dispo">
    <h2 id="vb-dispo">Dispo 3000</h2>
    <p>Mit Dispo 3000 auf diesem Computer gekoppelt, übernimmt Brainstorm von selbst Personen und Räume aus Dispo in alle Projekte: Rufnamen, Abteilungen und die Tage, an denen jemand nicht da ist, ohne Grund. Darüber kann Dispo Brainstorm auch ins Team holen. Die beiden Programme tauschen dafür verschlüsselte Dateien auf diesem Computer aus, nichts davon geht ins Internet.</p>
    <p class="status"><b>{dk.statusText(daten)}</b></p>
    {#if kopplung}
      {#if abgleich?.zeit}
        <p>Personen und Räume aus Dispo sind in allen Projekten: {abgleich.personen === 1 ? "1 Person" : `${abgleich.personen} Personen`}, {abgleich.raeume === 1 ? "1 Raum" : `${abgleich.raeume} Räume`} (zuletzt um {uhrzeit(abgleich.zeit)} Uhr). Ändern kannst du sie nur in Dispo.</p>
      {:else}
        <p>Personen und Räume kommen von selbst, sobald Dispo einmal gespeichert hat. Ändern kannst du sie dann nur in Dispo.</p>
      {/if}
      {#if abgleich?.fehler}<div class="fehler" role="alert">Beim letzten Abgleich mit Dispo: {abgleich.fehler}</div>{/if}
      <div class="reihe">
        {#if dispoName.art === "uebernehmen"}<button class="knopf-2" onclick={() => ((meldung = ""), (fenster = { name: dispoName.name }))}>Namen aus Dispo übernehmen …</button>{/if}
        <button class="knopf-2" onclick={() => ((meldung = ""), (fenster = "loesen"))}>Kopplung lösen …</button>
      </div>
    {:else if dispoDa}
      <p>Dafür brauchst du Dispo 3000 ab Version 0.5.0.</p>
      <button class="knopf" onclick={oeffnen}>Mit Dispo 3000 koppeln …</button>
    {:else}
      <p class="hinweis">Dispo 3000 ist auf diesem Computer nicht eingerichtet (oder wurde noch nie gestartet).</p>
      <button class="knopf-2" onclick={nachsehen}>Noch einmal nachsehen</button>
    {/if}
    <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
  </section>

  <TeamAbschnitt {org} {liste} {nameUebernehmen} {daten} {schutz} {speichern} eingang={teamEingang} nachsehen={teamNachsehen} teilen={!!teilen} />
  {#if teilen && teamVon(daten)}<TeilenAbschnitt {daten} {schutz} {...teilen} />{/if}
  {:else}
  <p>Die Verbindung mit Dispo 3000 kommt mit einem späteren Update.</p>
  {/if}
</div>

{#if fenster === "koppeln"}
  <Dialog titel="Mit Dispo 3000 koppeln" knopf="Koppeln" speichern={koppeln} schliessen={() => (fenster = null)}>
    <ol class="schritte">
      <li>Öffne Dispo 3000 und dort „Einstellungen“ → „Verbindungen“.</li>
      <li>Klicke auf „Mit Brainstorm 3000 koppeln“. Dispo zeigt einen Code mit 12 Zeichen. Fehlt der Knopf, ist dein Dispo älter als Version 0.5.0: Aktualisiere es zuerst.</li>
      <li>Gib den Code hier ein.</li>
    </ol>
    <div class="feld">
      <label for="vb-code">Code aus Dispo</label>
      <input id="vb-code" bind:value={code} autocomplete="off" spellcheck="false" placeholder="z. B. ABCD-EFGH-JKMN" aria-invalid={!!codeFehler} aria-describedby={codeFehler ? "vb-code-f" : undefined} />
      {#if codeFehler}<p class="fehlertext" id="vb-code-f">{codeFehler}</p>{/if}
    </div>
    <p class="hinweis">Gekoppelt wird „{daten.name}“. Hast du mehrere Organisationen, koppelt jede für sich.</p>
  </Dialog>
{:else if fenster?.name}
  <Dialog titel="Namen aus Dispo übernehmen" knopf="Umbenennen" speichern={umbenennen} schliessen={() => (fenster = null)}>
    <p>Diese Organisation heißt dann „{fenster.name}“ statt „{daten.name}“.</p>
    <p>Deine Projekte bleiben, wie sie sind, ebenso Passwort und Verbindungen. Sicherungen, die du schon gespeichert hast, behalten den alten Namen.</p>
    <p class="hinweis">So hieß die Planung in Dispo, als du gekoppelt hast. Spätere Namensänderungen in Dispo kommen hier nicht an.</p>
  </Dialog>
{:else if fenster === "loesen"}
  <Dialog titel="Kopplung mit Dispo 3000 lösen" knopf="Kopplung lösen" speichern={loesen} schliessen={() => (fenster = null)}>
    <p>Brainstorm vergisst dann den gemeinsamen Schlüssel. Deine Projekte bleiben, wie sie sind. Personen und Räume aus Dispo bleiben stehen, werden aber nicht mehr aktualisiert. Eine Verbindung zum Team bleibt bestehen.</p>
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
  .reihe{display:flex;gap:8px;flex-wrap:wrap}
  .schritte{margin:0 0 14px;padding-left:20px;line-height:1.5}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;overflow-wrap:anywhere}
</style>
