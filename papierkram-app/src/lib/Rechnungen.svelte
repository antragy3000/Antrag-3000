<script>
  // Seite „Rechnungen“ (P9a): Entwürfe, fertige Rechnungen (versiegeltes PDF),
  // Adressbuch und die Startnummer je Jahr. Rechnen und Prüfen: rechnungen.js.
  // Ob eine Rechnung bezahlt ist, kommt in P9b.
  import RechnungFormular from "./RechnungFormular.svelte";
  import BelegAnsicht from "./BelegAnsicht.svelte";
  import {
    rechnungsListe, summen, entwurfAnlegen, entwurfLoeschen, alsVorlage, naechsteNummer, startnummerSetzen,
    adresseAnlegen, adresseAendern, adresseLoeschen, adressePruefen, neuFuersAdressbuch, EMPFAENGER_ARTEN, leistungText,
  } from "./rechnungen.js";
  import { euro, datumDE, heute } from "./geld.js";

  let { bh, appVersion, aendern, fertigstellen, pdfErzeugen, belegLesen, zuEinstellungen } = $props();

  const liste = $derived(rechnungsListe(bh));
  const s = $derived(bh.stammdaten ?? {});
  const absenderFehlt = $derived(!s.name || !s.strasse || !s.plz || !s.ort || (!s.steuernummer && !s.ust_id));
  const jahr = Number(heute().slice(0, 4));

  let offen = $state(null); // ID des Entwurfs im Formular
  let meldung = $state("");
  let fehlerText = $state("");
  let ansicht = $state(null);
  let vorschlag = $state(null); // fertige Rechnung, deren Empfänger neu ist
  let loeschenId = $state(null);

  async function neu(vorlage = {}) {
    meldung = ""; fehlerText = "";
    let id = null;
    try {
      await aendern((alt) => {
        const r = entwurfAnlegen(alt, { datum: heute(), ust_schluessel: alt.ust?.art === "regel" ? "19" : "ku", ...vorlage }, new Date().toISOString());
        id = r.rechnung.id;
        return r.bh;
      });
      offen = id;
    } catch (e) { fehlerText = "Anlegen hat nicht geklappt: " + (e?.message ?? e); }
  }
  function fertig(text, rechnung = null) {
    offen = null;
    meldung = text;
    vorschlag = rechnung && neuFuersAdressbuch(bh, rechnung) ? rechnung : null;
  }
  async function loeschen(r) {
    if (loeschenId !== r.id) return (loeschenId = r.id);
    loeschenId = null;
    try { await aendern((alt) => entwurfLoeschen(alt, r.id).bh); meldung = "Entwurf gelöscht."; }
    catch (e) { fehlerText = "Löschen hat nicht geklappt: " + (e?.message ?? e); }
  }
  function zeigen(r) {
    const b = (bh.belege ?? []).find((x) => x.id === r.beleg_id);
    if (b) ansicht = { name: `Rechnung_${r.nummer}.pdf`, pruefsumme: b.sha256, laden: () => belegLesen(b) };
  }
  async function vorschau(dok, name) {
    ansicht = { name, laden: () => pdfErzeugen(dok) };
  }
  async function insAdressbuch(r) {
    try {
      await aendern((alt) => adresseAnlegen(alt, { ...r.empfaenger }).bh);
      meldung = `„${r.empfaenger.name}“ steht jetzt im Adressbuch.`;
    } catch (e) { fehlerText = "Übernehmen hat nicht geklappt: " + (e?.message ?? e); }
    vorschlag = null;
  }

  // ---------- Startnummer ----------
  let startOffen = $state(false);
  let startWert = $state("");
  let startFehler = $state("");
  async function startSetzen(e) {
    e.preventDefault();
    startFehler = "";
    try {
      const r = await aendern((alt) => startnummerSetzen(alt, jahr, Number(startWert.trim()), new Date().toISOString(), appVersion).bh);
      startOffen = false;
      meldung = `Die nächste Rechnung ${jahr} bekommt die Nummer ${naechsteNummer(r, jahr)}.`;
    } catch (x) { startFehler = x?.fehler?.start ?? x?.message ?? String(x); }
  }

  // ---------- Adressbuch ----------
  let adr = $state(null); // {id|null, felder}
  let adrFehler = $state({});
  const LEER = { name: "", zusatz: "", strasse: "", plz: "", ort: "", land: "", art: "unternehmen", email: "" };
  function adrOeffnen(a = null) { adrFehler = {}; adr = { id: a?.id ?? null, f: { ...LEER, ...(a ?? {}) } }; }
  async function adrSichern(e) {
    e.preventDefault();
    adrFehler = adressePruefen(adr.f);
    if (Object.keys(adrFehler).length) return;
    try {
      await aendern((alt) => (adr.id ? adresseAendern(alt, adr.id, adr.f) : adresseAnlegen(alt, adr.f)).bh);
      meldung = "Adressbuch gespeichert."; adr = null;
    } catch (x) { adrFehler = x?.fehler ?? { allgemein: x?.message ?? String(x) }; }
  }
  let adrLoeschenId = $state(null);
  async function adrLoeschen(a) {
    if (adrLoeschenId !== a.id) return (adrLoeschenId = a.id);
    adrLoeschenId = null;
    await aendern((alt) => adresseLoeschen(alt, a.id).bh);
    meldung = `„${a.name}“ aus dem Adressbuch gelöscht.`;
  }
  const adressbuch = $derived([...(bh.adressbuch ?? [])].sort((a, b) => a.name.localeCompare(b.name, "de")));
</script>

<div class="kopf">
  <h1>Rechnungen</h1>
  <button class="knopf" onclick={() => neu()} disabled={Boolean(offen)}>+ Neue Rechnung</button>
</div>

{#if absenderFehlt}
  <div class="warnung block" role="note">Für Rechnungen brauchst du deinen Namen, deine vollständige Anschrift und deine Steuernummer (oder USt-IdNr.).
    <button class="link" onclick={zuEinstellungen}>In den Einstellungen eintragen</button></div>
{/if}

<p class="status" role="status">{meldung}</p>
{#if fehlerText}<div class="fehler block" role="alert">{fehlerText}</div>{/if}

{#if vorschlag}
  <div class="karte block vorschlag" role="note">
    <b>„{vorschlag.empfaenger.name}“</b> steht noch nicht im Adressbuch. Für die nächste Rechnung übernehmen?
    <div class="knoepfe">
      <button class="knopf-2 klein-knopf" onclick={() => insAdressbuch(vorschlag)}>Ins Adressbuch</button>
      <button class="knopf-2 klein-knopf" onclick={() => (vorschlag = null)}>Nein, danke</button>
    </div>
  </div>
{/if}

{#if offen}
  {@const r = (bh.rechnungen ?? []).find((x) => x.id === offen)}
  {#if r}{#key offen}<RechnungFormular {bh} rechnung={r} {aendern} {fertigstellen} {vorschau} {fertig} />{/key}{/if}
{/if}

{#if liste.entwuerfe.length}
  <section class="karte block">
    <h2>Entwürfe</h2>
    <ul class="liste">
      {#each liste.entwuerfe as r (r.id)}
        <li>
          <span><b>{r.titel || "ohne Betreff"}</b> · {r.empfaenger?.name || "noch ohne Empfänger:in"} · {euro(summen(r).brutto)}</span>
          <span class="knoepfe">
            <button class="knopf-2 klein-knopf" onclick={() => { meldung = ""; offen = r.id; }} disabled={Boolean(offen)} aria-label="Entwurf {r.titel || 'ohne Betreff'} bearbeiten">Bearbeiten</button>
            <button class="knopf-2 klein-knopf gefahr" onclick={() => loeschen(r)} disabled={Boolean(offen)} aria-label="Entwurf {r.titel || 'ohne Betreff'} löschen">{loeschenId === r.id ? "Wirklich löschen?" : "Löschen"}</button>
          </span>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<section class="karte block">
  <h2>Geschrieben</h2>
  {#if liste.fertig.length}
    <table>
      <caption class="sr">Fertige Rechnungen</caption>
      <thead><tr><th scope="col">Nr.</th><th scope="col">Datum</th><th scope="col">An</th><th scope="col">Betreff</th><th scope="col" class="betrag">Betrag</th><th scope="col"><span class="sr">Aktionen</span></th></tr></thead>
      <tbody>
        {#each liste.fertig as r (r.id)}
          <tr>
            <td class="nr">{r.nummer}</td>
            <td>{datumDE(r.datum)}{#if leistungText(r.leistung)}<small class="leise">Leistung: {leistungText(r.leistung)}</small>{/if}</td>
            <td>{r.empfaenger.name || "–"}</td>
            <td>{r.titel || "–"}</td>
            <td class="betrag">{euro(r.summen.brutto)}</td>
            <td class="aktionen">
              <button class="knopf-2 klein-knopf" onclick={() => zeigen(r)} aria-label="Rechnung {r.nummer} ansehen oder drucken">Ansehen</button>
              <button class="knopf-2 klein-knopf" onclick={() => neu(alsVorlage(r, heute()))} disabled={Boolean(offen)} aria-label="Neue Rechnung nach dem Muster von {r.nummer}">Als Vorlage</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="klein leise">Fertige Rechnungen lassen sich nicht ändern oder löschen – das verlangt das Gesetz. Angezeigt wird immer genau das PDF, das beim Fertigstellen versiegelt wurde.
      Ob eine Rechnung bezahlt ist, zeigt Papierkram im nächsten Schritt; bis dahin buchst du den Zahlungseingang wie gewohnt.</p>
  {:else}
    <p class="leise">Noch keine Rechnung geschrieben.</p>
  {/if}
  <p class="klein">Nächste Nummer: <b>{naechsteNummer(bh, jahr)}</b>
    {#if !startOffen}<button class="link" onclick={() => { startOffen = true; startWert = ""; startFehler = ""; }}>Schon woanders Rechnungen geschrieben?</button>{/if}</p>
  {#if startOffen}
    <form class="start" onsubmit={startSetzen} novalidate>
      <label for="rs-start">Weitermachen ab Nummer {jahr}-</label>
      <input id="rs-start" bind:value={startWert} inputmode="numeric" autocomplete="off" aria-describedby="rs-start-hilfe{startFehler ? ' rs-start-fehler' : ''}" aria-invalid={startFehler ? "true" : undefined} />
      <button class="knopf-2 klein-knopf" type="submit">Übernehmen</button>
      <button class="knopf-2 klein-knopf" type="button" onclick={() => (startOffen = false)}>Abbrechen</button>
      <small class="hilfe" id="rs-start-hilfe">Z. B. 13, wenn deine letzte Rechnung in diesem Jahr die 12 war. Die Nummern müssen lückenlos weiterlaufen.</small>
      {#if startFehler}<em class="fehler-text" id="rs-start-fehler">{startFehler}</em>{/if}
    </form>
  {/if}
</section>

<details class="karte block">
  <summary><h2>Adressbuch <span class="leise klein-titel">{adressbuch.length} {adressbuch.length === 1 ? "Eintrag" : "Einträge"}</span></h2></summary>
  {#if adressbuch.length}
    <ul class="liste">
      {#each adressbuch as a (a.id)}
        <li>
          <span><b>{a.name}</b>{a.zusatz ? `, ${a.zusatz}` : ""} · {[a.strasse, [a.plz, a.ort].filter(Boolean).join(" "), a.art === "ausland" ? a.land : ""].filter(Boolean).join(", ") || "ohne Anschrift"}
            <small class="leise">{EMPFAENGER_ARTEN[a.art]?.titel}</small></span>
          <span class="knoepfe">
            <button class="knopf-2 klein-knopf" onclick={() => adrOeffnen(a)} disabled={Boolean(adr)} aria-label="{a.name} ändern">Ändern</button>
            <button class="knopf-2 klein-knopf gefahr" onclick={() => adrLoeschen(a)} aria-label="{a.name} aus dem Adressbuch löschen">{adrLoeschenId === a.id ? "Wirklich löschen?" : "Löschen"}</button>
          </span>
        </li>
      {/each}
    </ul>
    <p class="klein leise">Ändern oder Löschen hier ändert keine fertige Rechnung – jede Rechnung hat ihre eigene Kopie der Anschrift.</p>
  {:else}
    <p class="leise">Noch leer. Nach dem Fertigstellen einer Rechnung schlägt Papierkram vor, neue Empfänger:innen aufzunehmen.</p>
  {/if}
  {#if adr}
    <form class="formular" onsubmit={adrSichern} novalidate aria-label={adr.id ? "Eintrag ändern" : "Neuer Eintrag"}>
      <div class="zwei">
        <div class="feld" class:falsch={adrFehler.name}><label for="ra-name">Name / Firma</label>
          <input id="ra-name" bind:value={adr.f.name} autocomplete="off" aria-invalid={adrFehler.name ? "true" : undefined} aria-describedby={adrFehler.name ? "ra-name-fehler" : undefined} />
          {#if adrFehler.name}<em id="ra-name-fehler">{adrFehler.name}</em>{/if}</div>
        <div class="feld"><label for="ra-zusatz">Zusatz</label><input id="ra-zusatz" bind:value={adr.f.zusatz} autocomplete="off" /></div>
        <div class="feld"><label for="ra-strasse">Straße und Hausnummer</label><input id="ra-strasse" bind:value={adr.f.strasse} autocomplete="off" /></div>
        <div class="feld" class:falsch={adrFehler.plz}><label for="ra-plz">PLZ</label>
          <input id="ra-plz" bind:value={adr.f.plz} autocomplete="off" aria-invalid={adrFehler.plz ? "true" : undefined} aria-describedby={adrFehler.plz ? "ra-plz-fehler" : undefined} />
          {#if adrFehler.plz}<em id="ra-plz-fehler">{adrFehler.plz}</em>{/if}</div>
        <div class="feld"><label for="ra-ort">Ort</label><input id="ra-ort" bind:value={adr.f.ort} autocomplete="off" /></div>
        <div class="feld" class:falsch={adrFehler.email}><label for="ra-email">E-Mail <span class="leise">(freiwillig)</span></label>
          <input id="ra-email" type="email" bind:value={adr.f.email} autocomplete="off" aria-invalid={adrFehler.email ? "true" : undefined} aria-describedby={adrFehler.email ? "ra-email-fehler" : undefined} />
          {#if adrFehler.email}<em id="ra-email-fehler">{adrFehler.email}</em>{/if}</div>
        {#if adr.f.art === "ausland"}<div class="feld"><label for="ra-land">Land</label><input id="ra-land" bind:value={adr.f.land} autocomplete="off" /></div>{/if}
      </div>
      <fieldset class="feld"><legend>Das ist …</legend>
        <div class="radios">{#each Object.entries(EMPFAENGER_ARTEN) as [k, x] (k)}<label class="radio"><input type="radio" name="ra-art" value={k} bind:group={adr.f.art} /> {x.titel}</label>{/each}</div>
      </fieldset>
      {#if adrFehler.allgemein}<div class="fehler" role="alert">{adrFehler.allgemein}</div>{/if}
      <div class="knoepfe">
        <button class="knopf" type="submit">Speichern</button>
        <button class="knopf-2" type="button" onclick={() => (adr = null)}>Abbrechen</button>
      </div>
    </form>
  {:else}
    <button class="knopf-2 klein-knopf" onclick={() => adrOeffnen()}>+ Eintrag</button>
  {/if}
</details>

{#if ansicht}<BelegAnsicht {...ansicht} schliessen={() => (ansicht = null)} />{/if}

<style>
  .kopf{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:880px;margin-bottom:10px}
  h1{margin:0}
  h2{margin:0 0 8px;font-size:var(--fs-lg);display:inline}
  .klein-titel{font-size:var(--fs-sm);font-weight:400}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:880px}
  summary{cursor:pointer;margin-bottom:8px}
  .status{min-height:1.2em;margin:0 0 8px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45}
  .vorschlag{border-color:var(--marke-violett)}
  .liste{list-style:none;margin:0;padding:0}
  .liste li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;border-top:1px solid var(--n-rand);font-size:var(--fs-sm)}
  .liste small{display:block;font-size:var(--fs-xs)}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm);margin-bottom:8px}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  .nr{font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:600}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .aktionen{white-space:nowrap;text-align:right}
  .knoepfe{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .vorschlag .knoepfe{margin-top:8px}
  .klein{font-size:var(--fs-sm);line-height:1.45;margin:8px 0 0}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-xs);white-space:nowrap}
  .gefahr{color:var(--sig-gefahr-text)}
  .link{background:none;border:0;padding:0;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer;font:inherit}
  .start{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;font-size:var(--fs-sm)}
  .start input{width:90px}
  .start .hilfe{flex-basis:100%}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);line-height:1.4}
  .fehler-text{color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;flex-basis:100%}
  .formular{border:1px solid var(--marke-violett);background:var(--marke-violett-tint);border-radius:var(--radius);padding:12px 14px;margin:10px 0}
  .feld{margin-bottom:10px}
  .feld > label,.feld > legend{display:block;font-weight:600;font-size:var(--fs-sm);margin-bottom:3px}
  fieldset{border:0;margin:0;padding:0}
  .radios{display:flex;flex-wrap:wrap;gap:4px 16px}
  .radio{display:grid;grid-template-columns:auto 1fr;column-gap:8px;align-items:baseline;cursor:pointer;font-size:var(--fs-sm)}
  .radio input{width:auto;margin:0}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  @media (max-width: 700px){ .zwei{grid-template-columns:1fr} }
  .falsch input{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
