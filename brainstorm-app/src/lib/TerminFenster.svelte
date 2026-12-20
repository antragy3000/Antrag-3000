<script>
  // Fenster für einen Termin oder eine Serie. Eigenes, schlankes Fenster: Das
  // von Dispo 3000 hängt an Zusagen, Team und Gastspielen. Geprüft und gerechnet
  // wird mit Dispos termine.js. `termin` ist in Dispo-Form (planung.js).
  //
  // Serien: „nur dieser Termin“ oder „dieser und alle folgenden“. Frühere Tage
  // bleiben immer, wie sie waren.
  import { untrack } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import * as t from "../../../dispo-app/src/lib/termine.js";
  import { neueId } from "./kennung.js";
  import { mitWarnung, warnungenEntwurf } from "./planung.js";
  import { tagOk } from "./tage.js";
  import { dauerText, PHASENNAME_MAX as TITEL_MAX } from "./zeitplan.js";

  // aendern(fn): fn(daten) -> neue Daten, ein Schritt zurück; fertig(meldung, datum, id)
  // muster: Vorgabe für eine neue Serie („Termine daraus machen“ an einer Phase)
  let { daten, termin, neu = false, muster = null, leute, aendern, fertig, schliessen } = $props();

  const serie = untrack(() => (!neu && termin.serie ? t.serieFinden(daten, termin.serie.id) : null));
  let f = $state(untrack(() => ({ art: termin.art, titel: termin.titel, datum: termin.datum, von: termin.von, bis: termin.bis, raum: termin.raum_id ?? "", wer: termin.beteiligte.map((e) => e.person_id) })));
  let umfang = $state("tag"); // nur bei einer Serie: "tag" | "ab"
  let wieder = $state(untrack(() => !!muster));
  let m = $state(untrack(() => ({ wochentage: [...(muster ?? serie?.muster)?.wochentage ?? [t.wochentag(termin.datum)]], bis_datum: (muster ?? serie?.muster)?.bis_datum ?? t.tagPlus(termin.datum, 27) })));
  let tageGewaehlt = untrack(() => !!muster);
  let mitMuster = $derived(serie ? umfang === "ab" : wieder);
  let musterRoh = $derived({ wochentage: m.wochentage, von_datum: serie ? serie.muster.von_datum : f.datum, bis_datum: m.bis_datum });
  let fehler = $state({});

  // ---- Bequemlichkeiten ----
  function datumNeu() {
    if (serie || !tagOk(f.datum)) return;
    if (!tageGewaehlt) m.wochentage = [t.wochentag(f.datum)];
    if (m.bis_datum < f.datum) m.bis_datum = t.tagPlus(f.datum, 27);
  }
  function artNeu() {
    if (neu && f.art === "vorstellung" && f.von === "10:00" && f.bis === "14:00") [f.von, f.bis] = ["19:30", "22:00"];
  }
  const wochentagUm = (w) => {
    tageGewaehlt = true;
    m.wochentage = m.wochentage.includes(w) ? m.wochentage.filter((x) => x !== w) : [...m.wochentage, w].sort();
  };

  // ---- Wer? ----
  let neuePerson = $state("");
  let personFehler = $state("");
  function personDazu() {
    personFehler = leute.pruefen("person", neuePerson).fehler;
    if (personFehler) return;
    f.wer.push(leute.anlegen("person", neuePerson));
    neuePerson = "";
  }
  let alle = $derived(daten.personen.length > 0 && daten.personen.every((p) => f.wer.includes(p.id)));
  /** Tage, die dieses Fenster gerade meint (für „ist da nicht da“). */
  let tage = $derived.by(() => {
    if (!mitMuster) return tagOk(f.datum) ? [f.datum] : [];
    const r = t.musterPruefen(musterRoh);
    return Object.keys(r.fehler).length ? [] : t.serienTage(r.wert).filter((d) => !serie || d >= termin.serie.tag);
  });
  function fehlt(p) {
    const n = tage.filter((d) => t.sperrenAm(p, d).length).length;
    return !n ? "" : tage.length === 1 ? "an dem Tag nicht da" : `an ${n} von ${tage.length} Tagen nicht da`;
  }

  // ---- Prüfen und speichern ----
  const beteiligte = () => f.wer.map((id) => ({ typ: "person", person_id: id }));
  const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Vorlage der Serie: Nur was hier geändert wurde, gilt für alle folgenden. */
  function vorlageNeu(wert) {
    const v = { ...serie.vorlage };
    for (const k of ["art", "titel", "von", "bis", "raum_id", "beteiligte"]) if (!gleich(wert[k], termin[k])) v[k] = wert[k];
    return v;
  }
  const serieAendern = (d, wert, mwert) => {
    const r = t.serienPlan(d, serie.id, { vorlage: vorlageNeu(wert), muster: mwert, ab: termin.serie.tag }, neueId);
    // Der Termin selbst bekommt genau das, was im Fenster steht, auch wenn er vorher eigens geändert war.
    const { id: _i, datum: _d, serie: _s, ...felder } = wert;
    return { ...r, daten: { ...r.daten, termine: r.daten.termine.map((x) => (x.id === termin.id ? { ...x, ...felder } : x)) } };
  };
  function pruefen() {
    const roh = { ...termin, ...f, raum_id: f.raum === "neu" ? null : f.raum || null, beteiligte: beteiligte(), datum: serie && mitMuster ? termin.datum : f.datum };
    const r = t.terminPruefen(roh, daten);
    const fe = { ...r.fehler };
    if (!fe.datum && !tagOk(r.wert.datum)) fe.datum = "Bitte ein Datum wählen.";
    const mp = mitMuster ? t.musterPruefen(musterRoh) : { fehler: {}, wert: null };
    if (mp.fehler.wochentage) fe.wochentage = mp.fehler.wochentage;
    if (mp.fehler.bis_datum) fe.bis_datum = mp.fehler.bis_datum;
    else if (mitMuster && !fe.datum && !tagOk(m.bis_datum)) fe.bis_datum = "Bitte den letzten Tag der Serie wählen.";
    if (f.raum === "neu") {
      const n = leute.pruefen("raum", neuerRaum).fehler;
      if (n) fe.raum = n;
    }
    return { fehler: fe, wert: r.wert, muster: mp.wert };
  }
  // ---- Warnungen für den ungespeicherten Stand, wie in Dispo: nur ein Hinweis ----
  let warnungen = $derived.by(() => {
    if (mitMuster) return [];
    const p = pruefen();
    return Object.keys(p.fehler).some((x) => x !== "raum") ? [] : warnungenEntwurf(daten, p.wert);
  });
  let offeneW = $derived(warnungen.filter((w) => !w.quittung));
  /** Bei einer Serie: Wie viele ihrer Termine hätten eine Warnung? Gerechnet mit Probe-Kennungen. */
  let serienWarnung = $derived.by(() => {
    if (!mitMuster) return 0;
    const p = pruefen();
    if (Object.keys(p.fehler).some((x) => x !== "raum")) return 0;
    let i = 0;
    const id = () => `vorschau${i++}`;
    try {
      const vorher = new Set(daten.termine.map((x) => x.id)), alteSerien = new Set(daten.serien.map((x) => x.id));
      const nd = serie ? serieAendern(daten, p.wert, p.muster).daten : t.serieAnlegen({ ...daten, termine: daten.termine.filter((x) => x.id !== termin.id) }, p.wert, p.muster, id);
      // Serie ab hier: ihre Tage ab diesem, in der bisherigen oder (wenn sie sich teilt) in der neuen Serie.
      const dazu = (x) => x.serie && x.serie.tag >= termin.serie.tag && (x.serie.id === serie.id || !alteSerien.has(x.serie.id));
      const betroffen = nd.termine.filter((x) => (serie ? dazu(x) : !vorher.has(x.id))).map((x) => x.id);
      return mitWarnung(nd, betroffen);
    } catch {
      return 0;
    }
  });
  let neuerRaum = $state("");
  const termineText = (n) => (n === 1 ? "1 Termin" : `${n} Termine`);
  /** Was beim Speichern einer Serie passiert, in einem Satz. */
  let folge = $derived.by(() => {
    if (!mitMuster) return "";
    const p = pruefen();
    if (Object.keys(p.fehler).some((k) => k !== "raum")) return "";
    if (!serie) return `${termineText(tage.length)}: ${t.musterText(p.muster)}.`;
    const r = serieAendern(daten, p.wert, p.muster);
    const n = tage.length - r.neu;
    return [`Gilt für ${termineText(Math.max(0, n))}`, r.neu ? `${r.neu} ${r.neu === 1 ? "kommt" : "kommen"} dazu` : "", r.entfallen.length ? `${r.entfallen.length} ${r.entfallen.length === 1 ? "fällt" : "fallen"} weg` : ""].filter(Boolean).join(", ") + ". Einzeln geänderte Tage behalten ihre Änderung.";
  });

  async function absenden() {
    const p = pruefen();
    fehler = p.fehler;
    if (Object.keys(fehler).length) throw new Error("Bitte die markierten Felder prüfen.");
    const { wert } = p;
    if (f.raum === "neu") wert.raum_id = leute.anlegen("raum", neuerRaum);
    if (!mitMuster) aendern((d) => t.terminSetzen(d, wert));
    else if (!serie) aendern((d) => t.serieAnlegen({ ...d, termine: d.termine.filter((x) => x.id !== termin.id) }, wert, p.muster, neueId));
    else aendern((d) => serieAendern(d, wert, p.muster).daten);
    fertig(mitMuster && !serie ? `${termineText(tage.length)} angelegt.` : neu ? "Termin angelegt." : "Gespeichert.", wert.datum, termin.id);
  }

  let folgende = $derived(serie ? daten.termine.filter((x) => x.serie?.id === serie.id && x.serie.tag >= termin.serie.tag).length : 0);
  function loeschen() {
    const reihe = serie && umfang === "ab", n = folgende; // vorher zählen
    aendern((d) => (reihe ? t.serienPlan(d, serie.id, { ab: termin.serie.tag, loeschen: true }, neueId).daten : t.terminLoeschen(d, termin.id)));
    fertig(`${reihe ? termineText(n) : "Termin"} gelöscht. Strg+Z holt ${reihe && n > 1 ? "sie" : "ihn"} zurück.`, termin.datum, null);
  }
</script>

<Dialog
  titel={neu ? "Termin dazu" : "Termin ändern"}
  knopf={neu ? "Eintragen" : "Speichern"}
  speichern={absenden}
  {schliessen}
  archiviert={neu ? undefined : false}
  loeschen={neu ? null : loeschen}
  loeschFrage={serie && umfang === "ab" ? `Diesen und alle folgenden löschen (${termineText(folgende)})? Mit Strg+Z kommen sie zurück.` : "Diesen Termin löschen? Mit Strg+Z kommt er zurück."}
>
  <p class="klein oben">Alles hier ist ein Gedankenspiel, niemand bekommt eine Nachricht.</p>
  {#if serie}
    <fieldset class="feld">
      <legend>Gehört zu einer Serie ({t.musterText(serie.muster)}). Was willst du ändern oder löschen?</legend>
      <label class="haken"><input type="radio" name="tf-umfang" value="tag" bind:group={umfang} /><span>Nur diesen Termin</span></label>
      <label class="haken"><input type="radio" name="tf-umfang" value="ab" bind:group={umfang} /><span>Diesen und alle folgenden</span></label>
    </fieldset>
  {/if}
  <div class="zwei">
    <div class="feld">
      <label for="tf-art">Art</label>
      <select id="tf-art" bind:value={f.art} onchange={artNeu}>{#each t.TERMIN_ARTEN as a (a.wert)}<option value={a.wert}>{a.text}</option>{/each}</select>
    </div>
    <div class="feld">
      <label for="tf-titel">Titel (freiwillig)</label>
      <input id="tf-titel" bind:value={f.titel} maxlength={TITEL_MAX} placeholder={t.artText(f.art)} autocomplete="off" />
    </div>
  </div>
  <div class="drei">
    <div class="feld">
      {#if serie && umfang === "ab"}
        <span class="wie-label">Ab</span><span class="fest">{t.tagText(termin.serie.tag)}</span>
      {:else}
        <label for="tf-datum">{wieder && !serie ? "Erster Tag" : "Tag"}</label>
        <input id="tf-datum" type="date" bind:value={f.datum} oninput={datumNeu} aria-invalid={!!fehler.datum} aria-describedby={fehler.datum ? "tf-datum-f" : "tf-wt"} />
        {#if fehler.datum}<p class="fehlertext" id="tf-datum-f">{fehler.datum}</p>{/if}
      {/if}
    </div>
    <div class="feld">
      <label for="tf-von">Von</label>
      <input id="tf-von" type="time" bind:value={f.von} aria-invalid={!!fehler.von} aria-describedby={fehler.von ? "tf-von-f" : undefined} />
      {#if fehler.von}<p class="fehlertext" id="tf-von-f">{fehler.von}</p>{/if}
    </div>
    <div class="feld">
      <label for="tf-bis">Bis</label>
      <input id="tf-bis" type="time" bind:value={f.bis} aria-invalid={!!fehler.bis} aria-describedby={fehler.bis ? "tf-bis-f" : "tf-wt"} />
      {#if fehler.bis}<p class="fehlertext" id="tf-bis-f">{fehler.bis}</p>{/if}
    </div>
  </div>
  <p class="klein neben" id="tf-wt">{[tagOk(f.datum) && !mitMuster ? t.tagText(f.datum) : "", t.ueberNacht(f) ? "endet am nächsten Tag" : ""].filter(Boolean).join(", ")}</p>

  {#if !serie}
    <label class="haken"><input type="checkbox" bind:checked={wieder} /><span>Wiederholen (Serie)</span></label>
  {/if}
  {#if mitMuster}
    <div class="serie">
      <fieldset class="feld">
        <legend>An diesen Wochentagen</legend>
        <div class="wt">{#each t.WOCHENTAGE as w, i (w)}<label><input type="checkbox" checked={m.wochentage.includes(i + 1)} onchange={() => wochentagUm(i + 1)} /><span>{w}</span></label>{/each}</div>
        {#if fehler.wochentage}<p class="fehlertext" role="alert">{fehler.wochentage}</p>{/if}
      </fieldset>
      <div class="feld halb">
        <label for="tf-ende">Letzter Tag der Serie</label>
        <input id="tf-ende" type="date" bind:value={m.bis_datum} oninput={() => (tageGewaehlt = true)} aria-invalid={!!fehler.bis_datum} aria-describedby={fehler.bis_datum ? "tf-ende-f" : "tf-folge"} />
        {#if fehler.bis_datum}<p class="fehlertext" id="tf-ende-f">{fehler.bis_datum}</p>{/if}
      </div>
      <p class="klein folge" id="tf-folge" aria-live="polite">{folge}</p>
    </div>
  {/if}

  <div class="feld">
    <label for="tf-raum">Raum</label>
    <select id="tf-raum" bind:value={f.raum}>
      <option value="">noch kein Raum</option>
      {#each daten.spielstaetten as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
      <option value="neu">neuer Raum …</option>
    </select>
    {#if f.raum === "neu"}
      <input class="darunter" bind:value={neuerRaum} aria-label="Name des neuen Raums" placeholder="Name, z. B. Studio 1" autocomplete="off" aria-invalid={!!fehler.raum} aria-describedby={fehler.raum ? "tf-raum-f" : undefined} />
      {#if fehler.raum}<p class="fehlertext" id="tf-raum-f">{fehler.raum}</p>{/if}
    {/if}
  </div>

  <fieldset class="feld">
    <legend>Wer ist dabei?</legend>
    {#if daten.personen.length > 1}
      <label class="haken"><input type="checkbox" checked={alle} onchange={() => (f.wer = alle ? [] : daten.personen.map((p) => p.id))} /><span><b>Alle</b></span></label>
    {/if}
    <div class="leute">
      {#each daten.personen as p (p.id)}
        {@const nein = fehlt(p)}
        <label class="haken"><input type="checkbox" value={p.id} bind:group={f.wer} /><span>{p.rufname}{#if p.abteilungen[0]}{" "}<span class="rolle">{p.abteilungen[0]}</span>{/if}{#if nein}<span class="nein">{nein}</span>{/if}</span></label>
      {/each}
    </div>
    <div class="dazu">
      <input bind:value={neuePerson} aria-label="Neue Person" placeholder="Neue Person" autocomplete="off" oninput={() => (personFehler = "")} aria-invalid={!!personFehler} aria-describedby={personFehler ? "tf-person-f" : undefined} onkeydown={(e) => e.key === "Enter" && (e.preventDefault(), personDazu())} />
      <button type="button" class="knopf-2" onclick={personDazu}>Dazu</button>
    </div>
    {#if personFehler}<p class="fehlertext" id="tf-person-f" role="alert">{personFehler}</p>{/if}
  </fieldset>

  <div aria-live="polite">
    {#if offeneW.length}
      <div class="warnbox">
        <p><b><span aria-hidden="true">⚠</span> {offeneW.length === 1 ? "1 Warnung" : `${offeneW.length} Warnungen`}</b> – nur ein Hinweis, Speichern geht trotzdem:</p>
        <ul>{#each offeneW as w (w.schluessel)}<li><b>{w.kurz}:</b> {w.text}</li>{/each}</ul>
      </div>
    {:else if serienWarnung}
      <p class="warnbox"><span aria-hidden="true">⚠</span> {serienWarnung === 1 ? "1 Termin dieser Serie hätte" : `${serienWarnung} Termine dieser Serie hätten`} eine Warnung (Doppelbelegung, Raum doppelt oder „nicht da“). Speichern geht trotzdem; die Warnungen stehen danach unter der Woche.</p>
    {/if}
  </div>
  {#if warnungen.length > offeneW.length}
    <p class="klein leise-w">{warnungen.length - offeneW.length === 1 ? "1 weitere Warnung ist" : `${warnungen.length - offeneW.length} weitere Warnungen sind`} als „bewusst so“ bestätigt.</p>
  {/if}
</Dialog>

<style>
  .oben{margin:-6px 0 14px;color:var(--n-text-2)}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
  .drei{display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:0 12px}
  .neben{margin:-6px 0 12px;color:var(--n-text-2)}
  .wie-label{display:block;font-size:var(--fs-xs);color:var(--n-text-2);font-weight:600;margin-bottom:4px}
  .fest{display:block;padding:9px 0}
  .serie{border-left:3px solid var(--marke-ziegel);padding-left:14px;margin-bottom:14px}
  .wt{display:flex;flex-wrap:wrap;gap:5px}
  .wt label{display:flex;align-items:center;gap:5px;margin:0;padding:6px 8px;border:1px solid var(--n-muted);border-radius:8px;font-size:var(--fs-sm);font-weight:400;color:var(--n-text);cursor:pointer}
  .wt label:has(:checked){background:var(--marke-ziegel-tint);border-color:var(--marke-ziegel)}
  .wt input{accent-color:var(--marke-ziegel)}
  .halb{max-width:50%}
  .folge{margin:0;color:var(--n-text);min-height:1.4em}
  .darunter{margin-top:6px}
  .leute{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:0 12px}
  .rolle{color:var(--n-text-2)}
  .nein{display:block;font-size:var(--fs-xs);font-weight:600;color:var(--sig-warnung-text)}
  .dazu{display:flex;gap:8px;margin-top:6px;max-width:320px}
  .dazu .knopf-2{padding:6px 14px}
  .warnbox{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 12px;margin:4px 0 12px;font-size:var(--fs-sm)}
  .warnbox p{margin:0 0 4px}
  .warnbox ul{margin:0;padding-left:18px}
  .leise-w{color:var(--n-text-2);margin:0 0 12px}
</style>
