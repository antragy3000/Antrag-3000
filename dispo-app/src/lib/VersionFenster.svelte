<script>
  // Fenster "Neue Version" / "Version umbenennen" (Etappe D2f-1).
  // Neu: Name, Grundlage (Kopie des Plans, leer, Kopie einer Version) und
  // der Ausschnitt (Tage, auf Wunsch nur bestimmte Produktionen / Räume).
  // Bestehend: nur Name und Archiv – der Ausschnitt bleibt, wie er beim
  // Anlegen war (sonst passt der gemerkte Stand „basis“ nicht mehr).
  // Versionen werden nicht gelöscht, nur archiviert (Konzept).
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as v from "./versionen.js";

  let { daten, version = null, aendern, schliessen, heute, fertig = () => {} } = $props();

  const neu = !version;
  let entwurf = $state({
    id: version?.id ?? b.neueId(),
    name: version?.name ?? "",
    grundlage: "plan",
    von_version: "",
    ausschnitt: { von: heute, bis: t.tagPlus(heute, 27), produktionen: [], raeume: [] },
  });
  let ff = $state({});

  const produktionen = b.sichtbar(daten.produktionen, false, "titel");
  const raeume = t.raumAuswahl(daten);
  const quellen = (daten.versionen ?? []).filter((x) => !x.archiviert);

  // Vorschau: Wie viele Termine des Plans liegen im Ausschnitt?
  let vorschau = $derived.by(() => {
    if (!neu) return "";
    if (entwurf.grundlage === "version") {
      const q = v.versionFinden(daten, entwurf.von_version);
      return q ? `Übernimmt Ausschnitt und ${q.termine.length === 1 ? "1 Termin" : `${q.termine.length} Termine`} von „${q.name}“.` : "";
    }
    const a = $state.snapshot(entwurf.ausschnitt);
    if (!b.datumGueltig(a.von) || !b.datumGueltig(a.bis) || a.bis < a.von) return "";
    const n = v.planImAusschnitt(daten, a).length;
    const was = n === 1 ? "1 Termin" : `${n} Termine`;
    return entwurf.grundlage === "plan" ? `Im Ausschnitt liegen ${was} des gültigen Plans – sie werden kopiert.` : `Im Ausschnitt liegen ${was} des gültigen Plans – die Version beginnt ohne sie.`;
  });

  function umschalten(liste, id, an) {
    const a = entwurf.ausschnitt[liste];
    entwurf.ausschnitt[liste] = an ? [...a, id] : a.filter((x) => x !== id);
  }

  async function speichern() {
    if (!neu) {
      if (!b.text(entwurf.name, 80)) {
        ff = { name: "Bitte einen Namen eintragen." };
        throw new Error("Bitte die markierten Angaben prüfen.");
      }
      await aendern((d) => v.versionAendern(d, version.id, { name: entwurf.name }));
      schliessen();
      return;
    }
    const { fehler, wert } = v.versionPruefen($state.snapshot(entwurf), daten, new Date().toISOString());
    ff = fehler;
    if (!wert) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => v.versionSetzen(d, wert));
    fertig(wert.id);
    schliessen();
  }
  const beschr = (feld, id) => (ff[feld] ? id : undefined);
</script>

<Dialog
  titel={neu ? "Neue Version" : "Version umbenennen"}
  knopf={neu ? "Version anlegen" : "Speichern"}
  {speichern}
  {schliessen}
  archiviert={neu ? undefined : !!version.archiviert}
  archivieren={neu || version.status === "festgelegt" ? null : async () => { await aendern((d) => v.versionAendern(d, version.id, { archiviert: !version.archiviert })); schliessen(); }}
>
  <div class="feld">
    <label for="ve-name">Name</label>
    <input id="ve-name" bind:value={entwurf.name} maxlength="80" placeholder="z. B. B: Premiere eine Woche später" autocomplete="off" aria-invalid={!!ff.name} aria-describedby={beschr("name", "ve-name-f")} />
    {#if ff.name}<p class="fehlertext" id="ve-name-f">{ff.name}</p>{/if}
  </div>

  {#if neu}
    <fieldset class="feld">
      <legend>Womit beginnt die Version?</legend>
      <div class="haken-liste">
        {#each v.GRUNDLAGEN as g (g.wert)}
          {#if g.wert !== "version" || quellen.length}
            <label><input type="radio" name="ve-grundlage" value={g.wert} bind:group={entwurf.grundlage} /> {g.text}</label>
          {/if}
        {/each}
      </div>
    </fieldset>

    {#if entwurf.grundlage === "version"}
      <div class="feld">
        <label for="ve-quelle">Welche Version?</label>
        <select id="ve-quelle" bind:value={entwurf.von_version} aria-invalid={!!ff.von_version} aria-describedby={beschr("von_version", "ve-quelle-f")}>
          <option value="">– bitte wählen –</option>
          {#each quellen as q (q.id)}<option value={q.id}>{q.name}</option>{/each}
        </select>
        {#if ff.von_version}<p class="fehlertext" id="ve-quelle-f">{ff.von_version}</p>{/if}
      </div>
    {:else}
      <fieldset class="feld">
        <legend>Ausschnitt</legend>
        <div class="zwei">
          <div class="feld">
            <label for="ve-von">Erster Tag</label>
            <input id="ve-von" type="date" bind:value={entwurf.ausschnitt.von} aria-invalid={!!ff.von} aria-describedby={beschr("von", "ve-von-f")} />
            {#if ff.von}<p class="fehlertext" id="ve-von-f">{ff.von}</p>{/if}
          </div>
          <div class="feld">
            <label for="ve-bis">Letzter Tag</label>
            <input id="ve-bis" type="date" bind:value={entwurf.ausschnitt.bis} aria-invalid={!!ff.bis} aria-describedby={beschr("bis", "ve-bis-f")} />
            {#if ff.bis}<p class="fehlertext" id="ve-bis-f">{ff.bis}</p>{/if}
          </div>
        </div>
        {#if produktionen.length > 1}
          <p class="unterkopf" id="ve-prod-k">Nur diese Produktionen <span class="leise">(nichts angehakt = alle)</span></p>
          <div class="haken-liste" role="group" aria-labelledby="ve-prod-k">
            {#each produktionen as p (p.id)}
              <label><input type="checkbox" checked={entwurf.ausschnitt.produktionen.includes(p.id)} onchange={(e) => umschalten("produktionen", p.id, e.currentTarget.checked)} /> {p.titel}</label>
            {/each}
          </div>
        {/if}
        {#if raeume.flatMap((x) => x.raeume).length > 1}
          <p class="unterkopf" id="ve-raum-k">Nur diese Räume <span class="leise">(nichts angehakt = alle)</span></p>
          <div class="haken-liste" role="group" aria-labelledby="ve-raum-k">
            {#each raeume as gr (gr.id)}
              {#each gr.raeume as r (r.id)}
                <label><input type="checkbox" checked={entwurf.ausschnitt.raeume.includes(r.id)} onchange={(e) => umschalten("raeume", r.id, e.currentTarget.checked)} /> {gr.name === r.name ? r.name : `${gr.name} – ${r.name}`}</label>
              {/each}
            {/each}
          </div>
        {/if}
      </fieldset>
    {/if}
    <p class="leise klein" aria-live="polite">{vorschau}</p>
  {:else}
    <p class="leise klein">Ausschnitt: {v.ausschnittText(daten, version.ausschnitt)}. Er bleibt, wie er beim Anlegen war.</p>
    {#if version.status === "festgelegt"}<p class="leise klein">Diese Version ist festgelegt und bleibt archiviert. Zum Weiterplanen legt eine neue Version als Kopie des gültigen Plans an – der entspricht jetzt dieser Version.</p>{/if}
  {/if}
</Dialog>

<style>
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
  .unterkopf{font-size:var(--fs-sm);font-weight:600;margin:8px 0 4px}
  .haken-liste{display:flex;flex-direction:column;gap:4px}
  .haken-liste label{display:flex;align-items:center;gap:8px;font-weight:400}
  .haken-liste input{width:auto}
</style>
