// ============================================================
// Formular-Gedächtnis des Fensters leeren (Windows)
// ============================================================
//
// WARUM: Das Programmfenster ist unter Windows ein Baustein von Microsoft
// (WebView2, der Kern von Edge). Er merkte sich Formular-Eingaben wie Namen
// oder Beträge für spätere Vorschläge – UNVERSCHLÜSSELT in seiner Datei
// „Web Data“, auch trotz autocomplete="off" (gefunden am 19.12.2026). Das
// widerspricht Grundprinzip 1: Sensibles liegt nur verschlüsselt auf der Platte.
//
// Zwei Teile gehören zusammen:
//   1. tauri.conf.json: "generalAutofillEnabled": false – ab jetzt merkt er
//      sich nichts mehr. Schon Gemerktes löscht der Schalter aber NICHT.
//   2. Diese Datei: löscht das früher Gemerkte, bevor das Fenster aufgeht.
//
// WARUM bei JEDEM Start statt nur einmal: Direkt nach einem Update hält das
// alte Fenster die Datei manchmal noch fest, dann klappt das Löschen nicht.
// Beim nächsten Start klappt es von selbst – ganz ohne Merker „schon erledigt“.
// Der Fenster-Baustein legt die Datei danach leer neu an.
//
// Angefasst werden NUR „Web Data“ und ihre Hilfsdatei. Die Einstellungen der
// Oberfläche (localStorage, Ordner „Local Storage“) und der verschlüsselte
// Tresor (anderer Ordner: %APPDATA%) bleiben unberührt.
//
// Diese Datei nutzen alle Programme gemeinsam (wie tresor.rs, per #[path]).

use std::{fs, io::ErrorKind, path::Path};
use tauri::{plugin::TauriPlugin, Manager, Runtime};

/// Als Plugin, weil Tauri die Plugins VOR dem ersten Fenster startet. Der
/// übliche `.setup(...)`-Schritt käme zu spät: Da ist das Fenster schon offen.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("formularspeicher")
        .setup(|app, _| {
            if cfg!(windows) {
                if let Ok(ordner) = app.path().app_local_data_dir() {
                    leeren(&ordner);
                }
            }
            Ok(())
        })
        .build()
}

/// Löscht das Formular-Gedächtnis unter `<ordner>\EBWebView\Default`. Fehler
/// sind kein Grund, das Programm nicht zu starten: nächster Versuch beim
/// nächsten Start.
fn leeren(ordner: &Path) {
    let profil = ordner.join("EBWebView").join("Default");
    // Die Hilfsdatei nur, wenn die Hauptdatei weg ist: Hält ein noch offenes
    // Fenster sie fest, bleiben beide zusammen und damit heil.
    match fs::remove_file(profil.join("Web Data")) {
        Err(e) if e.kind() != ErrorKind::NotFound => {}
        _ => {
            let _ = fs::remove_file(profil.join("Web Data-journal"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loescht_nur_das_formular_gedaechtnis() {
        let wurzel = std::env::temp_dir().join(format!("a3k-formularspeicher-{}", std::process::id()));
        let profil = wurzel.join("EBWebView").join("Default");
        fs::create_dir_all(profil.join("Local Storage")).unwrap();
        let bleibt = [profil.join("Local Storage").join("000003.log"), profil.join("Preferences"), wurzel.join("tresor.enc")];
        for datei in &bleibt {
            fs::write(datei, "bleibt").unwrap();
        }
        for name in ["Web Data", "Web Data-journal"] {
            fs::write(profil.join(name), "Geheimer Name").unwrap();
        }

        leeren(&wurzel);
        assert!(!profil.join("Web Data").exists());
        assert!(!profil.join("Web Data-journal").exists());

        // Nichts (mehr) da, oder Ordner fehlt ganz (erster Start): kein Absturz.
        leeren(&wurzel);
        leeren(&wurzel.join("gibt-es-nicht"));
        for datei in &bleibt {
            assert_eq!(fs::read_to_string(datei).unwrap(), "bleibt");
        }
        fs::remove_dir_all(&wurzel).unwrap();
    }
}
