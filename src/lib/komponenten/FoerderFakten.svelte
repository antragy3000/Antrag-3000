<script>
  // Die Angaben einer Förderung aus dem Katalog (Beschreibung, Höhe,
  // Kriterien, Kontakt laut Förderer …). Gemeinsam genutzt vom Katalog-Pop-up
  // (FoerderDetail) und der Antrags-Seite („Über die Förderung").
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { LAENDER, SPARTEN, PROJEKTARTEN, TRAEGERSCHAFT, fristText, anteilText } from "$lib/begriffe";
  import { regionName } from "$lib/daten/orte.js";
  import { sichereMailUrl, foerdererKontakt } from "$lib/sicherheit";

  let {
    foerderung: f,
    alle = [],
    geaenderteFelder = [],
    // „Übliche Unterlagen" nur, solange es noch keinen Antrag mit eigener Liste gibt.
    unterlagenVorschlag = true,
    // Schmale Spalte: Bezeichnung über dem Wert statt daneben.
    schmal = false,
  } = $props();

  // Schlüssel (z. B. "DE", "musik") in lesbare Namen übersetzen.
  /** @param {string[] | undefined} liste @param {Record<string, string>} tabelle */
  function namen(liste, tabelle) {
    return (liste ?? []).map((x) => tabelle[x] ?? x).join(", ");
  }
  /** @param {string[] | undefined} codes @param {string} land */
  function regionen(codes, land) {
    return (codes ?? []).map((c) => regionName(land, c)).join(", ");
  }

  /** @param {string} id */
  function nameVon(id) {
    const x = alle.find((/** @type {any} */ e) => e.id === id);
    return x ? `${x.name} (${x.foerdergeber})` : id;
  }

  // Wurde eines der angegebenen Felder durch ein Update geändert?
  /** @param {string[]} keys */
  function neu(...keys) {
    return keys.some((k) => geaenderteFelder.includes(k));
  }

  // Kontaktperson laut Förderer (aus der Förderer-App, über den Katalog) –
  // Fremddaten, daher gekappt und mit geprüfter E-Mail.
  let kontakt = $derived(foerdererKontakt(f));
  function mailAnKontakt() {
    const mailto = sichereMailUrl(kontakt?.email);
    if (mailto) openUrl(mailto);
  }
</script>

<p>{f.beschreibung}{#if neu("beschreibung")}<span class="neu-feld">NEU</span>{/if}</p>

<dl class:schmal>
  <dt>Förderhöhe</dt>
  <dd>{f.foerderhoehe_text}{#if neu("foerderhoehe_text")}<span class="neu-feld">NEU</span>{/if}</dd>

  {#if anteilText(f)}
    <dt>Max. Anteil</dt>
    <dd>{anteilText(f)}{#if neu("max_anteil_prozent", "anteil_ausnahme")}<span class="neu-feld">NEU</span>{/if}</dd>
  {/if}

  <dt>Einreichung</dt>
  <dd>{fristText(f)}{#if neu("fristen", "weiche_kriterien.zeitpunkt")}<span class="neu-feld">NEU</span>{/if}</dd>

  {#if kontakt}
    <dt>Kontakt laut Förderer</dt>
    <dd class="kontakt">
      {#if kontakt.name}<span>{kontakt.name}</span>{/if}
      {#if kontakt.email}
        <button class="mail-link" onclick={mailAnKontakt} title="E-Mail schreiben">✉ {kontakt.email}</button>
      {/if}
      {#if kontakt.telefon}<span>☎ {kontakt.telefon}</span>{/if}
      {#if neu("kontakt")}<span class="neu-feld">NEU</span>{/if}
    </dd>
  {/if}

  <dt>Wohnsitz-Anforderung</dt>
  <dd>
    {f.harte_kriterien.wohnsitz.length
      ? namen(f.harte_kriterien.wohnsitz, LAENDER)
      : "keine Anforderung"}{#if f.harte_kriterien.wohnsitz_regionen?.length}
      {" · "}{regionen(f.harte_kriterien.wohnsitz_regionen, f.harte_kriterien.wohnsitz[0] ?? f.land)}{/if}{#if f.harte_kriterien.wohnsitz_staedte?.length}
      {" · "}{f.harte_kriterien.wohnsitz_staedte.join(", ")}{/if}{#if neu("harte_kriterien.wohnsitz")}<span class="neu-feld">NEU</span>{/if}
  </dd>

  <dt>Durchführungsort</dt>
  <dd>
    {f.harte_kriterien.durchfuehrungsort.length
      ? namen(f.harte_kriterien.durchfuehrungsort, LAENDER)
      : "frei"}{#if f.harte_kriterien.durchfuehrungsort_regionen?.length}
      {" · "}{regionen(f.harte_kriterien.durchfuehrungsort_regionen, f.harte_kriterien.durchfuehrungsort[0] ?? f.land)}{/if}{#if f.harte_kriterien.durchfuehrungsort_staedte?.length}
      {" · "}{f.harte_kriterien.durchfuehrungsort_staedte.join(", ")}{/if}{#if neu("harte_kriterien.durchfuehrungsort")}<span class="neu-feld">NEU</span>{/if}
  </dd>

  <dt>Wer kann beantragen?</dt>
  <dd>
    {namen(f.harte_kriterien.traegerschaft, TRAEGERSCHAFT)}
    · studentisch: {f.harte_kriterien.studentisch_erlaubt ? "ja" : "nein"}{#if neu("harte_kriterien.traegerschaft", "harte_kriterien.studentisch_erlaubt")}<span class="neu-feld">NEU</span>{/if}
  </dd>

  <dt>Sparten</dt>
  <dd>{namen(f.weiche_kriterien.sparten, SPARTEN) || "spartenoffen"}{#if neu("weiche_kriterien.sparten")}<span class="neu-feld">NEU</span>{/if}</dd>

  <dt>Projektarten</dt>
  <dd>{namen(f.weiche_kriterien.projektarten, PROJEKTARTEN)}{#if neu("weiche_kriterien.projektarten")}<span class="neu-feld">NEU</span>{/if}</dd>

  <dt>Budget-Rahmen</dt>
  <dd>
    {f.weiche_kriterien.budget_min ?? "—"} – {f.weiche_kriterien.budget_max ?? "—"}
    {f.weiche_kriterien.waehrung ?? ""}{#if neu("weiche_kriterien.budget_min", "weiche_kriterien.budget_max", "weiche_kriterien.waehrung")}<span class="neu-feld">NEU</span>{/if}
  </dd>

  {#if f.unvertraeglich_mit.length}
    <dt class="warn">Unverträglich mit</dt>
    <dd class="warn">{f.unvertraeglich_mit.map(nameVon).join("; ")}{#if neu("unvertraeglich_mit")}<span class="neu-feld">NEU</span>{/if}</dd>
  {/if}

  {#if unterlagenVorschlag}
    <dt>Übliche Unterlagen {#if neu("checkliste_vorschlag")}<span class="neu-feld">NEU</span>{/if}</dt>
    <dd>
      <ul>
        {#each f.checkliste_vorschlag as punkt}
          <li>{punkt}</li>
        {/each}
      </ul>
    </dd>
  {/if}
</dl>

<style>
  p {
    line-height: 1.55;
    font-size: 0.95rem;
  }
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
  dl {
    display: grid;
    grid-template-columns: 160px 1fr;
    gap: 10px 16px;
    margin: 20px 0;
    font-size: 0.9rem;
  }
  dt {
    color: var(--text-muted);
    font-weight: 600;
  }
  dd {
    margin: 0;
  }
  dd ul {
    margin: 0;
    padding-left: 18px;
  }
  .warn {
    color: var(--gefahr-text);
  }
  .kontakt {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  .mail-link {
    padding: 0;
    font: inherit;
    color: var(--link);
    background: none;
    border: none;
    cursor: pointer;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .mail-link:hover {
    text-decoration: underline;
  }
  dl.schmal {
    grid-template-columns: 1fr;
    gap: 2px;
    margin: 12px 0 0;
  }
  dl.schmal dt:not(:first-child) {
    margin-top: 8px;
  }
</style>
