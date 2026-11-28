<script>
  // Fenster "Termin bearbeiten" (Vorlage: UI-Entwurf, Bildschirm 3).
  //
  // - Beteiligte werden gewählt, nicht getippt: ganze Besetzung, Gruppe,
  //   Abteilung oder einzelne Personen. Darunter steht, wer das gerade ist.
  // - Warnungen (Doppelbelegung, Ruhezeit …) kommen erst in Etappe D1e.
  // - Datenstufen: Der Hinweis für Mitwirkende wird später (D3) im Web-Link
  //   gezeigt; die interne Notiz bleibt immer nur auf diesem Computer.
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";

  let { daten, termin, neu, aendern, schliessen } = $props();

  // Arbeitskopie: Änderungen zählen erst nach "Speichern".
  let entwurf = $state(JSON.parse(JSON.stringify(termin)));
  let ff = $state({});

  let produktionen = $derived(b.sichtbar(daten.produktionen.filter((p) => !p.archiviert || p.id === entwurf.produktion_id), true, "titel"));
  let raeume = $derived(t.raumAuswahl(daten, entwurf.raum_id));
  let auswahl = $derived(t.beteiligteAuswahl(daten, entwurf.produktion_id, entwurf.beteiligte));
  let aufgeloest = $derived(t.beteiligteAufloesen(daten, entwurf.beteiligte));
  let nacht = $derived(t.ueberNacht(entwurf));

  // Bei einem NEUEN Termin ohne Beteiligte: mit der Produktion gleich ihre
  // ganze Besetzung vorschlagen (sichtbar und mit ✕ entfernbar).
  function produktionGewaehlt() {
    if (neu && entwurf.produktion_id && !entwurf.beteiligte.length) {
      entwurf.beteiligte.push({ typ: "besetzung", produktion_id: entwurf.produktion_id });
    }
  }

  let hinzu = $state("");
  function hinzufuegen() {
    for (const g of auswahl) {
      const o = g.optionen.find((x) => x.schluessel === hinzu);
      if (o) entwurf.beteiligte.push(o.eintrag);
    }
    hinzu = "";
  }

  async function speichern() {
    const { fehler, wert } = t.terminPruefen($state.snapshot(entwurf), daten);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => t.terminSetzen(d, wert));
    schliessen();
  }
  async function loeschen() {
    await aendern((d) => t.terminLoeschen(d, entwurf.id));
    schliessen();
  }
  const beschr = (feld, id) => (ff[feld] ? id : undefined);
</script>

<Dialog
  titel={neu ? "Neuer Termin" : "Termin bearbeiten"}
  breit
  {speichern}
  {schliessen}
  archiviert={neu ? undefined : false}
  loeschen={neu ? null : loeschen}
  loeschText="Termin löschen …"
  loeschFrage="Diesen Termin löschen? Das lässt sich nicht rückgängig machen."
>
  <fieldset class="feld">
    <legend>Status</legend>
    <div class="haken-liste status">
      {#each t.STATUS as s (s.wert)}
        <label class:an={entwurf.status === s.wert}><input type="radio" name="te-status" value={s.wert} bind:group={entwurf.status} /> {s.text}</label>
      {/each}
    </div>
    <p class="leise klein">
      {#if entwurf.status === "entwurf"}Entwürfe sehen nur die Planenden.{:else if entwurf.status === "fest"}Feste Termine sollen später auch die Mitwirkenden sehen (Web-Link, ab Etappe D3).{:else}Abgesagte Termine bleiben durchgestrichen in der Liste stehen.{/if}
    </p>
  </fieldset>

  <div class="spalten">
    <div>
      <div class="zwei">
        <div class="feld">
          <label for="te-art">Art</label>
          <select id="te-art" bind:value={entwurf.art}>
            {#each t.TERMIN_ARTEN as a (a.wert)}<option value={a.wert}>{a.text}</option>{/each}
          </select>
        </div>
        <div class="feld">
          <label for="te-prod">Produktion</label>
          <select id="te-prod" bind:value={entwurf.produktion_id} onchange={produktionGewaehlt}>
            <option value={null}>– keine –</option>
            {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
          </select>
        </div>
      </div>
      <div class="feld">
        <label for="te-titel">Titel <span class="leise">(freiwillig)</span></label>
        <input id="te-titel" bind:value={entwurf.titel} placeholder={`z. B. ${t.artText(entwurf.art)} Szene 4–6`} autocomplete="off" />
      </div>
      <div class="drei">
        <div class="feld">
          <label for="te-datum">Datum</label>
          <input id="te-datum" type="date" bind:value={entwurf.datum} aria-invalid={!!ff.datum} aria-describedby={beschr("datum", "te-datum-f")} />
          {#if ff.datum}<p class="fehlertext" id="te-datum-f">{ff.datum}</p>{/if}
        </div>
        <div class="feld">
          <label for="te-von">Beginn</label>
          <input id="te-von" type="time" bind:value={entwurf.von} aria-invalid={!!ff.von} aria-describedby={beschr("von", "te-von-f")} />
          {#if ff.von}<p class="fehlertext" id="te-von-f">{ff.von}</p>{/if}
        </div>
        <div class="feld">
          <label for="te-bis">Ende</label>
          <input id="te-bis" type="time" bind:value={entwurf.bis} aria-invalid={!!ff.bis} aria-describedby={ff.bis ? "te-bis-f" : nacht ? "te-bis-h" : undefined} />
          {#if ff.bis}<p class="fehlertext" id="te-bis-f">{ff.bis}</p>{:else if nacht}<p class="leise klein" id="te-bis-h">endet am Folgetag</p>{/if}
        </div>
      </div>
      <div class="feld">
        <label for="te-raum">Raum</label>
        <select id="te-raum" bind:value={entwurf.raum_id}>
          <option value={null}>– kein Raum –</option>
          {#each raeume as s (s.id)}
            <optgroup label={s.name}>
              {#each s.raeume as r (r.id)}<option value={r.id}>{r.name} · {s.name}{r.archiviert || s.archiviert ? " (archiviert)" : ""}</option>{/each}
            </optgroup>
          {/each}
        </select>
        {#if !raeume.length}<p class="leise klein">Noch keine Räume angelegt (Seite Spielstätten).</p>{/if}
      </div>
    </div>

    <div>
      <fieldset class="feld">
        <legend>Beteiligte</legend>
        {#if entwurf.beteiligte.length}
          <ul class="beteiligte">
            {#each entwurf.beteiligte as e, i (t.beteiligtSchluessel(e))}
              <li>
                <span>{t.beteiligtText(daten, e)}</span>
                <button type="button" class="symbolknopf klein-symbol" aria-label={`${t.beteiligtText(daten, e)} entfernen`} onclick={() => entwurf.beteiligte.splice(i, 1)}>✕</button>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="leise klein">Noch niemand. Wähle unten die Besetzung, eine Gruppe, eine Abteilung oder einzelne Personen.</p>
        {/if}
        {#if auswahl.length}
          <label for="te-hinzu" class="nur-vorleser">Beteiligte hinzufügen</label>
          <select id="te-hinzu" class="eingabe" bind:value={hinzu} onchange={hinzufuegen}>
            <option value="">+ Person oder Gruppe hinzufügen …</option>
            {#each auswahl as g (g.gruppe)}
              <optgroup label={g.gruppe}>
                {#each g.optionen as o (o.schluessel)}<option value={o.schluessel}>{o.text}</option>{/each}
              </optgroup>
            {/each}
          </select>
        {/if}
        <div class="wer" aria-live="polite">
          {#if aufgeloest.personen.length}
            <p><b>Das sind {aufgeloest.personen.length === 1 ? "1 Person" : `${aufgeloest.personen.length} Personen`}:</b> {aufgeloest.personen.map((p) => p.rufname).join(", ")}</p>
          {/if}
          {#if aufgeloest.offen.length}
            <p class="offen">Noch nicht besetzt: {aufgeloest.offen.join(", ")}</p>
          {/if}
        </div>
      </fieldset>
    </div>
  </div>

  <div class="zwei">
    <div class="feld">
      <label for="te-hinweis">Hinweis für Mitwirkende <span class="datenstufe">später im Web-Link</span></label>
      <textarea id="te-hinweis" bind:value={entwurf.hinweis} placeholder="z. B. Bitte Probenkleidung mitbringen."></textarea>
    </div>
    <div class="feld">
      <label for="te-notiz">Interne Notiz <span class="datenstufe">nur dieser Computer</span></label>
      <textarea id="te-notiz" bind:value={entwurf.notiz}></textarea>
    </div>
  </div>
</Dialog>

<style>
  .spalten{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:0 22px}
  .drei{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:0 10px}
  @media (max-width:560px){.drei{grid-template-columns:1fr}}
  .status label{border:1px solid var(--n-muted);border-radius:var(--radius);padding:6px 12px}
  .status label.an{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .klein{margin:6px 0 0}
  .beteiligte{list-style:none;margin:0 0 8px;padding:0;display:flex;flex-direction:column;gap:6px}
  .beteiligte li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 4px 4px 10px;border:1px solid var(--n-rand);border-radius:var(--radius);font-size:var(--fs-sm)}
  .klein-symbol{width:32px;height:32px;font-size:14px;flex:none}
  .wer{font-size:var(--fs-sm);margin-top:8px}
  .wer p{margin:0 0 6px}
  .offen{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:6px 8px}
</style>
