<script>
  // Seite "Spielplan" (Etappe D2b): der öffentliche Spielplan für Website
  // und Presse – als PDF, Webseite (HTML) oder Tabelle (CSV).
  //
  // Die Vorschau unten zeigt GENAU das Modell, aus dem alle drei Dateien
  // entstehen (spielplan.js). Was dort nicht steht, steht auch in keiner
  // Datei. Personen kommen nie vor; Entwürfe und als „nicht öffentlich“
  // markierte Vorstellungen auch nicht.
  import * as sp from "./spielplan.js";
  import * as t from "./termine.js";
  import { datumGueltig } from "./bestand.js";
  import { pdfSpeichern, textSpeichern } from "./tresor.js";

  let { daten, heute } = $props();

  // Vorschlag: der Zeitraum, in dem heute liegt (sonst der nächste), sonst 3 Monate.
  const zeitraeume = daten.zeitraeume.filter((z) => !z.archiviert).toSorted((a, b) => (a.von < b.von ? -1 : 1));
  const start = zeitraeume.find((z) => z.von <= heute && z.bis >= heute) ?? zeitraeume.find((z) => z.von > heute) ?? null;
  let wahl = $state(start?.id ?? "frei");
  let von = $state(start?.von ?? heute);
  let bis = $state(start?.bis ?? t.tagPlus(heute, 90));
  let ueberschrift = $state(daten.name);
  let abgesagte = $state(false);
  let ohne = $state([]); // abgewählte Produktionen

  function zeitraumGewaehlt() {
    const z = zeitraeume.find((x) => x.id === wahl);
    if (z) {
      von = z.von;
      bis = z.bis;
    }
  }

  let gueltig = $derived(datumGueltig(von) && datumGueltig(bis) && von <= bis);
  // Produktionen mit öffentlichen Vorstellungen im Zeitraum (zum Abwählen).
  let kandidaten = $derived.by(() => {
    if (!gueltig) return [];
    const ids = new Set(sp.oeffentlicheVorstellungen(daten, von, bis, { abgesagte }).map((x) => x.produktion_id));
    return daten.produktionen.filter((p) => ids.has(p.id));
  });
  let auswahl = $derived(ohne.length ? kandidaten.filter((p) => !ohne.includes(p.id)).map((p) => p.id) : null);
  let modell = $derived(gueltig ? sp.spielplanModell(daten, { von, bis, ueberschrift: ueberschrift.trim(), stand: heute, produktionen: auswahl, abgesagte }) : null);

  // Was fehlt – damit niemand sich wundert.
  let fehlt = $derived.by(() => {
    if (!gueltig) return { entwurf: 0, intern: 0 };
    const im = daten.termine.filter((x) => x.art === "vorstellung" && x.datum >= von && x.datum <= bis);
    return {
      entwurf: im.filter((x) => x.status === "entwurf").length,
      intern: im.filter((x) => x.status === "fest" && x.oeffentlich === false).length,
    };
  });

  function produktionUmschalten(id, an) {
    ohne = an ? ohne.filter((x) => x !== id) : [...ohne, id];
  }

  let meldung = $state("");
  let fehler = $state("");
  let arbeitet = $state(false);
  const dateiName = () => `Spielplan ${von} bis ${bis} ${modell.ueberschrift}`;
  async function speichern(art) {
    if (!modell) return;
    meldung = "";
    fehler = "";
    arbeitet = true;
    try {
      const pfad =
        art === "pdf"
          ? await pdfSpeichern(sp.alsDok(modell), dateiName())
          : await textSpeichern(art === "html" ? sp.alsHtml(modell) : sp.alsCsv(modell), dateiName(), art);
      if (pfad) meldung = `Gespeichert: ${pfad}`;
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
  const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Öffentlicher Spielplan</h1>
</div>
<p class="einl">Für eure Website und die Presse: alle festen, öffentlichen Vorstellungen mit Ort, Barrierefreiheit, Inhaltshinweisen und Ticketlink. Namen von Mitwirkenden, Proben und interne Notizen stehen nie darin.</p>

<div class="filter">
  <div class="feld">
    <label for="spl-zr">Zeitraum</label>
    <select id="spl-zr" bind:value={wahl} onchange={zeitraumGewaehlt}>
      {#each zeitraeume as z (z.id)}<option value={z.id}>{z.name}</option>{/each}
      <option value="frei">Eigene Daten</option>
    </select>
  </div>
  <div class="feld">
    <label for="spl-von">Von</label>
    <input id="spl-von" type="date" bind:value={von} oninput={() => (wahl = "frei")} />
  </div>
  <div class="feld">
    <label for="spl-bis">Bis</label>
    <input id="spl-bis" type="date" bind:value={bis} oninput={() => (wahl = "frei")} aria-invalid={!gueltig} aria-describedby={!gueltig ? "spl-bis-f" : undefined} />
    {#if !gueltig}<p class="fehlertext" id="spl-bis-f">Bitte zwei Daten wählen, das Ende nicht vor dem Anfang.</p>{/if}
  </div>
  <div class="feld breit">
    <label for="spl-titel">Überschrift</label>
    <input id="spl-titel" bind:value={ueberschrift} placeholder={daten.name} autocomplete="off" />
  </div>
</div>

<div class="filter2">
  {#if kandidaten.length > 1}
    <fieldset class="feld">
      <legend>Produktionen</legend>
      <div class="haken-liste">
        {#each kandidaten as p (p.id)}
          <label><input type="checkbox" checked={!ohne.includes(p.id)} onchange={(e) => produktionUmschalten(p.id, e.currentTarget.checked)} /> {p.titel}</label>
        {/each}
      </div>
    </fieldset>
  {/if}
  <label class="haken"><input type="checkbox" bind:checked={abgesagte} /> <span>Abgesagte Vorstellungen zeigen (als „Abgesagt“)</span></label>
</div>

<div class="aktionen">
  <button class="knopf" disabled={!modell || arbeitet} onclick={() => speichern("pdf")}>Als PDF …</button>
  <button class="knopf-2" disabled={!modell || arbeitet} onclick={() => speichern("html")}>Als Webseite …</button>
  <button class="knopf-2" disabled={!modell || arbeitet} onclick={() => speichern("csv")}>Als Tabelle (CSV) …</button>
</div>
<p class="meldung-text" role="status">{meldung}</p>
{#if fehler}<p class="fehlertext" role="alert">{fehler}</p>{/if}

{#if modell}
  <section class="vorschau" aria-labelledby="spl-vorschau">
    <h2 id="spl-vorschau">Vorschau – genau das steht in den Dateien</h2>
    {#if fehlt.entwurf || fehlt.intern}
      <p class="hinweis">
        Nicht dabei:
        {[fehlt.entwurf ? `${zahl(fehlt.entwurf, "Vorstellung ist", "Vorstellungen sind")} noch Entwurf` : "", fehlt.intern ? `${zahl(fehlt.intern, "Vorstellung ist", "Vorstellungen sind")} als nicht öffentlich markiert` : ""].filter(Boolean).join("; ")}.
      </p>
    {/if}
    <p class="leise">Spielplan – {modell.ueberschrift} · {modell.zeitraum}</p>
    {#if modell.vorstellungen.length}
      <div class="tabelle-rahmen">
        <table class="tabelle">
          <caption class="nur-vorleser">Vorstellungen</caption>
          <thead><tr><th scope="col">Wann</th><th scope="col">Was</th><th scope="col">Wo</th><th scope="col">Barrierefrei</th></tr></thead>
          <tbody>
            {#each modell.vorstellungen as v, i (i)}
              <tr class:abgesagt={v.abgesagt}>
                <td>{v.tag}<br />{v.zeit}</td>
                <td>{#if v.abgesagt}<b>Abgesagt:</b> {/if}{v.produktion || "Vorstellung"}{#if v.titel}<br /><span class="leise">{v.titel}</span>{/if}</td>
                <td>{[v.raum, v.spielstaette].filter(Boolean).join(" · ") || "–"}</td>
                <td>{v.angebote || "–"}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p>In diesem Zeitraum sind keine öffentlichen Vorstellungen geplant.</p>
    {/if}

    {#if modell.produktionen.length}
      <h3>Die Stücke</h3>
      <ul class="liste">
        {#each modell.produktionen as p, i (i)}
          <li>
            <b>{p.titel}</b>{#if p.dauer} ({p.dauer}){/if}
            {#if p.inhaltshinweise.length}<br />Inhaltshinweise: {p.inhaltshinweise.join(" · ")}{/if}
            <br />Tickets: {p.ticketlink || "kein Link (Seite Produktionen)"}
          </li>
        {/each}
      </ul>
    {/if}
    {#if modell.spielstaetten.length}
      <h3>Spielstätten und Barrierefreiheit</h3>
      <ul class="liste">
        {#each modell.spielstaetten as s, i (i)}
          <li>
            <b>{s.name}</b>{#if s.adresse} – {s.adresse.replace(/\n/g, ", ")}{/if}
            <br />Barrierefreiheit: {s.merkmale || "keine Angaben (Seite Spielstätten)"}
            {#each s.raeume.filter((r) => r.rollstuhl) as r, j (j)}<br />{r.name}: {r.rollstuhl}{/each}
            {#if s.anfahrt}<br />Anfahrt: {s.anfahrt.replace(/\n/g, " ")}{/if}
            {#if s.kontakt.name || s.kontakt.telefon || s.kontakt.email}<br />Fragen zur Barrierefreiheit: {[s.kontakt.name, s.kontakt.telefon, s.kontakt.email].filter(Boolean).join(" · ")} <span class="leise">(nicht in der CSV)</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .einl{max-width:760px;margin:0 0 14px}
  .filter{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 12px;max-width:900px}
  .filter .breit{grid-column:span 2}
  @media (max-width:560px){.filter .breit{grid-column:auto}}
  .filter2{margin:4px 0 12px}
  .aktionen{display:flex;flex-wrap:wrap;gap:8px}
  .meldung-text{font-size:var(--fs-sm);color:var(--n-text-2);margin:8px 0}
  .meldung-text:empty{margin:0}
  .vorschau{margin-top:18px}
  .vorschau h2{font-size:var(--fs-md);margin:0 0 6px}
  .vorschau h3{font-size:var(--fs-base, 1rem);margin:18px 0 6px}
  .abgesagt td{text-decoration:line-through}
  .abgesagt td b{text-decoration:none}
  .liste{margin:0;padding-left:18px;font-size:var(--fs-sm)}
  .liste li{margin:0 0 8px}
</style>
