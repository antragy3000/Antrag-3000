<script>
  // Seite "Archiv": die ganze Buchhaltung als lesbaren Ordner auf einen
  // Datenträger schreiben (Spezifikation §5). Was hineinkommt, baut
  // archiv.js; geschrieben wird über den Rust-Teil (archiv.rs).
  //
  // Das Archiv enthält IMMER alles (alle Jahre, alle Belege). WARUM keine
  // Auswahl: Es ersetzt die Passwort-Rettung – ein halbes Archiv wäre eine
  // trügerische Sicherung.
  import * as tresor from "./tresor.js";
  import { archivName, archivErstellen, archivStatus } from "./archiv.js";
  import { uebersichtDok, buchungslisteDok, euerDok, euerJahre } from "./berichte.js";
  import { kettePruefen } from "./journal.js";
  import BelegAnsicht from "./BelegAnsicht.svelte";
  import { datumDE } from "./geld.js";
  import { untrack } from "svelte";

  // belegLesen(beleg) liefert die entschlüsselten Bytes eines Belegs.
  // einlesen(): öffnet das Fenster "Archiv einlesen" (App.svelte).
  let { bh, appVersion, aendern, belegLesen, einlesen } = $props();

  // Vorschlag: der Ort des letzten Archivs (nur als Anfangswert – beim
  // Wechsel der Buchhaltung baut App.svelte die Seite per {#key} neu auf).
  let ordner = $state(untrack(() => (bh.archive ?? []).at(-1)?.ort ?? ""));
  let arbeitet = $state(false);
  let stand = $state("");
  let fehler = $state("");
  let fertig = $state(null); // Pfad des gerade erstellten Archivs
  let ansicht = $state(null); // geöffneter Bericht zum Ansehen/Drucken

  let status = $derived(archivStatus(bh));
  // EÜR je Jahr (P8d): dieselben Jahre wie im Archiv; vorgewählt das neueste.
  const euerJahreListe = $derived(euerJahre(bh));
  let euerJahr = $state(untrack(() => euerJahre(bh).at(-1) ?? null));
  let bisher = $derived([...(bh.archive ?? [])].reverse());
  let anzahl = $derived({ buchungen: (bh.journal ?? []).length, belege: (bh.belege ?? []).length });

  async function waehlen() {
    fehler = "";
    try {
      const p = await tresor.archivOrdnerWaehlen();
      if (p) ordner = p;
    } catch (e) { fehler = e?.message ?? String(e); }
  }

  const warte = (ms) => new Promise((r) => setTimeout(r, ms));

  async function erstellen() {
    fehler = ""; fertig = null; arbeitet = true; stand = "Ordner anlegen …";
    const daten = bh; // Stand beim Klick
    const jetzt = new Date().toISOString();
    let name = "";   // Ordnername, sobald er angelegt ist
    let pfad = "";   // endgültiger Pfad, sobald das Archiv fertig ist
    let geschrieben = false;
    try {
      const [kennung, ziel] = await tresor.archivBeginnen(ordner, archivName(daten, jetzt));
      name = ziel.split(/[\\/]/).at(-1);
      const zusammenfassung = await archivErstellen(daten, {
        jetzt, appVersion, ordner: name,
        schreiben: (pfad, bytes) => tresor.archivDatei(kennung, pfad, bytes),
        belegLesen,
        pdf: tresor.pdfErzeugen,
        fortschritt: (m) => (stand = m),
      });
      stand = "Abschließen …";
      // Umbenennen kann kurz scheitern, wenn ein Virenschutz die neuen
      // Dateien gerade prüft – dann nach einer Pause noch einmal.
      geschrieben = true;
      for (let versuch = 1; ; versuch++) {
        try { pfad = await tresor.archivAbschliessen(kennung); break; }
        catch (e) { if (versuch >= 8) throw e; await warte(2000); }
      }
      fertig = pfad;
      // Erst jetzt in die Liste „Bisherige Archive“ (zählt für die Erinnerung).
      await aendern((alt) => ({ ...alt, archive: [...(alt.archive ?? []), { ...zusammenfassung, ort: ordner, pfad }] }));
    } catch (e) {
      const text = e?.message ?? String(e);
      // Die Meldung hängt davon ab, wie weit es gekommen ist.
      if (pfad) fehler = `Das Archiv ist fertig, konnte aber nicht in die Liste eingetragen werden (${text}). Die Erinnerung zählt deshalb noch das alte Datum.`;
      else if (geschrieben) fehler = `${text} – Alle Dateien sind geschrieben, nur das Umbenennen hat nicht geklappt. Benenne den Ordner „${name}.unvollstaendig“ selbst in „${name}“ um, oder erstelle das Archiv noch einmal.`;
      else if (name) fehler = `${text} – Das Archiv ist nicht fertig geworden. Den Ordner „${name}.unvollstaendig“ kannst du löschen.`;
      else fehler = text;
    } finally {
      arbeitet = false; stand = "";
    }
  }

  /** Bericht als PDF erzeugen und in der Vorschau öffnen (dort gibt es den Drucken-Knopf). */
  function bericht(art) {
    const daten = bh;
    const jetzt = new Date().toISOString();
    const j = euerJahr;
    ansicht = {
      name: art === "uebersicht" ? "Übersicht.pdf" : art === "euer" ? `EUER_${j}.pdf` : "Buchungsliste.pdf",
      laden: async () => tresor.pdfErzeugen(art === "uebersicht"
        ? uebersichtDok(daten, { jetzt, kette: await kettePruefen(daten.journal ?? []) })
        : art === "euer" ? euerDok(daten, j, { jetzt })
        : buchungslisteDok(daten, { jetzt })),
    };
  }
</script>

<h1>Archiv</h1>
<p class="leise unter">Deine Bücher als lesbare Dateien – zum Aufbewahren, für eine Prüfung und für einen neuen Computer.</p>

<div class="zeile">
  <section class="karte">
    <div class="warnung">
      <b>Warum das wichtig ist:</b> Papierkram ist mit deinem Passwort verschlüsselt. Vergisst du es, kann niemand
      die Daten wiederherstellen. Das Archiv ist deine Sicherung: Es ist <b>ohne Passwort lesbar</b>.
      Bewahre den Datenträger deshalb sicher auf, wie einen Aktenordner.
    </div>

    <div class="feld">
      <span class="titel">Speichern auf</span>
      <div class="ort">
        <span class:leer={!ordner} title={ordner}>{ordner || "noch kein Ordner gewählt"}</span>
        <button class="knopf-2" onclick={waehlen} disabled={arbeitet}>Ordner wählen …</button>
      </div>
      <p class="leise klein">Am besten ein USB-Stick oder eine externe Festplatte – nicht derselbe Computer.</p>
    </div>

    <p class="umfang">Ins Archiv kommt alles, aus allen Jahren:
      <b>{anzahl.buchungen === 1 ? "1 Buchung" : `${anzahl.buchungen} Buchungen`}</b> und
      <b>{anzahl.belege === 1 ? "1 Beleg" : `${anzahl.belege} Belege`}</b>.</p>

    {#if fehler}<div class="fehler">{fehler}</div>{/if}
    {#if fertig}
      <div class="erfolg">✓ Archiv erstellt: <span class="pfad">{fertig}</span><br />Du kannst den Ordner jetzt im Explorer öffnen und den Stick sicher wegräumen.</div>
    {/if}

    <button class="knopf breit" onclick={erstellen} disabled={arbeitet || !ordner}>
      {arbeitet ? stand || "Bitte warten …" : "Archiv jetzt erstellen"}
    </button>
    <p class="leise klein">Erinnerung, wenn das letzte Archiv älter als 30 Tage ist und seitdem etwas dazukam.</p>
  </section>

  <section class="karte">
    <h3>So sieht das Archiv aus</h3>
    <div class="baum">
      <div class="wurzel">📁 {archivName(bh, new Date().toISOString())}</div>
      <dl>
        <dt>LIESMICH.txt</dt><dd>was das ist und wie man es prüft</dd>
        <dt>Uebersicht.pdf</dt><dd>Zahlen je Jahr, zum Lesen und Ausdrucken</dd>
        <dt>Buchungen.pdf</dt><dd>alle Buchungen und Belege als Liste</dd>
        <dt>EUER_&lt;Jahr&gt;.pdf</dt><dd>Einnahmen-Überschuss-Rechnung je Jahr{euerJahreListe.length ? ` (${euerJahreListe.join(", ")})` : ""}</dd>
        <dt>📁 daten</dt><dd>Tabellen für Excel und für das Finanzamt</dd>
        <dt>📁 belege</dt><dd>alle Original-Belege</dd>
        <dt>pruefsummen.sha256</dt><dd>Prüfsumme jeder Datei</dd>
      </dl>
    </div>

    <h3 class="abstand">Ausdrucken</h3>
    <p class="leise klein">Zum Abheften auf Papier – zusätzlich zum Archiv. Im Vorschau-Fenster findest du oben den Drucker-Knopf.
      <b>Papier lässt sich nicht wieder einlesen</b>; dafür brauchst du den Archiv-Ordner.</p>
    <div class="knoepfe-zeile">
      <button class="knopf-2" onclick={() => bericht("uebersicht")}>Übersicht ansehen / drucken</button>
      <button class="knopf-2" onclick={() => bericht("liste")}>Buchungsliste ansehen / drucken</button>
    </div>
    {#if euerJahreListe.length}
      <div class="knoepfe-zeile">
        <label class="euer-jahr">EÜR für
          <select bind:value={euerJahr}>{#each euerJahreListe as j}<option value={j}>{j}</option>{/each}</select></label>
        <button class="knopf-2" onclick={() => bericht("euer")}>EÜR {euerJahr} ansehen / drucken</button>
      </div>
    {/if}
    <p class="leise klein">Belege druckst du einzeln: unter „Buchungen“ den Beleg öffnen.</p>

    <h3>Bisherige Archive</h3>
    {#if bisher.length}
      <table>
        <tbody>
          {#each bisher as a}
            <tr>
              <td>{datumDE(a.wann.slice(0, 10))}</td>
              <td>{a.bis_lfdnr ? `bis Nr. ${a.bis_lfdnr}` : "keine Buchungen"} · {a.belege} {a.belege === 1 ? "Beleg" : "Belege"}{a.eingelesen ? " · hieraus eingelesen" : ""}</td>
              <td class="pfad" title={a.pfad}>{a.pfad}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="leise">{status.faellig ? "Noch kein Archiv – erstelle jetzt das erste." : "Noch kein Archiv."}</p>
    {/if}

    <h3 class="abstand">Archiv einlesen</h3>
    <p class="leise klein">Neuer Computer oder Daten verloren? Aus einem Archiv wird wieder eine Buchhaltung – mit allen Buchungen und Belegen. Die vorhandenen bleiben unberührt.</p>
    <button class="knopf-2" onclick={einlesen}>Archiv einlesen …</button>
  </section>
</div>

{#if ansicht}<BelegAnsicht {...ansicht} schliessen={() => (ansicht = null)} />{/if}

<style>
  h1{font-size:var(--fs-xl);margin:0 0 4px}
  .unter{margin:0 0 16px}
  .zeile{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}
  .karte{flex:1;min-width:320px;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius-gross);padding:16px 18px}
  h3{font-size:var(--fs-md, 1rem);margin:0 0 8px}
  .abstand{margin-top:18px}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:14px}
  .ort{display:flex;gap:8px;align-items:center}
  .ort span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:1px solid var(--n-rand);border-radius:var(--radius);padding:9px 10px;background:var(--n-flaeche-2)}
  .ort span.leer{color:var(--n-muted)}
  .klein{font-size:var(--fs-xs);margin:6px 0 0}
  .umfang{font-size:var(--fs-sm);margin:0 0 12px}
  .breit{width:100%}
  .knoepfe-zeile{display:flex;gap:8px;flex-wrap:wrap}
  .knoepfe-zeile + .knoepfe-zeile{margin-top:8px}
  .euer-jahr{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm);color:var(--n-text-2)}
  .euer-jahr select{width:auto}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);margin-bottom:12px;line-height:1.45}
  .pfad{font-family:ui-monospace,monospace;font-size:var(--fs-xs);word-break:break-all}
  .baum{background:var(--n-flaeche-2);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm)}
  .wurzel{font-family:ui-monospace,monospace;font-size:var(--fs-xs);word-break:break-all;margin-bottom:6px}
  dl{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin:0 0 0 18px}
  dt{font-family:ui-monospace,monospace;font-size:var(--fs-xs);white-space:nowrap}
  dd{margin:0;color:var(--n-muted)}
  table{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
  td{padding:6px 4px;border-bottom:1px solid var(--n-rand);vertical-align:top}
  td.pfad{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--n-muted)}
</style>
