<script>
  // Fenster "Gesperrte Organisation öffnen" (eine mit eigenem Passwort).
  // Das Passwort öffnet alle Organisationen, die es haben; danach geht es zu
  // der gewünschten. "Passwort vergessen?" setzt nur DIESE neu auf.
  import Dialog from "./Dialog.svelte";

  let { ziel, oeffnen, vergessen, schliessen, merkenMoeglich = false } = $props();
  let pw = $state("");
  let merken = $state(false);

  async function speichern() {
    if (!pw) throw new Error("Bitte gib das Passwort ein.");
    const passwort = pw;
    pw = "";
    await oeffnen(passwort, merken);
  }
</script>

<Dialog titel={`„${ziel.name}“ öffnen`} knopf="Öffnen" {speichern} {schliessen}>
  <p class="leise klein">Diese Organisation hat ein eigenes Passwort und ist noch gesperrt.</p>
  <div class="feld">
    <label for="oo-pw">Passwort von „{ziel.name}“</label>
    <input id="oo-pw" type="password" bind:value={pw} autocomplete="current-password" />
  </div>
  {#if merkenMoeglich}
    <label class="haken"><input type="checkbox" bind:checked={merken} /> Auf diesem Computer merken – künftig ohne Passwort</label>
  {/if}
  <p class="klein"><button type="button" class="textknopf" onclick={vergessen}>Passwort vergessen?</button></p>
</Dialog>
