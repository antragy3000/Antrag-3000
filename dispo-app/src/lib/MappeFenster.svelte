<script>
  // Fenster "Gastspiel-Mappe als PDF / verschicken" (D2d-2, seit H3b auch per
  // Mail). Was aufs Blatt darf, entscheidet gastspielPdf.js (Positiv-Liste) –
  // hier wählt man nur, ob Entwürfe, Abgesagte und die Telefonnummern des
  // Teams mitkommen. AN WEN, MAIL und der Ablauf danach: VersandFenster.svelte.
  import { untrack } from "svelte";
  import VersandFenster from "./VersandFenster.svelte";
  import * as gp from "./gastspielPdf.js";
  import * as v from "./versand.js";
  import { gastspielSpanne } from "./gastspiele.js";

  // vorgabe („Neu verschicken“): { optionen, empfaenger, gastgeber } eines Vermerks, sonst null.
  // gespeichert(pfad, satz, vermerk): vermerk nur nach einem Mail-Entwurf.
  let { daten, gastspiel, heute, vorgabe = null, schliessen, gespeichert } = $props();

  let entwuerfe = $state(untrack(() => vorgabe?.optionen?.entwuerfe ?? gp.MAPPE_STANDARD.entwuerfe));
  let abgesagte = $state(untrack(() => vorgabe?.optionen?.abgesagte ?? gp.MAPPE_STANDARD.abgesagte));
  let telefon = $state(untrack(() => vorgabe?.optionen?.telefon ?? gp.MAPPE_STANDARD.telefon));

  let optionen = $derived({ entwuerfe, abgesagte, telefon, gastspiel_id: gastspiel.id });
  let modell = $derived(gp.mappeModell(daten, gastspiel.id, optionen, { stand: heute }));
  let blatt = $derived.by(() => {
    const m = modell;
    if (!m) return null;
    return {
      schluessel: `mappe|${gastspiel.id}|${entwuerfe}|${abgesagte}`,
      dok: gp.mappeDok(m),
      name: gp.mappeDateiname(m),
      fingerabdruck: () => v.fingerabdruckMappe(m),
    };
  });
  const termineText = (n) => (n === 1 ? "1 Termin" : `${n} Termine`);
</script>

<VersandFenster
  {daten}
  titel="Gastspiel-Mappe als PDF / verschicken"
  art="mappe"
  datum={gastspielSpanne(daten, gastspiel.id)?.von ?? heute}
  {optionen}
  {blatt}
  fehltText="Dieses Gastspiel gibt es nicht (mehr)."
  anzeigeHinweis="öffnet die Mappe im PDF-Programm. Dabei bleibt eine Kopie – mit Kontakten und Unterkunft – etwa 7 Tage unverschlüsselt in Dispos eigenem Ordner auf diesem Computer, dann löscht Dispo sie."
  gastgeber={v.gastgeberFuer(daten, optionen)}
  {vorgabe}
  {schliessen}
  {gespeichert}
>
  {#snippet was()}
    <p>
      <b>{gastspiel.name}</b>
      <span class="leise-text" aria-live="polite">
        – {termineText(modell?.anzahl ?? 0)} im Tagesablauf{#if modell?.entwuerfeFehlen}, {modell.entwuerfeFehlen === 1 ? "1 Entwurf fehlt" : `${modell.entwuerfeFehlen} Entwürfe fehlen`} (noch nicht fest){/if}.
      </span>
    </p>

    <fieldset class="arten">
      <legend>Auch zeigen</legend>
      <label><input type="checkbox" bind:checked={entwuerfe} /> Entwürfe (stehen dann als „(Entwurf)“ da)</label>
      <label><input type="checkbox" bind:checked={abgesagte} /> Abgesagte Termine (als „ABGESAGT“)</label>
      <label><input type="checkbox" bind:checked={telefon} aria-describedby="mp-tel-h" /> Telefonnummern des reisenden Teams</label>
      <p class="leise-text klein" id="mp-tel-h">Ohne Häkchen stehen vom Team nur die Rufnamen auf der Mappe. Mit Häkchen sieht auch der Gastgeber die Nummern.</p>
    </fieldset>
  {/snippet}
  {#snippet aufsBlatt()}
    Die Mappe ist für das reisende Team und den Gastgeber. Darum stehen Kontakte, Unterkunft, Anreise, Rider und die Angaben „Vor Ort“ der Spielstätte
    darauf – also auch Felder, die in Dispo „nur für Planende“ sind. Die interne Notiz, Sperrtermine, Berichte, Warnungen und die Mailadressen des Teams
    stehen nicht darauf.
  {/snippet}
</VersandFenster>

<style>
  .arten{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:4px}
  .arten legend{font-weight:600;margin-bottom:4px;padding:0}
  .arten label{display:flex;align-items:center;gap:8px;font-weight:400}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
</style>
