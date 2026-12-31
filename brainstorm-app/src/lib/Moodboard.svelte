<script>
  // Das Moodboard: Bilder, Farbreihen und Notizen in Spalten. Das Fenster
  // verteilt sie selbst, der Mensch bestimmt nur die Reihenfolge (ziehen oder
  // Pfeiltasten). Rechts stehen die Angaben zur gewählten Karte.
  // Frei anordnen geht auf der Tafel, dafür gibt es „Auf die Tafel legen“.
  import Unlesbar from "./Unlesbar.svelte";
  import { tick, untrack } from "svelte";
  import Blattleiste from "./Blattleiste.svelte";
  import MoodAngaben from "./MoodAngaben.svelte";
  import Festhalten from "./Festhalten.svelte";
  import MoodKarte from "./MoodKarte.svelte";
  import { nachweise } from "./festhalten.js";
  import Pipette from "./Pipette.svelte";
  import TafelHilfe from "./TafelHilfe.svelte";
  import { ARTEN, alsTafelkarte, ausTafelkarten } from "./moodboard.js";
  import { einlagern } from "./bildlager.js";

  // eintrag kommt aus offeneTafeln.js: {doc, scroll, hin}
  // bilder: {org, adresse(id), ablegen(blob)}, siehe bildlager.js
  // tafeln: [{id, name}] dieses Projekts; aufTafel(tafelId, karte) legt sie dort ab
  // gast und nurLesen: wie bei der Tafel
  // leute: [{nr, name, farbe, zeiger}] gerade auch auf diesem Moodboard; zeiger({karte} | null): was man selbst gewählt hat
  let { eintrag, name, projekt = "", bilder, tafeln, aufTafel, leute = [], zeiger = () => {}, gast = false, nurLesen = false } = $props();
  const mood = untrack(() => eintrag.doc);

  const ZWISCHENABLAGE = "application/x-brainstorm-3000"; // dieselbe wie auf der Tafel
  const ZIEHEN = "application/x-brainstorm-platz";

  let karten = $state.raw(mood.karten());
  let unlesbar = $state(mood.unlesbar());
  let kannZurueck = $state(mood.kannZurueck());
  let kannVor = $state(mood.kannVor());
  let wahl = $state(null); // Kennung der gewählten Karte
  let gewaehlt = $derived(karten.find((k) => k.id === wahl) ?? null);
  $effect(() =>
    mood.beobachten(() => {
      karten = mood.karten();
      unlesbar = mood.unlesbar();
      kannZurueck = mood.kannZurueck();
      kannVor = mood.kannVor();
    }),
  );

  let ziel = $state.raw(null); // {vor: Kennung | null, an: Kennung, seite: "davor" | "danach"} beim Ziehen
  let gezogen = $state(null);
  // Andere, die hier gerade eine (vorhandene) Karte ziehen
  let ziehende = $derived(leute.filter((p) => p.zeiger?.zug && karten.some((k) => k.id === p.zeiger.karte)));

  // Den anderen zeigen, welche Karte hier gewählt ist (auch neu Dazukommenden).
  let anzahl = $derived(leute.length);
  $effect(() => {
    // Beim Ziehen dazu, wohin die Karte gerade käme. Umsortiert wird erst beim Loslassen.
    if (anzahl) zeiger(!wahl ? null : gezogen === wahl && ziel?.an ? { karte: wahl, zug: { an: ziel.an, seite: ziel.seite } } : { karte: wahl });
  });

  let meldung = $state("");
  let meldUhr;
  function melde(t) {
    meldung = t;
    clearTimeout(meldUhr);
    meldUhr = setTimeout(() => (meldung = ""), 4500);
  }

  let liste = $state(null);
  let angaben = $state(null);
  let hilfe = $state(false);
  let festhalten = $state(false); // Fenster „Als Bild oder PDF“
  let pipette = $state(null); // Bild-Karte, aus der Farben geholt werden
  const element = (id) => liste?.querySelector(`[data-k="${id}"]`);
  async function fokus(id) {
    await tick();
    const el = (id && element(id)) || liste;
    el?.focus({ preventScroll: true });
    if (id) el?.scrollIntoView({ block: "nearest" });
  }
  async function zuAngaben() {
    await tick();
    angaben?.querySelector("input,textarea,select,button")?.focus();
  }
  // Beim Zurückkommen dort weitermachen, wo man war.
  $effect(() => {
    if (liste) liste.scrollTop = untrack(() => eintrag.scroll) ?? 0;
  });

  // ---- Dazu und weg ----
  let bildWahl = $state(null); // unsichtbares Datei-Feld hinter „Bild dazu“

  /** Bilddateien einfügen, alle zusammen sind ein Schritt zurück. `vor`: Platz, null = ans Ende */
  async function bilderDazu(dateien, vor = null) {
    const n = dateien.length;
    melde(n === 1 ? "Bild wird eingefügt …" : `${n} Bilder werden eingefügt …`);
    const { fertige, fehler } = await einlagern(dateien, bilder);
    const platz = vor && mood.karte(vor) ? vor : null;
    const neu = fertige.map((f, i) => mood.anlegen("bild", f, i > 0, platz));
    if (neu.length) {
      wahl = neu[0];
      fokus(neu[0]);
    }
    melde(fehler || (n === 1 ? "Bild eingefügt. Bei den Angaben kannst du die Quelle eintragen." : `${n} Bilder eingefügt.`));
  }
  function gewaehlteDateien(e) {
    const dateien = [...e.currentTarget.files];
    e.currentTarget.value = ""; // dieselbe Datei darf man noch einmal wählen
    if (dateien.length) bilderDazu(dateien);
  }
  async function dazu(art, mehr) {
    wahl = mood.anlegen(art, mehr);
    await fokus(wahl);
    zuAngaben();
  }
  function farbreihe(farben, text = "") {
    dazu("farben", { farben, text });
    melde(`Farbreihe mit ${farben.length === 1 ? "1 Farbe" : `${farben.length} Farben`} angelegt.`);
  }
  function weg() {
    if (!gewaehlt || nurLesen) return;
    const i = karten.indexOf(gewaehlt), naechste = karten[i + 1] ?? karten[i - 1];
    mood.loeschen(wahl);
    wahl = null;
    melde("Aus dem Moodboard genommen. Strg+Z holt es zurück.");
    fokus(naechste?.id);
  }
  function zurueck() {
    if (mood.zurueck()) melde("Rückgängig gemacht.");
  }
  function vor() {
    if (mood.vor()) melde("Wiederholt.");
  }

  // ---- Reihenfolge ----
  let letztes = { id: null, uhr: 0 };
  function ruecken(um) {
    // Dieselbe Karte mehrmals schnell hintereinander ist ein Schritt zurück.
    const jetzt = Date.now(), weiter = letztes.id === wahl && jetzt - letztes.uhr < 900;
    const platz = mood.ruecken(wahl, um, weiter);
    if (!platz) return melde(um < 0 ? "Steht schon ganz vorn." : "Steht schon ganz hinten.");
    letztes = { id: wahl, uhr: jetzt };
    melde(`Platz ${platz} von ${karten.length}.`);
    tick().then(() => {
      // Beim Umhängen verliert die Karte den Fokus, am Ende der Reihe auch der Knopf.
      if (document.activeElement === document.body) element(wahl)?.focus({ preventScroll: true });
      element(wahl)?.scrollIntoView({ block: "nearest" });
    });
  }

  function platzUnter(e) {
    const el = e.target.closest("[data-k]");
    if (!el) return { vor: null, an: karten.at(-1)?.id, seite: "danach" };
    const r = el.getBoundingClientRect(), id = el.dataset.k;
    if (e.clientY < r.top + r.height / 2) return { vor: id, an: id, seite: "davor" };
    return { vor: karten[karten.findIndex((k) => k.id === id) + 1]?.id ?? null, an: id, seite: "danach" };
  }
  function ziehStart(e, k) {
    e.dataTransfer.setData(ZIEHEN, k.id);
    e.dataTransfer.effectAllowed = "move";
    gezogen = k.id;
    wahl = k.id;
  }
  function ziehUeber(e) {
    e.preventDefault();
    if (nurLesen) return;
    const p = platzUnter(e);
    if (p.an !== ziel?.an || p.seite !== ziel?.seite) ziel = p;
  }
  const ziehEnde = () => (ziel = gezogen = null);
  function abgelegt(e) {
    e.preventDefault();
    if (nurLesen) return;
    const { vor: platz } = platzUnter(e), id = e.dataTransfer.getData(ZIEHEN), dateien = [...e.dataTransfer.files];
    ziehEnde();
    if (id) {
      const jetzt = karten.findIndex((k) => k.id === id);
      if (jetzt < 0 || id === platz || (karten[jetzt + 1]?.id ?? null) === platz) return; // liegt schon dort
      mood.verschieben(id, platz);
      return fokus(id);
    }
    if (dateien.length) return bilderDazu(dateien, platz);
    // Aus dem Browser kommt oft nur eine Adresse. Die laden wir nicht: Das
    // Programm geht nicht ins Netz.
    melde("Hier kam keine Bilddatei an. Kopiere das Bild mit Rechtsklick und füge es mit Strg+V ein.");
  }

  // ---- Tastatur und Zwischenablage ----
  const imFeld = (el) => el?.closest?.("input,textarea,select");
  const fensterOffen = () => hilfe || pipette || document.querySelector(".schleier");
  function taste(e) {
    if (e.defaultPrevented || fensterOffen()) return;
    const t = e.key.toLowerCase();
    if (t === "escape") {
      // Aus den Angaben zurück zur Karte, sonst Auswahl aufheben.
      if (angaben?.contains(e.target)) fokus(wahl);
      else wahl = null;
      return;
    }
    if (nurLesen || imFeld(e.target)) return;
    if (e.ctrlKey || e.metaKey) {
      const tun = { z: () => (e.shiftKey ? vor() : zurueck()), y: vor }[t];
      if (tun) e.preventDefault(), tun();
      return;
    }
    const id = e.target.closest?.("[data-k]")?.dataset.k;
    if (!id) return;
    if (t === "enter") {
      e.preventDefault();
      wahl = id;
      return void zuAngaben();
    }
    if (t === "delete" || t === "backspace") {
      e.preventDefault();
      wahl = id;
      return weg();
    }
    const um = { arrowleft: -1, arrowup: -1, arrowright: 1, arrowdown: 1 }[t];
    if (!um) return;
    e.preventDefault();
    wahl = id;
    ruecken(um);
  }
  function kopieren(e) {
    if (fensterOffen() || imFeld(document.activeElement) || !gewaehlt || !getSelection().isCollapsed) return;
    e.preventDefault();
    const fuerTafel = alsTafelkarte(gewaehlt);
    e.clipboardData.setData("text/plain", gewaehlt.art === "farben" ? gewaehlt.farben.join(" ") : gewaehlt.text);
    if (fuerTafel) e.clipboardData.setData(ZWISCHENABLAGE, JSON.stringify({ karten: [{ id: wahl, x: 0, y: 0, ...fuerTafel }], pfeile: [], org: bilder.org }));
    if (e.type === "cut") weg();
    else melde("Kopiert.");
  }
  function einfuegen(e) {
    if (nurLesen || fensterOffen()) return;
    const dateien = [...e.clipboardData.files], eigen = e.clipboardData.getData(ZWISCHENABLAGE), text = e.clipboardData.getData("text/plain").trim();
    // In ein Feld gehört Text. Ein Bild ohne Text ist dagegen immer fürs Moodboard gemeint.
    if (imFeld(document.activeElement) && (eigen || text || !dateien.length)) return;
    if (!eigen && !text && !dateien.length) return;
    e.preventDefault();
    if (eigen) {
      let s = null;
      try {
        s = JSON.parse(eigen);
      } catch {
        // unlesbar: wie leer behandeln
      }
      // Bilddateien gehören zu einer Organisation, anderswo fehlten sie.
      const alle = ausTafelkarten(s?.karten), neu = alle.filter((k) => k.art !== "bild" || s.org === bilder.org);
      const ids = neu.map(({ art, ...mehr }, i) => mood.anlegen(art, mehr, i > 0));
      if (ids.length) {
        wahl = ids[0];
        fokus(ids[0]);
      }
      if (neu.length < alle.length) return melde("Bilder lassen sich nicht in eine andere Organisation kopieren. Füge dort die Bilddatei ein.");
      if (!ids.length) return melde("Ins Moodboard passen nur Bilder und beschriebene Zettel.");
      return melde(ids.length === 1 ? "Eingefügt." : `${ids.length} Karten eingefügt.`);
    }
    if (!text) return void bilderDazu(dateien);
    wahl = mood.anlegen("notiz", { text: text.replace(/\r\n?/g, "\n") });
    fokus(wahl);
    melde("Als Notiz eingefügt.");
  }

  // ---- Farben aus der Pipette ----
  let reihen = $derived(karten.filter((k) => k.art === "farben").map((k, i) => ({ id: k.id, name: k.text || `Farbreihe ${i + 1}` })));
  function pipetteFertig(farben, reiheId) {
    const bild = pipette;
    pipette = null;
    if (!reiheId) return farbreihe(farben, bild.text);
    const n = mood.farbenDazu(reiheId, farben);
    wahl = reiheId;
    fokus(reiheId);
    melde(n === farben.length ? `${n === 1 ? "1 Farbe" : `${n} Farben`} dazugelegt.` : `${n} von ${farben.length} Farben dazugelegt. Der Rest war schon da, oder die Farbreihe ist voll.`);
  }
</script>

<svelte:window onkeydown={taste} oncopy={kopieren} oncut={kopieren} onpaste={einfuegen} />

{#if !nurLesen}
<Blattleiste name="Moodboard bearbeiten" {kannZurueck} {kannVor} {zurueck} {vor} hilfe={() => (hilfe = true)}>
  {#if !gast}<button class="knopf-2" onclick={() => (festhalten = true)} disabled={!karten.length}>Als Bild oder PDF …</button>{/if}
  <button class="knopf-2" onclick={() => dazu("notiz")}>Notiz dazu</button>
  <button class="knopf-2" onclick={() => farbreihe(["#8fa79a"])}>Farbreihe dazu</button>
  <button class="knopf" onclick={() => bildWahl.click()}>Bild dazu</button>
  <input type="file" accept="image/*" multiple hidden aria-label="Bilddateien wählen" bind:this={bildWahl} onchange={gewaehlteDateien} />
</Blattleiste>
{/if}

<div class="mood">
  <div
    class="flaeche"
    bind:this={liste}
    role="group"
    aria-label={`Moodboard „${name}“, ${karten.length === 1 ? "1 Karte" : `${karten.length} Karten`}`}
    tabindex="-1"
    onscroll={() => liste && (eintrag.scroll = liste.scrollTop)}
    ondragover={ziehUeber}
    ondragleave={(e) => liste.contains(e.relatedTarget) || (ziel = null)}
    ondrop={abgelegt}
  >
    {#if karten.length}
      <div class="spalten">
        {#each karten as k (k.id)}
          {@const hin = ziel ? null : ziehende.find((p) => p.zeiger.zug.an === k.id)}
          <MoodKarte
            {k}
            bildAdresse={bilder.adresse}
            an={k.id === wahl}
            bei={leute.filter((p) => p.zeiger?.karte === k.id)}
            gezogen={k.id === gezogen || ziehende.some((p) => p.zeiger.karte === k.id)}
            fest={nurLesen}
            marke={ziel?.an === k.id ? ziel.seite : hin ? hin.zeiger.zug.seite : ""}
            markeFarbe={hin?.farbe}
            waehlen={() => (wahl = k.id)}
            schreiben={() => ((wahl = k.id), nurLesen || zuAngaben())}
            ziehen={(e) => ziehStart(e, k)}
            {ziehEnde}
          />
        {/each}
      </div>
    {:else}
      <div class="leer"><strong>Noch keine Bilder</strong><span hidden={nurLesen}>Bilder hierher ziehen, mit Strg+V einfügen<br />oder oben „Bild dazu“ wählen.</span></div>
    {/if}
  </div>
  <!-- Immer da, auch ohne Auswahl: Sonst rutschten die Spalten beim ersten Klick unter der Maus weg. -->
  {#if nurLesen}
    {#if gewaehlt?.quelle}<section class="angaben" aria-label="Angaben"><p class="klein">Quelle: {gewaehlt.quelle}</p></section>{/if}
  {:else if gewaehlt}
    {#key gewaehlt.id}
      <section class="angaben" aria-label={`Angaben: ${ARTEN[gewaehlt.art]}`} bind:this={angaben}>
        <MoodAngaben
          k={gewaehlt}
          {mood}
          bildAdresse={bilder.adresse}
          erste={karten[0].id === wahl}
          letzte={karten.at(-1).id === wahl}
          {ruecken}
          {weg}
          {farbreihe}
          pipette={() => (pipette = gewaehlt)}
          {tafeln}
          aufTafel={(id) => melde(aufTafel(id, alsTafelkarte(gewaehlt)))}
        />
      </section>
    {/key}
  {:else if karten.length}
    <section class="angaben" aria-label="Angaben"><p class="leise klein">Klick auf eine Karte, dann stehen hier Titel, Quelle und Farben.</p></section>
  {/if}
  <Unlesbar anzahl={unlesbar} />
  <div class="meldung" class:da={meldung} role="status">{meldung}</div>
</div>

{#if hilfe}<TafelHilfe art="moodboard" schliessen={() => (hilfe = false)} />{/if}
{#if festhalten}
  <Festhalten wort="Moodboard" blatt={name} {projekt} nachweiseFuer={() => nachweise(karten)} fertig={(pfad) => ((festhalten = false), melde(`Gespeichert: ${pfad}`))} schliessen={() => (festhalten = false)}>
    {#snippet inhalt(o)}
      <!-- Das Moodboard zum Festhalten: dieselben Karten in fester Breite, ohne Auswahl. -->
      <div class="mood-blatt" data-fertig>
        {#each karten as k (k.id)}
          <div class="mood-platz">
            <MoodKarte {k} bildAdresse={bilder.adresse} an={false} gezogen={false} marke="" waehlen={() => {}} schreiben={() => {}} ziehen={() => {}} ziehEnde={() => {}} />
            {#if o.nachweise.has(k.id)}<span class="nr">{o.nachweise.get(k.id).nr}</span>{/if}
          </div>
        {/each}
      </div>
    {/snippet}
  </Festhalten>
{/if}
{#if pipette}<Pipette k={pipette} bildAdresse={bilder.adresse} {reihen} fertig={pipetteFertig} schliessen={() => (pipette = null)} />{/if}

<style>
  .mood{flex:1;min-height:0;display:flex;position:relative}
  .flaeche{flex:1;min-width:0;min-height:0;overflow:auto;padding:18px;background:#f3f7f6;position:relative}
  .flaeche:focus{outline:none}
  .spalten{columns:230px;column-gap:14px}
  .angaben{width:300px;flex:none;background:#fff;border-left:1px solid var(--n-rand);padding:16px;overflow:auto}
  .angaben p{margin:0}
  .leer{position:absolute;inset:0;display:grid;place-content:center;text-align:center;gap:6px;pointer-events:none;color:var(--n-text-2);padding:20px}
  .leer strong{font-size:var(--fs-lg);color:var(--n-text)}
  @media (max-width:760px){
    .mood{flex-direction:column}
    .angaben{width:auto;max-height:45%;border-left:0;border-top:1px solid var(--n-rand)}
  }
  .mood-blatt{width:1030px;padding:20px;columns:230px;column-gap:14px;background:#fff}
  .mood-platz{position:relative;break-inside:avoid}
  .mood-platz .nr{position:absolute;left:6px;top:6px;min-width:22px;height:22px;padding:0 5px;border-radius:11px;background:#fff;color:var(--n-text);font-size:13px;font-weight:700;line-height:22px;text-align:center;box-shadow:0 0 0 1px var(--n-text-2)}
</style>
