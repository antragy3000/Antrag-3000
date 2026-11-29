<script>
  // Zeitstrahl der Woche (Paket 3b): oben die Tage, an der Seite die Stunden.
  // Jeder Termin ist ein Block in seiner echten Länge; was gleichzeitig
  // läuft, steht nebeneinander. Die Rechnung steckt in plan.zeitstrahl().
  //
  // Bedienung:
  // - Maus: Block anklicken öffnet den Termin; leere Stelle anklicken legt
  //   dort einen an (zur vollen Stunde); Block auf einen anderen Tag ziehen
  //   verschiebt ihn (Uhrzeit bleibt).
  // - Tastatur: ↑/↓ früher/später am selben Tag, ←/→ zum Nachbartag, Enter
  //   öffnet, N legt am selben Tag an, Alt+←/→ verschiebt um einen Tag.
  //   „+“ im Tageskopf legt an diesem Tag an (auch für leere Tage).
  import { tick, untrack } from "svelte";
  import * as p from "./plan.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";

  let { daten, start, entwuerfe, abgesagte, heute, warnungen, beschreibung, fortBeschreibung, artKlasse, oeffnen, neuAm, verschieben, melden, blass = () => false } = $props();

  const H = 40; // Pixel je Stunde
  let z = $derived(p.zeitstrahl(daten, start, { entwuerfe, abgesagte }));
  let liste = $derived(p.zeitZiele(z));
  let stunden = $derived(Array.from({ length: z.bisStunde - z.vonStunde }, (_, i) => z.vonStunde + i));
  // Tage mit vielen gleichzeitigen Terminen werden breiter (mind. 76 px je
  // Spur), damit jeder Block lesbar bleibt – notfalls scrollt man seitlich.
  let spalten = $derived(
    "56px " + z.spalten.map((l) => `minmax(${Math.max(104, Math.max(1, ...l.map((b) => b.spuren)) * 76)}px, 1fr)`).join(" "),
  );
  // Reicht die Woche in die Nacht, beginnt die Anzeige trotzdem bei 8 Uhr
  // (wie in Kalender-Apps); die Nacht liegt darüber, erreichbar per Scrollen.
  $effect(() => {
    start; // nur beim Blättern neu ausrichten, nicht bei jeder Änderung
    const versatz = untrack(() => Math.max(0, (p.ZEIT_STANDARD.von - z.vonStunde) * H));
    if (rahmen) rahmen.scrollTop = versatz;
  });

  let aktiv = $state("");
  let aktivGueltig = $derived(liste.some((x) => x.schluessel === aktiv) ? aktiv : (liste[0]?.schluessel ?? ""));
  let rahmen = $state(null);

  async function fokus(schluessel) {
    aktiv = schluessel;
    await tick();
    rahmen?.querySelector(`[data-k="${schluessel}"]`)?.focus();
  }

  const oben = (b) => ((b.beginn - z.vonStunde * 60) / 60) * H;
  const hoehe = (b) => Math.max(((b.ende - b.beginn) / 60) * H - 2, 20);
  const zeitZeile = (b) => (b.fortsetzung ? `bis ${b.termin.bis}` : t.zeitText(b.termin).replace(" (+1 Tag)", ""));
  const ortZeile = (termin) => t.raumFinden(daten, termin.raum_id)?.raum.name ?? "";

  async function tagVerschieben(b, schritt) {
    const id = b.termin.id;
    const ziel = t.tagPlus(b.termin.datum, schritt);
    if (!(await verschieben(id, ziel))) return;
    await tick();
    const neu = p.zeitZiele(z).find((x) => x.termin.id === id && !x.fortsetzung);
    if (neu) fokus(neu.schluessel);
  }

  function taste(e, b) {
    const pfeil = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key);
    if (pfeil && e.altKey) {
      e.preventDefault();
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") return tagVerschieben(b, e.key === "ArrowRight" ? 1 : -1);
      melden("Die Uhrzeit änderst du im Termin selbst (Enter öffnet ihn).");
      return;
    }
    if (pfeil && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const n = p.zeitNachbar(liste, b.schluessel, e.key);
      if (n) fokus(n.schluessel);
      return;
    }
    if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      neuAm(b.s, Math.floor(b.beginn / 60));
    }
  }

  // Leere Stelle angeklickt: Stunde aus der Klickhöhe.
  function leerKlick(e, s) {
    const stunde = e.detail === 0 ? null : Math.min(23, z.vonStunde + Math.floor(e.offsetY / H));
    neuAm(s, stunde);
  }

  // Ziehen auf einen anderen Tag (Tastatur-Ersatz: Alt+←/→).
  let ziehen = $state(null); // Termin-Id
  function ablegen(e, s) {
    e.preventDefault();
    if (!ziehen) return;
    const id = ziehen;
    ziehen = null;
    verschieben(id, z.tage[s]);
  }
</script>

<div class="zs-rahmen" bind:this={rahmen}>
  <div class="zs" style="--h:{H}px;grid-template-columns:{spalten}">
    <div class="ecke" aria-hidden="true"></div>
    {#each z.tage as d, s (d)}
      <div class="tag-kopf" class:heute={d === heute}>
        <span aria-hidden="true">{p.spaltenText(d)}</span><span class="nur-vorleser">{p.tagLang(d)}</span>
        {#if d === heute}<span class="chip">heute</span>{/if}
        <button class="plus" aria-label={`Termin am ${p.tagLang(d)} anlegen`} onclick={() => neuAm(s, null)}>+</button>
      </div>
    {/each}

    <div class="achse" aria-hidden="true" style="height:{stunden.length * H}px">
      {#each stunden as h (h)}<span style="top:{(h - z.vonStunde) * H}px">{p.stundeText(h)}</span>{/each}
    </div>
    {#each z.spalten as bloecke, s (z.tage[s])}
      <div
        class="spalte"
        class:heute={z.tage[s] === heute}
        class:ziel={!!ziehen}
        style="height:{stunden.length * H}px"
        role="group"
        aria-label={`${p.tagLang(z.tage[s])}: ${bloecke.length ? (bloecke.length === 1 ? "1 Termin" : `${bloecke.length} Termine`) : "nichts geplant"}`}
        ondragover={(e) => ziehen && e.preventDefault()}
        ondrop={(e) => ablegen(e, s)}
      >
        <!-- Fläche hinter den Blöcken: Klick legt zur angeklickten Stunde an. Für die Tastatur gibt es „+“ im Tageskopf. -->
        <button class="flaeche" tabindex="-1" aria-hidden="true" aria-label={`Termin am ${p.tagLang(z.tage[s])} anlegen`} onclick={(e) => leerKlick(e, s)}></button>
        {#each bloecke as b (b.schluessel)}
          {@const w = warnungen(b.termin)}
          <button
            class="b {artKlasse(b.termin.art)}"
            class:plan={blass(b.termin)}
            class:entwurf={b.termin.status === "entwurf"}
            class:abgesagt={b.termin.status === "abgesagt"}
            class:fort={b.fortsetzung}
            class:weiter={b.weiter}
            class:warn={!!w && !b.fortsetzung}
            class:schmal={b.spuren > 2}
            style="top:{oben(b)}px;height:{hoehe(b)}px;left:calc({b.spur} * 100% / {b.spuren});width:calc(100% / {b.spuren})"
            data-k={b.schluessel}
            tabindex={aktivGueltig === b.schluessel ? 0 : -1}
            aria-label={b.fortsetzung ? fortBeschreibung(b.termin, z.tage[s]) : beschreibung(b.termin, w)}
            title={b.fortsetzung ? fortBeschreibung(b.termin, z.tage[s]) : beschreibung(b.termin, w)}
            draggable={!blass(b.termin)}
            ondragstart={() => (ziehen = b.termin.id)}
            ondragend={() => (ziehen = null)}
            onfocus={() => (aktiv = b.schluessel)}
            onclick={() => oeffnen(b.termin.id)}
            onkeydown={(e) => taste(e, b)}
          >
            <span class="z">{#if w && !b.fortsetzung}<span class="wz" aria-hidden="true" title={k.kurzText(w)}>⚠</span> {/if}{zeitZeile(b)}</span>
            <span class="n1">{b.termin.titel || t.artText(b.termin.art)}</span>
            {#if ortZeile(b.termin)}<span class="n2">{ortZeile(b.termin)}</span>{/if}
          </button>
        {/each}
      </div>
    {/each}
  </div>
</div>

<style>
  .zs-rahmen{overflow:auto;max-height:72vh;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius)}
  .zs{display:grid;font-size:var(--fs-xs)}
  .ecke,.tag-kopf{position:sticky;top:0;background:#fff;z-index:4;border-bottom:1px solid var(--n-rand)}
  .ecke{left:0;z-index:5}
  .tag-kopf{display:flex;align-items:center;gap:6px;padding:8px 6px;font-weight:600;color:var(--n-text-2);border-left:1px solid var(--n-flaeche-3)}
  .tag-kopf.heute{color:var(--marke-beere-dunkel)}
  .plus{margin-left:auto;width:26px;height:26px;border:1px solid var(--n-rand);border-radius:6px;background:#fff;color:var(--n-text-2);font:inherit;font-size:16px;line-height:1;cursor:pointer}
  .plus:hover{border-color:var(--n-muted);color:var(--n-text)}
  .achse{position:sticky;left:0;z-index:3;background:#fff;border-right:1px solid var(--n-flaeche-3)}
  .achse span{position:absolute;right:6px;transform:translateY(-50%);color:var(--n-text-2);font-variant-numeric:tabular-nums}
  .achse span:first-child{transform:none}
  .spalte{position:relative;border-left:1px solid var(--n-flaeche-3);background:repeating-linear-gradient(to bottom,transparent 0 calc(var(--h) - 1px),var(--n-flaeche-3) calc(var(--h) - 1px) var(--h))}
  .spalte.heute{background-color:color-mix(in srgb, var(--marke-beere-tint) 45%, transparent)}
  .spalte.ziel{outline:2px dashed var(--n-muted);outline-offset:-3px}
  .flaeche{position:absolute;inset:0;width:100%;border:0;background:none;cursor:copy;padding:0}
  .b{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;gap:1px;padding:3px 5px;border-radius:6px;border:1px solid var(--n-muted);background:#fff;font:inherit;font-size:var(--fs-xs);line-height:1.25;color:var(--n-text);text-align:left;overflow:hidden;cursor:pointer;z-index:1}
  .b:hover,.b:focus-visible{z-index:2;border-color:var(--marke-beere-dunkel)}
  .b .z{font-weight:600;font-variant-numeric:tabular-nums}
  .b .n2{color:var(--n-text-2)}
  .b.schmal{padding:2px 3px}
  .b.vor{background:var(--marke-beere-tint);border-color:var(--marke-beere)}
  .b.tech{background:var(--n-flaeche-3)}
  .b.reise{border-style:dashed;background:var(--n-flaeche-2)}
  .b.entwurf{border-style:dotted;border-width:2px;background:#fff}
  .b.abgesagt{text-decoration:line-through;color:var(--n-text-2)}
  .b.weiter{border-bottom-style:dashed;border-bottom-left-radius:0;border-bottom-right-radius:0}
  .b.fort{border-top-style:dashed;border-top-left-radius:0;border-top-right-radius:0}
  .b.plan{background:repeating-linear-gradient(135deg,var(--n-flaeche-3) 0 5px,var(--n-flaeche-2) 5px 10px);border-color:var(--n-rand);border-style:solid;color:var(--n-text-2);cursor:default;z-index:0}
  .b.warn{box-shadow:inset 3px 0 0 var(--sig-warnung)}
  .b .wz{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:4px;padding:0 2px}
</style>
