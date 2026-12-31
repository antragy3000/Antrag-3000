<script>
  // Fenster "Passwort vergessen?" (CLAUDE.md, Grundprinzip 3).
  //
  // Ohne Passwort kann niemand die Daten öffnen – das ist Absicht. Darum
  // deutlich warnen und ausdrücklich bestätigen lassen (Haken + Wort tippen).
  //
  // Gelöscht wird nichts: Die Tresor-Dateien werden nur beiseitegelegt
  // (alt-<Datum>-<Kennung>.enc). Fällt das Passwort doch wieder ein, lassen
  // sie sich von Hand zurückholen.
  //
  // Eine Sicherung (D1b) hilft hier NICHT: Sie ist mit demselben Passwort
  // verschlüsselt. Nach dem Neu-Aufsetzen fängt man leer an – das sagt der
  // Text ehrlich.
  //
  // Zwei Fälle:
  //  - ohne `ziel` (vom Sperrbildschirm): ALLE Organisationen auf diesem
  //    Computer werden beiseitegelegt – auch die mit eigenem Passwort, denn
  //    welche zu welchem Passwort gehört, weiß die App ohne Passwort nicht.
  //  - mit `ziel` (eine gesperrte Organisation, die anderen sind offen): nur
  //    diese eine.
  import * as tresor from "./tresor.js";
  import { alsDialog } from "../../../src/lib/dialog.js";

  let { fertig, abbrechen, ziel = null, anzahl = 1 } = $props();

  const WORT = "neu aufsetzen";
  let verstanden = $state(false);
  let eingabe = $state("");
  let arbeitet = $state(false);
  let fehler = $state("");
  let bereit = $derived(verstanden && eingabe.trim().toLowerCase() === WORT && !arbeitet);


  async function los(e) {
    e.preventDefault();
    if (!bereit) return;
    fehler = "";
    arbeitet = true;
    try {
      if (ziel) await tresor.gesperrteNeuAufsetzen(ziel.id, tresor.heute());
      else await tresor.neuAufsetzen(tresor.heute());
      fertig();
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

<div class="schleier">
  <form class="fenster" use:alsDialog={{ schliessen: arbeitet ? null : abbrechen }} onsubmit={los}>
    <h2>{ziel ? `Passwort von „${ziel.name}“ vergessen?` : "Passwort vergessen?"}</h2>
    <p>Ohne Passwort kann niemand {ziel ? "diese Organisation" : "deine Planung"} öffnen – auch Dispo 3000 nicht. Das ist Absicht: So bleiben Honorare, Kontakte und Verträge geschützt.</p>

    <div class="warnung">
      {#if ziel}
        <b>Neu aufsetzen heißt: „{ziel.name}“ fängt leer an.</b>
        Nur diese Organisation ist betroffen, deine anderen bleiben, wie sie sind.
      {:else if anzahl > 1}
        <b>Neu aufsetzen heißt: Du fängst leer an – mit allen {anzahl} Organisationen auf diesem Computer.</b>
        Auch die mit einem eigenen Passwort sind betroffen. Weißt du dein Passwort für eine davon noch, öffne sie lieber damit und setze die andere dort einzeln neu auf.
      {:else}
        <b>Neu aufsetzen heißt: Du fängst leer an.</b>
      {/if}
      Eine Sicherung hilft hier leider nicht: Sie ist mit demselben Passwort verschlüsselt. Was eingetragen war, ist danach nicht mehr in der App.
    </div>
    <p class="leise klein">Gelöscht wird nichts: Die verschlüsselten Dateien werden nur beiseitegelegt. Fällt dir das Passwort doch wieder ein, lassen sie sich von Hand zurückholen.</p>

    <label class="haken"><input type="checkbox" bind:checked={verstanden} /> Ich habe verstanden: {ziel ? `Die Einträge von „${ziel.name}“ sind` : "Meine bisherigen Einträge sind"} danach nicht mehr in Dispo 3000.</label>
    <div class="feld"><label for="na-wort">Zur Sicherheit tippe: <b>{WORT}</b></label><input id="na-wort" bind:value={eingabe} autocomplete="off" /></div>

    {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
    <div class="knoepfe">
      <button type="button" class="knopf-2" onclick={abbrechen} disabled={arbeitet}>Abbrechen</button>
      <button class="knopf gefahr" disabled={!bereit}>{arbeitet ? "Bitte warten …" : "Neu aufsetzen"}</button>
    </div>
  </form>
</div>

<style>
  p{margin:0 0 10px;line-height:1.45}
  .klein{font-size:var(--fs-sm)}
  .warnung{background:var(--sig-warnung-bg);border:1px solid var(--sig-warnung-rand);color:var(--sig-warnung-text);border-radius:var(--radius);padding:10px 12px;font-size:var(--fs-sm);line-height:1.45;margin-bottom:12px}
  .haken{display:flex;gap:8px;align-items:flex-start;font-size:var(--fs-sm);margin:4px 0 12px;cursor:pointer;line-height:1.4}
  .haken input{margin-top:3px}
  .gefahr:not(:disabled){background:var(--sig-gefahr-text);border-color:var(--sig-gefahr-text)}
</style>
