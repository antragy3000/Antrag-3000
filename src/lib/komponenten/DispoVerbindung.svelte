<script>
  // Karte „Dispo 3000“ auf der Seite Stammdaten & Team (Phase D5-4).
  // Koppelt diese Organisation mit Dispo 3000 auf DEMSELBEN Computer.
  // Danach schickt Antrag 3000 von selbst den Stand aller nicht
  // archivierten Projekte hinüber (Name, Titel, Zeitraum, Ort/Beteiligte als
  // Hinweistext, Fristen) – nie Kostenplan, Projekttexte, Bankdaten, Belege.
  //
  // Die Logik steckt in $lib/dispoKopplung.js (getestet) und im Objekt
  // `dispo`, das +page.svelte übergibt:
  //   dispo = { kopplung, da(), koppeln(code), senden(), loesen(),
  //             fehler, zuletzt }
  // Diese Karte zeigt nur an und ruft auf.
  import { fragen } from "$lib/frage.js";
  import { onMount } from "svelte";
  import { statusText } from "$lib/dispoKopplung.js";

  let { dispo } = $props();

  let code = $state("");
  let beschaeftigt = $state(false);
  let meldung = $state("");
  let fehler = $state("");
  let da = $state(/** @type {boolean | null} */ (null));

  const k = $derived(dispo?.kopplung ?? null);
  const autoFehler = $derived(k ? (dispo?.fehler ?? "") : "");
  const zuletzt = $derived(k ? (dispo?.zuletzt ?? "") : "");

  async function nachsehen() {
    try {
      da = await dispo.da();
    } catch {
      da = false;
    }
  }
  onMount(nachsehen);

  /** @param {string} iso */
  const zeit = (iso) => {
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? ""
      : d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  /** @param {SubmitEvent} ev */
  async function koppeln(ev) {
    ev.preventDefault();
    fehler = "";
    meldung = "";
    beschaeftigt = true;
    try {
      // Lange Striche (aus Mails/Word) zu normalen machen.
      await dispo.koppeln(code.trim().replace(/[‐-―−]/g, "-"));
      code = "";
      meldung = "✓ Gekoppelt! Dispo zeigt in wenigen Sekunden „Gekoppelt mit Antrag 3000“. Deine Projekte gehen gleich hinüber.";
    } catch (e) {
      fehler = String(/** @type {any} */ (e)?.message ?? e);
    } finally {
      beschaeftigt = false;
      nachsehen();
    }
  }

  async function senden() {
    fehler = "";
    meldung = "";
    beschaeftigt = true;
    try {
      const r = await dispo.senden();
      meldung = r === "gleich" ? "Dispo hat schon den neuesten Stand." : r === "nicht-da" ? "" : "✓ Stand an Dispo geschickt.";
    } catch (e) {
      fehler = String(/** @type {any} */ (e)?.message ?? e);
    } finally {
      beschaeftigt = false;
      nachsehen();
    }
  }

  async function loesen() {
    if (
      !(await fragen(
        "Kopplung mit Dispo 3000 lösen? Dann gehen keine Projekte und Fristen mehr hinüber. In Dispo die Kopplung bitte ebenfalls lösen (Einstellungen → „Kopplung lösen …“).",
        "Kopplung lösen",
      ))
    )
      return;
    fehler = "";
    meldung = "";
    try {
      await dispo.loesen();
    } catch (e) {
      fehler = String(/** @type {any} */ (e)?.message ?? e);
    } finally {
      nachsehen();
    }
  }
</script>

<section class="dispo-karte" aria-labelledby="dispo-titel">
  <h2 id="dispo-titel">Dispo 3000</h2>
  <p class="status" aria-live="polite">{statusText(k)}</p>

  {#if k}
    <p class="dezent">
      Änderungen an Projekten und Fristen gehen <strong>automatisch</strong> an Dispo – nach dem
      Speichern und nach dem Entsperren. Dispo bekommt nur Name, Titel, Zeitraum, Ort und
      Beteiligte (als Hinweis) und die Fristen deiner Projekte – nie Kostenplan, Projekttexte,
      Bankdaten oder Belege.
    </p>
    {#if zuletzt}<p class="dezent klein">Zuletzt geschickt: {zeit(zuletzt)}</p>{/if}
    {#if da === false}
      <p class="hinweis">Dispo 3000 ist auf diesem Computer gerade nicht zu finden – es wird gesendet, sobald es wieder da ist.</p>
    {/if}
    <!-- Nach „Jetzt senden“ steht derselbe Grund unten – dann nur einmal zeigen. -->
    {#if autoFehler && !fehler}<p class="fehler" role="alert">⚠ Automatisch nicht gesendet: {autoFehler}</p>{/if}
    <div class="knoepfe">
      <button class="zweit" onclick={senden} disabled={beschaeftigt}>
        {beschaeftigt ? "Einen Moment …" : "Jetzt senden"}
      </button>
      <button class="zweit loesen" onclick={loesen} disabled={beschaeftigt}>Kopplung lösen …</button>
    </div>
  {:else}
    <p class="dezent">
      Dispo 3000 (die Theaterdisposition) läuft auf <strong>diesem</strong> Computer? Dann einmal
      koppeln: Dispo bekommt danach von selbst Name, Titel, Zeitraum und Fristen deiner Projekte –
      verschlüsselt, ohne Internet, nie Kostenplan, Texte, Bankdaten oder Belege.
    </p>
    {#if da === false}
      <p class="hinweis">Dispo 3000 ist auf diesem Computer (noch) nicht zu finden.</p>
    {/if}
    <ol class="schritte">
      <li>In Dispo: <strong>Einstellungen</strong> → „Mit Antrag 3000 koppeln …“.</li>
      <li>Den Code, den Dispo dann zeigt, hier eingeben:</li>
    </ol>
    <form class="koppeln" onsubmit={koppeln}>
      <input
        bind:value={code}
        placeholder="z. B. K7QF-3MXA-9TPR"
        aria-label="Kopplungs-Code aus Dispo 3000"
        autocomplete="off"
        spellcheck="false"
      />
      <button class="primaer" disabled={beschaeftigt || !code.trim()}>
        {beschaeftigt ? "Wird geprüft …" : "Koppeln"}
      </button>
    </form>
  {/if}

  {#if meldung}<p class="erfolg" role="status">{meldung}</p>{/if}
  {#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
</section>

<style>
  .dispo-karte {
    margin-top: 16px;
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 12px;
    padding: 20px 22px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 1.1rem;
  }
  .status {
    margin: 0 0 8px;
    font-weight: 600;
    color: var(--text);
  }
  .dezent {
    color: var(--text-muted);
    font-size: 0.92rem;
    line-height: 1.55;
  }
  .dezent.klein {
    font-size: 0.82rem;
  }
  .hinweis {
    font-size: 0.9rem;
    line-height: 1.45;
    color: var(--text-2);
  }
  .fehler {
    color: var(--gefahr-text);
    white-space: pre-line;
  }
  .erfolg {
    color: var(--erfolg-text);
    font-weight: 600;
  }
  .schritte {
    margin: 0 0 10px 20px;
    padding: 0;
    line-height: 1.6;
    font-size: 0.95rem;
    color: var(--text-2);
  }
  .koppeln {
    display: flex;
    gap: 8px;
  }
  .koppeln input {
    flex: 1;
    min-width: 0;
    padding: 9px 11px;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
    color: var(--text);
    font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
    font-size: 1.05rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .koppeln input::placeholder {
    text-transform: none;
    letter-spacing: normal;
  }
  .knoepfe {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
  button.primaer {
    padding: 9px 16px;
    font-size: 0.92rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  button.primaer:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  button.primaer:disabled {
    background: var(--grau-3);
    cursor: default;
  }
  button.zweit {
    padding: 9px 16px;
    font-size: 0.92rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
  }
  button.zweit:hover:not(:disabled) {
    border-color: var(--akzent);
  }
  button:disabled {
    cursor: default;
    opacity: 0.7;
  }
  /* „button.“ davor, sonst gewinnt die Farbe von button.zweit. */
  button.loesen {
    color: var(--gefahr-text);
  }
</style>
