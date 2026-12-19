<script>
  // Fenster „Passwort“ für die gerade offene Organisation: einrichten, ändern
  // oder abschalten. Gilt nur für diese eine, auch wenn andere dasselbe haben.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";

  // aendern(altes, neues): leer = ohne Passwort
  let { name, schutz, aendern, schliessen } = $props();

  let alt = $state("");
  let pw = $state("");
  let pw2 = $state("");
  let abschalten = $state(false);
  let ff = $state({});

  async function speichern() {
    const f = {};
    if (schutz && !alt) f.alt = "Bitte gib das bisherige Passwort ein.";
    if (!abschalten) {
      if (pw.length < 8) f.pw = "Das Passwort muss mindestens 8 Zeichen haben.";
      else if (pw !== pw2) f.pw2 = "Die beiden Passwörter sind nicht gleich.";
    }
    ff = f;
    if (Object.keys(f).length) throw new Error("Bitte die markierten Angaben prüfen.");
    await aendern(alt, abschalten ? "" : pw);
  }
</script>

<Dialog titel={schutz ? `Passwort von „${name}“` : `„${name}“ mit Passwort schützen`} knopf={abschalten ? "Passwort abschalten" : "Speichern"} {speichern} {schliessen}>
  {#if schutz}
    <div class="feld">
      <label for="op-alt">Bisheriges Passwort</label>
      <input id="op-alt" type="password" bind:value={alt} autocomplete="current-password" aria-invalid={!!ff.alt} aria-describedby={ff.alt ? "op-alt-f" : undefined} />
      {#if ff.alt}<p class="fehlertext" id="op-alt-f">{ff.alt}</p>{/if}
    </div>
    <label class="haken"><input type="checkbox" bind:checked={abschalten} /> Künftig ohne Passwort öffnen</label>
  {/if}
  {#if abschalten}
    <p class="hinweis">Danach kann jeder, der an diesen Computer kommt, die Projekte von „{name}“ öffnen.</p>
  {:else}
    <div class="feld">
      <label for="op-pw">{schutz ? "Neues Passwort" : "Passwort"} (mindestens 8 Zeichen)</label>
      <input id="op-pw" type="password" bind:value={pw} autocomplete="new-password" aria-invalid={!!ff.pw} aria-describedby={ff.pw ? "op-pw-f" : undefined} />
      {#if ff.pw}<p class="fehlertext" id="op-pw-f">{ff.pw}</p>{/if}
    </div>
    <div class="feld">
      <label for="op-pw2">Passwort wiederholen</label>
      <input id="op-pw2" type="password" bind:value={pw2} autocomplete="new-password" aria-invalid={!!ff.pw2} aria-describedby={ff.pw2 ? "op-pw2-f" : undefined} />
      {#if ff.pw2}<p class="fehlertext" id="op-pw2-f">{ff.pw2}</p>{/if}
    </div>
    <p class="hinweis"><b>Vergisst du das Passwort, kann niemand die Projekte wiederherstellen</b>, auch wir nicht.</p>
  {/if}
</Dialog>
