// Vite baut die Oberfläche (Svelte) und liefert sie im Entwicklungsmodus an
// das Tauri-Fenster. Eigener Port 1450, damit Brainstorm gleichzeitig mit
// Antrag 3000 (1420), Papierkram 3000 (1430) und Dispo 3000 (1440) laufen kann.
import { defineConfig, searchForWorkspaceRoot } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";

// Bausteine, die wir mit den anderen Programmen TEILEN statt zu kopieren – so
// gilt jede Verbesserung überall. Sie liegen außerhalb dieses Ordners; der
// Entwicklungs-Server darf darum genau DIESE Dateien zusätzlich ausliefern.
const GETEILT = [
  "../src/lib/dialog.js", // Dialog-Verhalten (Tastatur, Vorleseprogramm) aus Antrag 3000
  "../dispo-app/src/lib/Dialog.svelte", // Bearbeiten-Fenster aus Dispo
  "../dispo-app/src/lib/OrgOeffnen.svelte", // gesperrte Organisation öffnen
  "../dispo-app/src/lib/sperrname.js", // Namensschild für den Sperrbildschirm
  "../gemeinsam/oberflaeche/codeFeld.js", // Code-Felder: groß und mit Bindestrichen
  "../branding/icons/brainstorm-3000/icon.svg", // Programm-Zeichen
].map((p) => fileURLToPath(new URL(p, import.meta.url)));

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    port: 1450,
    strictPort: true,
    // Den Rust-Ordner nicht beobachten: Dort schreibt der Compiler während des
    // Bauens, unter Windows sind die Dateien dann gesperrt (EBUSY) und Vite
    // würde abstürzen.
    watch: { ignored: ["**/src-tauri/**"] },
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), ...GETEILT] },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
