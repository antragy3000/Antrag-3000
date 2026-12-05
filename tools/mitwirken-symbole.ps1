# Symbole für die Handy-Seite „Meine Termine“ (Dispo 3000, W3 Schritt 2).
#
# Zeichnet ein schlichtes weißes Kalenderblatt auf Beere (#a3266f) und legt
# die PNG-Dateien in server/mitwirken/ ab. Nur Windows-Bordmittel
# (System.Drawing) – keine zusätzliche Abhängigkeit.
#
# PLATZHALTER: Das eigene Dispo-Logo kommt in einem eigenen Schritt. Dann
# einfach die Zeichnung unten ersetzen (oder die PNGs direkt austauschen –
# Größen und Dateinamen müssen bleiben, der Test prüft sie).
#
# Das Zeichen bleibt innerhalb der inneren 80 % (Kreis mit Radius 40 %), damit
# Android es bei „maskable“ (rund/abgerundet zugeschnitten) nicht abschneidet.
#
#   Aufruf aus dem Projektordner:  powershell -File tools/mitwirken-symbole.ps1

Add-Type -AssemblyName System.Drawing
$ziel = Join-Path $PSScriptRoot "..\server\mitwirken"

$beere = [System.Drawing.ColorTranslator]::FromHtml("#a3266f")
$weiss = [System.Drawing.Color]::White

function Abgerundet([single]$x, [single]$y, [single]$b, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $b - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $b - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Symbol([int]$groesse, [string]$datei) {
  $bild = New-Object System.Drawing.Bitmap($groesse, $groesse, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bild)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  # Gezeichnet wird auf einem 512er-Raster, dann skaliert.
  $g.ScaleTransform($groesse / 512, $groesse / 512)
  $g.Clear($beere)

  $weissPinsel = New-Object System.Drawing.SolidBrush($weiss)
  $beerePinsel = New-Object System.Drawing.SolidBrush($beere)

  # Blatt
  $blatt = Abgerundet 136 156 240 224 30
  $g.FillPath($weissPinsel, $blatt)
  # Ringe oben
  foreach ($x in 190, 298) { $g.FillPath($weissPinsel, (Abgerundet $x 122 24 64 12)) }
  # Trennlinie unter dem Kopf des Blatts
  $g.FillRectangle($beerePinsel, 136, 206, 240, 14)
  # Tage: 3 × 2 Kästchen, eines gefüllt (= „dein Termin“)
  $i = 0
  foreach ($y in 244, 304) {
    foreach ($x in 166, 238, 310) {
      if ($i -eq 4) { $g.FillPath($beerePinsel, (Abgerundet $x $y 36 36 6)) }
      else {
        $stift = New-Object System.Drawing.Pen($beere, 8)
        $g.DrawPath($stift, (Abgerundet ($x + 4) ($y + 4) 28 28 4))
      }
      $i++
    }
  }

  $g.Dispose()
  $bild.Save((Join-Path $ziel $datei), [System.Drawing.Imaging.ImageFormat]::Png)
  $bild.Dispose()
  Write-Output "  $datei ($groesse x $groesse)"
}

Write-Output "Symbole nach server/mitwirken:"
Symbol 192 "symbol-192.png"
Symbol 512 "symbol-512.png"
# iPhone: 180 x 180, ohne Transparenz (iOS rundet die Ecken selbst ab).
Symbol 180 "apple-touch-icon.png"
