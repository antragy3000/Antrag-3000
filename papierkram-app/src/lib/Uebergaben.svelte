<script>
  // Seite „Übergaben“: Datei aus Antrag 3000 öffnen, Vorschau, übernehmen,
  // dann die Belege einzeln buchen. Logik in uebergabe.js.
  //
  // WARUM „Übernehmen“ nichts bucht: Antrag 3000 kennt das Belegdatum, aber
  // nicht, wann bezahlt wurde und unter welcher Kategorie es steuerlich
  // läuft. Das bestätigst du je Beleg (Ablauf abgestimmt am 23.11.2026).
  import BuchungFormular from "./BuchungFormular.svelte";
  import * as tresor from "./tresor.js";
  import { dateiVorbereiten } from "./belege.js";
  import {
    inhaltZerlegen, vorschau as vorschauBauen, abzulegendeDateien, mitDateienUebernehmen, nochZuBuchen, hinweise, hinweisErledigt,
    buchungsEntwurf, belegBuchen, belegVerknuepfen, passendeBuchungen, belegTitel,
  } from "./uebergabe.js";
  import { kopplungAnbieten, kopplungLoesen } from "./kopplung.js";
  import { euro, datumDE } from "./geld.js";
  import { alsDialog } from "../../../src/lib/dialog.js";

  let { bh, aendern, appVersion, belegeAblegen, postfach = null, postfachPruefen = async () => {} } = $props();

  let meldung = $state("");
  let fehler = $state("");

  // ---------- Rückfrage ----------
  // WARUM nicht confirm(): Das Dialog-Paket ersetzt es im Programm durch eine
  // Fassung, die nicht wartet. Die Frage erschien nie, gelöscht wurde trotzdem.
  // Darum hier ein eigenes Fenster – und immer: if (!(await fragen(…))) return;
  let frage = $state.raw(null); // {titel, text, ja, fertig}
  const fragen = (titel, text, ja) =>
    new Promise((weiter) => {
      frage = { titel, text, ja, fertig: (antwort) => { frage = null; weiter(antwort); } };
    });

  // ---------- Datei + Code ----------
  let feld = $state(null);
  let ueber = $state(false);
  let datei = $state.raw(null); // {name, bytes}
  let code = $state("");
  let arbeitet = $state(false);
  let offen = $state.raw(null); // {manifest, vorbereitet, shas, v}

  async function nehmen(liste) {
    const d = liste?.[0];
    if (!d) return;
    fehler = ""; meldung = ""; offen = null; code = "";
    if (!/\.a3kuebergabe$/i.test(d.name)) {
      fehler = `„${d.name}“ ist keine Übergabe aus Antrag 3000 (Dateiendung .a3kuebergabe).`;
      return;
    }
    datei = { name: d.name, bytes: new Uint8Array(await d.arrayBuffer()) };
  }

  /** Entschlüsselten Inhalt prüfen und die Vorschau bauen.
   *  quelle = {postfach: Dateiname} bei einer Übergabe aus dem Postfach. */
  async function vorbereiten(inhalt, quelle = null) {
    const { manifest, dateien } = inhaltZerlegen(inhalt);
    const vorbereitet = [];
    for (let i = 0; i < dateien.length; i++) vorbereitet.push(await dateiVorbereiten(manifest.dateien[i].name, dateien[i]));
    const shas = vorbereitet.map((x) => x.sha256);
    offen = { manifest, vorbereitet, shas, quelle, v: vorschauBauen(bh, manifest, shas) };
  }

  async function oeffnen(ev) {
    ev.preventDefault();
    fehler = ""; arbeitet = true;
    try {
      await vorbereiten(await tresor.uebergabeOeffnen(datei.bytes, code));
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  async function ausPostfach(u) {
    fehler = ""; meldung = ""; arbeitet = true; datei = null;
    try {
      await vorbereiten(await tresor.postfachOeffnen(u.nachricht.name, u.kopplung.schluessel), { postfach: u.nachricht.name });
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  async function verwerfen() {
    const name = offen?.quelle?.postfach;
    if (!name) return;
    if (!(await fragen("Übergabe verwerfen?", "Sie wird aus dem Postfach gelöscht, ohne dass du sie übernimmst. In Antrag 3000 bleibt alles, wie es ist – du kannst jederzeit neu übergeben.", "Verwerfen"))) return;
    fehler = "";
    try {
      await tresor.postfachEntfernen(name);
      meldung = "Übergabe verworfen.";
      abbrechen();
      await postfachPruefen();
    } catch (e) { fehler = e?.message ?? String(e); }
  }

  function abbrechen() {
    offen = null; datei = null; code = ""; fehler = "";
  }

  async function annehmen() {
    fehler = ""; arbeitet = true;
    const { manifest, vorbereitet, shas } = offen;
    try {
      const jetzt = new Date().toISOString();
      const idx = abzulegendeDateien(bh, manifest, shas);
      const metas = idx.length ? await belegeAblegen(idx.map((i) => vorbereitet[i])) : [];
      let zahlen;
      await aendern((alt) => {
        const r = mitDateienUebernehmen(alt, manifest, idx, metas, jetzt, appVersion);
        zahlen = r.zahlen;
        return r.bh;
      });
      meldung = `„${manifest.projekt.name}“ übernommen: ${zahlen.neu} neu, ${zahlen.geaendert} geändert, ${zahlen.unveraendert} unverändert${zahlen.geloescht ? `, ${zahlen.geloescht} in Antrag 3000 gelöscht` : ""}. Gebucht wurde nichts.`;
      // Aus dem Postfach erst entfernen, NACHDEM die Übernahme gespeichert ist.
      const ausFach = offen.quelle?.postfach;
      abbrechen();
      if (ausFach) {
        try { await tresor.postfachEntfernen(ausFach); } catch { /* bleibt liegen – beim nächsten Öffnen steht „schon übernommen“ */ }
        await postfachPruefen();
      }
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }

  // ---------- Kopplung mit Antrag 3000 (gleicher Computer) ----------
  const kopplungen = $derived(bh.kopplungen ?? []);
  const gekoppelt = $derived(kopplungen.filter((k) => k.status === "gekoppelt"));
  const angeboten = $derived(kopplungen.find((k) => k.status === "angeboten") ?? null);
  let neuerCode = $state(null); // {id, code} – nur in dieser Sitzung sichtbar
  let koppelnLaeuft = $state(false);

  async function koppeln() {
    fehler = ""; meldung = ""; koppelnLaeuft = true;
    try {
      const k = await tresor.postfachKopplungErzeugen();
      const jetzt = new Date().toISOString();
      let zurueck = [];
      // ERST im Tresor speichern, DANN das Angebot ablegen und den Code zeigen.
      await aendern((alt) => {
        const r = kopplungAnbieten(alt, k, jetzt, appVersion);
        zurueck = r.zurueckziehen;
        return r.bh;
      });
      for (const id of zurueck) await tresor.postfachAngebotEntfernen(id).catch(() => {});
      await tresor.postfachAngebotAblegen(k.id, k.schluessel, k.code, bh.name, jetzt);
      neuerCode = { id: k.id, code: k.code };
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      koppelnLaeuft = false;
    }
  }

  async function koppelnAbbrechen(id) {
    fehler = "";
    try {
      await tresor.postfachAngebotEntfernen(id).catch(() => {});
      await aendern((alt) => kopplungLoesen(alt, id, new Date().toISOString(), appVersion));
      neuerCode = null;
    } catch (e) { fehler = e?.message ?? String(e); }
  }

  async function loesen(k) {
    const wer = k.organisation?.name ? " („" + k.organisation.name + "“)" : "";
    if (!(await fragen("Kopplung mit Antrag 3000" + wer + " lösen?", "Übergaben gehen dann nur noch als Datei mit Code. In Antrag 3000 die Kopplung bitte ebenfalls lösen.", "Kopplung lösen"))) return;
    fehler = "";
    try {
      await aendern((alt) => kopplungLoesen(alt, k.id, new Date().toISOString(), appVersion));
      meldung = "Kopplung gelöst.";
    } catch (e) { fehler = e?.message ?? String(e); }
  }

  // Sobald die Kopplung bestätigt ist, den Code nicht mehr zeigen.
  $effect(() => {
    if (neuerCode && !kopplungen.some((k) => k.id === neuerCode.id && k.status === "angeboten")) neuerCode = null;
  });
  const bereit = $derived(postfach?.uebergaben ?? []);
  const angebotWeg = $derived(!!angeboten && (postfach?.angebotWeg ?? []).includes(angeboten.id));
  const zeitText = (sek) => (sek ? new Date(sek * 1000).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "");

  // ---------- Noch zu buchen ----------
  const projekte = $derived(new Map((bh.projekte ?? []).map((p) => [p.id, p])));
  const offeneBelege = $derived(nochZuBuchen(bh).sort((a, b) => String(a.stand.datum ?? "").localeCompare(String(b.stand.datum ?? ""))));
  const offeneHinweise = $derived(hinweise(bh));
  let formId = $state(null);
  const schluessel = (e) => `${e.projekt_id}|${e.id}`;

  async function buchenFertig(e, entwurf) {
    const neu = await aendern((alt) => belegBuchen(alt, e.id, e.projekt_id, entwurf, new Date().toISOString(), appVersion));
    formId = null;
    meldung = `Gebucht als Nr. ${neu.journal.length}${e.dateien.length ? " – die Belegdateien hängen an der Buchung" : ""}.`;
  }
  async function verknuepfen(e, nr) {
    fehler = ""; meldung = "";
    try {
      await aendern((alt) => belegVerknuepfen(alt, e.id, e.projekt_id, nr, new Date().toISOString(), appVersion));
      meldung = `Mit Buchung Nr. ${nr} verknüpft – nicht doppelt gebucht.`;
    } catch (x) { fehler = x?.message ?? String(x); }
  }
  async function gesehen(h) {
    fehler = ""; meldung = "";
    try {
      await aendern((alt) => hinweisErledigt(alt, h.eintrag.id, h.eintrag.projekt_id, new Date().toISOString(), appVersion));
    } catch (x) { fehler = x?.message ?? String(x); }
  }

  const FELD_WERT = {
    brutto_cent: (v) => (v === null ? "–" : euro(v)),
    datum: (v) => (v ? datumDE(v) : "–"),
    zuordnungen: (v) => ((v ?? []).length ? v.map((z) => (z.betrag_cent === null ? "–" : euro(z.betrag_cent))).join(" + ") : "keine"),
  };
  const wert = (feld, v) => (FELD_WERT[feld] ? FELD_WERT[feld](v) : v === null || v === "" ? "–" : String(v));
  const kurz = (s, n = 60) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const anzahl = (n, eins, viele) => (n === 1 ? `1 ${eins}` : `${n} ${viele}`);
</script>

<div class="kopf">
  <div>
    <h1>Übergaben</h1>
    <p class="unter leise">Belege aus Antrag 3000 übernehmen. Gebucht wird erst, wenn du bestätigst.</p>
  </div>
</div>

{#if meldung}<div class="ok-box">✓ {meldung}</div>{/if}
{#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}

<!-- ---------- Datei öffnen ---------- -->
{#if offen}
  {@const v = offen.v}
  <div class="karte block">
    <h3>„{v.projekt.name}“{#if v.organisation.name}<span class="org leise">&nbsp;·&nbsp;{v.organisation.name}</span>{/if}</h3>
    <p class="klein leise">
      Aus Antrag 3000{offen.manifest.app.version ? ` ${offen.manifest.app.version}` : ""}, erstellt am {datumDE(offen.manifest.erstellt_am.slice(0, 10))}.
      {v.projektNeu ? "Dieses Projekt ist neu in Papierkram." : "Dieses Projekt wurde schon einmal übernommen."}
    </p>
    {#if v.veraltet}
      <div class="warn" role="alert">⚠ Diese Übergabe ist <b>älter</b> als die zuletzt übernommene für dieses Projekt. Übernehmen würde neuere Angaben zurückdrehen – darum geht es hier nicht. Übergib in Antrag 3000 einfach neu.</div>
    {:else if v.schonUebernommen}
      <p class="klein leise">Genau diese Übergabe wurde schon übernommen – noch einmal übernehmen ändert nichts.</p>
    {/if}
    <ul class="liste-zahlen">
      {#if v.neu.length || !(v.geaendert.length || v.geloescht.length || v.unveraendert.length)}<li><b>{v.neu.length}</b> neu – kommen auf „Noch zu buchen“</li>{/if}
      {#if v.geaendert.length}<li><b>{v.geaendert.length}</b> in Antrag 3000 geändert</li>{/if}
      {#if v.unveraendert.length}<li><b>{v.unveraendert.length}</b> schon übernommen, unverändert</li>{/if}
      {#if v.geloescht.length}<li><b>{v.geloescht.length}</b> in Antrag 3000 gelöscht</li>{/if}
      {#if v.neueDateien}<li>{anzahl(v.neueDateien, "Belegdatei wird", "Belegdateien werden")} versiegelt abgelegt</li>{/if}
      {#if v.foerderungen.length}<li>{anzahl(v.foerderungen.length, "bewilligte Förderung", "bewilligte Förderungen")} → „Projekte & Förderungen“</li>{/if}
    </ul>

    {#if v.neu.length}
      <h4>Neu</h4>
      <table class="probe">
        <tbody>
          {#each v.neu.slice(0, 8) as n}
            <tr><td class="nowrap">{n.beleg.datum ? datumDE(n.beleg.datum) : "–"}</td><td>{kurz(belegTitel(n.beleg))}</td>
              <td class="betrag">{n.beleg.brutto_cent === null ? "ohne Betrag" : euro(n.beleg.brutto_cent)}</td><td class="leise">{n.dateien ? anzahl(n.dateien, "Datei", "Dateien") : ""}</td></tr>
          {/each}
        </tbody>
      </table>
      {#if v.neu.length > 8}<p class="leise klein">… und {v.neu.length - 8} weitere.</p>{/if}
    {/if}

    {#if v.geaendert.length}
      <h4>In Antrag 3000 geändert</h4>
      {#each v.geaendert as g}
        <div class="aenderung">
          <b>{belegTitel(g.beleg)}</b>
          {#if g.gebucht}<span class="chip">gebucht als Nr. {g.gebucht} – bleibt so, du bekommst einen Hinweis</span>{:else}<span class="chip">noch nicht gebucht – wird aktualisiert</span>{/if}
          {#if g.wiederDa}<small>war gelöscht, ist wieder da</small>{/if}
          {#each g.unterschiede as u}<small>{u.titel}: {wert(u.feld, u.alt)} → {wert(u.feld, u.neu)}</small>{/each}
          {#if g.dateien}<small>{anzahl(g.dateien, "neue Datei", "neue Dateien")}{g.gebucht ? " – kommt an die Buchung" : ""}</small>{/if}
        </div>
      {/each}
    {/if}

    {#if v.geloescht.length}
      <h4>In Antrag 3000 gelöscht</h4>
      {#each v.geloescht as g}
        <div class="aenderung"><b>{belegTitel(g.eintrag.stand)}</b>
          <small>{g.gebucht ? `Gebucht als Nr. ${g.gebucht} – bleibt gebucht, du bekommst einen Hinweis.` : "Noch nicht gebucht – verschwindet von „Noch zu buchen“."}</small></div>
      {/each}
    {/if}

    <div class="knoepfe-links">
      <button class="knopf" onclick={annehmen} disabled={arbeitet || v.veraltet}>{arbeitet ? "Wird übernommen …" : "Übernehmen"}</button>
      <button class="knopf-2" onclick={abbrechen} disabled={arbeitet}>{offen.quelle?.postfach ? "Später" : "Abbrechen"}</button>
      {#if offen.quelle?.postfach}<button class="knopf-2 gefahr" onclick={verwerfen} disabled={arbeitet}>Verwerfen</button>{/if}
    </div>
  </div>
{:else if datei}
  <form class="karte block" onsubmit={oeffnen}>
    <h3>„{datei.name}“</h3>
    <p class="klein">Gib den Code ein, den Antrag 3000 beim Speichern angezeigt hat (z. B. K7QF-3MXA-9TPR).</p>
    <div class="feld schmal">
      <label for="ue-code">Einmal-Code</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input id="ue-code" class="code" bind:value={code} autocomplete="off" spellcheck="false" autofocus placeholder="XXXX-XXXX-XXXX" />
    </div>
    <div class="knoepfe-links">
      <button class="knopf" disabled={arbeitet || !code.trim()}>{arbeitet ? "Wird geöffnet …" : "Öffnen"}</button>
      <button type="button" class="knopf-2" onclick={abbrechen} disabled={arbeitet}>Abbrechen</button>
    </div>
  </form>
{:else}
  {#if bereit.length}
    <div class="karte block postfach">
      <h3>📥 Bereit von Antrag 3000</h3>
      {#each bereit as u (u.nachricht.name)}
        <div class="fach-zeile">
          <div><b>{u.projekt?.name ?? "Neues Projekt"}</b>
            <small class="leise">{u.kopplung.organisation?.name ? u.kopplung.organisation.name + " · " : ""}abgelegt {zeitText(u.nachricht.geaendert)}</small></div>
          <button class="knopf klein-knopf" onclick={() => ausPostfach(u)} disabled={arbeitet}>{arbeitet ? "Wird geöffnet …" : "Ansehen"}</button>
        </div>
      {/each}
    </div>
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="ablage" class:ueber
    ondragover={(e) => { e.preventDefault(); ueber = true; }}
    ondragleave={() => (ueber = false)}
    ondrop={(e) => { e.preventDefault(); ueber = false; nehmen(e.dataTransfer?.files); }}>
    <b>Übergabe aus Antrag 3000 hier hineinziehen</b>
    <span class="leise">Datei mit der Endung .a3kuebergabe – in Antrag 3000 unter Abrechnung → Belege → „An Papierkram übergeben“</span>
    <button type="button" class="knopf-2" onclick={() => feld.click()}>Datei wählen</button>
    <input bind:this={feld} type="file" hidden aria-label="Übergabe-Datei wählen" accept=".a3kuebergabe"
      onchange={(e) => { nehmen(e.currentTarget.files); e.currentTarget.value = ""; }} />
  </div>

  <div class="karte block kopplung">
    <h3>Antrag 3000 auf diesem Computer</h3>
    {#each gekoppelt as k (k.id)}
      <div class="fach-zeile">
        <div>✓ <b>Gekoppelt</b>{#if k.organisation?.name}&nbsp;mit „{k.organisation.name}“{/if}
          <small class="leise">seit {datumDE(String(k.gekoppelt_am ?? "").slice(0, 10))} – Belege kommen automatisch an und werden übernommen. Gebucht wird erst, wenn du bestätigst.</small></div>
        <button class="knopf-2 klein-knopf" onclick={() => loesen(k)}>Kopplung lösen</button>
      </div>
    {/each}
    {#if neuerCode}
      <p class="klein">So geht es weiter:</p>
      <ol class="schritte klein">
        <li>In <b>Antrag 3000</b>: Abrechnung → Belege → <b>„📤 An Papierkram übergeben“</b>.</li>
        <li>Im Fenster, das sich öffnet, diesen Code eingeben:</li>
      </ol>
      <p class="grosscode" aria-label="Kopplungs-Code">{neuerCode.code}</p>
      <p class="klein leise">Danach hierher zurückkommen – die Kopplung erscheint von selbst. Der Code gilt nur für dieses eine Koppeln.</p>
      <div class="knoepfe-links">
        <button class="knopf-2" onclick={() => postfachPruefen()}>Nachsehen</button>
        <button class="knopf-2" onclick={() => koppelnAbbrechen(neuerCode.id)}>Abbrechen</button>
      </div>
    {:else if angeboten}
      <p class="klein">{angebotWeg ? "Das Kopplungs-Angebot ist nicht mehr im Postfach." : "Die Kopplung wurde angeboten, aber in Antrag 3000 noch nicht angenommen. Den Code zeigt Papierkram nur einmal."}</p>
      <div class="knoepfe-links">
        <button class="knopf" onclick={koppeln} disabled={koppelnLaeuft}>Neuen Code anzeigen</button>
        <button class="knopf-2" onclick={() => koppelnAbbrechen(angeboten.id)}>Abbrechen</button>
      </div>
    {:else if !gekoppelt.length}
      <p class="klein">Läuft Antrag 3000 auf <b>diesem</b> Computer? Dann einmal koppeln – danach kommen Übergaben direkt hier an, ohne Datei und Code.</p>
      <button class="knopf-2" onclick={koppeln} disabled={koppelnLaeuft}>{koppelnLaeuft ? "Einen Moment …" : "Mit Antrag 3000 koppeln"}</button>
    {/if}
  </div>
{/if}

<!-- ---------- Hinweise zu Gebuchtem ---------- -->
{#if offeneHinweise.length}
  <div class="karte block">
    <h3>Hinweise aus Antrag 3000</h3>
    <p class="klein leise">Diese Belege sind schon gebucht. Papierkram ändert Gebuchtes nie von selbst – falls nötig, korrigiere die Buchung unter „Buchungen“.</p>
    {#each offeneHinweise as h}
      <div class="hinweis">
        <div>
          <b>{belegTitel(h.eintrag.stand)}</b> <span class="chip">Nr. {h.nr}</span>
          {#if h.art === "geaendert"}
            {#each h.unterschiede as u}<small>In Antrag 3000 geändert – {u.titel}: {wert(u.feld, u.alt)} → {wert(u.feld, u.neu)}</small>{/each}
          {:else}
            <small>In Antrag 3000 gelöscht.</small>
          {/if}
        </div>
        <button class="knopf-2 klein-knopf" onclick={() => gesehen(h)}>Zur Kenntnis genommen</button>
      </div>
    {/each}
  </div>
{/if}

<!-- ---------- Noch zu buchen ---------- -->
{#if offeneBelege.length}
  <div class="karte tabelle">
    <h3>Noch zu buchen ({offeneBelege.length})</h3>
    <table>
      <thead><tr><th>Belegdatum</th><th>Beleg</th><th>Projekt</th><th class="betrag">Betrag</th><th>Vorschlag</th><th></th></tr></thead>
      <tbody>
        {#each offeneBelege as e (schluessel(e))}
          {@const s = e.stand}
          {@const passend = passendeBuchungen(bh, e)}
          <tr>
            <td class="nowrap">{s.datum ? datumDE(s.datum) : "–"}</td>
            <td>{belegTitel(s)}
              {#if s.nummer}<small class="leise">Beleg {s.nummer} in Antrag 3000</small>{/if}
              {#if e.dateien.length}<small class="leise">📎 {e.dateien.map((f) => f.name).join(", ")}</small>{/if}
              {#if s.notiz}<small class="leise">Notiz: {kurz(s.notiz, 80)}</small>{/if}</td>
            <td>{projekte.get(e.projekt_id)?.name ?? "–"}</td>
            <td class="betrag">{s.brutto_cent === null ? "–" : euro(s.brutto_cent)}</td>
            <td>
              {#each passend as p}
                <div class="vorschlag-zeile"><span class="chip v">Schon gebucht? Nr. {p.nr}: {kurz(p.text, 30)} ({datumDE(p.datum)})</span>
                  <button class="knopf-2 klein-knopf" onclick={() => verknuepfen(e, p.nr)}>Verknüpfen</button></div>
              {/each}
              {#if !passend.length}<span class="chip leise-chip">keine passende Buchung</span>{/if}
            </td>
            <td class="nowrap"><button class="knopf klein-knopf" onclick={() => (formId = formId === schluessel(e) ? null : schluessel(e))}>{formId === schluessel(e) ? "Schließen" : "Buchen"}</button></td>
          </tr>
          {#if formId === schluessel(e)}
            <tr class="formular-zeile"><td colspan="6">
              <div class="formular-rahmen">
                <p class="klein">Bitte prüfe vor allem <b>wann bezahlt wurde</b> und <b>wofür</b> (Kategorie).</p>
                <BuchungFormular {bh} start={buchungsEntwurf(bh, e)} absenden={(x) => buchenFertig(e, x)} abbrechen={() => (formId = null)} />
              </div>
            </td></tr>
          {/if}
        {/each}
      </tbody>
    </table>
  </div>
{:else if (bh.a3k_belege ?? []).length}
  <p class="leise klein">Alle übernommenen Belege sind gebucht. 🎉</p>
{/if}

<!-- ---------- Verlauf ---------- -->
{#if (bh.uebergaben ?? []).length}
  <div class="karte block verlauf">
    <h3>Bisherige Übergaben</h3>
    <table>
      <tbody>
        {#each [...bh.uebergaben].reverse() as u}
          <tr><td class="nowrap">{datumDE(u.wann.slice(0, 10))}</td><td>{u.projekt}</td>
            <td class="leise">{u.zahlen.neu} neu · {u.zahlen.geaendert} geändert · {u.zahlen.unveraendert} unverändert{u.zahlen.geloescht ? ` · ${u.zahlen.geloescht} gelöscht` : ""}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

{#if frage}
  <div class="schleier">
    <div class="fenster" use:alsDialog={{ schliessen: () => frage.fertig(false) }} aria-describedby="frage-text">
      <h2>{frage.titel}</h2>
      <p id="frage-text">{frage.text}</p>
      <div class="frage-knoepfe">
        <button class="knopf-2" onclick={() => frage.fertig(false)}>Abbrechen</button>
        <button class="knopf" onclick={() => frage.fertig(true)}>{frage.ja}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  h1{font-size:var(--fs-xl);margin:6px 0 4px}
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  h4{margin:14px 0 6px;font-size:var(--fs-md, 1rem)}
  .kopf{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:12px}
  .unter{margin:0}
  .org{font-weight:400;font-size:var(--fs-sm)}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:760px}
  .klein{font-size:var(--fs-sm)}
  p{margin:0 0 10px;line-height:1.45}
  .ok-box{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin-bottom:12px}
  .ablage{border:2px dashed var(--n-rand);border-radius:var(--radius-gross);padding:18px;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;font-size:var(--fs-sm);background:#fff;margin-bottom:14px;max-width:760px}
  .ablage.ueber{border-color:var(--marke-violett-knopf);background:var(--marke-violett-tint)}
  .ablage b{color:var(--n-text-2)}
  .liste-zahlen{margin:0 0 12px 18px;padding:0;font-size:var(--fs-sm);line-height:1.6}
  .schmal{max-width:340px}
  .code{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:1.2rem;letter-spacing:.08em;text-transform:uppercase}
  .knoepfe-links{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
  .probe{margin:0 0 6px;max-width:700px}
  .probe td{padding:4px 8px 4px 0}
  .aenderung,.hinweis{border-top:1px solid var(--n-rand);padding:8px 0;font-size:var(--fs-sm)}
  .aenderung small,.hinweis small{display:block;font-size:var(--fs-xs);color:var(--n-text-2)}
  .hinweis{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
  .hinweis button{white-space:nowrap;flex-shrink:0}
  .tabelle{padding:10px 12px;overflow-x:auto;margin-bottom:14px}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  .nowrap{white-space:nowrap}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .chip{display:inline-block;background:var(--n-flaeche-2);border:1px solid var(--n-rand);border-radius:999px;padding:1px 8px;font-size:var(--fs-xs);color:var(--n-text-2)}
  .chip.v{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);border-color:transparent}
  .leise-chip{color:var(--n-muted)}
  .vorschlag-zeile{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-sm)}
  .formular-zeile td{background:var(--n-flaeche-2)}
  .formular-rahmen{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:12px 14px;max-width:560px}
  .verlauf td{padding:5px 8px 5px 0}
  .fach-zeile{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-top:1px solid var(--n-rand);font-size:var(--fs-sm)}
  h3 + .fach-zeile{border-top:0}
  .fach-zeile small{display:block;font-size:var(--fs-xs)}
  .fach-zeile button{white-space:nowrap;flex-shrink:0}
  .postfach{border-color:var(--marke-violett-knopf)}
  .schritte{margin:0 0 6px 18px;padding:0;line-height:1.6}
  .grosscode{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:1.8rem;font-weight:700;letter-spacing:.12em;text-align:center;padding:10px;border:2px dashed var(--n-rand);border-radius:var(--radius-gross);user-select:all;max-width:420px}
  .warn{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin-bottom:10px}
  .gefahr{color:var(--sig-gefahr-text)}
  .frage-knoepfe{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:20px}
</style>
