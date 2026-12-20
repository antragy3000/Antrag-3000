// ============================================================
// Sicherung: eine Organisation samt Bildern in EINE Datei, und zurück
// ============================================================
//
// Die Datei ist nur ein Behälter: hintereinander die Tresor-Datei und alle
// Bilddateien, genau so verschlüsselt, wie sie schon auf der Platte liegen.
// WARUM: So braucht es keine neue Kryptografie, und mit Passwort ist die
// Sicherung ohne dieses Passwort wertlos. (Hat die Organisation kein Passwort,
// schützt auch die Sicherung nicht; das sagt die Oberfläche.)
//
// Aufbau: "BRAINSIC" | Version | Länge + Tresor | Anzahl Bilder |
//         je Bild: Kennung (16 Zeichen) | Länge + Bilddatei. Danach nichts mehr.
//
// Einlesen in zwei Schritten (wie in Dispo 3000):
//  1. sicherung_lesen öffnet alles probeweise, auch jedes Bild. Schreibt NICHTS.
//  2. sicherung_einlesen legt daraus eine NEUE Organisation an. Vorhandenes
//     wird nie überschrieben.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use zeroize::Zeroizing;

use crate::{bilder, tresor};

const ENDUNG: &str = "brainstorm-sicherung";
const MAGIC: &[u8; 8] = b"BRAINSIC";
const VERSION: u8 = 1;
/// Grenze gegen beschädigte Längenangaben; so groß wird ein Tresor nie.
const MAX_TRESOR: u64 = 256 * 1024 * 1024;

const KEINE_SICHERUNG: &str = "Diese Datei ist keine Sicherung von Brainstorm 3000.";
const BESCHAEDIGT: &str = "Die Sicherung ist beschädigt oder unvollständig.";
const NEUER: &str = "Diese Sicherung stammt aus einer neueren Version. Bitte Brainstorm 3000 aktualisieren.";

/// "<Name> <Datum>.brainstorm-sicherung", nur mit harmlosen Zeichen.
fn dateiname(name: &str, datum: &str) -> String {
    let sauber: String = name.chars().map(|c| if c.is_alphanumeric() || " -_&()".contains(c) { c } else { ' ' }).collect();
    let sauber: String = sauber.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect();
    let basis = if sauber.trim().is_empty() { "Brainstorm" } else { sauber.trim() };
    let datum: String = datum.chars().filter(|c| c.is_ascii_digit() || *c == '-').take(10).collect();
    format!("{basis} {datum}.{ENDUNG}")
}

// ---- Behälter schreiben und lesen ----

fn packen(w: &mut impl Write, tresor: &[u8], alle: &[(String, PathBuf)]) -> io::Result<()> {
    w.write_all(MAGIC)?;
    w.write_all(&[VERSION])?;
    w.write_all(&(tresor.len() as u64).to_le_bytes())?;
    w.write_all(tresor)?;
    w.write_all(&(alle.len() as u32).to_le_bytes())?;
    for (id, pfad) in alle {
        let inhalt = fs::read(pfad)?;
        w.write_all(id.as_bytes())?;
        w.write_all(&(inhalt.len() as u64).to_le_bytes())?;
        w.write_all(&inhalt)?;
    }
    Ok(())
}

/// Ganze Sicherung schreiben: erst Zwischendatei, dann umbenennen. Ein Absturz
/// hinterlässt so nie eine halbe Sicherung unter dem richtigen Namen.
fn schreiben(ziel: &Path, tresor: &[u8], alle: &[(String, PathBuf)]) -> Result<(), String> {
    let tmp = ziel.with_extension(format!("{ENDUNG}.tmp"));
    let ergebnis = (|| {
        let mut w = BufWriter::new(File::create(&tmp)?);
        packen(&mut w, tresor, alle)?;
        w.into_inner().map_err(|e| e.into_error())?.sync_all()?;
        fs::rename(&tmp, ziel)
    })();
    ergebnis.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Sicherung fehlgeschlagen: {e}")
    })
}

fn block(r: &mut impl Read, max: u64) -> Result<Vec<u8>, String> {
    let mut l = [0u8; 8];
    r.read_exact(&mut l).map_err(|_| BESCHAEDIGT)?;
    let laenge = u64::from_le_bytes(l);
    if laenge > max {
        return Err(BESCHAEDIGT.into());
    }
    let mut inhalt = Vec::new();
    r.take(laenge).read_to_end(&mut inhalt).map_err(|e| format!("Sicherung nicht lesbar: {e}"))?;
    if inhalt.len() as u64 != laenge {
        return Err(BESCHAEDIGT.into());
    }
    Ok(inhalt)
}

/// Erster Teil: Kopf prüfen, Tresor-Datei liefern.
fn tresor_teil(r: &mut impl Read) -> Result<Vec<u8>, String> {
    let mut kopf = [0u8; 9];
    r.read_exact(&mut kopf).map_err(|_| KEINE_SICHERUNG)?;
    if &kopf[..8] != MAGIC {
        return Err(KEINE_SICHERUNG.into());
    }
    if kopf[8] > VERSION {
        return Err(NEUER.into());
    }
    block(r, MAX_TRESOR)
}

/// Zweiter Teil: jedes Bild an `fn` geben. Danach muss die Datei zu Ende sein.
fn bilder_teil(r: &mut impl Read, mut jedes: impl FnMut(&str, &[u8]) -> Result<(), String>) -> Result<(), String> {
    let mut n = [0u8; 4];
    r.read_exact(&mut n).map_err(|_| BESCHAEDIGT)?;
    for _ in 0..u32::from_le_bytes(n) {
        let mut id = [0u8; 16];
        r.read_exact(&mut id).map_err(|_| BESCHAEDIGT)?;
        let id = std::str::from_utf8(&id).ok().filter(|i| tresor::id_gueltig(i)).ok_or(BESCHAEDIGT)?;
        jedes(id, &block(r, bilder::MAX_DATEI)?)?;
    }
    match r.read(&mut [0u8; 1]) {
        Ok(0) => Ok(()),
        _ => Err(BESCHAEDIGT.into()),
    }
}

/// Was in einer geprüften Sicherung steckt.
#[derive(Serialize, Debug)]
pub struct Geprueft {
    daten: String,
    /// Kennungen der enthaltenen Bilder (das Fenster vergleicht sie mit den Tafeln).
    bilder: Vec<String>,
}

/// Alles probeweise öffnen: Tresor mit dem Passwort, jedes Bild mit dem
/// Schlüssel daraus. Fehler "falsches_passwort" wie beim Entsperren.
fn pruefen(r: &mut impl Read, passwort: &str) -> Result<Geprueft, String> {
    let tresor_datei = tresor_teil(r)?;
    let daten = tresor::mit_passwort_oeffnen(&tresor_datei, passwort).ok_or("falsches_passwort")?;
    let json: serde_json::Value = serde_json::from_str(&daten).map_err(|_| KEINE_SICHERUNG)?;
    if json["format"] != "brainstorm-organisation" {
        return Err(KEINE_SICHERUNG.into());
    }
    let schluessel = json["bildschluessel"].as_str().map(bilder::schluessel_lesen).transpose()?;
    let mut gefunden = Vec::new();
    bilder_teil(r, |id, inhalt| {
        bilder::entschluesseln(inhalt, schluessel.as_ref().ok_or(BESCHAEDIGT)?, id).map_err(|_| BESCHAEDIGT)?;
        gefunden.push(id.to_string());
        Ok(())
    })?;
    Ok(Geprueft { daten, bilder: gefunden })
}

/// Bilder aus der Sicherung, unverändert verschlüsselt, in einen Ordner legen.
fn bilder_auspacken(r: &mut impl Read, ordner: &Path) -> Result<(), String> {
    tresor_teil(r)?;
    bilder_teil(r, |id, inhalt| {
        fs::create_dir_all(ordner).and_then(|_| fs::write(ordner.join(format!("{id}.enc")), inhalt)).map_err(|e| format!("Bilder nicht speicherbar: {e}"))
    })
}

/// Ordner umbenennen. Virenscanner halten frische Dateien kurz fest, dann
/// verweigert Windows das Umbenennen: ein paar Mal versuchen, sonst kopieren.
fn verschieben(von: &Path, nach: &Path) -> Result<(), String> {
    for _ in 0..8 {
        if fs::rename(von, nach).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let kopiert = (|| {
        fs::create_dir_all(nach)?;
        for (id, pfad) in bilder::liste(von) {
            fs::copy(pfad, nach.join(format!("{id}.enc")))?;
        }
        io::Result::Ok(())
    })();
    let _ = fs::remove_dir_all(von);
    kopiert.map_err(|e| format!("Die Organisation ist da, aber ihre Bilder ließen sich nicht ablegen: {e}"))
}

fn oeffnen(pfad: &str) -> Result<BufReader<File>, String> {
    File::open(pfad).map(BufReader::new).map_err(|e| format!("Sicherung nicht lesbar: {e}"))
}

// ---- Befehle ----

async fn nebenher<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| format!("Abgebrochen: {e}"))?
}

/// Eine offene Organisation sichern. Fragt mit „Speichern unter“, wohin.
/// -> Pfad, oder None bei Abbruch
#[tauri::command]
pub async fn sicherung_speichern(app: tauri::AppHandle, org: String, name: String, datum: String) -> Result<Option<String>, String> {
    nebenher(move || {
        // Erst prüfen, dann fragen: Ein Fehler kommt so nicht erst nach dem Dialog.
        let (_, _, inhalt) = tresor::offener_stand(&app, &org)?;
        let gewaehlt = app
            .dialog()
            .file()
            .set_title("Sicherung speichern")
            .set_file_name(dateiname(&name, &datum))
            .add_filter("Brainstorm-Sicherung", &[ENDUNG])
            .blocking_save_file();
        let Some(fp) = gewaehlt else { return Ok(None) };
        let mut ziel = fp.into_path().map_err(|e| format!("Speicherort ungültig: {e}"))?;
        if ziel.extension().and_then(|e| e.to_str()) != Some(ENDUNG) {
            ziel.as_mut_os_string().push(format!(".{ENDUNG}"));
        }
        schreiben(&ziel, &inhalt, &bilder::liste(&bilder::ordner(&app, &org)?))?;
        Ok(Some(ziel.display().to_string()))
    })
    .await
}

/// Alle Organisationen sichern, auch gesperrte: je eine Datei in einen Ordner.
/// Vorhandene Dateien bleiben unberührt. -> Dateinamen, oder None bei Abbruch
#[tauri::command]
pub async fn sicherung_alle_speichern(app: tauri::AppHandle, org: String, namen: HashMap<String, String>, datum: String) -> Result<Option<Vec<String>>, String> {
    nebenher(move || {
        let (_, _, inhalt) = tresor::offener_stand(&app, &org)?;
        let alle = tresor::alle_tresore(&app, &org, inhalt)?;
        let Some(fp) = app.dialog().file().set_title("Ordner für die Sicherungen wählen").blocking_pick_folder() else { return Ok(None) };
        let ordner = fp.into_path().map_err(|e| format!("Ordner ungültig: {e}"))?;
        let mut geschrieben = Vec::new();
        for (id, inhalt) in alle {
            let ziel = freier_pfad(&ordner, &dateiname(namen.get(&id).map_or("Organisation", String::as_str), &datum));
            schreiben(&ziel, &inhalt, &bilder::liste(&bilder::ordner(&app, &id)?))?;
            geschrieben.push(ziel.file_name().unwrap_or_default().to_string_lossy().to_string());
        }
        Ok(Some(geschrieben))
    })
    .await
}

fn freier_pfad(ordner: &Path, datei: &str) -> PathBuf {
    let stamm = datei.strip_suffix(&format!(".{ENDUNG}")).unwrap_or(datei);
    let mut ziel = ordner.join(datei);
    let mut nr = 2;
    while ziel.exists() {
        ziel = ordner.join(format!("{stamm} ({nr}).{ENDUNG}"));
        nr += 1;
    }
    ziel
}

/// „Öffnen“-Fenster für eine Sicherung. -> Pfad, oder None bei Abbruch
#[tauri::command]
pub async fn sicherung_waehlen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    nebenher(move || {
        let gewaehlt = app.dialog().file().set_title("Sicherung einlesen").add_filter("Brainstorm-Sicherung", &[ENDUNG]).blocking_pick_file();
        let Some(fp) = gewaehlt else { return Ok(None) };
        Ok(Some(fp.into_path().map_err(|e| format!("Datei ungültig: {e}"))?.display().to_string()))
    })
    .await
}

/// Sicherung vollständig prüfen. Schreibt nichts.
#[tauri::command]
pub async fn sicherung_lesen(pfad: String, passwort: String) -> Result<Geprueft, String> {
    let passwort = Zeroizing::new(passwort);
    nebenher(move || pruefen(&mut oeffnen(&pfad)?, &passwort)).await
}

/// Neue Organisation aus der Sicherung anlegen. `daten` kommt geprüft (und
/// eventuell umbenannt) vom Fenster zurück. Zuerst die Bilder in einen
/// vorläufigen Ordner, dann der Tresor: Geht unterwegs etwas schief, etwa weil
/// die Platte voll ist, bleibt keine halbe Organisation zurück. -> Kennung
#[tauri::command]
pub async fn sicherung_einlesen(app: tauri::AppHandle, pfad: String, passwort: String, daten: String) -> Result<String, String> {
    let passwort = Zeroizing::new(passwort);
    nebenher(move || {
        let vorlaeufig = bilder::wurzel(&app)?.join(format!("neu-{}", bilder::zufalls_id()));
        let angelegt = bilder_auspacken(&mut oeffnen(&pfad)?, &vorlaeufig)
            .and_then(|_| tresor::tresor_erstellen(app.clone(), app.state::<tresor::TresorZustand>(), passwort.to_string(), daten));
        let id = angelegt.inspect_err(|_| {
            let _ = fs::remove_dir_all(&vorlaeufig);
        })?;
        if vorlaeufig.exists() {
            verschieben(&vorlaeufig, &bilder::ordner(&app, &id)?)?;
        }
        Ok(id)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const PW: &str = "geheim123";
    const K: [u8; 32] = [0xab; 32];

    fn tresor_mit(daten: &str) -> Vec<u8> {
        let salt = [3u8; tresor::SALT_LAENGE];
        tresor::verschluesseln(daten, &tresor::schluessel_ableiten(PW, &salt).unwrap(), &salt).unwrap()
    }
    fn organisation() -> Vec<u8> {
        tresor_mit(&format!(r#"{{"format":"brainstorm-organisation","version":1,"bildschluessel":"{}"}}"#, "ab".repeat(32)))
    }
    fn ordner(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("brainstorm-test-{name}-{}", bilder::zufalls_id()));
        fs::create_dir_all(&p).unwrap();
        p
    }
    /// Ordner mit zwei verschlüsselten Bildern.
    fn zwei_bilder(o: &Path) -> Vec<(String, PathBuf)> {
        for (id, inhalt) in [("00000000000000aa", "eins"), ("00000000000000bb", "zwei")] {
            fs::write(o.join(format!("{id}.enc")), bilder::verschluesseln(inhalt.as_bytes(), &K, id).unwrap()).unwrap();
        }
        bilder::liste(o)
    }

    #[test]
    fn sichern_pruefen_auspacken() {
        let (o, neu) = (ordner("rund"), ordner("neu"));
        let alle = zwei_bilder(&o);
        let ziel = o.join(dateiname("Kollektiv", "2026-12-20"));
        fs::write(&ziel, b"alt").unwrap(); // wird ersetzt, nach Rückfrage von Windows
        schreiben(&ziel, &organisation(), &alle).unwrap();
        let pfad = ziel.to_str().unwrap();
        let g = pruefen(&mut oeffnen(pfad).unwrap(), PW).unwrap();
        assert!(g.daten.contains("brainstorm-organisation"));
        assert_eq!(g.bilder, ["00000000000000aa", "00000000000000bb"]);
        let z = neu.join("bilder");
        bilder_auspacken(&mut oeffnen(pfad).unwrap(), &z).unwrap();
        verschieben(&z, &neu.join("ziel")).unwrap();
        let inhalt = fs::read(neu.join("ziel").join("00000000000000bb.enc")).unwrap();
        assert_eq!(bilder::entschluesseln(&inhalt, &K, "00000000000000bb").unwrap(), b"zwei");
        assert_eq!(pruefen(&mut oeffnen(pfad).unwrap(), "falsch999").unwrap_err(), "falsches_passwort");
        assert!(!o.join(format!("Kollektiv 2026-12-20.{ENDUNG}.tmp")).exists());
        fs::remove_dir_all(o).unwrap();
        fs::remove_dir_all(neu).unwrap();
    }

    #[test]
    fn jede_abgeschnittene_oder_veraenderte_sicherung_faellt_auf() {
        let o = ordner("kaputt");
        let mut ganz = Vec::new();
        packen(&mut ganz, &organisation(), &zwei_bilder(&o)).unwrap();
        fs::remove_dir_all(o).unwrap();
        // Argon2 ist langsam, darum nur Stichproben.
        for ende in [0, 5, 9, 12, 40, ganz.len() / 2, ganz.len() - 60, ganz.len() - 1] {
            assert!(pruefen(&mut &ganz[..ende], PW).is_err(), "abgeschnitten bei {ende}");
        }
        let mut laenger = ganz.clone();
        laenger.push(0);
        assert_eq!(pruefen(&mut &laenger[..], PW).unwrap_err(), BESCHAEDIGT);
        for stelle in [9, 16, ganz.len() - 3, ganz.len() - 52] {
            let mut k = ganz.clone();
            k[stelle] ^= 0xff;
            assert!(pruefen(&mut &k[..], PW).is_err(), "verändert bei {stelle}");
        }
        let mut neuer = ganz;
        neuer[8] = 2;
        assert_eq!(pruefen(&mut &neuer[..], PW).unwrap_err(), NEUER);
    }

    #[test]
    fn fremde_dateien_werden_abgelehnt() {
        assert_eq!(pruefen(&mut &b"PK\x03\x04 irgendein zip"[..], PW).unwrap_err(), KEINE_SICHERUNG);
        assert_eq!(pruefen(&mut &organisation()[..], PW).unwrap_err(), KEINE_SICHERUNG);
        let mut dispo = Vec::new();
        packen(&mut dispo, &tresor_mit(r#"{"format":"dispo-organisation"}"#), &[]).unwrap();
        assert_eq!(pruefen(&mut &dispo[..], PW).unwrap_err(), KEINE_SICHERUNG);
    }

    #[test]
    fn ohne_bilder_geht_es_auch() {
        let mut d = Vec::new();
        packen(&mut d, &tresor_mit(r#"{"format":"brainstorm-organisation"}"#), &[]).unwrap();
        assert!(pruefen(&mut &d[..], PW).unwrap().bilder.is_empty());
    }

    #[test]
    fn dateinamen_sind_harmlos_und_eindeutig() {
        assert_eq!(dateiname("..\\..\\Windows/sys:32", "2026-12-20"), "Windows sys 32 2026-12-20.brainstorm-sicherung");
        assert_eq!(dateiname("   ", "x2026-12-20/.."), "Brainstorm 2026-12-20.brainstorm-sicherung");
        let o = ordner("frei");
        fs::write(o.join("A 1.brainstorm-sicherung"), b"").unwrap();
        assert!(freier_pfad(&o, "A 1.brainstorm-sicherung").ends_with("A 1 (2).brainstorm-sicherung"));
        fs::remove_dir_all(o).unwrap();
    }
}
