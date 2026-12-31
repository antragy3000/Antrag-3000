<script>
  // Seite „EÜR“ (P8a): Einnahmenüberschussrechnung eines Jahres und
  // Ausfüllhilfe für die Anlage EÜR zum Abtippen in „Mein ELSTER“ –
  // Papierkram sendet nichts. Gespeichert werden hier nur die
  // Jahresangaben (P8c, JahresangabenFormular.svelte), mit Protokoll.
  // Die Rechnung steht in euer.js (getestet mit Handrechnung).
  import { euer, elsterBetrag, euerEintraege as eintraege } from "./euer.js";
  import { euerDok, euerJahre } from "./berichte.js";
  import * as tresor from "./tresor.js";
  import JahresangabenFormular from "./JahresangabenFormular.svelte";
  import Anlagen from "./Anlagen.svelte";
  import BelegAnsicht from "./BelegAnsicht.svelte";
  import { untrack } from "svelte";
  import { euro, datumDE, heute } from "./geld.js";
  import { SPHAEREN, mitSphaeren, sphaerenJahr } from "./sphaeren.js";

  let { bh, zuBuchungen, aendern, appVersion } = $props();

  const tag = heute();
  // Dieselben Jahre wie im Archiv (Buchungen oder Jahresangaben) plus das laufende.
  const jahre = $derived([...new Set([Number(tag.slice(0, 4)), ...euerJahre(bh)])].sort((a, b) => b - a));
  let jahr = $state(Number(tag.slice(0, 4)));
  const e = $derived(euer(bh, jahr));
  // Gemeinnütziger Verein (P10a): Einnahmen und Ausgaben je Bereich.
  const sph = $derived(mitSphaeren(bh) ? sphaerenJahr(bh, jahr) : null);

  let kopiert = $state("");
  let kopierFehler = $state(false);
  async function kopieren(z) {
    kopierFehler = false;
    try {
      await navigator.clipboard.writeText(elsterBetrag(z.cent));
      kopiert = z.id;
      setTimeout(() => { if (kopiert === z.id) kopiert = ""; }, 1800);
    } catch {
      kopierFehler = true;
    }
  }
  // Angaben-Bereich aufgeklappt, solange für das Jahr noch nichts gespeichert ist –
  // je Jahr einmal entschieden (nicht nach dem Speichern zuklappen).
  const offenBeimAnzeigen = {};
  function angabenOffen(j) {
    return (offenBeimAnzeigen[j] ??= !untrack(() => bh.jahresangaben?.[String(j)]));
  }
  // EÜR des gewählten Jahres als PDF (wie im Archiv) – Vorschau mit Drucker-Knopf.
  let ansicht = $state(null);
  function drucken() {
    const daten = bh, j = jahr, jetzt = new Date().toISOString();
    ansicht = { name: `EUER_${j}.pdf`, laden: () => tresor.pdfErzeugen(euerDok(daten, j, { jetzt })) };
  }
  const anzahlText = (n) => `${n} ${n === 1 ? "Buchung" : "Buchungen"}`;
  // Anlage AVEÜR als Zeilen wie auf der Anlage EÜR (für dieselbe Tabelle mit Kopier-Knöpfen).
  const aveurZeilen = $derived.by(() => {
    const z = (zeile, kz, titel, cent) => ({ schluessel: "aveur", zeile, kz, kz_nicht: null, titel, cent, nicht_cent: 0, minus: false, teile: [], anzahl: 0 });
    const r = e.anlagen.felder.flatMap((g) => g.zeilen.map((x) => z(x.zeile, x.kz, `${g.titel}: ${x.titel}`, x.cent)));
    const s = e.anlagen.summe_afa_beweglich;
    if (s) r.push(z(s.zeile, s.kz, s.titel, s.cent));
    return r;
  });
</script>

<div class="kopf">
  <div class="zeile">
    <h1>EÜR <span class="leise klein-titel">Einnahmen-Überschuss-Rechnung</span></h1>
    <label class="jahr">Jahr
      <select bind:value={jahr}>{#each jahre as j}<option value={j}>{j}</option>{/each}</select></label>
    <button class="knopf-2 klein-knopf" onclick={drucken}>EÜR {jahr} ansehen / drucken</button>
  </div>
  <p class="unter leise">Was du {jahr} eingenommen und ausgegeben hast – sortiert nach den Zeilen der „Anlage EÜR“ zum Abtippen in „Mein ELSTER“.</p>
</div>

<div class="karte block">
  <dl class="rechnung">
    <dt>Einnahmen</dt><dd>{euro(e.summe_einnahmen_cent)}</dd>
    <dt>Ausgaben (abziehbar)</dt><dd>− {euro(e.summe_ausgaben_cent)}</dd>
    {#if !e.koerperschaft}
      <dt class="summe">{e.gewinn_cent >= 0 ? "Gewinn" : "Verlust"} {jahr}</dt><dd class="summe">{euro(e.gewinn_cent)}</dd>
    {:else}
      <dt class="summe">Überschuss {jahr}</dt><dd class="summe">{euro(e.gewinn_cent)}</dd>
    {/if}
  </dl>
  <p class="klein leise">Vorschlag aus deinen Buchungen ({anzahlText(e.anzahl)}) – bitte prüfen. Papierkram ist keine Steuerberatung.
    Es zählt immer das Datum, an dem das Geld geflossen ist.</p>
</div>

{#if sph}
  <div class="warnung block" role="note">
    <b>Für Vereine nur zur Übersicht.</b> Die Zahlen oben sind alle Bereiche des Vereins zusammen. Fürs Finanzamt zählt die Trennung
    nach Bereichen (Tabelle darunter) – diese Gesamtzahlen bitte nicht so in ELSTER übertragen.
  </div>
  <div class="karte block">
    <h3>Bereiche des Vereins {jahr}</h3>
    <table>
      <thead><tr><th scope="col">Bereich</th><th scope="col" class="betrag">Einnahmen</th><th scope="col" class="betrag">Ausgaben</th><th scope="col" class="betrag">Ergebnis</th></tr></thead>
      <tbody>
        {#each Object.entries(SPHAEREN) as [id, s] (id)}
          {@const z = sph.je[id]}
          <tr><th scope="row">{s.titel}</th><td class="betrag">{euro(z.ein)}</td><td class="betrag">{euro(z.aus)}</td><td class="betrag">{euro(z.ein - z.aus)}</td></tr>
        {/each}
        {#if sph.ohne.anzahl || sph.ohne.ein || sph.ohne.aus}
          <tr class="ohne"><th scope="row">ohne Bereich</th><td class="betrag">{euro(sph.ohne.ein)}</td><td class="betrag">{euro(sph.ohne.aus)}</td><td class="betrag">{euro(sph.ohne.ein - sph.ohne.aus)}</td></tr>
        {/if}
      </tbody>
    </table>
    {#if sph.ohne.anzahl}
      <p class="klein warnung-text">{sph.ohne.anzahl === 1 ? "Eine Buchung hat" : `${sph.ohne.anzahl} Buchungen haben`} noch keinen Bereich (z. B. gebucht, bevor der Verein als gemeinnützig eingestellt war).
        Unter „Buchungen“ mit „Korrigieren“ den Bereich nachtragen.
        {#if zuBuchungen}<button class="link" onclick={() => zuBuchungen()}>Zu den Buchungen</button>{/if}</p>
    {/if}
    <p class="klein leise">Wie gezahlt, also mit Umsatzsteuer; es zählt der Tag der Zahlung. Abschreibungen aus dem Anlagenverzeichnis sind hier nicht enthalten.
      Nur im wirtschaftlichen Geschäftsbetrieb können Steuern anfallen – Körperschaft- und Gewerbesteuer erst, wenn seine Einnahmen über
      {sph.grenzen ? euro(sph.grenzen.wgb_cent).replace(",00 €", " €") : "der Grenze aus § 64 Abs. 3 AO"} im Jahr liegen.</p>
  </div>
{:else if e.koerperschaft}
  <div class="warnung block" role="note">
    <b>Für Vereine nur zur Übersicht.</b> Bitte diese Zahlen nicht ohne Steuerberatung so in ELSTER übertragen.
  </div>
{/if}
{#if e.vordruck.hinweis}<div class="warnung block" role="note">{e.vordruck.hinweis}</div>{/if}

{#if e.anlage.buchungen.length}
  <div class="warnung block" role="note">
    <b>{e.anlage.buchungen.length === 1 ? "Ein Gerät" : `${e.anlage.buchungen.length} Geräte`} über 800 € noch nicht im Anlagenverzeichnis</b> ({euro(e.anlage.cent)}):
    {e.anlage.buchungen.length === 1 ? "Es zählt" : "Sie zählen"} erst, wenn du {e.anlage.buchungen.length === 1 ? "es" : "sie"} unten im Anlagenverzeichnis erfasst – dann verteilt Papierkram den Preis über die Jahre.
  </div>
{/if}
{#if e.gwg_pruefen.length}
  <div class="warnung block" role="note">
    <b>Bitte prüfen:</b> Diese Technik hat mehr als 800 € gekostet. Liegt der Preis <b>ohne</b> Umsatzsteuer (steht auf der Rechnung) über 800 €,
    gehört sie nicht in Zeile 37, sondern ins Anlagenverzeichnis – unten mit „Erfassen“ aufnehmen (frag im Zweifel deine Steuerberatung).
    <ul>{#each e.gwg_pruefen as a (a.lfdnr)}<li>Nr. {a.lfdnr} · {datumDE(a.datum)} · {a.text} · {euro(a.cent)}</li>{/each}</ul>
  </div>
{/if}
{#if e.zehn_tage.length}
  <div class="warnung block" role="note">
    <b>Umsatzsteuer Anfang Januar:</b> Zahlungen an das Finanzamt (oder Erstattungen) vom 1. bis 10. Januar gehören ins <b>Vorjahr</b>,
    wenn sie für das Vorjahr waren und in diesen 10 Tagen fällig waren (z. B. die Voranmeldung für Dezember oder das 4. Quartal). Papierkram verschiebt das nicht selbst.
    <ul>{#each e.zehn_tage as z (z.lfdnr)}
      <li>Nr. {z.lfdnr} · {datumDE(z.datum)} · {z.text} · {euro(z.cent)} –
        {z.gehoert === "vorjahr" ? `steht in ${jahr}, gehört aber vielleicht zu ${jahr - 1}` : `steht in ${jahr + 1}, gehört aber vielleicht noch zu ${jahr}`}</li>
    {/each}</ul>
    Wenn ja: in ELSTER bei Zeile {e.zehn_tage.some((z) => z.kategorie === "ust_erstattung") ? "18 bzw. 59" : "59"} im richtigen Jahr ein- bzw. austragen.
  </div>
{/if}

{#if e.jahresangaben}
  <details class="karte block" open={angabenOffen(jahr)}>
    <summary>Angaben ohne Buchung {jahr}: Homeoffice, Fahrten, Reisetage, Bankkonto</summary>
    {#key jahr}<JahresangabenFormular {bh} {jahr} {aendern} {appVersion} />{/key}
  </details>
{/if}

{#if kopierFehler}<div class="fehler" role="alert">Kopieren hat nicht geklappt – bitte die Zahl abtippen.</div>{/if}

{#snippet tabelle(titel, zeilen, ohneKopie)}
  <div class="karte block">
    <h3>{titel}</h3>
    <table class="felder">
      <thead><tr><th scope="col">Zeile</th><th scope="col">Kz</th><th scope="col">Was</th><th scope="col" class="betrag">Eintragen</th><th scope="col"><span class="sr">Kopieren</span></th></tr></thead>
      <tbody>
        {#each eintraege(zeilen) as z (z.id)}
          <tr class:ergebnis={z.vergleich}>
            <td class="kz">{z.zeile}</td>
            <td class="kz">{z.kz ?? ""}</td>
            <td>{z.titel}{#if z.spalte}{" – "}<b>{z.spalte}</b>{/if}
              {#if z.vergleich}<small class="leise">rechnet ELSTER selbst aus – zum Vergleichen</small>
              {:else if z.teile.length}<small class="leise">aus: {z.teile.map((t) => `${t.titel} (${euro(t.cent)})`).join(" · ")}</small>{/if}
              {#if z.schluessel === "bewirtung" && z.spalte === "abziehbar"}<small class="leise">70 % abziehbar, 30 % nicht (Gesetz). Für jede Bewirtung brauchst du Anlass und Gäste schriftlich.</small>{/if}
              {#if z.schluessel === "arbeitszimmer" && z.spalte === "nicht abziehbar"}<small class="leise">Hier gehören deine echten Kosten für das Arbeitszimmer hin (Anteil an Miete, Nebenkosten, Strom …), weil du stattdessen die Pauschale nimmst. Die kennt Papierkram nicht – bitte selbst ausrechnen und eintragen.</small>{/if}
              {#if z.minus}<small class="leise">Wird abgezogen – in ELSTER trotzdem ohne Minus eintragen.</small>{/if}</td>
            {#if z.schluessel === "arbeitszimmer" && z.spalte === "nicht abziehbar" && !z.cent}
              <td class="betrag leise">selbst eintragen</td><td></td>
            {:else if z.cent || z.vergleich}
              <td class="betrag wert">{elsterBetrag(z.cent)} €</td>
              <td>{#if !z.vergleich && !ohneKopie}<button class="knopf-2 klein-knopf" aria-label="Kennzahl {z.kz} kopieren" onclick={() => kopieren(z)}>{kopiert === z.id ? "✓ kopiert" : "Kopieren"}</button>{/if}</td>
            {:else}
              <td class="betrag leise">leer lassen</td><td></td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/snippet}

{#if e.anzahl === 0 && !e.jahresangaben?.summe_cent && !e.zusatz?.some((z) => z.cent) && !e.anlagen.gueter.length}
  <div class="karte block"><p>Für {jahr} gibt es noch keine Einnahmen oder Ausgaben. <button class="link" onclick={zuBuchungen}>Zu den Buchungen</button></p></div>
{:else}
  {#if !e.koerperschaft}
    <details class="karte block">
      <summary>Allgemeine Angaben (Zeilen 6 bis 11)</summary>
      <p class="klein">Diese Felder stehen oben auf der Anlage EÜR. Vorschläge für freiberufliche Künstler:innen{e.gesellschaft ? " und Gruppen" : ""}:</p>
      <ul class="klein">
        <li><b>Zeile 6 Art des Betriebs:</b> was du machst, z. B. „Bildende Kunst“, „Musik“, „Theater“.</li>
        <li><b>Zeile 7 Rechtsform:</b> {e.gesellschaft ? "„Gesellschaft bürgerlichen Rechts (GbR)“" : "z. B. „Freiberufler:in“"}.</li>
        <li><b>Zeile 8 Einkunftsart (Kz 103):</b> 3 = Selbständige Arbeit – bei künstlerischer Arbeit (§ 18 EStG). Wer z. B. Waren handelt, ist gewerblich (2).</li>
        {#if !e.gesellschaft}<li><b>Zeile 9 Betriebsinhaber (Kz 104):</b> meist 1.</li>{/if}
        <li><b>Zeile 11 Grundstücke entnommen oder verkauft (Kz 120):</b> meist 2 = Nein.</li>
      </ul>
    </details>
  {/if}

  {@render tabelle("1. Betriebseinnahmen", e.einnahmen, e.koerperschaft)}
  {@render tabelle("2. Betriebsausgaben", e.ausgaben, e.koerperschaft)}
  {#if e.jahresangaben?.hinweise.length}
    <div class="warnung block" role="note">
      <b>Zu deinen Angaben ohne Buchung:</b>
      <ul>{#each e.jahresangaben.hinweise as h}<li>{h}</li>{/each}</ul>
    </div>
  {/if}
  {#if e.pruefen.length}
    <div class="warnung block" role="note">
      <b>Bitte prüfen:</b>
      <ul>{#each e.pruefen as p (p.titel)}<li><b>{p.titel}</b> (Zeile {p.zeile}, {euro(p.cent)}): {p.text}</li>{/each}</ul>
    </div>
  {/if}
  {#if !e.koerperschaft}
    {@render tabelle("3. Ermittlung des Gewinns", e.gewinn, true)}
  {/if}
  {#if aveurZeilen.length}
    {@render tabelle("Anlage AVEÜR (Anlageverzeichnis)", aveurZeilen, e.koerperschaft)}
    <p class="klein leise block">Die Anlage AVEÜR gehört zur Anlage EÜR – in ELSTER fügst du sie dazu. Was „leer lassen“ heißt, bleibt frei.
      Wie sich die Zahlen ergeben, steht unten im Anlagenverzeichnis.</p>
  {/if}
  {#if e.zusatz}
    {@render tabelle("5. Zusätzliche Angaben: Entnahmen und Einlagen", e.zusatz, false)}
    <p class="klein leise block">Entnahme = Geld, das vom Geschäft zu dir privat ging; Einlage = Geld, das du privat ins Geschäft gesteckt hast
      (auch Ausgaben, die du mit dem Konto „Privat“ gebucht hast). Papierkram findet nur, was gebucht ist: Überweist du dir Geld
      vom Geschäftskonto aufs private Konto, buche das als Umbuchung nach „Privat“. Die Barkasse zählt immer zum Geschäft. {e.jahresangaben.angaben.geschaeftskonto === false ? "Weil dein Bankkonto auch privat ist, zählen alle Einnahmen darauf als Entnahme und alle Ausgaben davon als Einlage (so steht es in der Anleitung)." : ""}
      Die übrigen Pauschalen (Arbeitszimmer, Homeoffice, Weg zum Atelier, Verpflegung) zählt Papierkram nicht als Einlage – dazu sagt die Anleitung nichts. Im Zweifel frag deine Steuerberatung.</p>
  {:else if e.jahresangaben}
    <div class="karte block">
      <h3>5. Zusätzliche Angaben: Entnahmen und Einlagen</h3>
      <p class="klein">Die Zeilen 107 und 108 rechnet Papierkram aus, sobald du oben unter „Angaben ohne Buchung“ die Frage zum Bankkonto beantwortet hast.</p>
    </div>
  {/if}

  <details class="karte block">
    <summary>Was Papierkram (noch) nicht einträgt</summary>
    <ul class="klein">
      <li><b>Steuerfreie Stipendien (Zeile 80):</b> Ein Stipendium kann steuerfrei sein (§ 3 Nr. 44 EStG), z. B. mit Bescheinigung des Förderers. Das entscheidet Papierkram nicht – frag im Zweifel deine Steuerberatung.</li>
      <li><b>Ausgaben-Pauschale (Zeile 24):</b> Nur für hauptberuflich Schreibende und Journalist:innen (30 % der Einnahmen, höchstens 3.600 €) oder für künstlerische, schriftstellerische oder wissenschaftliche <b>Neben</b>tätigkeit (25 %, höchstens 900 €). Dann statt der echten Ausgaben. Hauptberufliche Künstler:innen setzen die echten Ausgaben ab.</li>
      <li><b>Echte Kosten des Arbeitszimmers (Zeile 66, „nicht abziehbar“)</b> und <b>Verpflegung im Ausland</b> (andere Beträge je Land) – bitte selbst eintragen.</li>
      {#if e.gesellschaft}<li><b>Homeoffice, Fahrten mit dem privaten Auto, Weg zum Atelier, Entnahmen und Einlagen:</b> Bei einer GbR gibt das jede:r Beteiligte selbst an (in der „Anlage SE“ bzw. der Feststellungserklärung) – nicht in der Anlage EÜR der Gruppe.</li>{/if}
    </ul>
    <p class="klein leise">Quelle: {e.vordruck.quelle}.</p>
  </details>
{/if}

<Anlagen {bh} {jahr} {e} {aendern} {appVersion} />

{#if ansicht}<BelegAnsicht {...ansicht} schliessen={() => (ansicht = null)} />{/if}

<style>
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  .klein-titel{font-size:var(--fs-sm);font-weight:400}
  .kopf{margin-bottom:12px}
  .unter{margin:0}
  .zeile{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
  .jahr{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .jahr select{width:auto}
  .kopf .zeile .jahr{margin-left:auto}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:820px}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45}
  .warnung ul{margin:6px 0;padding-left:20px}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 10px;line-height:1.45}
  ul.klein{margin:6px 0 10px;padding-left:20px;line-height:1.5}
  summary{cursor:pointer;font-weight:600}
  details[open] summary{margin-bottom:8px}
  .link{background:none;border:0;padding:0;font:inherit;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  tbody th{color:var(--n-text);font-size:var(--fs-sm);font-weight:400}
  tr.ohne th,tr.ohne td{color:var(--sig-warnung-text)}
  .warnung-text{color:var(--sig-warnung-text);margin-top:8px}
  .felder .kz{font-weight:700;font-variant-numeric:tabular-nums;width:3em}
  .felder .wert{font-weight:600}
  .felder .ergebnis td{background:var(--n-flaeche-2)}
  .rechnung{display:grid;grid-template-columns:1fr auto;gap:4px 16px;margin:0 0 10px;max-width:420px;font-size:var(--fs-sm)}
  .rechnung dt{margin:0}
  .rechnung dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
  .rechnung .summe{font-weight:700;border-top:1px solid var(--n-rand);padding-top:4px;font-size:var(--fs-md, 1rem)}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-xs);white-space:nowrap}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
