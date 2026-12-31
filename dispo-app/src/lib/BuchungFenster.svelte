<script>
  // Eine Raumbuchung vom Handy absagen (R4, buchungen.js). Öffnet sich von der
  // Seite „Eingang“ und aus der Warnung „Raum am Handy gebucht“.
  //
  // Abgesagt wird sofort beim Server – ohne Netz geht es nicht, und das Fenster
  // sagt dann, dass die Buchung weiter gilt. Nicht mit Strg+Z umkehrbar: Die
  // Person hat die Absage dann vielleicht schon gelesen.
  import { invoke } from "@tauri-apps/api/core";
  import Dialog from "./Dialog.svelte";
  import * as bu from "./buchungen.js";
  import * as tm from "./team.js";

  // fertig(text): abgesagt (oder schon weg) – der Text ist die Rückmeldung.
  let { daten, buchung, aendern, schliessen, fertig } = $props();

  // Kopie vom Öffnen: Holt Dispo im Hintergrund ab und die Buchung ist weg,
  // soll das Fenster nicht leer werden.
  // svelte-ignore state_referenced_locally
  const b = { ...buchung };

  async function absagen() {
    const { ergebnis } = await tm.buchungAbsagen(daten, invoke, b.id, (fn) => aendern(fn, { verlauf: false }));
    const was = bu.kurzText(daten, b);
    fertig(ergebnis === "ok" ? `Buchung abgesagt: ${was} (${bu.personName(daten, b)}).` : `Diese Buchung gab es beim Server nicht mehr: ${was}. Meist hat die Person selbst abgesagt.`);
  }
</script>

<Dialog titel="Raumbuchung absagen?" speichern={absagen} {schliessen} knopf="Ja, absagen">
  <dl>
    <dt>Wann</dt>
    <dd>{bu.kurzText(daten, b)}</dd>
    <dt>Wer</dt>
    <dd>{bu.personName(daten, b)}</dd>
    <dt>Anlass</dt>
    <dd>{bu.anlassText(b)}</dd>
  </dl>
  <p>
    Auf der Handy-Seite der Person steht dann „abgesagt“. Wer Meldungen eingeschaltet hat, bekommt eine. Einen Grund schickt Dispo nicht mit –
    sag am besten kurz selbst Bescheid.
  </p>
  <p class="leise">Das geht sofort an den Server und lässt sich nicht mit Strg+Z zurücknehmen.</p>
</Dialog>

<style>
  dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:0 0 12px}
  dt{color:var(--n-text-2)}
  dd{margin:0;font-weight:600;overflow-wrap:anywhere}
  p{margin:0 0 10px;line-height:1.5}
</style>
