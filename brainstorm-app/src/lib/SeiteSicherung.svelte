<script>
  // Seite „Sicherung“: Organisation(en) samt Bildern auf einen USB-Stick oder in
  // einen Ordner sichern und wieder einlesen. Gleiche Bedienung wie in Dispo 3000.
  import * as tresor from "./tresor.js";

  // sichernVorher(): wartet, bis alles gespeichert ist; wirft sonst
  let { org, eintraege, sichernVorher, einlesen } = $props();

  let umfang = $state("diese"); // "diese" | "alle"
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");
  let mehrere = $derived(eintraege.length > 1);

  async function sichern() {
    fehler = meldung = "";
    arbeitet = true;
    try {
      await sichernVorher();
      if (umfang === "alle" && mehrere) {
        const dateien = await tresor.sicherungAlleSpeichern(org.id, Object.fromEntries(eintraege.map((e) => [e.id, e.name])));
        if (dateien) meldung = `Gesichert: ${dateien.length} Dateien (${dateien.join(", ")}).`;
      } else {
        const pfad = await tresor.sicherungSpeichern(org.id, org.name);
        if (pfad) meldung = `Gesichert: ${pfad}`;
      }
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

<div class="kopf"><h1 tabindex="-1">Sicherung</h1></div>
<div class="scroll">
  <p>Eine Sicherung ist eine Datei mit allen Projekten und Bildern. Leg sie auf einen USB-Stick oder eine andere Festplatte, nicht nur auf diesen Computer.</p>
  <p class="hinweis">
    <b>Wobei hilft sie?</b> Bei einem neuen oder kaputten Computer, oder wenn du etwas versehentlich gelöscht hast.
    {#if org.schutz}Sie hat dasselbe Passwort wie „{org.name}“. Ist das Passwort vergessen, hilft sie nicht.
    {:else}„{org.name}“ hat kein Passwort. Wer die Datei bekommt, kann sie also öffnen.{/if}
  </p>

  <section aria-labelledby="si-machen">
    <h2 id="si-machen">Sicherung speichern</h2>
    {#if mehrere}
      <fieldset class="feld">
        <legend>Was soll gesichert werden?</legend>
        <label class="haken"><input type="radio" name="si-umfang" value="diese" bind:group={umfang} /> Nur „{org.name}“, eine Datei</label>
        <label class="haken"><input type="radio" name="si-umfang" value="alle" bind:group={umfang} /> Alle {eintraege.length} Organisationen auf diesem Computer, je eine Datei in einen Ordner</label>
      </fieldset>
    {/if}
    <button class="knopf" onclick={sichern} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Sicherung speichern …"}</button>
    <div aria-live="polite">{#if meldung}<p class="erfolg">{meldung}</p>{/if}</div>
    {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
  </section>

  <section aria-labelledby="si-lesen">
    <h2 id="si-lesen">Sicherung einlesen</h2>
    <p>Die Sicherung kommt als eigene Organisation dazu. Gibt es sie schon, kannst du die bisherige ersetzen. Sie wird dann beiseitegelegt, nicht gelöscht.</p>
    <button class="knopf-2" onclick={einlesen}>Sicherung einlesen …</button>
  </section>
</div>

<style>
  .kopf{flex:none;background:#fff;border-bottom:1px solid var(--n-rand);padding:16px 20px;min-height:67px;display:flex;align-items:center}
  h1{font-size:var(--fs-xl);margin:0}
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  .scroll{flex:1;min-height:0;overflow:auto;padding:20px}
  .scroll > *{max-width:680px}
  p{margin:0 0 12px;line-height:1.5}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;overflow-wrap:anywhere}
  .fehler{margin-top:12px}
</style>
