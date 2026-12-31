# performing soft — Produkt-Icons

Alle Zeichen sprechen dieselbe Sprache: leicht schiefe, abgerundete Balken wie
von Hand gestapelt. Antrag 3000 und Förderer teilen sich den Aktenstapel (nur
umgefärbt). performing soft Admin trägt die Treppe der Dachmarke. Papierkram 3000 und Dispo 3000 haben ein eigenes Motiv, damit
man die Apps auch ohne Farbe auseinanderhält.

## Produkte & Farben

| Produkt          | Ordner             | Farbe (Hex) | Motiv | Icon-Kachel |
|------------------|--------------------|-------------|-------|-------------|
| Antrag 3000      | `antrag-3000/`     | `#2fe0d1`   | Aktenstapel | Dunkle Kachel, Aqua-Marke (Referenz) |
| Papierkram 3000  | `papierkram-3000/` | `#7c5cf5`   | Münzstapel (zwei Stapel) | Violette Kachel, weiße Marke |
| Dispo 3000       | `dispo-3000/`      | `#a3266f`   | Schreibtisch mit zwei Bildschirmen | Beeren-Kachel, weiße Marke |
| Brainstorm 3000  | `brainstorm-3000/` | `#b8420f`   | Wirbelsturm aus Balken | Ziegel-Kachel, weiße Marke |
| Förderer         | `foerderer/`       | `#f5a623`   | Aktenstapel | Gold-Kachel, weiße Marke |
| performing soft Admin | `admin-app/`  | `#4f6df5`   | Treppe der Dachmarke | Blaue Kachel, weiße Marke |
| performing soft  | `performing-soft/` | Türkis, Violett, Beere | Treppe: eine Stufe je App | keine Kachel (Dachmarke) |

## Dateien pro Ordner

- `icon.svg` — App-Icon (Kachel mit Farbe + Marke), vektoriell, beliebig skalierbar
- `mark.svg` — nur die Marke, transparenter Hintergrund, in der Produktfarbe
- `wordmark.svg` — Marke + Name (Papierkram, Dispo, performing soft)
- `icon-16 … icon-1024.png` — gerasterte App-Icons in Standardgrößen (16, 32, 48, 64, 128, 256, 512, 1024 px)
- `performing-soft/mark-16 … mark-512.png` — die Dachmarke gerastert (Favicon, Apple-Touch 180)

## Neu erzeugen

Papierkram, Dispo und performing soft stammen aus `zeichen-bauen.mjs`
(Node + Chrome, keine npm-Pakete):

    node branding/icons/zeichen-bauen.mjs

Antrag, Förderer und Admin fasst das Skript nicht an.

## Verwendung (Tauri / Web)

- **Tauri** (`src-tauri/icons/`): `icon-1024.png` als Quelle;
  für `.icns`/`.ico` z. B. `npx tauri icon ../branding/icons/dispo-3000/icon-1024.png -o src-tauri/icons`
  im App-Ordner.
- **Favicon**: `icon-32.png` / `icon-16.png`, oder `icon.svg` direkt.
- **In der UI**: `icon.svg` (Kachel) oder `mark.svg` (einfarbige Marke).
  Die Dispo-Marke nutzt eine SVG-Maske, damit die zwei Bildschirme auch ohne
  Kachel sauber getrennt sind.

Alle Größen sind aus derselben Vektorquelle gerendert, also pixelscharf.
