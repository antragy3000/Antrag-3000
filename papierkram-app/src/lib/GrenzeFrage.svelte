<script>
  // Rechnung als Kleinunternehmer:in geschrieben, das Geld kommt nach dem
  // Wechsel zur Regelbesteuerung (P9b-2). Nach dem Umsatzsteuer-
  // Anwendungserlass 19.7 Abs. 1 bleibt so eine Zahlung ohne Umsatzsteuer –
  // außer die Kleinunternehmer-Grenze wurde im laufenden Jahr überschritten:
  // dann wird sie bei Zahlungseingang versteuert. Die Antwort steuert den
  // Vorschlag im Zahlungs-Formular (zahlungEntwurf, Option grenze).
  // wert: null (noch nicht gewählt) | "nein" | "ja"
  let { wert = $bindable(null), name } = $props();
</script>

<fieldset class="grenze-frage">
  <legend>Diese Rechnung hast du als Kleinunternehmer:in geschrieben. Hast du die Kleinunternehmer-Grenze in diesem Jahr überschritten, bevor das Geld kam?</legend>
  <label class="radio"><input type="radio" {name} value="nein" bind:group={wert} /> Nein <small>z. B. freiwillig gewechselt oder wegen des Umsatzes im Vorjahr – die Zahlung bleibt ohne Umsatzsteuer</small></label>
  <label class="radio"><input type="radio" {name} value="ja" bind:group={wert} /> Ja, in diesem Jahr überschritten <small>die Zahlung bekommt Umsatzsteuer (19 % oder 7 %) und zählt in dem Zeitraum, in dem das Geld kam</small></label>
  <p class="hilfe">Leistungen aus der Zeit als Kleinunternehmer:in bleiben steuerfrei, auch wenn das Geld erst später kommt – außer die Grenze wurde im laufenden Jahr überschritten (Umsatzsteuer-Anwendungserlass 19.7 Abs. 1). Im Zweifel frag deine Steuerberatung.</p>
</fieldset>

<style>
  fieldset{border:1px solid var(--n-rand);border-radius:var(--radius);margin:0 0 10px;padding:8px 10px}
  legend{font-weight:600;font-size:var(--fs-sm);padding:0 4px}
  .radio{display:grid;grid-template-columns:auto 1fr;column-gap:8px;align-items:baseline;cursor:pointer;margin-bottom:4px;font-size:var(--fs-sm)}
  .radio input{width:auto;margin:0}
  .radio small{grid-column:2;font-size:var(--fs-xs);color:var(--n-muted)}
  .hilfe{color:var(--n-muted);font-size:var(--fs-xs);margin:6px 0 0;line-height:1.4}
</style>
