<script>
  // Seite „Verbindungen“, unter dem Team: Einladungen zu geteilten Projekten
  // annehmen, weitere Computer einladen, hier Fehlendes wieder holen (B7d-4).
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import EinladungFertig from "./EinladungFertig.svelte";
  import { laeuft, PASSWORT_PFLICHT } from "./geteilt.js";

  // tun: { einladen(null), annehmen(einladung), wiederHolen() } aus App.svelte
  let { daten, schutz, stand = null, tun } = $props();

  let zahl = $derived(daten.projekte.filter(laeuft).length);
  let hatSchluessel = $derived(!!daten.brainstorm_schluessel);
  let fehlen = $derived(stand?.fehlen?.length ?? 0);
  let gesperrt = $derived(PASSWORT_PFLICHT && !schutz);
  let pfad = $state(null); // gewählte Einladung, dann fragt das Fenster nach dem Code
  let code = $state("");
  let codeFehler = $state("");
  let fertig = $state(null);
  let meldung = $state("");
  let fehler = $state("");

  async function versuchen(fn) {
    meldung = fehler = "";
    fertig = null;
    try {
      await fn();
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }
  const waehlen = () => versuchen(async () => {
    code = codeFehler = "";
    pfad = await invoke("einladung_waehlen");
  });
  const einladen = () => versuchen(async () => (fertig = await tun.einladen(null)));
  const wiederHolen = () => versuchen(async () => {
    await tun.wiederHolen();
    meldung = "Die fehlenden Projekte werden geholt.";
  });

  async function annehmen() {
    codeFehler = code.trim() ? "" : "Bitte gib den Code ein.";
    if (codeFehler) throw new Error(codeFehler);
    const e = await invoke("einladung_lesen", { pfad, code });
    const name = await tun.annehmen(e);
    code = "";
    pfad = null;
    meldung = e.fuer === "team" ? "Du kannst jetzt alles öffnen, was mit dem ganzen Team geteilt ist. Die Projekte erscheinen von selbst in der Übersicht." : `Das Projekt „${name}“ liegt jetzt in deiner Übersicht.`;
  }
</script>

<section aria-labelledby="vb-teilen">
  <h2 id="vb-teilen">Geteilte Projekte</h2>
  <p class="status"><b>{zahl === 0 ? "Kein Projekt ist geteilt." : zahl === 1 ? "1 Projekt ist geteilt." : `${zahl} Projekte sind geteilt.`}</b></p>
  <p>Teilen kannst du ein Projekt, wenn es geöffnet ist, mit dem Knopf „Teilen …“. Alles andere bleibt auf diesem Computer.</p>
  {#if gesperrt}
    <p class="achtung">Lege zuerst links oben bei der Organisation ein Passwort fest. Es schützt auch die Schlüssel der geteilten Projekte.</p>
  {:else}
    <div class="reihe">
      <button class="knopf-2" onclick={waehlen}>Einladung annehmen …</button>
      {#if hatSchluessel}<button class="knopf-2" onclick={einladen}>Weiteren Computer einladen …</button>{/if}
      {#if fehlen}<button class="knopf-2" onclick={wiederHolen}>{fehlen === 1 ? "1 fehlendes Projekt" : `${fehlen} fehlende Projekte`} holen</button>{/if}
    </div>
    {#if fehlen}<p class="hinweis">Dein Team teilt noch Projekte, die du hier gelöscht hast oder nur als eigene Kopie hast. Deine Kopien bleiben beim Holen erhalten.</p>{/if}
  {/if}
  {#if fertig}<EinladungFertig einladung={fertig} />{/if}
  <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  {#if stand?.fehler}<div class="fehler" role="alert">Beim letzten Abgleich: {stand.fehler}</div>{/if}
</section>

{#if pfad}
  <Dialog titel="Einladung annehmen" knopf="Annehmen" speichern={annehmen} schliessen={() => (pfad = null)}>
    <p class="pfad">{pfad}</p>
    <div class="feld">
      <label for="te-code">Code zur Einladung</label>
      <input id="te-code" bind:value={code} autocomplete="off" spellcheck="false" placeholder="z. B. ABCD-EFGH-JKMN" aria-invalid={!!codeFehler} aria-describedby={codeFehler ? "te-code-f" : undefined} />
      {#if codeFehler}<p class="fehlertext" id="te-code-f">{codeFehler}</p>{/if}
    </div>
    <p class="hinweis">Was du danach in einem geteilten Projekt änderst, sehen auch die anderen. Deine übrigen Projekte bleiben auf diesem Computer.</p>
  </Dialog>
{/if}

<style>
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  p{margin:0 0 12px;line-height:1.5}
  .pfad{overflow-wrap:anywhere}
  .reihe{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);overflow-wrap:anywhere}
</style>
