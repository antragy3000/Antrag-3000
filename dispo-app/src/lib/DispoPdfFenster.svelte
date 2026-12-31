<script>
  // Fenster "Dispo als PDF / verschicken" (D1f, erweitert in S3 „Pläne
  // verschicken“, Plan: docs-intern/dispo-plaene-senden-plan.md).
  //
  // Hier steht nur das WAS (Tag/Woche, Entwürfe, Abgesagte). AN WEN, MAIL und
  // der Ablauf danach sind für jedes Blatt gleich: VersandFenster.svelte (H3b).
  // Was aufs Blatt darf, entscheidet weiter ausgabe.js (Positiv-Liste).
  //
  // Seit PP4 auch der Probeplan (Aushang je Woche, eine oder alle
  // Produktionen; das Blatt baut probeplanPdf.js).
  import { untrack } from "svelte";
  import VersandFenster from "./VersandFenster.svelte";
  import * as a from "./ausgabe.js";
  import * as p from "./plan.js";
  import * as v from "./versand.js";
  import * as pp from "./probeplan.js";
  import * as ppPdf from "./probeplanPdf.js";
  import * as bst from "./bausteine.js";

  // art: womit das Fenster aufgeht ("woche" | "tag" | "probeplan");
  // produktionId: beim Probeplan die Produktion (null = alle).
  // probeplanUngespeichert: Auf der Seite „Probeplan“ liegt ein ungespeicherter
  // Ablauf – aufs Blatt kommt nur Gespeichertes, darum ein Hinweis.
  // vorgabe („Neu verschicken“, S4): { datum, optionen, empfaenger, gruppen } eines Vermerks, sonst null.
  // gespeichert(pfad, satz, vermerk): vermerk nur nach einem Mail-Entwurf.
  let { daten, heute, start, vorgabe = null, schliessen, gespeichert, art: anfangsArt = "woche", produktionId: anfangsProduktion = null, probeplanUngespeichert = false } = $props();

  // ---- Was? ----
  // Vorschlag: heute, wenn es in der gezeigten Woche liegt, sonst deren Montag.
  const tage = p.wocheTage(start);
  let art = $state(untrack(() => anfangsArt));
  // Ist der Probeplan ausgeblendet, steht er nicht zur Wahl – außer das Fenster ging damit auf („Neu verschicken“).
  let mitProbeplan = $derived(bst.sichtbar(daten, "probeplan") || anfangsArt === "probeplan");
  let produktion = $state(untrack(() => anfangsProduktion ?? "")); // "" = alle Produktionen
  let produktionen = $derived(pp.produktionenZurWahl(daten));
  let datum = $state(untrack(() => vorgabe?.datum) ?? (tage.includes(heute) ? heute : tage[0]));
  let entwuerfe = $state(untrack(() => vorgabe?.optionen?.entwuerfe ?? false));
  let abgesagte = $state(untrack(() => vorgabe?.optionen?.abgesagte ?? true));

  let gueltig = $derived(/^\d{4}-\d{2}-\d{2}$/.test(datum ?? ""));
  // Beim Probeplan gehört die Produktion zum Blatt (wie „mit Entwürfen“).
  let optionen = $derived(art === "probeplan" ? { entwuerfe, abgesagte, produktion_id: produktion || null } : { entwuerfe, abgesagte });
  let ergebnis = $derived.by(() => {
    if (!gueltig) return null;
    if (art === "probeplan") return ppPdf.probeplanBlatt(daten, p.wochenStart(datum), produktion || null, optionen, { stand: heute });
    return art === "tag" ? a.tagesDispo(daten, datum, optionen, { stand: heute }) : a.wochenDispo(daten, p.wochenStart(datum), optionen, { stand: heute });
  });
  let titel = $derived(art === "probeplan" ? "Probeplan als PDF / verschicken" : "Dispo als PDF / verschicken");
  const anzahlText = (n) => (art === "probeplan" ? (n === 1 ? "1 Probe" : `${n} Proben`) : n === 1 ? "1 Termin" : `${n} Termine`);
  let woche = $derived(gueltig ? p.wochenStart(datum) : null);
  // Mit Entwürfen ein eigener Name – so überschreibt die eine Fassung die
  // andere nicht (Praxistest F3).
  let pdfName = $derived(ergebnis ? (entwuerfe ? `${ergebnis.name} mit Entwürfen` : ergebnis.name) : "");
  // Nicht jedes Datum ist ein neues Blatt: Ein anderer Tag derselben Woche ist dieselbe Wochendispo.
  let blatt = $derived.by(() => {
    const e = ergebnis;
    if (!e) return null;
    return {
      schluessel: `${art}|${art === "tag" ? datum : woche}|${entwuerfe}|${abgesagte}|${art === "probeplan" ? produktion : ""}`,
      dok: e.dok,
      name: pdfName,
      fingerabdruck: () => v.fingerabdruck(e),
    };
  });
</script>

<VersandFenster
  {daten}
  {titel}
  {art}
  {datum}
  {optionen}
  {blatt}
  fehltText="Bitte ein Datum wählen."
  anzeigeHinweis="öffnet das Blatt im PDF-Programm – nichts wird gespeichert oder verschickt."
  {vorgabe}
  {schliessen}
  {gespeichert}
>
  {#snippet was()}
    <fieldset class="arten">
      <legend class="nur-vorleser">Blatt</legend>
      <label><input type="radio" name="dp-art" value="woche" bind:group={art} /> Wochendispo (Querformat)</label>
      <label><input type="radio" name="dp-art" value="tag" bind:group={art} /> Tagesdispo (Hochformat)</label>
      {#if mitProbeplan}<label><input type="radio" name="dp-art" value="probeplan" bind:group={art} /> Probeplan der Woche – Ablauf der Proben mit Anwesenheitszeiten (Querformat)</label>{/if}
    </fieldset>

    {#if art === "probeplan"}
      <div class="feld">
        <label for="dp-prod">Produktion</label>
        <select id="dp-prod" bind:value={produktion}>
          <option value="">Alle Produktionen</option>
          {#each produktionen as x (x.id)}<option value={x.id}>{x.titel}{x.archiviert ? " (archiviert)" : ""}</option>{/each}
        </select>
      </div>
      {#if probeplanUngespeichert}
        <p class="hinweis">
          Auf der Seite „Probeplan“ liegt noch ein ungespeicherter Ablauf. Aufs Blatt kommt nur, was gespeichert ist – soll die Änderung mit,
          speichere sie dort zuerst.
        </p>
      {/if}
    {/if}

    <div class="feld">
      <label for="dp-datum">{art === "tag" ? "Tag" : "Ein Tag aus der Woche"}</label>
      <input id="dp-datum" type="date" bind:value={datum} aria-describedby="dp-was" />
      <p class="leise-text klein" id="dp-was" aria-live="polite">
        {#if !gueltig}
          Bitte ein Datum wählen.
        {:else if art === "tag"}
          {p.tagLang(datum)}: {anzahlText(ergebnis.anzahl)}.
        {:else}
          KW {p.kalenderwoche(woche)} ({p.wochenTitel(woche)}): {anzahlText(ergebnis.anzahl)}.
        {/if}
      </p>
    </div>

    <fieldset class="arten">
      <legend>Auch zeigen</legend>
      <label><input type="checkbox" bind:checked={entwuerfe} /> Entwürfe (stehen dann als „(Entwurf)“ da)</label>
      <label><input type="checkbox" bind:checked={abgesagte} /> Abgesagte {art === "probeplan" ? "Proben" : "Termine"} (als „ABGESAGT“)</label>
    </fieldset>
  {/snippet}
  {#snippet aufsBlatt()}
    {#if art === "probeplan"}
      Aufs Blatt kommen nur Zeit, Produktion, Ort, die Blöcke (Szenen, Inhalt, Hinweis), die Rufnamen, noch offene Rollen und die Anwesenheitszeiten – so, wie
      die Abläufe gespeichert sind. Interne Notizen (an der Probe und an Blöcken), Warnungen, Abwesenheitsgründe und Kontaktdaten bleiben in Dispo.
    {:else}
      Aufs Blatt kommen nur Zeit, Art, Produktion, Titel, Ort, die Rufnamen, noch offene Rollen und der Hinweis für Mitwirkende. Interne Notizen,
      Warnungen, Abwesenheitsgründe und Kontaktdaten bleiben in Dispo.
    {/if}
  {/snippet}
</VersandFenster>

<style>
  .arten{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:4px}
  .arten legend{font-weight:600;margin-bottom:4px;padding:0}
  .arten label{display:flex;align-items:center;gap:8px;font-weight:400}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
  #dp-datum{max-width:200px}
</style>
