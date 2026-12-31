<script>
  import { untrack } from "svelte";
  // Fenster „Teilen“ eines Projekts (B7d-4). Vor dem Klick auf „Teilen“ geht
  // nichts von diesem Projekt ins Netz; was dann gesendet wird, steht darin.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import EinladungFertig from "./EinladungFertig.svelte";
  import { TEILEN_ARTEN } from "./teilen.js";
  import { laeuft, liveName, PASSWORT_PFLICHT, teilenVon } from "./geteilt.js";
  import { teamVon } from "./team.js";
  import { LIVE_FREIGESCHALTET, NAME_MAX } from "./live.js";

  // tun: { teilen(id, art), beenden(id), neuVerschliessen(id), einladen(id | null), name(text) } aus App.svelte
  // stand: { zeit, fehler, projekte } vom letzten Abgleich; schutz: hat die Organisation ein Passwort?
  // gaeste: öffnet „Gäste ohne Programm“; null, solange es das noch nicht gibt
  let { daten, projekt, schutz, stand = null, tun, passwort, gaeste = null, schliessen } = $props();

  let team = $derived(teamVon(daten));
  let t = $derived(laeuft(projekt) ? teilenVon(projekt) : null);
  let frueher = $derived(teilenVon(projekt)?.zustand);
  let art = $state("team");
  let fragen = $state(null); // null | "beenden" | "neu"
  let fertig = $state(null); // { pfad, code } der gerade gespeicherten Einladung
  let fehltPasswort = $derived(!schutz && PASSWORT_PFLICHT);
  let geht = $derived(!!team && (schutz || !PASSWORT_PFLICHT));
  let problem = $derived(stand?.fehler || stand?.projekte?.[projekt.id] || "");
  const uhrzeit = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  let name = $state(untrack(() => liveName(daten)));
  async function schluss() {
    if (name.trim() !== liveName(daten)) await tun.name(name.trim());
    schliessen();
  }

  let einladeFehler = $state("");
  async function einladen() {
    einladeFehler = "";
    try {
      fertig = (await tun.einladen(t.art === "team" ? null : projekt.id)) ?? fertig;
    } catch (e) {
      einladeFehler = e?.message ?? String(e);
    }
  }
  async function beenden() {
    await tun.beenden(projekt.id);
    schliessen();
  }
  async function neuVerschliessen() {
    await tun.neuVerschliessen(projekt.id);
    fragen = fertig = null;
  }
</script>

{#if fragen === "beenden"}
  <Dialog titel="Teilen beenden?" knopf="Teilen beenden" speichern={beenden} schliessen={() => (fragen = null)}>
    <p>„{projekt.name}“ wird vom Team-Server gelöscht. Bei dir bleibt das Projekt, wie es ist.</p>
    <p>Wer es schon hat, behält eine eigene Kopie. Änderungen kommen danach bei niemandem mehr an.</p>
  </Dialog>
{:else if fragen === "neu"}
  <Dialog titel="Jemanden ausschließen" knopf="Neu verschließen" speichern={neuVerschliessen} schliessen={() => (fragen = null)}>
    <p>Brainstorm verschließt das Projekt mit einem neuen Schlüssel. Damit sind <b>alle</b> bisher Eingeladenen draußen.</p>
    <p>Wer weiter dabei sein soll, braucht danach eine neue Einladung von dir. Was die Eingeladenen schon haben, behalten sie als eigene Kopie.</p>
  </Dialog>
{:else if t}
  <Dialog titel={`„${projekt.name}“ ist geteilt`} knopf="Fertig" ohneAbbrechen speichern={schluss} {schliessen}>
    <p>{t.art === "team" ? "Alle im Team, die Brainstorm und den Schlüssel dafür haben, sehen das Projekt und können es ändern." : "Alle Eingeladenen sehen das Projekt, können es ändern und weitere Personen einladen."}</p>
    {#if t.zustand === "beginnt"}<p class="achtung">Das Projekt ist noch nicht beim Team-Server angekommen. Brainstorm versucht es von selbst weiter.</p>
    {:else if stand?.zeit}<p class="hinweis">Zuletzt abgeglichen um {uhrzeit(stand.zeit)} Uhr.</p>{/if}
    {#if problem}<div class="fehler" role="alert">Beim letzten Abgleich: {problem}</div>{/if}
    {#if stand?.bilder?.[projekt.id]}<p class="hinweis">{stand.bilder[projekt.id] === 1 ? "1 Bild ist" : `${stand.bilder[projekt.id]} Bilder sind`} noch unterwegs. Bilder kommen nach und nach, viele auf einmal brauchen einige Minuten.</p>{/if}
    {#if LIVE_FREIGESCHALTET}<div class="feld"><label for="tf-name">Dein Name für die anderen</label><input id="tf-name" maxlength={NAME_MAX} bind:value={name} /><p class="hinweis">Habt ihr das Projekt gleichzeitig offen, sehen die anderen diesen Namen und deinen Mauszeiger.</p></div>{/if}
    {#if fertig}<EinladungFertig einladung={fertig} />{/if}
    <div class="reihe">
      <button type="button" class="knopf-2" onclick={einladen}>{t.art === "team" ? "Weiteren Computer einladen …" : "Jemanden einladen …"}</button>
      {#if gaeste}<button type="button" class="knopf-2" onclick={gaeste}>Gäste ohne Programm …</button>{/if}
      {#if t.art === "eingeladen"}<button type="button" class="knopf-2" onclick={() => (fragen = "neu")}>Jemanden ausschließen …</button>{/if}
      <button type="button" class="knopf-2" onclick={() => (fragen = "beenden")}>Teilen beenden …</button>
    </div>
    {#if einladeFehler}<div class="fehler" role="alert">{einladeFehler}</div>{/if}
  </Dialog>
{:else if !geht}
  <Dialog titel={`„${projekt.name}“ teilen`} knopf={fehltPasswort ? "Passwort festlegen …" : "Verstanden"} ohneAbbrechen={!fehltPasswort} speichern={async () => (fehltPasswort ? passwort() : schliessen())} {schliessen}>
    <p>Dieses Projekt ist nur auf diesem Computer. Zum Teilen fehlt noch etwas:</p>
    <ul>
      {#if !team}<li><b>Brainstorm mit deinem Team verbinden.</b> Das geht auf der Seite „Verbindungen“.</li>{/if}
      {#if fehltPasswort}<li><b>Ein Passwort für „{daten.name}“ festlegen.</b> Du kannst es auf diesem Computer merken lassen, dann musst du es nicht bei jedem Start eingeben. Ohne Passwort könnte jeder, der an diesen Computer kommt, auch die Schlüssel der geteilten Projekte benutzen.</li>{/if}
    </ul>
  </Dialog>
{:else}
  <Dialog titel={`„${projekt.name}“ teilen`} knopf="Teilen" speichern={() => tun.teilen(projekt.id, art)} {schliessen}>
    {#if frueher === "beendet"}<p class="hinweis">Das Teilen dieses Projekts wurde beendet. Das hier ist deine eigene Kopie.</p>
    {:else if frueher === "ausgesperrt"}<p class="hinweis">Dieses Projekt wurde neu verschlossen. Zum Weitermachen brauchst du eine neue Einladung (Seite „Verbindungen“). Das hier ist deine eigene Kopie.</p>{/if}
    <fieldset class="feld">
      <legend>Mit wem?</legend>
      {#each TEILEN_ARTEN as a (a.wert)}
        <label class="wahl"><input type="radio" name="tf-art" value={a.wert} bind:group={art} /><span><strong>{a.name}</strong>{a.text}</span></label>
      {/each}
    </fieldset>
    <p><b>Das wird gesendet</b>, verschlossen mit einem Schlüssel nur für dieses Projekt: alle Blätter samt Bildern, ihre Namen, der Projektname sowie Personen und Räume des Projekts mit den Tagen, an denen jemand nicht da ist.{#if LIVE_FREIGESCHALTET}{" "}Arbeitet ihr gleichzeitig, auch dein Name und dein Mauszeiger.{/if}</p>
    <p>Der Server kann nichts davon lesen. Er sieht nur, welcher Computer wann wie viel schickt.</p>
    <p class="hinweis">Alle anderen Projekte bleiben auf diesem Computer.</p>
  </Dialog>
{/if}

<style>
  p{margin:0 0 12px;line-height:1.5}
  ul{margin:0 0 12px;padding-left:20px;line-height:1.5}
  .reihe{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
  .achtung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px}
</style>
