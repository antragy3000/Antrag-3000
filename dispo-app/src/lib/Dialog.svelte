<script>
  // Gemeinsames Bearbeiten-Fenster für den Bestand.
  //
  // - Tastatur und Vorleseprogramm: use:alsDialog (CLAUDE.md, Regel 1).
  // - "Speichern" ruft speichern() auf. Wirft es einen Fehler, bleibt das
  //   Fenster offen und zeigt den Satz an (z. B. "Speichern fehlgeschlagen").
  // - Für vorhandene Einträge: Archivieren/Zurückholen und Löschen. Löschen
  //   fragt nach und ist nur möglich, wenn nichts mehr darauf verweist
  //   (gebrauchtIn ist leer) – sonst steht dort, wo es gebraucht wird.
  import { alsDialog } from "../../../src/lib/dialog.js";

  let {
    titel,
    speichern,
    schliessen,
    children,
    knopf = "Speichern",
    breit = false, // mehr Platz, z. B. fürs Termin-Fenster
    archiviert = undefined, // undefined = neuer Eintrag (keine Zusatz-Knöpfe)
    archivieren = null,
    loeschen = null,
    gebrauchtIn = [],
    // Texte fürs Löschen; die Organisation sagt hier z. B. "Entfernen".
    loeschText = "Löschen …",
    loeschFrage = "Endgültig löschen? Das lässt sich nicht rückgängig machen.",
    loeschJa = "Ja, löschen",
    // Nur ein Knopf (z. B. „Fertig“ nach einer Anzeige): kein „Abbrechen“.
    ohneAbbrechen = false,
    // Beschriftung des Schließen-Knopfs (z. B. „Später“ beim Fragebogen).
    abbrechen = "Abbrechen",
    // Optional ein zweiter Knopf vor dem Hauptknopf, z. B. „Speichern und
    // Zusagen einholen …“: { text, tun } – Fehler zeigt das Fenster wie beim Speichern.
    zweiter = null,
  } = $props();

  let arbeitet = $state(false);
  let fehler = $state("");
  let loeschFragen = $state(false);

  async function ausfuehren(fn) {
    fehler = "";
    arbeitet = true;
    try {
      await fn();
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  function absenden(e) {
    e.preventDefault();
    ausfuehren(speichern);
  }
</script>

<div class="schleier">
  <form class="fenster" class:breit use:alsDialog={{ schliessen: arbeitet ? null : schliessen }} onsubmit={absenden} novalidate>
    <h2>{titel}</h2>
    {@render children()}

    {#if archiviert !== undefined}
      <div class="verwalten">
        {#if archiviert}<p class="hinweis klein">Dieser Eintrag ist archiviert und wird in Listen ausgeblendet.</p>{/if}
        {#if gebrauchtIn.length}
          <p class="leise klein">Wird gebraucht in: {gebrauchtIn.join("; ")}. Darum lässt sich der Eintrag nur archivieren, nicht löschen.</p>
        {/if}
        <div class="zeile">
          {#if archivieren}
            <button type="button" class="knopf-2" disabled={arbeitet} onclick={() => ausfuehren(archivieren)}>
              {archiviert ? "Zurückholen" : "Archivieren"}
            </button>
          {/if}
          {#if loeschen && !gebrauchtIn.length}
            {#if !loeschFragen}
              <button type="button" class="knopf-2" disabled={arbeitet} onclick={() => (loeschFragen = true)}>{loeschText}</button>
            {:else}
              <span class="frage" role="alert">{loeschFrage}</span>
              <button type="button" class="knopf gefahr" disabled={arbeitet} onclick={() => ausfuehren(loeschen)}>{loeschJa}</button>
              <button type="button" class="knopf-2" disabled={arbeitet} onclick={() => (loeschFragen = false)}>Nein</button>
            {/if}
          {/if}
        </div>
      </div>
    {/if}

    <!-- Fuß bleibt unten im Fenster stehen, auch wenn der Inhalt scrollt
         (Nutzer 08.12.: im Termin-Fenster nicht erst zum Speichern scrollen). -->
    <div class="fuss">
      {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
      <div class="knoepfe">
        {#if !ohneAbbrechen}<button type="button" class="knopf-2" onclick={schliessen} disabled={arbeitet}>{abbrechen}</button>{/if}
        {#if zweiter}<button type="button" class="knopf-2" onclick={() => ausfuehren(zweiter.tun)} disabled={arbeitet}>{zweiter.text}</button>{/if}
        <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : knopf}</button>
      </div>
    </div>
  </form>
</div>

<style>
  .breit{max-width:820px}
  /* Klebt am unteren Rand des Fensters (dessen Innenabstand: 22px unten, 24px seitlich). */
  .fuss{position:sticky;bottom:-22px;z-index:2;background:#fff;margin:6px -24px -22px;padding:10px 24px 22px;border-top:1px solid var(--n-flaeche-3)}
  .fuss .knoepfe{margin-top:0}
  /* Ein per Tab angesprungenes Feld nicht hinter dem Fuß verstecken. */
  .fenster{scroll-padding-bottom:96px}
  .fuss .fehler{margin:0 0 10px}
  .verwalten{border-top:1px solid var(--n-rand);margin-top:14px;padding-top:12px;margin-bottom:12px}
  .zeile{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 10px}
  .frage{font-size:var(--fs-sm);color:var(--sig-gefahr-text);font-weight:600}
  .gefahr{background:var(--sig-gefahr-text);border-color:var(--sig-gefahr-text)}
</style>
