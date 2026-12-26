// ============================================================
// Updates: neue Brainstorm-Version suchen, laden und installieren.
// ============================================================
//
// WARUM in Rust und nicht im Fenster: Installieren heisst, ein fremdes
// Programm zu starten. Das Fenster bekommt dafuer keine Rechte, sondern nur
// diese drei engen Befehle (wie in Dispo 3000).
//
// WARUM sicher: Installiert wird nur, was mit dem privaten Schluessel des
// Herausgebers unterschrieben ist (minisign, geprueft vom offiziellen
// Tauri-Baustein). Der oeffentliche Teil steht fest in tauri.conf.json.
// Selbst ein gekaperter Server kann so kein fremdes Programm unterschieben.
//
// WARUM Laden und Installieren getrennt: Das Laden kann scheitern (kein
// Netz). Erst wenn das Paket vollstaendig und geprueft da ist, speichert die
// Oberflaeche fertig - dann erst wird installiert.
//
// Gesendet wird nichts aus den Projekten: Es wird nur eine feste Datei auf dem
// Server gelesen (latest.json) und, auf Wunsch, das Installationsprogramm.

use std::sync::Mutex;
use std::time::Duration;
use tauri_plugin_updater::{Update, UpdaterExt};

/// Ein fertig geladenes, geprueftes Update, das auf "installieren" wartet.
#[derive(Default)]
pub struct Geladen(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(serde::Serialize)]
pub struct Neu {
    version: String,
    notizen: String,
}

const KEINE_VERBINDUNG: &str = "Brainstorm konnte nicht nach einer neuen Version sehen. Bist du mit dem Internet verbunden?";

/// Gibt es eine neuere Version? None = alles aktuell.
#[tauri::command]
pub async fn update_suchen(app: tauri::AppHandle) -> Result<Option<Neu>, String> {
    // Beim Entwickeln wuerde sonst das fertige Programm darueber installiert;
    // fuer den Mac gibt es noch keine Pakete.
    if cfg!(debug_assertions) || !cfg!(windows) {
        return Err("Updates gibt es nur im installierten Brainstorm für Windows.".into());
    }
    let sucher = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let fund = sucher.check().await.map_err(|_| KEINE_VERBINDUNG.to_string())?;
    Ok(fund.map(|u| Neu {
        // Die Notiz ist nur Text zum Anzeigen; begrenzt, falls die Datei kaputt ist.
        notizen: u.body.clone().unwrap_or_default().chars().take(2000).collect(),
        version: u.version,
    }))
}

/// Update laden und Unterschrift pruefen. Installiert noch nichts.
#[tauri::command]
pub async fn update_laden(app: tauri::AppHandle, geladen: tauri::State<'_, Geladen>) -> Result<(), String> {
    let sucher = app.updater().map_err(|e| e.to_string())?;
    let update = sucher
        .check()
        .await
        .map_err(|_| KEINE_VERBINDUNG.to_string())?
        .ok_or("Es gibt keine neuere Version mehr.")?;
    let paket = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|_| "Das Update ließ sich nicht vollständig laden oder ist nicht echt. Es wurde nichts installiert. Prüfe deine Internetverbindung und versuche es noch einmal.".to_string())?;
    *geladen.0.lock().unwrap() = Some((update, paket));
    Ok(())
}

/// Das geladene Update installieren. Unter Windows beendet sich Brainstorm dabei;
/// das Installationsprogramm startet danach die neue Version.
#[tauri::command]
pub async fn update_installieren(geladen: tauri::State<'_, Geladen>) -> Result<(), String> {
    let (update, paket) = geladen.0.lock().unwrap().take().ok_or("Das Update ist noch nicht geladen.")?;
    update
        .install(paket)
        .map_err(|e| format!("Das Update ließ sich nicht installieren. Deine Projekte sind unverändert. ({e})"))
}
