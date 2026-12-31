<script>
  // Knopf „An Papierkram übergeben“ + die Fenster dazu.
  //
  // Zwei Wege (Uebergabe-Format.md §4a und §6):
  //  1. Datei + Einmal-Code (für Papierkram auf einem ANDEREN Computer):
  //     Speichern-Dialog des Systems -> dieses Fenster zeigt den Code. Der
  //     Code wird NUR hier angezeigt – nicht gespeichert, nicht protokolliert.
  //  2. Postfach (Papierkram auf DIESEM Computer, einmal gekoppelt): Die
  //     Übergabe landet verschlüsselt direkt in Papierkram, ohne Datei und Code.
  //     Gekoppelt geht das AUTOMATISCH (beim Verlassen der Abrechnung, siehe
  //     +page.svelte papierkramAutomatisch); der Knopf schickt dann mit EINEM
  //     Klick sofort – ohne Fenster, nur eine kurze Rückmeldung am Knopf.
  //     Datei-Weg und „Kopplung lösen“ liegen hinter dem kleinen Pfeil daneben.
  // Gibt es auf diesem Computer kein Papierkram und keine Kopplung, geht der
  // Knopf wie bisher direkt den Datei-Weg.
  import { fragen } from "$lib/frage.js";
  import { invoke } from "@tauri-apps/api/core";
  import { alsDialog } from "$lib/dialog.js";

  /**
   * uebergeben(): Promise<{pfad, code} | null>  (null = abgebrochen)
   * kopplung: {kopplung, postfachDa(), koppeln(code), senden(), loesen()} oder null
   */
  let { uebergeben, kopplung = null, anzahl = 0 } = $props();

  let beschaeftigt = $state(false);
  /** @type {{pfad:string, code:string} | null} */
  let ergebnis = $state(null);
  let fehler = $state("");
  let kopiert = $state(false);
  /** Auswahl-Fenster offen? {da: Papierkram auf diesem Computer gefunden} */
  let wahl = $state(/** @type {{da:boolean} | null} */ (null));
  let code = $state("");
  let koppelnFehler = $state("");
  let geradeGekoppelt = $state(false);
  /** Kurze Rückmeldung am Knopf nach dem Senden (statt eines Fensters). */
  let gesendet = $state(false);
  let gesendetTimer = 0;

  const k = $derived(kopplung?.kopplung ?? null);
  // Automatisch nicht übergebene Projekte (Grund steht im Tooltip).
  const autoFehler = $derived(k ? (kopplung?.fehler ?? []) : []);
  const fehlerTitel = $derived(
    autoFehler.map((f) => `„${f.name}“ ging nicht automatisch an Papierkram: ${f.text}`).join("\n") +
      "\nKlick = dieses Projekt jetzt noch einmal versuchen.",
  );

  async function los() {
    fehler = "";
    if (!kopplung) return dateiWeg();
    if (kopplung.kopplung) return ablegen();
    return wahlOeffnen();
  }

  // Das Fenster mit allen Wegen (koppeln / ablegen / Datei / lösen).
  async function wahlOeffnen() {
    fehler = "";
    beschaeftigt = true;
    let da = false;
    try {
      da = await kopplung.postfachDa();
    } catch {
      da = false;
    }
    beschaeftigt = false;
    // Kein Papierkram hier und nie gekoppelt: wie bisher direkt als Datei.
    if (!da && !kopplung.kopplung) return dateiWeg();
    koppelnFehler = "";
    geradeGekoppelt = false;
    wahl = { da };
  }

  async function dateiWeg() {
    wahl = null;
    fehler = "";
    beschaeftigt = true;
    try {
      ergebnis = await uebergeben();
    } catch (e) {
      fehler = String(e?.message ?? e);
    } finally {
      beschaeftigt = false;
    }
  }

  async function ablegen() {
    fehler = "";
    beschaeftigt = true;
    try {
      // Papierkram nicht (mehr) da: das Fenster mit dem Datei-Weg zeigen.
      if (!(await kopplung.postfachDa().catch(() => false))) {
        beschaeftigt = false;
        koppelnFehler = "";
        geradeGekoppelt = false;
        wahl = { da: false };
        return;
      }
      await kopplung.senden();
      wahl = null;
      gesendet = true;
      clearTimeout(gesendetTimer);
      gesendetTimer = setTimeout(() => (gesendet = false), 4000);
    } catch (e) {
      fehler = String(e?.message ?? e);
    } finally {
      beschaeftigt = false;
    }
  }

  async function koppeln(ev) {
    ev.preventDefault();
    koppelnFehler = "";
    beschaeftigt = true;
    try {
      // Lange Striche (aus Mails/Word) zu normalen machen.
      await kopplung.koppeln(code.replace(/[‐-―−]/g, "-"));
      code = "";
      geradeGekoppelt = true;
    } catch (e) {
      koppelnFehler = String(e?.message ?? e);
    } finally {
      beschaeftigt = false;
    }
  }

  async function loesen() {
    if (
      !(await fragen(
        "Kopplung mit Papierkram lösen? Übergaben gehen dann wieder als Datei mit Code. In Papierkram die Kopplung bitte ebenfalls lösen (Übergaben → „Kopplung lösen“).",
        "Kopplung lösen",
      ))
    )
      return;
    fehler = "";
    try {
      await kopplung.loesen();
      geradeGekoppelt = false;
    } catch (e) {
      fehler = String(e?.message ?? e);
    }
  }

  async function kopieren() {
    if (!ergebnis) return;
    try {
      // Wie bei CryptPad: Zwischenablage über das Betriebssystem
      // (nur SCHREIBEN ist erlaubt).
      await invoke("plugin:clipboard-manager|write_text", { text: ergebnis.code });
      kopiert = true;
      setTimeout(() => (kopiert = false), 2500);
    } catch (e) {
      fehler = "Kopieren hat nicht geklappt – bitte den Code abschreiben.";
    }
  }

  function schliessen() {
    ergebnis = null;
    fehler = "";
    kopiert = false;
    wahl = null;
    code = "";
    koppelnFehler = "";
  }
</script>

<span class="pk-knopf">
  <button
    class="zweit"
    class:verbunden={!!k}
    class:warnung={autoFehler.length > 0 && !gesendet}
    onclick={los}
    disabled={beschaeftigt}
    aria-live="polite"
    title={autoFehler.length
      ? fehlerTitel
      : k
        ? "Gekoppelt: Änderungen gehen beim Verlassen der Abrechnung automatisch an Papierkram. Klick = dieses Projekt sofort."
        : "Belege, Dateien und Geldquellen dieses Projekts verschlüsselt an die Buchhaltungs-App Papierkram 3000 übergeben"}
  >
    {#if beschaeftigt && !wahl}Einen Moment …{:else if gesendet}✓ Liegt in Papierkram{:else if autoFehler.length}⚠ An Papierkram übergeben{:else}📤 An Papierkram übergeben{/if}
  </button>
  {#if k}
    <button
      class="zweit pfeil"
      onclick={wahlOeffnen}
      disabled={beschaeftigt}
      aria-label="Weitere Wege: als Datei übergeben, Kopplung lösen"
      title="Weitere Wege: als Datei übergeben, Kopplung lösen">▾</button
    >
  {/if}
</span>

{#if wahl}
  <div class="schleier">
    <div class="dialog" use:alsDialog={{ schliessen }}>
      <h2>An Papierkram übergeben</h2>
      {#if k}
        {#if geradeGekoppelt}
          <p class="erfolg">
            ✓ Gekoppelt! Ab jetzt gehen deine Belege von selbst an Papierkram – immer wenn du die
            Abrechnung verlässt. Den ersten Stand schickt Antrag 3000 gleich jetzt.
          </p>
        {/if}
        {#if wahl.da}
          <p>
            Gekoppelt mit Papierkram auf diesem Computer{#if k.buchhaltung}&nbsp;(Buchhaltung
              „{k.buchhaltung}“){/if}. Änderungen gehen <strong>automatisch</strong> hinüber, sobald
            du die Abrechnung verlässt – Papierkram übernimmt sie selbst.
          </p>
          {#if !geradeGekoppelt}
            <div class="mitte">
              <button class="primaer" onclick={ablegen} disabled={beschaeftigt}>
                {beschaeftigt ? "Wird verpackt …" : "📥 Jetzt sofort ablegen"}
              </button>
            </div>
          {/if}
        {:else}
          <p class="hinweis">
            Papierkram ist auf diesem Computer nicht (mehr) zu finden. Übergib die Belege als Datei.
          </p>
        {/if}
      {:else}
        <p>
          Papierkram läuft auf <strong>diesem</strong> Computer? Dann einmal koppeln – danach
          kommen die Belege dort direkt an, ohne Datei und Code.
        </p>
        <ol class="schritte">
          <li>In Papierkram: <strong>Übergaben</strong> → „Mit Antrag 3000 koppeln“.</li>
          <li>Den Code, den Papierkram dann zeigt, hier eingeben:</li>
        </ol>
        <form class="koppeln" onsubmit={koppeln}>
          <input
            bind:value={code}
            placeholder="z. B. K7QF-3MXA-9TPR"
            aria-label="Kopplungs-Code aus Papierkram"
            autocomplete="off"
            spellcheck="false"
          />
          <button class="primaer" disabled={beschaeftigt || !code.trim()}>
            {beschaeftigt ? "Wird geprüft …" : "Koppeln"}
          </button>
        </form>
        {#if koppelnFehler}<p class="fehler" role="alert">{koppelnFehler}</p>{/if}
      {/if}

      <div class="anders">
        <p class="hinweis">Papierkram läuft auf einem anderen Computer (z. B. bei der Kassenwart:in)?</p>
        <button class="zweit" onclick={dateiWeg} disabled={beschaeftigt}>Als Datei mit Code speichern …</button>
      </div>
      {#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}
      <div class="dialog-knoepfe">
        {#if k}<button class="zweit loesen" onclick={loesen} disabled={beschaeftigt}>Kopplung lösen</button>{/if}
        <button class="zweit" onclick={schliessen} disabled={beschaeftigt}>Schließen</button>
      </div>
    </div>
  </div>
{/if}

{#if fehler && !ergebnis && !wahl}
  <div class="schleier">
    <div class="dialog" use:alsDialog={{ schliessen }}>
      <h2>Übergabe nicht möglich</h2>
      <p class="fehler">{fehler}</p>
      <div class="dialog-knoepfe">
        <button class="primaer" onclick={schliessen}>OK</button>
      </div>
    </div>
  </div>
{/if}

{#if ergebnis}
  <div class="schleier">
    <div class="dialog" use:alsDialog={{ schliessen }}>
      <h2>Übergabe gespeichert</h2>
      <p>
        Die Datei liegt hier:<br />
        <span class="pfad">{ergebnis.pfad}</span>
      </p>
      <p>Zum Öffnen in Papierkram 3000 braucht man diesen Code:</p>
      <p class="code" aria-label="Einmal-Code">{ergebnis.code}</p>
      <div class="kopieren">
        <button class="zweit" onclick={kopieren}>{kopiert ? "✓ Kopiert" : "Code kopieren"}</button>
      </div>
      <p class="hinweis">
        🔑 <strong>Code getrennt von der Datei weitergeben</strong> – z. B. die
        Datei per Mail oder Stick, den Code per Telefon oder Messenger. Wer nur
        die Datei hat, kann sie nicht lesen.<br />
        Der Code wird nicht gespeichert. Schließt du dieses Fenster, ist er weg –
        dann einfach noch einmal übergeben.
      </p>
      {#if fehler}<p class="fehler">{fehler}</p>{/if}
      {#if anzahl === 0}
        <p class="hinweis">Hinweis: Dieses Projekt hat noch keine Belege – übergeben werden nur Projekt und Geldquellen.</p>
      {/if}
      <div class="dialog-knoepfe">
        <button class="primaer" onclick={schliessen}>Fertig</button>
      </div>
    </div>
  </div>
{/if}

<style>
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
    border-radius: 12px;
    padding: 28px 32px;
    max-width: 520px;
    width: 100%;
    max-height: 85vh;
    overflow-y: auto;
    box-shadow: 0 12px 40px var(--schatten-lg);
  }
  h2 {
    margin: 0 0 12px;
    font-size: 1.2rem;
  }
  .pfad {
    font-size: 0.85rem;
    word-break: break-all;
    color: var(--text-leise);
  }
  .code {
    font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-align: center;
    padding: 14px 8px;
    margin: 8px 0;
    border: 2px dashed var(--rand);
    border-radius: 10px;
    user-select: all;
  }
  /* Gleiche Knöpfe wie in der Abrechnung (Svelte-Stile gelten nur in der
     eigenen Komponente, darum hier noch einmal). */
  button.primaer,
  button.zweit {
    padding: 10px 18px;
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
  button.primaer:disabled {
    background: var(--grau-3);
    cursor: default;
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
  }
  .pk-knopf {
    display: inline-flex;
  }
  .pk-knopf .verbunden {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }
  .pk-knopf .warnung {
    color: var(--warnung-text);
    background: var(--warnung-bg);
    border-color: currentColor;
  }
  .pk-knopf .pfeil {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    border-left-width: 0;
    padding-left: 10px;
    padding-right: 10px;
  }
  .kopieren,
  .mitte {
    display: flex;
    justify-content: center;
    margin-bottom: 12px;
  }
  .hinweis {
    font-size: 0.9rem;
    line-height: 1.45;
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
  }
  .koppeln {
    display: flex;
    gap: 8px;
  }
  .koppeln input {
    flex: 1;
    min-width: 0;
    font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
    font-size: 1.1rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .koppeln input::placeholder {
    text-transform: none;
    letter-spacing: normal;
  }
  .anders {
    border-top: 1px solid var(--rand);
    margin-top: 18px;
    padding-top: 6px;
  }
  .loesen {
    margin-right: auto;
    color: var(--gefahr-text);
  }
  .dialog-knoepfe {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }
</style>
