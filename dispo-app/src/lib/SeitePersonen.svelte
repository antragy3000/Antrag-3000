<script>
  // Seite "Personen": alle Mitwirkenden, ob fest oder Gast.
  import * as b from "./bestand.js";
  import Dialog from "./Dialog.svelte";

  let { daten, aendern } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null); // Kopie des Eintrags im Bearbeiten-Fenster
  let neu = $state(false);
  let ff = $state({}); // Feld-Fehler

  let liste = $derived(b.sichtbar(daten.personen, mitArchiv, "rufname"));
  let archivZahl = $derived(daten.personen.filter((p) => p.archiviert).length);

  function oeffnen(p) {
    neu = !p;
    ff = {};
    entwurf = p
      ? JSON.parse(JSON.stringify(p))
      : { id: b.neueId(), rufname: "", name: "", abteilungen: [], kontakt: { email: "", telefon: "" }, archiviert: false };
  }
  const zu = () => (entwurf = null);

  async function speichern() {
    const { fehler, wert } = b.personPruefen(entwurf);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => b.eintragSetzen(d, "personen", wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Personen</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={() => oeffnen(null)}>+ Person</button>
</div>

{#if !liste.length}
  <div class="leer">
    <p>Hier stehen alle, die mitwirken – Ensemble, Technik, Gäste. Im Plan erscheinen sie mit ihrem Rufnamen.</p>
    <button class="knopf" onclick={() => oeffnen(null)}>Erste Person anlegen</button>
  </div>
{:else}
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Rufname</th><th scope="col">Name</th><th scope="col">Bereich</th><th scope="col">Kontakt</th></tr></thead>
      <tbody>
        {#each liste as p (p.id)}
          <tr class:archiviert={p.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(p)}>{p.rufname}</button>{#if p.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td>{p.name}</td>
            <td>{#each p.abteilungen as a (a)}<span class="chip">{a}</span>{/each}</td>
            <td>{p.kontakt.email}{#if p.kontakt.email && p.kontakt.telefon}<br />{/if}{p.kontakt.telefon}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if entwurf}
  <Dialog
    titel={neu ? "Neue Person" : `${entwurf.rufname || "Person"} bearbeiten`}
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : entwurf.archiviert}
    archivieren={async () => { await aendern((d) => b.archivieren(d, "personen", entwurf.id, !entwurf.archiviert)); zu(); }}
    loeschen={async () => { await aendern((d) => b.loeschen(d, "personen", entwurf.id)); zu(); }}
    gebrauchtIn={neu ? [] : b.verweise(daten, "personen", entwurf.id)}
  >
    <div class="zwei">
      <div class="feld">
        <label for="pe-ruf">Rufname</label>
        <input id="pe-ruf" bind:value={entwurf.rufname} autocomplete="off" aria-invalid={!!ff.rufname} aria-describedby={ff.rufname ? "pe-ruf-f" : undefined} />
        {#if ff.rufname}<p class="fehlertext" id="pe-ruf-f">{ff.rufname}</p>{/if}
      </div>
      <div class="feld">
        <label for="pe-name">Voller Name (freiwillig)</label>
        <input id="pe-name" bind:value={entwurf.name} autocomplete="off" />
      </div>
    </div>
    <fieldset class="feld">
      <legend>Bereich</legend>
      <div class="haken-liste">
        {#each b.ABTEILUNGEN as a (a)}
          <label><input type="checkbox" value={a} bind:group={entwurf.abteilungen} /> {a}</label>
        {/each}
      </div>
    </fieldset>
    <div class="zwei">
      <div class="feld">
        <label for="pe-mail">E-Mail</label>
        <input id="pe-mail" type="email" bind:value={entwurf.kontakt.email} autocomplete="off" aria-invalid={!!ff.email} aria-describedby={ff.email ? "pe-mail-f" : undefined} />
        {#if ff.email}<p class="fehlertext" id="pe-mail-f">{ff.email}</p>{/if}
      </div>
      <div class="feld">
        <label for="pe-tel">Telefon</label>
        <input id="pe-tel" type="tel" bind:value={entwurf.kontakt.telefon} autocomplete="off" />
      </div>
    </div>
    <p class="leise klein">Kontaktdaten bleiben verschlüsselt auf diesem Computer. Mitwirkende sehen später nur Rufnamen.</p>
  </Dialog>
{/if}
