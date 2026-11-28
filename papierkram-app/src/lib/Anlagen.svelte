<script>
  // Anlagenverzeichnis auf der Seite „EÜR“: Geräte über 800 €, die über
  // mehrere Jahre abgesetzt werden (anlagen.js). Zeigt offene Buchungen zum
  // Erfassen, die Geräte des Jahres mit AfA und Restwert, und das Formular.
  import AnlageFormular from "./AnlageFormular.svelte";
  import { GRUPPEN, ABGANG_ARTEN } from "./anlagen.js";
  import { euro, datumDE } from "./geld.js";
  import { SAETZE } from "./ust.js";

  // e: Ergebnis von euer(bh, jahr) – darin e.anlage (offene Buchungen) und e.anlagen.
  let { bh, jahr, e, aendern, appVersion } = $props();

  // Was gerade bearbeitet wird: null | {id, vorlage}
  let bearbeiten = $state(null);
  let meldung = $state("");
  const an = $derived(e.anlagen);

  /** Hat die Buchung Vorsteuer abgezogen? (ohne Buchung: undefined = heutige Einstellung) */
  function netto(lfdnr) {
    const b = lfdnr ? (bh.journal ?? []).find((y) => y.lfdnr === lfdnr) : null;
    return b ? Boolean(SAETZE[b.ust_schluessel]) : undefined;
  }
  function ausBuchung(x) {
    meldung = "";
    // netto: Die Buchung hat Vorsteuer abgezogen – sonst zählt der Preis mit Steuer
    // (die Buchung entscheidet, nicht die heutige Einstellung).
    bearbeiten = { id: null, vorlage: { bezeichnung: x.text ?? "", anschaffung: x.datum, zahlungsdatum: x.datum, ak_cent: Math.abs(x.cent), quelle_lfdnr: x.lfdnr, netto: netto(x.lfdnr) } };
  }
  function vonHand() {
    meldung = "";
    bearbeiten = { id: null, vorlage: { quelle_lfdnr: null } };
  }
  function aendernOeffnen(a, buchung = a.quelle_lfdnr) {
    meldung = "";
    bearbeiten = { id: a.id, vorlage: { ...a, netto: netto(buchung) } };
  }
  function fertig(text) {
    bearbeiten = null;
    meldung = text;
  }
</script>

<div class="karte block">
  <h3>Anlagenverzeichnis {jahr} <span class="leise klein-titel">Geräte über 800 €</span></h3>
  <p class="klein">Geräte, die mehr als 800 € (ohne Umsatzsteuer) gekostet haben, setzt du nicht auf einmal ab, sondern verteilt über die Jahre, die sie halten
    („AfA“). Papierkram rechnet jedes Jahr den Teil aus und führt das Verzeichnis, das das Finanzamt verlangt (Anlage AVEÜR).</p>

  {#if e.anlage.buchungen.length}
    <div class="warnung" role="note">
      <b>Noch nicht erfasst:</b> Diese Buchungen zählen <b>nicht</b> in die Ausgaben ({euro(e.anlage.cent)}), solange sie nicht im Verzeichnis stehen.
      Waren es mehrere Teile mit je höchstens 800 €, buche sie lieber einzeln.
      <ul class="offen">
        {#each e.anlage.buchungen as x (x.lfdnr)}
          <li><span>Nr. {x.lfdnr} · {datumDE(x.datum)} · {x.text} · {euro(x.cent)}</span>
            <button class="knopf-2 klein-knopf" onclick={() => ausBuchung(x)} disabled={Boolean(bearbeiten)}
              aria-label="Buchung Nr. {x.lfdnr} ({x.text}) als Anlagegut erfassen">Erfassen</button></li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if e.gwg_pruefen.length}
    <div class="warnung" role="note">
      <b>Bitte prüfen:</b> Diese Technik hat mehr als 800 € gekostet. Liegt der Preis <b>ohne</b> Umsatzsteuer über 800 €, nimm sie ins Verzeichnis auf –
      sonst bleibt sie in Zeile 37.
      <ul class="offen">
        {#each e.gwg_pruefen as x (x.lfdnr)}
          <li><span>Nr. {x.lfdnr} · {datumDE(x.datum)} · {x.text} · {euro(x.cent)}</span>
            <button class="knopf-2 klein-knopf" onclick={() => ausBuchung(x)} disabled={Boolean(bearbeiten)}
              aria-label="Buchung Nr. {x.lfdnr} ({x.text}) als Anlagegut erfassen">Erfassen</button></li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if e.preis_anders.length}
    <div class="warnung" role="note">
      <b>Kaufpreis anders als in der Buchung:</b> Ist das so gewollt (z. B. Lieferung dazugerechnet), ist alles gut. Sonst den Kaufpreis mit „Ändern“ anpassen.
      Wichtig: Die Buchung selbst zählt nicht als Ausgabe – ist der Kaufpreis im Verzeichnis niedriger, wird der Unterschied nirgends abgesetzt.
      <ul class="offen">
        {#each e.preis_anders as x (x.lfdnr)}
          <li><span>{x.bezeichnung}: im Verzeichnis {euro(x.ak_cent)}, Buchung Nr. {x.lfdnr} {euro(Math.abs(x.cent))}</span></li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if bearbeiten && !bearbeiten.id}
    <AnlageFormular {bh} vorlage={bearbeiten.vorlage} {aendern} {appVersion} {fertig} />
  {/if}

  {#if an.gueter.length}
    <table>
      <caption class="sr">Geräte im Anlagenverzeichnis {jahr}</caption>
      <thead><tr><th scope="col">Gerät</th><th scope="col">Gekauft</th><th scope="col" class="betrag">Kaufpreis</th><th scope="col" class="betrag">Jahre</th>
        <th scope="col" class="betrag">AfA {jahr}</th><th scope="col" class="betrag">Restwert Ende {jahr}</th><th scope="col"><span class="sr">Ändern</span></th></tr></thead>
      <tbody>
        {#each an.gueter as { anlage: a, werte: w, buchung } (a.id)}
          <tr>
            <td>{a.bezeichnung}
              <small class="leise">{GRUPPEN[a.gruppe]?.titel} · {buchung ? `Buchung Nr. ${buchung}${buchung !== a.quelle_lfdnr ? ` (korrigiert, vorher Nr. ${a.quelle_lfdnr})` : ""}` : "ohne Buchung"}</small>
              {#if a.abgang}<small>{ABGANG_ARTEN[a.abgang.art]} am {datumDE(a.abgang.datum)}{#if w.abgang} – Restwert {euro(w.abgang)} in Zeile 39{/if}</small>{/if}</td>
            <td>{datumDE(a.anschaffung)}</td>
            <td class="betrag">{euro(a.ak_cent)}</td>
            <td class="betrag">{a.sofort ? "ganz" : a.nutzungsdauer}</td>
            <td class="betrag">{euro(w.afa)}</td>
            <td class="betrag">{euro(w.ende)}</td>
            <td><button class="knopf-2 klein-knopf" onclick={() => aendernOeffnen(a, buchung)} disabled={Boolean(bearbeiten)} aria-label="{a.bezeichnung} ändern oder als verkauft eintragen">Ändern</button></td>
          </tr>
          {#if bearbeiten?.id === a.id}
            <tr><td colspan="7"><AnlageFormular {bh} id={a.id} vorlage={bearbeiten.vorlage} {aendern} {appVersion} {fertig} /></td></tr>
          {/if}
        {/each}
      </tbody>
    </table>
  {:else if !e.anlage.buchungen.length}
    <p class="klein leise">Für {jahr} stehen keine Geräte im Verzeichnis.</p>
  {/if}

  {#if an.aufgehoben.length}
    <div class="warnung" role="note">
      <b>Buchung aufgehoben:</b> Zu diesen Anlagegütern wurde die Buchung storniert – sie zählen darum nicht mehr. Bitte löschen:
      <ul class="offen">
        {#each an.aufgehoben as a (a.id)}
          <li><span>{a.bezeichnung} (Buchung Nr. {a.quelle_lfdnr})</span>
            <button class="knopf-2 klein-knopf" onclick={() => aendernOeffnen(a)} disabled={Boolean(bearbeiten)} aria-label="{a.bezeichnung} öffnen, um es zu löschen">Öffnen</button></li>
          {#if bearbeiten?.id === a.id}<li class="breit"><AnlageFormular {bh} id={a.id} vorlage={bearbeiten.vorlage} {aendern} {appVersion} {fertig} /></li>{/if}
        {/each}
      </ul>
    </div>
  {/if}

  <div class="knoepfe">
    <button class="knopf-2 klein-knopf" onclick={vonHand} disabled={Boolean(bearbeiten)}>Gerät ohne Buchung nachtragen</button>
    <span class="klein leise" role="status">{meldung}</span>
  </div>
  <p class="klein leise">Papierkram setzt linear ab (jedes Jahr gleich viel, im Kaufjahr ab dem Kaufmonat). Nicht dabei: ein Auto im Betriebsvermögen,
    Sammelposten, degressive AfA, Sonderabschreibungen und Gebäude – dafür frag bitte deine Steuerberatung.</p>
</div>

<style>
  h3{margin:0 0 8px;font-size:var(--fs-lg)}
  .klein-titel{font-size:var(--fs-sm);font-weight:400}
  .karte{background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:14px 16px}
  .block{margin-bottom:14px;max-width:820px}
  .klein{font-size:var(--fs-sm);line-height:1.45;margin:0 0 10px}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:10px}
  .offen{margin:6px 0 0;padding-left:0;list-style:none}
  .offen li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:4px 0;border-top:1px solid var(--sig-warnung-rand)}
  .offen li.breit{display:block;color:var(--n-text)}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm);margin-bottom:10px}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  th{color:var(--n-muted);font-weight:600;font-size:var(--fs-xs)}
  td small{display:block;font-size:var(--fs-xs)}
  .betrag{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .knoepfe{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 10px}
  .klein-knopf{padding:4px 10px;font-size:var(--fs-xs);white-space:nowrap}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
