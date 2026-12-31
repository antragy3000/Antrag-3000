<script>
  // Formular für eine Buchung – für "Neue Buchung" und für "Korrigieren".
  // Es prüft nur und gibt den Entwurf an `absenden` weiter; gebucht wird
  // in journal.js (buchen/korrigieren).
  import { untrack } from "svelte";
  import { kategorienFuer, kategorie } from "./kategorien.js";
  import { RICHTUNGEN, UST_SCHLUESSEL, ustSchluesselFuer, entwurfPruefen } from "./journal.js";
  import { centLesen, eingabeText, euro, heute } from "./geld.js";
  import { gemeldetAm, meldungTitel, steuerDatum, zaehltInMeldung, zahlungSteuerDatum } from "./ust.js";
  import { rechnungZuBuchung } from "./zahlungen.js";
  import { einnahmePruefen } from "./ku.js";
  import { SPHAEREN, mitSphaeren, sphaereVorschlag, vorschlagHinweis } from "./sphaeren.js";
  import { PAUSCHALEN, NEUE_PERSON, mitPauschalen, pauschaleMoeglich, pauschaleStand, personenSortiert, personName } from "./personen.js";

  // bankzeile: Buchung zu einer Kontobewegung (Bank-Seite). Dann stehen
  // Betrag und Konto fest – die Buchung muss das Konto genau so bewegen
  // wie der Kontoauszug (sonst stimmt der Kontostand nie).
  // rechnung: die Buchung ist eine Zahlung zu dieser Rechnung (P9b-2) – dann
  // zählt sie bei Soll-Versteuerung meist gar nicht selbst (die Rechnung zählt).
  let { bh, start = null, knopf = "Buchen", absenden, abbrechen, weiterKnopf = false, bankzeile = null, rechnung = null } = $props();
  const bk = untrack(() => bankzeile?.konto ?? null);
  const eingang = untrack(() => (bankzeile ? bankzeile.betrag_cent > 0 : null));
  const erlaubt = bk ? (eingang ? ["einnahme", "umbuchung"] : ["ausgabe", "umbuchung"]) : Object.keys(RICHTUNGEN);

  const regel = untrack(() => bh.ust?.art === "regel");
  function anfang() {
    const s = start ?? {};
    return {
      richtung: s.richtung ?? "ausgabe",
      betrag: s.betrag_cent ? eingabeText(s.betrag_cent) : "",
      zahlungsdatum: s.zahlungsdatum ?? heute(),
      belegdatum: s.belegdatum ?? "",
      text: s.text ?? "",
      kategorie: s.kategorie ?? "",
      konto: s.konto ?? "bank",
      gegenkonto: s.gegenkonto ?? "",
      ust_schluessel: s.ust_schluessel ?? (regel ? "19" : "ku"),
      sphaere: s.sphaere ?? "",
      pauschale: s.pauschale ?? "",
      person: s.person ?? "",
      person_neu: "",
    };
  }
  let e = $state(untrack(anfang));
  let fehler = $state({});
  let allgemein = $state("");
  let arbeitet = $state(false);
  let betragFeld = $state(null);
  let weiterFokus = false;
  // Nach "… und nächste" zurück ins Betragsfeld (das gesperrte Formular
  // hat den Fokus beim Speichern verloren).
  $effect(() => { if (!arbeitet && weiterFokus) { weiterFokus = false; betragFeld?.focus(); } });
  let mehrOffen = $state(untrack(() => Boolean(start?.belegdatum) || String(start?.ust_schluessel ?? "").startsWith("13b")));

  let kategorien = $derived(kategorienFuer(e.richtung, bh.rechtsform));
  let katHilfe = $derived((kategorie(e.kategorie)?.hilfe ?? "") + (pauschaleMoeglich(bh, e) ? " Auch Übungsleiter- und Ehrenamtspauschalen – die wählst du darunter." : ""));
  // Passt die Kategorie nicht mehr zur Richtung, wird sie geleert.
  $effect(() => {
    if (e.kategorie && !kategorien.some((k) => k.id === e.kategorie)) e.kategorie = "";
  });
  // Welche Steuer-Arten zur Richtung passen (Einnahme: steuerfrei/Förderung,
  // Ausgabe: Firma aus dem Ausland). Passt die gewählte nicht mehr: die erste
  // (19 % bzw. bei Kleinunternehmer:innen „normale Rechnung“).
  let ustArten = $derived(e.richtung === "umbuchung" ? [] : ustSchluesselFuer(bh, e.richtung));
  $effect(() => {
    if (ustArten.length && e.ust_schluessel && !ustArten.includes(e.ust_schluessel)) e.ust_schluessel = ustArten[0];
  });
  // Kleinunternehmer:innen sehen bei Ausgaben nur die Frage „aus dem Ausland?“ (§ 13b, P7c).
  const KU_TEXT = { ku: "nein – normale Rechnung", "13b_eu": "ja – Firma aus der EU (§ 13b)", "13b": "ja – Firma außerhalb der EU (§ 13b)" };
  const KU_HILFE = {
    ku: "„Ja“ nur, wenn auf der Rechnung keine Umsatzsteuer steht und „Reverse Charge“ oder „Steuerschuldnerschaft des Leistungsempfängers“ vermerkt ist.",
    "13b_eu": "Dann musst du für dieses Quartal 19 % Umsatzsteuer melden und zahlen – auch als Kleinunternehmer:in, ohne sie abziehen zu dürfen. Papierkram zeigt es dir unter „Umsatzsteuer“.",
    "13b": "Dann musst du für dieses Quartal 19 % Umsatzsteuer melden und zahlen – auch als Kleinunternehmer:in, ohne sie abziehen zu dürfen. Papierkram zeigt es dir unter „Umsatzsteuer“.",
  };
  const UST_HILFE = {
    "19": "Steht auf der Rechnung.",
    "7": "Steht auf der Rechnung. Künstlerische Leistungen haben oft 7 %.",
    "0": "Z. B. Briefmarken oder Gebühren – es ist keine Umsatzsteuer drin.",
    frei: "Z. B. Theater oder Konzert mit Bescheinigung der Landesbehörde (§ 4 Nr. 20). Kommt in Feld 48 der Voranmeldung.",
    nicht_steuerbar: "Förderung, Zuschuss oder Spende ohne Gegenleistung – gehört nicht in die Voranmeldung.",
    "13b_eu": "Die Rechnung hat keine deutsche Steuer (z. B. Software-Abo aus Irland). Die Steuer zahlst du selbst – und ziehst sie gleich wieder ab.",
    "13b": "Wie bei Firmen aus der EU, nur von außerhalb (z. B. USA, Schweiz). Die Steuer zahlst du selbst – und ziehst sie gleich wieder ab.",
  };
  // Bereich eines gemeinnützigen Vereins (P10a). Papierkram schlägt ihn nach
  // der Kategorie vor. Ein gespeicherter Bereich (Korrigieren, Zahlung zu einer
  // Rechnung) oder eine eigene Wahl wird NIE vom Vorschlag überschrieben.
  const mitBereich = untrack(() => mitSphaeren(bh));
  let bereichVonHand = $state(untrack(() => Boolean(start?.sphaere)));
  $effect(() => {
    const k = e.kategorie;
    if (mitBereich && !untrack(() => bereichVonHand)) e.sphaere = sphaereVorschlag(k);
  });
  let bereichHilfe = $derived(
    !e.sphaere ? "Wofür ist das Geld im Verein? Im Zweifel Steuerberatung fragen."
      : !bereichVonHand && vorschlagHinweis(e.kategorie) ? "Vorschlag nach der Kategorie. " + vorschlagHinweis(e.kategorie)
        : SPHAEREN[e.sphaere]?.hilfe ?? "");
  // Übungsleiter-/Ehrenamtspauschale (P10b): nur bei „Honorare an andere“
  // eines gemeinnützigen Vereins. Die Person wird beim Buchen angelegt, wenn
  // sie neu ist (journal.js) – darum braucht das Formular kein eigenes Speichern.
  let pauschaleDa = $derived(pauschaleMoeglich(bh, e));
  let personen = $derived(personenSortiert(bh));
  let pauschalJahr = $derived(Number(String(e.zahlungsdatum).slice(0, 4)) || null);
  let stand = $derived(pauschaleDa && PAUSCHALEN[e.pauschale] && e.person && pauschalJahr
    ? pauschaleStand(bh, { person: e.person, art: e.pauschale, jahr: pauschalJahr, betrag_cent: centLesen(e.betrag) ?? 0, ohneLfdnr: start?.lfdnr ?? null })
    : null);
  let wer = $derived(e.person === NEUE_PERSON ? (e.person_neu.trim() || "die neue Person") : personName(bh, e.person));
  let mitSteuer = $derived(e.ust_schluessel === "19" || e.ust_schluessel === "7");

  // Fällt die Buchung (oder die korrigierte alte Buchung) in einen Zeitraum,
  // der schon ans Finanzamt gemeldet ist? Dann vorher Bescheid sagen: Danach
  // muss dieser Zeitraum neu gemeldet werden (Entscheidung P7: berichtigte Meldung).
  const vs = untrack(() => bh.ust?.versteuerung);
  // Zahlung zu einer Rechnung (neu oder beim Korrigieren)? Dann gilt deren Steuer-Tag.
  const zuRechnung = untrack(() => rechnung ?? (start?.lfdnr ? rechnungZuBuchung(bh, start.lfdnr) : null));
  const steuerTag = (x) => (zuRechnung && x.richtung === "einnahme" ? zahlungSteuerDatum(bh, zuRechnung, x) : steuerDatum(x, vs));
  const gemeldetAlt = untrack(() =>
    start?.lfdnr && zaehltInMeldung(start.richtung, start.ust_schluessel, { ku: bh.ust?.art !== "regel", kategorie: start.kategorie }) ? gemeldetAm(bh, steuerTag(start)) : null);
  let gemeldetNeu = $derived(
    zaehltInMeldung(e.richtung, e.ust_schluessel, { ku: bh.ust?.art !== "regel", kategorie: e.kategorie })
      ? gemeldetAm(bh, steuerTag({ richtung: e.richtung, zahlungsdatum: e.zahlungsdatum, belegdatum: e.belegdatum || null, ust_schluessel: e.ust_schluessel }))
      : null);
  let gemeldet = $derived(gemeldetNeu ?? gemeldetAlt);
  // Welcher Tag zählt für die Steuer? (Hinweis unter „Bezahlt am“)
  const sollRechnung = untrack(() => regel && vs === "soll" && zuRechnung && ["19", "7", "frei"].includes(zuRechnung.ust_schluessel));
  let datumHilfe = $derived(
    regel && e.richtung === "ausgabe" ? "Für die Vorsteuer zählt das Rechnungsdatum (unter „Mehr“)."
      : regel && vs === "soll" && e.richtung === "einnahme"
        ? sollRechnung ? "Für die Steuer zählt die Rechnung (Tag der Leistung), nicht diese Zahlung – außer das Geld kommt vor der Leistung (Anzahlung)."
          : zuRechnung ? "Für die Steuer zählt der Tag der Zahlung." : "Für die Steuer zählt das Rechnungsdatum (unter „Mehr“), ohne Rechnungsdatum der Tag der Zahlung."
        : "Für die Steuer zählt der Tag der Zahlung.");

  // Kleinunternehmer-Wächter (P7c): Würde diese Einnahme eine Grenze
  // überschreiten? Bei „Korrigieren“ zählt die alte Buchung nicht mit.
  let grenze = $derived.by(() => {
    if (regel || e.richtung !== "einnahme") return null;
    const ohneAlte = start?.lfdnr ? { ...bh, journal: bh.journal.filter((b) => b.lfdnr !== start.lfdnr) } : bh;
    return einnahmePruefen(ohneAlte, { richtung: "einnahme", betrag_cent: centLesen(e.betrag) ?? 0, zahlungsdatum: e.zahlungsdatum, kategorie: e.kategorie, ust_schluessel: "ku" });
  });

  function alsEntwurf() {
    return {
      richtung: e.richtung,
      betrag_cent: centLesen(e.betrag) ?? NaN,
      zahlungsdatum: e.zahlungsdatum,
      belegdatum: e.belegdatum || null,
      text: e.text,
      kategorie: e.kategorie,
      konto: e.konto,
      gegenkonto: e.gegenkonto,
      ust_schluessel: regel || e.richtung === "ausgabe" ? e.ust_schluessel : "ku",
      ...(mitBereich && e.richtung !== "umbuchung" ? { sphaere: e.sphaere } : {}),
      ...(pauschaleDa && e.pauschale ? { pauschale: e.pauschale, person: e.person, ...(e.person === NEUE_PERSON ? { person_neu: e.person_neu } : {}) } : {}),
      // Korrektur einer Bank-Buchung bleibt "bank"; sonst von Hand.
      herkunft: bk ? "bank" : (start?.herkunft ?? "hand"),
    };
  }

  /** Richtung wechseln. Bei einer Kontobewegung bleibt deren Konto auf der richtigen Seite. */
  function richtungSetzen(k) {
    e.richtung = k;
    if (!bk) return;
    if (k !== "umbuchung") { e.konto = bk; return; }
    const anderes = bh.konten.find((x) => x.id === "privat" && x.id !== bk)?.id ?? bh.konten.find((x) => x.id !== bk)?.id ?? "";
    if (eingang) { e.gegenkonto = bk; if (!e.konto || e.konto === bk) e.konto = anderes; }
    else { e.konto = bk; if (e.gegenkonto === bk) e.gegenkonto = ""; }
  }

  /**
   * Werte aus einer E-Rechnung eintragen (von außen aufgerufen). Ein schon
   * getippter Text bleibt stehen; alles andere ist nur ein Vorschlag, den
   * man vor dem Buchen prüft. "Bezahlt am" bleibt – das weiß die Rechnung nicht.
   */
  export function uebernehmen(v) {
    if (v.richtung) e.richtung = v.richtung;
    if (v.betrag_cent) e.betrag = eingabeText(v.betrag_cent);
    if (v.belegdatum) { e.belegdatum = v.belegdatum; mehrOffen = true; }
    if (v.text && !e.text.trim()) e.text = v.text.slice(0, 200);
    if (v.ust_schluessel && regel) e.ust_schluessel = v.ust_schluessel;
    fehler = {};
  }

  async function los(ev, weiter = false) {
    ev?.preventDefault();
    allgemein = "";
    const entwurf = alsEntwurf();
    fehler = entwurfPruefen(entwurf, bh);
    if (e.betrag.trim() && centLesen(e.betrag) === null) fehler.betrag_cent = "Das ist kein Betrag. Schreib ihn z. B. so: 1.234,56";
    if (Object.keys(fehler).length) return;
    arbeitet = true;
    try {
      await absenden(entwurf, weiter);
      if (weiter) {
        // Für die nächste Buchung bleiben Richtung, Datum und Konto stehen.
        // Die Person wechselt meist – die Art der Pauschale bleibt stehen.
        e = { ...e, betrag: "", text: "", belegdatum: "", person: "", person_neu: "" };
        bereichVonHand = false; // die nächste Kategorie bekommt wieder einen Vorschlag
        weiterFokus = true;
      }
    } catch (err) {
      fehler = err.felder ?? {};
      allgemein = err.felder ? "" : "Das hat nicht geklappt: " + (err.message ?? err);
    } finally { arbeitet = false; }
  }
</script>

<form class="formular" onsubmit={(ev) => los(ev)}>
  <!-- Während des Speicherns gesperrt: sonst würde das Leeren nach
       "… und nächste" schon Getipptes für die nächste Buchung löschen. -->
  <fieldset disabled={arbeitet}>
  <div class="segment" role="radiogroup" aria-label="Art der Buchung">
    {#each Object.entries(RICHTUNGEN).filter(([k]) => erlaubt.includes(k)) as [k, t]}
      <button type="button" role="radio" aria-checked={e.richtung === k} class:an={e.richtung === k} onclick={() => richtungSetzen(k)}>{t}</button>
    {/each}
  </div>
  {#if e.richtung === "umbuchung"}
    <p class="hilfe">Geld zwischen deinen eigenen Konten, z. B. Bargeld abheben{bh.rechtsform !== "verein" ? " oder privates Geld einzahlen" : ""}. Zählt nicht als Einnahme oder Ausgabe.</p>
  {/if}

  <div class="zwei">
    <div class="feld" class:falsch={fehler.betrag_cent}><label for="b-betrag">Betrag{regel && e.richtung !== "umbuchung" ? (mitSteuer ? " (brutto, mit Steuer)" : " (wie auf der Rechnung)") : ""}</label>
      <input id="b-betrag" bind:this={betragFeld} bind:value={e.betrag} placeholder="0,00" inputmode="decimal" autocomplete="off" readonly={Boolean(bk)} />
      {#if fehler.betrag_cent}<em>{fehler.betrag_cent}</em>{:else if bk}<small class="hilfe">So steht es auf dem Kontoauszug.</small>{/if}</div>
    <div class="feld" class:falsch={fehler.zahlungsdatum}><label for="b-datum">Bezahlt am</label>
      <input id="b-datum" type="date" bind:value={e.zahlungsdatum} />
      {#if fehler.zahlungsdatum}<em>{fehler.zahlungsdatum}</em>{:else}<small class="hilfe">{datumHilfe}</small>{/if}</div>
  </div>

  <div class="feld" class:falsch={fehler.text}><label for="b-text">Was war das?</label>
    <input id="b-text" bind:value={e.text} placeholder={e.richtung === "einnahme" ? "z. B. Gage Konzert Kulturhaus" : e.richtung === "ausgabe" ? "z. B. Holz für Bühnenbild" : "z. B. Bargeld abgehoben"} />
    {#if fehler.text}<em>{fehler.text}</em>{/if}</div>

  {#if e.richtung === "umbuchung"}
    <div class="zwei">
      <div class="feld" class:falsch={fehler.konto}><label for="b-von">Von</label>
        <select id="b-von" bind:value={e.konto} disabled={Boolean(bk) && !eingang}>{#each bh.konten as k}<option value={k.id}>{k.name}</option>{/each}</select></div>
      <div class="feld" class:falsch={fehler.gegenkonto}><label for="b-nach">Nach</label>
        <select id="b-nach" bind:value={e.gegenkonto} disabled={Boolean(bk) && eingang}><option value="" disabled>bitte wählen</option>{#each bh.konten as k}<option value={k.id}>{k.name}</option>{/each}</select>
        {#if fehler.gegenkonto}<em>{fehler.gegenkonto}</em>{/if}</div>
    </div>
  {:else}
    <div class="feld" class:falsch={fehler.kategorie}><label for="b-kat">Wofür? (Kategorie)</label>
      <select id="b-kat" bind:value={e.kategorie}>
        <option value="" disabled>bitte wählen</option>
        {#each kategorien as k}<option value={k.id}>{k.titel}</option>{/each}
      </select>
      {#if fehler.kategorie}<em>{fehler.kategorie}</em>{:else if katHilfe}<small class="hilfe">{katHilfe}</small>{/if}</div>

    {#if mitBereich}
      <div class="feld" class:falsch={fehler.sphaere}><label for="b-bereich">Bereich im Verein</label>
        <select id="b-bereich" bind:value={e.sphaere} onchange={() => (bereichVonHand = true)}>
          <option value="" disabled>bitte wählen</option>
          {#each Object.entries(SPHAEREN) as [id, s]}<option value={id}>{s.titel}</option>{/each}
        </select>
        {#if fehler.sphaere}<em>{fehler.sphaere}</em>{:else if bereichHilfe}<small class="hilfe">{bereichHilfe}</small>{/if}</div>
    {/if}

    {#if pauschaleDa}
      <div class="feld" class:falsch={fehler.pauschale}><label for="b-pauschale">Steuerfreie Pauschale?</label>
        <select id="b-pauschale" bind:value={e.pauschale}>
          <option value="">nein – normales Honorar</option>
          {#each Object.entries(PAUSCHALEN) as [id, x]}<option value={id}>{x.titel} ({x.paragraf})</option>{/each}
        </select>
        {#if fehler.pauschale}<em>{fehler.pauschale}</em>{:else}<small class="hilfe">{PAUSCHALEN[e.pauschale]?.hilfe ?? "Bekommt die Person das Geld als Übungsleiter- oder Ehrenamtspauschale? Dann zählt Papierkram je Person und Jahr mit."}</small>{/if}</div>
      {#if e.pauschale}
        <div class="feld" class:falsch={fehler.person}><label for="b-person">Person</label>
          <select id="b-person" bind:value={e.person}>
            <option value="" disabled>bitte wählen</option>
            {#each personen as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            <option value={NEUE_PERSON}>+ neue Person …</option>
          </select>
          {#if e.person === NEUE_PERSON}
            <input class="neu-person" bind:value={e.person_neu} aria-label="Name der neuen Person" placeholder="Vor- und Nachname" autocomplete="off" />
          {/if}
          {#if fehler.person}<em>{fehler.person}</em>
          {:else if stand && stand.grenze_cent !== null}<small class="hilfe">{pauschalJahr} {e.person === NEUE_PERSON ? "" : `bisher ${euro(stand.bisher_cent)}, `}mit dieser Buchung {euro(stand.mit_cent)} von {euro(stand.schwelle_cent)}{stand.erklaerung && stand.schwelle_cent < stand.grenze_cent ? " (laut Erklärung)" : ""}.</small>
          {:else if stand}<small class="hilfe">Die Grenze für {pauschalJahr} hat Papierkram noch nicht geprüft.</small>{/if}</div>
      {/if}
    {/if}

    {#if regel}
      <div class="feld" class:falsch={fehler.ust_schluessel}><label for="b-ust">Umsatzsteuer im Betrag</label>
        <select id="b-ust" bind:value={e.ust_schluessel}>
          {#each ustArten as k}<option value={k}>{UST_SCHLUESSEL[k]}</option>{/each}
        </select>
        <small class="hilfe">{UST_HILFE[e.ust_schluessel] ?? ""}</small></div>
    {/if}

    <details bind:open={mehrOffen}>
      <summary>Mehr (Konto, Rechnungsdatum{!regel && e.richtung === "ausgabe" ? ", Rechnung aus dem Ausland" : ""})</summary>
      {#if !regel && e.richtung === "ausgabe"}
        <div class="feld" class:falsch={fehler.ust_schluessel}><label for="b-ausland">Rechnung aus dem Ausland ohne deutsche Steuer?</label>
          <select id="b-ausland" bind:value={e.ust_schluessel}>
            {#each ustArten as k}<option value={k}>{KU_TEXT[k] ?? UST_SCHLUESSEL[k]}</option>{/each}
          </select>
          <small class="hilfe">{KU_HILFE[e.ust_schluessel] ?? ""}</small></div>
      {/if}
      <div class="zwei">
        <div class="feld"><label for="b-konto">Konto</label>
          <select id="b-konto" bind:value={e.konto} disabled={Boolean(bk)}>{#each bh.konten as k}<option value={k.id}>{k.name}</option>{/each}</select></div>
        <div class="feld" class:falsch={fehler.belegdatum}><label for="b-bdatum">Rechnungsdatum (wenn anders)</label>
          <input id="b-bdatum" type="date" bind:value={e.belegdatum} />
          {#if fehler.belegdatum}<em>{fehler.belegdatum}</em>{/if}</div>
      </div>
    </details>
  {/if}

  {#if grenze}
    <div class="grenze" class:hart={grenze.art === "grenze"} role="note">⚠ <b>Kleinunternehmer-Grenze:</b> {grenze.text}
      {#if grenze.art === "grenze"} Buchen kannst du trotzdem – sprich am besten mit dem Finanzamt oder einer Steuerberatung und stell danach in den Einstellungen auf „mit Umsatzsteuer“ um.{/if}</div>
  {/if}
  {#if stand?.ueber}
    <div class="grenze" role="note">⚠ <b>Über der Pauschale:</b> Mit dieser Buchung bekommt {wer} {pauschalJahr} {euro(stand.mit_cent)} als {PAUSCHALEN[e.pauschale].titel} – mehr als {euro(stand.schwelle_cent)}{stand.erklaerung && stand.schwelle_cent < (stand.grenze_cent ?? Infinity) ? " laut Erklärung" : ""}. Der Teil darüber ist nicht steuerfrei.
      Buchen kannst du trotzdem – kläre bitte mit einer Steuerberatung, wie der Rest versteuert wird (z. B. als Minijob oder Honorar).</div>
  {/if}
  {#if stand && !stand.erklaerung}
    <div class="gemeldet" role="note">Für {pauschalJahr} ist noch keine <b>Erklärung</b> von {wer} eingetragen, dass sie die {PAUSCHALEN[e.pauschale].titel} nicht schon woanders nutzt. Lass sie dir schriftlich geben (Pflicht, wenn die Person beim Verein angestellt ist) und trag sie auf der Seite „Personen“ ein.</div>
  {/if}
  {#if pauschaleDa && e.pauschale && e.sphaere === "wgb"}
    <div class="grenze" role="note">⚠ Für Arbeit im <b>wirtschaftlichen Geschäftsbetrieb</b> (z. B. Getränkeverkauf) gibt es die Pauschale in der Regel nicht – sie setzt voraus, dass die Arbeit den gemeinnützigen Zweck fördert{e.pauschale === "uebungsleiter" ? " (R 3.26 Abs. 5 LStR)" : ""}. Prüf bitte den Bereich oder buche ein normales Honorar; im Zweifel Steuerberatung fragen.</div>
  {/if}
  {#if gemeldet}
    <div class="gemeldet" role="note">⚠ <b>{meldungTitel(gemeldet)} ist schon ans Finanzamt gemeldet.</b>
      Du kannst trotzdem buchen – danach zeigt dir Papierkram, dass du diesen Zeitraum neu melden musst (berichtigte Meldung).</div>
  {/if}
  </fieldset>
  {#if allgemein}<div class="fehler">{allgemein}</div>{/if}
  <div class="knoepfe-links">
    <button class="knopf" disabled={arbeitet}>{arbeitet ? "Bitte warten …" : knopf}</button>
    {#if weiterKnopf}<button type="button" class="knopf-2" disabled={arbeitet} onclick={() => los(null, true)}>{knopf} und nächste</button>{/if}
    {#if abbrechen}<button type="button" class="knopf-2" onclick={abbrechen}>Abbrechen</button>{/if}
  </div>
</form>

<style>
  .segment{display:inline-flex;border:1px solid var(--n-rand);border-radius:var(--radius);overflow:hidden;margin-bottom:12px}
  .segment button{background:#fff;border:0;padding:7px 14px;font:inherit;cursor:pointer;color:var(--n-text-2)}
  .segment button+button{border-left:1px solid var(--n-rand)}
  .segment button.an{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-weight:600}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin:4px 0 0}
  p.hilfe{margin:-4px 0 12px}
  .falsch input,.falsch select{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  fieldset{border:0;margin:0;padding:0;min-width:0}
  details{margin-bottom:12px}
  summary{cursor:pointer;color:var(--marke-violett-dunkel);font-size:var(--fs-sm);margin-bottom:8px}
  .knoepfe-links{display:flex;gap:8px;flex-wrap:wrap}
  .neu-person{margin-top:6px}
  .grenze{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:12px}
  .grenze.hart{background:var(--sig-gefahr-bg);border-color:var(--sig-gefahr-rand);color:var(--sig-gefahr-text)}
  .gemeldet{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:12px}
</style>
