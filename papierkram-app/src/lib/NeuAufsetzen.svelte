<script>
  // Fenster "Passwort vergessen?": Buchhaltungen neu aufsetzen
  // (Spezifikation §5 und CLAUDE.md, Grundprinzip 3).
  //
  // Ohne Passwort kann niemand die Daten öffnen – das ist Absicht. Der einzige
  // Weg zurück ist das Archiv. Deshalb: deutlich warnen und ausdrücklich
  // bestätigen lassen. WARUM immer bestätigen: Solange alles verschlossen
  // ist, kann Papierkram nicht wissen, wie alt das letzte Archiv ist (das
  // steht verschlüsselt in der Buchhaltung).
  //
  // Nichts wird gelöscht: Die Tresor-Dateien werden nur beiseitegelegt
  // (alt-<Datum>-<Kennung>.enc). Fällt das Passwort doch wieder ein, lassen
  // sie sich von Hand zurückholen.
  //
  // modus "alle":      vom Sperrbildschirm – betrifft ALLE Buchhaltungen.
  // modus "gesperrte": aus der offenen App – nur die noch verschlossenen.
  import * as tresor from "./tresor.js";
  import { alsDialog } from "../../../src/lib/dialog.js";
  import { heute } from "./geld.js";

  let { modus = "alle", gesperrteIds = [], anzahl = 0, offeneNamen = [], fertig, abbrechen } = $props();

  const WORT = "neu aufsetzen";
  let verstanden = $state(false);
  let eingabe = $state("");
  let arbeitet = $state(false);
  let fehler = $state("");
  let bereit = $derived(verstanden && eingabe.trim().toLowerCase() === WORT && !arbeitet);

  async function los(e) {
    e.preventDefault();
    if (!bereit) return;
    fehler = ""; arbeitet = true;
    try {
      const datum = heute();
      if (modus === "alle") await tresor.neuAufsetzen(datum);
      else for (const id of gesperrteIds) await tresor.gesperrteNeuAufsetzen(id, datum);
      fertig();
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

<div class="schleier">
  <form class="fenster" onsubmit={los} use:alsDialog={{ schliessen: arbeitet ? null : abbrechen }}>
    <h2>Passwort vergessen?</h2>
    <p>Ohne Passwort kann niemand deine Buchhaltung öffnen – auch Papierkram nicht. Das ist Absicht: So bleiben deine Daten geschützt.</p>

    <div class="schritte">
      <b>So kommst du wieder an deine Bücher:</b>
      <ol>
        <li>Hier neu aufsetzen.</li>
        <li>Danach „Archiv einlesen“ mit deinem <b>neuesten Archiv</b> (z. B. vom USB-Stick). Dann ist alles bis zum Datum dieses Archivs wieder da.</li>
      </ol>
    </div>

    <div class="warnung">
      <b>Was nach deinem letzten Archiv dazukam, ist danach nicht mehr in Papierkram.</b>
      Prüfe vorher, von wann dein neuestes Archiv ist – das Datum steht im Ordnernamen
      (<code>…_Stand-2026-11-23_…</code>). Ohne Archiv fängst du ganz von vorn an.
    </div>

    {#if modus === "alle"}
      <p class="betroffen">{#if anzahl === 1}Betroffen ist <b>die Buchhaltung auf diesem Computer</b>.{:else}Betroffen sind <b>alle {anzahl} Buchhaltungen auf diesem Computer</b> – auch die mit einem anderen Passwort.{/if}</p>
    {:else}
      <p class="betroffen">Betroffen {anzahl === 1 ? "ist nur die verschlossene Buchhaltung" : `sind nur die ${anzahl} verschlossenen Buchhaltungen`}.
        Offen und unverändert bleiben: {offeneNamen.map((n) => `„${n}“`).join(", ")}.</p>
    {/if}
    <p class="leise klein">Gelöscht wird nichts: Die verschlüsselten Dateien werden nur beiseitegelegt. Fällt dir das Passwort doch wieder ein, lassen sie sich von Hand zurückholen.</p>

    <label class="haken"><input type="checkbox" bind:checked={verstanden} /> Ich habe verstanden: Was nach meinem letzten Archiv dazukam, ist danach weg.</label>
    <div class="feld"><label for="na-wort">Zur Sicherheit tippe: <b>{WORT}</b></label><input id="na-wort" bind:value={eingabe} autocomplete="off" /></div>

    {#if fehler}<div class="fehler">{fehler}</div>{/if}
    <div class="knoepfe">
      <button type="button" class="knopf-2" onclick={abbrechen} disabled={arbeitet}>Abbrechen</button>
      <button class="knopf gefahr" disabled={!bereit}>{arbeitet ? "Bitte warten …" : "Neu aufsetzen"}</button>
    </div>
  </form>
</div>

<style>
  p{margin:0 0 10px;line-height:1.45}
  .klein{font-size:var(--fs-sm)}
  .schritte{background:var(--n-flaeche-2);border-radius:var(--radius);padding:10px 12px;margin-bottom:12px;font-size:var(--fs-sm);line-height:1.45}
  .schritte ol{margin:6px 0 0 18px;padding:0}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:12px}
  code{font-size:var(--fs-xs)}
  .betroffen{font-size:var(--fs-sm)}
  .haken{display:flex;gap:8px;align-items:flex-start;font-size:var(--fs-sm);margin:4px 0 12px;cursor:pointer;line-height:1.4}
  .haken input{margin-top:3px}
  .gefahr:not(:disabled){background:var(--sig-gefahr);border-color:var(--sig-gefahr)}
</style>
