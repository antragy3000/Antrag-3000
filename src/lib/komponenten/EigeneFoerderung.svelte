<script>
  import { alsDialog } from "$lib/dialog.js";
  // Formular für eine selbst recherchierte Förderung. Wird direkt auf
  // die Merkliste gesetzt und liegt verschlüsselt im Projekt.
  // Mit `vorlage` (eine vorhandene eigene Förderung) dient es zum Bearbeiten:
  // Felder sind vorausgefüllt, gespeichert wird über `anlegen` (gleiche id).
  import { eingabeAus } from "$lib/eigeneFoerderung.js";

  let {
    anlegen,
    schliessen,
    vorlage = null,
    // Bearbeiten: Hat man die Einreichfrist auf der Antrags-Seite schon selbst
    // geändert, bleibt sie dort so – darauf weist das Formular hin.
    fristSelbstGeaendert = false,
  } = $props();

  // Startwerte einmalig beim Öffnen übernehmen (danach gehört das Formular
  // dem Nutzer, spätere Änderungen an der Vorlage sollen nichts überschreiben).
  // svelte-ignore state_referenced_locally
  const bearbeiten = !!vorlage;
  // svelte-ignore state_referenced_locally
  const start = eingabeAus(vorlage);

  let name = $state(start.name);
  let foerdergeber = $state(start.foerdergeber);
  let land = $state(start.land);
  let webseite = $state(start.webseite);
  let foerderhoehe = $state(start.foerderhoehe);
  // Max. Anteil am Gesamtbudget (Prozent) + Ausnahme mit Begründung möglich.
  let maxAnteil = $state(start.maxAnteil);
  let anteilAusnahme = $state(start.anteilAusnahme);
  let beschreibung = $state(start.beschreibung);
  // "fristen" = feste Frist · "periodisch" = wiederkehrend (z. B. halbjährlich)
  // · "laufend" = jederzeit einreichbar.
  let zeitpunkt = $state(start.zeitpunkt);
  let frist = $state(start.frist);
  // Einreichung nur über das Online-Formular des Förderers?
  let einreichOnline = $state(start.einreichOnline);
  let einreichUrl = $state(start.einreichUrl);
  // Allgemeiner Frist-Hinweis (z. B. „mind. 3 Monate vor Projektstart").
  let fristHinweis = $state(start.fristHinweis);
  let dokumente = $state([]);
  let neuesDok = $state("");
  let beschaeftigt = $state(false);
  let fehler = $state("");

  function dokHinzufuegen() {
    const t = neuesDok.trim();
    if (!t) return;
    dokumente.push(t);
    neuesDok = "";
  }
  function dokEntfernen(i) {
    dokumente.splice(i, 1);
  }

  async function speichern(event) {
    event.preventDefault();
    if (!name.trim()) return;
    beschaeftigt = true;
    fehler = "";
    try {
      const r = await anlegen({
        name,
        foerdergeber,
        land,
        webseite,
        foerderhoehe,
        beschreibung,
        maxAnteil,
        anteilAusnahme,
        zeitpunkt,
        frist: zeitpunkt === "laufend" ? "" : frist,
        einreichOnline,
        einreichUrl: einreichOnline ? einreichUrl : "",
        fristHinweis,
        dokumente: [...dokumente],
      });
      if (r && r.ok === false) {
        fehler = r.fehler;
        return;
      }
      schliessen();
    } finally {
      beschaeftigt = false;
    }
  }
</script>

<div class="schleier">
  <form use:alsDialog={{ schliessen }} class="dialog" onsubmit={speichern}>
    {#if bearbeiten}
      <h2>Eigene Förderung bearbeiten</h2>
      <p class="untertitel">
        Ändere die Angaben, die du selbst eingetragen hast. Unterlagen, Status,
        Kontakt und deine eigenen Fristen bleiben dabei, wie sie sind.
      </p>
    {:else}
      <h2>Eigene Förderung</h2>
      <p class="untertitel">
        Für selbst recherchierte Förderungen, die nicht in der Datenbank stehen.
        Sie erscheint direkt unter deinen Anträgen.
      </p>
    {/if}

    <label for="ef-name">Name der Förderung *</label>
    <input id="ef-name" type="text" bind:value={name} />

    <label for="ef-geber">Förderer</label>
    <input id="ef-geber" type="text" bind:value={foerdergeber} />

    <div class="zwei">
      <div>
        <label for="ef-land">Land</label>
        <select id="ef-land" bind:value={land}>
          <option value="DE">Deutschland</option>
          <option value="AT">Österreich</option>
          <option value="CH">Schweiz</option>
          <option value="INT">International</option>
          <option value="ANDERES">anderes / unbestimmt</option>
        </select>
      </div>
      <div>
        <label for="ef-hoehe">Förderhöhe (Text)</label>
        <input id="ef-hoehe" type="text" placeholder="z. B. bis 10.000 €" bind:value={foerderhoehe} />
      </div>
    </div>

    <label for="ef-web">Webseite</label>
    <input id="ef-web" type="text" placeholder="https://…" bind:value={webseite} />

    <label for="ef-anteil">Max. Anteil am Gesamtbudget (%)</label>
    <input id="ef-anteil" type="number" min="0" max="100" placeholder="z. B. 50" bind:value={maxAnteil} />
    <label class="check">
      <input type="checkbox" bind:checked={anteilAusnahme} />
      Höherer Anteil mit Begründung möglich
    </label>

    <label class="check">
      <input type="checkbox" bind:checked={einreichOnline} />
      Einreichung nur über das Online-Formular des Förderers
    </label>
    {#if einreichOnline}
      <label for="ef-onlineurl">Adresse des Online-Formulars</label>
      <input id="ef-onlineurl" type="text" placeholder="https://…" bind:value={einreichUrl} />
    {/if}

    <label for="ef-zeitpunkt">Einreichung</label>
    <select id="ef-zeitpunkt" bind:value={zeitpunkt}>
      <option value="fristen">feste Frist</option>
      <option value="periodisch">wiederkehrend (z. B. halbjährlich)</option>
      <option value="laufend">laufend einreichbar (keine feste Frist)</option>
    </select>
    {#if zeitpunkt !== "laufend"}
      <label for="ef-frist">{zeitpunkt === "periodisch" ? "Nächste Frist" : "Einreichfrist"}</label>
      <input id="ef-frist" type="date" bind:value={frist} />
      {#if fristSelbstGeaendert}
        <p class="feld-hinweis">
          Auf der Antrags-Seite hast du die Einreichfrist schon selbst geändert.
          Dort bleibt deine Angabe stehen – ändere sie bei Bedarf unter „Fristen“.
        </p>
      {/if}
    {/if}

    <label for="ef-fristhinweis">Frist-Hinweis (optional)</label>
    <input id="ef-fristhinweis" type="text"
      placeholder={zeitpunkt === "laufend" ? "z. B. mind. 3 Monate vor Projektstart" : "z. B. für das erste Halbjahr"}
      bind:value={fristHinweis} />

    <label for="ef-besch">Kurzbeschreibung</label>
    <textarea id="ef-besch" rows="3" bind:value={beschreibung}></textarea>

    {#if bearbeiten}
      <span class="feldtitel">Benötigte Unterlagen</span>
      <p class="feld-hinweis">
        Die Unterlagen pflegst du auf der Antrags-Seite unter „Unterlagen“ –
        dort mit Status und Datei.
      </p>
    {:else}
    <span class="feldtitel">Benötigte Unterlagen</span>
    {#if dokumente.length}
      <ul class="dok-liste">
        {#each dokumente as d, i (d + i)}
          <li>
            <span>{d}</span>
            <button type="button" class="entfernen" title="Entfernen" aria-label="Entfernen" onclick={() => dokEntfernen(i)}>✕</button>
          </li>
        {/each}
      </ul>
    {/if}
    <div class="dok-add">
      <input
        type="text"
        placeholder="z. B. Projektbeschreibung"
        aria-label="Weitere Unterlage"
        bind:value={neuesDok}
        onkeydown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            dokHinzufuegen();
          }
        }}
      />
      <button type="button" class="dok-knopf" disabled={!neuesDok.trim()} onclick={dokHinzufuegen}>
        + Hinzufügen
      </button>
    </div>
    {/if}

    {#if fehler}<p class="fehler">⚠ {fehler}</p>{/if}

    <div class="knoepfe">
      <button type="button" class="leise" onclick={schliessen}>Abbrechen</button>
      <button type="submit" class="primaer" disabled={!name.trim() || beschaeftigt}>
        {#if bearbeiten}
          {beschaeftigt ? "Wird gespeichert …" : "Speichern"}
        {:else}
          {beschaeftigt ? "Wird angelegt …" : "Anlegen & merken"}
        {/if}
      </button>
    </div>
  </form>
</div>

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
    padding: 32px;
    max-width: 480px;
    width: 100%;
    max-height: 85vh;
    overflow-y: auto;
    box-shadow: 0 12px 40px var(--schatten-lg);
  }
  h2 {
    margin: 0 0 6px;
    font-size: 1.2rem;
  }
  .untertitel {
    margin: 0 0 8px;
    color: var(--text-muted);
    font-size: 0.9rem;
    line-height: 1.5;
  }

  label {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 14px 0 5px;
  }
  label.check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 400;
    color: var(--text-2);
    margin: 16px 0 0;
    cursor: pointer;
  }
  label.check input {
    width: auto;
  }

  input[type="text"],
  input[type="date"],
  input[type="number"],
  select,
  textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 9px 12px;
    font-size: 0.95rem;
    font-family: inherit;
    border: 2px solid var(--rand);
    border-radius: 8px;
    background: var(--flaeche);
  }
  input:focus,
  select:focus,
  textarea:focus {
    outline: none;
    border-color: var(--akzent);
    background: var(--weiss);
  }
  textarea {
    resize: vertical;
    line-height: 1.5;
  }

  .feldtitel {
    display: block;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-muted);
    margin: 14px 0 6px;
  }
  .dok-liste {
    list-style: none;
    margin: 0 0 8px;
    padding: 0;
  }
  .dok-liste li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 0;
    border-bottom: 1px solid var(--flaeche-2b);
    font-size: 0.9rem;
  }
  .dok-add {
    display: flex;
    gap: 8px;
  }
  .dok-add input {
    flex: 1;
  }
  .dok-knopf {
    padding: 9px 14px;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--text);
    background: var(--weiss);
    border: 2px solid var(--rand);
    border-radius: 8px;
    cursor: pointer;
    white-space: nowrap;
  }
  .dok-knopf:hover:not(:disabled) {
    border-color: var(--akzent);
  }
  .dok-knopf:disabled {
    color: var(--text-leise);
    cursor: default;
  }
  .entfernen {
    background: none;
    border: none;
    color: var(--text-leise);
    font-size: 0.9rem;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 6px;
  }
  .entfernen:hover {
    background: var(--gefahr-bg);
    color: var(--gefahr-text);
  }

  .zwei {
    display: flex;
    gap: 12px;
  }
  .zwei > div {
    flex: 1;
    min-width: 0;
  }

  .feld-hinweis {
    margin: 6px 0 0;
    font-size: 0.82rem;
    line-height: 1.45;
    color: var(--text-muted);
  }
  .fehler {
    color: var(--gefahr-text);
    font-weight: 600;
    font-size: 0.9rem;
    margin: 14px 0 0;
  }
  .knoepfe {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 22px;
  }
  .primaer {
    padding: 10px 20px;
    font-size: 0.95rem;
    font-weight: 600;
    font-family: inherit;
    color: var(--auf-farbe);
    background: var(--akzent);
    border: none;
    border-radius: 8px;
    cursor: pointer;
  }
  .primaer:hover:not(:disabled) {
    background: var(--akzent-d);
  }
  .primaer:disabled {
    background: var(--grau-3);
    cursor: default;
  }
  .leise {
    padding: 10px 16px;
    background: none;
    border: none;
    color: var(--text-muted);
    font-size: 0.9rem;
    font-family: inherit;
    cursor: pointer;
  }
  .leise:hover {
    color: var(--text);
    text-decoration: underline;
  }
</style>
