<script>
  // Abschnitt „Projekte aus Antrag 3000“ auf der Seite Zeiträume (D5-5).
  //
  // Zeigt, was Antrag 3000 zuletzt geschickt hat (antragEingang.js):
  // - Hinweise zu verknüpften Zeiträumen: Titel oder Daten haben sich in
  //   Antrag 3000 geändert („Übernehmen“ / „So lassen“) oder das Projekt ist
  //   dort archiviert bzw. gelöscht („Verknüpfung lösen“). Nie automatisch.
  // - Projekte, die noch keinen Zeitraum haben: „Übernehmen …“ öffnet die
  //   Vorschau – neuen Zeitraum anlegen ODER einen bestehenden verknüpfen.
  //   Ort und Beteiligte stehen dort nur als Hinweis (Entscheidung 4A).
  //
  // Strg+Z: Übernehmen, „So lassen“ und Lösen sind Planen (im Verlauf).
  // Ausblenden ist eine Anzeige-Einstellung (nicht im Verlauf).
  import Dialog from "./Dialog.svelte";
  import * as ae from "./antragEingang.js";
  import { tick } from "svelte";
  import { datumDeutsch } from "./bestand.js";

  let { daten, aendern } = $props();

  let eingang = $derived(ae.eingangVon(daten));
  let hinweise = $derived(ae.hinweise(daten));
  let offen = $derived(ae.offeneProjekte(daten));
  let mitAusgeblendeten = $state(false);
  let ausgeblendet = $derived(mitAusgeblendeten ? ae.offeneProjekte(daten, { mitAusgeblendeten: true }).filter((p) => !offen.includes(p)) : []);
  let ausgeblendetZahl = $derived(ae.ausgeblendetZahl(daten));
  let produktionen = $derived((daten.produktionen ?? []).filter((p) => !p.archiviert));
  let fehler = $state("");
  let ueberschrift = $state(null);

  // Vorschau
  let projekt = $state(null);
  let w = $state(null);
  let ff = $state({});
  let verknuepfbar = $derived(ae.verknuepfbar(daten));

  const zeitraumText = (p) => (p.von || p.bis ? `${p.von ? datumDeutsch(p.von) : "…"} – ${p.bis ? datumDeutsch(p.bis) : "…"}` : p.zeitraum_text || "ohne Zeitraum");

  // Nach dem Klick verschwindet der Knopf meist (Hinweis erledigt, Projekt
  // ausgeblendet). Damit Tastatur und Vorleseprogramm nicht im Nichts landen,
  // geht der Fokus auf die Überschrift des Abschnitts.
  async function tun(fn, planen = true) {
    fehler = "";
    try {
      await aendern(fn, { verlauf: planen });
      await tick();
      ueberschrift?.focus();
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }

  function vorschau(p) {
    fehler = "";
    ff = {};
    projekt = p;
    w = ae.vorschlag(daten, p);
  }
  const zu = () => {
    projekt = null;
    w = null;
  };

  async function uebernehmen() {
    const id = projekt.id;
    let fehlerNeu = {};
    await aendern((d) => {
      const p = ae.eingangVon(d)?.projekte.find((x) => x.id === id);
      if (!p) throw new Error("Dieses Projekt ist inzwischen nicht mehr in Antrag 3000.");
      const r = ae.uebernehmen(d, p, $state.snapshot(w));
      fehlerNeu = r.fehler;
      if (Object.keys(r.fehler).length) throw new Error(r.fehler.allgemein ?? "Bitte die markierten Angaben prüfen.");
      return r.daten;
    }).finally(() => (ff = fehlerNeu));
    zu();
    await tick();
    ueberschrift?.focus();
  }
</script>

{#if eingang && (eingang.projekte.length || hinweise.length)}
  <section class="antrag" aria-labelledby="zr-antrag">
    <h2 id="zr-antrag" tabindex="-1" bind:this={ueberschrift}>Projekte aus Antrag 3000</h2>

    {#if hinweise.length}
      <ul class="liste">
        {#each hinweise as h (h.zeitraum.id)}
          <li class="eintrag geaendert">
            {#if h.art === "fehlt"}
              <p>
                <b>{h.zeitraum.name}</b>: Das verknüpfte Projekt{h.zeitraum.antrag.name ? ` „${h.zeitraum.antrag.name}“` : ""} ist in Antrag 3000 archiviert oder gelöscht. Der Zeitraum bleibt, wie er ist.
              </p>
              <div class="zeile">
                <button class="knopf-2" onclick={() => tun((d) => ae.verknuepfungLoesen(d, h.zeitraum.id))}>Verknüpfung lösen<span class="nur-vorleser"> – {h.zeitraum.name}</span></button>
              </div>
            {:else}
              <p><b>{h.zeitraum.name}</b>: In Antrag 3000 geändert</p>
              <ul class="felder">
                {#each h.felder as f (f.feld)}
                  <li>{ae.FELD_TEXT[f.feld]}: {ae.feldWert(f.feld, f.alt)} → <b>{ae.feldWert(f.feld, f.neu)}</b></li>
                {/each}
              </ul>
              <div class="zeile">
                <button class="knopf-2" onclick={() => tun((d) => ae.aenderungUebernehmen(d, h.zeitraum.id))}>Übernehmen<span class="nur-vorleser"> – Änderung an {h.zeitraum.name}</span></button>
                <button class="knopf-2" onclick={() => tun((d) => ae.soLassen(d, h.zeitraum.id))}>So lassen<span class="nur-vorleser"> – {h.zeitraum.name}</span></button>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if offen.length}
      <p class="leise klein">Noch nicht in Dispo. „Übernehmen“ legt einen Zeitraum an oder verknüpft einen bestehenden.</p>
      <ul class="liste">
        {#each offen as p (p.id)}
          <li class="eintrag">
            <div>
              <b>{ae.anzeigeTitel(p)}</b>
              <span class="leise klein">{zeitraumText(p)}</span>
            </div>
            <div class="zeile">
              <button class="knopf" onclick={() => vorschau(p)}>Übernehmen …<span class="nur-vorleser"> – {ae.anzeigeTitel(p)}</span></button>
              <button class="knopf-2" onclick={() => tun((d) => ae.ausblenden(d, p.id), false)}>Ausblenden<span class="nur-vorleser"> – {ae.anzeigeTitel(p)}</span></button>
            </div>
          </li>
        {/each}
      </ul>
    {:else if !hinweise.length}
      <p class="leise klein">Alle Projekte aus Antrag 3000 sind in Dispo.</p>
    {/if}

    {#if ausgeblendetZahl}
      <label class="archiv-schalter"><input type="checkbox" bind:checked={mitAusgeblendeten} /> Ausgeblendete Projekte zeigen ({ausgeblendetZahl})</label>
      {#if ausgeblendet.length}
        <ul class="liste">
          {#each ausgeblendet as p (p.id)}
            <li class="eintrag aus">
              <div><b>{ae.anzeigeTitel(p)}</b> <span class="leise klein">{zeitraumText(p)}</span></div>
              <button class="knopf-2" onclick={() => tun((d) => ae.ausblenden(d, p.id, false), false)}>Wieder zeigen<span class="nur-vorleser"> – {ae.anzeigeTitel(p)}</span></button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}

    {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  </section>
{/if}

{#if projekt && w}
  <Dialog titel="Projekt aus Antrag 3000 übernehmen" speichern={uebernehmen} schliessen={zu} knopf={w.modus === "neu" ? "Zeitraum anlegen" : "Verknüpfen"}>
    <p class="klein"><b>{ae.anzeigeTitel(projekt)}</b>{projekt.titel && projekt.name && projekt.titel !== projekt.name ? ` (Projekt „${projekt.name}“)` : ""}</p>
    {#if projekt.zeitraum_text || projekt.ort_text || projekt.beteiligte_text}
      <div class="hinweis">
        <p class="klein">So steht es in Antrag 3000 – nur zur Info, Dispo legt daraus nichts an:</p>
        <dl>
          {#if projekt.zeitraum_text}<dt>Zeitraum</dt><dd>{projekt.zeitraum_text}</dd>{/if}
          {#if projekt.ort_text}<dt>Ort</dt><dd>{projekt.ort_text}</dd>{/if}
          {#if projekt.beteiligte_text}<dt>Beteiligte</dt><dd>{projekt.beteiligte_text}</dd>{/if}
        </dl>
      </div>
    {/if}

    {#if verknuepfbar.length}
      <fieldset class="feld">
        <legend>Was soll Dispo tun?</legend>
        <div class="haken-liste">
          <label><input type="radio" name="ap-modus" value="neu" bind:group={w.modus} /> Neuen Zeitraum anlegen</label>
          <label><input type="radio" name="ap-modus" value="verknuepfen" bind:group={w.modus} /> Mit bestehendem Zeitraum verknüpfen</label>
        </div>
      </fieldset>
    {/if}

    {#if w.modus === "neu"}
      <div class="feld">
        <label for="ap-name">Name des Zeitraums</label>
        <input id="ap-name" bind:value={w.name} autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "ap-name-f" : undefined} />
        {#if ff.name}<p class="fehlertext" id="ap-name-f">{ff.name}</p>{/if}
      </div>
      <div class="zwei">
        <div class="feld">
          <label for="ap-von">Von</label>
          <input id="ap-von" type="date" bind:value={w.von} aria-invalid={!!ff.von} aria-describedby={ff.von ? "ap-von-f" : undefined} />
          {#if ff.von}<p class="fehlertext" id="ap-von-f">{ff.von}</p>{/if}
        </div>
        <div class="feld">
          <label for="ap-bis">Bis</label>
          <input id="ap-bis" type="date" bind:value={w.bis} aria-invalid={!!ff.bis} aria-describedby={ff.bis ? "ap-bis-f" : undefined} />
          {#if ff.bis}<p class="fehlertext" id="ap-bis-f">{ff.bis}</p>{/if}
        </div>
      </div>
      {#if !projekt.von || !projekt.bis}<p class="leise klein">In Antrag 3000 ist kein vollständiger Zeitraum ausgewählt – bitte hier Anfang und Ende wählen.</p>{/if}
      <p class="leise klein">Art: Projekt (später im Zeitraum änderbar).</p>
    {:else}
      <div class="feld">
        <label for="ap-zeitraum">Zeitraum</label>
        <select id="ap-zeitraum" bind:value={w.zeitraum_id} aria-invalid={!!ff.zeitraum_id} aria-describedby={ff.zeitraum_id ? "ap-zeitraum-f" : "ap-zeitraum-h"}>
          {#each verknuepfbar as z (z.id)}<option value={z.id}>{z.name} ({datumDeutsch(z.von)} – {datumDeutsch(z.bis)})</option>{/each}
        </select>
        {#if ff.zeitraum_id}<p class="fehlertext" id="ap-zeitraum-f">{ff.zeitraum_id}</p>{/if}
        <p class="leise klein" id="ap-zeitraum-h">Name und Daten des Zeitraums bleiben, wie sie in Dispo sind.</p>
      </div>
    {/if}

    <fieldset class="feld">
      <legend>Welche Produktionen gehören dazu?</legend>
      {#if produktionen.length}
        <div class="haken-liste">
          {#each produktionen as p (p.id)}
            <label><input type="checkbox" value={p.id} bind:group={w.produktionen} /> {p.titel}</label>
          {/each}
        </div>
        <p class="leise klein">Später zählt Dispo die Termine dieser Produktionen im Zeitraum (z. B. für den Sachbericht).</p>
      {:else}
        <p class="leise klein">Noch keine Produktion angelegt – du kannst sie später im Zeitraum wählen.</p>
      {/if}
    </fieldset>
  </Dialog>
{/if}

<style>
  .antrag{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px;margin-bottom:18px}
  .antrag h2{margin:0 0 8px;font-size:var(--fs-md)}
  .antrag h2:focus{outline:none}
  .liste{list-style:none;margin:0 0 10px;padding:0;display:flex;flex-direction:column;gap:8px}
  .eintrag{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;border-top:1px solid var(--n-flaeche-3);padding-top:8px}
  .eintrag p{margin:0}
  .eintrag.geaendert{flex-direction:column;align-items:flex-start;background:var(--marke-beere-tint);border:0;border-radius:var(--radius);padding:10px 12px}
  .eintrag div{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px}
  .felder{margin:0;padding-left:18px;font-size:var(--fs-sm)}
  .zeile{display:flex;flex-wrap:wrap;gap:8px}
  .hinweis p{margin:0 0 6px}
  dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:0;font-size:var(--fs-sm)}
  dt{font-weight:600}
  dd{margin:0;white-space:pre-line;overflow-wrap:anywhere}
</style>
