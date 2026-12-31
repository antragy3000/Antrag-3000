# ============================================================
# Dispo 3000 - eine neue Version in EINEM Befehl veroeffentlichen.
#
# Aufruf (im Ordner dispo-app):
#   .\release\veroeffentlichen.ps1 "Was ist neu in dieser Version"
#   .\release\veroeffentlichen.ps1 "Probe" -NurBauen     (nichts hochladen)
#   .\release\veroeffentlichen.ps1 "..." -Commit 6709633  (genau diesen Commit bauen)
#
# Gebaut wird immer der zuletzt COMMITTETE Stand, nicht der Arbeitsordner -
# oder mit -Commit genau dieser (aeltere) Commit. WARUM: Andere Sitzungen
# committen weiter, und nicht alles davon darf schon ausgeliefert werden.
# WARUM: Im Arbeitsordner liegt oft halbfertige Arbeit aus mehreren
# Sitzungen. Die darf nie in ein ausgeliefertes Programm geraten.
#
# Schritte:
#   1. Versionsnummer pruefen (muss hoeher sein als die veroeffentlichte)
#      und ob der Server schon zum neuen Dispo passt,
#   2. den committeten Stand nach release\bau\quelle legen,
#   3. Tests, dann signiert bauen und nachsehen, dass der Windows-Benutzername
#      nicht im Programm steckt (release\neutrale-pfade.ps1),
#   4. latest.json (das Update-Manifest) und Pruefsumme erzeugen,
#   5. auf den Server laden: erst der Installer, zuletzt latest.json,
#   6. am Server gegenpruefen.
#
# Voraussetzungen: derselbe Signatur-Schluessel wie bei Antrag 3000
# ($HOME\.tauri\antrag3000.key) und der SSH-Zugang zum Server.
#
# Hat sich auch der Server geaendert (Ordner server\), bricht das Skript ab:
# zuerst den Server aktualisieren, dann Dispo veroeffentlichen.
# ============================================================

param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$Notes,
  [switch]$NurBauen,
  [string]$Commit = "HEAD",

  [string]$SshUser     = "antrag",
  [string]$Server      = "sync.antrag3000.de",
  [string]$RepoPfad    = "/home/antrag/Antrag-3000",
  [string]$UpdatesPfad = "/home/antrag/Antrag-3000/server/updates/dispo",
  [string]$KeyDatei    = "$HOME\.tauri\antrag3000.key",
  [string]$PruefUrl    = "https://sync.antrag3000.de/updates/dispo/latest.json"
)

$ErrorActionPreference = "Stop"
$app    = Split-Path -Parent $PSScriptRoot
$repo   = Split-Path -Parent $app
$bau    = Join-Path $PSScriptRoot "bau"
$quelle = Join-Path $bau "quelle"
$ziel   = Join-Path $bau "ziel"

. (Join-Path $repo "release\neutrale-pfade.ps1")

function Schritt($text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }
function Pruefen($text) { if ($LASTEXITCODE -ne 0) { throw $text } }

# --- 1. Version ----------------------------------------------------------
Schritt "1/6  Versionsnummer pruefen"
$voll = git -C $repo rev-parse --verify --quiet "$Commit^{commit}"
Pruefen "Commit $Commit nicht gefunden."
$Commit = "$voll".Trim()
git -C $repo merge-base --is-ancestor $Commit HEAD
Pruefen "Commit $Commit liegt nicht auf diesem Zweig."
$kurz = git -C $repo rev-parse --short $Commit
$conf = (git -C $repo show "${Commit}:dispo-app/src-tauri/tauri.conf.json") -join "`n" | ConvertFrom-Json
$version = $conf.version
Write-Host "  Gebaut wird Dispo $version aus Commit $kurz" -ForegroundColor Green
if ($Commit -ne "$(git -C $repo rev-parse HEAD)".Trim()) {
  Write-Host "  Hinweis: Das ist NICHT der neueste Commit. Spaetere Commits kommen nicht mit." -ForegroundColor Yellow
}

$offen = @(git -C $repo status --porcelain --untracked-files=no -- dispo-app)
if ($offen.Count -gt 0) {
  Write-Host "  Hinweis: $($offen.Count) geaenderte Dateien in dispo-app sind nicht committet und kommen NICHT mit." -ForegroundColor Yellow
}

$live = $null
try {
  $live = (Invoke-RestMethod -Uri $PruefUrl -TimeoutSec 15).version
} catch {
  $code = 0
  if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
  if ($code -ne 404 -and -not $NurBauen) { throw "Server nicht erreichbar ($PruefUrl). Bitte spaeter noch einmal." }
}
if ($live) {
  Write-Host "  Auf dem Server liegt: $live"
  if ([version]$version -le [version]$live -and -not $NurBauen) {
    throw "Version $version ist nicht hoeher als die veroeffentlichte $live. Erst die Nummer erhoehen (node release/version.mjs fix) und committen."
  }
} else {
  Write-Host "  Noch keine Version veroeffentlicht."
}

# Passt der Server dazu? WARUM: Eine neue Dispo kann Dinge schicken, die ein
# alter Server noch nicht kennt und ablehnt. Verglichen wird der Ordner server\
# mit dem Stand, der auf dem Server ausgecheckt ist.
if (-not $NurBauen) {
  $serverCommit = "$(& ssh "${SshUser}@${Server}" "git -C '$RepoPfad' rev-parse HEAD")".Trim()
  $bekannt = $false
  if ($LASTEXITCODE -eq 0 -and $serverCommit -match '^[0-9a-f]{40}$') {
    git -C $repo cat-file -e "$serverCommit^{commit}"
    $bekannt = ($LASTEXITCODE -eq 0)
  }
  if ($bekannt) {
    $anders = @(git -C $repo diff --name-only $serverCommit $Commit -- server)
    if ($anders.Count -gt 0) {
      Write-Host "  Auf dem Server liegt $($serverCommit.Substring(0,7)). Seitdem geaendert:" -ForegroundColor Yellow
      $anders | ForEach-Object { Write-Host "    $_" -ForegroundColor Yellow }
      throw "Erst den Server aktualisieren, dann Dispo veroeffentlichen. Es wurde nichts gebaut."
    }
    Write-Host "  Server ist auf demselben Stand." -ForegroundColor Green
  } else {
    Write-Host "  Der Stand des Servers liess sich nicht feststellen." -ForegroundColor Yellow
    if ((Read-Host "  Ist der Server aktuell? Dann 'ja' eingeben") -ne "ja") { throw "Abgebrochen. Es wurde nichts gebaut." }
  }
}

# Passt der Schluessel zum eingebauten oeffentlichen Teil? WARUM: Das Bau-
# Werkzeug warnt bei einem falschen Schluessel nur. Die Geraete wuerden dann
# jedes kuenftige Update ablehnen.
if (-not (Test-Path $KeyDatei)) { throw "Signatur-Schluessel nicht gefunden: $KeyDatei" }
if (-not (Test-Path "$KeyDatei.pub")) { throw "Oeffentlicher Schluessel nicht gefunden: $KeyDatei.pub" }
if ((Get-Content "$KeyDatei.pub" -Raw).Trim() -ne $conf.plugins.updater.pubkey) {
  throw "Der Schluessel $KeyDatei passt nicht zu Dispo (tauri.conf.json). Es wurde nichts gebaut."
}
Write-Host "  Signatur-Schluessel passt." -ForegroundColor Green

# --- 2. Sauberen Stand bereitlegen ---------------------------------------
# Der Ordner liegt INNERHALB des Projekts: So findet der Bau die Bibliotheken
# (node_modules) des Projekts von selbst, ohne Kopie und ohne Verknuepfung.
Schritt "2/6  Committeten Stand bereitlegen"
if (-not (Test-Path (Join-Path $repo "node_modules"))) { throw "node_modules fehlt. Im Projektordner einmal: npm install" }
if (Test-Path $quelle) { Remove-Item $quelle -Recurse -Force }
New-Item -ItemType Directory -Force $quelle | Out-Null
$paket = Join-Path $bau "stand.tar"
git -C $repo archive --format=tar -o $paket $Commit
Pruefen "Der committete Stand liess sich nicht auspacken."
& "$env:SystemRoot\System32\tar.exe" -xf $paket -C $quelle
Pruefen "Der committete Stand liess sich nicht auspacken."
Remove-Item $paket -Force
Write-Host "  bereit: $quelle"

$nsis = Join-Path $ziel "release\bundle\nsis"
if (Test-Path $nsis) { Get-ChildItem $nsis | Remove-Item -Force }

# --- 3. Testen und bauen -------------------------------------------------
Push-Location (Join-Path $quelle "dispo-app")
try {
  Schritt "3/6  Tests, dann signiert bauen (dauert einige Minuten)"
  npm test --silent | Out-Null
  Pruefen "Tests fehlgeschlagen - es wird nichts gebaut."
  Write-Host "  Tests in Ordnung." -ForegroundColor Green

  # Nur im Speicher und nur waehrend des Bauens.
  $sec  = Read-Host "Passwort des Signatur-Schluessels (derselbe wie bei Antrag 3000)" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try {
    $env:TAURI_SIGNING_PRIVATE_KEY          = Get-Content $KeyDatei -Raw
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    $env:CARGO_TARGET_DIR = $ziel
    Invoke-NeutralerBau -Projekt $repo -Programm (Join-Path $ziel "release\dispo-3000.exe") -Oberflaeche (Join-Path $quelle "dispo-app\dist") -Bau {
      npm run tauri -- build --bundles nsis --config src-tauri/tauri.release.conf.json --config $NeutralePruefung
    }
    Pruefen "Bauen fehlgeschlagen. Steht oben ABBRUCH, steckt der Benutzername im Programm; sonst: Stimmt das Passwort?"
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY, Env:\TAURI_SIGNING_PRIVATE_KEY_PASSWORD, Env:\CARGO_TARGET_DIR -ErrorAction SilentlyContinue
  }
} finally {
  Pop-Location
}

# --- 4. Manifest und Pruefsumme ------------------------------------------
Schritt "4/6  Update-Manifest und Pruefsumme"
$setup = Get-ChildItem $nsis -Filter "*_${version}_*-setup.exe" | Select-Object -First 1
if (-not $setup) { throw "Installer zu Version $version nicht gefunden in $nsis." }
Assert-SetupNeutral (Join-Path $ziel "release\dispo-3000.exe") $setup.FullName
$latest = Join-Path $bau "latest.json"
node (Join-Path $PSScriptRoot "latest-json-bauen.mjs") $version $nsis $latest $Notes
Pruefen "latest.json liess sich nicht erzeugen."
$hash     = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash.ToLower()
$sumDatei = "$($setup.FullName).sha256"
[IO.File]::WriteAllText($sumDatei, "$hash  $($setup.Name)`n", (New-Object Text.UTF8Encoding($false)))
Write-Host "  SHA-256: $hash" -ForegroundColor Green

if ($NurBauen) {
  Write-Host "`nNur gebaut, nichts hochgeladen:" -ForegroundColor Green
  Write-Host "  $($setup.FullName)"
  return
}

# --- 5. Hochladen --------------------------------------------------------
# latest.json zuletzt: Erst wenn der Installer ganz da ist, erfahren die
# Geraete von der neuen Version.
Schritt "5/6  Hochladen ($SshUser@$Server)"
& ssh "${SshUser}@${Server}" "mkdir -p '$UpdatesPfad'"
Pruefen "Der Ordner $UpdatesPfad liess sich nicht anlegen."
& scp $setup.FullName $sumDatei "${SshUser}@${Server}:${UpdatesPfad}/"
Pruefen "Hochladen des Installers fehlgeschlagen. Es wurde nichts veroeffentlicht."
& scp $latest "${SshUser}@${Server}:${UpdatesPfad}/"
Pruefen "Hochladen von latest.json fehlgeschlagen. Die alte Version gilt weiter."

# --- 6. Gegenpruefen -----------------------------------------------------
Schritt "6/6  Am Server pruefen"
$m   = Invoke-RestMethod -Uri $PruefUrl -TimeoutSec 15
$url = $m.platforms.'windows-x86_64'.url
$kopf = Invoke-WebRequest -Uri $url -Method Head -UseBasicParsing -TimeoutSec 30
$laenge = [int64]("$($kopf.Headers['Content-Length'])")
if ($m.version -ne $version -or $laenge -ne $setup.Length) {
  throw "Der Server meldet $($m.version) mit $laenge Bytes, erwartet $version mit $($setup.Length) Bytes. Bitte melden."
}
Write-Host "  Version $($m.version) liegt vollstaendig bereit." -ForegroundColor Green
Write-Host "`nFertig: Dispo $version ist veroeffentlicht (Commit $kurz)." -ForegroundColor Green
Write-Host "Zum Verteilen an neue Geraete: $url"
