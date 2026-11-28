// ============================================================
// Ausgaben als PDF (seit D1f): Tages- und Wochendispo.
//
// WARUM so: Der INHALT entsteht in der Oberflaeche (src/lib/ausgabe.js) als
// einfache Beschreibung – Ueberschriften, Absaetze, Tabellen. Dort wird
// auch entschieden, WAS aufs Papier darf (nur ausdruecklich freigegebene
// Felder). Rust zeichnet nur (pdf.rs, geteilt mit Papierkram 3000) und
// schreibt die Datei an den Ort, den du im "Speichern unter"-Fenster
// waehlst. Nichts geht ins Netz.
// ============================================================

use crate::pdf;
use std::path::PathBuf;
use tauri_plugin_dialog::DialogExt;

/// Zeichen, die Windows in Dateinamen nicht erlaubt, werden zu "-".
fn dateiname(name: &str) -> String {
    let mut n: String = name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c })
        .collect::<String>()
        .trim()
        .trim_end_matches('.')
        .to_string();
    if n.is_empty() {
        n = "Dispo".into();
    }
    if !n.to_lowercase().ends_with(".pdf") {
        n.push_str(".pdf");
    }
    n
}

/// PDF zeichnen, dann mit "Speichern unter" fragen, wohin, und schreiben.
/// Zuerst zeichnen: So kommt ein Fehler, bevor man einen Ort waehlt.
/// Liefert den Pfad – oder None, wenn abgebrochen wurde.
#[tauri::command]
pub async fn pdf_speichern(app: tauri::AppHandle, dok: String, name: String) -> Result<Option<String>, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || pdf::erzeugen(&dok))
        .await
        .map_err(|e| format!("PDF-Erzeugung abgebrochen: {e}"))??;
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("PDF speichern")
        .set_file_name(dateiname(&name))
        .add_filter("PDF", &["pdf"])
        .blocking_save_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let mut ziel: PathBuf = fp.into_path().map_err(|e| format!("Speicherort ungueltig: {e}"))?;
    // ".pdf" ANHAENGEN statt ersetzen: aus "Plan.v2" wird "Plan.v2.pdf" –
    // sonst koennte still eine andere Datei "Plan.pdf" ueberschrieben werden.
    if ziel.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()) != Some("pdf".into()) {
        let mut n = ziel.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        n.push(".pdf");
        ziel.set_file_name(n);
    }
    // Windows hat schon nachgefragt, ob eine vorhandene Datei ersetzt werden soll.
    std::fs::write(&ziel, bytes).map_err(|e| format!("Die Datei konnte nicht geschrieben werden: {e}"))?;
    Ok(Some(ziel.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dateinamen_werden_bereinigt() {
        assert_eq!(dateiname("Wochendispo KW 48: Salz/Wind"), "Wochendispo KW 48- Salz-Wind.pdf");
        assert_eq!(dateiname("Tagesdispo.pdf"), "Tagesdispo.pdf");
        assert_eq!(dateiname("  ...  "), "Dispo.pdf");
    }

    /// Probe-PDF fuer den Augenschein: cargo test dispo_probe_pdf -- --ignored
    /// Liest die Beschreibung aus der Umgebungsvariable DISPO_PDF_JSON (Datei)
    /// und schreibt DISPO_PDF_AUS.
    #[test]
    #[ignore]
    fn dispo_probe_pdf() {
        let ein = std::env::var("DISPO_PDF_JSON").expect("DISPO_PDF_JSON fehlt");
        let aus = std::env::var("DISPO_PDF_AUS").expect("DISPO_PDF_AUS fehlt");
        let json = std::fs::read_to_string(ein).unwrap();
        let bytes = pdf::erzeugen(&json).unwrap();
        std::fs::write(aus, bytes).unwrap();
    }
}
