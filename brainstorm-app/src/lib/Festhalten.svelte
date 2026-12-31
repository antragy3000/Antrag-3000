<script>
  // Tafel oder Moodboard als Bild (PNG) oder PDF (B5b).
  //
  // So geht es: Das Blatt wird unsichtbar ein zweites Mal hingelegt – ohne
  // Auswahl, ohne Knöpfe, in voller Größe, mit Kopfzeile und Bildnachweisen
  // („Hülle“, direkt im <body>). Dann hält der Browser-Kern es fest
  // (aufnahme.rs): als PDF über die Druckansicht, ohne dass sich auf dem
  // Bildschirm etwas ändert; als Bild, indem kurz nur die Hülle zu sehen ist.
  // Erst danach fragt Windows, wohin damit.
  import { tick, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { datumDeutsch } from "../../../dispo-app/src/lib/bestand.js";
  import { PAPIER, RAND_MM, dateiname, seite } from "./festhalten.js";
  import { heuteTag } from "./tage.js";

  // wort: "Tafel" | "Moodboard"; auswahl: Zahl der gewählten Karten (0 = keine Wahl anbieten)
  // nachweiseFuer(nur): Map aus festhalten.js für das, was aufs Blatt kommt
  // inhalt(o): das Blatt selbst, o = {nur, nachweise}; es setzt data-fertig, sobald es seine Größe kennt
  let { wort, blatt, projekt, auswahl = 0, nachweiseFuer, inhalt, fertig, schliessen } = $props();

  let f = $state(untrack(() => ({ art: "pdf", papier: "a4", nur: false, mitNachweisen: true })));
  let lage = $state(null); // während des Festhaltens: {nur, mitNachweisen}
  let druck = $state(null); // Seite fürs PDF: {b, h, s}
  let huelle = $state(null);
  const stand = heuteTag();

  const W = (ms) => new Promise((r) => setTimeout(r, ms));
  async function bis(fn, ms = 8000) {
    for (let t = 0; t < ms; t += 50) {
      const x = fn();
      if (x) return x;
      await W(50);
    }
    throw new Error("Das Blatt ließ sich nicht vorbereiten. Bitte noch einmal versuchen.");
  }
  // Bilder kommen verschlüsselt aus dem Lager und brauchen einen Moment.
  async function bilderDa(el) {
    await bis(() => !el.querySelector("[data-bild-laedt]"));
    await Promise.all([...el.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
  }
  const bild = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  async function absenden() {
    const nur = auswahl > 0 && f.nur;
    lage = { nur, nachweise: f.mitNachweisen ? nachweiseFuer(nur) : new Map() };
    try {
      await tick();
      const blattEl = await bis(() => huelle?.querySelector(".ausgabe [data-fertig]") && huelle.querySelector(".ausgabe"));
      await bilderDa(blattEl);
      await document.fonts.ready;
      await bild();
      const b = blattEl.offsetWidth, h = blattEl.offsetHeight;
      if (f.art === "pdf") {
        druck = seite(f.papier, b, h);
        await tick();
        // Die Druckansicht legt die Seite kurz neu an; danach steht alles wieder, wo es war.
        const gerollt = [...document.querySelectorAll("#app *")].filter((el) => el.scrollTop || el.scrollLeft).map((el) => [el, el.scrollTop, el.scrollLeft]);
        try {
          await invoke("aufnahme_machen", { art: "pdf", b: druck.b, h: druck.h });
        } finally {
          for (const [el, t, l] of gerollt) (el.scrollTop = t), (el.scrollLeft = l);
        }
      } else {
        document.documentElement.classList.add("festhalten-bild");
        try {
          await bild();
          await invoke("aufnahme_machen", { art: "png", b, h });
        } finally {
          document.documentElement.classList.remove("festhalten-bild");
        }
      }
    } finally {
      lage = null;
      druck = null;
    }
    const pfad = await invoke("aufnahme_speichern", { name: dateiname(blatt, projekt) });
    if (pfad) fertig(pfad); // abgebrochen: Fenster bleibt offen
  }

  // Die Hülle gehört direkt in den <body>, damit Druckansicht und Bild nur sie zeigen.
  function anBody(el) {
    document.body.appendChild(el);
    return { destroy: () => el.remove() };
  }
  let hatNachweise = $derived(nachweiseFuer(auswahl > 0 && f.nur).size > 0);
</script>

<Dialog titel={`${wort} als Bild oder PDF`} knopf="Speichern …" speichern={absenden} {schliessen}>
  <fieldset class="feld">
    <legend>Als was?</legend>
    <label class="haken"><input type="radio" name="fh-art" value="pdf" bind:group={f.art} /><span>PDF, zum Drucken und Weitergeben</span></label>
    <label class="haken"><input type="radio" name="fh-art" value="png" bind:group={f.art} /><span>Bild (PNG), zum Beispiel für eine Präsentation</span></label>
  </fieldset>
  {#if f.art === "pdf"}
    <div class="feld">
      <label for="fh-papier">Papier</label>
      <select id="fh-papier" bind:value={f.papier}>
        {#each Object.entries(PAPIER) as [w, p] (w)}<option value={w}>{p.name}</option>{/each}
      </select>
      <p class="klein">Hoch- oder Querformat richtet sich nach dem Blatt. Alles kommt auf eine Seite.</p>
    </div>
  {/if}
  {#if auswahl > 0}
    <fieldset class="feld">
      <legend>Was soll darauf?</legend>
      <label class="haken"><input type="radio" name="fh-nur" value={false} bind:group={f.nur} /><span>Die ganze {wort}</span></label>
      <label class="haken"><input type="radio" name="fh-nur" value={true} bind:group={f.nur} /><span>Nur die Auswahl ({auswahl === 1 ? "1 Karte" : `${auswahl} Karten`}, Rahmen mit ihrem Inhalt)</span></label>
    </fieldset>
  {/if}
  {#if hatNachweise}
    <label class="haken"><input type="checkbox" bind:checked={f.mitNachweisen} /><span>Bildnachweise darunter (Quelle und Rechte, nummeriert)</span></label>
  {/if}
  {#if f.art === "png"}<p class="klein">Während das Bild entsteht, ist kurz nur das Blatt zu sehen.</p>{/if}
</Dialog>

{#if lage}
  <div
    class="ausgabe-huelle"
    use:anBody
    bind:this={huelle}
    inert
    aria-hidden="true"
    style={druck ? `--seite-b:${druck.b}mm;--seite-h:${druck.h}mm;--rand:${RAND_MM}mm;--s:${druck.s}` : ""}
  >
    <div class="ausgabe">
      <div class="ausgabe-kopf"><strong>{blatt}</strong>{projekt ? ` · ${projekt}` : ""}<span>Stand {datumDeutsch(stand)}</span></div>
      {@render inhalt({ nur: lage.nur, nachweise: lage.nachweise })}
      {#if lage.nachweise.size}
        <ol class="ausgabe-nachweise" aria-label="Bildnachweise">
          {#each [...lage.nachweise.values()] as n (n.nr)}<li value={n.nr}>{n.text}</li>{/each}
        </ol>
      {/if}
    </div>
  </div>
{/if}
