<script>
  // Fenster "Organisation umbenennen oder entfernen" (für die gerade offene).
  //
  // Entfernen legt die verschlüsselte Datei beiseite (alt-<datum>-<id>.enc),
  // löscht sie also nicht. Die letzte Organisation auf diesem Computer lässt
  // sich so nicht entfernen – dafür gibt es "Neu aufsetzen".
  import Dialog from "./Dialog.svelte";
  import { orgNamePruefen } from "./organisationen.js";

  let { org, liste, umbenennen, entfernen, schliessen } = $props();

  let name = $state(org.name);
  let ff = $state({});
  let letzte = $derived(liste.length < 2);

  async function speichern() {
    const n = orgNamePruefen(name, liste, org.id);
    ff = n.fehler ? { name: n.fehler } : {};
    if (n.fehler) throw new Error("Bitte die markierten Angaben prüfen.");
    await umbenennen(n.name);
  }
</script>

<Dialog
  titel={`„${org.name}“ bearbeiten`}
  {speichern}
  {schliessen}
  archiviert={false}
  loeschen={letzte ? null : entfernen}
  loeschText="Von diesem Computer entfernen …"
  loeschFrage={`„${org.name}“ mit allen Einträgen entfernen? Die verschlüsselte Datei wird nur beiseitegelegt, zurückholen geht aber nur von Hand.`}
  loeschJa="Ja, entfernen"
>
  <div class="feld">
    <label for="ob-name">Name der Gruppe oder des Hauses</label>
    <input id="ob-name" bind:value={name} autocomplete="off" aria-invalid={!!ff.name} aria-describedby={ff.name ? "ob-name-f" : undefined} />
    {#if ff.name}<p class="fehlertext" id="ob-name-f">{ff.name}</p>{/if}
  </div>
  {#if letzte}
    <p class="leise klein">Das ist die einzige Organisation auf diesem Computer, darum lässt sie sich nicht entfernen.</p>
  {/if}
</Dialog>
