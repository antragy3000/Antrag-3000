---
name: performing soft – Website
description: Probebühnen-Boden von oben, mit farbigem Klebeband markiert
colors:
  boden: "#e6e7e3"
  fuge: "#d3d5d0"
  gaffa: "#fbfbf8"
  tinte: "#14232e"
  tinte-2: "#33444f"
  tinte-leise: "#4a5862"
  band-antrag: "#0b8175"
  band-papierkram: "#5b3cc4"
  band-dispo: "#a3266f"
  text-antrag: "#075f56"
  text-papierkram: "#4a2fa6"
  text-dispo: "#7d1d55"
  band-gelb: "#f2c230"
  knopf-text: "#ffffff"
  knopf-hover: "#0a7167"
  dunkel-boden: "#17191b"
  dunkel-fuge: "#23262a"
  dunkel-gaffa: "#2a2d30"
  dunkel-tinte: "#eceee9"
  dunkel-tinte-2: "#c3c9cc"
  dunkel-tinte-leise: "#a4adb2"
  dunkel-band-antrag: "#2fe0d1"
  dunkel-band-papierkram: "#a993ff"
  dunkel-band-dispo: "#e2559f"
  dunkel-text-antrag: "#2fe0d1"
  dunkel-text-papierkram: "#b3a0ff"
  dunkel-text-dispo: "#f283c0"
  dunkel-band-gelb: "#d9a91c"
  dunkel-knopf-text: "#0d1a22"
  dunkel-knopf-hover: "#8ff0e7"
typography:
  display:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "clamp(2.6rem, 6.2vw, 5rem)"
    fontWeight: 800
    lineHeight: 0.98
    letterSpacing: "-0.022em"
  headline:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "clamp(2rem, 4vw, 3.2rem)"
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.35rem"
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Permanent Marker, Segoe Print, cursive"
    fontSize: "1.05rem"
    fontWeight: 400
    lineHeight: 1.3
rounded:
  band: "1.5px"
  zone: "3px"
  knopf: "6px"
components:
  knopf:
    backgroundColor: "{colors.tinte}"
    textColor: "{colors.knopf-text}"
    rounded: "{rounded.knopf}"
    padding: "16px 26px"
  knopf-hover:
    backgroundColor: "{colors.knopf-hover}"
  gaffa:
    backgroundColor: "{colors.gaffa}"
    textColor: "{colors.tinte}"
    typography: "{typography.label}"
    padding: "5px 16px 6px"
---

# Design System: performing soft – Website

> **Gilt nur für `website/`.** Die Programme (Antrag 3000, Papierkram 3000,
> Dispo 3000, Admin, Förderer) haben ihre eigene Gestaltung: `design/tokens.css`.
> Kein Tanzboden, kein Klebeband, keine Marker-Schrift in den Programmen.
>
> Quelle der Werte ist `website/style.css`. Der Block zwischen `>>> TOKENS` und
> `<<< TOKENS` kommt aus `design/tokens.css` (`npm run tokens`) und wird nie von
> Hand geändert. Weicht diese Datei vom Stylesheet ab, gilt das Stylesheet.

## Overview

**Creative North Star: „Der Tanzboden“**

Die Seite ist der Boden einer Probebühne, von oben gesehen: grauer Tanzteppich
in Bahnen, darauf Markierungen aus Klebeband. Jedes Programm hat seine Stelle auf
dem Boden, in seiner Farbe. Kurze Beschriftungen stehen mit Filzstift auf hellem
Gaffa. Wer am Theater arbeitet, erkennt das sofort; alle anderen lesen eine
ruhige, gut sortierte Seite.

Das Band ordnet: Es zeigt, welche Farbe zu welchem Programm gehört, was nacheinander
kommt und welche Daten wohin gehen. Es ist nie bloß Deko-Muster.

**Merkmale:**
- viel freier Boden, keine Karten-Raster
- eine Farbe je Programm, überall dieselbe
- Dunkelmodus = schwarzer Bühnen-Tanzteppich, folgt der Geräte-Einstellung
- genau eine Bewegung: Auf der Startseite rollt das Band einmal aus

## Colors

Neutraler Boden, dunkle Tinte, drei kräftige Bandfarben.

### Primary
- **Türkis** (`--band-antrag`): Antrag 3000.
- **Violett** (`--band-papierkram`): Papierkram 3000.
- **Beere** (`--band-dispo`): Dispo 3000.

Für Schrift gibt es eigene Töne (`--text-antrag` usw.), weil die Bandfarben dafür
nicht überall genug Kontrast haben.

### Secondary
- **Markiergelb** (`--band-gelb`): nur für „verschlüsselt“ und für
  Ausfüll-Hinweise auf den rechtlichen Seiten.

### Neutral
- **Tanzteppich** (`--boden`), **Naht** (`--fuge`), **Gaffa** (`--gaffa`)
- **Tinte** (`--tinte`) für Überschriften, `--tinte-2` für Fließtext,
  `--tinte-leise` für Nebensätze

### Named Rules
**Die 4,5-Regel.** Jede Schrift hat mindestens 4,5 : 1 Kontrast, in beiden Modi.
Gemessen am 13.12.2026 auf allen sieben Seiten: niedrigster Wert 5,90 (hell) und
5,79 (dunkel); kleine Zeile im Knopf beim Überfahren 5,3. Neue Farben vorher
nachrechnen. Transparenz (`opacity`) auf Schrift mitrechnen.

**Die Ein-Programm-eine-Farbe-Regel.** Eine Programmfarbe steht nie für etwas
anderes als dieses Programm. Einzige Ausnahme: das Türkis des Knopfes (beim
Überfahren, im Dunkelmodus ständig), denn Türkis ist zugleich die Grundfarbe der Marke.

## Typography

**Display + Body Font:** Archivo (Ersatz: System-Schrift)
**Label Font:** Permanent Marker (Ersatz: Segoe Print)

Archivo trägt alles, vom großen Titel bis zum Kleingedruckten. Der Filzstift ist
eine Stimme am Rand.

### Hierarchy
- **Display** (800, `clamp(2.6rem, 6.2vw, 5rem)`): Titel der Startseite;
  Programmseiten etwas kleiner (`clamp(2.4rem, 5.4vw, 4.4rem)`).
- **Headline** (800, `clamp(2rem, 4vw, 3.2rem)`): Abschnitte.
- **Title** (800, 1.35rem): Schritte, Funktionen, Zwischentitel.
- **Body** (400, 1.0625rem, Zeilenhöhe 1.6): höchstens etwa 38em breit,
  rechtliche Texte 70ch.
- **Label** (Permanent Marker, 1 bis 1.5rem): Gaffa-Schildchen.

### Named Rules
**Die Schildchen-Regel.** Permanent Marker nur auf Gaffa und nur für wenige Wörter.
Nie für Sätze, Knöpfe oder Navigation.

**Die Langwort-Regel.** Deutsche Titel sind oft ein einziges langes Wort
(„Datenschutzerklärung“). Jeden neuen Titel bei 320 px Breite ansehen: `body` hat
`overflow-x: hidden`, Überstehendes wird darum lautlos abgeschnitten.

Beide Schriften liegen in `website/schrift/`, mit Lizenztexten. Nichts kommt von
fremden Servern.

## Layout

- Inhalt höchstens 1200px breit (`--breite`), Rand `clamp(20px, 5vw, 64px)`.
- Nähte alle 320px (`--bahn`), unter 900px je halbe Bildschirmbreite.
- Zwei Umbrüche: **900px** (alles einspaltig, der Ablauf läuft senkrecht) und
  **520px** (kleinere Kreuze, dünnere Zonen-Ränder).
- Abschnitte haben viel Luft (`clamp(56px, 9vh, 104px)` darüber).
- Geprüfte Breiten: 320, 375, 768, 1024, 1280.

## Elevation & Depth

Alles liegt flach auf dem Boden. Schatten sind nur so tief, wie Klebeband dick ist.

### Shadow Vocabulary
- **Band** (`filter: drop-shadow(0 1px 1px var(--gaffa-schatten))`): alles Geklebte.
  `filter` statt `box-shadow`, damit der Schatten der Risskante folgt.
- **Knopf** (`0 2px 4px rgba(0,0,0,.18)`, beim Überfahren `0 6px 14px rgba(0,0,0,.2)`):
  das Einzige, was vom Boden abhebt.

## Shapes

- **Farbiges Band:** gerade Kanten (1.5px), Gewebe-Struktur (`--tape-textur`),
  um höchstens 3 Grad gedreht. **Keine Risskante** (Entscheidung 12.12.2026).
- **Gaffa-Schildchen:** gleiche Gewebe-Struktur, Enden gerissen (`clip-path`).
- **Zonen:** rundum abgeklebtes Rechteck, 14px Band (Handy 10px), Ecke 3px.

## Components

### Knopf (`.knopf`)
Dunkle Tinte, im Dunkelmodus Türkis; Ecke 6px, Innenabstand 16px 26px. Beim
Überfahren dunkleres Türkis und 2px nach oben. Eine Hauptaktion je Abschnitt. In
`<small>` steht, was man bekommt („0.7.0 für Windows“, „per Mail“).

### Kreuz (`.kreuz`) und Markierung (`.spike`)
Zwei Bänder über Kreuz in der Programmfarbe, reiner Schmuck (`aria-hidden`). Das
Programm-Zeichen steht **neben dem Namen**, nie auf dem Kreuz.

### Gaffa-Schildchen (`.gaffa`)
Für Status („In Entwicklung · Pilot“), Schrittnummern und Zonen-Titel.

### Zone (`.zone`)
Zeigt, was wohin geht. Der Rand trägt die Bedeutung, der Titel sagt sie in Worten:
- weiß = bleibt auf dem Gerät
- gelb = geht nur verschlüsselt raus
- gestrichelt = liegt lesbar auf dem Server
- Programmfarbe (`.zone--app`) = Laden oder Pilot anfragen

### Ablauf (`.ablauf`)
Drei Schritte auf einer Bandlinie. Nur verwenden, wenn die Reihenfolge zählt.

### Funktionen (`.funktionen`)
Stichwort und ein Satz, davor ein kurzes Stück Band. Keine Kästen.

### Navigation
Unterstrichene Links, die aktuelle Seite mit dickerem Strich
(`aria-current="page"`). Einzeln stehende Links haben Innenabstand, damit man sie
mit dem Daumen trifft (mindestens 24px hoch).

### Fokus
3px Rahmen in Tinte mit 4px Abstand. Erstes Ziel jeder Seite: „Zum Inhalt springen“.

## Do's and Don'ts

### Do:
- **Do** Aussagen über Daten am Code prüfen, bevor sie auf die Seite kommen:
  `src/lib/sync.js` (Antrag 3000) und `dispo-app/src/lib/stufen.js` (Dispo 3000).
  Startseite und `datenschutz.html` müssen dasselbe sagen.
- **Do** beim Veröffentlichen einer neuen Version von Antrag 3000 alle Stellen mit
  der Versionsnummer ändern (`index.html`, `antrag.html`, `code-signing.html`).
  Download und Prüfsumme müssen immer dieselbe Version meinen.
- **Do** jede Änderung bei 375px, am Laptop und im Dunkelmodus ansehen.
- **Do** Farben nur über die Variablen verwenden.

### Don't:
- **Don't** fremde Schriften, Skripte, Zähler oder eingebettete Inhalte laden.
- **Don't** `style="…"` in die Seiten schreiben; alles steht in `style.css`.
- **Don't** weitere Bewegung hinzufügen. `prefers-reduced-motion` schaltet auch die
  eine vorhandene ab.
- **Don't** Funktionen nennen, die es noch nicht gibt.
- **Don't** farbiges Band mit Risskante oder ein Programm-Zeichen auf dem Kreuz.
