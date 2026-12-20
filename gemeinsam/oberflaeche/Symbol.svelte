<script>
  // Gezeichnete Symbole des gemeinsamen Rahmens (Linien wie in Antrag 3000).
  // Immer nur Schmuck: Die Beschriftung steht daneben, darum aria-hidden.
  let { name } = $props();
</script>

<svg class="ps-symbol" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  {#if name === "sperren"}
    <rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  {:else if name === "einstellungen"}
    <circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
  {:else if name === "sicherung"}
    <path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z" /><path d="m9 12 2 2 4-4" />
  {:else if name === "handbuch"}
    <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14.5H7.5A2.5 2.5 0 0 0 5 20z" /><path d="M5 20a1.5 1.5 0 0 0 1.5 1.5H19" /><path d="M9 7.5h6" />
  {/if}
</svg>

<style>
  .ps-symbol{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
</style>
