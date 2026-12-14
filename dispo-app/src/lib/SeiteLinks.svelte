<script>
  // Seite „Links für Mitwirkende“ (D3, Web-App W1): je Person ein eigener
  // Link (später: eigene Termine am Handy + Kalender-Abo).
  //
  // Ist Dispo mit einem Team verbunden, meldet die Seite jede Änderung sofort
  // beim Server an (nur Fingerabdrücke, team.js). Klappt das nicht (offline),
  // bleibt sie sichtbar „offen“ – bei einer Sperre mit deutlicher Warnung,
  // denn bis dahin funktioniert der alte Link dort noch.
  // Die Handy-Seite selbst kommt erst in W2b/W3 – darum der Hinweis oben.
  //
  // Änderungen hier kommen nicht in den Strg+Z-Verlauf (verlauf: false):
  // Ein gesperrter Link darf nicht durch Rückgängig wieder gültig werden.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as wl from "./weblinks.js";
  import * as tm from "./team.js";
  import * as bk from "./briefkasten.js";
  import { datumDeutsch } from "./bestand.js";

  let { daten, aendern, heute } = $props();

  // Alle aktuellen Personen; archivierte nur, wenn sie noch einen Link haben
  // (damit man ihn sperren kann).
  let zeilen = $derived(
    (daten.personen ?? [])
      .filter((p) => !p.archiviert || wl.linkVon(daten, p.id))
      .toSorted((a, b) => a.rufname.localeCompare(b.rufname, "de"))
      .map((p) => {
        const link = wl.linkVon(daten, p.id);
        return { p, link, status: wl.status(daten, link, heute) };
      }),
  );

  let fenster = $state(null); // { art: "anlegen"|"ablauf"|"erneuern"|"sperren", p, link }
  let datum = $state("");
  let meldung = $state("");
  let fehler = $state("");
  let gezeigt = $state(null); // { id, text, beschriftung } – Feld zum Kopieren von Hand

  const speichern = (fn) => aendern(fn, { verlauf: false });

  let verbunden = $derived(tm.verbunden(daten));
  let offeneSperren = $derived(verbunden ? wl.sperreOffen(daten) : []);
  let melde = $state(false);
  let meldeFehler = $state("");

  /** Offene Änderungen beim Server melden (wenn verbunden). */
  async function melden(stand = daten) {
    if (!tm.verbunden(stand) || !wl.ungemeldet(stand).length) return;
    melde = true;
    meldeFehler = "";
    try {
      const nachher = await tm.linksAbgleichen(stand, invoke, heute, speichern);
      // Bis D3b-5 meldet nur der Gründer-Rechner neue Links; Sperren gehen immer.
      const rest = tm.gruender(nachher.team) ? wl.ungemeldet(nachher).length : wl.sperreOffen(nachher).length;
      if (rest) meldeFehler = `${rest === 1 ? "Eine Änderung" : `${rest} Änderungen`} hat der Server nicht angenommen. Bitte später nochmal „Jetzt melden“.`;
    } catch (e) {
      meldeFehler = `Noch nicht beim Server gemeldet: ${e?.message ?? e}`;
    } finally {
      melde = false;
    }
  }

  function oeffnen(art, p, link = null) {
    meldung = fehler = "";
    gezeigt = null;
    datum = art === "ablauf" ? (link.gueltig_bis >= heute ? link.gueltig_bis : wl.standardAblauf(daten, heute)) : wl.standardAblauf(daten, heute);
    fenster = { art, p, link };
  }
  const schliessen = () => (fenster = null);

  async function ausfuehren() {
    const { art, p, link } = fenster;
    let neu;
    if (art === "anlegen") neu = await speichern((d) => wl.linkAnlegen(d, p.id, heute, datum));
    if (art === "ablauf") neu = await speichern((d) => wl.ablaufSetzen(d, link.id, datum, heute));
    if (art === "erneuern") neu = await speichern((d) => wl.linkErneuern(d, link.id, heute));
    if (art === "sperren") neu = await speichern((d) => wl.linkSperren(d, link.id, heute));
    fenster = null;
    melden(neu); // nicht abwarten: die Seite zeigt den Stand
    meldung = {
      anlegen: `Link für ${p.rufname} angelegt.`,
      ablauf: `Link für ${p.rufname} gilt jetzt bis ${datumDeutsch(datum)}.`,
      erneuern: `Neuer Link für ${p.rufname}. Der alte funktioniert nicht mehr.`,
      sperren: `Link für ${p.rufname} gesperrt.`,
    }[art];
  }

  // Kopieren: Die Zwischenablage des Browsers klappt im App-Fenster nicht
  // immer. Dann zeigen wir den Link markiert an – Strg+C genügt.
  async function kopieren(p, link, welcher) {
    meldung = fehler = "";
    gezeigt = null;
    // Der Briefkasten entsteht beim Öffnen der Planung von selbst (App.svelte);
    // ohne ihn fehlte im Link der Teil für Abendberichte.
    const briefkasten = bk.oeffentlich(daten, link);
    if (welcher === "seite" && !briefkasten) {
      fehler = "Der Link ist gleich fertig – bitte in einem Moment noch einmal kopieren.";
      return;
    }
    const text = wl.adressen(link, briefkasten)?.[welcher];
    if (!text) return;
    const name = welcher === "seite" ? "Link" : "Kalender-Link";
    try {
      await navigator.clipboard.writeText(text);
      meldung = `${name} für ${p.rufname} kopiert.`;
    } catch {
      gezeigt = { id: link.id, text, beschriftung: `${name} für ${p.rufname}` };
    }
  }
  function markieren(knoten) {
    knoten.focus();
    knoten.select();
  }

  const TITEL = { anlegen: "Link anlegen", ablauf: "Gültig bis ändern", erneuern: "Neuen Link ausstellen?", sperren: "Link sperren?" };
  const KNOPF = { anlegen: "Link anlegen", ablauf: "Speichern", erneuern: "Ja, neuer Link", sperren: "Ja, sperren" };
</script>

<div class="seitenkopf">
  <h1 tabindex="-1">Links für Mitwirkende</h1>
</div>

<p class="hinweis">
  <b>Noch in Arbeit:</b> Die Links funktionieren erst, wenn der Server und die Handy-Seite fertig sind (nächste Schritte). Bitte noch
  nicht an Mitwirkende schicken.
</p>
<p class="text">
  Jede Person bekommt einen eigenen Link: Darüber sieht sie ihre festen Termine am Handy und kann sie als Kalender abonnieren. Wer den
  Link hat, sieht diese Termine und kann in ihrem Namen Anfragen beantworten (Seite Eingang) – darum nur an die Person selbst schicken. Ist ein Link in falsche Hände geraten: „Neuer Link“ – der alte
  geht dann nicht mehr.
</p>

{#if !verbunden}
  <p class="text leise klein">Dispo ist mit keinem Team verbunden. Die Links werden beim Server angemeldet, sobald du unter Einstellungen › Team verbunden bist – beim nächsten „Plan teilen“ oder bei der nächsten Änderung hier.</p>
{:else if !tm.gruender(daten.team)}
  <p class="text klein">Links für Mitwirkende meldet vorerst nur der Computer, der das Team gegründet hat, beim Server an (für alle Planungsrechner kommt das in einem der nächsten Schritte). Du siehst hier dieselben Links wie dort und kannst sie kopieren. Ein hier erstellter oder geänderter Link gilt erst, wenn er auf jenem Computer angekommen ist und dort auf dieser Seite „Jetzt melden“ gedrückt wurde. Sperren geht von hier aus sofort.</p>
{:else}
  <p class="text leise klein">Dispo ist mit dem Team verbunden: Jede Änderung hier geht sofort an den Server – lesbar sind dort je Link nur Person, „gültig bis“ und ein Fingerabdruck. Der Link selbst liegt dort nur verschlossen, für die Planungsrechner deines Teams.</p>
{/if}

{#if offeneSperren.length}
  <div class="warnung" role="alert">
    {#if tm.gruender(daten.team)}
      <b>Sperre noch nicht beim Server angekommen:</b>
      {wl.namenVon(daten, offeneSperren)}.
      Bis dahin funktioniert der alte Link noch.
    {:else}
      <!-- „gemeldet“ merkt sich jeder Computer selbst: Vielleicht hat ein anderer die Sperre längst gemeldet. -->
      <b>Gesperrte Links:</b>
      {wl.namenVon(daten, offeneSperren)}.
      Ob der Server diese Sperren schon kennt, weiß dieser Computer noch nicht. „Jetzt melden“ stellt es sicher.
    {/if}
    <button class="knopf-2" onclick={() => melden()} disabled={melde}>{melde ? "Bitte warten …" : "Jetzt melden"}</button>
  </div>
{:else if verbunden && tm.gruender(daten.team) && wl.ungemeldet(daten).length}
  <p class="text klein">
    {wl.ungemeldet(daten).length} {wl.ungemeldet(daten).length === 1 ? "Änderung ist" : "Änderungen sind"} noch nicht beim Server.
    <button class="textknopf" onclick={() => melden()} disabled={melde}>{melde ? "Bitte warten …" : "Jetzt melden"}</button>
  </p>
{/if}

<div role="status">
  {#if meldung}<p class="erfolg">{meldung}</p>{/if}
</div>
{#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
{#if meldeFehler}<div class="fehler" role="alert">{meldeFehler}</div>{/if}

{#if !zeilen.length}
  <div class="leer"><p>Noch keine Personen angelegt. Personen trägst du unter Bestand › Personen ein.</p></div>
{:else}
  <ul class="liste">
    {#each zeilen as z (z.p.id)}
      <li>
        <div class="kopf">
          <div>
            <b>{z.p.rufname}</b>{#if z.p.name}<span class="leise">{` · ${z.p.name}`}</span>{/if}
            <p class="stand" class:alt={z.status === "abgelaufen" || z.status === "archiviert"}>
              {wl.statusText(daten, z.link, heute, z.p.id)}{#if verbunden && tm.gruender(daten.team) && z.link && !z.link.gemeldet}{" · noch nicht beim Server"}{/if}
            </p>
          </div>
          <div class="knoepfe">
            {#if z.status === "keiner"}
              <button class="knopf-2" onclick={() => oeffnen("anlegen", z.p)}>Link anlegen …</button>
            {:else}
              {#if z.status === "aktiv"}
                <button class="knopf-2" onclick={() => kopieren(z.p, z.link, "seite")}>Link kopieren</button>
                <button class="knopf-2" onclick={() => kopieren(z.p, z.link, "kalender")}>Kalender-Link kopieren</button>
              {/if}
              {#if z.status !== "archiviert"}<button class="knopf-2" onclick={() => oeffnen("ablauf", z.p, z.link)}>Gültig bis …</button>{/if}
              {#if z.status !== "archiviert"}<button class="knopf-2" onclick={() => oeffnen("erneuern", z.p, z.link)}>Neuer Link …</button>{/if}
              <button class="knopf-2" onclick={() => oeffnen("sperren", z.p, z.link)}>Sperren …</button>
            {/if}
          </div>
        </div>
        {#if gezeigt && z.link && gezeigt.id === z.link.id}
          <div class="feld kopie">
            <label for="wl-kopie">{gezeigt.beschriftung} – markiert, mit Strg+C kopieren</label>
            <input id="wl-kopie" readonly value={gezeigt.text} use:markieren />
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

{#if fenster}
  <Dialog titel={`${TITEL[fenster.art]} – ${fenster.p.rufname}`} speichern={ausfuehren} {schliessen} knopf={KNOPF[fenster.art]}>
    {#if fenster.art === "anlegen" || fenster.art === "ablauf"}
      <div class="feld">
        <label for="wl-bis">Gültig bis</label>
        <input id="wl-bis" type="date" bind:value={datum} min={heute} />
      </div>
      <p class="leise klein">Vorschlag: Ende des laufenden Zeitraums. Danach zeigt der Link nichts mehr an; du kannst ihn jederzeit verlängern.</p>
    {:else if fenster.art === "erneuern"}
      <p class="text">Der bisherige Link von {fenster.p.rufname} (und sein Kalender-Link) funktioniert danach nicht mehr. Den neuen musst du der Person wieder schicken.</p>
    {:else}
      <p class="text">Der Link von {fenster.p.rufname} (und sein Kalender-Link) funktioniert danach nicht mehr. Ein gesperrter Link lässt sich nicht wieder freigeben – du kannst aber jederzeit einen neuen anlegen.</p>
    {/if}
  </Dialog>
{/if}

<style>
  .text{max-width:720px;line-height:1.5;margin:0 0 12px}
  .hinweis{max-width:720px}
  .klein{font-size:var(--fs-sm)}
  .liste{list-style:none;margin:8px 0 0;padding:0;max-width:960px;border:1px solid var(--n-rand);border-radius:var(--radius);background:#fff}
  .liste li{padding:10px 14px;border-top:1px solid var(--n-flaeche-3)}
  .liste li:first-child{border-top:0}
  .kopf{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
  .stand{margin:2px 0 0;font-size:var(--fs-sm);color:var(--n-text-2)}
  .stand.alt{color:var(--sig-warnung-text)}
  .knoepfe{display:flex;flex-wrap:wrap;gap:6px}
  .kopie{margin:10px 0 0;max-width:720px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:0 0 12px;max-width:720px;overflow-wrap:anywhere}
  .fehler{margin:0 0 12px;max-width:720px}
  .warnung{background:var(--sig-warnung-bg);color:var(--sig-warnung-text);border:1px solid var(--sig-warnung-rand);border-radius:var(--radius);padding:10px 12px;margin:0 0 12px;max-width:720px;line-height:1.5}
  .warnung button{margin-left:8px}
</style>
