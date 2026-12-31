<script>
  // Fenster „Gäste ohne Programm“ (B9): Blätter ankreuzen, je Gast einen Link
  // mit Code anlegen, Links sperren. Den Ablauf macht gastgeber.js.
  import { untrack } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { angekreuzt, GAST_ARTEN, GAST_TAGE, gastOffen, gastVon, linkGueltig, RECHTE, zurueckgehalten } from "./gastgeber.js";
  import { liveName } from "./geteilt.js";
  import { LIVE_FREIGESCHALTET, NAME_MAX } from "./live.js";

  // tun: { einladen({name, recht, blaetter}), waehlen(blaetter), sperren(linkId), links() -> [{id, gesperrt, fehlversuche, zuletzt}] } aus App.svelte
  let { daten, projekt, problem = "", tun, schliessen } = $props();

  let offen = $derived(gastOffen(projekt));
  let jetzt = $state(new Date().toISOString());
  let links = $derived((offen ? gastVon(projekt).links : []).filter((l) => linkGueltig(l, jetzt)));
  let waehlbar = $derived(projekt.blaetter.filter((b) => GAST_ARTEN.includes(b.art)));
  let andere = $derived(projekt.blaetter.length - waehlbar.length);
  // Nichts vorausgewählt; bei einem laufenden Gastraum das, was gerade freigegeben ist.
  let an = $state(untrack(() => (gastOffen(projekt) ? angekreuzt(projekt).map((b) => b.id) : [])));
  let geaendert = $derived(offen && [...an].sort().join() !== angekreuzt(projekt).map((b) => b.id).sort().join());
  let weniger = $derived(offen && angekreuzt(projekt).some((b) => !an.includes(b.id)));

  let name = $state("");
  let recht = $state("bearbeiten");
  let fehler = $state("");
  let arbeitet = $state(false);
  let neu = $state(null); // Kennung des gerade angelegten Links
  let kopiert = $state("");
  let sperrFrage = $state(null);
  let dort = $state.raw({}); // Kennung -> Angaben vom Server

  const nachsehen = () => tun.links().then((l) => (dort = Object.fromEntries(l.map((x) => [x.id, x]))), () => {});
  $effect(() => {
    if (untrack(() => offen)) nachsehen();
  });

  async function machen(fn) {
    if (arbeitet) return;
    arbeitet = true;
    fehler = "";
    try {
      await fn();
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
    jetzt = new Date().toISOString();
    arbeitet = false;
  }
  const anlegen = () =>
    machen(async () => {
      neu = (await tun.einladen({ name, recht, blaetter: an })).id;
      name = kopiert = "";
    });
  const sperren = (id) => machen(async () => (await tun.sperren(id), (sperrFrage = null)));
  async function kopieren(l) {
    try {
      await navigator.clipboard.writeText(l.link);
      kopiert = l.id;
    } catch {
      fehler = "Das Kopieren hat nicht geklappt. Markiere den Link und drücke Strg+C.";
    }
  }
  const tag = (iso) => new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
  const wann = (iso) => new Date(iso).toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const rechtName = (r) => RECHTE.find((x) => x.wert === r)?.name ?? r;

  async function fertig() {
    if (geaendert) await tun.waehlen(an);
    schliessen();
  }
</script>

<Dialog titel="Gäste ohne Programm" knopf={geaendert ? "Auswahl übernehmen" : "Fertig"} ohneAbbrechen={!geaendert} speichern={fertig} {schliessen} breit>
  <p>Gäste öffnen einen Link in ihrem Browser und arbeiten dort{LIVE_FREIGESCHALTET ? " sofort" : ""} mit. Sie sehen nur die Blätter, die du hier ankreuzt.</p>
  {#if problem}<div class="fehler" role="alert">Beim letzten Abgleich: {problem}</div>{/if}

  <fieldset class="feld">
    <legend>Diese Blätter sehen alle Gäste</legend>
    {#each waehlbar as b (b.id)}<label class="haken"><input type="checkbox" value={b.id} bind:group={an} />{b.name}</label>{/each}
    {#if !waehlbar.length}<p class="klein">Dieses Projekt hat noch keine Tafel und kein Moodboard.</p>{/if}
    {#if andere}<p class="klein leise">Zeitpläne sowie Personen und Räume lassen sich für Gäste nicht freigeben.</p>{/if}
    {#each waehlbar.filter((b) => an.includes(b.id) && zurueckgehalten(b)) as b (b.id)}<p class="achtung">„{b.name}“ sehen Gäste gerade nicht: Darauf steht etwas aus einer neueren Fassung von Brainstorm. Aktualisiere Brainstorm auf diesem Computer, dann erscheint das Blatt wieder bei ihnen.</p>{/each}
    {#if weniger}<p class="achtung">Abgewählte Blätter verschwinden bei allen Gästen. Was sie schon gesehen haben, können sie behalten haben.</p>{/if}
  </fieldset>

  {#if links.length}
    <h3>Gültige Links</h3>
    <ul>
      {#each links as l (l.id)}
        <li class:neu={neu === l.id}>
          <div class="kopf"><strong>{l.name}</strong><span class="klein leise">{rechtName(l.recht)}, bis {tag(l.bis)}{#if dort[l.id]}{dort[l.id].gesperrt ? ", nach zu vielen falschen Codes gesperrt" : dort[l.id].zuletzt ? `, zuletzt benutzt am ${wann(dort[l.id].zuletzt)}` : ", noch nicht benutzt"}{/if}</span></div>
          {#if neu === l.id}
            <p role="status">Der Link für {l.name} ist fertig. Schick ihn zum Beispiel per Mail und sag den Code am Telefon. Nie beides in derselben Nachricht: Wer Link und Code hat, kommt hinein.</p>
          {/if}
          <div class="reihe">
            <input class="eingabe" readonly aria-label={`Link für ${l.name}`} value={l.link} onfocus={(e) => e.currentTarget.select()} />
            <button type="button" class="knopf-2" aria-label={`Link für ${l.name} kopieren`} onclick={() => kopieren(l)}>{kopiert === l.id ? "Kopiert" : "Link kopieren"}</button>
          </div>
          <div class="reihe">
            <span>Code: <b class="code">{l.code}</b></span>
            {#if sperrFrage === l.id}
              <span class="frage">Link für {l.name} sofort sperren?</span>
              <button type="button" class="knopf-2" disabled={arbeitet} onclick={() => sperren(l.id)}>Ja, sperren</button>
              <button type="button" class="knopf-2" onclick={() => (sperrFrage = null)}>Nein</button>
            {:else}
              <button type="button" class="knopf-2 rechts" aria-label={`Link für ${l.name} sperren`} onclick={() => (sperrFrage = l.id)}>Sperren …</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <fieldset class="feld neuerlink">
    <legend>Neuer Link</legend>
    <div class="feld"><label for="gf-name">Für wen?</label><input id="gf-name" maxlength={NAME_MAX} autocomplete="off" bind:value={name} onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), anlegen())} /></div>
    <div class="feld"><label for="gf-recht">Was darf dieser Gast?</label>
      <select id="gf-recht" bind:value={recht}>{#each RECHTE as r (r.wert)}<option value={r.wert}>{r.name} ({r.text})</option>{/each}</select></div>
    <button type="button" class="knopf-2" disabled={arbeitet} onclick={anlegen}>{arbeitet ? "Einen Moment …" : "Link anlegen"}</button>
  </fieldset>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}

  <p class="klein leise">Jeder Link gilt {GAST_TAGE} Tage.{#if LIVE_FREIGESCHALTET}{" "}Gäste sehen auch deinen Namen („{liveName(daten)}“) und deinen Mauszeiger.{/if} Der Server kann nichts davon lesen. Änderungen der Gäste kommen bei dir an, solange Brainstorm offen ist; öffne es also noch einmal, bevor der letzte Link abläuft.</p>
</Dialog>

<style>
  p{margin:0 0 12px;line-height:1.5}
  h3{font-size:var(--fs-sm);margin:0 0 8px}
  ul{list-style:none;margin:0 0 14px;padding:0}
  li{border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;margin-bottom:8px}
  li.neu{border-color:var(--marke-ziegel);background:var(--marke-ziegel-tint)}
  li p{margin:6px 0}
  .kopf{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;overflow-wrap:anywhere}
  .reihe{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:7px}
  .reihe .eingabe{flex:1;min-width:140px}
  .rechts{margin-left:auto}
  .frage{margin-left:auto;font-weight:600;font-size:var(--fs-sm)}
  .code{font-size:var(--fs-lg);letter-spacing:.06em;user-select:all}
  .neuerlink{border-top:1px solid var(--n-rand);padding-top:12px}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px}
</style>
