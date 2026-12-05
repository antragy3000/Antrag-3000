<script>
  // Fenster "Honorar-Vereinbarung" (Etappe D2e-1): eine Person in einer
  // Produktion, mit Posten (Pauschale, je Vorstellung …) und Vertragsstand.
  // Alles bleibt nur auf diesem Rechner (Datenstufe 1).
  // D5-9: „Als abgerechnet markieren“ friert Betrag, Zeitraum und Posten ein
  // (honorare.js abrechnen). Danach zeigt das Fenster nur noch den
  // eingefrorenen Stand – bis man die Abrechnung zurücknimmt. `honorar` ist
  // immer der aktuelle gespeicherte Stand (SeiteHonorare liest ihn frisch).
  import { tick } from "svelte";
  import Dialog from "./Dialog.svelte";
  import * as b from "./bestand.js";
  import * as h from "./honorare.js";

  let { daten, honorar, neu, aendern, schliessen, heute } = $props();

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

  // ---- Abrechnen (D5-9) ----
  let abg = $derived(h.abrechnungPruefen(honorar.abrechnung));
  let abrechnenOffen = $state(false);
  let abrechnenFehler = $state("");
  let arbeitet = $state(false);
  let abrechnenAm = $state(heute);
  const projekte = h.projektAuswahl(daten);
  let vorschau = $derived(h.abrechnungVorschau(daten, geprueft.wert));
  let projektId = $state(null);
  let hinweisFeld = $state();
  let abrechnenKnopf = $state();

  async function abrechnenZeigen() {
    abrechnenFehler = "";
    projektId = h.projektVorschlag(daten, geprueft.wert, vorschau.von, vorschau.bis);
    abrechnenOffen = true;
    await tick();
    document.getElementById("ho-ab-am")?.focus();
  }
  async function abrechnenZu() {
    abrechnenOffen = false;
    await tick();
    abrechnenKnopf?.focus();
  }
  // Speichert die Angaben im Formular UND friert sie im selben Schritt ein –
  // so kann nie ein anderer Stand abgerechnet werden als der angezeigte.
  async function abrechnenAusfuehren() {
    abrechnenFehler = "";
    const { fehler, wert } = h.honorarPruefen($state.snapshot(entwurf), daten, new Date().toISOString());
    ff = fehler;
    if (Object.keys(fehler).length) {
      abrechnenFehler = "Bitte erst die markierten Angaben oben prüfen.";
      return;
    }
    arbeitet = true;
    try {
      await aendern((d) => h.abrechnen(h.honorarSetzen(d, wert), wert.id, { id: b.neueId(), am: abrechnenAm, projekt_id: projektId }));
      abrechnenOffen = false;
      await tick();
      hinweisFeld?.focus();
    } catch (e) {
      abrechnenFehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  let zuruecknehmenFragen = $state(false);
  async function zuruecknehmen() {
    arbeitet = true;
    abrechnenFehler = "";
    try {
      await aendern((d) => h.abrechnungZuruecknehmen(d, honorar.id, new Date().toISOString()));
      zuruecknehmenFragen = false;
      entwurf = h.zumFormular(honorar);
      await tick();
      document.getElementById("ho-person")?.focus();
    } catch (e) {
      abrechnenFehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
  const zeitText = (von, bis) => (von === bis ? b.datumDeutsch(von) : `${b.datumDeutsch(von)} – ${b.datumDeutsch(bis)}`);
  let jetztGerechnet = $derived(abg ? h.rechnen(daten, honorar).summe : 0);
</script>

<Dialog
  titel={neu ? "Neue Honorar-Vereinbarung" : `Honorar ${personen.find((p) => p.id === honorar.person_id)?.rufname ?? ""} – „${produktionen.find((p) => p.id === honorar.produktion_id)?.titel ?? ""}“`}
  breit
  speichern={abg ? async () => schliessen() : speichern}
  {schliessen}
  knopf={abg ? "Fertig" : "Speichern"}
  ohneAbbrechen={!!abg}
  archiviert={neu || abg ? undefined : false}
  loeschen={async () => { await aendern((d) => h.honorarLoeschen(d, entwurf.id)); schliessen(); }}
>
  <p class="leise klein">
    <span class="datenstufe">nur dieser Rechner</span> Honorare und Verträge verlassen diesen Rechner nie – auch nicht mit dem Team-Abgleich.
  </p>
  {#if abg}
    <p class="hinweis abgerechnet" role="status" tabindex="-1" bind:this={hinweisFeld}>
      <b>Abgerechnet am {b.datumDeutsch(abg.am)}.</b> Betrag und Zeitraum bleiben so, wie sie beim Abrechnen waren – auch wenn sich danach Termine ändern. Zum Ändern
      die Abrechnung zurücknehmen.
    </p>
    <dl class="eingefroren">
      <dt>Betrag</dt>
      <dd><b>{h.euro(abg.betrag_cent)}</b></dd>
      <dt>Posten</dt>
      <dd>{abg.zweck || "–"}</dd>
      <dt>Leistungszeitraum</dt>
      <dd>{zeitText(abg.von, abg.bis)}</dd>
      <dt>Projekt in Antrag 3000</dt>
      <dd>{abg.projekt_id ? `„${abg.projekt_name}“` : "kein Projekt"}</dd>
      <dt>Vertrag</dt>
      <dd>{h.vertragText(honorar.vertrag)}</dd>
      {#if honorar.notiz}
        <dt>Notiz</dt>
        <dd class="notiz">{honorar.notiz}</dd>
      {/if}
    </dl>
    {#if jetztGerechnet !== abg.betrag_cent}
      <p class="leise klein">Nach dem heutigen Plan kämen {h.euro(jetztGerechnet)} heraus. Das gilt nicht – es zählt die Abrechnung.</p>
    {/if}
    {#if abrechnenFehler}<p class="fehlertext" role="alert">{abrechnenFehler}</p>{/if}
    <div class="zeile-knoepfe">
      {#if !zuruecknehmenFragen}
        <button type="button" class="knopf-2" disabled={arbeitet} onclick={() => (zuruecknehmenFragen = true)}>Abrechnung zurücknehmen …</button>
      {:else}
        <span class="frage" role="alert">Zurücknehmen? Danach rechnet Dispo wieder frisch aus den Terminen.</span>
        <button type="button" class="knopf gefahr" disabled={arbeitet} onclick={zuruecknehmen}>Ja, zurücknehmen</button>
        <button type="button" class="knopf-2" disabled={arbeitet} onclick={() => (zuruecknehmenFragen = false)}>Nein</button>
      {/if}
    </div>
  {:else}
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

  {#if !neu}
    <fieldset class="feld">
      <legend>Abrechnung</legend>
      {#if !abrechnenOffen}
        <p class="leise klein">Wenn das Honorar abgerechnet ist: einfrieren. Danach ändert keine Absage und keine Umbesetzung mehr den Betrag.</p>
        <button type="button" class="knopf-2" bind:this={abrechnenKnopf} onclick={abrechnenZeigen}>Als abgerechnet markieren …</button>
      {:else}
        {#if vorschau.fehler}
          <p class="fehlertext" role="alert">{vorschau.fehler}</p>
        {:else}
          <p>
            Eingefroren wird: <b>{h.euro(vorschau.betrag_cent)}</b> für {vorschau.zweck}, Leistungszeitraum {zeitText(vorschau.von, vorschau.bis)}.
          </p>
        {/if}
        <div class="zwei">
          <div class="feld">
            <label for="ho-ab-am">Abgerechnet am</label>
            <!-- Enter hier = abrechnen (sonst würde das Formular nur speichern und schließen). -->
            <input id="ho-ab-am" type="date" bind:value={abrechnenAm} onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!arbeitet && !vorschau.fehler) abrechnenAusfuehren(); } }} />
          </div>
          {#if projekte.length}
            <div class="feld">
              <label for="ho-ab-projekt">Projekt in Antrag 3000</label>
              <select id="ho-ab-projekt" bind:value={projektId} aria-describedby="ho-ab-projekt-h">
                <option value={null}>kein Projekt</option>
                {#each projekte as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
              </select>
              <p class="leise klein" id="ho-ab-projekt-h">Vorgeschlagen aus den Zeiträumen, an denen diese Produktion angehakt ist.</p>
            </div>
          {/if}
        </div>
        {#if !projekte.length}
          <p class="leise klein">Kein Projekt aus Antrag 3000 bekannt – die Abrechnung gilt dann ohne Projekt.</p>
        {/if}
        {#if abrechnenFehler}<p class="fehlertext" role="alert">{abrechnenFehler}</p>{/if}
        <div class="zeile-knoepfe">
          <button type="button" class="knopf" disabled={arbeitet || !!vorschau.fehler} onclick={abrechnenAusfuehren}>Speichern und abrechnen</button>
          <button type="button" class="knopf-2" disabled={arbeitet} onclick={abrechnenZu}>Abbrechen</button>
        </div>
      {/if}
    </fieldset>
  {/if}
  {/if}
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
  .abgerechnet{margin:0 0 12px}
  .eingefroren{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0 0 12px}
  .eingefroren dt{font-weight:600;color:var(--n-text-2)}
  .eingefroren dd{margin:0}
  .notiz{white-space:pre-line}
  .zeile-knoepfe{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
  .frage{font-size:var(--fs-sm);color:var(--sig-gefahr-text);font-weight:600}
  .gefahr{background:var(--sig-gefahr-text);border-color:var(--sig-gefahr-text)}
  @media (max-width: 560px){.eingefroren{grid-template-columns:1fr}.eingefroren dd{margin-bottom:6px}}
</style>
