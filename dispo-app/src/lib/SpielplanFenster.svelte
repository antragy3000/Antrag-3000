<script>
  // Fenster „Spielplan für Publikum und Presse“ (H2c) auf „Pläne & Versand“:
  // Auswahl treffen, als PDF anzeigen, als PDF, Webseite oder Tabelle
  // speichern. Was öffentlich ist, entscheidet allein spielplan.js
  // (Positiv-Liste) – hier wird nur gewählt.
  //
  // Nach dem Speichern bleibt das Fenster offen: Oft braucht man dieselbe
  // Auswahl gleich noch in einem zweiten Format (Website UND Presse).
  import { tick, untrack } from "svelte";
  import Dialog from "./Dialog.svelte";
  import SpielplanAuswahl from "./SpielplanAuswahl.svelte";
  import * as sp from "./spielplan.js";
  import { pdfSpeichern, textSpeichern } from "./tresor.js";
  import { pdfAnzeigen } from "./versandBefehle.js";

  // start: mitgebrachte Auswahl von der Seite „Spielplan“ (oder null = Vorschlag).
  let { daten, heute, start = null, schliessen } = $props();

  let auswahl = $state(untrack(() => ({ ...(start ?? sp.auswahlVorschlag(daten, heute)) })));
  let ergebnis = $derived(sp.auswahlAuswerten(daten, auswahl, heute));
  let modell = $derived(ergebnis.modell);
  let format = $state("pdf");
  let meldung = $state("");
  let meldungsfeld;

  const UNGUELTIG = "Bitte zwei Daten wählen, das Ende nicht vor dem Anfang.";

  async function speichern() {
    meldung = anzeigeFehler = "";
    if (!modell) throw new Error(UNGUELTIG);
    const pfad =
      format === "pdf"
        ? await pdfSpeichern(sp.alsDok(modell), ergebnis.dateiname)
        : await textSpeichern(format === "html" ? sp.alsHtml(modell) : sp.alsCsv(modell), ergebnis.dateiname, format);
    // Abgebrochen: nichts passiert.
    if (!pfad) return;
    meldung = `Gespeichert: ${pfad}`;
    // Auf kleinen Bildschirmen läge die Meldung sonst hinter der Knopfzeile.
    await tick();
    meldungsfeld?.scrollIntoView({ block: "center" });
  }

  let zeigtAn = $state(false);
  let anzeigeFehler = $state("");
  async function anzeigen() {
    meldung = anzeigeFehler = "";
    if (!modell) {
      anzeigeFehler = UNGUELTIG;
      return;
    }
    zeigtAn = true;
    try {
      await pdfAnzeigen(sp.alsDok(modell), ergebnis.dateiname);
    } catch (e) {
      anzeigeFehler = e?.message ?? String(e);
    } finally {
      zeigtAn = false;
    }
  }
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
</script>

<Dialog titel="Spielplan für Publikum und Presse" knopf="Speichern unter …" abbrechen="Schließen" breit {speichern} {schliessen}>
  <SpielplanAuswahl {daten} bind:auswahl {ergebnis} kennung="spf" />

  <p class="leise-text" aria-live="polite">
    {#if modell}
      {modell.zeitraum}: {zahl(modell.vorstellungen.length, "Vorstellung", "Vorstellungen")}.{#if sp.fehltText(ergebnis.fehlt)}{" "}Nicht dabei: {sp.fehltText(ergebnis.fehlt)}.{/if}
    {/if}
  </p>

  <div class="anzeigen">
    <button type="button" class="knopf-2" onclick={anzeigen} disabled={zeigtAn || !modell} aria-describedby="spf-anz-h">{zeigtAn ? "Bitte warten …" : "Anzeigen"}</button>
    <span class="leise-text" id="spf-anz-h">öffnet den Spielplan als PDF im PDF-Programm.</span>
  </div>
  {#if anzeigeFehler}<div class="fehler" role="alert">{anzeigeFehler}</div>{/if}

  <fieldset class="arten">
    <legend>Speichern als</legend>
    <label><input type="radio" name="spf-format" value="pdf" bind:group={format} /> PDF (Presse, Aushang)</label>
    <label><input type="radio" name="spf-format" value="html" bind:group={format} /> Webseite (HTML)</label>
    <label><input type="radio" name="spf-format" value="csv" bind:group={format} /> Tabelle (CSV, für Excel und Website-Baukästen)</label>
  </fieldset>

  <p class="leise-text">Darin stehen nur feste, öffentliche Vorstellungen – nie Namen von Mitwirkenden, Proben oder interne Notizen.</p>
  <p class="meldung" role="status" bind:this={meldungsfeld}>{meldung}</p>
</Dialog>

<style>
  .arten{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:4px}
  .arten legend{font-weight:600;margin-bottom:4px;padding:0}
  .arten label{display:flex;align-items:center;gap:8px;font-weight:400}
  .leise-text{color:var(--n-text-2);font-size:var(--fs-sm);margin:0 0 10px}
  .anzeigen{display:flex;align-items:center;gap:10px;margin:0 0 12px}
  .anzeigen button{flex:none}
  .anzeigen .leise-text{margin:0}
  .meldung{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0;overflow-wrap:anywhere}
  .meldung:empty{padding:0;background:none}
</style>
