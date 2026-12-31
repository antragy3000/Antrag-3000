<script>
  // Karte „Änderungen vom Team“ (D3b-4) auf der Übersicht: was der letzte
  // Abgleich mit dem Team geändert hat, und wo beide denselben Eintrag
  // geändert haben (Konflikt). Bei einem Konflikt gilt erst einmal die
  // eigene Fassung – die des Teams steht nur hier und lässt sich übernehmen.
  // Erscheint nur, wenn es etwas zu zeigen gibt.
  //
  // Ausblenden kommt nicht in den Strg+Z-Verlauf (ist kein Planen); eine
  // Fassung setzen schon. Welche Fassung gilt, wird jedes Mal aus dem
  // Eintrag abgeleitet – so stimmt die Anzeige auch nach Strg+Z.
  import * as ta from "./teamabgleich.js";

  let { daten, aendern } = $props();

  let ts = $derived(ta.teamstandVon(daten));
  let konflikte = $derived(ts.konflikte);
  let hinweise = $derived(ts.hinweise);
  let doppelte = $derived(hinweise.filter((h) => h.inhalt));
  let einfache = $derived(hinweise.filter((h) => !h.inhalt));
  let alleZeigen = $state(false);
  let fehler = $state("");
  const KURZ = 8;
  // Was gerade gilt – abgeleitet aus dem Eintrag, nicht gespeichert.
  const ZUSTAND = { mein: "deine Fassung gilt", team: "Team-Fassung gilt", weiter: "seitdem weiter geändert", weg: "hier inzwischen gelöscht" };

  const zeit = (iso) => {
    const z = new Date(iso);
    return Number.isNaN(z.getTime()) ? "" : `${String(z.getDate()).padStart(2, "0")}.${String(z.getMonth() + 1).padStart(2, "0")}. ${String(z.getHours()).padStart(2, "0")}:${String(z.getMinutes()).padStart(2, "0")}`;
  };

  // planen = true: eine Fassung setzen ist eine echte Änderung am Plan (mit
  // Strg+Z rückgängig). Ausblenden nicht.
  async function tun(fn, planen = false) {
    fehler = "";
    try {
      await aendern(fn, { verlauf: planen });
    } catch (e) {
      fehler = e?.message ?? String(e);
    }
  }
</script>

{#if konflikte.length || hinweise.length}
  <section class="karte team" aria-labelledby="ue-team">
    <div class="kopf">
      <h2 id="ue-team">Änderungen vom Team</h2>
      {#if ts.geholt_am}<span class="leise klein">zuletzt abgeglichen {zeit(ts.geholt_am)}</span>{/if}
    </div>

    {#if konflikte.length}
      <p class="klein">
        <b>{konflikte.length === 1 ? "Ein Eintrag wurde" : `${konflikte.length} Einträge wurden`} hier und im Team gleichzeitig geändert.</b>
        Zuerst gilt deine Fassung; die des Teams kannst du übernehmen – und das auch wieder umkehren.
      </p>
      <ul class="konflikte">
        {#each konflikte as k (ta.konfliktSchluessel(k))}
          {@const key = ta.konfliktSchluessel(k)}
          {@const zustand = ta.konfliktZustand(daten, k)}
          <li>
            <p class="titel"><b>{k.titel}</b> <span class="marke">{ZUSTAND[zustand]}</span></p>
            {#if zustand === "weiter"}<p class="hinweis klein">Du hast den Eintrag seitdem weiter geändert. Nimmst du eine der beiden Fassungen, sind diese späteren Änderungen weg (Strg+Z holt sie zurück).</p>{/if}
            <table class="unterschied">
              <caption class="nur-vorleser">Unterschiede bei {k.titel}</caption>
              <thead><tr><th scope="col">Angabe</th><th scope="col">Deine Fassung</th><th scope="col">Team</th></tr></thead>
              <tbody>
                {#each ta.unterschiede(k.mein, k.team, daten) as u (u.feld)}
                  <tr><th scope="row">{u.name}</th><td>{u.mein ?? "anders"}</td><td>{u.team ?? "anders"}</td></tr>
                {/each}
              </tbody>
            </table>
            <div class="knoepfe-zeile">
              {#if zustand !== "weg" && zustand !== "mein"}
                <button class="knopf-2" onclick={() => tun((d) => ta.fassungWaehlen(d, key, "mein"), true)} aria-label={`Meine Fassung nehmen: ${k.titel}`}>{zustand === "team" ? "Doch meine Fassung" : "Meine Fassung von damals"}</button>
              {/if}
              {#if zustand !== "weg" && zustand !== "team"}
                <button class="knopf-2" onclick={() => tun((d) => ta.fassungWaehlen(d, key, "team"), true)} aria-label={`Team-Fassung übernehmen: ${k.titel}`}>Team-Fassung übernehmen</button>
              {/if}
              <button class="knopf-2" onclick={() => tun((d) => ta.konfliktAusblenden(d, key))} aria-label={`Erledigt, ausblenden: ${k.titel}`}>Erledigt</button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    {#each doppelte as h (h.liste + ":" + h.id)}
      <div class="doppelt">
        <p class="klein"><b>{h.titel}</b>: {ta.ART_TEXT.doppelt}. So stand er im zweiten Bericht:</p>
        <p class="klein inhalt">
          {#if h.inhalt?.zuschauer != null}Zuschauer: {h.inhalt.zuschauer}. {/if}
          {#if h.inhalt?.beginn}Beginn {h.inhalt.beginn}{h.inhalt.ende ? `, Ende ${h.inhalt.ende}` : ""}. {/if}
          {h.inhalt?.vorkommnisse || (h.inhalt?.keine_vorkommnisse ? "Keine Vorkommnisse." : "")}
        </p>
        <button class="knopf-2" onclick={() => tun((d) => ta.hinweiseAusblenden(d, h.liste + ":" + h.id))} aria-label={`Zweiten Bericht ausblenden: ${h.titel}`}>Ausblenden</button>
      </div>
    {/each}

    {#if einfache.length}
      <ul class="hinweise klein">
        {#each alleZeigen ? einfache : einfache.slice(0, KURZ) as h, i (i)}
          <li><b>{h.titel}</b> – {ta.ART_TEXT[h.art] ?? h.art}{#if h.gruende?.length} ({h.gruende.join(", ")}){/if}</li>
        {/each}
      </ul>
      <div class="knoepfe-zeile">
        {#if einfache.length > KURZ}<button class="knopf-2" onclick={() => (alleZeigen = !alleZeigen)}>{alleZeigen ? "Weniger zeigen" : `Alle ${einfache.length} zeigen`}</button>{/if}
        <button class="knopf-2" onclick={() => tun((d) => ta.hinweiseAusblenden(d))}>Gelesen, ausblenden</button>
      </div>
    {/if}

    {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  </section>
{/if}

<style>
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:12px 14px;margin:18px 0 0;max-width:980px}
  .kopf{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap}
  h2{font-size:var(--fs-md);margin:0}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 8px;line-height:1.45}
  .konflikte,.hinweise{list-style:none;margin:0 0 10px;padding:0}
  .konflikte li{border-top:1px solid var(--n-flaeche-3);padding:10px 0}
  .hinweise li{padding:3px 0}
  .titel{margin-bottom:6px}
  .marke{font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2);margin-left:6px}
  .unterschied{border-collapse:collapse;font-size:var(--fs-sm);margin:0 0 8px}
  .unterschied th,.unterschied td{text-align:left;padding:3px 12px 3px 0;vertical-align:top}
  .unterschied thead th{font-weight:600;color:var(--n-text-2)}
  .unterschied tbody th{font-weight:400;color:var(--n-text-2)}
  .knoepfe-zeile{display:flex;flex-wrap:wrap;gap:8px}
  .doppelt{border-top:1px solid var(--n-flaeche-3);padding:10px 0}
  .inhalt{color:var(--n-text-2)}
  .fehler{margin-top:10px}
</style>
