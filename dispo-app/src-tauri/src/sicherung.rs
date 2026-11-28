// ============================================================
// Sicherung (D1b): eine Organisation sichern und wieder einlesen
// ============================================================
//
// Eine Sicherung ist schlicht eine KOPIE der Tresor-Datei einer Organisation.
// WARUM so einfach: Die Tresor-Datei ist schon mit dem Passwort verschluesselt
// (AES-GCM mit Echtheits-Siegel, siehe tresor.rs). Darum braucht es weder ein
// neues Format noch neue Kryptografie – und die Sicherung darf ruhig auf einem
// USB-Stick oder in einem Cloud-Ordner liegen: Ohne Passwort ist sie wertlos.
//
// Daraus folgt aber auch: Bei VERGESSENEM Passwort hilft die Sicherung nicht.
// Sie hilft bei neuem oder kaputtem Computer, beschaedigter Datei oder einer
// versehentlich entfernten Organisation.
//
// Einlesen in zwei Schritten:
//  1. sicherung_lesen: Datei mit dem Passwort oeffnen und pruefen, dass es
//     wirklich eine Dispo-Organisation ist. Schreibt NICHTS. (Antrag 3000 und
//     Papierkram nutzen dasselbe Tresor-Format – eine von dort eingelesene
//     Datei mit gleichem Passwort wuerde sonst das Entsperren stoeren.)
//  2. Das Fenster legt daraus mit tresor_erstellen eine NEUE Organisation an
//     (neue Kennung, frisches Salt). Vorhandene Dateien werden so nie
//     ueberschrieben; "ersetzen" legt die bisherige danach nur beiseite.
//
// Die Datei-Fenster ("Speichern unter", "Oeffnen") ruft Rust selbst auf
// (tauri-plugin-dialog). So bekommt das App-Fenster keine eigenen Rechte
// fuer Dateien.

use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri_plugin_dialog::DialogExt;
use zeroize::Zeroizing;

use crate::tresor;

/// Dateiendung der Sicherungen (ohne Punkt).
pub const ENDUNG: &str = "dispo-sicherung";
/// Groesser wird ein Tresor einer Theater-Organisation nie; schuetzt davor,
/// versehentlich eine riesige Datei in den Arbeitsspeicher zu laden.
const MAX_GROESSE: u64 = 64 * 1024 * 1024;

const KEINE_SICHERUNG: &str = "Diese Datei ist keine Dispo-Sicherung.";
const FREMDE_APP: &str =
    "Diese Datei stammt nicht aus Dispo 3000 (vielleicht aus Antrag 3000 oder Papierkram) und kann hier nicht eingelesen werden.";

/// Dateiname "<Name> <Datum>.dispo-sicherung". Nur harmlose Zeichen: kein
/// Pfad-Trenner, nichts, was Windows in Dateinamen verbietet.
pub fn dateiname(name: &str, datum: &str) -> String {
    let sauber: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || " -_&()".contains(c) { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let sauber = sauber.chars().take(60).collect::<String>().trim().to_string();
    let basis = if sauber.is_empty() { "Dispo".to_string() } else { sauber };
    let datum: String = datum.chars().filter(|c| c.is_ascii_digit() || *c == '-').take(10).collect();
    format!("{basis} {datum}.{ENDUNG}")
}

/// Schreibt `inhalt` sicher nach `ziel`: erst eine Zwischendatei, dann
/// umbenennen. Ein Absturz mittendrin hinterlaesst so nie eine halbe Sicherung
/// unter dem richtigen Namen. `ersetzen` = false: eine vorhandene Datei bleibt
/// unberuehrt (Fehler).
pub fn schreiben(ziel: &Path, inhalt: &[u8], ersetzen: bool) -> Result<(), String> {
    if !ersetzen && ziel.exists() {
        return Err(format!("Die Datei {} gibt es schon.", ziel.display()));
    }
    let tmp = ziel.with_extension(format!("{ENDUNG}.tmp"));
    let ergebnis = (|| {
        let mut f = OpenOptions::new().write(true).create(true).truncate(true).open(&tmp)?;
        f.write_all(inhalt)?;
        f.sync_all()?;
        drop(f);
        if ersetzen && ziel.exists() {
            fs::remove_file(ziel)?;
        }
        fs::rename(&tmp, ziel)
    })();
    if let Err(e) = ergebnis {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Sicherung fehlgeschlagen: {e}"));
    }
    Ok(())
}

/// Kern von sicherung_lesen (ohne Tauri, damit testbar): Tresor-Inhalt mit
/// Passwort oeffnen und pruefen, dass es eine Dispo-Organisation ist.
/// Fehler "falsches_passwort" wie beim Entsperren.
pub fn oeffnen(inhalt: &[u8], passwort: &str) -> Result<String, String> {
    if inhalt.len() < 9 || &inhalt[..8] != tresor::MAGIC {
        return Err(KEINE_SICHERUNG.into());
    }
    let klartext = Zeroizing::new(tresor::mit_passwort_oeffnen(inhalt, passwort).ok_or("falsches_passwort")?);
    let json: serde_json::Value = serde_json::from_str(&klartext).map_err(|_| FREMDE_APP.to_string())?;
    if json.get("format").and_then(|f| f.as_str()) != Some("dispo-organisation") {
        return Err(FREMDE_APP.into());
    }
    Ok(klartext.to_string())
}

/// Freier Pfad im Ordner: "<datei>", sonst "<Name> <Datum> (2).dispo-sicherung" …
fn freier_pfad(ordner: &Path, datei: &str, vergeben: &HashSet<PathBuf>) -> PathBuf {
    let stamm = datei.strip_suffix(&format!(".{ENDUNG}")).unwrap_or(datei);
    let mut nr = 1;
    loop {
        let name = if nr == 1 { datei.to_string() } else { format!("{stamm} ({nr}).{ENDUNG}") };
        let p = ordner.join(name);
        if !p.exists() && !vergeben.contains(&p) {
            return p;
        }
        nr += 1;
    }
}

// ------------------------------------------------------------
// Tauri-Befehle
// ------------------------------------------------------------

/// Eine (offene) Organisation sichern. Fragt mit "Speichern unter", wohin.
/// Liefert den Pfad – oder None, wenn abgebrochen wurde.
#[tauri::command]
pub async fn sicherung_speichern(app: tauri::AppHandle, org: String, name: String, datum: String) -> Result<Option<String>, String> {
    // Zuerst den Stand holen und pruefen (passt die Datei zur offenen Sitzung?),
    // dann erst fragen – so kommt ein Fehler nicht erst nach dem Dialog.
    let (_, _, inhalt) = tresor::offener_stand(&app, &org)?;
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("Sicherung speichern")
        .set_file_name(dateiname(&name, &datum))
        .add_filter("Dispo-Sicherung", &[ENDUNG])
        .blocking_save_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let mut ziel = fp.into_path().map_err(|e| format!("Speicherort ungueltig: {e}"))?;
    if ziel.extension().and_then(|e| e.to_str()) != Some(ENDUNG) {
        ziel.set_extension(ENDUNG);
    }
    // Windows hat schon nachgefragt, ob eine vorhandene Datei ersetzt werden soll.
    schreiben(&ziel, &inhalt, true)?;
    Ok(Some(ziel.display().to_string()))
}

/// ALLE Organisationen auf diesem Computer sichern (auch gesperrte – jede bleibt
/// mit ihrem eigenen Passwort verschluesselt). Fragt nach einem Ordner und legt
/// je Organisation eine Datei an; vorhandene Dateien bleiben unberuehrt.
/// `namen` = {Kennung: Name} fuer die Dateinamen. Liefert die Dateinamen.
#[tauri::command]
pub async fn sicherung_alle_speichern(
    app: tauri::AppHandle,
    org: String,
    namen: HashMap<String, String>,
    datum: String,
) -> Result<Option<Vec<String>>, String> {
    let (_, _, inhalt) = tresor::offener_stand(&app, &org)?;
    let alle = tresor::alle_tresore(&app, &org, inhalt)?;
    let gewaehlt = app.dialog().file().set_title("Ordner für die Sicherung wählen").blocking_pick_folder();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let ordner = fp.into_path().map_err(|e| format!("Ordner ungueltig: {e}"))?;
    let mut vergeben = HashSet::new();
    let mut geschrieben = Vec::new();
    for (id, inhalt) in alle {
        let name = namen.get(&id).map(String::as_str).unwrap_or("Organisation");
        let ziel = freier_pfad(&ordner, &dateiname(name, &datum), &vergeben);
        schreiben(&ziel, &inhalt, false)?;
        geschrieben.push(ziel.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
        vergeben.insert(ziel);
    }
    Ok(Some(geschrieben))
}

/// "Oeffnen"-Fenster fuer eine Sicherung. Liefert den Pfad oder None.
#[tauri::command]
pub async fn sicherung_waehlen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("Sicherung einlesen")
        .add_filter("Dispo-Sicherung", &[ENDUNG])
        .blocking_pick_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Datei ungueltig: {e}"))?;
    Ok(Some(pfad.display().to_string()))
}

/// Sicherung mit Passwort oeffnen und pruefen. Schreibt nichts. Liefert den
/// Inhalt (wie beim Entsperren), damit das Fenster zeigen kann, was darin ist.
#[tauri::command]
pub async fn sicherung_lesen(pfad: String, passwort: String) -> Result<String, String> {
    let passwort = Zeroizing::new(passwort);
    tauri::async_runtime::spawn_blocking(move || {
        let groesse = fs::metadata(&pfad).map_err(|e| format!("Sicherung nicht lesbar: {e}"))?.len();
        if groesse > MAX_GROESSE {
            return Err(KEINE_SICHERUNG.to_string());
        }
        let inhalt = fs::read(&pfad).map_err(|e| format!("Sicherung nicht lesbar: {e}"))?;
        oeffnen(&inhalt, &passwort)
    })
    .await
    .map_err(|e| format!("Prüfung abgebrochen: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes_gcm::aead::rand_core::RngCore;
    use aes_gcm::aead::OsRng;

    /// Ein Tresor-Inhalt wie in tresor.rs, mit Passwort verschluesselt.
    fn tresor_mit(daten: &str, passwort: &str) -> Vec<u8> {
        let mut salt = [0u8; tresor::SALT_LAENGE];
        OsRng.fill_bytes(&mut salt);
        let schluessel = tresor::schluessel_ableiten(passwort, &salt).unwrap();
        tresor::verschluesseln(daten, &schluessel, &salt).unwrap()
    }

    fn ordner(name: &str) -> PathBuf {
        let mut z = [0u8; 6];
        OsRng.fill_bytes(&mut z);
        let p = std::env::temp_dir().join(format!("dispo-test-{name}-{}", z.iter().map(|b| format!("{b:02x}")).collect::<String>()));
        fs::create_dir_all(&p).unwrap();
        p
    }

    const DISPO: &str = r#"{"format":"dispo-organisation","version":2,"name":"Kollektiv"}"#;

    #[test]
    fn sichern_und_lesen_ergibt_denselben_inhalt() {
        let o = ordner("rund");
        let ziel = o.join(dateiname("Kollektiv", "2026-11-28"));
        schreiben(&ziel, &tresor_mit(DISPO, "geheim123"), false).unwrap();
        let gelesen = oeffnen(&fs::read(&ziel).unwrap(), "geheim123").unwrap();
        assert_eq!(gelesen, DISPO);
        // keine Zwischendatei uebrig
        assert_eq!(fs::read_dir(&o).unwrap().count(), 1);
        fs::remove_dir_all(o).ok();
    }

    #[test]
    fn falsches_passwort_wird_erkannt() {
        assert_eq!(oeffnen(&tresor_mit(DISPO, "geheim123"), "falsch999").unwrap_err(), "falsches_passwort");
    }

    #[test]
    fn tresor_aus_anderer_app_wird_abgelehnt() {
        let antrag = tresor_mit(r#"{"version":5,"stammdaten":{}}"#, "geheim123");
        assert_eq!(oeffnen(&antrag, "geheim123").unwrap_err(), FREMDE_APP);
        let kein_json = tresor_mit("hallo", "geheim123");
        assert_eq!(oeffnen(&kein_json, "geheim123").unwrap_err(), FREMDE_APP);
    }

    #[test]
    fn fremde_datei_wird_abgelehnt() {
        assert_eq!(oeffnen(b"PK\x03\x04 irgendein zip", "geheim123").unwrap_err(), KEINE_SICHERUNG);
        assert_eq!(oeffnen(b"", "geheim123").unwrap_err(), KEINE_SICHERUNG);
    }

    #[test]
    fn vorhandene_datei_bleibt_ohne_ersetzen_unberuehrt() {
        let o = ordner("vorhanden");
        let ziel = o.join("a.dispo-sicherung");
        fs::write(&ziel, b"alt").unwrap();
        assert!(schreiben(&ziel, b"neu", false).is_err());
        assert_eq!(fs::read(&ziel).unwrap(), b"alt");
        schreiben(&ziel, b"neu", true).unwrap();
        assert_eq!(fs::read(&ziel).unwrap(), b"neu");
        fs::remove_dir_all(o).ok();
    }

    #[test]
    fn dateinamen_sind_harmlos_und_eindeutig() {
        assert_eq!(dateiname("Kollektiv Nordlicht", "2026-11-28"), "Kollektiv Nordlicht 2026-11-28.dispo-sicherung");
        assert_eq!(dateiname("..\\..\\Windows/sys:32", "2026-11-28"), "Windows sys 32 2026-11-28.dispo-sicherung");
        assert_eq!(dateiname("   ", "x2026-11-28/.."), "Dispo 2026-11-28.dispo-sicherung");
        let o = ordner("frei");
        let erst = freier_pfad(&o, "A 1.dispo-sicherung", &HashSet::new());
        let mut vergeben = HashSet::new();
        vergeben.insert(erst.clone());
        let zweit = freier_pfad(&o, "A 1.dispo-sicherung", &vergeben);
        assert!(zweit.ends_with("A 1 (2).dispo-sicherung"));
        fs::remove_dir_all(o).ok();
    }
}
