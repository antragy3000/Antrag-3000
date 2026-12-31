# ============================================================
# Antrag 3000 - eine neue Version in EINEM Befehl veroeffentlichen.
#
# Macht nacheinander:
#   1. alte Setup-Dateien aufraeumen (sonst landet evtl. die falsche Version
#      im Manifest - der 0.2.0/0.3.0-Stolperstein),
#   2. signiert bauen (npm run tauri build) und nachsehen, dass der Windows-
#      Benutzername nicht im Programm steckt (release\neutrale-pfade.ps1),
#   3. das Update-Manifest latest.json erzeugen,
#   4. Installer + latest.json per SSH/scp auf die NAS in den updates-Ordner
#      hochladen (ueber Tailscale),
#   5. am Server gegenpruefen, dass version/url/Signatur zusammenpassen.
#
# Aufruf (im Projektordner):
#   .\release\veroeffentlichen.ps1 "Was ist neu in dieser Version"
#
# Voraussetzungen:
#   - Signatur-Schluessel unter  $HOME\.tauri\antrag3000.key
#   - SSH-Zugang zur NAS (Tailscale). Ohne SSH-Schluessel fragt scp/ssh nach
#     dem NAS-Passwort - einmal pro Verbindung. (Tipp: einmalig einen
#     SSH-Schluessel einrichten, dann ist der Upload passwortfrei.)
# ============================================================

param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$Notes,

  [string]$SshUser     = "antrag",
  [string]$NasHost     = "sync.antrag3000.de",
  [string]$UpdatesPfad = "/home/antrag/Antrag-3000/server/updates",
  [string]$KeyDatei    = "$HOME\.tauri\antrag3000.key",
  # Endpoint nur zur Schluss-Pruefung (muss zu tauri.conf.json passen).
  [string]$PruefUrl    = "https://sync.antrag3000.de/updates/latest.json",
  # Frisch gebautes Handbuch wird zusaetzlich hierhin kopiert (Desktop).
  [string]$DesktopKopie = "$HOME\Desktop\Benutzerhandbuch Antrag 3000.pdf",
  # Setzen, falls das Handbuch-PDF NICHT neu erzeugt werden soll
  # (z. B. wenn Edge/Ghostscript auf diesem Rechner fehlen).
  [switch]$HandbuchUeberspringen
)

$ErrorActionPreference = "Stop"
# Gebaut wird der zuletzt COMMITTETE Stand, nicht der Arbeitsordner (Gruende in
# release\stand-bereitlegen.ps1). Alle Pfade unten gelten in dessen Ordner.
$vorher = Get-Location
# Auch bei einem Abbruch: zurueck in den Ordner, Passwort aus dem Speicher.
trap {
  Set-Location $vorher
  Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY, Env:\TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
  break
}
$wurzel = Split-Path -Parent $PSScriptRoot
Set-Location (& "$PSScriptRoot\stand-bereitlegen.ps1" -App ".")
. "$PSScriptRoot\neutrale-pfade.ps1"

function Schritt($text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }

# --- Version aus tauri.conf.json lesen ----------------------------------
$conf    = Get-Content "src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json
$version = $conf.version
Write-Host "Version laut tauri.conf.json: $version" -ForegroundColor Green

if (-not (Test-Path $KeyDatei)) {
  throw "Signatur-Schluessel nicht gefunden: $KeyDatei"
}

# --- Schluessel-Passwort sicher abfragen (du tippst es selbst) -----------
$sec  = Read-Host "Passwort des Signatur-Schluessels" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
try {
  $env:TAURI_SIGNING_PRIVATE_KEY          = Get-Content $KeyDatei -Raw
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

# --- 1. Alte Setup-Dateien aufraeumen -----------------------------------
Schritt "1/6  Alte Setup-Dateien aufraeumen"
$nsis = "src-tauri\target\release\bundle\nsis"
if (Test-Path $nsis) {
  Get-ChildItem $nsis -Filter "*-setup.exe*" -ErrorAction SilentlyContinue | ForEach-Object {
    Write-Host "  entferne $($_.Name)"
    Remove-Item $_.FullName -Force
  }
}

# --- 2. Benutzerhandbuch-PDF mit aktueller Version neu erzeugen ----------
# WICHTIG: muss VOR dem Build laufen, weil das PDF in den Installer
# GEBUENDELT wird (resources in tauri.conf.json). Das Bau-Skript traegt die
# Versionsnummer automatisch aus tauri.conf.json ins Handbuch ein, sodass
# Titel- und Fusszeile immer zur ausgelieferten Version passen.
Schritt "2/6  Benutzerhandbuch-PDF neu erzeugen (Version $version)"
if ($HandbuchUeberspringen) {
  Write-Host "  uebersprungen (-HandbuchUeberspringen). Achtung: gebuendeltes PDF bleibt alt." -ForegroundColor Yellow
} else {
  node "docs\handbuch-bauen.mjs"
  if ($LASTEXITCODE -ne 0) {
    throw "Handbuch-Erzeugung fehlgeschlagen (Edge/Ghostscript installiert? Sonst -HandbuchUeberspringen)."
  }
  # Frische Kopie auf den Desktop legen (zum Weitergeben an Pilot-Nutzer:innen).
  $quellPdf = "docs\Benutzerhandbuch Antrag 3000.pdf"
  if ($DesktopKopie -and (Test-Path $quellPdf)) {
    try {
      Copy-Item $quellPdf $DesktopKopie -Force
      Write-Host "  Desktop-Kopie aktualisiert: $DesktopKopie" -ForegroundColor Green
    } catch {
      Write-Host "  (Desktop-Kopie nicht moeglich: $($_.Exception.Message))" -ForegroundColor Yellow
    }
  }
}

# --- 3. Signiert bauen ---------------------------------------------------
Schritt "3/6  Signiert bauen (npm run tauri build)"
$programm = "$(Get-Location)\src-tauri\target\release\antrag-3000.exe"
Invoke-NeutralerBau -Projekt $wurzel -Programm $programm -Oberflaeche "$(Get-Location)\build" -Bau {
  npm run tauri -- build --config $NeutralePruefung
}
if ($LASTEXITCODE -ne 0) { throw "Build fehlgeschlagen. Steht oben ABBRUCH, steckt der Benutzername im Programm." }

# --- 4. Manifest erzeugen ------------------------------------------------
Schritt "4/6  Manifest latest.json erzeugen"
node release/latest-json-bauen.mjs $Notes
if ($LASTEXITCODE -ne 0) { throw "Manifest-Erzeugung fehlgeschlagen." }

# Den frisch gebauten Installer zur aktuellen Version finden.
$setup = Get-ChildItem $nsis -Filter "*$version*-setup.exe" | Select-Object -First 1
if (-not $setup) { throw "Setup-Datei zur Version $version nicht gefunden in $nsis." }
Assert-SetupNeutral $programm $setup.FullName
$latest = "server\updates\latest.json"
if (-not (Test-Path $latest)) { throw "latest.json nicht gefunden: $latest" }

# SHA-256-Pruefsumme erzeugen: damit Pilot-Nutzer:innen die Echtheit der
# .exe auch OHNE Code-Signing-Zertifikat selbst pruefen koennen
# (Get-FileHash <datei> -Algorithm SHA256 und vergleichen).
$hash     = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash.ToLower()
$sumDatei = Join-Path $setup.DirectoryName ($setup.Name + ".sha256")
[IO.File]::WriteAllText($sumDatei, "$hash  $($setup.Name)`n", (New-Object Text.UTF8Encoding($false)))
Write-Host "SHA-256: $hash" -ForegroundColor Green

# --- 5. Hochladen (scp ueber Tailscale) ---------------------------------
Schritt "5/6  Hochladen auf die NAS ($SshUser@$NasHost)"
Write-Host "  -> $($setup.Name)"
Write-Host "  -> $($setup.Name).sha256"
Write-Host "  -> latest.json"
# scp ueberschreibt vorhandene Dateien. Beide Quellen in EINEM Aufruf, damit
# nur EINE Verbindung noetig ist. Der VPS (Debian) hat das SFTP-Subsystem
# aktiv, daher kein -O noetig; mit eingerichtetem SSH-Schluessel passwortfrei.
& scp $setup.FullName $sumDatei $latest "${SshUser}@${NasHost}:${UpdatesPfad}/"
if ($LASTEXITCODE -ne 0) {
  Write-Host "`nUpload fehlgeschlagen." -ForegroundColor Red
  Write-Host "Falls 'Permission denied': der SSH-Benutzer darf nicht direkt in" -ForegroundColor Yellow
  Write-Host "$UpdatesPfad schreiben. Dann einmalig den Ordner schreibbar machen" -ForegroundColor Yellow
  Write-Host "oder die Dateien per File Station ablegen." -ForegroundColor Yellow
  throw "scp-Upload fehlgeschlagen."
}

# --- 6. Am Server gegenpruefen ------------------------------------------
Schritt "6/6  Veroeffentlichung pruefen"
try {
  $m = Invoke-RestMethod -Uri $PruefUrl -TimeoutSec 15
  $url = $m.platforms.'windows-x86_64'.url
  Write-Host "  Server meldet Version: $($m.version)"
  Write-Host "  Installer-URL:         $url"
  if ($m.version -eq $version -and $url -match [regex]::Escape($version)) {
    Write-Host "`n  OK - Version, URL und Manifest passen zusammen." -ForegroundColor Green
  } else {
    Write-Host "`n  ACHTUNG: version/url passen nicht zu $version - bitte pruefen!" -ForegroundColor Red
  }
} catch {
  Write-Host "  (Konnte $PruefUrl nicht abrufen - Server/Tailscale pruefen.)" -ForegroundColor Yellow
}

# Passwort-Variable wieder entfernen.
Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue

Write-Host "`nFertig: $version ist veroeffentlicht. Geraete mit aelterer Version" -ForegroundColor Green
Write-Host "sehen das Update beim naechsten Entsperren (oder per Knopf)." -ForegroundColor Green

& "$wurzel\release\pruefsumme-festhalten.ps1" -SumDatei $sumDatei -Name "antrag-3000-$version-windows"
Set-Location $vorher
