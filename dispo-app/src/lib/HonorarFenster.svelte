<script>
  // Fenster "Honorar-Vereinbarung" (Etappe D2e-1): eine Person in einer
  // Produktion, mit Posten (Pauschale, je Vorstellung …) und Vertragsstand.
  // Alles bleibt nur auf diesem Rechner (Datenstufe 1).
  import { tick } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as h from "./honorare.js";

  let { daten, honorar, neu, aendern, schliessen } = $props();

  let entwurf = $state(h.zumFormular(honorar));
  if (neu && !entwurf.posten.length) entwurf.posten.push({ id: b.neueId(), einheit: "pauschal", satz: "", menge: "" });
  let ff = $state({});
  const personen = b.sichtbar(daten.personen.filter((p) => !p.archiviert || p.id === honorar.person_id), true, "rufname");
  const produktionen = b.sichtbar(daten.produktionen.filter((p) => !p.archiviert || p.id === honorar.produktion_id), true, "titel");

  // Live: was gilt, was ist gezählt, was kommt heraus (Fehler erst beim Speichern).
  let geprueft = $derived(h.honorarPruefen($state.snapshot(entwurf), daten));
  let m = $derived(entwurf.person_id && entwurf.produktion_id ? h.mengen(daten, entwurf.person_id, entwurf.produktion_id) : null);
  let r = $derived(h.rechnen(daten, geprueft.wert));

  let plusKnopf = $state();
  let einheitFelder = $state([]);
  async function postenDazu() {
    entwurf.posten.push({ id: b.neueId(), einheit: "vorstellung", satz: "", menge: "" });
    await tick();
    einheitFelder[entwurf.posten.length - 1]?.focus();
  }
  function postenWeg(i) {
    entwurf.posten.splice(i, 1);
    plusKnopf?.focus();
  }

  const mengeSatz = (x) =>
    x
      ? [
          x.tag ? `${x.tag} ${x.tag === 1 ? "Tag" : "Tage"}` : "",
          x.probentag ? `${x.probentag} ${x.probentag === 1 ? "Probentag" : "Probentage"}` : "",
          x.vorstellung ? `${x.vorstellung} ${x.vorstellung === 1 ? "Vorstellung" : "Vorstellungen"}` : "",
          x.minuten ? `${h.zahlText(x.minuten / 60)} Std.` : "",
        ]
          .filter(Boolean)
          .join(" · ") || "keine"
      : "";

  // „11 Std.“ endet schon mit Punkt – keinen zweiten anhängen.
  const satz = (s) => (s.endsWith(".") ? s : `${s}.`);
  let eingeplantText = $derived(
    m
      ? `Eingeplant (feste Termine): ${satz(mengeSatz(m.fest))}` +
          (m.mitEntwuerfen.tag !== m.fest.tag || m.mitEntwuerfen.vorstellung !== m.fest.vorstellung || m.mitEntwuerfen.minuten !== m.fest.minuten ? ` Mit Entwürfen: ${satz(mengeSatz(m.mitEntwuerfen))}` : "")
      : "",
  );

  async function speichern() {
    const { fehler, wert } = h.honorarPruefen($state.snapshot(entwurf), daten, new Date().toISOString());
    ff = fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern((d) => h.honorarSetzen(d, wert));
    schliessen();
  }
</script>

<Dialog
  titel={neu ? "Neue Honorar-Vereinbarung" : `Honorar ${personen.find((p) => p.id === honorar.person_id)?.rufname ?? ""} – „${produktionen.find((p) => p.id === honorar.produktion_id)?.titel ?? ""}“`}
  breit
  {speichern}
  {schliessen}
  archiviert={neu ? undefined : false}
  loeschen={async () => { await aendern((d) => h.honorarLoeschen(d, entwurf.id)); schliessen(); }}
>
  <p class="leise klein">
    <span class="datenstufe">nur dieser Rechner</span> Honorare und Verträge verlassen diesen Rechner nie – auch nicht mit dem Team-Abgleich.
  </p>
  <div class="zwei">
    <div class="feld">
      <label for="ho-person">Person</label>
      <select id="ho-person" bind:value={entwurf.person_id} aria-invalid={!!ff.person} aria-describedby={ff.person ? "ho-person-f" : undefined}>
        <option value={null}>– bitte wählen –</option>
        {#each personen as p (p.id)}<option value={p.id}>{p.rufname}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
      </select>
      {#if ff.person}<p class="fehlertext" id="ho-person-f">{ff.person}</p>{/if}
    </div>
    <div class="feld">
      <label for="ho-prod">Produktion</label>
      <select id="ho-prod" bind:value={entwurf.produktion_id} aria-invalid={!!ff.produktion} aria-describedby={ff.produktion ? "ho-prod-f" : undefined}>
        <option value={null}>– bitte wählen –</option>
        {#each produktionen as p (p.id)}<option value={p.id}>{p.titel}{p.archiviert ? " (archiviert)" : ""}</option>{/each}
      </select>
      {#if ff.produktion}<p class="fehlertext" id="ho-prod-f">{ff.produktion}</p>{/if}
    </div>
  </div>
  {#if m}
    <p class="leise klein" aria-live="polite">
      {eingeplantText}
    </p>
  {/if}

  <fieldset class="feld">
    <legend>Posten</legend>
    {#if ff.posten}<p class="fehlertext" role="alert">{ff.posten}</p>{/if}
    <ul class="posten">
      {#each entwurf.posten as p, i (p.id)}
        {@const rp = r.posten[i]}
        <li>
          <div class="zeile">
            <select bind:this={einheitFelder[i]} bind:value={p.einheit} aria-label={`Posten ${i + 1}: Art`}>
              {#each h.EINHEITEN as e (e.wert)}<option value={e.wert}>{e.text}</option>{/each}
            </select>
            <input class="betrag" bind:value={p.satz} inputmode="decimal" placeholder="0,00" autocomplete="off" aria-label={`Posten ${i + 1}: Betrag in Euro${p.einheit === "pauschal" ? "" : ` (${h.einheit(p.einheit).text})`}`} aria-invalid={!!ff[`satz-${i}`]} aria-describedby={ff[`satz-${i}`] ? `ho-satz-${i}-f` : undefined} />
            <span aria-hidden="true">€</span>
            {#if p.einheit !== "pauschal"}
              <span aria-hidden="true">×</span>
              <input class="menge" bind:value={p.menge} inputmode="decimal" placeholder={rp ? h.zahlText(rp.gezaehlt) : ""} autocomplete="off" aria-label={`Posten ${i + 1}: eigene Menge (leer = gezählt: ${rp ? h.zahlText(rp.gezaehlt) : 0})`} aria-invalid={!!ff[`menge-${i}`]} aria-describedby={ff[`menge-${i}`] ? `ho-menge-${i}-f` : undefined} />
              <span class="leise klein">{h.einheit(p.einheit).kurz}</span>
            {/if}
            <span class="summe">= {h.euro(rp?.betrag ?? 0)}</span>
            <button type="button" class="symbol" onclick={() => postenWeg(i)} aria-label={`Posten ${i + 1} entfernen`}>✕</button>
          </div>
          {#if p.einheit !== "pauschal"}
            <p class="leise klein">
              Zählt {h.einheit(p.einheit).zaehlt}: {rp ? h.zahlText(rp.gezaehlt) : 0}{#if rp && rp.entwurf !== rp.gezaehlt}{" "}(mit Entwürfen {h.zahlText(rp.entwurf)}){/if}.
              {#if rp?.eigen}Es gilt eure eigene Menge.{:else}Eigene Menge eintragen, wenn es anders abgerechnet wird (z. B. nach Umbesetzung).{/if}
            </p>
          {/if}
          {#if ff[`satz-${i}`]}<p class="fehlertext" id={`ho-satz-${i}-f`}>{ff[`satz-${i}`]}</p>{/if}
          {#if ff[`menge-${i}`]}<p class="fehlertext" id={`ho-menge-${i}-f`}>{ff[`menge-${i}`]}</p>{/if}
        </li>
      {/each}
    </ul>
    <div class="fuss">
      <button type="button" class="knopf-2" bind:this={plusKnopf} onclick={postenDazu}>+ Posten</button>
      <p class="gesamt" aria-live="polite">Zusammen: <b>{h.euro(r.summe)}</b></p>
    </div>
  </fieldset>

  <fieldset class="feld">
    <legend>Vertrag</legend>
    <div class="radios">
      {#each h.VERTRAG as v (v.wert)}
        <label><input type="radio" name="ho-vertrag" value={v.wert} bind:group={entwurf.vertrag.status} /> {v.text}</label>
      {/each}
    </div>
    {#if entwurf.vertrag.status !== "keiner"}
      <div class="feld schmal">
        <label for="ho-vertrag-am">{entwurf.vertrag.status === "unterschrieben" ? "Unterschrieben am" : "Verschickt am"}</label>
        <input id="ho-vertrag-am" type="date" bind:value={entwurf.vertrag.am} aria-invalid={!!ff["vertrag-am"]} aria-describedby={ff["vertrag-am"] ? "ho-vertrag-am-f" : undefined} />
        {#if ff["vertrag-am"]}<p class="fehlertext" id="ho-vertrag-am-f">{ff["vertrag-am"]}</p>{/if}
      </div>
    {/if}
    <p class="leise klein">Den Vertrag selbst bewahrt ihr wie gewohnt auf – Dispo merkt sich nur, wie weit er ist.</p>
  </fieldset>

  <fieldset class="feld">
    <legend>Leistungszeitraum</legend>
    <p class="leise klein" id="ho-zeit-h">Leer lassen = aus den Terminen ({r.von && r.bis && !r.zeitraumEigen ? `${b.datumDeutsch(r.von)} – ${b.datumDeutsch(r.bis)}` : "noch keine festen Termine"}). Selbst eintragen z. B. für Bühnenbild oder Musik ohne Termine.</p>
    <div class="zwei">
      <div class="feld">
        <label for="ho-von">Von</label>
        <input id="ho-von" type="date" bind:value={entwurf.von} aria-describedby="ho-zeit-h" aria-invalid={!!ff.von} />
        {#if ff.von}<p class="fehlertext">{ff.von}</p>{/if}
      </div>
      <div class="feld">
        <label for="ho-bis">Bis</label>
        <input id="ho-bis" type="date" bind:value={entwurf.bis} aria-describedby="ho-zeit-h" aria-invalid={!!ff.bis} />
        {#if ff.bis}<p class="fehlertext">{ff.bis}</p>{/if}
      </div>
    </div>
  </fieldset>

  <div class="feld">
    <label for="ho-notiz">Notiz</label>
    <textarea id="ho-notiz" bind:value={entwurf.notiz} rows="2" placeholder="z. B. Reisekosten nach Beleg, KSK-pflichtig"></textarea>
  </div>
</Dialog>

<style>
  .zwei{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 12px}
  .posten{list-style:none;margin:0 0 8px;padding:0;display:flex;flex-direction:column;gap:10px}
  .posten .zeile{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
  .posten select{width:auto;min-width:150px}
  .posten .betrag{width:110px;text-align:right}
  .posten .menge{width:70px;text-align:right}
  .posten p{margin:3px 0 0}
  .summe{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:600}
  .symbol{background:none;border:1px solid var(--n-rand);border-radius:var(--radius);width:30px;height:30px;cursor:pointer;color:var(--n-text-2)}
  .fuss{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
  .gesamt{margin:0}
  .radios{display:flex;flex-wrap:wrap;gap:4px 16px;margin-bottom:6px}
  .radios label{display:flex;align-items:center;gap:6px;font-weight:400}
  .radios input{width:auto}
  .schmal{max-width:220px}
</style>
