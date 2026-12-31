<script>
  // Fenster "Gastspiel bearbeiten" (Etappe D2d). Termine ordnet man im
  // Termin-Fenster zu („Gehört zum Gastspiel“) oder legt sie auf der Seite
  // Gastspiele mit „+ Termin“ an.
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as g from "./gastspiele.js";

  let { daten, gastspiel, neu, aendern, schliessen } = $props();

  let entwurf = $state(
    JSON.parse(JSON.stringify({ ...g.leerGastspiel(gastspiel.id), ...gastspiel, kontakt: { ...g.leerKontakt(), ...gastspiel.kontakt }, unterkunft: { ...g.leerUnterkunft(), ...gastspiel.unterkunft } })),
  );
  let ff = $state({});
  const produktionen = b.sichtbar(daten.produktionen.filter((p) => !p.archiviert || p.id === gastspiel.produktion_id), true, "titel");
  const orte = b.sichtbar(daten.spielstaetten.filter((s) => s.id === gastspiel.spielstaette_id || (!s.archiviert && !b.istEigenerOrt(s))), true);

  async function speichern() {
    const { fehler, wert } = g.gastspielPruefen($state.snapshot(entwurf), daten);
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => g.gastspielSetzen(d, wert));
    schliessen(wert.id);
  }
</script>

<Dialog
  titel={neu ? "Neues Gastspiel" : `${gastspiel.name || "Gastspiel"} bearbeiten`}
  breit
  {speichern}
  schliessen={() => schliessen(null)}
  archiviert={neu ? undefined : entwurf.archiviert}
  archivieren={async () => { await aendern((d) => g.gastspielArchivieren(d, entwurf.id, !entwurf.archiviert)); schliessen(entwurf.id); }}
  loeschen={async () => { await aendern((d) => g.gastspielLoeschen(d, entwurf.id)); schliessen(null); }}
  gebrauchtIn={neu ? [] : g.gastspielVerweise(daten, entwurf.id)}
>
  <div class="feld">
    <label for="gs-name">Name</label>
    <input id="gs-name" bind:value={entwurf.name} placeholder="z. B. Leipzig, Januar 2027" autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "gs-name-f" : undefined} />
    {#if ff.name}<p class="fehlertext" id="gs-name-f">{ff.name}</p>{/if}
  </div>
  <div class="zwei">
    <div class="feld">
      <label for="gs-prod">Produktion</label>
      <select id="gs-prod" bind:value={entwurf.produktion_id}>
        <option value={null}>– keine –</option>
        {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
      </select>
    </div>
    <div class="feld">
      <label for="gs-ort">Spielstätte</label>
      <select id="gs-ort" bind:value={entwurf.spielstaette_id} aria-describedby="gs-ort-h">
        <option value={null}>– noch offen –</option>
        {#each orte as s (s.id)}<option value={s.id}>{s.name}{s.archiviert ? " (archiviert)" : ""}</option>{/each}
      </select>
      <p class="leise klein" id="gs-ort-h">Fehlt der Ort? Erst unter Bestand → Spielstätten & Räume anlegen. Dort steht auch „Vor Ort“ (Technik, Laden, Ansprechperson).</p>
    </div>
  </div>

  <fieldset class="feld">
    <legend>Ansprechperson beim Gastgeber <span class="datenstufe">nur für Planende</span></legend>
    <div class="vier">
      <div class="feld">
        <label for="gs-k-name">Name</label>
        <input id="gs-k-name" bind:value={entwurf.kontakt.name} autocomplete="off" />
      </div>
      <div class="feld">
        <label for="gs-k-rolle">Aufgabe</label>
        <input id="gs-k-rolle" bind:value={entwurf.kontakt.rolle} placeholder="z. B. Produktionsleitung" autocomplete="off" />
      </div>
      <div class="feld">
        <label for="gs-k-tel">Telefon</label>
        <input id="gs-k-tel" bind:value={entwurf.kontakt.telefon} inputmode="tel" autocomplete="off" />
      </div>
      <div class="feld">
        <label for="gs-k-mail">Mail</label>
        <input id="gs-k-mail" bind:value={entwurf.kontakt.email} inputmode="email" autocomplete="off" aria-invalid={!!ff.email} aria-describedby={ff.email ? "gs-k-mail-f" : undefined} />
        {#if ff.email}<p class="fehlertext" id="gs-k-mail-f">{ff.email}</p>{/if}
      </div>
    </div>
  </fieldset>

  <fieldset class="feld">
    <legend>Unterkunft <span class="datenstufe">nur für Planende</span></legend>
    <div class="zwei">
      <div class="feld">
        <label for="gs-u-name">Name</label>
        <input id="gs-u-name" bind:value={entwurf.unterkunft.name} placeholder="z. B. Hotel Am Markt" autocomplete="off" />
      </div>
      <div class="feld">
        <label for="gs-u-tel">Telefon</label>
        <input id="gs-u-tel" bind:value={entwurf.unterkunft.telefon} inputmode="tel" autocomplete="off" />
      </div>
    </div>
    <div class="zwei">
      <div class="feld">
        <label for="gs-u-adr">Adresse</label>
        <textarea id="gs-u-adr" bind:value={entwurf.unterkunft.adresse} rows="2"></textarea>
      </div>
      <div class="feld">
        <label for="gs-u-hinw">Zimmer, Check-in, Frühstück</label>
        <textarea id="gs-u-hinw" bind:value={entwurf.unterkunft.hinweise} rows="2" placeholder="z. B. 4 Doppelzimmer, Check-in ab 15 Uhr"></textarea>
      </div>
    </div>
  </fieldset>

  <div class="feld">
    <label for="gs-anreise">Anreise und Abreise</label>
    <textarea id="gs-anreise" bind:value={entwurf.anreise} rows="2" placeholder="z. B. Transporter ab Proberaum (Fahrer Ben), Team mit ICE 1543 ab Hamburg 08:24"></textarea>
    <p class="leise klein">Die Zeiten selbst tragt ihr als Termine der Art „Reise“ ein – dann stehen sie im Ablauf.</p>
  </div>
  <div class="feld">
    <label for="gs-rider">Technik-Rider und Absprachen</label>
    <textarea id="gs-rider" bind:value={entwurf.rider} rows="3" placeholder="z. B. Rider v3 am 12.11. geschickt, Nebel genehmigt, 2 Techniker:innen vom Haus"></textarea>
  </div>
  <div class="feld">
    <label for="gs-notiz">Interne Notiz <span class="datenstufe">nur dieser Rechner</span></label>
    <textarea id="gs-notiz" bind:value={entwurf.notiz} rows="2"></textarea>
  </div>
</Dialog>

<style>
  .zwei{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 12px}
  .vier{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0 10px}
</style>
