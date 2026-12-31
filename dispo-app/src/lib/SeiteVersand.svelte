<script>
  // Seite „Pläne & Versand“ (H1, Plan: docs-intern/dispo-plaene-senden-plan.md,
  // Abschnitt „Ein Ort für alle Pläne“). Nutzer 06.12.2026: EIN Ort, an dem
  // alle Pläne entstehen und – wo es passt – verschickt werden (PS6b),
  // gegliedert nach „für wen“ (PS7a). Das ist zugleich die Datenschutz-
  // Grenze: Jede Gruppe darf etwas anderes sehen.
  //
  // Seit H4 ist alles hier zu Hause: Tages-/Wochendispo, Probeplan, Gastspiel-
  // Mappe, Spielplan und – nur intern, NIE mit Verschicken – die Zuschauer-
  // und die Honorar-Übersicht (internPdf.js).
  // Darunter „Zuletzt verschickt“ (S4, versandListe.js): was wann an wen ging
  // und ob es sich seitdem geändert hat. Seit S4b sehen das alle
  // Planungsrechner des Teams (Stufe 2, nur verschlossen geteilt).
  import { onMount, untrack } from "svelte";
  import DispoPdfFenster from "./DispoPdfFenster.svelte";
  import MappeFenster from "./MappeFenster.svelte";
  import SpielplanFenster from "./SpielplanFenster.svelte";
  import ZuschauerFenster from "./ZuschauerFenster.svelte";
  import HonorarUebersichtFenster from "./HonorarUebersichtFenster.svelte";
  import * as ip from "./internPdf.js";
  import { zeitraumVorschlag } from "./berichte.js";
  import * as sp from "./spielplan.js";
  import * as g from "./gastspiele.js";
  import * as gp from "./gastspielPdf.js";
  import { datumDeutsch } from "./bestand.js";
  import * as bst from "./bausteine.js";
  import * as wl from "./weblinks.js";
  import { wochenStart, kalenderwoche } from "./plan.js";
  import * as a from "./ausgabe.js";
  import * as v from "./versand.js";
  import * as vl from "./versandListe.js";
  import { pdfAnzeigen, internAnzeigen } from "./versandBefehle.js";

  // gehe(seite): zu einer anderen Seite springen.
  // ziel: Sprung von einer anderen Seite – das passende Fenster ist gleich
  // offen. { art: "dispo", woche: Montag } (Wochenplan),
  // { art: "mappe", gastspielId } (Seite Gastspiele),
  // { art: "spielplan", auswahl } (Seite Spielplan),
  // { art: "zuschauer", auswahl } (Seite Berichte) oder
  // { art: "honorare", produktionId } (Seite Honorare).
  // ungespeicherterAblauf: Auf der Seite „Probeplan“ wartet noch ein
  // ungespeicherter Ablauf (probeplanMerker) – das Probeplan-Blatt zeigt ihn nicht.
  // aendern(fn, wie): Daten speichern (App.svelte) – hier nur für die Vermerke.
  let { daten, aendern, heute, gehe, ziel = null, ungespeicherterAblauf = false } = $props();

  let dispoOffen = $state(null); // null oder { start, art?, produktionId?, vorgabe? }
  let meldung = $state("");
  let meldungBei = $state("oben"); // "oben", "mappe", "spielplan" oder "intern": beim Plan, um den es geht

  onMount(() => {
    if (ziel?.art === "dispo") dispoOffen = { start: ziel.woche };
    if (ziel?.art === "spielplan") spielplanOffen = { start: ziel.auswahl };
    if (ziel?.art === "zuschauer" || ziel?.art === "honorare") internOffen = { art: ziel.art, start: ziel.auswahl ?? ziel.produktionId ?? null };
    if (ziel?.art === "mappe" && gastspiel?.id === ziel.gastspielId) mappeOffen = { gastspielId: gastspiel.id };
  });

  // „Anzeigen“ direkt von der Seite (H2a, Nutzer 07.12.2026): die
  // Wochendispo DIESER Woche, wie sie fest steht (ohne Entwürfe) – ohne
  // Fenster, ohne Speichern. Andere Woche oder Tag: über das Fenster.
  let zeigtAn = $state(false);
  let fehler = $state("");
  async function wocheAnzeigen() {
    fehler = meldung = "";
    zeigtAn = true;
    try {
      const e = a.wochenDispo(daten, wochenStart(heute), a.OPTIONEN_STANDARD, { stand: heute });
      await pdfAnzeigen(daten, e.dok, e.name);
    } catch (x) {
      fehler = x?.message ?? String(x);
    } finally {
      zeigtAn = false;
    }
  }

  // ---- Zuletzt verschickt (S4) ----
  // Vermerke stehen nicht im Strg+Z-Verlauf: Eine Mail lässt sich nicht zurückholen.
  const merken = (fn) => aendern(fn, { verlauf: false });
  const KURZ = 6;
  let alleZeigen = $state(false);
  let vermerke = $derived(vl.zuletzt(daten));
  let gezeigt = $derived(alleZeigen ? vermerke : vermerke.slice(0, KURZ));
  let frisch = $state(null); // Kennung des eben vorbereiteten Vermerks („Ist verschickt“ gleich oben)
  let frischOffen = $derived(vermerke.some((e) => e.vermerk.id === frisch && !e.vermerk.verschickt_am));
  let versandFehler = $state("");

  // „Seitdem geändert?“ braucht einen Vergleich der Blätter (im Hintergrund).
  // lauf: Ändern sich die Daten dabei, gilt nur das jüngste Ergebnis.
  let staende = $state.raw({});
  let lauf = 0;
  $effect(() => {
    const nr = ++lauf;
    const fragen = gezeigt.map(async ({ vermerk: x }) => [x.id, await vl.standVon(daten, x, heute).catch(() => null)]);
    Promise.all(fragen).then((r) => {
      if (nr === lauf) staende = Object.fromEntries(r);
    });
  });

  async function vorbereitet(pfad, satz, vermerk, bei = "oben") {
    dispoOffen = mappeOffen = spielplanOffen = frisch = null;
    meldungBei = bei;
    meldung = satz ?? `PDF gespeichert: ${pfad}`;
    if (!vermerk) return;
    try {
      await merken((d) => vl.eintragen(d, vermerk, heute));
      frisch = vermerk.id;
    } catch (e) {
      const satzFehler = `Die Mail ist vorbereitet, aber Dispo konnte sich das nicht merken. ${e?.message ?? e}`;
      if (bei === "mappe") mappeFehler = satzFehler;
      else if (bei === "spielplan") spielplanFehler = satzFehler;
      else fehler = satzFehler;
    }
  }
  async function vermerkAendern(fn) {
    versandFehler = "";
    try {
      await merken(fn);
    } catch (e) {
      versandFehler = e?.message ?? String(e);
    }
  }
  const istVerschickt = (id) => vermerkAendern((d) => vl.verschickt(d, id, new Date().toISOString()));
  function neuVerschicken(x) {
    meldung = fehler = mappeFehler = spielplanFehler = versandFehler = "";
    if (x.art === "mappe") {
      mappeOffen = { gastspielId: x.optionen.gastspiel_id, vorgabe: { optionen: x.optionen, empfaenger: vl.wiederAn(daten, x), gastgeber: !!x.gastgeber } };
      return;
    }
    if (x.art === "spielplan") {
      spielplanOffen = { start: vl.spielplanAuswahl(daten, x), vorgabe: { empfaenger: vl.wiederAn(daten, x), gruppen: vl.wiederGruppen(daten, x) } };
      return;
    }
    dispoOffen = {
      start: wochenStart(x.datum),
      art: x.art,
      produktionId: x.optionen?.produktion_id ?? null,
      vorgabe: { datum: x.datum, optionen: x.optionen, empfaenger: vl.wiederAn(daten, x), gruppen: vl.wiederGruppen(daten, x) },
    };
  }

  // ---- Gastspiel-Mappe (H2b) ----
  // Vorgewählt: das Gastspiel, von dem man kommt, sonst das laufende oder
  // nächste. Wird es inzwischen gelöscht, gilt wieder der Vorschlag.
  const ausSprung = untrack(() => (ziel?.art === "mappe" ? ziel.gastspielId : null));
  let gastspielWahl = $state(ausSprung);
  let gastspiele = $derived(g.gastspielAuswahl(daten, ausSprung));
  let gastspiel = $derived(gastspiele.find((x) => x.id === gastspielWahl) ?? gastspiele.find((x) => x.id === g.gastspielVorschlag(daten, heute)) ?? null);
  let mappeOffen = $state(null); // null oder { gastspielId, vorgabe? }
  // Auch ein archiviertes („Neu verschicken“); inzwischen gelöscht: Fenster zu.
  let mappeGastspiel = $derived(mappeOffen ? (daten.gastspiele ?? []).find((x) => x.id === mappeOffen.gastspielId) : null);
  let mappeZeigtAn = $state(false);
  let mappeFehler = $state("");
  // Wie im Fenster ohne Änderung an den Häkchen: ohne Entwürfe, ohne Telefonnummern.
  async function mappeAnzeigen() {
    mappeFehler = meldung = "";
    mappeZeigtAn = true;
    try {
      const m = gp.mappeModell(daten, gastspiel.id, gp.MAPPE_STANDARD, { stand: heute });
      await pdfAnzeigen(daten, gp.mappeDok(m), gp.mappeDateiname(m));
    } catch (x) {
      mappeFehler = x?.message ?? String(x);
    } finally {
      mappeZeigtAn = false;
    }
  }

  // ---- Spielplan (H2c) ----
  let spielplanOffen = $state(null); // null oder { start: Auswahl | null, vorgabe? }
  let spielplan = $derived(sp.auswahlAuswerten(daten, sp.auswahlVorschlag(daten, heute), heute));
  let spielplanZeigtAn = $state(false);
  let spielplanFehler = $state("");
  async function spielplanAnzeigen() {
    spielplanFehler = meldung = "";
    spielplanZeigtAn = true;
    try {
      await pdfAnzeigen(daten, sp.alsDok(spielplan.modell), spielplan.dateiname);
    } catch (x) {
      spielplanFehler = x?.message ?? String(x);
    } finally {
      spielplanZeigtAn = false;
    }
  }

  // ---- Nur intern (H4): anzeigen und speichern, nie verschicken ----
  let internOffen = $state(null); // null oder { art: "zuschauer" | "honorare", start }
  let internZeigtAn = $state(""); // welche Übersicht gerade aufgeht
  let internFehler = $state("");
  let zuschauerStart = $derived(zeitraumVorschlag(daten, heute));
  async function uebersichtAnzeigen(art) {
    internFehler = meldung = "";
    internZeigtAn = art;
    try {
      const b = art === "honorare" ? ip.honorarBlatt(daten, null, heute) : ip.zuschauerBlatt(daten, zuschauerStart, heute);
      await internAnzeigen(daten, b.dok, b.name);
    } catch (x) {
      internFehler = x?.message ?? String(x);
    } finally {
      internZeigtAn = "";
    }
  }
  const uebersichtOeffnen = (art) => {
    internFehler = meldung = "";
    internOffen = { art, start: null };
  };
  function internGespeichert(pfad) {
    // frisch weg: „Ist verschickt“ einer Mail von vorhin gehört nicht neben
    // diese Meldung (unter „Zuletzt verschickt“ steht der Knopf weiter).
    internOffen = frisch = null;
    meldungBei = "intern";
    meldung = `PDF gespeichert: ${pfad}`;
  }

  const sichtbar = (seite) => bst.seiteSichtbar(daten, seite);
  let aktiveLinks = $derived(wl.aktiveLinks(daten, heute).length);
</script>

{#snippet erfolg()}
  <div class="erfolg">
    <p role="status">{meldung}</p>
    {#if frischOffen}<button class="knopf-2" onclick={async () => { await istVerschickt(frisch); if (!versandFehler) meldung = "Gemerkt: Die Mail ist verschickt."; }}>Ist verschickt</button>{/if}
  </div>
{/snippet}

<div class="seitenkopf">
  <h1 tabindex="-1">Pläne &amp; Versand</h1>
</div>

<p class="text">
  Hier entstehen die Pläne – als PDF zum Aushängen oder per Mail. Sortiert nach <b>für wen</b>: Jede Gruppe bekommt nur, was für sie
  bestimmt ist. Dispo schickt selbst nichts übers Netz; Mails legt es als Entwurf in dein Mail-Programm, abschicken tust du.
</p>
{#if meldung && meldungBei === "oben"}{@render erfolg()}{/if}
{#if fehler}<p class="fehler" role="alert">{fehler}</p>{/if}

<section aria-labelledby="pv-mitwirkende">
  <h2 id="pv-mitwirkende">Für Mitwirkende</h2>
  <ul class="liste">
    <li>
      <div>
        <h3>Tages- und Wochendispo</h3>
        <p class="leise-text">Zeit, Ort, Rufnamen und Hinweise – keine internen Notizen, keine Kontaktdaten. Per Mail an alle, die auf dem Blatt stehen.</p>
      </div>
      <div class="knoepfe">
        <button class="knopf-2" onclick={wocheAnzeigen} disabled={zeigtAn}>{zeigtAn ? "Bitte warten …" : `Wochendispo KW ${kalenderwoche(wochenStart(heute))} anzeigen`}</button>
        <button class="knopf" onclick={() => { meldung = fehler = ""; dispoOffen = { start: wochenStart(heute) }; }}>Tages- oder Wochendispo erstellen oder verschicken …</button>
      </div>
    </li>
    {#if sichtbar("probeplan")}
    <li>
      <div>
        <h3>Probeplan</h3>
        <p class="leise-text">Der Ablauf der Proben einer Woche: Blöcke, Szenen und wer wann da sein muss (Anwesenheitszeiten). Per Mail an alle, die auf dem Blatt stehen.</p>
      </div>
      <button class="knopf-2" onclick={() => { meldung = fehler = ""; dispoOffen = { start: wochenStart(heute), art: "probeplan" }; }}>Probeplan erstellen oder verschicken …</button>
    </li>
    {/if}
    {#if sichtbar("links")}
      <li>
        <div>
          <h3>Persönlicher Plan am Handy und Kalender-Abo</h3>
          <p class="leise-text">
            Jede Person sieht über ihren eigenen Link nur ihre Termine – immer aktuell.
            {aktiveLinks === 0 ? "Noch kein aktiver Link." : aktiveLinks === 1 ? "1 aktiver Link." : `${aktiveLinks} aktive Links.`}
          </p>
        </div>
        <button class="knopf-2" onclick={() => gehe("links")}>Zu „Links für Mitwirkende“</button>
      </li>
    {/if}
  </ul>
</section>

{#if sichtbar("gastspiele")}
  <section aria-labelledby="pv-gastgeber">
    <h2 id="pv-gastgeber">Für Gastgeber und Reiseteam</h2>
    <ul class="liste">
      <li>
        <div>
          <h3>Gastspiel-Mappe</h3>
          <p class="leise-text">Tagesablauf mit Kontakten, Unterkunft, Anreise und Rider – nur für Gastgeber und Reiseteam.</p>
          {#if gastspiel}
            <div class="wahl">
              <label for="pv-gastspiel">Gastspiel</label>
              <select id="pv-gastspiel" class="eingabe" bind:value={() => gastspiel.id, (id) => { gastspielWahl = id; mappeFehler = ""; if (meldungBei === "mappe") meldung = ""; }}>
                {#each gastspiele as x (x.id)}
                  <option value={x.id}>{x.name} ({g.spanneText(g.gastspielSpanne(daten, x.id))}){x.archiviert ? " – archiviert" : ""}</option>
                {/each}
              </select>
            </div>
          {:else}
            <p class="leise-text">Noch kein Gastspiel angelegt.</p>
          {/if}
        </div>
        {#if gastspiel}
          <div class="knoepfe">
            <button class="knopf-2" onclick={mappeAnzeigen} disabled={mappeZeigtAn} aria-describedby="pv-mappe-h">{mappeZeigtAn ? "Bitte warten …" : "Mappe anzeigen"}</button>
            <button class="knopf" onclick={() => { mappeFehler = meldung = ""; mappeOffen = { gastspielId: gastspiel.id }; }}>Mappe erstellen oder verschicken …</button>
          </div>
          <p class="leise-text ganz" id="pv-mappe-h">„Mappe anzeigen“ lässt eine unverschlüsselte Kopie etwa 7 Tage in Dispos eigenem Ordner auf diesem Computer.</p>
        {:else}
          <div class="knoepfe">
            <button class="knopf-2" onclick={() => gehe("gastspiele")}>Zu „Gastspiele“</button>
          </div>
        {/if}
        {#if mappeFehler}<p class="fehler ganz" role="alert">{mappeFehler}</p>{/if}
        {#if meldung && meldungBei === "mappe"}<div class="ganz">{@render erfolg()}</div>{/if}
      </li>
    </ul>
  </section>
{/if}

{#if sichtbar("spielplan")}
  <section aria-labelledby="pv-publikum">
    <h2 id="pv-publikum">Für Publikum und Presse</h2>
    <ul class="liste">
      <li>
        <div>
          <h3>Spielplan</h3>
          <p class="leise-text">Nur feste, öffentliche Vorstellungen – als PDF, Webseite oder Tabelle und per Mail, z. B. an die Presse. Vorschau auf der Seite <button class="textknopf" onclick={() => gehe("spielplan")}>Spielplan</button>.</p>
        </div>
        <div class="knoepfe">
          <button class="knopf-2" onclick={spielplanAnzeigen} disabled={spielplanZeigtAn || !spielplan.modell} aria-describedby="pv-spielplan-h">{spielplanZeigtAn ? "Bitte warten …" : "Spielplan anzeigen"}</button>
          <button class="knopf" onclick={() => { spielplanFehler = meldung = ""; spielplanOffen = { start: null }; }}>Spielplan erstellen oder verschicken …</button>
        </div>
        {#if spielplan.modell}
          <p class="leise-text ganz" id="pv-spielplan-h">„Spielplan anzeigen“ zeigt {spielplan.modell.zeitraum} ({spielplan.modell.vorstellungen.length === 1 ? "1 Vorstellung" : `${spielplan.modell.vorstellungen.length} Vorstellungen`}) als PDF. Anderer Zeitraum: „Spielplan erstellen oder verschicken“.</p>
        {/if}
        {#if spielplanFehler}<p class="fehler ganz" role="alert">{spielplanFehler}</p>{/if}
        {#if meldung && meldungBei === "spielplan"}<div class="ganz">{@render erfolg()}</div>{/if}
      </li>
    </ul>
  </section>
{/if}

{#if sichtbar("berichte") || sichtbar("honorare")}
  <section aria-labelledby="pv-intern">
    <h2 id="pv-intern">Nur intern <span class="schild">nicht verschicken</span></h2>
    <ul class="liste">
      {#if sichtbar("berichte")}
        <li>
          <div>
            <h3>Zuschauer-Übersicht</h3>
            <p class="leise-text">Alle festen Vorstellungen mit den Zahlen aus den Abendberichten. „Anzeigen“ zeigt {datumDeutsch(zuschauerStart.von)} – {datumDeutsch(zuschauerStart.bis)}.</p>
          </div>
          <div class="knoepfe">
            <button class="knopf-2" disabled={!!internZeigtAn} aria-describedby="pv-intern-h" onclick={() => uebersichtAnzeigen("zuschauer")}>{internZeigtAn === "zuschauer" ? "Bitte warten …" : "Zuschauer-Übersicht anzeigen"}</button>
            <button class="knopf-2" onclick={() => uebersichtOeffnen("zuschauer")}>Zuschauer-Übersicht erstellen …</button>
          </div>
        </li>
      {/if}
      {#if sichtbar("honorare")}
        <li>
          <div>
            <h3>Honorar-Übersicht</h3>
            <p class="leise-text">Honorare und Gagen aller Produktionen oder einer einzelnen. Sie bleiben auf diesem Computer – dafür gibt es nie einen Mail-Knopf.</p>
          </div>
          <div class="knoepfe">
            <button class="knopf-2" disabled={!!internZeigtAn} aria-describedby="pv-intern-h" onclick={() => uebersichtAnzeigen("honorare")}>{internZeigtAn === "honorare" ? "Bitte warten …" : "Honorar-Übersicht anzeigen"}</button>
            <button class="knopf-2" onclick={() => uebersichtOeffnen("honorare")}>Honorar-Übersicht erstellen …</button>
          </div>
        </li>
      {/if}
    </ul>
    <p class="leise-text nach" id="pv-intern-h">{ip.KOPIE_HINWEIS}</p>
    {#if internFehler}<p class="fehler" role="alert">{internFehler}</p>{/if}
    {#if meldung && meldungBei === "intern"}{@render erfolg()}{/if}
  </section>
{/if}

{#if vermerke.length}
  <section aria-labelledby="pv-zuletzt">
    <h2 id="pv-zuletzt">Zuletzt verschickt</h2>
    <p class="leise-text unter">{daten.team?.geteilt_am ? "Alle Planungsrechner deines Teams sehen diese Liste. " : ""}Dispo weiß nicht, ob eine Mail wirklich rausging – darum klickst du „Ist verschickt“.</p>
    {#if versandFehler}<p class="fehler" role="alert">{versandFehler}</p>{/if}
    <ul class="liste">
      {#each gezeigt as { vermerk: x, davor } (x.id)}
        {@const geaendert = staende[x.id]?.zustand === "geaendert"}
        {@const titel = vl.blattTitel(daten, x)}
        <li>
          <div>
            <h3>{titel}{#if geaendert}{" "}<span class="schild warn">seitdem geändert</span>{/if}</h3>
            <p class="leise-text">{v.vermerkZustand(x, null).text}{#if davor}{" "}Davor verschickt am {v.zeitText(davor)}.{/if}</p>
            <details class="leise-text">
              <summary>An wen?</summary>
              {vl.empfaengerNamen(daten, x)}{#if x.ohne_adresse?.length}. Ohne Mailadresse: {vl.empfaengerNamen(daten, { empfaenger: x.ohne_adresse })}{/if}
            </details>
          </div>
          <div class="knoepfe">
            {#if !x.verschickt_am}
              <button class="knopf-2" aria-label="Ist verschickt: {titel}" onclick={() => istVerschickt(x.id)}>Ist verschickt</button>
            {/if}
            {#if vl.verwerfbar(daten, x)}
              <button class="knopf-2" aria-label="Doch nicht verschickt, Eintrag entfernen: {titel}" onclick={() => vermerkAendern((d) => vl.verwerfen(d, x.id))}>Doch nicht verschickt</button>
            {/if}
            {#if !vl.vorbei(daten, x, heute)}
              <button class={geaendert ? "knopf" : "knopf-2"} aria-label="Neu verschicken: {titel}" onclick={() => neuVerschicken(x)}>Neu verschicken …</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
    {#if vermerke.length > KURZ}
      <button class="textknopf mehr" aria-expanded={alleZeigen} onclick={() => (alleZeigen = !alleZeigen)}>{alleZeigen ? "Weniger zeigen" : `Alle ${vermerke.length} zeigen`}</button>
    {/if}
  </section>
{/if}

{#if dispoOffen}
  <DispoPdfFenster
    {daten}
    {heute}
    start={dispoOffen.start}
    art={dispoOffen.art ?? "woche"}
    produktionId={dispoOffen.produktionId ?? null}
    probeplanUngespeichert={ungespeicherterAblauf}
    vorgabe={dispoOffen.vorgabe ?? null}
    schliessen={() => (dispoOffen = null)}
    gespeichert={vorbereitet}
  />
{/if}

{#if spielplanOffen}
  <SpielplanFenster
    {daten}
    {heute}
    start={spielplanOffen.start}
    vorgabe={spielplanOffen.vorgabe ?? null}
    schliessen={() => (spielplanOffen = null)}
    gespeichert={(pfad, satz, vermerk) => vorbereitet(pfad, satz, vermerk, "spielplan")}
  />
{/if}
{#if internOffen?.art === "zuschauer"}
  <ZuschauerFenster {daten} {heute} start={internOffen.start} schliessen={() => (internOffen = null)} gespeichert={internGespeichert} />
{:else if internOffen?.art === "honorare"}
  <HonorarUebersichtFenster {daten} {heute} start={internOffen.start} schliessen={() => (internOffen = null)} gespeichert={internGespeichert} />
{/if}
{#if mappeGastspiel}
  <MappeFenster
    {daten}
    gastspiel={mappeGastspiel}
    {heute}
    vorgabe={mappeOffen.vorgabe ?? null}
    schliessen={() => (mappeOffen = null)}
    gespeichert={(pfad, satz, vermerk) => vorbereitet(pfad, satz, vermerk, "mappe")}
  />
{/if}

<style>
  .text{max-width:720px;line-height:1.5;margin:0 0 16px}
  section{margin:0 0 20px;max-width:960px}
  h2{font-size:var(--fs-lg, 1.1rem);margin:0 0 8px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  h3{font-size:var(--fs-md, 1rem);margin:0 0 2px}
  .liste{list-style:none;margin:0;padding:0;border:1px solid var(--n-rand);border-radius:var(--radius);background:#fff}
  .liste li{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;border-top:1px solid var(--n-flaeche-3)}
  .liste li:first-child{border-top:0}
  .liste li > div:first-child{flex:1 1 320px}
  .knoepfe{display:flex;flex-wrap:wrap;gap:8px}
  .fehler{max-width:720px}
  .wahl{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin-top:8px}
  .wahl label{font-size:var(--fs-sm);font-weight:600}
  .wahl .eingabe{width:auto;max-width:100%}
  .ganz{flex:1 1 100%;margin:0}
  .leise-text{color:var(--n-text-2);font-size:var(--fs-sm);margin:0;line-height:1.45}
  .schild{font-size:var(--fs-sm);font-weight:600;color:var(--sig-gefahr-text);background:var(--sig-gefahr-bg);border:1px solid var(--sig-gefahr-rand);border-radius:var(--radius);padding:1px 8px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;max-width:720px;overflow-wrap:anywhere}
  div.erfolg{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
  div.erfolg p{margin:0;flex:1 1 300px}
  .schild.warn{color:var(--sig-warnung-text);background:var(--sig-warnung-bg);border-color:var(--sig-warnung-rand)}
  .unter{margin:0 0 8px}
  .nach{margin:8px 0}
  details{margin-top:4px}
  summary{cursor:pointer;width:fit-content}
  .mehr{margin-top:8px}
</style>
