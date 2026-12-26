<script>
  // Nach dem Speichern einer Einladung: Der Code steht nur hier, einmal.
  let { einladung } = $props(); // { pfad, code }
</script>

<div class="fertig" role="status">
  <p><b>Die Einladung ist gespeichert:</b> {einladung.pfad}</p>
  <p>Der Code dazu: <b class="code">{einladung.code}</b></p>
  <p>Schick die Datei zum Beispiel per Mail und sag den Code am Telefon. Nie beides in derselben Nachricht: Wer Datei und Code hat, kommt hinein. Der Code wird nicht gespeichert.</p>
  <p>Angenommen wird sie in Brainstorm auf der Seite „Verbindungen“. Der andere Computer muss schon mit dem Team verbunden sein.</p>
</div>

<style>
  .fertig{background:var(--sig-erfolg-bg);color:var(--sig-erfolg-text);border-radius:var(--radius);padding:10px 12px;margin:0 0 12px;font-size:var(--fs-sm);overflow-wrap:anywhere}
  p{margin:0 0 6px;line-height:1.5}
  p:last-child{margin:0}
  .code{font-size:var(--fs-lg);letter-spacing:.06em;user-select:all}
</style>
