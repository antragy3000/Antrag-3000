// ============================================================
// Belege: Rechnungen, Fotos und E-Rechnungen VERSCHLUESSELT ablegen
// ============================================================
//
// WARUM verschluesselt: In Papierkram bleiben alle Buchhaltungsdaten lokal
// verschluesselt (Spezifikation, Abschnitt 10). Die einzige bewusste
// Klartext-Kopie ist spaeter das Archivpaket, das du selbst erzeugst.
//
// WARUM ein eigener, zufaelliger Beleg-Schluessel je Buchhaltung (und nicht
// der Schluessel aus dem Passwort): Der Passwort-Schluessel aendert sich,
// wenn das Passwort geaendert wird – dann waeren alle alten Belege nicht
// mehr lesbar. Der Beleg-Schluessel liegt dagegen IM Tresor der Buchhaltung
// (also selbst mit dem Passwort geschuetzt) und zieht bei einer
// Passwortaenderung oder Sicherung einfach mit um.
//
// Dateiformat je Beleg: "PK3BELEG" | Version (1 Byte) | Nonce (12 Byte) |
// verschluesselte Daten (AES-256-GCM, gleiche Bibliothek wie der Tresor).
// Die Beleg-ID wird als "zusaetzliche Daten" mit versiegelt: Vertauscht
// jemand zwei Dateien, laesst sich keine mehr oeffnen.
//
// Regeln: Eine Beleg-Datei wird nie ueberschrieben (Belege sind
// unveraenderbar), und es geht nur bei ENTSPERRTER Buchhaltung.
// Der gemeinsame Tresor-Code (tresor.rs) bleibt dafuer unveraendert.

use std::fs;
use std::path::PathBuf;

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use tauri::Manager;
use zeroize::Zeroizing;

use crate::tresor;

const MAGIC: &[u8; 8] = b"PK3BELEG";
const VERSION: u8 = 1;
const NONCE_LAENGE: usize = 12;
const KOPF_LAENGE: usize = 8 + 1 + NONCE_LAENGE;
/// Groesste erlaubte Belegdatei. Handyfotos und PDFs liegen weit darunter.
pub(crate) const MAX_GROESSE: usize = 50 * 1024 * 1024;

/// Feste Meldung, an der das Fenster "gibt es schon" erkennt.
pub(crate) const VORHANDEN: &str = "BELEG_VORHANDEN";
const NICHT_OFFEN: &str = "Die Buchhaltung ist nicht entsperrt.";
const KAPUTT: &str = "Der Beleg laesst sich nicht oeffnen – die Datei ist beschaedigt oder gehoert nicht zu dieser Buchhaltung.";

/// 64 Hexzeichen -> 32 Byte Schluessel (wird nach Gebrauch mit Nullen ueberschrieben).
fn schluessel_lesen(hex: &str) -> Result<Zeroizing<[u8; 32]>, String> {
    let fehler = || "Ungueltiger Beleg-Schluessel.".to_string();
    if hex.len() != 64 {
        return Err(fehler());
    }
    let mut k = Zeroizing::new([0u8; 32]);
    for (i, paar) in hex.as_bytes().chunks(2).enumerate() {
        let s = std::str::from_utf8(paar).map_err(|_| fehler())?;
        k[i] = u8::from_str_radix(s, 16).map_err(|_| fehler())?;
    }
    Ok(k)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Verschluesselt einen Beleg (reine Funktion, darum mit cargo test pruefbar).
pub(crate) fn verschluesseln(klartext: &[u8], schluessel: &[u8; 32], id: &str) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; NONCE_LAENGE];
    OsRng.fill_bytes(&mut nonce);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel));
    let geheim = cipher
        .encrypt(Nonce::from_slice(&nonce), Payload { msg: klartext, aad: id.as_bytes() })
        .map_err(|_| "Verschluesselung fehlgeschlagen.".to_string())?;
    let mut inhalt = Vec::with_capacity(KOPF_LAENGE + geheim.len());
    inhalt.extend_from_slice(MAGIC);
    inhalt.push(VERSION);
    inhalt.extend_from_slice(&nonce);
    inhalt.extend_from_slice(&geheim);
    Ok(inhalt)
}

/// Gegenstueck zu verschluesseln(). Falscher Schluessel, falsche ID oder ein
/// veraendertes Byte -> Fehler (das Siegel von AES-GCM bricht).
pub(crate) fn entschluesseln(inhalt: &[u8], schluessel: &[u8; 32], id: &str) -> Result<Vec<u8>, String> {
    if inhalt.len() < KOPF_LAENGE + 16 || &inhalt[..8] != MAGIC || inhalt[8] != VERSION {
        return Err(KAPUTT.into());
    }
    let nonce = &inhalt[9..KOPF_LAENGE];
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel));
    cipher
        .decrypt(Nonce::from_slice(nonce), Payload { msg: &inhalt[KOPF_LAENGE..], aad: id.as_bytes() })
        .map_err(|_| KAPUTT.to_string())
}

/// Ordner der Belege einer Buchhaltung: %APPDATA%\com.antrag3000.papierkram\belege\<id>\
fn ordner(app: &tauri::AppHandle, org: &str) -> Result<PathBuf, String> {
    if !tresor::id_gueltig(org) {
        return Err("Unbekannte Buchhaltung.".into());
    }
    let pfad = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Datenordner nicht ermittelbar: {e}"))?
        .join("belege")
        .join(org);
    fs::create_dir_all(&pfad).map_err(|e| format!("Belegordner nicht anlegbar: {e}"))?;
    Ok(pfad)
}

fn offen_pruefen(state: &tauri::State<tresor::TresorZustand>, org: &str) -> Result<(), String> {
    if state.geheim.lock().unwrap().contains_key(org) {
        Ok(())
    } else {
        Err(NICHT_OFFEN.into())
    }
}

fn kopfzeile<'a>(request: &'a tauri::ipc::Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Angabe '{name}' fehlt."))
}

/// Neuer zufaelliger Beleg-Schluessel (64 Hexzeichen). Das Fenster speichert
/// ihn im Tresor der Buchhaltung, BEVOR der erste Beleg abgelegt wird.
#[tauri::command]
pub fn beleg_schluessel_erzeugen(state: tauri::State<tresor::TresorZustand>, org: String) -> Result<String, String> {
    offen_pruefen(&state, &org)?;
    let mut k = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(k.as_mut());
    Ok(hex(k.as_ref()))
}

/// Beleg ablegen. Die Datei kommt als rohe Bytes (schnell, ohne Umweg ueber
/// Text); Buchhaltung und Schluessel stehen in den Kopfzeilen der Anfrage.
/// Gibt die Beleg-ID zurueck.
///
/// Kopfzeile "id" (seit P4b, nur beim Einlesen eines Archivs): Der Beleg
/// behaelt seine alte Kennung, weil das Zuordnungs-Protokoll darauf
/// verweist. Gibt es die Datei schon, kommt der Fehler VORHANDEN zurueck
/// (beim Fortsetzen eines abgebrochenen Einlesens: ueberspringen).
#[tauri::command]
pub fn beleg_ablegen(
    app: tauri::AppHandle,
    state: tauri::State<tresor::TresorZustand>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(daten) = request.body() else {
        return Err("Die Datei kam nicht an.".into());
    };
    if daten.is_empty() {
        return Err("Die Datei ist leer.".into());
    }
    if daten.len() > MAX_GROESSE {
        return Err("Die Datei ist zu gross (hoechstens 50 MB).".into());
    }
    let org = kopfzeile(&request, "org")?;
    offen_pruefen(&state, org)?;
    let schluessel = schluessel_lesen(kopfzeile(&request, "schluessel")?)?;
    let ordner = ordner(&app, org)?;

    let (id, ziel) = match request.headers().get("id").and_then(|v| v.to_str().ok()) {
        // Vorgegebene ID (Archiv einlesen)
        Some(alt) => {
            if !tresor::id_gueltig(alt) {
                return Err("Ungueltige Beleg-Kennung.".into());
            }
            let ziel = ordner.join(format!("{alt}.enc"));
            if ziel.exists() {
                return Err(VORHANDEN.into());
            }
            (alt.to_string(), ziel)
        }
        // Frische ID, die es noch nicht gibt.
        None => loop {
            let mut z = [0u8; 8];
            OsRng.fill_bytes(&mut z);
            let id = hex(&z);
            let ziel = ordner.join(format!("{id}.enc"));
            if !ziel.exists() {
                break (id, ziel);
            }
        },
    };
    let inhalt = verschluesseln(daten, &schluessel, &id)?;
    // Erst vollstaendig in eine Zwischendatei, dann umbenennen: Ein Absturz
    // hinterlaesst nie einen halben Beleg unter dem richtigen Namen.
    let tmp = ziel.with_extension("enc.tmp");
    fs::write(&tmp, &inhalt).map_err(|e| format!("Beleg nicht speicherbar: {e}"))?;
    if ziel.exists() {
        let _ = fs::remove_file(&tmp);
        return Err("Beleg-ID schon vergeben – bitte noch einmal versuchen.".into());
    }
    fs::rename(&tmp, &ziel).map_err(|e| format!("Beleg nicht speicherbar: {e}"))?;
    Ok(id)
}

/// Beleg lesen (entschluesselt, als rohe Bytes fuers Fenster).
#[tauri::command]
pub fn beleg_lesen(
    app: tauri::AppHandle,
    state: tauri::State<tresor::TresorZustand>,
    org: String,
    id: String,
    schluessel: String,
) -> Result<tauri::ipc::Response, String> {
    offen_pruefen(&state, &org)?;
    if !tresor::id_gueltig(&id) {
        return Err("Unbekannter Beleg.".into());
    }
    let schluessel = schluessel_lesen(&schluessel)?;
    let pfad = ordner(&app, &org)?.join(format!("{id}.enc"));
    let inhalt = fs::read(&pfad).map_err(|_| "Die Belegdatei fehlt.".to_string())?;
    Ok(tauri::ipc::Response::new(entschluesseln(&inhalt, &schluessel, &id)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "0123456789abcdef";
    fn k(b: u8) -> [u8; 32] {
        [b; 32]
    }

    #[test]
    fn hin_und_zurueck() {
        let text = b"%PDF-1.7 Rechnung 2026-031".to_vec();
        let inhalt = verschluesseln(&text, &k(7), ID).unwrap();
        assert_eq!(&inhalt[..8], MAGIC);
        assert!(!inhalt.windows(8).any(|w| w == &b"Rechnung"[..]), "Klartext darf nicht in der Datei stehen");
        assert_eq!(entschluesseln(&inhalt, &k(7), ID).unwrap(), text);
    }

    #[test]
    fn falscher_schluessel_falsche_id_veraendertes_byte() {
        let inhalt = verschluesseln(b"Beleg", &k(7), ID).unwrap();
        assert!(entschluesseln(&inhalt, &k(8), ID).is_err());
        assert!(entschluesseln(&inhalt, &k(7), "fedcba9876543210").is_err());
        let mut kaputt = inhalt.clone();
        let letzte = kaputt.len() - 1;
        kaputt[letzte] ^= 1;
        assert!(entschluesseln(&kaputt, &k(7), ID).is_err());
        assert!(entschluesseln(&inhalt[..10], &k(7), ID).is_err());
    }

    #[test]
    fn jedes_mal_andere_nonce() {
        let a = verschluesseln(b"x", &k(1), ID).unwrap();
        let b = verschluesseln(b"x", &k(1), ID).unwrap();
        assert_ne!(a, b);
    }

    #[test]
    fn schluessel_aus_hex() {
        let h = "00".repeat(31) + "ff";
        assert_eq!(schluessel_lesen(&h).unwrap()[31], 255);
        assert!(schluessel_lesen("zz").is_err());
        assert!(schluessel_lesen(&"g".repeat(64)).is_err());
    }
}
