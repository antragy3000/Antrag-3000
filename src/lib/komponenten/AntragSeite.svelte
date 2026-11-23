<script>
  // Ein gemerkter Antrag als eigene Seite im Bereich „Anträge".
  // Oben: Name, Status-Leiste („Status ändern"). Darunter zwei Spalten
  // (bei wenig Platz untereinander):
  //   Hauptspalte – was als Nächstes zu tun ist: Was fehlt noch? (nach einer
  //                 Zusage: Abrechnung), Unterlagen, Geld, Texte, Einreichen.
  //   Nebenspalte – zum Nachschlagen: Fristen, Kontakt, Über die Förderung.
  // Die Seite legt KEINE neuen Daten an: Alles Angezeigte kommt aus Antrag,
  // Kostenplan und Abrechnung (Regeln in $lib/antragStand.js). Geld wird
  // nur gezeigt – geändert wird es im Kostenplan (eine Quelle).
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { LAENDER, anteilText } from "$lib/begriffe";
  import { sichereWebUrl } from "$lib/sicherheit";
  import { betragFormat } from "$lib/kfpRechnen";
  import { ANTRAG_STANDARD } from "$lib/status";
  import { wasFehlt, geldStand, nachweisStand, IN_ARBEIT } from "$lib/antragStand";
  import StatusWeg from "./StatusWeg.svelte";
  import AntragBlock from "./AntragBlock.svelte";
  import Arbeitsdokumente from "./Arbeitsdokumente.svelte";
  import FoerderFakten from "./FoerderFakten.svelte";
  import EigeneFoerderung from "./EigeneFoerderung.svelte";
  import { fristSelbstGeaendert } from "$lib/eigeneFoerderung.js";

  let {
    foerderung: f,
    antrag,
    aendern,
    alle = [],
    hinweis = "",
    projekt = null,
    teamModus = false,
    schliessen,
    umschalten = null,
    ordnerOeffnen = null,
    hochladen = null,
    pdfVorschau = null,
    pdfSpeichern = null,
    zumKostenplan = null,
    // Wechsel in einen anderen Bereich (Geldquellen, Sachbericht).
    zuBereich = null,
    stand = null,
    geaenderteFelder = [],
    logoHerunterladen = null,
    // Namen ebenfalls gemerkter Förderungen, die sich mit dieser ausschließen.
    unvertraeglich = [],
    // Nur bei selbst eingetragenen Förderungen: Angaben ändern.
    bearbeiten = null,
  } = $props();

  let bearbeitenOffen = $state(false);

  let kfp = $derived(projekt?.kfp ?? null);
  let bausteine = $derived(projekt?.bausteine ?? []);
  let status = $derived(antrag.status ?? ANTRAG_STANDARD);
  let inArbeit = $derived(IN_ARBEIT.includes(status));

  let fehlt = $derived(wasFehlt({ antrag, kfp, foerderId: f.id, bausteine }));
  // Steht nur noch eine Frist an, ist inhaltlich alles beisammen – die Frist
  // erscheint dann in der grünen Karte statt als offener Punkt.
  let nurFrist = $derived(fehlt.every((p) => p.art === "frist"));
  let geld = $derived(geldStand({ kfp, foerderId: f.id, antrag, bausteine }));
  let nachweis = $derived(status === "zusage" ? nachweisStand({ abrechnung: projekt?.abrechnung, foerderId: f.id }) : null);

  // Höchstanteil laut Förderer überschritten? (nur Hinweis)
  let maxAnteil = $derived(Number(f.max_anteil_prozent));
  let ueberMax = $derived(
    geld.anteil !== null && Number.isFinite(maxAnteil) && maxAnteil > 0 && geld.anteil * 100 > maxAnteil + 0.5
  );

  let webseiteSicher = $derived(sichereWebUrl(f.webseite));
  const LAND = /** @type {Record<string, string>} */ (LAENDER);

  // Wurde eines der angegebenen Felder durch ein Katalog-Update geändert?
  /** @param {string[]} keys */
  function neu(...keys) {
    return keys.some((k) => geaenderteFelder.includes(k));
  }
  // Nach einem Update ist „Über die Förderung" aufgeklappt, damit man die
  // geänderten Angaben (NEU) auch sieht.
  let ueberOffen = $derived(geaenderteFelder.length > 0);

  // Entfernen fragt nach – bei eigenen Förderungen gehen dabei auch
  // Unterlagen-Liste, Fristen und Kontakt verloren.
  let entfernenFragen = $state(false);

  /** @param {number} x */
  function prozent(x) {
    return `${Math.round(x * 100)} %`;
  }

  // Ein Punkt in „Was fehlt noch?" führt dorthin, wo man ihn erledigt.
  /** @type {Record<string, string>} */
  const ZIEL_TEXT = { unterlagen: "zu den Unterlagen", geld: "Teile wählen", kostenplan: "zum Kostenplan" };
  /** @param {string | null} ziel */
  function hin(ziel) {
    if (ziel === "kostenplan") {
      zumKostenplan?.();
      return;
    }
    document.getElementById(`antrag-${ziel}`)?.scrollIntoView({ block: "start" });
  }
</script>

<article class="seite" aria-label="Antrag: {f.name}">
  <button class="zurueck" onclick={schliessen}>← Alle Anträge</button>

  <header class="kopf">
    <div class="titel-block">
      <div class="marken">
        <span class="land land-{f.land}">{LAND[f.land] ?? f.land}</span>
        {#if neu("land")}<span class="neu-feld">NEU</span>{/if}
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
      </div>
      <h2>{f.name}{#if neu("name")}<span class="neu-feld">NEU</span>{/if}</h2>
      <p class="geber">
        {f.foerdergeber}{#if neu("foerdergeber")}<span class="neu-feld">NEU</span>{/if}{#if f.foerderhoehe_text}{" · "}<span class="hoehe">{f.foerderhoehe_text}</span>{#if neu("foerderhoehe_text")}<span class="neu-feld">NEU</span>{/if}{/if}
      </p>
    </div>
    <div class="kopf-knoepfe">
      {#if webseiteSicher}
        <button class="klein" onclick={() => openUrl(webseiteSicher)} title="Webseite des Förderers öffnen">
          Webseite ↗{#if neu("webseite")}<span class="neu-feld">NEU</span>{/if}
        </button>
      {/if}
      {#if f.eigen && bearbeiten}
        <button class="klein" onclick={() => (bearbeitenOffen = true)} title="Angaben dieser selbst eingetragenen Förderung ändern">✎ Bearbeiten</button>
      {/if}
      {#if ordnerOeffnen}
        <button class="klein" onclick={ordnerOeffnen} title="Ordner zu dieser Förderung öffnen">📁 Ordner</button>
      {/if}
      {#if umschalten && !entfernenFragen}
        <button class="klein" onclick={() => (entfernenFragen = true)} title="Aus meinen Anträgen entfernen">★ Entfernen</button>
      {/if}
    </div>
  </header>

  {#if entfernenFragen && umschalten}
    <div class="entfernen-frage" role="alertdialog" aria-label="Aus Anträgen entfernen">
      <p>
        {#if f.eigen}
          <strong>„{f.name}“ entfernen?</strong> Weil du sie selbst eingetragen hast, wird sie dabei
          ganz gelöscht – mit Unterlagen-Liste, Fristen und Kontakt.
        {:else}
          <strong>„{f.name}“ aus deinen Anträgen entfernen?</strong> Merkst du sie später wieder,
          sind Unterlagen-Liste, Fristen und Kontakt noch da.
        {/if}
      </p>
      <div class="knopf-reihe">
        <button class="gefahr-knopf" onclick={() => { entfernenFragen = false; umschalten(f.id); }}>
          {f.eigen ? "Ja, löschen" : "Ja, entfernen"}
        </button>
        <button class="neben-knopf" onclick={() => (entfernenFragen = false)}>Abbrechen</button>
      </div>
    </div>
  {/if}

  {#if unvertraeglich.length}
    <p class="konflikt">⚠ Unverträglich mit: {unvertraeglich.join(", ")} – für die Antragstellung musst du dich für eine entscheiden.</p>
  {/if}

  <StatusWeg {antrag} {aendern} zuAbrechnung={zuBereich ? () => zuBereich("geldquellen") : null} />

  <div class="spalten">
    <div class="haupt">
      {#if status === "zusage"}
        <section class="karte gruen">
          <h3>Zusage erhalten – jetzt abrechnen</h3>
          {#if nachweis}
            <dl class="zahlen">
              <dt>Bewilligt</dt>
              <dd>{betragFormat(nachweis.soll)}</dd>
              <dt>Belege zugeordnet</dt>
              <dd>{betragFormat(nachweis.zugeordnet)}</dd>
              <dt>Nachweis fällig</dt>
              <dd>{nachweis.fristText || "keine Frist eingetragen"}</dd>
            </dl>
          {:else}
            <p class="leise">
              In der Abrechnung gibt es noch keine Geldquelle für diesen Förderer. Lege sie unter
              „Geldquellen“ an – dort ordnest du danach die Belege zu.
            </p>
          {/if}
          {#if zuBereich}
            <div class="knopf-reihe">
              <button class="haupt-knopf" onclick={() => zuBereich("geldquellen")}>
                {nachweis ? "Zur Abrechnung" : "Zu den Geldquellen"}
              </button>
              {#if nachweis}
                <button class="neben-knopf" onclick={() => zuBereich("sachbericht")}>Sachbericht schreiben</button>
              {/if}
            </div>
          {/if}
        </section>
      {:else if status === "abgeschickt"}
        <section class="karte ruhig">
          <h3>Abgeschickt – jetzt heißt es warten</h3>
          <p class="leise">Kommt die Antwort des Förderers, trag sie oben mit „Status ändern“ ein.</p>
        </section>
      {/if}

      {#if fehlt.length && !nurFrist}
        <section class="karte gelb" aria-labelledby="antrag-fehlt">
          <h3 id="antrag-fehlt">Was fehlt noch?</h3>
          <ul class="fehlt">
            {#each fehlt as p, i (i)}
              <li class="art-{p.art}">
                <span>{p.text}</span>
                {#if p.ziel && (p.ziel !== "kostenplan" || zumKostenplan)}
                  <button type="button" class="link" onclick={() => hin(p.ziel)}>{ZIEL_TEXT[p.ziel]}</button>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {:else if inArbeit}
        <section class="karte gruen">
          <h3>Alles beisammen</h3>
          <p class="leise">
            Unterlagen fertig, Kostenplan ausgeglichen.
            {#each fehlt as p, i (i)}<strong>{p.text}.</strong>{" "}{/each}
            <button type="button" class="link" onclick={() => hin("einreichen")}>Zum Einreichen</button>
          </p>
        </section>
      {/if}

      <section class="karte" id="antrag-unterlagen">
        <h3>Unterlagen</h3>
        <AntragBlock teil="unterlagen" {antrag} {aendern} {hochladen} />
      </section>

      <section class="karte" id="antrag-geld">
        <div class="karte-kopf">
          <h3>Geld</h3>
          {#if zumKostenplan}
            <button type="button" class="link" onclick={zumKostenplan}>Im Kostenplan ändern</button>
          {/if}
        </div>
        {#if geld.leer}
          <p class="leise">Noch kein Kostenplan angelegt – Beträge und Anteil erscheinen hier, sobald es einen gibt.</p>
        {:else}
          <dl class="zahlen">
            <dt>Beantragt</dt>
            <dd>
              <strong>{betragFormat(geld.beantragt)}</strong>
              {#if !geld.verknuepft}
                <span class="klein-hinweis">noch keine eigene Zeile im Kostenplan – eingesetzt ist der Fehlbetrag</span>
              {/if}
            </dd>
            <dt>{geld.teile === null ? "Kosten des Projekts" : "Kosten dieses Antrags"}</dt>
            <dd>
              {betragFormat(geld.kosten)}
              {#if geld.teile !== null}<span class="klein-hinweis">von {betragFormat(geld.gesamt)} insgesamt</span>{/if}
            </dd>
            {#if geld.anteil !== null}
              <dt>Anteil</dt>
              <dd class:warn={ueberMax}>
                {prozent(geld.anteil)}
                {#if anteilText(f)}<span class="klein-hinweis" class:warn={ueberMax}>{ueberMax ? "über dem Höchstanteil: " : "erlaubt: "}{anteilText(f)}</span>{/if}
              </dd>
            {/if}
            <dt>Kostenplan</dt>
            <dd>
              {#if geld.bilanz === null || Math.abs(geld.bilanz) < 0.005}
                <span class="ok">✓ ausgeglichen</span>
              {:else if geld.bilanz < 0}
                <span class="warn">{betragFormat(-geld.bilanz)} Fehlbedarf</span>
              {:else}
                <span class="warn">{betragFormat(geld.bilanz)} Überdeckung</span>
              {/if}
            </dd>
          </dl>
        {/if}
        <AntragBlock teil="abdeckung" {antrag} {aendern} {bausteine} {kfp} {zumKostenplan} />
      </section>

      {#if projekt && aendern}
        <div id="antrag-texte" class="anker">
          <Arbeitsdokumente {projekt} speichern={aendern} {teamModus} foerderungId={f.id} />
        </div>
      {/if}

      {#if status !== "zusage" && status !== "absage"}
        <section class="karte" id="antrag-einreichen">
          <h3>Einreichen</h3>
          <AntragBlock teil="einreichen" {antrag} {aendern} {pdfVorschau} {pdfSpeichern}
            einreichOnline={f.einreichung_online} einreichUrl={f.einreich_url}
            kfpDifferenz={geld.bilanz} {zumKostenplan} />
        </section>
      {/if}
    </div>

    <aside class="neben">
      <section class="karte">
        <h3>Fristen</h3>
        <AntragBlock teil="fristen" {antrag} {aendern} />
      </section>

      <section class="karte">
        <h3>Kontakt</h3>
        <AntragBlock teil="kontakt" {antrag} {aendern} />
      </section>

      <details class="karte ueber" open={ueberOffen}>
        <summary><h3>Über die Förderung</h3>{#if ueberOffen}<span class="neu-feld">aktualisiert</span>{/if}</summary>
        {#if f.eigen}
          <p class="leise">
            Diese Förderung hast du selbst eingetragen – die Angaben stammen von dir.{#if bearbeiten}
              Ändern kannst du sie oben mit „✎ Bearbeiten“.{/if}
          </p>
        {/if}
        <FoerderFakten foerderung={f} {alle} {geaenderteFelder} unterlagenVorschlag={false} schmal />
        {#if f.logo_id && logoHerunterladen}
          <div class="foerder-logo">
            {#if f.logo_thumb}<img src={f.logo_thumb} alt="Logo {f.foerdergeber}" />{/if}
            <button class="klein" onclick={() => logoHerunterladen(f)}>Logo herunterladen</button>
          </div>
        {/if}
        {#if !webseiteSicher && (f.webseite ?? "").trim()}
          <p class="unsichere-url">
            ⚠ Die hinterlegte Webseite ist kein normaler Web-Link und wird aus
            Sicherheitsgründen nicht geöffnet: <code>{f.webseite}</code>
          </p>
        {/if}
        {#if stand}<p class="fuss">zuletzt aktualisiert: {stand}</p>{/if}
        {#if hinweis}<p class="fuss">{hinweis}</p>{/if}
      </details>
    </aside>
  </div>
</article>

<!-- Außerhalb der Seite: .seite ist ein Container (für die Spalten-Umschaltung),
     der ein festes Pop-up sonst auf seine eigene Fläche einsperren würde. -->
{#if bearbeitenOffen && bearbeiten}
  <EigeneFoerderung
    vorlage={f}
    anlegen={bearbeiten}
    fristSelbstGeaendert={fristSelbstGeaendert(f, antrag)}
    schliessen={() => (bearbeitenOffen = false)}
  />
{/if}

<style>
  .seite {
    container-type: inline-size;
  }
  .zurueck {
    width: auto;
    margin: 0 0 10px -6px;
    padding: 4px 8px;
    font-size: 0.9rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: 0;
    border-radius: 6px;
    cursor: pointer;
  }
  .zurueck:hover {
    color: var(--text);
    background: var(--flaeche-2b);
  }

  /* Kopf */
  .kopf {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px 16px;
    margin-bottom: 14px;
  }
  .titel-block {
    min-width: 0;
    flex: 1 1 320px;
  }
  .marken {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  h2 {
    margin: 8px 0 2px;
    font-size: 1.4rem;
    font-weight: 600;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .geber {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.9rem;
  }
  .hoehe {
    color: var(--erfolg-text);
    font-weight: 600;
  }
  .kopf-knoepfe {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .klein {
    width: auto;
    margin: 0;
    padding: 5px 11px;
    font-size: 0.85rem;
    font-weight: 500;
    color: var(--text);
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
    white-space: nowrap;
  }
  .klein:hover {
    background: var(--flaeche-2b);
  }

  .land,
  .herkunft {
    display: inline-block;
    font-size: 0.72rem;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 99px;
  }
  .land {
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .land-DE { background: var(--akzent-bg3); color: var(--link); }
  .land-AT { background: var(--gefahr-bg); color: var(--gefahr-text); }
  .land-CH { background: var(--warnung-bg); color: var(--warnung-text); }
  .land-INT { background: var(--lila-bg); color: var(--lila-d); }
  .land-ANDERES { background: var(--flaeche-2b); color: var(--text-2); }
  .herkunft.selbst { background: var(--akzent-bg); color: var(--akzent-d4); }
  .herkunft.geteilt { background: var(--akzent-bg5); color: var(--link-d3); }
  .herkunft.weg { background: var(--gefahr-bg); color: var(--gefahr-text); }

  .neu-feld {
    display: inline-block;
    margin-left: 6px;
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    vertical-align: middle;
    padding: 1px 6px;
    border-radius: 99px;
    background: var(--akzent-bg2);
    color: var(--akzent-d3);
    border: 1px solid var(--akzent-rand);
  }
  .entfernen-frage {
    margin: 0 0 14px;
    padding: 12px 16px;
    background: var(--gefahr-bg);
    border: 1px solid var(--gefahr-rand);
    border-radius: 12px;
  }
  .entfernen-frage p {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--text);
  }
  .entfernen-frage .knopf-reihe {
    margin-top: 10px;
  }
  .gefahr-knopf {
    width: auto;
    margin: 0;
    padding: 8px 14px;
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--auf-farbe);
    background: var(--gefahr);
    border: 1px solid var(--gefahr);
    border-radius: 8px;
    cursor: pointer;
  }
  .konflikt {
    margin: 0 0 14px;
    padding: 10px 14px;
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--gefahr-text);
    background: var(--gefahr-bg);
    border: 1px solid var(--gefahr-rand);
    border-radius: 8px;
  }

  /* Spalten: schmal untereinander, breit Haupt- + Nebenspalte */
  .spalten {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0 20px;
    align-items: start;
  }
  @container (min-width: 860px) {
    .spalten {
      grid-template-columns: minmax(0, 1fr) 310px;
    }
  }
  .haupt,
  .neben {
    min-width: 0;
  }

  /* Karten */
  .karte {
    box-sizing: border-box;
    margin: 0 0 16px;
    padding: 16px 20px;
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 12px;
    box-shadow: var(--schatten-1);
    scroll-margin-top: 68px;
  }
  .anker {
    scroll-margin-top: 68px;
  }
  /* Die Arbeitsdokumente sehen hier aus wie die übrigen Karten. */
  .anker :global(.dok-karte.eingebettet) {
    margin: 0 0 16px;
    padding: 16px 20px;
    background: var(--weiss);
    border: 1px solid var(--rand);
    border-radius: 12px;
    box-shadow: var(--schatten-1);
  }
  .anker :global(.dok-karte.eingebettet h3) {
    margin-bottom: 10px;
    font-weight: 600;
  }
  .karte h3 {
    margin: 0 0 10px;
    font-size: 1rem;
    font-weight: 600;
  }
  .karte-kopf {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 10px;
  }
  .karte-kopf h3 {
    margin: 0;
  }
  .karte.gelb {
    background: var(--warnung-bg4);
    border-color: var(--warnung-rand3);
  }
  .karte.gruen {
    background: var(--erfolg-bg);
    border-color: var(--erfolg);
  }
  .karte.ruhig {
    background: var(--flaeche-2b);
  }
  .leise {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--text-2);
  }

  .fehlt {
    display: grid;
    gap: 7px;
    margin: 0;
    padding: 0 0 0 18px;
    font-size: 0.92rem;
    line-height: 1.45;
  }
  .fehlt li::marker {
    color: var(--warnung-text);
  }
  .fehlt .art-status,
  .fehlt .art-frist {
    font-weight: 600;
  }
  .fehlt li span {
    margin-right: 8px;
  }

  .link {
    width: auto;
    margin: 0;
    padding: 0;
    font: inherit;
    font-size: 0.88rem;
    color: var(--link);
    background: none;
    border: 0;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
    white-space: nowrap;
  }

  /* Zahlen (Geld, Abrechnung) */
  .zahlen {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 6px 18px;
    margin: 0 0 4px;
    font-size: 0.92rem;
  }
  .zahlen dt {
    color: var(--text-muted);
  }
  .zahlen dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .klein-hinweis {
    display: block;
    font-size: 0.8rem;
    color: var(--text-muted);
  }
  .ok {
    color: var(--erfolg-text);
    font-weight: 600;
  }
  .warn,
  .klein-hinweis.warn {
    color: var(--gefahr-text);
    font-weight: 600;
  }

  .knopf-reihe {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
  .haupt-knopf,
  .neben-knopf {
    width: auto;
    margin: 0;
    padding: 8px 14px;
    font-size: 0.9rem;
    font-weight: 600;
    border-radius: 8px;
    cursor: pointer;
  }
  .haupt-knopf {
    color: var(--auf-farbe);
    background: var(--akzent);
    border: 1px solid var(--akzent);
  }
  .haupt-knopf:hover {
    background: var(--akzent-d);
  }
  .neben-knopf {
    color: var(--text);
    background: var(--weiss);
    border: 1px solid var(--rand);
  }
  .neben-knopf:hover {
    background: var(--flaeche-2b);
  }

  /* Über die Förderung (zugeklappt) */
  .ueber summary {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    list-style: none;
  }
  .ueber summary::-webkit-details-marker {
    display: none;
  }
  .ueber summary::before {
    content: "▸";
    color: var(--text-muted);
    transition: transform 0.15s;
  }
  .ueber[open] summary::before {
    transform: rotate(90deg);
  }
  .ueber summary h3 {
    margin: 0;
  }
  .ueber[open] summary {
    margin-bottom: 10px;
  }
  .ueber :global(p) {
    font-size: 0.88rem;
  }
  .foerder-logo {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 12px 0 0;
  }
  .foerder-logo img {
    height: 34px;
    width: auto;
    max-width: 90px;
    object-fit: contain;
    border-radius: 4px;
  }
  .unsichere-url {
    margin: 10px 0 0;
    padding: 8px 10px;
    background: var(--warnung-bg3);
    border: 1px solid var(--warnung-rand);
    border-radius: 8px;
    color: var(--warnung-text6);
    overflow-wrap: anywhere;
  }
  .fuss {
    margin: 10px 0 0;
    font-size: 0.8rem;
    color: var(--text-leise);
  }

  @media (prefers-reduced-motion: reduce) {
    .ueber summary::before {
      transition: none;
    }
  }
</style>
