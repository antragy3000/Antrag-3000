<script>
  // Seite "Spielstätten": die Bibliothek aller Orte mit ihren Räumen,
  // über Zeiträume hinweg wiederverwendet.
  // Barrierefreiheit (D2a): was das ganze Haus bietet, Anfahrt,
  // Ansprechperson; je Raum: stufenlos, Höranlage, Rollstuhl- und
  // Begleitplätze (nicht jeder Saal eines Hauses ist stufenlos erreichbar). Alles davon ist
  // öffentlich gedacht (später im Spielplan und in pretix).
  import * as b from "./bestand.js";
  import * as pub from "./publikum.js";
  import * as bst from "./bausteine.js";
  import Dialog from "./Dialog.svelte";

  let { daten, aendern } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});

  let liste = $derived(b.sichtbar(daten.spielstaetten, mitArchiv));
  let archivZahl = $derived(daten.spielstaetten.filter((s) => s.archiviert).length);

  function oeffnen(s) {
    neu = !s;
    ff = {};
    const alsFeld = (r) => ({ ...r, kapazitaet: r.kapazitaet ?? "", rollstuhl: r.rollstuhl ?? "", begleitung: r.begleitung ?? "", merkmale: r.merkmale ?? [] });
    entwurf = s
      ? JSON.parse(JSON.stringify({ ...s, raeume: s.raeume.map(alsFeld), barrierefrei: { ...pub.leerSpielstaette(), ...s.barrierefrei }, vor_ort: { ...b.leerVorOrt(), ...s.vor_ort } }))
      : { id: b.neueId(), name: "", adresse: "", raeume: [neuerRaum()], barrierefrei: pub.leerSpielstaette(), vor_ort: b.leerVorOrt(), archiviert: false };
  }
  const zu = () => (entwurf = null);

  const neuerRaum = () => ({ id: b.neueId(), name: "", kapazitaet: "", rollstuhl: "", begleitung: "", merkmale: [] });
  function raumDazu() {
    entwurf.raeume.push(neuerRaum());
  }
  function merkmal(k, an) {
    const m = entwurf.barrierefrei.merkmale;
    entwurf.barrierefrei.merkmale = an ? [...m, k] : m.filter((x) => x !== k);
  }
  function raumMerkmal(r, k, an) {
    r.merkmale = an ? [...r.merkmale, k] : r.merkmale.filter((x) => x !== k);
  }
  const raumName = (r, i) => r.name.trim() || `Raum ${i + 1}`;
  function raumWeg(i) {
    entwurf.raeume.splice(i, 1);
  }

  async function speichern() {
    const { fehler, wert } = b.spielstaettePruefen(entwurf);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => b.eintragSetzen(d, "spielstaetten", wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Spielstätten</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={() => oeffnen(null)}>+ Spielstätte</button>
</div>

{#if !liste.length}
  <div class="leer">
    <p>Hier stehen alle Orte, an denen ihr probt und spielt – mit ihren Räumen, z. B. „Studio 1“ und „Probebühne“.</p>
    <button class="knopf" onclick={() => oeffnen(null)}>Erste Spielstätte anlegen</button>
  </div>
{:else}
  <div class="tabelle-rahmen">
    <table class="tabelle">
      <thead><tr><th scope="col">Name</th><th scope="col">Adresse</th><th scope="col">Räume (Plätze)</th><th scope="col">Barrierefreiheit</th></tr></thead>
      <tbody>
        {#each liste as s (s.id)}
          <tr class:archiviert={s.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(s)}>{s.name}</button>{#if s.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td class="adresse">{s.adresse}</td>
            <td>
              {#each s.raeume.filter((r) => !r.archiviert) as r (r.id)}
                <span class="chip">{r.name}{r.kapazitaet != null ? ` (${r.kapazitaet}${r.rollstuhl ? `, davon ${r.rollstuhl} Rollstuhl` : ""})` : ""}</span>
              {:else}<span class="leise">–</span>{/each}
            </td>
            <td class="klein-text">
              {pub.merkmaleText(s.barrierefrei)}
              {#each s.raeume.filter((r) => !r.archiviert && pub.raumMerkmaleText(r)) as r (r.id)}<br />{r.name}: {pub.raumMerkmaleText(r)}{/each}
              {#if !pub.merkmaleText(s.barrierefrei) && !s.raeume.some((r) => !r.archiviert && pub.raumMerkmaleText(r))}–{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if entwurf}
  <Dialog
    titel={neu ? "Neue Spielstätte" : `${entwurf.name || "Spielstätte"} bearbeiten`}
    breit
    {speichern}
    schliessen={zu}
    archiviert={neu ? undefined : entwurf.archiviert}
    archivieren={async () => { await aendern((d) => b.archivieren(d, "spielstaetten", entwurf.id, !entwurf.archiviert)); zu(); }}
    loeschen={async () => { await aendern((d) => b.loeschen(d, "spielstaetten", entwurf.id)); zu(); }}
    gebrauchtIn={neu ? [] : b.verweise(daten, "spielstaetten", entwurf.id)}
  >
    <div class="feld">
      <label for="sp-name">Name</label>
      <input id="sp-name" bind:value={entwurf.name} placeholder="z. B. Kampnagel" autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "sp-name-f" : undefined} />
      {#if ff.name}<p class="fehlertext" id="sp-name-f">{ff.name}</p>{/if}
    </div>
    <div class="feld">
      <label for="sp-adr">Adresse</label>
      <textarea id="sp-adr" bind:value={entwurf.adresse} rows="2"></textarea>
    </div>
    <fieldset class="feld">
      <legend>Räume</legend>
      <div class="unterzeile raum kopfzeile" aria-hidden="true"><span>Name</span><span>Plätze</span><span>Rollstuhl</span><span>Begleitung</span><span></span></div>
      <div class="unterliste">
        {#each entwurf.raeume as r, i (r.id)}
          <div class="unterzeile raum">
            <div>
              <input class="eingabe" bind:value={r.name} aria-label={`Raum ${i + 1}: Name`} placeholder="Name des Raums" autocomplete="off" aria-invalid={!!ff[`raum-${i}`]} />
            </div>
            <div><input class="eingabe" bind:value={r.kapazitaet} inputmode="numeric" aria-label={`Raum ${i + 1}: Plätze insgesamt`} placeholder="Plätze" /></div>
            <div><input class="eingabe" bind:value={r.rollstuhl} inputmode="numeric" aria-label={`Raum ${i + 1}: davon Rollstuhlplätze`} placeholder="0" /></div>
            <div><input class="eingabe" bind:value={r.begleitung} inputmode="numeric" aria-label={`Raum ${i + 1}: davon Begleitplätze`} placeholder="0" /></div>
            <button type="button" class="symbolknopf" aria-label={`Raum ${i + 1}${r.name ? ` „${r.name}“` : ""} entfernen`} onclick={() => raumWeg(i)}>✕</button>
          </div>
          {#if ff[`raum-${i}`]}<p class="fehlertext">{ff[`raum-${i}`]}</p>{/if}
        {/each}
      </div>
      {#if ff.raeume}<p class="fehlertext">{ff.raeume}</p>{/if}
      <button type="button" class="knopf-2" onclick={raumDazu}>+ Raum</button>
      <p class="leise klein">Rollstuhl- und Begleitplätze sind in der Platzzahl schon enthalten. Verschiedene Bestuhlungen je Raum kommen mit der pretix-Anbindung.</p>
    </fieldset>

    <fieldset class="feld bf">
      <legend>Barrierefreiheit <span class="datenstufe">öffentlich im Spielplan</span></legend>
      <p class="unterkopf" id="sp-haus-k">Im ganzen Haus</p>
      <div class="haken-liste spalte" role="group" aria-labelledby="sp-haus-k">
        {#each pub.HAUS_MERKMALE as m (m.k)}
          <label><input type="checkbox" checked={entwurf.barrierefrei.merkmale.includes(m.k)} onchange={(e) => merkmal(m.k, e.currentTarget.checked)} /> {m.text}</label>
        {/each}
      </div>
      {#if entwurf.raeume.length}
        <p class="unterkopf" id="sp-raum-k">Je Raum</p>
        <div class="raum-bf-liste" role="group" aria-labelledby="sp-raum-k">
          {#each entwurf.raeume as r, i (r.id)}
            <div class="raum-bf" role="group" aria-label={raumName(r, i)}>
              <span class="raum-bf-name" aria-hidden="true">{raumName(r, i)}</span>
              {#each pub.RAUM_MERKMALE as m (m.k)}
                <label><input type="checkbox" checked={r.merkmale.includes(m.k)} onchange={(e) => raumMerkmal(r, m.k, e.currentTarget.checked)} /> {m.text}</label>
              {/each}
            </div>
          {/each}
        </div>
      {/if}
      <div class="feld">
        <label for="sp-anfahrt">Anfahrt und Hinweise</label>
        <textarea id="sp-anfahrt" bind:value={entwurf.barrierefrei.anfahrt} rows="2" placeholder="z. B. U3 Nordstraße (Aufzug), 3 Minuten zu Fuß. Behindertenparkplatz vor dem Haupteingang."></textarea>
      </div>
      <p class="unterkopf" id="sp-kontakt-k">Ansprechperson für Fragen zur Barrierefreiheit</p>
      <p class="leise klein" id="sp-kontakt-h">Erscheint so im öffentlichen Spielplan – am besten eine Dienst-Nummer oder -Adresse.</p>
      <div class="drei" role="group" aria-labelledby="sp-kontakt-k" aria-describedby="sp-kontakt-h">
        <div class="feld">
          <label for="sp-k-name">Name</label>
          <input id="sp-k-name" bind:value={entwurf.barrierefrei.kontakt.name} autocomplete="off" />
        </div>
        <div class="feld">
          <label for="sp-k-tel">Telefon</label>
          <input id="sp-k-tel" bind:value={entwurf.barrierefrei.kontakt.telefon} inputmode="tel" autocomplete="off" />
        </div>
        <div class="feld">
          <label for="sp-k-mail">Mail</label>
          <input id="sp-k-mail" bind:value={entwurf.barrierefrei.kontakt.email} inputmode="email" autocomplete="off" aria-invalid={!!ff["bf-email"]} aria-describedby={ff["bf-email"] ? "sp-k-mail-f" : undefined} />
          {#if ff["bf-email"]}<p class="fehlertext" id="sp-k-mail-f">{ff["bf-email"]}</p>{/if}
        </div>
      </div>
    </fieldset>

    <!-- Nur mit „Gastspiele“ – oder wenn gespeichert schon etwas darin steht. -->
    {#if bst.feldZeigen(daten, "gastspiele", daten.spielstaetten.find((x) => x.id === entwurf.id)?.vor_ort)}
    <fieldset class="feld">
      <legend>Vor Ort – für Gastspiele <span class="datenstufe">nur für Planende</span></legend>
      <p class="leise klein">Was ihr braucht, wenn ihr hier gastiert. Erscheint nicht im Spielplan; in die Gastspiel-Mappe kommt es nur, wenn ihr sie ausdruckt.</p>
      <p class="unterkopf" id="sp-vo-k">Ansprechperson vor Ort (z. B. Technische Leitung)</p>
      <div class="drei" role="group" aria-labelledby="sp-vo-k">
        <div class="feld">
          <label for="sp-vo-name">Name</label>
          <input id="sp-vo-name" bind:value={entwurf.vor_ort.name} autocomplete="off" />
        </div>
        <div class="feld">
          <label for="sp-vo-tel">Telefon</label>
          <input id="sp-vo-tel" bind:value={entwurf.vor_ort.telefon} inputmode="tel" autocomplete="off" />
        </div>
        <div class="feld">
          <label for="sp-vo-mail">Mail</label>
          <input id="sp-vo-mail" bind:value={entwurf.vor_ort.email} inputmode="email" autocomplete="off" aria-invalid={!!ff["vo-email"]} aria-describedby={ff["vo-email"] ? "sp-vo-mail-f" : undefined} />
          {#if ff["vo-email"]}<p class="fehlertext" id="sp-vo-mail-f">{ff["vo-email"]}</p>{/if}
        </div>
      </div>
      <div class="feld">
        <label for="sp-vo-technik">Technik</label>
        <textarea id="sp-vo-technik" bind:value={entwurf.vor_ort.technik} rows="3" placeholder="z. B. Bühne 8 × 6 m, Zug 7 m, 24 Dimmerkreise, Tonpult vorhanden"></textarea>
      </div>
      <div class="feld">
        <label for="sp-vo-laden">Laden und Parken</label>
        <textarea id="sp-vo-laden" bind:value={entwurf.vor_ort.laden} rows="2" placeholder="z. B. Laderampe Hof, Einfahrt über Seitenstraße, Transporter darf bis 23 Uhr stehen"></textarea>
      </div>
    </fieldset>
    {/if}
  </Dialog>
{/if}

<style>
  .raum{grid-template-columns:1fr 90px 90px 90px 38px}
  .kopfzeile{font-size:var(--fs-xs);color:var(--n-text-2);margin-bottom:4px}
  @media (max-width:640px){.raum{grid-template-columns:1fr 1fr 1fr 38px}.raum > div:first-child{grid-column:1/-1}.kopfzeile{display:none}}
  .spalte{flex-direction:column;margin-bottom:12px}
  .raum-bf-liste{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
  .raum-bf{display:grid;grid-template-columns:minmax(120px,1fr) auto auto;gap:4px 16px;align-items:center}
  .raum-bf label{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);color:var(--n-text);font-weight:400;margin:0;cursor:pointer}
  .raum-bf input{width:auto;flex:none;padding:0}
  .raum-bf-name{font-size:var(--fs-sm);font-weight:600;overflow-wrap:anywhere}
  @media (max-width:640px){.raum-bf{grid-template-columns:1fr}}
  .unterkopf{font-weight:600;margin:4px 0 2px}
  .drei{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0 10px}
  .klein{margin:4px 0 8px}
  .klein-text{font-size:var(--fs-sm)}
  .adresse{white-space:pre-line}
</style>
