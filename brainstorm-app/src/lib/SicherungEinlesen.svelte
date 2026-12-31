<script>
  // Fenster „Sicherung einlesen“, zwei Schritte:
  //  1. Prüfen: Rust öffnet alles probeweise und schreibt nichts. Hat die
  //     Sicherung kein Passwort, geschieht das gleich beim Öffnen des Fensters.
  //  2. Einlesen: daraus wird eine NEUE Organisation. Gibt es den Namen schon,
  //     kommt sie mit Zusatz „(Sicherung …)“ dazu oder ersetzt die bisherige
  //     (die wird beiseitegelegt; das erledigt `fertig`).
  // Auf dem Sperrbildschirm gibt es kein Ersetzen: Dafür müsste die bisherige
  // offen sein.
  import { onMount, tick } from "svelte";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import * as tresor from "./tresor.js";
  import { nameFuerSicherung } from "./organisationen.js";

  let { pfad, vorhandene, ersetzenErlaubt = false, fertig, schliessen } = $props();

  let schritt = $state("laden"); // laden | passwort | gefunden | kaputt
  let pw = $state("");
  let pwFeld = $state(null);
  let schutz = $state(true);
  let daten = $state.raw(null);
  let bilder = $state(0);
  let fehlend = $state(0);
  let art = $state("dazu"); // "dazu" | "ersetzen"
  let problem = $state("");

  const dateiname = $derived(pfad.split(/[\\/]/).pop());
  const gleich = (a, b) => a.toLocaleLowerCase("de") === b.toLocaleLowerCase("de");
  let gleichnamig = $derived(daten ? (vorhandene.find((e) => gleich(e.name, daten.name)) ?? null) : null);
  let neuerName = $derived(daten ? nameFuerSicherung(daten.name, vorhandene, new Date().toLocaleDateString("de-DE")) : "");
  const zahl = (n, eins, mehr) => (n === 1 ? `1 ${eins}` : `${n} ${mehr}`);

  function uebernehmen(r) {
    ({ daten, bilder, fehlend, schutz } = r);
    schritt = "gefunden";
  }

  onMount(async () => {
    try {
      const r = await tresor.sicherungLesen(pfad, "");
      if (r) uebernehmen(r);
      else {
        schritt = "passwort";
        await tick();
        pwFeld?.focus();
      }
    } catch (e) {
      problem = e?.message ?? String(e);
      schritt = "kaputt";
    }
  });

  async function weiter() {
    if (schritt === "kaputt") return schliessen();
    if (schritt === "passwort") {
      if (!pw) throw new Error("Bitte gib das Passwort der Sicherung ein.");
      const r = await tresor.sicherungLesen(pfad, pw);
      if (!r) {
        pw = "";
        throw new Error("Das Passwort passt nicht zu dieser Sicherung. Achte auf Groß- und Kleinschreibung.");
      }
      return uebernehmen(r);
    }
    if (schritt !== "gefunden") return;
    const ersetzt = art === "ersetzen" && ersetzenErlaubt ? gleichnamig : null;
    const neu = await tresor.sicherungEinlesen(pfad, pw, { ...daten, name: ersetzt ? daten.name : neuerName });
    pw = "";
    await fertig(neu, ersetzt);
  }
</script>

<Dialog titel="Sicherung einlesen" knopf={schritt === "gefunden" ? "Einlesen" : schritt === "kaputt" ? "Schließen" : "Prüfen"} ohneAbbrechen={schritt === "kaputt"} speichern={weiter} {schliessen}>
  <p class="leise klein datei">Datei: {dateiname}</p>
  {#if schritt === "laden"}
    <p role="status">Die Sicherung wird geprüft …</p>
  {:else if schritt === "kaputt"}
    <div class="fehler" role="alert">{problem}</div>
  {:else if schritt === "passwort"}
    <div class="feld">
      <label for="se-pw">Passwort, mit dem die Sicherung gemacht wurde</label>
      <input id="se-pw" type="password" bind:this={pwFeld} bind:value={pw} autocomplete="current-password" />
    </div>
    <p class="leise klein">Die Sicherung wird jetzt nur geprüft, noch nicht eingelesen.</p>
  {:else}
    <div class="inhalt" role="status">
      <b>{daten.name}</b><br />
      {zahl(daten.projekte.length, "Projekt", "Projekte")}, {zahl(bilder, "Bild", "Bilder")}. Alles lässt sich lesen.
    </div>
    {#if fehlend}<p class="hinweis">{zahl(fehlend, "Bild fehlt", "Bilder fehlen")} in dieser Sicherung. Auf der Tafel steht dort „Bild fehlt“.</p>{/if}
    {#if gleichnamig && ersetzenErlaubt}
      <fieldset class="feld">
        <legend>„{gleichnamig.name}“ gibt es schon auf diesem Computer</legend>
        <label class="haken"><input type="radio" name="se-art" value="dazu" bind:group={art} /> Zusätzlich anlegen als „{neuerName}“</label>
        <label class="haken"><input type="radio" name="se-art" value="ersetzen" bind:group={art} /> Die bisherige ersetzen. Sie wird beiseitegelegt, nicht gelöscht.</label>
      </fieldset>
    {:else if gleichnamig}
      <p class="hinweis">„{gleichnamig.name}“ gibt es schon. Die Sicherung kommt zusätzlich dazu, als „{neuerName}“.</p>
    {/if}
    <p class="leise klein">{schutz ? "Sie hat danach dasselbe Passwort wie die Sicherung." : "Sie hat danach kein Passwort, wie die Sicherung."}</p>
  {/if}
</Dialog>

<style>
  .datei{overflow-wrap:anywhere}
  .inhalt{background:var(--n-flaeche-2);border-radius:var(--radius);padding:10px 12px;margin-bottom:12px;font-size:var(--fs-sm)}
  p{margin:0 0 12px}
</style>
