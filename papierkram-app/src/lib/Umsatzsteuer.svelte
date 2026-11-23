<script>
  // Seite „Umsatzsteuer“ (P7a): rechnet aus den Buchungen die Zahlen für die
  // Umsatzsteuer-Voranmeldung aus – je Monat oder Quartal, mit Abgabe-Frist.
  // Papierkram sendet nichts ans Finanzamt: Man tippt die Zahlen in
  // „Mein ELSTER“ ab. Die Rechnung steht in ust.js (getestet mit Handrechnung).
  // Abschließen (festhalten, was gemeldet wurde) kommt in P7b.
  import { kennzahlen, zeitraeume, faelligkeit, steuerDatum } from "./ust.js";
  import { vordruckFuer } from "./werte.js";
  import { ZEITRAEUME } from "./buchhaltung.js";
  import { euro, datumDE, heute } from "./geld.js";

  let { bh, zuEinstellungen } = $props();

  const regel = $derived(bh.ust?.art === "regel");
  const art = $derived(bh.ust?.zeitraum ?? "quartal");
  const versteuerung = $derived(bh.ust?.versteuerung === "soll" ? "soll" : "ist");
  const dauerfrist = $derived(Boolean(bh.ust?.dauerfrist) && art !== "jahr");
  const tag = heute();

  // Jahre, in denen es Buchungen gibt – und das laufende.
  const jahre = $derived.by(() => {
    const s = new Set([Number(tag.slice(0, 4))]);
    for (const b of bh.journal ?? []) {
      const d = b.ust_schluessel ? steuerDatum(b, versteuerung) : null;
      if (d) s.add(Number(d.slice(0, 4)));
    }
    return [...s].sort((a, b) => b - a);
  });
  let jahr = $state(Number(tag.slice(0, 4)));

  const liste = $derived(
    zeitraeume(jahr, art).map((zr) => ({
      ...zr,
      frist: faelligkeit(zr, dauerfrist),
      vorbei: zr.bis < tag,
      laeuft: zr.von <= tag && tag <= zr.bis,
      k: kennzahlen(bh, zr),
    })),
  );
  const vordruck = $derived(vordruckFuer(jahr));

  // Gewählter Zeitraum: anfangs der, der als Nächstes abzugeben ist (Frist
  // noch nicht vorbei) – also auch der laufende. Sonst der letzte des Jahres.
  let gewaehlt = $state(null);
  const aktuell = $derived(
    liste.find((z) => z.id === gewaehlt) ?? liste.find((z) => z.frist && z.frist >= tag) ?? liste[liste.length - 1],
  );
  const ohneSteuerart = $derived(liste.reduce((n, z) => n + z.k.ohne_steuerart, 0));

  /** So, wie ELSTER den Wert haben will: ganze Euro ohne Punkte, sonst mit Komma. */
  function elsterText(cent, ganz) {
    if (ganz) return String(Math.trunc(cent / 100));
    return (cent / 100).toFixed(2).replace(".", ",");
  }

  // Zeilen zum Abtippen: je Feld eine Zeile, bei § 13b dazu das Steuer-Feld.
  const zeilen = $derived.by(() => {
    const z = [];
    for (const f of aktuell.k.felder) {
      z.push({ kz: f.kz, titel: f.titel, hilfe: f.hilfe, text: elsterText(f.wert_cent, f.ganze_euro), cent: f.wert_cent, ganz: f.ganze_euro, anzahl: f.anzahl,
        elster: f.steuer_cent !== undefined && !f.steuer_kz ? f.steuer_cent : null });
      if (f.steuer_kz) z.push({ kz: f.steuer_kz, titel: "Steuer darauf (19 %)", hilfe: "mit Cent", text: elsterText(f.steuer_cent, false), cent: f.steuer_cent, ganz: false, anzahl: null, elster: null });
    }
    return z;
  });

  let kopiert = $state("");
  let kopierFehler = $state(false);
  async function kopieren(z) {
    kopierFehler = false;
    try {
      await navigator.clipboard.writeText(z.text);
      kopiert = z.kz;
      setTimeout(() => { if (kopiert === z.kz) kopiert = ""; }, 1800);
    } catch {
      kopierFehler = true;
    }
  }
</script>

<div class="kopf">
  <h1>Umsatzsteuer</h1>
  <p class="unter leise">Voranmeldung {ZEITRAEUME[art] ?? art}{dauerfrist ? " · mit Dauerfristverlängerung" : ""} · Steuer fällig {versteuerung === "soll" ? "mit der Rechnung" : "wenn das Geld da ist"}
    · <button class="link" onclick={zuEinstellungen}>ändern</button></p>
</div>

{#if !regel}
  <div class="karte block">
    <p>Als Kleinunternehmer:in meldest du keine Umsatzsteuer. Diese Seite brauchst du nur, wenn du Umsatzsteuer ausweist (Einstellungen → Umsatzsteuer).</p>
  </div>
{:else}
  <div class="hinweis block">
    <b>Vorschlag zum Abtippen – bitte prüfen.</b> Papierkram rechnet aus deinen Buchungen. Es ersetzt keine Steuerberatung
    und sendet nichts ans Finanzamt: Die Meldung gibst du selbst in „Mein ELSTER“ ab.
  </div>
  {#if ohneSteuerart}
    <div class="warnung block" role="note">⚠ <b>{ohneSteuerart === 1 ? "Eine Buchung" : `${ohneSteuerart} Buchungen`} in {jahr} {ohneSteuerart === 1 ? "zählt" : "zählen"} hier nicht mit:</b>
      {ohneSteuerart === 1 ? "Sie ist" : "Sie sind"} noch als Kleinunternehmer:in gebucht (ohne Umsatzsteuer). Wenn du in dieser Zeit schon Umsatzsteuer ausgewiesen hast,
      korrigiere sie unter „Buchungen“ und wähle dort die Steuer.</div>
  {/if}
  {#if vordruck.hinweis}<div class="warnung block" role="note">⚠ {vordruck.hinweis}</div>{/if}

  <div class="karte block">
    <div class="zeile">
      <h3>Zeiträume</h3>
      <label class="jahr">Jahr
        <select bind:value={jahr} onchange={() => (gewaehlt = null)}>
          {#each jahre as j}<option value={j}>{j}</option>{/each}
        </select></label>
    </div>
    {#if art === "jahr"}
      <p class="klein">Du meldest die Umsatzsteuer nur einmal im Jahr (mit der Umsatzsteuer-Erklärung). Hier siehst du die Zahlen fürs ganze Jahr – die Erklärung selbst kommt in einer späteren Etappe.</p>
    {/if}
    <table>
      <thead><tr><th>Zeitraum</th><th>Abgeben und zahlen bis</th><th class="betrag">Ergebnis</th><th class="betrag">Buchungen</th></tr></thead>
      <tbody>
        {#each liste as z (z.id)}
          <tr class:an={z.id === aktuell.id}>
            <td><button class="zeitraum" aria-pressed={z.id === aktuell.id} onclick={() => (gewaehlt = z.id)}>{z.kurz}</button>
              {#if z.laeuft}<small class="leise">läuft noch</small>{/if}</td>
            <td class="nowrap">{z.frist ? datumDE(z.frist) : "–"}{#if z.vorbei && z.frist && z.frist >= tag}<small class="bald">jetzt fällig</small>{/if}</td>
            <td class="betrag">{#if !z.k.anzahl}<span class="leise">–</span>{:else if z.k.zahllast_cent >= 0}{euro(z.k.zahllast_cent)}<small class="leise">ans Finanzamt</small>{:else}{euro(-z.k.zahllast_cent)}<small class="leise">zurück</small>{/if}</td>
            <td class="betrag">{z.k.anzahl}{#if z.k.ohne_steuerart}<small class="bald">+ {z.k.ohne_steuerart} ohne Steuer</small>{/if}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="karte block" aria-live="polite">
    <h3>{aktuell.titel}</h3>
    {#if aktuell.laeuft}<p class="klein leise">Dieser Zeitraum läuft noch – die Zahlen ändern sich mit jeder neuen Buchung.</p>{/if}

    <h4><span class="nr">1</span> Was heißt das?</h4>
    {#if aktuell.k.ohne_steuerart}
      <p class="klein bald-text">{aktuell.k.ohne_steuerart === 1 ? "Eine Buchung" : `${aktuell.k.ohne_steuerart} Buchungen`} in diesem Zeitraum ohne Steuerart (aus der Zeit als Kleinunternehmer:in) {aktuell.k.ohne_steuerart === 1 ? "fehlt" : "fehlen"} in diesen Zahlen.</p>
    {/if}
    {#if !aktuell.k.anzahl}
      <p>In diesem Zeitraum gibt es keine Buchungen mit Umsatzsteuer. Abgeben musst du die Meldung trotzdem – dann mit lauter Nullen.</p>
    {:else}
      <dl class="rechnung">
        <dt>Umsatzsteuer, die du eingenommen hast</dt><dd>{euro(aktuell.k.steuer_cent)}</dd>
        <dt>minus Vorsteuer, die du bezahlt hast</dt><dd>− {euro(aktuell.k.vorsteuer_cent)}</dd>
        <dt class="summe">{aktuell.k.zahllast_cent >= 0 ? "Das zahlst du ans Finanzamt" : "Das bekommst du zurück"}</dt>
        <dd class="summe">{euro(Math.abs(aktuell.k.zahllast_cent))}</dd>
      </dl>
      {#if aktuell.frist}<p class="klein">Meldung abgeben und Geld überweisen bis <b>{datumDE(aktuell.frist)}</b>.</p>{/if}
    {/if}

    <h4><span class="nr">2</span> In ELSTER eintragen</h4>
    <p class="klein">In „Mein ELSTER“: Formulare &amp; Leistungen → Umsatzsteuer-Voranmeldung {jahr} → Zeitraum „{aktuell.kurz}“. Dann diese Felder ausfüllen (Feld-Nummern stehen im Formular):</p>
    {#if kopierFehler}<div class="fehler" role="alert">Kopieren hat nicht geklappt – bitte die Zahl abtippen.</div>{/if}
    <table class="felder">
      <thead><tr><th>Feld</th><th>Was</th><th class="betrag">Eintragen</th><th><span class="sr">Kopieren</span></th></tr></thead>
      <tbody>
        {#each zeilen as z (z.kz)}
          <tr>
            <td class="kz">{z.kz}</td>
            <td>{z.titel}<small class="leise">{z.hilfe}{z.anzahl ? ` · aus ${z.anzahl} ${z.anzahl === 1 ? "Buchung" : "Buchungen"}` : ""}</small>
              {#if z.elster !== null && z.cent}<small class="leise">ELSTER rechnet die Steuer selbst aus: {euro(z.elster)}</small>{/if}</td>
            {#if z.cent}
              <td class="betrag wert">{z.text} €</td>
              <td><button class="knopf-2 klein-knopf" aria-label="Feld {z.kz} kopieren" onclick={() => kopieren(z)}>{kopiert === z.kz ? "✓ kopiert" : "Kopieren"}</button></td>
            {:else}
              <td class="betrag leise">leer lassen</td><td></td>
            {/if}
          </tr>
        {/each}
        <tr class="ergebnis">
          <td class="kz">83</td>
          <td>Ergebnis (rechnet ELSTER selbst aus – zum Vergleichen)<small class="leise">Minus heißt: Du bekommst Geld zurück.</small></td>
          <td class="betrag wert">{elsterText(aktuell.k.zahllast_cent, false)} €</td>
          <td></td>
        </tr>
      </tbody>
    </table>
    <p class="klein leise">Felder ohne Zahl lässt du in ELSTER leer. Förderungen, Zuschüsse und Buchungen „ohne Umsatzsteuer“ gehören nicht in die Meldung.
      {#if dauerfrist && art === "monat" && aktuell.id.endsWith("-12")} In der Dezember-Meldung ziehst du die Sondervorauszahlung ab (Feld 39) – das rechnet Papierkram noch nicht mit ein.{/if}</p>
    <p class="klein leise">Festhalten, was du gemeldet hast (und Hinweise, wenn sich danach noch etwas ändert), kommt im nächsten Schritt.</p>
  </div>
{/if}

<style>
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  h4{margin:16px 0 8px;font-size:var(--fs-md, 1rem);display:flex;align-items:center;gap:8px}
  .nr{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-size:var(--fs-xs);font-weight:700}
  .kopf{margin-bottom:12px}
  .unter{margin:0}
  .link{background:none;border:0;padding:0;font:inherit;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:760px}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 10px;line-height:1.45}
  .zeile{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}
  .zeile h3{margin:0}
  .jahr{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .jahr select{width:auto}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  tr.an td{background:var(--marke-violett-tint)}
  .zeitraum{background:none;border:0;padding:0;font:inherit;font-weight:600;color:var(--marke-violett-dunkel);cursor:pointer;text-align:left}
  .zeitraum:hover{text-decoration:underline}
  .bald{display:block;color:var(--sig-warnung-text);font-weight:600}
  .bald-text{color:var(--sig-warnung-text)}
  .nowrap{white-space:nowrap}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .rechnung{display:grid;grid-template-columns:1fr auto;gap:4px 16px;margin:0 0 10px;max-width:460px;font-size:var(--fs-sm)}
  .rechnung dt{margin:0}
  .rechnung dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
  .rechnung .summe{font-weight:700;border-top:1px solid var(--n-rand);padding-top:4px}
  .felder .kz{font-weight:700;font-variant-numeric:tabular-nums;width:3em}
  .felder .wert{font-weight:600}
  .felder .ergebnis td{border-bottom:0;background:var(--n-flaeche-2)}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-xs);white-space:nowrap}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
