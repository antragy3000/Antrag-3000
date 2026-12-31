// ============================================================
// Übergabe Antrag 3000 -> Papierkram 3000 (Datei ".a3kuebergabe")
// ============================================================
//
// WAS: Antrag 3000 packt die Belege und Geldquellen eines Projekts in EINE
// verschlüsselte Datei. Papierkram öffnet sie mit einem Einmal-Code.
// Die verbindliche Beschreibung steht in
// docs-intern/buchhaltung/Uebergabe-Format.md (§2 Datei, §7 Code).
//
// WARUM eine gemeinsame Datei für beide Apps: Antrag 3000 bindet genau diesen
// Code per #[path] ein (so wie Papierkram den Tresor von Antrag 3000
// einbindet). Dann KANN das Format auf beiden Seiten nicht auseinanderlaufen.
// Darum steht hier nichts, was nur eine App kennt (kein Tauri, kein Tresor) –
// nur argon2, aes-gcm, zeroize und serde_json, die beide Apps schon haben.
//
// NUR die Papierkram-Sitzung ändert diese Datei.
//
// Aufbau der Datei (Bytes):
//   "A3KUEB01" (8) | Art (1) | Salt (16) | Nonce (12) | Chiffrat + Siegel (16)
// Inhalt vor dem Verschlüsseln:
//   [Länge L des Manifests, 4 Byte big-endian][Manifest, L Byte JSON][Datei 1][Datei 2]…
// Die Dateigrößen stehen im Manifest (dateien[].groesse) – darüber werden die
// Dateien beim Öffnen wieder auseinandergeschnitten.
//
// Stufe 2 (Postfach, Absprache §6): zwei weitere Arten mit derselben Kennung.
//   Art 0x03 Kopplungs-Angebot: wie 0x01, Inhalt = kleines JSON mit dem
//            Kopplungs-Schlüssel, geschützt durch einen Einmal-Code.
//   Art 0x02 Postfach-Nachricht: "A3KUEB01" | 0x02 | Kopplungs-ID (16) |
//            Nonce (12) | Chiffrat + Siegel – Schlüssel = Kopplungs-Schlüssel,
//            Inhalt wie bei 0x01. Die AAD umfasst auch die Kopplungs-ID.

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{AeadInPlace, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Key, Nonce, Tag};
use zeroize::Zeroizing;

/// Kennung am Dateianfang; "01" ist die Formatversion.
const KENNUNG: &[u8; 8] = b"A3KUEB01";
/// Die ersten 6 Zeichen der Kennung – daran erkennen wir eine Übergabe aus
/// einer NEUEREN Version (z. B. "A3KUEB02"), um das ehrlich zu sagen.
const KENNUNG_STAMM: &[u8; 6] = b"A3KUEB";
/// Art 0x01 = mit Einmal-Code, 0x02 = Postfach-Nachricht (gekoppelt),
/// 0x03 = Kopplungs-Angebot (mit Einmal-Code).
const ART_CODE: u8 = 0x01;
const ART_KOPPLUNG: u8 = 0x02;
const ART_ANGEBOT: u8 = 0x03;
/// Länge der Kopplungs-ID (zufällig, 16 Byte = 32 Hex-Zeichen).
pub const KOPPLUNG_ID_LAENGE: usize = 16;
/// Kopf einer Postfach-Nachricht: Kennung + Art + Kopplungs-ID + Nonce.
const POST_KOPF_LAENGE: usize = 8 + 1 + KOPPLUNG_ID_LAENGE + NONCE_LAENGE;
/// AAD der Postfach-Nachricht: Kennung + Art + Kopplungs-ID.
const POST_AAD_LAENGE: usize = 8 + 1 + KOPPLUNG_ID_LAENGE;
/// Ein Kopplungs-Angebot ist winzig; mehr ist verdächtig.
pub const MAX_ANGEBOT: usize = 16 * 1024;

const SALT_LAENGE: usize = 16;
const NONCE_LAENGE: usize = 12;
const SIEGEL_LAENGE: usize = 16;
/// Kennung + Art + Salt + Nonce.
const KOPF_LAENGE: usize = 8 + 1 + SALT_LAENGE + NONCE_LAENGE;
/// Die Zusatzdaten (AAD) für das Siegel: Kennung + Art. So kann niemand die
/// Art unbemerkt umschalten.
const AAD_LAENGE: usize = 9;

/// Grenzen (Absprache §2). WARUM: Eine kaputte oder böswillige Datei soll
/// nicht den ganzen Speicher füllen können, und Antrag 3000 soll bei
/// riesigen Dateien verständlich abbrechen statt hängen zu bleiben.
pub const MAX_MANIFEST: usize = 5 * 1024 * 1024;
pub const MAX_DATEI: usize = 50 * 1024 * 1024;
pub const MAX_GESAMT: usize = 500 * 1024 * 1024;

/// Die 30 Zeichen, aus denen ein Code besteht: Ziffern 2–9 und Buchstaben
/// ohne I, L, O, U. WARUM: 0/O und 1/I/L sieht man beim Abtippen leicht falsch.
const CODE_ZEICHEN: &[u8; 30] = b"23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LAENGE: usize = 12;

/// Argon2id-Einstellungen für den Code: 64 MiB Speicher, 3 Durchgänge, 1 Spur.
/// WARUM stärker als beim Tresor: Der Code ist kürzer als ein gutes Passwort.
/// Jeder Rate-Versuch muss diese teure Rechnung machen – das bremst
/// Durchprobieren, für den Menschen dauert es nur einen Augenblick.
const ARGON_SPEICHER_KIB: u32 = 64 * 1024;
const ARGON_DURCHGAENGE: u32 = 3;
const ARGON_SPUREN: u32 = 1;

// ------------------------------------------------------------
// Einmal-Code
// ------------------------------------------------------------

/// Neuer Einmal-Code, z. B. "K7QF-3MXA-9TPR" (12 Zeichen in drei Blöcken).
pub fn code_erzeugen() -> String {
    let mut zeichen = Vec::with_capacity(CODE_LAENGE);
    let mut puffer = [0u8; 32];
    while zeichen.len() < CODE_LAENGE {
        OsRng.fill_bytes(&mut puffer);
        for &b in puffer.iter() {
            // WARUM nur Werte unter 240: 240 = 8 × 30. Sonst kämen die ersten
            // Zeichen des Vorrats minimal öfter vor ("Verwerfen und neu ziehen").
            if b < 240 && zeichen.len() < CODE_LAENGE {
                zeichen.push(CODE_ZEICHEN[(b % 30) as usize] as char);
            }
        }
    }
    puffer.iter_mut().for_each(|b| *b = 0);
    let s: String = zeichen.into_iter().collect();
    format!("{}-{}-{}", &s[0..4], &s[4..8], &s[8..12])
}

/// Macht aus der Eingabe den Code, der in die Schlüssel-Ableitung geht:
/// Großbuchstaben, ohne Leerzeichen/Zeilenumbrüche und Bindestriche.
/// Prüft schon hier das Format – WARUM: Ein Tippfehler wie "O" statt "0"
/// soll sofort eine klare Meldung geben, nicht erst nach der teuren Rechnung
/// "Code falsch".
pub fn code_normalisieren(code: &str) -> Result<Zeroizing<String>, String> {
    let n: Zeroizing<String> = Zeroizing::new(
        code.chars()
            .filter(|c| !c.is_whitespace() && *c != '-')
            .flat_map(|c| c.to_uppercase())
            .collect(),
    );
    if n.chars().count() != CODE_LAENGE
        || !n.bytes().all(|b| CODE_ZEICHEN.contains(&b))
    {
        return Err(format!(
            "Der Code hat nicht das richtige Format. Er besteht aus {} Zeichen \
             (Ziffern und Buchstaben), z. B. K7QF-3MXA-9TPR.",
            CODE_LAENGE
        ));
    }
    Ok(n)
}

/// Code + Salt -> 32-Byte-Schlüssel per Argon2id.
fn schluessel_ableiten(code_norm: &str, salt: &[u8]) -> Result<Zeroizing<[u8; 32]>, String> {
    let params = argon2::Params::new(ARGON_SPEICHER_KIB, ARGON_DURCHGAENGE, ARGON_SPUREN, Some(32))
        .map_err(|e| format!("Interner Fehler (Argon2-Einstellungen): {e}"))?;
    let argon = argon2::Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params);
    let mut k = Zeroizing::new([0u8; 32]);
    argon
        .hash_password_into(code_norm.as_bytes(), salt, k.as_mut())
        .map_err(|e| format!("Interner Fehler (Schlüssel ableiten): {e}"))?;
    Ok(k)
}

// ------------------------------------------------------------
// Grenzen und Manifest-Dateiliste
// ------------------------------------------------------------

/// Prüft die Größen-Grenzen nur anhand von Längen (so lässt es sich testen,
/// ohne 500 MB Speicher zu belegen).
fn grenzen_pruefen(manifest_len: usize, datei_laengen: &[usize]) -> Result<(), String> {
    if manifest_len > MAX_MANIFEST {
        return Err("Die Übergabe ist zu groß: Die Beleg-Liste ist größer als 5 MB.".into());
    }
    let mut gesamt: usize = 4 + manifest_len;
    for (i, &l) in datei_laengen.iter().enumerate() {
        if l > MAX_DATEI {
            return Err(format!(
                "Die Übergabe ist zu groß: Datei Nr. {} ist größer als 50 MB.",
                i + 1
            ));
        }
        gesamt = gesamt
            .checked_add(l)
            .ok_or_else(|| "Die Übergabe ist zu groß (mehr als 500 MB).".to_string())?;
    }
    if gesamt > MAX_GESAMT {
        return Err("Die Übergabe ist zu groß (mehr als 500 MB zusammen).".into());
    }
    Ok(())
}

/// Liest aus dem Manifest die Liste der Dateigrößen (dateien[].groesse).
fn dateigroessen(manifest_json: &str) -> Result<Vec<usize>, String> {
    let wert: serde_json::Value = serde_json::from_str(manifest_json)
        .map_err(|_| "Die Beleg-Liste in der Übergabe ist kein gültiges JSON.".to_string())?;
    let liste = wert
        .get("dateien")
        .and_then(|d| d.as_array())
        .ok_or_else(|| "In der Beleg-Liste fehlt die Liste „dateien“.".to_string())?;
    liste
        .iter()
        .enumerate()
        .map(|(i, d)| {
            d.get("groesse")
                .and_then(|g| g.as_u64())
                .and_then(|g| usize::try_from(g).ok())
                .ok_or_else(|| format!("Bei Datei Nr. {} fehlt eine gültige Größe.", i + 1))
        })
        .collect()
}

// ------------------------------------------------------------
// Verpacken
// ------------------------------------------------------------

/// Manifest + Dateien -> fertige Bytes einer .a3kuebergabe (Art 0x01).
/// `dateien` in derselben Reihenfolge wie `manifest.dateien`.
pub fn verpacken_mit_code(
    manifest_json: &str,
    dateien: &[Vec<u8>],
    code: &str,
) -> Result<Vec<u8>, String> {
    let mut salt = [0u8; SALT_LAENGE];
    let mut nonce = [0u8; NONCE_LAENGE];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);
    verpacken_kern(manifest_json, dateien, code, &salt, &nonce)
}

/// Der eigentliche Ablauf, mit Salt und Nonce von außen. WARUM getrennt:
/// So kann ein Test mit festen Werten prüfen, dass immer GENAU dieselben
/// Bytes herauskommen – merkt also, falls jemand das Format versehentlich
/// ändert. Im echten Betrieb kommen Salt und Nonce immer frisch vom Zufall.
fn verpacken_kern(
    manifest_json: &str,
    dateien: &[Vec<u8>],
    code: &str,
    salt: &[u8; SALT_LAENGE],
    nonce: &[u8; NONCE_LAENGE],
) -> Result<Vec<u8>, String> {
    let code_norm = code_normalisieren(code)?;
    let laengen = inhalt_pruefen(manifest_json, dateien)?;

    let schluessel = schluessel_ableiten(&code_norm, salt)?;
    let chiffre = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel.as_ref()));

    // WARUM alles in EINEN Puffer: Bei bis zu 500 MB sollen nicht drei Kopien
    // im Speicher liegen. Kopf vorne, dahinter der Klartext, der dann an Ort
    // und Stelle verschlüsselt wird.
    let inhalt_len = 4 + manifest_json.len() + laengen.iter().sum::<usize>();
    let mut aus: Vec<u8> = Vec::with_capacity(KOPF_LAENGE + inhalt_len + SIEGEL_LAENGE);
    aus.extend_from_slice(KENNUNG);
    aus.push(ART_CODE);
    aus.extend_from_slice(salt);
    aus.extend_from_slice(nonce);
    inhalt_anhaengen(&mut aus, manifest_json, dateien);

    let (kopf, rest) = aus.split_at_mut(KOPF_LAENGE);
    let siegel = chiffre
        .encrypt_in_place_detached(Nonce::from_slice(nonce), &kopf[..AAD_LAENGE], rest)
        .map_err(|_| "Verschlüsseln fehlgeschlagen.".to_string())?;
    aus.extend_from_slice(&siegel);
    Ok(aus)
}

/// Prüft, dass das Manifest genau zu den Dateien passt, und die Grenzen.
/// Gibt die Dateilängen zurück.
fn inhalt_pruefen(manifest_json: &str, dateien: &[Vec<u8>]) -> Result<Vec<usize>, String> {
    // Das Manifest muss genau zu den mitgegebenen Dateien passen. WARUM schon
    // hier: Im Inhalt stehen keine Dateilängen – Papierkram schneidet nach
    // den Angaben im Manifest. Ein Fehler würde sonst erst dort auffallen.
    let groessen = dateigroessen(manifest_json)?;
    if groessen.len() != dateien.len() {
        return Err(format!(
            "Interner Fehler: Die Beleg-Liste nennt {} Dateien, mitgegeben wurden {}.",
            groessen.len(),
            dateien.len()
        ));
    }
    for (i, (g, d)) in groessen.iter().zip(dateien).enumerate() {
        if *g != d.len() {
            return Err(format!(
                "Interner Fehler: Datei Nr. {} hat {} Byte, laut Beleg-Liste {}.",
                i + 1,
                d.len(),
                g
            ));
        }
    }
    let laengen: Vec<usize> = dateien.iter().map(|d| d.len()).collect();
    grenzen_pruefen(manifest_json.len(), &laengen)?;
    Ok(laengen)
}

/// Hängt den Klartext-Inhalt an: [Länge][Manifest][Datei 1][Datei 2]…
fn inhalt_anhaengen(aus: &mut Vec<u8>, manifest_json: &str, dateien: &[Vec<u8>]) {
    aus.extend_from_slice(&(manifest_json.len() as u32).to_be_bytes());
    aus.extend_from_slice(manifest_json.as_bytes());
    for d in dateien {
        aus.extend_from_slice(d);
    }
}

// ------------------------------------------------------------
// Auspacken
// ------------------------------------------------------------

/// Umkehrung: Bytes einer .a3kuebergabe + Code -> (Manifest-JSON, Dateien).
/// Braucht nur Papierkram. Falscher Code -> verständlicher Fehler.
pub fn auspacken_mit_code(bytes: &[u8], code: &str) -> Result<(String, Vec<Vec<u8>>), String> {
    // Erst alles prüfen, was ohne die teure Schlüssel-Rechnung geht.
    if bytes.len() < KENNUNG_STAMM.len() || &bytes[..KENNUNG_STAMM.len()] != KENNUNG_STAMM {
        return Err("Das ist keine Übergabe-Datei aus Antrag 3000.".into());
    }
    if bytes.len() < KENNUNG.len() || &bytes[..KENNUNG.len()] != KENNUNG {
        return Err("Diese Übergabe stammt aus einer neueren Version von Antrag 3000. \
                    Bitte Papierkram 3000 aktualisieren."
            .into());
    }
    if bytes.len() < KOPF_LAENGE + SIEGEL_LAENGE {
        return Err("Die Übergabe-Datei ist unvollständig (zu kurz).".into());
    }
    match bytes[8] {
        ART_CODE => {}
        ART_KOPPLUNG => {
            return Err("Diese Übergabe ist für gekoppelte Programme gedacht und lag \
                        im Postfach – sie lässt sich nicht mit einem Code öffnen."
                .into())
        }
        ART_ANGEBOT => {
            return Err("Das ist ein Kopplungs-Angebot, keine Übergabe. Es wird in \
                        Antrag 3000 über „Mit Papierkram koppeln“ angenommen."
                .into())
        }
        _ => return Err("Die Übergabe-Datei ist beschädigt (unbekannte Art).".into()),
    }
    let code_norm = code_normalisieren(code)?;

    let salt = &bytes[9..9 + SALT_LAENGE];
    let nonce = &bytes[9 + SALT_LAENGE..KOPF_LAENGE];
    let siegel_ab = bytes.len() - SIEGEL_LAENGE;
    // Größe vorab begrenzen, bevor wir eine Kopie anlegen.
    if siegel_ab - KOPF_LAENGE > MAX_GESAMT {
        return Err("Die Übergabe-Datei ist zu groß (mehr als 500 MB).".into());
    }

    let schluessel = schluessel_ableiten(&code_norm, salt)?;
    let chiffre = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel.as_ref()));

    // Klartext landet in einem Puffer, der beim Verlassen überschrieben wird
    // (er enthält Belege und Beträge).
    let mut inhalt = Zeroizing::new(bytes[KOPF_LAENGE..siegel_ab].to_vec());
    chiffre
        .decrypt_in_place_detached(
            Nonce::from_slice(nonce),
            &bytes[..AAD_LAENGE],
            inhalt.as_mut_slice(),
            Tag::from_slice(&bytes[siegel_ab..]),
        )
        // WARUM eine Meldung für beides: Ein falscher Code und eine
        // veränderte Datei sehen für das Siegel genau gleich aus.
        .map_err(|_| {
            "Der Code passt nicht zu dieser Datei – oder die Datei wurde \
             unterwegs beschädigt. Bitte den Code noch einmal prüfen."
                .to_string()
        })?;

    zerlegen(&inhalt)
}

/// Schneidet den entschlüsselten Inhalt in Manifest und Dateien.
fn zerlegen(inhalt: &[u8]) -> Result<(String, Vec<Vec<u8>>), String> {
    let kaputt = || "Der Inhalt der Übergabe ist fehlerhaft aufgebaut.".to_string();
    if inhalt.len() < 4 {
        return Err(kaputt());
    }
    let l = u32::from_be_bytes([inhalt[0], inhalt[1], inhalt[2], inhalt[3]]) as usize;
    if l > MAX_MANIFEST || l > inhalt.len() - 4 {
        return Err(kaputt());
    }
    let manifest = std::str::from_utf8(&inhalt[4..4 + l])
        .map_err(|_| kaputt())?
        .to_string();
    let groessen = dateigroessen(&manifest)?;
    grenzen_pruefen(l, &groessen)?;

    let mut pos = 4 + l;
    let mut dateien = Vec::with_capacity(groessen.len());
    for g in groessen {
        let ende = pos.checked_add(g).ok_or_else(kaputt)?;
        if ende > inhalt.len() {
            return Err(kaputt());
        }
        dateien.push(inhalt[pos..ende].to_vec());
        pos = ende;
    }
    if pos != inhalt.len() {
        return Err(kaputt());
    }
    Ok((manifest, dateien))
}

// ------------------------------------------------------------
// Stufe 2: Kopplung und Postfach (Absprache §6)
// ------------------------------------------------------------
//
// WARUM ein Postfach statt einer Live-Verbindung: Beide Programme laufen auf
// demselben Computer. Ein Ordner ist der einfachste Weg ohne offenen
// Netzwerk-Anschluss und ohne neue Abhängigkeit. Was dort liegt, ist
// verschlüsselt – mit einem Schlüssel, den nur die beiden Tresore kennen.

/// Ordnername der Papierkram-Daten (= Tauri-"identifier") und Unterordner.
pub const PAPIERKRAM_KENNUNG: &str = "com.antrag3000.papierkram";
pub const POSTFACH_ORDNER: &str = "postfach";

/// Nur für Tests (Debug-Bau): Umgebungsvariable PAPIERKRAM_POSTFACH ersetzt
/// den Postfach-Ordner in BEIDEN Apps. Im fertigen Programm gibt es das nicht.
pub fn postfach_test_ordner() -> Option<std::path::PathBuf> {
    #[cfg(debug_assertions)]
    {
        std::env::var_os("PAPIERKRAM_POSTFACH").map(std::path::PathBuf::from)
    }
    #[cfg(not(debug_assertions))]
    {
        None
    }
}

/// Eine Kopplung: zufällige ID (steht im Dateinamen und Dateikopf, ist kein
/// Geheimnis) und zufälliger Schlüssel (geheim, nur in den Tresoren).
pub struct Kopplung {
    pub id: [u8; KOPPLUNG_ID_LAENGE],
    pub schluessel: Zeroizing<[u8; 32]>,
}

pub fn kopplung_erzeugen() -> Kopplung {
    let mut id = [0u8; KOPPLUNG_ID_LAENGE];
    OsRng.fill_bytes(&mut id);
    let mut schluessel = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(schluessel.as_mut());
    Kopplung { id, schluessel }
}

/// Bytes -> Hex (klein geschrieben).
pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_lesen(s: &str, ziel: &mut [u8]) -> bool {
    let b = s.as_bytes();
    if b.len() != ziel.len() * 2 {
        return false;
    }
    let wert = |c: u8| match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        _ => None,
    };
    for (i, z) in ziel.iter_mut().enumerate() {
        match (wert(b[2 * i]), wert(b[2 * i + 1])) {
            (Some(h), Some(l)) => *z = h << 4 | l,
            _ => return false,
        }
    }
    true
}

pub fn id_aus_hex(s: &str) -> Result<[u8; KOPPLUNG_ID_LAENGE], String> {
    let mut id = [0u8; KOPPLUNG_ID_LAENGE];
    if hex_lesen(s, &mut id) {
        Ok(id)
    } else {
        Err("Die Kopplungs-Kennung ist ungültig.".into())
    }
}

pub fn schluessel_aus_hex(s: &str) -> Result<Zeroizing<[u8; 32]>, String> {
    let mut k = Zeroizing::new([0u8; 32]);
    if hex_lesen(s, k.as_mut()) {
        Ok(k)
    } else {
        Err("Der Kopplungs-Schlüssel ist ungültig – bitte neu koppeln.".into())
    }
}

/// Gemeinsame Kopf-Prüfung für Kennung/Version/Mindestlänge.
fn kennung_pruefen(bytes: &[u8], min_laenge: usize) -> Result<(), String> {
    if bytes.len() < KENNUNG_STAMM.len() || &bytes[..KENNUNG_STAMM.len()] != KENNUNG_STAMM {
        return Err("Das ist keine Datei aus Antrag 3000.".into());
    }
    if bytes.len() < KENNUNG.len() || &bytes[..KENNUNG.len()] != KENNUNG {
        return Err("Diese Datei stammt aus einer neueren Version. Bitte beide Programme aktualisieren.".into());
    }
    if bytes.len() < min_laenge {
        return Err("Die Datei ist unvollständig (zu kurz).".into());
    }
    Ok(())
}

// ---------- Kopplungs-Angebot (Art 0x03) ----------

/// Angebot (kleines JSON) mit dem Einmal-Code verschlüsseln.
pub fn angebot_verpacken(json: &str, code: &str) -> Result<Vec<u8>, String> {
    let mut salt = [0u8; SALT_LAENGE];
    let mut nonce = [0u8; NONCE_LAENGE];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);
    angebot_kern(json, code, &salt, &nonce)
}

fn angebot_kern(json: &str, code: &str, salt: &[u8; SALT_LAENGE], nonce: &[u8; NONCE_LAENGE]) -> Result<Vec<u8>, String> {
    let code_norm = code_normalisieren(code)?;
    if json.len() > MAX_ANGEBOT {
        return Err("Interner Fehler: Kopplungs-Angebot zu groß.".into());
    }
    let schluessel = schluessel_ableiten(&code_norm, salt)?;
    let chiffre = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel.as_ref()));
    let mut aus = Vec::with_capacity(KOPF_LAENGE + json.len() + SIEGEL_LAENGE);
    aus.extend_from_slice(KENNUNG);
    aus.push(ART_ANGEBOT);
    aus.extend_from_slice(salt);
    aus.extend_from_slice(nonce);
    aus.extend_from_slice(json.as_bytes());
    let (kopf, rest) = aus.split_at_mut(KOPF_LAENGE);
    let siegel = chiffre
        .encrypt_in_place_detached(Nonce::from_slice(nonce), &kopf[..AAD_LAENGE], rest)
        .map_err(|_| "Verschlüsseln fehlgeschlagen.".to_string())?;
    aus.extend_from_slice(&siegel);
    Ok(aus)
}

/// Angebot mit dem Code öffnen -> JSON. Falscher Code -> Fehler.
pub fn angebot_auspacken(bytes: &[u8], code: &str) -> Result<Zeroizing<String>, String> {
    kennung_pruefen(bytes, KOPF_LAENGE + SIEGEL_LAENGE)?;
    if bytes[8] != ART_ANGEBOT {
        return Err("Das ist kein Kopplungs-Angebot.".into());
    }
    if bytes.len() > KOPF_LAENGE + MAX_ANGEBOT + SIEGEL_LAENGE {
        return Err("Das Kopplungs-Angebot ist zu groß.".into());
    }
    let code_norm = code_normalisieren(code)?;
    let salt = &bytes[9..9 + SALT_LAENGE];
    let nonce = &bytes[9 + SALT_LAENGE..KOPF_LAENGE];
    let siegel_ab = bytes.len() - SIEGEL_LAENGE;
    let schluessel = schluessel_ableiten(&code_norm, salt)?;
    let chiffre = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel.as_ref()));
    let mut inhalt = Zeroizing::new(bytes[KOPF_LAENGE..siegel_ab].to_vec());
    chiffre
        .decrypt_in_place_detached(
            Nonce::from_slice(nonce),
            &bytes[..AAD_LAENGE],
            inhalt.as_mut_slice(),
            Tag::from_slice(&bytes[siegel_ab..]),
        )
        .map_err(|_| "Der Code passt nicht zu diesem Kopplungs-Angebot.".to_string())?;
    let text = std::str::from_utf8(&inhalt)
        .map_err(|_| "Das Kopplungs-Angebot ist fehlerhaft aufgebaut.".to_string())?;
    Ok(Zeroizing::new(text.to_string()))
}

// ---------- Postfach-Nachricht (Art 0x02) ----------

/// Manifest + Dateien mit dem Kopplungs-Schlüssel verschlüsseln.
pub fn post_verpacken(
    id: &[u8; KOPPLUNG_ID_LAENGE],
    schluessel: &[u8; 32],
    manifest_json: &str,
    dateien: &[Vec<u8>],
) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; NONCE_LAENGE];
    OsRng.fill_bytes(&mut nonce);
    post_kern(id, schluessel, manifest_json, dateien, &nonce)
}

fn post_kern(
    id: &[u8; KOPPLUNG_ID_LAENGE],
    schluessel: &[u8; 32],
    manifest_json: &str,
    dateien: &[Vec<u8>],
    nonce: &[u8; NONCE_LAENGE],
) -> Result<Vec<u8>, String> {
    let laengen = inhalt_pruefen(manifest_json, dateien)?;
    let chiffre = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel));
    let inhalt_len = 4 + manifest_json.len() + laengen.iter().sum::<usize>();
    let mut aus: Vec<u8> = Vec::with_capacity(POST_KOPF_LAENGE + inhalt_len + SIEGEL_LAENGE);
    aus.extend_from_slice(KENNUNG);
    aus.push(ART_KOPPLUNG);
    aus.extend_from_slice(id);
    aus.extend_from_slice(nonce);
    inhalt_anhaengen(&mut aus, manifest_json, dateien);
    let (kopf, rest) = aus.split_at_mut(POST_KOPF_LAENGE);
    let siegel = chiffre
        .encrypt_in_place_detached(Nonce::from_slice(nonce), &kopf[..POST_AAD_LAENGE], rest)
        .map_err(|_| "Verschlüsseln fehlgeschlagen.".to_string())?;
    aus.extend_from_slice(&siegel);
    Ok(aus)
}

fn post_kopf_pruefen(bytes: &[u8]) -> Result<(), String> {
    kennung_pruefen(bytes, POST_KOPF_LAENGE + SIEGEL_LAENGE)?;
    if bytes[8] != ART_KOPPLUNG {
        return Err("Das ist keine Postfach-Nachricht.".into());
    }
    if bytes.len() - POST_KOPF_LAENGE - SIEGEL_LAENGE > MAX_GESAMT {
        return Err("Die Nachricht ist zu groß (mehr als 500 MB).".into());
    }
    Ok(())
}

/// Liest die Kopplungs-ID aus dem Kopf (ohne zu entschlüsseln).
pub fn post_kopplung_id(bytes: &[u8]) -> Result<[u8; KOPPLUNG_ID_LAENGE], String> {
    post_kopf_pruefen(bytes)?;
    let mut id = [0u8; KOPPLUNG_ID_LAENGE];
    id.copy_from_slice(&bytes[9..9 + KOPPLUNG_ID_LAENGE]);
    Ok(id)
}

/// Nachricht mit dem Kopplungs-Schlüssel öffnen -> (Manifest, Dateien).
pub fn post_auspacken(bytes: &[u8], schluessel: &[u8; 32]) -> Result<(String, Vec<Vec<u8>>), String> {
    post_kopf_pruefen(bytes)?;
    let nonce = &bytes[9 + KOPPLUNG_ID_LAENGE..POST_KOPF_LAENGE];
    let siegel_ab = bytes.len() - SIEGEL_LAENGE;
    let chiffre = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(schluessel));
    let mut inhalt = Zeroizing::new(bytes[POST_KOPF_LAENGE..siegel_ab].to_vec());
    chiffre
        .decrypt_in_place_detached(
            Nonce::from_slice(nonce),
            &bytes[..POST_AAD_LAENGE],
            inhalt.as_mut_slice(),
            Tag::from_slice(&bytes[siegel_ab..]),
        )
        .map_err(|_| {
            "Diese Nachricht passt nicht zur Kopplung – oder sie wurde beschädigt.".to_string()
        })?;
    zerlegen(&inhalt)
}

// ---------- Dateinamen im Postfach ----------

/// Was eine Datei im Postfach ist (nur aus dem Namen – ohne sie zu öffnen).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PostfachDatei {
    /// `angebot-<id>.a3kangebot`
    Angebot { id: [u8; KOPPLUNG_ID_LAENGE] },
    /// `<id>-<teil>.a3kpost`; teil = Projekt-Kennung oder "ok" (Bestätigung)
    Nachricht { id: [u8; KOPPLUNG_ID_LAENGE], teil: String },
}

const ENDUNG_ANGEBOT: &str = ".a3kangebot";
const ENDUNG_POST: &str = ".a3kpost";
/// Teil des Dateinamens, der die Kopplung bestätigt.
pub const TEIL_OK: &str = "ok";

fn teil_gueltig(t: &str) -> bool {
    !t.is_empty() && t.len() <= 64 && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Projekt-Kennung -> Teil des Dateinamens. WARUM: So ersetzt eine neue
/// Übergabe desselben Projekts die noch nicht abgeholte (gleicher Name).
/// Ungewöhnliche Kennungen werden als Hex geschrieben (stabil, aber sicher).
pub fn teil_aus_projekt_id(pid: &str) -> String {
    if teil_gueltig(pid) && pid != TEIL_OK {
        pid.to_string()
    } else {
        let mut h = format!("x{}", hex(pid.as_bytes()));
        h.truncate(64);
        h
    }
}

pub fn angebot_dateiname(id: &[u8; KOPPLUNG_ID_LAENGE]) -> String {
    format!("angebot-{}{ENDUNG_ANGEBOT}", hex(id))
}

pub fn nachricht_dateiname(id: &[u8; KOPPLUNG_ID_LAENGE], teil: &str) -> Result<String, String> {
    if !teil_gueltig(teil) {
        return Err("Interner Fehler: ungültiger Name für die Postfach-Datei.".into());
    }
    Ok(format!("{}-{teil}{ENDUNG_POST}", hex(id)))
}

/// Liest einen Dateinamen aus dem Postfach. Alles, was nicht GENAU so
/// aussieht, wird ignoriert (keine Pfade, keine fremden Dateien).
pub fn postfach_name_lesen(name: &str) -> Option<PostfachDatei> {
    if let Some(rest) = name.strip_prefix("angebot-").and_then(|r| r.strip_suffix(ENDUNG_ANGEBOT)) {
        return id_aus_hex(rest).ok().map(|id| PostfachDatei::Angebot { id });
    }
    let rest = name.strip_suffix(ENDUNG_POST)?;
    if rest.len() < 2 * KOPPLUNG_ID_LAENGE + 2 || rest.as_bytes()[2 * KOPPLUNG_ID_LAENGE] != b'-' {
        return None;
    }
    let id = id_aus_hex(rest.get(..2 * KOPPLUNG_ID_LAENGE)?).ok()?;
    let teil = &rest[2 * KOPPLUNG_ID_LAENGE + 1..];
    teil_gueltig(teil).then(|| PostfachDatei::Nachricht { id, teil: teil.to_string() })
}

// ---------- Postfach-Ordner lesen und schreiben ----------

/// Ein Eintrag im Postfach.
#[derive(Debug, Clone)]
pub struct PostfachEintrag {
    pub name: String,
    pub datei: PostfachDatei,
    pub groesse: u64,
    /// Sekunden seit 1970 (für "neueste zuerst"), 0 wenn unbekannt.
    pub geaendert: u64,
}

fn hoechstgroesse(d: &PostfachDatei) -> u64 {
    match d {
        PostfachDatei::Angebot { .. } => (KOPF_LAENGE + MAX_ANGEBOT + SIEGEL_LAENGE) as u64,
        PostfachDatei::Nachricht { .. } => (POST_KOPF_LAENGE + MAX_GESAMT + SIEGEL_LAENGE) as u64,
    }
}

/// Alle gültigen Dateien im Postfach (fehlt der Ordner: leere Liste).
/// Nur echte Dateien – Verknüpfungen und Unterordner werden übergangen.
pub fn postfach_auflisten(ordner: &std::path::Path) -> Result<Vec<PostfachEintrag>, String> {
    let liste = match std::fs::read_dir(ordner) {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Das Postfach ließ sich nicht lesen: {e}")),
    };
    let mut aus = Vec::new();
    for eintrag in liste.flatten() {
        let Ok(name) = eintrag.file_name().into_string() else { continue };
        let Some(datei) = postfach_name_lesen(&name) else { continue };
        let Ok(meta) = std::fs::symlink_metadata(eintrag.path()) else { continue };
        if !meta.file_type().is_file() || meta.len() > hoechstgroesse(&datei) {
            continue;
        }
        let geaendert = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        aus.push(PostfachEintrag { name, datei, groesse: meta.len(), geaendert });
    }
    // Neueste zuerst.
    aus.sort_by(|a, b| b.geaendert.cmp(&a.geaendert).then(a.name.cmp(&b.name)));
    Ok(aus)
}

/// Eine Datei aus dem Postfach lesen (Name und Größe werden geprüft).
pub fn postfach_lesen(ordner: &std::path::Path, name: &str) -> Result<Vec<u8>, String> {
    let datei = postfach_name_lesen(name).ok_or("Unbekannte Datei im Postfach.")?;
    let pfad = ordner.join(name);
    let meta = std::fs::symlink_metadata(&pfad).map_err(|_| "Die Datei ist nicht mehr im Postfach.".to_string())?;
    if !meta.file_type().is_file() || meta.len() > hoechstgroesse(&datei) {
        return Err("Die Datei im Postfach ist ungültig.".into());
    }
    std::fs::read(&pfad).map_err(|e| format!("Die Datei im Postfach ließ sich nicht lesen: {e}"))
}

/// Datei ins Postfach schreiben: erst unter einem Zwischennamen, dann
/// umbenennen. WARUM: Die andere App sieht so nie eine halb geschriebene
/// Datei. Eine gleichnamige ältere Datei wird dabei ersetzt.
pub fn postfach_schreiben(ordner: &std::path::Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    if postfach_name_lesen(name).is_none() {
        return Err("Interner Fehler: ungültiger Name für die Postfach-Datei.".into());
    }
    let mut zufall = [0u8; 6];
    OsRng.fill_bytes(&mut zufall);
    let zwischen = ordner.join(format!("{name}.{}.tmp", hex(&zufall)));
    std::fs::write(&zwischen, bytes).map_err(|e| format!("Ins Postfach schreiben ging nicht: {e}"))?;
    std::fs::rename(&zwischen, ordner.join(name)).map_err(|e| {
        let _ = std::fs::remove_file(&zwischen);
        format!("Ins Postfach schreiben ging nicht: {e}")
    })
}

/// Datei aus dem Postfach entfernen (schon weg = in Ordnung).
pub fn postfach_entfernen(ordner: &std::path::Path, name: &str) -> Result<(), String> {
    if postfach_name_lesen(name).is_none() {
        return Err("Unbekannte Datei im Postfach.".into());
    }
    match std::fs::remove_file(ordner.join(name)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Die Datei im Postfach ließ sich nicht entfernen: {e}")),
    }
}

// ------------------------------------------------------------
// Tests
// ------------------------------------------------------------
//
// WARUM so wenige Schlüssel-Rechnungen: Argon2 mit 64 MB ist im Testmodus
// langsam (einige Sekunden). Alles, was VOR der Rechnung geprüft wird
// (Format, Grenzen, Code-Form), testen wir ohne sie.

#[cfg(test)]
mod tests {
    use super::*;

    const CODE: &str = "K7QF-3MXA-9TPR";

    fn manifest_fuer(groessen: &[usize]) -> String {
        let d: Vec<String> = groessen
            .iter()
            .enumerate()
            .map(|(i, g)| format!(r#"{{"name":"d{i}.pdf","groesse":{g},"typ":"application/pdf"}}"#))
            .collect();
        format!(r#"{{"format":"antrag3000-uebergabe","version":1,"dateien":[{}]}}"#, d.join(","))
    }

    #[test]
    fn code_hat_richtiges_format() {
        for _ in 0..200 {
            let c = code_erzeugen();
            assert_eq!(c.len(), 14);
            assert_eq!(&c[4..5], "-");
            assert_eq!(&c[9..10], "-");
            assert_eq!(code_normalisieren(&c).unwrap().len(), 12);
        }
        // Zwei Codes sind (praktisch) nie gleich.
        assert_ne!(code_erzeugen(), code_erzeugen());
    }

    #[test]
    fn code_wird_normalisiert() {
        let n = code_normalisieren(" k7qf 3mxa-9tpr\r\n").unwrap();
        assert_eq!(n.as_str(), "K7QF3MXA9TPR");
        // Verwechselbare Zeichen gibt es nicht -> klare Meldung.
        assert!(code_normalisieren("K7QF-3MXA-9TP0").unwrap_err().contains("Format"));
        assert!(code_normalisieren("K7QF-3MXA-9TPI").is_err());
        assert!(code_normalisieren("K7QF-3MXA-9TP").is_err());
        assert!(code_normalisieren("K7QF-3MXA-9TPRR").is_err());
        assert!(code_normalisieren("").is_err());
        assert!(code_normalisieren("K7QF-3MXA-9TPß").is_err());
    }

    #[test]
    fn hin_und_zurueck_und_manipulationen() {
        let a = b"%PDF-1.4 erste Datei".to_vec();
        let b: Vec<u8> = (0..=255u8).cycle().take(3000).collect();
        let leer: Vec<u8> = Vec::new();
        let m = manifest_fuer(&[a.len(), b.len(), 0]);
        let dateien = vec![a.clone(), b.clone(), leer];
        let bytes = verpacken_mit_code(&m, &dateien, CODE).unwrap();
        assert_eq!(&bytes[..8], b"A3KUEB01");
        assert_eq!(bytes[8], 0x01);
        assert_eq!(bytes.len(), KOPF_LAENGE + 4 + m.len() + a.len() + b.len() + SIEGEL_LAENGE);
        // Kein Klartext in der Datei.
        assert!(!bytes.windows(4).any(|w| w == b"%PDF"));

        // Zurück – auch mit klein geschriebenem Code und Zeilenumbruch.
        let (m2, d2) = auspacken_mit_code(&bytes, "k7qf3mxa9tpr\n").unwrap();
        assert_eq!(m2, m);
        assert_eq!(d2, dateien);

        // Verändern fällt auf: Salt, Nonce, Chiffrat, Siegel. (Eine andere
        // Art lehnt schon die Prüfung vorher ab, siehe unten.)
        for &stelle in &[9usize, 9 + 16, KOPF_LAENGE + 2, bytes.len() - 1] {
            let mut x = bytes.clone();
            x[stelle] ^= 0x01;
            let f = auspacken_mit_code(&x, CODE).unwrap_err();
            assert!(f.contains("Code passt nicht"), "Stelle {stelle}: {f}");
        }
        // Gekürzt -> Siegel passt nicht.
        let f = auspacken_mit_code(&bytes[..bytes.len() - 5], CODE).unwrap_err();
        assert!(f.contains("Code passt nicht"), "{f}");
    }

    #[test]
    fn falscher_code() {
        let m = manifest_fuer(&[3]);
        let bytes = verpacken_mit_code(&m, &[b"abc".to_vec()], CODE).unwrap();
        let f = auspacken_mit_code(&bytes, "K7QF-3MXA-9TPS").unwrap_err();
        assert!(f.contains("Code passt nicht"), "{f}");
    }

    /// Feste Eingabe -> immer genau dieselben Bytes. Schlägt dieser Test
    /// fehl, hat sich das FORMAT geändert (z. B. Argon2-Einstellungen) –
    /// dann passen alte Übergaben und die andere App nicht mehr dazu.
    #[test]
    fn format_bleibt_gleich() {
        let salt = [7u8; 16];
        let nonce = [9u8; 12];
        let m = r#"{"dateien":[{"groesse":2}]}"#;
        let bytes = verpacken_kern(m, &[b"hi".to_vec()], CODE, &salt, &nonce).unwrap();
        let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, ERWARTET_HEX, "Format hat sich geändert!");
        let (m2, d) = auspacken_mit_code(&bytes, CODE).unwrap();
        assert_eq!(m2, m);
        assert_eq!(d, vec![b"hi".to_vec()]);
    }
    const ERWARTET_HEX: &str = "41334b554542303101070707070707070707070707070707070909090909090909090909093cc4bf6d55472c53f323903f935d651a845ef1d54ca8d93159ea503059c628e2a843d98c095a28c6aa58f2eac985141874";

    #[test]
    fn kopf_wird_vor_der_rechnung_geprueft() {
        // Keine Übergabe.
        assert!(auspacken_mit_code(b"%PDF-1.7 hallo", CODE).unwrap_err().contains("keine Übergabe"));
        assert!(auspacken_mit_code(b"", CODE).unwrap_err().contains("keine Übergabe"));
        // Neuere Version.
        let mut neu = vec![0u8; 80];
        neu[..8].copy_from_slice(b"A3KUEB02");
        assert!(auspacken_mit_code(&neu, CODE).unwrap_err().contains("neueren Version"));
        // Zu kurz.
        let mut kurz = b"A3KUEB01".to_vec();
        kurz.push(1);
        kurz.extend_from_slice(&[0u8; 20]);
        assert!(auspacken_mit_code(&kurz, CODE).unwrap_err().contains("zu kurz"));
        // Falsche Art.
        let mut art = vec![0u8; 80];
        art[..8].copy_from_slice(b"A3KUEB01");
        art[8] = 0x02;
        assert!(auspacken_mit_code(&art, CODE).unwrap_err().contains("gekoppelte"));
        art[8] = 0x07;
        assert!(auspacken_mit_code(&art, CODE).unwrap_err().contains("unbekannte Art"));
        // Code in falscher Form -> Meldung, bevor gerechnet wird.
        art[8] = 0x01;
        assert!(auspacken_mit_code(&art, "1234").unwrap_err().contains("Format"));
    }

    #[test]
    fn manifest_muss_zu_den_dateien_passen() {
        // Diese Fehler kommen alle VOR der Schlüssel-Rechnung.
        let m = manifest_fuer(&[3]);
        assert!(verpacken_mit_code(&m, &[], CODE).unwrap_err().contains("nennt 1 Dateien"));
        assert!(verpacken_mit_code(&m, &[b"abcd".to_vec()], CODE).unwrap_err().contains("4 Byte"));
        assert!(verpacken_mit_code("kein json", &[], CODE).unwrap_err().contains("kein gültiges JSON"));
        assert!(verpacken_mit_code("{}", &[], CODE).unwrap_err().contains("„dateien“"));
        assert!(verpacken_mit_code(r#"{"dateien":[{"groesse":-1}]}"#, &[vec![]], CODE)
            .unwrap_err()
            .contains("gültige Größe"));
        assert!(verpacken_mit_code(&m, &[b"abc".to_vec()], "falsch").unwrap_err().contains("Format"));
    }

    #[test]
    fn grenzen() {
        assert!(grenzen_pruefen(100, &[10, 20]).is_ok());
        assert!(grenzen_pruefen(MAX_MANIFEST, &[MAX_DATEI]).is_ok());
        assert!(grenzen_pruefen(MAX_MANIFEST + 1, &[]).unwrap_err().contains("5 MB"));
        assert!(grenzen_pruefen(10, &[1, MAX_DATEI + 1]).unwrap_err().contains("Datei Nr. 2"));
        // 11 Dateien à 50 MB = 550 MB > 500 MB.
        assert!(grenzen_pruefen(10, &[MAX_DATEI; 11]).unwrap_err().contains("500 MB"));
        assert!(grenzen_pruefen(10, &[MAX_DATEI; 9]).is_ok());
    }

    #[test]
    fn zerlegen_ist_streng() {
        let m = r#"{"dateien":[{"groesse":2}]}"#;
        let mut gut = (m.len() as u32).to_be_bytes().to_vec();
        gut.extend_from_slice(m.as_bytes());
        gut.extend_from_slice(b"hi");
        assert_eq!(zerlegen(&gut).unwrap().1, vec![b"hi".to_vec()]);
        // Ein Byte zu viel / zu wenig.
        let mut zuviel = gut.clone();
        zuviel.push(0);
        assert!(zerlegen(&zuviel).is_err());
        assert!(zerlegen(&gut[..gut.len() - 1]).is_err());
        // Länge größer als der Rest.
        let mut lang = gut.clone();
        lang[..4].copy_from_slice(&(10_000u32).to_be_bytes());
        assert!(zerlegen(&lang).is_err());
        // Kein UTF-8.
        let mut kaputt = vec![0, 0, 0, 2, 0xff, 0xfe];
        assert!(zerlegen(&kaputt).is_err());
        kaputt.truncate(2);
        assert!(zerlegen(&kaputt).is_err());
    }

    // ---------- Stufe 2: Kopplung und Postfach ----------

    /// Fester Inhalt -> immer dieselben Bytes (wie format_bleibt_gleich).
    #[test]
    fn postfach_format_bleibt_gleich() {
        let id = [3u8; 16];
        let k = [5u8; 32];
        let m = r#"{"dateien":[{"groesse":2}]}"#;
        let bytes = post_kern(&id, &k, m, &[b"hi".to_vec()], &[9u8; 12]).unwrap();
        assert_eq!(hex(&bytes), ERWARTET_POST_HEX, "Postfach-Format hat sich geändert!");
        assert_eq!(post_kopplung_id(&bytes).unwrap(), id);
        let (m2, d) = post_auspacken(&bytes, &k).unwrap();
        assert_eq!(m2, m);
        assert_eq!(d, vec![b"hi".to_vec()]);
    }
    const ERWARTET_POST_HEX: &str = "41334b55454230310203030303030303030303030303030303090909090909090909090909d38925ab04c519bdcb25ff4b9d1ffcd94efda26abad0e729c8b470beb09444288654e6db22b48e0becbbc7326fd0c3b05e";

    #[test]
    fn angebot_format_bleibt_gleich() {
        let json = r#"{"format":"antrag3000-kopplung"}"#;
        let bytes = angebot_kern(json, CODE, &[7u8; 16], &[9u8; 12]).unwrap();
        assert_eq!(hex(&bytes), ERWARTET_ANGEBOT_HEX, "Angebots-Format hat sich geändert!");
        assert_eq!(angebot_auspacken(&bytes, "k7qf 3mxa 9tpr").unwrap().as_str(), json);
    }
    const ERWARTET_ANGEBOT_HEX: &str = "41334b5545423031030707070707070707070707070707070709090909090909090909090947e6d9195c082946a57cdb3b930b2d20984fa69713e0c12d4cb806774afc77f7a0ed0d20c91a31de647ad9c38f9c04c5";

    #[test]
    fn post_hin_und_zurueck_und_manipulationen() {
        let kp = kopplung_erzeugen();
        let a = b"%PDF-1.4 Beleg".to_vec();
        let m = manifest_fuer(&[a.len()]);
        let bytes = post_verpacken(&kp.id, &kp.schluessel, &m, &[a.clone()]).unwrap();
        assert_eq!(bytes[8], 0x02);
        assert!(!bytes.windows(4).any(|w| w == b"%PDF"));
        assert_eq!(post_auspacken(&bytes, &kp.schluessel).unwrap(), (m.clone(), vec![a]));
        // Falscher Schlüssel.
        let anderer = kopplung_erzeugen();
        assert!(post_auspacken(&bytes, &anderer.schluessel).unwrap_err().contains("passt nicht zur Kopplung"));
        // Kopplungs-ID im Kopf vertauscht -> Siegel bricht (ID gehört zur AAD).
        for stelle in [9usize, 9 + 15, 9 + 16, bytes.len() - 1] {
            let mut x = bytes.clone();
            x[stelle] ^= 1;
            assert!(post_auspacken(&x, &kp.schluessel).is_err(), "Stelle {stelle}");
        }
        // Andere Arten werden abgewiesen – und Code-Dateien nicht als Post gelesen.
        let mit_code = verpacken_mit_code(&m, &[b"%PDF-1.4 Beleg".to_vec()], CODE).unwrap();
        assert!(post_auspacken(&mit_code, &kp.schluessel).unwrap_err().contains("keine Postfach-Nachricht"));
        assert!(auspacken_mit_code(&bytes, CODE).unwrap_err().contains("gekoppelte"));
    }

    #[test]
    fn angebot_falscher_code_und_arten() {
        let bytes = angebot_verpacken(r#"{"a":1}"#, CODE).unwrap();
        assert_eq!(bytes[8], 0x03);
        assert!(angebot_auspacken(&bytes, "K7QF-3MXA-9TPS").unwrap_err().contains("passt nicht"));
        assert!(auspacken_mit_code(&bytes, CODE).unwrap_err().contains("Kopplungs-Angebot"));
        let mut gross = bytes.clone();
        gross.resize(KOPF_LAENGE + MAX_ANGEBOT + SIEGEL_LAENGE + 1, 0);
        assert!(angebot_auspacken(&gross, CODE).unwrap_err().contains("zu groß"));
        assert!(angebot_verpacken(&"x".repeat(MAX_ANGEBOT + 1), CODE).is_err());
    }

    #[test]
    fn hex_und_kennungen() {
        let kp = kopplung_erzeugen();
        assert_eq!(id_aus_hex(&hex(&kp.id)).unwrap(), kp.id);
        assert_eq!(*schluessel_aus_hex(&hex(kp.schluessel.as_ref())).unwrap(), *kp.schluessel);
        assert!(id_aus_hex("zz").is_err());
        assert!(id_aus_hex(&"A".repeat(32)).is_err(), "nur klein geschrieben");
        assert!(schluessel_aus_hex(&"0".repeat(63)).is_err());
        assert_ne!(kopplung_erzeugen().id, kp.id);
    }

    #[test]
    fn postfach_namen() {
        let id = [0xabu8; 16];
        let h = hex(&id);
        assert_eq!(angebot_dateiname(&id), format!("angebot-{h}.a3kangebot"));
        assert_eq!(postfach_name_lesen(&angebot_dateiname(&id)), Some(PostfachDatei::Angebot { id }));
        let pid = "0b7d2c1e-5f4a-4c3b-9e8d-1a2b3c4d5e6f";
        let n = nachricht_dateiname(&id, &teil_aus_projekt_id(pid)).unwrap();
        assert_eq!(n, format!("{h}-{pid}.a3kpost"));
        assert_eq!(postfach_name_lesen(&n), Some(PostfachDatei::Nachricht { id, teil: pid.into() }));
        assert_eq!(
            postfach_name_lesen(&nachricht_dateiname(&id, TEIL_OK).unwrap()),
            Some(PostfachDatei::Nachricht { id, teil: "ok".into() })
        );
        // Seltsame Projekt-Kennungen werden sicher umgeschrieben; "ok" ist reserviert.
        assert!(teil_aus_projekt_id("../böse").starts_with('x'));
        assert_ne!(teil_aus_projekt_id("ok"), "ok");
        assert!(teil_aus_projekt_id(&"a".repeat(200)).len() <= 64);
        // Fremdes wird ignoriert.
        for falsch in [
            "",
            "angebot-.a3kangebot",
            &format!("angebot-{h}.a3kangebot.tmp"),
            &format!("{h}-.a3kpost"),
            &format!("{h}-../x.a3kpost"),
            &format!("{h}_ok.a3kpost"),
            &format!("{}-ok.a3kpost", "AB".repeat(16)),
            "ä",
            &format!("{h}-ok.a3kuebergabe"),
        ] {
            assert_eq!(postfach_name_lesen(falsch), None, "{falsch}");
        }
        assert!(nachricht_dateiname(&id, "a/b").is_err());
    }

    #[test]
    fn postfach_ordner_ablauf() {
        let mut z = [0u8; 8];
        OsRng.fill_bytes(&mut z);
        let ordner = std::env::temp_dir().join(format!("pk-postfach-test-{}", hex(&z)));
        // Fehlender Ordner -> leere Liste, kein Fehler.
        assert!(postfach_auflisten(&ordner).unwrap().is_empty());
        std::fs::create_dir_all(&ordner).unwrap();

        let kp = kopplung_erzeugen();
        let name = nachricht_dateiname(&kp.id, "proj-1").unwrap();
        postfach_schreiben(&ordner, &name, b"erste").unwrap();
        postfach_schreiben(&ordner, &name, b"zweite").unwrap(); // ersetzt
        postfach_schreiben(&ordner, &angebot_dateiname(&kp.id), b"angebot").unwrap();
        // Fremde Dateien und Zwischendateien werden nicht gelistet.
        std::fs::write(ordner.join("notiz.txt"), b"x").unwrap();
        std::fs::write(ordner.join(format!("{name}.123.tmp")), b"x").unwrap();
        std::fs::create_dir_all(ordner.join(nachricht_dateiname(&kp.id, "ordner").unwrap())).unwrap();
        assert!(postfach_schreiben(&ordner, "../weg.a3kpost", b"x").is_err());

        let liste = postfach_auflisten(&ordner).unwrap();
        let mut namen: Vec<&str> = liste.iter().map(|e| e.name.as_str()).collect();
        namen.sort();
        let mut erwartet = vec![name.clone(), angebot_dateiname(&kp.id)];
        erwartet.sort();
        assert_eq!(namen, erwartet);
        assert_eq!(postfach_lesen(&ordner, &name).unwrap(), b"zweite");
        assert!(postfach_lesen(&ordner, "notiz.txt").is_err());

        postfach_entfernen(&ordner, &name).unwrap();
        postfach_entfernen(&ordner, &name).unwrap(); // schon weg = ok
        assert!(postfach_entfernen(&ordner, "notiz.txt").is_err());
        assert_eq!(postfach_auflisten(&ordner).unwrap().len(), 1);
        std::fs::remove_dir_all(&ordner).unwrap();
    }

    /// Erzeugt die Beispiel-Übergabe für die Gegenprobe durch Antrag 3000.
    /// Läuft nur auf Wunsch:
    ///   UEBERGABE_BEISPIEL_ORDNER=<Ordner> cargo test beispiel_datei -- --ignored
    /// WARUM ein Ordner von außen: Diese Datei wird auch in Antrag 3000
    /// übersetzt, dort zeigen eingebaute Pfade woandershin.
    /// ALLE Daten sind erfunden (das Repo ist öffentlich).
    #[test]
    #[ignore]
    fn beispiel_datei() {
        let Ok(ordner) = std::env::var("UEBERGABE_BEISPIEL_ORDNER") else {
            eprintln!("UEBERGABE_BEISPIEL_ORDNER nicht gesetzt – übersprungen.");
            return;
        };
        let ordner = std::path::PathBuf::from(ordner);

        // Kleinstes gültiges PDF (eine leere Seite) und ein 1×1-PNG.
        let pdf = beispiel_pdf("Rechnung Lichtdesign (erfunden)");
        let pdf2 = beispiel_pdf("Quittung Gaffa-Tape (erfunden)");
        let png: Vec<u8> = vec![
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78,
            0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0x00, 0x05, 0x00, 0x01, 0xff, 0x89, 0x99,
            0x3d, 0x1d, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
        ];

        let manifest = format!(
            r#"{{
  "format": "antrag3000-uebergabe",
  "version": 1,
  "uebergabe_id": "0b7d2c1e-5f4a-4c3b-9e8d-1a2b3c4d5e6f",
  "erstellt_am": "2026-11-23T14:05:00.000Z",
  "app": {{ "name": "Antrag 3000", "version": "0.6.0" }},
  "organisation": {{ "id": "org-beispiel-1", "name": "Freie Bühne Nord e. V." }},
  "projekt": {{ "id": "proj-hafenklang", "name": "Hafenklang – Klänge am Kai", "von": "2026-03-01", "bis": null }},
  "kostenstellen": [
    {{ "id": "kp-1-2", "nummer": "1.2", "titel": "Honorare Technik", "plan_cent": 240000 }},
    {{ "id": "kp-2-1", "nummer": "2.1", "titel": "Material & Verbrauch", "plan_cent": null }}
  ],
  "geldquellen": [
    {{ "id": "q-fonds", "typ": "foerderung", "name": "Fonds Erfundene Künste", "foerderer_id": "f-beispiel-7",
       "bewilligt": true, "soll_cent": 1600000, "nachweis_frist": "2027-03-31" }},
    {{ "id": "q-stadt", "typ": "foerderung", "name": "Kulturamt Musterstadt", "foerderer_id": "",
       "bewilligt": false, "soll_cent": null, "nachweis_frist": null }},
    {{ "id": "q-eigen", "typ": "eigenmittel", "name": "Eigenmittel", "foerderer_id": "",
       "bewilligt": false, "soll_cent": 50000, "nachweis_frist": null }}
  ],
  "belege": [
    {{ "id": "b-0007", "nr": 7, "datum": "2026-11-14", "empfaenger": "Lisa Muster", "zweck": "Lichtdesign Premiere",
       "brutto_cent": 120000, "mwst_satz": "19", "zahlungsart": "ueberweisung",
       "kostenstelle_id": "kp-1-2", "notiz": "",
       "zuordnungen": [ {{ "quelle_id": "q-fonds", "betrag_cent": 100000 }}, {{ "quelle_id": "q-eigen", "betrag_cent": 20000 }} ],
       "dateien": [ 0, 1 ] }},
    {{ "id": "b-0008", "nr": 8, "datum": "2026-11-15", "empfaenger": "Baumarkt Größenwahn", "zweck": "Gaffa-Tape & Kabelbinder",
       "brutto_cent": 4790, "mwst_satz": "", "zahlungsart": "bar",
       "kostenstelle_id": null, "notiz": "Quittung leicht verknittert",
       "zuordnungen": [],
       "dateien": [ 2 ] }},
    {{ "id": "b-0009", "nr": 9, "datum": "2026-11-20", "empfaenger": "Bäckerei Übermut", "zweck": "Probenverpflegung",
       "brutto_cent": 2350, "mwst_satz": "7", "zahlungsart": "",
       "kostenstelle_id": "kp-2-1", "notiz": "",
       "zuordnungen": [ {{ "quelle_id": "q-fonds", "betrag_cent": 2350 }} ],
       "dateien": [] }}
  ],
  "dateien": [
    {{ "name": "Lisa-Muster-Lichtdesign_2026-11-14_1.2.pdf", "groesse": {}, "typ": "application/pdf" }},
    {{ "name": "Lisa-Muster-Lichtdesign_2026-11-14_1.2_Seite2.png", "groesse": {}, "typ": "image/png" }},
    {{ "name": "Baumarkt-Groessenwahn-Gaffa_2026-11-15.pdf", "groesse": {}, "typ": "application/pdf" }}
  ]
}}
"#,
            pdf.len(),
            png.len(),
            pdf2.len()
        );
        let dateien = vec![pdf, png, pdf2];

        let code = code_erzeugen();
        let bytes = verpacken_mit_code(&manifest, &dateien, &code).unwrap();
        std::fs::create_dir_all(&ordner).unwrap();
        let datei = ordner.join("pk-beispiel.a3kuebergabe");
        std::fs::write(&datei, &bytes).unwrap();
        std::fs::write(ordner.join("pk-beispiel.code.txt"), format!("{code}\n")).unwrap();
        std::fs::write(ordner.join("pk-beispiel.manifest.json"), &manifest).unwrap();

        // Gegenprobe von der Platte, mit dem Code genau so wie in der Textdatei.
        let gelesen = std::fs::read(&datei).unwrap();
        let code_txt = std::fs::read_to_string(ordner.join("pk-beispiel.code.txt")).unwrap();
        let (m2, d2) = auspacken_mit_code(&gelesen, &code_txt).unwrap();
        assert_eq!(m2, manifest);
        assert_eq!(d2, dateien);
        eprintln!("Beispiel geschrieben: {} (Code {code})", datei.display());
    }

    /// Ein winziges, gültiges PDF mit einer Textzeile.
    fn beispiel_pdf(text: &str) -> Vec<u8> {
        let inhalt = format!("BT /F1 18 Tf 72 720 Td ({text}) Tj ET");
        let objekte = [
            "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] \
             /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>"
                .to_string(),
            format!("<< /Length {} >>\nstream\n{inhalt}\nendstream", inhalt.len()),
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
        ];
        let mut pdf = b"%PDF-1.4\n".to_vec();
        let mut stellen = Vec::new();
        for (i, o) in objekte.iter().enumerate() {
            stellen.push(pdf.len());
            pdf.extend_from_slice(format!("{} 0 obj\n{o}\nendobj\n", i + 1).as_bytes());
        }
        let xref = pdf.len();
        pdf.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objekte.len() + 1).as_bytes());
        for s in stellen {
            pdf.extend_from_slice(format!("{s:010} 00000 n \n").as_bytes());
        }
        pdf.extend_from_slice(
            format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objekte.len() + 1)
                .as_bytes(),
        );
        pdf
    }
}
