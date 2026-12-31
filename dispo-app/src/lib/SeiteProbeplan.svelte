<script>
  // Seite "Probeplan" (PP2b): den Ablauf geplanter Proben in Blöcken planen.
  // Zwei Ansichten (Nutzer 11.12.2026, PP-F1 c):
  //   „Produktion & Woche“ – links die Proben einer Produktion in einer Woche,
  //                           rechts der Ablauf der gewählten Probe.
  //   „Tag – ganzes Haus“   – alle Proben eines Tages als Karten, darunter der
  //                           Ablauf der gewählten Probe.
  // Die Rechenlogik (Abruf, Hinweise, Prüfen, Speichern) steht in probeplan.js.
  // Gespeichert wird erst mit „Speichern“ – bis dahin ist alles ein Entwurf
  // auf dem Bildschirm. Strg+Z macht ein Speichern rückgängig (wie überall).
  // Geht man woanders hin, merkt sich probeplanMerker.js Ansicht und
  // ungespeicherten Ablauf (nur im Arbeitsspeicher, beim Sperren weg).
  import { tick, untrack } from "svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as pl from "./plan.js";
  import * as pp from "./probeplan.js";
  import * as bst from "./bausteine.js";
  import * as vs from "./vorschlaege.js";
  import * as pm from "./probeplanMerker.js";
  import { datumDeutsch } from "./bestand.js";
  import TerminFenster from "./TerminFenster.svelte";
  import ProbeplanUebernehmen from "./ProbeplanUebernehmen.svelte";
  import DispoPdfFenster from "./DispoPdfFenster.svelte";

  let { daten, aendern, heute, org = null } = $props();
  // Die Organisation EINMAL festhalten: Beim Wechsel zu einer anderen baut
  // App.svelte die Seite neu – dieser Merker gehört zu dieser hier.
  const meineOrg = untrack(() => org);
  const frueher = pm.holen(meineOrg);

  // ---- Ansicht und Auswahl ------------------------------------------------
  let modus = $state(frueher?.modus ?? "woche");
  let start = $state(frueher?.start ?? pl.wochenStart(heute));
  let tag = $state(frueher?.tag ?? heute);
  // Vorschlag: die Produktion mit der nächsten Probe ab heute, sonst die erste.
  const startProduktion = () => {
    const naechste = t.sortiert(daten.termine.filter((x) => pp.istProbe(x) && x.datum >= heute && x.produktion_id))[0];
    return naechste?.produktion_id ?? pp.produktionenZurWahl(daten)[0]?.id ?? "";
  };
  let produktionId = $state(frueher?.produktionId ?? startProduktion());
  let produktionen = $derived(pp.produktionenZurWahl(daten));
  let proben = $derived(
    modus === "woche"
      ? pp.probenIm(daten, { von: start, bis: t.tagPlus(start, 6), produktionId: produktionId || null })
      : pp.probenIm(daten, { von: tag, bis: tag }),
  );

  let gewaehltId = $state(frueher?.gewaehltId ?? null);
  let termin = $derived(daten.termine.find((x) => x.id === gewaehltId) ?? null);
  // Steht die gewählte Probe nicht mehr in der Liste (andere Woche …), zeigt
  // die Ansicht die erste Probe der Liste.
  $effect(() => {
    if (wechselZiel) return;
    if (!proben.some((x) => x.id === gewaehltId)) waehlen(proben[0]?.id ?? null, true);
  });

  // ---- Entwurf des Ablaufs --------------------------------------------------
  let entwurf = $state(null);
  let ff = $state({});
  let meldung = $state("");
  let wechselZiel = $state(null); // {aktion} – wartet auf „Speichern/Verwerfen“
  let offenTermin = $state(null); // Terminfenster
  let uebernehmenOffen = $state(false); // Fenster „Ablauf übernehmen“
  let pdfOffen = $state(null); // Fenster „Probeplan als PDF / verschicken“ (PP4): { start, produktionId }
  let pdfMeldung = $state("");
  let pdfHinweis = $state(false); // „erst speichern“ – verschwindet, sobald gespeichert/verworfen ist

  // Zeitpunkt (ISO, Weltzeit) -> Datum, wie es hier auf der Uhr steht.
  const tagLokal = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const kopie = (x) => JSON.parse(JSON.stringify(x));
  const gespeichert = (id) => pp.probeplanFinden(daten, id);
  function entwurfVon(id) {
    const tr = daten.termine.find((x) => x.id === id);
    if (!tr) return null;
    const x = kopie(gespeichert(id) ?? pp.leerProbeplan(b.neueId(), tr));
    x.ganz ??= []; // Pläne von vor „die ganze Probe da“
    return x;
  }
  const blockJson = (plan) => JSON.stringify([plan?.ganz ?? [], plan?.bloecke ?? []]);
  // Ungespeichert? Verglichen werden „ganze Probe“ und Blöcke.
  let gespeichertJson = $derived(termin ? blockJson(gespeichert(termin.id)) : blockJson(null));
  let geaendert = $derived(!!entwurf && !!termin && blockJson(entwurf) !== gespeichertJson);
  // basis = gespeicherter Stand, aus dem der Entwurf geladen wurde.
  let basis = $state(blockJson(null));
  function laden(id) {
    entwurf = id ? entwurfVon(id) : null;
    basis = blockJson(id ? gespeichert(id) : null);
    ff = {};
  }
  // Ändert sich der gespeicherte Ablauf von außen (Strg+Z, Team-Abgleich),
  // lädt ein unveränderter Entwurf neu. Wer gerade etwas tippt, behält es.
  $effect(() => {
    const g = gespeichertJson;
    untrack(() => {
      if (!entwurf || g === basis) return;
      const sauber = blockJson(entwurf) === basis;
      basis = g;
      if (sauber) {
        entwurf = entwurfVon(gewaehltId);
        meldung = "Der gespeicherte Ablauf hat sich geändert (z. B. mit Strg+Z) – neu geladen.";
      }
    });
  });

  function waehlen(id, still = false) {
    if (!still && geaendert && id !== gewaehltId) {
      wechselZiel = { aktion: () => waehlen(id, true) };
      return;
    }
    gewaehltId = id;
    laden(id);
    meldung = "";
  }
  // Eine bestimmte Probe zeigen (Sprung aus dem Terminfenster).
  function zuTermin(tr) {
    modus = "woche";
    produktionId = tr.produktion_id ?? "";
    start = pl.wochenStart(tr.datum);
    gewaehltId = tr.id;
    laden(tr.id);
    meldung = "";
  }
  // Woche/Tag/Produktion wechseln: erst fragen, wenn etwas ungespeichert ist.
  function umschalten(aktion) {
    if (geaendert) wechselZiel = { aktion };
    else aktion();
  }
  async function wechselEntscheiden(wie) {
    const z = wechselZiel;
    if (wie === "bleiben") return (wechselZiel = null);
    if (wie === "speichern" && !(await speichern())) return (wechselZiel = null);
    wechselZiel = null;
    laden(gewaehltId); // verworfen bzw. gespeichert
    z.aktion();
  }

  // ---- Blöcke bearbeiten --------------------------------------------------------
  async function blockNeu(art) {
    const blk = pp.neuerBlock(b.neueId(), termin, entwurf, art);
    entwurf.bloecke.push(blk);
    await tick();
    document.getElementById(`pp-von-${blk.id}`)?.focus();
  }
  function blockEntfernen(i) {
    const [weg] = entwurf.bloecke.splice(i, 1);
    meldung = `${weg.art === "pause" ? "Pause" : "Block"} ${pp.blockZeit(weg)} entfernt (noch nicht gespeichert).`;
  }
  const szenenVon = () => pp.szenenVon(daten, termin?.produktion_id);
  const szeneName = (id) => pp.szeneName(daten, termin?.produktion_id, id);
  function szeneDazu(blk, id) {
    if (id && !blk.szenen.includes(id)) blk.szenen = [...blk.szenen, id];
  }
  const werAuswahl = (liste) => t.beteiligteAuswahl(daten, termin?.produktion_id, liste);
  function werDazu(blk, schluessel) {
    const o = werAuswahl(blk.beteiligte).flatMap((g) => g.optionen).find((x) => x.schluessel === schluessel);
    if (o) blk.beteiligte = [...blk.beteiligte, o.eintrag];
  }
  const blockLeute = (blk) => pp.blockPersonen(daten, termin, blk);
  // „Die ganze Probe da“ (Nutzer 12.12.2026) – gleiche Auswahl wie bei Blöcken.
  function ganzDazu(schluessel) {
    const o = werAuswahl(entwurf.ganz).flatMap((g) => g.optionen).find((x) => x.schluessel === schluessel);
    if (o) entwurf.ganz = [...entwurf.ganz, o.eintrag];
  }
  let ganzLeute = $derived(entwurf ? pp.ganzPersonen(daten, entwurf) : { personen: [], offen: [] });

  // Live gerechnet aus dem Entwurf (auch vor dem Speichern).
  let pruefung = $derived(entwurf && termin ? pp.probeplanPruefen(entwurf, daten, termin) : null);
  let abruf = $derived(pruefung ? pp.abruf(daten, termin, pruefung.wert) : { personen: [], ohne: [] });
  let hinweise = $derived(pruefung ? pp.hinweise(daten, termin, pruefung.wert) : []);
  let versatz = $derived(termin && gespeichert(termin.id) ? pp.versatz(termin, gespeichert(termin.id)) : null);
  // Läuft für diese Probe „Zusagen einholen“? Dann gelten Dazugekommene dort als „nicht gefragt“.
  let zusagenLaufen = $derived(!!termin && (() => {
    const v = vs.zuTermin(daten, termin.id);
    return !!v && vs.laeuft(vs.zustand(daten, v, heute));
  })());

  // Balken: wo liegt der Abruf innerhalb der Probe?
  function balken(x) {
    const ts = t.zeitspanne(termin);
    const s = pp.blockSpanne(termin, { von: x.von, bis: x.bis });
    const lang = ts.ende - ts.beginn || 1;
    const links = Math.max(0, Math.min(100, ((s.beginn - ts.beginn) / lang) * 100));
    return { links, breite: Math.max(2, Math.min(100 - links, ((s.ende - s.beginn) / lang) * 100)) };
  }

  async function speichern() {
    const { fehler, wert } = pp.probeplanPruefen(entwurf, daten, termin);
    ff = fehler;
    if (Object.keys(fehler).length) {
      meldung = "Bitte die markierten Blöcke prüfen.";
      return false;
    }
    let dazu = [];
    try {
      await aendern((d) => {
        const r = pp.speichern(d, wert, new Date().toISOString());
        dazu = r.dazu;
        return r.daten;
      });
    } catch (e) {
      meldung = e?.message ?? String(e);
      return false;
    }
    laden(termin.id);
    meldung = `Gespeichert.${dazu.length ? ` Zur Probe dazugenommen: ${dazu.map((p) => p.rufname).join(", ")}.` : ""}`;
    return true;
  }
  function verwerfen() {
    laden(termin.id);
    meldung = "Änderungen verworfen.";
  }
  async function mitverschieben() {
    const n = versatz;
    entwurf = { ...pp.verschieben(entwurf, n), probe_von: termin.von };
    if (await speichern()) meldung = `Alle Blöcke um ${Math.abs(n)} Minuten ${n > 0 ? "nach hinten" : "nach vorn"} verschoben. ${meldung}`;
  }
  // Die Blöcke stimmen noch (z. B. beginnt die Probe nur früher): Speichern
  // merkt sich den neuen Beginn, der Hinweis verschwindet.
  async function zeitenLassen() {
    if (await speichern()) meldung = "Die Blöcke bleiben bei ihren Zeiten.";
  }
  async function ablaufLoeschen() {
    try {
      await aendern((d) => pp.entfernen(d, termin.id));
    } catch (e) {
      meldung = e?.message ?? String(e);
      return;
    }
    laden(termin.id);
    meldung = "Ablauf gelöscht. Mit Strg+Z holst du ihn zurück.";
  }

  // ---- Freigeben für Mitwirkende (PP7) ---------------------------------------------
  // Einmal freigeben, danach gehen Änderungen beim Speichern automatisch mit
  // (Nutzer 11.12.2026). Freigegeben wird immer der GESPEICHERTE Ablauf –
  // Ungespeichertes speichert der Knopf zuerst.
  let gespeicherterPlan = $derived(termin ? gespeichert(termin.id) : null);
  let freigegeben = $derived(gespeicherterPlan?.freigegeben_am ?? null);
  async function freigabe(an) {
    if (an && geaendert && !(await speichern())) return;
    const id = termin.id;
    try {
      await aendern((d) => pp.freigabeSetzen(d, id, an, new Date().toISOString()));
    } catch (e) {
      meldung = e?.message ?? String(e);
      return;
    }
    if (!geaendert) laden(id);
    meldung = an ? "Ablauf freigegeben." : "Freigabe zurückgezogen. Die Mitwirkenden sehen nur noch die Probe, ohne Ablauf.";
    // Der gedrückte Knopf verschwindet – der Tastatur-Fokus soll nicht verloren gehen.
    await tick();
    document.getElementById("pp-freigabe")?.focus();
  }
  // Was sehen die Mitwirkenden gerade? Ein Satz je Lage.
  let freigabeText = $derived.by(() => {
    if (!termin) return "";
    if (!freigegeben) return "Noch nicht freigegeben. Nach der Freigabe sieht jede Person am Handy ihre eigenen Blöcke und wann sie da sein muss – nie die der anderen.";
    const seit = `Freigegeben am ${datumDeutsch(tagLokal(freigegeben))}.`;
    if (termin.status === "abgesagt") return `${seit} Die Probe ist abgesagt – den Ablauf sieht niemand.`;
    if (termin.status !== "fest") return `${seit} Sichtbar wird der Ablauf, sobald die Probe „fest“ ist.`;
    if (!pp.freigabeMoeglich(gespeicherterPlan)) return `${seit} Ohne Block sehen die Mitwirkenden nur die Probe.`;
    if (versatz) return `${seit} Die Probe wurde verschoben: Bis du die Blöcke angepasst hast, sehen die Mitwirkenden nur die Probe ohne Ablauf.`;
    return `${seit} Änderungen gehen beim Speichern automatisch mit.`;
  });

  // ---- Woche / Tag blättern ----------------------------------------------------------
  const wocheUm = (n) => umschalten(() => (start = t.tagPlus(start, 7 * n)));
  const tagUm = (n) => umschalten(() => (tag = t.tagPlus(tag, n)));
  const zuModus = (m) => umschalten(() => (modus = m));
  const produktionTitel = (id) => daten.produktionen.find((p) => p.id === id)?.titel ?? "ohne Produktion";
  const wer = (x) => t.namenKurz(t.beteiligteAufloesen(daten, x.beteiligte).personen);

  // ---- Übernehmen ---------------------------------------------------------------------
  function uebernommen(neu, text) {
    entwurf = { ...neu, ganz: neu.ganz ?? [] };
    ff = {};
    meldung = text;
  }

  // ---- Zurückkommen: Ansicht und ungespeicherten Ablauf wiederherstellen ----------------
  if (gewaehltId) {
    if (frueher?.entwurf && frueher.entwurf.termin_id === gewaehltId && daten.termine.some((x) => x.id === gewaehltId)) {
      entwurf = frueher.entwurf;
      basis = frueher.basis;
      meldung = "Dein ungespeicherter Ablauf ist noch da – bitte speichern oder verwerfen.";
    } else laden(gewaehltId);
  }
  {
    const ziel = frueher?.wunsch ? daten.termine.find((x) => x.id === frueher.wunsch) : null;
    if (ziel && ziel.id === gewaehltId) {
      modus = "woche";
      produktionId = ziel.produktion_id ?? "";
      start = pl.wochenStart(ziel.datum);
    } else if (ziel && geaendert) wechselZiel = { aktion: () => zuTermin(ziel) };
    else if (ziel) zuTermin(ziel);
  }
  // Laufend merken, solange die Seite offen ist (nicht erst beim Schließen:
  // Dann zeigen daten schon auf die neue Organisation oder sind weg).
  // PDF / verschicken (PP4): Das Blatt zeigt die GESPEICHERTEN Abläufe.
  // Liegt hier noch etwas Ungespeichertes, käme sonst still der alte Stand
  // aufs Blatt – darum erst speichern oder verwerfen.
  function pdfOeffnen() {
    pdfMeldung = "";
    pdfHinweis = geaendert;
    if (geaendert) return;
    pdfOffen = modus === "woche" ? { start, produktionId: produktionId || null } : { start: pl.wochenStart(tag), produktionId: null };
  }

  $effect(() => {
    const z = { modus, start, tag, produktionId, gewaehltId, entwurf: geaendert ? $state.snapshot(entwurf) : null, basis };
    pm.merken(meineOrg, z);
  });
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Probeplan</h1>
  <div class="umschalter" role="group" aria-label="Ansicht">
    <button type="button" aria-pressed={modus === "woche"} onclick={() => zuModus("woche")}>Produktion &amp; Woche</button>
    <button type="button" aria-pressed={modus === "tag"} onclick={() => zuModus("tag")}>Tag – ganzes Haus</button>
  </div>
</div>

<div class="leiste">
  {#if modus === "woche"}
    <label for="pp-prod" class="nur-vorleser">Produktion</label>
    <select id="pp-prod" class="eingabe auswahl" value={produktionId} onchange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = produktionId; umschalten(() => (produktionId = v)); }}>
      {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
    </select>
    <div class="blaettern">
      <button type="button" class="symbolknopf" aria-label="Vorige Woche" onclick={() => wocheUm(-1)}>◀</button>
      <span class="zeitraum" aria-live="polite">{pl.kwText(start)}</span>
      <button type="button" class="symbolknopf" aria-label="Nächste Woche" onclick={() => wocheUm(1)}>▶</button>
      {#if start !== pl.wochenStart(heute)}<button type="button" class="textknopf" onclick={() => umschalten(() => (start = pl.wochenStart(heute)))}>diese Woche</button>{/if}
    </div>
  {:else}
    <div class="blaettern">
      <button type="button" class="symbolknopf" aria-label="Voriger Tag" onclick={() => tagUm(-1)}>◀</button>
      <span class="zeitraum" aria-live="polite">{pl.tagLang(tag)}</span>
      <button type="button" class="symbolknopf" aria-label="Nächster Tag" onclick={() => tagUm(1)}>▶</button>
      {#if tag !== heute}<button type="button" class="textknopf" onclick={() => umschalten(() => (tag = heute))}>heute</button>{/if}
    </div>
  {/if}
  <span class="platz"></span>
  <button type="button" class="knopf-2" onclick={pdfOeffnen}>PDF / verschicken …</button>
</div>
{#if pdfHinweis && geaendert}
  <p class="hinweis" role="status">Bitte den Ablauf erst speichern oder verwerfen – aufs Blatt kommen nur gespeicherte Abläufe.</p>
{:else if pdfMeldung}
  <p class="erfolg" role="status">{pdfMeldung}</p>
{/if}

{#if wechselZiel}
  <div class="fehler wechsel" role="alert">
    <span>Der Ablauf dieser Probe hat ungespeicherte Änderungen.</span>
    <button type="button" class="knopf" onclick={() => wechselEntscheiden("speichern")}>Speichern und weiter</button>
    <button type="button" class="knopf-2" onclick={() => wechselEntscheiden("verwerfen")}>Verwerfen</button>
    <button type="button" class="knopf-2" onclick={() => wechselEntscheiden("bleiben")}>Hierbleiben</button>
  </div>
{/if}

{#if modus === "woche" && !produktionen.length}
  <div class="leer"><p>Noch keine Produktion. Lege unter „Bestand › Produktionen“ eine an – mit Szenen im Reiter „Szenen“.</p></div>
{:else if !proben.length}
  <div class="leer"><p>{modus === "woche" ? `In dieser Woche hat „${produktionTitel(produktionId)}“ keine Proben.` : "An diesem Tag gibt es keine Proben."} Proben legst du unter „Woche“ oder „Termine“ an (Art „Probe“ oder „Endprobe“).</p></div>
{:else}
  <div class={modus === "woche" ? "zwei-spalten" : ""}>
    {#if modus === "woche"}
      <ul class="proben" aria-label="Proben der Woche">
        {#each proben as x (x.id)}
          {@const plan = pp.probeplanFinden(daten, x.id)}
          <li>
            <button type="button" class="probe" class:an={x.id === gewaehltId} class:abgesagt={x.status === "abgesagt"} aria-current={x.id === gewaehltId ? "true" : undefined} onclick={() => waehlen(x.id)}>
              <b>{t.tagText(x.datum)} · {t.zeitText(x)}</b>
              <span>{t.artText(x.art)} · {t.statusText(x.status)}{#if t.raumText(daten, x.raum_id)}&nbsp;· {t.raumText(daten, x.raum_id)}{/if}</span>
              <span class="leise-text">{pp.planKurz(plan)}{pp.FREIGABE_SICHTBAR && plan?.freigegeben_am ? " · freigegeben" : ""}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <ul class="karten" aria-label="Proben an diesem Tag">
        {#each proben as x (x.id)}
          {@const plan = pp.probeplanFinden(daten, x.id)}
          <li class="karte" class:an={x.id === gewaehltId}>
            <h2>{produktionTitel(x.produktion_id)}</h2>
            <p class="leise-text">{t.artText(x.art)} · {t.zeitText(x)}{#if t.raumText(daten, x.raum_id)}&nbsp;· {t.raumText(daten, x.raum_id)}{/if}{x.status !== "fest" ? ` · ${t.statusText(x.status)}` : ""}</p>
            {#if plan?.ganz?.length}<p class="ganz-kurz"><b>Ganze Probe:</b> {t.namenKurz(pp.ganzPersonen(daten, plan).personen, 4)}</p>{/if}
            {#if plan?.bloecke.length}
              <ul class="mini">
                {#each plan.bloecke as blk (blk.id)}
                  <li class:pause={blk.art === "pause"}><span class="zeit">{blk.von}</span> {blk.art === "pause" ? "Pause" : [blk.szenen.map((id) => pp.szeneName(daten, x.produktion_id, id)).join(", "), blk.inhalt].filter(Boolean).join(" – ")}{#if blk.art !== "pause"}<span class="leise-text">&nbsp;· {t.namenKurz(pp.blockPersonen(daten, x, blk).personen, 3)}</span>{/if}</li>
                {/each}
              </ul>
            {:else if !plan?.ganz?.length}<p class="leise-text">Noch kein Ablauf.</p>{/if}
            <button type="button" class="knopf-2 klein-knopf" aria-current={x.id === gewaehltId ? "true" : undefined} onclick={() => waehlen(x.id)}>{x.id === gewaehltId ? "wird unten bearbeitet" : plan ? "Ablauf bearbeiten" : "Ablauf planen"}</button>
          </li>
        {/each}
      </ul>
    {/if}

    {#if termin && entwurf}
      <section class="editor" aria-labelledby="pp-titel">
        <h2 id="pp-titel">{t.tagText(termin.datum)} · {t.artText(termin.art)} · {t.zeitText(termin)}{#if modus === "tag"}&nbsp;· {produktionTitel(termin.produktion_id)}{/if}</h2>
        <p class="meta">
          {[t.raumText(daten, termin.raum_id), t.statusText(termin.status)].filter(Boolean).join(" · ")} · Beteiligte: {wer(termin) || "noch niemand"} ·
          <button type="button" class="textknopf" onclick={() => (offenTermin = termin)}>Termin öffnen</button>
        </p>
        {#if termin.status === "abgesagt"}<p class="hinweis">Diese Probe ist abgesagt.</p>{/if}
        {#if versatz}
          <div class="hinweis zeile">
            <span>Die Probe beginnt jetzt um {termin.von} statt um {gespeichert(termin.id).probe_von}.</span>
            <button type="button" class="knopf-2 klein-knopf" onclick={mitverschieben}>Blöcke mitverschieben ({versatz > 0 ? "+" : "−"}{Math.abs(versatz)} Min.)</button>
            <button type="button" class="knopf-2 klein-knopf" onclick={zeitenLassen}>Zeiten so lassen</button>
          </div>
        {/if}

        <div class="ganz" role="group" aria-labelledby="pp-ganz-l">
          <span class="b-label" id="pp-ganz-l">Die ganze Probe da</span>
          <span class="chips">
            {#each entwurf.ganz as e (t.beteiligtSchluessel(e))}
              <span class="chip">{t.beteiligtText(daten, e)}<button type="button" class="chip-x" aria-label={`${t.beteiligtText(daten, e)} aus „die ganze Probe da“ entfernen`} onclick={() => (entwurf.ganz = entwurf.ganz.filter((x) => t.beteiligtSchluessel(x) !== t.beteiligtSchluessel(e)))}>✕</button></span>
            {/each}
            <select class="eingabe dazu" aria-label="Die ganze Probe da: hinzufügen" value="" onchange={(e) => { ganzDazu(e.currentTarget.value); e.currentTarget.value = ""; }}>
              <option value="">+ z. B. Regie, Inspizienz …</option>
              {#each werAuswahl(entwurf.ganz) as g (g.gruppe)}
                <optgroup label={g.gruppe}>{#each g.optionen as o (o.schluessel)}<option value={o.schluessel}>{o.text}</option>{/each}</optgroup>
              {/each}
            </select>
          </span>
          <p class="b-leute">{ganzLeute.personen.length ? `Von ${termin.von} bis ${termin.bis}: ${ganzLeute.personen.map((p) => p.rufname).join(", ")}` : "Wer die ganze Zeit dabei ist (Regie, Assistenz, Inspizienz …) – unabhängig von den Blöcken."}{#if ganzLeute.offen.length}<span class="leise-text">&nbsp;· offen: {ganzLeute.offen.join(", ")}</span>{/if}</p>
        </div>

        {#if !entwurf.bloecke.length}
          <p class="leise-text">Noch kein Ablauf. Teile die Probe in Blöcke: z. B. Warm-up, Szene 3, Pause, Szene 5 – oder übernimm den Ablauf einer anderen Probe. {#if !szenenVon().length}Szenen legst du in der Produktion im Reiter „Szenen“ an.{/if}</p>
        {/if}
        <ol class="bloecke">
          {#each entwurf.bloecke as blk, i (blk.id)}
            {@const nr = `${blk.art === "pause" ? "Pause" : "Block"} ${i + 1}`}
            {@const leute = blockLeute(blk)}
            <li class="block" class:pause={blk.art === "pause"} aria-label={nr}>
              <div class="b-zeile">
                <span class="b-zeit">
                  <input id="pp-von-{blk.id}" type="time" bind:value={blk.von} aria-label={`${nr}: Beginn`} aria-invalid={!!ff[`block-${blk.id}`]} aria-describedby={ff[`block-${blk.id}`] ? `pp-f-${blk.id}` : undefined} />
                  <span aria-hidden="true">–</span>
                  <input type="time" bind:value={blk.bis} aria-label={`${nr}: Ende`} aria-invalid={!!ff[`block-${blk.id}`]} aria-describedby={ff[`block-${blk.id}`] ? `pp-f-${blk.id}` : undefined} />
                </span>
                {#if blk.art === "pause"}
                  <span class="b-pause">Pause <span class="leise-text">(für alle)</span></span>
                {:else}
                  <input class="eingabe b-inhalt" bind:value={blk.inhalt} aria-label={`${nr}: Inhalt`} placeholder="Inhalt, z. B. Szene stellen" maxlength={pp.INHALT_MAX} autocomplete="off" />
                {/if}
                <button type="button" class="symbolknopf" aria-label={`${nr} ${pp.blockZeit(blk)} entfernen`} onclick={() => blockEntfernen(i)}>✕</button>
              </div>
              {#if blk.art !== "pause"}
                <div class="b-zeile">
                  <span class="b-label">Szenen</span>
                  <span class="chips">
                    {#each blk.szenen as id (id)}
                      <span class="chip sz">{szeneName(id)}<button type="button" class="chip-x" aria-label={`Szene ${szeneName(id)} aus ${nr} entfernen`} onclick={() => (blk.szenen = blk.szenen.filter((x) => x !== id))}>✕</button></span>
                    {/each}
                    {#if szenenVon().some((s) => !blk.szenen.includes(s.id))}
                      <select class="eingabe dazu" aria-label={`${nr}: Szene hinzufügen`} value="" onchange={(e) => { szeneDazu(blk, e.currentTarget.value); e.currentTarget.value = ""; }}>
                        <option value="">+ Szene …</option>
                        {#each szenenVon().filter((s) => !blk.szenen.includes(s.id)) as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
                      </select>
                    {/if}
                  </span>
                </div>
                <div class="b-zeile">
                  <span class="b-label">Wer</span>
                  <span class="chips">
                    {#each blk.beteiligte as e (t.beteiligtSchluessel(e))}
                      <span class="chip">{t.beteiligtText(daten, e)}<button type="button" class="chip-x" aria-label={`${t.beteiligtText(daten, e)} aus ${nr} entfernen`} onclick={() => (blk.beteiligte = blk.beteiligte.filter((x) => t.beteiligtSchluessel(x) !== t.beteiligtSchluessel(e)))}>✕</button></span>
                    {/each}
                    <select class="eingabe dazu" aria-label={`${nr}: Beteiligte hinzufügen`} value="" onchange={(e) => { werDazu(blk, e.currentTarget.value); e.currentTarget.value = ""; }}>
                      <option value="">+ Person, Gruppe, Abteilung …</option>
                      {#each werAuswahl(blk.beteiligte) as g (g.gruppe)}
                        <optgroup label={g.gruppe}>{#each g.optionen as o (o.schluessel)}<option value={o.schluessel}>{o.text}</option>{/each}</optgroup>
                      {/each}
                    </select>
                  </span>
                </div>
                <p class="b-leute">{leute.personen.length ? `Damit dabei: ${leute.personen.map((p) => p.rufname).join(", ")}` : "Noch niemand in diesem Block."}{#if leute.offen.length}<span class="leise-text">&nbsp;· offen: {leute.offen.join(", ")}</span>{/if}</p>
              {/if}
              <div class="b-zeile">
                <label class="b-label" for="pp-h-{blk.id}">Hinweis</label>
                <input id="pp-h-{blk.id}" class="eingabe b-klein" bind:value={blk.hinweis} placeholder="für Mitwirkende, z. B. mit Kostüm" maxlength={pp.HINWEIS_MAX} autocomplete="off" />
                <label class="b-label" for="pp-n-{blk.id}">Notiz</label>
                <input id="pp-n-{blk.id}" class="eingabe b-klein" bind:value={blk.notiz} placeholder="intern, bleibt auf diesem Rechner" maxlength={pp.NOTIZ_MAX} autocomplete="off" />
              </div>
              {#if ff[`block-${blk.id}`]}<p class="fehlertext" id="pp-f-{blk.id}">{ff[`block-${blk.id}`]}</p>{/if}
            </li>
          {/each}
        </ol>
        {#if ff.bloecke}<p class="fehlertext">{ff.bloecke}</p>{/if}

        <div class="knopfzeile">
          <button type="button" class="knopf-2" onclick={() => blockNeu("block")}>+ Block</button>
          <button type="button" class="knopf-2" onclick={() => blockNeu("pause")}>+ Pause</button>
          <button type="button" class="knopf-2" onclick={() => (uebernehmenOffen = true)}>Ablauf übernehmen …</button>
          <span class="platz"></span>
          {#if gespeichert(termin.id)}<button type="button" class="textknopf" onclick={ablaufLoeschen}>Ablauf löschen</button>{/if}
          {#if geaendert}<button type="button" class="knopf-2" onclick={verwerfen}>Verwerfen</button>{/if}
          <button type="button" class="knopf" disabled={!geaendert} onclick={speichern}>Speichern</button>
        </div>
        <p class="meldung" role="status" aria-live="polite">{meldung}{#if geaendert && !meldung}Noch nicht gespeichert.{/if}</p>

        {#if pp.FREIGABE_SICHTBAR && (freigegeben || (bst.sichtbar(daten, "mitwirkende") && pp.freigabeMoeglich(entwurf)))}
          <div class="freigabe" class:frei={!!freigegeben} id="pp-freigabe" tabindex="-1" role="group" aria-labelledby="pp-freigabe-t">
            <div>
              <h3 id="pp-freigabe-t">Für Mitwirkende</h3>
              <p>{freigabeText}</p>
              {#if !pp.ABLAUF_SENDEN}<p class="leise-text">Testversion: Abläufe gehen noch nicht ans Handy – dafür fehlt der Server-Teil.</p>{/if}
            </div>
            {#if freigegeben}
              <button type="button" class="knopf-2" onclick={() => freigabe(false)}>Freigabe zurückziehen</button>
            {:else}
              <button type="button" class="knopf-2" onclick={() => freigabe(true)}>{geaendert ? "Speichern und freigeben" : "Ablauf an Mitwirkende freigeben"}</button>
            {/if}
          </div>
        {/if}

        {#if abruf.personen.length}
          <h3>Anwesenheitszeiten</h3>
          <ul class="abruf">
            {#each abruf.personen as x (x.person.id)}
              {@const bk = balken(x)}
              <li><b>{x.person.rufname}</b> {x.von}–{x.bis} <span class="leise-text">· {x.ganz ? "ganze Probe" : `${x.bloecke.length} ${x.bloecke.length === 1 ? "Block" : "Blöcke"}`}</span>
                <span class="balken" aria-hidden="true"><i style="left:{bk.links}%;width:{bk.breite}%"></i></span></li>
            {/each}
          </ul>
        {/if}
        {#if hinweise.length}
          <div class="hinweise">
            <h3>Hinweise <span class="leise-text">(nur zum Lesen – nichts ist gesperrt)</span></h3>
            <ul>
              {#each hinweise as h, i (i)}<li>{h.text}</li>{/each}
            </ul>
            {#if zusagenLaufen && hinweise.some((h) => h.art === "dazu")}
              <p>Für diese Probe läuft „Zusagen einholen“: Wer jetzt dazukommt, wurde dort noch nicht gefragt.</p>
            {/if}
          </div>
        {/if}
      </section>
    {/if}
  </div>
{/if}

{#if offenTermin}
  <TerminFenster {daten} termin={offenTermin} neu={false} {aendern} schliessen={() => (offenTermin = null)} ablaufLink={false} />
{/if}
{#if uebernehmenOffen && termin}
  <ProbeplanUebernehmen {daten} {termin} ersetzt={!!(entwurf?.bloecke.length || entwurf?.ganz.length)} {uebernommen} schliessen={() => (uebernehmenOffen = false)} />
{/if}

{#if pdfOffen}
  <DispoPdfFenster
    {daten}
    {heute}
    start={pdfOffen.start}
    art="probeplan"
    produktionId={pdfOffen.produktionId}
    schliessen={() => (pdfOffen = null)}
    gespeichert={(pfad, satz) => { pdfOffen = null; pdfMeldung = satz ?? `PDF gespeichert: ${pfad}`; }}
  />
{/if}

<style>
  .umschalter{display:inline-flex;border:1px solid var(--n-muted);border-radius:var(--radius);overflow:hidden}
  .umschalter button{border:0;background:#fff;color:var(--n-text-2);font:inherit;font-size:var(--fs-sm);font-weight:600;padding:7px 12px;cursor:pointer}
  .umschalter button[aria-pressed="true"]{background:var(--marke-beere);color:#fff}
  .leiste{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin:-6px 0 14px}
  .auswahl{width:auto;min-width:200px}
  .blaettern{display:flex;align-items:center;gap:6px}
  .blaettern .symbolknopf{width:34px;height:34px;font-size:13px}
  .blaettern .symbolknopf:hover{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel)}
  .zeitraum{font-weight:600;min-width:12ch}
  .wechsel{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .wechsel span{flex:1 1 240px}
  .zwei-spalten{display:grid;grid-template-columns:250px minmax(0,1fr);gap:16px;align-items:start}
  @media (max-width:900px){.zwei-spalten{grid-template-columns:1fr}}
  ul.proben,ul.karten,ol.bloecke,ul.mini,ul.abruf,.hinweise ul{list-style:none;margin:0;padding:0}
  .probe{display:block;width:100%;text-align:left;border:1px solid var(--n-rand);border-radius:var(--radius);background:#fff;padding:8px 10px;margin-bottom:8px;font:inherit;font-size:var(--fs-sm);color:var(--n-text);cursor:pointer}
  .probe b,.probe span{display:block}
  .probe.an{border-color:var(--marke-beere);box-shadow:inset 3px 0 0 var(--marke-beere);background:var(--marke-beere-tint)}
  .probe.abgesagt b{text-decoration:line-through}
  .leise-text{color:var(--n-text-2);font-size:var(--fs-xs)}
  .karten{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin-bottom:16px}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:12px}
  .karte.an{border-color:var(--marke-beere)}
  .karte h2{font-size:var(--fs-md);margin:0 0 2px}
  .mini{margin:8px 0 10px !important;font-size:var(--fs-sm)}
  .mini li{padding:3px 0;border-top:1px solid var(--n-flaeche-3)}
  .mini li.pause{color:var(--n-text-2);font-style:italic}
  .zeit{font-weight:600;font-variant-numeric:tabular-nums}
  .klein-knopf{padding:5px 10px;font-size:var(--fs-sm)}
  .editor{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px;min-width:0}
  .editor h2{font-size:var(--fs-md);margin:0 0 4px}
  .meta{color:var(--n-text-2);font-size:var(--fs-sm);margin:0 0 12px}
  .hinweis.zeile{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
  .ganz{border:1px solid var(--n-rand);border-left:3px solid var(--marke-beere);border-radius:var(--radius);padding:8px 10px;margin-bottom:10px;display:flex;flex-wrap:wrap;align-items:center;gap:5px 10px}
  .ganz .b-label{min-width:auto}
  .ganz .b-leute{flex-basis:100%}
  .ganz-kurz{margin:6px 0 0;font-size:var(--fs-sm)}
  .block{border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 10px;margin-bottom:8px;display:flex;flex-direction:column;gap:5px}
  .block:focus-within{border-color:var(--marke-beere)}
  .block.pause{background:var(--n-flaeche)}
  .b-zeile{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
  .b-zeit{display:flex;align-items:center;gap:4px}
  .b-zeit input{border:1px solid var(--n-muted);border-radius:var(--radius);padding:6px 6px;font:inherit;font-size:var(--fs-sm);color:var(--n-text);background:#fff}
  .b-inhalt{flex:1 1 220px;width:auto;padding:6px 8px}
  .b-pause{flex:1 1 220px;font-style:italic;color:var(--n-text-2)}
  .b-label{font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2);min-width:52px}
  .chips{display:flex;flex-wrap:wrap;align-items:center;gap:4px;flex:1 1 300px}
  .chip{display:inline-flex;align-items:center;gap:2px;margin:0}
  .chip.sz{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .chip-x{border:0;background:none;color:inherit;font:inherit;font-size:11px;cursor:pointer;padding:0 0 0 4px;line-height:1}
  .dazu{width:auto;padding:4px 8px;font-size:var(--fs-sm)}
  .b-leute{margin:0;font-size:var(--fs-sm);color:var(--n-text-2)}
  .b-klein{flex:1 1 200px;width:auto;padding:5px 8px;font-size:var(--fs-sm)}
  .knopfzeile{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px}
  .platz{flex:1}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;overflow-wrap:anywhere}
  .meldung{min-height:1.4em;margin:6px 0 0;font-size:var(--fs-sm);color:var(--n-text-2)}
  h3{font-size:var(--fs-sm);margin:14px 0 6px}
  .freigabe{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px;margin-top:12px;font-size:var(--fs-sm)}
  .freigabe.frei{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-color:transparent}
  .freigabe.frei .leise-text{color:inherit}
  .freigabe > div{flex:1 1 320px}
  .freigabe h3{margin:0 0 2px}
  .freigabe p{margin:0}
  .freigabe p + p{margin-top:4px}
  .abruf{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px}
  .abruf li{border:1px solid var(--n-rand);border-radius:var(--radius);padding:6px 8px;font-size:var(--fs-sm)}
  .balken{display:block;height:6px;background:var(--n-flaeche-3);border-radius:3px;position:relative;margin-top:5px}
  .balken i{position:absolute;top:0;bottom:0;background:var(--marke-beere);border-radius:3px}
  .hinweise{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 12px;margin-top:12px;font-size:var(--fs-sm)}
  .hinweise h3{margin:0 0 4px;color:var(--sig-warnung-text)}
  .hinweise .leise-text{color:var(--sig-warnung-text);font-weight:400}
  .hinweise li{padding:2px 0}
  .hinweise p{margin:6px 0 0;font-weight:600}
</style>
