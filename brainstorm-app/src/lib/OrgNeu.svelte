<script>
  // Fenster „Organisation hinzufügen“.
  // „Dasselbe Passwort“ wird trotzdem eingetippt und kontrolliert: Der
  // Schlüssel entsteht nur aus dem Passwort, ein Tippfehler würde sonst still
  // ein ANDERES Passwort setzen.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { orgNamePruefen } from "./organisationen.js";

  // aktivSchutz: hat die gerade offene ein Passwort, das man mitbenutzen kann?
  let { liste, aktivName, aktivSchutz, pruefen, anlegen, schliessen, merkenMoeglich = false } = $props();

  let name = $state("");
  let art = $state("ohne");
  let pw = $state("");
  let pw2 = $state("");
  let ff = $state({});
  let merken = $state(false);
  const FALSCH = "Bitte die markierten Angaben prüfen.";

  async function speichern() {
    const f = {};
    const n = orgNamePruefen(name, liste);
    if (n.fehler) f.name = n.fehler;
    if (art === "eigen") {
      if (pw.length < 8) f.pw = "Das Passwort muss mindestens 8 Zeichen haben.";
      else if (pw !== pw2) f.pw2 = "Die beiden Passwörter sind nicht gleich.";
    } else if (art === "gleich" && !pw) f.pw = `Bitte gib das Passwort von „${aktivName}“ ein.`;
    ff = f;
    if (Object.keys(f).length) throw new Error(FALSCH);
    if (art === "gleich" && !(await pruefen(pw))) {
      pw = "";
      ff = { pw: `Das ist nicht das Passwort von „${aktivName}“.` };
      throw new Error(FALSCH);
    }
    const passwort = pw;
    pw = pw2 = "";
    await anlegen(n.name, art === "ohne" ? "" : passwort, art !== "ohne" && merken);
  }
  const artWechseln = () => {
    ff = {};
    pw = pw2 = "";
  };
</script>

<Dialog titel="Organisation hinzufügen" knopf="Anlegen" {speichern} {schliessen}>
  <p class="leise klein">Jede Organisation hat ihre eigenen Projekte, zum Beispiel eine zweite Gruppe, mit der du arbeitest.</p>
  <div class="feld">
    <label for="on-name">Name</label>
    <input id="on-name" bind:value={name} autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "on-name-f" : undefined} />
    {#if ff.name}<p class="fehlertext" id="on-name-f">{ff.name}</p>{/if}
  </div>
  <fieldset class="feld">
    <legend>Passwort</legend>
    <label class="wahl"><input type="radio" name="on-art" value="ohne" bind:group={art} onchange={artWechseln} /><span><strong>Keins</strong>Sie öffnet sich immer von selbst.</span></label>
    {#if aktivSchutz}
      <label class="wahl"><input type="radio" name="on-art" value="gleich" bind:group={art} onchange={artWechseln} /><span><strong>Dasselbe wie „{aktivName}“</strong>Beide öffnen sich zusammen.</span></label>
    {/if}
    <label class="wahl"><input type="radio" name="on-art" value="eigen" bind:group={art} onchange={artWechseln} /><span><strong>Ein eigenes</strong>Sie bleibt gesperrt, bis du ihr Passwort eingibst.</span></label>
  </fieldset>
  {#if art !== "ohne"}
  <div class="feld">
    <label for="on-pw">{art === "gleich" ? `Passwort von „${aktivName}“ zur Kontrolle` : "Neues Passwort (mindestens 8 Zeichen)"}</label>
    <input id="on-pw" type="password" bind:value={pw} autocomplete={art === "gleich" ? "current-password" : "new-password"} aria-invalid={!!ff.pw} aria-describedby={ff.pw ? "on-pw-f" : undefined} />
    {#if ff.pw}<p class="fehlertext" id="on-pw-f">{ff.pw}</p>{/if}
  </div>
  {/if}
  {#if art === "eigen"}
    <div class="feld">
      <label for="on-pw2">Passwort wiederholen</label>
      <input id="on-pw2" type="password" bind:value={pw2} autocomplete="new-password" aria-invalid={!!ff.pw2} aria-describedby={ff.pw2 ? "on-pw2-f" : undefined} />
      {#if ff.pw2}<p class="fehlertext" id="on-pw2-f">{ff.pw2}</p>{/if}
    </div>
    <p class="hinweis">Vergisst du dieses Passwort, ist nur diese Organisation verloren. Niemand kann es wiederherstellen.</p>
  {/if}
  {#if merkenMoeglich && art !== "ohne"}
    <label class="haken"><input type="checkbox" bind:checked={merken} /> Auf diesem Computer merken und künftig ohne Passwort öffnen</label>
  {/if}
</Dialog>
