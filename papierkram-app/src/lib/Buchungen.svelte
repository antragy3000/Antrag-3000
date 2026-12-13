<script>
  // Seite "Buchungen": Liste mit Suche, Seitenfeld zur gewählten Buchung,
  // "Neue Buchung", "Korrigieren" (Storno + neu) und "Stornieren".
  // Gespeichert wird über `aendern(fn)` aus App.svelte – das reiht alle
  // Speichervorgänge hintereinander, damit nie zwei Buchungen dieselbe
  // Nummer bekommen.
  import { untrack } from "svelte";
  import BuchungFormular from "./BuchungFormular.svelte";
  import { kategorieTitel } from "./kategorien.js";
  import { sphaereTitel, mitSphaeren } from "./sphaeren.js";
  import { PAUSCHALEN, personName } from "./personen.js";
  import { kontoName } from "./buchhaltung.js";
  import { buchen, korrigieren, stornieren, stornoKarte, korrekturKarte, summen, jahre, UST_SCHLUESSEL, RICHTUNGEN, istRueckzahlung } from "./journal.js";
  import { euro, datumDE, heute } from "./geld.js";
  import BelegAblage from "./BelegAblage.svelte";
  import BelegAnsicht from "./BelegAnsicht.svelte";
  import ERechnungAnsicht from "./ERechnungAnsicht.svelte";
  import { ARTEN, groesse, belegeEintragen, zuordnen, loesen, belegeZu, belegeMitnehmen, zuordnungsKarte } from "./belege.js";
  import { buchungsVorschlag } from "./erechnung.js";

  // belegeAblegen(dateien) speichert Dateien verschlüsselt und gibt ihre
  // Einträge zurück; belegLesen(eintrag) liefert die Bytes eines Belegs.
  let { bh, aendern, kette, belegeAblegen, belegLesen, appVersion } = $props();

  // ---- Belege ----
  let karte = $derived(zuordnungsKarte(bh));
  let wartend = $state([]); // Dateien für die neue Buchung, noch nicht gespeichert
  let ersteRechnung = $derived(wartend.find((d) => d.rechnung)?.rechnung ?? null);
  let hinweise = $state([]);
  let uebernommen = $state(false);
  let formular = $state(null);
  let ansicht = $state(null); // { name, laden, pruefsumme }
  let loesenFrage = $state(null);
  let belegFehler = $state("");

  function belegeDazu(dateien) {
    const hatteRechnung = Boolean(ersteRechnung);
    wartend = [...wartend, ...dateien];
    const r = dateien.find((d) => d.rechnung)?.rechnung;
    if (r && !hatteRechnung) {
      const v = buchungsVorschlag(r, bh);
      formular?.uebernehmen(v);
      hinweise = v.hinweise;
      uebernommen = true;
    }
  }
  function wartendLeeren() { wartend = []; hinweise = []; uebernommen = false; }

  const ansehenWartend = (d) => (ansicht = { name: d.name, pruefsumme: d.sha256, laden: async () => d.bytes });
  const ansehen = (b) => (ansicht = { name: b.name, pruefsumme: b.sha256, laden: () => belegLesen(b) });

  async function belegeAnhaengen(dateien) {
    belegFehler = "";
    const nr = gewaehlt;
    const metas = await belegeAblegen(dateien);
    const jetzt = new Date().toISOString();
    await aendern((alt) => zuordnen(belegeEintragen(alt, metas, jetzt, appVersion), metas.map((m) => m.id), nr, jetzt, appVersion));
    meldung = metas.length === 1 ? "Beleg hinzugefügt." : `${metas.length} Belege hinzugefügt.`;
  }
  async function loesenBuchen(belegId) {
    belegFehler = "";
    const nr = gewaehlt;
    try {
      await aendern((alt) => loesen(alt, belegId, nr, new Date().toISOString(), appVersion));
      loesenFrage = null;
    } catch (e) { belegFehler = e.message ?? String(e); }
  }

  let journal = $derived(bh.journal ?? []);
  let alleJahre = $derived([...new Set([Number(heute().slice(0, 4)), ...jahre(journal)])].sort((a, b) => b - a));
  let jahr = $state(untrack(() => Number(heute().slice(0, 4))));
  let suche = $state("");
  let gewaehlt = $state(null); // lfdnr
  let modus = $state("liste"); // "liste" | "neu" | "korrigieren"
  let meldung = $state("");
  let stornoFrage = $state(false);
  let stornoFehler = $state("");

  let storniert = $derived(stornoKarte(journal));
  let ersetzt = $derived(korrekturKarte(journal));
  let summe = $derived(summen(journal, jahr));

  /** Betrag mit Vorzeichen aus Sicht der Buchhaltung: Einnahme +, Ausgabe −. */
  const wirkung = (b) => (b.richtung === "einnahme" ? b.betrag_cent : b.richtung === "ausgabe" ? -b.betrag_cent : 0);

  let liste = $derived.by(() => {
    const q = suche.trim().toLowerCase();
    return journal
      .filter((b) => String(b.zahlungsdatum ?? "").startsWith(String(jahr)))
      .filter((b) => !q || [b.lfdnr, b.text, kategorieTitel(b.kategorie), kontoName(bh, b.konto), euro(b.betrag_cent), datumDE(b.zahlungsdatum)]
        .some((x) => String(x).toLowerCase().includes(q)))
      .slice().reverse();
  });
  let auswahl = $derived(gewaehlt ? journal[gewaehlt - 1] : null);

  function waehle(nr) { gewaehlt = nr; modus = "liste"; meldung = ""; stornoFrage = false; stornoFehler = ""; loesenFrage = null; belegFehler = ""; }

  async function neuBuchen(entwurf, weiter) {
    const jetzt = new Date().toISOString();
    // Erst die Dateien sicher ablegen, dann buchen und zuordnen – in EINEM
    // Speichervorgang. Scheitert das Ablegen, wird gar nicht gebucht.
    const metas = wartend.length ? await belegeAblegen(wartend) : [];
    const neu = await aendern(async (alt) => {
      let x = await buchen(alt, entwurf, jetzt, appVersion);
      if (metas.length) {
        x = belegeEintragen(x, metas, jetzt, appVersion);
        x = zuordnen(x, metas.map((m) => m.id), x.journal.length, jetzt, appVersion);
      }
      return x;
    });
    const nr = neu.journal.length;
    wartendLeeren();
    meldung = `Gebucht als Nr. ${nr}${metas.length ? ` mit ${metas.length === 1 ? "Beleg" : `${metas.length} Belegen`}` : ""}.`;
    jahr = Number(entwurf.zahlungsdatum.slice(0, 4));
    if (!weiter) { gewaehlt = nr; modus = "liste"; }
  }
  async function korrekturBuchen(entwurf) {
    const jetzt = new Date().toISOString();
    const alt = gewaehlt;
    // Die Belege der alten Buchung gehören auch zur korrigierten.
    const neu = await aendern(async (bhAlt) => {
      const x = await korrigieren(bhAlt, alt, entwurf, jetzt, appVersion);
      return belegeMitnehmen(x, alt, x.journal.length, jetzt, appVersion);
    });
    const nr = neu.journal.length;
    meldung = `Nr. ${alt} wurde aufgehoben (Storno Nr. ${nr - 1}) und richtig neu gebucht als Nr. ${nr}.`;
    jahr = Number(entwurf.zahlungsdatum.slice(0, 4));
    gewaehlt = nr; modus = "liste";
  }
  async function stornoBuchen() {
    stornoFehler = "";
    const jetzt = new Date().toISOString();
    const alt = gewaehlt;
    try {
      const neu = await aendern((bhAlt) => stornieren(bhAlt, alt, jetzt));
      meldung = `Nr. ${alt} wurde aufgehoben (Storno Nr. ${neu.journal.length}).`;
      stornoFrage = false;
    } catch (e) { stornoFehler = e.message ?? String(e); }
  }
</script>

{#if modus === "neu"}
  <h1>Neue Buchung</h1>
  <div class="zeile">
    <div class="beleg-spalte">
      <BelegAblage dazu={belegeDazu} />
      {#if wartend.length}
        <ul class="belegliste">
          {#each wartend as d, i}
            <li>
              <button class="link" onclick={() => ansehenWartend(d)}>{d.name}</button>
              <span class="leise">{d.erechnung ? "E-Rechnung" : ARTEN[d.art]} · {groesse(d.groesse)}</span>
              <button class="weg" onclick={() => (wartend = wartend.filter((_, j) => j !== i))} aria-label="{d.name} wieder entfernen" title="Wieder entfernen">×</button>
            </li>
          {/each}
        </ul>
        <p class="leise klein">Wird beim Buchen verschlüsselt gespeichert und kann danach nicht mehr verändert werden.</p>
        {#if !ersteRechnung}
          <!-- Eine normale PDF oder ein Foto ist für das Programm nur ein Bild:
               Die Zahlen darin kann es nicht lesen (nur E-Rechnungen). -->
          <div class="vorschlag">
            <b>Jetzt rechts ausfüllen:</b> Betrag, „Was war das?“ und Kategorie bitte von der Rechnung abschreiben.
            Automatisch gelesen werden nur E-Rechnungen (XRechnung, ZUGFeRD).
          </div>
        {/if}
      {/if}
      {#if uebernommen}
        <div class="vorschlag">
          <b>Aus der E-Rechnung eingetragen</b> – bitte prüfen, vor allem Kategorie und „Bezahlt am“.
          {#each hinweise as h}<p>{h}</p>{/each}
        </div>
      {/if}
      {#if ersteRechnung}<div class="karte rechnung-karte"><ERechnungAnsicht r={ersteRechnung} /></div>{/if}
    </div>
    <div class="karte formular-karte">
      {#if meldung}<div class="ok-box">✓ {meldung}</div>{/if}
      <BuchungFormular bind:this={formular} {bh} absenden={neuBuchen} weiterKnopf abbrechen={() => { modus = "liste"; meldung = ""; wartendLeeren(); }} />
    </div>
  </div>
{:else}
  <div class="kopf">
    <div>
      <h1>Buchungen</h1>
      <p class="leise unter">
        {summe.anzahl} {summe.anzahl === 1 ? "Buchung" : "Buchungen"} {jahr} ·
        {#if kette?.ok}<span class="chip ok" title="Keine Buchung wurde nachträglich verändert, entfernt oder umsortiert.">✓ Prüfung: Kette intakt</span>
        {:else if kette}<span class="chip gefahr">⚠ Prüfung: Kette beschädigt ab Nr. {kette.fehler_bei}</span>{/if}
      </p>
    </div>
    <div class="werkzeuge">
      <select bind:value={jahr} aria-label="Jahr">{#each alleJahre as j}<option value={j}>{j}</option>{/each}</select>
      <input type="search" placeholder="Suchen …" bind:value={suche} aria-label="Buchungen durchsuchen" />
      <button class="knopf" onclick={() => { modus = "neu"; meldung = ""; }}>+ Neue Buchung</button>
    </div>
  </div>

  {#if kette && !kette.ok}
    <div class="fehler"><b>Achtung:</b> {kette.grund} Das kann ein Fehler beim Speichern sein oder eine Veränderung von außen. Bitte buche vorerst nichts weiter und hol dir Hilfe, bevor du etwas änderst.</div>
  {/if}

  <div class="summen">
    <div><small>Einnahmen {jahr}</small><b class="plus">{euro(summe.einnahmen)}</b></div>
    <div><small>Ausgaben {jahr}</small><b class="minus">{euro(summe.ausgaben)}</b></div>
    <div><small>Ergebnis</small><b>{euro(summe.ergebnis)}</b></div>
  </div>

  <div class="zeile">
    <div class="karte liste">
      {#if !journal.length}
        <div class="leer"><p>Noch keine Buchungen.</p><button class="knopf" onclick={() => (modus = "neu")}>Erste Buchung anlegen</button></div>
      {:else if !liste.length}
        <p class="leise leer">Keine Buchung gefunden{suche ? ` für „${suche}“` : ""} in {jahr}.</p>
      {:else}
        <table>
          <thead><tr><th>Nr.</th><th>Bezahlt</th><th>Text</th><th>Kategorie</th><th class="betrag">Betrag</th></tr></thead>
          <tbody>
            {#each liste as b (b.lfdnr)}
              <tr class:gewaehlt={gewaehlt === b.lfdnr} class:aufgehoben={storniert[b.lfdnr] || b.storno_von} onclick={() => waehle(b.lfdnr)}>
                <td>{b.lfdnr}</td>
                <td>{datumDE(b.zahlungsdatum)}</td>
                <td>
                  {#if b.storno_von}<span class="chip">Storno von Nr. {b.storno_von}</span>{/if}
                  {#if b.korrektur_von}<span class="chip v">ersetzt Nr. {b.korrektur_von}</span>{/if}
                  {#if istRueckzahlung(b)}<span class="chip">Rückzahlung</span>{/if}
                  {b.text}
                  {#if storniert[b.lfdnr]}<span class="chip">aufgehoben</span>{/if}
                  {#if karte[b.lfdnr]?.size}<span class="chip beleg" title="Hat {karte[b.lfdnr].size === 1 ? 'einen Beleg' : `${karte[b.lfdnr].size} Belege`}">📎 {karte[b.lfdnr].size}</span>{/if}
                </td>
                <td>{#if b.richtung === "umbuchung"}<span class="chip">{kontoName(bh, b.konto)} → {kontoName(bh, b.gegenkonto)}</span>{:else}<span class="chip">{kategorieTitel(b.kategorie)}</span>{/if}</td>
                <td class="betrag" class:plus={wirkung(b) > 0} class:minus={wirkung(b) < 0}>{b.richtung === "umbuchung" ? euro(b.betrag_cent) : euro(wirkung(b), true)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </div>

    <div class="karte seitenfeld">
      {#if modus === "korrigieren" && auswahl}
        <h3>Nr. {auswahl.lfdnr} korrigieren</h3>
        <p class="leise klein">Die alte Buchung bleibt sichtbar. Papierkram hebt sie mit einem Gegeneintrag (Storno) auf und bucht deine korrigierte Fassung neu – so verlangt es das Finanzamt.</p>
        <BuchungFormular {bh} start={auswahl} knopf="Korrigiert buchen" absenden={korrekturBuchen} abbrechen={() => (modus = "liste")} />
      {:else if auswahl}
        {#if meldung}<div class="ok-box">✓ {meldung}</div>{/if}
        <h3>Buchung Nr. {auswahl.lfdnr}</h3>
        <dl>
          <dt>Art</dt><dd>{RICHTUNGEN[auswahl.richtung]}{auswahl.storno_von ? ` (Storno von Nr. ${auswahl.storno_von})` : ""}</dd>
          <dt>Betrag</dt><dd>{euro(auswahl.betrag_cent)}</dd>
          <dt>Bezahlt am</dt><dd>{datumDE(auswahl.zahlungsdatum)}</dd>
          {#if auswahl.belegdatum}<dt>Rechnungsdatum</dt><dd>{datumDE(auswahl.belegdatum)}</dd>{/if}
          <dt>Text</dt><dd>{auswahl.text}</dd>
          {#if auswahl.richtung === "umbuchung"}
            <dt>Von → nach</dt><dd>{kontoName(bh, auswahl.konto)} → {kontoName(bh, auswahl.gegenkonto)}</dd>
          {:else}
            <dt>Kategorie</dt><dd>{kategorieTitel(auswahl.kategorie)}</dd>
            {#if auswahl.sphaere || mitSphaeren(bh)}<dt>Bereich</dt><dd>{sphaereTitel(auswahl.sphaere)}</dd>{/if}
            {#if auswahl.pauschale}<dt>Pauschale</dt><dd>{PAUSCHALEN[auswahl.pauschale]?.titel ?? auswahl.pauschale} – {personName(bh, auswahl.person)}</dd>{/if}
            <dt>Umsatzsteuer</dt><dd>{UST_SCHLUESSEL[auswahl.ust_schluessel] ?? auswahl.ust_schluessel}</dd>
            <dt>Konto</dt><dd>{kontoName(bh, auswahl.konto)}</dd>
          {/if}
          <dt>Erfasst</dt><dd>{new Date(auswahl.erfasst_am).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}</dd>
          <dt>Prüfsumme</dt><dd class="hash" title={auswahl.hash}>{auswahl.hash.slice(0, 8)}…{auswahl.hash.slice(-6)}</dd>
        </dl>

        <div class="belege">
          <h4>Belege</h4>
          {#each belegeZu(bh, auswahl.lfdnr, karte) as b (b.id)}
            <div class="beleg-zeile">
              <button class="link" onclick={() => ansehen(b)}>{b.name}</button>
              <span class="leise">{b.erechnung ? "E-Rechnung" : ARTEN[b.art]} · {groesse(b.groesse)}</span>
              <span class="hash leise" title="Prüfsumme (SHA-256): {b.sha256}">{b.sha256.slice(0, 8)}…</span>
              {#if !auswahl.storno_von}<button class="link leise-link" onclick={() => (loesenFrage = b.id)}>lösen</button>{/if}
            </div>
            {#if loesenFrage === b.id}
              <div class="frage">
                <p>„{b.name}“ von dieser Buchung lösen? Die Datei bleibt gespeichert und der Schritt wird protokolliert – nimm das, wenn du den falschen Beleg erwischt hast.</p>
                <div class="knoepfe-links"><button class="knopf" onclick={() => loesenBuchen(b.id)}>Ja, lösen</button><button class="knopf-2" onclick={() => (loesenFrage = null)}>Abbrechen</button></div>
              </div>
            {/if}
          {:else}
            <p class="leise klein">{auswahl.storno_von ? `Die Belege stehen bei Nr. ${auswahl.storno_von}.` : "Noch kein Beleg."}</p>
          {/each}
          {#if belegFehler}<div class="fehler">{belegFehler}</div>{/if}
          {#if !auswahl.storno_von}<BelegAblage klein dazu={belegeAnhaengen} />{/if}
        </div>

        {#if auswahl.storno_von}
          <p class="leise klein">Dieser Eintrag hebt Nr. {auswahl.storno_von} auf. Er selbst kann nicht geändert werden.</p>
        {:else if storniert[auswahl.lfdnr]}
          <p class="leise klein">Diese Buchung wurde mit Nr. {storniert[auswahl.lfdnr]} aufgehoben{ersetzt[auswahl.lfdnr] ? ` und durch Nr. ${ersetzt[auswahl.lfdnr]} ersetzt` : ""}.</p>
        {:else if stornoFrage}
          <div class="frage">
            <p>Buchung Nr. {auswahl.lfdnr} aufheben? Sie bleibt in der Liste sichtbar, ein Gegeneintrag macht sie unwirksam. Nimm das z. B., wenn du etwas doppelt gebucht hast.</p>
            {#if stornoFehler}<div class="fehler">{stornoFehler}</div>{/if}
            <div class="knoepfe-links"><button class="knopf" onclick={stornoBuchen}>Ja, aufheben</button><button class="knopf-2" onclick={() => (stornoFrage = false)}>Abbrechen</button></div>
          </div>
        {:else}
          {#if istRueckzahlung(auswahl)}
            <p class="leise klein">Eine Rückzahlung an Kund:innen (Einnahme mit Minus). Stimmt etwas nicht, heb sie auf und buch sie neu – auf der Seite „Rechnungen“ oder „Bank“.</p>
          {/if}
          <div class="knoepfe-links">
            {#if !istRueckzahlung(auswahl)}<button class="knopf" onclick={() => { modus = "korrigieren"; meldung = ""; }}>Korrigieren</button>{/if}
            <button class="knopf-2" onclick={() => (stornoFrage = true)}>Aufheben (Storno)</button>
          </div>
        {/if}
      {:else}
        <p class="leise">Wähle links eine Buchung, um sie anzusehen oder zu korrigieren.</p>
      {/if}
    </div>
  </div>
{/if}

{#if ansicht}<BelegAnsicht {...ansicht} schliessen={() => (ansicht = null)} />{/if}

<style>
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  .kopf{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:12px}
  .unter{margin:0}
  .werkzeuge{display:flex;gap:8px;align-items:center}
  .werkzeuge input,.werkzeuge select{padding:8px 10px;border:1px solid var(--n-rand);border-radius:var(--radius);font:inherit;background:#fff}
  .zeile{display:flex;gap:14px;align-items:flex-start}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .liste{flex:3;min-width:0;padding:6px 10px;overflow-x:auto}
  .seitenfeld{flex:2;min-width:280px;position:sticky;top:16px}
  .formular-karte{flex:1;min-width:320px;max-width:560px}
  .beleg-spalte{flex:1;min-width:260px;max-width:520px;display:flex;flex-direction:column;gap:10px}
  .belegliste{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:var(--fs-sm)}
  .belegliste li,.beleg-zeile{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
  .beleg-zeile{font-size:var(--fs-sm);margin-bottom:4px}
  .link{background:none;border:0;padding:0;font:inherit;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer;text-align:left;overflow-wrap:anywhere}
  .leise-link{color:var(--n-muted);font-size:var(--fs-xs);margin-left:auto}
  .weg{background:none;border:0;font-size:18px;line-height:1;color:var(--n-muted);cursor:pointer;margin-left:auto}
  .weg:hover{color:var(--sig-gefahr-text)}
  .vorschlag{background:var(--marke-violett-tint);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm)}
  .vorschlag p{margin:6px 0 0}
  .rechnung-karte{padding:12px 14px;min-width:0}
  .belege{border-top:1px solid var(--n-rand);padding-top:10px;margin-bottom:14px}
  h4{margin:0 0 8px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .belege .frage{margin:4px 0 8px}
  .chip.beleg{background:#fff}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  tbody tr{cursor:pointer}
  tbody tr:hover{background:var(--n-flaeche-2)}
  tr.gewaehlt{background:var(--marke-violett-tint)!important}
  tr.aufgehoben td{color:var(--n-muted)}
  tr.aufgehoben td.betrag{text-decoration:line-through}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .plus{color:var(--sig-erfolg-text)}
  .minus{color:var(--sig-gefahr-text)}
  .chip{display:inline-block;background:var(--n-flaeche-2);border:1px solid var(--n-rand);border-radius:999px;padding:1px 8px;font-size:var(--fs-xs);color:var(--n-text-2);margin-right:4px}
  .chip.v{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);border-color:transparent}
  .chip.ok{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-color:transparent}
  .chip.gefahr{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text);border-color:var(--sig-gefahr-rand)}
  .summen{display:flex;gap:10px;margin-bottom:12px}
  .summen div{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:8px 14px;min-width:150px}
  .summen small{display:block;color:var(--n-muted);font-size:var(--fs-xs)}
  .summen b{font-size:var(--fs-lg);font-variant-numeric:tabular-nums}
  .leer{padding:24px 10px;text-align:center}
  h3{margin:0 0 10px;font-size:var(--fs-lg)}
  dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0 0 14px;font-size:var(--fs-sm)}
  dt{color:var(--n-muted)}
  dd{margin:0}
  .hash{font-family:ui-monospace,monospace;font-size:var(--fs-xs)}
  .klein{font-size:var(--fs-sm)}
  .ok-box{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin-bottom:12px}
  .frage{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm)}
  .frage p{margin:0 0 10px}
  .knoepfe-links{display:flex;gap:8px;flex-wrap:wrap}
</style>
