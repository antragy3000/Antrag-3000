<script>
  // Knopf „An Papierkram übergeben“ + Fenster mit dem Einmal-Code.
  //
  // Ablauf (abgestimmt mit dem Nutzer, Uebergabe-Format.md §4a):
  // Knopf -> Speichern-Dialog des Systems -> dieses Fenster zeigt den Code.
  // Die Datei ist verschlüsselt; ohne den Code kann sie niemand öffnen.
  // Der Code wird NUR hier angezeigt – nicht gespeichert, nicht
  // protokolliert. Schließt man das Fenster, ist er weg (dann einfach
  // noch einmal übergeben; Papierkram erkennt schon Übernommenes wieder).
  import { invoke } from "@tauri-apps/api/core";
  import { alsDialog } from "$lib/dialog.js";

  /** uebergeben(): Promise<{pfad, code} | null>  (null = abgebrochen) */
  let { uebergeben, anzahl = 0 } = $props();

  let beschaeftigt = $state(false);
  /** @type {{pfad:string, code:string} | null} */
  let ergebnis = $state(null);
  let fehler = $state("");
  let kopiert = $state(false);

  async function los() {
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
  }
</script>

<button
  class="zweit"
  onclick={los}
  disabled={beschaeftigt}
  title="Belege, Dateien und Geldquellen dieses Projekts als verschlüsselte Datei für die Buchhaltungs-App Papierkram 3000 speichern"
>
  {beschaeftigt ? "Wird verpackt …" : "📤 An Papierkram übergeben"}
</button>

{#if fehler && !ergebnis}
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
  .kopieren {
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
  .dialog-knoepfe {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }
</style>
