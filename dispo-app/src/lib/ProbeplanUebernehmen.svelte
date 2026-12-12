<script>
  // Fenster „Ablauf von anderer Probe übernehmen“ (Nutzer 11.12.2026, PP-F8 a).
  // Übernimmt in den ENTWURF der Seite – gespeichert wird erst dort mit
  // „Speichern“. Die Blöcke rücken so, dass ihr Abstand zum Probenbeginn
  // gleich bleibt; Szenen nur bei derselben Produktion (probeplan.js).
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as pp from "./probeplan.js";

  let { daten, termin, ersetzt = false, uebernommen, schliessen } = $props();

  let quellen = $derived(pp.quellenFuer(daten, termin));
  let wahl = $state(pp.quellenFuer(daten, termin)[0]?.termin.id ?? "");
  const titelVon = (x) => daten.produktionen.find((p) => p.id === x.produktion_id)?.titel ?? "ohne Produktion";

  async function speichern() {
    const q = quellen.find((x) => x.termin.id === wahl);
    if (!q) throw new Error("Bitte eine Probe wählen.");
    const neu = pp.uebernehmen(daten, q.termin, q.plan, termin, b.neueId);
    const anders = q.termin.produktion_id !== termin.produktion_id;
    uebernommen(neu, `Ablauf vom ${t.tagText(q.termin.datum)} übernommen${anders ? " (andere Produktion – ohne Szenen)" : ""}. Bitte prüfen und speichern.`);
    schliessen();
  }
</script>

<Dialog titel="Ablauf von anderer Probe übernehmen" knopf="Übernehmen" {speichern} {schliessen}>
  {#if !quellen.length}
    <p>Noch keine andere Probe hat einen gespeicherten Ablauf.</p>
  {:else}
    <p class="leise klein">Die Blöcke rücken mit: Was dort 30 Minuten nach Probenbeginn lag, liegt hier auch 30 Minuten danach. Szenen kommen nur bei derselben Produktion mit.</p>
    {#if ersetzt}<p class="hinweis klein">Der jetzige Ablauf dieser Probe wird ersetzt. Endgültig erst, wenn du danach speicherst.</p>{/if}
    <fieldset class="quellen">
      <legend class="nur-vorleser">Probe, von der übernommen wird</legend>
      {#each quellen as q (q.termin.id)}
        <label class="quelle">
          <input type="radio" name="pp-quelle" value={q.termin.id} bind:group={wahl} />
          <span><b>{t.tagText(q.termin.datum)} · {t.zeitText(q.termin)}</b> · {titelVon(q.termin)}<br /><span class="leise klein">{t.artText(q.termin.art)} · {pp.planKurz(q.plan)}{q.plan.ganz?.length ? " · mit „ganze Probe“" : ""}</span></span>
        </label>
      {/each}
    </fieldset>
  {/if}
</Dialog>

<style>
  .quellen{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto}
  .quelle{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px;cursor:pointer;font-size:var(--fs-sm)}
  .quelle:has(input:checked){border-color:var(--marke-beere);background:var(--marke-beere-tint)}
  .quelle input{margin-top:3px}
  .klein{font-size:var(--fs-sm)}
  .leise{color:var(--n-text-2)}
</style>
