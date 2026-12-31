<script>
  // Seite „Personen“ (P10b): wer vom gemeinnützigen Verein eine Übungsleiter-
  // oder Ehrenamtspauschale bekommt, wie viel schon gezahlt ist und ob die
  // Erklärung vorliegt. Gebucht wird die Pauschale wie jedes Honorar unter
  // „Buchungen“ – Papierkram zählt hier nur zusammen.
  import { alsDialog } from "../../../src/lib/dialog.js";
  import { centLesen, eingabeText, euro, heute } from "./geld.js";
  import { belegeEintragen } from "./belege.js";
  import {
    PAUSCHALEN, personenSortiert, personAnlegen, personUmbenennen, pauschalenJahr, pauschalenJahre,
    pauschalGrenze, erklaerung, erklaerungSetzen, erklaerungEntfernen,
  } from "./personen.js";
  import BelegAblage from "./BelegAblage.svelte";
  import BelegAnsicht from "./BelegAnsicht.svelte";

  let { bh, aendern, belegeAblegen, belegLesen, appVersion, zuBuchungen } = $props();

  const diesesJahr = Number(heute().slice(0, 4));
  let jahr = $state(diesesJahr);
  let alleJahre = $derived([...new Set([diesesJahr, ...pauschalenJahre(bh)])].sort((a, b) => b - a));

  let personen = $derived(personenSortiert(bh));
  let zeilen = $derived(pauschalenJahr(bh, jahr));
  /** Stand je Person und Pauschale im gewählten Jahr. */
  let stand = $derived(Object.fromEntries(zeilen.map((z) => [`${z.person}|${z.art}`, z])));

  let neuName = $state("");
  let neuFehler = $state("");
  let meldung = $state("");

  async function anlegen(ev) {
    ev.preventDefault();
    neuFehler = ""; meldung = "";
    const name = neuName;
    try {
      await aendern((alt) => personAnlegen(alt, name, new Date().toISOString(), appVersion).bh);
      meldung = `„${name.trim()}“ ist angelegt.`;
      neuName = "";
    } catch (e) { neuFehler = e.message ?? String(e); }
  }

  // Umbenennen direkt in der Zeile
  let umbenennen = $state(null); // { id, name, fehler }
  async function umbenennenSpeichern(ev) {
    ev.preventDefault();
    const { id, name } = umbenennen;
    try {
      await aendern((alt) => personUmbenennen(alt, id, name, new Date().toISOString(), appVersion));
      umbenennen = null;
    } catch (e) { umbenennen = { ...umbenennen, fehler: e.message ?? String(e) }; }
  }

  // Dialog „Erklärung“
  let dlg = $state(null); // { person, name, art, jahr, rahmen, beleg, datei, fehler, arbeitet, vorhanden }
  function erklaerungOeffnen(p, art) {
    const x = erklaerung(bh, p.id, jahr, art);
    const grenze = pauschalGrenze(art, jahr);
    dlg = {
      person: p.id, name: p.name, art, jahr, vorhanden: Boolean(x),
      rahmen: x ? eingabeText(x.rahmen_cent) : grenze ? eingabeText(grenze) : "",
      beleg: x?.beleg ?? null, datei: null, fehler: "", arbeitet: false,
    };
  }
  const zu = () => { if (!dlg?.arbeitet) dlg = null; };
  const belegName = (id) => (bh.belege ?? []).find((b) => b.id === id)?.name ?? "Beleg";

  async function erklaerungSpeichern(ev) {
    ev.preventDefault();
    const d = dlg;
    const cent = centLesen(d.rahmen);
    if (cent === null || cent <= 0) { dlg = { ...d, fehler: "Bitte gib einen Betrag ein, z. B. 3.300,00." }; return; }
    dlg = { ...d, arbeitet: true, fehler: "" };
    try {
      const jetzt = new Date().toISOString();
      // Neue Datei zuerst verschlüsselt ablegen, dann alles in EINEM Schritt eintragen.
      const metas = d.datei ? await belegeAblegen([d.datei]) : [];
      await aendern((alt) => {
        const mitBeleg = metas.length ? belegeEintragen(alt, metas, jetzt, appVersion) : alt;
        return erklaerungSetzen(mitBeleg, { person: d.person, jahr: d.jahr, art: d.art, rahmen_cent: cent, beleg: metas[0]?.id ?? d.beleg }, jetzt, appVersion);
      });
      meldung = `Erklärung von ${d.name} (${PAUSCHALEN[d.art].titel} ${d.jahr}) ist eingetragen.`;
      dlg = null;
    } catch (e) { dlg = { ...d, arbeitet: false, fehler: e.message ?? String(e) }; }
  }
  async function erklaerungAustragen() {
    const d = dlg;
    dlg = { ...d, arbeitet: true, fehler: "" };
    try {
      await aendern((alt) => erklaerungEntfernen(alt, d.person, d.jahr, d.art, new Date().toISOString(), appVersion));
      meldung = `Erklärung von ${d.name} (${PAUSCHALEN[d.art].titel} ${d.jahr}) ist ausgetragen.`;
      dlg = null;
    } catch (e) { dlg = { ...d, arbeitet: false, fehler: e.message ?? String(e) }; }
  }

  let ansicht = $state(null);
  function belegZeigen(id) {
    const b = (bh.belege ?? []).find((x) => x.id === id);
    if (b) ansicht = { name: b.name, pruefsumme: b.sha256, laden: () => belegLesen(b) };
  }
</script>

<div class="kopf">
  <h1>Personen</h1>
  <div class="feld jahr"><label for="p-jahr">Jahr</label>
    <select id="p-jahr" bind:value={jahr}>{#each alleJahre as j}<option value={j}>{j}</option>{/each}</select></div>
</div>
<p class="leise einleitung">Wer vom Verein eine <b>Übungsleiterpauschale</b> ({pauschalGrenze("uebungsleiter", jahr) ? euro(pauschalGrenze("uebungsleiter", jahr)) : "Betrag nicht geprüft"} im Jahr, § 3 Nr. 26 EStG)
  oder <b>Ehrenamtspauschale</b> ({pauschalGrenze("ehrenamt", jahr) ? euro(pauschalGrenze("ehrenamt", jahr)) : "Betrag nicht geprüft"}, § 3 Nr. 26a EStG) bekommt.
  Buch die Zahlung unter <button class="link" onclick={zuBuchungen}>Buchungen</button> als Ausgabe „Honorare an andere“ und wähl darunter die Pauschale und die Person – Papierkram zählt hier je Person und Jahr zusammen.</p>

{#if meldung}<div class="ok-box" role="status">✓ {meldung}</div>{/if}

{#if personen.length}
  <table>
    <caption class="unsichtbar">Pauschalen {jahr} je Person</caption>
    <thead><tr><th scope="col">Person</th>{#each Object.values(PAUSCHALEN) as x}<th scope="col">{x.titel} {jahr}</th>{/each}</tr></thead>
    <tbody>
      {#each personen as p (p.id)}
        <tr>
          <th scope="row">
            {#if umbenennen?.id === p.id}
              <form class="umbenennen" onsubmit={umbenennenSpeichern}>
                <input bind:value={umbenennen.name} aria-label="Neuer Name für {p.name}" />
                <button class="knopf-2 klein-knopf">Speichern</button>
                <button type="button" class="knopf-2 klein-knopf" onclick={() => (umbenennen = null)}>Abbrechen</button>
                {#if umbenennen.fehler}<em class="fehlertext">{umbenennen.fehler}</em>{/if}
              </form>
            {:else}
              {p.name}
              <button class="link klein" onclick={() => (umbenennen = { id: p.id, name: p.name, fehler: "" })} aria-label="{p.name} umbenennen">umbenennen</button>
            {/if}
          </th>
          {#each Object.keys(PAUSCHALEN) as art}
            {@const z = stand[`${p.id}|${art}`]}
            <td class:warn={z?.ueber}>
              <div class="betrag">{euro(z?.summe_cent ?? 0)}{#if z?.schwelle_cent}<span class="leise">{" "}von {euro(z.schwelle_cent)}</span>{/if}</div>
              {#if z?.ueber}<div class="hinweis-text">⚠ über der Pauschale – der Teil darüber ist nicht steuerfrei</div>{/if}
              {#if z?.wgb_cent}<div class="hinweis-text">⚠ {euro(z.wgb_cent)} im wirtschaftlichen Geschäftsbetrieb gebucht – dafür gibt es die Pauschale in der Regel nicht</div>{/if}
              {#if z?.erklaerung}
                <div class="erkl ja">✓ Erklärung liegt vor{z.erklaerung.rahmen_cent < (z.grenze_cent ?? Infinity) ? ` (bis ${euro(z.erklaerung.rahmen_cent)})` : ""}
                  {#if z.erklaerung.beleg}· <button class="link klein" onclick={() => belegZeigen(z.erklaerung.beleg)}>ansehen</button>{/if}</div>
              {:else if z?.fehlt_erklaerung}
                <div class="erkl fehlt">Erklärung fehlt</div>
              {/if}
              <button class="knopf-2 klein-knopf" onclick={() => erklaerungOeffnen(p, art)}>{z?.erklaerung ? "Erklärung ändern" : "Erklärung eintragen"}</button>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
{:else}
  <p class="leise">Noch keine Personen. Leg sie hier an – oder direkt beim Buchen mit „+ neue Person“.</p>
{/if}

<form class="neu" onsubmit={anlegen}>
  <div class="feld" class:falsch={neuFehler}><label for="p-neu">Neue Person</label>
    <input id="p-neu" bind:value={neuName} placeholder="Vor- und Nachname" autocomplete="off" />
    {#if neuFehler}<em>{neuFehler}</em>{/if}</div>
  <button class="knopf-2">Hinzufügen</button>
</form>

<details class="regeln">
  <summary>Was gilt für die Pauschalen?</summary>
  <ul>
    <li><b>Nebenberuflich:</b> höchstens ein Drittel einer Vollzeitstelle – als Faustregel bis 14 Stunden in der Woche.</li>
    <li><b>Je Person und Jahr:</b> Die Pauschale gibt es nur einmal im Jahr, auch wenn die Person für mehrere Vereine arbeitet. Sie kann den Betrag aufteilen – darum fragt Papierkram, wie viel ihr laut Erklärung nutzen dürft.</li>
    <li><b>Erklärung:</b> Die Person bestätigt schriftlich, dass sie die Pauschale nicht schon woanders nutzt. Pflicht, wenn sie beim Verein angestellt ist (z. B. Minijob) – sonst dringend empfohlen. Bewahr sie mit den Belegen auf.</li>
    <li><b>Beide Pauschalen</b> für dieselbe Person gehen nur für verschiedene Tätigkeiten, die getrennt vereinbart und getrennt bezahlt werden.</li>
    <li><b>Vorstand:</b> Laut Gesetz arbeitet er unentgeltlich. Geld für seine Arbeit darf der Verein nur zahlen, wenn die Satzung das ausdrücklich erlaubt (§ 27 Abs. 3 BGB). Erstattete Auslagen (Fahrt, Porto) sind keine Pauschale.</li>
    <li><b>Nicht im wirtschaftlichen Geschäftsbetrieb</b> (z. B. Getränkeverkauf) – dort gibt es die Pauschalen in der Regel nicht.</li>
    <li>Mehr als die Pauschale? Dann ist der Rest nicht steuerfrei – das klärt ihr am besten mit einer Steuerberatung.</li>
  </ul>
  <p class="leise klein">Quellen: § 3 Nr. 26 und 26a EStG, R 3.26 LStR, BMF-Schreiben vom 21.11.2014 zur Ehrenamtspauschale.</p>
</details>

{#if dlg}
  <div class="schleier">
    <form class="fenster" onsubmit={erklaerungSpeichern} use:alsDialog={{ schliessen: dlg.arbeitet ? null : zu }}>
      <h2>Erklärung: {PAUSCHALEN[dlg.art].titel} {dlg.jahr}</h2>
      <p class="leise">{dlg.name} bestätigt, dass die {PAUSCHALEN[dlg.art].titel} {dlg.jahr} nicht schon bei einem anderen Verein oder Auftraggeber genutzt wird – oder nur zum Teil. Trag hier ein, wie viel ihr davon nutzen dürft.</p>
      <div class="feld" class:falsch={dlg.fehler}><label for="e-rahmen">Betrag für euren Verein</label>
        <input id="e-rahmen" bind:value={dlg.rahmen} inputmode="decimal" autocomplete="off" />
        {#if dlg.fehler}<em>{dlg.fehler}</em>{:else}<small class="hilfe">Höchstens {pauschalGrenze(dlg.art, dlg.jahr) ? euro(pauschalGrenze(dlg.art, dlg.jahr)) : "die Pauschale des Jahres"}. Steht nichts anderes in der Erklärung, lass den vollen Betrag stehen.</small>{/if}</div>
      <div class="feld"><span class="label">Unterschriebene Erklärung (freiwillig)</span>
        {#if dlg.datei}<p class="klein">Neu: {dlg.datei.name} <button type="button" class="link klein" onclick={() => (dlg = { ...dlg, datei: null })}>entfernen</button></p>
        {:else if dlg.beleg}<p class="klein">{belegName(dlg.beleg)} <button type="button" class="link klein" onclick={() => belegZeigen(dlg.beleg)}>ansehen</button></p>{/if}
        <BelegAblage klein dazu={(dateien) => { dlg = { ...dlg, datei: dateien[0] }; }} />
      </div>
      <div class="knoepfe">
        {#if dlg.vorhanden}<button type="button" class="knopf-2" disabled={dlg.arbeitet} onclick={erklaerungAustragen}>Austragen</button>{/if}
        <button type="button" class="knopf-2" disabled={dlg.arbeitet} onclick={zu}>Abbrechen</button>
        <button class="knopf" disabled={dlg.arbeitet}>{dlg.arbeitet ? "Bitte warten …" : "Speichern"}</button>
      </div>
    </form>
  </div>
{/if}

{#if ansicht}<BelegAnsicht {...ansicht} schliessen={() => (ansicht = null)} />{/if}

<style>
  .kopf{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap}
  .kopf h1{margin:0}
  .jahr{margin:0;min-width:110px}
  .einleitung{max-width:760px;line-height:1.5}
  table{width:100%;border-collapse:collapse;margin:14px 0 18px;font-size:var(--fs-sm)}
  th,td{text-align:left;vertical-align:top;padding:10px 8px;border-bottom:1px solid var(--n-rand)}
  thead th{font-size:var(--fs-xs);color:var(--n-text-2);font-weight:600}
  tbody th{font-weight:600}
  td.warn{background:var(--sig-warnung-bg)}
  .betrag{font-variant-numeric:tabular-nums;margin-bottom:4px}
  .hinweis-text{color:var(--sig-warnung-text);font-size:var(--fs-xs);margin-bottom:4px}
  .erkl{font-size:var(--fs-xs);margin-bottom:6px}
  .erkl.ja{color:var(--sig-erfolg-text)}
  .erkl.fehlt{color:var(--sig-gefahr-text)}
  .umbenennen{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  .umbenennen input{max-width:220px}
  .fehlertext{display:block;width:100%;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal}
  .neu{display:flex;gap:8px;align-items:flex-start;max-width:520px}
  .neu .feld{flex:1;margin:0}
  .neu button{margin-top:22px}
  .falsch input{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin:4px 0 0}
  .label{display:block;font-weight:600;font-size:var(--fs-sm);margin-bottom:4px}
  .regeln{margin-top:22px;max-width:760px}
  .regeln summary{cursor:pointer;color:var(--marke-violett-dunkel)}
  .regeln li{margin:6px 0;line-height:1.45}
  .link{background:none;border:0;padding:0;font:inherit;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer}
  .klein{font-size:var(--fs-xs)}
  .klein-knopf{padding:3px 8px;font-size:var(--fs-xs)}
  .ok-box{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:10px 0 12px}
  .unsichtbar{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
