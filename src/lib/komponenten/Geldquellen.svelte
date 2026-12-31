<script>
  import { fragen, melden } from "$lib/frage.js";
  import { alsDialog } from "$lib/dialog.js";
  // Abrechnungs-Modus, Phase A4a: Geldquellen verwalten (Förderer +
  // Eigenmittel/Einnahmen) mit ihrem Soll-Betrag. Tresor-Inhalt.
  import { fade } from "svelte/transition";
  import {
    QUELLE_TYP,
    neueQuelle,
    quelleSoll,
    quellenAusFinanzierung,
    zugeordnetJeQuelle,
    betragFormat,
    betragParsen,
    groesseText,
    datumText,
  } from "$lib/abrechnung";
  import { hatEigenenSachbericht } from "$lib/sachbericht";

  let {
    quellen = [],
    speichern,
    entfernen, // (quelleId) – räumt auch die Zuordnungen in den Belegen auf
    kfp = { kosten: [], finanzierung: [] },
    belege = [],
    projektName = "",
    // Datei-Callbacks (wie bei den Belegen) – für den Bankauszug/Nachweis je
    // Geldquelle. Kommen aus +page.svelte (Klartext-Ablage im Belegordner).
    dateiHinzufuegen,
    dateiOeffnen,
    dateiEntfernen,
  } = $props();

  let liste = $state(structuredClone($state.snapshot(quellen)));
  let beschaeftigt = $state(false);

  let formOffen = $state(false);
  let bearbeiteId = $state(null);
  let form = $state(null);
  let formFehler = $state("");

  // Welcher Geldquelle ist gerade das Nachweis-/Bankauszug-Panel offen?
  let nachweisOffenId = $state(null);
  let dateiBeschaeftigt = $state(false);
  let nachweisQuelle = $derived(liste.find((q) => q.id === nachweisOffenId) ?? null);

  let zugeordnet = $derived(zugeordnetJeQuelle(belege));
  let sollGesamt = $derived(liste.reduce((s, q) => s + quelleSoll(q), 0));
  let zugeordnetGesamt = $derived(
    liste.reduce((s, q) => s + (zugeordnet.get(q.id) ?? 0), 0)
  );

  async function sichern() {
    beschaeftigt = true;
    try {
      await speichern($state.snapshot(liste));
    } finally {
      beschaeftigt = false;
    }
  }

  function neu(typ) {
    bearbeiteId = null;
    form = neueQuelle(typ);
    formFehler = "";
    formOffen = true;
  }
  function bearbeiten(q) {
    bearbeiteId = q.id;
    form = structuredClone($state.snapshot(q));
    formFehler = "";
    formOffen = true;
  }
  function abbrechen() {
    formOffen = false;
    form = null;
    bearbeiteId = null;
    formFehler = "";
  }
  async function formSpeichern() {
    if (!form.name.trim()) {
      formFehler = "Bitte einen Namen angeben.";
      return;
    }
    const eintrag = structuredClone($state.snapshot(form));
    eintrag.name = eintrag.name.trim();
    if (bearbeiteId) {
      const i = liste.findIndex((x) => x.id === bearbeiteId);
      if (i >= 0) liste[i] = eintrag;
    } else {
      liste.push(eintrag);
    }
    await sichern();
    abbrechen();
  }

  async function quelleLoeschen(q) {
    const benutzt = (zugeordnet.get(q.id) ?? 0) > 0;
    const bericht = hatEigenenSachbericht(q) ? " Auch ihr eigener Sachbericht wird gelöscht." : "";
    const n = (q.dateien ?? []).length;
    const dateien = n ? ` ${n === 1 ? "Ihr hochgeladener Nachweis wird" : `Ihre ${n} hochgeladenen Nachweise werden`} endgültig aus dem Belegordner gelöscht.` : "";
    const text = benutzt
      ? `„${q.name}“ löschen? Die bereits zugeordneten Beträge (${betragFormat(zugeordnet.get(q.id))}) werden aus den Belegen entfernt.${bericht}${dateien}`
      : `„${q.name}“ löschen?${bericht}${dateien}`;
    if (!(await fragen(text, "Löschen"))) return;
    beschaeftigt = true;
    try {
      // Hochgeladene Nachweise (Bankauszug) der Quelle mit entfernen.
      for (const d of q.dateien ?? []) {
        try {
          await dateiEntfernen?.(d.name);
        } catch {
          // nicht kritisch – verwaiste Datei bleibt im Belegordner
        }
      }
      if (nachweisOffenId === q.id) nachweisOffenId = null;
      await entfernen(q.id);
      liste = liste.filter((x) => x.id !== q.id);
    } finally {
      beschaeftigt = false;
    }
  }

  // --- Bankauszug / Nachweis je Geldquelle ---
  function nachweisUmschalten(q) {
    nachweisOffenId = nachweisOffenId === q.id ? null : q.id;
  }

  async function bankauszugHochladen(q) {
    if (dateiBeschaeftigt || !dateiHinzufuegen) return;
    dateiBeschaeftigt = true;
    try {
      const d = await dateiHinzufuegen(`Bankauszug_${q.name || "Foerderer"}`);
      if (d) {
        q.dateien = [...(q.dateien ?? []), d];
        await sichern();
      }
    } finally {
      dateiBeschaeftigt = false;
    }
  }

  async function nachweisAnsehen(d) {
    await dateiOeffnen?.(d.name);
  }

  async function nachweisLoeschen(q, d) {
    if (!(await fragen(`Datei „${d.name}“ endgültig löschen? Sie wird auch aus dem Belegordner entfernt.`, "Datei löschen"))) return;
    dateiBeschaeftigt = true;
    try {
      await dateiEntfernen?.(d.name);
      q.dateien = (q.dateien ?? []).filter((x) => x.name !== d.name);
      await sichern();
    } finally {
      dateiBeschaeftigt = false;
    }
  }

  async function ausKostenplan() {
    const neuQ = quellenAusFinanzierung(kfp, liste);
    if (!neuQ.length) {
      melden("Im Kostenplan gibt es keine neuen Geldquellen – alle sind hier schon angelegt.");
      return;
    }
    liste.push(...neuQ);
    await sichern();
  }
</script>

<div class="bereich">
  <div class="kopfzeile">
    <div class="titel-block">
      <h2>Geldquellen</h2>
      <p class="untertitel">
        Förderer und Eigenmittel{#if projektName}{" "}für <strong>{projektName}</strong>{/if}, denen du
        später Belege zuordnest. Das <strong>Soll</strong> ist der bewilligte bzw. erwartete Betrag.
      </p>
    </div>
    <div class="knoepfe">
      <button class="zweit" onclick={() => neu("foerderung")}>+ Förderer</button>
      <button class="zweit" onclick={() => neu("eigenmittel")}>+ Eigenmittel</button>
      <button class="leise" onclick={ausKostenplan} disabled={beschaeftigt}>aus Kostenplan übernehmen</button>
    </div>
  </div>

  {#if liste.length === 0}
    <div class="leer">
      <p>Noch keine Geldquellen.</p>
      <p class="dezent">
        Lege Förderer oder Eigenmittel an – oder übernimm sie aus der Finanzierung im Kostenplan.
      </p>
    </div>
  {:else}
    <div class="quellen-huelle">
    <table class="quellen">
      <thead>
        <tr>
          <th>Name</th>
          <th>Art</th>
          <th class="betrag">Soll</th>
          <th class="betrag">Zugeordnet</th>
          <th class="betrag">Rest</th>
          <th class="akt"></th>
        </tr>
      </thead>
      <tbody>
        {#each liste as q (q.id)}
          {@const zu = zugeordnet.get(q.id) ?? 0}
          {@const rest = quelleSoll(q) - zu}
          <tr>
            <td class="name">
              {q.name}
              {#if q.nachweisFrist}
                <span class="frist">Nachweis bis {datumText(q.nachweisFrist)}</span>
              {/if}
            </td>
            <td><span class="typ t-{q.typ}">{QUELLE_TYP[q.typ] || q.typ}</span></td>
            <td class="betrag">{betragFormat(quelleSoll(q))}</td>
            <td class="betrag">{betragFormat(zu)}</td>
            <td class="betrag" class:ueber={rest < -0.005}>{betragFormat(rest)}</td>
            <td class="akt">
              <button
                class="leise"
                class:aktiv={nachweisOffenId === q.id}
                onclick={() => nachweisUmschalten(q)}
                title="Bankauszug / Nachweis anhängen">📎 {q.dateien?.length || 0}</button>
              <button class="leise" onclick={() => bearbeiten(q)}>bearbeiten</button>
              <button class="leise gefahr" onclick={() => quelleLoeschen(q)} disabled={beschaeftigt}>löschen</button>
            </td>
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2" class="summe-label">Gesamt</td>
          <td class="betrag summe">{betragFormat(sollGesamt)}</td>
          <td class="betrag summe">{betragFormat(zugeordnetGesamt)}</td>
          <td class="betrag summe" class:ueber={sollGesamt - zugeordnetGesamt < -0.005}>
            {betragFormat(sollGesamt - zugeordnetGesamt)}
          </td>
          <td></td>
        </tr>
      </tfoot>
    </table>
    </div>
  {/if}

  {#if nachweisQuelle}
    <div class="datei-panel" transition:fade={{ duration: 120 }}>
      <div class="dp-kopf">
        <h3>📎 Bankauszug / Nachweis – {nachweisQuelle.name}</h3>
        <button class="leise" onclick={() => (nachweisOffenId = null)}>schließen</button>
      </div>

      {#if nachweisQuelle.dateien?.length}
        <ul class="datei-liste">
          {#each nachweisQuelle.dateien as d (d.name)}
            <li>
              <span class="dn" title={d.name}>{d.name}</span>
              <span class="dg">{groesseText(d.groesse)}</span>
              <button class="leise" onclick={() => nachweisAnsehen(d)}>ansehen</button>
              <button
                class="leise gefahr"
                onclick={() => nachweisLoeschen(nachweisQuelle, d)}
                disabled={dateiBeschaeftigt}>löschen</button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="dp-leer">
          Noch kein Nachweis. Lade den passenden <strong>Bankauszug</strong> (PDF, JPG oder PNG)
          hoch – er wird an den Verwendungsnachweis dieser Geldquelle angehängt.
        </p>
      {/if}

      <button class="zweit" onclick={() => bankauszugHochladen(nachweisQuelle)} disabled={dateiBeschaeftigt}>
        {dateiBeschaeftigt ? "Bitte warten …" : "+ Bankauszug hochladen"}
      </button>
      <p class="dp-hinweis">
        Die Datei wird lesbar benannt in den Belegordner deines Projekts kopiert und beim
        PDF-Export ans Ende angehängt (mit rotem Stempel „Bankauszug"). Sie bleibt lokal auf
        deinem Gerät.
      </p>
    </div>
  {/if}
</div>

{#if formOffen && form}
  <div class="overlay" transition:fade={{ duration: 120 }}>
    <div class="dialog" use:alsDialog={{ schliessen: beschaeftigt ? null : abbrechen }}>
      <h2>{bearbeiteId ? "Geldquelle bearbeiten" : "Neue Geldquelle"}</h2>
      <div class="gitter">
        <label class="feld breit">
          <span>Name</span>
          <input type="text" bind:value={form.name} placeholder="z. B. Stadt Musterstadt / Ticketeinnahmen" />
        </label>
        <label class="feld">
          <span>Art</span>
          <select bind:value={form.typ}>
            {#each Object.entries(QUELLE_TYP) as [wert, text]}
              <option value={wert}>{text}</option>
            {/each}
          </select>
        </label>
        <label class="feld">
          <span>Soll (bewilligt)</span>
          <input type="text" bind:value={form.soll} placeholder="z. B. 5.000" inputmode="decimal" />
        </label>
        <label class="feld">
          <span>Verwendungsnachweis fällig am <em>(optional)</em></span>
          <input type="date" bind:value={form.nachweisFrist} />
        </label>
      </div>
      <p class="feld-hinweis">
        Das Datum erscheint im Kalender auf der Übersicht. Es bleibt nur auf deinem Gerät und
        wird nicht mit dem Team geteilt.
      </p>
      {#if betragParsen(form.soll) > 0}
        <p class="rechen">Soll: {betragFormat(betragParsen(form.soll))}</p>
      {/if}
      {#if formFehler}<p class="fehler">{formFehler}</p>{/if}
      <div class="dialog-knoepfe">
        <button class="zweit" onclick={abbrechen} disabled={beschaeftigt}>Abbrechen</button>
        <button class="primaer" onclick={formSpeichern} disabled={beschaeftigt}>
          {beschaeftigt ? "Speichert …" : "Speichern"}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .bereich {
    max-width: 920px;
    margin: 0 auto;
    padding: 32px 24px 64px;
  }
  .kopfzeile {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 20px;
  }
  .titel-block {
    flex: 1 1 300px;
    min-width: 260px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 1.35rem;
    font-weight: 600;
    color: var(--text);
  }
  .untertitel {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.9rem;
    max-width: 520px;
    line-height: 1.5;
  }
  .knoepfe {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .leer {
    text-align: center;
    color: var(--text-muted);
    padding: 44px 16px;
    border: 1px dashed var(--rand);
    border-radius: 12px;
  }
  .leer p {
    margin: 0 0 8px;
  }
  .dezent {
    font-size: 0.88rem;
  }

  table.quellen {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  table.quellen th,
  table.quellen td {
    text-align: left;
    padding: 9px 10px;
    border-bottom: 1px solid var(--flaeche-3);
  }
  table.quellen th {
    color: var(--text-muted);
    font-weight: 600;
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .name {
    color: var(--text);
    font-weight: 500;
  }
  .betrag {
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .betrag.ueber {
    color: var(--gefahr-text);
    font-weight: 700;
  }
  .summe-label {
    text-align: right;
    font-weight: 600;
    color: var(--text-2);
  }
  .summe {
    font-weight: 700;
    color: var(--text);
  }
  .akt {
    text-align: right;
    white-space: nowrap;
  }
  /* Schmales Fenster (z. B. 800 px): Die drei Knöpfe stehen untereinander
     statt nebeneinander – so passt die Tabelle ohne Querscrollen. */
  .quellen-huelle {
    container-type: inline-size;
  }
  @container (max-width: 720px) {
    table.quellen th,
    table.quellen td {
      padding-left: 6px;
      padding-right: 6px;
    }
    .akt {
      width: 1%;
    }
    .akt button {
      display: block;
      margin: 0 0 2px auto;
    }
  }
  .typ {
    display: inline-block;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 0.74rem;
    font-weight: 600;
  }
  .typ.t-foerderung {
    background: var(--akzent-bg);
    color: var(--akzent-d4);
  }
  .typ.t-eigenmittel {
    background: var(--erfolg-bg);
    color: var(--erfolg-text2);
  }

  button.primaer {
    padding: 10px 18px;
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
    padding: 9px 14px;
    font-size: 0.9rem;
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
  button.leise {
    background: none;
    border: none;
    color: var(--text-muted);
    font-size: 0.84rem;
    cursor: pointer;
    padding: 4px 6px;
    font-family: inherit;
  }
  button.leise:hover {
    color: var(--text);
    text-decoration: underline;
  }
  button.leise.gefahr:hover {
    color: var(--gefahr-text);
  }

  .overlay {
    position: fixed;
    inset: 0;
    background: var(--schatten-xl);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 6vh 16px;
    overflow-y: auto;
    z-index: 50;
  }
  .dialog {
    background: var(--weiss);
    border-radius: 14px;
    padding: 24px;
    width: 100%;
    max-width: 540px;
    box-shadow: 0 12px 40px var(--schatten-lg);
  }
  .dialog h2 {
    font-size: 1.2rem;
    margin: 0 0 16px;
  }
  .gitter {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px 14px;
  }
  .feld {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.85rem;
  }
  .feld.breit {
    grid-column: 1 / -1;
  }
  .feld > span {
    color: var(--text-2);
    font-weight: 600;
  }
  .feld em {
    color: var(--text-leise);
    font-weight: 400;
    font-style: normal;
  }
  .feld input,
  .feld select {
    padding: 8px 10px;
    border: 2px solid var(--rand);
    border-radius: 8px;
    font-family: inherit;
    font-size: 0.9rem;
    color: var(--text);
    background: var(--weiss);
  }
  .feld input:focus,
  .feld select:focus {
    outline: none;
    border-color: var(--akzent);
  }
  .name .frist {
    display: block;
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 0.78rem;
    font-weight: 400;
  }
  .feld-hinweis {
    margin: 10px 0 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.5;
  }
  .rechen {
    margin: 14px 0 0;
    color: var(--text-muted);
    font-size: 0.84rem;
  }
  .fehler {
    margin: 12px 0 0;
    color: var(--gefahr-text);
    font-size: 0.86rem;
  }
  .dialog-knoepfe {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 20px;
  }

  button.leise.aktiv {
    color: var(--akzent-text);
    font-weight: 700;
  }

  /* Nachweis-/Bankauszug-Panel */
  .datei-panel {
    margin-top: 18px;
    border: 1px solid var(--rand);
    border-radius: 12px;
    padding: 16px 18px;
    background: var(--flaeche-b);
  }
  .dp-kopf {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 10px;
  }
  .dp-kopf h3 {
    margin: 0;
    font-size: 1rem;
    color: var(--text);
  }
  .datei-liste {
    list-style: none;
    margin: 0 0 12px;
    padding: 0;
  }
  .datei-liste li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 0;
    border-bottom: 1px solid var(--flaeche-3);
  }
  .datei-liste .dn {
    flex: 1;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .datei-liste .dg {
    color: var(--text-leise);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .dp-leer {
    color: var(--text-muted);
    font-size: 0.88rem;
    margin: 0 0 12px;
  }
  .dp-hinweis {
    margin: 12px 0 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.5;
  }
</style>
