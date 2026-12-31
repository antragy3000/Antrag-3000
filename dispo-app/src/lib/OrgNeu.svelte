<script>
  // Fenster "Organisation hinzufügen".
  //
  // Passwort: "dasselbe wie die offene" (Normalfall – Entsperren öffnet dann
  // beide zusammen) oder ein eigenes (die Organisation bleibt getrennt, bis
  // man ihr Passwort eingibt). Beim "dasselbe" wird das Passwort trotzdem
  // eingetippt und kontrolliert: Der Schlüssel entsteht nur aus dem Passwort,
  // und ein Tippfehler würde sonst still ein ANDERES Passwort setzen.
  import Dialog from "./Dialog.svelte";
  import { orgNamePruefen } from "./organisationen.js";

  // einladungOeffnen (D3b): Einladung wählen; App öffnet dann „Beitreten“.
  let { liste, aktivName, pruefen, anlegen, schliessen, merkenMoeglich = false, einladungOeffnen = null } = $props();
  let einladungFehler = $state("");

  async function einladung() {
    einladungFehler = "";
    try {
      if (!(await einladungOeffnen())) einladungFehler = "Das ist eine ältere Einladung ohne Code. Öffne sie in einer Planung unter Einstellungen › Team › „Einladung öffnen“.";
    } catch (e) {
      einladungFehler = e?.message ?? String(e);
    }
  }

  let name = $state("");
  let art = $state("gleich");
  let pw = $state("");
  let pw2 = $state("");
  let ff = $state({});
  let merken = $state(false);

  async function speichern() {
    const f = {};
    const n = orgNamePruefen(name, liste);
    if (n.fehler) f.name = n.fehler;
    if (art === "eigen") {
      if (pw.length < 8) f.pw = "Das Passwort muss mindestens 8 Zeichen haben.";
      else if (pw !== pw2) f.pw2 = "Die beiden Passwörter sind nicht gleich.";
    } else if (!pw) f.pw = `Bitte gib das Passwort von „${aktivName}“ ein.`;
    ff = f;
    if (Object.keys(f).length) throw new Error("Bitte die markierten Angaben prüfen.");
    if (art === "gleich" && !(await pruefen(pw))) {
      pw = "";
      ff = { pw: `Das ist nicht das Passwort von „${aktivName}“.` };
      throw new Error("Bitte die markierten Angaben prüfen.");
    }
    const passwort = pw;
    pw = pw2 = "";
    await anlegen(n.name, passwort, merken);
  }
</script>

<Dialog titel="Organisation hinzufügen" knopf="Anlegen" {speichern} {schliessen}>
  <p class="leise klein">Jede Organisation hat ihren eigenen Bestand und eigene Termine – z. B. eine zweite Gruppe, für die du disponierst.</p>
  {#if einladungOeffnen}
    <p class="leise klein">Du hast eine Einladung von einem Team? <button type="button" class="knopf-2" onclick={einladung}>Einladung öffnen …</button></p>
    {#if einladungFehler}<p class="fehlertext" role="alert">{einladungFehler}</p>{/if}
  {/if}
  <div class="feld">
    <label for="on-name">Name der Gruppe oder des Hauses</label>
    <input id="on-name" bind:value={name} autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "on-name-f" : undefined} />
    {#if ff.name}<p class="fehlertext" id="on-name-f">{ff.name}</p>{/if}
  </div>
  <fieldset class="feld">
    <legend>Passwort</legend>
    <div class="haken-liste">
      <label><input type="radio" name="on-art" value="gleich" bind:group={art} onchange={() => (ff = {})} /> Dasselbe wie „{aktivName}“ – beide öffnen sich zusammen</label>
      <label><input type="radio" name="on-art" value="eigen" bind:group={art} onchange={() => (ff = {})} /> Ein eigenes – sie bleibt gesperrt, bis du ihr Passwort eingibst</label>
    </div>
  </fieldset>
  {#if art === "gleich"}
    <div class="feld">
      <label for="on-pw">Passwort von „{aktivName}“ zur Kontrolle</label>
      <input id="on-pw" type="password" bind:value={pw} autocomplete="current-password" aria-invalid={!!ff.pw} aria-describedby={ff.pw ? "on-pw-f" : undefined} />
      {#if ff.pw}<p class="fehlertext" id="on-pw-f">{ff.pw}</p>{/if}
    </div>
  {:else}
    <div class="feld">
      <label for="on-pw">Neues Passwort (mindestens 8 Zeichen)</label>
      <input id="on-pw" type="password" bind:value={pw} autocomplete="new-password" aria-invalid={!!ff.pw} aria-describedby={ff.pw ? "on-pw-f" : undefined} />
      {#if ff.pw}<p class="fehlertext" id="on-pw-f">{ff.pw}</p>{/if}
    </div>
    <div class="feld">
      <label for="on-pw2">Passwort wiederholen</label>
      <input id="on-pw2" type="password" bind:value={pw2} autocomplete="new-password" aria-invalid={!!ff.pw2} aria-describedby={ff.pw2 ? "on-pw2-f" : undefined} />
      {#if ff.pw2}<p class="fehlertext" id="on-pw2-f">{ff.pw2}</p>{/if}
    </div>
    <p class="hinweis">Vergisst du dieses Passwort, ist nur diese Organisation verloren – niemand kann es wiederherstellen.</p>
  {/if}
  {#if merkenMoeglich}
    <label class="haken"><input type="checkbox" bind:checked={merken} /> Auf diesem Computer merken – künftig ohne Passwort</label>
  {/if}
</Dialog>
