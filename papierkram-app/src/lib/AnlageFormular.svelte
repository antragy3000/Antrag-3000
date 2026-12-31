<script>
  // Ein Anlagegut erfassen oder ändern (Anlagenverzeichnis, anlagen.js).
  // `vorlage`: Felder zum Vorausfüllen (aus einer Buchung oder einem
  // gespeicherten Anlagegut). `id` gesetzt = Ändern, sonst neu.
  // Speichern geht über aendern() (Warteschlange in App.svelte) und schreibt
  // jede Änderung ins Änderungsprotokoll.
  import { untrack } from "svelte";
  import { anlageAnlegen, anlageAendern, anlageLoeschen, anlagePruefen, jahresWerte, GRUPPEN, ABGANG_ARTEN, VORSCHLAEGE } from "./anlagen.js";
  import { centLesen, eingabeText, euro, datumDE } from "./geld.js";

  let { bh, id = null, vorlage, aendern, appVersion, fertig } = $props();

  const regel = $derived(bh.ust?.art === "regel");
  const P = "af-"; // Präfix für Feld-IDs

  function ausVorlage(v) {
    return {
      bezeichnung: v.bezeichnung ?? "",
      gruppe: v.gruppe ?? "",
      anschaffung: v.anschaffung ?? "",
      ak: v.ak_cent ? eingabeText(v.ak_cent) : "",
      jahre: v.nutzungsdauer ? String(v.nutzungsdauer) : "",
      sofort: Boolean(v.sofort),
      vorschlag: "",
      weg: Boolean(v.abgang),
      abgang_datum: v.abgang?.datum ?? "",
      abgang_art: v.abgang?.art ?? "",
      abgang_wert: v.abgang?.wert_cent != null ? eingabeText(v.abgang.wert_cent) : "",
    };
  }
  let f = $state(untrack(() => ausVorlage(vorlage)));
  let fehler = $state({});
  let allgemein = $state("");
  let arbeitet = $state(false);
  let loeschenFragen = $state(false);

  function vorschlagWaehlen() {
    const v = VORSCHLAEGE.find((x) => x.id === f.vorschlag);
    if (!v) return;
    f.jahre = String(v.jahre);
    f.gruppe = v.gruppe;
    f.sofort = Boolean(v.sofort);
  }
  const gewaehlt = $derived(VORSCHLAEGE.find((x) => x.id === f.vorschlag));

  /** Formular -> Anlagegut + Fehler. */
  function lesen() {
    const fe = {};
    const ak = centLesen(f.ak);
    if (f.ak.trim() && ak === null) fe.ak_cent = "Bitte einen Betrag wie 1.234,56.";
    const jahre = /^\d+$/.test(f.jahre.trim()) ? Number(f.jahre.trim()) : f.sofort ? 1 : NaN;
    const a = {
      bezeichnung: f.bezeichnung, gruppe: f.gruppe, anschaffung: f.anschaffung,
      ak_cent: ak ?? 0, nutzungsdauer: f.sofort ? 1 : jahre, sofort: f.sofort,
      quelle_lfdnr: vorlage.quelle_lfdnr ?? null,
      abgang: null,
    };
    if (f.weg) {
      const wert = centLesen(f.abgang_wert);
      if (f.abgang_art === "privat" && f.abgang_wert.trim() && wert === null) fe.abgang_wert = "Bitte einen Betrag wie 300,00.";
      a.abgang = { datum: f.abgang_datum, art: f.abgang_art, wert_cent: f.abgang_art === "privat" ? (wert ?? -1) : undefined };
    }
    return { a, fe: { ...anlagePruefen(a), ...fe } };
  }

  // Vorschau: was im Kaufjahr und danach abgesetzt wird.
  const vorschau = $derived.by(() => {
    const { a, fe } = lesen();
    if (Object.keys(fe).some((k) => ["ak_cent", "anschaffung", "nutzungsdauer"].includes(k))) return null;
    const kj = Number(a.anschaffung.slice(0, 4));
    const ohneAbgang = { ...a, abgang: null };
    const erstes = jahresWerte(ohneAbgang, kj).afa;
    const zweites = jahresWerte(ohneAbgang, kj + 1)?.afa ?? 0;
    return { kj, erstes, zweites, voll: erstes === a.ak_cent };
  });

  async function sichern(ev) {
    ev.preventDefault();
    allgemein = "";
    const { a, fe } = lesen();
    fehler = fe;
    if (Object.keys(fe).length) return;
    const jetzt = new Date().toISOString();
    arbeitet = true;
    try {
      await aendern((alt) => (id ? anlageAendern(alt, id, a, jetzt, appVersion).bh : anlageAnlegen(alt, a, jetzt, appVersion).bh));
      fertig(id ? "Gespeichert." : `„${a.bezeichnung.trim()}“ steht jetzt im Anlagenverzeichnis.`);
    } catch (e) {
      if (e?.fehler) { fehler = e.fehler; allgemein = e.fehler.allgemein ?? ""; }
      else allgemein = "Speichern hat nicht geklappt: " + (e?.message ?? e);
    } finally { arbeitet = false; }
  }

  async function loeschen() {
    if (!loeschenFragen) return (loeschenFragen = true);
    arbeitet = true;
    try {
      await aendern((alt) => anlageLoeschen(alt, id, new Date().toISOString(), appVersion).bh);
      fertig("Aus dem Anlagenverzeichnis gelöscht.");
    } catch (e) {
      allgemein = "Löschen hat nicht geklappt: " + (e?.message ?? e);
    } finally { arbeitet = false; }
  }
</script>

{#snippet feldFehler(k)}{#if fehler[k]}<em id="{P}{k}-fehler">{fehler[k]}</em>{/if}{/snippet}

<form class="formular" onsubmit={sichern} novalidate aria-label={id ? "Anlagegut ändern" : "Anlagegut erfassen"}>
  <h4>{id ? `„${vorlage.bezeichnung}“ ändern` : "Gerät ins Anlagenverzeichnis aufnehmen"}</h4>
  {#if vorlage.quelle_lfdnr}
    <p class="klein leise">Aus Buchung Nr. {vorlage.quelle_lfdnr}{vorlage.zahlungsdatum ? ` vom ${datumDE(vorlage.zahlungsdatum)}` : ""}. Kaufpreis {(vorlage.netto ?? regel) ? "ohne Umsatzsteuer" : "so wie bezahlt"}.</p>
  {:else if !id}
    <div class="hinweis" role="note">Nur für Geräte, die du <b>nicht</b> in Papierkram als Ausgabe gebucht hast – z. B. vor Papierkram gekauft.
      Sonst zählt der Preis doppelt. Ein Gerät, das schon abgesetzt wird, trägst du mit denselben Angaben ein wie bisher beim Finanzamt.</div>
  {/if}
  {#if id}
    <p class="klein leise">Hast du ein Jahr mit diesem Gerät schon beim Finanzamt abgegeben, ändere Kaufpreis, Kaufdatum und Jahre nicht mehr – sonst passen die Jahre nicht mehr zusammen.</p>
  {/if}

  <div class="feld" class:falsch={fehler.bezeichnung}>
    <label for="{P}bez">Was ist es?</label>
    <input id="{P}bez" bind:value={f.bezeichnung} autocomplete="off" aria-invalid={fehler.bezeichnung ? "true" : undefined}
      aria-describedby={fehler.bezeichnung ? `${P}bezeichnung-fehler` : undefined} />
    {@render feldFehler("bezeichnung")}
  </div>

  {#if !id}
    <div class="feld">
      <label for="{P}vorschlag">Art des Geräts <span class="leise">(Vorschlag für die Jahre)</span></label>
      <select id="{P}vorschlag" bind:value={f.vorschlag} onchange={vorschlagWaehlen} aria-describedby="{P}vorschlag-hilfe">
        <option value="">– bitte wählen oder unten selbst eintragen –</option>
        {#each VORSCHLAEGE as v (v.id)}<option value={v.id}>{v.titel}: {v.sofort ? "im Kaufjahr ganz" : `${v.jahre} Jahre`}</option>{/each}
      </select>
      <small class="hilfe" id="{P}vorschlag-hilfe">{gewaehlt ? `Quelle: ${gewaehlt.quelle}.` : "Aus der amtlichen AfA-Tabelle. Musikinstrumente, Licht- und Bühnentechnik stehen in keiner Tabelle – dann schätzt du, wie viele Jahre das Gerät hält."}
        {#if gewaehlt?.id === "computer"} Kamera, Mikrofon, Lautsprecher oder Beamer zählen nur dazu, wenn sie Zubehör deines Computers sind – im Zweifel frag deine Steuerberatung.{/if}</small>
    </div>
  {/if}

  <div class="zwei">
    <div class="feld" class:falsch={fehler.anschaffung}>
      <label for="{P}datum">Gekauft am</label>
      <input id="{P}datum" type="date" bind:value={f.anschaffung} aria-invalid={fehler.anschaffung ? "true" : undefined}
        aria-describedby="{P}datum-hilfe{fehler.anschaffung ? ` ${P}anschaffung-fehler` : ''}" />
      {@render feldFehler("anschaffung")}
      <small class="hilfe" id="{P}datum-hilfe">Der Tag, an dem du das Gerät bekommen hast (Lieferung). Abgesetzt wird ab diesem Monat.</small>
    </div>
    <div class="feld" class:falsch={fehler.ak_cent}>
      <label for="{P}ak">Kaufpreis</label>
      <div class="mit-einheit"><input id="{P}ak" bind:value={f.ak} inputmode="decimal" autocomplete="off" aria-invalid={fehler.ak_cent ? "true" : undefined}
        aria-describedby="{P}ak-hilfe{fehler.ak_cent ? ` ${P}ak_cent-fehler` : ''}" /><span class="einheit" aria-hidden="true">€</span></div>
      {@render feldFehler("ak_cent")}
      <small class="hilfe" id="{P}ak-hilfe">{(vorlage.netto ?? regel) ? "Ohne Umsatzsteuer (die Vorsteuer bekommst du ja zurück)." : "Was du bezahlt hast, mit Umsatzsteuer."} Lieferung und Einbau gehören dazu.</small>
    </div>
  </div>

  <label class="haken"><input type="checkbox" bind:checked={f.sofort} onchange={() => { if (f.sofort) f.jahre = "1"; }} />
    Computer, Computer-Zubehör oder Software – im Kaufjahr ganz absetzen
    <small>Erlaubt für Computer, Notebook, Tablet, Monitor, Drucker, Scanner und Software (BMF-Schreiben vom 22.02.2022). Das Gerät bleibt trotzdem im Verzeichnis.</small></label>

  <div class="zwei">
    <div class="feld" class:falsch={fehler.nutzungsdauer}>
      <label for="{P}jahre">Nutzungsdauer</label>
      <div class="mit-einheit"><input id="{P}jahre" bind:value={f.jahre} inputmode="numeric" autocomplete="off" disabled={f.sofort}
        aria-invalid={fehler.nutzungsdauer ? "true" : undefined} aria-describedby="{P}jahre-hilfe{fehler.nutzungsdauer ? ` ${P}nutzungsdauer-fehler` : ''}" /><span class="einheit" aria-hidden="true">Jahre</span></div>
      {@render feldFehler("nutzungsdauer")}
      <small class="hilfe" id="{P}jahre-hilfe">Wie viele Jahre das Gerät voraussichtlich hält. Der Kaufpreis wird gleichmäßig auf diese Jahre verteilt.</small>
    </div>
    <fieldset class="feld" class:falsch={fehler.gruppe}>
      <legend>Gruppe im Anlageverzeichnis</legend>
      {#each Object.entries(GRUPPEN) as [g, def] (g)}
        <label class="radio"><input type="radio" name="{P}gruppe" value={g} bind:group={f.gruppe} /> {def.titel} <small class="leise">{def.hilfe}</small></label>
      {/each}
      {#if fehler.gruppe}<em>{fehler.gruppe}</em>{/if}
    </fieldset>
  </div>

  {#if vorschau}
    <p class="ergebnis" role="status">{vorschau.voll ? `Alles im Jahr ${vorschau.kj}: ${euro(vorschau.erstes)}.` : `${vorschau.kj}: ${euro(vorschau.erstes)} · ab ${vorschau.kj + 1}: ${euro(vorschau.zweites)} im Jahr.`}
      {f.gruppe === "immateriell" ? "Steht in Zeile 33" : "Steht in Zeile 34"} der Anlage EÜR.</p>
  {/if}

  {#if id}
    <fieldset class="abgang">
      <legend>Nicht mehr im Geschäft?</legend>
      <label class="haken"><input type="checkbox" bind:checked={f.weg} /> Das Gerät ist verkauft, kaputt oder ich nutze es jetzt privat</label>
      {#if f.weg}
        <div class="zwei">
          <div class="feld" class:falsch={fehler.abgang_datum}>
            <label for="{P}weg-datum">Seit wann?</label>
            <input id="{P}weg-datum" type="date" bind:value={f.abgang_datum} aria-invalid={fehler.abgang_datum ? "true" : undefined}
              aria-describedby={fehler.abgang_datum ? `${P}abgang_datum-fehler` : undefined} />
            {@render feldFehler("abgang_datum")}
          </div>
          <fieldset class="feld" class:falsch={fehler.abgang_art}>
            <legend>Was ist passiert?</legend>
            {#each Object.entries(ABGANG_ARTEN) as [k, t] (k)}
              <label class="radio"><input type="radio" name="{P}weg-art" value={k} bind:group={f.abgang_art} /> {t}</label>
            {/each}
            {#if fehler.abgang_art}<em>{fehler.abgang_art}</em>{/if}
          </fieldset>
        </div>
        {#if f.abgang_art === "verkauft"}
          <p class="klein">Den Verkaufspreis buchst du als Einnahme mit der Kategorie „Verkauf von Geräten aus dem Geschäft“ (Zeile 19).</p>
        {:else if f.abgang_art === "privat"}
          <div class="feld" class:falsch={fehler.abgang_wert}>
            <label for="{P}weg-wert">Was war es da noch wert?</label>
            <div class="mit-einheit"><input id="{P}weg-wert" bind:value={f.abgang_wert} inputmode="decimal" autocomplete="off" aria-invalid={fehler.abgang_wert ? "true" : undefined}
              aria-describedby="{P}weg-wert-hilfe{fehler.abgang_wert ? ` ${P}abgang_wert-fehler` : ''}" /><span class="einheit" aria-hidden="true">€</span></div>
            {@render feldFehler("abgang_wert")}
            <small class="hilfe" id="{P}weg-wert-hilfe">Etwa der Preis, den man gebraucht dafür bekäme{regel ? " (ohne Umsatzsteuer)" : ""}. Er zählt als Einnahme (Zeile 19) und als Entnahme (Zeile 107).
              {#if regel} Wer Umsatzsteuer ausweist, muss auf eine Entnahme meist Umsatzsteuer zahlen – das rechnet Papierkram nicht aus; bitte mit der Steuerberatung klären.{/if}</small>
          </div>
        {:else if f.abgang_art === "kaputt"}
          <p class="klein">Heb einen Nachweis auf (z. B. Foto, Entsorgungs- oder Reparatur-Absage).</p>
        {/if}
        <p class="klein leise">Bis zu diesem Monat wird noch abgesetzt; der Rest kommt als Restwert in Zeile 39.</p>
      {/if}
    </fieldset>
  {/if}

  {#if allgemein}<div class="fehler" role="alert">{allgemein}</div>{/if}
  {#if Object.keys(fehler).length && !allgemein}<div class="fehler" role="alert">Bitte die markierten Angaben prüfen.</div>{/if}
  <div class="knoepfe">
    <button class="knopf" type="submit" disabled={arbeitet}>{arbeitet ? "Speichert …" : "Speichern"}</button>
    <button class="knopf-2" type="button" onclick={() => fertig("")}>Abbrechen</button>
    {#if id}
      <button class="knopf-2 gefahr" type="button" onclick={loeschen} disabled={arbeitet}>{loeschenFragen ? "Wirklich löschen?" : "Löschen"}</button>
      {#if loeschenFragen}<span class="klein leise">Nur, wenn du es aus Versehen angelegt hast. Ist das Gerät weg, trag oben ein, was passiert ist.</span>{/if}
    {/if}
  </div>
</form>

<style>
  .formular{border:1px solid var(--marke-violett);background:var(--marke-violett-tint);border-radius:var(--radius);padding:12px 14px;margin:10px 0}
  h4{margin:0 0 8px;font-size:var(--fs-md, 1rem)}
  .klein{font-size:var(--fs-sm);line-height:1.45;margin:0 0 10px}
  .hinweis{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin-bottom:10px;line-height:1.45}
  .feld{margin-bottom:10px}
  .feld label,.feld legend{display:block;font-weight:600;font-size:var(--fs-sm);margin-bottom:3px}
  fieldset{border:0;margin:0 0 10px;padding:0}
  fieldset.abgang{border-top:1px solid var(--n-rand);padding-top:10px}
  fieldset.abgang > legend{font-weight:700;font-size:var(--fs-sm)}
  .radio{display:grid !important;grid-template-columns:auto 1fr;column-gap:8px;align-items:baseline;font-weight:400 !important;cursor:pointer;margin-bottom:4px}
  .radio input{width:auto;margin:0}
  .radio small{grid-column:2;font-size:var(--fs-xs)}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  @media (max-width: 640px){ .zwei{grid-template-columns:1fr} }
  .mit-einheit{display:flex;align-items:center;gap:6px}
  .mit-einheit input{max-width:160px}
  .einheit{font-size:var(--fs-sm);color:var(--n-muted)}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin-top:4px;line-height:1.4}
  .falsch input{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  .haken{display:block;cursor:pointer;margin-bottom:12px;font-size:var(--fs-sm)}
  .haken small{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin-left:22px}
  .ergebnis{margin:0 0 10px;font-size:var(--fs-sm);font-weight:600;color:var(--n-text-2)}
  .knoepfe{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px}
  .gefahr{color:var(--sig-gefahr-text)}
</style>
