<script>
  // Fenster „Dispo an dich anpassen“ (Fragebogen F2): Was brauchst du?
  // Danach zeigt das Menü nur diese Bereiche (bausteine.js).
  //
  // Zwei Teile in EINEM Fenster, damit es kurz bleibt:
  //  1. „Was beschreibt euch am besten?“ – füllt die Kästchen vor.
  //  2. Die Kästchen selbst – jedes lässt sich einzeln ändern.
  // „Später“ schließt ohne zu speichern; die Karte auf der Übersicht fragt
  // dann wieder. Geändert werden kann alles unter Einstellungen.
  import { untrack } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as bst from "./bausteine.js";

  let { daten, speichern, schliessen } = $props();

  // Startwert: die bisherige Auswahl (ohne Auswahl: alles an). Absichtlich
  // nur EINMAL gelesen (untrack) – danach gehört die Auswahl dem Fenster.
  let auswahl = $state(untrack(() => bst.auswahlVon(daten)));
  let vorlage = $state(untrack(() => bst.vorlageVon(daten)));

  function vorlageWaehlen(id) {
    vorlage = id;
    const v = bst.VORLAGEN.find((x) => x.id === id);
    if (v) auswahl = { ...v.bausteine };
  }

  // Passt die Auswahl noch zur gewählten Vorlage? Sonst „eigene Auswahl“.
  let eigene = $derived(!!vorlage && bst.BAUSTEINE.some((b) => auswahl[b.id] !== bst.VORLAGEN.find((x) => x.id === vorlage)?.bausteine[b.id]));

  // Was bliebe mit dieser Auswahl trotzdem sichtbar? Gerechnet mit dem Entwurf, nicht mit dem Gespeicherten.
  let vorschau = $derived(bst.waehlen(daten, auswahl));

  // Passt die Auswahl nicht mehr zur Vorlage, wird keine Vorlage gemerkt.
  const fertig = () => speichern({ ...auswahl }, eigene ? "" : vorlage);
</script>

<Dialog titel="Dispo an dich anpassen" knopf="Fertig" abbrechen="Später" speichern={fertig} {schliessen} breit>
  <p class="text">Dispo kann viel – du brauchst vielleicht nicht alles. Wähle aus, was zu euch passt; das Menü zeigt dann nur diese Bereiche. Gelöscht wird dabei nie etwas, und ändern kannst du es jederzeit unter <b>Einstellungen → „Was Dispo zeigt“</b>.</p>

  <fieldset class="feld">
    <legend>Was beschreibt euch am besten?</legend>
    <div class="liste">
      {#each bst.VORLAGEN as v (v.id)}
        <label class="haken">
          <input type="radio" name="fb-vorlage" value={v.id} checked={vorlage === v.id} onchange={() => vorlageWaehlen(v.id)} aria-describedby={`fb-v-${v.id}`} />
          <span><b>{v.name}</b><span class="leise beschreibung" id={`fb-v-${v.id}`}>{v.text}</span></span>
        </label>
      {/each}
    </div>
  </fieldset>

  <fieldset class="feld">
    <legend>Diese Bereiche zeigen{eigene ? " (eigene Auswahl)" : ""}</legend>
    <p class="leise klein">Immer da: {bst.IMMER_DA}.</p>
    <div class="liste">
      {#each bst.BAUSTEINE as b (b.id)}
        {@const bleibt = bst.zustand(vorschau, b.id) === "aus_mit_daten"}
        <label class="haken">
          <input type="checkbox" bind:checked={auswahl[b.id]} aria-describedby={`fb-b-${b.id}`} />
          <span>
            <b>{b.name}</b>
            <span class="leise beschreibung" id={`fb-b-${b.id}`}>{b.text}{#if bleibt} <span class="bleibt">Bleibt trotzdem sichtbar – {bst.mitDatenText(vorschau, b.id).replace(/^bleibt sichtbar, /, "")}.</span>{/if}</span>
          </span>
        </label>
      {/each}
    </div>
  </fieldset>
</Dialog>

<style>
  .text{line-height:1.5;margin:0 0 12px}
  .klein{font-size:var(--fs-sm);margin:0 0 6px}
  fieldset{border:0;padding:0;margin:0 0 14px}
  legend{font-weight:600;margin-bottom:6px;padding:0}
  .liste .haken{margin:0;padding:6px 0;border-top:1px solid var(--n-flaeche-3)}
  .liste .haken:first-child{border-top:0}
  .beschreibung{display:block;margin-top:1px}
  .bleibt{color:var(--n-text);font-weight:600}
</style>
