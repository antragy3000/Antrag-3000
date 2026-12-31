<script>
  // Sperrbildschirm und erster Start. Gleiche Bedienung wie in Dispo 3000, nur
  // ist das Passwort hier freiwillig.
  //
  // - Er kommt nur, wenn keine Organisation ohne Passwort da ist (App.svelte).
  // - Auswahlfeld: In welche Organisation willst du? Oder eine neue anlegen.
  //   Gibt es noch keine, ist es der Willkommens-Bildschirm.
  // - Das Passwort muss zur GEWÄHLTEN Organisation passen. Öffnet es nur
  //   andere, wird wieder gesperrt und das gesagt.
  // - „Auf diesem Computer merken“ (nur Windows): öffnet danach ohne Passwort,
  //   aber nur für dieses Windows-Konto. Die Datei bleibt verschlüsselt.
  import { onMount } from "svelte";
  import zeichen from "../../../branding/icons/brainstorm-3000/icon.svg";
  import * as tresor from "./tresor.js";
  import SicherungEinlesen from "./SicherungEinlesen.svelte";
  import { orgNamePruefen, NAME_UNBEKANNT } from "./organisationen.js";
  import { version } from "../../package.json";

  let { eintraege, vorwahl = null, angemeldet, vergessen } = $props();

  const NEU = "__neu";
  let erste = $derived(eintraege.length === 0);
  let mehrere = $derived(eintraege.length > 1);
  const startWahl = () => (eintraege.some((e) => e.id === vorwahl) ? vorwahl : (eintraege[0]?.id ?? NEU));
  let wahl = $state(startWahl());
  let name = $state("");
  let pw = $state("");
  let pw2 = $state("");
  let schuetzen = $state(false); // neue Organisation mit Passwort?
  let merken = $state(false);
  let fehler = $state("");
  let arbeitet = $state(false);
  let mitPasswort = $state(false); // gemerkt, aber trotzdem mit Passwort öffnen

  let merkenMoeglich = $state(false);
  let gemerkte = $state([]);
  onMount(async () => {
    merkenMoeglich = await tresor.merkenMoeglich();
    if (merkenMoeglich) gemerkte = await tresor.merkenListe();
  });

  let neu = $derived(erste || wahl === NEU);
  let ziel = $derived(eintraege.find((e) => e.id === wahl) ?? null);
  let ohnePasswort = $derived(!!ziel && gemerkte.includes(ziel.id) && !mitPasswort);
  // Mehrere ohne bekannten Namen: durchnummerieren, damit man sie unterscheidet.
  let optionen = $derived(eintraege.map((e, i) => ({ id: e.id, text: e.name === NAME_UNBEKANNT ? `${e.name} ${i + 1}` : e.name })));

  function waehlen(id) {
    wahl = id;
    fehler = pw = pw2 = "";
    mitPasswort = merken = false;
  }

  async function los(fn) {
    fehler = "";
    arbeitet = true;
    try {
      const { offen, id } = await fn();
      pw = pw2 = "";
      await angemeldet(offen, id);
    } catch (e) {
      pw = pw2 = "";
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  async function anlegen(orgName) {
    const o = await tresor.erstellen(schuetzen ? pw : "", orgName, version);
    if (schuetzen && merken) await tresor.merkenAnlegen([o.id]).catch(() => {}); // Komfort, kein harter Fehler
    return { offen: [o], id: o.id };
  }

  async function ohnePasswortOeffnen() {
    let offen = [];
    try {
      offen = await tresor.merkenEntsperren();
    } catch {
      // gemerkter Zugang ungültig (z. B. anderes Windows-Konto)
    }
    if (!offen.some((o) => o.id === wahl)) {
      if (offen.length) await tresor.sperren();
      gemerkte = await tresor.merkenListe();
      mitPasswort = true;
      throw new Error("Das Öffnen ohne Passwort hat nicht geklappt. Bitte gib das Passwort ein.");
    }
    return { offen, id: wahl };
  }

  async function mitPasswortOeffnen() {
    const offen = await tresor.entsperren(pw);
    if (!offen.some((o) => o.id === wahl)) {
      // Das Passwort gehört zu einer ANDEREN Organisation: wieder zu.
      await tresor.sperren();
      throw new Error(`Das Passwort passt nicht zu „${ziel?.name}“. Achte auf Groß- und Kleinschreibung.`);
    }
    if (merken) await tresor.merkenAnlegen(offen.map((o) => o.id)).catch(() => {});
    return { offen, id: wahl };
  }

  function absenden(e) {
    e.preventDefault();
    if (neu) {
      const n = orgNamePruefen(name, eintraege);
      if (n.fehler) return (fehler = n.fehler);
      if (schuetzen && pw.length < 8) return (fehler = "Das Passwort muss mindestens 8 Zeichen haben.");
      if (schuetzen && pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
      return los(() => anlegen(n.name));
    }
    if (ohnePasswort) return los(ohnePasswortOeffnen);
    if (!pw) return (fehler = "Bitte gib das Passwort ein.");
    los(mitPasswortOeffnen);
  }

  // Sicherung einlesen, z. B. auf einem neuen Computer. Hier nur „dazu“.
  let einlesen = $state(null); // Pfad der gewählten Sicherung
  async function sicherungWaehlen() {
    fehler = "";
    einlesen = await tresor.sicherungWaehlen().catch((e) => {
      fehler = String(e);
      return null;
    });
  }

  async function nichtMehrMerken() {
    await tresor.merkenVergessen([wahl]).catch(() => {});
    gemerkte = await tresor.merkenListe();
    mitPasswort = false;
  }
</script>

<main class="mitte">
  <form class="karte" onsubmit={absenden}>
    <div class="logo"><img src={zeichen} alt="" />Brainstorm 3000</div>

    {#if erste}
      <h1>Willkommen!</h1>
      <p>Deine Ideen bleiben auf diesem Computer.</p>
    {:else if !mehrere && neu}
      <h1>Neue Organisation</h1>
    {:else if !mehrere}
      <h1 class="orgname">{ziel?.name}</h1>
      <p class="leise klein">{ohnePasswort ? "Gesperrt" : "Gesperrt. Gib dein Passwort ein."}</p>
    {:else}
      <h1>Anmelden</h1>
      <div class="feld">
        <label for="sb-org">Organisation</label>
        <select id="sb-org" value={wahl} onchange={(e) => waehlen(e.currentTarget.value)}>
          {#each optionen as o (o.id)}<option value={o.id}>{o.text}</option>{/each}
          <option value={NEU}>+ Neue Organisation anlegen</option>
        </select>
      </div>
    {/if}

    {#if neu}
      <div class="feld"><label for="sb-name">Name deiner Gruppe, deines Hauses oder dein eigener</label><input id="sb-name" bind:value={name} autocomplete="organization" /></div>
      <label class="haken">
        <input type="checkbox" bind:checked={schuetzen} />
        <span>Mit einem Passwort schützen<br /><span class="leise">Freiwillig, geht auch später. Ohne Passwort kann jeder, der an diesen Computer kommt, deine Projekte öffnen.</span></span>
      </label>
      {#if schuetzen}
      <div class="feld"><label for="sb-pw">Passwort (mindestens 8 Zeichen)</label><input id="sb-pw" type="password" bind:value={pw} autocomplete="new-password" /></div>
      <div class="feld"><label for="sb-pw2">Passwort wiederholen</label><input id="sb-pw2" type="password" bind:value={pw2} autocomplete="new-password" /></div>
      <p class="hinweis"><b>Vergisst du das Passwort, kann niemand deine Projekte wiederherstellen</b>, auch wir nicht. Der Name bleibt auch ohne Passwort lesbar.</p>
      {/if}
    {:else if ohnePasswort}
      <p class="gemerkt">Auf diesem Computer gemerkt: „{ziel?.name}“ öffnet ohne Passwort.</p>
    {:else}
      <div class="feld"><label for="sb-pw">Passwort von „{ziel?.name}“</label><input id="sb-pw" type="password" bind:value={pw} autocomplete="current-password" /></div>
    {/if}

    {#if merkenMoeglich && (neu ? schuetzen : !ohnePasswort)}
      <label class="haken">
        <input type="checkbox" bind:checked={merken} />
        <span>Auf diesem Computer merken und beim nächsten Mal ohne Passwort öffnen.<br /><span class="leise">Wer an deinem Windows-Konto angemeldet ist, kann deine Projekte dann öffnen.</span></span>
      </label>
    {/if}

    {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
    <button class="knopf breit" disabled={arbeitet}>
      {arbeitet ? "Bitte warten …" : neu ? "Anlegen" : ohnePasswort ? "Öffnen" : "Entsperren"}
    </button>

    {#if !neu}
      <p class="unten">
        {#if ohnePasswort}
          <button type="button" class="textknopf" onclick={() => (mitPasswort = true)}>Mit Passwort öffnen</button>
          <button type="button" class="textknopf" onclick={nichtMehrMerken}>Nicht mehr merken</button>
        {:else}
          <button type="button" class="textknopf" onclick={vergessen}>Passwort vergessen?</button>
        {/if}
      </p>
      {#if !mehrere}
        <p class="unten"><button type="button" class="textknopf" onclick={() => waehlen(NEU)}>Neue Organisation anlegen</button></p>
      {/if}
    {:else if !erste && !mehrere}
      <p class="unten"><button type="button" class="textknopf" onclick={() => waehlen(eintraege[0].id)}>Zurück zu „{eintraege[0].name}“</button></p>
    {/if}
    <p class="unten"><button type="button" class="textknopf" onclick={sicherungWaehlen}>Sicherung einlesen …</button></p>
  </form>
</main>
{#if einlesen}
  <SicherungEinlesen pfad={einlesen} vorhandene={eintraege} fertig={(neu) => angemeldet([neu], neu.id)} schliessen={() => (einlesen = null)} />
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:24px;width:100%;max-width:420px;box-shadow:var(--schatten-2)}
  h1{font-size:var(--fs-xl);margin:8px 0 14px}
  .orgname{margin-bottom:2px;overflow-wrap:anywhere}
  .logo{display:flex;align-items:center;gap:9px;font-weight:700}
  .logo img{width:30px;height:30px;flex:none}
  .breit{width:100%}
  .gemerkt{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm)}
  .unten{margin:14px 0 0;text-align:center;font-size:var(--fs-sm);display:flex;gap:6px 18px;justify-content:center;flex-wrap:wrap}
  p{margin:0 0 14px;line-height:1.45}
</style>
