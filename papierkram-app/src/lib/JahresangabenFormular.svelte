<script>
  // Jahresangaben zur EÜR (P8c): Angaben, die keine Zahlung sind und darum
  // nicht gebucht werden – Arbeitszimmer, Homeoffice-Tage, Kilometer mit dem
  // privaten Auto, der Weg zum Atelier, Reisetage – und die Frage, ob das
  // Bankkonto ein reines Geschäftskonto ist (für Entnahmen/Einlagen).
  // Speichern schreibt jede Änderung ins Änderungsprotokoll.
  // Rechnen und Prüfen: jahresangaben.js (getestet).
  import { untrack } from "svelte";
  import { jahresangabenFuer, jahresangabenSetzen, jahresangabenPruefen, pauschalen, ganzeZahlLesen, LEER } from "./jahresangaben.js";
  import { euerVordruckFuer } from "./werte.js";
  import { centLesen, eingabeText, euro } from "./geld.js";

  // aendern(fn): speichert über die Warteschlange in App.svelte.
  let { bh, jahr, aendern, appVersion } = $props();

  const ZAHLEN = ["arbeitszimmer_monate", "homeoffice_tage", "km_privatauto", "verpflegung_tage_14", "verpflegung_tage_28", "atelier_km", "atelier_tage"];
  const S = $derived(euerVordruckFuer(jahr).pauschalen);
  const regel = $derived(bh.ust?.art === "regel");
  const eur = (c) => euro(c).replace(",00 €", " €");

  /** Gespeicherte Angaben -> Texte fürs Formular. */
  function ausGespeichert(quelle) {
    const a = jahresangabenFuer(quelle, jahr);
    const text = {};
    for (const k of ZAHLEN) text[k] = a[k] ? String(a[k]) : "";
    text.atelier_tickets_cent = a.atelier_tickets_cent ? eingabeText(a.atelier_tickets_cent) : "";
    return { text, eigenesAuto: a.atelier_eigenes_auto, geschaeftskonto: a.geschaeftskonto };
  }
  let entwurf = $state(untrack(() => ausGespeichert(bh)));
  let fehler = $state({});
  let meldung = $state("");
  let allgemein = $state("");
  let arbeitet = $state(false);

  /** Formular -> Angaben + Fehler (Tippfehler zuerst, dann die Regeln aus jahresangaben.js). */
  function lesen() {
    const a = { ...LEER }, f = {};
    for (const k of ZAHLEN) {
      const z = ganzeZahlLesen(entwurf.text[k]);
      if (z === null) f[k] = "Bitte eine ganze Zahl ohne Komma.";
      else a[k] = z;
    }
    const t = entwurf.text.atelier_tickets_cent.trim();
    if (t !== "") {
      const c = centLesen(t);
      if (c === null) f.atelier_tickets_cent = "Bitte einen Betrag wie 120,50.";
      else a.atelier_tickets_cent = c;
    }
    a.atelier_eigenes_auto = entwurf.eigenesAuto;
    a.geschaeftskonto = entwurf.geschaeftskonto;
    return { a, f: { ...jahresangabenPruefen(a), ...f } };
  }

  // Vorschau der Beträge, solange man tippt (nur wenn alles lesbar ist).
  const vorschau = $derived.by(() => {
    const { a, f } = lesen();
    return S && !Object.keys(f).length ? pauschalen(a, S) : null;
  });
  const geaendert = $derived.by(() => {
    const g = ausGespeichert(bh);
    return JSON.stringify(g) !== JSON.stringify($state.snapshot(entwurf));
  });

  async function sichern(ev) {
    ev.preventDefault();
    meldung = allgemein = "";
    const { a, f } = lesen();
    fehler = f;
    if (Object.keys(f).length) return;
    const jetzt = new Date().toISOString();
    const felder = jahresangabenSetzen(bh, jahr, a, jetzt, appVersion).geaendert;
    if (!felder.length) return (meldung = "Nichts geändert.");
    arbeitet = true;
    try {
      const neu = await aendern((alt) => jahresangabenSetzen(alt, jahr, a, jetzt, appVersion).bh);
      entwurf = ausGespeichert(neu);
      meldung = felder.length === 1 ? "Gespeichert (1 Änderung)." : `Gespeichert (${felder.length} Änderungen).`;
    } catch (e) {
      allgemein = "Speichern hat nicht geklappt: " + (e?.message ?? e);
    } finally { arbeitet = false; }
  }

  function verwerfen() {
    entwurf = ausGespeichert(bh);
    fehler = {};
    meldung = allgemein = "";
  }
</script>

{#snippet zahl(feld, titel, hilfe, einheit = "")}
  <div class="feld" class:falsch={fehler[feld]}>
    <label for="ja-{feld}">{titel}</label>
    <div class="mit-einheit">
      <input id="ja-{feld}" bind:value={entwurf.text[feld]} inputmode={feld.endsWith("_cent") ? "decimal" : "numeric"} autocomplete="off"
        aria-invalid={fehler[feld] ? "true" : undefined} aria-describedby="ja-{feld}-hilfe{fehler[feld] ? ` ja-${feld}-fehler` : ""}" />
      {#if einheit}<span class="einheit" aria-hidden="true">{einheit}</span>{/if}
    </div>
    {#if fehler[feld]}<em id="ja-{feld}-fehler">{fehler[feld]}</em>{/if}
    <small class="hilfe" id="ja-{feld}-hilfe">{hilfe}</small>
  </div>
{/snippet}

<form onsubmit={sichern} novalidate>
  <p class="klein">Manches gehört in die EÜR, ist aber keine Zahlung – darum buchst du es nicht, sondern trägst es hier einmal fürs Jahr {jahr} ein.
    Alles ist freiwillig; leer heißt 0. Heb Nachweise auf (z. B. Kalender, Fahrtenliste, Reisebelege).</p>

  <fieldset>
    <legend>Ist dein Bankkonto ein reines Geschäftskonto?</legend>
    <div class="wahl">
      <label class:an={entwurf.geschaeftskonto === true}><input type="radio" name="ja-gk" bind:group={entwurf.geschaeftskonto} value={true} />
        <b>Ja</b><small>Darüber laufen nur Einnahmen und Ausgaben für deine Arbeit – und Überweisungen an dich selbst.</small></label>
      <label class:an={entwurf.geschaeftskonto === false}><input type="radio" name="ja-gk" bind:group={entwurf.geschaeftskonto} value={false} />
        <b>Nein</b><small>Ich bezahle davon auch Privates (Miete, Einkauf …).</small></label>
    </div>
    {#if fehler.geschaeftskonto}<em class="fehlertext">{fehler.geschaeftskonto}</em>{/if}
    <small class="hilfe">Das braucht Papierkram für die Entnahmen und Einlagen (Zeilen 107 und 108). Hast du mehrere Bankkonten in Papierkram, gilt die Antwort für alle.</small>
  </fieldset>

  <fieldset>
    <legend>Arbeiten zu Hause</legend>
    <div class="zwei">
      {@render zahl("arbeitszimmer_monate", "Arbeitszimmer: Monate", `Nur für einen eigenen Raum, der der Mittelpunkt deiner ganzen Arbeit ist (z. B. du malst oder komponierst dort). Je Monat ${eur(S?.arbeitszimmer_monat_cent ?? 0)}, im Jahr höchstens ${eur(S?.arbeitszimmer_jahr_cent ?? 0)}.`, "Monate")}
      {@render zahl("homeoffice_tage", "Homeoffice-Tage", `Tage, an denen du überwiegend zu Hause gearbeitet hast und nicht im Atelier warst. ${eur(S?.homeoffice_tag_cent ?? 0)} je Tag, höchstens ${eur(S?.homeoffice_max_cent ?? 0)}. Nicht in Monaten mit Arbeitszimmer.`, "Tage")}
    </div>
    {#if vorschau && (vorschau.arbeitszimmer || vorschau.homeoffice)}
      <p class="ergebnis">= {#if vorschau.arbeitszimmer}{euro(vorschau.arbeitszimmer)} in Zeile 66{/if}{#if vorschau.arbeitszimmer && vorschau.homeoffice}{", "}{/if}{#if vorschau.homeoffice}{euro(vorschau.homeoffice)} in Zeile 67{/if}</p>
    {/if}
  </fieldset>

  <fieldset>
    <legend>Fahrten mit deinem privaten Auto</legend>
    {@render zahl("km_privatauto", "Gefahrene Kilometer für die Arbeit", `Zum Beispiel zu Proben, Auftritten, Ausstellungen. ${eur(S?.km_privat_cent ?? 0)} je Kilometer. Den Weg zum Atelier nicht hier, sondern unten.`, "km")}
    {#if vorschau?.km_privat}<p class="ergebnis">= {euro(vorschau.km_privat)} in Zeile 72</p>{/if}
  </fieldset>

  <fieldset>
    <legend>Weg zwischen Wohnung und Atelier</legend>
    <p class="klein">Für den Weg zu deinem festen Arbeitsort (Atelier, Proberaum, Büro) gibt es eine Pauschale: {eur(S?.entfernung_km_cent ?? 0)} je Kilometer der einfachen Strecke und Tag – egal wie du hinkommst.</p>
    <div class="zwei">
      {@render zahl("atelier_km", "Einfache Strecke", "Nur der Hinweg, auf ganze Kilometer abgerundet.", "km")}
      {@render zahl("atelier_tage", "Tage im Atelier", "An wie vielen Tagen bist du hingefahren?", "Tage")}
    </div>
    <label class="haken"><input type="checkbox" bind:checked={entwurf.eigenesAuto} /> Ich fahre mit dem eigenen Auto
      <small>Sonst ist die Pauschale auf {eur(S?.entfernung_max_cent ?? 0)} im Jahr begrenzt.</small></label>
    {@render zahl("atelier_tickets_cent", "Schon gebuchte Tickets für diesen Weg", regel
      ? "Betrag ohne Umsatzsteuer, so wie er in Zeile 71 („Fahrten“) steht. Die Tickets werden dort wieder abgezogen (Zeile 73), weil die Pauschale an ihre Stelle tritt."
      : "Was du für Monatskarte, Deutschlandticket usw. bezahlt und unter „Fahrten“ gebucht hast. Die Tickets werden dort wieder abgezogen (Zeile 73), weil die Pauschale an ihre Stelle tritt.", "€")}
    {#if vorschau && (vorschau.atelier_pauschale || vorschau.oepnv_hoeher)}
      <p class="ergebnis">
        {#if vorschau.oepnv_hoeher}Deine Tickets kosten mehr als die Pauschale – dann gelten die Tickets (sie stehen schon in Zeile 71), Zeilen 73 und 74 bleiben leer.
        {:else}= {euro(vorschau.atelier_pauschale)} in Zeile 74{#if vorschau.gedeckelt} (Höchstbetrag){/if}{#if vorschau.atelier_tatsaechlich}, {euro(vorschau.atelier_tatsaechlich)} Tickets in Zeile 73 abgezogen{/if}{/if}
      </p>
    {/if}
  </fieldset>

  <fieldset>
    <legend>Reisen: Pauschale fürs Essen</legend>
    <div class="zwei">
      {@render zahl("verpflegung_tage_14", "Reisetage über 8 Stunden", `Mehr als 8 Stunden weg von Wohnung und Atelier – auch An- und Abreisetage bei Reisen mit Übernachtung. ${eur(S?.verpflegung_8h_cent ?? 0)} je Tag.`, "Tage")}
      {@render zahl("verpflegung_tage_28", "Volle Reisetage (24 Stunden)", `Tage, an denen du den ganzen Tag unterwegs warst. ${eur(S?.verpflegung_24h_cent ?? 0)} je Tag.`, "Tage")}
    </div>
    <small class="hilfe">Nur Reisen in Deutschland – fürs Ausland gelten andere Beträge je Land, die trägst du selbst ein. Hast du Essen auf Reisen schon als Ausgabe gebucht, zählt es nicht noch einmal. Wurde dir Essen gestellt (z. B. Frühstück im Hotel), wird die Pauschale gekürzt.</small>
    {#if vorschau?.verpflegung}<p class="ergebnis">= {euro(vorschau.verpflegung)} in Zeile 65</p>{/if}
  </fieldset>

  {#if allgemein}<div class="fehler" role="alert">{allgemein}</div>{/if}
  {#if Object.keys(fehler).length}<div class="fehler" role="alert">Bitte die markierten Angaben prüfen.</div>{/if}
  <div class="knoepfe">
    <button class="knopf" type="submit" disabled={arbeitet || !geaendert}>{arbeitet ? "Speichert …" : "Angaben speichern"}</button>
    {#if geaendert}<button class="knopf-2" type="button" onclick={verwerfen}>Verwerfen</button>{/if}
    <span class="leise klein" role="status">{meldung}</span>
  </div>
</form>

<style>
  fieldset{border:0;border-top:1px solid var(--n-rand);margin:0;padding:12px 0 4px}
  legend{font-weight:700;padding:0 6px 0 0;font-size:var(--fs-sm)}
  .klein{font-size:var(--fs-sm);line-height:1.45;margin:0 0 10px}
  .zwei{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  @media (max-width: 640px){ .zwei{grid-template-columns:1fr} }
  .mit-einheit{display:flex;align-items:center;gap:6px}
  .mit-einheit input{max-width:160px}
  .einheit{font-size:var(--fs-sm);color:var(--n-muted)}
  .hilfe{display:block;color:var(--n-muted);font-size:var(--fs-xs);margin-top:4px;line-height:1.4}
  .falsch input{border-color:var(--sig-gefahr-rand);background:var(--sig-gefahr-bg)}
  .falsch em,.fehlertext{display:block;color:var(--sig-gefahr-text);font-size:var(--fs-xs);font-style:normal;margin-top:4px}
  .wahl{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:6px}
  @media (max-width: 640px){ .wahl{grid-template-columns:1fr} }
  .wahl label{display:block;border:1px solid var(--n-rand);border-radius:var(--radius);padding:9px 12px;cursor:pointer}
  .wahl label.an{border-color:var(--marke-violett);background:var(--marke-violett-tint)}
  .wahl small,.haken small{display:block;color:var(--n-muted);font-size:var(--fs-sm);margin-left:22px}
  .haken{display:block;cursor:pointer;margin-bottom:12px;font-size:var(--fs-sm)}
  .ergebnis{margin:0 0 10px;font-size:var(--fs-sm);font-weight:600;color:var(--n-text-2)}
  .knoepfe{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px}
</style>
