<script>
  // Fenster „Organisation umbenennen oder entfernen“ (für die gerade offene).
  // Entfernen legt die Datei nur beiseite. Die letzte Organisation lässt sich
  // nicht entfernen, damit immer eine da ist.
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";
  import { orgNamePruefen } from "./organisationen.js";

  let { org, liste, umbenennen, entfernen, schliessen } = $props();

  let name = $state(org.name);
  let fehler = $state("");
  let letzte = $derived(liste.length < 2);

  async function speichern() {
    const n = orgNamePruefen(name, liste, org.id);
    fehler = n.fehler;
    if (fehler) throw new Error("Bitte den Namen prüfen.");
    await umbenennen(n.name);
  }
</script>

<Dialog
  titel={`„${org.name}“ bearbeiten`}
  {speichern}
  {schliessen}
  archiviert={letzte ? undefined : false}
  loeschen={entfernen}
  loeschText="Von diesem Computer entfernen …"
  loeschFrage={`„${org.name}“ mit allen Projekten entfernen? Die Datei wird nur beiseitegelegt, zurückholen geht aber nur von Hand.`}
  loeschJa="Ja, entfernen"
>
  <div class="feld">
    <label for="ob-name">Name</label>
    <input id="ob-name" bind:value={name} autocomplete="off" aria-invalid={!!fehler} aria-describedby={fehler ? "ob-name-f" : undefined} />
    {#if fehler}<p class="fehlertext" id="ob-name-f">{fehler}</p>{/if}
  </div>
  {#if letzte}
    <p class="leise klein">Das ist die einzige Organisation auf diesem Computer, darum lässt sie sich nicht entfernen.</p>
  {/if}
</Dialog>
