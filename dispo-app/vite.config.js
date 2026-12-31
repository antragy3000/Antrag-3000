// Vite baut die Oberflaeche (Svelte) und liefert sie im Entwicklungsmodus
// an das Tauri-Fenster. Eigener Port 1440, damit Dispo gleichzeitig mit
// Antrag 3000 (1420) und Papierkram 3000 (1430) laufen kann.
import { defineConfig, searchForWorkspaceRoot } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";

// Den Dialog-Baustein (Tastatur + Vorleseprogramm) teilen wir mit
// Antrag 3000 statt ihn zu kopieren – so gilt jede Verbesserung ueberall.
// Er liegt ausserhalb dieses Ordners; der Entwicklungs-Server darf darum
// genau DIESE eine Datei zusaetzlich ausliefern (sonst nichts von aussen).
const dialogDatei = fileURLToPath(new URL("../src/lib/dialog.js", import.meta.url));
// Ebenso die Link-Pruefung (nur http/https), seit D2b fuer Ticketlinks.
const sicherheitDatei = fileURLToPath(new URL("../src/lib/sicherheit.js", import.meta.url));
// Und Geldbeträge lesen/anzeigen aus Papierkram 3000, seit D2e für Honorare.
const geldDatei = fileURLToPath(new URL("../papierkram-app/src/lib/geld.js", import.meta.url));
// Und das Programm-Zeichen (Kopf der Leiste, Sperrbildschirm).
const zeichenDatei = fileURLToPath(new URL("../branding/icons/dispo-3000/icon.svg", import.meta.url));

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    port: 1440,
    strictPort: true,
    // Den Rust-Ordner nicht beobachten: Dort schreibt der Compiler waehrend
    // des Bauens, unter Windows sind die Dateien dann gesperrt (EBUSY) und
    // Vite wuerde abstuerzen.
    // Dasselbe gilt fuer release/bau (dort baut veroeffentlichen.ps1).
    watch: { ignored: ["**/src-tauri/**", "**/release/bau/**"] },
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), dialogDatei, sicherheitDatei, geldDatei, zeichenDatei] },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
