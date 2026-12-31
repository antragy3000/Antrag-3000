<script>
  // Rechnung bearbeiten (Entwurf) und fertigstellen (P9a, rechnungen.js).
  // Der Entwurf wird beim Speichern und vor dem Fertigstellen gesichert.
  // „Fertigstellen“ vergibt die Nummer und versiegelt das PDF – danach ist
  // die Rechnung unveränderlich (darum fragt der Knopf einmal nach).
  import { untrack } from "svelte";
  import {
    STEUERARTEN, EMPFAENGER_ARTEN, STEUER_HINWEIS, mengeLesen, mengeText, summen, positionCent, rechnungPruefen,
    entwurfAendern, naechsteNummer, adressenSuchen, alsEmpfaenger, vorschauDok, pdfFehlerText,
  } from "./rechnungen.js";
  import { centLesen, eingabeText, euro, heute } from "./geld.js";

  // rechnung: der Entwurf; fertigstellen(id) -> fertige Rechnung (App.svelte);
  // vorschau(dok): PDF ansehen; fertig(meldung, rechnung?): Formular schließen.
  let { bh, rechnung, aendern, fertigstellen, vorschau, fertig } = $props();
  const P = "rf-";
  const ku = untrack(() => bh.ust?.art !== "regel");

  // ---------- Formular-Stand (Texte, damit man frei tippen kann) ----------
  function ausRechnung(r) {
    const l = r.leistung ?? {};
    return {
      titel: r.titel ?? "",
      datum: r.datum || heute(),
      leistung_art: /^\d{4}-\d{2}$/.test(l.von ?? "") ? "monat" : l.bis ? "zeitraum" : "tag",
      l_von: /^\d{4}-\d{2}$/.test(l.von ?? "") ? "" : l.von ?? "",
      l_bis: l.bis ?? "",
      l_monat: /^\d{4}-\d{2}$/.test(l.von ?? "") ? l.von : "",
      wie_datum: !l.von,
      e: { name: "", zusatz: "", strasse: "", plz: "", ort: "", land: "", art: "unternehmen", ...(r.empfaenger ?? {}) },
      adresse_id: r.adresse_id ?? "",
      ust: ku ? "ku" : r.ust_schluessel || "19",
      pos: (r.positionen?.length ? r.positionen : [{ text: "", menge_milli: 1000, einheit: "", einzel_cent: null }]).map((p) => ({
        text: p.text ?? "", menge: p.menge_milli ? mengeText(p.menge_milli) : "1", einheit: p.einheit ?? "", preis: p.einzel_cent != null ? eingabeText(p.einzel_cent) : "",
      })),
      einleitung: r.einleitung ?? "",
      schluss: r.schluss ?? "",
      ziel: String(r.zahlungsziel_tage ?? 14),
    };
  }
  let f = $state(untrack(() => ausRechnung(rechnung)));

  /** Formular -> Entwurf (so wie rechnungen.js ihn speichert). */
  function lesen() {
    const leistung = f.leistung_art === "monat" ? { von: f.l_monat, bis: "" }
      : f.wie_datum && f.leistung_art === "tag" ? { von: f.datum, bis: "" }
      : { von: f.l_von, bis: f.leistung_art === "zeitraum" ? f.l_bis : "" };
    const ziel = /^\d+$/.test(f.ziel.trim()) ? Number(f.ziel.trim()) : 14;
    return {
      titel: f.titel, datum: f.datum, leistung, empfaenger: { ...f.e }, adresse_id: f.adresse_id || null, ust_schluessel: f.ust,
      positionen: f.pos.map((p) => ({ text: p.text, menge_milli: mengeLesen(p.menge), einheit: p.einheit, einzel_cent: centLesen(p.preis) })),
      einleitung: f.einleitung, schluss: f.schluss, zahlungsziel_tage: ziel,
    };
  }
  const entwurf = $derived({ ...rechnung, ...lesen() });
  const S = $derived(summen({ ...entwurf, positionen: entwurf.positionen.map((p) => ({ ...p, menge_milli: p.menge_milli ?? 0, einzel_cent: p.einzel_cent ?? 0 })) }));
  const pruefung = $derived(rechnungPruefen(bh, entwurf, heute()));
  const nummer = $derived(/^\d{4}/.test(f.datum) ? naechsteNummer(bh, Number(f.datum.slice(0, 4))) : "");

  let fehler = $state({});
  let allgemein = $state("");
  let arbeitet = $state(false);
  let fragen = $state(false);

  // ---------- Adressbuch ----------
  let suche = $state("");
  const treffer = $derived(adressenSuchen(bh, suche).slice(0, 8));
  function adresseWaehlen(a) {
    f.e = { ...f.e, ...alsEmpfaenger(a) };
    f.adresse_id = a.id;
    suche = "";
  }

  // ---------- Positionen ----------
  const posNeu = () => f.pos.push({ text: "", menge: "1", einheit: "", preis: "" });
  const posWeg = (i) => { f.pos.splice(i, 1); if (!f.pos.length) posNeu(); };

  // ---------- Speichern, Vorschau, Fertigstellen ----------
  async function sichern() {
    await aendern((alt) => entwurfAendern(alt, rechnung.id, lesen()).bh);
  }
  async function speichern(e) {
    e?.preventDefault();
    arbeitet = true; allgemein = "";
    try { await sichern(); fertig("Entwurf gespeichert."); }
    catch (x) { allgemein = "Speichern hat nicht geklappt: " + (x?.message ?? x); }
    finally { arbeitet = false; }
  }
  async function ansehen() {
    arbeitet = true; allgemein = "";
    try { await vorschau(vorschauDok(bh, entwurf), "Entwurf.pdf"); }
    catch (x) { allgemein = pdfFehlerText(x); }
    finally { arbeitet = false; }
  }
  async function fertigMachen() {
    fehler = pruefung.fehler;
    if (Object.keys(fehler).length) { fragen = false; return; }
    if (!fragen) return (fragen = true);
    arbeitet = true; allgemein = "";
    try {
      await sichern();
      const r = await fertigstellen(rechnung.id);
      fertig(`Rechnung ${r.nummer} ist fertig.`, r);
    } catch (x) {
      if (x?.fehler) fehler = x.fehler;
      else allgemein = x?.message ?? String(x);
      fragen = false;
    } finally { arbeitet = false; }
  }
  // Ändert man nach der Rückfrage etwas, wird wieder gefragt.
  $effect(() => { JSON.stringify(f); untrack(() => (fragen = false)); });

  const hatFehler = (k) => Boolean(fehler[k]);
</script>

{#snippet feldFehler(k)}{#if fehler[k]}<em id="{P}{k.replace(/\./g, '-')}-fehler">{fehler[k]}</em>{/if}{/snippet}

<form class="formular" onsubmit={speichern} novalidate aria-label="Rechnung bearbeiten">
  <h3>{rechnung.titel ? `Rechnung „${rechnung.titel}“` : "Neue Rechnung"} <span class="leise klein-titel">Entwurf{rechnung.ersetzt ? ` – ersetzt die stornierte Rechnung ${rechnung.ersetzt}` : ""} – bekommt beim Fertigstellen die Nummer {nummer}</span></h3>

  {#if fehler.absender || fehler.steuernummer}
    <div class="fehler" role="alert">{fehler.absender ?? ""} {fehler.steuernummer ?? ""}</div>
  {/if}

  <!-- Empfänger -->
  <fieldset class="block">
    <legend>An wen?</legend>
    {#if bh.adressbuch?.length}
      <div class="feld">
        <label for="{P}suche">Aus dem Adressbuch</label>
        <input id="{P}suche" bind:value={suche} autocomplete="off" placeholder="Name oder Ort tippen …" aria-describedby="{P}suche-hilfe" />
        <small class="hilfe" id="{P}suche-hilfe">Oder unten neu eintragen – nach dem Fertigstellen kannst du neue Empfänger:innen ins Adressbuch übernehmen.</small>
        {#if suche.trim()}
          <ul class="treffer" aria-label="Treffer im Adressbuch">
            {#each treffer as a (a.id)}<li><button type="button" class="link" onclick={() => adresseWaehlen(a)}>{a.name}{a.ort ? `, ${a.ort}` : ""}</button></li>{:else}<li class="leise">Kein Treffer.</li>{/each}
          </ul>
        {/if}
      </div>
    {/if}
    <div class="zwei">
      <div class="feld" class:falsch={hatFehler("empfaenger.name")}>
        <label for="{P}e-name">Name / Firma</label>
        <input id="{P}e-name" bind:value={f.e.name} autocomplete="off" aria-invalid={hatFehler("empfaenger.name") ? "true" : undefined}
          aria-describedby={fehler["empfaenger.name"] ? `${P}empfaenger-name-fehler` : undefined} />
        {@render feldFehler("empfaenger.name")}
      </div>
      <div class="feld">
        <label for="{P}e-zusatz">Zusatz <span class="leise">(z. B. „z. Hd. Frau …“)</span></label>
        <input id="{P}e-zusatz" bind:value={f.e.zusatz} autocomplete="off" />
      </div>
    </div>
    <div class="feld" class:falsch={hatFehler("empfaenger.anschrift")}>
      <label for="{P}e-strasse">Straße und Hausnummer</label>
      <input id="{P}e-strasse" bind:value={f.e.strasse} autocomplete="off" aria-invalid={hatFehler("empfaenger.anschrift") ? "true" : undefined}
        aria-describedby={fehler["empfaenger.anschrift"] ? `${P}empfaenger-anschrift-fehler` : undefined} />
      {@render feldFehler("empfaenger.anschrift")}
    </div>
    <div class="drei">
      <div class="feld" class:falsch={hatFehler("empfaenger.plz")}>
        <label for="{P}e-plz">PLZ</label>
        <input id="{P}e-plz" bind:value={f.e.plz} autocomplete="off" inputmode={f.e.art === "ausland" ? "text" : "numeric"}
          aria-invalid={hatFehler("empfaenger.plz") ? "true" : undefined} aria-describedby={fehler["empfaenger.plz"] ? `${P}empfaenger-plz-fehler` : undefined} />
        {@render feldFehler("empfaenger.plz")}
      </div>
      <div class="feld">
        <label for="{P}e-ort">Ort</label>
        <input id="{P}e-ort" bind:value={f.e.ort} autocomplete="off" />
      </div>
      {#if f.e.art === "ausland"}
        <div class="feld" class:falsch={hatFehler("empfaenger.land")}>
          <label for="{P}e-land">Land</label>
          <input id="{P}e-land" bind:value={f.e.land} autocomplete="off" aria-invalid={hatFehler("empfaenger.land") ? "true" : undefined}
            aria-describedby={fehler["empfaenger.land"] ? `${P}empfaenger-land-fehler` : undefined} />
          {@render feldFehler("empfaenger.land")}
        </div>
      {/if}
    </div>
    <fieldset class="feld" class:falsch={hatFehler("empfaenger.art")}>
      <legend>Das ist …</legend>
      <div class="radios">
        {#each Object.entries(EMPFAENGER_ARTEN) as [k, a] (k)}
          <label class="radio"><input type="radio" name="{P}art" value={k} bind:group={f.e.art} /> {a.titel}</label>
        {/each}
      </div>
      {#if fehler["empfaenger.art"]}<em>{fehler["empfaenger.art"]}</em>{/if}
    </fieldset>
  </fieldset>

  <!-- Worum geht es -->
  <fieldset class="block">
    <legend>Worum geht es?</legend>
    <div class="zwei">
      <div class="feld">
        <label for="{P}titel">Betreff <span class="leise">(steht als Überschrift)</span></label>
        <input id="{P}titel" bind:value={f.titel} autocomplete="off" placeholder="z. B. Lesung am 14.11." />
      </div>
      <div class="feld" class:falsch={hatFehler("datum")}>
        <label for="{P}datum">Rechnungsdatum</label>
        <input id="{P}datum" type="date" bind:value={f.datum} aria-invalid={hatFehler("datum") ? "true" : undefined}
          aria-describedby={fehler.datum ? `${P}datum-fehler` : undefined} />
        {@render feldFehler("datum")}
      </div>
    </div>
    <fieldset class="feld" class:falsch={hatFehler("leistung")}>
      <legend>Wann war die Leistung?</legend>
      <div class="radios">
        <label class="radio"><input type="radio" name="{P}l-art" value="tag" bind:group={f.leistung_art} /> an einem Tag</label>
        <label class="radio"><input type="radio" name="{P}l-art" value="zeitraum" bind:group={f.leistung_art} /> von – bis</label>
        <label class="radio"><input type="radio" name="{P}l-art" value="monat" bind:group={f.leistung_art} /> im Monat</label>
      </div>
      {#if f.leistung_art === "tag"}
        <label class="haken"><input type="checkbox" bind:checked={f.wie_datum} /> am Rechnungsdatum</label>
        {#if !f.wie_datum}
          <label class="unter" for="{P}l-von">Tag der Leistung</label>
          <input id="{P}l-von" type="date" bind:value={f.l_von} aria-describedby={fehler.leistung ? `${P}leistung-fehler` : undefined} />
        {/if}
      {:else if f.leistung_art === "zeitraum"}
        <div class="zwei">
          <div><label class="unter" for="{P}l-von2">von</label><input id="{P}l-von2" type="date" bind:value={f.l_von} /></div>
          <div><label class="unter" for="{P}l-bis">bis</label><input id="{P}l-bis" type="date" bind:value={f.l_bis} /></div>
        </div>
      {:else}
        <label class="unter" for="{P}l-monat">Monat</label>
        <input id="{P}l-monat" type="month" bind:value={f.l_monat} />
      {/if}
      {@render feldFehler("leistung")}
    </fieldset>
    <div class="feld">
      <label for="{P}einleitung">Text über den Positionen <span class="leise">(freiwillig)</span></label>
      <textarea id="{P}einleitung" rows="2" bind:value={f.einleitung} placeholder="z. B. Sehr geehrte Damen und Herren, für meine Lesung berechne ich:"></textarea>
    </div>
  </fieldset>

  <!-- Positionen -->
  <fieldset class="block">
    <legend>Was berechnest du?</legend>
    {#if fehler.positionen}<p class="fehler-text">{fehler.positionen}</p>{/if}
    {#each f.pos as p, i (i)}
      <div class="position">
        <div class="feld text" class:falsch={hatFehler(`pos.${i}.text`)}>
          <label for="{P}p{i}-text">Leistung {f.pos.length > 1 ? i + 1 : ""}</label>
          <input id="{P}p{i}-text" bind:value={p.text} autocomplete="off" placeholder="z. B. Lesung mit Gespräch, 90 Minuten"
            aria-invalid={hatFehler(`pos.${i}.text`) ? "true" : undefined} aria-describedby={fehler[`pos.${i}.text`] ? `${P}pos-${i}-text-fehler` : undefined} />
          {@render feldFehler(`pos.${i}.text`)}
        </div>
        <div class="feld menge" class:falsch={hatFehler(`pos.${i}.menge`)}>
          <label for="{P}p{i}-menge">Menge</label>
          <input id="{P}p{i}-menge" bind:value={p.menge} inputmode="decimal" autocomplete="off"
            aria-invalid={hatFehler(`pos.${i}.menge`) ? "true" : undefined} aria-describedby={fehler[`pos.${i}.menge`] ? `${P}pos-${i}-menge-fehler` : undefined} />
          {@render feldFehler(`pos.${i}.menge`)}
        </div>
        <div class="feld einheit-feld">
          <label for="{P}p{i}-einheit">Einheit</label>
          <input id="{P}p{i}-einheit" bind:value={p.einheit} autocomplete="off" placeholder="Std." />
        </div>
        <div class="feld preis" class:falsch={hatFehler(`pos.${i}.preis`)}>
          <label for="{P}p{i}-preis">Preis je Einheit{ku ? "" : " (netto)"}</label>
          <div class="mit-einheit"><input id="{P}p{i}-preis" bind:value={p.preis} inputmode="decimal" autocomplete="off"
            aria-invalid={hatFehler(`pos.${i}.preis`) ? "true" : undefined} aria-describedby={fehler[`pos.${i}.preis`] ? `${P}pos-${i}-preis-fehler` : undefined} /><span class="einheit" aria-hidden="true">€</span></div>
          {@render feldFehler(`pos.${i}.preis`)}
        </div>
        <div class="summe-pos" aria-live="off">{mengeLesen(p.menge) && centLesen(p.preis) != null ? euro(positionCent({ menge_milli: mengeLesen(p.menge), einzel_cent: centLesen(p.preis) })) : ""}</div>
        <button type="button" class="weg" onclick={() => posWeg(i)} aria-label="Position {i + 1} entfernen" title="Position entfernen">✕</button>
      </div>
    {/each}
    <button type="button" class="knopf-2 klein-knopf" onclick={posNeu}>+ Position</button>

    {#if ku}
      <p class="klein">Ohne Umsatzsteuer: {STEUER_HINWEIS.ku}</p>
    {:else}
      <fieldset class="feld" class:falsch={hatFehler("ust_schluessel")}>
        <legend>Umsatzsteuer <span class="leise">(einer für die ganze Rechnung)</span></legend>
        {#each ["19", "7", "frei"] as k (k)}
          <label class="radio"><input type="radio" name="{P}ust" value={k} bind:group={f.ust} /> {STEUERARTEN[k].titel}
            {#if STEUERARTEN[k].hilfe}<small class="leise">{STEUERARTEN[k].hilfe}</small>{/if}</label>
        {/each}
        <small class="hilfe">Fahrtkosten und andere Nebenkosten bekommen denselben Satz wie die Leistung selbst.</small>
        {#if fehler.ust_schluessel}<em>{fehler.ust_schluessel}</em>{/if}
      </fieldset>
    {/if}
    {#if ku && fehler.ust_schluessel}<p class="fehler-text">{fehler.ust_schluessel}</p>{/if}

    <table class="summen">
      <caption class="sr">Summe der Rechnung</caption>
      <tbody>
        {#if S.satz}
          <tr><th scope="row">Summe netto</th><td>{euro(S.netto)}</td></tr>
          <tr><th scope="row">Umsatzsteuer {S.satz} %</th><td>{euro(S.steuer)}</td></tr>
        {/if}
        <tr class="gesamt"><th scope="row">Rechnungsbetrag</th><td>{euro(S.brutto)}</td></tr>
      </tbody>
    </table>
  </fieldset>

  <!-- Schluss -->
  <fieldset class="block">
    <legend>Zahlung und Schluss</legend>
    <div class="zwei">
      <div class="feld">
        <label for="{P}ziel">Zahlbar innerhalb von</label>
        <div class="mit-einheit"><input id="{P}ziel" bind:value={f.ziel} inputmode="numeric" autocomplete="off" aria-describedby="{P}ziel-hilfe" /><span class="einheit" aria-hidden="true">Tagen</span></div>
        <small class="hilfe" id="{P}ziel-hilfe">{bh.stammdaten?.iban ? "Deine IBAN aus den Einstellungen steht auf der Rechnung." : "Ohne IBAN in den Einstellungen steht keine Kontoverbindung auf der Rechnung."}</small>
      </div>
      <div class="feld">
        <label for="{P}schluss">Schlusstext <span class="leise">(freiwillig)</span></label>
        <textarea id="{P}schluss" rows="2" bind:value={f.schluss} placeholder="z. B. Mit freundlichen Grüßen"></textarea>
      </div>
    </div>
  </fieldset>

  {#if pruefung.warnungen.length || fehler.e_rechnung}
    <div class="hinweis" role="note">
      <ul>
        {#if fehler.e_rechnung}<li><b>{fehler.e_rechnung}</b></li>{/if}
        {#each pruefung.warnungen as w (w)}<li>{w}</li>{/each}
      </ul>
    </div>
  {/if}

  {#if allgemein}<div class="fehler" role="alert">{allgemein}</div>{/if}
  {#if Object.keys(fehler).length && !allgemein}<div class="fehler" role="alert">Noch nicht fertig – bitte die markierten Angaben ergänzen.</div>{/if}
  {#if fragen}
    <div class="hinweis" role="alert">Beim Fertigstellen bekommt die Rechnung die Nummer <b>{nummer}</b> und wird als PDF versiegelt.
      Danach lässt sie sich nicht mehr ändern oder löschen. Noch einmal „Fertigstellen“ klicken, wenn alles stimmt.</div>
  {/if}
  <div class="knoepfe">
    <button class="knopf" type="button" onclick={fertigMachen} disabled={arbeitet}>{arbeitet ? "Moment …" : fragen ? "Ja, fertigstellen" : "Fertigstellen …"}</button>
    <button class="knopf-2" type="submit" disabled={arbeitet}>Entwurf speichern</button>
    <button class="knopf-2" type="button" onclick={ansehen} disabled={arbeitet}>Vorschau</button>
    <button class="knopf-2" type="button" onclick={() => fertig("")}>Schließen ohne Speichern</button>
  </div>
</form>

<style>
  .formular{border:1px solid var(--marke-violett);background:var(--marke-violett-tint);border-radius:var(--radius-gross);padding:14px 16px;margin:0 0 14px;max-width:880px}
  h3{margin:0 0 10px;font-size:var(--fs-lg)}
  .klein-titel{font-size:var(--fs-sm);font-weight:400}
  fieldset{border:0;margin:0;padding:0}
  fieldset.block{border-top:1px solid var(--n-rand);padding-top:10px;margin-bottom:10px}
  fieldset.block > legend{font-weight:700;font-size:var(--fs-md, 1rem);padding:0;margin-bottom:6px}
  .feld{margin-bottom:10px}
  .feld > label,.feld > legend{display:block;font-weight:600;font-size:var(--fs-sm);margin-bottom:3px}
  .unter{display:block;font-size:var(--fs-sm);margin:4px 0 3px}
  .radios{display:flex;flex-wrap:wrap;gap:4px 16px}
  .radio{display:grid;grid-template-columns:auto 1fr;column-gap:8px;align-items:baseline;font-weight:400;cursor:pointer;margin-bottom:4px;font-size:var(--fs-sm)}
  .radio input{width:auto;margin:0}
  .radio small{grid-column:2;font-size:var(--fs-xs)}
  .haken{display:flex;gap:8px;align-items:center;cursor:pointer;margin:4px 0;font-size:var(--fs-sm)}
  .haken input{width:auto;margin:0}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  .drei{display:grid;grid-template-columns:110px 1fr 1fr;gap:0 14px}
  @media (max-width: 700px){ .zwei,.drei{grid-template-columns:1fr} }
  textarea{width:100%;font:inherit;resize:vertical}
  .treffer{list-style:none;margin:4px 0 0;padding:0;border:1px solid var(--n-rand);border-radius:var(--radius);background:#fff;max-width:420px}
  .treffer li{padding:4px 8px}
  .link{background:none;border:0;padding:0;color:var(--marke-violett-dunkel);text-decoration:underline;cursor:pointer;font:inherit;text-align:left}
  .position{display:grid;grid-template-columns:1fr 70px 80px 130px 90px 32px;gap:0 8px;align-items:start;border-bottom:1px dashed var(--n-rand);margin-bottom:8px}
  @media (max-width: 760px){ .position{grid-template-columns:1fr 1fr} .position .text{grid-column:1 / -1} }
  .summe-pos{padding-top:26px;text-align:right;font-variant-numeric:tabular-nums;font-size:var(--fs-sm)}
  .weg{margin-top:22px;background:none;border:1px solid var(--n-rand);border-radius:var(--radius);cursor:pointer;color:var(--n-text-2);padding:4px 0}
  .mit-einheit{display:flex;align-items:center;gap:6px}
  .einheit{font-size:var(--fs-sm);color:var(--n-muted)}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin-top:4px;line-height:1.4}
  .falsch input{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em,.fehler-text{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  .klein{font-size:var(--fs-sm);line-height:1.45;margin:8px 0}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-xs)}
  .summen{margin:10px 0 0 auto;border-collapse:collapse;font-size:var(--fs-sm);min-width:260px}
  .summen th{text-align:left;font-weight:400;padding:3px 10px 3px 0;color:var(--n-text-2)}
  .summen td{text-align:right;font-variant-numeric:tabular-nums;padding:3px 0}
  .summen .gesamt th,.summen .gesamt td{font-weight:700;border-top:1px solid var(--n-text-2);color:var(--n-text)}
  .hinweis{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 10px;line-height:1.45}
  .hinweis ul{margin:0;padding-left:18px}
  .knoepfe{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
