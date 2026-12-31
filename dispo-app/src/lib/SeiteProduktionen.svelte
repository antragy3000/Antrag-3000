<script>
  // Seite "Produktionen": Stücke oder Programmpunkte mit Besetzung
  // (Rolle -> Person). Die Besetzung verweist auf die Person, sie wird nicht
  // abgeschrieben – so ziehen später alle Termine mit, wenn sie sich ändert.
  // Inhaltshinweise (D2a): gelten für jede Vorstellung, öffentlich.
  //
  // Das Fenster hat vier Reiter (Paket 4, nach Praxistest „zu chaotisch“;
  // „Szenen“ seit dem Probeplan, PP2a):
  //   Allgemein · Besetzung und Gruppen · Szenen · Publikum
  // Besetzung und Gruppen sind EINE Tabelle: oben die Rollen (Bühne), darunter
  // die Aufgaben (Team), je Gruppe eine Spalte zum Anhaken. So sieht man auf
  // einen Blick, wer wo dabei ist. Die Personen-Auswahl ist nach Abteilung
  // gegliedert.
  import { tick } from "svelte";
  import * as b from "./bestand.js";
  import * as pub from "./publikum.js";
  import * as bst from "./bausteine.js";
  import Dialog from "./Dialog.svelte";

  let { daten, aendern, zuPersonen } = $props();

  let mitArchiv = $state(false);
  let entwurf = $state(null);
  let neu = $state(false);
  let ff = $state({});

  let liste = $derived(b.sichtbar(daten.produktionen, mitArchiv, "titel"));
  let archivZahl = $derived(daten.produktionen.filter((p) => p.archiviert).length);
  const rufname = (id) => daten.personen.find((p) => p.id === id)?.rufname ?? "";

  // ---- Reiter (Muster „Tabs“: Pfeiltasten wechseln, Tab springt in den Inhalt) ----
  // „Szenen“ gehört zum Probeplan – ausgeblendet, wenn der es ist (Szenen zählen dort als Einträge).
  const ALLE_REITER = [
    { k: "allgemein", text: "Allgemein" },
    { k: "besetzung", text: "Besetzung und Gruppen" },
    { k: "szenen", text: "Szenen" },
    { k: "publikum", text: "Publikum" },
  ];
  let REITER = $derived(ALLE_REITER.filter((r) => r.k !== "szenen" || bst.sichtbar(daten, "probeplan")));
  let reiter = $state("allgemein");
  // Zu welchem Reiter gehört ein Fehler-Schlüssel aus produktionPruefen?
  const reiterVon = (schluessel) =>
    /^(besetzung-|gruppe-|gruppen$)/.test(schluessel) ? "besetzung" : /^(szene-|szenen$)/.test(schluessel) ? "szenen" : /^inhalt-/.test(schluessel) ? "publikum" : "allgemein";
  let reiterMitFehler = $derived(new Set(Object.keys(ff).map(reiterVon)));
  async function reiterTaste(e, i) {
    const n = e.key === "ArrowRight" ? (i + 1) % REITER.length : e.key === "ArrowLeft" ? (i + REITER.length - 1) % REITER.length : e.key === "Home" ? 0 : e.key === "End" ? REITER.length - 1 : -1;
    if (n < 0) return;
    e.preventDefault();
    reiter = REITER[n].k;
    await tick();
    document.getElementById(`pr-tab-${reiter}`)?.focus();
  }

  function oeffnen(p) {
    neu = !p;
    ff = {};
    reiter = "allgemein";
    entwurf = p
      ? JSON.parse(JSON.stringify({ ...p, besetzung: p.besetzung.map((z) => ({ ...z, art: b.besetzungArt(z, daten.personen) })), dauer_min: p.dauer_min ?? "", pause_min: p.pause_min ?? "", gruppen: p.gruppen ?? [], szenen: (p.szenen ?? []).map((z) => ({ ...z, dauer_min: z.dauer_min ?? "" })), inhaltshinweise: p.inhaltshinweise ?? [], ticketlink: p.ticketlink ?? "" }))
      : { id: b.neueId(), titel: "", dauer_min: "", pause_min: "", besetzung: [], gruppen: [], szenen: [], inhaltshinweise: [], ticketlink: "", archiviert: false };
  }
  // Rolle in einer Gruppe an- oder abhaken.
  function rolleUmschalten(g, rolleId, an) {
    g.rollen = an ? [...g.rollen, rolleId] : g.rollen.filter((id) => id !== rolleId);
  }
  // Nummer innerhalb der eigenen Art: „Rolle 2“, „Aufgabe 1“.
  const nummer = (i) => entwurf.besetzung.slice(0, i + 1).filter((x) => x.art === entwurf.besetzung[i].art).length;
  const artVon = (k) => b.BESETZUNG_ARTEN.find((a) => a.k === k);
  const zeilenName = (z, i) => `${artVon(z.art).eins} ${nummer(i)}`;
  const rollenName = (z, i) => z.rolle || rufname(z.person_id) || zeilenName(z, i);
  const gruppenName = (g, i) => g.name || `Gruppe ${i + 1}`;
  const zu = () => (entwurf = null);

  // Neue Zeile/Spalte: gleich ins Namensfeld springen.
  async function rolleNeu(art) {
    const id = b.neueId();
    entwurf.besetzung.push({ id, art, rolle: "", person_id: null });
    await tick();
    document.getElementById(`pr-r-${id}`)?.focus();
  }
  async function gruppeNeu() {
    const id = b.neueId();
    entwurf.gruppen.push({ id, name: "", rollen: [] });
    await tick();
    document.getElementById(`pr-g-${id}`)?.focus();
  }
  function rolleEntfernen(i) {
    const [weg] = entwurf.besetzung.splice(i, 1);
    for (const g of entwurf.gruppen) g.rollen = g.rollen.filter((id) => id !== weg.id);
    for (const z of entwurf.szenen) z.rollen = z.rollen.filter((id) => id !== weg.id);
  }

  // ---- Szenen (Probeplan, PP2a) -------------------------------------------
  // Zeilen = Szenen in Stück-Reihenfolge, Spalten = Rollen (Bühne). Aufgaben
  // (Licht, Ton …) holt man im Probeplan über Abteilung oder Person dazu.
  let buehnenRollen = $derived(entwurf ? entwurf.besetzung.map((z, i) => ({ z, i })).filter((x) => x.z.art === "rolle") : []);
  const szenenName = (z, i) => z.name || `Szene ${i + 1}`;
  let szenenMeldung = $state("");
  async function szeneNeu() {
    const id = b.neueId();
    entwurf.szenen.push({ id, name: "", seiten: "", dauer_min: "", rollen: [] });
    await tick();
    document.getElementById(`pr-s-${id}`)?.focus();
  }
  async function szeneSchieben(i, um) {
    const j = i + um;
    if (j < 0 || j >= entwurf.szenen.length) return;
    const [z] = entwurf.szenen.splice(i, 1);
    entwurf.szenen.splice(j, 0, z);
    szenenMeldung = `„${szenenName(z, j)}“ ist jetzt an Stelle ${j + 1}.`;
    // Fokus bleibt am selben Knopf der verschobenen Szene.
    await tick();
    document.getElementById(`pr-s-${um < 0 ? "hoch" : "runter"}-${z.id}`)?.focus();
  }
  function szeneEntfernen(i) {
    const z = entwurf.szenen[i];
    // Steht die Szene schon in einem Probeplan, gleich sagen statt erst beim Speichern.
    const stellen = neu ? [] : b.szeneVerweise(daten, entwurf.id, z.id);
    if (stellen.length) {
      szenenMeldung = `„${szenenName(z, i)}“ wird noch gebraucht: ${stellen.join("; ")}. Bitte dort zuerst entfernen.`;
      return;
    }
    entwurf.szenen.splice(i, 1);
    szenenMeldung = `„${szenenName(z, i)}“ entfernt.`;
  }
  function szeneRolle(z, rolleId, an) {
    z.rollen = an ? [...z.rollen, rolleId] : z.rollen.filter((id) => id !== rolleId);
  }
  const inGruppe = (g) => g.rollen.filter((id) => entwurf.besetzung.some((z) => z.id === id)).length;

  async function speichern() {
    const { fehler, wert } = b.produktionPruefen(entwurf, daten.personen);
    ff = fehler;
    if (Object.keys(fehler).length) {
      // Zum ersten Reiter mit Fehler wechseln, sonst sieht man die Markierung nicht.
      const hin = REITER.find((r) => Object.keys(fehler).some((x) => reiterVon(x) === r.k));
      if (hin) reiter = hin.k;
      throw new Error("Bitte die markierten Angaben prüfen.");
    }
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
    <div class="reiter" role="tablist" aria-label="Bereiche der Produktion">
      {#each REITER as r, i (r.k)}
        <button
          type="button"
          role="tab"
          id="pr-tab-{r.k}"
          aria-selected={reiter === r.k}
          aria-controls="pr-panel"
          tabindex={reiter === r.k ? 0 : -1}
          onclick={() => (reiter = r.k)}
          onkeydown={(e) => reiterTaste(e, i)}
        >{r.text}{#if reiterMitFehler.has(r.k)} <span class="fehler-punkt" aria-hidden="true">●</span><span class="nur-vorleser"> (enthält Fehler)</span>{/if}</button>
      {/each}
    </div>

    <div role="tabpanel" id="pr-panel" aria-labelledby="pr-tab-{reiter}" class="panel">
      {#if reiter === "allgemein"}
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
        <!-- Ticketlink nur mit „Vorstellungen & Spielplan“ – oder wenn gespeichert schon einer da ist. -->
        {#if bst.feldZeigen(daten, "vorstellungen", daten.produktionen.find((p) => p.id === entwurf.id)?.ticketlink)}
        <div class="feld">
          <label for="pr-ticket">Ticketlink <span class="leise">(freiwillig)</span> <span class="datenstufe">öffentlich im Spielplan</span></label>
          <input id="pr-ticket" bind:value={entwurf.ticketlink} inputmode="url" placeholder="https://…" autocomplete="off" aria-invalid={!!ff.ticketlink} aria-describedby={ff.ticketlink ? "pr-ticket-f" : undefined} />
          {#if ff.ticketlink}<p class="fehlertext" id="pr-ticket-f">{ff.ticketlink}</p>{/if}
        </div>
        {/if}
      {:else if reiter === "besetzung"}
        <p class="leise klein"><b>Rollen</b> stehen auf der Bühne, <b>Aufgaben</b> übernimmt das Team (Regie, Licht, Ton …). Eine <b>Gruppe</b> (Spalte) fasst Rollen zusammen, z. B. „Szene 3“ – im Termin wählst du dann die Gruppe statt einzelner Personen; nach einer Umbesetzung stimmt sie weiter.</p>
        {#if !daten.personen.some((p) => !p.archiviert)}
          <p class="leise klein">Noch keine Personen angelegt. Du kannst Rollen schon eintragen und die Personen später zuordnen{#if zuPersonen} – oder <button type="button" class="textknopf" onclick={() => { zu(); zuPersonen(); }}>zuerst Personen anlegen</button>{/if}.</p>
        {/if}
        <div class="matrix-rahmen">
            <table class="matrix">
              <caption class="nur-vorleser">Besetzung und Gruppen: je Rolle die Person und die Gruppen, zu denen sie gehört</caption>
              <thead>
                <tr>
                  <th scope="col" class="m-rolle"><span class="nur-vorleser">Rolle oder Aufgabe</span></th>
                  <th scope="col" class="m-person"><span class="nur-vorleser">Person</span></th>
                  {#each entwurf.gruppen as g, gi (g.id)}
                    <th scope="col" class="m-gruppe">
                      <div class="gkopf">
                        <input id="pr-g-{g.id}" class="eingabe" bind:value={g.name} aria-label={`Gruppe ${gi + 1}: Name`} placeholder="z. B. Szene 3" autocomplete="off" aria-invalid={!!ff[`gruppe-${gi}`] || !!ff.gruppen} />
                        <button type="button" class="mini-x" aria-label={`Gruppe ${g.name ? `„${g.name}“` : gi + 1} entfernen`} onclick={() => entwurf.gruppen.splice(gi, 1)}>✕</button>
                      </div>
                    </th>
                  {/each}
                  <th scope="col" class="m-weg"><span class="nur-vorleser">Entfernen</span></th>
                </tr>
              </thead>
              {#each b.BESETZUNG_ARTEN as art (art.k)}
                <tbody>
                  <tr class="abschnitt">
                    <th scope="rowgroup">{art.text}</th>
                    <td class="leise">{art.person}</td>
                    <td colspan={1 + entwurf.gruppen.length}></td>
                  </tr>
                  {#each entwurf.besetzung as z, i (z.id)}
                    {#if z.art === art.k}
                      <tr>
                        <td><input id="pr-r-{z.id}" class="eingabe" bind:value={z.rolle} aria-label={`${zeilenName(z, i)}: Bezeichnung`} placeholder={art.beispiel} autocomplete="off" aria-invalid={!!ff[`besetzung-${i}`]} /></td>
                        <td>
                          <select class="eingabe" bind:value={z.person_id} aria-label={`${zeilenName(z, i)}: Person`}>
                            <option value={null}>– noch offen –</option>
                            {#each b.personenNachAbteilung(daten.personen, z.art, z.person_id) as g (g.abteilung)}
                              <optgroup label={g.abteilung}>
                                {#each g.personen as p (p.id)}<option value={p.id}>{p.rufname}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
                              </optgroup>
                            {/each}
                          </select>
                        </td>
                        {#each entwurf.gruppen as g, gi (g.id)}
                          <td class="m-haken"><input type="checkbox" checked={g.rollen.includes(z.id)} onchange={(e) => rolleUmschalten(g, z.id, e.currentTarget.checked)} aria-label={`${rollenName(z, i)} in ${gruppenName(g, gi)}`} /></td>
                        {/each}
                        <td><button type="button" class="symbolknopf" aria-label={`${zeilenName(z, i)}${z.rolle ? ` „${z.rolle}“` : ""} entfernen`} onclick={() => rolleEntfernen(i)}>✕</button></td>
                      </tr>
                      {#if ff[`besetzung-${i}`]}<tr><td colspan={3 + entwurf.gruppen.length} class="fehlertext">{ff[`besetzung-${i}`]}</td></tr>{/if}
                    {/if}
                  {/each}
                  <tr class="dazu">
                    <td colspan={3 + entwurf.gruppen.length}><button type="button" class="textknopf" onclick={() => rolleNeu(art.k)}>+ {art.eins}</button></td>
                  </tr>
                </tbody>
              {/each}
              {#if entwurf.gruppen.length && entwurf.besetzung.length}
                <tfoot>
                  <tr>
                    <th scope="row" colspan="2">in der Gruppe</th>
                    {#each entwurf.gruppen as g (g.id)}<td class="m-haken">{inGruppe(g)}</td>{/each}
                    <td></td>
                  </tr>
                </tfoot>
              {/if}
            </table>
          </div>
        {#each entwurf.gruppen as g, gi (g.id)}{#if ff[`gruppe-${gi}`]}<p class="fehlertext">{ff[`gruppe-${gi}`]}</p>{/if}{/each}
        {#if ff.gruppen}<p class="fehlertext">{ff.gruppen}</p>{/if}
        <div class="knoepfe-links">
          <button type="button" class="knopf-2" onclick={gruppeNeu}>+ Gruppe</button>
        </div>
      {:else if reiter === "szenen"}
        <p class="leise klein">Szenen brauchst du für den <b>Probeplan</b>: Dort wählst du je Block eine Szene, und Dispo weiß, wer gebraucht wird. Hake die Rollen an, die in der Szene spielen – wer sie spielt, steht in der Besetzung; nach einer Umbesetzung stimmt die Szene weiter. Seiten und Dauer sind freiwillig.</p>
        {#if !buehnenRollen.length}
          <p class="leise klein">Noch keine Rollen. Lege sie zuerst im Reiter <button type="button" class="textknopf" onclick={() => (reiter = "besetzung")}>„Besetzung und Gruppen“</button> an – Szenen kannst du schon jetzt eintragen.</p>
        {/if}
        {#if entwurf.szenen.length}
          <div class="matrix-rahmen">
            <table class="matrix">
              <caption class="nur-vorleser">Szenen in der Reihenfolge des Stücks: Name, Seiten, Dauer und die Rollen, die in der Szene spielen</caption>
              <thead>
                <tr>
                  <th scope="col" class="m-szene">Szene</th>
                  <th scope="col" class="m-seiten">Seiten</th>
                  <th scope="col" class="m-dauer">Dauer (Min.)</th>
                  {#each buehnenRollen as { z, i } (z.id)}
                    <th scope="col" class="m-rollenkopf">{rollenName(z, i)}<span class="m-wer">{rufname(z.person_id) || "offen"}</span></th>
                  {/each}
                  <th scope="col" class="m-ordnen"><span class="nur-vorleser">Reihenfolge und Entfernen</span></th>
                </tr>
              </thead>
              <tbody>
                {#each entwurf.szenen as sz, si (sz.id)}
                  <tr>
                    <td><input id="pr-s-{sz.id}" class="eingabe" bind:value={sz.name} aria-label={`Szene ${si + 1}: Name`} placeholder="z. B. Szene 3 – Am Hafen" autocomplete="off" aria-invalid={!!ff[`szene-${si}`] || !!ff.szenen} /></td>
                    <td><input class="eingabe" bind:value={sz.seiten} aria-label={`${szenenName(sz, si)}: Seiten (freiwillig)`} autocomplete="off" /></td>
                    <td><input class="eingabe" bind:value={sz.dauer_min} inputmode="numeric" aria-label={`${szenenName(sz, si)}: Dauer in Minuten (freiwillig)`} autocomplete="off" /></td>
                    {#each buehnenRollen as { z, i } (z.id)}
                      <td class="m-haken"><input type="checkbox" checked={sz.rollen.includes(z.id)} onchange={(e) => szeneRolle(sz, z.id, e.currentTarget.checked)} aria-label={`${rollenName(z, i)} in ${szenenName(sz, si)}`} /></td>
                    {/each}
                    <td class="m-ordnen-knoepfe">
                      <button type="button" id="pr-s-hoch-{sz.id}" class="mini-x" aria-label={`${szenenName(sz, si)} nach oben`} disabled={si === 0} onclick={() => szeneSchieben(si, -1)}>▲</button>
                      <button type="button" id="pr-s-runter-{sz.id}" class="mini-x" aria-label={`${szenenName(sz, si)} nach unten`} disabled={si === entwurf.szenen.length - 1} onclick={() => szeneSchieben(si, 1)}>▼</button>
                      <button type="button" class="mini-x weg" aria-label={`${szenenName(sz, si)} entfernen`} onclick={() => szeneEntfernen(si)}>✕</button>
                    </td>
                  </tr>
                  {#if ff[`szene-${si}`]}<tr><td colspan={4 + buehnenRollen.length} class="fehlertext">{ff[`szene-${si}`]}</td></tr>{/if}
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
        {#if ff.szenen}<p class="fehlertext">{ff.szenen}</p>{/if}
        <p class="leise klein" role="status" aria-live="polite">{szenenMeldung}</p>
        <div class="knoepfe-links">
          <button type="button" class="knopf-2" onclick={szeneNeu}>+ Szene</button>
        </div>
      {:else}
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
      {/if}
    </div>
  </Dialog>
{/if}

<style>
  .reiter{display:flex;gap:2px;border-bottom:1px solid var(--n-rand);margin:0 0 14px;overflow-x:auto}
  .reiter button{border:0;border-bottom:3px solid transparent;background:none;font:inherit;font-size:var(--fs-sm);color:var(--n-text-2);padding:8px 12px;cursor:pointer;white-space:nowrap}
  .reiter button[aria-selected="true"]{border-bottom-color:var(--marke-beere);color:var(--n-text);font-weight:600}
  .reiter button:hover{color:var(--n-text)}
  .fehler-punkt{color:var(--sig-gefahr-text);font-size:10px;vertical-align:middle}
  .panel{min-height:220px}
  .matrix-rahmen{overflow-x:auto;margin:0 0 10px}
  .matrix{border-collapse:collapse;width:100%;font-size:var(--fs-sm)}
  .matrix th{text-align:left;font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2);padding:4px 6px 6px;vertical-align:bottom}
  .matrix td{padding:4px 6px;border-top:1px solid var(--n-flaeche-3);vertical-align:middle}
  .matrix tfoot th,.matrix tfoot td{border-top:1px solid var(--n-rand);font-size:var(--fs-xs);color:var(--n-text-2);font-weight:600}
  .m-rolle{min-width:170px}
  .m-person{min-width:150px}
  .m-gruppe{min-width:160px;width:160px}
  .m-weg{width:44px}
  .m-haken{text-align:center}
  .m-haken input{width:18px;height:18px;cursor:pointer}
  .gkopf{display:flex;align-items:center;gap:4px}
  .gkopf .eingabe{padding:6px 8px;font-size:var(--fs-sm);font-weight:400}
  .mini-x{flex:none;width:26px;height:26px;border:1px solid var(--n-muted);border-radius:6px;background:#fff;color:var(--n-text-2);font:inherit;font-size:13px;cursor:pointer}
  .mini-x:hover{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text)}
  .knoepfe-links{display:flex;gap:8px;flex-wrap:wrap}
  .m-szene{min-width:180px}
  .m-seiten{min-width:76px}
  .m-dauer{min-width:70px}
  .m-rollenkopf{min-width:56px;text-align:center !important}
  .m-wer{display:block;font-weight:400;color:var(--n-text-2)}
  .m-ordnen{width:96px}
  .m-ordnen-knoepfe{white-space:nowrap}
  .mini-x:disabled{opacity:.4;cursor:default;background:#fff;color:var(--n-text-2)}
  .mini-x:not(.weg):hover:not(:disabled){background:var(--marke-beere-tint);color:var(--marke-beere-dunkel)}
  .matrix .abschnitt th,.matrix .abschnitt td{padding-top:14px;border-top:0;font-size:var(--fs-sm);color:var(--n-text);font-weight:700}
  .matrix .abschnitt td.leise{font-weight:400;font-size:var(--fs-xs);color:var(--n-text-2);vertical-align:bottom}
  .matrix tbody + tbody .abschnitt th,.matrix tbody + tbody .abschnitt td{border-top:1px solid var(--n-rand)}
  .matrix .dazu td{border-top:0;padding-bottom:6px}
  .inhalt{grid-template-columns:170px 1fr 160px 38px}
  @media (max-width:640px){.inhalt{grid-template-columns:1fr 38px}.inhalt > :nth-child(2),.inhalt > :nth-child(3){grid-column:1/-1}.inhalt > button{grid-row:1;grid-column:2}}
  .klein{margin:0 0 8px}
</style>
