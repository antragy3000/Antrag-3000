<script module>
  // Kleine Strich-Symbole (aus dem Entwurf). Immer nur Schmuck neben einem
  // Text, darum für Vorleseprogramme unsichtbar.
  const FORMEN = {
    tafel: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 8h4v4H7zM14 9h3M14 13h3M9 21h6"/>',
    moodboard: '<rect x="3" y="3" width="8" height="11" rx="1"/><rect x="13" y="3" width="8" height="6" rx="1"/><rect x="3" y="16" width="8" height="5" rx="1"/><rect x="13" y="11" width="8" height="10" rx="1"/>',
    zeitplan: '<path d="M3 6h9M8 12h10M14 18h7"/><path d="M3 3v18" stroke-width="1.2"/>',
    auswahl: '<path d="M6 3l12 9-5.5 1L15 19l-2.6 1.2-2.6-6L6 18z"/>',
    zettel: '<path d="M4 4h16v10l-6 6H4z"/><path d="M20 14h-6v6"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    links: '<path d="M4 6h16M4 12h10M4 18h13"/>',
    mittig: '<path d="M4 6h16M7 12h10M5.5 18h13"/>',
    rechts: '<path d="M4 6h16M10 12h10M7 18h13"/>',
    form: '<circle cx="12" cy="12" r="8.5"/>',
    pfeil: '<path d="M4 18C8 8 12 8 19 8M15 4l4 4-4 4"/>',
    stift: '<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>',
    bild: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 16l5-5 4 4 2.5-2.5 5.5 5.5"/><circle cx="15.5" cy="9.5" r="1.3"/>',
    sicherung: '<path d="M4 13v5.5A1.5 1.5 0 0 0 5.500 20h13a1.500 1.500 0 0 0 1.500-1.500V13M12 4v11M8 11l4 4 4-4"/>',
    rahmen: '<path d="M7 3v18M17 3v18M3 7h18M3 17h18"/>',
    leute: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500M15.500 5.200a3 3 0 0 1 0 5.600M17 13.800c2.400.6 4 2.500 4 5.200"/>',
    verbindung: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    mehr: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    schloss: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  };
</script>

<script>
  let { name } = $props();
</script>

<!-- {@html}: nur die festen Formen von oben, nie Text von Menschen. -->
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html FORMEN[name] ?? ""}</svg>
