# ============================================================
# Legt den zuletzt COMMITTETEN Stand zum Bauen bereit und gibt den Ordner
# zurueck. Wird von den drei veroeffentlichen.ps1 (Antrag 3000, Foerderer,
# Admin) aufgerufen.
#
# WARUM nicht gleich im Arbeitsordner bauen: Dort liegt oft halbfertige Arbeit
# aus mehreren Sitzungen. Die darf nie in ein ausgeliefertes Programm geraten.
#
# Jedes Programm hat seinen EIGENEN Ordner (release\bau\antrag, \foerderer-app,
# \admin-app). WARUM: Sonst loescht ein zweites Skript dem ersten mitten im Bau
# die Dateien weg. Die Ordner liegen INNERHALB des Projekts: So findet der Bau
# die Bibliotheken (node_modules) des Projekts von selbst. Sie werden jedes Mal
# frisch angelegt.
# ============================================================

param(
  # Ordner der App im Projekt: "." (Antrag 3000), "foerderer-app" oder "admin-app"
  [Parameter(Mandatory = $true)] [string]$App
)

$ErrorActionPreference = "Stop"
$repo   = Split-Path -Parent $PSScriptRoot
$bau    = Join-Path $PSScriptRoot "bau"
$quelle = Join-Path $bau $(if ($App -eq ".") { "antrag" } else { $App })

if (-not (Test-Path (Join-Path $repo "node_modules"))) { throw "node_modules fehlt. Im Projektordner einmal: npm install" }

$commit = git -C $repo rev-parse --short HEAD
if ($LASTEXITCODE -ne 0) { throw "Git nicht gefunden." }
Write-Host "Gebaut wird der committete Stand $commit." -ForegroundColor Green

$pfade = if ($App -eq ".") { @("src", "src-tauri", "static", "docs", "package.json", "package-lock.json") } else { @($App) }
$offen = @(git -C $repo status --porcelain --untracked-files=no -- $pfade)
if ($offen.Count -gt 0) {
  Write-Host "Hinweis: $($offen.Count) geaenderte Dateien sind nicht committet und kommen NICHT mit:" -ForegroundColor Yellow
  $offen | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
}

if (Test-Path $quelle) { Remove-Item $quelle -Recurse -Force }
New-Item -ItemType Directory -Force $quelle | Out-Null
$paket = "$quelle.tar"
git -C $repo archive --format=tar -o $paket HEAD
if ($LASTEXITCODE -ne 0) { throw "Der committete Stand liess sich nicht auspacken." }
& "$env:SystemRoot\System32\tar.exe" -xf $paket -C $quelle
if ($LASTEXITCODE -ne 0) { throw "Der committete Stand liess sich nicht auspacken." }
Remove-Item $paket -Force

return (Resolve-Path (Join-Path $quelle $App)).Path
