// ============================================================
// Tafel und Moodboard als Bild (PNG) oder PDF (seit B5b).
//
// WARUM so: Tafel und Moodboard zeichnet der Browser-Kern von Windows
// (WebView2). Statt alles ein zweites Mal nachzubauen, bitten wir ihn, das
// Blatt so festzuhalten, wie es auf dem Bildschirm aussieht – als Bild
// ("Page.captureScreenshot") oder als PDF mit echter, scharfer Schrift
// ("Page.printToPDF"). Das sind Befehle seiner eingebauten Werkzeug-
// Schnittstelle; sie laufen ganz auf diesem Computer, nichts geht ins Netz.
//
// Sicherheit: Welche Befehle es gibt, steht fest hier im Code. Die
// Oberfläche liefert nur die Art (Bild oder PDF) und Zahlen (Größe), nie
// einen Befehl oder Text, der an den Browser-Kern weitergereicht würde.
// Geschrieben wird nur an den Ort, den man im „Speichern unter“-Fenster wählt.
// ============================================================

use base64::Engine;
use std::path::PathBuf;
use tauri_plugin_dialog::DialogExt;

/// Größte Kante eines Bildes in Bildpunkten. Größer wird das Bild
/// verkleinert, damit es noch in jedes Programm passt.
const BILD_KANTE_MAX: f64 = 8000.0;
/// Bildpunkte je CSS-Pixel, wenn die Tafel klein genug ist (scharf auf
/// Bildschirmen mit hoher Auflösung).
const BILD_SCHAERFE: f64 = 2.0;

/// Ein Befehl an die Werkzeug-Schnittstelle des Browser-Kerns. Läuft im
/// Hauptfaden des Fensters; wir warten hier auf die Antwort (JSON).
#[cfg(windows)]
fn befehl(webview: &tauri::Webview, methode: &'static str, json: String) -> Result<String, String> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;
    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    let tx2 = tx.clone();
    webview
        .with_webview(move |pw| {
            let los = || -> windows::core::Result<()> {
                let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |ergebnis, antwort| {
                    let _ = tx2.send(ergebnis.map(|_| antwort).map_err(|e| e.message()));
                    Ok(())
                }));
                // SAFETY: Aufruf der WebView2-Schnittstelle im Hauptfaden des
                // Fensters (dafür sorgt with_webview); die Zeichenketten leben,
                // bis der Aufruf zurückkehrt.
                unsafe {
                    let kern = pw.controller().CoreWebView2()?;
                    kern.CallDevToolsProtocolMethod(&HSTRING::from(methode), &HSTRING::from(json), &handler)
                }
            };
            if let Err(e) = los() {
                let _ = tx.send(Err(e.message()));
            }
        })
        .map_err(|e| format!("Fenster nicht erreichbar: {e}"))?;
    rx.recv_timeout(std::time::Duration::from_secs(120))
        .map_err(|_| "Das Festhalten hat zu lange gedauert.".to_string())?
}

#[cfg(not(windows))]
fn befehl(_webview: &tauri::Webview, _methode: &'static str, _json: String) -> Result<String, String> {
    Err("Bild und PDF gibt es bisher nur unter Windows.".into())
}

/// Aus der Antwort {"data": "<base64>"} die Bytes holen.
fn daten(antwort: &str) -> Result<Vec<u8>, String> {
    let v: serde_json::Value = serde_json::from_str(antwort).map_err(|e| format!("Unerwartete Antwort: {e}"))?;
    let b64 = v.get("data").and_then(|d| d.as_str()).ok_or("Die Antwort enthält kein Bild.")?;
    base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| format!("Unerwartete Antwort: {e}"))
}

/// Bildpunkte je CSS-Pixel für ein Bild der Größe b × h.
fn schaerfe(b: f64, h: f64) -> f64 {
    BILD_SCHAERFE.min(BILD_KANTE_MAX / b.max(h))
}

/// Die Befehle samt Angaben. Nur Zahlen aus der Oberfläche fließen ein.
/// bild: Größe des Blatts in CSS-Pixeln (liegt oben links auf der Seite).
/// pdf: Papiergröße in Millimetern.
fn auftrag(art: &str, b: f64, h: f64) -> Result<(&'static str, String, &'static str), String> {
    if !(b.is_finite() && h.is_finite() && b >= 1.0 && h >= 1.0 && b <= 100_000.0 && h <= 100_000.0) {
        return Err("Ungültige Größe.".into());
    }
    match art {
        "png" => Ok((
            "Page.captureScreenshot",
            serde_json::json!({
                "format": "png",
                "captureBeyondViewport": true,
                "fromSurface": true,
                "clip": { "x": 0, "y": 0, "width": b.ceil(), "height": h.ceil(), "scale": schaerfe(b, h) }
            })
            .to_string(),
            "png",
        )),
        "pdf" => {
            if b > 2000.0 || h > 2000.0 {
                return Err("Ungültige Papiergröße.".into());
            }
            let zoll = |mm: f64| mm / 25.4;
            Ok((
                "Page.printToPDF",
                serde_json::json!({
                    "printBackground": true,
                    "preferCSSPageSize": false,
                    "paperWidth": zoll(b), "paperHeight": zoll(h),
                    "marginTop": 0, "marginBottom": 0, "marginLeft": 0, "marginRight": 0,
                    "displayHeaderFooter": false
                })
                .to_string(),
                "pdf",
            ))
        }
        _ => Err("Diese Dateiart wird nicht unterstützt.".into()),
    }
}

/// Zeichen, die Windows in Dateinamen nicht erlaubt, werden zu "-".
fn dateiname(name: &str, endung: &str) -> String {
    let mut n: String = name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c })
        .collect::<String>()
        .trim()
        .trim_end_matches('.')
        .to_string();
    if n.is_empty() {
        n = "Brainstorm".into();
    }
    if !n.to_lowercase().ends_with(&format!(".{endung}")) {
        n.push('.');
        n.push_str(endung);
    }
    n
}

/// Endung anhängen, falls die gewählte Datei eine andere hat.
fn endung_sichern(mut ziel: PathBuf, endung: &str) -> PathBuf {
    if ziel.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref() != Some(endung) {
        let mut n = ziel.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        n.push(format!(".{endung}"));
        ziel.set_file_name(n);
    }
    ziel
}

/// Die zuletzt festgehaltene Aufnahme (Bytes und Endung), bis sie
/// gespeichert oder verworfen wird. Nur im Arbeitsspeicher.
#[derive(Default)]
pub struct Aufnahme(std::sync::Mutex<Option<(Vec<u8>, &'static str)>>);

/// Schritt 1: Das Blatt festhalten. Die Oberfläche hat es vorher für die
/// Ausgabe hingelegt und blendet es gleich danach wieder aus – darum zwei
/// Schritte: So ist die App nicht verdeckt, während man einen Ort wählt.
#[tauri::command]
pub async fn aufnahme_machen(webview: tauri::Webview, zustand: tauri::State<'_, Aufnahme>, art: String, b: f64, h: f64) -> Result<(), String> {
    let (methode, json, endung) = auftrag(&art, b, h)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || befehl(&webview, methode, json).and_then(|a| daten(&a)))
        .await
        .map_err(|e| format!("Abgebrochen: {e}"))??;
    *zustand.0.lock().map_err(|_| "Aufnahme nicht verfügbar.")? = Some((bytes, endung));
    Ok(())
}

/// Schritt 2: fragen, wohin, und schreiben. Liefert den Pfad – oder None,
/// wenn abgebrochen wurde. Die Aufnahme wird danach in jedem Fall verworfen.
#[tauri::command]
pub async fn aufnahme_speichern(app: tauri::AppHandle, zustand: tauri::State<'_, Aufnahme>, name: String) -> Result<Option<String>, String> {
    let Some((bytes, endung)) = zustand.0.lock().map_err(|_| "Aufnahme nicht verfügbar.")?.take() else {
        return Err("Es gibt nichts zu speichern.".into());
    };
    let gewaehlt = app
        .dialog()
        .file()
        .set_title(if endung == "pdf" { "PDF speichern" } else { "Bild speichern" })
        .set_file_name(dateiname(&name, endung))
        .add_filter(if endung == "pdf" { "PDF" } else { "Bild (PNG)" }, &[endung])
        .blocking_save_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let ziel = endung_sichern(fp.into_path().map_err(|e| format!("Speicherort ungültig: {e}"))?, endung);
    std::fs::write(&ziel, bytes).map_err(|e| format!("Die Datei konnte nicht geschrieben werden: {e}"))?;
    Ok(Some(ziel.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nur_feste_befehle_und_gepruefte_zahlen() {
        let (m, j, e) = auftrag("png", 1200.0, 800.0).unwrap();
        assert_eq!((m, e), ("Page.captureScreenshot", "png"));
        assert!(j.contains("\"scale\":2.0"));
        let (m, j, e) = auftrag("pdf", 297.0, 210.0).unwrap();
        assert_eq!((m, e), ("Page.printToPDF", "pdf"));
        assert!(j.contains("\"printBackground\":true"));
        assert!(auftrag("Runtime.evaluate", 10.0, 10.0).is_err());
        assert!(auftrag("png", f64::NAN, 10.0).is_err());
        assert!(auftrag("png", 0.0, 10.0).is_err());
        assert!(auftrag("pdf", 5000.0, 210.0).is_err());
    }

    #[test]
    fn grosse_tafeln_werden_verkleinert() {
        assert_eq!(schaerfe(1000.0, 500.0), 2.0);
        assert_eq!(schaerfe(16000.0, 2000.0), 0.5);
    }

    #[test]
    fn dateinamen_und_endungen() {
        assert_eq!(dateiname("Ideen: Möwe/Wald", "png"), "Ideen- Möwe-Wald.png");
        assert_eq!(dateiname("  ", "pdf"), "Brainstorm.pdf");
        assert_eq!(endung_sichern(PathBuf::from("C:/x/Tafel.v2"), "png"), PathBuf::from("C:/x/Tafel.v2.png"));
        assert_eq!(endung_sichern(PathBuf::from("C:/x/Tafel.PNG"), "png"), PathBuf::from("C:/x/Tafel.PNG"));
    }

    #[test]
    fn antwort_lesen() {
        assert_eq!(daten("{\"data\":\"aGFsbG8=\"}").unwrap(), b"hallo");
        assert!(daten("{\"fehler\":1}").is_err());
    }
}
