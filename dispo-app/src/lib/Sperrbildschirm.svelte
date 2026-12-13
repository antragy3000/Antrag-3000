<script>
  // Sperrbildschirm: Hier beginnt jeder Start von Dispo 3000.
  //
  // - Auswahlfeld: In welche Organisation willst du? Oder eine neue anlegen.
  //   (Gibt es noch gar keine, ist es der Willkommens-Bildschirm.)
  // - Das Passwort muss zur GEWÄHLTEN Organisation passen. Öffnet es nur
  //   andere, wird wieder gesperrt und das gesagt – sonst landete man still in
  //   einer anderen Planung.
  // - "Auf diesem Computer merken" (nur Windows): Die Organisation öffnet
  //   danach ohne Passwort, aber nur für dieses Windows-Konto. Die Datei
  //   selbst bleibt verschlüsselt.
  // - Namen gesperrter Organisationen kommen vom Namensschild (sperrname.js),
  //   die Daten selbst bleiben verschlüsselt, bis das Passwort stimmt.
  // - "Einladung öffnen": auf einem neuen Computer direkt einem Team beitreten,
  //   ohne vorher eine eigene Planung anzulegen.
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import * as tresor from "./tresor.js";
  import { orgNamePruefen, NAME_UNBEKANNT } from "./organisationen.js";
  import { version } from "../../package.json";
  import SicherungEinlesen from "./SicherungEinlesen.svelte";
  import TeamBeitreten from "./TeamBeitreten.svelte";

  // beitrittAnlegen(name, passwort, versiegelt, info) (aus App.svelte): legt die
  // Organisation mit dem Team-Zugang an -> { id, daten }
  let { eintraege, vorwahl = null, angemeldet, vergessen, beitrittAnlegen } = $props();

  const NEU = "__neu";
  let erste = $derived(eintraege.length === 0);
  // Auswahlfeld nur, wenn es wirklich etwas zu wählen gibt.
  let mehrere = $derived(eintraege.length > 1);
  const startWahl = () => (eintraege.some((e) => e.id === vorwahl) ? vorwahl : (eintraege[0]?.id ?? NEU));
  let wahl = $state(startWahl());
  let name = $state("");
  let pw = $state("");
  let pw2 = $state("");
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
  let gemerkt = $derived(!!ziel && gemerkte.includes(ziel.id));
  let ohnePasswort = $derived(gemerkt && !mitPasswort);
  // Mehrere ohne bekannten Namen: durchnummerieren, damit man sie unterscheidet.
  let optionen = $derived(eintraege.map((e, i) => ({ id: e.id, text: e.name === NAME_UNBEKANNT ? `${e.name} ${i + 1}` : e.name })));

  function gewechselt() {
    fehler = "";
    pw = pw2 = "";
    mitPasswort = false;
    merken = false;
  }

  async function los(fn) {
    fehler = "";
    arbeitet = true;
    try {
      const { offen, id } = await fn();
      pw = pw2 = "";
      angemeldet(offen, id);
    } catch (e) {
      pw = "";
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  function absenden(e) {
    e.preventDefault();
    if (neu) {
      const n = orgNamePruefen(name, eintraege);
      if (n.fehler) return (fehler = n.fehler);
      if (pw.length < 8) return (fehler = "Das Passwort muss mindestens 8 Zeichen haben.");
      if (pw !== pw2) return (fehler = "Die beiden Passwörter sind nicht gleich.");
      return los(async () => {
        const o = await tresor.erstellen(pw, n.name, version);
        if (merken) await tresor.merkenAnlegen([o.id]).catch(() => {}); // Komfort, kein harter Fehler
        return { offen: [o], id: o.id };
      });
    }
    if (ohnePasswort) {
      return los(async () => {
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
      });
    }
    if (!pw) return (fehler = "Bitte gib das Passwort ein.");
    los(async () => {
      const offen = await tresor.entsperren(pw);
      if (!offen.some((o) => o.id === wahl)) {
        // Das Passwort gehört zu einer ANDEREN Organisation: wieder zu.
        await tresor.sperren();
        throw new Error(`Das Passwort passt nicht zu „${ziel?.name}“. Achte auf Groß- und Kleinschreibung.`);
      }
      // Merken für alle, die dieses Passwort geöffnet hat (sie gehören zusammen).
      if (merken) await tresor.merkenAnlegen(offen.map((o) => o.id)).catch(() => {});
      return { offen, id: wahl };
    });
  }

  // Einladung von einem Team (.dispoeinladung): Das Fenster „Einem Team
  // beitreten“ fragt Code, Name und Passwort.
  let einladungPfad = $state(null);
  async function einladungOeffnen() {
    fehler = "";
    try {
      const pfad = await invoke("einladung_waehlen");
      if (!pfad) return;
      if (!(await invoke("einladung_ist_versiegelt", { pfad }))) {
        throw new Error("Das ist eine ältere Einladung ohne Code. Öffne zuerst eine Planung und dann dort Einstellungen › Team › „Einladung öffnen“.");
      }
      einladungPfad = pfad;
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }
  async function beitreten(orgName, passwort, merkenNeu, versiegelt, info) {
    const o = await beitrittAnlegen(orgName, passwort, versiegelt, info);
    if (merkenNeu) await tresor.merkenAnlegen([o.id]).catch(() => {}); // Komfort, kein harter Fehler
    await angemeldet([o], o.id);
  }

  // Sicherung einlesen (z. B. neuer Computer). Hier nur "dazu", nie ersetzen.
  let einlesenPfad = $state(null);
  async function einlesen() {
    fehler = "";
    einlesenPfad = await tresor.sicherungWaehlen().catch((e) => {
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
    <div class="logo"><span class="marke" aria-hidden="true">D</span>Dispo 3000</div>

    {#if erste}
      <h1>Willkommen!</h1>
      <div class="hinweis">
        Deine Planung wird mit deinem Passwort verschlüsselt und bleibt auf diesem Computer.
        <b>Vergisst du das Passwort, kann sie niemand wiederherstellen</b> – auch wir nicht.
      </div>
    {:else if !mehrere}
      <!-- Nur eine Organisation: kein Auswahlfeld, ihr Name steht oben. -->
      {#if neu}
        <h1>Neue Organisation</h1>
      {:else}
        <h1 class="orgname">{ziel?.name}</h1>
        <p class="leise gesperrt">{ohnePasswort ? "Gesperrt" : "Gesperrt – gib dein Passwort ein."}</p>
      {/if}
    {:else}
      <h1>Anmelden</h1>
      <div class="feld">
        <label for="sb-org">Organisation</label>
        <select id="sb-org" bind:value={wahl} onchange={gewechselt}>
          {#each optionen as o (o.id)}<option value={o.id}>{o.text}</option>{/each}
          <option value={NEU}>+ Neue Organisation anlegen</option>
        </select>
      </div>
    {/if}

    {#if neu}
      {#if !erste}
        <p class="leise klein">Die neue Organisation bekommt ihr eigenes Passwort. Nimmst du dasselbe wie bei einer anderen, öffnen sich beide künftig zusammen.</p>
      {/if}
      <div class="feld"><label for="sb-name">Name deiner Gruppe oder deines Hauses</label><input id="sb-name" bind:value={name} autocomplete="organization" /></div>
      <div class="feld"><label for="sb-pw">Passwort (mindestens 8 Zeichen)</label><input id="sb-pw" type="password" bind:value={pw} autocomplete="new-password" /></div>
      <div class="feld"><label for="sb-pw2">Passwort wiederholen</label><input id="sb-pw2" type="password" bind:value={pw2} autocomplete="new-password" /></div>
      <p class="leise klein">Nur der Name steht zusätzlich unverschlüsselt auf diesem Computer, damit ihn der Sperrbildschirm zeigen kann.</p>
    {:else if ohnePasswort}
      <p class="gemerkt">Auf diesem Computer gemerkt – „{ziel?.name}“ öffnet ohne Passwort.</p>
    {:else}
      <div class="feld"><label for="sb-pw">Passwort von „{ziel?.name}“</label><input id="sb-pw" type="password" bind:value={pw} autocomplete="current-password" /></div>
    {/if}

    {#if merkenMoeglich && !ohnePasswort}
      <label class="haken">
        <input type="checkbox" bind:checked={merken} />
        <span>Auf diesem Computer merken – beim nächsten Mal ohne Passwort.<br /><span class="leise klein">Wer an deinem Windows-Konto angemeldet ist, kann die Planung dann öffnen.</span></span>
      </label>
    {/if}

    {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
    <button class="knopf breit" disabled={arbeitet}>
      {arbeitet ? "Bitte warten …" : neu ? "Planung anlegen" : ohnePasswort ? "Öffnen" : "Entsperren"}
    </button>

    {#if !neu}
      <p class="unten">
        {#if ohnePasswort}
          <button type="button" class="textknopf" onclick={() => (mitPasswort = true)}>Mit Passwort öffnen</button>
          <span aria-hidden="true">·</span>
          <button type="button" class="textknopf" onclick={nichtMehrMerken}>Nicht mehr merken</button>
        {:else}
          <button type="button" class="textknopf" onclick={vergessen}>Passwort vergessen?</button>
        {/if}
      </p>
      {#if !mehrere}
        <p class="unten"><button type="button" class="textknopf" onclick={() => { wahl = NEU; gewechselt(); }}>+ Neue Organisation anlegen</button></p>
      {/if}
    {:else if !erste && !mehrere}
      <p class="unten"><button type="button" class="textknopf" onclick={() => { wahl = eintraege[0].id; gewechselt(); }}>Zurück zu „{eintraege[0].name}“</button></p>
    {/if}
    <p class="unten">
      {#if erste}Du hast eine Einladung von einem Team?{/if}
      <button type="button" class="textknopf" onclick={einladungOeffnen}>Einladung öffnen …</button>
    </p>
    <p class="unten">
      {#if erste}Du hast schon eine Sicherung, z. B. vom alten Computer?{/if}
      <button type="button" class="textknopf" onclick={einlesen}>Sicherung einlesen …</button>
    </p>
  </form>
</main>
{#if einlesenPfad}
  <SicherungEinlesen
    pfad={einlesenPfad}
    vorhandene={eintraege}
    fertig={(neu) => angemeldet([neu], neu.id)}
    schliessen={() => (einlesenPfad = null)}
  />
{/if}
{#if einladungPfad}
  <TeamBeitreten pfad={einladungPfad} {merkenMoeglich} liste={eintraege} {beitreten} schliessen={() => (einladungPfad = null)} />
{/if}

<style>
  .mitte{min-height:100vh;display:grid;place-items:center;padding:20px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:24px;width:100%;max-width:420px;box-shadow:var(--schatten-2)}
  h1{font-size:var(--fs-xl);margin:6px 0 14px}
  .logo{display:flex;align-items:center;gap:8px;font-weight:700}
  .marke{width:28px;height:28px;border-radius:7px;background:var(--marke-beere);color:#fff;display:grid;place-items:center;flex:none}
  .breit{width:100%}
  .orgname{margin-bottom:2px;overflow-wrap:anywhere}
  .gesperrt{margin:0 0 14px;font-size:var(--fs-sm)}
  .gemerkt{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);margin:0 0 12px}
  .haken{display:flex;gap:8px;align-items:flex-start;font-size:var(--fs-sm);margin:0 0 14px;cursor:pointer;line-height:1.4}
  .haken input{margin-top:3px}
  .unten{margin:14px 0 0;text-align:center;font-size:var(--fs-sm);display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
  p{line-height:1.45}
</style>
