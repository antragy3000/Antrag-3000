<script>
  // Die Eingabefelder für die Grenzwerte – EIN Baustein für zwei Orte:
  // das Fenster „Grenzwerte ändern …“ unter den Warnungen und die Seite
  // Einstellungen. WARUM gemeinsam: Dann können die beiden nie
  // auseinanderlaufen (gleiche Felder, gleiche Prüfung, gleiche Texte).
  //
  // Wer den Baustein nutzt, ruft beim Speichern pruefen() auf: Das markiert
  // falsche Felder und liefert sonst die fertigen Werte.
  import * as k from "./konflikte.js";

  let { daten, praefix = "rg" } = $props();

  let f = $state(k.regelnFormular(k.regeln(daten)));
  let ff = $state({});

  /** Prüft die Felder. -> Werte für regelnSetzen; wirft bei Fehlern. */
  export function pruefen() {
    const { fehler, wert } = k.regelnPruefen(f);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    return wert;
  }

  const FELDER = [
    { k: "ruhezeit_h", label: "Ruhezeit zwischen zwei Tagen – mindestens", einheit: "Stunden", hilfe: "Vom Ende des letzten Termins bis zum Beginn am nächsten Tag." },
    { k: "langer_tag_h", label: "Termine an einem Tag – höchstens", einheit: "Stunden", hilfe: "Pausen zählen nicht mit." },
    { k: "tage_am_stueck", label: "Tage am Stück ohne freien Tag – höchstens", einheit: "Tage", hilfe: "" },
    { k: "reise_puffer_min", label: "Gastspiel: Zeit zwischen Ankunft und Aufbau – mindestens", einheit: "Minuten", hilfe: "0 = nur warnen, wenn die Ankunft nach dem Aufbau-Beginn liegt." },
  ];
</script>

{#each FELDER as x (x.k)}
  {@const id = `${praefix}-${x.k}`}
  <div class="feld">
    <label for={id}>{x.label} <span class="leise-text">({x.einheit})</span></label>
    <input
      {id}
      class="zahl"
      inputmode="decimal"
      autocomplete="off"
      bind:value={f[x.k]}
      aria-invalid={!!ff[x.k]}
      aria-describedby={[ff[x.k] ? `${id}-f` : "", x.hilfe ? `${id}-h` : ""].filter(Boolean).join(" ") || undefined}
    />
    {#if x.hilfe}<p class="leise-text klein" id="{id}-h">{x.hilfe}</p>{/if}
    {#if ff[x.k]}<p class="fehlertext" id="{id}-f">{ff[x.k]}</p>{/if}
  </div>
{/each}
<p class="leise-text klein">
  Vorschläge: {k.REGELN_STANDARD.ruhezeit_h} Std. Ruhezeit, höchstens {k.REGELN_STANDARD.langer_tag_h} Std. am Tag, höchstens {k.REGELN_STANDARD.tage_am_stueck} Tage am Stück, {k.REGELN_STANDARD.reise_puffer_min} Minuten zwischen Ankunft und Aufbau. Keine Rechtsberatung – Tarifverträge und Absprachen können anderes vorsehen. Gilt für alle Produktionen dieser Organisation.
  <button type="button" class="textknopf" onclick={() => (f = k.regelnFormular(k.REGELN_STANDARD))}>Vorschläge einsetzen</button>
</p>

<style>
  .zahl{max-width:120px}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
</style>
