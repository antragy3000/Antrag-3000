<script module>
  // Kleine Strich-Symbole (aus dem Entwurf). Immer nur Schmuck neben einem
  // Text, darum für Vorleseprogramme unsichtbar.
  const FORMEN = {
    tafel: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 8h4v4H7zM14 9h3M14 13h3M9 21h6"/>',
    moodboard: '<rect x="3" y="3" width="8" height="11" rx="1"/><rect x="13" y="3" width="8" height="6" rx="1"/><rect x="3" y="16" width="8" height="5" rx="1"/><rect x="13" y="11" width="8" height="10" rx="1"/>',
    zeitplan: '<path d="M3 6h9M8 12h10M14 18h7"/><path d="M3 3v18" stroke-width="1.2"/>',
    schloss: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  };
</script>

<script>
  let { name } = $props();
</script>

<!-- {@html}: nur die festen Formen von oben, nie Text von Menschen. -->
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html FORMEN[name] ?? ""}</svg>
