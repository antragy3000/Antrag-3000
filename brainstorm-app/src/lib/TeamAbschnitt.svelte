<script>
  // Abschnitt „Team“ auf der Seite „Verbindungen“ (B7c). Vor dem Klick auf
  // „Verbinden“ geht nichts ins Netz, danach nur die Anmeldung (team.js).
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { laeuft } from "./geteilt.js";
  import * as tm from "./team.js";
  import { kopplungVon } from "./dispoKopplung.js";

  // eingang: {vorschlag, fehler} aus dem Postfach (App.svelte sieht regelmäßig nach)
  // schutz: hat diese Organisation ein eigenes Passwort?
  let { daten, schutz, speichern, eingang = null, nachsehen, teilen = false } = $props();

  let team = $derived(tm.teamVon(daten));
  let kopplung = $derived(kopplungVon(daten));
  let vorschlag = $derived(kopplung ? (eingang?.vorschlag ?? null) : null);
  let stand = $derived(tm.vorschlagStand(daten, vorschlag));
  let fenster = $state(null); // null | "trennen" | {verbinden: Vorschlag, so wie er angezeigt wird}
  let meldung = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);

  const zeit = (d) => d.toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const fehlerText = (e) => e?.message ?? String(e);
  function auf(f) {
    meldung = fehler = "";
    fenster = f;
  }

  async function pruefen() {
    meldung = fehler = "";
    arbeitet = true;
    try {
      meldung = await tm.pruefen({ daten, aufruf: invoke });
    } catch (e) {
      fehler = fehlerText(e);
    } finally {
      arbeitet = false;
    }
  }

  async function verbinden() {
    // Fehler zeigt das Fenster selbst an und bleibt offen.
    await tm.verbinden({ vorschlag: fenster.verbinden, kopplung, daten, aufruf: invoke, speichern, jetzt: new Date().toISOString() });
    fenster = null;
    nachsehen();
    await pruefen(); // zeigt gleich, ob der neue Ausweis wirklich gilt
  }

  async function ablehnen() {
    meldung = fehler = "";
    try {
      await tm.ablehnen({ kopplung, daten, aufruf: invoke, speichern });
      meldung = "Der Vorschlag ist weggelegt. In Dispo kannst du ihn jederzeit neu schicken.";
    } catch (e) {
      fehler = fehlerText(e);
    }
    nachsehen();
  }

  async function trennen() {
    await speichern(tm.ohneTeam);
    fenster = null;
    meldung = "Die Verbindung zum Team ist auf diesem Computer gelöscht.";
  }
</script>

<section aria-labelledby="vb-team">
  <h2 id="vb-team">Team</h2>
  <p>Dispo 3000 kann Brainstorm in dasselbe Team holen. Brainstorm bekommt dafür einen eigenen Ausweis für den Team-Server. {teilen ? "Damit kannst du Projekte teilen, jedes nur, wenn du es ausdrücklich willst." : "Das ist die Vorbereitung fürs gemeinsame Arbeiten. Projekte teilen kannst du noch nicht, das kommt mit einem späteren Update."}</p>
  <p class="status"><b>{tm.statusText(daten)}</b></p>
  {#if team}
    {#if tm.ausweisHinweis(daten)}<p class="achtung">{tm.ausweisHinweis(daten)}</p>
    {:else}<p class="hinweis">Der Ausweis gilt 90 Tage. Brainstorm erneuert ihn rechtzeitig von selbst.</p>{/if}
  {/if}

  {#if vorschlag && stand !== "erledigt"}
    <div class="frage">
      {#if stand === "abgelaufen"}
        <p><b>Der Vorschlag für das Team „{vorschlag.team_name}“ ist abgelaufen.</b> Hol Brainstorm in Dispo noch einmal ins Team.</p>
        <button class="knopf-2" onclick={ablehnen}>Weglegen</button>
      {:else if stand === "unterbrochen"}
        <p><b>Die Anmeldung beim Team „{vorschlag.team_name}“ wurde unterbrochen.</b> Versuch es noch einmal. Klappt es weiterhin nicht, leg den Vorschlag weg und hol Brainstorm in Dispo neu ins Team.</p>
        <div class="reihe">
          <button class="knopf" onclick={() => auf({ verbinden: vorschlag })}>Noch einmal versuchen …</button>
          <button class="knopf-2" onclick={ablehnen}>Weglegen</button>
        </div>
      {:else}
        <p><b>Auch mit dem Team „{vorschlag.team_name}“ verbinden?</b> Der Vorschlag kommt aus Dispo und gilt bis {zeit(tm.ablaufZeit(vorschlag.ablauf))} Uhr. Bis du zustimmst, wird nichts gesendet.</p>
        <div class="reihe">
          <button class="knopf" onclick={() => auf({ verbinden: vorschlag })}>Verbinden …</button>
          <button class="knopf-2" onclick={ablehnen}>Nicht verbinden</button>
        </div>
      {/if}
    </div>
  {:else if !team}
    <p class="hinweis">{kopplung ? "Klicke in Dispo unter „Einstellungen“ → „Verbindungen“ auf „Brainstorm 3000 auch ins Team holen“. Dann erscheint hier die Frage." : "Kopple Brainstorm zuerst mit Dispo 3000 (oben)."}</p>
  {/if}
  {#if eingang?.fehler && kopplung}<div class="fehler" role="alert">Vorschlag aus Dispo: {eingang.fehler}</div>{/if}

  {#if team}
    <div class="reihe">
      <button class="knopf-2" disabled={arbeitet} onclick={pruefen}>{arbeitet ? "Wird geprüft …" : "Verbindung prüfen"}</button>
      <button class="knopf-2" onclick={() => auf("trennen")}>Verbindung trennen …</button>
    </div>
    {#if !schutz}<p class="hinweis">Diese Organisation hat kein Passwort. Wer an ihre Datei kommt, kann damit auch den Ausweis benutzen.</p>{/if}
  {/if}
  <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
</section>

{#if fenster?.verbinden}
  <Dialog titel="Auch mit dem Team verbinden?" knopf="Verbinden" speichern={verbinden} schliessen={() => (fenster = null)}>
    <p>Brainstorm meldet sich beim Team-Server an und bekommt einen eigenen Ausweis für das Team „{fenster.verbinden.team_name}“.</p>
    <p>Deine Projekte bleiben auf diesem Computer. {teilen ? "Geteilt wird ein Projekt erst, wenn du es ausdrücklich teilst." : "Teilen kannst du sie noch nicht."}</p>
    <p><b>Das wird gesendet</b> (an {fenster.verbinden.server}):</p>
    <ul>
      <li>der Einmal-Code aus Dispo</li>
      <li>der Name dieses Computers: „{fenster.verbinden.computer}“</li>
      <li>dass es um Brainstorm 3000 geht</li>
      <li>der öffentliche Teil eines neuen Schlüssels. Der geheime Teil bleibt hier.</li>
    </ul>
    <p><b>Nicht gesendet</b> werden deine Projekte, Bilder, Passwörter und die Namen deiner Leute.</p>
    {#if team}<p class="hinweis">Brainstorm ist schon mit dem Team „{team.team_name}“ verbunden. Der neue Ausweis ersetzt den bisherigen.</p>{/if}
    {#if !schutz}<p class="achtung"><b>Diese Organisation hat kein Passwort.</b> Der Ausweis ist dann nicht geschützt: Wer an diesen Computer oder eine Sicherungsdatei kommt, kann ihn benutzen. Besser legst du vorher links oben bei der Organisation ein Passwort fest.</p>{/if}
  </Dialog>
{:else if fenster === "trennen"}
  <Dialog titel="Verbindung zum Team trennen" knopf="Trennen" speichern={trennen} schliessen={() => (fenster = null)}>
    {#if daten.projekte.some(laeuft)}<p class="achtung">Geteilte Projekte werden dann nicht mehr abgeglichen. Beenden kannst du ihr Teilen nur, solange Brainstorm verbunden ist.</p>{/if}
    <p>Brainstorm löscht seinen Ausweis auf diesem Computer. Deine Projekte und die Kopplung mit Dispo bleiben.</p>
    <p class="achtung">Der Team-Server erfährt davon nichts und führt Brainstorm auf diesem Computer weiter. Neu verbinden geht erst, wenn der alte Eintrag dort gesperrt ist. Trenne darum nur, wenn du es wirklich brauchst.</p>
  </Dialog>
{/if}

<style>
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  p{margin:0 0 12px;line-height:1.5}
  ul{margin:0 0 12px;padding-left:20px;line-height:1.5}
  .frage{border:1px solid var(--n-rand);border-radius:var(--radius);background:var(--marke-ziegel-tint);padding:12px 14px;margin:0 0 12px}
  .reihe{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
  .frage .reihe{margin:0}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);overflow-wrap:anywhere}
</style>
