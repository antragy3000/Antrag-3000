<script>
  // Ein Zeitplan: Grobplanung (Phasen auf einer Zeitachse) und Feinplanung
  // (Termine einer Woche), diese als Tabelle (Räume × Tage) oder als Zeitstrahl
  // (Tage × Uhrzeit, der Baustein aus Dispo 3000). Hier liegen Knopfzeile, Fenster und alles, was etwas ändert.
  // Warnungen rechnet Dispos konflikte.js über ALLE Termine (ohne Grenzwerte, planung.js); „bewusst so“ steht im Zeitplan.
  // Varianten: ganze Fassungen des Zeitplans (zeitplan.js); man wechselt oben und vergleicht sie nebeneinander.
  import { tick, untrack } from "svelte";
  import Blattleiste from "./Blattleiste.svelte";
  import PhasenBalken from "./PhasenBalken.svelte";
  import PdfFenster from "./PdfFenster.svelte";
  import PhaseFenster from "./PhaseFenster.svelte";
  import TafelHilfe from "./TafelHilfe.svelte";
  import TerminFenster from "./TerminFenster.svelte";
  import VarianteFenster from "./VarianteFenster.svelte";
  import Vergleich from "./Vergleich.svelte";
  import Ueberblick from "./Ueberblick.svelte";
  import Woche from "./Woche.svelte";
  import Zeitstrahl from "../../../dispo-app/src/lib/Zeitstrahl.svelte";
  import Warnungen from "../../../dispo-app/src/lib/Warnungen.svelte";
  import * as k from "../../../dispo-app/src/lib/konflikte.js";
  import * as p from "../../../dispo-app/src/lib/plan.js";
  import * as t from "../../../dispo-app/src/lib/termine.js";
  import { neueId } from "./kennung.js";
  import { datenAus, personenVon, phaseVon, warnungen } from "./planung.js";
  import { heuteTag, tagOk } from "./tage.js";
  import { phasenArt, variantenName, vorschlag } from "./zeitplan.js";

  // eintrag kommt aus offeneTafeln.js: {doc, hin, sicht}; hin = gerade von der Tafel gekommene Phase
  // leute: Personen und Räume des Projekts (leute.js); projekt: sein Name (fürs PDF)
  let { eintrag, leute, name, projekt = "" } = $props();
  const plan = untrack(() => eintrag.doc);
  const heute = heuteTag();
  plan.variante = untrack(() => eintrag.sicht?.variante ?? plan.variante);

  const lesen = () => ({ varianten: plan.varianten(), aktiv: plan.aktiveVariante(), phasen: plan.phasen(), daten: datenAus(plan, leute), tage: plan.vorstellungstage(), zurueck: plan.kannZurueck(), vor: plan.kannVor() });
  let s = $state.raw(untrack(lesen));
  $effect(() => {
    const ab = [plan, leute].map((d) => d.beobachten(() => (s = lesen())));
    return () => ab.forEach((fn) => fn());
  });
  let zahlen = $derived.by(() => {
    const je = new Map();
    for (const x of s.daten.termine) {
      const id = phaseVon(s.phasen, x.art, x.datum)?.id;
      if (id) je.set(id, (je.get(id) ?? 0) + 1);
    }
    return je;
  });

  // ---- Warnungen (Doppelbelegung, Raum doppelt, nicht da) ----
  let warnAlle = $derived(warnungen(s.daten));
  let warnOffen = $derived(k.offene(warnAlle));
  let marken = $derived(k.jeTermin(warnOffen));
  const markeVon = (x) => marken.get(x.id) ?? null;
  let terminNach = $derived(new Map(s.daten.termine.map((x) => [x.id, x])));
  /** Phase -> Anzahl offener Warnungen, die einen ihrer Termine betreffen. */
  let warnZahlen = $derived.by(() => {
    const je = new Map();
    for (const w of warnOffen) {
      const ph = new Set(w.termine.map((id) => terminNach.get(id)).filter(Boolean).map((x) => phaseVon(s.phasen, x.art, x.datum)?.id).filter(Boolean));
      for (const id of ph) je.set(id, (je.get(id) ?? 0) + 1);
    }
    return je;
  });

  let meldung = $state("");
  let meldUhr;
  function melde(text) {
    meldung = text;
    clearTimeout(meldUhr);
    meldUhr = setTimeout(() => (meldung = ""), 5500);
  }

  // ---- Ansicht ----
  const FEIN = [["woche", "Woche"], ["strahl", "Zeitstrahl"]];
  let grob = $state(untrack(() => !!eintrag.hin || (eintrag.sicht?.grob ?? true)));
  let fein = $state(untrack(() => eintrag.sicht?.fein ?? "woche")); // zuletzt gewählte Feinansicht
  let stufe = $state(untrack(() => eintrag.sicht?.stufe ?? null)); // Zoom der Grobplanung
  let vergleich = $state(untrack(() => !eintrag.hin && !!eintrag.sicht?.vergleich)); // Varianten nebeneinander
  let vergleichen = $derived(vergleich && s.varianten.length > 1);
  let wochenText = $state(null);
  let woche = $state(untrack(() => eintrag.sicht?.woche ?? null)); // Montag
  $effect(() => {
    eintrag.sicht = { grob, fein, woche, stufe, variante: s.aktiv, vergleich };
  });
  /** Wo man sinnvoll anfängt: beim nächsten Termin, sonst bei der ersten Probenphase. */
  function startTag() {
    const kommend = s.daten.termine.map((x) => x.datum).filter((d) => d >= heute).sort()[0];
    return kommend ?? s.phasen.find((x) => phasenArt(x.typ).woche)?.von ?? s.phasen[0]?.von ?? heute;
  }
  function zurFeinplanung() {
    woche ??= p.wochenStart(startTag());
    grob = false;
    vergleich = false;
  }
  function zurGrobplanung() {
    grob = true;
    vergleich = false;
  }
  /** In die Feinplanung springen, in die Woche dieses Tages. */
  async function zurWoche(datum) {
    woche = p.wochenStart(datum);
    grob = false;
    vergleich = false;
    await tick();
    wochenText?.focus(); // das Angeklickte gibt es hier nicht mehr
  }
  let wochenIds = $derived(woche ? s.daten.termine.filter((x) => x.datum >= woche && x.datum <= t.tagPlus(woche, 6)).map((x) => x.id) : []);
  let wochenWarnungen = $derived(k.zuTerminen(warnAlle, wochenIds));
  let warnListe = $state(null);
  /** Zur nächsten Woche mit einer offenen Warnung; ist es diese, zur Liste darunter. */
  async function naechsteWarnung() {
    const wochen = [...new Set(warnOffen.flatMap((w) => w.termine.map((id) => terminNach.get(id)?.datum).filter(Boolean)).map(p.wochenStart))].sort();
    if (!wochen.length) return;
    const ziel = grob || !woche ? wochen[0] : (wochen.find((x) => x > woche) ?? wochen[0]);
    if (grob || ziel !== woche) await zurWoche(ziel);
    if (ziel === woche) {
      await tick();
      const kopf = warnListe?.querySelector("h2");
      kopf?.scrollIntoView({ block: "nearest" });
      kopf?.focus();
    }
  }
  function blaettern(tage) {
    const neu = t.tagPlus(woche, tage);
    if (tagOk(neu)) woche = neu;
  }

  let ueberblick = $state(null);
  let tabelle = $state(null);
  $effect(() => {
    const id = untrack(() => eintrag.hin);
    if (!ueberblick || !id) return;
    eintrag.hin = null;
    untrack(() => melde("Als Phase eingetragen."));
    ueberblick.zeigen(id);
  });

  // ---- Varianten ----
  let nummer = $derived(Math.max(0, s.varianten.findIndex((v) => v.id === s.aktiv)));
  let aktivName = $derived(s.varianten.length ? variantenName(s.varianten[nummer], nummer) : "");
  function waehlen(id) {
    plan.variante = id;
    s = lesen();
  }
  async function ansehen(id) {
    waehlen(id);
    zurGrobplanung();
    await tick();
    document.querySelector(`[data-variante="${CSS.escape(id)}"]`)?.focus();
  }
  const varianteAuf = (id) => (fenster = { variante: s.varianten.find((v) => v.id === id) });
  /** Neue Variante; beim ersten Mal bekommt das Bisherige (A) im selben Schritt seinen Namen. */
  function varianteAnlegen({ text, leer, alt }) {
    const erste = !s.varianten.length;
    const id = plan.varianteDazu(text, { leer });
    if (erste && alt) plan.setzen(plan.varianten()[0].id, { text: alt }, true);
    const quelle = erste ? variantenName(plan.varianten()[0], 0) : aktivName;
    zu();
    waehlen(id);
    if (!vergleich) grob = true;
    const i = s.varianten.findIndex((v) => v.id === id);
    melde(`${variantenName(s.varianten[i], i)} angelegt, ${leer ? "noch leer" : `eine Kopie von ${quelle}`}. Was du hier änderst, bleibt in dieser Variante.`);
  }
  function varianteSpeichern(id, felder) {
    plan.setzen(id, felder);
    zu();
    melde("Gespeichert.");
  }
  function varianteWeg(id) {
    const i = s.varianten.findIndex((v) => v.id === id), name = variantenName(s.varianten[i], i);
    plan.varianteLoeschen(id);
    zu();
    if (id === s.aktiv || plan.variante === id) waehlen(null);
    melde(`${name} gelöscht. Strg+Z holt sie zurück.`);
  }

  // ---- Phasen ----
  let hilfe = $state(false);
  let fenster = $state.raw(null); // {phase} | {phaseNeu} | {termin, neu, muster}
  const zu = () => (fenster = null);
  const gewandert = (n) => (n ? ` ${n === 1 ? "1 Termin ist" : `${n} Termine sind`} mitgewandert.` : "");
  /** -> Kennung */
  function phaseMerken(felder, mit) {
    if (fenster.phaseNeu) return plan.anlegen(felder);
    const { id } = fenster.phase, termine = mit ? plan.termineZu(id) : [];
    plan.phaseSetzen(id, felder, termine);
    melde(`Gespeichert.${gewandert(termine.length)}`);
    return id;
  }
  async function phaseSpeichern(felder, _ziel, mit) {
    const neu = !!fenster.phaseNeu, id = phaseMerken(felder, mit);
    if (neu) melde("Phase eingetragen.");
    zu();
    await tick();
    ueberblick?.zeigen(id);
  }
  function phaseWeg(id) {
    const n = zahlen.get(id), i = s.phasen.findIndex((x) => x.id === id), naechste = s.phasen[i + 1] ?? s.phasen[i - 1];
    plan.loeschen(id);
    zu();
    melde(`Phase gelöscht.${n ? ` ${n === 1 ? "Ihr Termin bleibt" : "Ihre Termine bleiben"}.` : ""} Strg+Z holt sie zurück.`);
    ueberblick?.zeigen(naechste?.id);
  }
  /** Phase speichern und gleich eine Serie dafür vorschlagen. */
  function termineDaraus(felder, mit) {
    phaseMerken(felder, mit);
    const art = t.TERMIN_ARTEN.some((a) => a.wert === felder.typ) ? felder.typ : "besprechung";
    const tage = art === "vorstellung" ? [5, 6] : [1, 2, 3, 4, 5];
    const raeume = s.daten.spielstaetten;
    const neu = terminNeu(felder.von, raeume.length === 1 ? raeume[0].id : null, art);
    neu.beteiligte = s.daten.personen.map((x) => ({ typ: "person", person_id: x.id }));
    fenster = { termin: neu, neu: true, muster: { wochentage: tage, bis_datum: felder.bis } };
  }

  // ---- Termine ----
  const aendern = (fn, weiter) => plan.uebernehmen(fn(datenAus(plan, leute)), weiter);
  function terminNeu(datum, raum, art = "probe") {
    const neu = { ...t.neuerTermin(neueId(), datum), raum_id: raum, art };
    return art === "vorstellung" ? { ...neu, von: "19:30", bis: "22:00" } : neu;
  }
  const neuIn = (datum, raum) => (fenster = { termin: terminNeu(datum, raum), neu: true });
  // Zeitstrahl: Tag als Spalte, dazu die angeklickte Stunde (oder null).
  function neuAm(spalte, stunde) {
    const neu = terminNeu(t.tagPlus(woche, spalte), null);
    if (stunde !== null) [neu.von, neu.bis] = [p.stundeText(stunde), p.stundeText((stunde + 2) % 24)];
    fenster = { termin: neu, neu: true };
  }
  // Zeitstrahl: über eine leere Stelle gezogen, zeit = {von, bis}.
  const neuVonBis = (spalte, zeit) => (fenster = { termin: { ...terminNeu(t.tagPlus(woche, spalte), null), ...zeit }, neu: true });
  const phaseAuf = (phase) => (fenster = { phase });
  const oeffnen = (id) => {
    const termin = s.daten.termine.find((x) => x.id === id);
    if (termin) fenster = { termin, neu: false };
  };
  async function terminFertig(text, datum, id) {
    zu();
    melde(text);
    if (grob) return;
    if (id && (datum < woche || datum > t.tagPlus(woche, 6))) woche = p.wochenStart(datum);
    await tick();
    const da = s.daten.termine.find((x) => x.id === id) ?? s.daten.termine.find((x) => x.datum === datum);
    if (id && da) tabelle?.zeigen(da.id);
  }
  /** Termin verschieben; undefined = bleibt, wie es ist. -> true, wenn sich etwas geändert hat */
  async function verschieben(id, datum, raum = undefined, zeit = undefined) {
    const alt = s.daten.termine.find((x) => x.id === id);
    if (!alt || !tagOk(datum)) return false;
    const neu = { ...alt, datum, ...(raum !== undefined ? { raum_id: raum || null } : {}), ...(zeit ?? {}) };
    if (neu.datum === alt.datum && neu.raum_id === alt.raum_id && neu.von === alt.von && neu.bis === alt.bis) return false;
    aendern((d) => t.terminSetzen(d, neu));
    const w = k.zuTerminen(k.offene(warnungen(datenAus(plan, leute))), [id]);
    if (datum < woche || datum > t.tagPlus(woche, 6)) woche = p.wochenStart(datum);
    const ort = t.raumText(s.daten, neu.raum_id);
    melde(`${neu.titel || t.artText(neu.art)}: ${t.tagText(datum)}, ${t.zeitText(neu)}${ort ? `, ${ort}` : neu.raum_id === alt.raum_id ? "" : ", noch kein Raum"}.${w.length ? ` Achtung, Warnung: ${k.kurzText(w)}.` : ""}`);
    await tick();
    return true;
  }
  function terminWeg(id) {
    aendern((d) => t.terminLoeschen(d, id));
    melde("Termin gelöscht. Strg+Z holt ihn zurück.");
  }

  // ---- Anzeige eines Termins ----
  const artKlasse = (a) => (a === "vorstellung" || a === "endprobe" ? "vor" : ["technik", "aufbau", "abbau"].includes(a) ? "tech" : a === "reise" ? "reise" : "");
  const beschreibung = (x) =>
    [x.titel || t.artText(x.art), t.zeitText(x), t.raumText(s.daten, x.raum_id) || "noch kein Raum", t.namenKurz(personenVon(s.daten, x)), x.serie ? "Serie" : "", marken.get(x.id) ? `Warnung: ${k.kurzText(marken.get(x.id))}` : ""].filter(Boolean).join(", ");
  const fortBeschreibung = (x, tag) => `Fortsetzung vom ${p.tagLang(t.tagPlus(tag, -1))}: ${beschreibung(x)}`;

  // ---- Rückgängig und Tastatur ----
  const zurueck = () => plan.zurueck() && melde("Rückgängig gemacht.");
  const vor = () => plan.vor() && melde("Wiederholt.");
  function taste(e) {
    if (e.defaultPrevented || document.querySelector(".schleier") || e.target.closest?.("input,textarea,select")) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      const tun = { z: e.shiftKey ? vor : zurueck, y: vor }[k];
      if (tun) e.preventDefault(), tun();
      return;
    }
    if (k !== "delete" && k !== "backspace") return;
    // data-k = "t:Kennung:…" (Woche) bzw. "z:Kennung:…" (Zeitstrahl)
    const id = e.target.closest?.("[data-k]")?.dataset.k.split(":")[1];
    if (!s.daten.termine.some((x) => x.id === id)) return;
    e.preventDefault();
    terminWeg(id);
  }
</script>

<svelte:window onkeydown={taste} />

<Blattleiste name="Zeitplan bearbeiten" kannZurueck={s.zurueck} kannVor={s.vor} {zurueck} {vor} hilfe={() => (hilfe = true)}>
  {#if vergleichen}
    <!-- Beim Vergleichen wird nichts eingetragen; „Ansehen“ führt in eine Variante. -->
  {:else if grob}
    <button class="knopf-2" onclick={() => neuIn(startTag(), null)}>Termin dazu</button>
    <button class="knopf" onclick={() => (fenster = { phaseNeu: vorschlag("", s.phasen, heute) })}>Phase dazu</button>
  {:else}
    <button class="knopf" onclick={() => neuIn(woche, null)}>Termin dazu</button>
  {/if}
</Blattleiste>
<div class="unterkopf">
  <div class="seg" role="group" aria-label="Planung">
    <button aria-pressed={grob && !vergleichen} onclick={zurGrobplanung}>Grobplanung</button>
    <button aria-pressed={!grob && !vergleichen} onclick={zurFeinplanung}>Feinplanung</button>
    {#if s.varianten.length > 1}<button aria-pressed={vergleichen} onclick={() => (vergleich = true)}>Vergleichen</button>{/if}
  </div>
  {#if s.varianten.length > 1 && !vergleichen}
      <div class="seg" role="group" aria-label="Variante">
        {#each s.varianten as v, i (v.id)}<button data-variante={v.id} aria-pressed={v.id === s.aktiv} onclick={() => waehlen(v.id)}>{variantenName(v, i)}</button>{/each}
      </div>
    <button class="knopf-2 klein" onclick={() => varianteAuf(s.aktiv)}>Variante ändern …</button>
  {/if}
  <button class="knopf-2 klein" onclick={() => (fenster = { varianteNeu: true })}>Variante dazu …</button>
  <button class="knopf-2 klein" onclick={() => (fenster = { pdf: true })}>Als PDF …</button>
  {#if warnOffen.length}
    <button class="warnknopf" onclick={naechsteWarnung}><span aria-hidden="true">⚠</span> {warnOffen.length === 1 ? "1 Warnung" : `${warnOffen.length} Warnungen`}<span class="nur-vorleser">, zur nächsten Woche mit Warnung</span></button>
  {/if}
  {#if grob && !vergleichen && (s.phasen.length || s.tage.length)}
    <div class="seg" role="group" aria-label="Zoom">
      <button aria-label="Gröber" title="Gröber (Strg + Minus)" onclick={() => ueberblick.zoom(1 / 1.5)}>−</button>
      <button aria-label="Feiner" title="Feiner (Strg + Plus)" onclick={() => ueberblick.zoom(1.5)}>+</button>
      <button aria-pressed={stufe === null} onclick={() => ueberblick.alles()}>Alles zeigen</button>
    </div>
  {/if}
  {#if !grob && !vergleichen}
    <div class="seg" role="group" aria-label="Ansicht der Woche">
      {#each FEIN as [wert, text] (wert)}<button aria-pressed={fein === wert} onclick={() => (fein = wert)}>{text}</button>{/each}
    </div>
    <div class="seg" role="group" aria-label="Blättern">
      <button aria-label="Woche zurück" onclick={() => blaettern(-7)}>‹</button>
      <button aria-pressed={woche === p.wochenStart(heute)} onclick={() => (woche = p.wochenStart(heute))}>Heute</button>
      <button aria-label="Woche vor" onclick={() => blaettern(7)}>›</button>
    </div>
    <p class="welche" aria-live="polite" tabindex="-1" bind:this={wochenText}><strong>{p.wochenTitel(woche)}</strong> <span>{p.kwText(woche)}</span></p>
  {/if}
</div>

<div class="platz">
  {#if vergleichen}
    <Vergleich {plan} {leute} stand={s} aktiv={s.aktiv} {ansehen} bearbeiten={varianteAuf} />
  {:else if grob}
    <Ueberblick bind:this={ueberblick} bind:stufe merk={eintrag} {plan} phasen={s.phasen} tage={s.tage} {zahlen} {warnZahlen} {name} {melde} {gewandert} {phaseAuf} {phaseWeg} {zurWoche} />
  {:else if fein === "woche"}
    <div class="rolle">
      <Woche bind:this={tabelle} daten={s.daten} start={woche} phasen={s.phasen} {phaseAuf} {heute} {beschreibung} {fortBeschreibung} {artKlasse} {oeffnen} {neuIn} {verschieben} warnungen={markeVon} />
      <p class="klein">Leere Stelle anklicken legt einen Termin an, Anklicken öffnet ihn, Ziehen verschiebt ihn auf einen anderen Tag oder Raum.</p>
      {@render warnungenDieserWoche()}
    </div>
  {:else}
    <div class="strahl">
      <Zeitstrahl daten={s.daten} start={woche} entwuerfe abgesagte={false} {heute} warnungen={markeVon} {beschreibung} {fortBeschreibung} {artKlasse} {oeffnen} {neuAm} {neuVonBis} {verschieben} melden={melde}>
        {#snippet kopf()}<PhasenBalken phasen={s.phasen} start={woche} oeffnen={phaseAuf} />{/snippet}
      </Zeitstrahl>
      <p class="klein">Über eine leere Stelle ziehen legt einen Termin von Beginn bis Ende an, Anklicken einen von zwei Stunden. Termine lassen sich ebenfalls ziehen, am unteren Rand ändert sich die Länge.</p>
      {@render warnungenDieserWoche()}
    </div>
  {/if}
  <div class="meldung" class:da={meldung} role="status">{meldung}</div>
</div>

{#snippet warnungenDieserWoche()}
  <div bind:this={warnListe}>
    {#if wochenWarnungen.length}<Warnungen daten={s.daten} liste={wochenWarnungen} {aendern} {heute} {oeffnen} ueberschrift="Warnungen dieser Woche" grenzwerte={false} />
    {:else if wochenIds.length}<p class="klein">Keine Warnungen in dieser Woche.</p>{/if}
  </div>
{/snippet}

{#if hilfe}<TafelHilfe art="zeitplan" schliessen={() => (hilfe = false)} />{/if}
{#if fenster?.pdf}
  <PdfFenster {plan} {leute} art={grob || vergleichen ? "ueberblick" : "woche"} woche={grob ? null : woche} projekt={name === "Zeitplan" || !projekt ? projekt || name : `${projekt} – ${name}`} fertig={(pfad) => (zu(), melde(`Als PDF gespeichert: ${pfad}`))} schliessen={zu} />
{:else if fenster?.varianteNeu}
  <VarianteFenster neu={{ aktuell: aktivName, erste: !s.varianten.length }} nummer={Math.max(1, s.varianten.length)} speichern={varianteAnlegen} schliessen={zu} />
{:else if fenster?.variante}
  {@const i = s.varianten.findIndex((v) => v.id === fenster.variante.id)}
  <VarianteFenster variante={fenster.variante} nummer={i} speichern={(felder) => varianteSpeichern(fenster.variante.id, felder)} loeschen={s.varianten.length > 1 ? () => varianteWeg(fenster.variante.id) : null} schliessen={zu} />
{:else if fenster?.phaseNeu}
  <PhaseFenster titel="Phase dazu" knopf="Eintragen" phase={fenster.phaseNeu} speichern={phaseSpeichern} {termineDaraus} schliessen={zu} />
{:else if fenster?.phase}
  <PhaseFenster titel="Phase ändern" phase={fenster.phase} termine={zahlen.get(fenster.phase.id) ?? 0} speichern={phaseSpeichern} {termineDaraus} zurWoche={(datum) => (zu(), zurWoche(datum))} loeschen={() => phaseWeg(fenster.phase.id)} schliessen={zu} />
{:else if fenster?.termin}
  {#key fenster.termin.id}
    <TerminFenster daten={s.daten} termin={fenster.termin} neu={fenster.neu} muster={fenster.muster} {leute} {aendern} fertig={terminFertig} schliessen={zu} />
  {/key}
{/if}

<style>
  .unterkopf{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;padding:10px 18px;background:#f3f7f6;border-bottom:1px solid var(--n-flaeche-3)}
  .seg{display:inline-flex;border:1px solid var(--n-muted);border-radius:var(--radius);overflow:hidden}
  .seg button{border:0;background:#fff;color:var(--n-text-2);font:inherit;font-size:var(--fs-sm);padding:6px 13px;cursor:pointer}
  .seg button+button{border-left:1px solid var(--n-rand)}
  .seg button:hover{background:var(--n-flaeche-2)}
  .seg button:focus-visible{outline-offset:-3px}
  .seg button[aria-pressed="true"]{background:var(--marke-ziegel-tint);color:var(--marke-ziegel-dunkel);font-weight:600}
  .warnknopf{border:1px solid var(--sig-warnung-rand);background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);font:inherit;font-size:var(--fs-sm);font-weight:600;padding:6px 13px;cursor:pointer}
  .warnknopf:hover{border-color:var(--sig-warnung)}
  .unterkopf .klein{padding:6px 13px;font-size:var(--fs-sm)}
  .welche:focus{outline:none}
  .welche{margin:0;font-size:var(--fs-sm)}
  .welche span{color:var(--n-text-2)}
  .platz{flex:1;min-height:0;display:flex;position:relative}
  .rolle{flex:1;min-width:0;overflow:auto;padding:18px;background:#f3f7f6}
  .rolle p,.strahl p{margin:10px 0 0;color:var(--n-text-2)}
  /* Dispos Zeitstrahl in den Farben von Brainstorm; hier ist alles Entwurf, darum zeigt die Füllung die Art. */
  .strahl{--marke-beere:var(--marke-ziegel);--marke-beere-dunkel:var(--marke-ziegel-dunkel);--marke-beere-tint:var(--marke-ziegel-tint);flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;padding:18px;background:#f3f7f6;overflow-y:auto}
  /* Mit Warnungen darunter wird der Zeitstrahl nicht winzig, das Blatt rollt dann. */
  .strahl :global(.zs-rahmen){flex:1 1 0;min-height:360px;max-height:none;border-radius:12px}
  .strahl :global(.b.vor){background:var(--marke-ziegel-tint)}
  .strahl :global(.b.tech),.strahl :global(.b.reise){background:var(--n-flaeche-2)}
</style>
