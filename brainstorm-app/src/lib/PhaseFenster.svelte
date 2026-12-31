<script>
  // Fenster für eine Phase: neu, ändern (mit `loeschen`) oder aus einem Zettel
  // der Tafel (mit `plaene`: Liste der Zeitpläne zur Auswahl).
  import { untrack } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { tagNummer, tagPlus } from "../../../dispo-app/src/lib/termine.js";
  import { tagOk } from "./tage.js";
  import { PHASEN_ARTEN, PHASENNAME_MAX, phasenArt, phasePruefen, verschiebung, zeitraumText } from "./zeitplan.js";

  // speichern(phase, planId, mit): mit = die Termine der Phase wandern mit
  // termine: Anzahl ihrer Termine; termineDaraus(phase, mit): speichern und Serie anlegen; zurWoche(datum)
  // plaene: [{id, name}], leer = es wird einer angelegt
  let { titel, knopf = "Speichern", phase, plaene = null, planId = null, termine = 0, speichern, termineDaraus = null, zurWoche = null, loeschen = null, schliessen } = $props();

  // Heißt die Phase nur wie ihre Art, bleibt das Feld leer: Der Name wechselt dann mit der Art.
  let f = $state(untrack(() => ({ ...phase, text: phase.typ !== "anderes" && phase.text === phasenArt(phase.typ).name ? "" : phase.text })));
  let freiwillig = $derived(f.typ !== "anderes");
  let ziel = $state(untrack(() => planId ?? plaene?.[0]?.id ?? null));
  let fehler = $state({});

  // Anfang verschoben: Das Ende wandert mit, die Phase bleibt gleich lang.
  let tage = untrack(() => tagNummer(phase.bis) - tagNummer(phase.von));
  function vonNeu() {
    if (tagOk(f.von) && tagOk(tagPlus(f.von, tage))) f.bis = tagPlus(f.von, tage);
  }
  function bisNeu() {
    if (tagOk(f.von) && tagOk(f.bis) && f.bis >= f.von) tage = tagNummer(f.bis) - tagNummer(f.von);
  }
  let dauer = $derived(tagOk(f.von) && tagOk(f.bis) && f.bis >= f.von ? zeitraumText(f.von, f.bis) : "");

  // Ganze Phase verschoben: Was wird aus ihren Terminen?
  let wandern = $state(true);
  let versatz = $derived(termine && tagOk(f.von) && tagOk(f.bis) ? verschiebung(phase, f) : 0);

  function geprueft() {
    const r = phasePruefen(f);
    fehler = r.fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Felder prüfen.");
    return r.phase;
  }
  const absenden = async () => speichern(geprueft(), ziel, wandern && versatz !== 0);
</script>

<Dialog {titel} {knopf} speichern={absenden} {schliessen} zweiter={termineDaraus && f.typ !== "konzept" ? { text: "Termine daraus machen …", tun: async () => termineDaraus(geprueft(), wandern && versatz !== 0) } : null} archiviert={loeschen ? false : undefined} {loeschen} loeschFrage="Diese Phase löschen? Mit Strg+Z kommt sie zurück.">
  {#if plaene}
    <p class="leise klein">Daraus wird eine Phase auf der Zeitachse. Die Karte bleibt auf der Tafel.{#if !plaene.length}{" "}Das Projekt hat noch keinen Zeitplan, er wird gleich mit angelegt.{/if}</p>
  {/if}
  <div class="feld">
    <label for="ph-name">Name{#if freiwillig}{" "}(freiwillig){/if}</label>
    <input id="ph-name" bind:value={f.text} maxlength={PHASENNAME_MAX} placeholder={freiwillig ? `sonst „${phasenArt(f.typ).name}“` : "z. B. Umbau"} autocomplete="off" aria-invalid={!!fehler.name} aria-describedby={fehler.name ? "ph-name-f" : undefined} />
    {#if fehler.name}<p class="fehlertext" id="ph-name-f">{fehler.name}</p>{/if}
  </div>
  <div class="feld">
    <label for="ph-art">Art</label>
    <select id="ph-art" bind:value={f.typ}>
      {#each PHASEN_ARTEN as a (a.wert)}<option value={a.wert}>{a.name}</option>{/each}
    </select>
  </div>
  <div class="zwei">
    <div class="feld">
      <label for="ph-von">Erster Tag</label>
      <input id="ph-von" type="date" bind:value={f.von} oninput={vonNeu} aria-invalid={!!fehler.von} aria-describedby={fehler.von ? "ph-von-f" : "ph-dauer"} />
      {#if fehler.von}<p class="fehlertext" id="ph-von-f">{fehler.von}</p>{/if}
    </div>
    <div class="feld">
      <label for="ph-bis">Letzter Tag</label>
      <input id="ph-bis" type="date" bind:value={f.bis} oninput={bisNeu} aria-invalid={!!fehler.bis} aria-describedby={fehler.bis ? "ph-bis-f" : "ph-dauer"} />
      {#if fehler.bis}<p class="fehlertext" id="ph-bis-f">{fehler.bis}</p>{/if}
    </div>
  </div>
  <p class="dauer klein" id="ph-dauer">{dauer}</p>
  {#if versatz}
    <label class="haken"><input type="checkbox" bind:checked={wandern} /><span>{termine === 1 ? "Den Termin dieser Phase" : `Die ${termine} Termine dieser Phase`} um {Math.abs(versatz) === 1 ? "1 Tag" : `${Math.abs(versatz)} Tage`} mit verschieben</span></label>
  {/if}
  <label class="haken"><input type="checkbox" bind:checked={f.ungefaehr} /><span>Nur ungefähr, den genauen Zeitraum klären wir noch</span></label>
  {#if zurWoche && tagOk(f.von)}<p class="klein"><button type="button" class="textknopf" onclick={() => zurWoche(f.von)}>Zur Feinplanung</button></p>{/if}
  {#if plaene?.length > 1}
    <div class="feld">
      <label for="ph-plan">Zeitplan</label>
      <select id="ph-plan" bind:value={ziel}>{#each plaene as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select>
    </div>
  {/if}
</Dialog>

<style>
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
  .dauer{margin:-4px 0 12px;min-height:1.4em;color:var(--n-text-2);font-variant-numeric:tabular-nums}
  p.leise{margin:0 0 12px}
</style>
