// Einladung als Datei (Schritt B7d-4): Damit bekommt ein weiterer Rechner den
// Schlüssel, der ihm noch fehlt – für EIN Projekt („nur Eingeladene“) oder für
// alles, was mit dem ganzen Team geteilt ist.
//
// WARUM Datei UND Code: Die Datei ist mit dem Code verschlossen (teilen.rs).
// Schickt man die Datei per Mail und sagt den Code am Telefon, nützt eine
// abgefangene Mail allein niemandem. Beides geht nie über den Team-Server.

use crate::teilen::{self, Einladung};
use crate::uebergabe;
use serde::Serialize;
use std::io::Read;
use tauri_plugin_dialog::DialogExt;

const ENDUNG: &str = "brainstorm-einladung";
const MAX_BYTES: u64 = 64 * 1024;

#[derive(Serialize)]
pub struct Erstellt {
    pfad: String,
    /// Wird einmal angezeigt und nirgends gespeichert.
    code: String,
}

async fn nebenher<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| format!("Abgebrochen: {e}"))?
}

/// Der Name des Projekts steht absichtlich nicht im Dateinamen: Den sähe jeder,
/// durch dessen Hände die Mail geht.
fn dateiname(e: &Einladung) -> String {
    format!("Einladung {}.{ENDUNG}", if e.fuer == teilen::FUERS_TEAM { "Team" } else { "Projekt" })
}

/// Einladung verschließen und mit „Speichern unter“ ablegen. None bei Abbruch.
#[tauri::command]
pub async fn einladung_speichern(app: tauri::AppHandle, einladung: Einladung) -> Result<Option<Erstellt>, String> {
    nebenher(move || {
        let code = uebergabe::code_erzeugen();
        let bytes = teilen::einladung_versiegeln(&einladung, &code)?;
        let gewaehlt = app.dialog().file().set_title("Einladung speichern").set_file_name(dateiname(&einladung)).add_filter("Brainstorm-Einladung", &[ENDUNG]).blocking_save_file();
        let Some(fp) = gewaehlt else { return Ok(None) };
        let mut ziel = fp.into_path().map_err(|e| format!("Speicherort ungültig: {e}"))?;
        if ziel.extension().and_then(|e| e.to_str()) != Some(ENDUNG) {
            ziel.as_mut_os_string().push(format!(".{ENDUNG}"));
        }
        std::fs::write(&ziel, bytes).map_err(|e| format!("Die Einladung ließ sich nicht speichern: {e}"))?;
        Ok(Some(Erstellt { pfad: ziel.display().to_string(), code }))
    })
    .await
}

/// „Öffnen“-Fenster für eine Einladung. -> Pfad, oder None bei Abbruch
#[tauri::command]
pub async fn einladung_waehlen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    nebenher(move || {
        let Some(fp) = app.dialog().file().set_title("Einladung öffnen").add_filter("Brainstorm-Einladung", &[ENDUNG]).blocking_pick_file() else { return Ok(None) };
        Ok(Some(fp.into_path().map_err(|e| format!("Datei ungültig: {e}"))?.display().to_string()))
    })
    .await
}

/// Einladung mit dem Code öffnen. Ändert nichts, das macht erst geteilt.js.
#[tauri::command]
pub async fn einladung_lesen(pfad: String, code: String) -> Result<Einladung, String> {
    nebenher(move || lesen(&pfad, &code)).await
}

fn lesen(pfad: &str, code: &str) -> Result<Einladung, String> {
    let mut bytes = Vec::new();
    std::fs::File::open(pfad)
        .and_then(|f| f.take(MAX_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|e| format!("Die Datei ließ sich nicht lesen: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Das ist keine Einladung von Brainstorm 3000.".into());
    }
    teilen::einladung_entsiegeln(&bytes, code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn datei_hin_und_zurueck() {
        let e = Einladung { fuer: teilen::FUERS_PROJEKT.into(), konto: "K1".into(), projekt: "projekt0123456789".into(), name: "Geheimstück".into(), schluessel: teilen::neu() };
        assert_eq!(dateiname(&e), "Einladung Projekt.brainstorm-einladung");
        let code = uebergabe::code_erzeugen();
        let p = std::env::temp_dir().join(format!("brainstorm-einladung-{}", teilen::neu().id));
        std::fs::write(&p, teilen::einladung_versiegeln(&e, &code).unwrap()).unwrap();
        assert_eq!(lesen(p.to_str().unwrap(), &code).unwrap(), e);
        std::fs::write(&p, vec![0u8; MAX_BYTES as usize + 1]).unwrap();
        assert!(lesen(p.to_str().unwrap(), &code).unwrap_err().contains("keine Einladung"));
        std::fs::remove_file(p).unwrap();
    }
}
