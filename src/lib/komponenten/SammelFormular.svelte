<script>
  // Sammel-Formular: die typischen Antragsfragen, EINMAL pro Projekt
  // beantwortet. Tresor-Inhalt (Projektbeschriebe sind sensibel).
  // Aus diesen Antworten entstehen pro Foerderung antworten.json
  // und die Word-Datei.
  import { melden } from "$lib/frage.js";
  import { FORMULAR_FELDER } from "$lib/antrag";
  import { zeitraumLesen, zeitraumText } from "$lib/uebergabe";
  import { BAUSTEIN_FELDER } from "$lib/bausteine";
  import { aenderungenAnwenden } from "$lib/cryptpadBruecke";
  import CryptpadBruecke from "./CryptpadBruecke.svelte";
  import TeilBand from "./TeilBand.svelte";
  import { ungespeichertMelden } from "$lib/ungespeichert";

  // `oben`: optionaler Bereich über dem Formular (Zusammenarbeit:
  // Arbeitsdokumente + geteilter Ablageort), von +page.svelte gefüllt.
  // `cryptpad`: Hin-/Rückweg zu CryptPad über die Zwischenablage (siehe
  // CryptpadBruecke.svelte); null = Knöpfe ausblenden.
  // `bausteine`: Teile des Projekts (im Kostenplan angelegt); hier bekommen
  // sie ihre Texte. `speichern(formular, texte)` mit texte = { [id]: {...} }.
  // `teil`: im Projektmenü gewählter Teil (oder null). Dann stehen nur seine
  // Texte offen; die Projekttexte gelten für alle Teile und sind zugeklappt.
  // Gespeichert wird trotzdem immer alles.
  let {
    formular,
    speichern,
    wordErzeugen = null,
    oben = null,
    cryptpad = null,
    bausteine = [],
    teil = null,
    ausgabeName = "",
    ganzeAusgabe = null,
  } = $props();
  let projekttexteOffen = $state(false);
  // Welche Teile mit ihren Texten zu sehen sind.
  let sichtbareTeile = $derived(teil ? bausteine.filter((b) => b.id === teil.id) : bausteine);

  let kopie = $state(structuredClone($state.snapshot(formular)));
  // Aeltere Projekte kennen die Liste der eigenen Felder evtl. noch nicht.
  if (!Array.isArray(kopie._eigeneFelder)) kopie._eigeneFelder = [];

  // Zeitraum: ausgewählte Daten (von/bis) + der Text, wie er im Antrag
  // steht. Papierkram und Dispo lesen die Daten (uebergabe.js zeitraumDaten).
  // Der Text füllt sich aus den Daten, solange er leer ist oder noch der
  // automatisch gebildete ist – eigene Worte („Proben ab Januar …“) werden
  // nie überschrieben.
  /** @param {"zeitraumVon" | "zeitraumBis"} feld @param {string} wert */
  function datumSetzen(feld, wert) {
    const vorher = zeitraumText(kopie.zeitraumVon, kopie.zeitraumBis);
    kopie[feld] = wert;
    const text = String(kopie.zeitraum ?? "").trim();
    if (!text || text === vorher) kopie.zeitraum = zeitraumText(kopie.zeitraumVon, kopie.zeitraumBis);
  }
  const ausText = $derived(zeitraumLesen(kopie.zeitraum));
  const datenGesetzt = $derived(!!(kopie.zeitraumVon || kopie.zeitraumBis));
  // Der Text nennt einen ANDEREN Zeitraum (von UND bis) als die
  // ausgewählten Daten (z. B. nach dem Zurückholen aus CryptPad) – dann
  // Hinweis mit Knopf. Ein einzelnes Datum im Text („Premiere am …“) ist
  // meist ein Ereignis, kein Zeitraum: dafür kein Hinweis.
  const textWeichtAb = $derived(
    datenGesetzt && !!ausText.von && !!ausText.bis &&
      (ausText.von !== (kopie.zeitraumVon || null) || ausText.bis !== (kopie.zeitraumBis || null)),
  );
  const endeVorAnfang = $derived(!!(kopie.zeitraumVon && kopie.zeitraumBis && kopie.zeitraumBis < kopie.zeitraumVon));
  function datenAusText() {
    kopie.zeitraumVon = ausText.von ?? "";
    kopie.zeitraumBis = ausText.bis ?? "";
  }
  let einmalGespeichert = $state(false);
  let beschaeftigt = $state(false);
  let wordBeschaeftigt = $state(false);
  let wordErstellt = $state(false);

  // Texte je Baustein; leere Felder als "" für die Eingabe.
  function texteAus(liste) {
    return Object.fromEntries(
      (liste ?? []).map((b) => [b.id, Object.fromEntries(BAUSTEIN_FELDER.map(([key]) => [key, b[key] ?? ""]))])
    );
  }
  let texte = $state(texteAus($state.snapshot(bausteine)));
  // Inzwischen dazugekommene Teile (z. B. im Projektmenü) bekommen leere Felder.
  $effect(() => {
    for (const b of bausteine ?? []) {
      if (!texte[b.id]) texte[b.id] = texteAus([$state.snapshot(b)])[b.id];
    }
  });

  let veraendert = $derived(
    JSON.stringify($state.snapshot(kopie)) !==
      JSON.stringify($state.snapshot(formular)) ||
      JSON.stringify($state.snapshot(texte)) !== JSON.stringify(texteAus($state.snapshot(bausteine)))
  );
  // Vor einem Reiter-/Projektwechsel nachfragen statt still zu verwerfen.
  $effect(() => {
    ungespeichertMelden("formular", "im Projekttext", veraendert);
    return () => ungespeichertMelden("formular", "", false);
  });

  async function speichernKlick() {
    beschaeftigt = true;
    try {
      await speichern(structuredClone($state.snapshot(kopie)), structuredClone($state.snapshot(texte)));
      einmalGespeichert = true;
    } finally {
      beschaeftigt = false;
    }
  }

  // Erzeugt das Word im Projektordner aus dem, was gerade auf dem
  // Bildschirm steht (auch ungespeicherte Änderungen).
  async function wordKlick() {
    if (!wordErzeugen) return;
    wordBeschaeftigt = true;
    try {
      await wordErzeugen(structuredClone($state.snapshot(kopie)));
      wordErstellt = true;
    } catch (e) {
      melden("Das Word-Dokument konnte nicht erstellt werden.\n" + e);
    } finally {
      wordBeschaeftigt = false;
    }
  }

  // --- Eigene (benutzerdefinierte) Felder ---
  function neueId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function feldHinzufuegen() {
    kopie._eigeneFelder = [
      ...kopie._eigeneFelder,
      { id: neueId(), beschriftung: "", typ: "input", wert: "" },
    ];
  }
  function feldEntfernen(id) {
    kopie._eigeneFelder = kopie._eigeneFelder.filter((f) => f.id !== id);
  }
</script>

<div class="bereich">
  {#if teil}
    <TeilBand {teil} {ausgabeName} {ganzeAusgabe} />
  {/if}
  {#if oben}{@render oben()}{/if}
  <div class="kopfzeile">
    <div>
      <h2>Projekttext</h2>
      <p class="untertitel">
        Beantworte die typischen Antragsfragen einmal für dieses Projekt –
        alle Anträge greifen darauf zurück.
        Mit <strong>Speichern</strong> bleibt alles verschlüsselt im Tresor.
        Mit <strong>Word erstellen</strong> legst du diese Projektangaben
        als Word-Datei in den Projektordner – ohne Stammdaten und ohne
        Kostenplan.
      </p>
    </div>
    <div class="speichern-bereich">
      {#if !veraendert && einmalGespeichert}
        <span class="ok">✓ verschlüsselt gespeichert</span>
      {/if}
      <button disabled={!veraendert || beschaeftigt} onclick={speichernKlick}>
        {beschaeftigt ? "Speichert …" : "Speichern"}
      </button>
      {#if wordErzeugen}
        <button class="word" disabled={wordBeschaeftigt} onclick={wordKlick}>
          {wordBeschaeftigt
            ? "Erstellt …"
            : wordErstellt
              ? "✓ Word erstellt – neu erstellen"
              : "📄 Word erstellen"}
        </button>
      {/if}
      {#if cryptpad}
        <CryptpadBruecke
          aktuell={() => $state.snapshot(kopie)}
          uebernehmen={(aenderungen) => aenderungenAnwenden(kopie, aenderungen)}
          {cryptpad}
        />
      {/if}
    </div>
  </div>

  <div class="karte">
    {#if teil}
      <button
        type="button"
        class="projekttexte-knopf"
        aria-expanded={projekttexteOffen}
        onclick={() => (projekttexteOffen = !projekttexteOffen)}
      >
        <span class="pfeil-klein" aria-hidden="true">{projekttexteOffen ? "▾" : "▸"}</span>
        <strong>Projekttexte der Ausgabe</strong>
        <span class="leise">· Titel, Beschreibung, Ziele, eigene Felder … gelten für alle Teile</span>
      </button>
    {/if}
    {#if !teil || projekttexteOffen}
    {#each FORMULAR_FELDER as [key, beschriftung, typ] (key)}
      {#if key === "zeitraum"}
        <div class="zeitraum" role="group" aria-labelledby="zeitraum-titel">
          <span class="feld-titel" id="zeitraum-titel">{beschriftung}</span>
          <div class="zeitraum-daten">
            <div>
              <label for="feld-zeitraum-von">von</label>
              <input
                id="feld-zeitraum-von"
                type="date"
                value={kopie.zeitraumVon ?? ""}
                oninput={(e) => datumSetzen("zeitraumVon", e.currentTarget.value)}
              />
            </div>
            <div>
              <label for="feld-zeitraum-bis">bis</label>
              <input
                id="feld-zeitraum-bis"
                type="date"
                min={kopie.zeitraumVon || undefined}
                value={kopie.zeitraumBis ?? ""}
                oninput={(e) => datumSetzen("zeitraumBis", e.currentTarget.value)}
              />
            </div>
          </div>
          <label for="feld-zeitraum">So steht der Zeitraum im Antrag</label>
          <input id="feld-zeitraum" type="text" bind:value={kopie.zeitraum} />
          {#if endeVorAnfang}
            <p class="zeitraum-hinweis warnung" role="alert">Das Ende liegt vor dem Anfang – bitte prüfen.</p>
          {:else if textWeichtAb}
            <p class="zeitraum-hinweis">
              Der Text nennt andere Daten ({zeitraumText(ausText.von, ausText.bis)}) als oben ausgewählt.
              <button type="button" class="text-knopf" onclick={datenAusText}>Daten aus dem Text übernehmen</button>
            </p>
          {:else if !datenGesetzt && ausText.von}
            <p class="zeitraum-hinweis">
              <button type="button" class="text-knopf" onclick={datenAusText}>
                Daten aus dem Text übernehmen ({zeitraumText(ausText.von, ausText.bis)})
              </button>
            </p>
          {/if}
        </div>
      {:else}
      <label for={"feld-" + key}>{beschriftung}</label>
      {#if typ === "textarea"}
        <textarea
          id={"feld-" + key}
          rows={key === "beschreibung" ? 8 : 4}
          bind:value={kopie[key]}
        ></textarea>
      {:else}
        <input id={"feld-" + key} type="text" bind:value={kopie[key]} />
      {/if}
      {/if}
    {/each}
    {/if}

    {#if sichtbareTeile.length}
      <div class="eigene-felder" class:teil-allein={!!teil}>
        {#if teil}
          <div class="eigene-titel">Texte zu „{teil.name}“</div>
          <p class="eigene-hinweis">
            Sie erscheinen im Antrags-PDF beim Teil „{teil.name}“. Die Texte der
            anderen Teile siehst du in der ganzen Ausgabe. Leere Felder erscheinen nirgends.
          </p>
        {:else}
          <div class="eigene-titel">Teile des Projekts</div>
          <p class="eigene-hinweis">
            Neue Teile legst du im Kostenplan oder im Projektmenü an. Ein Antrag über das ganze
            Projekt zeigt im PDF alle Teile mit Text, ein Antrag über einzelne Teile nur
            diese. Leere Felder erscheinen nirgends.
          </p>
        {/if}
        {#each sichtbareTeile as baustein (baustein.id)}
          {#if texte[baustein.id]}
            <div class="baustein-texte">
              {#if !teil}<div class="baustein-name">{baustein.name}</div>{/if}
              {#each BAUSTEIN_FELDER as [key, beschriftung, typ] (key)}
                <label for={`baustein-${baustein.id}-${key}`}>{beschriftung}</label>
                {#if typ === "textarea"}
                  <textarea id={`baustein-${baustein.id}-${key}`} rows="3" bind:value={texte[baustein.id][key]}></textarea>
                {:else}
                  <input id={`baustein-${baustein.id}-${key}`} type="text" bind:value={texte[baustein.id][key]} />
                {/if}
              {/each}
            </div>
          {/if}
        {/each}
      </div>
    {/if}

    {#if !teil || projekttexteOffen}
    <div class="eigene-felder">
      <div class="eigene-titel">Eigene Felder</div>
      <p class="eigene-hinweis">
        Zusätzliche Felder für dieses Projekt. Der Feldname wird im Word/PDF
        zur Überschrift.
      </p>
      {#each kopie._eigeneFelder as feld (feld.id)}
        <div class="eigen-feld">
          <div class="eigen-kopf">
            <input
              class="eigen-name"
              type="text"
              placeholder="Feldname (z. B. „Barrierefreiheit“)"
              aria-label="Feldname"
              bind:value={feld.beschriftung}
            />
            <div class="typ-wahl" role="group" aria-label="Feldtyp">
              <button type="button" class:aktiv={feld.typ === "input"} onclick={() => (feld.typ = "input")}>
                Kurz
              </button>
              <button type="button" class:aktiv={feld.typ === "textarea"} onclick={() => (feld.typ = "textarea")}>
                Lang
              </button>
            </div>
            <button
              type="button"
              class="feld-weg"
              title="Feld entfernen"
              aria-label="Feld entfernen"
              onclick={() => feldEntfernen(feld.id)}
            >🗑</button>
          </div>
          {#if feld.typ === "textarea"}
            <textarea rows="4" aria-label="Inhalt" bind:value={feld.wert}></textarea>
          {:else}
            <input type="text" aria-label="Inhalt" bind:value={feld.wert} />
          {/if}
        </div>
      {/each}
      <button type="button" class="feld-neu" onclick={feldHinzufuegen}>
        + Eigenes Feld hinzufügen
      </button>
    </div>
    {/if}
  </div>
</div>

<style>
  .bereich {
    max-width: 760px;
    margin: 0 auto;
    padding: 32px 24px 64px;
  }

  .kopfzeile {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 24px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 1.35rem;
    font-weight: 600;
  }
  .untertitel {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.9rem;
    max-width: 460px;
    line-height: 1.5;
  }

  .speichern-bereich {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 10px 14px;
  }
  .ok {
    color: var(--erfolg-text);
    font-size: 0.88rem;
    font-weight: 600;
  }

  button {
    padding: 10px 22px;
    font-size: 0.95rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  button:disabled {
    background: var(--grau-3);
    cursor: default;
  }

  /* Word-Knopf: zweitrangig (weiß), gleiche Höhe wie Speichern */
  button.word {
    padding: 8px 20px;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
  }
  button.word:hover:not(:disabled) {
    background: var(--warnung-bg2);
    border-color: var(--warnung);
  }
  button.word:disabled {
    color: var(--text-leise);
    background: var(--flaeche-2);
    border-color: var(--rand);
  }

  .karte {
    background: var(--weiss);
    border-radius: 12px;
    box-shadow: 0 1px 3px var(--schatten-sm);
    padding: 32px;
  }

  label {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 18px 0 5px;
  }
  label:first-of-type {
    margin-top: 0;
  }

  input,
  textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 9px 12px;
    font-size: 0.95rem;
    font-family: inherit;
    line-height: 1.5;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
    transition: border-color 0.15s, background 0.15s;
    resize: vertical;
  }
  input:focus,
  textarea:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }

  /* --- Zeitraum: Daten auswählen + Text --- */
  .feld-titel {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 18px 0 5px;
  }
  .zeitraum-daten {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  .zeitraum-daten > div {
    flex: 1 1 160px;
  }
  .zeitraum-daten label {
    margin: 0 0 4px;
    font-weight: 500;
  }
  .zeitraum > label {
    margin-top: 12px;
  }
  .zeitraum-hinweis {
    margin: 6px 0 0;
    font-size: 0.85rem;
    color: var(--text-2);
  }
  .zeitraum-hinweis.warnung {
    color: var(--gefahr-text);
  }
  .text-knopf {
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: var(--text);
    text-decoration: underline;
    cursor: pointer;
  }

  /* --- Eigene Felder --- */
  .eigene-felder {
    margin-top: 30px;
    padding-top: 22px;
    border-top: 1px solid var(--rand);
  }
  .eigene-titel {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin-bottom: 3px;
  }
  .eigene-hinweis {
    margin: 0;
    font-size: 0.82rem;
    color: var(--text-leise);
    line-height: 1.5;
  }
  /* Teil-Ansicht: zugeklappte Projekttexte und der Teil direkt darunter. */
  .projekttexte-knopf {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 2px 8px;
    width: 100%;
    margin: 0;
    padding: 10px 12px;
    font-size: 0.9rem;
    font-weight: 400;
    text-align: left;
    color: var(--text);
    background: none;
    border: 1px solid var(--rand);
    border-radius: var(--radius);
  }
  .projekttexte-knopf:hover:not(:disabled) {
    background: var(--flaeche-2);
  }
  .projekttexte-knopf strong {
    font-weight: 600;
  }
  .projekttexte-knopf .leise {
    color: var(--text-muted);
  }
  .projekttexte-knopf[aria-expanded="true"] {
    margin-bottom: 8px;
  }
  .pfeil-klein {
    display: inline-block;
    width: 1em;
    color: var(--text-muted);
  }
  .eigene-felder.teil-allein .baustein-texte {
    margin-top: 10px;
  }
  .baustein-texte {
    margin-top: 18px;
    padding: 14px 16px 16px;
    background: var(--flaeche);
    border-radius: 10px;
  }
  .baustein-name {
    font-weight: 600;
    margin-bottom: 4px;
  }
  .baustein-texte label {
    margin-top: 10px;
  }
  .baustein-texte input,
  .baustein-texte textarea {
    background: var(--weiss);
  }
  .eigen-feld {
    margin-top: 16px;
  }
  .eigen-kopf {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 5px;
    flex-wrap: wrap;
  }
  .eigen-name {
    flex: 1 1 180px;
    width: auto;
    margin: 0;
    font-weight: 600;
  }
  .typ-wahl {
    display: inline-flex;
    flex: 0 0 auto;
    background: var(--flaeche-2);
    border: 1px solid var(--rand);
    border-radius: 8px;
    padding: 2px;
  }
  .typ-wahl button {
    padding: 5px 12px;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    background: transparent;
    border: none;
    border-radius: 6px;
  }
  .typ-wahl button.aktiv {
    color: var(--auf-farbe);
    background: var(--akzent);
  }
  .typ-wahl button:hover:not(.aktiv) {
    color: var(--text);
    background: transparent;
  }
  .feld-weg {
    flex: 0 0 auto;
    padding: 6px 9px;
    font-size: 0.95rem;
    color: var(--gefahr-text);
    background: transparent;
    border: 2px solid var(--rand);
    border-radius: 8px;
    line-height: 1;
  }
  .feld-weg:hover:not(:disabled) {
    color: var(--gefahr-text);
    border-color: var(--gefahr);
    background: var(--gefahr-bg);
  }
  .feld-neu {
    margin-top: 16px;
    padding: 8px 16px;
    font-size: 0.9rem;
    color: var(--akzent-text);
    background: var(--akzent-bg);
    border: 1px dashed var(--akzent-rand);
    border-radius: 8px;
  }
  .feld-neu:hover:not(:disabled) {
    color: var(--akzent-text);
    background: var(--akzent-bg2);
    border-color: var(--akzent);
  }
</style>
