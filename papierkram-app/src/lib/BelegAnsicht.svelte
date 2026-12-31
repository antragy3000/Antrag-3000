<script>
  // Großes Fenster zum Ansehen eines Belegs: PDF, Foto oder E-Rechnung.
  //
  // `laden()` liefert die Bytes – bei gespeicherten Belegen entschlüsselt aus
  // der Datei, bei noch nicht gebuchten direkt aus dem Speicher.
  // Ist `pruefsumme` gesetzt, wird nachgerechnet, ob die Datei noch genau
  // dieselbe ist wie beim Ablegen.
  //
  // Sicherheit: Angezeigt wird nur, was an den Bytes sicher als PDF, Bild
  // oder XML erkannt wurde. XML wird nie als Seite geöffnet, sondern nur als
  // Text gelesen. HTML oder SVG werden nie angezeigt.
  import { onDestroy } from "svelte";
  import { sha256Hex, belegArt, groesse } from "./belege.js";
  import { erechnungAusText, pdfXmlFinden } from "./erechnung.js";
  import ERechnungAnsicht from "./ERechnungAnsicht.svelte";

  let { name, laden, pruefsumme = null, schliessen } = $props();

  let stand = $state("laedt"); // laedt | fertig | fehler
  let fehler = $state("");
  let art = $state("datei");
  let url = $state("");
  let rechnung = $state(null);
  let xmlText = $state("");
  let echt = $state(null); // true/false/null (nicht geprüft)
  let zeigen = $state("rechnung"); // bei ZUGFeRD: "rechnung" | "pdf"
  let bytesGroesse = $state(0);

  (async () => {
    try {
      const bytes = await laden();
      bytesGroesse = bytes.length;
      if (pruefsumme) echt = (await sha256Hex(bytes)) === pruefsumme;
      const a = belegArt(bytes, name);
      art = a.art;
      if (a.art === "pdf" || a.art === "bild") url = URL.createObjectURL(new Blob([bytes], { type: a.typ }));
      try {
        if (a.art === "xml") {
          xmlText = new TextDecoder("utf-8").decode(bytes);
          rechnung = erechnungAusText(xmlText);
        } else if (a.art === "pdf") {
          const xml = await pdfXmlFinden(bytes);
          if (xml) rechnung = erechnungAusText(xml);
        }
      } catch { rechnung = null; } // Lesen ist nur eine Hilfe – nie ein Fehler
      stand = "fertig";
    } catch (e) {
      fehler = e?.message ?? String(e);
      stand = "fehler";
    }
  })();

  onDestroy(() => { if (url) URL.revokeObjectURL(url); });

  function taste(e) { if (e.key === "Escape") { e.stopPropagation(); schliessen(); } }
</script>

<svelte:window onkeydown={taste} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="schleier" onclick={(e) => e.target === e.currentTarget && schliessen()}>
  <div class="fenster gross" role="dialog" aria-modal="true" aria-label="Beleg {name}">
    <div class="kopf">
      <div class="titel">
        <b>{name}</b>
        <span class="leise">{bytesGroesse ? groesse(bytesGroesse) : ""}</span>
        {#if echt === true}<span class="chip ok" title="Die Datei ist Byte für Byte dieselbe wie beim Ablegen (SHA-256).">✓ unverändert</span>
        {:else if echt === false}<span class="chip gefahr">⚠ Prüfsumme stimmt nicht</span>{/if}
        {#if pruefsumme}<span class="hash" title="Prüfsumme (SHA-256) beim Ablegen: {pruefsumme}">Prüfsumme {pruefsumme.slice(0, 8)}…{pruefsumme.slice(-6)}</span>{/if}
      </div>
      {#if rechnung && art === "pdf"}
        <div class="umschalter">
          <button class:an={zeigen === "rechnung"} onclick={() => (zeigen = "rechnung")}>Rechnung lesbar</button>
          <button class:an={zeigen === "pdf"} onclick={() => (zeigen = "pdf")}>PDF</button>
        </div>
      {/if}
      <button class="knopf-2 zu" onclick={schliessen} aria-label="Schließen">Schließen</button>
    </div>

    {#if echt === false}
      <div class="fehler">Diese Datei ist nicht mehr genau dieselbe wie beim Ablegen. Bitte nichts weiter damit tun und dir Hilfe holen.</div>
    {/if}

    <div class="inhalt">
      {#if stand === "laedt"}
        <p class="leise">Wird geöffnet …</p>
      {:else if stand === "fehler"}
        <div class="fehler">{fehler}</div>
      {:else if rechnung && (art === "xml" || zeigen === "rechnung")}
        <ERechnungAnsicht r={rechnung} />
        {#if art === "xml"}
          <details><summary>Original-XML anzeigen</summary><pre>{xmlText}</pre></details>
        {/if}
      {:else if art === "pdf"}
        <!-- Kein "sandbox": Damit würde die eingebaute PDF-Anzeige blockiert.
             Die Blob-Adresse hat den Typ application/pdf und wird darum nur
             vom PDF-Betrachter dargestellt, nie als Webseite. -->
        <iframe src={url} title={name}></iframe>
      {:else if art === "bild"}
        <img src={url} alt={name} />
      {:else if art === "xml"}
        <p class="leise">Diese XML-Datei ist keine E-Rechnung, die Papierkram lesen kann. Sie ist trotzdem sicher gespeichert.</p>
        <pre>{xmlText}</pre>
      {:else}
        <p class="leise">Für diese Dateiart gibt es keine Vorschau. Sie ist trotzdem sicher gespeichert.</p>
      {/if}
    </div>
  </div>
</div>

<style>
  .gross{max-width:min(1000px,calc(100vw - 40px));height:calc(100vh - 40px);display:flex;flex-direction:column;padding:14px 16px}
  .kopf{display:flex;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap}
  .titel{display:flex;align-items:center;gap:8px;flex:1;min-width:0;flex-wrap:wrap}
  .titel b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:420px}
  .zu{padding:6px 12px}
  .hash{font-family:ui-monospace,monospace;font-size:var(--fs-xs);color:var(--n-muted)}
  .umschalter{display:inline-flex;border:1px solid var(--n-rand);border-radius:var(--radius);overflow:hidden}
  .umschalter button{background:#fff;border:0;padding:5px 12px;font:inherit;font-size:var(--fs-sm);cursor:pointer;color:var(--n-text-2)}
  .umschalter button+button{border-left:1px solid var(--n-rand)}
  .umschalter button.an{background:var(--marke-violett-tint);color:var(--marke-violett-dunkel);font-weight:600}
  .inhalt{flex:1;min-height:0;overflow:auto;border:1px solid var(--n-rand);border-radius:var(--radius);padding:14px;background:#fff}
  iframe{width:100%;height:100%;border:0;display:block;min-height:400px}
  img{max-width:100%;display:block;margin:0 auto}
  pre{white-space:pre-wrap;word-break:break-all;font-size:var(--fs-xs);background:var(--n-flaeche-2);padding:10px;border-radius:var(--radius);max-height:60vh;overflow:auto}
  details{margin-top:12px}
  summary{cursor:pointer;color:var(--marke-violett-dunkel);font-size:var(--fs-sm)}
  .chip{display:inline-block;border-radius:999px;padding:1px 8px;font-size:var(--fs-xs)}
  .chip.ok{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text)}
  .chip.gefahr{background:var(--sig-gefahr-bg);color:var(--sig-gefahr-text);border:1px solid var(--sig-gefahr-rand)}
</style>
