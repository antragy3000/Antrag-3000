// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// ============================================================
// performing soft Admin (bis 0.2.9: „Antrag 3000 – Admin“).
//
// Eine schlanke, EIGENE Anwendung (getrennt von den Nutzer-Apps) für den
// Betreiber: Teamcodes vergeben und zurückziehen, die Förder-Datenbank von
// Antrag 3000 pflegen, Förderer betreuen.
//
// Die Kennung com.antrag3000.admin bleibt trotz des neuen Namens: An ihr
// hängen der Ordner mit der Förderer-CA und das gemerkte Zugangs-Paket.
//
// Sie hält KEINE sensiblen Tresor-Daten. Zur Anmeldung lädt sie ein
// vorhandenes Zugangs-Paket (.a3kpaket, dieselbe Datei wie die Nutzer-
// App) – das liefert den Geräte-Ausweis (mTLS) und die Team-Adresse.
// Zweiter Faktor ist ein TOTP-Code (Authenticator-App); der Server gibt
// dafür ein kurzlebiges Sitzungs-Token zurück, das die App mitschickt.
//
// Der mTLS-HTTP-Client ist (wie in der Nutzer-App) eine Rust-Aufgabe.
// ============================================================

// Klartext-Gedächtnis des Fensters leeren (gemeinsam mit Antrag 3000).
#[path = "../../../src-tauri/src/formularspeicher.rs"]
mod formularspeicher;

use serde::{Deserialize, Serialize};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_opener::OpenerExt;

// --- Zugangs-Paket (.a3kpaket) lesen -----------------------------------

#[derive(Deserialize)]
struct Paket {
    #[serde(default)]
    typ: String,
    #[serde(default)]
    adresse: String,
    #[serde(default)]
    ausweis_pem: String,
    #[serde(default)]
    ca_pem: String,
}

#[derive(Serialize, Clone)]
pub struct ZugangsInfo {
    pub adresse: String,
    pub geraet_name: String,
    pub ausweis_pem: String,
    pub ca_pem: String,
    /// Pfad der gewaehlten .a3kpaket-Datei. Das Frontend merkt sich nur
    /// diesen Pfad (nicht den Schluessel), um das Paket beim naechsten Start
    /// automatisch zu laden.
    #[serde(default)]
    pub pfad: String,
}

/// Liest den Common Name (Gerätenamen) aus dem ersten Zertifikat im PEM.
fn geraet_name_aus_pem(pem: &str) -> Result<String, String> {
    let mut leser = std::io::BufReader::new(pem.as_bytes());
    let certs: Vec<_> = rustls_pemfile::certs(&mut leser)
        .collect::<Result<_, _>>()
        .map_err(|_| "Zertifikat im Paket nicht lesbar.".to_string())?;
    let cert_der = certs.first().ok_or("Im Paket ist kein Zertifikat.")?;
    let (_, cert) = x509_parser::parse_x509_certificate(cert_der.as_ref())
        .map_err(|_| "Zertifikat nicht entzifferbar.".to_string())?;
    let name = cert
        .subject()
        .iter_common_name()
        .next()
        .and_then(|a| a.as_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unbenanntes Gerät".to_string());
    Ok(name)
}

/// Wandelt den Roh-Text eines .a3kpaket in geprüfte Zugangs-Infos um.
fn paket_aus_text(roh: &str) -> Result<ZugangsInfo, String> {
    let paket: Paket =
        serde_json::from_str(roh).map_err(|_| "Das ist kein gültiges Zugangs-Paket.".to_string())?;
    if paket.typ != "antrag3000-zugangspaket" {
        return Err("Das ist kein Antrag-3000-Zugangs-Paket.".into());
    }
    let adresse = paket.adresse.trim().to_string();
    if adresse.is_empty() {
        return Err("Im Paket fehlt die Team-Adresse.".into());
    }
    let geraet_name = geraet_name_aus_pem(&paket.ausweis_pem)?;
    // Privater Schlüssel muss vorhanden sein.
    let mut leser = std::io::BufReader::new(paket.ausweis_pem.as_bytes());
    let hat_key = rustls_pemfile::private_key(&mut leser)
        .map_err(|_| "Privater Schlüssel im Paket nicht lesbar.".to_string())?
        .is_some();
    if !hat_key {
        return Err("Im Paket fehlt der private Schlüssel.".into());
    }
    Ok(ZugangsInfo {
        adresse,
        geraet_name,
        ausweis_pem: paket.ausweis_pem,
        ca_pem: paket.ca_pem,
        pfad: String::new(),
    })
}

/// Öffnet einen Datei-Dialog, lässt ein .a3kpaket wählen und liest es.
/// None = Auswahl abgebrochen.
#[tauri::command]
fn paket_waehlen(app: tauri::AppHandle) -> Result<Option<ZugangsInfo>, String> {
    let datei = app
        .dialog()
        .file()
        .add_filter("Zugangs-Paket", &["a3kpaket"])
        .blocking_pick_file();
    let Some(fp) = datei else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    let roh = std::fs::read_to_string(&pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    let mut z = paket_aus_text(&roh)?;
    z.pfad = pfad.to_string_lossy().to_string();
    Ok(Some(z))
}

/// Laedt ein .a3kpaket direkt von einem bekannten Pfad (ohne Dialog), damit
/// das zuletzt genutzte Paket beim Start automatisch geladen werden kann.
/// Fehler, wenn die Datei fehlt/verschoben wurde – das Frontend faellt dann
/// auf die manuelle Auswahl zurueck.
#[tauri::command]
fn paket_laden(pfad: String) -> Result<ZugangsInfo, String> {
    let roh = std::fs::read_to_string(&pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    let mut z = paket_aus_text(&roh)?;
    z.pfad = pfad;
    Ok(z)
}

// --- Zuletzt genutztes Paket merken (nur der Pfad, in einer kleinen Datei
//     im App-Konfigordner – zuverlaessiger als localStorage des Webviews) ---

fn merk_datei(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Konfig-Ordner nicht ermittelbar: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Konfig-Ordner nicht anlegbar: {e}"))?;
    Ok(dir.join("letztes_paket.txt"))
}

/// Merkt sich den Pfad des zuletzt genutzten .a3kpaket (nur den Pfad).
#[tauri::command]
fn pfad_merken(app: tauri::AppHandle, pfad: String) -> Result<(), String> {
    std::fs::write(merk_datei(&app)?, pfad).map_err(|e| format!("Konnte Pfad nicht merken: {e}"))
}

/// Gibt den gemerkten Pfad zurueck ("" wenn keiner gemerkt ist).
#[tauri::command]
fn pfad_gemerkt(app: tauri::AppHandle) -> String {
    merk_datei(&app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

/// Loescht den gemerkten Pfad (z. B. wenn die Datei verschoben wurde).
#[tauri::command]
fn pfad_vergessen(app: tauri::AppHandle) -> Result<(), String> {
    if let Ok(p) = merk_datei(&app) {
        let _ = std::fs::remove_file(p);
    }
    Ok(())
}

/// Öffnet einen Datei-Dialog für eine Katalog-Datei (JSON) und gibt ihren
/// Inhalt als Text zurück. None = abgebrochen.
#[tauri::command]
fn katalog_waehlen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let datei = app
        .dialog()
        .file()
        .add_filter("Katalog (JSON)", &["json"])
        .blocking_pick_file();
    let Some(fp) = datei else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    std::fs::read_to_string(&pfad).map(Some).map_err(|e| format!("Datei nicht lesbar: {e}"))
}

// --- mTLS-HTTP ----------------------------------------------------------

fn client_mit_ausweis(ausweis_pem: &str, ca_pem: &str) -> Result<reqwest::Client, String> {
    let id = reqwest::Identity::from_pem(ausweis_pem.as_bytes())
        .map_err(|e| format!("Ausweis ungültig: {e}"))?;
    let mut builder = reqwest::Client::builder()
        .identity(id)
        .timeout(std::time::Duration::from_secs(15));
    let ca = ca_pem.trim();
    if !ca.is_empty() {
        let root = reqwest::Certificate::from_pem(ca.as_bytes())
            .map_err(|e| format!("Team-CA-Zertifikat ungültig: {e}"))?;
        builder = builder.add_root_certificate(root);
    }
    builder
        .build()
        .map_err(|e| format!("Verbindungs-Client nicht erstellbar: {e}"))
}

/// Hängt die Ursachen-Kette eines Fehlers an (reqwest versteckt den
/// eigentlichen TLS-Grund in der `source`).
fn fehler_kette(e: &dyn std::error::Error) -> String {
    let mut s = e.to_string();
    let mut cur = e.source();
    while let Some(inner) = cur {
        s.push_str(" → ");
        s.push_str(&inner.to_string());
        cur = inner.source();
    }
    s
}

fn basis_url(adresse: &str) -> String {
    let a = adresse.trim().trim_end_matches('/');
    if a.starts_with("http://") || a.starts_with("https://") {
        a.to_string()
    } else {
        format!("https://{a}")
    }
}

/// Admin-Anmeldung: schickt den TOTP-Code, bekommt ein Sitzungs-Token.
#[tauri::command]
async fn admin_anmelden(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    code: String,
) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/admin/anmelden", basis_url(&adresse));
    let r = client
        .post(&url)
        .json(&serde_json::json!({ "code": code.trim() }))
        .send()
        .await
        .map_err(|e| format!("Anmeldung fehlgeschlagen: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        401 => return Err("Code falsch oder abgelaufen.".into()),
        429 => return Err("Zu viele Versuche – einen Moment warten.".into()),
        s if !(200..300).contains(&s) => return Err(format!("Server antwortete mit {s}.")),
        _ => {}
    }
    let v: serde_json::Value = r.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    v.get("token")
        .and_then(|x| x.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "Kein Sitzungs-Token erhalten.".into())
}

/// Gemeinsamer GET-Aufruf für die Admin-Lese-Endpunkte.
async fn admin_get(
    adresse: &str,
    ausweis_pem: &str,
    ca_pem: &str,
    token: &str,
    pfad: &str,
) -> Result<String, String> {
    let client = client_mit_ausweis(ausweis_pem, ca_pem)?;
    let url = format!("{}{}", basis_url(adresse), pfad);
    let r = client
        .get(&url)
        .header("x-admin-token", token)
        .send()
        .await
        .map_err(|e| format!("Abruf fehlgeschlagen: {}", fehler_kette(&e)))?;
    if r.status().as_u16() == 401 {
        return Err("Sitzung abgelaufen – bitte neu anmelden.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}.", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

#[tauri::command]
async fn admin_meldungen(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    admin_get(&adresse, &ausweis_pem, &ca_pem, &token, "/api/admin/meldungen").await
}

#[tauri::command]
async fn admin_foerderer(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    admin_get(&adresse, &ausweis_pem, &ca_pem, &token, "/api/admin/foerderer").await
}

#[tauri::command]
async fn admin_vorschlaege(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    admin_get(&adresse, &ausweis_pem, &ca_pem, &token, "/api/admin/vorschlaege").await
}

/// Öffnet eine Web-Adresse im Standard-Browser (zum Prüfen einer Förderung
/// aus einer Meldung/einem Vorschlag heraus). Nur http/https werden geöffnet,
/// damit keine anderen Protokolle (z. B. file:) untergeschoben werden können.
#[tauri::command]
fn webseite_oeffnen(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let u = url.trim();
    if !(u.starts_with("http://") || u.starts_with("https://")) {
        return Err("Nur Web-Adressen (http/https) werden geöffnet.".into());
    }
    app.opener()
        .open_url(u, None::<&str>)
        .map_err(|e| format!("Konnte die Webseite nicht öffnen: {e}"))
}

/// Holt den aktuell verteilten Gesamt-Katalog (GET /api/katalog). Braucht
/// nur das Geräte-Zertifikat (mTLS), kein Admin-Token – wir schicken es
/// trotzdem mit, schadet nicht. Wird gebraucht, um Vorschläge gegen den
/// Ist-Stand zu vergleichen (Diff) und um beim Bearbeiten/Übernehmen den
/// Katalog im Client zu ändern und als Ganzes wieder hochzuladen.
#[tauri::command]
async fn admin_katalog_holen(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    admin_get(&adresse, &ausweis_pem, &ca_pem, &token, "/api/katalog").await
}

/// Gemeinsamer POST ohne Body für die Vorschlags-Aktionen.
async fn admin_post(adresse: &str, ausweis_pem: &str, ca_pem: &str, token: &str, pfad: &str) -> Result<(), String> {
    let client = client_mit_ausweis(ausweis_pem, ca_pem)?;
    let url = format!("{}{}", basis_url(adresse), pfad);
    let r = client
        .post(&url)
        .header("x-admin-token", token)
        .send()
        .await
        .map_err(|e| format!("Senden fehlgeschlagen: {}", fehler_kette(&e)))?;
    if r.status().as_u16() == 401 {
        return Err("Sitzung abgelaufen – bitte neu anmelden.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}.", r.status()));
    }
    Ok(())
}

#[tauri::command]
async fn admin_vorschlag_freigeben(adresse: String, ausweis_pem: String, ca_pem: String, token: String, vorschlag_id: String) -> Result<(), String> {
    admin_post(&adresse, &ausweis_pem, &ca_pem, &token, &format!("/api/admin/vorschlaege/{vorschlag_id}/freigeben")).await
}

#[tauri::command]
async fn admin_vorschlag_verwerfen(adresse: String, ausweis_pem: String, ca_pem: String, token: String, vorschlag_id: String) -> Result<(), String> {
    admin_post(&adresse, &ausweis_pem, &ca_pem, &token, &format!("/api/admin/vorschlaege/{vorschlag_id}/verwerfen")).await
}

// --- Förderer-Kuratierung (Roadmap 8): verbundene Förderer + ihre Programme ---

#[tauri::command]
async fn admin_foerderer_verbunden(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    admin_get(&adresse, &ausweis_pem, &ca_pem, &token, "/api/admin/foerderer-verbunden").await
}

#[tauri::command]
async fn admin_foerderer_programme(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    admin_get(&adresse, &ausweis_pem, &ca_pem, &token, "/api/admin/foerderer-programme").await
}

/// Ein Förderer-Programm freigeben (in den Katalog übernehmen bzw. bei
/// Zurückziehen entfernen).
#[tauri::command]
async fn admin_foerderer_programm_freigeben(
    adresse: String, ausweis_pem: String, ca_pem: String, token: String,
    foerderer_id: i64, programm_id: String,
) -> Result<(), String> {
    admin_post(
        &adresse, &ausweis_pem, &ca_pem, &token,
        &format!("/api/admin/foerderer-programme/{foerderer_id}/{programm_id}/freigeben"),
    )
    .await
}

/// Stellt eine Förderer-Einladung aus: fragt am Server einen Einmal-Token an
/// und speichert ein Einladungs-Paket (.a3keinladung) zum Weitergeben. Das
/// Paket führt die Server-Adressen und die Server-Trust-CA (die der Admin schon
/// hat) mit – analog zur Team-Einladung.
#[tauri::command]
async fn admin_foerderer_einladen(
    app: tauri::AppHandle,
    adresse: String, ausweis_pem: String, ca_pem: String, token: String,
    enroll_url: String, foerderer_name: String,
) -> Result<serde_json::Value, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/admin/foerderer-einladung", basis_url(&adresse));
    let r = client
        .post(&url)
        .header("x-admin-token", &token)
        .json(&serde_json::json!({ "name": foerderer_name.trim() }))
        .send()
        .await
        .map_err(|e| format!("Einladung fehlgeschlagen: {}", fehler_kette(&e)))?;
    if r.status().as_u16() == 401 {
        return Err("Sitzung abgelaufen – bitte neu anmelden.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}.", r.status()));
    }
    let v: serde_json::Value = r.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    let einl_token = v.get("token").and_then(|x| x.as_str()).unwrap_or("");
    if einl_token.is_empty() {
        return Err("Kein Einladungs-Code erhalten.".into());
    }
    let ablauf = v.get("ablauf").and_then(|x| x.as_str()).unwrap_or("");

    // Einladungs-Paket bauen (ca_pem = Server-Trust-CA, die der Förderer zum
    // Prüfen des Servers braucht – die hat der Admin bereits).
    let paket = serde_json::json!({
        "typ": "antrag3000-foerderer-einladung",
        "version": 1,
        "enroll_url": enroll_url.trim(),
        "sync_adresse": adresse.trim(),
        "token": einl_token,
        "ablauf": ablauf,
        "ca_pem": ca_pem,
        "name": foerderer_name.trim(),
    });

    let sicher: String = foerderer_name
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect::<String>()
        .chars()
        .take(40)
        .collect();
    let vorschlag = if sicher.is_empty() { "foerderer".to_string() } else { sicher };
    let datei = app
        .dialog()
        .file()
        .set_file_name(&format!("{vorschlag}.a3keinladung"))
        .add_filter("Förderer-Einladung", &["a3keinladung"])
        .blocking_save_file();
    let Some(fp) = datei else {
        return Ok(serde_json::json!({ "gespeichert": false }));
    };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    std::fs::write(&pfad, serde_json::to_string_pretty(&paket).unwrap_or_default())
        .map_err(|e| format!("Einladung nicht speicherbar: {e}"))?;
    Ok(serde_json::json!({
        "gespeichert": true,
        "pfad": pfad.to_string_lossy(),
        "ablauf": ablauf,
    }))
}

/// Gründungs-Code für EIN neues Team erzeugen. Der Server zeigt ihn nur in
/// dieser einen Antwort. -> { code, ablauf } (ablauf in Weltzeit)
#[tauri::command]
async fn admin_gruendungs_code(
    adresse: String, ausweis_pem: String, ca_pem: String, token: String, name: String,
) -> Result<serde_json::Value, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/admin/gruendungs-code", basis_url(&adresse));
    let r = client
        .post(&url)
        .header("x-admin-token", &token)
        .json(&serde_json::json!({ "name": name.trim() }))
        .send()
        .await
        .map_err(|e| format!("Code nicht erstellt: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        401 => return Err("Sitzung abgelaufen – bitte neu anmelden.".into()),
        404 => return Err("Dieser Server kennt noch keine Teamcodes.".into()),
        429 => return Err("Zu viele Anfragen – einen Moment warten.".into()),
        s if !(200..300).contains(&s) => return Err(format!("Server antwortete mit {s}.")),
        _ => {}
    }
    let v: serde_json::Value = r.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    let feld = |f: &str| v.get(f).and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(str::to_string);
    match (feld("code"), feld("ablauf")) {
        (Some(code), Some(ablauf)) => Ok(serde_json::json!({ "code": code, "ablauf": ablauf })),
        _ => Err("Keinen Teamcode erhalten.".into()),
    }
}

/// Fehlertext für die Teamcode-Liste. 404/405: Der Server ist älter als diese
/// App und kann Codes nur erstellen.
fn teamcode_fehler(status: u16) -> Option<String> {
    match status {
        200..=299 => None,
        401 => Some("Sitzung abgelaufen – bitte neu anmelden.".into()),
        404 | 405 => Some("Dieser Server kann Teamcodes noch nicht auflisten oder zurückziehen. Dafür braucht er ein Update. Erstellen geht trotzdem.".into()),
        409 => Some("Der Code ist nicht mehr offen. Er wurde inzwischen eingelöst, zurückgezogen oder ist abgelaufen.".into()),
        s => Some(format!("Server antwortete mit {s}.")),
    }
}

/// Alle Teamcodes mit ihrem Stand (ohne die Codes selbst).
#[tauri::command]
async fn admin_teamcodes(adresse: String, ausweis_pem: String, ca_pem: String, token: String) -> Result<String, String> {
    let r = client_mit_ausweis(&ausweis_pem, &ca_pem)?
        .get(format!("{}/api/admin/gruendungs-code", basis_url(&adresse)))
        .header("x-admin-token", &token)
        .send()
        .await
        .map_err(|e| format!("Abruf fehlgeschlagen: {}", fehler_kette(&e)))?;
    if let Some(f) = teamcode_fehler(r.status().as_u16()) {
        return Err(f);
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Offenen Teamcode zurückziehen. `kennung` ist der Prüfwert aus der Liste.
#[tauri::command]
async fn admin_teamcode_zurueckziehen(
    adresse: String, ausweis_pem: String, ca_pem: String, token: String, kennung: String,
) -> Result<(), String> {
    // Die Kennung wird Teil der Adresse: nur Hex-Zeichen durchlassen.
    if kennung.is_empty() || !kennung.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Ungültige Kennung.".into());
    }
    let r = client_mit_ausweis(&ausweis_pem, &ca_pem)?
        .delete(format!("{}/api/admin/gruendungs-code/{kennung}", basis_url(&adresse)))
        .header("x-admin-token", &token)
        .send()
        .await
        .map_err(|e| format!("Zurückziehen fehlgeschlagen: {}", fehler_kette(&e)))?;
    teamcode_fehler(r.status().as_u16()).map_or(Ok(()), Err)
}

/// Setzt den Status einer Meldung (offen/erledigt/verworfen).
#[tauri::command]
async fn admin_meldung_status(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    token: String,
    meldung_id: String,
    status: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/admin/meldungen/{}", basis_url(&adresse), meldung_id);
    let r = client
        .put(&url)
        .header("x-admin-token", &token)
        .json(&serde_json::json!({ "status": status }))
        .send()
        .await
        .map_err(|e| format!("Senden fehlgeschlagen: {}", fehler_kette(&e)))?;
    if r.status().as_u16() == 401 {
        return Err("Sitzung abgelaufen – bitte neu anmelden.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}.", r.status()));
    }
    Ok(())
}

/// Entfernt einen geteilten Förderer (Admin darf jeden Eintrag löschen).
#[tauri::command]
async fn admin_foerderer_loeschen(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    token: String,
    foerderer_id: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/admin/foerderer/{}", basis_url(&adresse), foerderer_id);
    let r = client
        .delete(&url)
        .header("x-admin-token", &token)
        .send()
        .await
        .map_err(|e| format!("Löschen fehlgeschlagen: {}", fehler_kette(&e)))?;
    if r.status().as_u16() == 401 {
        return Err("Sitzung abgelaufen – bitte neu anmelden.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}.", r.status()));
    }
    Ok(())
}

/// Lädt einen neuen Gesamt-Katalog hoch (PUT /api/admin/katalog).
#[tauri::command]
async fn admin_katalog_hochladen(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    token: String,
    katalog_json: String,
) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/admin/katalog", basis_url(&adresse));
    let r = client
        .put(&url)
        .header("x-admin-token", &token)
        .header("content-type", "application/json")
        .body(katalog_json)
        .send()
        .await
        .map_err(|e| format!("Hochladen fehlgeschlagen: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        401 => return Err("Sitzung abgelaufen – bitte neu anmelden.".into()),
        400 => return Err("Der Katalog ist ungültig (Schema/Felder prüfen).".into()),
        413 => return Err("Der Katalog ist zu groß.".into()),
        s if !(200..300).contains(&s) => return Err(format!("Server antwortete mit {s}.")),
        _ => {}
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Stellt sicher, dass das volle Förderer-Logo auf dem Server liegt – lädt es
/// aber NUR hoch, wenn dort noch keins ODER ein anderer Inhalt liegt. Dazu
/// fragt die App zuerst den SHA-256 des gespeicherten Logos ab (winzige
/// Antwort) und vergleicht ihn mit dem lokal berechneten. So wird dasselbe,
/// unveränderte Logo NICHT doppelt hochgeladen – auch von einem anderen
/// Rechner aus (der Server ist die gemeinsame Wahrheit). logo_id ist ein Slug
/// (URL-sicher), daher ohne Kodierung direkt in den Pfad.
/// Rückgabe: "unveraendert" oder "hochgeladen".
#[tauri::command]
async fn admin_logo_sicherstellen(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    token: String,
    logo_id: String,
    daten_url: String,
) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    // Lokalen Prüf-Wert bilden (gleiches Verfahren wie der Server: SHA-256 über
    // die Data-URL, Hex, klein geschrieben).
    let lokal: String = Sha256::digest(daten_url.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();

    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;

    // 1) Server nach dem Hash des vorhandenen Logos fragen (mTLS-Team-Route).
    let hash_url = format!("{}/api/logos/{}/hash", basis_url(&adresse), logo_id);
    let r = client
        .get(&hash_url)
        .send()
        .await
        .map_err(|e| format!("Hash-Abfrage fehlgeschlagen: {}", fehler_kette(&e)))?;
    if r.status().as_u16() == 200 {
        let server_hash = r.text().await.unwrap_or_default();
        if server_hash.trim() == lokal {
            // Identisches Logo liegt schon auf dem Server -> nichts tun.
            return Ok("unveraendert".into());
        }
    }

    // 2) Neu oder geändert -> hochladen (PUT /api/admin/logos/{id}).
    let url = format!("{}/api/admin/logos/{}", basis_url(&adresse), logo_id);
    let r = client
        .put(&url)
        .header("x-admin-token", &token)
        .header("content-type", "text/plain")
        .body(daten_url)
        .send()
        .await
        .map_err(|e| format!("Logo-Upload fehlgeschlagen: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        401 => Err("Sitzung abgelaufen – bitte neu anmelden.".into()),
        400 => Err("Logo ungültig (nur Bilder).".into()),
        413 => Err("Logo ist zu groß.".into()),
        s if !(200..300).contains(&s) => Err(format!("Server antwortete mit {s}.")),
        _ => Ok("hochgeladen".into()),
    }
}

// ============================================================
// Förderer-Aktivierung (Signatur-Herkunft) – Ausstellen.
//
// Die Admin-App führt eine EIGENE "Förderer-CA" (getrennt von der Team-CA).
// Damit stellt sie pro Förderer eine Aktivierungs-Datei aus: Schlüsselpaar +
// ein von der Förderer-CA signiertes Zertifikat (CN = Förderername). Die
// Förderer-App signiert damit später ihre Exporte -> jede Förderung ist
// fälschungssicher diesem Förderer zuordenbar.
//
// Der CA-Privatschlüssel bleibt in einer Datei (vom Admin sicher verwahrt) und
// verlässt den Rust-Teil NIE Richtung Weboberfläche; die App merkt sich nur
// den PFAD zur CA-Datei (im Konfig-Ordner).
// ============================================================

#[derive(Serialize, Deserialize)]
struct FoerdererCa {
    #[serde(default)]
    typ: String,
    cert_pem: String,
    key_pem: String,
}

fn epoch_sekunden() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Kleine Merk-Datei: speichert NUR den Pfad zur Förderer-CA-Datei.
fn ca_merk_datei(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Konfig-Ordner nicht ermittelbar: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Konfig-Ordner nicht anlegbar: {e}"))?;
    Ok(dir.join("foerderer_ca_pfad.txt"))
}

/// Datei im Konfig-Ordner, in der die Förderer-CA als INHALT gemerkt wird
/// (Zertifikat + Schlüssel). So bleibt die CA immer verfügbar – auch wenn die
/// vom Nutzer gewählte Original-Datei später verschoben oder gelöscht wird.
/// Enthält den geheimen CA-Schlüssel; liegt nur lokal im App-Ordner DIESES
/// Rechners (gleiche Maschine/gleicher Nutzer wie die Original-Datei).
fn ca_inhalt_datei(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Konfig-Ordner nicht ermittelbar: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Konfig-Ordner nicht anlegbar: {e}"))?;
    Ok(dir.join("foerderer_ca.json"))
}

/// Merkt die CA (Inhalt) im Konfig-Ordner.
fn ca_inhalt_speichern(app: &tauri::AppHandle, ca: &FoerdererCa) -> Result<(), String> {
    let s = serde_json::to_string_pretty(ca).map_err(|e| format!("CA nicht serialisierbar: {e}"))?;
    std::fs::write(ca_inhalt_datei(app)?, s).map_err(|e| format!("CA nicht merkbar: {e}"))
}

/// Liest die gemerkte Förderer-CA. Bevorzugt die im Programm gemerkte CA
/// (Inhalt im Konfig-Ordner); findet sich dort nichts, wird EINMALIG der alte
/// Stand (nur Pfad-Merkdatei) übernommen und danach als Inhalt gemerkt.
fn ca_laden(app: &tauri::AppHandle) -> Result<FoerdererCa, String> {
    // 1) Bevorzugt: im Programm gemerkte CA (Inhalt).
    if let Ok(roh) = std::fs::read_to_string(ca_inhalt_datei(app)?) {
        if let Ok(ca) = serde_json::from_str::<FoerdererCa>(&roh) {
            if !ca.cert_pem.is_empty() && !ca.key_pem.is_empty() {
                return Ok(ca);
            }
        }
    }
    // 2) Übergang vom alten Stand: alte Merk-Datei enthielt nur den PFAD.
    let merk = ca_merk_datei(app)?;
    let pfad = std::fs::read_to_string(&merk)
        .map_err(|_| "Es ist noch keine Förderer-CA hinterlegt.".to_string())?;
    let pfad = pfad.trim();
    if pfad.is_empty() {
        return Err("Es ist noch keine Förderer-CA hinterlegt.".into());
    }
    let roh = std::fs::read_to_string(pfad).map_err(|e| format!("CA-Datei nicht lesbar: {e}"))?;
    let ca: FoerdererCa = serde_json::from_str(&roh).map_err(|e| format!("CA-Datei ungültig: {e}"))?;
    if ca.cert_pem.is_empty() || ca.key_pem.is_empty() {
        return Err("CA-Datei unvollständig.".into());
    }
    let _ = ca_inhalt_speichern(app, &ca); // ab jetzt als Inhalt gemerkt
    Ok(ca)
}

/// Erstellt eine neue Förderer-CA und speichert sie über einen Dialog.
#[tauri::command]
fn foerderer_ca_erstellen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let key = rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?;
    let mut p = rcgen::CertificateParams::new(Vec::<String>::new())
        .map_err(|e| format!("CA-Parameter fehlerhaft: {e}"))?;
    p.distinguished_name
        .push(rcgen::DnType::OrganizationName, "Antrag 3000 Team");
    p.distinguished_name
        .push(rcgen::DnType::CommonName, "Antrag 3000 Förderer-CA");
    p.is_ca = rcgen::IsCa::Ca(rcgen::BasicConstraints::Constrained(0));
    p.key_usages = vec![
        rcgen::KeyUsagePurpose::KeyCertSign,
        rcgen::KeyUsagePurpose::CrlSign,
    ];
    p.not_before = rcgen::date_time_ymd(2024, 1, 1);
    p.not_after = rcgen::date_time_ymd(2035, 1, 1);
    let cert = p.self_signed(&key).map_err(|e| format!("CA nicht signierbar: {e}"))?;
    let ca = FoerdererCa {
        typ: "antrag3000-foerderer-ca".into(),
        cert_pem: cert.pem(),
        key_pem: key.serialize_pem(),
    };
    let inhalt =
        serde_json::to_string_pretty(&ca).map_err(|e| format!("CA nicht serialisierbar: {e}"))?;

    let datei = app
        .dialog()
        .file()
        .set_file_name("antrag3000-foerderer-ca.json")
        .add_filter("Förderer-CA", &["json"])
        .blocking_save_file();
    let Some(fp) = datei else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    std::fs::write(&pfad, inhalt).map_err(|e| format!("CA nicht speicherbar: {e}"))?;
    // Im Programm merken (Inhalt) – bleibt erhalten, auch wenn die eben
    // gespeicherte Datei später verschoben/gelöscht wird.
    ca_inhalt_speichern(&app, &ca)?;
    let s = pfad.to_string_lossy().to_string();
    let _ = std::fs::write(ca_merk_datei(&app)?, &s);
    Ok(Some(s))
}

/// Wählt eine bestehende Förderer-CA-Datei und merkt sie (Inhalt).
#[tauri::command]
fn foerderer_ca_waehlen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let datei = app
        .dialog()
        .file()
        .add_filter("Förderer-CA", &["json"])
        .blocking_pick_file();
    let Some(fp) = datei else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    let roh = std::fs::read_to_string(&pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    let ca: FoerdererCa =
        serde_json::from_str(&roh).map_err(|e| format!("Keine gültige CA-Datei: {e}"))?;
    if ca.cert_pem.is_empty() || ca.key_pem.is_empty() {
        return Err("CA-Datei unvollständig.".into());
    }
    // Im Programm merken (Inhalt), nicht nur den Pfad.
    ca_inhalt_speichern(&app, &ca)?;
    let s = pfad.to_string_lossy().to_string();
    let _ = std::fs::write(ca_merk_datei(&app)?, &s);
    Ok(Some(s))
}

/// Status der gemerkten Förderer-CA: "" = keine hinterlegt, sonst ein
/// nicht-leerer Hinweis. Die CA wird im Programm als Inhalt gemerkt, ist also
/// unabhängig davon verfügbar, ob die Original-Datei noch am selben Ort liegt.
#[tauri::command]
fn foerderer_ca_pfad(app: tauri::AppHandle) -> String {
    if ca_laden(&app).is_ok() {
        "gemerkt".into()
    } else {
        String::new()
    }
}

/// Stellt eine Aktivierungs-Datei für einen Förderer aus (von der Förderer-CA
/// signiertes Zertifikat + Schlüsselpaar).
#[tauri::command]
fn foerderer_aktivierung_erstellen(
    app: tauri::AppHandle,
    foerderer_name: String,
) -> Result<Option<String>, String> {
    let name = foerderer_name.trim().to_string();
    if name.is_empty() {
        return Err("Bitte einen Förderer-Namen angeben.".into());
    }
    let ca = ca_laden(&app)?;

    let ca_key =
        rcgen::KeyPair::from_pem(&ca.key_pem).map_err(|e| format!("CA-Schlüssel unlesbar: {e}"))?;
    let ca_cert = rcgen::CertificateParams::from_ca_cert_pem(&ca.cert_pem)
        .map_err(|e| format!("CA-Zertifikat unlesbar: {e}"))?
        .self_signed(&ca_key)
        .map_err(|e| format!("CA nicht rekonstruierbar: {e}"))?;

    let f_key = rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?;
    let mut p = rcgen::CertificateParams::new(Vec::<String>::new())
        .map_err(|e| format!("Parameter fehlerhaft: {e}"))?;
    p.distinguished_name
        .push(rcgen::DnType::OrganizationName, "Antrag 3000 Förderer");
    p.distinguished_name
        .push(rcgen::DnType::CommonName, name.as_str());
    p.is_ca = rcgen::IsCa::NoCa;
    p.key_usages = vec![rcgen::KeyUsagePurpose::DigitalSignature];
    // Nur zum Anmelden (mTLS-Client) – nicht als Server-Zertifikat nutzbar.
    p.extended_key_usages = vec![rcgen::ExtendedKeyUsagePurpose::ClientAuth];
    p.not_before = rcgen::date_time_ymd(2024, 1, 1);
    p.not_after = rcgen::date_time_ymd(2035, 1, 1);
    let f_cert = p
        .signed_by(&f_key, &ca_cert, &ca_key)
        .map_err(|e| format!("Zertifikat nicht signierbar: {e}"))?;

    let paket = serde_json::json!({
        "typ": "antrag3000-foerderer-aktivierung",
        "version": 1,
        "foerderer_name": name,
        "ausgestellt_am": epoch_sekunden(),
        "foerderer_key_pem": f_key.serialize_pem(),
        "foerderer_cert_pem": f_cert.pem(),
        "ca_cert_pem": ca.cert_pem,
    });
    let inhalt =
        serde_json::to_string_pretty(&paket).map_err(|e| format!("Nicht serialisierbar: {e}"))?;

    let sicher: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '_' })
        .collect();
    let vorschlag = format!("antrag3000-aktivierung-{sicher}.json");
    let datei = app
        .dialog()
        .file()
        .set_file_name(&vorschlag)
        .add_filter("Förderer-Aktivierung", &["json"])
        .blocking_save_file();
    let Some(fp) = datei else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    std::fs::write(&pfad, inhalt).map_err(|e| format!("Datei nicht speicherbar: {e}"))?;
    Ok(Some(pfad.to_string_lossy().to_string()))
}

// --- Förderer-Export prüfen (Signatur-Herkunft, Import) ---

#[derive(Serialize)]
struct PruefErgebnis {
    signiert: bool,
    signatur_gueltig: bool,
    ca_ok: bool,
    foerderer_name: String,
    hinweis: String,
    nutzlast: serde_json::Value,
    /// SHA-256 des Foerderer-Zertifikats (Hex, mit Doppelpunkten). Dient als
    /// stabiler Herkunfts-„Fingerabdruck", der an uebernommene Katalog-Eintraege
    /// geschrieben wird. Leer, wenn nicht signiert/kein Zertifikat.
    zertifikat_fingerabdruck: String,
}

/// Bildet den SHA-256-Fingerabdruck ueber die DER-Bytes des Zertifikats
/// (Hex, gross, Doppelpunkt-getrennt – wie in Browsern/Tools ueblich).
fn zert_fingerabdruck(cert_pem: &str) -> String {
    use sha2::{Digest, Sha256};
    let Some(der) = cert_der_aus_pem(cert_pem) else {
        return String::new();
    };
    Sha256::digest(&der)
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(":")
}

fn cert_der_aus_pem(pem: &str) -> Option<Vec<u8>> {
    x509_parser::pem::parse_x509_pem(pem.as_bytes())
        .ok()
        .map(|(_, p)| p.contents)
}

/// Prüft die ECDSA-Signatur über die Nutzlast mit dem Pubkey aus dem Zertifikat.
fn signatur_ok(cert_pem: &str, payload: &[u8], sig_der: &[u8]) -> bool {
    use p256::ecdsa::signature::Verifier;
    let Some(der) = cert_der_aus_pem(cert_pem) else { return false };
    let Ok((_, cert)) = x509_parser::parse_x509_certificate(&der) else { return false };
    let point = cert.public_key().subject_public_key.data.as_ref();
    let Ok(vk) = p256::ecdsa::VerifyingKey::from_sec1_bytes(point) else { return false };
    let Ok(sig) = p256::ecdsa::Signature::from_der(sig_der) else { return false };
    vk.verify(payload, &sig).is_ok()
}

/// Prüft, ob das Förderer-Zertifikat von UNSERER hinterlegten Förderer-CA signiert ist.
fn kette_ok(app: &tauri::AppHandle, cert_pem: &str) -> bool {
    let Ok(ca) = ca_laden(app) else { return false };
    let (Some(ca_der), Some(f_der)) =
        (cert_der_aus_pem(&ca.cert_pem), cert_der_aus_pem(cert_pem))
    else {
        return false;
    };
    let Ok((_, ca_cert)) = x509_parser::parse_x509_certificate(&ca_der) else { return false };
    let Ok((_, f_cert)) = x509_parser::parse_x509_certificate(&f_der) else { return false };
    f_cert.verify_signature(Some(ca_cert.public_key())).is_ok()
}

/// Wählt einen Förderer-Export, prüft Signatur + Herkunft und gibt das Ergebnis
/// samt (dekodierter) Nutzlast zurück.
#[tauri::command]
fn export_pruefen(app: tauri::AppHandle) -> Result<Option<PruefErgebnis>, String> {
    use base64::Engine as _;
    let datei = app
        .dialog()
        .file()
        .add_filter("Förderer-Export", &["json"])
        .blocking_pick_file();
    let Some(fp) = datei else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    let roh = std::fs::read_to_string(&pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    let v: serde_json::Value =
        serde_json::from_str(&roh).map_err(|e| format!("Keine gültige Export-Datei: {e}"))?;
    if v.get("typ").and_then(|x| x.as_str()) != Some("antrag3000-foerderer-export") {
        return Err("Das ist keine Förderer-Export-Datei.".into());
    }
    let version = v.get("version").and_then(|x| x.as_u64()).unwrap_or(1);
    if version < 2 {
        let nutzlast = v.get("nutzlast").cloned().unwrap_or(serde_json::Value::Null);
        return Ok(Some(PruefErgebnis {
            signiert: false,
            signatur_gueltig: false,
            ca_ok: false,
            foerderer_name: String::new(),
            hinweis: "Diese Export-Datei ist NICHT signiert (die Förderer-App war nicht aktiviert). Herkunft nicht überprüfbar.".into(),
            nutzlast,
            zertifikat_fingerabdruck: String::new(),
        }));
    }
    let sig = v.get("signatur").ok_or("Signatur fehlt.")?;
    let wert_b64 = sig.get("wert").and_then(|x| x.as_str()).ok_or("Signaturwert fehlt.")?;
    let cert_pem = sig
        .get("foerderer_cert_pem")
        .and_then(|x| x.as_str())
        .ok_or("Förderer-Zertifikat fehlt.")?;
    let foerderer_name = sig
        .get("foerderer_name")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let payload_b64 = v
        .get("nutzlast_b64")
        .and_then(|x| x.as_str())
        .ok_or("Nutzlast fehlt.")?;
    let payload = base64::engine::general_purpose::STANDARD
        .decode(payload_b64)
        .map_err(|e| format!("Nutzlast unlesbar: {e}"))?;
    let nutzlast: serde_json::Value =
        serde_json::from_slice(&payload).map_err(|e| format!("Nutzlast ungültig: {e}"))?;
    let sig_der = base64::engine::general_purpose::STANDARD
        .decode(wert_b64)
        .map_err(|e| format!("Signatur unlesbar: {e}"))?;

    let signatur_gueltig = signatur_ok(cert_pem, &payload, &sig_der);
    let ca_ok = kette_ok(&app, cert_pem);
    let hinweis = if signatur_gueltig && ca_ok {
        format!("Echt: signiert von „{foerderer_name}\" und von Ihrer Förderer-CA bestätigt.")
    } else if signatur_gueltig {
        "Signatur passt zum Zertifikat, aber das Zertifikat stammt NICHT von Ihrer hinterlegten Förderer-CA (oder es ist keine CA hinterlegt). Herkunft nicht bestätigt.".into()
    } else {
        "WARNUNG: Signatur UNGÜLTIG – die Datei wurde evtl. verändert. Nicht übernehmen.".into()
    };
    let zertifikat_fingerabdruck = zert_fingerabdruck(cert_pem);
    Ok(Some(PruefErgebnis {
        signiert: true,
        signatur_gueltig,
        ca_ok,
        foerderer_name,
        hinweis,
        nutzlast,
        zertifikat_fingerabdruck,
    }))
}

// --- Signiertes Selbstupdate (wie die Nutzer-App) ---

/// Prüft den Updater-Endpoint. Rückgabe: neue Version, oder None wenn aktuell.
#[tauri::command]
async fn nach_update_suchen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let upd = app.updater().map_err(|e| e.to_string())?;
    match upd.check().await.map_err(|e| e.to_string())? {
        Some(u) => Ok(Some(u.version)),
        None => Ok(None),
    }
}

/// Lädt das (minisign-verifizierte) Update, installiert es und startet neu.
#[tauri::command]
async fn update_installieren(app: tauri::AppHandle) -> Result<(), String> {
    let upd = app.updater().map_err(|e| e.to_string())?;
    if let Some(u) = upd.check().await.map_err(|e| e.to_string())? {
        u.download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        app.restart();
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // Früher Getipptes, das sich das Fenster im Klartext gemerkt hat, löschen.
        .plugin(formularspeicher::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            paket_waehlen,
            paket_laden,
            pfad_merken,
            pfad_gemerkt,
            pfad_vergessen,
            katalog_waehlen,
            admin_anmelden,
            admin_meldungen,
            admin_foerderer,
            admin_vorschlaege,
            admin_katalog_holen,
            webseite_oeffnen,
            admin_meldung_status,
            admin_foerderer_loeschen,
            admin_vorschlag_freigeben,
            admin_vorschlag_verwerfen,
            // Förderer-Kuratierung (Roadmap 8).
            admin_foerderer_verbunden,
            admin_foerderer_programme,
            admin_foerderer_programm_freigeben,
            admin_foerderer_einladen,
            admin_gruendungs_code,
            admin_teamcodes,
            admin_teamcode_zurueckziehen,
            admin_katalog_hochladen,
            admin_logo_sicherstellen,
            foerderer_ca_erstellen,
            foerderer_ca_waehlen,
            foerderer_ca_pfad,
            foerderer_aktivierung_erstellen,
            export_pruefen,
            nach_update_suchen,
            update_installieren,
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der Admin-App");
}
