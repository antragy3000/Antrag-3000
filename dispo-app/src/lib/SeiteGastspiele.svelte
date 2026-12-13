<script>
  // Seite "Gastspiele" (Etappe D2d; Vorlage: UI-Entwurf, Bildschirm 10).
  // Links die Gastspiele, rechts das gewählte mit seinem Ablauf (alle
  // zugeordneten Termine) und den Angaben für unterwegs.
  // Dazu offene „Reise knapp“-Warnungen (D2d-2). Die Gastspiel-Mappe entsteht
  // seit H2b auf „Pläne & Versand“ – von hier führt ein Sprung dorthin.
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as g from "./gastspiele.js";
  import * as k from "./konflikte.js";
  import { tagLang } from "./plan.js";
  import GastspielFenster from "./GastspielFenster.svelte";
  import TerminFenster from "./TerminFenster.svelte";
  import GageFenster from "./GageFenster.svelte";
  import * as ga from "./gagen.js";
  import * as bst from "./bausteine.js";

  // zuVersand(ziel): Sprung zu „Pläne & Versand“, Mappen-Fenster für dieses Gastspiel offen.
  let { daten, aendern, heute, zuVersand } = $props();

  let mitArchiv = $state(false);
  let liste = $derived(
    (daten.gastspiele ?? [])
      .filter((x) => mitArchiv || !x.archiviert)
      .map((x) => ({ g: x, s: g.gastspielSpanne(daten, x.id) }))
      .sort((a, z) => (z.s?.von ?? "9999").localeCompare(a.s?.von ?? "9999") || a.g.name.localeCompare(z.g.name, "de")),
  );
  let archivZahl = $derived((daten.gastspiele ?? []).filter((x) => x.archiviert).length);
  let gewaehlt = $state(null);
  let aktiv = $derived(liste.find((x) => x.g.id === gewaehlt)?.g ?? liste[0]?.g ?? null);

  let fenster = $state(null); // { gastspiel, neu }
  let terminOffen = $state(null); // { termin, neu }
  let gageOffen = $state(null); // { gage, neu }
  let gage = $derived(aktiv ? ga.gageFuer(daten, aktiv.id) : null);
  let meldung = $state("");
  // Reise knapp – nur offene (nicht „bewusst so“) dieses Gastspiels.
  let reiseWarnungen = $derived(aktiv ? k.offene(k.konflikte(daten)).filter((x) => x.art === "reise" && x.schluessel.startsWith(`reise|${aktiv.id}|`)) : []);

  const produktion = (id) => daten.produktionen.find((p) => p.id === id) ?? null;
  const spielstaette = (id) => daten.spielstaetten.find((s) => s.id === id) ?? null;

  // Ablauf nach Tagen
  let tage = $derived.by(() => {
    if (!aktiv) return [];
    const map = new Map();
    for (const x of g.gastspielTermine(daten, aktiv.id)) {
      if (!map.has(x.datum)) map.set(x.datum, []);
      map.get(x.datum).push(x);
    }
    return [...map.entries()];
  });

  function neuesGastspiel() {
    fenster = { gastspiel: g.leerGastspiel(b.neueId()), neu: true };
  }
  function fensterZu(id) {
    fenster = null;
    if (id) gewaehlt = id;
  }
  function neuerTermin() {
    const s = g.gastspielSpanne(daten, aktiv.id);
    const ort = spielstaette(aktiv.spielstaette_id);
    const raum = ort?.raeume.filter((r) => !r.archiviert);
    const termin = {
      ...t.neuerTermin(b.neueId(), s?.bis ?? heute, aktiv.produktion_id),
      gastspiel_id: aktiv.id,
      raum_id: raum?.length === 1 ? raum[0].id : null,
    };
    terminOffen = { termin, neu: true };
  }
  const kontaktZeile = (k) => [k?.name, k?.rolle, k?.telefon, k?.email].filter(Boolean).join(" · ");
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Gastspiele</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
  <button class="knopf" onclick={neuesGastspiel}>+ Gastspiel</button>
</div>

{#if !liste.length}
  <div class="leer">
    <p>Ein Gastspiel bündelt Reise, Aufbau, Vorstellungen und Abbau an einem fremden Ort – mit Ansprechperson, Unterkunft und Technik-Absprachen.</p>
    <button class="knopf" onclick={neuesGastspiel}>Erstes Gastspiel anlegen</button>
  </div>
{:else}
  <div class="zweiteilig">
    <nav class="auswahl" aria-label="Gastspiele">
      <ul>
        {#each liste as { g: x, s } (x.id)}
          <li>
            <button class="eintrag" class:an={aktiv?.id === x.id} aria-current={aktiv?.id === x.id ? "true" : undefined} onclick={() => { gewaehlt = x.id; meldung = ""; }}>
              <span class="name">{x.name}{#if x.archiviert} <span class="chip">archiviert</span>{/if}</span>
              <span class="leise">{[spielstaette(x.spielstaette_id)?.name, g.spanneText(s)].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        {/each}
      </ul>
    </nav>

    {#if aktiv}
      {@const ort = spielstaette(aktiv.spielstaette_id)}
      {@const prod = produktion(aktiv.produktion_id)}
      <section class="detail" aria-labelledby="gs-titel">
        <div class="kopf">
          <div>
            <h2 id="gs-titel">{aktiv.name}</h2>
            <p class="leise">{[prod ? `„${prod.titel}“` : "", ort?.name, g.spanneText(g.gastspielSpanne(daten, aktiv.id))].filter(Boolean).join(" · ")}</p>
          </div>
          <div class="knoepfe-kopf">
            <button class="knopf-2" onclick={() => (fenster = { gastspiel: aktiv, neu: false })}>Bearbeiten …</button>
            <button class="knopf" onclick={neuerTermin}>+ Termin</button>
          </div>
        </div>

        <p class="sprung">Gastspiel-Mappe für Gastgeber und Reiseteam: <button class="textknopf" onclick={() => zuVersand({ art: "mappe", gastspielId: aktiv.id })}>Pläne &amp; Versand</button></p>
        <p class="meldung-text" role="status">{meldung}</p>

        <h3>Ablauf</h3>
        {#if reiseWarnungen.length}
          <div class="reise-warnung">
            <p><b>Reise knapp</b></p>
            {#each reiseWarnungen as w (w.schluessel)}<p>{w.text}</p>{/each}
            <p class="klein">Bestätigen („bewusst so“) könnt ihr die Warnung in der Woche oder unter Termine.</p>
          </div>
        {/if}
        {#if tage.length}
          <div class="tabelle-rahmen">
            <table class="tabelle">
              <caption class="nur-vorleser">Ablauf des Gastspiels, nach Tagen</caption>
              <thead><tr><th scope="col">Zeit</th><th scope="col">Art</th><th scope="col">Was</th><th scope="col">Wo</th></tr></thead>
              {#each tage as [datum, termine] (datum)}
                <tbody>
                  <tr class="tag"><th scope="rowgroup" colspan="4">{tagLang(datum)}</th></tr>
                  {#each termine as x (x.id)}
                    <tr class:abgesagt={x.status === "abgesagt"}>
                      <td>{t.zeitText(x)}</td>
                      <td>{t.artText(x.art)}{#if x.status !== "fest"} <span class="chip">{t.statusText(x.status)}</span>{/if}</td>
                      <td><button class="textknopf" onclick={() => (terminOffen = { termin: x, neu: false })}>{x.titel || produktion(x.produktion_id)?.titel || t.artText(x.art)}</button></td>
                      <td>{t.raumText(daten, x.raum_id) || "–"}</td>
                    </tr>
                  {/each}
                </tbody>
              {/each}
            </table>
          </div>
        {:else}
          <p class="leise">Noch keine Termine. Mit „+ Termin“ legt ihr Reise, Aufbau, Vorstellungen und Abbau an – oder ordnet vorhandene Termine im Termin-Fenster unter „Gehört zum Gastspiel“ zu.</p>
        {/if}

        <div class="karten">
          <div class="karte">
            <h3>Ansprechperson beim Gastgeber <span class="datenstufe">nur für Planende</span></h3>
            <p>{kontaktZeile(aktiv.kontakt) || "noch nicht eingetragen"}</p>
          </div>
          <div class="karte">
            <h3>Vor Ort <span class="datenstufe">nur für Planende</span></h3>
            {#if ort}
              <p>{kontaktZeile(ort.vor_ort) || "Ansprechperson noch nicht eingetragen"}</p>
              {#if ort.adresse}<p class="zeilen">{ort.adresse}</p>{/if}
              {#if ort.vor_ort?.laden}<p class="zeilen"><b>Laden und Parken:</b> {ort.vor_ort.laden}</p>{/if}
              {#if ort.vor_ort?.technik}<p class="zeilen"><b>Technik:</b> {ort.vor_ort.technik}</p>{/if}
              <p class="leise klein">Aus der Spielstätte „{ort.name}“ (Bestand → Spielstätten & Räume).</p>
            {:else}
              <p>Spielstätte noch offen.</p>
            {/if}
          </div>
          <div class="karte">
            <h3>Unterkunft <span class="datenstufe">nur für Planende</span></h3>
            {#if aktiv.unterkunft?.name || aktiv.unterkunft?.adresse}
              <p>{[aktiv.unterkunft.name, aktiv.unterkunft.telefon].filter(Boolean).join(" · ")}</p>
              {#if aktiv.unterkunft.adresse}<p class="zeilen">{aktiv.unterkunft.adresse}</p>{/if}
              {#if aktiv.unterkunft.hinweise}<p class="zeilen">{aktiv.unterkunft.hinweise}</p>{/if}
            {:else}
              <p>noch nicht eingetragen</p>
            {/if}
          </div>
          <!-- Gage nur mit „Honorare & Gagen“ – oder wenn schon eine eingetragen ist. -->
          {#if bst.feldZeigen(daten, "geld", gage)}
          <div class="karte">
            <h3>Gage <span class="datenstufe">nur dieser Rechner</span></h3>
            {#if gage}
              <p><b>{ga.euro(gage.betrag_cent)}</b> – {ga.richtungText(ga.richtung(daten, gage))}</p>
              <p>{ga.reisekostenText(gage.reisekosten)}</p>
              <p>{gage.vertrag?.status === "keiner" ? ga.vertragText(gage.vertrag) : `Vertrag ${ga.vertragText(gage.vertrag)}`}</p>
              <button class="knopf-2 klein-knopf" onclick={() => (gageOffen = { gage, neu: false })}>Gage bearbeiten …</button>
            {:else}
              <p>noch nicht eingetragen</p>
              <button class="knopf-2 klein-knopf" onclick={() => (gageOffen = { gage: ga.leerGage(b.neueId(), aktiv.id), neu: true })}>Gage eintragen …</button>
            {/if}
          </div>
          {/if}
          <div class="karte">
            <h3>Anreise, Rider, Absprachen</h3>
            {#if aktiv.anreise}<p class="zeilen"><b>Anreise:</b> {aktiv.anreise}</p>{/if}
            {#if aktiv.rider}<p class="zeilen"><b>Rider:</b> {aktiv.rider}</p>{/if}
            {#if !aktiv.anreise && !aktiv.rider}<p>noch nichts eingetragen</p>{/if}
          </div>
        </div>
      </section>
    {/if}
  </div>
{/if}

{#if fenster}
  <GastspielFenster {daten} gastspiel={fenster.gastspiel} neu={fenster.neu} {aendern} schliessen={fensterZu} />
{/if}
{#if gageOffen && aktiv}
  <GageFenster {daten} gastspiel={aktiv} gage={gageOffen.gage} neu={gageOffen.neu} {aendern} schliessen={() => (gageOffen = null)} />
{/if}
{#if terminOffen}
  <TerminFenster {daten} termin={terminOffen.termin} neu={terminOffen.neu} {aendern} schliessen={() => (terminOffen = null)} />
{/if}

<style>
  .sprung{margin:0 0 4px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .zweiteilig{display:grid;grid-template-columns:260px 1fr;gap:18px;align-items:start}
  @media (max-width:900px){.zweiteilig{grid-template-columns:1fr}}
  .auswahl ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
  .eintrag{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;font:inherit;color:var(--n-text);cursor:pointer}
  .eintrag.an{border-color:var(--marke-beere);box-shadow:inset 3px 0 0 var(--marke-beere)}
  .eintrag .name{font-weight:600}
  .eintrag .leise{font-size:var(--fs-sm)}
  .detail{min-width:0}
  .kopf{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:flex-start;margin-bottom:8px}
  .kopf h2{margin:0;font-size:var(--fs-lg, 1.3rem)}
  .kopf p{margin:2px 0 0}
  .knoepfe-kopf{display:flex;gap:8px;flex-wrap:wrap}
  h3{font-size:var(--fs-base, 1rem);margin:16px 0 6px}
  .tag th{background:var(--n-flaeche-2);text-align:left;font-weight:600}
  .abgesagt td{text-decoration:line-through}
  .karten{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:14px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:10px 14px}
  .karte h3{margin:0 0 6px;font-size:var(--fs-sm)}
  .karte p{margin:0 0 6px;font-size:var(--fs-sm)}
  .zeilen{white-space:pre-line}
  .klein-knopf{padding:2px 10px;font-size:var(--fs-sm)}
  .meldung-text{font-size:var(--fs-sm);color:var(--n-text-2);margin:4px 0}
  .meldung-text:empty{margin:0}
  .reise-warnung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 12px;margin:0 0 10px}
  .reise-warnung p{margin:0 0 4px;font-size:var(--fs-sm)}
  .reise-warnung .klein{margin:0}
</style>
