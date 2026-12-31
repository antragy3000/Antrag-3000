<script>
  // Fenster „Spielplan für Publikum und Presse“ (H2c, seit H3c auch per Mail)
  // auf „Pläne & Versand“. Was öffentlich ist, entscheidet allein spielplan.js
  // (Positiv-Liste) – hier wird nur gewählt. AN WEN, MAIL und der Ablauf
  // danach: VersandFenster.svelte.
  //
  // In die Mail kommt immer das PDF: Eine Webseite als Anhang halten viele
  // Mail-Filter für Betrug. Webseite und Tabelle gibt es zum Speichern.
  import { untrack } from "svelte";
  import VersandFenster from "./VersandFenster.svelte";
  import SpielplanAuswahl from "./SpielplanAuswahl.svelte";
  import * as sp from "./spielplan.js";
  import * as v from "./versand.js";
  import { pdfSpeichern, textSpeichern } from "./tresor.js";

  // start: mitgebrachte Auswahl von der Seite „Spielplan“ oder aus einem
  // Vermerk (versandListe.spielplanAuswahl), null = Vorschlag.
  // vorgabe („Neu verschicken“): { empfaenger, gruppen } eines Vermerks, sonst null.
  // gespeichert(pfad, satz, vermerk): nur nach einem Mail-Entwurf.
  let { daten, heute, start = null, vorgabe = null, schliessen, gespeichert } = $props();

  let auswahl = $state(untrack(() => ({ ...(start ?? sp.auswahlVorschlag(daten, heute)) })));
  let ergebnis = $derived(sp.auswahlAuswerten(daten, auswahl, heute));
  let modell = $derived(ergebnis.modell);

  let blatt = $derived.by(() => {
    if (!modell) return null;
    const dok = sp.alsDok(modell);
    // schluessel bleibt gleich: Auf dem Spielplan steht niemand von uns – wer
    // ihn bekommt, hängt also nicht vom Zeitraum ab. Die Häkchen bleiben.
    return { schluessel: "spielplan", dok, name: ergebnis.dateiname, fingerabdruck: () => v.fingerabdruck({ dok }) };
  });
  // Nur abgewählte Produktionen, die es im Zeitraum auch gibt.
  let optionen = $derived({ abgesagte: auswahl.abgesagte, bis: auswahl.bis, ohne: auswahl.ohne.filter((id) => ergebnis.kandidaten.some((p) => p.id === id)) });

  const speicherArten = [
    { wert: "pdf", text: "Als PDF speichern (Presse, Aushang)", speichern: () => pdfSpeichern(daten, sp.alsDok(modell), ergebnis.dateiname) },
    { wert: "html", text: "Als Webseite speichern (HTML)", speichern: () => textSpeichern(sp.alsHtml(modell), ergebnis.dateiname, "html") },
    { wert: "csv", text: "Als Tabelle speichern (CSV, für Excel und Website-Baukästen)", speichern: () => textSpeichern(sp.alsCsv(modell), ergebnis.dateiname, "csv") },
  ];
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
</script>

<VersandFenster
  {daten}
  titel="Spielplan für Publikum und Presse"
  art="spielplan"
  datum={auswahl.von}
  {optionen}
  {blatt}
  fehltText="Bitte zwei Daten wählen, das Ende nicht vor dem Anfang."
  anzeigeHinweis="öffnet den Spielplan als PDF im PDF-Programm."
  {speicherArten}
  {vorgabe}
  {schliessen}
  {gespeichert}
>
  {#snippet was()}
    <SpielplanAuswahl {daten} bind:auswahl {ergebnis} kennung="spf" />
    <p class="leise-text" aria-live="polite">
      {#if modell}
        {modell.zeitraum}: {zahl(modell.vorstellungen.length, "Vorstellung", "Vorstellungen")}.{#if sp.fehltText(ergebnis.fehlt)}{" "}Nicht dabei: {sp.fehltText(ergebnis.fehlt)}.{/if}
      {/if}
    </p>
  {/snippet}
  {#snippet aufsBlatt()}
    Im Spielplan stehen nur feste, öffentliche Vorstellungen – nie Namen von Mitwirkenden, Proben oder interne Notizen.
  {/snippet}
</VersandFenster>

<style>
  .leise-text{color:var(--n-text-2);font-size:var(--fs-sm);margin:0 0 10px}
</style>
