<script>
  // Seite „Umsatzsteuer“ (P7a): rechnet aus den Buchungen die Zahlen für die
  // Umsatzsteuer-Voranmeldung aus – je Monat oder Quartal, mit Abgabe-Frist.
  // Papierkram sendet nichts ans Finanzamt: Man tippt die Zahlen in
  // „Mein ELSTER“ ab. Die Rechnung steht in ust.js (getestet mit Handrechnung).
  // Schritt ③ (P7b): nach dem Abschicken abschließen; ändert sich danach
  // etwas im Zeitraum, zeigt die Seite „neu melden“ mit den Unterschieden.
  // P7c: Kleinunternehmer:innen sehen hier nur ihre Auslands-Leistungen (§ 13b).
  import { zeitraeume, faelligkeit, steuerDatum, stand, abschliessen, meldeArt, mitDauerfrist, wechselHinweis, mitSollRechnungen, sollPosten, doppeltVerdacht } from "./ust.js";
  import { hat13b } from "./ku.js";
  import { vordruckFuer } from "./werte.js";
  import { ZEITRAEUME } from "./buchhaltung.js";
  import { euro, datumDE, heute } from "./geld.js";
  import { untrack } from "svelte";

  // start: Zeitraum-ID (z. B. „2026-Q4“), wenn man aus der Übersicht kommt.
  let { bh, aendern, appVersion, start = null, zuEinstellungen } = $props();

  const regel = $derived(bh.ust?.art === "regel");
  const ku = $derived(!regel);
  const art = $derived(meldeArt(bh));
  const versteuerung = $derived(bh.ust?.versteuerung === "soll" ? "soll" : "ist");
  const dauerfrist = $derived(mitDauerfrist(bh));
  const tag = heute();
  // Soll: offene Rechnung + nicht verbundene Einnahme über genau den Betrag -> zählt evtl. doppelt
  const doppelt = $derived(doppeltVerdacht(bh, tag));

  // Jahre, in denen es Buchungen gibt – und das laufende. Bei Soll-Versteuerung
  // auch die Jahre, in denen Rechnungen zählen (Tag der Leistung, P9b-2).
  const jahre = $derived.by(() => {
    const s = new Set([Number(tag.slice(0, 4))]);
    for (const b of bh.journal ?? []) {
      const d = b.ust_schluessel ? steuerDatum(b, versteuerung) : null;
      if (d) s.add(Number(d.slice(0, 4)));
    }
    if (mitSollRechnungen(bh)) for (const p of sollPosten(bh).posten) if (p.datum) s.add(Number(p.datum.slice(0, 4)));
    return [...s].sort((a, b) => b - a);
  });
  let jahr = $state(Number((untrack(() => start) ?? tag).slice(0, 4)));

  const liste = $derived(
    zeitraeume(jahr, art).map((zr) => ({
      ...zr,
      frist: faelligkeit(zr, dauerfrist),
      vorbei: zr.bis < tag,
      laeuft: zr.von <= tag && tag <= zr.bis,
      ...stand(bh, zr, tag),
    })),
  );
  const vordruck = $derived(vordruckFuer(jahr));

  // Gewählter Zeitraum: anfangs, was zu tun ist (neu melden, dann offen und
  // fällig), sonst der, der als Nächstes abzugeben ist (auch der laufende).
  let gewaehlt = $state(untrack(() => start));
  const aktuell = $derived(
    liste.find((z) => z.id === gewaehlt)
      ?? liste.find((z) => z.status === "neu_melden")
      ?? liste.find((z) => z.status === "offen" && z.frist >= tag)
      ?? liste.find((z) => z.frist && z.frist >= tag && z.status !== "gemeldet")
      ?? liste[liste.length - 1],
  );
  const ohneSteuerart = $derived(liste.reduce((n, z) => n + z.k.ohne_steuerart, 0));
  // Feld 70 „Datum des Wechsels“ (von Kleinunternehmer:in zur Regelbesteuerung)
  const wechsel = $derived(aktuell.status === "gemeldet" ? null : wechselHinweis(bh, aktuell));

  /** So, wie ELSTER den Wert haben will: ganze Euro ohne Punkte, sonst mit Komma. */
  function elsterText(cent, ganz) {
    if (ganz) return String(Math.trunc(cent / 100));
    return (cent / 100).toFixed(2).replace(".", ",");
  }

  /** „3 Buchungen und 1 Rechnung“ – Rechnungen zählen nur bei Soll-Versteuerung selbst. */
  function herkunft(anzahl, rechnungen = 0) {
    const b = anzahl - rechnungen, teile = [];
    if (b) teile.push(`${b} ${b === 1 ? "Buchung" : "Buchungen"}`);
    if (rechnungen) teile.push(`${rechnungen} ${rechnungen === 1 ? "Rechnung" : "Rechnungen"}`);
    return teile.join(" und ");
  }

  // Zeilen zum Abtippen: je Feld eine Zeile, bei § 13b dazu das Steuer-Feld.
  const zeilen = $derived.by(() => {
    const z = [];
    for (const f of aktuell.k.felder) {
      z.push({ kz: f.kz, titel: f.titel, hilfe: f.hilfe, text: elsterText(f.wert_cent, f.ganze_euro), cent: f.wert_cent, ganz: f.ganze_euro, anzahl: f.anzahl, rechnungen: f.rechnungen ?? 0,
        elster: f.steuer_cent !== undefined && !f.steuer_kz ? f.steuer_cent : null });
      if (f.steuer_kz) z.push({ kz: f.steuer_kz, titel: "Steuer darauf (19 %)", hilfe: "mit Cent", text: elsterText(f.steuer_cent, false), cent: f.steuer_cent, ganz: false, anzahl: null, elster: null });
    }
    return z;
  });

  // ---- Schritt ③: abschließen ----
  let abgeschickt = $state(false);
  let arbeitet = $state(false);
  let fehler = $state("");
  let erledigt = $state("");
  // Beim Wechsel des Zeitraums: Haken und Meldungen zurücksetzen.
  $effect(() => { aktuell.id; untrack(() => { abgeschickt = false; fehler = ""; }); });
  async function abschliessenKlick() {
    fehler = ""; erledigt = "";
    const zr = aktuell;
    const war = zr.status;
    arbeitet = true;
    try {
      await aendern((alt) => abschliessen(alt, zr, { heute: heute(), jetzt: new Date().toISOString(), appVersion }));
      gewaehlt = zr.id;
      erledigt = war === "neu_melden" ? `Berichtigung für ${zr.kurz} abgeschlossen.` : `${zr.kurz} abgeschlossen.`;
    } catch (e) {
      fehler = "Abschließen hat nicht geklappt: " + (e.message ?? e);
    } finally { arbeitet = false; }
  }
  const STAND = { gemeldet: "✓ gemeldet", neu_melden: "⚠ neu melden", offen: "offen" };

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
  {#if ku}
    <p class="unter leise">Als Kleinunternehmer:in nur für Leistungen aus dem Ausland ohne deutsche Steuer (§ 13b) · Meldung je Quartal</p>
  {:else}
    <p class="unter leise">Voranmeldung {ZEITRAEUME[art] ?? art}{dauerfrist ? " · mit Dauerfristverlängerung" : ""} · Steuer fällig {versteuerung === "soll" ? "mit der Leistung (Soll)" : "wenn das Geld da ist"}
      · <button class="link" onclick={zuEinstellungen}>ändern</button></p>
  {/if}
</div>

{#if ku && !hat13b(bh)}
  <div class="karte block">
    <p>Als Kleinunternehmer:in meldest du keine Umsatzsteuer. Diese Seite brauchst du nur, wenn du Umsatzsteuer ausweist (Einstellungen → Umsatzsteuer)
      oder eine Rechnung aus dem Ausland ohne deutsche Steuer bekommst („Reverse Charge“).</p>
  </div>
{:else}
  {#if ku}
    <div class="karte block">
      <p class="klein">Du bist Kleinunternehmer:in und schreibst selbst keine Umsatzsteuer auf Rechnungen. Bekommst du aber eine Rechnung von einer Firma aus dem Ausland
        <b>ohne</b> deutsche Steuer („Reverse Charge“), musst <b>du</b> die Umsatzsteuer dafür ans Finanzamt melden und zahlen (§ 13b UStG) – und darfst sie nicht wieder abziehen.
        Das gilt nur für die Quartale, in denen es solche Rechnungen gab. In diese Meldung gehören dann laut Anleitung des Finanzamts auch deine eigenen
        (steuerfreien) Einnahmen aus dem Quartal – in Feld 48.</p>
    </div>
  {/if}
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
  {#if doppelt.length}
    <div class="warnung block" role="note">⚠ <b>Zählt hier etwas doppelt?</b> Rechnungen aus Papierkram zählen schon selbst. Diese Einnahmen passen genau zu einer offenen Rechnung, sind aber nicht mit ihr verbunden:
      <ul>{#each doppelt as d (d.nummer + "-" + d.nr)}<li>Buchung Nr. {d.nr} vom {datumDE(d.datum)} über {euro(d.cent)} – Rechnung {d.nummer}</li>{/each}</ul>
      Gehört die Einnahme zur Rechnung, verbinde sie unter „Rechnungen“ → „Zahlung …“ → „Schon gebucht? Verbinden“. Dann zählt nur noch die Rechnung.</div>
  {/if}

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
      <thead><tr><th>Zeitraum</th><th>Abgeben und zahlen bis</th><th class="betrag">Ergebnis</th><th class="betrag">Buchungen</th><th>Stand</th></tr></thead>
      <tbody>
        {#each liste as z (z.id)}
          <tr class:an={z.id === aktuell.id}>
            <td><button class="zeitraum" aria-pressed={z.id === aktuell.id} onclick={() => (gewaehlt = z.id)}>{z.kurz}</button>
              {#if z.laeuft}<small class="leise">läuft noch</small>{/if}</td>
            <td class="nowrap">{z.frist ? datumDE(z.frist) : "–"}{#if z.status === "offen" && z.frist >= tag}<small class="bald">jetzt fällig</small>{:else if z.status === "offen" && z.k.anzahl}<small class="bald">Frist vorbei</small>{/if}</td>
            <td class="betrag">{#if !z.k.anzahl}<span class="leise">–</span>{:else if z.k.zahllast_cent >= 0}{euro(z.k.zahllast_cent)}<small class="leise">ans Finanzamt</small>{:else}{euro(-z.k.zahllast_cent)}<small class="leise">zurück</small>{/if}</td>
            <td class="betrag">{z.k.anzahl - z.k.aus_rechnungen}{#if z.k.aus_rechnungen}<small class="leise">+ {z.k.aus_rechnungen} {z.k.aus_rechnungen === 1 ? "Rechnung" : "Rechnungen"}</small>{/if}{#if z.k.ohne_steuerart}<small class="bald">+ {z.k.ohne_steuerart} ohne Steuer</small>{/if}</td>
            <td class="nowrap" class:ok={z.status === "gemeldet"} class:bald-text={z.status === "neu_melden"}>{z.status === "offen" && !z.k.anzahl && z.frist < tag ? "" : STAND[z.status] ?? ""}</td>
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
    {#if !aktuell.k.anzahl && ku}
      <p>In diesem Quartal gab es keine Rechnungen aus dem Ausland ohne deutsche Steuer – du musst nichts melden.</p>
    {:else if !aktuell.k.anzahl}
      <p>In diesem Zeitraum gibt es keine Buchungen mit Umsatzsteuer. Abgeben musst du die Meldung trotzdem – dann mit lauter Nullen.</p>
    {:else if ku}
      <dl class="rechnung">
        <dt class="summe">Umsatzsteuer auf die Auslands-Leistungen – das zahlst du ans Finanzamt</dt>
        <dd class="summe">{euro(aktuell.k.zahllast_cent)}</dd>
      </dl>
      {#if aktuell.frist}<p class="klein">Meldung abgeben und Geld überweisen bis <b>{datumDE(aktuell.frist)}</b>.</p>{/if}
    {:else}
      <dl class="rechnung">
        <dt>Umsatzsteuer, die du eingenommen hast</dt><dd>{euro(aktuell.k.steuer_cent)}</dd>
        <dt>minus Vorsteuer, die du bezahlt hast</dt><dd>− {euro(aktuell.k.vorsteuer_cent)}</dd>
        <dt class="summe">{aktuell.k.zahllast_cent >= 0 ? "Das zahlst du ans Finanzamt" : "Das bekommst du zurück"}</dt>
        <dd class="summe">{euro(Math.abs(aktuell.k.zahllast_cent))}</dd>
      </dl>
      {#if aktuell.frist}<p class="klein">Meldung abgeben und Geld überweisen bis <b>{datumDE(aktuell.frist)}</b>.</p>{/if}
    {/if}

    {#if aktuell.status !== "nichts"}
    <h4><span class="nr">2</span> In ELSTER eintragen</h4>
    {#if aktuell.status === "neu_melden"}
      <div class="warnung" role="note">
        <b>⚠ {aktuell.kurz} muss neu gemeldet werden.</b> Du hast den Zeitraum am {datumDE(aktuell.letzte.abgeschlossen_am.slice(0, 10))} abgeschlossen.
        Seitdem hat sich eine Buchung in diesem Zeitraum geändert – so passen die Zahlen nicht mehr zur Meldung:
        <table class="vergleich">
          <thead><tr><th>Feld</th><th>Was</th><th class="betrag">gemeldet</th><th class="betrag">jetzt</th></tr></thead>
          <tbody>
            {#each aktuell.aenderungen as a (a.kz)}
              <tr><td class="kz">{a.kz}</td><td>{a.titel}</td><td class="betrag">{euro(a.alt_cent)}</td><td class="betrag"><b>{euro(a.neu_cent)}</b></td></tr>
            {/each}
          </tbody>
        </table>
        Die Berichtigung ist eine ganz normale Voranmeldung für denselben Zeitraum – mit <b>allen</b> Zahlen (nicht nur dem Unterschied) und einer „1“ im Feld 10.
      </div>
    {/if}
    {#if aktuell.status === "gemeldet"}
      <p class="klein">Schon gemeldet – die Zahlen hier sind genau die, die du abgeschickt hast.</p>
    {:else}
      <p class="klein">In „Mein ELSTER“: Formulare &amp; Leistungen → Umsatzsteuer-Voranmeldung {jahr} → Zeitraum „{aktuell.kurz}“. Dann diese Felder ausfüllen (Feld-Nummern stehen im Formular):</p>
    {/if}
    {#if aktuell.k.ausfall?.length}
      <div class="warnung block" role="note">⚠ <b>Zahlungsausfall in diesem Zeitraum</b> ({aktuell.k.ausfall.map((a) => `Rechnung ${a.nummer}: ${euro(a.basis_cent)} ohne Steuer`).join(", ")}). Er ist in den Feldern unten schon abgezogen.
        ELSTER fragt solche Minderungen wegen „Uneinbringlichkeit“ zusätzlich in einem eigenen Feld ab (in den Vordrucken bis 2024: Feld 50). Trag den Betrag dort bitte ebenfalls ein – Papierkram hat dieses Feld im Vordruck {jahr} nicht geprüft, frag im Zweifel deine Steuerberatung.</div>
    {/if}
    {#if wechsel?.art === "jahresbeginn"}
      <div class="hinweis" role="note">
        <b>Feld 70 „Datum des Wechsels“:</b> {jahr - 1} warst du noch Kleinunternehmer:in.
        Hast du zum 1. Januar {jahr} <b>freiwillig</b> auf die Kleinunternehmer-Regel verzichtet, trägst du in dieser ersten Meldung den
        <b>01.01.{jahr}</b> ein (an den Verzicht bist du fünf Jahre gebunden). Musstest du wechseln, weil dein Umsatz {jahr - 1} über 25.000 € lag, bleibt Feld 70 leer.
      </div>
    {/if}
    {#if kopierFehler}<div class="fehler" role="alert">Kopieren hat nicht geklappt – bitte die Zahl abtippen.</div>{/if}
    <table class="felder">
      <thead><tr><th>Feld</th><th>Was</th><th class="betrag">Eintragen</th><th><span class="sr">Kopieren</span></th></tr></thead>
      <tbody>
        {#if aktuell.status === "neu_melden"}
          <tr class="neu"><td class="kz">10</td><td>Berichtigte Anmeldung<small class="leise">sagt dem Finanzamt: Das ersetzt meine frühere Meldung</small></td>
            <td class="betrag wert">1</td><td></td></tr>
        {/if}
        {#if wechsel?.art === "im_jahr"}
          {@const z70 = { kz: "70", text: datumDE(wechsel.datum) }}
          <tr>
            <td class="kz">70</td>
            <td>Datum des Wechsels zur Umsatzsteuer – bitte prüfen<small class="leise">Gemeint ist der Tag der Einnahme, mit der du die Kleinunternehmer-Grenze überschritten hast
              (im ersten Jahr 25.000 €, sonst 100.000 €). Papierkram schlägt deine erste Einnahme mit Umsatzsteuer nach dem Umstellen vor.</small></td>
            <td class="betrag wert">{z70.text}</td>
            <td><button class="knopf-2 klein-knopf" aria-label="Feld 70 kopieren" onclick={() => kopieren(z70)}>{kopiert === "70" ? "✓ kopiert" : "Kopieren"}</button></td>
          </tr>
        {/if}
        {#each zeilen as z (z.kz)}
          <tr>
            <td class="kz">{z.kz}</td>
            <td>{z.titel}<small class="leise">{z.hilfe}{z.anzahl ? ` · aus ${herkunft(z.anzahl, z.rechnungen)}` : ""}</small>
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
      {#if mitSollRechnungen(bh)} Rechnungen, die du in Papierkram geschrieben hast, zählen im Zeitraum der Leistung (bei Anzahlungen: wenn das Geld kam). Zahlungen, die mit der Rechnung verbunden sind (über „Zahlung …“ oder „Als Zahlung buchen“ auf der Seite „Bank“), zählen nicht noch einmal. Skonto und Zahlungsausfall („Rest erledigt“) mindern die Steuer am Tag, den du dort angibst.{/if}
      {#if dauerfrist && art === "monat" && aktuell.id.endsWith("-12")} In der Dezember-Meldung ziehst du die Sondervorauszahlung ab (Feld 39) – das rechnet Papierkram noch nicht mit ein.{/if}</p>
    {/if}

    {#if art !== "jahr" && aktuell.status !== "nichts"}
      <h4><span class="nr">3</span> {aktuell.status === "neu_melden" ? "Berichtigung abgeschickt? Dann abschließen" : aktuell.status === "gemeldet" ? "Abgeschlossen" : `Abgeschickt? Dann ${aktuell.kurz} abschließen`}</h4>
      {#if erledigt && aktuell.status === "gemeldet"}<p class="erfolg" role="status">✓ {erledigt}</p>{/if}
      {#if aktuell.status === "laeuft"}
        <p class="klein">Abschließen kannst du, wenn {aktuell.kurz} vorbei ist und du die Meldung in ELSTER abgeschickt hast.</p>
      {:else if aktuell.status === "gemeldet"}
        <p class="klein">✓ Gemeldet am {datumDE(aktuell.letzte.abgeschlossen_am.slice(0, 10))}{aktuell.letzte.berichtigung ? ` (${aktuell.letzte.berichtigung}. Berichtigung)` : ""}.
          Ergebnis: {aktuell.letzte.zahllast_cent >= 0 ? `${euro(aktuell.letzte.zahllast_cent)} ans Finanzamt` : `${euro(-aktuell.letzte.zahllast_cent)} zurück`}.</p>
        <p class="klein leise">Ändert sich später eine Buchung in diesem Zeitraum, siehst du es hier und in der Übersicht – dann meldest du neu.</p>
      {:else}
        <p class="klein">Abschließen heißt: Papierkram merkt sich, was du gemeldet hast. Buchungen werden dabei nie geändert.
          Ändert sich später doch etwas in {aktuell.kurz} (z. B. eine vergessene Rechnung), sagt dir Papierkram, dass du neu melden musst.</p>
        {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
        <label class="haken"><input type="checkbox" bind:checked={abgeschickt} />
          {aktuell.status === "neu_melden" ? "Ich habe die berichtigte Voranmeldung in ELSTER abgeschickt." : "Ich habe die Voranmeldung in ELSTER abgeschickt."}</label>
        <button class="knopf" disabled={!abgeschickt || arbeitet} onclick={abschliessenKlick}>
          {arbeitet ? "Bitte warten …" : aktuell.status === "neu_melden" ? "Berichtigung abschließen" : `${aktuell.kurz} abschließen`}</button>
        {#if aktuell.status === "neu_melden"}
          {@const diff = aktuell.k.zahllast_cent - aktuell.letzte.zahllast_cent}
          {#if diff}<p class="klein abstand">Nicht vergessen: {diff > 0 ? `${euro(diff)} nachzahlen` : `Du bekommst ${euro(-diff)} zusätzlich zurück`} (Unterschied zur ersten Meldung).</p>{/if}
        {:else if aktuell.k.zahllast_cent > 0 && aktuell.frist}
          <p class="klein abstand">Nicht vergessen: {euro(aktuell.k.zahllast_cent)} bis {datumDE(aktuell.frist)} überweisen (oder Lastschrift).</p>
        {/if}
      {/if}
    {/if}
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
  .felder .neu td{background:var(--sig-warnung-bg)}
  .vergleich{margin:8px 0;background:#fff}
  .vergleich .kz{font-weight:700;width:3em}
  .ok{color:var(--sig-erfolg-text)}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm)}
  .haken{display:flex;gap:8px;align-items:flex-start;font-size:var(--fs-sm);margin:0 0 10px;cursor:pointer}
  .haken input{margin-top:3px}
  .abstand{margin-top:10px}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-xs);white-space:nowrap}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
