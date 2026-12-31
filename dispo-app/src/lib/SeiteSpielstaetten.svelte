<script>
  // Seite "Spielstätten & Räume": die Bibliothek aller Orte mit ihren Räumen,
  // über Zeiträume hinweg wiederverwendet. Drei Abschnitte (RL1, 13.12.2026):
  // Spielstätten (Häuser mit Bühnen und Sälen), Proberäume, Besprechungsräume.
  // Jeder Raum steht genau einmal; im Haus-Fenster stehen alle Räume des Hauses.
  // Barrierefreiheit (D2a): was das ganze Haus bietet, Anfahrt,
  // Ansprechperson; je Raum: stufenlos, Höranlage, Rollstuhl- und
  // Begleitplätze (nicht jeder Saal eines Hauses ist stufenlos erreichbar). Alles davon ist
  // öffentlich gedacht (später im Spielplan und in pretix).
  import * as b from "./bestand.js";
  import * as pub from "./publikum.js";
  import * as bst from "./bausteine.js";
  import * as ra from "./raeume.js";
  import Dialog from "./Dialog.svelte";
  import RaumFenster from "./RaumFenster.svelte";
  import Raumsperren from "./Raumsperren.svelte";
  import { heute } from "./tresor.js";

  let { daten, aendern } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});
  // Sperren der Räume dieses Hauses (RL2), gespeichert zusammen mit dem Haus.
  let sperren = $state([]);
  let sperrenVorher = [];

  // Raum-Fenster: null oder {id: Kennung | null (= neu), art}
  let raumOffen = $state(null);

  let liste = $derived(ra.haeuser(daten, mitArchiv));
  let archivZahl = $derived(ra.archivZahl(daten));
  // Bühnen und Säle stehen beim Haus, alle anderen Arten in eigenen Abschnitten.
  const ABSCHNITTE = [
    { art: "probe", knopf: "+ Proberaum", text: "Räume zum Proben, in einem eurer Häuser oder an einem eigenen Ort.", leer: "Noch keine Proberäume eingetragen." },
    { art: "besprechung", knopf: "+ Besprechungsraum", text: "Sitzungszimmer, Büros und andere Räume für Treffen.", leer: "Noch keine Besprechungsräume eingetragen." },
  ].map((a) => ({ ...a, titel: b.RAUM_ARTEN.find((x) => x.k === a.art).mehrzahl }));
  const buehnen = (s) => s.raeume.filter((r) => b.raumArt(r) === "buehne" && (mitArchiv || !r.archiviert));

  function oeffnen(s) {
    neu = !s;
    ff = {};
    const alsFeld = (r) => ({ ...r, kapazitaet: r.kapazitaet ?? "", rollstuhl: r.rollstuhl ?? "", begleitung: r.begleitung ?? "", merkmale: r.merkmale ?? [], art: b.raumArt(r) });
    entwurf = s
      ? JSON.parse(JSON.stringify({ ...s, raeume: s.raeume.map(alsFeld), barrierefrei: { ...pub.leerSpielstaette(), ...s.barrierefrei }, vor_ort: { ...b.leerVorOrt(), ...s.vor_ort } }))
      : { id: b.neueId(), name: "", adresse: "", raeume: [neuerRaum()], barrierefrei: pub.leerSpielstaette(), vor_ort: b.leerVorOrt(), archiviert: false };
    warBuchbar = (s?.raeume ?? []).filter(ra.buchbar).map((r) => r.id);
    sperrenVorher = s ? s.raeume.flatMap((r) => ra.sperrenVon(daten, r.id)) : [];
    sperren = JSON.parse(JSON.stringify(sperrenVorher));
  }
  const zu = () => (entwurf = null);

  const neuerRaum = () => ({ id: b.neueId(), name: "", art: "buehne", kapazitaet: "", rollstuhl: "", begleitung: "", merkmale: [] });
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
  // „Buchbar“ (R2): War ein Raum beim Öffnen freigegeben und ist es jetzt nicht mehr?
  let warBuchbar = $state([]);
  const freigabeWeg = () => entwurf.raeume.some((r) => !ra.buchbar(r) && warBuchbar.includes(r.id));
  const raumName = (r, i) => r.name.trim() || `Raum ${i + 1}`;
  // Ein Raum, an dem noch Termine hängen, lässt sich nur archivieren – das
  // macht der ✕-Knopf dann von selbst und sagt es in der Zeile.
  const gebraucht = (r) => b.raumVerweise(daten, r.id);
  function raumWeg(i) {
    const r = entwurf.raeume[i];
    if (gebraucht(r).length) r.archiviert = true;
    else {
      entwurf.raeume.splice(i, 1);
      sperren = sperren.filter((s) => s.raum_id !== r.id); // ohne Raum keine Sperre
      ff = {};
    }
  }
  // Rollstuhl- und Begleitplätze sind Angaben fürs Publikum. Stehen bei einem
  // anderen Raum schon welche, bleiben die Felder sichtbar (nichts geht still verloren).
  const mitPublikum = (r) => r.art === "buehne" || !!r.rollstuhl || !!r.begleitung;

  async function speichern() {
    const { fehler, wert } = b.spielstaettePruefen(entwurf);
    const sp = ra.sperrenPruefen($state.snapshot(sperren));
    ff = { ...fehler, ...sp.fehler };
    if (Object.keys(ff).length) throw new Error("Bitte die markierten Angaben prüfen.");
    const vorher = sperrenVorher.map((s) => s.id);
    await aendern((d) => ra.sperrenSetzen(b.eintragSetzen(d, "spielstaetten", wert), vorher, sp.wert));
    zu();
  }
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Spielstätten & Räume</h1>
  {#if archivZahl}<label class="archiv-schalter"><input type="checkbox" bind:checked={mitArchiv} /> Archivierte zeigen ({archivZahl})</label>{/if}
</div>

<section aria-labelledby="sr-haus">
<div class="abkopf">
  <div>
    <h2 id="sr-haus">Spielstätten</h2>
    <p class="leise klein">Häuser, in denen ihr spielt, mit ihren Bühnen und Sälen.</p>
  </div>
  <button class="knopf-2" onclick={() => oeffnen(null)}>+ Spielstätte</button>
</div>
{#if !liste.length}
  <div class="leer"><p class="ohne">Noch keine Spielstätten eingetragen.</p></div>
{:else}
  <div class="tabelle-rahmen">
    <table class="tabelle fest">
      <thead><tr><th scope="col">Name</th><th scope="col">Adresse</th><th scope="col">Bühnen und Säle (Plätze)</th><th scope="col">Barrierefreiheit</th></tr></thead>
      <tbody>
        {#each liste as s (s.id)}
          <tr class:archiviert={s.archiviert}>
            <td><button class="textknopf" onclick={() => oeffnen(s)}>{s.name}</button>{#if s.archiviert} <span class="chip">archiviert</span>{/if}</td>
            <td class="adresse">{s.adresse}</td>
            <td>
              {#each buehnen(s) as r (r.id)}
                <span class="chip">{r.name}{r.kapazitaet != null ? ` (${r.kapazitaet}${r.rollstuhl ? `, davon ${r.rollstuhl} Rollstuhl` : ""})` : ""}{ra.buchbar(r) ? " – buchbar" : ""}{r.archiviert ? " – archiviert" : ""}</span>
                {#if ra.sperrHinweis(daten, r.id, heute())}<span class="chip gesperrt">{r.name} {ra.sperrHinweis(daten, r.id, heute())}</span>{/if}
              {:else}<span class="leise">keine</span>{/each}
            </td>
            <td class="klein-text">
              {pub.merkmaleText(s.barrierefrei)}
              {#each buehnen(s).filter((r) => pub.raumMerkmaleText(r)) as r, i (r.id)}{#if i || pub.merkmaleText(s.barrierefrei)}<br />{/if}{r.name}: {pub.raumMerkmaleText(r)}{/each}
              {#if !pub.merkmaleText(s.barrierefrei) && !buehnen(s).some((r) => pub.raumMerkmaleText(r))}<span class="leise">keine Angaben</span>{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
</section>

{#each ABSCHNITTE as a (a.art)}
  {@const raeume = ra.raeumeDerArt(daten, a.art, mitArchiv)}
  <section aria-labelledby={`sr-${a.art}`}>
    <div class="abkopf">
      <div>
        <h2 id={`sr-${a.art}`}>{a.titel}</h2>
        <p class="leise klein">{a.text}</p>
      </div>
      <button class="knopf-2" onclick={() => (raumOffen = { id: null, art: a.art })}>{a.knopf}</button>
    </div>
    {#if !raeume.length}
      <div class="leer"><p class="ohne">{a.leer}</p></div>
    {:else}
      <div class="tabelle-rahmen">
        <table class="tabelle fest">
          <thead><tr><th scope="col">Name</th><th scope="col">Wo</th><th scope="col">Platz für</th><th scope="col">Barrierefreiheit</th></tr></thead>
          <tbody>
            {#each raeume as x (x.raum.id)}
              <tr class:archiviert={x.archiviert}>
                <td><button class="textknopf" onclick={() => (raumOffen = { id: x.raum.id, art: a.art })}>{x.raum.name}</button>{#if x.archiviert} <span class="chip">archiviert</span>{/if}{#if ra.buchbar(x.raum)} <span class="chip">buchbar</span>{/if}{#if ra.sperrHinweis(daten, x.raum.id, heute())} <span class="chip gesperrt">{ra.sperrHinweis(daten, x.raum.id, heute())}</span>{/if}</td>
                <td>{#if x.wo}{x.wo}{:else}<span class="leise">eigener Ort, ohne Adresse</span>{/if}</td>
                <td>{#if x.raum.kapazitaet != null}{x.raum.kapazitaet} {x.raum.kapazitaet === 1 ? "Person" : "Personen"}{:else}<span class="leise">keine Angabe</span>{/if}</td>
                <td>{#if pub.raumMerkmaleText(x.raum)}{pub.raumMerkmaleText(x.raum)}{:else}<span class="leise">keine Angaben</span>{/if}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
{/each}

{#if raumOffen}
  <RaumFenster {daten} {aendern} raumId={raumOffen.id} art={raumOffen.art} schliessen={() => (raumOffen = null)} />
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
      <div class="unterzeile raum kopfzeile" aria-hidden="true"><span>Name</span><span>Art</span><span>Plätze</span><span>Rollstuhl</span><span>Begleitung</span><span></span></div>
      <div class="unterliste">
        {#each entwurf.raeume as r, i (r.id)}
          <div class="unterzeile raum" class:weg={r.archiviert}>
            <div>
              <input class="eingabe" bind:value={r.name} aria-label={`Raum ${i + 1}: Name`} placeholder="Name des Raums" autocomplete="off" aria-invalid={!!ff[`raum-${i}`]} />
            </div>
            <div>
              <select class="eingabe" bind:value={r.art} aria-label={`Raum ${i + 1}: Art`}>
                {#each b.RAUM_ARTEN as a (a.k)}<option value={a.k}>{a.text}</option>{/each}
              </select>
            </div>
            <div><input class="eingabe" bind:value={r.kapazitaet} inputmode="numeric" aria-label={`Raum ${i + 1}: Plätze insgesamt`} placeholder="Plätze" /></div>
            {#if mitPublikum(r)}
              <div><input class="eingabe" bind:value={r.rollstuhl} inputmode="numeric" aria-label={`Raum ${i + 1}: davon Rollstuhlplätze`} placeholder="0" /></div>
              <div><input class="eingabe" bind:value={r.begleitung} inputmode="numeric" aria-label={`Raum ${i + 1}: davon Begleitplätze`} placeholder="0" /></div>
            {:else}
              <span class="strich" aria-hidden="true">–</span>
              <span class="strich" aria-hidden="true">–</span>
            {/if}
            {#if r.archiviert}
              <span></span>
            {:else}
              <button type="button" class="symbolknopf" aria-label={`Raum ${i + 1}${r.name ? ` „${r.name}“` : ""} ${gebraucht(r).length ? "archivieren" : "entfernen"}`} title={gebraucht(r).length ? "Archivieren" : "Entfernen"} onclick={() => raumWeg(i)}>✕</button>
            {/if}
          </div>
          {#if r.archiviert}
            <p class="leise klein archivzeile" role="status">
              „{raumName(r, i)}“ ist archiviert{gebraucht(r).length ? ` (wird noch gebraucht: ${gebraucht(r).join("; ")})` : ""}.
              <button type="button" class="textknopf" onclick={() => (r.archiviert = false)}>Zurückholen</button>
            </p>
          {/if}
          {#if ff[`raum-${i}`]}<p class="fehlertext">{ff[`raum-${i}`]}</p>{/if}
        {/each}
      </div>
      {#if ff.raeume}<p class="fehlertext">{ff.raeume}</p>{/if}
      <button type="button" class="knopf-2" onclick={raumDazu}>+ Raum</button>
      <p class="leise klein">Rollstuhl- und Begleitplätze gibt es bei Bühnen und Sälen; sie sind in der Platzzahl schon enthalten. Verschiedene Bestuhlungen je Raum kommen mit der pretix-Anbindung.</p>
    </fieldset>

    <!-- Nur mit „Links für Mitwirkende“ – oder wenn hier schon ein Raum freigegeben ist. -->
    {#if entwurf.raeume.length && bst.feldZeigen(daten, "mitwirkende", warBuchbar)}
      <fieldset class="feld">
        <legend>Buchen am Handy</legend>
        <p class="unterkopf" id="sp-buch-k">Diese Räume dürfen Mitwirkende buchen:</p>
        <div class="haken-liste" role="group" aria-labelledby="sp-buch-k" aria-describedby="sp-buch-h">
          {#each entwurf.raeume as r, i (r.id)}
            <label><input type="checkbox" checked={ra.buchbar(r)} disabled={r.archiviert} onchange={(e) => (r.buchbar = e.currentTarget.checked)} /> {raumName(r, i)}{r.archiviert ? " (archiviert)" : ""}</label>
          {/each}
        </div>
        <p class="leise klein" id="sp-buch-h">{ra.BUCHBAR_HILFE}</p>
        {#if freigabeWeg()}<p class="hinweis" role="status">{ra.BUCHBAR_AUS}</p>{/if}
      </fieldset>
    {/if}

    <Raumsperren bind:sperren bind:ff raeume={entwurf.raeume.map((r, i) => ({ id: r.id, text: raumName(r, i), buchbar: ra.buchbar(r) && !r.archiviert }))} />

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
  .abkopf{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:end;margin:0 0 8px}
  .abkopf > div{flex:1 1 260px}
  .abkopf h2{margin:0;font-size:var(--fs-md)}
  .abkopf p{margin:0}
  section{margin-bottom:28px}
  .ohne{margin:0}
  /* Gleiche Spalten in allen drei Abschnitten – so lesen sie sich wie eine Liste. */
  .fest{table-layout:fixed;min-width:620px}
  .fest td{overflow-wrap:anywhere}
  .gesperrt{background:var(--sig-warnung-bg);color:var(--sig-warnung-text)}
  .strich{text-align:center;padding-top:9px;color:var(--n-muted)}
  .weg input,.weg select{color:var(--n-muted)}
  .archivzeile{margin:-2px 0 4px}
  .raum{grid-template-columns:minmax(0,1.2fr) minmax(0,1.1fr) 78px 78px 78px 38px}
  .kopfzeile{font-size:var(--fs-xs);color:var(--n-text-2);margin-bottom:4px}
  @media (max-width:640px){.raum{grid-template-columns:1fr 1fr 1fr 38px}.raum > div:nth-child(-n+2){grid-column:1/-1}.kopfzeile,.strich{display:none}}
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
