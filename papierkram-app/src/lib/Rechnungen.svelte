<script>
  // Seite „Rechnungen“ (P9a): Entwürfe, fertige Rechnungen (versiegeltes PDF),
  // Adressbuch und die Startnummer je Jahr. Rechnen und Prüfen: rechnungen.js.
  // Zahlungen (P9b): Stand je Rechnung, Zahlung buchen, mit vorhandener
  // Buchung verbinden, „Rest erledigt“ – Logik in zahlungen.js.
  // Korrigieren / Stornieren (P9c): Storno-Rechnung (+ neuer Entwurf) – App.svelte rechnungStornieren.
  import RechnungFormular from "./RechnungFormular.svelte";
  import BuchungFormular from "./BuchungFormular.svelte";
  import BelegAnsicht from "./BelegAnsicht.svelte";
  import GrenzeFrage from "./GrenzeFrage.svelte";
  import {
    rechnungsListe, summen, entwurfAnlegen, entwurfLoeschen, alsVorlage, naechsteNummer, startnummerSetzen,
    adresseAnlegen, adresseAendern, adresseLoeschen, adressePruefen, neuFuersAdressbuch, EMPFAENGER_ARTEN, leistungText, stornoGeht,
  } from "./rechnungen.js";
  import { STATUS, REST_GRUENDE, REST_KURZ, karten, rechnungStand, zahlungEntwurf, zahlungBuchen, verbindbareBuchungen, mitBuchungVerbinden, restErledigtSetzen, wiederOffen, ustWechselHinweis,
    kuNachWechsel, restDatumVorschlag, REST_MIT_BERICHTIGUNG, berichtigungsDatum, abschlussDatum,
    rueckzahlungEntwurf, rueckzahlungBuchen, rueckzahlungSteuer, rueckzahlungBereich } from "./zahlungen.js";
  import { SPHAEREN, mitSphaeren } from "./sphaeren.js";
  import { gemeldetAm, meldungTitel, mitSollRechnungen } from "./ust.js";
  import { euro, datumDE, heute, centLesen, eingabeText } from "./geld.js";

  let { bh, appVersion, aendern, fertigstellen, stornieren, pdfErzeugen, belegLesen, zuEinstellungen } = $props();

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
    if (b) ansicht = { name: b.name || `Rechnung_${r.nummer}.pdf`, pruefsumme: b.sha256, laden: () => belegLesen(b) };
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
  // ---------- Zahlungen (P9b) ----------
  const zk = $derived(karten(bh));
  const staende = $derived(new Map(liste.fertig.map((r) => [r.id, rechnungStand(bh, r, heute(), zk)])));
  let zahlungId = $state(null); // Rechnung mit aufgeklapptem Zahlungsbereich
  let zahlModus = $state(null); // null | "buchen" | "verbinden" | "rest"
  let restGrund = $state("");
  let restNotiz = $state("");
  let restDatum = $state("");
  let grenzeWert = $state(null); // Kleinunternehmer-Rechnung nach dem Wechsel: "nein" | "ja"
  let zahlFehler = $state("");
  const soll = $derived(mitSollRechnungen(bh));
  const mitSteuer = (r) => ["19", "7", "frei"].includes(r.ust_schluessel);
  function zahlungAuf(r) {
    zahlungId = zahlungId === r.id && zahlModus !== "storno" ? null : r.id;
    zahlFehler = ""; zahlModus = null;
  }
  function modus(m, st) {
    zahlFehler = ""; zahlModus = zahlModus === m ? null : m;
    restGrund = ""; restNotiz = ""; restDatum = restDatumVorschlag(st, heute()); grenzeWert = null;
  }
  async function zahlungFertig(r, entwurf) {
    const neu = await aendern((alt) => zahlungBuchen(alt, r.id, entwurf, heute(), new Date().toISOString(), appVersion));
    zahlModus = null;
    meldung = `Zahlung zu Rechnung ${r.nummer} gebucht als Nr. ${neu.journal.length}.`;
  }
  async function verbinden(r, nr) {
    zahlFehler = "";
    try {
      await aendern((alt) => mitBuchungVerbinden(alt, r.id, nr, heute(), new Date().toISOString(), appVersion));
      zahlModus = null;
      meldung = `Buchung Nr. ${nr} ist jetzt die Zahlung zu Rechnung ${r.nummer}.`;
    } catch (e) { zahlFehler = e?.message ?? String(e); }
  }
  async function restSetzen(ev, r) {
    ev.preventDefault();
    zahlFehler = "";
    try {
      await aendern((alt) => restErledigtSetzen(alt, r.id, restGrund, restNotiz, heute(), new Date().toISOString(), appVersion, restDatum));
      zahlModus = null;
      meldung = `Rechnung ${r.nummer} ist erledigt.`;
    } catch (e) { zahlFehler = e?.message ?? String(e); }
  }
  async function oeffnen(r) {
    zahlFehler = "";
    try { await aendern((alt) => wiederOffen(alt, r.id, new Date().toISOString(), appVersion, heute())); meldung = `Rechnung ${r.nummer} ist wieder offen.`; }
    catch (e) { zahlFehler = e?.message ?? String(e); }
  }
  // ---------- Rückzahlung (P9c-2) ----------
  let rueckBetrag = $state("");
  let rueckDatum = $state("");
  let rueckKonto = $state("");
  let rueckBereich = $state(""); // nur, wenn die Zahlung keinen Bereich hat (vor P10a gebucht)
  function rueckAuf(r, st) {
    zahlFehler = "";
    zahlModus = zahlModus === "rueck" ? null : "rueck";
    rueckBetrag = eingabeText(st.guthaben); rueckDatum = heute(); rueckKonto = rueckzahlungEntwurf(bh, r, heute()).konto; rueckBereich = "";
  }
  async function rueckBuchen(ev, r) {
    ev.preventDefault();
    zahlFehler = "";
    const cent = centLesen(rueckBetrag);
    if (!(cent > 0)) { zahlFehler = "Bitte gib den Betrag an, z. B. 107,00."; return; }
    try {
      const v = rueckzahlungEntwurf(bh, r, heute());
      const e = { ...v, betrag_cent: -cent, zahlungsdatum: rueckDatum, belegdatum: rueckDatum, konto: rueckKonto, sphaere: v.sphaere || rueckBereich };
      const neu = await aendern((alt) => rueckzahlungBuchen(alt, r.id, e, heute(), new Date().toISOString(), appVersion));
      zahlModus = null;
      meldung = `Rückzahlung zu Rechnung ${r.nummer} gebucht als Nr. ${neu.journal.length}.`;
    } catch (x) { zahlFehler = x?.fehler ? Object.values(x.fehler).join(" ") : x?.message ?? String(x); }
  }

  // ---------- Korrigieren / Stornieren (P9c) ----------
  let stornoArt = $state(null); // null | "korrektur" | "storno"
  let stornoGrund = $state("");
  let stornoLaeuft = $state(false); // Storno verbraucht eine Nummer – nie doppelt abschicken
  const istStorniert = (st) => st.status === "storno" || st.status === "storniert";
  function korrekturAuf(r) {
    zahlFehler = ""; stornoArt = null; stornoGrund = "";
    if (zahlungId === r.id && zahlModus === "storno") { zahlungId = null; zahlModus = null; return; }
    zahlungId = r.id; zahlModus = "storno";
  }
  async function stornoAbschicken(ev, r) {
    ev.preventDefault();
    zahlFehler = "";
    if (!stornoArt) { zahlFehler = "Bitte wähle: korrigieren oder nur stornieren."; return; }
    if (stornoLaeuft) return;
    stornoLaeuft = true;
    try {
      const x = await stornieren(r.id, { grund: stornoGrund, korrektur: stornoArt === "korrektur" });
      zahlungId = null; zahlModus = null;
      const name = r.empfaenger?.name || "die Empfänger:in";
      const an = name.endsWith(".") ? name.slice(0, -1) : name; // „… e. V.“ + Satzende-Punkt
      if (x?.entwurf) {
        offen = x.entwurf.id;
        meldung = `Storno-Rechnung ${x.storno.nummer} ist fertig. Pass jetzt die neue Rechnung an und stell sie fertig – dann schick beide an ${an}.`;
      } else meldung = `Rechnung ${r.nummer} ist storniert. Schick die Storno-Rechnung ${x?.storno?.nummer ?? ""} an ${name} (unter „Ansehen“ zum Drucken oder Speichern).`;
    } catch (e) { zahlFehler = e?.message ?? String(e); }
    finally { stornoLaeuft = false; }
  }
  /** Stornierte Rechnung ohne gültige Nachfolgerin (z. B. Korrektur-Entwurf gelöscht): Ersatz anlegen? */
  function ersatzMoeglich(r, st) {
    if (st.status !== "storniert" || st.kette?.aktuell) return false;
    if (st.kette.glieder.filter((g) => !g.storno_zu).at(-1)?.nummer !== r.nummer) return false;
    return !(bh.rechnungen ?? []).some((x) => !x.nummer && x.ersetzt === r.nummer);
  }
  function ersatzAnlegen(r) {
    zahlungId = null; zahlModus = null;
    neu({ ...alsVorlage(r, heute()), leistung: r.leistung, ersetzt: r.nummer });
  }
  /** Die Rechnungen einer Kette als kurzer Text: „2026-001 (storniert) · 2026-002 (Storno) · 2026-003 (gilt)“. */
  function ketteText(k) {
    return k.glieder.map((g) => `${g.nummer} (${g.storno_zu ? "Storno" : k.storniert.has(g.nummer) ? "storniert" : "gilt"})`).join(" · ");
  }

  function standText(st, r) {
    if (st.status === "storno") return `Storno zu ${r.storno_zu}`;
    if (st.status === "storniert") return st.kette?.aktuell ? `storniert, gilt: ${st.kette.aktuell.nummer}` : "storniert";
    if (st.status === "offen") return st.ueberfaellig ? `überfällig seit ${st.ueberfaellig === 1 ? "1 Tag" : `${st.ueberfaellig} Tagen`}` : `offen, fällig ${datumDE(st.faellig_am)}`;
    if (st.status === "teilweise") return `teilweise bezahlt, offen ${euro(st.offen)}${st.ueberfaellig ? " – überfällig" : ""}`;
    if (st.status === "erledigt") return `erledigt (${REST_KURZ[st.rest?.grund] ?? "Rest"})`;
    return STATUS[st.status];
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
          <span><b>{r.titel || "ohne Betreff"}</b> · {r.empfaenger?.name || "noch ohne Empfänger:in"} · {euro(summen(r).brutto)}{#if r.ersetzt}<small class="leise">ersetzt die stornierte Rechnung {r.ersetzt}</small>{/if}</span>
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
      <thead><tr><th scope="col">Nr.</th><th scope="col">Datum</th><th scope="col">An</th><th scope="col">Betreff</th><th scope="col" class="betrag">Betrag</th><th scope="col">Stand</th><th scope="col"><span class="sr">Aktionen</span></th></tr></thead>
      <tbody>
        {#each liste.fertig as r (r.id)}
          {@const st = staende.get(r.id)}
          <tr>
            <td class="nr">{r.nummer}</td>
            <td>{datumDE(r.datum)}{#if leistungText(r.leistung)}<small class="leise">Leistung: {leistungText(r.leistung)}</small>{/if}</td>
            <td>{r.empfaenger.name || "–"}</td>
            <td>{r.titel || "–"}</td>
            <td class="betrag">{euro(r.summen.brutto)}</td>
            <td><span class="chip" class:ok={st.status === "bezahlt" || st.status === "erledigt"} class:warn={st.ueberfaellig > 0 || st.status === "zu_viel" || st.hinweise.length > 0}>{st.status === "bezahlt" ? "✓ " : st.ueberfaellig || st.status === "zu_viel" ? "⚠ " : ""}{standText(st, r)}</span></td>
            <td class="aktionen"><div class="aktion-knoepfe">
              {#if istStorniert(st)}
                <button class="knopf-2 klein-knopf" onclick={() => zahlungAuf(r)} aria-expanded={zahlungId === r.id} aria-label="Details zu {r.storno_zu ? 'Storno-Rechnung' : 'Rechnung'} {r.nummer}">Details …</button>
              {:else}
                <button class="knopf-2 klein-knopf" onclick={() => zahlungAuf(r)} aria-expanded={zahlungId === r.id && zahlModus !== "storno"} aria-label="Zahlungen zu Rechnung {r.nummer}">Zahlung …</button>
              {/if}
              <button class="knopf-2 klein-knopf" onclick={() => zeigen(r)} aria-label="{r.storno_zu ? 'Storno-Rechnung' : 'Rechnung'} {r.nummer} ansehen oder drucken">Ansehen</button>
              {#if !r.storno_zu}<button class="knopf-2 klein-knopf" onclick={() => neu(alsVorlage(r, heute()))} disabled={Boolean(offen)} aria-label="Neue Rechnung nach dem Muster von {r.nummer}">Als Vorlage</button>{/if}
              {#if !istStorniert(st)}<button class="knopf-2 klein-knopf" onclick={() => korrekturAuf(r)} disabled={Boolean(offen)} aria-expanded={zahlungId === r.id && zahlModus === "storno"} aria-label="Rechnung {r.nummer} korrigieren oder stornieren">Korrigieren …</button>{/if}
            </div></td>
          </tr>
          {#if zahlungId === r.id}
            <tr class="zahl-zeile"><td colspan="7">
              <div class="zahlung" role="region" aria-label="{zahlModus === 'storno' ? 'Korrigieren oder stornieren' : istStorniert(st) ? 'Details' : 'Zahlungen'} zu Rechnung {r.nummer}">
                {#if r.storno_zu}
                  <p class="klein"><b>Storno-Rechnung {r.nummer}</b> über {euro(r.summen.brutto)} · hebt Rechnung {r.storno_zu} auf{#if r.storno_grund}{" · "}Grund: {r.storno_grund}{/if}</p>
                {:else if st.status === "storniert"}
                  <p class="klein"><b>Rechnung {r.nummer}</b> über {euro(r.summen.brutto)} · storniert{#if st.kette?.aktuell}{" · "}es gilt jetzt Rechnung {st.kette.aktuell.nummer}{/if}{#if st.bezahlt}{" · "}gezahlt {euro(st.bezahlt)}{/if}</p>
                {:else}
                  <p class="klein"><b>Rechnung {r.nummer}</b> über {euro(st.brutto)} · fällig {datumDE(st.faellig_am)}{#if st.bezahlt}{" · "}bezahlt {euro(st.bezahlt)}{/if}{#if st.offen}{" · "}<b>offen {euro(st.offen)}</b>{/if}</p>
                {/if}
                {#if st.kette}<p class="klein leise">Gehören zusammen: {ketteText(st.kette)}. Zahlungen zu allen zählen gemeinsam.</p>{/if}
                {#if ersatzMoeglich(r, st)}
                  <p class="klein">Soll die Rechnung neu geschrieben werden? Dann leg die Ersatz-Rechnung hier an – nur so zählen schon gezahlte Beträge für sie.
                    <button class="knopf-2 klein-knopf" onclick={() => ersatzAnlegen(r)} disabled={Boolean(offen)}>Ersatz-Rechnung anlegen</button></p>
                {/if}
                {#if st.zahlungen.length}
                  <ul class="liste">
                    {#each st.zahlungen as z (z.nr)}<li><span>Buchung Nr. {z.nr} am {datumDE(z.datum)}: {euro(z.cent)}<small class="leise">{z.text}</small></span></li>{/each}
                  </ul>
                {/if}
                {#if st.offen > 0 && !kuNachWechsel(bh, r) && ustWechselHinweis(bh, r)}<div class="warnung" role="note">{ustWechselHinweis(bh, r)}</div>{/if}
                {#each st.hinweise as h}<div class="warnung" role="note">⚠ {h}{st.guthaben > 0 ? "" : " Ändern kannst du die Buchung unter „Buchungen“ (Korrigieren oder Stornieren)."}</div>{/each}
                {#if st.guthaben > 0 && !r.storno_zu && zahlModus !== "storno"}
                  {@const rs = rueckzahlungSteuer(bh, r, heute(), zk)}
                  <div class="knoepfe"><button class="knopf klein-knopf" onclick={() => rueckAuf(r, st)} aria-expanded={zahlModus === "rueck"}>Rückzahlung buchen …</button></div>
                  {#if zahlModus === "rueck"}
                    <form class="unterformular" onsubmit={(ev) => rueckBuchen(ev, r)} novalidate aria-label="Rückzahlung zu Rechnung {r.nummer}">
                      <p class="klein">Zurückzuzahlen sind <b>{euro(st.guthaben)}</b>. Papierkram bucht die Rückzahlung als Einnahme mit Minus – so sinken die Einnahmen{bh.ust?.art === "regel" ? " und die Umsatzsteuer" : ""} am Tag der Rückzahlung. Beleg ist {st.kette && !st.kette.aktuell ? "die Storno-Rechnung" : "die Rechnung"}.</p>
                      <div class="zwei">
                        <div class="feld"><label for="rk-betrag">Betrag</label><input id="rk-betrag" bind:value={rueckBetrag} inputmode="decimal" autocomplete="off" /></div>
                        <div class="feld"><label for="rk-datum">Tag der Rückzahlung</label><input id="rk-datum" type="date" bind:value={rueckDatum} min={r.datum} max={heute()} /></div>
                        <div class="feld"><label for="rk-konto">Von welchem Konto?</label>
                          <select id="rk-konto" bind:value={rueckKonto}>{#each bh.konten ?? [] as k (k.id)}<option value={k.id}>{k.name}</option>{/each}</select></div>
                        {#if mitSphaeren(bh) && !rueckzahlungBereich(bh, r, heute(), zk)}
                          <div class="feld"><label for="rk-bereich">Bereich im Verein</label>
                            <select id="rk-bereich" bind:value={rueckBereich}><option value="" disabled>bitte wählen</option>{#each Object.entries(SPHAEREN) as [id, s] (id)}<option value={id}>{s.titel}</option>{/each}</select></div>
                        {/if}
                      </div>
                      {#if rs.hinweis}<p class="klein warnung" role="note">{rs.hinweis}</p>{/if}
                      <p class="klein leise">Ging das Geld über das Bankkonto und liest du den Kontoauszug ein? Dann buch die Rückzahlung besser auf der Seite „Bank“ – dort schlägt Papierkram diese Rechnung vor. Sonst steht sie doppelt da.</p>
                      <div class="knoepfe"><button class="knopf klein-knopf" type="submit">Rückzahlung buchen</button>
                        <button class="knopf-2 klein-knopf" type="button" onclick={() => (zahlModus = null)}>Abbrechen</button></div>
                    </form>
                  {/if}
                {/if}
                {#if zahlModus === "storno"}
                  <!-- Korrigieren/Stornieren: eigener Bereich unten -->
                {:else if st.status === "erledigt"}
                  <p class="klein">Rest von {euro(st.rest.cent)} als erledigt markiert am {datumDE(abschlussDatum(st.rest))}: {REST_GRUENDE[st.rest.grund]}{st.rest.notiz ? ` (${st.rest.notiz})` : ""}.</p>
                  {#if soll && mitSteuer(r) && REST_MIT_BERICHTIGUNG.has(st.rest.grund)}
                    <p class="klein leise">Die Umsatzsteuer darauf ist gemindert. „Wieder offen“ (z. B. weil das Geld doch noch kommt) zählt sie ab heute wieder dazu.</p>
                  {/if}
                  <button class="knopf-2 klein-knopf" onclick={() => oeffnen(r)}>Wieder offen</button>
                {:else if st.offen > 0}
                  <div class="knoepfe">
                    <button class="knopf klein-knopf" onclick={() => modus("buchen", st)} aria-expanded={zahlModus === "buchen"}>Zahlung buchen</button>
                    <button class="knopf-2 klein-knopf" onclick={() => modus("verbinden", st)} aria-expanded={zahlModus === "verbinden"}>Schon gebucht? Verbinden</button>
                    <button class="knopf-2 klein-knopf" onclick={() => modus("rest", st)} aria-expanded={zahlModus === "rest"}>Rest erledigt …</button>
                  </div>
                  <p class="klein leise">Kam das Geld aufs Bankkonto und hast du den Kontoauszug eingelesen? Dann buche es am besten auf der Seite „Bank“ – dort schlägt Papierkram diese Rechnung vor.</p>
                  {#if zahlModus === "buchen"}
                    <div class="unterformular">
                      {#if kuNachWechsel(bh, r)}<GrenzeFrage bind:wert={grenzeWert} name="grenze-{r.id}" />{/if}
                      {#if !kuNachWechsel(bh, r) || grenzeWert}
                        {#key `${r.id}-${grenzeWert}`}<BuchungFormular {bh} rechnung={r} start={zahlungEntwurf(bh, r, heute(), null, { grenze: grenzeWert === "ja" })} absenden={(e) => zahlungFertig(r, e)} abbrechen={() => (zahlModus = null)} />{/key}
                      {/if}
                    </div>
                  {:else if zahlModus === "verbinden"}
                    {@const kand = verbindbareBuchungen(bh, r, heute(), zk)}
                    <div class="unterformular">
                      {#if kand.length}
                        <p class="klein">Diese Einnahmen passen (gleiche Umsatzsteuer, höchstens {euro(st.offen)}, noch ohne Rechnung):</p>
                        <ul class="liste">
                          {#each kand as b (b.nr)}
                            <li><span>Nr. {b.nr} am {datumDE(b.datum)}: <b>{euro(b.cent)}</b>{b.genau ? " – genau der offene Betrag" : ""}<small class="leise">{b.text}</small></span>
                              <button class="knopf-2 klein-knopf" onclick={() => verbinden(r, b.nr)} aria-label="Buchung Nr. {b.nr} mit Rechnung {r.nummer} verbinden">Verbinden</button></li>
                          {/each}
                        </ul>
                      {:else}
                        <p class="klein leise">Keine passende Einnahme gefunden. Gesucht werden Einnahmen mit derselben Umsatzsteuer, höchstens {euro(st.offen)}, frühestens 60 Tage vor dem Rechnungsdatum.</p>
                      {/if}
                    </div>
                  {:else if zahlModus === "rest"}
                    <form class="unterformular" onsubmit={(ev) => restSetzen(ev, r)} novalidate>
                      <p class="klein">Der Rest von <b>{euro(st.offen)}</b> kommt nicht mehr? Dann gilt die Rechnung als erledigt und erscheint nicht mehr als offen.</p>
                      <div class="feld"><label for="rz-grund">Warum?</label>
                        <select id="rz-grund" bind:value={restGrund}>
                          <option value="" disabled>bitte wählen</option>
                          {#each Object.entries(REST_GRUENDE) as [k, t] (k)}<option value={k}>{t}</option>{/each}
                        </select></div>
                      <div class="feld"><label for="rz-datum">Seit wann steht das fest?</label>
                        <input id="rz-datum" type="date" bind:value={restDatum} min={r.datum} max={heute()} aria-describedby="rz-datum-hilfe" />
                        <small class="hilfe" id="rz-datum-hilfe">z. B. der Tag, an dem das gekürzte Geld kam, oder an dem klar war, dass nichts mehr kommt.</small></div>
                      <div class="feld"><label for="rz-notiz">Notiz <span class="leise">(freiwillig)</span></label><input id="rz-notiz" bind:value={restNotiz} autocomplete="off" placeholder="z. B. 2 % Skonto" /></div>
                      {#if soll && mitSteuer(r) && REST_MIT_BERICHTIGUNG.has(restGrund)}
                        {@const tag = berichtigungsDatum(r, restDatum || heute())}
                        {@const gem = gemeldetAm(bh, tag)}
                        <p class="klein" role="note">Bei Soll-Versteuerung mindert Papierkram die Umsatzsteuer um diesen Rest – in der Meldung für den Zeitraum mit dem {datumDE(tag)} (§ 17 UStG).</p>
                        {#if gem}<p class="klein warnung" role="note">⚠ {meldungTitel(gem)} hast du schon gemeldet. Danach musst du ihn unter „Umsatzsteuer“ neu melden.</p>{/if}
                      {:else if soll && mitSteuer(r) && restGrund}
                        <p class="klein warnung" role="note">Bei diesem Grund mindert Papierkram die Umsatzsteuer nicht – die ganze Rechnung bleibt in der Meldung. Ob du sie berichtigen darfst, klär bitte mit deiner Steuerberatung.</p>
                      {/if}
                      <div class="knoepfe"><button class="knopf klein-knopf" type="submit">Als erledigt markieren</button>
                        <button class="knopf-2 klein-knopf" type="button" onclick={() => (zahlModus = null)}>Abbrechen</button></div>
                    </form>
                  {/if}
                {/if}
                {#if zahlModus === "storno"}
                  {@const nein = stornoGeht(bh, r)}
                  {#if nein}
                    <p class="klein warnung" role="note">{nein}</p>
                  {:else}
                    <form class="unterformular" onsubmit={(ev) => stornoAbschicken(ev, r)} novalidate aria-label="Rechnung {r.nummer} korrigieren oder stornieren">
                      <p class="klein">Eine fertige Rechnung bleibt, wie sie ist. Papierkram schreibt dazu eine <b>Storno-Rechnung</b> mit der Nummer {naechsteNummer(bh, Number(heute().slice(0, 4)))}: dieselben Positionen mit Minus und dem Hinweis auf Rechnung {r.nummer} (so verlangt es § 31 Abs. 5 UStDV).</p>
                      <fieldset class="feld"><legend>Was soll passieren?</legend>
                        <label class="radio"><input type="radio" name="st-art-{r.id}" value="korrektur" bind:group={stornoArt} /> Korrigieren <small>Storno-Rechnung und eine neue Rechnung mit den alten Angaben – die änderst du und stellst sie fertig</small></label>
                        <label class="radio"><input type="radio" name="st-art-{r.id}" value="storno" bind:group={stornoArt} /> Nur stornieren <small>die Rechnung gilt nicht mehr, z. B. weil der Auftrag abgesagt wurde</small></label>
                      </fieldset>
                      <div class="feld"><label for="st-grund">Grund <span class="leise">(freiwillig, steht auf der Storno-Rechnung)</span></label>
                        <input id="st-grund" bind:value={stornoGrund} autocomplete="off" maxlength="500" placeholder="z. B. falsche Anschrift" /></div>
                      {#if st.bezahlt > 0}
                        <p class="klein" role="note">Zu dieser Rechnung sind schon {euro(st.bezahlt)} gezahlt. {stornoArt === "storno" ? "Das Geld steht dann der Empfänger:in zu, bis du es zurückzahlst." : "Das Geld zählt für die neue Rechnung."}</p>
                      {/if}
                      {#if soll && mitSteuer(r)}
                        <p class="klein leise">Umsatzsteuer: Hat die neue Rechnung denselben Betrag und dieselbe Leistungszeit, ändert sich an deinen Meldungen nichts. Was wegfällt und noch nicht bezahlt ist, mindert die Umsatzsteuer im Zeitraum mit dem {datumDE(berichtigungsDatum(r, heute()))} (§ 17 UStG) – schon bezahltes Geld erst, wenn du es zurückzahlst.</p>
                      {/if}
                      <div class="knoepfe"><button class="knopf klein-knopf" type="submit" disabled={stornoLaeuft}>{stornoLaeuft ? "Wird erstellt …" : "Storno-Rechnung erstellen"}</button>
                        <button class="knopf-2 klein-knopf" type="button" onclick={() => { zahlModus = null; zahlungId = null; }}>Abbrechen</button></div>
                    </form>
                  {/if}
                {/if}
                {#if zahlFehler}<div class="fehler" role="alert">{zahlFehler}</div>{/if}
              </div>
            </td></tr>
          {/if}
        {/each}
      </tbody>
    </table>
    <p class="klein leise">Fertige Rechnungen lassen sich nicht ändern oder löschen – das verlangt das Gesetz. Angezeigt wird immer genau das PDF, das beim Fertigstellen versiegelt wurde.
      Ist etwas falsch, wähle „Korrigieren …“: Papierkram schreibt dann eine Storno-Rechnung und eine neue Rechnung.
      Ist das Zahlungsziel vorbei, erscheint die Rechnung in der Übersicht unter „Was ist zu tun?“.</p>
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
  .aktionen{text-align:right}
  .aktion-knoepfe{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px}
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
  .chip{display:inline-block;padding:1px 8px;border:1px solid var(--n-rand);border-radius:999px;font-size:var(--fs-xs);background:var(--n-flaeche-2);color:var(--n-text-2)}
  .chip.ok,.chip.warn{border-color:transparent}
  .chip.ok{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text)}
  .chip.warn{background:var(--sig-warnung-bg);color:var(--sig-warnung-text)}
  .zahl-zeile td{background:var(--marke-violett-tint)}
  .zahlung .klein:first-child{margin-top:0}
  .zahlung .knoepfe{margin-top:8px;justify-content:flex-start}
  .zahlung .warnung{margin-top:8px}
  .unterformular{margin-top:10px;border-top:1px solid var(--n-rand);padding-top:10px}
  .fehler{margin-top:8px}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
