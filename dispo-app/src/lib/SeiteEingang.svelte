<script>
  // Seite „Eingang“ (Team): Verfügbarkeit anfragen (W4a). Die Antworten der
  // Mitwirkenden erscheinen hier im nächsten Schritt (W4b) und werden erst
  // nach „Übernehmen“ Teil des Plans.
  //
  // Ist Dispo mit einem Team verbunden, geht jede Änderung sofort an den
  // Server (stufen.js: anfrageMeldung – Zeitraum, Frist, Kennungen; kein
  // Freitext). Klappt das nicht (offline), bleibt sie sichtbar „offen“.
  //
  // Änderungen hier kommen nicht in den Strg+Z-Verlauf (verlauf: false):
  // Eine Anfrage, die schon am Handy steht, soll nicht still verschwinden.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as anf from "./anfragen.js";
  import * as tm from "./team.js";
  import { datumDeutsch } from "./bestand.js";
  import { tagPlus } from "./termine.js";
  import { linkVon, status as linkStatus } from "./weblinks.js";

  let { daten, aendern, heute } = $props();

  const speichern = (fn) => aendern(fn, { verlauf: false });
  const nachName = (a, b) => a.rufname.localeCompare(b.rufname, "de");

  let verbunden = $derived(tm.verbunden(daten));
  let offen = $derived(anf.offeneAnfragen(daten).toSorted((a, b) => a.von_datum.localeCompare(b.von_datum)));
  let beendet = $derived(anf.beendeteAnfragen(daten).toSorted((a, b) => b.beendet_am.localeCompare(a.beendet_am)));
  let personen = $derived((daten.personen ?? []).filter((p) => !p.archiviert).toSorted(nachName));
  let produktionen = $derived((daten.produktionen ?? []).filter((p) => !p.archiviert && (p.besetzung ?? []).some((b) => b.person_id)));
  let hatLink = $derived(new Set(personen.filter((p) => linkStatus(daten, linkVon(daten, p.id), heute) === "aktiv").map((p) => p.id)));
  // Anfragen gehen erst nach „Plan teilen“ an den Server (team.js).
  let geteilt = $derived(verbunden && !!daten.team?.geteilt_am);
  let ungemeldet = $derived(geteilt ? anf.ungemeldet(daten) : []);

  let fenster = $state(null); // { art: "neu"|"aendern"|"beenden"|"entfernen", a }
  let entwurf = $state(null);
  let versucht = $state(false);
  let meldung = $state("");
  let melde = $state(false);
  let meldeFehler = $state("");
  let produktionWahl = $state("");

  let feldFehler = $derived(entwurf && versucht ? anf.anfragePruefen(daten, entwurf, heute, fenster?.a ?? null).fehler : {});

  /** Vorschlag: der nächste Monat, Frist in zwei Wochen (höchstens bis Ende). */
  function vorschlag() {
    const [j, m] = heute.split("-").map(Number);
    const jn = m === 12 ? j + 1 : j;
    const mn = m === 12 ? 1 : m + 1;
    const von = `${jn}-${String(mn).padStart(2, "0")}-01`;
    const naechster = mn === 12 ? `${jn + 1}-01-01` : `${jn}-${String(mn + 1).padStart(2, "0")}-01`;
    const bis = tagPlus(naechster, -1);
    const frist = tagPlus(heute, 14) > bis ? bis : tagPlus(heute, 14);
    return { von_datum: von, bis_datum: bis, frist, halbtage: false, person_ids: [...hatLink], ansprech_id: "" };
  }

  function oeffnen(art, a = null) {
    meldung = meldeFehler = "";
    versucht = false;
    produktionWahl = "";
    entwurf =
      art === "neu"
        ? vorschlag()
        : art === "aendern"
          ? { von_datum: a.von_datum, bis_datum: a.bis_datum, frist: a.frist, halbtage: !!a.halbtage, person_ids: [...a.person_ids], ansprech_id: a.ansprech_id ?? "" }
          : null;
    fenster = { art, a };
  }
  const schliessen = () => {
    fenster = null;
    entwurf = null;
  };

  /** Offene Änderungen beim Server melden (wenn verbunden). */
  async function melden(stand = daten) {
    if (!tm.verbunden(stand) || !stand.team?.geteilt_am || !anf.ungemeldet(stand).length) return;
    melde = true;
    meldeFehler = "";
    try {
      const nachher = await tm.anfragenAbgleichen(stand, invoke, speichern);
      const rest = anf.ungemeldet(nachher).length;
      if (rest) meldeFehler = `${rest === 1 ? "Eine Änderung" : `${rest} Änderungen`} hat der Server nicht angenommen. Bitte später nochmal „Jetzt melden“.`;
    } catch (e) {
      meldeFehler = `Noch nicht beim Server gemeldet: ${e?.message ?? e}`;
    } finally {
      melde = false;
    }
  }

  async function ausfuehren() {
    const { art, a } = fenster;
    let neu;
    if (art === "neu" || art === "aendern") {
      versucht = true;
      const { fehler } = anf.anfragePruefen(daten, entwurf, heute, a);
      if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
      const f = $state.snapshot(entwurf);
      neu = await speichern((d) => (art === "neu" ? anf.anfrageAnlegen(d, f, heute) : anf.anfrageAendern(d, a.id, f, heute)));
      meldung = art === "neu" ? "Anfrage angelegt." : "Anfrage geändert.";
    } else if (art === "beenden") {
      neu = await speichern((d) => anf.anfrageBeenden(d, a.id, heute));
      meldung = "Anfrage beendet.";
    } else {
      neu = await speichern((d) => anf.anfrageEntfernen(d, a.id, verbunden));
      meldung = "Anfrage aus der Liste entfernt.";
    }
    schliessen();
    melden(neu); // nicht abwarten: die Seite zeigt den Stand
  }

  function alleMitLink() {
    entwurf.person_ids = personen.filter((p) => hatLink.has(p.id)).map((p) => p.id);
  }
  function besetzungDazu() {
    const p = produktionen.find((x) => x.id === produktionWahl);
    if (!p) return;
    const dazu = (p.besetzung ?? []).map((b) => b.person_id).filter((id) => id && personen.some((x) => x.id === id));
    entwurf.person_ids = [...new Set([...entwurf.person_ids, ...dazu])];
    produktionWahl = "";
  }

  const TITEL = { neu: "Verfügbarkeit anfragen", aendern: "Anfrage ändern", beenden: "Anfrage beenden?", entfernen: "Aus der Liste entfernen?" };
  const KNOPF = { neu: "Anfrage anlegen", aendern: "Speichern", beenden: "Ja, beenden", entfernen: "Ja, entfernen" };
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Eingang</h1>
</div>

<p class="hinweis">
  <b>Noch in Arbeit:</b> Mitwirkende können schon antworten (auf ihrer Handy-Seite). Die Antworten erscheinen hier im nächsten Schritt –
  dann mit „Übernehmen“ und einer Übersicht, wer noch fehlt. Bitte noch nicht mit echten Mitwirkenden nutzen.
</p>

<section aria-labelledby="ea-titel">
  <div class="zeile-kopf">
    <h2 id="ea-titel">Verfügbarkeit anfragen</h2>
    <button class="knopf" onclick={() => oeffnen("neu")}>Neue Anfrage …</button>
  </div>
  <p class="text">
    Frag für einen Zeitraum an, wann die Leute können („Bitte bis 15.12. für Januar eintragen“). Wer gefragt ist, sieht die Anfrage auf der
    Handy-Seite seines persönlichen Links und antwortet je Tag mit <i>kann</i>, <i>kann nicht</i> oder <i>vielleicht</i> – ohne Freitext.
    Die Anfrage erscheint dort, sobald der Plan geteilt ist.
  </p>

  {#if !verbunden}
    <p class="text leise klein">Dispo ist mit keinem Team verbunden. Anfragen erreichen erst jemanden, wenn du unter Einstellungen › Team verbunden bist.</p>
  {:else if !geteilt}
    <p class="text klein">
      Der Plan ist gerade nicht geteilt. Anfragen erreichen niemanden, bis du unter Einstellungen › Team „Plan teilen“ drückst – dann gehen sie
      mit.
    </p>
  {:else}
    <p class="text leise klein">Jede Änderung hier geht sofort an den Server: Zeitraum, Frist und wer gefragt ist – keine Sperrtermine, keine Gründe.</p>
  {/if}

  {#if ungemeldet.length}
    <p class="text klein">
      {ungemeldet.length} {ungemeldet.length === 1 ? "Änderung ist" : "Änderungen sind"} noch nicht beim Server.
      <button class="textknopf" onclick={() => melden()} disabled={melde}>{melde ? "Bitte warten …" : "Jetzt melden"}</button>
    </p>
  {/if}

  <div role="status">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if meldeFehler}<div class="fehler" role="alert">{meldeFehler}</div>{/if}

  {#if !offen.length}
    <div class="leer"><p>Keine offene Anfrage.</p></div>
  {:else}
    <ul class="liste">
      {#each offen as a (a.id)}
        {@const g = anf.gefragte(daten, a, heute)}
        <li>
          <div class="kopf">
            <div>
              <b>{anf.zeitraumText(a)}</b><span class="leise">{` · ${a.halbtage ? "Vormittag + ab 14 Uhr" : "ganze Tage"}`}</span>
              <p class="stand" class:alt={anf.zustand(a, heute) === "vorbei"}>
                {anf.zustandText(a, heute)} · {g.mitLink.length + g.ohneLink.length}
                {g.mitLink.length + g.ohneLink.length === 1 ? "Person" : "Personen"} gefragt{#if geteilt && !a.gemeldet}{" · noch nicht beim Server"}{/if}
              </p>
              {#if g.ohneLink.length}
                <p class="stand alt">Ohne gültigen Link (können nicht antworten): {anf.namen(g.ohneLink)}</p>
              {/if}
            </div>
            <div class="knoepfe">
              <button class="knopf-2" onclick={() => oeffnen("aendern", a)}>Ändern …</button>
              <button class="knopf-2" onclick={() => oeffnen("beenden", a)}>Beenden …</button>
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  {#if beendet.length}
    <details class="beendet">
      <summary>Beendete Anfragen ({beendet.length})</summary>
      <ul class="liste">
        {#each beendet as a (a.id)}
          <li>
            <div class="kopf">
              <div>
                <b>{anf.zeitraumText(a)}</b>
                <p class="stand">{anf.zustandText(a, heute)}{#if verbunden && !a.gemeldet}{" · beim Server noch nicht gelöscht"}{/if}</p>
              </div>
              <div class="knoepfe">
                <button class="knopf-2" onclick={() => oeffnen("entfernen", a)} disabled={verbunden && !a.gemeldet}>Entfernen …</button>
              </div>
            </div>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

{#if fenster}
  <Dialog titel={TITEL[fenster.art]} speichern={ausfuehren} {schliessen} knopf={KNOPF[fenster.art]} breit={!!entwurf}>
    {#if entwurf}
      <div class="drei">
        <div class="feld">
          <label for="an-von">Erster Tag</label>
          <input id="an-von" type="date" bind:value={entwurf.von_datum} aria-invalid={!!feldFehler.von_datum} aria-describedby="an-von-f" />
          {#if feldFehler.von_datum}<p id="an-von-f" class="fehlertext">{feldFehler.von_datum}</p>{/if}
        </div>
        <div class="feld">
          <label for="an-bis">Letzter Tag</label>
          <input id="an-bis" type="date" bind:value={entwurf.bis_datum} aria-invalid={!!feldFehler.bis_datum} aria-describedby="an-bis-f" />
          {#if feldFehler.bis_datum}<p id="an-bis-f" class="fehlertext">{feldFehler.bis_datum}</p>{/if}
        </div>
        <div class="feld">
          <label for="an-frist">Bitte eintragen bis</label>
          <input id="an-frist" type="date" bind:value={entwurf.frist} aria-invalid={!!feldFehler.frist} aria-describedby="an-frist-f" />
          {#if feldFehler.frist}<p id="an-frist-f" class="fehlertext">{feldFehler.frist}</p>{/if}
        </div>
      </div>

      <fieldset class="feld">
        <legend>Antworten je</legend>
        <label class="haken"><input type="radio" name="an-art" value={false} bind:group={entwurf.halbtage} /> <span>ganzem Tag</span></label>
        <label class="haken"><input type="radio" name="an-art" value={true} bind:group={entwurf.halbtage} /> <span>Halbtag: Vormittag (bis 14 Uhr) und ab 14 Uhr</span></label>
      </fieldset>

      <div class="feld">
        <label for="an-ansprech">Ansprechperson bei Fragen (optional)</label>
        <select id="an-ansprech" bind:value={entwurf.ansprech_id} aria-describedby="an-ansprech-h">
          <option value="">– keine –</option>
          {#each personen as p (p.id)}<option value={p.id}>{p.rufname}</option>{/each}
        </select>
        <p id="an-ansprech-h" class="leise klein">Die Handy-Seite zeigt nur den Rufnamen: „Etwas erklären? Bitte direkt bei … melden.“</p>
      </div>

      <fieldset class="feld">
        <legend>Wer ist gefragt? ({entwurf.person_ids.length})</legend>
        <div class="schnell">
          <button type="button" class="textknopf" onclick={alleMitLink}>Alle mit Link</button>
          <button type="button" class="textknopf" onclick={() => (entwurf.person_ids = [])}>Keine</button>
          {#if produktionen.length}
            <label class="nur-vorleser" for="an-prod">Besetzung einer Produktion dazunehmen</label>
            <select id="an-prod" bind:value={produktionWahl} onchange={besetzungDazu}>
              <option value="">Besetzung dazunehmen …</option>
              {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}</option>{/each}
            </select>
          {/if}
        </div>
        {#if feldFehler.person_ids}<p class="fehlertext" role="alert">{feldFehler.person_ids}</p>{/if}
        {#if !personen.length}
          <p class="leise klein">Noch keine Personen angelegt (Bestand › Personen).</p>
        {:else}
          <div class="personen">
            {#each personen as p (p.id)}
              <label class="haken">
                <input type="checkbox" value={p.id} bind:group={entwurf.person_ids} />
                <span>{p.rufname}{#if !hatLink.has(p.id)}<span class="leise">{" – kein gültiger Link"}</span>{/if}</span>
              </label>
            {/each}
          </div>
        {/if}
      </fieldset>
      {#if fenster.art === "aendern"}
        <p class="leise klein">Schon gegebene Antworten, die nicht mehr passen (Tag außerhalb des Zeitraums, Person nicht mehr gefragt, ganze Tage ↔ Halbtage), löscht der Server.</p>
      {/if}
    {:else if fenster.art === "beenden"}
      <p class="text">
        Die Anfrage für {anf.zeitraumText(fenster.a)} verschwindet von den Handy-Seiten, und der Server löscht alle Antworten dazu. Was du schon
        in den Plan übernommen hast, bleibt.
      </p>
    {:else}
      <p class="text">Die beendete Anfrage für {anf.zeitraumText(fenster.a)} wird aus dieser Liste genommen.</p>
    {/if}
  </Dialog>
{/if}

<style>
  .text{max-width:720px;line-height:1.5;margin:0 0 12px}
  .hinweis{max-width:720px}
  .klein{font-size:var(--fs-sm)}
  .zeile-kopf{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:960px;margin:8px 0}
  .zeile-kopf h2{margin:0}
  .liste{list-style:none;margin:8px 0 0;padding:0;max-width:960px;border:1px solid var(--n-rand);border-radius:var(--radius);background:#fff}
  .liste li{padding:10px 14px;border-top:1px solid var(--n-flaeche-3)}
  .liste li:first-child{border-top:0}
  .kopf{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
  .stand{margin:2px 0 0;font-size:var(--fs-sm);color:var(--n-text-2)}
  .stand.alt{color:var(--sig-warnung-text)}
  .knoepfe{display:flex;flex-wrap:wrap;gap:6px}
  .beendet{margin:14px 0 0;max-width:960px}
  .beendet summary{cursor:pointer;color:var(--n-text-2)}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;max-width:720px}
  .fehler{margin:0 0 12px;max-width:720px}
  .drei{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0 12px}
  .schnell{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 8px}
  .personen{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:2px 12px;max-height:260px;overflow:auto;padding:4px 2px}
  .haken{display:flex;align-items:center;gap:6px}
</style>
