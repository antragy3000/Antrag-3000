// ============================================================
// Ausgaben als PDF (seit D1f): Tages- und Wochendispo.
//
// WARUM so: Der INHALT entsteht in der Oberflaeche (src/lib/ausgabe.js) als
// einfache Beschreibung – Ueberschriften, Absaetze, Tabellen. Dort wird
// auch entschieden, WAS aufs Papier darf (nur ausdruecklich freigegebene
// Felder). Rust zeichnet nur (pdf.rs, geteilt mit Papierkram 3000) und
// schreibt die Datei an den Ort, den du im "Speichern unter"-Fenster
// waehlst. Nichts geht ins Netz.
//
// ACHTUNG: Brainstorm 3000 bindet DIESE Datei mit ein (per #[path]). Sie darf
// darum nur Module benutzen, die es dort auch gibt (pdf) – das Logo von Dispo
// steht deshalb in logo.rs.
// ============================================================

use crate::pdf;
use std::path::PathBuf;
use tauri_plugin_dialog::DialogExt;

/// Zeichen, die Windows in Dateinamen nicht erlaubt, werden zu "-".
fn dateiname(name: &str) -> String {
    dateiname_mit(name, "pdf")
}

/// Wie dateiname(), aber mit beliebiger (fester) Endung. Auch für den
/// Mail-Entwurf (versand.rs).
pub(crate) fn dateiname_mit(name: &str, endung: &str) -> String {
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
    let punkt_endung = format!(".{endung}");
    if !n.to_lowercase().ends_with(&punkt_endung) {
        n.push_str(&punkt_endung);
    }
    n
}

/// Endung anhaengen, falls die gewaehlte Datei eine andere hat ("Plan.v2"
/// wird "Plan.v2.html", nicht "Plan.html" – sonst wuerde still eine andere
/// Datei ueberschrieben).
fn endung_sichern(mut ziel: PathBuf, endung: &str) -> PathBuf {
    if ziel.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref() != Some(endung) {
        let mut n = ziel.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        n.push(format!(".{endung}"));
        ziel.set_file_name(n);
    }
    ziel
}

/// PDF zeichnen, dann mit "Speichern unter" fragen, wohin, und schreiben.
/// Zuerst zeichnen: So kommt ein Fehler, bevor man einen Ort waehlt.
/// Liefert den Pfad – oder None, wenn abgebrochen wurde.
/// Benutzt von Brainstorm; Dispo nimmt logo::pdf_mit_logo_speichern.
#[allow(dead_code)]
#[tauri::command]
pub async fn pdf_speichern(app: tauri::AppHandle, dok: String, name: String) -> Result<Option<String>, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || pdf::erzeugen(&dok))
        .await
        .map_err(|e| format!("PDF-Erzeugung abgebrochen: {e}"))??;
    pdf_ablegen(&app, bytes, &name)
}

/// Fragt mit "Speichern unter", wohin, und schreibt das fertige PDF dorthin.
pub(crate) fn pdf_ablegen(app: &tauri::AppHandle, bytes: Vec<u8>, name: &str) -> Result<Option<String>, String> {
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("PDF speichern")
        .set_file_name(dateiname(name))
        .add_filter("PDF", &["pdf"])
        .blocking_save_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let ziel = endung_sichern(fp.into_path().map_err(|e| format!("Speicherort ungueltig: {e}"))?, "pdf");
    // Windows hat schon nachgefragt, ob eine vorhandene Datei ersetzt werden soll.
    std::fs::write(&ziel, bytes).map_err(|e| format!("Die Datei konnte nicht geschrieben werden: {e}"))?;
    Ok(Some(ziel.display().to_string()))
}

/// Text-Datei speichern (seit D2b: oeffentlicher Spielplan als Webseite
/// oder Tabelle). Den Inhalt baut die Oberflaeche (spielplan.js); Rust fragt
/// nur, wohin, und schreibt. NUR die Endungen html und csv – so kann die
/// Oberflaeche keine anderen Dateiarten (z. B. .exe) anlegen.
#[tauri::command]
pub async fn text_speichern(app: tauri::AppHandle, inhalt: String, name: String, endung: String) -> Result<Option<String>, String> {
    let (filter, endung) = match endung.as_str() {
        "html" => ("Webseite", "html"),
        "csv" => ("Tabelle (CSV)", "csv"),
        _ => return Err("Diese Dateiart wird nicht unterstuetzt.".into()),
    };
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("Speichern unter")
        .set_file_name(dateiname_mit(&name, endung))
        .add_filter(filter, &[endung])
        .blocking_save_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let ziel = endung_sichern(fp.into_path().map_err(|e| format!("Speicherort ungueltig: {e}"))?, endung);
    std::fs::write(&ziel, inhalt.as_bytes()).map_err(|e| format!("Die Datei konnte nicht geschrieben werden: {e}"))?;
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
        assert_eq!(dateiname_mit("Spielplan Januar", "html"), "Spielplan Januar.html");
        assert_eq!(dateiname_mit("Spielplan.CSV", "csv"), "Spielplan.CSV");
    }

    #[test]
    fn endung_wird_angehaengt_nicht_ersetzt() {
        assert_eq!(endung_sichern(PathBuf::from("C:/x/Plan.v2"), "html"), PathBuf::from("C:/x/Plan.v2.html"));
        assert_eq!(endung_sichern(PathBuf::from("C:/x/Plan.HTML"), "html"), PathBuf::from("C:/x/Plan.HTML"));
        assert_eq!(endung_sichern(PathBuf::from("C:/x/Plan"), "pdf"), PathBuf::from("C:/x/Plan.pdf"));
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
