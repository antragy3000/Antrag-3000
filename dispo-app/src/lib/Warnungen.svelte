<script>
  // Liste der Warnungen (Doppelbelegung, Ruhezeit …) mit „Bewusst so“.
  // Gleicher Baustein auf den Seiten Woche und Termine.
  //
  // „Bewusst so“ fragt die Begründung direkt in der Zeile ab (kein weiteres
  // Fenster) – freiwillig, nur auf diesem Computer gespeichert.
  //
  // Brainstorm 3000 benutzt denselben Baustein, ohne Grenzwert-Warnungen:
  // dort grenzwerte={false}, dann fehlt die Zeile mit den Grenzwerten.
  import { tick } from "svelte";
  import * as k from "./konflikte.js";
  import * as t from "./termine.js";
  import RegelnFenster from "./RegelnFenster.svelte";
  import BuchungFenster from "./BuchungFenster.svelte";
  import * as bu from "./buchungen.js";

  let { daten, liste, aendern, heute, oeffnen = null, ueberschrift = "Warnungen", leer = "", grenzwerte = true } = $props();

  let offen = $derived(liste.filter((x) => !x.quittung));
  let bestaetigt = $derived(liste.filter((x) => x.quittung));

  let frage = $state(""); // schluessel der Warnung, bei der die Begründung offen ist
  let grund = $state("");
  let feld = $state(null);
  let fehler = $state("");
  let kopf = $state(null);
  // Nach Bestätigen/Zurücknehmen verschwindet der Knopf – der Fokus springt
  // auf die Überschrift statt ins Leere (wichtig für Tastatur/Vorleser).
  async function fokusKopf() {
    await tick();
    kopf?.focus();
  }
  // Abbrechen: zurück auf den Knopf „Bewusst so …“ derselben Warnung.
  let rahmen = $state(null);
  async function abbrechen(w) {
    frage = "";
    await tick();
    rahmen?.querySelector(`[data-bewusst="${CSS.escape(w.schluessel)}"]`)?.focus();
  }

  async function fragen(w) {
    frage = w.schluessel;
    grund = "";
    fehler = "";
    await tick();
    feld?.focus();
  }
  async function bestaetigen(w) {
    try {
      await aendern((d) => k.quittieren(d, w, grund, heute));
      frage = "";
      fokusKopf();
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }
  async function zuruecknehmen(w) {
    try {
      await aendern((d) => k.quittungAufheben(d, w.schluessel));
      fokusKopf();
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }
  // Raum am Handy gebucht (R4): Buchung gleich hier absagen.
  let absage = $state(null); // Buchung, deren Absage-Fenster offen ist
  let absageText = $state("");
  function abgesagt(text) {
    absage = null;
    absageText = text;
    fokusKopf(); // mit der Warnung ist auch der Knopf weg
  }
  let rg = $derived(k.regeln(daten));
  let regelnOffen = $state(false);
  let regelnKnopf = $state(null);
  async function regelnZu() {
    regelnOffen = false;
    await tick();
    regelnKnopf?.focus();
  }
  const termin = (id) => daten.termine.find((x) => x.id === id);
  const oeffnenText = (id) => {
    const x = termin(id);
    return x ? `${t.tagText(x.datum).slice(0, 9)} ${x.von} ${x.titel || t.artText(x.art)}` : "";
  };
</script>

{#if offen.length || bestaetigt.length || leer || absageText}
  <section class="warnungen" aria-label={ueberschrift} bind:this={rahmen}>
    <h2 class="kopf" tabindex="-1" bind:this={kopf}>
      {#if offen.length}<span class="zeichen" aria-hidden="true">⚠</span> {offen.length === 1 ? "1 Warnung" : `${offen.length} Warnungen`}{:else}{ueberschrift}{/if}
    </h2>
    <div role="status">{#if absageText}<p>{absageText}</p>{/if}</div>
    {#if !offen.length && leer}<p class="leise-text">{leer}</p>{/if}
    {#if fehler}<p class="fehlertext" role="alert">{fehler}</p>{/if}
    {#if offen.length}
      <ul>
        {#each offen as w (w.schluessel)}
          <li>
            <p><b>{w.kurz}:</b> {w.text}{#if w.schlimmer} <span class="schlimmer">War als „bewusst so“ bestätigt – inzwischen ist es mehr geworden.</span>{/if}</p>
            {#if frage === w.schluessel}
              <div class="frage">
                <label for="wa-grund-{w.schluessel}">Begründung <span class="leise-text">(freiwillig, nur auf diesem Computer)</span></label>
                <input id="wa-grund-{w.schluessel}" class="eingabe" bind:this={feld} bind:value={grund} maxlength="300" placeholder="z. B. Endprobenwoche, mit allen abgesprochen" onkeydown={(e) => { if (e.key === "Enter") bestaetigen(w); if (e.key === "Escape") { e.stopPropagation(); abbrechen(w); } }} />
                <div class="aktionen">
                  <button class="knopf-2 klein" onclick={() => bestaetigen(w)}>Als „bewusst so“ bestätigen</button>
                  <button class="textknopf" onclick={() => abbrechen(w)}>Abbrechen</button>
                </div>
              </div>
            {:else}
              <div class="aktionen">
                {#if oeffnen}
                  {#each w.termine.slice(0, 2) as id (id)}
                    {#if termin(id)}<button class="textknopf" onclick={() => oeffnen(id)}>{oeffnenText(id)} öffnen</button>{/if}
                  {/each}
                {/if}
                {#if w.buchung_id && bu.finden(daten, w.buchung_id)}<button class="knopf-2 klein" onclick={() => { absageText = ""; absage = bu.finden(daten, w.buchung_id); }}>Buchung absagen …<span class="nur-vorleser"> – {bu.kurzText(daten, bu.finden(daten, w.buchung_id))}</span></button>{/if}
                <button class="knopf-2 klein" data-bewusst={w.schluessel} onclick={() => fragen(w)}>Bewusst so …<span class="nur-vorleser"> – {w.kurz}</span></button>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if bestaetigt.length}
      <details>
        <summary>{bestaetigt.length === 1 ? "1 Warnung" : `${bestaetigt.length} Warnungen`} als „bewusst so“ bestätigt</summary>
        <ul>
          {#each bestaetigt as w (w.schluessel)}
            <li class="still">
              <p><b>{w.kurz}:</b> {w.text}</p>
              <p class="leise-text">Bestätigt{w.quittung.am ? ` am ${t.tagText(w.quittung.am)}` : ""}{w.quittung.grund ? `: „${w.quittung.grund}“` : ""}</p>
              <button class="textknopf" onclick={() => zuruecknehmen(w)}>Zurücknehmen<span class="nur-vorleser"> – {w.kurz}</span></button>
            </li>
          {/each}
        </ul>
      </details>
    {/if}
    {#if grenzwerte}
    <p class="grenzen">
      Grenzwerte: mindestens {k.zahlText(rg.ruhezeit_h)} Std. Ruhezeit · höchstens {k.zahlText(rg.langer_tag_h)} Std. am Tag · höchstens {rg.tage_am_stueck} Tage am Stück · Gastspiel: {rg.reise_puffer_min ? `mindestens ${k.dauerText(rg.reise_puffer_min)} zwischen Ankunft und Aufbau` : "Ankunft spätestens zum Aufbau"}.
      <button class="textknopf" bind:this={regelnKnopf} onclick={() => (regelnOffen = true)}>Grenzwerte ändern …</button>
      <span class="leise-text">(auch unter Einstellungen)</span>
    </p>
    {/if}
  </section>
{/if}
{#if absage}
  <BuchungFenster {daten} buchung={absage} {aendern} schliessen={() => (absage = null)} fertig={abgesagt} />
{/if}
{#if regelnOffen}
  <RegelnFenster {daten} {aendern} schliessen={regelnZu} />
{/if}

<style>
  .warnungen{background:#fff;border:1px solid var(--n-rand);border-left:4px solid var(--sig-warnung);border-radius:var(--radius);padding:10px 14px;margin:14px 0;font-size:var(--fs-sm);max-width:980px}
  .kopf{font-size:var(--fs-md);margin:0 0 8px;color:var(--n-text)}
  .zeichen{color:var(--sig-warnung-text)}
  ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
  li{border-top:1px solid var(--n-flaeche-3);padding-top:8px}
  li:first-child{border-top:0;padding-top:0}
  p{margin:0 0 6px;line-height:1.45}
  .schlimmer{display:inline-block;background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:0 6px}
  .aktionen{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}
  .klein{padding:5px 12px;font-size:var(--fs-sm)}
  .frage{display:flex;flex-direction:column;gap:6px;max-width:560px}
  .frage label{font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2)}
  .leise-text{color:var(--n-text-2);font-weight:400}
  details{margin-top:10px}
  summary{cursor:pointer;color:var(--n-text-2)}
  details ul{margin-top:8px}
  .still p{color:var(--n-text-2)}
  .grenzen{margin:10px 0 0;padding-top:8px;border-top:1px solid var(--n-flaeche-3);font-size:var(--fs-xs);color:var(--n-text-2)}
</style>
