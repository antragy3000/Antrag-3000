<script>
  // Zeitstrahl der Woche (Paket 3b): oben die Tage, an der Seite die Stunden.
  // Jeder Termin ist ein Block in seiner echten Länge; was gleichzeitig
  // läuft, steht nebeneinander. Die Rechnung steckt in plan.zeitstrahl().
  //
  // Bedienung:
  // - Maus: Block anklicken öffnet den Termin; leere Stelle anklicken legt
  //   dort einen an (zur vollen Stunde); Block ziehen verschiebt ihn – zur
  //   Seite auf einen anderen Tag, nach oben/unten auf eine andere Uhrzeit
  //   (Viertelstunden, Dauer bleibt). Beim Ziehen zeigt ein gestrichelter
  //   Rahmen mit Uhrzeit, wo der Termin landet.
  // - Mit `neuVonBis` (freiwillig): Über eine leere Stelle ziehen legt einen
  //   Termin in genau dieser Länge an. Ohne legt nur der Klick an. Esc bricht
  //   ab. Tastatur-Ersatz: „+“ bzw. N, die Zeiten stehen im Fenster.
  // - Tastatur: ↑/↓ früher/später am selben Tag, ←/→ zum Nachbartag, Enter
  //   öffnet, N legt am selben Tag an, Alt+←/→ verschiebt um einen Tag,
  //   Alt+↑/↓ um 15 Minuten, Umschalt+Alt+↑/↓ 15 Minuten kürzer/länger.
  // - Länge: Der untere Rand des Blocks, in dem der Termin ENDET (bei
  //   Terminen über Nacht also die Fortsetzung am Folgetag), ist ein Griff.
  //   Ziehen ändert das Ende, der Beginn bleibt (Zeiger-Ereignisse, damit es
  //   auch mit Stift und Finger geht).
  // - Eine Fortsetzung vom Vortag (Termin über Nacht) behält beim Ziehen
  //   ihre Uhrzeit; geändert wird die Zeit am Tag, an dem er beginnt.
  //   „+“ im Tageskopf legt an diesem Tag an (auch für leere Tage).
  import { tick, untrack } from "svelte";
  import * as p from "./plan.js";
  import * as t from "./termine.js";
  import * as k from "./konflikte.js";
  import * as fr from "./fristen.js";
  import * as bu from "./buchungen.js";

  // fristen: Förderfristen aus Antrag 3000 im Tageskopf zeigen (D5-6a).
  // buchungen: Raumbuchungen vom Handy im Tageskopf zeigen (R4, nur ansehen).
  // neuVonBis(s, {von, bis}): Termin durch Ziehen anlegen, s = Spalte wie bei neuAm.
  // kopf: Snippet für eine Zeile über den Tagen, etwa Phasen als Balken. Es liefert
  // Elemente fürs selbe Raster: Spalte 1 = Uhrzeiten, 2 bis 8 = Mo bis So.
  let { daten, start, entwuerfe, abgesagte, fristen = true, buchungen = true, heute, warnungen, beschreibung, fortBeschreibung, artKlasse, oeffnen, neuAm, verschieben, melden, blass = () => false, neuVonBis = null, kopf = null } = $props();

  const H = 40; // Pixel je Stunde
  let z = $derived(p.zeitstrahl(daten, start, { entwuerfe, abgesagte }));
  let liste = $derived(p.zeitZiele(z));
  let gebucht = $derived(buchungen ? bu.gebuchte(daten) : []);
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
  let kopfHoehe = $state(0);

  async function fokus(schluessel) {
    aktiv = schluessel;
    await tick();
    rahmen?.querySelector(`[data-k="${schluessel}"]`)?.focus();
  }

  const oben = (b) => ((b.beginn - z.vonStunde * 60) / 60) * H;
  const hoehe = (b) => Math.max(((b.ende - b.beginn) / 60) * H - 2, 20);
  const zeitZeile = (b) => (b.fortsetzung ? `bis ${b.termin.bis}` : t.zeitText(b.termin).replace(" (+1 Tag)", ""));
  const ortZeile = (termin) => t.raumFinden(daten, termin.raum_id)?.raum.name ?? "";

  async function nachher(id) {
    await tick();
    const neu = p.zeitZiele(z).find((x) => x.termin.id === id && !x.fortsetzung);
    if (neu) fokus(neu.schluessel);
  }
  async function tagVerschieben(b, schritt) {
    const id = b.termin.id;
    const ziel = t.tagPlus(b.termin.datum, schritt);
    if (await verschieben(id, ziel)) nachher(id);
  }
  // Umschalt+Alt+↑/↓: 15 Minuten kürzer/länger.
  async function laengeSchritt(b, schritt) {
    const id = b.termin.id;
    const zeit = p.dauerGeaendert(b.termin, p.endeMinuten(b.termin) + schritt * p.ZEIT_RASTER);
    if (zeit.bis === b.termin.bis) return melden(schritt < 0 ? "Kürzer als 15 Minuten geht nicht." : "Länger geht nicht.");
    if (await verschieben(id, b.termin.datum, undefined, zeit)) nachher(id);
  }
  // Alt+↑/↓: 15 Minuten früher/später.
  async function zeitSchritt(b, schritt) {
    if (b.fortsetzung) return melden("Die Uhrzeit änderst du am Tag, an dem der Termin beginnt.");
    const id = b.termin.id;
    const zeit = p.zeitVerschoben(b.termin, p.beginnMinuten(b.termin) + schritt * p.ZEIT_RASTER);
    if (zeit.von === b.termin.von) return melden(schritt < 0 ? "Früher geht an diesem Tag nicht." : "Später geht an diesem Tag nicht.");
    if (await verschieben(id, b.termin.datum, undefined, zeit)) nachher(id);
  }

  function taste(e, b) {
    const pfeil = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key);
    if (pfeil && e.altKey) {
      e.preventDefault();
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") return tagVerschieben(b, e.key === "ArrowRight" ? 1 : -1);
      if (e.shiftKey) return laengeSchritt(b, e.key === "ArrowDown" ? 1 : -1);
      return zeitSchritt(b, e.key === "ArrowDown" ? 1 : -1);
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
    if (geradeAufgezogen) return;
    const stunde = e.detail === 0 ? null : Math.min(23, z.vonStunde + Math.floor(e.offsetY / H));
    neuAm(s, stunde);
  }

  // ---- Neuer Termin: über eine leere Stelle ziehen ----
  let aufziehen = $state(null); // { s, y, flaeche, los } – los: wirklich gezogen, nicht nur geklickt
  let geradeAufgezogen = false; // der Klick nach dem Loslassen soll nicht noch einen Termin anlegen
  const minutenBei = (y) => z.vonStunde * 60 + (y / H) * 60;
  const zeigerY = (e) => e.clientY - aufziehen.flaeche.getBoundingClientRect().top;
  function leerPacken(e, s) {
    geradeAufgezogen = false;
    if (!neuVonBis || e.button) return;
    aufziehen = { s, y: e.offsetY, flaeche: e.currentTarget, los: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function leerZiehen(e) {
    if (!aufziehen) return;
    const y = zeigerY(e);
    if (!aufziehen.los && Math.abs(y - aufziehen.y) < 5) return; // Zittern beim Klicken ist kein Ziehen
    if (!aufziehen.los) aufziehen = { ...aufziehen, los: true };
    geradeAufgezogen = true;
    vorschau = { s: aufziehen.s, zeit: p.zeitGezogen(minutenBei(aufziehen.y), minutenBei(y)) };
  }
  function leerLoslassen(e) {
    const a = aufziehen, zeit = a?.los && p.zeitGezogen(minutenBei(a.y), minutenBei(zeigerY(e)));
    leerAbbrechen();
    setTimeout(() => (geradeAufgezogen = false), 0);
    if (zeit) neuVonBis(a.s, zeit);
  }
  function leerAbbrechen() {
    if (aufziehen) vorschau = null;
    aufziehen = null;
  }
  function abbruchTaste(e) {
    if (e.key !== "Escape" || !aufziehen) return;
    e.preventDefault();
    leerAbbrechen(); // geradeAufgezogen bleibt an: Loslassen legt nichts an
  }

  // Ziehen auf einen anderen Tag und/oder eine andere Uhrzeit
  // (Tastatur-Ersatz: Alt+←/→ und Alt+↑/↓).
  let ziehen = $state(null); // { b: Block, griff: Pixel vom Blockanfang bis zum Mauszeiger }
  let vorschau = $state(null); // { s, zeit: {von, bis} } – wo der Termin landen würde
  function anfassen(e, b) {
    if (dehnen) return e.preventDefault(); // gerade am Rand gepackt: nicht den ganzen Block ziehen
    ziehen = { b, griff: b.fortsetzung ? 0 : e.clientY - e.currentTarget.getBoundingClientRect().top };
    e.dataTransfer?.setData("text/plain", b.termin.id); // manche Systeme ziehen sonst nicht
  }
  // Beginn aus der Mausposition in der Spalte (abzüglich der Stelle, an der man den Block gepackt hat).
  const zeitBei = (e) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top - ziehen.griff;
    return p.zeitVerschoben(ziehen.b.termin, z.vonStunde * 60 + (y / H) * 60);
  };
  function ueber(e, s) {
    if (!ziehen) return;
    e.preventDefault();
    vorschau = { s, zeit: ziehen.b.fortsetzung ? null : zeitBei(e) };
  }
  function loslassen() {
    ziehen = null;
    vorschau = null;
  }
  async function ablegen(e, s) {
    e.preventDefault();
    if (!ziehen) return;
    const { b } = ziehen;
    const zeit = b.fortsetzung ? undefined : zeitBei(e);
    loslassen();
    if (await verschieben(b.termin.id, b.fortsetzung ? t.tagPlus(z.tage[s], -1) : z.tage[s], undefined, zeit)) nachher(b.termin.id);
  }
  // ---- Länge ändern: unteren Rand ziehen ----
  let dehnen = $state(null); // { b, s, spalte }
  let geradeGedehnt = false; // der Klick nach dem Loslassen soll den Termin nicht öffnen
  // Ende aus der Zeigerhöhe; in der Fortsetzung zählt der Folgetag (+24 h).
  const endeBei = (e) => {
    const y = e.clientY - dehnen.spalte.getBoundingClientRect().top;
    return p.dauerGeaendert(dehnen.b.termin, z.vonStunde * 60 + (y / H) * 60 + (dehnen.b.fortsetzung ? 1440 : 0));
  };
  function randPacken(e, b, s) {
    e.preventDefault();
    e.stopPropagation();
    dehnen = { b, s, spalte: e.currentTarget.closest(".spalte") };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function randZiehen(e) {
    if (!dehnen) return;
    vorschau = { s: dehnen.s, zeit: endeBei(e), fort: dehnen.b.fortsetzung };
  }
  async function randLoslassen(e) {
    if (!dehnen) return;
    const { b } = dehnen;
    const zeit = endeBei(e);
    dehnen = null;
    vorschau = null;
    geradeGedehnt = true;
    setTimeout(() => (geradeGedehnt = false), 0);
    if (zeit.bis !== b.termin.bis && (await verschieben(b.termin.id, b.termin.datum, undefined, zeit))) nachher(b.termin.id);
  }
  function randAbbrechen() {
    dehnen = null;
    vorschau = null;
  }
  const klick = (b) => {
    if (!geradeGedehnt) oeffnen(b.termin.id);
  };

  // Vorschau-Rahmen: Lage und Höhe in Pixeln (über Nacht: bis zum Tagesende;
  // in der Fortsetzung ab 0:00 des Folgetags).
  const vorschauStil = (zeit, fort = false) => {
    const von = fort ? 0 : p.beginnMinuten(zeit);
    let bis = p.beginnMinuten({ von: zeit.bis });
    if (!fort && bis <= von) bis = 24 * 60;
    return `top:${((von - z.vonStunde * 60) / 60) * H}px;height:${Math.max(((bis - von) / 60) * H - 2, 20)}px`;
  };
</script>

<svelte:window onkeydown={abbruchTaste} />

<div class="zs-rahmen" bind:this={rahmen}>
  <div class="zs" style="--h:{H}px;--kopf:{kopf ? kopfHoehe : 0}px;grid-template-columns:{spalten}">
    {#if kopf}<div class="kopfreihe" bind:offsetHeight={kopfHoehe}>{@render kopf()}</div>{/if}
    <div class="ecke" aria-hidden="true"></div>
    {#each z.tage as d, s (d)}
      <div class="tag-kopf" class:heute={d === heute}>
        <span aria-hidden="true">{p.spaltenText(d)}</span><span class="nur-vorleser">{p.tagLang(d)}</span>
        {#if d === heute}<span class="chip">heute</span>{/if}
        <button class="plus" aria-label={`Termin am ${p.tagLang(d)} anlegen`} onclick={() => neuAm(s, null)}>+</button>
        <!-- Förderfristen aus Antrag 3000 (D5-6a): nur Hinweis, kein Termin. -->
        {#if fristen}{#each fr.fristenAm(daten, d) as f (f.id)}<span class="frist">{fr.fristText(f)}</span>{/each}{/if}
        {#each bu.amTag(gebucht, d) as g (g.id)}<span class="gebucht">{bu.zeitText(g)} {bu.raumName(daten, g)}: gebucht von {bu.personName(daten, g)}</span>{/each}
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
        ondragover={(e) => ueber(e, s)}
        ondrop={(e) => ablegen(e, s)}
      >
        <!-- Fläche hinter den Blöcken: Klick legt zur angeklickten Stunde an. Für die Tastatur gibt es „+“ im Tageskopf. -->
        <button class="flaeche" tabindex="-1" aria-hidden="true" aria-label={`Termin am ${p.tagLang(z.tage[s])} anlegen`} onclick={(e) => leerKlick(e, s)} onpointerdown={(e) => leerPacken(e, s)} onpointermove={leerZiehen} onpointerup={leerLoslassen} onpointercancel={leerAbbrechen}></button>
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
            draggable={!blass(b.termin) && !dehnen}
            ondragstart={(e) => anfassen(e, b)}
            ondragend={loslassen}
            onfocus={() => (aktiv = b.schluessel)}
            onclick={() => klick(b)}
            onkeydown={(e) => taste(e, b)}
          >
            <span class="z">{#if w && !b.fortsetzung}<span class="wz" aria-hidden="true" title={k.kurzText(w)}>⚠</span> {/if}{zeitZeile(b)}</span>
            <span class="n1">{b.termin.titel || t.artText(b.termin.art)}</span>
            {#if ortZeile(b.termin)}<span class="n2">{ortZeile(b.termin)}</span>{/if}
            {#if !b.fortsetzung && t.abendspielleitungName(daten, b.termin)}<span class="n2" aria-hidden="true">Leitung: {t.abendspielleitungName(daten, b.termin)}</span>{/if}
            {#if !b.weiter && !blass(b.termin)}
              <!-- Griff zum Länge-Ändern; Tastatur: Umschalt+Alt+↑/↓ -->
              <span
                class="griff"
                aria-hidden="true"
                title="Ziehen ändert das Ende"
                onpointerdown={(e) => randPacken(e, b, s)}
                onpointermove={randZiehen}
                onpointerup={randLoslassen}
                onpointercancel={randAbbrechen}
              ></span>
            {/if}
          </button>
        {/each}
        {#if vorschau?.s === s && vorschau.zeit}
          <div class="vorschau" aria-hidden="true" style={vorschauStil(vorschau.zeit, vorschau.fort)}>{vorschau.zeit.von}–{vorschau.zeit.bis}</div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .zs-rahmen{overflow:auto;max-height:72vh;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius)}
  .zs{display:grid;font-size:var(--fs-xs)}
  .kopfreihe{grid-column:1/-1;display:grid;grid-template-columns:subgrid;position:sticky;top:0;z-index:6;background:#fff}
  .ecke,.tag-kopf{position:sticky;top:var(--kopf);background:#fff;z-index:4;border-bottom:1px solid var(--n-rand)}
  .ecke{left:0;z-index:5}
  .tag-kopf{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 6px;font-weight:600;color:var(--n-text-2);border-left:1px solid var(--n-flaeche-3)}
  .tag-kopf.heute{color:var(--marke-beere-dunkel)}
  .frist{flex-basis:100%;padding:2px 6px;border-left:3px solid var(--marke-tuerkis-knopf);background:var(--marke-tuerkis-tint);color:var(--marke-tuerkis-tief);border-radius:4px;font-size:var(--fs-xs);line-height:1.3;overflow-wrap:anywhere}
  .gebucht{flex-basis:100%;padding:2px 6px;border:1px dashed var(--n-muted);border-left:3px solid var(--n-text-2);background:var(--n-flaeche-2);color:var(--n-text);border-radius:4px;font-size:var(--fs-xs);font-weight:400;line-height:1.3;overflow-wrap:anywhere}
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
  .griff{position:absolute;left:0;right:0;bottom:0;height:8px;cursor:ns-resize;touch-action:none}
  .griff::after{content:"";position:absolute;left:50%;bottom:2px;width:22px;margin-left:-11px;height:3px;border-radius:2px;background:var(--n-muted);opacity:0}
  .b:hover .griff::after,.b:focus-visible .griff::after{opacity:1}
  .vorschau{position:absolute;left:2px;right:2px;box-sizing:border-box;border:2px dashed var(--marke-beere-dunkel);border-radius:6px;background:color-mix(in srgb, var(--marke-beere-tint) 70%, transparent);color:var(--n-text);font-weight:700;font-variant-numeric:tabular-nums;padding:2px 5px;pointer-events:none;z-index:3}
  .b .wz{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:4px;padding:0 2px}
</style>
