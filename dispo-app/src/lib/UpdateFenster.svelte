<script>
  // Fenster „Update“: zeigt, was neu ist, und installiert erst auf Klick –
  // nie von selbst, damit niemand mitten im Planen unterbrochen wird.
  //
  // Reihenfolge: 1. laden und prüfen (Rust, aktualisierung.rs), 2. vorbereiten()
  // (App.svelte: laufendes Speichern und Teilen zu Ende bringen), 3.
  // installieren – dabei beendet sich Dispo und startet neu. Scheitert das
  // Laden, ist nichts passiert.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";

  // ungespeichert: Es gibt einen angefangenen, nicht gespeicherten Probeplan-Ablauf.
  let { update, version, ungespeichert = false, vorbereiten, schliessen } = $props();
  let schritt = $state("");

  async function los() {
    try {
      schritt = "Das Update wird geladen und geprüft …";
      await invoke("update_laden");
      schritt = "Deine Planung wird fertig gespeichert …";
      await vorbereiten();
      // In der Probe dauerte es 50 Sekunden, bis Windows das Installations-
      // programm startete (vermutlich der Virenschutz) – ohne Ansage wirkt das
      // wie hängengeblieben.
      schritt = "Das Update wird installiert. Das kann eine Minute dauern. Dann schließt sich Dispo und startet neu.";
      await invoke("update_installieren");
    } catch (e) {
      schritt = "";
      throw new Error(e?.message ?? String(e));
    }
  }
</script>

<Dialog titel={`Update auf Version ${update.version}`} knopf="Jetzt aktualisieren" abbrechen="Später" speichern={los} {schliessen}>
  <p class="text">Du hast Version {version}. Dispo lädt die neue Version, schließt sich kurz und startet neu. Deine Planungen bleiben, wie sie sind.</p>
  {#if update.notizen}
    <h3>Was ist neu?</h3>
    <p class="text notizen">{update.notizen}</p>
  {/if}
  {#if ungespeichert}
    <p class="hinweis"><b>Auf der Seite „Probeplan“ liegt ein Ablauf, der noch nicht gespeichert ist.</b> Er geht beim Aktualisieren verloren. Speichere ihn vorher, oder wähle „Später“.</p>
  {/if}
  <p class="text klein" role="status">{schritt}</p>
</Dialog>

<style>
  h3{font-size:var(--fs-md);margin:0 0 4px}
  .text{line-height:1.5;margin:0 0 12px}
  .notizen{white-space:pre-wrap;overflow-wrap:anywhere}
  .klein{font-size:var(--fs-sm)}
</style>
