// Vite baut die Oberflaeche (Svelte) und liefert sie im Entwicklungsmodus
// an das Tauri-Fenster. Eigener Port 1430, damit Papierkram gleichzeitig
// mit Antrag 3000 (Port 1420) laufen kann.
import { defineConfig, searchForWorkspaceRoot } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";

// Den Dialog-Baustein (Tastatur + Vorleseprogramm) teilen wir mit Antrag 3000
// statt ihn zu kopieren – so gilt jede Verbesserung ueberall (wie bei Dispo).
// Er liegt ausserhalb dieses Ordners; der Entwicklungs-Server darf darum genau
// DIESE eine Datei zusaetzlich ausliefern (sonst nichts von aussen).
const dialogDatei = fileURLToPath(new URL("../src/lib/dialog.js", import.meta.url));
// Und das Programm-Zeichen (Kopf der Leiste, Sperrbildschirm).
const zeichenDatei = fileURLToPath(new URL("../branding/icons/papierkram-3000/icon.svg", import.meta.url));

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  // Den Rust-Ordner nicht beobachten: Dort schreibt der Compiler waehrend
  // des Bauens, unter Windows sind die Dateien dann gesperrt (EBUSY) und
  // Vite wuerde abstuerzen.
  server: {
    port: 1430,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), dialogDatei, zeichenDatei] },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
