<script>
  // Seite "Produktionen": Stücke oder Programmpunkte mit Besetzung
  // (Rolle -> Person). Die Besetzung verweist auf die Person, sie wird nicht
  // abgeschrieben – so ziehen später alle Termine mit, wenn sie sich ändert.
  // Inhaltshinweise (D2a): gelten für jede Vorstellung, öffentlich.
  import * as b from "./bestand.js";
  import * as pub from "./publikum.js";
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
      ? JSON.parse(JSON.stringify({ ...p, dauer_min: p.dauer_min ?? "", pause_min: p.pause_min ?? "", gruppen: p.gruppen ?? [], inhaltshinweise: p.inhaltshinweise ?? [], ticketlink: p.ticketlink ?? "" }))
      : { id: b.neueId(), titel: "", dauer_min: "", pause_min: "", besetzung: [], gruppen: [], inhaltshinweise: [], ticketlink: "", archiviert: false };
  }
  // Rolle in einer Gruppe an- oder abhaken.
  function rolleUmschalten(g, rolleId, an) {
    g.rollen = an ? [...g.rollen, rolleId] : g.rollen.filter((id) => id !== rolleId);
  }
  const rollenName = (z, i) => z.rolle || rufname(z.person_id) || `Zeile ${i + 1}`;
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
    breit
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
    <div class="feld">
      <label for="pr-ticket">Ticketlink <span class="leise">(freiwillig)</span> <span class="datenstufe">öffentlich im Spielplan</span></label>
      <input id="pr-ticket" bind:value={entwurf.ticketlink} inputmode="url" placeholder="https://…" autocomplete="off" aria-invalid={!!ff.ticketlink} aria-describedby={ff.ticketlink ? "pr-ticket-f" : undefined} />
      {#if ff.ticketlink}<p class="fehlertext" id="pr-ticket-f">{ff.ticketlink}</p>{/if}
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
    <fieldset class="feld">
      <legend>Gruppen</legend>
      <p class="leise klein">Eine Gruppe fasst Rollen zusammen, z. B. „Szene 3“. Im Termin wählst du dann die Gruppe statt einzelner Personen – nach einer Umbesetzung stimmt sie weiter.</p>
      {#each entwurf.gruppen as g, i (g.id)}
        <div class="gruppe">
          <div class="unterzeile gkopf">
            <input class="eingabe" bind:value={g.name} aria-label={`Gruppe ${i + 1}: Name`} placeholder="z. B. Szene 3" autocomplete="off" aria-invalid={!!ff[`gruppe-${i}`]} />
            <button type="button" class="symbolknopf" aria-label={`Gruppe ${i + 1}${g.name ? ` „${g.name}“` : ""} entfernen`} onclick={() => entwurf.gruppen.splice(i, 1)}>✕</button>
          </div>
          {#if ff[`gruppe-${i}`]}<p class="fehlertext">{ff[`gruppe-${i}`]}</p>{/if}
          {#if entwurf.besetzung.length}
            <div class="haken-liste" role="group" aria-label={`Rollen in Gruppe ${g.name || i + 1}`}>
              {#each entwurf.besetzung as z, j (z.id)}
                <label><input type="checkbox" checked={g.rollen.includes(z.id)} onchange={(e) => rolleUmschalten(g, z.id, e.currentTarget.checked)} /> {rollenName(z, j)}</label>
              {/each}
            </div>
          {:else}
            <p class="leise klein">Trage oben zuerst Rollen ein.</p>
          {/if}
        </div>
      {/each}
      {#if ff.gruppen}<p class="fehlertext">{ff.gruppen}</p>{/if}
      <button type="button" class="knopf-2" onclick={() => entwurf.gruppen.push({ id: b.neueId(), name: "", rollen: [] })}>+ Gruppe</button>
    </fieldset>
    <fieldset class="feld">
      <legend>Inhaltshinweise <span class="datenstufe">öffentlich im Spielplan</span></legend>
      <p class="leise klein">Was das Publikum vorher wissen sollte, z. B. Stroboskop-Licht oder Nebel – mit ungefährem Zeitpunkt im Stück.</p>
      <div class="unterliste">
        {#each entwurf.inhaltshinweise as h, i (h.id)}
          <div class="unterzeile inhalt">
            <select class="eingabe" bind:value={h.art} aria-label={`Hinweis ${i + 1}: Art`}>
              {#each pub.HINWEIS_ARTEN as a (a.k)}<option value={a.k}>{a.text}</option>{/each}
            </select>
            <input class="eingabe" bind:value={h.text} aria-label={`Hinweis ${i + 1}: Beschreibung${h.art === "thema" || h.art === "sonstiges" ? "" : " (freiwillig)"}`} placeholder={h.art === "thema" ? "z. B. Gewalt, Suizid" : h.art === "sonstiges" ? "Worum geht es?" : "Beschreibung (freiwillig)"} autocomplete="off" aria-invalid={!!ff[`inhalt-${i}`]} />
            <input class="eingabe" bind:value={h.zeitpunkt} aria-label={`Hinweis ${i + 1}: Zeitpunkt (freiwillig)`} placeholder="z. B. ca. Minute 40" autocomplete="off" />
            <button type="button" class="symbolknopf" aria-label={`Hinweis ${i + 1} entfernen`} onclick={() => entwurf.inhaltshinweise.splice(i, 1)}>✕</button>
          </div>
          {#if ff[`inhalt-${i}`]}<p class="fehlertext">{ff[`inhalt-${i}`]}</p>{/if}
        {/each}
      </div>
      <button type="button" class="knopf-2" onclick={() => entwurf.inhaltshinweise.push({ id: b.neueId(), art: "stroboskop", text: "", zeitpunkt: "" })}>+ Inhaltshinweis</button>
    </fieldset>
  </Dialog>
{/if}

<style>
  .rolle{grid-template-columns:1fr 1fr 38px}
  .inhalt{grid-template-columns:170px 1fr 160px 38px}
  @media (max-width:640px){.inhalt{grid-template-columns:1fr 38px}.inhalt > :nth-child(2),.inhalt > :nth-child(3){grid-column:1/-1}.inhalt > button{grid-row:1;grid-column:2}}
  .gkopf{grid-template-columns:1fr 38px;margin-bottom:6px}
  .gruppe{border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px;margin-bottom:8px}
  .klein{margin:0 0 8px}
</style>
