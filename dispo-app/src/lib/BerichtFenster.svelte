<script>
  // Fenster für einen Proben- oder Abendbericht (Etappe D2c).
  // Das Kennzeichen oben sagt, wer es lesen kann: Probenberichte bleiben NUR
  // auf diesem Rechner (Stufe 1), Abendberichte gehen verschlüsselt an die
  // Planungsrechner des Teams (Stufe 2). Wer gefehlt hat, wird ohne Grund
  // vermerkt (Gründe sind laut Konzept besonders geschützt).
  import * as r from "./berichte.js";
  import * as t from "./termine.js";
  import { neueId } from "./bestand.js";
  import Dialog from "./Dialog.svelte";
  import { tick } from "svelte";

  let { daten, termin, aendern, schliessen } = $props();

  const vorhanden = r.berichtFinden(daten, termin.id);
  // Gespeicherte Zahlen (null) fürs Formular als leeres Feld zeigen.
  const leerWennNull = (v) => (v === null || v === undefined ? "" : String(v));
  let entwurf = $state(
    vorhanden
      ? { ...JSON.parse(JSON.stringify(vorhanden)), ...(vorhanden.art === "abend" ? { zuschauer: leerWennNull(vorhanden.zuschauer), rollstuhl: leerWennNull(vorhanden.rollstuhl) } : {}) }
      : r.leerBericht(neueId(), termin),
  );
  let ff = $state({});
  const abend = entwurf.art === "abend";
  const leute = abend ? [] : r.erwartete(daten, termin, vorhanden);

  // "da" | "fehlte" | "spaeter" je Person
  function wieVon(id) {
    return entwurf.abwesend.find((a) => a.person_id === id)?.wie ?? "da";
  }
  function wieSetzen(id, wie) {
    entwurf.abwesend = entwurf.abwesend.filter((a) => a.person_id !== id);
    if (wie !== "da") entwurf.abwesend.push({ person_id: id, wie });
  }

  async function speichern() {
    const { fehler, wert } = r.berichtPruefen($state.snapshot(entwurf), daten, new Date().toISOString());
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => r.berichtSetzen(d, wert));
    schliessen();
  }
  async function loeschen() {
    await aendern((d) => r.berichtLoeschen(d, termin.id));
    schliessen();
  }
  // Neuer Punkt: gleich hineinschreiben können. Entfernt: Fokus auf „+ Punkt“.
  let punktFelder = $state([]);
  let punktKnopf = $state();
  async function punktNeu() {
    entwurf.punkte.push({ id: neueId(), text: "", erledigt: false });
    await tick();
    punktFelder[entwurf.punkte.length - 1]?.focus();
  }
  function punktWeg(i) {
    entwurf.punkte.splice(i, 1);
    punktKnopf?.focus();
  }
  const beschr = (feld, id) => (ff[feld] ? id : undefined);
  const titel = `${r.berichtArtText(entwurf.art)} – ${t.tagText(termin.datum)}`;
</script>

<Dialog
  {titel}
  breit
  {speichern}
  {schliessen}
  archiviert={vorhanden ? false : undefined}
  loeschen={vorhanden ? loeschen : null}
  loeschText="Bericht löschen …"
  loeschFrage="Diesen Bericht löschen? Der Termin bleibt."
>
  <p class="kopf">
    {t.terminTitel(daten, termin)} · geplant {t.zeitText(termin)}{#if t.raumText(daten, termin.raum_id)}{" · "}{t.raumText(daten, termin.raum_id)}{/if}
    <span class="datenstufe">{abend ? "nur für Planende" : "nur dieser Rechner"}</span>
  </p>
  {#if termin.status !== "fest"}<p class="hinweis">Dieser Termin ist inzwischen {t.statusText(termin.status)}.</p>{/if}

  {#if abend}
    <fieldset class="feld">
      <legend>Ablauf</legend>
      <p class="leise klein">Tatsächliche Uhrzeiten. Leer lassen, was ihr nicht wisst.</p>
      <div class="zeiten">
        {#each [["einlass", "Einlass"], ["beginn", "Beginn"], ["pause_von", "Pause von"], ["pause_bis", "Pause bis"], ["ende", "Ende"]] as [feld, name] (feld)}
          <div class="feld">
            <label for={`be-${feld}`}>{name}</label>
            <input id={`be-${feld}`} bind:value={entwurf[feld]} type="time" aria-invalid={!!ff[feld]} aria-describedby={beschr(feld, `be-${feld}-f`)} />
            {#if ff[feld]}<p class="fehlertext" id={`be-${feld}-f`}>{ff[feld]}</p>{/if}
          </div>
        {/each}
      </div>
    </fieldset>
    <fieldset class="feld">
      <legend>Publikum</legend>
      <div class="zahlen">
        <div class="feld">
          <label for="be-zuschauer">Zuschauer:innen</label>
          <input id="be-zuschauer" bind:value={entwurf.zuschauer} inputmode="numeric" autocomplete="off" aria-invalid={!!ff.zuschauer} aria-describedby={beschr("zuschauer", "be-zuschauer-f")} />
          {#if ff.zuschauer}<p class="fehlertext" id="be-zuschauer-f">{ff.zuschauer}</p>{/if}
        </div>
        <div class="feld">
          <label for="be-rollstuhl">davon auf Rollstuhlplätzen <span class="leise">(freiwillig)</span></label>
          <input id="be-rollstuhl" bind:value={entwurf.rollstuhl} inputmode="numeric" autocomplete="off" aria-invalid={!!ff.rollstuhl} aria-describedby={beschr("rollstuhl", "be-rollstuhl-f")} />
          {#if ff.rollstuhl}<p class="fehlertext" id="be-rollstuhl-f">{ff.rollstuhl}</p>{/if}
        </div>
      </div>
      <p class="leise klein">Von Hand gezählt. Später (mit der pretix-Anbindung) kann die Zahl auch aus dem Einlass kommen.</p>
    </fieldset>
    <fieldset class="feld">
      <legend>Vorkommnisse</legend>
      <label class="haken"><input type="checkbox" bind:checked={entwurf.keine_vorkommnisse} /> Keine Vorkommnisse</label>
      {#if !entwurf.keine_vorkommnisse}
        <label for="be-vork" class="nur-vorleser">Was ist vorgefallen?</label>
        <textarea id="be-vork" rows="5" bind:value={entwurf.vorkommnisse} placeholder="z. B. Lichtpult fiel in Szene 5 kurz aus; Zuschauer:in mit Kreislaufproblem, versorgt"></textarea>
      {/if}
    </fieldset>
  {:else}
    <div class="zahlen">
      {#each [["von", "Tatsächlich von"], ["bis", "bis"]] as [feld, name] (feld)}
        <div class="feld">
          <label for={`be-${feld}`}>{name}</label>
          <input id={`be-${feld}`} bind:value={entwurf[feld]} type="time" aria-invalid={!!ff[feld]} aria-describedby={beschr(feld, `be-${feld}-f`)} />
          {#if ff[feld]}<p class="fehlertext" id={`be-${feld}-f`}>{ff[feld]}</p>{/if}
        </div>
      {/each}
    </div>
    <div class="feld">
      <label for="be-geprobt">Was wurde geprobt?</label>
      <textarea id="be-geprobt" rows="4" bind:value={entwurf.geprobt} placeholder="z. B. Szene 3 und 4, Übergang ins Finale"></textarea>
    </div>
    <fieldset class="feld">
      <legend>Anwesenheit</legend>
      {#if leute.length}
        <p class="leise klein">Nur „fehlte“ oder „kam später“ – ohne Grund.</p>
        <div class="leute">
          {#each leute as p (p.id)}
            <label class="person" for={`be-wer-${p.id}`}>{p.rufname}</label>
            <select id={`be-wer-${p.id}`} value={wieVon(p.id)} onchange={(e) => wieSetzen(p.id, e.currentTarget.value)}>
              <option value="da">da</option>
              {#each r.ABWESEND as a (a.wert)}<option value={a.wert}>{a.text}</option>{/each}
            </select>
          {/each}
        </div>
      {:else}
        <p class="leise klein">Für diesen Termin ist niemand namentlich eingeplant.</p>
      {/if}
    </fieldset>
    <fieldset class="feld">
      <legend>Offene Punkte</legend>
      <div class="unterliste">
        {#each entwurf.punkte as p, i (p.id)}
          <div class="unterzeile punkt">
            <input type="checkbox" bind:checked={p.erledigt} aria-label={`Punkt ${i + 1} erledigt`} />
            <input class="eingabe" class:erledigt={p.erledigt} bind:value={p.text} bind:this={punktFelder[i]} aria-label={`Punkt ${i + 1}`} placeholder="z. B. Requisite Koffer besorgen" autocomplete="off" />
            <button type="button" class="symbolknopf" aria-label={`Punkt ${i + 1} entfernen`} onclick={() => punktWeg(i)}>✕</button>
          </div>
        {/each}
      </div>
      {#if ff.punkte}<p class="fehlertext">{ff.punkte}</p>{/if}
      <button type="button" class="knopf-2" bind:this={punktKnopf} onclick={punktNeu}>+ Punkt</button>
    </fieldset>
  {/if}
</Dialog>

<style>
  .kopf{font-size:var(--fs-sm);color:var(--n-text-2);margin:-4px 0 12px}
  .zeiten{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:0 10px}
  .zahlen{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:0 12px}
  .leute{display:grid;grid-template-columns:minmax(120px,max-content) minmax(140px,200px);gap:6px 12px;align-items:center}
  .person{margin:0;font-weight:400}
  .leute select{width:auto}
  .punkt{grid-template-columns:24px 1fr 38px;align-items:center}
  .punkt input[type="checkbox"]{width:auto;margin:0}
  .erledigt{text-decoration:line-through;color:var(--n-text-2)}
</style>
