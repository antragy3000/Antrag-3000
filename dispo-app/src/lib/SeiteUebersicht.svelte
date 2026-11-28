<script>
  // Seite "Übersicht": was schon da ist und was als Nächstes sinnvoll ist.
  let { daten, version, gehe } = $props();

  const aktiv = (l) => l.filter((e) => !e.archiviert).length;
  let schritte = $derived([
    { seite: "zeitraeume", text: "Einen Zeitraum anlegen (Spielzeit oder Projekt)", zahl: aktiv(daten.zeitraeume), einheit: ["Zeitraum", "Zeiträume"] },
    { seite: "spielstaetten", text: "Spielstätten mit ihren Räumen eintragen", zahl: aktiv(daten.spielstaetten), einheit: ["Spielstätte", "Spielstätten"] },
    { seite: "personen", text: "Personen eintragen, die mitwirken", zahl: aktiv(daten.personen), einheit: ["Person", "Personen"] },
    { seite: "produktionen", text: "Eine Produktion mit Besetzung anlegen", zahl: aktiv(daten.produktionen), einheit: ["Produktion", "Produktionen"] },
    { seite: "termine", text: "Termine planen: Proben, Vorstellungen, Aufbau …", zahl: daten.termine.length, einheit: ["Termin", "Termine"] },
  ]);
</script>

<h1 tabindex="-1">Übersicht</h1>
<p>Deine Planung für <b>{daten.name}</b> ist verschlüsselt auf diesem Computer gespeichert.</p>

<h2 class="zwischen">Erste Schritte</h2>
<ol class="schritte">
  {#each schritte as s (s.seite)}
    <li class:fertig={s.zahl > 0}>
      <span class="haken" aria-hidden="true">{s.zahl > 0 ? "✓" : ""}</span>
      <span class="text">{s.text}</span>
      <span class="stand">{s.zahl > 0 ? `${s.zahl} ${s.einheit[s.zahl === 1 ? 0 : 1]}` : "noch nichts"}</span>
      <button class="knopf-2 klein-knopf" onclick={() => gehe(s.seite)}>{s.zahl > 0 ? "Ansehen" : "Anlegen"}<span class="nur-vorleser"> – {s.text}</span></button>
    </li>
  {/each}
</ol>
<p class="leise">Warnungen (Doppelbelegung, Sperrtermine, Ruhezeit, lange Tage, knappe Anreise zum Gastspiel) stehen im Wochenplan und in der Terminliste. Die Tages- und Wochendispo zum Aushängen gibt es im Wochenplan unter „Dispo als PDF …“. Barrierefreiheit tragt ihr bei Spielstätten, Produktionen (Inhaltshinweise) und in jeder Vorstellung ein. Den öffentlichen Spielplan für Website und Presse findet ihr unter Publikum → Spielplan. Proben- und Abendberichte schreibt ihr unter Team → Berichte. Reisen an fremde Orte bündelt ihr unter Bestand → Gastspiele – dort gibt es auch die Gastspiel-Mappe als PDF.</p>
<p class="leise klein">Version {version}</p>

<style>
  h1{font-size:var(--fs-xl);margin:0 0 10px}
  .zwischen{font-size:var(--fs-md);margin:22px 0 10px}
  .schritte{list-style:none;margin:0 0 18px;padding:0;display:flex;flex-direction:column;gap:8px;max-width:760px}
  .schritte li{display:grid;grid-template-columns:28px 1fr auto auto;align-items:center;gap:12px;background:#fff;border:1px solid var(--n-rand);border-radius:var(--radius);padding:10px 12px}
  .haken{width:24px;height:24px;border-radius:50%;border:2px solid var(--n-muted);display:grid;place-items:center;font-size:13px;font-weight:700}
  .fertig .haken{background:var(--sig-erfolg-bg);border-color:var(--sig-erfolg-text);color:var(--sig-erfolg-text)}
  .stand{font-size:var(--fs-sm);color:var(--n-muted)}
  .klein-knopf{padding:6px 12px}
  @media (max-width:640px){.schritte li{grid-template-columns:28px 1fr}.stand,.klein-knopf{grid-column:2}}
</style>
