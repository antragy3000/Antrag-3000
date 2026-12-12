<script>
  // Fenster "Gastspiel-Mappe als PDF" (Etappe D2d-2). Was aufs Blatt darf,
  // entscheidet gastspielPdf.js (Positiv-Liste) – hier wählt man nur, ob
  // Entwürfe, Abgesagte und die Telefonnummern des Teams mitkommen.
  // Gespeichert wird über "Speichern unter" (Rust); Dispo verschickt nichts.
  import Dialog from "./Dialog.svelte";
  import * as gp from "./gastspielPdf.js";
  import { pdfSpeichern } from "./tresor.js";
  import { pdfAnzeigen } from "./versandBefehle.js";

  let { daten, gastspiel, heute, schliessen, gespeichert } = $props();

  let entwuerfe = $state(false);
  let abgesagte = $state(true);
  let telefon = $state(false);

  let modell = $derived(gp.mappeModell(daten, gastspiel.id, { entwuerfe, abgesagte, telefon }, { stand: heute }));
  const termineText = (n) => (n === 1 ? "1 Termin" : `${n} Termine`);

  async function speichern() {
    if (!modell) throw new Error("Dieses Gastspiel gibt es nicht (mehr).");
    const pfad = await pdfSpeichern(gp.mappeDok(modell), gp.mappeDateiname(modell));
    // Abgebrochen: Fenster bleibt offen, nichts passiert.
    if (pfad) gespeichert(pfad);
  }

  // „Anzeigen“ (H2b, Nutzer 07.12.2026): im PDF-Programm ansehen, ohne zu
  // speichern. Die Kopie liegt bis zu 7 Tage im Versand-Ordner (versand.rs).
  let zeigtAn = $state(false);
  let anzeigeFehler = $state("");
  async function anzeigen() {
    anzeigeFehler = "";
    if (!modell) {
      anzeigeFehler = "Dieses Gastspiel gibt es nicht (mehr).";
      return;
    }
    zeigtAn = true;
    try {
      await pdfAnzeigen(gp.mappeDok(modell), gp.mappeDateiname(modell));
    } catch (e) {
      anzeigeFehler = e?.message ?? String(e);
    } finally {
      zeigtAn = false;
    }
  }
</script>

<Dialog titel="Gastspiel-Mappe als PDF" knopf="Speichern unter …" {speichern} {schliessen}>
  <p>
    <b>{gastspiel.name}</b>
    <span class="leise-text" aria-live="polite">
      – {termineText(modell?.anzahl ?? 0)} im Tagesablauf{#if modell?.entwuerfeFehlen}, {modell.entwuerfeFehlen === 1 ? "1 Entwurf fehlt" : `${modell.entwuerfeFehlen} Entwürfe fehlen`} (noch nicht fest){/if}.
    </span>
  </p>

  <fieldset class="arten">
    <legend>Auch zeigen</legend>
    <label><input type="checkbox" bind:checked={entwuerfe} /> Entwürfe (stehen dann als „(Entwurf)“ da)</label>
    <label><input type="checkbox" bind:checked={abgesagte} /> Abgesagte Termine (als „ABGESAGT“)</label>
    <label><input type="checkbox" bind:checked={telefon} aria-describedby="mp-tel-h" /> Telefonnummern des reisenden Teams</label>
    <p class="leise-text klein" id="mp-tel-h">Ohne Häkchen stehen vom Team nur die Rufnamen auf der Mappe.</p>
  </fieldset>

  <div class="anzeigen">
    <button type="button" class="knopf-2" onclick={anzeigen} disabled={zeigtAn} aria-describedby="mp-anz-h">{zeigtAn ? "Bitte warten …" : "Anzeigen"}</button>
    <span class="leise-text klein" id="mp-anz-h">
      öffnet die Mappe im PDF-Programm. Dabei bleibt eine Kopie – mit Kontakten und Unterkunft – etwa 7 Tage unverschlüsselt in Dispos eigenem Ordner auf
      diesem Computer, dann löscht Dispo sie.
    </span>
  </div>
  {#if anzeigeFehler}<div class="fehler" role="alert">{anzeigeFehler}</div>{/if}

  <p class="leise-text klein">
    Die Mappe ist für das reisende Team und den Gastgeber. Darum stehen Kontakte, Unterkunft, Anreise, Rider und die Angaben „Vor Ort“ der Spielstätte
    darauf – also auch Felder, die in Dispo „nur für Planende“ sind. Die interne Notiz, Sperrtermine, Berichte, Warnungen und Mailadressen des Teams
    bleiben in Dispo. Die Datei speicherst du selbst – Dispo verschickt nichts.
  </p>
</Dialog>

<style>
  .arten{border:0;padding:0;margin:0 0 12px;display:flex;flex-direction:column;gap:4px}
  .arten legend{font-weight:600;margin-bottom:4px;padding:0}
  .arten label{display:flex;align-items:center;gap:8px;font-weight:400}
  .leise-text{color:var(--n-text-2);font-weight:400}
  .klein{font-size:var(--fs-sm);margin:4px 0 0}
  .anzeigen{display:flex;align-items:center;gap:10px;margin:0 0 12px}
  .anzeigen button{flex:none}
  .anzeigen .klein{margin:0}
</style>
