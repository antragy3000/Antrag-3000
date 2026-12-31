// ============================================================
// Archivpaket auf einen Datentraeger schreiben (Spezifikation §5)
// ============================================================
//
// Was das Archiv enthaelt, baut das Fenster (archiv.js). Rust macht nur
// das, was das Fenster nicht darf: einen Ordner waehlen lassen und Dateien
// hineinschreiben.
//
// Sicherheitsregeln (WARUM so streng: hier wird ausserhalb des
// Programmordners geschrieben):
//  1. Geschrieben wird nur in einen Archivordner, den DIESES Programm in
//     dieser Sitzung neu angelegt hat (archiv_beginnen). Das Fenster bekommt
//     dafuer nur eine Kennung, nie einen frei waehlbaren Pfad.
//  2. Dateinamen: nur A-Z, 0-9, Punkt, Minus, Unterstrich; hoechstens ein
//     Unterordner ("daten" oder "belege"). Kein "..", kein Laufwerk.
//  3. Nie ueberschreiben: jede Datei wird neu angelegt (create_new).
//  4. Erst wenn alles geschrieben ist, wird "<Name>.unvollstaendig" in
//     "<Name>" umbenannt. Ein abgebrochenes Archiv ist so immer als
//     unvollstaendig zu erkennen.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::OsRng;
use tauri_plugin_dialog::DialogExt;

/// Groesste einzelne Datei im Archiv (Belege bis 50 MB, papierkram.json mit Reserve).
const MAX_DATEI: usize = 200 * 1024 * 1024;
const ENDUNG_HALB: &str = ".unvollstaendig";

/// Laufende Archive dieser Sitzung: Kennung -> (Ordner waehrend des Schreibens, endgueltiger Ordner).
#[derive(Default)]
pub struct ArchivZustand {
    laufend: Mutex<HashMap<String, (PathBuf, PathBuf)>>,
}

/// Ein Namensteil ist sicher, wenn er nur aus A-Z, a-z, 0-9, . _ - besteht,
/// nicht mit einem Punkt beginnt und kein reservierter Windows-Name ist.
fn teil_sicher(s: &str, max: usize) -> bool {
    const RESERVIERT: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    let stamm = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    !s.is_empty()
        && s.len() <= max
        && !s.starts_with('.')
        && !s.ends_with('.')
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
        && !RESERVIERT.contains(&stamm.as_str())
}

/// Relativer Pfad einer Archivdatei: "LIESMICH.txt", "daten/x.csv" oder "belege/B0001_x.pdf".
pub(crate) fn pfad_sicher(pfad: &str) -> bool {
    let teile: Vec<&str> = pfad.split('/').collect();
    match teile.as_slice() {
        [datei] => teil_sicher(datei, 120),
        [ordner, datei] => (*ordner == "daten" || *ordner == "belege") && teil_sicher(datei, 120),
        _ => false,
    }
}

/// Freier Name im Zielordner: "Name", sonst "Name-2", "Name-3" … (weder fertig noch halb vorhanden).
fn freier_name(eltern: &Path, name: &str) -> Option<(PathBuf, PathBuf)> {
    for nr in 1..100 {
        let n = if nr == 1 { name.to_string() } else { format!("{name}-{nr}") };
        let fertig = eltern.join(&n);
        let halb = eltern.join(format!("{n}{ENDUNG_HALB}"));
        if !fertig.exists() && !halb.exists() {
            return Some((halb, fertig));
        }
    }
    None
}

/// Ordner-Auswahl des Betriebssystems. Gibt den gewaehlten Ordner zurueck
/// (None = abgebrochen). Laeuft als async, damit das Fenster nicht haengt.
#[tauri::command]
pub async fn archiv_ordner_waehlen(app: tauri::AppHandle, titel: Option<String>) -> Result<Option<String>, String> {
    let titel = titel.unwrap_or_else(|| "Wohin soll das Archiv?".into());
    let gewaehlt = app.dialog().file().set_title(&titel).blocking_pick_folder();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Ordner ungueltig: {e}"))?;
    Ok(Some(pfad.to_string_lossy().to_string()))
}

/// Legt "<eltern>/<name>.unvollstaendig" an. Gibt {kennung, ordner} zurueck;
/// `ordner` ist der endgueltige Pfad (nur zur Anzeige).
#[tauri::command]
pub fn archiv_beginnen(
    state: tauri::State<ArchivZustand>,
    eltern: String,
    name: String,
) -> Result<(String, String), String> {
    if !teil_sicher(&name, 150) {
        return Err("Ungueltiger Archivname.".into());
    }
    let eltern = PathBuf::from(eltern);
    if !eltern.is_absolute() {
        return Err("Bitte waehle einen Ordner aus.".into());
    }
    // metadata statt is_dir: So sehen wir den echten Grund (fehlt der Stick
    // oder verweigert z. B. ein Virenschutz den Zugriff?).
    match fs::metadata(&eltern) {
        Ok(m) if m.is_dir() => {}
        Ok(_) => return Err("Das gewaehlte Ziel ist kein Ordner.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err("Den gewaehlten Ordner gibt es nicht (mehr). Ist der USB-Stick noch eingesteckt?".into())
        }
        Err(e) => return Err(format!("Auf den gewaehlten Ordner kann nicht zugegriffen werden: {e}")),
    }
    let (halb, fertig) = freier_name(&eltern, &name).ok_or("Dort liegen schon zu viele Archive mit diesem Namen.")?;
    fs::create_dir(&halb).map_err(|e| format!("Archivordner nicht anlegbar: {e}"))?;
    let mut z = [0u8; 8];
    OsRng.fill_bytes(&mut z);
    let kennung: String = z.iter().map(|b| format!("{b:02x}")).collect();
    let anzeige = fertig.to_string_lossy().to_string();
    state.laufend.lock().unwrap().insert(kennung.clone(), (halb, fertig));
    Ok((kennung, anzeige))
}

/// Eine Datei ins laufende Archiv schreiben. Die Bytes kommen roh; Kennung
/// und relativer Pfad stehen in den Kopfzeilen "archiv" und "pfad".
#[tauri::command]
pub fn archiv_datei(state: tauri::State<ArchivZustand>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(daten) = request.body() else {
        return Err("Die Datei kam nicht an.".into());
    };
    if daten.len() > MAX_DATEI {
        return Err("Eine Datei ist zu gross fuer das Archiv.".into());
    }
    let kopf = |n: &str| request.headers().get(n).and_then(|v| v.to_str().ok()).map(str::to_string);
    let kennung = kopf("archiv").ok_or("Angabe 'archiv' fehlt.")?;
    let pfad = kopf("pfad").ok_or("Angabe 'pfad' fehlt.")?;
    if !pfad_sicher(&pfad) {
        return Err(format!("Ungueltiger Dateiname im Archiv: {pfad}"));
    }
    let halb = state
        .laufend
        .lock()
        .unwrap()
        .get(&kennung)
        .map(|(h, _)| h.clone())
        .ok_or("Dieses Archiv ist nicht (mehr) offen.")?;
    let ziel = halb.join(&pfad);
    if let Some(ordner) = ziel.parent() {
        fs::create_dir_all(ordner).map_err(|e| format!("Ordner im Archiv nicht anlegbar: {e}"))?;
    }
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&ziel)
        .map_err(|e| format!("{pfad} nicht schreibbar: {e}"))?;
    f.write_all(daten).map_err(|e| format!("{pfad} nicht schreibbar: {e}"))?;
    f.sync_all().map_err(|e| format!("{pfad} nicht schreibbar: {e}"))?;
    Ok(())
}

/// Fertig: "<Name>.unvollstaendig" -> "<Name>". Darf wiederholt werden, falls
/// das Umbenennen einmal scheitert (z. B. Virenschutz prueft gerade).
#[tauri::command]
pub fn archiv_abschliessen(state: tauri::State<ArchivZustand>, archiv: String) -> Result<String, String> {
    let mut laufend = state.laufend.lock().unwrap();
    let (halb, fertig) = laufend.get(&archiv).cloned().ok_or("Dieses Archiv ist nicht (mehr) offen.")?;
    if fertig.exists() {
        return Err("Ein Ordner mit dem Archivnamen ist inzwischen entstanden.".into());
    }
    fs::rename(&halb, &fertig).map_err(|e| format!("Archiv nicht abschliessbar: {e}"))?;
    laufend.remove(&archiv);
    Ok(fertig.to_string_lossy().to_string())
}

/// Eine Datei aus einem Archivordner lesen (fuer "Archiv einlesen").
///
/// WARUM so eingeschraenkt: Das Fenster darf nicht beliebige Dateien des
/// Computers lesen. Darum nur
///  - Dateinamen nach denselben strengen Regeln wie beim Schreiben, und
///  - nur aus einem Ordner, der wie ein Papierkram-Archiv aussieht (er
///    enthaelt pruefsummen.sha256 UND daten/papierkram.json).
#[tauri::command]
pub fn archiv_lesen(ordner: String, pfad: String) -> Result<tauri::ipc::Response, String> {
    if !pfad_sicher(&pfad) {
        return Err(format!("Ungueltiger Dateiname im Archiv: {pfad}"));
    }
    let ordner = PathBuf::from(ordner);
    if !ordner.is_absolute() {
        return Err("Bitte waehle einen Ordner aus.".into());
    }
    if !ordner.join("pruefsummen.sha256").is_file() || !ordner.join("daten").join("papierkram.json").is_file() {
        return Err("In diesem Ordner liegt kein Papierkram-Archiv.".into());
    }
    let datei = ordner.join(&pfad);
    let groesse = fs::metadata(&datei).map_err(|e| format!("{pfad}: {e}"))?.len();
    if groesse > MAX_DATEI as u64 {
        return Err(format!("{pfad} ist zu gross."));
    }
    let inhalt = fs::read(&datei).map_err(|e| format!("{pfad}: {e}"))?;
    Ok(tauri::ipc::Response::new(inhalt))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sichere_pfade() {
        for p in ["LIESMICH.txt", "daten/buchungen.csv", "belege/B0001_Rechnung-Holz.pdf", "belege/B0002_foto", "pruefsummen.sha256"] {
            assert!(pfad_sicher(p), "{p}");
        }
        for p in [
            "", "../x.txt", "daten/../x", "/etc/passwd", "C:/x.txt", "C:\\x.txt", "andere/x.csv", "daten/sub/x.csv",
            ".versteckt", "daten/.x", "belege/B0001 leer.pdf", "belege/Bühne.pdf", "daten/", "CON", "belege/nul.txt", "x.",
        ] {
            assert!(!pfad_sicher(p), "{p}");
        }
        assert!(!pfad_sicher(&"a".repeat(121)));
    }

    #[test]
    fn freier_name_zaehlt_hoch() {
        let tmp = std::env::temp_dir().join(format!("pk-archiv-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(tmp.join("A")).unwrap();
        fs::create_dir_all(tmp.join("A-2.unvollstaendig")).unwrap();
        let (halb, fertig) = freier_name(&tmp, "A").unwrap();
        assert_eq!(fertig, tmp.join("A-3"));
        assert_eq!(halb, tmp.join("A-3.unvollstaendig"));
        fs::remove_dir_all(&tmp).unwrap();
    }
}
