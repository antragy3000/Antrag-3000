// ============================================================
// Übergabe an Papierkram 3000 (Knopf „An Papierkram übergeben“ auf der
// Seite „Belege“ im Abrechnungs-Modus).
//
// WAS: Die Belege und Geldquellen EINES Projekts werden in eine
// verschlüsselte Datei (.a3kuebergabe) gepackt. Papierkram 3000 (die
// Buchhaltungs-App) öffnet sie mit einem Einmal-Code, den wir hier erzeugen
// und nur einmal anzeigen.
//
// WARUM eine Datei statt einer Verbindung: CLAUDE.md Prinzip 1 – sensible
// Daten gehen nie übers Netz. Die Datei gibt der Mensch selbst weiter
// (Stick, Mail an die Kassenwart:in), den Code getrennt davon.
//
// Das Dateiformat (Verschlüsselung, Aufbau) steht NICHT hier, sondern in
// der gemeinsamen Datei papierkram-app/src-tauri/src/uebergabe.rs, die
// Papierkram genauso benutzt. So können beide Seiten nicht auseinander-
// laufen. Diese Datei NICHT hier kopieren oder ändern – Änderungen am
// Format nur dort (Absprache: docs-intern/buchhaltung/Uebergabe-Format.md).
//
// Was hinein kommt (das „Manifest“), baut das Fenster in
// src/lib/uebergabe.js. Rust liest nur die Belegdateien von der Platte,
// trägt ihre echte Größe ein, verpackt und speichert.
// ============================================================

use serde::{Deserialize, Serialize};
use tauri_plugin_dialog::DialogExt;

use crate::beleg;

// Die gemeinsame Datei aus Papierkram. Davon brauchen wir nur das Verpacken;
// das Auspacken ist für Papierkram – darum keine Warnungen für Unbenutztes.
#[allow(dead_code)]
#[path = "../../papierkram-app/src-tauri/src/uebergabe.rs"]
mod uebergabe;

/// Eine Datei aus dem Belegordner, die mitkommt. `beleg` ist nur für die
/// Fehlermeldung („Beleg 1.2.1: Datei fehlt“).
#[derive(Deserialize)]
pub struct UebergabeDatei {
    pub name: String,
    pub beleg: String,
}

/// Ergebnis für das Fenster: wohin gespeichert wurde und der Code zum
/// Anzeigen. Der Code wird nirgends gespeichert und nicht protokolliert.
#[derive(Serialize)]
pub struct UebergabeErgebnis {
    pub pfad: String,
    pub code: String,
}

/// Trägt die tatsächlichen Dateigrößen ins Manifest ein (dateien[i].groesse).
/// WARUM: Im Tresor steht die Größe vom Hochladen; zählt aber, was jetzt
/// auf der Platte liegt – danach schneidet Papierkram die Dateien auseinander.
fn groessen_eintragen(manifest: &str, laengen: &[usize]) -> Result<String, String> {
    let mut wert: serde_json::Value =
        serde_json::from_str(manifest).map_err(|_| "Interner Fehler: Beleg-Liste ist kein JSON.".to_string())?;
    let liste = wert
        .get_mut("dateien")
        .and_then(|d| d.as_array_mut())
        .ok_or_else(|| "Interner Fehler: Beleg-Liste ohne „dateien“.".to_string())?;
    if liste.len() != laengen.len() {
        return Err("Interner Fehler: Beleg-Liste und Dateien passen nicht zusammen.".into());
    }
    for (eintrag, l) in liste.iter_mut().zip(laengen) {
        let obj = eintrag
            .as_object_mut()
            .ok_or_else(|| "Interner Fehler: Dateieintrag ist kein Objekt.".to_string())?;
        obj.insert("groesse".into(), serde_json::Value::from(*l as u64));
    }
    serde_json::to_string_pretty(&wert).map_err(|e| format!("Interner Fehler: {e}"))
}

/// Übergabe bauen und über einen Speichern-Dialog ablegen.
/// Gibt None zurück, wenn der Dialog abgebrochen wurde.
///
/// `async`, WARUM: Lesen großer Belege und die absichtlich teure
/// Schlüssel-Rechnung sollen das Fenster nicht einfrieren, und der
/// Speichern-Dialog darf so warten, ohne den Haupt-Faden zu blockieren.
#[tauri::command]
pub async fn papierkram_uebergeben(
    app: tauri::AppHandle,
    org_ordner: String,
    projekt: String,
    manifest: String,
    dateien: Vec<UebergabeDatei>,
    dateiname: String,
) -> Result<Option<UebergabeErgebnis>, String> {
    // 1. Alle Belegdateien lesen. Fehlt eine, brechen wir ab – lieber gar
    //    keine Übergabe als eine halbe.
    let ordner = beleg::belegordner(&app, &org_ordner, &projekt)?;
    let mut inhalte: Vec<Vec<u8>> = Vec::with_capacity(dateien.len());
    for d in &dateien {
        let name = beleg::pruefe_name(&d.name).map_err(|e| format!("{}: {e}", d.beleg))?;
        let pfad = ordner.join(name);
        let bytes = std::fs::read(&pfad).map_err(|_| {
            format!(
                "{}: Die Datei „{}“ fehlt im Belegordner (oder lässt sich nicht lesen). \
                 Bitte die Datei am Beleg neu hinzufügen oder entfernen.",
                d.beleg, d.name
            )
        })?;
        inhalte.push(bytes);
    }

    // 2. Echte Größen eintragen, Code erzeugen, verschlüsseln (alles im
    //    Speicher – im Klartext landet nichts auf der Platte).
    let laengen: Vec<usize> = inhalte.iter().map(|b| b.len()).collect();
    let manifest = groessen_eintragen(&manifest, &laengen)?;
    let code = uebergabe::code_erzeugen();
    let paket = uebergabe::verpacken_mit_code(&manifest, &inhalte, &code)?;
    drop(inhalte);

    // 3. Wohin? Der Mensch wählt (z. B. USB-Stick).
    let ziel = app
        .dialog()
        .file()
        .set_title("Übergabe für Papierkram speichern")
        .set_file_name(&dateiname)
        .add_filter("Übergabe für Papierkram", &["a3kuebergabe"])
        .blocking_save_file();
    let Some(fp) = ziel else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    std::fs::write(&pfad, &paket).map_err(|e| format!("Die Datei ließ sich nicht speichern: {e}"))?;

    Ok(Some(UebergabeErgebnis { pfad: pfad.to_string_lossy().to_string(), code }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groessen_werden_ersetzt() {
        let m = r#"{"format":"antrag3000-uebergabe","dateien":[{"name":"a.pdf","groesse":1,"typ":"application/pdf"},{"name":"b.png","groesse":0,"typ":"image/png"}]}"#;
        let neu = groessen_eintragen(m, &[1234, 5]).unwrap();
        let v: serde_json::Value = serde_json::from_str(&neu).unwrap();
        assert_eq!(v["dateien"][0]["groesse"], 1234);
        assert_eq!(v["dateien"][1]["groesse"], 5);
        assert_eq!(v["dateien"][0]["name"], "a.pdf");
        assert_eq!(v["format"], "antrag3000-uebergabe");
    }

    #[test]
    fn groessen_falsche_anzahl() {
        let m = r#"{"dateien":[{"groesse":1}]}"#;
        assert!(groessen_eintragen(m, &[]).is_err());
        assert!(groessen_eintragen("{}", &[]).is_err());
        assert!(groessen_eintragen("kaputt", &[]).is_err());
        assert!(groessen_eintragen(r#"{"dateien":[]}"#, &[]).is_ok());
    }

    /// Das gemeinsame Modul funktioniert auch hier eingebunden:
    /// verpacken in Antrag 3000, auspacken wie Papierkram.
    #[test]
    fn gemeinsames_format_hin_und_zurueck() {
        let m = groessen_eintragen(r#"{"dateien":[{"name":"x.pdf","groesse":0}]}"#, &[3]).unwrap();
        let code = uebergabe::code_erzeugen();
        let paket = uebergabe::verpacken_mit_code(&m, &[b"abc".to_vec()], &code).unwrap();
        let (m2, d) = uebergabe::auspacken_mit_code(&paket, &code).unwrap();
        assert_eq!(m2, m);
        assert_eq!(d, vec![b"abc".to_vec()]);
    }

    /// Erzeugt die Gegenprobe-Datei mit erfundenen Daten über DENSELBEN Weg
    /// wie der Knopf (Manifest-Größen eintragen + verpacken).
    ///   UEBERGABE_BEISPIEL_ORDNER=<Ordner> cargo test a3k_beispiel -- --ignored
    #[test]
    #[ignore]
    fn a3k_beispiel() {
        let Ok(ordner) = std::env::var("UEBERGABE_BEISPIEL_ORDNER") else { return };
        let ordner = std::path::PathBuf::from(ordner);
        let manifest = std::fs::read_to_string(ordner.join("a3k-beispiel.manifest.json"))
            .expect("a3k-beispiel.manifest.json fehlt (UEBERGABE_BEISPIEL_ORDNER=… npm run uebergabe)");
        let v: serde_json::Value = serde_json::from_str(&manifest).unwrap();
        let mut dateien = Vec::new();
        for (i, d) in v["dateien"].as_array().unwrap().iter().enumerate() {
            let name = d["name"].as_str().unwrap();
            dateien.push(format!("%PDF-1.4\n% erfundene Beispieldatei {i}: {name}\n%%EOF\n").into_bytes());
        }
        let laengen: Vec<usize> = dateien.iter().map(|d| d.len()).collect();
        let m = groessen_eintragen(&manifest, &laengen).unwrap();
        let code = uebergabe::code_erzeugen();
        let paket = uebergabe::verpacken_mit_code(&m, &dateien, &code).unwrap();
        std::fs::write(ordner.join("a3k-beispiel.a3kuebergabe"), &paket).unwrap();
        std::fs::write(ordner.join("a3k-beispiel.code.txt"), format!("{code}\n")).unwrap();
        let (m2, _) = uebergabe::auspacken_mit_code(&paket, &code).unwrap();
        assert_eq!(m2, m);
    }
}
