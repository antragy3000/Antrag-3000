<script>
  // Seite "Bank": Kontoauszug laden, Bewegungen buchen oder mit schon
  // vorhandenen Buchungen verknüpfen, Kontostand mit der Bank vergleichen.
  // Die Logik steht in bank.js; hier nur Anzeige und Bedienung.
  //
  // WARUM nichts automatisch gebucht wird: Papierkram kann nicht wissen,
  // wofür eine Zahlung war (Kategorie, Steuer). Es schlägt nur vor –
  // gebucht wird erst, wenn du es bestätigst.
  import BuchungFormular from "./BuchungFormular.svelte";
  import GrenzeFrage from "./GrenzeFrage.svelte";
  import {
    dateiLesen, aufteilen, importieren, importKonten, kontoVorschlag, karten, zustand, verbundene,
    vorschlaege, entwurfAus, zeileBuchen, verknuepfen, loesen, anfangsbestandSetzen, abgleich,
  } from "./bank.js";
  import { domZuBaum } from "./erechnung.js";
  import { rechnungenFuerZeile, zahlungEntwurf, zeileAlsZahlung, ustWechselHinweis, kuNachWechsel, karten as zahlKarten,
    rueckzahlungenFuerZeile, zeileAlsRueckzahlung, rueckzahlungSteuer, rueckzahlungBereich } from "./zahlungen.js";
  import { SPHAEREN, mitSphaeren } from "./sphaeren.js";
  import { kategorieTitel } from "./kategorien.js";
  import { kontoName } from "./buchhaltung.js";
  import { euro, datumDE, centLesen, eingabeText, heute } from "./geld.js";
  import { untrack } from "svelte";

  let { bh, aendern, appVersion } = $props();

  const konten = $derived(importKonten(bh));
  let konto = $state(untrack(() => kontoVorschlag(bh, "")));
  let filter = $state("offen");
  let meldung = $state("");
  let fehler = $state("");

  // ---------- Datei laden ----------
  let feld = $state(null);
  let ueber = $state(false);
  let vorschau = $state.raw(null); // {name, bytes, gelesen, konto}
  let spaltenWahl = $state.raw(null); // {name, bytes, kopfzeile, kopf, beispiele}
  let wahl = $state({ datum: "", betrag: "", name: "", zweck: "", ohneKopf: false });

  function xmlBaum(text) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("Die XML-Datei ist beschädigt und lässt sich nicht lesen.");
    return domZuBaum(doc.documentElement);
  }

  async function nehmen(liste) {
    const d = liste?.[0];
    if (!d) return;
    fehler = ""; meldung = ""; vorschau = null; spaltenWahl = null;
    const bytes = new Uint8Array(await d.arrayBuffer());
    lesen(d.name, bytes, null);
  }

  function lesen(name, bytes, zuordnung) {
    try {
      const gelesen = dateiLesen(name, bytes, { xmlBaum, zuordnung });
      if (!gelesen.zeilen.length && !gelesen.vorgemerkt) throw new Error("In dieser Datei stehen keine Kontobewegungen.");
      spaltenWahl = null;
      vorschau = { name, bytes, gelesen, konto: kontoVorschlag(bh, gelesen.konto_iban) };
    } catch (e) {
      if (e.spaltenWahl) {
        spaltenWahl = { name, bytes, ...e.spaltenWahl };
        wahl = { datum: "", betrag: "", name: "", zweck: "", ohneKopf: false };
      } else fehler = e.message ?? String(e);
    }
  }

  function spaltenUebernehmen(ev) {
    ev.preventDefault();
    if (wahl.datum === "" || wahl.betrag === "") return (fehler = "Bitte wähle mindestens die Spalten für Datum und Betrag.");
    fehler = "";
    const kopfzeile = wahl.ohneKopf ? -1 : spaltenWahl.kopfzeile;
    lesen(spaltenWahl.name, spaltenWahl.bytes, { kopfzeile, datum: wahl.datum, betrag: wahl.betrag, name: wahl.name, zweck: wahl.zweck });
  }

  const teil = $derived(vorschau ? aufteilen(bh, vorschau.gelesen, vorschau.konto) : null);

  async function uebernehmen() {
    fehler = "";
    const v = vorschau;
    try {
      let r;
      await aendern((alt) => { r = importieren(alt, v.gelesen, { konto: v.konto, datei: v.name, jetzt: new Date().toISOString(), appVersion }); return r.bh; });
      konto = v.konto; filter = "offen"; vorschau = null;
      meldung = `${r.neu === 1 ? "1 neue Kontobewegung" : `${r.neu} neue Kontobewegungen`} übernommen${r.doppelt ? ` – ${r.doppelt === 1 ? "1 war" : `${r.doppelt} waren`} schon da und ${r.doppelt === 1 ? "wurde" : "wurden"} nicht doppelt übernommen` : ""}.`;
    } catch (e) { fehler = e.message ?? String(e); }
  }

  // ---------- Tabelle ----------
  const k = $derived(karten(bh));
  const belegt = $derived(verbundene(bh, konto, k));
  const zeilen = $derived(
    (bh.bankimporte ?? []).filter((z) => z.konto === konto)
      .map((z) => ({ z, st: zustand(k, z) }))
      .sort((a, b) => (a.z.datum < b.z.datum ? 1 : a.z.datum > b.z.datum ? -1 : b.z.id.localeCompare(a.z.id, undefined, { numeric: true }))),
  );
  const offene = $derived(zeilen.filter((x) => x.st.status === "offen" || x.st.status === "abweichend"));
  const sichtbar = $derived(filter === "offen" ? offene : zeilen);
  const vor = $derived(new Map(sichtbar.filter((x) => x.st.status === "offen").map((x) => [x.z.id, vorschlaege(bh, x.z, k, belegt)])));
  // Geldeingang: passt eine offene Rechnung (Nummer im Verwendungszweck oder genauer Betrag)? (P9b)
  const zk = $derived(zahlKarten(bh));
  const rvor = $derived(new Map(sichtbar.filter((x) => x.st.status === "offen" && x.z.betrag_cent > 0).map((x) => [x.z.id, rechnungenFuerZeile(bh, x.z, heute(), zk, (vor.get(x.z.id)?.schonGebucht ?? []).map((s) => s.nr))])));

  // Geld geht ab: Rückzahlung eines Guthabens (stornierte oder zu viel bezahlte Rechnung)? (P9c-2)
  const rueckVor = $derived(new Map(sichtbar.filter((x) => x.st.status === "offen" && x.z.betrag_cent < 0).map((x) => [x.z.id, rueckzahlungenFuerZeile(bh, x.z, heute(), zk)])));
  let rueckFrage = $state(null); // "zeilenId|rechnungId" – zweiter Klick bestätigt
  let rueckBereich = $state(""); // nur, wenn die Zahlung keinen Bereich hat (vor P10a gebucht)
  const bereichFehlt = (r) => mitSphaeren(bh) && !rueckzahlungBereich(bh, r, heute(), zk);
  async function alsRueckzahlung(z, r) {
    fehler = ""; meldung = "";
    const schluessel = `${z.id}|${r.id}`;
    if (rueckFrage !== schluessel) { rueckBereich = ""; return (rueckFrage = schluessel); }
    if (bereichFehlt(r) && !rueckBereich) { fehler = "Bitte wähle den Bereich im Verein."; return; }
    rueckFrage = null;
    try {
      const neu = await aendern((alt) => zeileAlsRueckzahlung(alt, z.id, r.id, heute(), new Date().toISOString(), appVersion, { sphaere: rueckBereich }));
      meldung = `Gebucht als Nr. ${neu.journal.length} – Rückzahlung zu Rechnung ${r.nummer}.`;
    } catch (e) { fehler = e?.message ?? String(e); }
  }

  let offenId = $state(null); // Zeile mit offenem Buchungsformular
  let offenRechnung = $state(null); // … als Zahlung zu dieser Rechnung (P9b)
  let grenzeWert = $state(null); // Kleinunternehmer-Rechnung nach dem Wechsel (P9b-2): "nein" | "ja"

  async function buchenFertig(z, entwurf) {
    const jetzt = new Date().toISOString();
    const neu = await aendern((alt) => zeileBuchen(alt, z.id, entwurf, jetzt, { appVersion }));
    offenId = null; offenRechnung = null;
    meldung = `Gebucht als Nr. ${neu.journal.length}.`;
  }
  async function alsZahlungFertig(z, r, entwurf) {
    const jetzt = new Date().toISOString();
    const neu = await aendern((alt) => zeileAlsZahlung(alt, z.id, r.id, entwurf, heute(), jetzt, appVersion));
    offenId = null; offenRechnung = null;
    meldung = `Gebucht als Nr. ${neu.journal.length} – Zahlung zu Rechnung ${r.nummer}.`;
  }
  function formularAuf(z, r = null) {
    const zu = offenId === z.id && (offenRechnung?.id ?? null) === (r?.id ?? null);
    offenId = zu ? null : z.id;
    offenRechnung = zu ? null : r;
    grenzeWert = null;
  }
  async function mitVerknuepfen(z, nr) {
    fehler = ""; meldung = "";
    try {
      await aendern((alt) => verknuepfen(alt, z.id, nr, new Date().toISOString(), appVersion));
      meldung = `Mit Buchung Nr. ${nr} verknüpft – nicht doppelt gebucht.`;
    } catch (e) { fehler = e.message ?? String(e); }
  }
  async function verknuepfungLoesen(z) {
    fehler = ""; meldung = "";
    try {
      await aendern((alt) => loesen(alt, z.id, new Date().toISOString(), appVersion));
      meldung = "Verknüpfung gelöst. Die Kontobewegung ist wieder offen.";
    } catch (e) { fehler = e.message ?? String(e); }
  }

  // ---------- Kontostand ----------
  const kontoObj = $derived((bh.konten ?? []).find((x) => x.id === konto));
  const dateien = $derived((bh.bankdateien ?? []).filter((d) => d.konto === konto));
  const letzteMitSaldo = $derived([...dateien].reverse().find((d) => d.saldo_ende));
  const ersteMitAnfang = $derived(
    [...dateien].filter((d) => d.saldo_anfang).sort((a, b) => (a.saldo_anfang.datum < b.saldo_anfang.datum ? -1 : 1))[0],
  );
  let laut = $state({ datum: "", betrag: "" });
  let lautEigen = $state.raw(null); // {datum, cent} – von Hand eingetippt
  const vergleich = $derived(abgleich(bh, konto, lautEigen ?? letzteMitSaldo?.saldo_ende));

  let abForm = $state(null); // {datum, betrag} beim Eintragen
  function abOeffnen() {
    const a = kontoObj?.anfangsbestand ?? ersteMitAnfang?.saldo_anfang;
    const frueheste = (bh.bankimporte ?? []).filter((z) => z.konto === konto).map((z) => z.datum).sort()[0];
    abForm = { datum: a?.datum ?? frueheste ?? heute(), betrag: a ? (a.cent < 0 ? "-" : "") + eingabeText(a.cent) : "" };
  }
  /** "-1.234,56" oder "1.234,56" -> Cent mit Vorzeichen (centLesen kennt kein Minus). */
  function mitVorzeichen(text) {
    const t = String(text ?? "").trim().replace(/^[−]/, "-");
    const minus = t.startsWith("-");
    const c = centLesen(minus ? t.slice(1) : t);
    return c === null ? null : minus ? -c : c;
  }
  async function abSpeichern(ev, wert = null) {
    ev?.preventDefault();
    fehler = "";
    const a = wert ?? { datum: abForm.datum, cent: mitVorzeichen(abForm.betrag) };
    if (a.cent === null) return (fehler = "Das ist kein Betrag. Schreib ihn z. B. so: 1.234,56 (oder -50,00 bei Minus).");
    try {
      await aendern((alt) => anfangsbestandSetzen(alt, konto, a, new Date().toISOString(), appVersion));
      abForm = null;
    } catch (e) { fehler = e.message ?? String(e); }
  }
  function lautPruefen(ev) {
    ev.preventDefault();
    const cent = mitVorzeichen(laut.betrag);
    if (!laut.datum || cent === null) return (fehler = "Bitte Datum und Kontostand laut Bank eintragen, z. B. 1.234,56.");
    fehler = "";
    lautEigen = { datum: laut.datum, cent };
  }

  const kurz = (s, n = 70) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
</script>

<div class="kopf">
  <div>
    <h1>Bank</h1>
    <p class="unter leise">Kontoauszug aus dem Online-Banking laden und die Bewegungen zuordnen. Gebucht wird erst, wenn du bestätigst.</p>
  </div>
  {#if konten.length > 1}
    <label class="werkzeuge">Konto
      <select bind:value={konto} onchange={() => { offenId = null; offenRechnung = null; lautEigen = null; meldung = ""; }}>
        {#each konten as x}<option value={x.id}>{x.name}</option>{/each}
      </select>
    </label>
  {/if}
</div>

{#if meldung}<div class="ok-box">✓ {meldung}</div>{/if}
{#if fehler}<div class="fehler">{fehler}</div>{/if}

<!-- ---------- Datei laden ---------- -->
{#if spaltenWahl}
  <form class="karte block" onsubmit={spaltenUebernehmen}>
    <h3>Welche Spalte ist was?</h3>
    <p class="klein">Papierkram kennt die Spalten von „{spaltenWahl.name}“ nicht. Wähle sie bitte einmal selbst aus.</p>
    <div class="spalten">
      {#each [["datum", "Datum (Buchungstag) *"], ["betrag", "Betrag *"], ["name", "Von / An"], ["zweck", "Verwendungszweck"]] as [f, t]}
        <div class="feld"><label for="sp-{f}">{t}</label>
          <select id="sp-{f}" bind:value={wahl[f]}>
            <option value="">{f === "datum" || f === "betrag" ? "bitte wählen" : "– keine –"}</option>
            {#each spaltenWahl.kopf as titel, i}<option value={i}>Spalte {i + 1}: {kurz(wahl.ohneKopf ? (spaltenWahl.kopf[i] ?? "") : titel || "(ohne Titel)", 30)}{!wahl.ohneKopf && spaltenWahl.beispiele[0]?.[i] ? ` (z. B. ${kurz(spaltenWahl.beispiele[0][i], 20)})` : ""}</option>{/each}
          </select></div>
      {/each}
    </div>
    <label class="haken"><input type="checkbox" bind:checked={wahl.ohneKopf} /> Die erste Zeile enthält schon Umsätze (keine Überschriften)</label>
    <div class="knoepfe-links">
      <button class="knopf">Weiter</button>
      <button type="button" class="knopf-2" onclick={() => { spaltenWahl = null; fehler = ""; }}>Abbrechen</button>
    </div>
  </form>
{:else if vorschau}
  {@const g = vorschau.gelesen}
  <div class="karte block">
    <h3>„{vorschau.name}“</h3>
    <p class="klein">
      {g.zeilen.length === 1 ? "1 Kontobewegung" : `${g.zeilen.length} Kontobewegungen`}
      {#if g.zeilen.length}vom {datumDE(g.zeilen[0].datum)} bis {datumDE(g.zeilen.at(-1).datum)}{/if}
      · {g.art === "camt" ? "camt.053 (XML)" : "CSV"}{g.konto_iban ? ` · Konto ${g.konto_iban}` : ""}
    </p>
    <ul class="liste-zahlen">
      {#if teil.neu.length}<li><b>{teil.neu.length}</b> neu – werden übernommen</li>{:else}<li>Nichts Neues – alle Bewegungen dieser Datei sind schon da.</li>{/if}
      {#if teil.doppelt}<li><b>{teil.doppelt}</b> schon früher importiert – werden nicht doppelt übernommen</li>{/if}
      {#if g.vorgemerkt}<li><b>{g.vorgemerkt}</b> nur vorgemerkt – kommen erst, wenn die Bank sie gebucht hat (dann einfach den nächsten Auszug laden)</li>{/if}
    </ul>
    {#if teil.neu.length}
      <table class="probe">
        <tbody>
          {#each teil.neu.slice(-5).reverse() as z}
            <tr><td class="nowrap">{datumDE(z.datum)}</td><td>{kurz(z.name || "–", 30)}</td><td>{kurz(z.zweck || z.art || "", 50)}</td>
              <td class="betrag" class:plus={z.betrag_cent > 0} class:minus={z.betrag_cent < 0}>{euro(z.betrag_cent, true)}</td></tr>
          {/each}
        </tbody>
      </table>
      <p class="leise klein">{teil.neu.length > 5 ? `Die neuesten 5 von ${teil.neu.length}. ` : ""}Stimmen Datum, Betrag und Vorzeichen? Sonst „Abbrechen“.</p>
    {/if}
    {#each g.warnungen as w}<div class="warnung">{w}</div>{/each}
    {#if g.waehrung && g.waehrung !== (bh.waehrung ?? "EUR")}
      <div class="warnung">Dieses Konto führt {g.waehrung}, deine Buchhaltung rechnet in {bh.waehrung ?? "EUR"}. Fremdwährungen kann Papierkram noch nicht umrechnen.</div>
    {/if}
    <div class="feld schmal"><label for="v-konto">Zu welchem Konto gehört der Auszug?</label>
      <select id="v-konto" value={vorschau.konto} onchange={(e) => (vorschau = { ...vorschau, konto: e.currentTarget.value })}>
        {#each konten as x}<option value={x.id}>{x.name}</option>{/each}
      </select></div>
    <div class="knoepfe-links">
      <button class="knopf" onclick={uebernehmen} disabled={!teil.neu.length}>{teil.neu.length ? "Übernehmen" : "Nichts Neues"}</button>
      <button class="knopf-2" onclick={() => (vorschau = null)}>Abbrechen</button>
    </div>
  </div>
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ablage" class:ueber
    ondragover={(e) => { e.preventDefault(); ueber = true; }}
    ondragleave={() => (ueber = false)}
    ondrop={(e) => { e.preventDefault(); ueber = false; nehmen(e.dataTransfer?.files); }}>
    <b>Kontoauszug hier hineinziehen</b>
    <span class="leise">CSV oder camt.053 (XML) aus dem Online-Banking – meist unter „Umsätze“ → „Exportieren“</span>
    <button type="button" class="knopf-2" onclick={() => feld.click()}>Datei wählen</button>
    <input bind:this={feld} type="file" hidden aria-label="Kontoauszug-Datei wählen" accept=".csv,.txt,.xml,.CSV,.XML,text/csv,text/xml,application/xml"
      onchange={(e) => { nehmen(e.currentTarget.files); e.currentTarget.value = ""; }} />
  </div>
{/if}

<!-- ---------- Kontostand ---------- -->
<div class="karte block stand">
  <h3>Kontostand {kontoObj ? `„${kontoObj.name}“` : ""}</h3>
  {#if abForm}
    <form class="ab-form" onsubmit={abSpeichern}>
      <p class="klein">Wie viel Geld war zu <b>Beginn</b> dieses Tages auf dem Konto? Steht auf dem Kontoauszug als „alter Kontostand“ oder „Anfangssaldo“.</p>
      <div class="zwei">
        <div class="feld"><label for="ab-datum">Tag</label><input id="ab-datum" type="date" bind:value={abForm.datum} /></div>
        <div class="feld"><label for="ab-betrag">Kontostand (Minus mit „-“)</label><input id="ab-betrag" bind:value={abForm.betrag} placeholder="0,00" inputmode="decimal" autocomplete="off" /></div>
      </div>
      <div class="knoepfe-links"><button class="knopf">Speichern</button><button type="button" class="knopf-2" onclick={() => (abForm = null)}>Abbrechen</button></div>
    </form>
  {:else if !kontoObj?.anfangsbestand}
    <p class="klein">Damit Papierkram den Kontostand mit der Bank vergleichen kann, braucht es einen <b>Anfangsbestand</b>: wie viel Geld an einem Tag auf dem Konto war.</p>
    {#if ersteMitAnfang}
      <div class="knoepfe-links">
        <button class="knopf" onclick={() => abSpeichern(null, ersteMitAnfang.saldo_anfang)}>Aus dem Auszug übernehmen: {euro(ersteMitAnfang.saldo_anfang.cent)} am {datumDE(ersteMitAnfang.saldo_anfang.datum)}</button>
        <button class="knopf-2" onclick={abOeffnen}>Selbst eintragen</button>
      </div>
    {:else}
      <button class="knopf-2" onclick={abOeffnen}>Anfangsbestand eintragen</button>
    {/if}
  {:else}
    <p class="klein">Anfangsbestand: <b>{euro(kontoObj.anfangsbestand.cent)}</b> zu Beginn des {datumDE(kontoObj.anfangsbestand.datum)} <button class="link" onclick={abOeffnen}>ändern</button></p>
    {#if vergleich}
      <table class="rechnung">
        <tbody>
          <tr><td>Anfangsbestand ({datumDE(vergleich.ab)})</td><td class="betrag">{euro(vergleich.anfang)}</td></tr>
          <tr><td>+ gebuchte Bewegungen bis {datumDE(vergleich.bis)}{#if vergleich.ohneZeile}<small class="leise">davon {vergleich.ohneZeile === 1 ? "1 Buchung" : `${vergleich.ohneZeile} Buchungen`} ohne Kontobewegung (z. B. von Hand gebucht)</small>{/if}</td><td class="betrag">{euro(vergleich.gebucht, true)}</td></tr>
          <tr><td>+ noch nicht zugeordnete Kontobewegungen ({vergleich.offenAnzahl})</td><td class="betrag">{euro(vergleich.offen, true)}</td></tr>
          <tr class="summe"><td>= Kontostand laut Papierkram</td><td class="betrag">{euro(vergleich.stand)}</td></tr>
          <tr><td>Kontostand laut Bank am {datumDE(vergleich.bis)}{lautEigen ? " (von dir eingetragen)" : ""}</td><td class="betrag">{euro(vergleich.laut)}</td></tr>
        </tbody>
      </table>
      {#if vergleich.stimmt}
        <div class="ok-box">✓ Der Kontostand stimmt.</div>
      {:else}
        <div class="warnung"><b>Der Kontostand stimmt nicht: Laut Bank ist {euro(Math.abs(vergleich.unterschied))} {vergleich.unterschied > 0 ? "mehr" : "weniger"} auf dem Konto.</b> Häufige Gründe: eine Buchung von Hand, die noch nicht mit ihrer Kontobewegung verknüpft ist (dann zählt sie doppelt); ein fehlender Kontoauszug; ein falscher Anfangsbestand; eine Buchung mit anderem Datum als bei der Bank.</div>
      {/if}
    {/if}
    <form class="laut" onsubmit={lautPruefen}>
      <span class="klein leise">{vergleich ? "Mit einem anderen Stand vergleichen:" : "Kontostand laut Bank:"}</span>
      <input type="date" bind:value={laut.datum} aria-label="Datum" />
      <input bind:value={laut.betrag} placeholder="Betrag" inputmode="decimal" aria-label="Kontostand laut Bank" />
      <button class="knopf-2">Vergleichen</button>
    </form>
  {/if}
</div>

<!-- ---------- Kontobewegungen ---------- -->
{#if zeilen.length}
  <div class="karte tabelle">
    <div class="tabkopf">
      <h3>Kontobewegungen</h3>
      <div class="segment" role="radiogroup" aria-label="Filter">
        <button role="radio" aria-checked={filter === "offen"} class:an={filter === "offen"} onclick={() => (filter = "offen")}>Offen ({offene.length})</button>
        <button role="radio" aria-checked={filter === "alle"} class:an={filter === "alle"} onclick={() => (filter = "alle")}>Alle ({zeilen.length})</button>
      </div>
    </div>
    {#if !sichtbar.length}
      <p class="leer leise">Alles zugeordnet. 🎉</p>
    {:else}
      <table>
        <thead><tr><th>Datum</th><th>Von / An</th><th>Verwendungszweck</th><th class="betrag">Betrag</th><th>Vorschlag / Stand</th><th></th></tr></thead>
        <tbody>
          {#each sichtbar as { z, st } (z.id)}
            {@const v = vor.get(z.id)}
            <tr class:erledigt={st.status === "gebucht" || st.status === "verknuepft"}>
              <td class="nowrap">{datumDE(z.datum)}</td>
              <td>{z.name || "–"}{#if z.iban}<small class="leise">{z.iban}</small>{/if}</td>
              <td class="zweck" title={z.zweck}>{kurz(z.zweck || z.art || "–", 90)}</td>
              <td class="betrag" class:plus={z.betrag_cent > 0} class:minus={z.betrag_cent < 0}>{euro(z.betrag_cent, true)}</td>
              <td>
                {#if st.status === "gebucht"}<span class="chip ok">✓ gebucht als Nr. {st.nr}</span>
                {:else if st.status === "verknuepft"}<span class="chip ok">✓ verknüpft mit Nr. {st.nr}</span> <button class="link klein" onclick={() => verknuepfungLoesen(z)}>lösen</button>
                {:else if st.status === "abweichend"}<span class="chip gefahr">⚠ Nr. {st.nr} passt nicht mehr</span><small class="leise">Die Buchung wurde geändert und bewegt das Konto jetzt anders. Prüfe sie unter „Buchungen“.</small>
                {:else if v}
                  {@const rv = rvor.get(z.id) ?? []}
                  {#each rv as t (t.r.id)}
                    <div class="vorschlag-zeile"><span class="chip v">Rechnung {t.r.nummer}{t.grund === "nummer" ? " (Nummer im Zweck)" : ""}: {kurz(t.r.empfaenger?.name || "–", 24)}, offen {euro(t.offen)}</span>
                      <button class="knopf-2 klein-knopf" onclick={() => formularAuf(z, t.r)} aria-label="Als Zahlung zu Rechnung {t.r.nummer} buchen">{offenId === z.id && offenRechnung?.id === t.r.id ? "Schließen" : "Als Zahlung buchen"}</button></div>
                  {/each}
                  {#if rv.length > 1}<small class="leise">Mehrere Rechnungen passen – wähle die richtige.</small>{/if}
                  {@const rz = rueckVor.get(z.id) ?? []}
                  {#each rz as t (t.r.id)}
                    {@const frage = rueckFrage === `${z.id}|${t.r.id}`}
                    <div class="vorschlag-zeile"><span class="chip v">Rückzahlung zu Rechnung {t.r.nummer}{t.grund === "nummer" ? " (Nummer im Zweck)" : ""}: {kurz(t.r.empfaenger?.name || "–", 24)}, Guthaben {euro(t.guthaben)}</span>
                      <button class="knopf-2 klein-knopf" onclick={() => alsRueckzahlung(z, t.r)} aria-label="Als Rückzahlung zu Rechnung {t.r.nummer} buchen">{frage ? "Ja, so buchen" : "Als Rückzahlung buchen"}</button>
                      {#if frage}<button class="link klein" onclick={() => (rueckFrage = null)}>Abbrechen</button>{/if}</div>
                    {#if frage && bereichFehlt(t.r)}
                      <div class="vorschlag-zeile"><label for="rb-{z.id}">Bereich im Verein</label>
                        <select id="rb-{z.id}" bind:value={rueckBereich}><option value="" disabled>bitte wählen</option>{#each Object.entries(SPHAEREN) as [id, s] (id)}<option value={id}>{s.titel}</option>{/each}</select></div>
                    {/if}
                    {#if frage}<small class="leise">Bucht {euro(-z.betrag_cent)} als Rückzahlung (Einnahme mit Minus) – die Einnahmen{bh.ust?.art === "regel" ? " und die Umsatzsteuer" : ""} sinken am {datumDE(z.datum)}.{rueckzahlungSteuer(bh, t.r, heute(), zk).hinweis ? " " + rueckzahlungSteuer(bh, t.r, heute(), zk).hinweis : ""}</small>{/if}
                  {/each}
                  {#each v.schonGebucht as s}
                    <div class="vorschlag-zeile"><span class="chip v">Schon gebucht? Nr. {s.nr}: {kurz(s.text, 30)} ({datumDE(s.datum)})</span>
                      <button class="knopf-2 klein-knopf" onclick={() => mitVerknuepfen(z, s.nr)}>Verknüpfen</button></div>
                  {/each}
                  {#if v.vorlage}<span class="chip">wie am {datumDE(v.vorlage.datum)}: {v.vorlage.richtung === "umbuchung" ? `Umbuchung ${kontoName(bh, v.vorlage.gegen)}` : kategorieTitel(v.vorlage.kategorie)}</span>
                  {:else if !v.schonGebucht.length && !rv.length && !rz.length}<span class="chip leise-chip">kein Vorschlag</span>{/if}
                {/if}
              </td>
              <td class="nowrap">
                {#if st.status === "offen"}
                  <button class="knopf klein-knopf" onclick={() => formularAuf(z)}>{offenId === z.id && !offenRechnung ? "Schließen" : "Buchen"}</button>
                {/if}
              </td>
            </tr>
            {#if offenId === z.id}
              <tr class="formular-zeile"><td colspan="6">
                <div class="formular-rahmen">
                  {#if offenRechnung}
                    {@const r = offenRechnung}
                    <p class="klein formular-titel">Zahlung zu Rechnung <b>{r.nummer}</b> ({r.empfaenger?.name || "–"}) – das Rechnungs-PDF wird der Beleg dieser Buchung.</p>
                    {#if kuNachWechsel(bh, r)}<GrenzeFrage bind:wert={grenzeWert} name="grenze-{z.id}" />
                    {:else if ustWechselHinweis(bh, r)}<p class="klein warnung" role="note">{ustWechselHinweis(bh, r)}</p>{/if}
                    {#if !kuNachWechsel(bh, r) || grenzeWert}
                      {#key `${r.id}-${grenzeWert}`}<BuchungFormular {bh} bankzeile={z} rechnung={r} start={zahlungEntwurf(bh, r, heute(), z, { grenze: grenzeWert === "ja" })} absenden={(e) => alsZahlungFertig(z, r, e)} abbrechen={() => { offenId = null; offenRechnung = null; }} />{/key}
                    {/if}
                  {:else}
                    <BuchungFormular {bh} bankzeile={z} start={entwurfAus(z, v?.vorlage)} absenden={(e) => buchenFertig(z, e)} abbrechen={() => (offenId = null)} />
                  {/if}
                </div>
              </td></tr>
            {/if}
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
{:else if !vorschau && !spaltenWahl}
  <p class="leise klein">Noch keine Kontobewegungen für dieses Konto. Tipp: Lade für ein Konto immer dieselbe Dateiart (nur CSV oder nur camt) – dann erkennt Papierkram doppelte Bewegungen am sichersten.</p>
{/if}

<style>
  .formular-titel{margin:0 0 8px}
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  .kopf{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:12px}
  .unter{margin:0}
  .werkzeuge{display:flex;gap:8px;align-items:center;font-size:var(--fs-sm)}
  .werkzeuge select{padding:8px 10px;border:1px solid var(--n-rand);border-radius:var(--radius);font:inherit;background:#fff}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:760px}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 10px;line-height:1.45}
  .ok-box{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin-bottom:12px}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:10px}
  .ablage{border:2px dashed var(--n-rand);border-radius:var(--radius-gross);padding:18px;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;font-size:var(--fs-sm);background:#fff;margin-bottom:14px;max-width:760px}
  .ablage.ueber{border-color:var(--marke-violett-knopf);background:var(--marke-violett-tint)}
  .ablage b{color:var(--n-text-2)}
  .liste-zahlen{margin:0 0 12px 18px;padding:0;font-size:var(--fs-sm);line-height:1.6}
  .schmal{max-width:340px}
  .spalten{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
  .haken{display:flex;gap:8px;align-items:center;font-size:var(--fs-sm);margin:0 0 12px;cursor:pointer}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:10px;max-width:460px}
  .knoepfe-links{display:flex;gap:8px;flex-wrap:wrap}
  .link{background:none;border:0;padding:0;font:inherit;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer}
  .rechnung{border-collapse:collapse;font-size:var(--fs-sm);margin:4px 0 10px;min-width:420px}
  .rechnung td{padding:3px 8px 3px 0}
  .rechnung small{display:block;font-size:var(--fs-xs)}
  .probe{margin:0 0 6px;max-width:700px}
  .probe td{padding:4px 8px 4px 0}
  .rechnung .summe td{border-top:1px solid var(--n-rand);font-weight:600}
  .laut{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:4px}
  .laut input{padding:7px 9px;border:1px solid var(--n-rand);border-radius:var(--radius);font:inherit;width:140px}
  .tabelle{padding:10px 12px;overflow-x:auto}
  .tabkopf{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}
  .tabkopf h3{margin:0}
  .segment{display:inline-flex;border:1px solid var(--n-rand);border-radius:var(--radius);overflow:hidden}
  .segment button{background:#fff;border:0;padding:6px 12px;font:inherit;font-size:var(--fs-sm);cursor:pointer;color:var(--n-text-2)}
  .segment button+button{border-left:1px solid var(--n-rand)}
  .segment button.an{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-weight:600}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  .zweck{max-width:280px;overflow-wrap:anywhere}
  .nowrap{white-space:nowrap}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .plus{color:var(--sig-erfolg-text)}
  .minus{color:var(--sig-gefahr-text)}
  tr.erledigt td{color:var(--n-muted)}
  .chip{display:inline-block;background:var(--n-flaeche-2);border:1px solid var(--n-rand);border-radius:999px;padding:1px 8px;font-size:var(--fs-xs);color:var(--n-text-2)}
  .chip.v{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);border-color:transparent}
  .chip.ok{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-color:transparent}
  .chip.gefahr{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text);border-color:var(--sig-gefahr-rand)}
  .leise-chip{color:var(--n-muted)}
  .vorschlag-zeile{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-sm)}
  .formular-zeile td{background:var(--n-flaeche-2)}
  .formular-rahmen{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:12px 14px;max-width:560px}
  .leer{padding:20px 10px;text-align:center}
</style>
