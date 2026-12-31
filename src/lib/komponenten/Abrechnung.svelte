<script>
  import { fragen } from "$lib/frage.js";
  import { alsDialog } from "$lib/dialog.js";
  // Abrechnungs-Modus, Phase A1: Belege laufend erfassen.
  // Tresor-Inhalt (Betraege, Lieferanten sind sensibel) – bleibt lokal.
  // Kostenstellen-Verknuepfung, Dateien und Foerderer-Zuordnung folgen in
  // spaeteren Phasen; die Felder existieren im Datenmodell bereits.
  import { fade } from "svelte/transition";
  import TeilBand from "./TeilBand.svelte";
  import PapierkramUebergabe from "./PapierkramUebergabe.svelte";
  import { belegeFuerTeil, kostenstellenVonTeil } from "$lib/teilwahl";
  import {
    ZAHLUNGSARTEN,
    BELEG_STATUS,
    neuerBeleg,
    naechsteBelegNr,
    belegBrutto,
    belegNetto,
    belegMwstBetrag,
    mwstSatz,
    belegeSumme,
    betragFormat,
    datumText,
    groesseText,
    kostenstellenNachKategorie,
    kostenstelleLabel,
    belegNummern,
    belegDateiBasis,
    belegBausteinName,
  } from "$lib/abrechnung";

  let {
    belege = [],
    speichern,
    projektName = "",
    // KFP für die Kostenstellen-Auswahl (Phase A3): nur lesen, plus ein
    // Callback zum Anlegen eines neuen Kosten-Postens.
    kfp = { kosten: [], finanzierung: [] },
    kostenstelleAnlegen,
    // Bausteine des Projekts: Jede Kostenstelle nennt ihren Baustein, und eine
    // neue Kostenstelle lässt sich gleich einem Baustein zuordnen.
    bausteine = [],
    // Beleg-Dateien – kommen als Callbacks aus +page.svelte, die das
    // Rust-Backend (Datei in den Belegordner kopieren / öffnen / löschen /
    // Ordner öffnen) aufrufen.
    dateiHinzufuegen,
    dateiOeffnen,
    dateiEntfernen,
    belegOrdnerOeffnen,
    // „An Papierkram übergeben“ (Buchhaltungs-App): baut die verschlüsselte
    // Übergabe-Datei, liefert { pfad, code } oder null (abgebrochen).
    papierkramUebergeben = null,
    // Kopplung mit Papierkram auf diesem Computer (Postfach), siehe +page.svelte.
    papierkramKopplung = null,
    // Im Projektmenü gewählter Teil (oder null): Dann stehen nur Belege da,
    // deren Kostenstelle zu diesem Teil gehört.
    teil = null,
    ganzeAusgabe = null,
  } = $props();

  // Lokale Arbeitskopie; jede Aenderung wird sofort verschluesselt
  // gesichert (wie ein laufendes Kassenbuch). Quelle der Wahrheit bleibt
  // der Tresor – wir schicken die volle Liste per speichern() hoch.
  let liste = $state(structuredClone($state.snapshot(belege)));
  let beschaeftigt = $state(false);

  // Formular-Zustand (Hinzufuegen/Bearbeiten in einem Panel).
  let formOffen = $state(false);
  let bearbeiteId = $state(null); // null = neuer Beleg
  let form = $state(null);
  let formFehler = $state("");

  // Kostenstellen-Auswahl im Formular (nach Kategorie gruppiert) + das
  // Anlegen einer neuen Kostenstelle direkt aus der Beleg-Maske.
  let kategorien = $derived(kostenstellenNachKategorie(kfp, bausteine));
  let neuKsOffen = $state(false);
  let neuKsKategorie = $state(0);
  let neuKsBezeichnung = $state("");
  let neuKsBaustein = $state("");

  // Welcher Beleg hat gerade sein Datei-Panel offen?
  let dateienOffenId = $state(null);
  let dateiBeschaeftigt = $state(false);
  let dateienBeleg = $derived(liste.find((b) => b.id === dateienOffenId) ?? null);

  let teilBelege = $derived(belegeFuerTeil(liste, teil, kfp, bausteine));
  let summe = $derived(belegeSumme(teilBelege.belege));

  // Belegnummer je Kostenstelle (z. B. "3.1.1"); Belege ohne Kostenstelle
  // haben keine – dort zeigen wir die laufende Roh-Nummer als "#7".
  let nummern = $derived(belegNummern(liste, kfp));
  const anzeigeNr = (b) => nummern.get(b.id) ?? `#${b.nr}`;

  async function sichern() {
    beschaeftigt = true;
    try {
      await speichern($state.snapshot(liste));
    } finally {
      beschaeftigt = false;
    }
  }

  function neuKsZuruecksetzen() {
    neuKsOffen = false;
    neuKsKategorie = 0;
    neuKsBezeichnung = "";
    neuKsBaustein = "";
  }

  function neu() {
    bearbeiteId = null;
    form = neuerBeleg(naechsteBelegNr(liste));
    formFehler = "";
    neuKsZuruecksetzen();
    // Beim Blick auf einen Teil gehört der neue Beleg zunächst dorthin –
    // sonst verschwände er nach dem Speichern aus der Liste.
    if (teil) {
      form.kostenstelle = [...kostenstellenVonTeil(teil, kfp, bausteine)][0] ?? null;
      neuKsBaustein = teil.id;
    }
    formOffen = true;
  }

  function bearbeiten(b) {
    bearbeiteId = b.id;
    form = structuredClone($state.snapshot(b));
    formFehler = "";
    neuKsZuruecksetzen();
    formOffen = true;
  }

  function abbrechen() {
    formOffen = false;
    form = null;
    bearbeiteId = null;
    formFehler = "";
    neuKsZuruecksetzen();
  }

  // Neue Kostenstelle (KFP-Kosten-Posten) direkt aus der Beleg-Maske
  // anlegen und gleich auswählen.
  async function neueKostenstelle() {
    const bez = neuKsBezeichnung.trim();
    if (!bez) return;
    const id = await kostenstelleAnlegen(neuKsKategorie, bez, neuKsBaustein);
    if (id) form.kostenstelle = id;
    neuKsZuruecksetzen();
  }

  async function formSpeichern() {
    // Minimal-Pruefung: Datum und ein Betrag > 0 muessen sein.
    if (!form.datum) {
      formFehler = "Bitte ein Datum angeben.";
      return;
    }
    if (belegBrutto(form) <= 0) {
      formFehler = "Bitte einen Betrag größer als 0 angeben.";
      return;
    }
    const eintrag = structuredClone($state.snapshot(form));
    if (bearbeiteId) {
      const i = liste.findIndex((x) => x.id === bearbeiteId);
      if (i >= 0) liste[i] = eintrag;
    } else {
      liste.push(eintrag);
    }
    await sichern();
    abbrechen();
  }

  async function entfernen(b) {
    const n = (b.dateien ?? []).length;
    const dateien = n ? ` ${n === 1 ? "Seine Datei wird" : `Seine ${n} Dateien werden`} dabei endgültig aus dem Belegordner gelöscht.` : "";
    if (!(await fragen(`Beleg ${anzeigeNr(b)} löschen?${dateien}`, "Beleg löschen"))) return;
    // Erst die Dateien des Belegs aus dem Belegordner entfernen, dann den Beleg.
    for (const d of b.dateien ?? []) {
      try {
        await dateiEntfernen(d.name);
      } catch {
        // Nicht kritisch: bleibt eine verwaiste Datei im Belegordner.
      }
    }
    if (dateienOffenId === b.id) dateienOffenId = null;
    liste = liste.filter((x) => x.id !== b.id);
    await sichern();
  }

  // --- Beleg-Dateien ---
  function dateienUmschalten(b) {
    dateienOffenId = dateienOffenId === b.id ? null : b.id;
  }

  async function dateiAnhaengen(b) {
    if (dateiBeschaeftigt) return;
    dateiBeschaeftigt = true;
    try {
      // Lesbarer Zielname aus Empfänger/Zweck/Datum/Kostenstelle.
      const d = await dateiHinzufuegen(belegDateiBasis(b, kfp));
      if (d) {
        b.dateien = [...(b.dateien ?? []), d];
        await sichern();
      }
    } finally {
      dateiBeschaeftigt = false;
    }
  }

  async function dateiAnsehen(d) {
    await dateiOeffnen(d.name);
  }

  async function dateiLoeschen(b, d) {
    if (!(await fragen(`Datei „${d.name}“ endgültig löschen? Sie wird auch aus dem Belegordner entfernt.`, "Datei löschen"))) return;
    dateiBeschaeftigt = true;
    try {
      await dateiEntfernen(d.name);
      b.dateien = (b.dateien ?? []).filter((x) => x.name !== d.name);
      await sichern();
    } finally {
      dateiBeschaeftigt = false;
    }
  }

  async function ordnerOeffnen() {
    if (belegOrdnerOeffnen) await belegOrdnerOeffnen();
  }

  // Belege nach Datum sortiert (neueste zuletzt), Nummer als Zweitschluessel.
  let sortiert = $derived(
    [...teilBelege.belege].sort((a, b) => {
      const d = String(a.datum).localeCompare(String(b.datum));
      return d !== 0 ? d : Number(a.nr) - Number(b.nr);
    })
  );
</script>

<div class="bereich">
  {#if teil}
    <TeilBand
      {teil}
      ausgabeName={projektName}
      {ganzeAusgabe}
      hinweis={teilBelege.ausgeblendet
        ? teilBelege.ausgeblendet === 1
          ? "Ein weiterer Beleg gehört zu einem anderen Teil, ist gemeinsam oder hat noch keine Kostenstelle."
          : `${teilBelege.ausgeblendet} weitere Belege gehören zu anderen Teilen, sind gemeinsam oder haben noch keine Kostenstelle.`
        : ""}
    />
  {/if}
  <div class="kopfzeile">
    <div class="titel-block">
      <h2>Abrechnung – Belege</h2>
      <p class="untertitel">
        Erfasse hier laufend deine Belege{#if projektName}{" "}für
          <strong>{projektName}</strong>{/if}. Später ordnest du sie den
        Förderern zu. Alle Angaben bleiben lokal verschlüsselt auf deinem Gerät.
      </p>
    </div>
    <div class="kopf-knoepfe">
      <button class="zweit" onclick={ordnerOeffnen} title="Den Ordner mit den Beleg-Dateien im Explorer öffnen">
        📂 Belegordner öffnen
      </button>
      {#if papierkramUebergeben}
        <PapierkramUebergabe uebergeben={papierkramUebergeben} kopplung={papierkramKopplung} anzahl={liste.length} />
      {/if}
      <button class="primaer" onclick={neu} disabled={beschaeftigt}>+ Neuer Beleg</button>
    </div>
  </div>

  {#if liste.length === 0}
    <div class="leer">
      <p>Noch keine Belege erfasst.</p>
      <button class="zweit" onclick={neu}>Ersten Beleg erfassen</button>
    </div>
  {:else if teil && sortiert.length === 0}
    <div class="leer">
      <p>Noch kein Beleg mit einer Kostenstelle von „{teil.name}“.</p>
      <button class="zweit" onclick={neu}>Beleg für diesen Teil erfassen</button>
    </div>
  {:else}
    <div class="belege-huelle">
    <table class="belege">
      <thead>
        <tr>
          <th class="num">Nr.</th>
          <th>Datum</th>
          <th>Empfänger</th>
          <th>Zweck</th>
          <th>Kostenstelle</th>
          <th class="betrag">Betrag</th>
          <th>Zahlung</th>
          <th>Status</th>
          <th class="akt"></th>
        </tr>
      </thead>
      <tbody>
        {#each sortiert as b (b.id)}
          <tr>
            <td class="num">
              {#if nummern.get(b.id)}{nummern.get(b.id)}{:else}<span class="roh-nr">#{b.nr}</span>{/if}
            </td>
            <td class="datum">{datumText(b.datum)}</td>
            <td class="empf">{b.empfaenger || "—"}</td>
            <td class="zweck">{b.zweck || "—"}</td>
            <td class="ks">
              {kostenstelleLabel(kfp, b.kostenstelle) || "—"}
              {#if belegBausteinName(b, kfp, bausteine)}<div class="ks-teil">{belegBausteinName(b, kfp, bausteine)}</div>{/if}
            </td>
            <td class="betrag">
              {betragFormat(belegBrutto(b))}
              {#if mwstSatz(b) > 0}<div class="mwst">inkl. {mwstSatz(b)} % MwSt</div>{/if}
            </td>
            <td class="zahl">{ZAHLUNGSARTEN[b.zahlungsart] || "—"}</td>
            <td class="stat"><span class="status s-{b.status}">{BELEG_STATUS[b.status] || b.status}</span></td>
            <td class="akt">
              <button class="leise" class:aktiv={dateienOffenId === b.id} onclick={() => dateienUmschalten(b)} title="Dateien zum Beleg">
                📎 {b.dateien?.length || 0}
              </button>
              <button class="leise" onclick={() => bearbeiten(b)} title="Beleg ändern (Betrag, Datum, Kostenstelle …)"
                aria-label={`Beleg ${anzeigeNr(b)} bearbeiten`}>✎ bearbeiten</button>
              <button class="leise gefahr" onclick={() => entfernen(b)} title="Beleg samt Dateien löschen"
                aria-label={`Beleg ${anzeigeNr(b)} löschen`}>🗑 löschen</button>
            </td>
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="5" class="summe-label">Summe ({sortiert.length} Belege)</td>
          <td class="betrag summe">{betragFormat(summe)}</td>
          <td colspan="3"></td>
        </tr>
      </tfoot>
    </table>
    </div>
  {/if}

  {#if dateienBeleg}
    <div class="datei-panel" transition:fade={{ duration: 120 }}>
      <div class="dp-kopf">
        <h3>
          📎 Dateien zu Beleg {anzeigeNr(dateienBeleg)}{#if dateienBeleg.empfaenger}{" "}–
            {dateienBeleg.empfaenger}{/if}
        </h3>
        <button class="leise" onclick={() => (dateienOffenId = null)}>schließen</button>
      </div>

      {#if dateienBeleg.dateien?.length}
        <ul class="datei-liste">
          {#each dateienBeleg.dateien as d (d.name)}
            <li>
              <span class="dn" title={d.name}>{d.name}</span>
              <span class="dg">{groesseText(d.groesse)}</span>
              <button class="leise" onclick={() => dateiAnsehen(d)}>ansehen</button>
              <button
                class="leise gefahr"
                onclick={() => dateiLoeschen(dateienBeleg, d)}
                disabled={dateiBeschaeftigt}>löschen</button
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p class="dp-leer">Noch keine Dateien. Lade einen Scan oder ein Foto des Belegs hoch.</p>
      {/if}

      <button class="zweit" onclick={() => dateiAnhaengen(dateienBeleg)} disabled={dateiBeschaeftigt}>
        {dateiBeschaeftigt ? "Bitte warten …" : "+ Datei hinzufügen"}
      </button>
      <p class="dp-hinweis">
        Die Datei wird lesbar benannt (Empfänger&#8202;·&#8202;Zweck&#8202;·&#8202;Datum&#8202;·&#8202;Kostenstelle)
        in den <strong>Belegordner</strong> deines Projekts kopiert (PDF, JPG oder PNG, max. 30 MB) und
        bleibt lokal auf deinem Gerät. Mit „📂 Belegordner öffnen" siehst du alle Belege im Explorer.
      </p>
    </div>
  {/if}
</div>

{#if formOffen && form}
  <div class="overlay" transition:fade={{ duration: 120 }}>
    <div class="dialog" use:alsDialog={{ schliessen: beschaeftigt ? null : abbrechen }}>
      <h2>{bearbeiteId ? "Beleg bearbeiten" : "Neuer Beleg"} <span class="nr">{anzeigeNr(form)}</span></h2>

      <div class="gitter">
        <label class="feld">
          <span>Datum</span>
          <input type="date" bind:value={form.datum} />
        </label>
        <label class="feld">
          <span>Betrag (brutto)</span>
          <input type="text" bind:value={form.brutto} placeholder="z. B. 1.234,56" inputmode="decimal" />
        </label>
        <label class="feld">
          <span>MwSt-Satz % <em>(optional)</em></span>
          <input type="text" bind:value={form.mwst_satz} placeholder="z. B. 19" inputmode="decimal" />
        </label>
        <label class="feld">
          <span>Zahlungsart</span>
          <select bind:value={form.zahlungsart}>
            <option value="">—</option>
            {#each Object.entries(ZAHLUNGSARTEN) as [wert, text]}
              <option value={wert}>{text}</option>
            {/each}
          </select>
        </label>
        <label class="feld breit">
          <span>Empfänger / Lieferant</span>
          <input type="text" bind:value={form.empfaenger} placeholder="An wen wurde gezahlt?" />
        </label>
        <label class="feld breit">
          <span>Zweck / Beschreibung</span>
          <input type="text" bind:value={form.zweck} placeholder="Wofür? (kurz)" />
        </label>
        <div class="feld breit">
          <span>Kostenstelle <em>(optional)</em></span>
          <select bind:value={form.kostenstelle} aria-label="Kostenstelle">
            <option value={null}>— keine —</option>
            {#each kategorien as kat}
              {#if kat.posten.length}
                <optgroup label={kat.name}>
                  {#each kat.posten as p}
                    <option value={p.id}>{p.nummer} {p.bezeichnung}{p.baustein ? ` · ${p.baustein}` : ""}</option>
                  {/each}
                </optgroup>
              {/if}
            {/each}
          </select>
          {#if !neuKsOffen}
            <div class="ks-zeile">
              <button
                type="button"
                class="leise"
                onclick={() => (neuKsOffen = true)}
                disabled={!kfp.kosten?.length}>＋ neue Kostenstelle</button
              >
              {#if !kfp.kosten?.length}
                <span class="ks-hinweis">Lege zuerst im Kostenplan eine Kategorie an.</span>
              {/if}
            </div>
          {:else}
            <div class="ks-neu">
              <select bind:value={neuKsKategorie} aria-label="Kategorie">
                {#each kfp.kosten as k, i}
                  <option value={i}>{k.name || "(ohne Name)"}</option>
                {/each}
              </select>
              <input
                type="text"
                bind:value={neuKsBezeichnung}
                aria-label="Bezeichnung der neuen Kostenstelle"
                placeholder="Bezeichnung, z. B. Honorar Regie"
              />
              {#if bausteine.length}
                <select bind:value={neuKsBaustein} aria-label="Teil">
                  <option value="">gemeinsam</option>
                  {#each bausteine as bs (bs.id)}
                    <option value={bs.id}>{bs.name}</option>
                  {/each}
                </select>
              {/if}
              <button type="button" class="zweit schmal" onclick={neueKostenstelle}>anlegen</button>
              <button type="button" class="leise" onclick={neuKsZuruecksetzen}>abbrechen</button>
            </div>
          {/if}
        </div>
        <label class="feld">
          <span>Status</span>
          <select bind:value={form.status}>
            {#each Object.entries(BELEG_STATUS) as [wert, text]}
              <option value={wert}>{text}</option>
            {/each}
          </select>
        </label>
        <label class="feld breit">
          <span>Notiz <em>(optional)</em></span>
          <textarea rows="2" bind:value={form.notiz} placeholder="Interne Notiz"></textarea>
        </label>
      </div>

      {#if mwstSatz(form) > 0 && belegBrutto(form) > 0}
        <p class="rechen">
          Netto {betragFormat(belegNetto(form))} · MwSt {betragFormat(belegMwstBetrag(form))} ·
          Brutto {betragFormat(belegBrutto(form))}
        </p>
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
  /* Breiter als die übrigen Seiten (920 px): die Belege-Tabelle braucht
     rund 1000 px; darunter wird sie zu Karten (siehe .belege-huelle). */
  .bereich {
    max-width: 1080px;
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
  .kopf-knoepfe {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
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

  .leer {
    text-align: center;
    color: var(--text-muted);
    padding: 48px 16px;
    border: 1px dashed var(--rand);
    border-radius: 12px;
  }
  .leer p {
    margin: 0 0 14px;
  }

  table.belege {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  table.belege th,
  table.belege td {
    text-align: left;
    padding: 9px 10px;
    border-bottom: 1px solid var(--flaeche-3);
    vertical-align: top;
  }
  table.belege th {
    color: var(--text-muted);
    font-weight: 600;
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .num {
    width: 60px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .roh-nr {
    color: var(--text-leise);
  }
  .betrag {
    text-align: right;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .zweck {
    color: var(--text-2);
  }
  .mwst {
    font-size: 0.72rem;
    color: var(--text-leise);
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

  /* Schmaleres Fenster (unter ~1250 px): Die Tabelle braucht mit ihren
     neun Spalten rund 1000 px und passt nicht mehr – jede Zeile wird
     zu einer kleinen Karte:
       Nr.     Empfänger      Betrag
       Datum   Zweck          Status
               Kostenstelle   Zahlung
                       📎 bearbeiten löschen
     Die Breite misst der Container (nicht das Fenster), damit es auch
     neben der Seitenleiste stimmt. */
  .belege-huelle {
    container-type: inline-size;
  }
  @container (max-width: 1000px) {
    table.belege,
    table.belege tbody,
    table.belege tfoot {
      display: block;
    }
    table.belege thead {
      display: none;
    }
    table.belege tbody tr {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas:
        "num  empf  betrag"
        "dat  zweck stat"
        ".    ks    zahl"
        "akt  akt   akt";
      column-gap: 16px;
      padding: 10px 2px;
      border-bottom: 1px solid var(--flaeche-3);
    }
    table.belege tbody td {
      padding: 1px 0;
      border: 0;
    }
    table.belege .num {
      grid-area: num;
      width: auto;
    }
    table.belege .datum {
      grid-area: dat;
      color: var(--text-2);
      font-size: 0.85rem;
    }
    table.belege .empf {
      grid-area: empf;
      font-weight: 600;
    }
    table.belege .zweck {
      grid-area: zweck;
    }
    table.belege .ks {
      grid-area: ks;
      font-size: 0.85rem;
    }
    table.belege .betrag {
      grid-area: betrag;
    }
    table.belege .stat {
      grid-area: stat;
      text-align: right;
    }
    table.belege .zahl {
      grid-area: zahl;
      text-align: right;
      font-size: 0.85rem;
      color: var(--text-2);
    }
    table.belege .akt {
      grid-area: akt;
      padding-top: 4px;
      text-align: right;
    }
    table.belege tfoot tr {
      display: flex;
      justify-content: space-between;
      padding: 10px 2px;
    }
    table.belege tfoot td {
      padding: 0;
      border: 0;
    }
    table.belege tfoot .summe-label {
      flex: 1;
      text-align: left;
    }
  }

  .status {
    display: inline-block;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 0.74rem;
    font-weight: 600;
    background: var(--akzent-bg);
    color: var(--akzent-d4);
  }
  .status.s-zugeordnet {
    background: var(--warnung-bg);
    color: var(--warnung-text3);
  }
  .status.s-abgerechnet {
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
    padding: 10px 18px;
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

  /* Dialog */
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
    max-width: 560px;
    box-shadow: 0 12px 40px var(--schatten-lg);
  }
  .dialog h2 {
    font-size: 1.2rem;
    margin: 0 0 16px;
  }
  .dialog h2 .nr {
    color: var(--text-leise);
    font-weight: 500;
    font-size: 0.9rem;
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
  .feld select,
  .feld textarea {
    padding: 8px 10px;
    border: 2px solid var(--rand);
    border-radius: 8px;
    font-family: inherit;
    font-size: 0.9rem;
    color: var(--text);
    background: var(--weiss);
  }
  .feld input:focus,
  .feld select:focus,
  .feld textarea:focus {
    outline: none;
    border-color: var(--akzent);
  }
  .rechen {
    margin: 14px 0 0;
    color: var(--text-muted);
    font-size: 0.84rem;
    font-variant-numeric: tabular-nums;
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

  td.ks {
    color: var(--text-2);
    font-size: 0.84rem;
  }
  .ks-teil {
    color: var(--text-leise);
    font-size: 0.78rem;
  }

  /* Kostenstelle im Formular */
  .ks-zeile {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 2px;
  }
  .ks-zeile button.leise {
    padding: 2px 0;
  }
  .ks-hinweis {
    color: var(--text-leise);
    font-size: 0.78rem;
  }
  .ks-neu {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
  }
  .ks-neu select {
    flex: 0 0 auto;
    max-width: 45%;
  }
  .ks-neu input {
    flex: 1 1 160px;
  }
  button.zweit.schmal {
    padding: 7px 12px;
    font-size: 0.85rem;
  }

  /* Datei-Panel */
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
