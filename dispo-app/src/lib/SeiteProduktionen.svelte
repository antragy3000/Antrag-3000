<script>
  // Seite "Produktionen": Stücke oder Programmpunkte mit Besetzung
  // (Rolle -> Person). Die Besetzung verweist auf die Person, sie wird nicht
  // abgeschrieben – so ziehen später alle Termine mit, wenn sie sich ändert.
  import * as b from "./bestand.js";
  import Dialog from "./Dialog.svelte";

  let { daten, aendern, zuPersonen } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});

  let liste = $derived(b.sichtbar(daten.produktionen, mitArchiv, "titel"));
  let archivZahl = $derived(daten.produktionen.filter((p) => p.archiviert).length);
  const rufname = (id) => daten.personen.find((p) => p.id === id)?.rufname ?? "";
  // Auswahl: aktive Personen, dazu die schon eingetragene, falls archiviert.
  const personenFuer = (aktuell) =>
    b.sichtbar(daten.personen.filter((p) => !p.archiviert || p.id === aktuell), true, "rufname");

  function oeffnen(p) {
    neu = !p;
    ff = {};
    entwurf = p
      ? JSON.parse(JSON.stringify({ ...p, dauer_min: p.dauer_min ?? "", pause_min: p.pause_min ?? "" }))
      : { id: b.neueId(), titel: "", dauer_min: "", pause_min: "", besetzung: [], archiviert: false };
  }
  const zu = () => (entwurf = null);

  async function speichern() {
    const { fehler, wert } = b.produktionPruefen(entwurf, daten.personen);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => b.eintragSetzen(d, "produktionen", wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Produktionen</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={() => oeffnen(null)}>+ Produktion</button>
</div>

{#if !liste.length}
  <div class="leer">
    <p>Eine Produktion ist ein Stück oder Programmpunkt. Sie kann in mehreren Zeiträumen vorkommen, z. B. bei Wiederaufnahme oder Tour.</p>
    <button class="knopf" onclick={() => oeffnen(null)}>Erste Produktion anlegen</button>
  </div>
{:else}
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Titel</th><th scope="col">Dauer</th><th scope="col">Besetzung</th></tr></thead>
      <tbody>
        {#each liste as p (p.id)}
          <tr class:archiviert={p.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(p)}>{p.titel}</button>{#if p.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td>{b.dauerText(p.dauer_min)}{#if p.pause_min} <span class="leise">(Pause {p.pause_min} min)</span>{/if}</td>
            <td>
              {#each p.besetzung as z (z.id)}
                <span class="chip">{z.rolle ? `${z.rolle}: ` : ""}{rufname(z.person_id) || "offen"}</span>
              {:else}<span class="leise">–</span>{/each}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if entwurf}
  <Dialog
    titel={neu ? "Neue Produktion" : `${entwurf.titel || "Produktion"} bearbeiten`}
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : entwurf.archiviert}
    archivieren={async () => { await aendern((d) => b.archivieren(d, "produktionen", entwurf.id, !entwurf.archiviert)); zu(); }}
    loeschen={async () => { await aendern((d) => b.loeschen(d, "produktionen", entwurf.id)); zu(); }}
    gebrauchtIn={neu ? [] : b.verweise(daten, "produktionen", entwurf.id)}
  >
    <div class="feld">
      <label for="pr-titel">Titel</label>
      <input id="pr-titel" bind:value={entwurf.titel} autocomplete="off" aria-invalid={!!ff.titel} aria-describedby={ff.titel ? "pr-titel-f" : undefined} />
      {#if ff.titel}<p class="fehlertext" id="pr-titel-f">{ff.titel}</p>{/if}
    </div>
    <div class="zwei">
      <div class="feld">
        <label for="pr-dauer">Dauer in Minuten</label>
        <input id="pr-dauer" bind:value={entwurf.dauer_min} inputmode="numeric" aria-invalid={!!ff.dauer_min} aria-describedby={ff.dauer_min ? "pr-dauer-f" : undefined} />
        {#if ff.dauer_min}<p class="fehlertext" id="pr-dauer-f">{ff.dauer_min}</p>{/if}
      </div>
      <div class="feld">
        <label for="pr-pause">Pause in Minuten</label>
        <input id="pr-pause" bind:value={entwurf.pause_min} inputmode="numeric" aria-invalid={!!ff.pause_min} aria-describedby={ff.pause_min ? "pr-pause-f" : undefined} />
        {#if ff.pause_min}<p class="fehlertext" id="pr-pause-f">{ff.pause_min}</p>{/if}
      </div>
    </div>
    <fieldset class="feld">
      <legend>Besetzung</legend>
      {#if !daten.personen.some((p) => !p.archiviert)}
        <p class="leise klein">Noch keine Personen angelegt. Du kannst Rollen schon eintragen und die Personen später zuordnen{#if zuPersonen} – oder <button type="button" class="textknopf" onclick={() => { zu(); zuPersonen(); }}>zuerst Personen anlegen</button>{/if}.</p>
      {/if}
      <div class="unterliste">
        {#each entwurf.besetzung as z, i (z.id)}
          <div class="unterzeile rolle">
            <input class="eingabe" bind:value={z.rolle} aria-label={`Zeile ${i + 1}: Rolle oder Aufgabe`} placeholder="Rolle oder Aufgabe" autocomplete="off" aria-invalid={!!ff[`besetzung-${i}`]} />
            <select class="eingabe" bind:value={z.person_id} aria-label={`Zeile ${i + 1}: Person`}>
              <option value={null}>– noch offen –</option>
              {#each personenFuer(z.person_id) as p (p.id)}<option value={p.id}>{p.rufname}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
            </select>
            <button type="button" class="symbolknopf" aria-label={`Zeile ${i + 1}${z.rolle ? ` „${z.rolle}“` : ""} entfernen`} onclick={() => entwurf.besetzung.splice(i, 1)}>✕</button>
          </div>
          {#if ff[`besetzung-${i}`]}<p class="fehlertext">{ff[`besetzung-${i}`]}</p>{/if}
        {/each}
      </div>
      <button type="button" class="knopf-2" onclick={() => entwurf.besetzung.push({ id: b.neueId(), rolle: "", person_id: null })}>+ Rolle</button>
    </fieldset>
  </Dialog>
{/if}

<style>
  .rolle{grid-template-columns:1fr 1fr 38px}
</style>
