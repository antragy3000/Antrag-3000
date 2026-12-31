<script>
  // Seite "Versionen" (Etappe D2f-1, UI-Entwurf Bildschirm 7):
  // Gedankenspiele zum Plan („B: Premiere eine Woche später“), ohne den
  // gültigen Plan anzufassen.
  //
  // - Oben die Versionen als Karten, darunter die gewählte Version als
  //   Tagesliste. Bearbeiten geht wie in der Terminliste über das gewohnte
  //   Termin-Fenster – aber auf der SICHT der Version (versionen.js), damit
  //   jede Änderung nur in der Version landet.
  // - Paket 5: Standard ist der KALENDER (die Wochen-Seite mit `version`,
  //   Termine des übrigen Plans schraffiert zum Ansehen). Die Tagesliste
  //   bleibt als Ansicht „Liste“ (gut vorlesbar, Überblick über viele Wochen).
  // - Warnungen werden gegen den Rest des Plans gerechnet und hier nur
  //   gezeigt; „bewusst so“ bestätigt man im gültigen Plan.
  // - D2f-2: zweite Ansicht „Nebeneinander vergleichen“ (VersionVergleich).
  // - D2f-3: „Festlegen …“ (FestlegenFenster) – danach ist die Sicherung
  //   „Stand vor dem Festlegen am …“ gewählt.
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import * as v from "./versionen.js";
  import TerminFenster from "./TerminFenster.svelte";
  import VersionFenster from "./VersionFenster.svelte";
  import VersionVergleich from "./VersionVergleich.svelte";
  import FestlegenFenster from "./FestlegenFenster.svelte";
  import SeiteWoche from "./SeiteWoche.svelte";

  let { daten, aendern, heute } = $props();

  let mitArchiv = $state(false);
  let liste = $derived((daten.versionen ?? []).filter((x) => mitArchiv || !x.archiviert));
  let archiviertZahl = $derived((daten.versionen ?? []).filter((x) => x.archiviert).length);
  let gewaehlt = $state((daten.versionen ?? []).find((x) => !x.archiviert)?.id ?? null);
  let ver = $derived(liste.find((x) => x.id === gewaehlt) ?? null);

  const zahlenText = (z) =>
    [z.warnungen === 1 ? "1 Warnung" : `${z.warnungen} Warnungen`, z.probentage === 1 ? "1 Probentag" : `${z.probentage} Probentage`, z.vorstellungen === 1 ? "1 Vorstellung" : `${z.vorstellungen} Vorstellungen`].join(" · ");
  let karten = $derived(liste.map((x) => ({ x, z: v.versionZahlen(daten, x.id) })));

  // Gewählte Version
  let sicht = $derived(ver ? v.sicht(daten, ver.id) : null);
  let tage = $derived(ver ? t.nachTagen(ver.termine) : []);
  let zv = $derived(ver ? v.versionZahlen(daten, ver.id) : null);
  let zp = $derived(ver ? v.planZahlen(daten, ver.ausschnitt) : null);
  let warnungen = $derived(ver ? v.versionWarnungen(daten, ver.id) : []);
  let offeneW = $derived(k.offene(warnungen));
  let marken = $derived(k.jeTermin(offeneW));

  let ansicht = $state("kalender"); // "kalender" | "liste" | "vergleich"
  let meldung = $state("");
  function festgelegt(name, sicherungsId) {
    const s = v.versionFinden(daten, sicherungsId);
    meldung = `„${name}“ ist jetzt der gültige Plan.${s ? ` Der alte Stand liegt als Version „${s.name}“ bereit.` : ""}`;
    if (s) gewaehlt = s.id;
    ansicht = "kalender";
  }
  let fenster = $state(null); // {art: "version", version} | {art: "termin", termin, neu}
  function neuerTermin() {
    const aktive = daten.produktionen.filter((p) => !p.archiviert);
    const prod = ver.ausschnitt.produktionen.length === 1 ? ver.ausschnitt.produktionen[0] : aktive.length === 1 ? aktive[0].id : null;
    const termin = t.neuerTermin(b.neueId(), ver.ausschnitt.von, prod);
    if (ver.ausschnitt.raeume.length === 1) termin.raum_id = ver.ausschnitt.raeume[0];
    fenster = { art: "termin", termin, neu: true };
  }
  // Änderungen aus dem Termin-Fenster landen NUR in der Version.
  const inVersion = (fn) => aendern(v.inVersion(ver.id, fn));
  const wer = (termin) => t.beteiligteAufloesen(sicht, termin.beteiligte);
  // Für den Kalender: welche Termine gehören zur Version?
  let kalender = $derived(ver ? { name: ver.name, eigene: new Set(ver.termine.map((x) => x.id)), von: ver.ausschnitt.von, nurLesen: !!ver.archiviert } : null);
  const angelegt = (x) => (x.angelegt_am ? `angelegt ${new Date(x.angelegt_am).toLocaleDateString("de-DE")}` : "");
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Dispoplan-Versionen</h1>
  <button class="knopf" onclick={() => (fenster = { art: "version", version: null })}>+ Neue Version</button>
</div>
<p class="einl leise">
  Eine Version ist ein Gedankenspiel für einen Ausschnitt des Plans – etwa „Premiere eine Woche später“. Ihr könnt darin frei verschieben, löschen und
  ergänzen: Der gültige Plan ändert sich dabei nicht.
</p>

<p class="meldung" role="status">{meldung}</p>
{#if archiviertZahl}
  <label class="haken"><input type="checkbox" bind:checked={mitArchiv} /> <span>Archivierte Versionen zeigen ({archiviertZahl})</span></label>
{/if}

{#if !liste.length}
  <div class="leer">
    <p>{archiviertZahl ? "Alle Versionen sind archiviert." : "Noch keine Versionen. Legt eine an, wenn ihr eine Planung ausprobieren wollt, ohne den gültigen Plan zu verändern."}</p>
    <button class="knopf" onclick={() => (fenster = { art: "version", version: null })}>{archiviertZahl ? "Neue Version anlegen" : "Erste Version anlegen"}</button>
  </div>
{:else}
  <ul class="karten" aria-label="Versionen">
    {#each karten as { x, z } (x.id)}
      <li>
        <button class="karte" class:an={x.id === gewaehlt} aria-pressed={x.id === gewaehlt} onclick={() => (gewaehlt = x.id)}>
          <span class="name">{x.name}</span>
          <span class="leise klein">{v.ausschnittText(daten, x.ausschnitt)}</span>
          <span class="leise klein">{angelegt(x)}{x.status === "festgelegt" ? ` · festgelegt ${new Date(x.festgelegt_am).toLocaleDateString("de-DE")}` : x.archiviert ? " · archiviert" : ""}</span>
          <span class="klein" class:warnt={z.warnungen}>{zahlenText(z)}</span>
        </button>
      </li>
    {/each}
  </ul>

  <fieldset class="ansicht">
    <legend class="nur-vorleser">Ansicht</legend>
    <label class:an={ansicht === "kalender"}><input type="radio" name="ve-ansicht" value="kalender" bind:group={ansicht} /> Kalender</label>
    <label class:an={ansicht === "liste"}><input type="radio" name="ve-ansicht" value="liste" bind:group={ansicht} /> Liste</label>
    <label class:an={ansicht === "vergleich"}><input type="radio" name="ve-ansicht" value="vergleich" bind:group={ansicht} /> Nebeneinander vergleichen</label>
  </fieldset>

  {#if ansicht === "vergleich"}
    {#key gewaehlt}<VersionVergleich {daten} {aendern} rechtsStart={gewaehlt ?? liste[0]?.id} />{/key}
  {:else if ver}
    <section class="version" aria-labelledby="ve-titel">
      <div class="kopf">
        <h2 id="ve-titel">{ver.name}</h2>
        <div class="knoepfe">
          <button class="knopf-2" onclick={() => (fenster = { art: "version", version: ver })}>Umbenennen / archivieren …</button>
          {#if !ver.archiviert}<button class="knopf-2" onclick={() => (fenster = { art: "festlegen" })}>Festlegen …</button>{/if}
          {#if !ver.archiviert && ansicht === "liste"}<button class="knopf" onclick={neuerTermin}>+ Termin in dieser Version</button>{/if}
        </div>
      </div>
      <p class="leise klein">Ausschnitt: {v.ausschnittText(daten, ver.ausschnitt)}</p>
      {#if ver.archiviert}<p class="hinweis klein">Diese Version ist archiviert. Zum Bearbeiten erst zurückholen.</p>{/if}

      <div class="tabelle-rahmen schmal">
        <table class="tabelle">
          <caption class="nur-vorleser">Gültiger Plan und Version im selben Ausschnitt</caption>
          <thead><tr><th scope="col"></th><th scope="col" class="zahl">Termine</th><th scope="col" class="zahl">Probentage</th><th scope="col" class="zahl">Vorstellungen</th><th scope="col" class="zahl">Warnungen</th></tr></thead>
          <tbody>
            <tr><th scope="row">Gültiger Plan</th><td class="zahl">{zp.termine}</td><td class="zahl">{zp.probentage}</td><td class="zahl">{zp.vorstellungen}</td><td class="zahl">{zp.warnungen}</td></tr>
            <tr><th scope="row">„{ver.name}“</th><td class="zahl">{zv.termine}</td><td class="zahl">{zv.probentage}</td><td class="zahl">{zv.vorstellungen}</td><td class="zahl" class:warnt={zv.warnungen}>{zv.warnungen}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="leise klein">Gezählt wird ohne abgesagte Termine, Entwürfe zählen mit. Warnungen prüfen die Version auch gegen den Rest des Plans.</p>

      {#if offeneW.length}
        <div class="warnbox" role="region" aria-labelledby="ve-w">
          <p id="ve-w"><b><span aria-hidden="true">⚠</span> {offeneW.length === 1 ? "1 Warnung" : `${offeneW.length} Warnungen`} in dieser Version</b></p>
          <ul>
            {#each offeneW as w (w.schluessel)}<li><b>{w.kurz}:</b> {w.text}</li>{/each}
          </ul>
        </div>
      {/if}

      {#if ansicht === "kalender"}
        <div class="kalender">
          {#key ver.id}<SeiteWoche daten={sicht} aendern={inVersion} {heute} version={kalender} />{/key}
        </div>
      {:else if !tage.length}
        <p class="leer-zeile">In dieser Version gibt es noch keine Termine.</p>
      {:else}
        <div class="tabelle-rahmen">
          <table class="tabelle">
            <caption class="nur-vorleser">Termine der Version „{ver.name}“</caption>
            <thead><tr><th scope="col">Zeit</th><th scope="col">Termin</th><th scope="col">Raum</th><th scope="col">Beteiligte</th><th scope="col">Status</th></tr></thead>
            {#each tage as tag (tag.datum)}
              <tbody>
                <tr class="tag"><th scope="colgroup" colspan="5">{t.tagText(tag.datum)}</th></tr>
                {#each tag.termine as termin (termin.id)}
                  {@const w = wer(termin)}
                  <tr class:abgesagt={termin.status === "abgesagt"}>
                    <td class="zeit">{t.zeitText(termin)}</td>
                    <td>
                      {#if ver.archiviert}
                        {t.terminTitel(sicht, termin)}
                      {:else}
                        <button class="textknopf" onclick={() => (fenster = { art: "termin", termin, neu: false })}>{t.terminTitel(sicht, termin)}</button>
                      {/if}
                      {#if !v.imAusschnitt({ ...ver.ausschnitt, produktionen: [], raeume: [] }, termin)}<span class="chip">außerhalb des Ausschnitts</span>{/if}
                      {#if marken.get(termin.id)}<span class="chip warn">⚠ {k.kurzText(marken.get(termin.id))}</span>{/if}
                    </td>
                    <td>{t.raumText(sicht, termin.raum_id) || "–"}</td>
                    <td>{#if w.personen.length}{t.namenKurz(w.personen)}{:else}<span class="leise">–</span>{/if}</td>
                    <td><span class="chip st-{termin.status}">{t.statusText(termin.status)}</span></td>
                  </tr>
                {/each}
              </tbody>
            {/each}
          </table>
        </div>
      {/if}
    </section>
  {/if}
{/if}

{#if fenster?.art === "festlegen" && ver}
  {@const name = ver.name}
  <FestlegenFenster {daten} version={ver} {aendern} {heute} schliessen={() => (fenster = null)} fertig={(id) => festgelegt(name, id)} />
{:else if fenster?.art === "version"}
  <VersionFenster {daten} version={fenster.version} {aendern} {heute} schliessen={() => (fenster = null)} fertig={(id) => (gewaehlt = id)} />
{:else if fenster?.art === "termin" && ver}
  <TerminFenster daten={sicht} termin={fenster.termin} neu={fenster.neu} aendern={inVersion} version={ver.name} schliessen={() => (fenster = null)} />
{/if}

<style>
  .einl{max-width:760px;margin:0 0 14px}
  .meldung{font-weight:600;color:var(--sig-erfolg-text);margin:0 0 10px}
  .meldung:empty{margin:0}
  .haken{display:flex;align-items:center;gap:8px;margin-bottom:12px}
  .haken input{width:auto}
  .karten{list-style:none;margin:0 0 18px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}
  .karte{width:100%;height:100%;text-align:left;display:flex;flex-direction:column;gap:3px;padding:10px 12px;border:1px solid var(--n-rand);border-radius:10px;background:#fff;cursor:pointer;color:var(--n-text)}
  .karte.an{border-color:var(--marke-beere);box-shadow:0 0 0 2px var(--marke-beere-tint)}
  .karte .name{font-weight:600}
  .klein{font-size:var(--fs-sm)}
  .warnt{color:var(--sig-warnung-text);font-weight:600}
  .ansicht{display:flex;flex-wrap:wrap;gap:6px;border:0;padding:0;margin:0 0 14px}
  .ansicht label{display:flex;align-items:center;gap:6px;padding:4px 12px;border:1px solid var(--n-rand);border-radius:999px;font-weight:400;cursor:pointer;background:#fff}
  .ansicht label.an{border-color:var(--marke-beere);background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .ansicht input{width:auto}
  .version{border-top:1px solid var(--n-rand);padding-top:14px}
  .kopf{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px}
  .kopf h2{margin:0;font-size:var(--fs-lg, 1.15rem)}
  .knoepfe{display:flex;flex-wrap:wrap;gap:8px}
  .schmal{max-width:640px;margin:8px 0 4px}
  .zahl{text-align:right;font-variant-numeric:tabular-nums}
  .warnbox{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:8px;padding:10px 14px;margin:10px 0}
  .warnbox p{margin:0 0 4px}
  .warnbox ul{margin:0;padding-left:18px}
  .leer-zeile{color:var(--n-text-2);margin:12px 0}
  .tag th{background:var(--n-flaeche-2);color:var(--n-text);font-size:var(--fs-sm);padding:8px 12px}
  .zeit{white-space:nowrap;font-variant-numeric:tabular-nums}
  .abgesagt td:not(:last-child){text-decoration:line-through;color:var(--n-text-2)}
  .chip{margin-left:6px}
  .kalender{margin-top:16px}
  .warn{background:var(--sig-warnung-bg);color:var(--sig-warnung-text)}
  .st-fest{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text)}
  .st-entwurf{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel)}
  .st-abgesagt{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text)}
</style>
