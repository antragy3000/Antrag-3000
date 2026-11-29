<script>
  // Fenster "Dispo als PDF" (Etappe D1f): Tages- oder Wochendispo zum
  // Aushängen oder Verschicken. Was aufs Blatt darf, entscheidet ausgabe.js
  // (Positiv-Liste) – hier wählt man nur Tag/Woche und ob Entwürfe und
  // Abgesagte mitkommen. Gespeichert wird über "Speichern unter" (Rust).
  import Dialog from "./Dialog.svelte";
  import * as a from "./ausgabe.js";
  import * as p from "./plan.js";
  import { pdfSpeichern } from "./tresor.js";

  let { daten, heute, start, schliessen, gespeichert } = $props();

  // Vorschlag: heute, wenn es in der gezeigten Woche liegt, sonst deren Montag.
  const tage = p.wocheTage(start);
  let art = $state("woche");
  let datum = $state(tage.includes(heute) ? heute : tage[0]);
  let entwuerfe = $state(false);
  let abgesagte = $state(true);

  let gueltig = $derived(/^\d{4}-\d{2}-\d{2}$/.test(datum ?? ""));
  let ergebnis = $derived.by(() => {
    if (!gueltig) return null;
    const opt = { entwuerfe, abgesagte };
    return art === "tag" ? a.tagesDispo(daten, datum, opt, { stand: heute }) : a.wochenDispo(daten, p.wochenStart(datum), opt, { stand: heute });
  });
  let woche = $derived(gueltig ? p.wochenStart(datum) : null);

  async function speichern() {
    if (!ergebnis) throw new Error("Bitte ein Datum wählen.");
    // Mit Entwürfen ein eigener Name – so überschreibt die eine Fassung die
    // andere nicht (Praxistest F3).
    const pfad = await pdfSpeichern(ergebnis.dok, entwuerfe ? `${ergebnis.name} mit Entwürfen` : ergebnis.name);
    // Abgebrochen: Fenster bleibt offen, nichts passiert.
    if (pfad) gespeichert(pfad);
  }
</script>

<Dialog titel="Dispo als PDF" knopf="Speichern unter …" {speichern} {schliessen}>
  <fieldset class="arten">
    <legend>Was?</legend>
    <label><input type="radio" name="dp-art" value="woche" bind:group={art} /> Wochendispo (Querformat)</label>
    <label><input type="radio" name="dp-art" value="tag" bind:group={art} /> Tagesdispo (Hochformat)</label>
  </fieldset>

  <div class="feld">
    <label for="dp-datum">{art === "tag" ? "Tag" : "Ein Tag aus der Woche"}</label>
    <input id="dp-datum" type="date" bind:value={datum} aria-describedby="dp-was" />
    <p class="leise-text klein" id="dp-was" aria-live="polite">
      {#if !gueltig}
        Bitte ein Datum wählen.
      {:else if art === "tag"}
        {p.tagLang(datum)}: {ergebnis.anzahl === 1 ? "1 Termin" : `${ergebnis.anzahl} Termine`}.
      {:else}
        KW {p.kalenderwoche(woche)} ({p.wochenTitel(woche)}): {ergebnis.anzahl === 1 ? "1 Termin" : `${ergebnis.anzahl} Termine`}.
      {/if}
    </p>
  </div>

  <fieldset class="arten">
    <legend>Auch zeigen</legend>
    <label><input type="checkbox" bind:checked={entwuerfe} /> Entwürfe (stehen dann als „(Entwurf)“ da)</label>
    <label><input type="checkbox" bind:checked={abgesagte} /> Abgesagte Termine (als „ABGESAGT“)</label>
  </fieldset>

  <p class="leise-text klein">
    Aufs Blatt kommen nur Zeit, Art, Produktion, Titel, Ort, die Rufnamen, noch offene Rollen und der Hinweis für Mitwirkende. Interne Notizen,
    Warnungen, Abwesenheitsgründe und Kontaktdaten bleiben in Dispo. Die Datei speicherst du selbst – Dispo verschickt nichts.
  </p>
</Dialog>

<style>
  .arten{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:4px}
  .arten legend{font-weight:600;margin-bottom:4px;padding:0}
  .arten label{display:flex;align-items:center;gap:8px;font-weight:400}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
  #dp-datum{max-width:200px}
</style>
