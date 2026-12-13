<script>
  // Fenster „Zusagen einholen“ (vorschlaege.js). Öffnet sich aus dem
  // Termin-Fenster, nur für gespeicherte Entwürfe.
  //
  // - Oben steht, was die Gefragten auf ihrer Handy-Seite sehen werden (genau
  //   die Positivliste aus stufen.js – vorschlagMeldung). So weiß die
  //   Disposition vor dem Fragen, was den Rechner verlässt.
  // - Gefragt werden anfangs die Beteiligten des Termins; weitere Personen
  //   lassen sich dazunehmen. Die Liste steht danach fest.
  // - „Anfrage beenden …“ nimmt den Vorschlag von den Handy-Seiten; der
  //   Termin bleibt ein Entwurf.
  // Gespeichert wird sofort und ohne Strg+Z (verlauf: false) – wie bei den
  // Anfragen (W4): Was am Handy steht, soll sich hier immer beenden lassen.
  import Dialog from "./Dialog.svelte";
  import * as vs from "./vorschlaege.js";
  import * as t from "./termine.js";
  import { linkVon, status as linkStatus } from "./weblinks.js";

  let { daten, terminId, aendern, heute, schliessen, gemacht = () => {} } = $props();

  const nachName = (a, b) => a.rufname.localeCompare(b.rufname, "de");
  // Startwerte einmal beim Öffnen (danach gehört das Formular der Person am Rechner).
  const start = (() => {
    const tm = (daten.termine ?? []).find((x) => x.id === terminId);
    const v = vs.zuTermin(daten, terminId);
    return {
      v,
      entwurf: v
        ? { frist: v.frist, person_ids: [...v.person_ids], ansprech_id: v.ansprech_id ?? "" }
        : { frist: tm ? vs.standardFrist(tm, heute) : heute, person_ids: tm ? vs.beteiligteIds(daten, tm) : [], ansprech_id: "" },
    };
  })();
  const vorher = start.v;
  let entwurf = $state(start.entwurf);
  let versucht = $state(false);

  let termin = $derived((daten.termine ?? []).find((x) => x.id === terminId) ?? null);
  let personen = $derived((daten.personen ?? []).filter((p) => !p.archiviert).toSorted(nachName));
  let beteiligte = $derived(new Set(termin ? vs.beteiligteIds(daten, termin) : []));
  let ersteGruppe = $derived(personen.filter((p) => beteiligte.has(p.id)));
  let weitere = $derived(personen.filter((p) => !beteiligte.has(p.id)));
  let hatLink = $derived(new Set(personen.filter((p) => linkStatus(daten, linkVon(daten, p.id), heute) === "aktiv").map((p) => p.id)));
  let ohneLink = $derived(personen.filter((p) => entwurf.person_ids.includes(p.id) && !hatLink.has(p.id)));
  let feldFehler = $derived(versucht && termin ? vs.vorschlagPruefen(daten, termin, entwurf, heute, vorher).fehler : {});

  // Was die Handy-Seite zeigt (für die Vorschau oben).
  let ort = $derived(termin ? t.raumFinden(daten, termin.raum_id) : null);
  let produktion = $derived(termin ? (daten.produktionen ?? []).find((p) => p.id === termin.produktion_id) : null);
  let zeit = $derived(termin ? (termin.von && termin.bis ? `${termin.von}–${termin.bis} Uhr` : termin.von ? `ab ${termin.von} Uhr` : "") : "");

  async function speichern() {
    versucht = true;
    if (!termin) throw new Error("Diesen Termin gibt es nicht mehr.");
    const { fehler } = vs.vorschlagPruefen(daten, termin, entwurf, heute, vorher);
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    const f = $state.snapshot(entwurf);
    await aendern((d) => (vorher ? vs.vorschlagAendern(d, vorher.id, f, heute) : vs.vorschlagAnlegen(d, terminId, f, heute)), { verlauf: false });
    gemacht(vorher ? "Anfrage geändert." : `Anfrage für ${f.person_ids.length} ${f.person_ids.length === 1 ? "Person" : "Personen"} vorbereitet.`);
    schliessen();
  }

  async function beenden() {
    await aendern((d) => vs.vorschlagBeenden(d, vorher.id, heute), { verlauf: false });
    gemacht("Anfrage beendet. Der Termin bleibt ein Entwurf.");
    schliessen();
  }

  function setzen(ids) {
    entwurf.person_ids = ids;
  }
</script>

<Dialog
  titel={vorher ? "Zusagen einholen – Anfrage ändern" : "Zusagen einholen"}
  knopf={vorher ? "Speichern" : "Zusagen einholen"}
  breit
  {speichern}
  {schliessen}
  archiviert={vorher ? false : undefined}
  loeschen={vorher ? beenden : null}
  loeschText="Anfrage beenden …"
  loeschFrage="Anfrage beenden? Sie verschwindet von den Handy-Seiten. Der Termin bleibt ein Entwurf."
  loeschJa="Ja, beenden"
>
  {#if termin}
    <section class="vorschau" aria-labelledby="vs-vorschau">
      <h3 id="vs-vorschau">Das sehen die Gefragten auf ihrer Handy-Seite</h3>
      <p class="zeile1">{t.artText(termin.art)}{#if termin.titel}{": "}{termin.titel}{/if}{#if produktion}{" · "}{produktion.titel}{/if}</p>
      <p>{t.tagText(termin.datum)}{#if zeit}{", "}{zeit}{/if}</p>
      {#if ort}<p>{ort.spielstaette.name}{#if ort.raum.name && ort.raum.name !== ort.spielstaette.name}{" · "}{ort.raum.name}{/if}</p>{/if}
      {#if termin.hinweis}<p class="leise">Hinweis: {termin.hinweis}</p>{/if}
      <p class="leise klein">Dazu die Frage „Kommst du?“ mit „Ich komme“ / „Ich kann nicht“. Die interne Notiz und die übrigen Beteiligten sieht dort niemand.</p>
    </section>
  {/if}

  <p class="leise klein">Dispo schickt die Anfrage von selbst an die Handy-Seiten, sobald der Plan geteilt ist. Wer zu- oder abgesagt hat, steht unter Team › Eingang.</p>

  <div class="zwei">
    <div class="feld">
      <label for="vs-frist">Bitte antworten bis</label>
      <input id="vs-frist" type="date" bind:value={entwurf.frist} aria-invalid={!!feldFehler.frist} aria-describedby={feldFehler.frist ? "vs-frist-f" : undefined} />
      {#if feldFehler.frist}<p id="vs-frist-f" class="fehlertext">{feldFehler.frist}</p>{/if}
    </div>
    <div class="feld">
      <label for="vs-ansprech">Ansprechperson bei Fragen (optional)</label>
      <select id="vs-ansprech" bind:value={entwurf.ansprech_id} aria-describedby="vs-ansprech-h">
        <option value="">– keine –</option>
        {#each personen as p (p.id)}<option value={p.id}>{p.rufname}</option>{/each}
      </select>
      <p id="vs-ansprech-h" class="leise klein">Die Handy-Seite zeigt nur den Rufnamen.</p>
    </div>
  </div>

  <fieldset class="feld">
    <legend>Wer wird gefragt? ({entwurf.person_ids.length})</legend>
    <div class="schnell">
      <button type="button" class="textknopf" onclick={() => setzen(ersteGruppe.map((p) => p.id))}>Alle Beteiligten</button>
      <button type="button" class="textknopf" onclick={() => setzen([])}>Keine</button>
    </div>
    {#if feldFehler.person_ids}<p class="fehlertext" role="alert">{feldFehler.person_ids}</p>{/if}
    {#if ersteGruppe.length}
      <p class="gruppe" id="vs-g1">Beteiligte des Termins</p>
      <div class="personen" role="group" aria-labelledby="vs-g1">
        {#each ersteGruppe as p (p.id)}
          <label class="haken">
            <input type="checkbox" value={p.id} bind:group={entwurf.person_ids} />
            <span>{p.rufname}{#if !hatLink.has(p.id)}<span class="leise">{" – kein gültiger Link"}</span>{/if}</span>
          </label>
        {/each}
      </div>
    {:else}
      <p class="leise klein">Der Termin hat noch keine Beteiligten – unten lassen sich Personen auswählen.</p>
    {/if}
    {#if weitere.length}
      <details open={entwurf.person_ids.some((id) => weitere.some((p) => p.id === id))}>
        <summary>Weitere Personen ({weitere.length})</summary>
        <div class="personen">
          {#each weitere as p (p.id)}
            <label class="haken">
              <input type="checkbox" value={p.id} bind:group={entwurf.person_ids} />
              <span>{p.rufname}{#if !hatLink.has(p.id)}<span class="leise">{" – kein gültiger Link"}</span>{/if}</span>
            </label>
          {/each}
        </div>
      </details>
    {/if}
  </fieldset>

  {#if ohneLink.length}
    <p class="hinweis klein">
      {ohneLink.map((p) => p.rufname).join(", ")}
      {ohneLink.length === 1 ? "hat" : "haben"} keinen gültigen Link und {ohneLink.length === 1 ? "kann" : "können"} darum nicht antworten (Team › Links für Mitwirkende).
    </p>
  {/if}
  {#if vorher}
    <p class="leise klein">Änderst du am Termin Datum, Uhrzeit oder Ort, müssen alle neu antworten. Titel, Hinweis und Frist ändern lässt die Antworten stehen.</p>
  {/if}
</Dialog>

<style>
  .vorschau{border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;margin:0 0 12px;background:var(--n-flaeche-2)}
  .vorschau h3{font-size:var(--fs-sm);margin:0 0 6px;color:var(--n-text-2)}
  .vorschau p{margin:0 0 4px}
  .zeile1{font-weight:600}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  @media (max-width:640px){.zwei{grid-template-columns:1fr}}
  .schnell{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px}
  .gruppe{font-size:var(--fs-sm);color:var(--n-text-2);margin:6px 0 2px;font-weight:600}
  .personen{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:2px 12px;max-height:220px;overflow:auto;padding:4px 2px}
  details{margin-top:8px}
  summary{cursor:pointer;color:var(--n-text-2)}
  .klein{font-size:var(--fs-sm)}
</style>
