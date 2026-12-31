// ============================================================
// Postfach für Übergaben aus Antrag 3000 (Stufe 2, Absprache §6)
// ============================================================
//
// WAS: Läuft Antrag 3000 auf demselben Computer, legt es Übergaben in einen
// Ordner von Papierkram ("Postfach"). Damit niemand sonst dort etwas
// unterschieben oder mitlesen kann, koppeln sich die beiden Programme EINMAL:
// Papierkram erzeugt einen zufälligen Schlüssel, legt ihn – mit einem
// Einmal-Code verschlüsselt – als Angebot ins Postfach, Antrag 3000 nimmt ihn
// mit dem Code an. Danach ist alles im Postfach mit diesem Schlüssel
// verschlüsselt.
//
// WARUM die Befehle so klein sind: Den Schlüssel bewahrt das Fenster im
// Tresor der Buchhaltung auf (wie den Beleg-Schlüssel). Rust erzeugt,
// verschlüsselt, liest und schreibt nur – das Format steht in uebergabe.rs.

use crate::uebergabe;
use serde::Serialize;
use std::path::PathBuf;
use tauri::Manager;

/// Der Postfach-Ordner (wird bei Bedarf angelegt).
fn ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let pfad = match uebergabe::postfach_test_ordner() {
        Some(p) => p,
        None => app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Datenordner nicht ermittelbar: {e}"))?
            .join(uebergabe::POSTFACH_ORDNER),
    };
    std::fs::create_dir_all(&pfad).map_err(|e| format!("Postfach nicht anlegbar: {e}"))?;
    Ok(pfad)
}

#[derive(Serialize)]
pub struct NeueKopplung {
    id: String,
    schluessel: String,
    code: String,
}

/// Schritt 1 des Koppelns: ID, Schlüssel und Code erzeugen. Es wird noch
/// NICHTS abgelegt – WARUM: Das Fenster speichert die Kopplung zuerst im
/// Tresor. Erst danach (Schritt 2) kommt das Angebot ins Postfach. So kann
/// Antrag 3000 nie einen Schlüssel annehmen, den Papierkram nicht kennt.
#[tauri::command]
pub fn postfach_kopplung_erzeugen() -> NeueKopplung {
    let k = uebergabe::kopplung_erzeugen();
    NeueKopplung {
        id: uebergabe::hex(&k.id),
        schluessel: uebergabe::hex(k.schluessel.as_ref()),
        code: uebergabe::code_erzeugen(),
    }
}

/// Schritt 2: das Angebot (mit dem Code verschlüsselt) ins Postfach legen.
#[tauri::command]
pub fn postfach_angebot_ablegen(
    app: tauri::AppHandle,
    id: String,
    schluessel: String,
    code: String,
    buchhaltung: String,
    erstellt_am: String,
) -> Result<(), String> {
    let id_b = uebergabe::id_aus_hex(&id)?;
    uebergabe::schluessel_aus_hex(&schluessel)?; // nur prüfen
    let json = zeroize::Zeroizing::new(
        serde_json::json!({
            "format": "antrag3000-kopplung",
            "version": 1,
            "kopplung_id": id,
            "schluessel": schluessel,
            "buchhaltung": buchhaltung.chars().take(200).collect::<String>(),
            "erstellt_am": erstellt_am.chars().take(40).collect::<String>(),
        })
        .to_string(),
    );
    let bytes = uebergabe::angebot_verpacken(&json, &code)?;
    uebergabe::postfach_schreiben(&ordner(&app)?, &uebergabe::angebot_dateiname(&id_b), &bytes)
}

/// Angebot zurückziehen (Koppeln abgebrochen oder neuer Code gewünscht).
#[tauri::command]
pub fn postfach_angebot_entfernen(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let id_b = uebergabe::id_aus_hex(&id)?;
    uebergabe::postfach_entfernen(&ordner(&app)?, &uebergabe::angebot_dateiname(&id_b))
}

#[derive(Serialize)]
pub struct Nachricht {
    name: String,
    kopplung_id: String,
    /// Projekt-Kennung aus dem Dateinamen oder "ok" (Bestätigung).
    teil: String,
    groesse: u64,
    geaendert: u64,
}

#[derive(Serialize)]
pub struct Inhalt {
    /// Kopplungs-IDs, deren Angebot noch NICHT angenommen wurde.
    angebote: Vec<String>,
    nachrichten: Vec<Nachricht>,
}

/// Was liegt im Postfach? (Nur Namen – geöffnet wird einzeln.)
#[tauri::command]
pub fn postfach_liste(app: tauri::AppHandle) -> Result<Inhalt, String> {
    let mut inhalt = Inhalt { angebote: Vec::new(), nachrichten: Vec::new() };
    for e in uebergabe::postfach_auflisten(&ordner(&app)?)? {
        match e.datei {
            uebergabe::PostfachDatei::Angebot { id } => inhalt.angebote.push(uebergabe::hex(&id)),
            uebergabe::PostfachDatei::Nachricht { id, teil } => inhalt.nachrichten.push(Nachricht {
                name: e.name,
                kopplung_id: uebergabe::hex(&id),
                teil,
                groesse: e.groesse,
                geaendert: e.geaendert,
            }),
        }
    }
    Ok(inhalt)
}

/// Eine Nachricht öffnen. Antwort: derselbe Rohinhalt wie bei
/// uebergabe_oeffnen ([4 Byte Länge][Manifest][Dateien…]).
#[tauri::command]
pub fn postfach_oeffnen(
    app: tauri::AppHandle,
    name: String,
    schluessel: String,
) -> Result<tauri::ipc::Response, String> {
    let uebergabe::PostfachDatei::Nachricht { id, .. } =
        uebergabe::postfach_name_lesen(&name).ok_or("Unbekannte Datei im Postfach.")?
    else {
        return Err("Das ist keine Nachricht.".into());
    };
    let k = uebergabe::schluessel_aus_hex(&schluessel)?;
    let bytes = uebergabe::postfach_lesen(&ordner(&app)?, &name)?;
    // Die Kennung im Dateinamen muss zu der im (versiegelten) Kopf passen.
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err("Die Nachricht im Postfach ist beschädigt.".into());
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &k)?;
    let mut aus = Vec::with_capacity(4 + manifest.len() + dateien.iter().map(|d| d.len()).sum::<usize>());
    aus.extend_from_slice(&(manifest.len() as u32).to_be_bytes());
    aus.extend_from_slice(manifest.as_bytes());
    for d in &dateien {
        aus.extend_from_slice(d);
    }
    Ok(tauri::ipc::Response::new(aus))
}

/// Nachricht entfernen – erst NACHDEM die Übernahme gespeichert ist, oder
/// wenn der Mensch sie verwirft.
#[tauri::command]
pub fn postfach_entfernen(app: tauri::AppHandle, name: String) -> Result<(), String> {
    uebergabe::postfach_entfernen(&ordner(&app)?, &name)
}
