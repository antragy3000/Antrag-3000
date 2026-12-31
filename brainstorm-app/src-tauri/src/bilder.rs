// ============================================================
// Bilder: jedes als eigene, verschlüsselte Datei
// ============================================================
//
// WARUM nicht mit im Tresor: Der Tresor wird bei jeder Änderung ganz neu
// geschrieben. Mit 200 Bildern darin würde jeder verschobene Zettel zäh.
//
// WARUM ein eigener, zufälliger Bild-Schlüssel je Organisation: Der Schlüssel
// aus dem Passwort ändert sich mit dem Passwort, dann wären alte Bilder nicht
// mehr lesbar. Der Bild-Schlüssel liegt dagegen IM Tresor und zieht bei
// Passwortänderung und Sicherung einfach mit um. (Muster: belege.rs in
// Papierkram 3000.)
//
// Datei: "BRAINBLD" | Version (1 Byte) | Nonce (12 Byte) | verschlüsselte Daten
// (AES-256-GCM, dieselbe Bibliothek wie der Tresor). Die Kennung ist mit
// versiegelt: Vertauschte Dateien lassen sich nicht öffnen.
//
// Ein Bild wird nie überschrieben, und alles geht nur bei OFFENER Organisation.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use tauri::Manager;
use zeroize::Zeroizing;

use crate::tresor;

const MAGIC: &[u8; 8] = b"BRAINBLD";
const VERSION: u8 = 1;
const NONCE_LAENGE: usize = 12;
const KOPF_LAENGE: usize = 8 + 1 + NONCE_LAENGE;
/// Das Fenster verkleinert Bilder vorher; mehr als das kommt nie an.
const MAX_GROESSE: usize = 25 * 1024 * 1024;
/// Größte Bild-DATEI (mit Kopf und Siegel), auch beim Einlesen einer Sicherung.
pub const MAX_DATEI: u64 = MAX_GROESSE as u64 + 1024;
/// Jüngere Dateien räumt das Programm nie weg: Ein gerade eingefügtes Bild
/// steht vielleicht noch nicht in der gespeicherten Tafel.
const SCHONZEIT: Duration = Duration::from_secs(24 * 60 * 60);

const KAPUTT: &str = "Das Bild lässt sich nicht öffnen. Die Datei ist beschädigt oder gehört nicht zu dieser Organisation.";

/// 64 Hexzeichen -> 32 Byte Schlüssel (wird nach Gebrauch überschrieben).
pub fn schluessel_lesen(hex: &str) -> Result<Zeroizing<[u8; 32]>, String> {
    let fehler = || "Ungültiger Bild-Schlüssel.".to_string();
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(fehler());
    }
    let mut k = Zeroizing::new([0u8; 32]);
    for i in 0..32 {
        k[i] = u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).map_err(|_| fehler())?;
    }
    Ok(k)
}

pub fn zufalls_id() -> String {
    let mut z = [0u8; 8];
    OsRng.fill_bytes(&mut z);
    z.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn verschluesseln(klartext: &[u8], schluessel: &[u8; 32], id: &str) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; NONCE_LAENGE];
    OsRng.fill_bytes(&mut nonce);
    let geheim = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel))
        .encrypt(Nonce::from_slice(&nonce), Payload { msg: klartext, aad: id.as_bytes() })
        .map_err(|_| "Verschlüsselung fehlgeschlagen.".to_string())?;
    Ok([&MAGIC[..], &[VERSION], &nonce, &geheim].concat())
}

/// Falscher Schlüssel, falsche Kennung oder ein verändertes Byte -> Fehler.
pub fn entschluesseln(inhalt: &[u8], schluessel: &[u8; 32], id: &str) -> Result<Vec<u8>, String> {
    if inhalt.len() < KOPF_LAENGE + 16 || &inhalt[..8] != MAGIC || inhalt[8] != VERSION {
        return Err(KAPUTT.into());
    }
    Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel))
        .decrypt(Nonce::from_slice(&inhalt[9..KOPF_LAENGE]), Payload { msg: &inhalt[KOPF_LAENGE..], aad: id.as_bytes() })
        .map_err(|_| KAPUTT.to_string())
}

/// %APPDATA%\com.antrag3000.brainstorm\bilder
pub fn wurzel(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let p = app.path().app_data_dir().map_err(|e| format!("Datenordner nicht ermittelbar: {e}"))?;
    Ok(p.join("bilder"))
}

/// Ordner einer Organisation (muss es noch nicht geben).
pub fn ordner(app: &tauri::AppHandle, org: &str) -> Result<PathBuf, String> {
    if !tresor::id_gueltig(org) {
        return Err("Unbekannte Organisation.".into());
    }
    Ok(wurzel(app)?.join(org))
}

/// Alle Bilddateien eines Ordners: (Kennung, Pfad), nach Kennung sortiert.
pub fn liste(ordner: &Path) -> Vec<(String, PathBuf)> {
    let Ok(eintraege) = fs::read_dir(ordner) else { return Vec::new() };
    let mut alle: Vec<_> = eintraege
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let id = name.strip_suffix(".enc")?.to_string();
            tresor::id_gueltig(&id).then(|| (id, e.path()))
        })
        .collect();
    alle.sort();
    alle
}

fn offen_pruefen(app: &tauri::AppHandle, org: &str) -> Result<(), String> {
    if app.state::<tresor::TresorZustand>().geheim.lock().unwrap().contains_key(org) {
        Ok(())
    } else {
        Err("Die Organisation ist nicht mehr geöffnet.".into())
    }
}

/// Erst in eine Zwischendatei, dann umbenennen: nie ein halbes Bild.
fn ablegen(ordner: &Path, daten: &[u8], schluessel: &[u8; 32]) -> Result<String, String> {
    let fehler = |e: std::io::Error| format!("Bild nicht speicherbar: {e}");
    fs::create_dir_all(ordner).map_err(fehler)?;
    let id = loop {
        let id = zufalls_id();
        if !ordner.join(format!("{id}.enc")).exists() {
            break id;
        }
    };
    let tmp = ordner.join(format!("{id}.tmp"));
    fs::write(&tmp, verschluesseln(daten, schluessel, &id)?).map_err(fehler)?;
    fs::rename(&tmp, ordner.join(format!("{id}.enc"))).map_err(fehler)?;
    Ok(id)
}

/// Ein Bild aus einem geteilten Projekt unter SEINER Kennung ablegen (die steht
/// auf dem Blatt). Gibt es sie hier schon, bleibt das vorhandene Bild.
fn ablegen_als(ordner: &Path, id: &str, daten: &[u8], schluessel: &[u8; 32]) -> Result<(), String> {
    let fehler = |e: std::io::Error| format!("Bild nicht speicherbar: {e}");
    let ziel = ordner.join(format!("{id}.enc"));
    if ziel.exists() {
        return Ok(());
    }
    fs::create_dir_all(ordner).map_err(fehler)?;
    let tmp = ordner.join(format!("{id}.tmp"));
    fs::write(&tmp, verschluesseln(daten, schluessel, id)?).map_err(fehler)?;
    fs::rename(&tmp, &ziel).map_err(fehler)
}

/// Für ablage.rs: Bilddatei einer offenen Organisation lesen bzw. anlegen.
pub fn holen(app: &tauri::AppHandle, org: &str, id: &str, schluessel: &str) -> Result<Vec<u8>, String> {
    offen_pruefen(app, org)?;
    if !tresor::id_gueltig(id) {
        return Err("Unbekanntes Bild.".into());
    }
    let inhalt = fs::read(ordner(app, org)?.join(format!("{id}.enc"))).map_err(|_| "Die Bilddatei fehlt.".to_string())?;
    entschluesseln(&inhalt, &*schluessel_lesen(schluessel)?, id)
}
pub fn dazulegen(app: &tauri::AppHandle, org: &str, id: &str, schluessel: &str, daten: &[u8]) -> Result<(), String> {
    offen_pruefen(app, org)?;
    if !tresor::id_gueltig(id) {
        return Err("Unbekanntes Bild.".into());
    }
    ablegen_als(&ordner(app, org)?, id, daten, &*schluessel_lesen(schluessel)?)
}

/// Welche dieser Bilder liegen auf diesem Computer?
#[tauri::command(async)]
pub fn bilder_da(app: tauri::AppHandle, org: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    offen_pruefen(&app, &org)?;
    let da: std::collections::HashSet<String> = liste(&ordner(&app, &org)?).into_iter().map(|(id, _)| id).collect();
    Ok(ids.into_iter().filter(|id| da.contains(id)).collect())
}

/// Löscht Bilder, die nirgends mehr vorkommen und älter als `schonzeit` sind.
fn aufraeumen(ordner: &Path, behalten: &[String], schonzeit: Duration) -> usize {
    let alt = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d >= schonzeit);
    liste(ordner).iter().filter(|(id, p)| !behalten.contains(id) && alt(p) && fs::remove_file(p).is_ok()).count()
}

fn kopfzeile<'a>(request: &'a tauri::ipc::Request<'_>, name: &str) -> Result<&'a str, String> {
    request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or_else(|| format!("Angabe „{name}“ fehlt."))
}

// Die Befehle laufen neben dem Fenster her (async), damit es beim Laden vieler
// Bilder nicht stockt.

/// Bild ablegen. Es kommt als rohe Bytes, Organisation und Schlüssel stehen in
/// den Kopfzeilen. -> Kennung
#[tauri::command(async)]
pub fn bild_ablegen(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(daten) = request.body() else {
        return Err("Das Bild kam nicht an.".into());
    };
    if daten.is_empty() || daten.len() > MAX_GROESSE {
        return Err("Das Bild ist leer oder zu groß.".into());
    }
    let org = kopfzeile(&request, "org")?;
    offen_pruefen(&app, org)?;
    let schluessel = schluessel_lesen(kopfzeile(&request, "schluessel")?)?;
    ablegen(&ordner(&app, org)?, daten, &schluessel)
}

/// Bild lesen, als rohe Bytes fürs Fenster.
#[tauri::command(async)]
pub fn bild_lesen(app: tauri::AppHandle, org: String, id: String, schluessel: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(holen(&app, &org, &id, &schluessel)?))
}

/// Nach dem Öffnen einer Organisation: nicht mehr gebrauchte Bilder löschen.
#[tauri::command(async)]
pub fn bilder_aufraeumen(app: tauri::AppHandle, org: String, behalten: Vec<String>) -> Result<usize, String> {
    offen_pruefen(&app, &org)?;
    Ok(aufraeumen(&ordner(&app, &org)?, &behalten, SCHONZEIT))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "0123456789abcdef";

    #[test]
    fn hin_und_zurueck_und_kein_klartext() {
        let inhalt = verschluesseln(b"RIFF geheimes Foto", &[7; 32], ID).unwrap();
        assert!(!inhalt.windows(8).any(|w| w == b"geheimes"));
        assert_eq!(entschluesseln(&inhalt, &[7; 32], ID).unwrap(), b"RIFF geheimes Foto");
        assert_ne!(inhalt, verschluesseln(b"RIFF geheimes Foto", &[7; 32], ID).unwrap());
    }

    #[test]
    fn falscher_schluessel_falsche_kennung_veraendertes_byte() {
        let mut inhalt = verschluesseln(b"Bild", &[7; 32], ID).unwrap();
        assert!(entschluesseln(&inhalt, &[8; 32], ID).is_err());
        assert!(entschluesseln(&inhalt, &[7; 32], "fedcba9876543210").is_err());
        assert!(entschluesseln(&inhalt[..20], &[7; 32], ID).is_err());
        *inhalt.last_mut().unwrap() ^= 1;
        assert!(entschluesseln(&inhalt, &[7; 32], ID).is_err());
    }

    #[test]
    fn schluessel_aus_hex() {
        assert_eq!(schluessel_lesen(&("00".repeat(31) + "ff")).unwrap()[31], 255);
        for falsch in ["", "zz", &"g".repeat(64), &"ä".repeat(32), &"+f".repeat(32)] {
            assert!(schluessel_lesen(falsch).is_err());
        }
    }

    #[test]
    fn dazulegen_ueberschreibt_nie() {
        let o = std::env::temp_dir().join(format!("brainstorm-test-{}", zufalls_id()));
        ablegen_als(&o, ID, b"eins", &[1; 32]).unwrap();
        ablegen_als(&o, ID, b"zwei", &[1; 32]).unwrap();
        let inhalt = fs::read(o.join(format!("{ID}.enc"))).unwrap();
        assert_eq!(entschluesseln(&inhalt, &[1; 32], ID).unwrap(), b"eins");
        assert_eq!(fs::read_dir(&o).unwrap().count(), 1, "keine Zwischendatei bleibt");
        fs::remove_dir_all(o).unwrap();
    }

    #[test]
    fn ablegen_und_aufraeumen() {
        let o = std::env::temp_dir().join(format!("brainstorm-test-{}", zufalls_id()));
        let a = ablegen(&o, b"eins", &[1; 32]).unwrap();
        let b = ablegen(&o, b"zwei", &[1; 32]).unwrap();
        fs::write(o.join("notiz.txt"), b"fremd").unwrap();
        assert_eq!(liste(&o).len(), 2);
        assert_eq!(aufraeumen(&o, &[a.clone()], SCHONZEIT), 0, "frische Bilder bleiben");
        assert_eq!(aufraeumen(&o, &[a.clone()], Duration::ZERO), 1);
        assert_eq!(liste(&o).iter().map(|(i, _)| i.clone()).collect::<Vec<_>>(), [a]);
        assert!(!o.join(format!("{b}.enc")).exists() && o.join("notiz.txt").exists());
        fs::remove_dir_all(o).unwrap();
    }
}
