<script>
  // Seite "Einstellungen": Stammdaten der offenen Buchhaltung bearbeiten.
  //
  // Bearbeitet wird eine KOPIE (Entwurf). Erst "Speichern" übernimmt sie –
  // dabei schreibt stammdatenAendern() für jedes geänderte Feld einen
  // Eintrag ins Änderungsprotokoll (das verlangen die GoBD).
  import {
    UST_ARTEN, VERSTEUERUNG, ZEITRAEUME, RECHTSFORMEN, FELDNAMEN,
    KONTO_ARTEN, stammdatenAendern, pruefen, normalisieren, kontoAnlegen, kontoUmbenennen,
  } from "./buchhaltung.js";
  import RechtsformWahl from "./RechtsformWahl.svelte";
  import { protokollFeldName, jahresangabeLesbar } from "./jahresangaben.js";
  import { PERSON_WAS } from "./personen.js";
  import { ANLAGE_WAS } from "./anlagen.js";
  import { RECHNUNG_WAS } from "./rechnungen.js";
  import { centLesen, eingabeText, euro, heute } from "./geld.js";
  import { vorjahr as vorjahrBerechnen } from "./ku.js";
  import { untrack } from "svelte";

  // Protokoll-Einträge der Bank-Seite (bank.js).
  const BANK_WAS = { bankimport: "Kontoauszug importiert", bank_verknuepft: "Kontobewegung verknüpft", bank_geloest: "Verknüpfung gelöst", anfangsbestand: "Anfangsbestand", uebergabe: "Übergabe aus Antrag 3000 übernommen", uebergabe_verknuepft: "Übergebenen Beleg verknüpft", uebergabe_hinweis: "Hinweis aus Antrag 3000 gesehen", kopplung_angeboten: "Kopplung mit Antrag 3000 angeboten", kopplung_bestaetigt: "Mit Antrag 3000 gekoppelt", kopplung_geloest: "Kopplung mit Antrag 3000 gelöst" };

  // aendern(fn): speichert über die Warteschlange in App.svelte.
  let { bh, appVersion, aendern } = $props();

  /** Entwurf = Kopie OHNE Journal (die Buchungen gehören nicht hierher). */
  function kopie(d) { const { journal: _j, ...rest } = normalisieren(d); return rest; }

  // Bewusst nur der Anfangswert: Beim Wechsel der Buchhaltung baut App.svelte
  // diese Seite per {#key} neu auf.
  let entwurf = $state(untrack(() => kopie(bh)));
  let meldung = $state("");
  let fehler = $state({});
  let allgemeinFehler = $state("");
  let arbeitet = $state(false);
  let verlaufOffen = $state(false);

  // ---- Kleinunternehmer-Wächter (P7c): Gründungsjahr und Vorjahresumsatz ----
  // Eingabe als Text; im Entwurf steht die Zahl (oder NaN, dann meldet pruefen() einen Fehler).
  const vj = Number(heute().slice(0, 4)) - 1;
  let gjText = $state(untrack(() => (entwurf.ust.gruendungsjahr ? String(entwurf.ust.gruendungsjahr) : "")));
  let vjText = $state(untrack(() => (entwurf.ust.vorjahr_jahr === vj && entwurf.ust.vorjahr_cent != null ? eingabeText(entwurf.ust.vorjahr_cent) : "")));
  function gjSetzen() {
    const t = gjText.trim();
    entwurf.ust.gruendungsjahr = t ? (/^\d{4}$/.test(t) ? Number(t) : NaN) : null;
  }
  function vjSetzen() {
    const t = vjText.trim();
    entwurf.ust.vorjahr_cent = t ? centLesen(t) ?? NaN : null;
    entwurf.ust.vorjahr_jahr = t ? vj : null;
  }
  // Was Papierkram ohne Eintrag aus den Buchungen weiß (zum Vergleichen).
  let ausBuchungen = $derived.by(() => {
    const v = vorjahrBerechnen({ ...bh, ust: { ...bh.ust, vorjahr_jahr: null, vorjahr_cent: null } }, vj + 1);
    return v.quelle === "buchungen" ? v.cent : null;
  });

  // Gibt es ungespeicherte Änderungen? (Probelauf, ohne etwas zu übernehmen.)
  let geaendert = $derived(stammdatenAendern(bh, entwurf, "", "").geaendert.length > 0);

  async function sichern(e) {
    e.preventDefault();
    meldung = allgemeinFehler = "";
    const p = pruefen(entwurf);
    fehler = p.fehler;
    if (!p.ok) return;
    const jetzt = new Date().toISOString();
    const felder = stammdatenAendern(bh, entwurf, jetzt, appVersion).geaendert;
    if (!felder.length) return (meldung = "Nichts geändert.");
    arbeitet = true;
    try {
      const neu = await aendern((alt) => stammdatenAendern(alt, entwurf, jetzt, appVersion).bh);
      entwurf = kopie(neu);
      meldung = felder.length === 1 ? "Gespeichert (1 Änderung)." : `Gespeichert (${felder.length} Änderungen).`;
    } catch (e) {
      allgemeinFehler = "Speichern hat nicht geklappt: " + e;
    } finally { arbeitet = false; }
  }

  function verwerfen() {
    entwurf = kopie(bh); fehler = {}; meldung = "";
    gjText = entwurf.ust.gruendungsjahr ? String(entwurf.ust.gruendungsjahr) : "";
    vjText = entwurf.ust.vorjahr_jahr === vj && entwurf.ust.vorjahr_cent != null ? eingabeText(entwurf.ust.vorjahr_cent) : "";
  }

  // ---- Konten (werden sofort gespeichert, nicht über den Entwurf) ----
  let kontoNeu = $state({ name: "", art: "bank" });
  let kontoFehler = $state("");
  let kontoMeldung = $state("");
  let umbenennen = $state({}); // id -> neuer Name (während der Eingabe)
  async function kontoSpeichern(fn, text) {
    kontoFehler = kontoMeldung = "";
    try { await aendern(fn); kontoMeldung = text; return true; }
    catch (e) { kontoFehler = e.message ?? String(e); return false; }
  }
  async function kontoHinzu(e) {
    e.preventDefault();
    const jetzt = new Date().toISOString();
    const { name, art } = kontoNeu;
    if (await kontoSpeichern((alt) => kontoAnlegen(alt, { name, art }, jetzt, appVersion).bh, `Konto „${name.trim()}“ angelegt.`))
      kontoNeu = { name: "", art: "bank" };
  }
  async function kontoName(id) {
    const name = umbenennen[id];
    if (name === undefined) return;
    const jetzt = new Date().toISOString();
    if (await kontoSpeichern((alt) => kontoUmbenennen(alt, id, name, jetzt, appVersion).bh, "Konto umbenannt."))
      { const { [id]: _w, ...rest } = umbenennen; umbenennen = rest; }
  }

  /** Gespeicherte Werte im Verlauf lesbar machen. */
  function lesbar(feld, wert) {
    if (wert === true) return "ja";
    if (wert === false) return "nein";
    if (wert === "" || wert == null) return "–";
    if (feld === "rechtsform") return RECHTSFORMEN[wert]?.titel ?? wert;
    if (feld === "ust.art") return UST_ARTEN[wert]?.titel ?? wert;
    if (feld === "ust.versteuerung") return VERSTEUERUNG[wert]?.titel ?? wert;
    if (feld === "ust.zeitraum") return ZEITRAEUME[wert] ?? wert;
    if (feld === "ust.vorjahr_cent") return euro(wert);
    return String(wert);
  }
  const datum = (iso) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  let verlauf = $derived([...bh.protokoll].reverse());
</script>

<form class="seite" onsubmit={sichern}>
  <h1>Einstellungen</h1>
  <p class="leise">Angaben zu dieser Buchhaltung. Sie erscheinen später auf deinen Rechnungen und in den Auswertungen.</p>

  <section>
    <h2>Allgemein</h2>
    <div class="feld" class:falsch={fehler.name}><label for="e-name">Name der Buchhaltung</label><input id="e-name" bind:value={entwurf.name} />{#if fehler.name}<em>{fehler.name}</em>{/if}</div>
    <div class="feld"><span class="titel">Wer bucht hier?</span></div>
    <RechtsformWahl bind:wert={entwurf.rechtsform} />
    {#if entwurf.rechtsform === "verein"}
      <label class="haken"><input type="checkbox" bind:checked={entwurf.gemeinnuetzig} /> Der Verein ist als gemeinnützig anerkannt
        <small>Das steht im Freistellungsbescheid oder Körperschaftsteuer-Bescheid vom Finanzamt. Dann fragt Papierkram bei jeder Einnahme und Ausgabe nach dem Bereich, den das Finanzamt unterscheidet (ideeller Bereich, Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb).</small></label>
    {/if}
  </section>

  <section>
    <h2>Umsatzsteuer</h2>
    <div class="wahl">
      {#each Object.entries(UST_ARTEN) as [k, a]}
        <label class:an={entwurf.ust.art === k}><input type="radio" bind:group={entwurf.ust.art} value={k} /> <b>{a.titel}</b><small>{a.text}</small></label>
      {/each}
    </div>
    {#if entwurf.ust.art === "regel"}
      <div class="feld"><span class="titel">Wann wird die Steuer fällig?</span></div>
      <div class="wahl">
        {#each Object.entries(VERSTEUERUNG) as [k, v]}
          <label class:an={entwurf.ust.versteuerung === k}><input type="radio" bind:group={entwurf.ust.versteuerung} value={k} /> <b>{v.titel}</b><small>{v.text}</small></label>
        {/each}
      </div>
      <div class="feld"><label for="e-zr">Wie oft meldest du dem Finanzamt die Umsatzsteuer?</label>
        <select id="e-zr" bind:value={entwurf.ust.zeitraum}>
          {#each Object.entries(ZEITRAEUME) as [k, t]}<option value={k}>{t}</option>{/each}
        </select>
        <small class="hilfe">Das legt das Finanzamt fest – es steht im Schreiben zu deiner Steuernummer. Meist alle drei Monate, bei viel Umsatzsteuer (über 9.000 € im Vorjahr) jeden Monat. Im Zweifel beim Finanzamt nachfragen.</small>
      </div>
      {#if entwurf.ust.zeitraum !== "jahr"}
        <label class="haken"><input type="checkbox" bind:checked={entwurf.ust.dauerfrist} /> Ich habe eine Dauerfristverlängerung
          <small>Dann darfst du jede Meldung einen Monat später abgeben. Die beantragt man einmal beim Finanzamt (in ELSTER: „Antrag auf Dauerfristverlängerung“). Wer jeden Monat meldet, zahlt dafür einmal im Jahr eine Sondervorauszahlung.</small></label>
      {/if}
    {:else}
      <p class="klein">Damit Papierkram rechtzeitig warnt, bevor du die Grenzen überschreitest, braucht es zwei Angaben (beide freiwillig):</p>
      <div class="zeile">
        <div class="feld jahrfeld" class:falsch={fehler["ust.gruendungsjahr"]}><label for="e-gj">Selbständig seit (Jahr)</label>
          <input id="e-gj" bind:value={gjText} oninput={gjSetzen} inputmode="numeric" placeholder="z. B. 2019" autocomplete="off" />
          {#if fehler["ust.gruendungsjahr"]}<em>{fehler["ust.gruendungsjahr"]}</em>{/if}</div>
        <div class="feld ort" class:falsch={fehler["ust.vorjahr_cent"]}><label for="e-vj">Umsatz {vj}</label>
          <input id="e-vj" bind:value={vjText} oninput={vjSetzen} inputmode="decimal" placeholder="z. B. 18.000" autocomplete="off" />
          {#if fehler["ust.vorjahr_cent"]}<em>{fehler["ust.vorjahr_cent"]}</em>
          {:else if ausBuchungen !== null}<small class="hilfe">Aus deinen Buchungen: {euro(ausBuchungen)} – nur eintragen, wenn das nicht stimmt.</small>{/if}</div>
      </div>
      <small class="hilfe">Umsatz = Einnahmen für deine Arbeit (Gagen, Honorare, Verkäufe, Eintritt). Förderungen, Preise, Stipendien und Spenden zählen nicht mit.
        Hast du {vj + 1} erst angefangen, trag {vj + 1} als Jahr ein – dann gilt im ersten Jahr die Grenze von 25.000 €.</small>
    {/if}
  </section>

  <section>
    <h2>Anschrift und Kontakt</h2>
    <div class="feld"><label for="e-rname">Name auf Rechnungen</label><input id="e-rname" bind:value={entwurf.stammdaten.name} placeholder={entwurf.rechtsform === "person" ? "dein voller Name" : "z. B. Freie Bühne e. V."} /><small class="hilfe">So, wie er auf deinen Rechnungen und Quittungen stehen soll – {entwurf.rechtsform === "person" ? "dein vollständiger Name, gern mit Künstlername." : "der vollständige Name, beim Verein mit „e. V.“."}</small></div>
    <div class="feld" class:falsch={fehler["stammdaten.strasse"]}><label for="e-str">Straße und Hausnummer</label><input id="e-str" bind:value={entwurf.stammdaten.strasse} /></div>
    <div class="zeile">
      <div class="feld plz" class:falsch={fehler["stammdaten.plz"]}><label for="e-plz">PLZ</label><input id="e-plz" bind:value={entwurf.stammdaten.plz} inputmode="numeric" /></div>
      <div class="feld ort"><label for="e-ort">Ort</label><input id="e-ort" bind:value={entwurf.stammdaten.ort} /></div>
    </div>
    {#if fehler["stammdaten.plz"]}<div class="feld falsch"><em>{fehler["stammdaten.plz"]}</em></div>{/if}
    <div class="feld" class:falsch={fehler["stammdaten.email"]}><label for="e-mail">E-Mail</label><input id="e-mail" type="email" bind:value={entwurf.stammdaten.email} />{#if fehler["stammdaten.email"]}<em>{fehler["stammdaten.email"]}</em>{/if}</div>
  </section>

  <section>
    <h2>Steuer und Bank</h2>
    <div class="feld" class:falsch={fehler["stammdaten.steuernummer"]}><label for="e-stnr">Steuernummer</label><input id="e-stnr" bind:value={entwurf.stammdaten.steuernummer} placeholder="z. B. 12/345/67890" inputmode="numeric" />{#if fehler["stammdaten.steuernummer"]}<em>{fehler["stammdaten.steuernummer"]}</em>{:else}<small class="hilfe">Bekommst du vom Finanzamt, wenn du dich selbständig meldest.</small>{/if}</div>
    <div class="feld" class:falsch={fehler["stammdaten.ust_id"]}><label for="e-ustid">USt-IdNr. (wenn vorhanden)</label><input id="e-ustid" bind:value={entwurf.stammdaten.ust_id} placeholder="DE123456789" />{#if fehler["stammdaten.ust_id"]}<em>{fehler["stammdaten.ust_id"]}</em>{:else}<small class="hilfe">Brauchst du meist nur für Aufträge aus dem Ausland. Kein Muss.</small>{/if}</div>
    <div class="feld" class:falsch={fehler["stammdaten.iban"]}><label for="e-iban">IBAN</label><input id="e-iban" bind:value={entwurf.stammdaten.iban} placeholder="DE89 3704 0044 0532 0130 00" />{#if fehler["stammdaten.iban"]}<em>{fehler["stammdaten.iban"]}</em>{:else}<small class="hilfe">Steht auf deinen Rechnungen (Seite „Rechnungen“).</small>{/if}</div>
  </section>

  {#if allgemeinFehler}<div class="fehler">{allgemeinFehler}</div>{/if}

  <div class="leiste">
    <button class="knopf" disabled={arbeitet || !geaendert}>{arbeitet ? "Bitte warten …" : "Speichern"}</button>
    {#if geaendert}<button type="button" class="knopf-2" onclick={verwerfen}>Änderungen verwerfen</button>{/if}
    {#if meldung}<span class="ok">✓ {meldung}</span>{/if}
  </div>

  <section>
    <h2>Konten</h2>
    <p class="leise klein">Wo dein Geld liegt. Jede Buchung gehört zu einem Konto. Konten lassen sich umbenennen, aber nicht löschen – alte Buchungen verweisen auf sie.</p>
    <table class="konten">
      <tbody>
        {#each bh.konten ?? [] as k (k.id)}
          <tr>
            <td><input aria-label="Name des Kontos" value={umbenennen[k.id] ?? k.name}
              oninput={(e) => (umbenennen = { ...umbenennen, [k.id]: e.currentTarget.value })}
              onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); kontoName(k.id); } }} /></td>
            <td class="leise">{KONTO_ARTEN[k.art]}</td>
            <td>{#if umbenennen[k.id] !== undefined && umbenennen[k.id] !== k.name}<button type="button" class="knopf-2 klein-knopf" onclick={() => kontoName(k.id)}>Übernehmen</button>{/if}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="konto-neu">
      <input aria-label="Name des neuen Kontos" placeholder="Neues Konto, z. B. PayPal" bind:value={kontoNeu.name}
        onkeydown={(e) => { if (e.key === "Enter") kontoHinzu(e); }} />
      <select aria-label="Art des neuen Kontos" bind:value={kontoNeu.art}>
        {#each Object.entries(KONTO_ARTEN) as [k, t]}<option value={k}>{t}</option>{/each}
      </select>
      <button type="button" class="knopf-2" onclick={kontoHinzu}>Hinzufügen</button>
    </div>
    {#if kontoFehler}<div class="fehler">{kontoFehler}</div>{/if}
    {#if kontoMeldung}<span class="ok">✓ {kontoMeldung}</span>{/if}
  </section>

  <section class="verlauf">
    <button type="button" class="aufklapp" aria-expanded={verlaufOffen} onclick={() => (verlaufOffen = !verlaufOffen)}>{verlaufOffen ? "▾" : "▸"} Änderungsverlauf ({verlauf.length})</button>
    {#if verlaufOffen}
      <p class="leise">Jede Änderung an diesen Angaben wird festgehalten – so bleibt für das Finanzamt nachvollziehbar, was wann galt. Einträge lassen sich nicht löschen.</p>
      <table>
        <thead><tr><th>Wann</th><th>Was</th><th>Vorher</th><th>Nachher</th><th>Version</th></tr></thead>
        <tbody>
          {#each verlauf as p}
            <tr>
              <td>{datum(p.wann)}</td>
              {#if p.was === "angelegt"}<td colspan="3">Buchhaltung angelegt</td>
              {:else if p.was === "konto_angelegt"}<td>Konto angelegt</td><td>–</td><td>{p.neu}</td>
              {:else if p.was === "konto_umbenannt"}<td>Konto umbenannt</td><td>{p.alt}</td><td>{p.neu}</td>
              {:else if BANK_WAS[p.was]}<td>{BANK_WAS[p.was]}</td><td>{p.alt ?? "–"}</td><td>{p.neu ?? "–"}</td>
              {:else if ANLAGE_WAS[p.was]}<td>{ANLAGE_WAS[p.was]}</td><td>{p.alt ?? "–"}</td><td>{p.neu ?? "–"}</td>
              {:else if PERSON_WAS[p.was]}<td>{PERSON_WAS[p.was]}</td><td>{p.alt ?? "–"}</td><td>{p.neu ?? "–"}</td>
              {:else if RECHNUNG_WAS[p.was]}<td>{RECHNUNG_WAS[p.was]}</td><td>{p.alt ?? "–"}</td><td>{p.neu ?? "–"}</td>
              {:else if protokollFeldName(p)}<td>{protokollFeldName(p)}</td><td>{jahresangabeLesbar(p.feld, p.alt)}</td><td>{jahresangabeLesbar(p.feld, p.neu)}</td>
              {:else}<td>{FELDNAMEN[p.feld] ?? p.feld}</td><td>{lesbar(p.feld, p.alt)}</td><td>{lesbar(p.feld, p.neu)}</td>{/if}
              <td class="leise">{p.app_version}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </section>
</form>

<style>
  .seite{max-width:680px}
  section{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:16px 18px;margin-bottom:14px}
  h2{font-size:var(--fs-lg);margin:0 0 12px}
  .wahl{display:grid;gap:8px;margin-bottom:12px}
  .wahl label{display:block;border:1px solid var(--n-rand);border-radius:var(--radius);padding:9px 12px;cursor:pointer}
  .wahl label.an{border-color:var(--marke-violett);background:var(--marke-violett-tint)}
  .wahl small,.haken small{display:block;color:var(--n-muted);font-size:var(--fs-sm);margin-left:22px}
  .haken{display:block;cursor:pointer}
  .zeile{display:flex;gap:10px}
  .plz{width:110px;flex:none}
  .jahrfeld{width:190px;flex:none}
  .ort{flex:1}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin-top:4px}
  .falsch input{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  .leiste{display:flex;align-items:center;gap:10px;margin:4px 0 18px}
  .ok{color:var(--sig-erfolg-text, #1f7a3a);font-size:var(--fs-sm)}
  .aufklapp{background:none;border:0;font:inherit;font-weight:600;cursor:pointer;padding:0;color:var(--n-text)}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  .verlauf{overflow-x:auto}
  .klein{font-size:var(--fs-sm)}
  .konten input{width:100%;padding:7px 9px;border:1px solid var(--n-rand);border-radius:var(--radius);font:inherit}
  .konten td{border-bottom:0;padding:4px 6px 4px 0;vertical-align:middle}
  .klein-knopf{padding:5px 10px}
  .konto-neu{display:flex;gap:8px;margin:8px 0}
  .konto-neu input,.konto-neu select{padding:7px 9px;border:1px solid var(--n-rand);border-radius:var(--radius);font:inherit;background:#fff}
  .konto-neu input{flex:1}
</style>
