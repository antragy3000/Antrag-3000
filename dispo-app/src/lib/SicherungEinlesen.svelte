<script>
  // Fenster "Sicherung einlesen" – in zwei Schritten:
  //  1. Passwort der Sicherung eingeben -> Rust öffnet und prüft sie
  //     (schreibt nichts). Danach steht hier, was drin ist.
  //  2. "Einlesen" legt daraus eine NEUE Organisation an. Gibt es den Namen
  //     schon, wird sie entweder mit Zusatz „(Sicherung …)“ dazugelegt oder –
  //     nur in der offenen App – ersetzt die bisherige. Die bisherige wird dabei
  //     beiseitegelegt, nicht gelöscht (das erledigt `fertig`).
  //
  // Auf dem Sperrbildschirm gibt es kein Ersetzen: Dafür müsste die bisherige
  // offen sein (sonst kann niemand prüfen, dass man sie loswerden darf).
  import Dialog from "./Dialog.svelte";
  import * as tresor from "./tresor.js";
  import { datumDeutsch } from "./bestand.js";
  import { nameFuerSicherung } from "./organisationen.js";
  import { ohneWunsch } from "./teamWunsch.js";

  let { pfad, vorhandene, ersetzenErlaubt = false, fertig, schliessen } = $props();

  let pw = $state("");
  let daten = $state(null); // nach Schritt 1: geprüfte Daten
  let art = $state("dazu"); // "dazu" | "ersetzen"

  const dateiname = $derived(pfad.split(/[\\/]/).pop());
  const gleich = (a, b) => a.toLocaleLowerCase("de") === b.toLocaleLowerCase("de");
  let gleichnamig = $derived(daten ? (vorhandene.find((e) => gleich(e.name, daten.name)) ?? null) : null);
  let neuerName = $derived(daten ? nameFuerSicherung(daten.name, vorhandene, datumDeutsch(tresor.heute())) : "");
  const zahl = (l, eins, mehr) => `${l.length} ${l.length === 1 ? eins : mehr}`;

  async function speichern() {
    if (!daten) {
      if (!pw) throw new Error("Bitte gib das Passwort der Sicherung ein.");
      try {
        daten = await tresor.sicherungLesen(pfad, pw);
      } catch (e) {
        pw = "";
        throw e;
      }
      return;
    }
    const ersetzt = art === "ersetzen" && ersetzenErlaubt ? gleichnamig : null;
    const name = ersetzt ? daten.name : neuerName;
    const neu = await tresor.erstellenAus(pw, ohneWunsch({ ...$state.snapshot(daten), name }));
    pw = "";
    await fertig(neu, ersetzt);
  }
</script>

<Dialog titel="Sicherung einlesen" knopf={daten ? "Einlesen" : "Prüfen"} {speichern} {schliessen}>
  <p class="leise klein datei">Datei: {dateiname}</p>
  {#if !daten}
    <div class="feld">
      <label for="se-pw">Passwort, mit dem die Sicherung gemacht wurde</label>
      <input id="se-pw" type="password" bind:value={pw} autocomplete="current-password" />
    </div>
    <p class="leise klein">Die Sicherung wird nur geprüft. Eingelesen wird erst im nächsten Schritt.</p>
  {:else}
    <div class="inhalt" role="status">
      <b>{daten.name}</b>
      <ul>
        <li>{zahl(daten.zeitraeume, "Zeitraum", "Zeiträume")}, {zahl(daten.produktionen, "Produktion", "Produktionen")}</li>
        <li>{zahl(daten.personen, "Person", "Personen")}, {zahl(daten.spielstaetten, "Spielstätte", "Spielstätten")}</li>
        <li>{zahl(daten.termine, "Termin", "Termine")}</li>
      </ul>
    </div>
    {#if gleichnamig}
      {#if ersetzenErlaubt}
        <fieldset class="feld">
          <legend>„{gleichnamig.name}“ gibt es schon auf diesem Computer</legend>
          <div class="wahl">
            <label class="haken"><input type="radio" name="se-art" value="dazu" bind:group={art} /> Zusätzlich anlegen als „{neuerName}“</label>
            <label class="haken"><input type="radio" name="se-art" value="ersetzen" bind:group={art} /> Die bisherige ersetzen – sie wird beiseitegelegt, nicht gelöscht</label>
          </div>
        </fieldset>
      {:else}
        <p class="hinweis">„{gleichnamig.name}“ gibt es schon. Die Sicherung kommt zusätzlich dazu, als „{neuerName}“.</p>
      {/if}
    {/if}
    {#if daten.weblinks?.length}
      <p class="leise klein">
        Links für Mitwirkende: Dispo meldet sie nach dem Einlesen neu beim Server (Team › Links für Mitwirkende). Links, die erst nach dieser Sicherung
        angelegt wurden, kennt sie nicht – die lassen sich von hier aus nicht sperren, nur auf dem Gerät, das sie angelegt hat (sonst laufen sie ab).
      </p>
    {/if}
    <p class="leise klein">Die eingelesene Organisation hat dasselbe Passwort wie die Sicherung.</p>
  {/if}
</Dialog>

<style>
  .datei{overflow-wrap:anywhere}
  .inhalt{background:var(--n-flaeche-2);border-radius:var(--radius);padding:10px 12px;margin-bottom:12px;font-size:var(--fs-sm)}
  .inhalt ul{margin:6px 0 0;padding-left:18px}
  .wahl{display:flex;flex-direction:column;gap:2px}
</style>
