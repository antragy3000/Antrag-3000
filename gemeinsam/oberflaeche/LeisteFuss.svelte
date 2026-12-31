<script>
  // Unterer Teil der Seitenleiste – in allen Programmen gleich (Vorbild:
  // Antrag 3000). Immer in dieser Reihenfolge:
  //   Einstellungen · Sicherung (mit Stand) · Handbuch · „Version … · Update suchen“
  //
  // einstellungen = { an, oeffnen, hinweis }  an = diese Seite ist gerade offen,
  //                 hinweis = { zahl, text, oeffnen? } (dort wartet etwas) oder nichts;
  //                 mit hinweis.oeffnen ist die Zahl ein eigener Knopf, der
  //                 gleich zur wartenden Sache springt
  // sicherung     = { an, text, faellig, oeffnen } oder null
  // handbuch      = Funktion oder null (Programm hat noch keins)
  // programm      = „Dispo 3000“ (für die Meldung „… ist aktuell“)
  // version       = laufende Version
  // update        = { version } wenn eine neue bekannt ist, sonst null
  // updateSuchen  = async () -> update oder null (wirft offline)
  // updateOeffnen = öffnet das Update-Fenster des Programms
  import Symbol from "./Symbol.svelte";
  import Zahl from "./Zahl.svelte";

  let { einstellungen, sicherung = null, handbuch = null, programm, version, update = null, updateSuchen, updateOeffnen } = $props();

  let sucht = $state(false);
  let meldung = $state("");

  async function suchen() {
    meldung = "";
    sucht = true;
    try {
      const neu = await updateSuchen();
      if (neu) updateOeffnen();
      else meldung = `${programm} ist auf dem neuesten Stand.`;
    } catch {
      meldung = "Gerade keine Verbindung zum Update-Server. Später noch einmal versuchen.";
    } finally {
      sucht = false;
    }
  }
</script>

<div class="ps-fuss">
  {#if einstellungen.hinweis?.oeffnen}
    <!-- Zwei Knöpfe nebeneinander: Ein Knopf im Knopf geht mit Tastatur und Vorleseprogramm nicht. -->
    <div class="ps-doppelt">
      <button class="ps-eintrag" aria-current={einstellungen.an ? "page" : undefined} onclick={einstellungen.oeffnen}>
        <Symbol name="einstellungen" /><span class="ps-text">Einstellungen</span>
      </button>
      <button class="ps-sprung" aria-label={`${einstellungen.hinweis.text} ansehen`} title={`${einstellungen.hinweis.text} ansehen`} onclick={einstellungen.hinweis.oeffnen}><Zahl zahl={einstellungen.hinweis.zahl} /></button>
    </div>
  {:else}
  <button class="ps-eintrag" aria-current={einstellungen.an ? "page" : undefined} aria-label={einstellungen.hinweis ? `Einstellungen, ${einstellungen.hinweis.text}` : undefined} title={einstellungen.hinweis?.text} onclick={einstellungen.oeffnen}>
    <Symbol name="einstellungen" /><span class="ps-text">Einstellungen</span>
    {#if einstellungen.hinweis}<Zahl zahl={einstellungen.hinweis.zahl} />{/if}
  </button>
  {/if}
  {#if sicherung}
    <button class="ps-eintrag ps-sicherung" class:faellig={sicherung.faellig} aria-current={sicherung.an ? "page" : undefined} onclick={sicherung.oeffnen}>
      <Symbol name="sicherung" /><span class="ps-text">Sicherung<small>{sicherung.text}</small></span>
    </button>
  {/if}
  {#if handbuch}
    <button class="ps-eintrag" onclick={handbuch}>
      <Symbol name="handbuch" /><span class="ps-text">Handbuch</span>
    </button>
  {/if}
  <div class="ps-klein">
    <span>Version {version}</span>
    {#if update}
      <button class="ps-text-knopf ps-neu" onclick={updateOeffnen}>Update auf {update.version}</button>
    {:else}
      <button class="ps-text-knopf" onclick={suchen} disabled={sucht}>{sucht ? "Sucht …" : "Update suchen"}</button>
    {/if}
  </div>
  <p class="ps-meldung" role="status">{meldung}</p>
</div>

<style>
  .ps-fuss{margin-top:auto;display:flex;flex-direction:column;gap:2px;border-top:1px solid var(--rand, var(--n-rand));padding-top:10px}
  .ps-eintrag{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:6px 10px;min-height:32px;font:inherit;text-align:left;color:var(--text-2, var(--n-text-2));background:none;border:0;border-radius:var(--radius);cursor:pointer}
  .ps-eintrag :global(.ps-symbol){color:var(--text-muted, var(--n-muted))}
  .ps-eintrag:hover:not([aria-current]){background:var(--flaeche-2, var(--n-flaeche-2));color:var(--text, var(--n-text))}
  /* Der eine „Du bist hier“-Stil. */
  .ps-eintrag[aria-current="page"]{background:var(--prog-tint);color:var(--prog-dunkel);font-weight:600}
  .ps-eintrag[aria-current="page"] :global(.ps-symbol){color:var(--prog-dunkel)}
  .ps-text{min-width:0}
  .ps-eintrag :global(.ps-zahl){margin-left:auto}
  .ps-doppelt{position:relative}
  .ps-doppelt .ps-eintrag{padding-right:46px}
  /* Fläche zum Treffen größer als die Zahl selbst. */
  .ps-sprung{position:absolute;top:0;right:0;bottom:0;min-width:40px;display:flex;align-items:center;justify-content:flex-end;margin:0;padding:0 10px;font:inherit;background:none;border:0;border-radius:var(--radius);cursor:pointer}
  .ps-sprung:hover :global(.ps-zahl){border-color:currentColor;text-decoration:underline}
  .ps-sicherung{align-items:flex-start}
  .ps-sicherung :global(.ps-symbol){margin-top:1px}
  .ps-sicherung small{display:block;font-size:var(--fs-xs);font-weight:400;color:var(--text-muted, var(--n-muted))}
  /* Zu lange nicht gesichert: gelb hinterlegt. */
  .ps-sicherung.faellig,.ps-sicherung.faellig:hover:not([aria-current]){background:var(--sig-warnung-bg);color:var(--text, var(--n-text))}
  .ps-sicherung.faellig small,.ps-sicherung.faellig :global(.ps-symbol){color:var(--sig-warnung-text)}
  .ps-klein{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;padding:8px 10px 0;font-size:var(--fs-xs);color:var(--text-muted, var(--n-muted))}
  .ps-text-knopf{margin:0;padding:0;font:inherit;color:var(--text-muted, var(--n-muted));background:none;border:0;text-decoration:underline;cursor:pointer}
  .ps-text-knopf:disabled{text-decoration:none;cursor:default}
  .ps-text-knopf.ps-neu{color:var(--prog-dunkel);font-weight:600}
  .ps-meldung{margin:0;padding:0 10px;font-size:var(--fs-xs);color:var(--text-muted, var(--n-muted))}
</style>
