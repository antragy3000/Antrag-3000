<script>
  // Dispo 3000 – Etappe D0: Grundgerüst.
  // Ablauf: laden -> einrichten (noch kein Tresor) | sperre (Tresor da) -> offen
  import * as tresor from "./lib/tresor.js";
  import { namePruefen } from "./lib/dispo.js";
  import NeuAufsetzen from "./lib/NeuAufsetzen.svelte";
  import * as sperrname from "./lib/sperrname.js";
  import { version } from "../package.json";

  // Speicher fürs Namensschild auf dem Sperrbildschirm (siehe sperrname.js).
  const speicher = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  let sperrNamen = $state([]);

  async function sperrNamenLaden() {
    try {
      sperrNamen = sperrname.namenFuer(sperrname.lesen(speicher), await tresor.liste());
    } catch {
      sperrNamen = [];
    }
  }

  let phase = $state("laden");
  let fehler = $state("");
  let arbeitet = $state(false);
  let name = $state("");
  let pw = $state("");
  let pw2 = $state("");
  let organisationen = $state([]);
  let aktiv = $derived(organisationen[0] ?? null);
  let neuAufsetzenOffen = $state(false);

  tresor
    .status()
    .then(async (s) => {
      if (s !== "fehlt") await sperrNamenLaden();
      phase = s === "fehlt" ? "einrichten" : "sperre";
    })
    .catch((e) => {
      fehler = String(e);
      phase = "sperre";
    });

  async function los(fn) {
    fehler = "";
    arbeitet = true;
    try {
      organisationen = await fn();
      sperrname.merken(speicher, organisationen);
      pw = pw2 = "";
      phase = "offen";
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  function einrichten(e) {
    e.preventDefault();
    const nameFehler = namePruefen(name);
    if (nameFehler) return (fehler = nameFehler);
    if (pw.length < 8) return (fehler = "Das Passwort muss mindestens 8 Zeichen haben.");
    if (pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
    los(async () => [await tresor.erstellen(pw, name, version)]);
  }

  function entsperren(e) {
    e.preventDefault();
    if (!pw) return (fehler = "Bitte gib dein Passwort ein.");
    los(() => tresor.entsperren(pw));
  }

  async function sperren() {
    await tresor.sperren();
    await sperrNamenLaden();
    organisationen = [];
    phase = "sperre";
  }

  function nachNeuAufsetzen() {
    neuAufsetzenOffen = false;
    sperrname.vergessen(speicher);
    sperrNamen = [];
    fehler = "";
    pw = pw2 = name = "";
    phase = "einrichten";
  }

  // Seitenleiste wie im UI-Entwurf. In D0 ist nur die Übersicht da; die
  // übrigen Bereiche entstehen ab D1 und sind darum noch nicht anklickbar.
  const GRUPPEN = [
    { titel: "Planen", punkte: ["Woche", "Personenplan", "Versionen"] },
    { titel: "Bestand", punkte: ["Produktionen", "Spielstätten", "Personen"] },
    { titel: "Publikum", punkte: ["Vorstellungen & Verkauf"] },
    { titel: "Team", punkte: ["Eingang", "Berichte & PDFs"] },
  ];
</script>

{#if phase === "laden"}
  <div class="mitte" aria-live="polite">Einen Moment …</div>
{:else if phase !== "offen"}
  <main class="mitte">
    <form class="karte" onsubmit={phase === "einrichten" ? einrichten : entsperren}>
      <div class="logo"><span class="marke" aria-hidden="true">D</span>Dispo 3000</div>
      {#if phase === "einrichten"}
        <h1>Willkommen!</h1>
        <div class="hinweis">
          Deine Planung wird mit deinem Passwort verschlüsselt und bleibt auf diesem Computer.
          <b>Vergisst du das Passwort, kann sie niemand wiederherstellen</b> – auch wir nicht.
        </div>
        <p class="leise klein">Nur der Name steht zusätzlich unverschlüsselt auf diesem Computer, damit der Sperrbildschirm zeigt, wessen Planung hier liegt.</p>
        <div class="feld"><label for="n">Name deiner Gruppe oder deines Hauses</label><input id="n" bind:value={name} autocomplete="organization" /></div>
        <div class="feld"><label for="p1">Passwort (mindestens 8 Zeichen)</label><input id="p1" type="password" bind:value={pw} autocomplete="new-password" /></div>
        <div class="feld"><label for="p2">Passwort wiederholen</label><input id="p2" type="password" bind:value={pw2} autocomplete="new-password" /></div>
      {:else}
        {#if sperrNamen.length}
          <h1 class="orgname">{sperrNamen.join(" · ")}</h1>
          <p class="leise gesperrt">Gesperrt – gib dein Passwort ein.</p>
        {:else}
          <h1>Entsperren</h1>
        {/if}
        <div class="feld"><label for="p">Passwort</label><input id="p" type="password" bind:value={pw} autocomplete="current-password" /></div>
      {/if}
      {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
      <button class="knopf breit" disabled={arbeitet}>
        {arbeitet ? "Bitte warten …" : phase === "einrichten" ? "Planung anlegen" : "Entsperren"}
      </button>
      {#if phase === "sperre"}
        <p class="vergessen"><button type="button" class="textknopf" onclick={() => (neuAufsetzenOffen = true)}>Passwort vergessen?</button></p>
      {/if}
    </form>
  </main>
  {#if neuAufsetzenOffen}
    <NeuAufsetzen fertig={nachNeuAufsetzen} abbrechen={() => (neuAufsetzenOffen = false)} />
  {/if}
{:else}
  <div class="rahmen">
    <aside class="seite">
      <div class="logo"><span class="marke" aria-hidden="true">D</span><div>Dispo 3000<small>Disposition</small></div></div>
      <div class="org"><div class="art">Organisation</div><b>{aktiv?.daten.name}</b></div>
      <nav aria-label="Hauptnavigation">
        <ul>
          <li><span class="punkt an" aria-current="page">Übersicht</span></li>
        </ul>
        {#each GRUPPEN as g (g.titel)}
          <h2 class="gruppe">{g.titel}</h2>
          <ul>
            {#each g.punkte as p (p)}
              <li><span class="punkt bald">{p}<span class="nb">ab D1</span></span></li>
            {/each}
          </ul>
        {/each}
      </nav>
      <button class="knopf-2 sperr" onclick={sperren}>Sperren</button>
    </aside>
    <main class="inhalt">
      <h1>Übersicht</h1>
      <p>Deine Planung für <b>{aktiv?.daten.name}</b> ist angelegt und verschlüsselt gespeichert.</p>
      <p class="leise">
        Das ist das Grundgerüst (Etappe D0). Als Nächstes kommen Zeiträume, Produktionen, Spielstätten, Personen
        und Termine mit Warnungen bei Doppelbelegung (Etappe D1).
      </p>
      <p class="leise klein">Version {version}</p>
    </main>
  </div>
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:24px;width:100%;max-width:420px;box-shadow:var(--schatten-2)}
  h1{font-size:var(--fs-xl);margin:6px 0 14px}
  .logo{display:flex;align-items:center;gap:8px;font-weight:700}
  .logo small{display:block;font-weight:400;color:var(--n-muted);font-size:var(--fs-xs)}
  .marke{width:28px;height:28px;border-radius:7px;background:var(--marke-beere);color:#fff;display:grid;place-items:center;flex:none}
  .breit{width:100%}
  .orgname{margin-bottom:2px;overflow-wrap:anywhere}
  .gesperrt{margin:0 0 14px;font-size:var(--fs-sm)}
  .vergessen{margin:14px 0 0;text-align:center;font-size:var(--fs-sm)}
  .rahmen{display:flex;min-height:100vh}
  .seite{width:236px;flex:none;background:#fff;border-right:1px solid var(--n-rand);padding:12px 10px;display:flex;flex-direction:column;gap:12px}
  .org{background:var(--marke-beere-tint);border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px}
  .org .art{font-size:var(--fs-xs);color:var(--marke-beere-dunkel);text-transform:uppercase;font-weight:600;letter-spacing:.04em}
  nav ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
  .gruppe{margin:12px 10px 4px;font-size:var(--fs-xs);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--n-muted)}
  .punkt{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 10px;border-radius:var(--radius);color:var(--n-text-2)}
  .punkt.an{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .punkt.bald{color:var(--n-muted)}
  .nb{font-size:var(--fs-xs);color:var(--n-muted);white-space:nowrap}
  .sperr{margin-top:auto}
  .inhalt{flex:1;min-width:0;padding:24px 28px}
  .klein{font-size:var(--fs-sm)}
</style>
