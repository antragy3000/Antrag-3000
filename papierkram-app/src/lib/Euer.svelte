<script>
  // Seite „EÜR“ (P8a): Einnahmenüberschussrechnung eines Jahres und
  // Ausfüllhilfe für die Anlage EÜR. Nur zum Ansehen und Abtippen in
  // „Mein ELSTER“ – Papierkram speichert hier nichts und sendet nichts.
  // Die Rechnung steht in euer.js (getestet mit Handrechnung).
  import { euer, elsterBetrag } from "./euer.js";
  import { euro, datumDE, heute } from "./geld.js";
  import { jahre as buchungsJahre } from "./journal.js";

  let { bh, zuBuchungen } = $props();

  const tag = heute();
  const jahre = $derived([...new Set([Number(tag.slice(0, 4)), ...buchungsJahre(bh.journal ?? [])])].sort((a, b) => b - a));
  let jahr = $state(Number(tag.slice(0, 4)));
  const e = $derived(euer(bh, jahr));

  // Summen und Gewinn rechnet ELSTER selbst – die zeigen wir nur zum Vergleichen.
  const NUR_VERGLEICH = new Set(["summe_einnahmen", "summe_ausgaben", "gewinn_einnahmen", "gewinn_ausgaben", "uebertrag", "korrigiert", "vor_4_4a", "gewinn", "gewinn_gesellschaft"]);

  /** Tabellenzeilen: Zeilen mit zwei Spalten (Bewirtung) werden zu zwei Einträgen. */
  function eintraege(zeilen) {
    const r = [];
    for (const z of zeilen) {
      if (z.kz_nicht) {
        // Teile mit `seite` (Geschenke) gehören nur zu ihrer Zeile; ohne (Bewirtung) zu beiden.
        const nur = (spalte) => z.teile.filter((t) => !t.seite || t.seite === spalte);
        r.push({ ...z, id: z.kz_nicht, kz: z.kz_nicht, cent: z.nicht_cent, spalte: "nicht abziehbar", teile: nur("nicht abziehbar") });
        r.push({ ...z, id: z.kz, spalte: "abziehbar", teile: nur("abziehbar") });
      } else {
        r.push({ ...z, id: z.kz ?? "z" + z.zeile, spalte: null, vergleich: NUR_VERGLEICH.has(z.schluessel) });
      }
    }
    return r;
  }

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
  const anzahlText = (n) => `${n} ${n === 1 ? "Buchung" : "Buchungen"}`;
</script>

<div class="kopf">
  <div class="zeile">
    <h1>EÜR <span class="leise klein-titel">Einnahmen-Überschuss-Rechnung</span></h1>
    <label class="jahr">Jahr
      <select bind:value={jahr}>{#each jahre as j}<option value={j}>{j}</option>{/each}</select></label>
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

{#if e.koerperschaft}
  <div class="warnung block" role="note">
    <b>Für Vereine nur zur Übersicht.</b> Ein gemeinnütziger Verein füllt die Anlage EÜR nur für seinen steuerpflichtigen wirtschaftlichen
    Geschäftsbetrieb aus – getrennt nach Bereichen („Sphären“). Das kann Papierkram erst in einer späteren Etappe. Bis dahin diese Zahlen bitte nicht so in ELSTER übertragen.
  </div>
{/if}
{#if e.vordruck.hinweis}<div class="warnung block" role="note">{e.vordruck.hinweis}</div>{/if}

{#if e.anlage.buchungen.length}
  <div class="warnung block" role="note">
    <b>Geräte über 800 € (ohne Umsatzsteuer):</b> Sie zählen hier noch <b>nicht</b> in die Ausgaben ({euro(e.anlage.cent)}).
    Solche Geräte gehören in ein Verzeichnis („Anlage AVEÜR“) und werden meist über mehrere Jahre abgesetzt.
    Ausnahme: Computer, Zubehör und Software darfst du im Kaufjahr ganz absetzen – auch sie gehören aber in das Verzeichnis.
    Das baut Papierkram in einer späteren Etappe; bis dahin trag sie bitte selbst ein oder frag deine Steuerberatung.
    <ul>{#each e.anlage.buchungen as a (a.lfdnr)}<li>Nr. {a.lfdnr} · {datumDE(a.datum)} · {a.text} · {euro(a.cent)}</li>{/each}</ul>
  </div>
{/if}
{#if e.gwg_pruefen.length}
  <div class="warnung block" role="note">
    <b>Bitte prüfen:</b> Diese Technik hat mehr als 800 € gekostet. Liegt der Preis <b>ohne</b> Umsatzsteuer (steht auf der Rechnung) über 800 €,
    gehört sie nicht in Zeile 37, sondern ins Geräte-Verzeichnis (siehe oben).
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
              {#if z.schluessel === "bewirtung" && z.spalte === "abziehbar"}<small class="leise">70 % abziehbar, 30 % nicht (Gesetz). Für jede Bewirtung brauchst du Anlass und Gäste schriftlich.</small>{/if}</td>
            {#if z.cent || z.vergleich}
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

{#if e.anzahl === 0}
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
  {#if e.pruefen.length}
    <div class="warnung block" role="note">
      <b>Bitte prüfen:</b>
      <ul>{#each e.pruefen as p (p.titel)}<li><b>{p.titel}</b> (Zeile {p.zeile}, {euro(p.cent)}): {p.text}</li>{/each}</ul>
    </div>
  {/if}
  {#if !e.koerperschaft}
    {@render tabelle("3. Ermittlung des Gewinns", e.gewinn, true)}
  {/if}

  <details class="karte block">
    <summary>Was Papierkram (noch) nicht einträgt</summary>
    <ul class="klein">
      <li><b>Steuerfreie Stipendien (Zeile 80):</b> Ein Stipendium kann steuerfrei sein (§ 3 Nr. 44 EStG), z. B. mit Bescheinigung des Förderers. Das entscheidet Papierkram nicht – frag im Zweifel deine Steuerberatung.</li>
      <li><b>Ausgaben-Pauschale (Zeile 24):</b> Nur für hauptberuflich Schreibende und Journalist:innen (30 % der Einnahmen, höchstens 3.600 €) oder für künstlerische, schriftstellerische oder wissenschaftliche <b>Neben</b>tätigkeit (25 %, höchstens 900 €). Dann statt der echten Ausgaben. Hauptberufliche Künstler:innen setzen die echten Ausgaben ab.</li>
      <li><b>Arbeitszimmer und Homeoffice-Tage (Zeilen 66 und 67),</b> Fahrten mit dem eigenen Auto (Zeile 72, 0,30 € je Kilometer), Fahrten zwischen Wohnung und Atelier (Zeilen 73 und 74), Verpflegungspauschalen auf Reisen (Zeile 65): kommen in einer der nächsten Etappen.</li>
      <li><b>Entnahmen und Einlagen (Zeilen 107 und 108)</b> – kommen ebenfalls später.</li>
    </ul>
    <p class="klein leise">Quelle: {e.vordruck.quelle}.</p>
  </details>
{/if}

<style>
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  .klein-titel{font-size:var(--fs-sm);font-weight:400}
  .kopf{margin-bottom:12px}
  .unter{margin:0}
  .zeile{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
  .jahr{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .jahr select{width:auto}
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
