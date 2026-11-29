<script>
  // Fenster "Grenzwerte für Warnungen": Ruhezeit, langer Tag, Tage am Stück,
  // Puffer zwischen Ankunft und Aufbau beim Gastspiel.
  // Gilt für die ganze Organisation (alle Produktionen). Die Werte sind
  // Vorschläge aus dem Konzept, keine Rechtsberatung – darum einstellbar.
  import Dialog from "./Dialog.svelte";
  import * as k from "./konflikte.js";

  let { daten, aendern, schliessen } = $props();

  const alsFormular = (r) => ({ ruhezeit_h: k.zahlText(r.ruhezeit_h), langer_tag_h: k.zahlText(r.langer_tag_h), tage_am_stueck: String(r.tage_am_stueck), reise_puffer_min: String(r.reise_puffer_min) });
  let f = $state(alsFormular(k.regeln(daten)));
  let ff = $state({});

  async function speichern() {
    const { fehler, wert } = k.regelnPruefen(f);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => k.regelnSetzen(d, wert));
    schliessen();
  }
  const FELDER = [
    { k: "ruhezeit_h", label: "Ruhezeit zwischen zwei Tagen – mindestens", einheit: "Stunden", hilfe: "Vom Ende des letzten Termins bis zum Beginn am nächsten Tag." },
    { k: "langer_tag_h", label: "Termine an einem Tag – höchstens", einheit: "Stunden", hilfe: "Pausen zählen nicht mit." },
    { k: "tage_am_stueck", label: "Tage am Stück ohne freien Tag – höchstens", einheit: "Tage", hilfe: "" },
    { k: "reise_puffer_min", label: "Gastspiel: Zeit zwischen Ankunft und Aufbau – mindestens", einheit: "Minuten", hilfe: "0 = nur warnen, wenn die Ankunft nach dem Aufbau-Beginn liegt." },
  ];
</script>

<Dialog titel="Grenzwerte für Warnungen" {speichern} {schliessen}>
  <p class="einl">Dispo warnt, wenn eine Person diese Werte überschreitet. Verboten wird nichts.</p>
  {#each FELDER as x (x.k)}
    {@const fid = `rg-${x.k}-f`}
    {@const hid = `rg-${x.k}-h`}
    <div class="feld">
      <label for="rg-{x.k}">{x.label} <span class="leise-text">({x.einheit})</span></label>
      <input
        id="rg-{x.k}"
        class="zahl"
        inputmode="decimal"
        autocomplete="off"
        bind:value={f[x.k]}
        aria-invalid={!!ff[x.k]}
        aria-describedby={[ff[x.k] ? fid : "", x.hilfe ? hid : ""].filter(Boolean).join(" ") || undefined}
      />
      {#if x.hilfe}<p class="leise-text klein" id={hid}>{x.hilfe}</p>{/if}
      {#if ff[x.k]}<p class="fehlertext" id={fid}>{ff[x.k]}</p>{/if}
    </div>
  {/each}
  <p class="leise-text klein">
    Vorschläge: {k.REGELN_STANDARD.ruhezeit_h} Std. Ruhezeit, höchstens {k.REGELN_STANDARD.langer_tag_h} Std. am Tag, höchstens {k.REGELN_STANDARD.tage_am_stueck} Tage am Stück, {k.REGELN_STANDARD.reise_puffer_min} Minuten zwischen Ankunft und Aufbau. Keine Rechtsberatung – Tarifverträge und Absprachen können anderes vorsehen. Gilt für alle Produktionen dieser Organisation.
    <button type="button" class="textknopf" onclick={() => (f = alsFormular(k.REGELN_STANDARD))}>Vorschläge einsetzen</button>
  </p>
</Dialog>

<style>
  .einl{margin:0 0 12px}
  .zahl{max-width:120px}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
</style>
