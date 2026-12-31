<script>
  import { untrack } from "svelte";
  // Fenster „Teilen“ eines Projekts (B7d-4). Vor dem Klick auf „Teilen“ geht
  // nichts von diesem Projekt ins Netz; was dann gesendet wird, steht darin.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import GeraeteWahl from "./GeraeteWahl.svelte";
  import { geraetName, geraetVon, KEIN_SCHLUESSEL, teamSchluesselVon } from "./geraete.js";
  import { altGeteilt, endeVon, laeuft, liveName, nimmtWeg, PASSWORT_PFLICHT, teilenVon } from "./geteilt.js";
  import { teamVon } from "./team.js";
  import { LIVE_FREIGESCHALTET, NAME_MAX } from "./live.js";

  // tun: { teilen(id, {art, geraete}), aendern(id, {art, geraete, vorher}), beenden(id), gelesen(id, feld), name(text) } aus App.svelte
  // stand: { zeit, fehler, projekte } vom letzten Abgleich; schutz: hat die Organisation ein Passwort?
  // gaeste: öffnet „Gäste ohne Programm“; null, solange es das noch nicht gibt
  let { daten, projekt, schutz, stand = null, tun, passwort, gaeste = null, schliessen } = $props();

  let team = $derived(teamVon(daten));
  let t = $derived(laeuft(projekt) ? teilenVon(projekt) : null);
  let frueher = $derived(teilenVon(projekt)?.zustand);
  let art = $state(untrack(() => (laeuft(projekt) ? teilenVon(projekt).art : "team")));
  // Angekreuzte Computer ohne diesen hier. Nichts ist vorausgewählt; läuft das Teilen schon: wer dabei ist.
  const andere = (ids) => ids.filter((id) => id !== geraetVon(daten)?.id);
  let an = $state(untrack(() => (laeuft(projekt) ? andere(teilenVon(projekt).geraete) : [])));
  // So stand die Auswahl beim Öffnen. Ändert sie inzwischen jemand anderes, fragt geteilt.js nach.
  let vorher = $state.raw(untrack(() => (laeuft(projekt) ? { art: teilenVon(projekt).art, geraete: teilenVon(projekt).geraete } : null)));
  let neu = $derived({ art, geraete: art === "geraete" ? [geraetVon(daten)?.id, ...an].filter(Boolean) : [] });
  let geaendert = $derived(!!vorher && (art !== vorher.art || (art === "geraete" && [...an].sort().join() !== andere(vorher.geraete).sort().join())));
  let weg = $derived(vorher?.art === "geraete" && art === "geraete" ? andere(vorher.geraete).filter((id) => !an.includes(id)).map((id) => `„${geraetName(daten, id)}“`) : []);
  let fragen = $state(null); // null | "beenden" | "weg"
  let fehltPasswort = $derived(!schutz && PASSWORT_PFLICHT);
  let hatSchluessel = $derived(!!teamSchluesselVon(daten));
  let geht = $derived(hatSchluessel && !fehltPasswort);
  let problem = $derived(stand?.fehler || stand?.projekte?.[projekt.id] || "");
  const uhrzeit = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  let name = $state(untrack(() => liveName(daten)));
  async function schluss() {
    if (name.trim() !== liveName(daten)) await tun.name(name.trim());
    if (geaendert && nimmtWeg(vorher, neu.art, neu.geraete)) return void (fragen = "weg");
    await uebernehmen();
  }
  async function uebernehmen() {
    if (geaendert) await tun.aendern(projekt.id, { ...neu, vorher });
    else if (t?.pruefen) await tun.gelesen(projekt.id, "pruefen");
    schliessen();
  }

  async function beenden() {
    await tun.beenden(projekt.id);
    schliessen();
  }
</script>

{#if fragen === "beenden"}
  <Dialog titel="Teilen beenden?" knopf="Teilen beenden" speichern={beenden} schliessen={() => (fragen = null)}>
    <p>„{projekt.name}“ wird vom Team-Server gelöscht. Bei dir bleibt das Projekt, wie es ist.</p>
    <p>Wer es schon hat, behält eine eigene Kopie. Änderungen kommen danach bei niemandem mehr an.</p>
  </Dialog>
{:else if fragen === "weg"}
  <Dialog titel="Weniger Computer?" knopf="Auswahl übernehmen" speichern={uebernehmen} schliessen={() => (fragen = null)}>
    {#if weg.length === 1}<p>{weg[0]} bekommt ab jetzt nichts Neues mehr. Was dort schon liegt, bleibt als Kopie.</p>
    {:else if weg.length}<p>{weg.join(", ")} bekommen ab jetzt nichts Neues mehr. Was dort schon liegt, bleibt als Kopie.</p>
    {:else}<p>Computer, die du nicht angekreuzt hast, bekommen ab jetzt nichts Neues mehr. Was dort schon liegt, bleibt als Kopie.</p>{/if}
    <p>Links für Gäste musst du danach neu anlegen.</p>
  </Dialog>
{:else if t}
  <Dialog titel={`„${projekt.name}“ ist geteilt`} knopf={geaendert ? "Auswahl übernehmen" : "Fertig"} ohneAbbrechen={!geaendert} speichern={schluss} {schliessen}>
    {#if t.pruefen}<p class="achtung">Zwei Computer haben fast gleichzeitig geändert, wer dabei ist. Bitte prüfe, ob die Auswahl noch stimmt.</p>{/if}
    <GeraeteWahl {daten} bind:art bind:an />
    {#if t.zustand === "beginnt"}<p class="achtung">Das Projekt ist noch nicht beim Team-Server angekommen. Brainstorm versucht es von selbst weiter.</p>
    {:else if t.zustand === "aendert"}<p class="achtung">Die neue Auswahl ist noch nicht beim Team-Server angekommen. Brainstorm versucht es von selbst weiter.</p>
    {:else if stand?.zeit}<p class="hinweis">Zuletzt abgeglichen um {uhrzeit(stand.zeit)} Uhr.</p>{/if}
    {#if problem}<div class="fehler" role="alert">Beim letzten Abgleich: {problem}</div>{/if}
    {#if stand?.bilder?.[projekt.id]}<p class="hinweis">{stand.bilder[projekt.id] === 1 ? "1 Bild ist" : `${stand.bilder[projekt.id]} Bilder sind`} noch unterwegs. Bilder kommen nach und nach, viele auf einmal brauchen einige Minuten.</p>{/if}
    {#if LIVE_FREIGESCHALTET}<div class="feld"><label for="tf-name">Dein Name für die anderen</label><input id="tf-name" maxlength={NAME_MAX} bind:value={name} /><p class="hinweis">Habt ihr das Projekt gleichzeitig offen, sehen die anderen diesen Namen und deinen Mauszeiger.</p></div>{/if}
    <div class="reihe">
      {#if gaeste}<button type="button" class="knopf-2" onclick={gaeste}>Gäste ohne Programm …</button>{/if}
      <button type="button" class="knopf-2" onclick={() => (fragen = "beenden")}>Teilen beenden …</button>
    </div>
  </Dialog>
{:else if !geht}
  <Dialog titel={`„${projekt.name}“ teilen`} knopf={fehltPasswort ? "Passwort festlegen …" : "Verstanden"} ohneAbbrechen={!fehltPasswort} speichern={async () => (fehltPasswort ? passwort() : schliessen())} {schliessen}>
    <p>Dieses Projekt ist nur auf diesem Computer. Zum Teilen fehlt noch etwas:</p>
    <ul>
      {#if !team}<li><b>Brainstorm mit deinem Team verbinden.</b> Das geht auf der Seite „Verbindungen“.</li>
      {:else if !hatSchluessel}<li><b>Der Team-Schlüssel.</b> {KEIN_SCHLUESSEL.replace("Es fehlt noch der Team-Schlüssel. ", "")} Brainstorm übernimmt ihn dann von selbst.</li>{/if}
      {#if fehltPasswort}<li><b>Ein Passwort für „{daten.name}“ festlegen.</b> Du kannst es auf diesem Computer merken lassen, dann musst du es nicht bei jedem Start eingeben. Ohne Passwort könnte jeder, der an diesen Computer kommt, auch die Schlüssel der geteilten Projekte benutzen.</li>{/if}
    </ul>
  </Dialog>
{:else}
  <Dialog titel={`„${projekt.name}“ teilen`} knopf="Teilen" speichern={() => tun.teilen(projekt.id, neu)} {schliessen}>
    {#if endeVon(projekt)}<p class="hinweis">Dieses Projekt wird nicht mehr mit diesem Computer geteilt. Das hier ist deine eigene Kopie.</p>
    {:else if frueher === "ausgesperrt"}<p class="hinweis">Du bist bei diesem Projekt nicht mehr dabei. Das hier ist deine eigene Kopie.</p>
    {:else if altGeteilt(projekt)}<p class="hinweis">Dieses Projekt war mit einer älteren Testfassung geteilt. Das gilt nicht mehr, hier ist nichts verloren gegangen. Teile es neu, wenn die anderen es wieder bekommen sollen.</p>{/if}
    <GeraeteWahl {daten} bind:art bind:an />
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
