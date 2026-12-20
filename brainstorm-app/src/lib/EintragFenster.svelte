<script>
  // Fenster für eine Person oder einen Raum des Projekts (leute.js).
  import { untrack } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { NAME_MAX } from "./brainstorm.js";
  import { wegPruefen } from "./leute.js";

  // eintrag: vorhandene Karte oder null (neu); anzahl: in so vielen Terminen kommt sie vor
  let { art, eintrag = null, anzahl = 0, leute, fertig, schliessen } = $props();
  const person = untrack(() => art === "person");

  let name = $state(untrack(() => eintrag?.text ?? ""));
  let aufgabe = $state(untrack(() => eintrag?.aufgabe ?? ""));
  let weg = $state(untrack(() => (eintrag?.weg ?? []).map((w) => ({ ...w }))));
  let fehler = $state({});

  async function absenden() {
    const n = leute.pruefen(art, name, eintrag?.id), w = wegPruefen(weg);
    fehler = { name: n.fehler, weg: w.fehler };
    if (n.fehler || w.fehler) throw new Error("Bitte die markierten Felder prüfen.");
    const mehr = person ? { aufgabe: aufgabe.trim(), weg: w.weg } : {};
    if (eintrag) leute.setzen(eintrag.id, { text: n.name, ...mehr });
    else leute.anlegen(art, n.name, mehr);
    fertig(eintrag ? "Gespeichert." : `${n.name} ist dabei.`);
  }
  function loeschen() {
    leute.loeschen(eintrag.id);
    fertig(`${eintrag.text} gelöscht. Strg+Z macht es rückgängig.`);
  }
  let loeschFrage = $derived(
    (anzahl ? `Kommt in ${anzahl === 1 ? "einem Termin" : `${anzahl} Terminen`} vor und fällt dort heraus. ` : "") + "Löschen? Mit Strg+Z wird alles wie vorher.",
  );
</script>

<Dialog titel={eintrag ? (person ? "Person ändern" : "Raum ändern") : person ? "Person dazu" : "Raum dazu"} knopf={eintrag ? "Speichern" : "Anlegen"} speichern={absenden} {schliessen} archiviert={eintrag ? false : undefined} loeschen={eintrag ? loeschen : null} {loeschFrage}>
  <div class="feld">
    <label for="ef-name">{person ? "Rufname" : "Name"}</label>
    <input id="ef-name" bind:value={name} maxlength={NAME_MAX} autocomplete="off" placeholder={person ? "" : "z. B. Studio 1"} aria-invalid={!!fehler.name} aria-describedby={fehler.name ? "ef-name-f" : undefined} />
    {#if fehler.name}<p class="fehlertext" id="ef-name-f">{fehler.name}</p>{/if}
  </div>
  {#if person}
    <div class="feld">
      <label for="ef-aufgabe">Aufgabe (freiwillig)</label>
      <input id="ef-aufgabe" bind:value={aufgabe} maxlength={NAME_MAX} autocomplete="off" placeholder="z. B. Regie, Licht, Spiel" />
    </div>
    <fieldset class="feld">
      <legend>Wann nicht da?</legend>
      {#each weg as w, i (w)}
        <div class="tage">
          <input type="date" bind:value={w.von} aria-label={`Nicht da, ${i + 1}. Zeitraum, erster Tag`} />
          <span>bis</span>
          <input type="date" bind:value={w.bis} aria-label={`Nicht da, ${i + 1}. Zeitraum, letzter Tag`} />
          <button type="button" class="weg" aria-label={`${i + 1}. Zeitraum entfernen`} onclick={() => weg.splice(i, 1)}>✕</button>
        </div>
      {/each}
      {#if fehler.weg}<p class="fehlertext" role="alert">{fehler.weg}</p>{/if}
      <button type="button" class="textknopf klein" onclick={() => weg.push({ von: "", bis: "" })}>{weg.length ? "Noch ein Zeitraum" : "Zeitraum eintragen"}</button>
    </fieldset>
  {/if}
</Dialog>

<style>
  .tage{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:var(--fs-sm)}
  .weg{flex:none;width:34px;height:34px;border:0;border-radius:6px;background:none;color:var(--n-text-2);font:inherit;cursor:pointer}
  .weg:hover{background:var(--n-flaeche-2)}
</style>
