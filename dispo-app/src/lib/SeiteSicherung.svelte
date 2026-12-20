<script>
  // Seite "Sicherung": Organisation(en) auf einen USB-Stick o. Ä. sichern und
  // eine Sicherung wieder einlesen.
  //
  // Die Sicherung ist eine Kopie der verschlüsselten Tresor-Datei – ohne
  // Passwort wertlos, darum darf sie auch in einem Cloud-Ordner liegen. Sie hilft
  // bei neuem/kaputtem Computer, NICHT bei vergessenem Passwort.
  import * as tresor from "./tresor.js";

  // gesichert(ids): merkt das Datum für die Anzeige unten in der Seitenleiste.
  let { org, eintraege, warten, einlesen, gesichert = () => {} } = $props();

  let umfang = $state("diese"); // "diese" | "alle"
  let arbeitet = $state(false);
  let meldung = $state("");
  let fehler = $state("");
  let mehrere = $derived(eintraege.length > 1);

  async function sichern() {
    fehler = meldung = "";
    arbeitet = true;
    try {
      await warten(); // laufende Speichervorgänge zuerst abschließen
      if (umfang === "alle" && mehrere) {
        const namen = Object.fromEntries(eintraege.map((e) => [e.id, e.name]));
        const dateien = await tresor.sicherungAlleSpeichern(org.id, namen);
        if (dateien) {
          meldung = `Gesichert: ${dateien.length} Dateien (${dateien.join(", ")}).`;
          gesichert(eintraege.map((e) => e.id));
        }
      } else {
        const pfad = await tresor.sicherungSpeichern(org.id, org.name);
        if (pfad) {
          meldung = `Gesichert: ${pfad}`;
          gesichert([org.id]);
        }
      }
    } catch (e) {
      fehler = e?.message ?? String(e);
    } finally {
      arbeitet = false;
    }
  }
</script>

<h1 tabindex="-1">Sicherung</h1>
<p class="text">Eine Sicherung ist eine Kopie deiner verschlüsselten Planung – zum Beispiel auf einem USB-Stick. Sie ist mit demselben Passwort geschützt und ohne es wertlos.</p>
<div class="hinweis text">
  <b>Wobei hilft sie?</b> Bei einem neuen oder kaputten Computer, einer beschädigten Datei oder einer versehentlich entfernten Organisation.
  Bei einem <b>vergessenen Passwort</b> hilft sie nicht.
</div>

<section aria-labelledby="si-machen">
  <h2 id="si-machen">Sicherung speichern</h2>
  {#if mehrere}
    <fieldset class="feld">
      <legend>Was soll gesichert werden?</legend>
      <div class="spalte">
        <label class="haken"><input type="radio" name="si-umfang" value="diese" bind:group={umfang} /> Nur „{org.name}“ – eine Datei</label>
        <label class="haken"><input type="radio" name="si-umfang" value="alle" bind:group={umfang} /> Alle {eintraege.length} Organisationen auf diesem Computer – je eine Datei in einen Ordner, jede mit ihrem eigenen Passwort</label>
      </div>
    </fieldset>
  {/if}
  <button class="knopf" onclick={sichern} disabled={arbeitet}>{arbeitet ? "Bitte warten …" : "Sicherung speichern …"}</button>
  <div aria-live="polite">
    {#if meldung}<p class="erfolg">{meldung}</p>{/if}
  </div>
  {#if fehler}<div class="fehler" role="alert">{fehler}</div>{/if}
</section>

<section aria-labelledby="si-lesen">
  <h2 id="si-lesen">Sicherung einlesen</h2>
  <p class="text leise">Die Sicherung kommt als eigene Organisation dazu. Gibt es sie schon, kannst du die bisherige ersetzen – sie wird dann beiseitegelegt, nicht gelöscht.</p>
  <button class="knopf-2" onclick={einlesen}>Sicherung einlesen …</button>
</section>

<style>
  h1{font-size:var(--fs-xl);margin:0 0 10px}
  h2{font-size:var(--fs-md);margin:26px 0 10px}
  .text{max-width:680px;line-height:1.5}
  .spalte{display:flex;flex-direction:column;gap:2px}
  .erfolg{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:8px 10px;font-size:var(--fs-sm);margin:12px 0 0;max-width:680px;overflow-wrap:anywhere}
  .fehler{margin-top:12px;max-width:680px}
</style>
