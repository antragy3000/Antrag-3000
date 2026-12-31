<script>
  // Fenster „Einem Team beitreten“ (D3b-2): aus einer verschlossenen
  // Einladung (.dispoeinladung) eine NEUE Organisation anlegen. Vorhandene
  // Planungen bleiben unberührt.
  //
  // Zwei Schritte:
  //  1. Code eingeben -> Dispo öffnet die Einladung (nur auf diesem Computer,
  //     ohne Netz) und zeigt, wohin sie führt.
  //  2. Name, Gerätename, Passwort -> erst JETZT geht Dispo ins Netz und löst
  //     die Einladung beim Server ein.
  // WARUM diese Reihenfolge: Die Einladung lässt sich nur EINMAL einlösen.
  // Alles, was schiefgehen kann (Code, Name schon vergeben, Passwort), wird
  // vorher geprüft – sonst wäre sie verbraucht, ohne dass etwas entstand.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import { codeFeld, EINMAL_CODE } from "../../../gemeinsam/oberflaeche/codeFeld.js";
  import { orgNamePruefen } from "./organisationen.js";
  import { STANDARD } from "./team.js";

  // aktivName/pruefen: die gerade offene Organisation. Ohne sie (auf dem
  // Sperrbildschirm ist nichts offen) gibt es nur „ein eigenes Passwort“.
  let { pfad, liste, aktivName = "", pruefen = null, beitreten, schliessen, merkenMoeglich = false } = $props();

  let versiegelt = $state(null); // nach Schritt 1
  // Antwort des Servers nach dem Einlösen. WARUM aufheben: Scheitert danach
  // das Anlegen (z. B. Platte voll), darf ein zweiter Klick die Einladung
  // nicht noch einmal einlösen – das ginge nicht mehr, und der eben
  // ausgestellte Geräte-Ausweis wäre verloren.
  let info = null;
  let code = $state("");
  let name = $state("");
  let geraetName = $state("");
  const startArt = () => (aktivName ? "gleich" : "eigen");
  let art = $state(startArt());
  let pw = $state("");
  let pw2 = $state("");
  let merken = $state(false);
  let ff = $state({});

  const datum = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join(".") : "");

  async function codePruefen() {
    ff = {};
    if (!code.trim()) {
      ff = { code: "Bitte den Code eingeben, den du zur Einladung bekommen hast." };
      throw new Error("Bitte die markierten Felder ausfüllen.");
    }
    try {
      versiegelt = await invoke("einladung_entsiegeln", { pfad, code });
    } catch (e) {
      ff = { code: e?.message ?? String(e) };
      throw new Error("Die Einladung ließ sich nicht öffnen.");
    }
    code = "";
    name = versiegelt.org_name || "";
  }

  async function annehmen() {
    const f = {};
    const n = orgNamePruefen(name, liste);
    if (n.fehler) f.name = n.fehler;
    if (!geraetName.trim()) f.geraet = "Bitte einen Namen für diesen Computer eingeben (z. B. „Laptop Dispo“).";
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
    // Ab hier wird die Einladung verbraucht.
    info ??= await invoke("einladung_annehmen", { einladung: versiegelt.einladung, geraetName: geraetName.trim() });
    const passwort = pw;
    pw = pw2 = "";
    await beitreten(n.name, passwort, merken, versiegelt, info);
  }
</script>

{#if !versiegelt}
  <Dialog titel="Einem Team beitreten" knopf="Einladung öffnen" speichern={codePruefen} {schliessen}>
    <p class="text">Die Einladung ist mit einem Code verschlossen. Du hast ihn auf einem anderen Weg bekommen als die Datei – zum Beispiel am Telefon.</p>
    <div class="feld">
      <label for="tb-code">Code (12 Zeichen, z. B. K7QF-3MXA-9TPR)</label>
      <input id="tb-code" bind:value={code} use:codeFeld={EINMAL_CODE} autocomplete="off" spellcheck="false" aria-invalid={!!ff.code} aria-describedby={ff.code ? "tb-code-f" : undefined} />
      {#if ff.code}<p class="fehlertext" id="tb-code-f">{ff.code}</p>{/if}
    </div>
  </Dialog>
{:else}
  <Dialog titel="Einem Team beitreten" knopf="Beitreten" speichern={annehmen} {schliessen}>
    <p class="text">Die Einladung ist in Ordnung{versiegelt.einladung.ablauf ? ` (gültig bis ${datum(versiegelt.einladung.ablauf)})` : ""}. Dispo legt dafür eine <b>neue Organisation</b> an{liste.length ? " – deine anderen Planungen bleiben, wie sie sind" : ""}.</p>
    <p class="text klein">Team-Server: <b>{versiegelt.einladung.sync_adresse}</b>{versiegelt.einladung.sync_adresse !== STANDARD.adresse ? " – nicht der übliche Server. Nur beitreten, wenn du diesem Server vertraust." : ""}</p>
    <div class="feld">
      <label for="tb-name">Name der neuen Organisation</label>
      <input id="tb-name" bind:value={name} autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "tb-name-f" : undefined} />
      {#if ff.name}<p class="fehlertext" id="tb-name-f">{ff.name}</p>{/if}
    </div>
    <div class="feld">
      <label for="tb-geraet">Name dieses Computers im Team</label>
      <input id="tb-geraet" bind:value={geraetName} autocomplete="off" aria-invalid={!!ff.geraet} aria-describedby={ff.geraet ? "tb-geraet-f" : undefined} />
      {#if ff.geraet}<p class="fehlertext" id="tb-geraet-f">{ff.geraet}</p>{/if}
    </div>
    {#if aktivName}
    <fieldset class="feld">
      <legend>Passwort der neuen Organisation</legend>
      <div class="haken-liste">
        <label><input type="radio" name="tb-art" value="gleich" bind:group={art} onchange={() => (ff = {})} /> Dasselbe wie „{aktivName}“ – beide öffnen sich zusammen</label>
        <label><input type="radio" name="tb-art" value="eigen" bind:group={art} onchange={() => (ff = {})} /> Ein eigenes – sie bleibt gesperrt, bis du ihr Passwort eingibst</label>
      </div>
    </fieldset>
    {:else}
      <p class="hinweis klein">Der Plan wird auf diesem Computer mit deinem Passwort verschlüsselt. <b>Vergisst du es, kann es niemand wiederherstellen</b> – auch wir nicht.{liste.length ? " Nimmst du dasselbe wie bei einer anderen Organisation, öffnen sich beide künftig zusammen." : ""}</p>
    {/if}
    {#if art === "gleich"}
      <div class="feld">
        <label for="tb-pw">Passwort von „{aktivName}“ zur Kontrolle</label>
        <input id="tb-pw" type="password" bind:value={pw} autocomplete="current-password" aria-invalid={!!ff.pw} aria-describedby={ff.pw ? "tb-pw-f" : undefined} />
        {#if ff.pw}<p class="fehlertext" id="tb-pw-f">{ff.pw}</p>{/if}
      </div>
    {:else}
      <div class="feld">
        <label for="tb-pw">Neues Passwort (mindestens 8 Zeichen)</label>
        <input id="tb-pw" type="password" bind:value={pw} autocomplete="new-password" aria-invalid={!!ff.pw} aria-describedby={ff.pw ? "tb-pw-f" : undefined} />
        {#if ff.pw}<p class="fehlertext" id="tb-pw-f">{ff.pw}</p>{/if}
      </div>
      <div class="feld">
        <label for="tb-pw2">Passwort wiederholen</label>
        <input id="tb-pw2" type="password" bind:value={pw2} autocomplete="new-password" aria-invalid={!!ff.pw2} aria-describedby={ff.pw2 ? "tb-pw2-f" : undefined} />
        {#if ff.pw2}<p class="fehlertext" id="tb-pw2-f">{ff.pw2}</p>{/if}
      </div>
    {/if}
    {#if merkenMoeglich}
      <label class="haken"><input type="checkbox" bind:checked={merken} /> Auf diesem Computer merken – künftig ohne Passwort</label>
    {/if}
    <p class="hinweis klein">Der gemeinsame Plan kommt, sobald Dispo ihn vom Team holen kann. Bis dahin sendet dieser Computer nichts. Lösche die Einladungs-Datei nach dem Beitreten.</p>
  </Dialog>
{/if}

<style>
  .text{line-height:1.5;margin:0 0 10px}
  .klein{font-size:var(--fs-sm)}
</style>
