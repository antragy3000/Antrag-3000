// ============================================================
// Benachrichtigungen (Push A1, Plan docs-intern/dispo-push-bauplan.md)
//
// Zeigt eine Meldung des Betriebssystems (unter Windows unten rechts und im
// Info-Center), z. B. „2 neue Antworten“ oder „Tagesplan für morgen“.
//
// WICHTIG: Hier geht NICHTS ins Netz. Den Text baut die Oberfläche aus
// Daten, die schon auf diesem Rechner sind; Windows zeigt ihn nur an.
//
// WARUM nur aus Rust: Das App-Fenster hat nur die Grundrechte
// (capabilities/default.json: "core:default"). Es darf das Plugin nicht
// selbst rufen, nur diesen einen Befehl – und der prüft die Länge und wirft
// Steuerzeichen hinaus.
//
// Was in die Meldung gehört, entscheidet die Oberfläche (benachrichtigung.js):
// möglichst WENIG, denn Windows hebt Meldungen im Info-Center auf – außerhalb
// des verschlüsselten Tresors. Also z. B. „Neuer Abendbericht“ ohne Inhalt.
// ============================================================

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_notification::NotificationExt;

const TITEL_MAX: usize = 80;
const TEXT_MAX: usize = 300;

/// Wohin ein Klick führen darf (Seiten in App.svelte, wie
/// benachrichtigung.js ZIELE). Alles andere wird ignoriert.
const ZIELE: [&str; 2] = ["eingang", "versand"];

/// Das Ereignis an die Oberfläche nach einem Klick auf eine Meldung.
pub const KLICK_EREIGNIS: &str = "benachrichtigung-klick";

#[derive(Clone, Serialize)]
struct Klick {
    ziel: String,
    org: String,
}

/// Steuerzeichen (Zeilenumbrüche, Tabs …) werden zu Leerzeichen, mehrere
/// Leerzeichen zu einem; dann auf die Höchstlänge (in Zeichen) kürzen.
fn saeubern(s: &str, max: usize) -> String {
    let ohne: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let einfach = ohne.split_whitespace().collect::<Vec<_>>().join(" ");
    einfach.chars().take(max).collect()
}

/// Eine Meldung zeigen. Ein „Ok“ heißt nur: Windows hat sie angenommen.
/// Ob sie erscheint, entscheidet Windows (z. B. „Nicht stören“).
///
/// ziel/org (Push A2): wohin ein Klick führt – nur bekannte Seiten und eine
/// gültige Organisations-Kennung (wie beim Tresor), sonst führt er nirgendwohin.
#[tauri::command]
pub fn benachrichtigung_zeigen(app: AppHandle, titel: String, text: String, ziel: Option<String>, org: Option<String>) -> Result<(), String> {
    let titel = saeubern(&titel, TITEL_MAX);
    if titel.is_empty() {
        return Err("Die Meldung hat keinen Titel.".into());
    }
    let text = saeubern(&text, TEXT_MAX);
    let mut m = app.notification().builder().title(titel);
    if !text.is_empty() {
        m = m.body(text);
    }
    if let (Some(ziel), Some(org)) = (ziel, org) {
        if ZIELE.contains(&ziel.as_str()) && crate::tresor::id_gueltig(&org) {
            m = m.extra("ziel", ziel).extra("org", org);
        }
    }
    m.show().map_err(|e| format!("Das Betriebssystem hat die Meldung nicht angenommen ({e})."))
}

/// Beim Start einmal aufrufen (main.rs): Ein Klick auf eine Meldung holt das
/// Fenster nach vorn und sagt der Oberfläche, welche Seite sie öffnen soll.
///
/// Grenze (Windows): Den Klick bekommt Dispo nur, solange die Meldung noch
/// auf dem Bildschirm steht – nicht mehr aus dem Info-Center.
pub fn klick_einrichten<R: Runtime>(app: &AppHandle<R>) {
    let griff = app.clone();
    let _ = app.notification().on_action(move |aktion| {
        if aktion.action_id() != "tap" {
            return;
        }
        if let Some(fenster) = griff.get_webview_window("main") {
            let _ = fenster.unminimize();
            let _ = fenster.show();
            let _ = fenster.set_focus();
        }
        let extra = aktion.notification().map(|n| n.extra().clone()).unwrap_or_default();
        let wert = |k: &str| extra.get(k).and_then(|v| v.as_str()).map(str::to_owned);
        if let (Some(ziel), Some(org)) = (wert("ziel"), wert("org")) {
            if ZIELE.contains(&ziel.as_str()) && crate::tresor::id_gueltig(&org) {
                let _ = griff.emit(KLICK_EREIGNIS, Klick { ziel, org });
            }
        }
    });
}

/// Lässt Windows Meldungen überhaupt durch? Nur LESEN aus der Registrierung.
///
/// WARUM: Sind Benachrichtigungen in Windows ausgeschaltet, verwirft Windows
/// die Meldung still – Dispo bekommt keinen Fehler zurück (Probe 08.12.2026:
/// auf dem Rechner des Nutzers war der oberste Schalter aus). So kann die
/// Oberfläche wenigstens sagen, wo man es einschaltet.
///
/// "ja" | "alle_aus" (oberster Schalter in Windows aus) | "dispo_aus" (nur
/// für Dispo aus; gilt erst für das installierte Programm) | "unbekannt".
#[tauri::command]
pub fn benachrichtigung_erlaubt(app: AppHandle) -> &'static str {
    #[cfg(windows)]
    {
        if registry_zahl(r"Software\Microsoft\Windows\CurrentVersion\PushNotifications", "ToastEnabled") == Some(0) {
            return "alle_aus";
        }
        let app_schluessel = format!(r"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\{}", app.config().identifier);
        if registry_zahl(&app_schluessel, "Enabled") == Some(0) {
            return "dispo_aus";
        }
        "ja"
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        "unbekannt"
    }
}

/// Eine Zahl (DWORD) aus HKCU lesen. None, wenn es sie nicht gibt.
#[cfg(windows)]
fn registry_zahl(schluessel: &str, wert: &str) -> Option<u32> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let breit = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let pfad = breit(schluessel);
    let name = breit(wert);
    let mut zahl: u32 = 0;
    let mut groesse = std::mem::size_of::<u32>() as u32;
    // SAFETY: Beide Zeiger zeigen auf eigene Variablen; RegGetValueW schreibt
    // höchstens `groesse` (= 4) Bytes in `zahl`.
    let fehler = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, pfad.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(), (&mut zahl as *mut u32).cast(), &mut groesse)
    };
    (fehler == 0).then_some(zahl)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saeubern_wirft_steuerzeichen_raus_und_kuerzt() {
        assert_eq!(saeubern("  Neue\nAntwort\t ", 80), "Neue Antwort");
        assert_eq!(saeubern("äöü", 2), "äö");
        assert_eq!(saeubern("\r\n", 80), "");
    }

    #[cfg(windows)]
    #[test]
    fn registry_zahl_fehlender_wert_ist_none() {
        assert_eq!(registry_zahl(r"Software\Dispo3000GibtEsNicht", "Enabled"), None);
    }
}
