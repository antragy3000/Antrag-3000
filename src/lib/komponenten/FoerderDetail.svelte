<script>
  import { alsDialog } from "$lib/dialog.js";
  // Katalog-Pop-up einer Förderung („Förderungen finden", Matching). Ein
  // gemerkter Antrag hat stattdessen seine eigene Seite (AntragSeite.svelte).
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { LAENDER } from "$lib/begriffe";
  import { sichereWebUrl } from "$lib/sicherheit";
  import FoerderFakten from "./FoerderFakten.svelte";

  let {
    foerderung: f,
    alle,
    hinweis,
    schliessen,
    gemerkt = null,
    umschalten = null,
    logoHerunterladen = null,
    stand = null,
    geaenderteFelder = [],
  } = $props();

  const LAND = /** @type {Record<string, string>} */ (LAENDER);

  // Wurde eines der angegebenen Felder durch ein Update geändert?
  /** @param {string[]} keys */
  function neu(...keys) {
    return keys.some((k) => geaenderteFelder.includes(k));
  }

  // Die Webseite kann aus geteilten/synchronisierten Daten stammen und
  // ist deshalb nicht vertrauenswürdig: nur eine echte http/https-Adresse
  // wird ans Betriebssystem zum Öffnen gegeben (sonst null).
  let webseiteSicher = $derived(sichereWebUrl(f.webseite));

</script>

<div class="schleier">
  <article use:alsDialog={{ schliessen }} class="detail">
    <header>
      <div>
        <span class="land land-{f.land}">{LAND[f.land] ?? f.land}</span>
        {#if neu("land")}<span class="neu-feld">NEU</span>{/if}
        <h3>{f.name}{#if neu("name")}<span class="neu-feld">NEU</span>{/if}</h3>
        {#if f.nichtMehrImKatalog}
          <span class="herkunft weg">⚠ nicht mehr in der Datenbank</span>
        {:else if f.eigen}
          <span class="herkunft selbst">✎ selbst eingetragen</span>
        {:else if f.geteilt}
          <span class="herkunft geteilt">👥 vom Team geteilt</span>
        {/if}
        {#if f.aktiv === false}
          <span class="herkunft weg">⏸ derzeit nicht aktiv</span>
        {/if}
        <p class="geber">{f.foerdergeber}{#if neu("foerdergeber")}<span class="neu-feld">NEU</span>{/if}</p>
        {#if stand}<p class="stand">zuletzt aktualisiert: {stand}</p>{/if}
        {#if f.logo_id && logoHerunterladen}
          <div class="foerder-logo">
            {#if f.logo_thumb}<img src={f.logo_thumb} alt="Logo {f.foerdergeber}" />{/if}
            <button class="logo-dl" onclick={() => logoHerunterladen(f)}>
              Logo herunterladen
            </button>
          </div>
        {/if}
      </div>
      <button class="schliessen" onclick={schliessen} aria-label="Schließen">✕</button>
    </header>

    <FoerderFakten foerderung={f} {alle} {geaenderteFelder} />

    <p class="datenstand">{hinweis}</p>

    {#if umschalten}
      <button class="zweit" onclick={() => umschalten(f.id)}>
        {gemerkt ? "★ Aus meinen Anträgen entfernen" : "☆ Zu meinen Anträgen"}
      </button>
    {/if}
    {#if webseiteSicher}
      <button class="primaer" onclick={() => openUrl(webseiteSicher)}>
        Webseite des Förderers öffnen
      </button>
    {:else if (f.webseite ?? "").trim()}
      <p class="unsichere-url">
        ⚠ Die hinterlegte Webseite ist kein normaler Web-Link und wird aus
        Sicherheitsgründen nicht geöffnet: <code>{f.webseite}</code>
      </p>
    {/if}
    {#if neu("webseite")}<span class="neu-feld">Webseite NEU</span>{/if}
  </article>
</div>

<style>
  .unsichere-url {
    margin-top: 8px;
    padding: 8px 10px;
    background: var(--warnung-bg3);
    border: 1px solid var(--warnung-rand);
    border-radius: 8px;
    font-size: 0.85rem;
    color: var(--warnung-text6);
    overflow-wrap: anywhere;
  }
  .unsichere-url code {
    overflow-wrap: anywhere;
  }
  .schleier {
    position: fixed;
    inset: 0;
    background: var(--schatten-xl);
    display: grid;
    place-items: center;
    padding: 24px;
    z-index: 10;
  }
  .detail {
    background: var(--weiss);
    border-radius: 12px;
    padding: 32px;
    max-width: 560px;
    width: 100%;
    max-height: 85vh;
    overflow-y: auto;
    box-shadow: 0 12px 40px var(--schatten-lg);
  }
  .detail header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 12px;
  }
  h3 {
    margin: 8px 0 2px;
    font-size: 1.25rem;
  }
  .detail p {
    line-height: 1.55;
    font-size: 0.95rem;
  }
  .geber {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.85rem;
  }
  .herkunft {
    display: inline-block;
    margin: 4px 0;
    font-size: 0.74rem;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 99px;
  }
  .herkunft.selbst { background: var(--akzent-bg); color: var(--akzent-d4); }
  .herkunft.geteilt { background: var(--akzent-bg5); color: var(--link-d3); }
  .herkunft.weg { background: var(--gefahr-bg); color: var(--gefahr-text); }
  .neu-feld {
    display: inline-block;
    margin-left: 8px;
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    vertical-align: middle;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--akzent-bg2);
    color: var(--akzent-d3);
    border: 1px solid var(--akzent-rand);
  }
  .stand {
    margin: 4px 0 0;
    font-size: 0.78rem;
    color: var(--text-leise);
  }
  .foerder-logo {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 8px 0 0;
  }
  .foerder-logo img {
    height: 34px;
    width: auto;
    max-width: 90px;
    object-fit: contain;
    border-radius: 4px;
  }
  .logo-dl {
    padding: 6px 12px;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--link);
    background: var(--akzent-bg3);
    border: 1px solid var(--akzent-rand);
    border-radius: 8px;
    cursor: pointer;
  }
  .logo-dl:hover {
    background: var(--akzent-bg2);
  }

  .land {
    display: inline-block;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    padding: 3px 9px;
    border-radius: 99px;
    text-transform: uppercase;
  }
  .land-DE { background: var(--akzent-bg3); color: var(--link); }
  .land-AT { background: var(--gefahr-bg); color: var(--gefahr-text); }
  .land-CH { background: var(--warnung-bg); color: var(--warnung-text); }
  .land-INT { background: var(--lila-bg); color: var(--lila-d); }
  .land-ANDERES { background: var(--flaeche-2b); color: var(--text-2); }

  .schliessen {
    background: none;
    border: none;
    font-size: 1.1rem;
    color: var(--text-muted);
    cursor: pointer;
    padding: 6px 10px;
    border-radius: 8px;
  }
  .schliessen:hover {
    background: var(--flaeche-2b);
    color: var(--text);
  }

  .datenstand {
    color: var(--text-leise);
    font-size: 0.8rem;
  }

  .zweit {
    width: 100%;
    margin-bottom: 10px;
    padding: 11px;
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
  }
  .zweit:hover {
    border-color: var(--warnung);
    background: var(--warnung-bg2);
  }

  .primaer {
    width: 100%;
    padding: 11px;
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .primaer:hover {
    background: var(--akzent-d);
  }
</style>
