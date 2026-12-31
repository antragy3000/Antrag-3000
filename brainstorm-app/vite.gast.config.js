// Baut die Seite für Gäste (gast/) als feste Dateien nach dist-gast/. Eigener
// Bau, damit nichts vom Programm-Fenster hineingerät und umgekehrt.
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./gast", import.meta.url)),
  base: "./",
  plugins: [svelte()],
  // Nichts als data:-Adresse einbetten: Das verböten die Inhalts-Regeln der Seite.
  build: { outDir: "../dist-gast", emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
});
