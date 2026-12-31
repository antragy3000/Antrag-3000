# ============================================================
# Haelt den Windows-Benutzernamen aus den fertigen Programmen heraus.
# Wird von den veroeffentlichen.ps1 eingebunden:  . "...\release\neutrale-pfade.ps1"
#
# WARUM: Rust schreibt zu jeder Fehlerstelle den Pfad der Quelldatei ins
# Programm (C:\Users\<Name>\.cargo\...). Beim Bau werden diese Pfade durch
# neutrale Namen ersetzt, danach wird nachgesehen, ob es geklappt hat.
#
# Laeuft mit Windows PowerShell 5.1 (deshalb nur ASCII in dieser Datei).
# ============================================================

$NeutralePfadeOrdner = $PSScriptRoot

# Schalter fuer den Rust-Bau. Es gilt die LETZTE passende Ersetzung, deshalb das
# Allgemeine zuerst. Getrennt wird mit dem Zeichen 0x1f (CARGO_ENCODED_RUSTFLAGS)
# statt mit Leerzeichen (RUSTFLAGS): Der Projektpfad enthaelt selbst eines.
function Get-NeutralePfade([string]$Projekt) {
  $benutzer = $env:USERPROFILE
  $cargo  = if ($env:CARGO_HOME)  { $env:CARGO_HOME }  else { Join-Path $benutzer ".cargo" }
  $rustup = if ($env:RUSTUP_HOME) { $env:RUSTUP_HOME } else { Join-Path $benutzer ".rustup" }
  $schalter = foreach ($p in @(@($benutzer, "benutzer"), @($cargo, "cargo"), @($rustup, "rustup"), @($Projekt, "projekt"))) {
    "--remap-path-prefix=$($p[0].TrimEnd('\'))=$($p[1])"
  }
  $schalter -join [string][char]0x1f
}

# Fuehrt den Bau-Befehl mit neutralen Pfaden aus. Der Befehl muss
#   --config $NeutralePruefung
# enthalten: Dann prueft Tauri das fertige Programm VOR dem Verpacken und
# Unterschreiben und bricht bei einem Treffer ab.
# Die Variablen gelten nur waehrend des Bauens, auch bei einem Abbruch.
$NeutralePruefung = Join-Path $NeutralePfadeOrdner "benutzername-pruefen.conf.json"
function Invoke-NeutralerBau {
  param(
    [Parameter(Mandatory = $true)] [string]$Projekt,
    [Parameter(Mandatory = $true)] [string]$Programm,      # die .exe, die entsteht
    [Parameter(Mandatory = $true)] [string]$Oberflaeche,   # Ordner aus frontendDist
    [Parameter(Mandatory = $true)] [scriptblock]$Bau
  )
  $neu = @{
    CARGO_ENCODED_RUSTFLAGS = Get-NeutralePfade $Projekt
    A3K_PRUEFER             = Join-Path $NeutralePfadeOrdner "benutzername-pruefen.mjs"
    A3K_PRUEF_EXE           = [IO.Path]::GetFullPath($Programm)
    A3K_PRUEF_OBERFLAECHE   = [IO.Path]::GetFullPath($Oberflaeche)
  }
  $alt = @{}
  foreach ($n in $neu.Keys) { $alt[$n] = [Environment]::GetEnvironmentVariable($n) }
  try {
    foreach ($n in $neu.Keys) { Set-Item "Env:\$n" $neu[$n] }
    & $Bau
  } finally {
    foreach ($n in $neu.Keys) {
      if ($null -eq $alt[$n]) { Remove-Item "Env:\$n" -ErrorAction SilentlyContinue } else { Set-Item "Env:\$n" $alt[$n] }
    }
  }
}

# Prueft das fertige Setup, auch ausgepackt. Bei einem Treffer werden Setup und
# Unterschrift geloescht, damit sie niemand versehentlich hochlaedt.
function Assert-SetupNeutral([string]$Programm, [string]$Setup) {
  Write-Host "  Setup auf den Benutzernamen pruefen ..."
  node (Join-Path $NeutralePfadeOrdner "benutzername-pruefen.mjs") $Programm $Setup
  if ($LASTEXITCODE -ne 0) {
    Remove-Item -LiteralPath $Setup, "$Setup.sig" -Force -ErrorAction SilentlyContinue
    throw "Der Windows-Benutzername steckt im Setup, oder die Pruefung ging nicht. Das Setup wurde geloescht, nichts wurde hochgeladen."
  }
}
