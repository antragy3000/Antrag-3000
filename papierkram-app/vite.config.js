// Vite baut die Oberflaeche (Svelte) und liefert sie im Entwicklungsmodus
// an das Tauri-Fenster. Eigener Port 1430, damit Papierkram gleichzeitig
// mit Antrag 3000 (Port 1420) laufen kann.
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  // Den Rust-Ordner nicht beobachten: Dort schreibt der Compiler waehrend
  // des Bauens, unter Windows sind die Dateien dann gesperrt (EBUSY) und
  // Vite wuerde abstuerzen.
  server: { port: 1430, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: { outDir: "dist", emptyOutDir: true },
});
