<script>
  // Fenster „Update“: zeigt, was neu ist, und installiert erst auf Klick
  // (wie in Antrag 3000 und Dispo 3000).
  //
  // Reihenfolge: 1. laden und Unterschrift prüfen (Rust, aktualisierung.rs),
  // 2. vorbereiten() (App.svelte: offene Blätter fertig speichern),
  // 3. installieren, dabei beendet sich Brainstorm und startet neu. Scheitert
  // Schritt 1 oder 2, ist nichts passiert.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "../../../dispo-app/src/lib/Dialog.svelte";

  let { update, version, vorbereiten, schliessen } = $props();
  let schritt = $state("");

  async function los() {
    try {
      schritt = "Das Update wird geladen und geprüft …";
      await invoke("update_laden");
      schritt = "Deine Projekte werden fertig gespeichert …";
      await vorbereiten();
      // Bei Dispo dauerte es bis zu 50 Sekunden, bis Windows das Installations-
      // programm startete. Ohne Ansage wirkt das wie hängengeblieben.
      schritt = "Das Update wird installiert. Das kann eine Minute dauern. Dann schließt sich Brainstorm und startet neu.";
      await invoke("update_installieren");
    } catch (e) {
      schritt = "";
      throw new Error(e?.message ?? String(e));
    }
  }
</script>

<Dialog titel={`Update auf Version ${update.version}`} knopf="Jetzt aktualisieren" abbrechen="Später" speichern={los} {schliessen}>
  <p>Du hast Version {version}. Brainstorm lädt die neue Version, schließt sich kurz und startet neu. Deine Projekte bleiben, wie sie sind.</p>
  {#if update.notizen}
    <h3>Was ist neu?</h3>
    <p class="notizen">{update.notizen}</p>
  {/if}
  <p class="klein" role="status">{schritt}</p>
</Dialog>

<style>
  h3{font-size:var(--fs-md);margin:0 0 4px}
  p{line-height:1.5;margin:0 0 12px}
  .notizen{white-space:pre-wrap;overflow-wrap:anywhere}
  .klein{font-size:var(--fs-sm)}
</style>
