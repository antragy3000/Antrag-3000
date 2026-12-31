<script>
  // Seite "Woche" (Vorlage: UI-Entwurf, Bildschirm 1) – zugleich der
  // Personenplan (modusStart "personen"): Zeilen = Personen, 14 Tage, Auswahl
  // „Wer?“ und eine Zeile „Frei“ (Paket 3c). Die Woche selbst hat nur noch
  // die Zeilen Räume/Produktionen und den Zeitstrahl.
  //
  // Bedienung:
  // - Maus: Termin anklicken öffnet ihn; leere Stelle anklicken legt dort
  //   einen an; Termin ziehen verschiebt ihn (Tag, bei "Räume" auch Raum).
  //   Im Zeitstrahl legt Ziehen über eine leere Stelle einen Termin in genau
  //   dieser Länge an (Esc bricht ab). Tastatur: N oder „+“, Zeiten im Fenster.
  // - Tastatur (Pflicht laut Barrierefreiheits-Regeln): Pfeiltasten wandern
  //   durchs Raster, Enter öffnet bzw. legt an, N legt in der aktuellen Zelle
  //   einen Termin an, Alt+Pfeil verschiebt den Termin (← → um einen Tag,
  //   ↑ ↓ in den Raum darüber/darunter). Strg+Z macht es rückgängig (App.svelte).
  // - Warnungen (Doppelbelegung, Ruhezeit …, Etappe D1e): Termine mit offener
  //   Warnung tragen ein ⚠ mit Text (nicht nur Farbe); darunter die Liste
  //   der Warnungen dieser Woche mit „Bewusst so“.
  // - Version (Paket 5): Mit `version` zeigt die Seite den Kalender einer
  //   Dispoplan-Version. daten ist dann die SICHT der Version (versionen.js),
  //   aendern landet nur in der Version. Termine des übrigen Plans stehen
  //   schraffiert daneben und sind nur zum Ansehen (Nutzerwunsch 29.11.).
  //   Kein PDF, keine „Bewusst so“-Knöpfe (die gehören in den gültigen Plan).
  //   version = { name, eigene: Set der Termin-Kennungen, von, nurLesen }
  import { tick } from "svelte";
  import * as b from "./bestand.js";
  import * as t from "./termine.js";
  import * as p from "./plan.js";
  import * as k from "./konflikte.js";
  import * as fr from "./fristen.js";
  import * as bu from "./buchungen.js";
  import { wochenStand } from "./versandListe.js";
  import TerminFenster from "./TerminFenster.svelte";
  import Warnungen from "./Warnungen.svelte";
  import Zeitstrahl from "./Zeitstrahl.svelte";

  // zuVersand(ziel): Sprung zur Seite „Pläne & Versand“, Dispo-Fenster für diese Woche offen (H1).
  let { daten, aendern, heute, modusStart = "raeume", version = null, zuVersand = null } = $props();

  // svelte-ignore state_referenced_locally
  let start = $state(p.wochenStart(version?.von ?? heute));
  // In einer Version: Termin aus dem übrigen Plan (nur ansehen)?
  const ausPlan = (termin) => !!version && !version.eigene.has(termin.id);
  const nurLesenText = () =>
    version?.nurLesen ? "Diese Version ist archiviert – nur zum Ansehen." : "";
  let modus = $state(modusStart);
  // Ansicht: "tabelle" (Zeilen × Tage) oder "zeitstrahl" (Tage × Stunden, Paket 3b).
  let ansicht = $state("tabelle");
  let zeitstrahl = $derived(ansicht === "zeitstrahl" && !personenplan);
  let entwuerfe = $state(true);
  let abgesagte = $state(false);
  // Fristen aus Antrag 3000 sind eine eigene Kategorie (Nutzer 05.12.2026):
  // eigenes Aussehen, eigener Eintrag in der Legende, ein- und ausblendbar.
  let fristenZeigen = $state(true);
  let personenplan = $derived(modus === "personen");
  // Raumbuchungen vom Handy (R4): in den Raum-Zeilen und im Zeitstrahl, nur
  // zum Ansehen (kein Termin). Abgesagt wird auf der Seite Eingang oder an der
  // Warnung „Raum am Handy gebucht“ – in einer Version darum gar nicht.
  let buchungenZeigen = $state(true);
  let hatBuchungen = $derived(!personenplan && (zeitstrahl || modus === "raeume") && bu.gebuchte(daten).length > 0);
  const buchungText = (g) => `${bu.personName(daten, g)} · ${bu.anlassText(g)}`;
  let anzahl = $derived(personenplan ? p.PERSONENPLAN_TAGE : 7);

  // Ging die Dispo dieser Woche schon raus, und stimmt sie noch? (S4)
  // Der Vergleich läuft im Hintergrund; `lauf`: nur das jüngste Ergebnis gilt.
  let versandStand = $state(null);
  let lauf = 0;
  $effect(() => {
    const nr = ++lauf;
    if (personenplan || version || !zuVersand) return void (versandStand = null);
    wochenStand(daten, start, heute)
      .catch(() => null)
      .then((s) => {
        if (nr === lauf) versandStand = s;
      });
  });
  // Personenplan: „Wer?“ – alle, Besetzung einer Produktion oder eine Abteilung.
  let wer = $state(""); // "" | "p:<produktion_id>" | "a:<abteilung>"
  let werEintrag = $derived(
    wer.startsWith("p:") ? { typ: "besetzung", produktion_id: wer.slice(2) } : wer.startsWith("a:") ? { typ: "abteilung", abteilung: wer.slice(2) } : null,
  );
  let werProduktionen = $derived(daten.produktionen.filter((x) => !x.archiviert && x.besetzung?.length));
  let werAbteilungen = $derived([...new Set(daten.personen.filter((x) => !x.archiviert).flatMap((x) => x.abteilungen ?? []))].sort((a, c) => a.localeCompare(c, "de")));
  let r = $derived(p.raster(daten, start, modus, { entwuerfe, abgesagte, tage: anzahl, wer: personenplan ? werEintrag : null, buchungen: buchungenZeigen }));
  // Förderfristen aus Antrag 3000 (D5-6a): eigene Zeile unter dem Tageskopf.
  // Keine Termine – nur ein Hinweis, darum nicht anklickbar und nie im PDF.
  let hatFristen = $derived((daten.foerderfristen ?? []).length > 0);
  let fristenTage = $derived(fristenZeigen ? fr.fristenJeTag(daten, r.tage) : new Map());
  let letzter = $derived(r.tage[r.tage.length - 1]);
  let frei = $derived(personenplan ? p.freiJeTag(r) : []);
  let liste = $derived(p.ziele(r));
  let titel = $derived(p.wochenTitel(start, anzahl));
  let zeitraum = $derived(daten.zeitraeume.find((z) => !z.archiviert && z.von <= letzter && z.bis >= r.tage[0]) ?? null);

  // Warnungen: über ALLE Termine gerechnet, angezeigt für diese Woche.
  // In einer Version nur die, an denen ein Termin der Version beteiligt ist.
  let alle = $derived(version ? k.zuTerminen(k.konflikte(daten), [...version.eigene]) : k.konflikte(daten));
  let marken = $derived(k.jeTermin(k.offene(alle)));
  let wochenIds = $derived(daten.termine.filter((x) => x.datum >= r.tage[0] && x.datum <= letzter).map((x) => x.id));
  let wochenWarnungen = $derived(k.zuTerminen(alle, wochenIds));
  // Im Personenplan steht ein Termin in der Zeile JEDER beteiligten Person –
  // dort nur Warnungen zeigen, die diese Person (oder den Raum) betreffen.
  const markenFuer = (termin, zeile) => {
    const w = (marken.get(termin.id) ?? []).filter((x) => !personenplan || x.raum_id || x.personen.includes(zeile.schluessel));
    return w.length ? w : null;
  };

  // Welches Ziel hat gerade den Tab-Stopp (nur eines – "roving tabindex").
  let aktiv = $state("");
  let aktivGueltig = $derived(liste.some((x) => x.schluessel === aktiv) ? aktiv : (liste[0]?.schluessel ?? ""));
  let rahmen = $state(null);
  let meldung = $state(""); // für Vorleseprogramme (aria-live)

  // Sichtbare Rückmeldung (früher fürs PDF, D1f – das Fenster wohnt seit H1
  // auf der Seite „Pläne & Versand“).
  let pdfMeldung = $state("");

  async function fokus(schluessel) {
    aktiv = schluessel;
    await tick();
    rahmen?.querySelector(`[data-k="${schluessel}"]`)?.focus();
  }

  function blaettern(tage) {
    start = t.tagPlus(start, tage);
    meldung = p.wochenTitel(start, anzahl);
  }

  // ---- anlegen / öffnen ----
  let offen = $state(null); // {termin, neu}
  function neuIn(z, s) {
    if (version?.nurLesen) return melden(nurLesenText());
    const zeile = r.zeilen[z];
    const aktive = daten.produktionen.filter((x) => !x.archiviert);
    let prod = modus === "produktionen" ? zeile.schluessel || null : aktive.length === 1 ? aktive[0].id : null;
    const termin = t.neuerTermin(b.neueId(), r.tage[s], prod);
    if (modus === "raeume" && zeile.schluessel) termin.raum_id = zeile.schluessel;
    if (modus === "personen") termin.beteiligte = [{ typ: "person", person_id: zeile.schluessel }];
    offen = { termin, neu: true };
  }
  // Im Zeitstrahl: an Tag s, genau in dieser Zeit (aufgezogen) – ohne Zeit mit
  // den üblichen Vorgaben.
  function neuVonBis(s, zeit) {
    if (version?.nurLesen) return melden(nurLesenText());
    const aktive = daten.produktionen.filter((x) => !x.archiviert);
    const termin = t.neuerTermin(b.neueId(), r.tage[s], aktive.length === 1 ? aktive[0].id : null);
    if (zeit) Object.assign(termin, { von: zeit.von, bis: zeit.bis });
    offen = { termin, neu: true };
  }
  // Im Zeitstrahl: an Tag s, ab der angeklickten Stunde (2 Std. lang).
  const neuAm = (s, stunde) =>
    neuVonBis(s, stunde === null ? null : { von: p.stundeText(stunde), bis: p.stundeText((stunde + 2) % 24) });
  const melden = (text) => (meldung = pdfMeldung = text);
  const oeffnen = (id) => {
    const termin = daten.termine.find((x) => x.id === id);
    if (!termin) return;
    if (ausPlan(termin)) return melden(`„${t.terminTitel(daten, termin)}“ gehört zum gültigen Plan, nicht zur Version – hier nur zum Ansehen.`);
    if (version?.nurLesen) return melden(nurLesenText());
    offen = { termin, neu: false };
  };

  // ---- verschieben ----
  // Tag ändern; bei "Räume" auch den Raum, im Zeitstrahl auch die Uhrzeit
  // (zeit = {von, bis}). Ein Tag aus einer Serie wird dadurch zum eigens
  // geänderten Tag (die Serie selbst bleibt).
  // -> true, wenn verschoben (der Zeitstrahl setzt den Fokus dann selbst).
  async function verschieben(id, datum, raum = undefined, zeit = undefined) {
    const alt = daten.termine.find((x) => x.id === id);
    if (!alt) return false;
    if (ausPlan(alt)) {
      melden("Termine des gültigen Plans lassen sich in der Version nicht verschieben.");
      return false;
    }
    if (version?.nurLesen) {
      melden(nurLesenText());
      return false;
    }
    const neu = { ...alt, datum, ...(raum !== undefined ? { raum_id: raum || null } : {}), ...(zeit ?? {}) };
    if (neu.datum === alt.datum && neu.raum_id === alt.raum_id && neu.von === alt.von && neu.bis === alt.bis) return false;
    try {
      await aendern((d) => t.terminSetzen(d, neu));
    } catch (e) {
      meldung = pdfMeldung = e?.message ?? String(e);
      return false;
    }
    if (datum < r.tage[0] || datum > letzter) start = p.wochenStart(datum);
    await tick();
    const ort = t.raumText(daten, neu.raum_id);
    const w = marken.get(id) ?? [];
    const uhr = zeit ? `, ${t.zeitText(neu)}` : "";
    const wohin = zeit && datum === alt.datum && neu.raum_id === alt.raum_id ? "Neue Zeit:" : "Verschoben auf";
    meldung = `${wohin} ${p.tagLang(datum)}${uhr}${ort ? `, ${ort}` : ""}.${w.length ? ` Achtung, Warnung: ${k.kurzText(w)}.` : ""} Strg+Z macht es rückgängig.`;
    pdfMeldung = meldung; // auch sichtbar (Praxistest D3: nur das Vorleseprogramm hatte es gesagt)
    if (zeitstrahl) return true;
    const ziel = p.ziele(r).find((x) => x.id === id && !x.fortsetzung); // zurück auf den Starttag
    if (ziel) fokus(ziel.schluessel);
    return true;
  }

  function taste(e, ziel) {
    const pfeil = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key);
    if (pfeil && e.altKey) {
      e.preventDefault();
      if (!ziel.id) return;
      const termin = daten.termine.find((x) => x.id === ziel.id);
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") return verschieben(ziel.id, t.tagPlus(termin.datum, e.key === "ArrowRight" ? 1 : -1));
      if (modus !== "raeume") {
        meldung = "In dieser Ansicht lässt sich nur der Tag ändern. Für einen anderen Raum: Ansicht „Räume“ wählen.";
        return;
      }
      const z = ziel.z + (e.key === "ArrowDown" ? 1 : -1);
      if (z < 0 || z >= r.zeilen.length) return;
      return verschieben(ziel.id, termin.datum, r.zeilen[z].schluessel);
    }
    if (pfeil && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const n = p.nachbar(liste, ziel.schluessel, e.key);
      if (n) fokus(n.schluessel);
      return;
    }
    if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      neuIn(ziel.z, ziel.s);
    }
  }

  // Ziehen mit der Maus (Tastatur-Ersatz: Alt+Pfeil).
  let ziehen = $state(null); // {id, z}
  const darfAblegen = (z) => ziehen && (modus === "raeume" || z === ziehen.z);
  function ablegen(e, z, s) {
    e.preventDefault();
    if (!darfAblegen(z)) return;
    const { id } = ziehen;
    ziehen = null;
    verschieben(id, r.tage[s], modus === "raeume" ? r.zeilen[z].schluessel : undefined);
  }

  // ---- Anzeige eines Termins ----
  const artKlasse = (a) => (a === "vorstellung" || a === "endprobe" ? "vor" : ["technik", "aufbau", "abbau"].includes(a) ? "tech" : a === "reise" ? "reise" : "");
  const zeile2 = (termin) => {
    if (modus === "raeume") return daten.produktionen.find((x) => x.id === termin.produktion_id)?.titel ?? "";
    return t.raumFinden(daten, termin.raum_id)?.raum.name ?? "";
  };
  const beschreibung = (termin, w) =>
    [ausPlan(termin) ? "Gültiger Plan, nur zum Ansehen" : "", t.terminTitel(daten, termin), t.zeitText(termin), t.raumText(daten, termin.raum_id), t.abendspielleitungName(daten, termin) ? `Abendspielleitung ${t.abendspielleitungName(daten, termin)}` : "", t.statusText(termin.status), nichtOeffentlich(termin) ? "nicht öffentlich" : "", termin.serie ? "Serie" : "", w ? `Warnung: ${k.kurzText(w)}` : ""].filter(Boolean).join(", ");
  // Termin über Nacht: am Folgetag als „Fortsetzung“ (Praxistest-Wunsch).
  const fortBeschreibung = (termin, tag) => `Fortsetzung vom ${p.tagLang(t.tagPlus(tag, -1))}: ${beschreibung(termin, null)}`;
  // Vorstellung ohne Spielplan-Eintrag (z. B. geschlossene Schulvorstellung) – Praxistest I1.
  const nichtOeffentlich = (termin) => termin.art === "vorstellung" && termin.oeffentlich === false;
</script>

<div class="kopf">
  <div class="blaettern">
    <button class="knopf-2 pfeil" aria-label="Vorige Woche" onclick={() => blaettern(-7)}>‹</button>
    {#if version}
      <button class="knopf-2" onclick={() => { start = p.wochenStart(version.von); meldung = p.wochenTitel(start, anzahl); }}>Anfang</button>
    {:else}
      <button class="knopf-2" onclick={() => { start = p.wochenStart(heute); meldung = p.wochenTitel(start, anzahl); }}>Heute</button>
    {/if}
    <button class="knopf-2 pfeil" aria-label="Nächste Woche" onclick={() => blaettern(7)}>›</button>
  </div>
  <div class="titel">
    {#if version}
      <h3>Woche: {titel}</h3>
    {:else}
      <h1 tabindex="-1">{personenplan ? "Personenplan" : "Woche"}: {titel}</h1>
    {/if}
    <p class="leise">{p.kwText(start, anzahl)}{zeitraum ? ` · ${zeitraum.name}` : ""}</p>
    <!-- Pläne erstellen und verschicken gibt es nur noch an einem Ort (Nutzer 06.12.: PS6b). -->
    {#if !personenplan && !version && zuVersand}<p class="sprung">Diese Woche als PDF oder per Mail: <button class="textknopf" onclick={() => zuVersand({ art: "dispo", woche: start })}>Pläne &amp; Versand</button>{#if versandStand}{" "}<span class="versandt" class:geaendert={versandStand.zustand === "geaendert"}>{versandStand.text}</span>{/if}</p>{/if}
  </div>
  <div class="aktionen">
    <!-- Im Personenplan kein „+ Termin“: Dort legt man über „frei“ in der Zeile der Person an (Nutzer 29.11.).
         Im Zeitstrahl ohne Raum-Vorgabe, weil dort keine Raum-Zeilen zu sehen sind. -->
    {#if !personenplan && !version?.nurLesen}
      <button class="knopf" onclick={() => (zeitstrahl ? neuAm(Math.max(0, r.tage.indexOf(heute)), null) : neuIn(0, Math.max(0, r.tage.indexOf(heute))))}>+ Termin</button>
    {/if}
  </div>
</div>
<!-- Sichtbare Rückmeldung (PDF gespeichert, Termin verschoben). Vorgelesen wird „meldung“ unten. -->
<p class="pdf-meldung">{pdfMeldung}</p>

<div class="leiste">
  {#if !personenplan}
    <div class="seg" role="group" aria-label="Ansicht">
      <button aria-pressed={ansicht === "tabelle"} onclick={() => (ansicht = "tabelle")}>Tabelle</button>
      <button aria-pressed={ansicht === "zeitstrahl"} onclick={() => (ansicht = "zeitstrahl")}>Zeitstrahl</button>
    </div>
  {/if}
  {#if personenplan}
    <div class="wer">
      <label for="pp-wer">Wer?</label>
      <select id="pp-wer" bind:value={wer}>
        <option value="">Alle Personen</option>
        {#if werProduktionen.length}
          <optgroup label="Besetzung von">
            {#each werProduktionen as x (x.id)}<option value="p:{x.id}">{x.titel}</option>{/each}
          </optgroup>
        {/if}
        {#if werAbteilungen.length}
          <optgroup label="Abteilung">
            {#each werAbteilungen as a (a)}<option value="a:{a}">{a}</option>{/each}
          </optgroup>
        {/if}
      </select>
    </div>
  {:else if !zeitstrahl}
    <div class="seg" role="group" aria-label="Zeilen zeigen nach">
      {#each p.MODI as m (m.wert)}
        <button aria-pressed={modus === m.wert} onclick={() => (modus = m.wert)}>{m.text}</button>
      {/each}
    </div>
  {/if}
  <label class="archiv-schalter"><input type="checkbox" bind:checked={entwuerfe} /> Entwürfe zeigen</label>
  <label class="archiv-schalter"><input type="checkbox" bind:checked={abgesagte} /> Abgesagte zeigen</label>
  {#if hatFristen}<label class="archiv-schalter"><input type="checkbox" bind:checked={fristenZeigen} /> Fristen aus Antrag 3000 zeigen</label>{/if}
  {#if hatBuchungen}<label class="archiv-schalter"><input type="checkbox" bind:checked={buchungenZeigen} /> Raumbuchungen vom Handy zeigen</label>{/if}
  <div class="legende" aria-hidden="true">
    <span><i></i>Probe</span><span><i class="vor"></i>Vorstellung</span><span><i class="tech"></i>Technik &amp; Aufbau</span><span><i class="reise"></i>Reise</span><span><i class="entwurf"></i>Entwurf</span>{#if version}<span><i class="plan"></i>Gültiger Plan (nur ansehen)</span>{/if}{#if hatFristen && fristenZeigen}<span><i class="frist"></i>Frist (aus Antrag 3000)</span>{/if}{#if hatBuchungen && buchungenZeigen}<span><i class="gebucht"></i>Am Handy gebucht</span>{/if}
  </div>
  {#if version}<p class="nur-vorleser">Termine des gültigen Plans stehen zum Vergleich mit im Kalender, sind aber nur zum Ansehen.</p>{/if}
</div>

{#if zeitstrahl}
  <Zeitstrahl
    {daten}
    {start}
    {entwuerfe}
    {abgesagte}
    fristen={fristenZeigen}
    buchungen={buchungenZeigen}
    {heute}
    warnungen={(termin) => marken.get(termin.id) ?? null}
    {beschreibung}
    {fortBeschreibung}
    {artKlasse}
    {oeffnen}
    {neuAm}
    neuVonBis={version?.nurLesen ? null : neuVonBis}
    {verschieben}
    {melden}
    blass={ausPlan}
  />
  <p class="leise klein">Gleichzeitige Termine stehen nebeneinander. Block anklicken öffnet ihn · leere Stelle anklicken legt dort einen an · über eine leere Stelle ziehen legt einen in genau dieser Länge an (Esc bricht ab) · Block ziehen verschiebt ihn: zur Seite auf einen anderen Tag, nach oben oder unten auf eine andere Uhrzeit (in Viertelstunden, die Dauer bleibt) · unteren Rand ziehen ändert die Länge. Tastatur: Pfeiltasten wandern, Enter öffnet, N legt an, Alt+←/→ verschiebt um einen Tag, Alt+↑/↓ um 15 Minuten, Umschalt+Alt+↑/↓ macht 15 Minuten kürzer/länger, Strg+Z macht rückgängig.</p>
  {#if !version}<Warnungen {daten} liste={wochenWarnungen} {aendern} {heute} oeffnen={oeffnen} ueberschrift="Warnungen dieser Woche" leer={wochenIds.length ? "Keine Warnungen in dieser Woche." : ""} />{/if}
{:else if !r.zeilen.length}
  <div class="leer-hinweis">
    <p>{personenplan ? (wer ? "Zu dieser Auswahl gehört niemand." : "Noch keine Personen angelegt (Seite Personen).") : "Noch nichts angelegt."}</p>
  </div>
{:else}
  <div class="tabelle-rahmen" bind:this={rahmen}>
    <table class="raster" class:lang={anzahl > 7}>
      <caption class="nur-vorleser">Termine nach {p.modusText(modus)} und Tag, {titel}. Pfeiltasten wandern durchs Raster, Enter öffnet, N legt an, Alt+Pfeil verschiebt.</caption>
      <thead>
        <tr>
          <th scope="col" class="kopfzelle">{p.modusText(modus)}</th>
          {#each r.tage as d (d)}
            <th scope="col" class:heute={d === heute}><span aria-hidden="true">{p.spaltenText(d)}</span><span class="nur-vorleser">{p.tagLang(d)}</span>{#if d === heute} <span class="chip">heute</span>{/if}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#if personenplan}
          <!-- Wie viele sind frei? Regel steht unter der Tabelle. -->
          <tr class="frei-zeile">
            <th scope="row" class="zeilenkopf">Frei<span class="leise">von {r.zeilen.length} {r.zeilen.length === 1 ? "Person" : "Personen"}</span></th>
            {#each frei as f, s (r.tage[s])}
              <td class:alle={f.frei === f.von} class:heute={r.tage[s] === heute}>{f.frei === f.von ? "alle" : f.frei === 0 ? "niemand" : `${f.frei} von ${f.von}`}</td>
            {/each}
          </tr>
        {/if}
        {#if fristenTage.size}
          <tr class="fristen-zeile">
            <th scope="row" class="zeilenkopf">Fristen<span class="leise">aus Antrag 3000</span></th>
            {#each r.tage as d (d)}
              <td class:heute={d === heute}>
                {#each fristenTage.get(d) ?? [] as f (f.id)}<span class="frist">{fr.fristText(f)}</span>{/each}
              </td>
            {/each}
          </tr>
        {/if}
        {#each r.zeilen as zeile, z (zeile.schluessel || "ohne")}
          <tr>
            <th scope="row" class="zeilenkopf">{zeile.titel}{#if zeile.untertitel}<span class="leise">{zeile.untertitel}</span>{/if}</th>
            {#each zeile.zellen as zelle, s (r.tage[s])}
              {@const gesperrt = zeile.sperren?.[s] ?? []}
              {@const vielleicht = zeile.vielleicht?.[s] ?? []}
              {@const fort = zeile.fortsetzungen?.[s] ?? []}
              {@const gebucht = zeile.buchungen?.[s] ?? []}
              <td class:heute={r.tage[s] === heute} class:gesperrt={gesperrt.length} class:vielleicht={!gesperrt.length && vielleicht.length} class:ziel={ziehen && darfAblegen(z)} ondragover={(e) => darfAblegen(z) && e.preventDefault()} ondrop={(e) => ablegen(e, z, s)}>
                {#if gesperrt.length}<span class="sperr">{personenplan ? "nicht verfügbar" : "gesperrt"}{gesperrt[0] === "ganztägig" ? "" : `, ${gesperrt.join(", ")}`}{#if zeile.gruende?.[s]?.length}<span class="sperrgrund">{zeile.gruende[s].join(", ")}</span>{/if}</span>{/if}
                {#if vielleicht.length}<span class="sperr">vielleicht verfügbar{vielleicht[0] === "ganztägig" ? "" : `, ${vielleicht.join(", ")}`}</span>{/if}
                {#each gebucht as g (g.id)}<span class="gebucht"><b>{bu.zeitText(g)} gebucht</b><span>{buchungText(g)}</span></span>{/each}
                {#each fort as termin (termin.id)}
                  {@const ks = p.zielSchluessel(termin, z, s, true)}
                  <button
                    class="t fort {artKlasse(termin.art)}"
                    class:plan={ausPlan(termin)}
                    class:entwurf={termin.status === "entwurf"}
                    class:abgesagt={termin.status === "abgesagt"}
                    data-k={ks}
                    tabindex={aktivGueltig === ks ? 0 : -1}
                    aria-label={fortBeschreibung(termin, r.tage[s])}
                    onfocus={() => (aktiv = ks)}
                    onclick={() => oeffnen(termin.id)}
                    onkeydown={(e) => taste(e, { schluessel: ks, z, s, id: termin.id })}
                  >
                    <span class="z">bis {termin.bis}</span>
                    <span class="n1">{termin.titel || t.artText(termin.art)}</span>
                    <span class="n2" aria-hidden="true">seit dem Vortag</span>
                  </button>
                {/each}
                {#each zelle as termin (termin.id)}
                  {@const ks = p.zielSchluessel(termin, z, s, false)}
                  {@const w = markenFuer(termin, zeile)}
                  <button
                    class="t {artKlasse(termin.art)}"
                    class:plan={ausPlan(termin)}
                    class:entwurf={termin.status === "entwurf"}
                    class:abgesagt={termin.status === "abgesagt"}
                    class:warn={!!w}
                    data-k={ks}
                    tabindex={aktivGueltig === ks ? 0 : -1}
                    aria-label={beschreibung(termin, w)}
                    draggable={!ausPlan(termin) && !version?.nurLesen}
                    ondragstart={() => (ziehen = { id: termin.id, z })}
                    ondragend={() => (ziehen = null)}
                    onfocus={() => (aktiv = ks)}
                    onclick={() => oeffnen(termin.id)}
                    onkeydown={(e) => taste(e, { schluessel: ks, z, s, id: termin.id })}
                  >
                    <span class="z">{t.zeitText(termin)}</span>
                    <span class="n1">{termin.titel || t.artText(termin.art)}</span>
                    {#if zeile2(termin)}<span class="n2">{zeile2(termin)}</span>{/if}
                    {#if t.abendspielleitungName(daten, termin)}<span class="n2" aria-hidden="true">Leitung: {t.abendspielleitungName(daten, termin)}</span>{/if}
                    {#if nichtOeffentlich(termin)}<span class="n2 nicht-oe" aria-hidden="true">nicht öffentlich</span>{/if}
                    {#if w}<span class="wz" aria-hidden="true" title={k.kurzText(w)}>⚠ {w.length === 1 ? "Warnung" : `${w.length} Warnungen`}</span>{/if}
                  </button>
                {/each}
                {#if !personenplan && (zelle.length || fort.length)}
                  <!-- Weiteren Termin an einem Tag, an dem schon etwas steht (Nutzer 08.12.):
                       erscheint beim Darüberfahren wie das „+“ der leeren Zellen. Nicht im
                       Tab-Weg (die Pfeiltasten wandern über die Termine) – mit der Tastatur
                       legt N auf einem Termin am selben Tag an. -->
                  <button
                    class="frei mehr"
                    tabindex="-1"
                    aria-label={`${zeile.titel}, ${p.tagLang(r.tage[s])}: weiteren Termin anlegen`}
                    onclick={() => neuIn(z, s)}
                  ><span aria-hidden="true">+</span></button>
                {/if}
                {#if !zelle.length && !fort.length}
                  {@const ks = `leer:${z}:${s}`}
                  <button
                    class="frei"
                    class:sichtbar={personenplan && !gesperrt.length}
                    class:fuellt={!personenplan}
                    data-k={ks}
                    tabindex={aktivGueltig === ks ? 0 : -1}
                    aria-label={`${zeile.titel}, ${p.tagLang(r.tage[s])}: ${[gesperrt.length ? `${personenplan ? "nicht verfügbar" : "gesperrt"} (${[...gesperrt, ...(zeile.gruende?.[s] ?? [])].join(", ")})` : "", vielleicht.length ? `vielleicht verfügbar (${vielleicht.join(", ")})` : "", ...gebucht.map((g) => `am Handy gebucht ${bu.zeitText(g)} von ${bu.personName(daten, g)}`)].filter(Boolean).join(", ") || (personenplan ? "frei" : "nichts geplant")} – Enter legt einen Termin an`}
                    onfocus={() => (aktiv = ks)}
                    onclick={() => neuIn(z, s)}
                    onkeydown={(e) => taste(e, { schluessel: ks, z, s, id: null })}
                  ><span aria-hidden="true">{personenplan && !gesperrt.length ? "frei" : "+"}</span></button>
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if personenplan}
    <p class="leise klein"><b>Frei</b> heißt: an dem Tag kein Termin (abgesagte zählen nicht, Entwürfe nur, wenn sie gezeigt werden) und kein Sperrtermin – auch kein stundenweiser. Sperrtermine trägst du bei der Person ein (Bestand → Personen).</p>
  {/if}
  <p class="leise klein">Termin anklicken öffnet ihn · leere Stelle anklicken legt einen an · Termine ziehen zum Verschieben. Tastatur: Pfeiltasten wandern, Enter öffnet, N legt an, Alt+Pfeil verschiebt, Strg+Z macht rückgängig.</p>
  {#if !version}<Warnungen {daten} liste={wochenWarnungen} {aendern} {heute} oeffnen={oeffnen} ueberschrift={personenplan ? "Warnungen in diesen zwei Wochen" : "Warnungen dieser Woche"} leer={wochenIds.length ? (personenplan ? "Keine Warnungen in diesen zwei Wochen." : "Keine Warnungen in dieser Woche.") : ""} />{/if}
{/if}
<p class="nur-vorleser" aria-live="polite">{meldung}</p>


{#if offen}
  <TerminFenster {daten} termin={offen.termin} neu={offen.neu} {aendern} version={version?.name ?? null} schliessen={() => (offen = null)} />
{/if}

<style>
  .aktionen{display:flex;gap:8px;flex-wrap:wrap}
  .pdf-meldung{margin:-4px 0 10px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .pdf-meldung:empty{display:none}
  .versandt.geaendert{font-weight:600;color:var(--sig-warnung-text)}
  .sprung{margin:2px 0 0;font-size:var(--fs-sm);color:var(--n-text-2)}
  .kopf{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin-bottom:12px}
  .blaettern{display:flex;gap:6px}
  .pfeil{min-width:40px;padding:9px 0;font-size:18px;line-height:1}
  .titel{flex:1 1 240px;min-width:0}
  .titel h1{margin:0;font-size:var(--fs-xl);line-height:1.2}
  .titel p{margin:2px 0 0;font-size:var(--fs-sm)}
  .leiste{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin-bottom:12px}
  .seg{display:inline-flex;border:1px solid var(--n-muted);border-radius:var(--radius);overflow:hidden}
  .seg button{border:0;background:#fff;color:var(--n-text-2);font:inherit;font-size:var(--fs-sm);padding:8px 12px;cursor:pointer}
  .seg button+button{border-left:1px solid var(--n-rand)}
  .seg button[aria-pressed="true"]{background:var(--marke-beere-tint);color:var(--marke-beere-dunkel);font-weight:600}
  .legende{display:flex;flex-wrap:wrap;gap:4px 12px;margin-left:auto;font-size:var(--fs-xs);color:var(--n-text-2)}
  .legende span{display:inline-flex;align-items:center;gap:6px}
  .legende i{display:inline-block;width:14px;height:10px;border-radius:3px;border:1px solid var(--n-muted);background:#fff}
  .raster{width:100%;min-width:860px;border-collapse:collapse;table-layout:fixed;font-size:var(--fs-sm)}
  .raster th{font-size:var(--fs-xs);color:var(--n-text-2);text-align:left;padding:8px 6px;font-weight:600;border-bottom:1px solid var(--n-rand)}
  .raster th.heute{color:var(--marke-beere-dunkel)}
  .kopfzelle{width:140px}
  .raster.lang{min-width:1320px}
  /* Hält auch die unsichtbaren Vorlese-Texte im scrollbaren Rahmen (sonst wird die ganze Seite breiter). */
  .tabelle-rahmen{position:relative}
  .raster.lang .kopfzelle{width:120px}
  .zeilenkopf{vertical-align:top;font-size:var(--fs-sm)!important;color:var(--n-text)!important;border-top:1px solid var(--n-flaeche-3);position:sticky;left:0;z-index:1;background:#fff}
  .kopfzelle{position:sticky;left:0;z-index:1;background:#fff}
  .frei-zeile td{font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2);padding:6px}
  .frei-zeile td.alle{color:var(--sig-erfolg-text)}
  .fristen-zeile td{padding:4px 6px;vertical-align:top}
  /* Fristen: Türkis = Farbe von Antrag 3000 (woher sie kommen) – bewusst nicht
     Gelb, das in Dispo „Warnung“ heißt. Schrift tuerkis-tief auf tint: 8,3 : 1. */
  .frist{display:block;margin:2px 0;padding:2px 6px;border-left:3px solid var(--marke-tuerkis-knopf);background:var(--marke-tuerkis-tint);color:var(--marke-tuerkis-tief);border-radius:4px;font-size:var(--fs-xs);font-weight:600;line-height:1.3;overflow-wrap:anywhere}
  .wer{display:flex;align-items:center;gap:8px;font-size:var(--fs-sm)}
  .wer label{font-weight:600}
  .wer select{width:auto}
  .zeilenkopf .leise{display:block;font-weight:400;font-size:var(--fs-xs)}
  .raster td{vertical-align:top;padding:5px;border-top:1px solid var(--n-flaeche-3);border-left:1px solid var(--n-flaeche-3)}
  .raster td.heute{background:color-mix(in srgb, var(--marke-beere-tint) 45%, transparent)}
  .raster td.gesperrt{background:repeating-linear-gradient(135deg,var(--n-flaeche-2) 0 6px,var(--n-flaeche-3) 6px 12px)}
  .raster td.vielleicht{background:var(--n-flaeche-2)}
  .sperrgrund{display:block;font-weight:400;overflow-wrap:anywhere}
  .sperr{display:block;margin-bottom:5px;font-size:var(--fs-xs);font-weight:600;color:var(--n-text-2)}
  /* Raumbuchung vom Handy: gestrichelte Kante statt Termin-Kachel – man kann sie nicht anklicken. */
  .gebucht{display:block;margin-bottom:5px;padding:3px 6px;border:1px dashed var(--n-muted);border-left:3px solid var(--n-text-2);border-radius:4px;background:var(--n-flaeche-2);color:var(--n-text);font-size:var(--fs-xs);line-height:1.3;overflow-wrap:anywhere}
  .gebucht span{display:block;color:var(--n-text-2)}
  .legende i.gebucht{margin:0;padding:0;border:1px dashed var(--n-muted);border-left:3px solid var(--n-text-2);background:var(--n-flaeche-2)}
  .raster td.ziel{outline:2px dashed var(--n-muted);outline-offset:-3px}
  .t{display:flex;flex-direction:column;gap:1px;width:100%;margin-bottom:5px;padding:5px 7px;border-radius:6px;border:1px solid var(--n-muted);background:#fff;font:inherit;font-size:var(--fs-xs);line-height:1.3;color:var(--n-text);text-align:left;cursor:pointer}
  .t:last-child{margin-bottom:0}
  .t .z{font-weight:600;font-variant-numeric:tabular-nums}
  .t .n2{color:var(--n-text-2)}
  .t.vor,.legende i.vor{background:var(--marke-beere-tint);border-color:var(--marke-beere)}
  .t.tech,.legende i.tech{background:var(--n-flaeche-3)}
  .t.reise,.legende i.reise{border-style:dashed;background:var(--n-flaeche-2)}
  .legende i.frist{background:var(--marke-tuerkis-tint);border-color:var(--marke-tuerkis-knopf);border-left:3px solid var(--marke-tuerkis-knopf)}
  .t.entwurf,.legende i.entwurf{border-style:dotted;border-width:2px;background:transparent}
  .t.abgesagt{text-decoration:line-through;color:var(--n-text-2)}
  .nicht-oe{font-style:italic}
  .t.fort{border-top-style:dashed;border-top-left-radius:0;border-top-right-radius:0}
  /* Version: Termin des übrigen Plans – schraffiert statt blass (Schrift bleibt lesbar) */
  .t.plan,.legende i.plan{background:repeating-linear-gradient(135deg,var(--n-flaeche-3) 0 5px,var(--n-flaeche-2) 5px 10px);border-color:var(--n-rand);border-style:solid;color:var(--n-text-2);cursor:default}
  .t.plan .n2{color:var(--n-text-2)}
  h3{margin:0;font-size:var(--fs-md)}
  .t:hover{border-color:var(--marke-beere-dunkel)}
  .t.warn{box-shadow:inset 3px 0 0 var(--sig-warnung)}
  .t .wz{margin-top:2px;align-self:flex-start;max-width:100%;overflow-wrap:anywhere;background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border-radius:4px;padding:0 4px;font-weight:600}
  .frei{display:block;width:100%;min-height:44px;border:1px dashed transparent;border-radius:6px;background:none;color:transparent;font:inherit;cursor:pointer}
  .frei:hover,.frei:focus-visible{border-color:var(--n-muted);color:var(--n-text-2)}
  .frei.mehr{min-height:26px;margin-top:2px}
  /* Wochenansicht: Das Feld eines leeren Tages füllt die ganze Kachel, auch
     wenn die Zeile durch andere Tage höher ist (Nutzer 08.12.). */
  .raster td:has(> .frei.fuellt){position:relative;height:54px}
  .frei.fuellt{position:absolute;inset:3px;width:auto;min-height:0}
  td:hover > .frei.mehr{border-color:var(--n-muted);color:var(--n-text-2)}
  .frei.sichtbar{color:var(--sig-erfolg-text);background:var(--sig-erfolg-bg);font-size:var(--fs-xs);font-weight:600}
  .klein{font-size:var(--fs-xs);margin:8px 0 0}
  .leer-hinweis{background:#fff;border:1px dashed var(--n-muted);border-radius:var(--radius-gross);padding:22px;text-align:center;color:var(--n-text-2)}
</style>
