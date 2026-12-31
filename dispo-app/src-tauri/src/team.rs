// ============================================================
// Dispo 3000 – Verbindung zum Team-Server (D3)
// ============================================================
//
// WAS: Die einzigen Wege, auf denen Dispo ins Netz geht:
//   - Team gründen / Einladung annehmen: holt einen Geräte-Ausweis.
//   - Gerät einladen: fragt einen Einmal-Code an und speichert ihn als Datei.
//   - Ausweis erneuern: Ausweise gelten nur 90 Tage (geklaute verfallen).
//   - Plan teilen / abfragen / zurückziehen: das Stufe-3-Paket.
//
// WARUM in Rust: Laut CLAUDE.md macht Rust die verschlüsselte Verbindung
// (mTLS = beide Seiten zeigen ein Zertifikat). Das Fenster selbst darf gar
// nicht ins Netz. Der Ausweis (privater Schlüssel + Zertifikat) liegt im
// Tresor und kommt nur für den einzelnen Aufruf hierher.
//
// WAS gesendet wird, entscheidet NICHT diese Datei: Das Plan-Paket baut
// stufen.js nach der Positivliste, und der Server prüft es ein zweites Mal.
// Hier wird nur geprüft, dass es überhaupt ein Stufe-3-Paket ist.
//
// Vorbild ist src-tauri/src/sync.rs von Antrag 3000 (gleiche Bibliotheken,
// gleicher Server). Unterschied: Dispo meldet sich als App „dispo“ an und
// vertraut auf der Team-Seite NUR der fest eingebauten Server-Wurzel.

use crate::teamschluessel;
use serde::{Deserialize, Serialize};

/// Wurzel-Zertifikat, mit dem sich der Team-Server (team.antrag3000.de:8443)
/// ausweist. Öffentlich, kein Geheimnis. Fest eingebaut, damit Dispo NUR
/// unserem Server vertraut – kein anderes Zertifikat (auch keins, das ein
/// Virenschutz unterschiebt) wird auf der Team-Seite akzeptiert.
const SERVER_WURZEL: &str = include_str!("../server-wurzel.txt");

/// Das erste PEM-Zertifikat aus einem Text (Kommentare drumherum erlaubt).
fn erstes_zertifikat(text: &str) -> Option<String> {
    // Nur ganze Zeilen zählen: Die Anleitung in server-wurzel.txt erwähnt die
    // Markierungen mitten im Satz – das ist kein Zertifikat.
    let mut block: Option<Vec<&str>> = None;
    for zeile in text.lines().map(str::trim) {
        match block.as_mut() {
            None if zeile == "-----BEGIN CERTIFICATE-----" => block = Some(vec![zeile]),
            None => {}
            Some(b) => {
                b.push(zeile);
                if zeile == "-----END CERTIFICATE-----" {
                    return Some(b.join("\n") + "\n");
                }
            }
        }
    }
    None
}

/// Server-Wurzel: aus dem Zugang (selbst betriebener Server, kam mit der
/// Einladung) oder die eingebaute.
fn wurzel(ca_pem: &str) -> Result<String, String> {
    erstes_zertifikat(ca_pem)
        .or_else(|| erstes_zertifikat(SERVER_WURZEL))
        .ok_or_else(|| "In diesem Dispo fehlt das Server-Zertifikat (server-wurzel.txt). Ohne es kann Dispo den Team-Server nicht sicher erkennen.".to_string())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Zugang {
    pub adresse: String,
    pub geraet_name: String,
    /// Privater Schlüssel + Zertifikat. Gehört in den Tresor, nirgends sonst hin.
    pub ausweis_pem: String,
    pub ca_pem: String,
}

// ---- Adressen ------------------------------------------------------------

/// Adresse -> Basis-URL. https Pflicht; http nur für den eigenen Rechner
/// (Probelauf mit einem lokalen Server).
fn basis_url(adresse: &str) -> Result<String, String> {
    let a = adresse.trim().trim_end_matches('/');
    if a.is_empty() {
        return Err("Es fehlt die Server-Adresse.".into());
    }
    let url = if a.contains("://") { a.to_string() } else { format!("https://{a}") };
    if let Some(rest) = url.strip_prefix("http://") {
        let host = rest.split(['/', ':']).next().unwrap_or("");
        if !matches!(host, "localhost" | "127.0.0.1") {
            return Err("Unverschlüsselte Adressen (http://) gehen nur für den eigenen Rechner.".into());
        }
    } else if !url.starts_with("https://") {
        return Err("Die Server-Adresse muss mit https:// beginnen.".into());
    }
    if url.contains('@') || url.contains('?') || url.contains('#') {
        return Err("Die Server-Adresse sieht ungewöhnlich aus.".into());
    }
    Ok(url)
}

/// Hängt die Ursachen an (reqwest versteckt den TLS-Grund in `source`).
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

// ---- Verbindungen ---------------------------------------------------------

/// Team-Seite (mTLS): eigener Ausweis + NUR die Server-Wurzel.
fn client_team(ausweis_pem: &str, ca_pem: &str) -> Result<reqwest::Client, String> {
    let id = reqwest::Identity::from_pem(ausweis_pem.as_bytes()).map_err(|e| format!("Geräte-Ausweis ungültig: {e}"))?;
    let root = reqwest::Certificate::from_pem(wurzel(ca_pem)?.as_bytes()).map_err(|e| format!("Server-Zertifikat ungültig: {e}"))?;
    reqwest::Client::builder()
        .identity(id)
        .add_root_certificate(root)
        .tls_built_in_root_certs(false)
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Verbindung nicht aufbaubar: {e}"))
}

/// Öffentliche Seite (Team gründen, Einladung annehmen): hier hat das Gerät
/// noch keinen Ausweis; der Server weist sich mit einem öffentlichen
/// Zertifikat (Let's Encrypt) aus.
fn client_oeffentlich() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Verbindung nicht aufbaubar: {e}"))
}

// ---- Ausweis holen --------------------------------------------------------

#[derive(Deserialize)]
struct AusweisAntwort {
    #[serde(default)]
    ausweis_pem: String,
    /// Ältere Server schicken das nicht mit -> leer.
    #[serde(default)]
    app: String,
}

/// Gemeinsamer Teil von „Team gründen“ und „Einladung annehmen“: Schlüssel
/// LOKAL erzeugen, nur den öffentlichen Teil senden, Ausweis zusammensetzen.
/// Prüfung VOR dem ersten Netz-Aufruf beim Verbinden. WARUM: Gründen und
/// Beitreten laufen über den öffentlichen Weg und klappen auch ohne die
/// Server-Wurzel. Ohne sie könnte Dispo danach aber nie teilen – das Team
/// wäre angelegt bzw. die Einladung verbraucht. Darum vorher abbrechen.
fn vorab_pruefen(geraet_name: &str, ca_pem: &str) -> Result<(), String> {
    if geraet_name.trim().is_empty() {
        return Err("Bitte gib diesem Gerät einen Namen (z. B. „Laptop Produktionsleitung“).".into());
    }
    let w = wurzel(ca_pem)?;
    // Erst beim Bauen des Clients wird das Zertifikat wirklich gelesen.
    let kaputt = || "Das Server-Zertifikat in Dispo ist beschädigt (server-wurzel.txt). Bitte neu einfügen.".to_string();
    let cert = reqwest::Certificate::from_pem(w.as_bytes()).map_err(|_| kaputt())?;
    reqwest::Client::builder()
        .use_rustls_tls()
        .tls_built_in_root_certs(false)
        .add_root_certificate(cert)
        .build()
        .map_err(|_| kaputt())?;
    Ok(())
}

async fn ausweis_holen(url: String, mut body: serde_json::Value, geraet_name: &str, adresse: &str, ca_pem: &str) -> Result<Zugang, String> {
    vorab_pruefen(geraet_name, ca_pem)?;
    let name = geraet_name.trim();
    let key = rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?;
    body["pubkeyPem"] = key.public_key_pem().into();
    body["name"] = name.into();
    body["app"] = "dispo".into();
    let r = client_oeffentlich()?
        .post(&url)
        .header("content-type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    if !(200..300).contains(&status) {
        if url.ends_with(GRUENDEN_PFAD) {
            return Err(gruenden_fehler(status, &r.text().await.unwrap_or_default()));
        }
        return Err(match status {
            400 => "Der Server kennt Dispo noch nicht (zu alte Server-Version).".to_string(),
            401 => "Der Einladungs-Code ist ungültig.".to_string(),
            402 => "Für dieses Team ist kein aktives Abo hinterlegt.".to_string(),
            409 => "Diese Einladung wurde schon mit einem anderen Gerät eingelöst.".to_string(),
            410 => "Der Einladungs-Code ist abgelaufen.".to_string(),
            429 => "Zu viele Versuche – bitte kurz warten.".to_string(),
            503 => "Der Server kann gerade keine Ausweise ausstellen.".to_string(),
            s => format!("Der Server antwortete mit {s}."),
        });
    }
    let a: AusweisAntwort = r.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    zugang_bauen(a, &key.serialize_pem(), name, adresse, ca_pem)
}

/// Prüft die Antwort und setzt den Ausweis zusammen (eigene Funktion, damit
/// der Test ohne Netz auskommt).
fn zugang_bauen(a: AusweisAntwort, schluessel_pem: &str, name: &str, adresse: &str, ca_pem: &str) -> Result<Zugang, String> {
    if !a.ausweis_pem.contains("BEGIN CERTIFICATE") {
        return Err("Der Server hat keinen gültigen Ausweis geliefert.".into());
    }
    // Ein Server ohne App-Trennung hätte das Gerät still als Antrag-Gerät
    // angelegt. Dann lieber nicht speichern.
    if a.app != "dispo" {
        return Err("Der Server ist zu alt für Dispo (er trennt Antrag- und Dispo-Geräte noch nicht). Bitte erst den Server aktualisieren.".into());
    }
    Ok(Zugang {
        adresse: adresse.trim().to_string(),
        geraet_name: name.to_string(),
        ausweis_pem: format!("{schluessel_pem}{}", a.ausweis_pem),
        ca_pem: erstes_zertifikat(ca_pem).unwrap_or_default(),
    })
}

const GRUENDEN_PFAD: &str = "/api/team";

/// Warum das Gründen nicht ging. Der Server schickt einen Satz mit („Neue Teams
/// sind zurzeit nur auf Einladung möglich …“); den zeigt Dispo. Ältere Server
/// und die Wartungs-Antwort (JSON) schicken keinen – dann gilt ein eigener.
fn gruenden_fehler(status: u16, text: &str) -> String {
    let satz: String = text.trim().chars().filter(|c| !c.is_control()).take(200).collect();
    match status {
        401 | 409 | 410 | 429 | 503 if !satz.is_empty() && !satz.starts_with(['{', '<']) => satz,
        400 => "Der Server konnte die Anmeldung nicht verarbeiten.".into(),
        401 => "Der Gründungs-Code ist ungültig.".into(),
        409 => "Der Gründungs-Code wurde schon benutzt.".into(),
        410 => "Der Gründungs-Code ist abgelaufen.".into(),
        429 => "Zu viele Versuche – bitte kurz warten.".into(),
        503 => "Der Server kann gerade keine neuen Teams anlegen. Bitte versuch es später noch einmal.".into(),
        s => format!("Der Server antwortete mit {s}."),
    }
}

/// Neues Team gründen: dieses Gerät wird Eigentümer. Der Gründungs-Code kommt
/// vom Betreiber des Servers; ein Server, der keinen verlangt, übergeht ihn.
#[tauri::command]
pub async fn team_gruenden(team_url: String, sync_adresse: String, team_name: String, geraet_name: String, gruendungs_code: Option<String>) -> Result<Zugang, String> {
    basis_url(&sync_adresse)?;
    let url = format!("{}{GRUENDEN_PFAD}", basis_url(&team_url)?);
    let mut body = serde_json::json!({ "team_name": team_name.trim() });
    if let Some(code) = gruendungs_code.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
        body["gruendungsCode"] = code.into();
    }
    ausweis_holen(url, body, &geraet_name, &sync_adresse, "").await
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Einladung {
    #[serde(default)]
    pub typ: String,
    #[serde(default)]
    pub enroll_url: String,
    #[serde(default)]
    pub sync_adresse: String,
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub ablauf: String,
    #[serde(default)]
    pub ca_pem: String,
    /// Nur in Einladungen aus Dispo: Welcher Plan geteilt wird, damit alle
    /// Geräte am selben Plan arbeiten. Antrag 3000 überliest das Feld.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub plan_id: String,
}
/// Einladungen sind für Antrag und Dispo gleich (derselbe Server).
const EINLADUNG_TYP: &str = "antrag3000-einladung";

pub(crate) fn einladung_pruefen(roh: &str) -> Result<Einladung, String> {
    let e: Einladung = serde_json::from_str(roh).map_err(|_| "Das ist keine gültige Einladung.".to_string())?;
    if e.typ != EINLADUNG_TYP {
        return Err("Das ist keine Einladung für ein Team.".into());
    }
    if e.token.trim().is_empty() {
        return Err("In der Einladung fehlt der Code.".into());
    }
    basis_url(&e.enroll_url)?;
    basis_url(&e.sync_adresse)?;
    if !e.plan_id.is_empty() && !plan_id_ok(&e.plan_id) {
        return Err("Die Plan-Kennung in der Einladung ist ungültig.".into());
    }
    Ok(e)
}

/// Dateiendung der alten Klartext-Einladungen (dieselbe wie in Antrag 3000).
/// Dispo liest sie noch (Einladungen aus Antrag 3000), erstellt aber keine mehr.
const EINLADUNG_ENDUNG_ALT: &str = "a3keinladung";
/// Dateiendung der Dispo-Einladungen seit D3b: mit Code verschlossen, enthält
/// den Team-Schlüssel (teamschluessel.rs).
const EINLADUNG_ENDUNG: &str = "dispoeinladung";
/// Größer ist keine Einladung (Klartext oder verschlossen).
const EINLADUNG_MAX: u64 = 64 * 1024;

/// "Öffnen"-Fenster für eine Einladung. Liefert den Pfad oder None.
#[tauri::command]
pub async fn einladung_waehlen(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("Einladung öffnen")
        .add_filter("Team-Einladung", &[EINLADUNG_ENDUNG, EINLADUNG_ENDUNG_ALT])
        .blocking_pick_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    Ok(Some(fp.into_path().map_err(|e| format!("Datei ungültig: {e}"))?.display().to_string()))
}

/// "Speichern unter"-Fenster für eine neue Einladung. Liefert den Pfad oder None.
#[tauri::command]
pub async fn einladung_ziel_waehlen(app: tauri::AppHandle, geraet_name: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let sauber: String = geraet_name.chars().map(|c| if c.is_alphanumeric() || c == '-' { c } else { '_' }).take(40).collect();
    let gewaehlt = app
        .dialog()
        .file()
        .set_title("Einladung speichern")
        .set_file_name(format!("Einladung-{}.{EINLADUNG_ENDUNG}", if sauber.is_empty() { "Geraet".into() } else { sauber }))
        .add_filter("Team-Einladung", &[EINLADUNG_ENDUNG])
        .blocking_save_file();
    let Some(fp) = gewaehlt else { return Ok(None) };
    let mut ziel = fp.into_path().map_err(|e| format!("Speicherort ungültig: {e}"))?;
    if ziel.extension().and_then(|e| e.to_str()) != Some(EINLADUNG_ENDUNG) {
        ziel.set_extension(EINLADUNG_ENDUNG);
    }
    Ok(Some(ziel.display().to_string()))
}

fn einladung_bytes(pfad: &str) -> Result<Vec<u8>, String> {
    if std::fs::metadata(pfad).map(|m| m.len() > EINLADUNG_MAX).unwrap_or(false) {
        return Err("Die Datei ist zu groß für eine Einladung.".into());
    }
    std::fs::read(pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))
}

/// Ist die Einladung mit einem Code verschlossen (Dispo seit D3b)?
#[tauri::command]
pub fn einladung_ist_versiegelt(pfad: String) -> Result<bool, String> {
    Ok(teamschluessel::ist_versiegelt(&einladung_bytes(&pfad)?))
}

/// Alte Klartext-Einladung lesen (.a3keinladung, z. B. aus Antrag 3000).
#[tauri::command]
pub fn einladung_lesen(pfad: String) -> Result<Einladung, String> {
    let roh = einladung_bytes(&pfad)?;
    if teamschluessel::ist_versiegelt(&roh) {
        return Err("Diese Einladung ist mit einem Code verschlossen.".into());
    }
    einladung_pruefen(&String::from_utf8(roh).map_err(|_| "Das ist keine gültige Einladung.".to_string())?)
}

/// Verschlossene Einladung (.dispoeinladung) mit dem Code öffnen. Prüft
/// alles, was ohne Netz geht – eingelöst wird sie erst mit einladung_annehmen.
/// WARUM async + eigener Faden: Die Code-Rechnung (Argon2) dauert absichtlich
/// etwa eine Sekunde; das Fenster soll dabei nicht einfrieren.
#[tauri::command]
pub async fn einladung_entsiegeln(pfad: String, code: String) -> Result<teamschluessel::VersiegelteEinladung, String> {
    let roh = einladung_bytes(&pfad)?;
    tauri::async_runtime::spawn_blocking(move || teamschluessel::einladung_entsiegeln(&roh, &code))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

/// Einladung einlösen: dieses Gerät tritt dem Team bei.
#[tauri::command]
pub async fn einladung_annehmen(einladung: Einladung, geraet_name: String) -> Result<Zugang, String> {
    let e = einladung_pruefen(&serde_json::to_string(&einladung).map_err(|e| e.to_string())?)?;
    let url = format!("{}/api/enroll", basis_url(&e.enroll_url)?);
    let body = serde_json::json!({ "token": e.token.trim() });
    ausweis_holen(url, body, &geraet_name, &e.sync_adresse, &e.ca_pem).await
}

#[derive(Serialize, Debug)]
pub struct EinladungErgebnis {
    pub ablauf: String,
    /// Der Code, mit dem die Datei verschlossen ist. Die Oberfläche zeigt ihn
    /// EINMAL an und speichert ihn nirgends.
    pub code: String,
}

/// Ein weiteres Gerät einladen (nur der Eigentümer): Einmal-Zugang beim Server
/// holen und zusammen mit dem Team-Schlüssel als verschlossene Datei
/// speichern. Den Einmal-Zugang des Servers bekommt das Fenster nicht zu sehen.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn einladung_erstellen(
    zugang_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    enroll_url: String,
    geraet_name: String,
    plan_id: String,
    org_name: String,
    team_schluessel: teamschluessel::TeamSchluessel,
    ziel: String,
) -> Result<EinladungErgebnis, String> {
    let ziel = ziel.trim();
    if ziel.is_empty() {
        return Err("Es fehlt der Speicherort.".into());
    }
    if !plan_id_ok(&plan_id) {
        return Err("Die Plan-Kennung ist ungültig.".into());
    }
    basis_url(&enroll_url)?;
    // Alles prüfen, was scheitern kann, BEVOR der Server einen Einmal-Zugang
    // ausstellt – sonst wäre einer verbraucht, ohne dass eine Datei entsteht.
    teamschluessel::bytes_aus(&team_schluessel)?;
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/einladung", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(serde_json::json!({ "name": geraet_name.trim() }).to_string())
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        200..=299 => {}
        401 | 403 => return Err("Nur der Team-Eigentümer darf Geräte einladen.".into()),
        402 => return Err("Zum Einladen ist ein aktives Abo nötig.".into()),
        s => return Err(format!("Der Server antwortete mit {s}.")),
    }
    #[derive(Deserialize)]
    struct Ant {
        #[serde(default)]
        token: String,
        #[serde(default)]
        ablauf: String,
    }
    let a: Ant = r.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if a.token.trim().is_empty() {
        return Err("Der Server lieferte keinen Einladungs-Code.".into());
    }
    let paket = Einladung {
        typ: EINLADUNG_TYP.into(),
        enroll_url: enroll_url.trim().into(),
        sync_adresse: zugang_adresse.trim().into(),
        token: a.token,
        ablauf: a.ablauf.clone(),
        // Damit das neue Gerät denselben Server erkennt (wichtig bei selbst
        // betriebenen Servern; sonst gilt die eingebaute Wurzel).
        ca_pem: erstes_zertifikat(&ca_pem).unwrap_or_default(),
        plan_id,
    };
    let code = crate::uebergabe::code_erzeugen();
    let versiegelt = teamschluessel::VersiegelteEinladung { einladung: paket, org_name, team_schluessel };
    let bytes = tauri::async_runtime::spawn_blocking({
        let code = code.clone();
        move || teamschluessel::einladung_versiegeln(&versiegelt, &code)
    })
    .await
    .map_err(|e| format!("Interner Fehler: {e}"))??;
    std::fs::write(ziel, bytes).map_err(|e| format!("Einladung nicht speicherbar: {e}"))?;
    Ok(EinladungErgebnis { ablauf: a.ablauf, code })
}

/// Ausweis erneuern (vor Ablauf der 90 Tage): neuer Schlüssel, nur der
/// öffentliche Teil geht raus. Gibt den neuen Ausweis zurück.
#[tauri::command]
pub async fn ausweis_erneuern(zugang_adresse: String, ausweis_pem: String, ca_pem: String) -> Result<String, String> {
    let key = rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?;
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/ausweis/erneuern", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(serde_json::json!({ "pubkeyPem": key.public_key_pem() }).to_string())
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    if !r.status().is_success() {
        return Err(format!("Ausweis erneuern ging nicht (Server: {}).", r.status().as_u16()));
    }
    let a: AusweisAntwort = r.json().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if !a.ausweis_pem.contains("BEGIN CERTIFICATE") {
        return Err("Der Server hat keinen gültigen Ausweis geliefert.".into());
    }
    Ok(format!("{}{}", key.serialize_pem(), a.ausweis_pem))
}

// ---- Plan teilen ------------------------------------------------------------

/// Kennung eines Plans: wie auf dem Server.
pub(crate) fn plan_id_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Prüft das Paket grob (die genaue Prüfung macht der Server) und baut den
/// Text, der gesendet wird: Stufe 3 offen, Stufe 2 NUR als verschlossener
/// Block (base64). WARUM hier in Rust: Der Klartext von Stufe 2 kommt so nie
/// in die Nähe des Netzes – verschlossen wird unmittelbar vor dem Senden.
fn sendetext(paket_json: &str, basis_version: Option<i64>, block: &[u8]) -> Result<String, String> {
    use base64::Engine as _;
    let paket: serde_json::Value = serde_json::from_str(paket_json).map_err(|_| "Das Plan-Paket ist kaputt.".to_string())?;
    if paket.get("format").and_then(|v| v.as_str()) != Some("dispo-stufe3") {
        return Err("Nur das Stufe-3-Paket darf geteilt werden.".into());
    }
    if !teamschluessel::ist_block(block) {
        return Err("Interner Fehler: Der Team-Stand ist nicht verschlossen – nichts gesendet.".into());
    }
    let stufe2 = base64::engine::general_purpose::STANDARD.encode(block);
    Ok(serde_json::json!({ "inhalt": paket, "basis_version": basis_version, "stufe2": stufe2 }).to_string())
}

/// Stufe-2-Paket prüfen und verschließen. Nur das Paket aus stufen.js
/// (format dispo-stufe2) – sonst nichts.
fn stufe2_verschliessen(s: &teamschluessel::TeamSchluessel, plan_id: &str, stufe2_json: &str) -> Result<Vec<u8>, String> {
    let p: serde_json::Value = serde_json::from_str(stufe2_json).map_err(|_| "Das Team-Paket ist kaputt.".to_string())?;
    if p.get("format").and_then(|v| v.as_str()) != Some("dispo-stufe2") {
        return Err("Nur das Stufe-2-Paket darf verschlossen geteilt werden.".into());
    }
    teamschluessel::block_verschliessen(s, plan_id, stufe2_json)
}

fn plan_url(adresse: &str, plan_id: &str) -> Result<String, String> {
    if !plan_id_ok(plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    Ok(format!("{}/api/dispo/{plan_id}/stufe3", basis_url(adresse)?))
}

fn status_text(status: u16, text: &str) -> String {
    match status {
        401 | 403 => "Dieses Gerät ist für Dispo nicht (mehr) freigeschaltet – gesperrt, Ausweis abgelaufen oder als Antrag-Gerät verbunden.".into(),
        402 => "Für dieses Team ist kein aktives Abo hinterlegt.".into(),
        409 => "Der Plan auf dem Team-Server ist mit einem anderen Team-Schlüssel verschlossen. Lass dich vom Gerät, das das Team gegründet hat, neu einladen.".into(),
        413 => "Der Plan ist zu groß zum Teilen.".into(),
        422 => format!("Der Server hat den Plan abgelehnt: {}", text.chars().take(200).collect::<String>()),
        429 => "Zu viele Versuche – bitte kurz warten.".into(),
        s => format!("Der Server antwortete mit {s}."),
    }
}

/// Plan teilen: Stufe 3 + verschlossener Stufe-2-Block in EINER Sendung.
/// Antwort roh (JSON: version, konflikt, aktuell, stufe2).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn plan_teilen(
    zugang_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    plan_id: String,
    paket_json: String,
    stufe2_json: String,
    team_schluessel: teamschluessel::TeamSchluessel,
    basis_version: Option<i64>,
) -> Result<String, String> {
    let block = stufe2_verschliessen(&team_schluessel, &plan_id, &stufe2_json)?;
    drop(stufe2_json); // Klartext nicht länger als nötig im Speicher
    let body = sendetext(&paket_json, basis_version, &block)?;
    let r = client_team(&ausweis_pem, &ca_pem)?
        .put(plan_url(&zugang_adresse, &plan_id)?)
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    pruefe_stufe2_marke(&text)?;
    Ok(text)
}

/// Ein Server von vor D3b übergeht den Block still. Dann ist der Team-Stand
/// NICHT angekommen – das muss Dispo ehrlich sagen statt „geteilt“.
fn pruefe_stufe2_marke(antwort: &str) -> Result<(), String> {
    let v: serde_json::Value = serde_json::from_str(antwort).map_err(|_| "Antwort des Servers nicht lesbar.".to_string())?;
    if v.get("stufe2").and_then(|x| x.as_bool()) != Some(true) {
        return Err("Der Team-Server ist noch nicht auf dem neuen Stand – der gemeinsame Plan (Entwürfe, Serien …) wurde nicht gespeichert. Bitte den Server aktualisieren.".into());
    }
    Ok(())
}

// ---- Links für Mitwirkende (W2) --------------------------------------------

/// Höchstens so viele Einträge je Aufruf (wie der Server).
const ABGLEICH_MAX: usize = 500;

#[derive(Deserialize, Serialize, Debug)]
struct LinkMelden {
    link_id: String,
    person_id: String,
    seite_hash: String,
    kalender_hash: String,
    gueltig_bis: String,
}

/// Genau 64 Hex-Zeichen = SHA-256-Fingerabdruck. WARUM die Prüfung auch hier:
/// So kann nie aus Versehen ein echter Link-Schlüssel an den Server gehen.
fn fingerabdruck_ok(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Baut den Text für den Server – nur aus geprüften Fingerabdrücken.
fn abgleich_text(melden_json: &str, sperren: &[String]) -> Result<String, String> {
    let melden: Vec<LinkMelden> = serde_json::from_str(melden_json).map_err(|_| "Die Link-Liste ist kaputt.".to_string())?;
    if melden.len() + sperren.len() > ABGLEICH_MAX {
        return Err("Zu viele Links auf einmal.".into());
    }
    for m in &melden {
        if !fingerabdruck_ok(&m.seite_hash) || !fingerabdruck_ok(&m.kalender_hash) || !plan_id_ok(&m.link_id) || !plan_id_ok(&m.person_id) {
            return Err("Ein Link hat keinen gültigen Fingerabdruck – nichts gesendet.".into());
        }
    }
    if sperren.iter().any(|id| !plan_id_ok(id)) {
        return Err("Ungültige Link-Kennung – nichts gesendet.".into());
    }
    serde_json::to_string(&serde_json::json!({ "melden": melden, "sperren": sperren })).map_err(|e| e.to_string())
}

/// Links anmelden/verlängern und sperren (ein Aufruf). Antwort roh (JSON:
/// ergebnisse[{link_id, ergebnis}]).
#[tauri::command]
pub async fn links_abgleichen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String, melden_json: String, sperren: Vec<String>) -> Result<String, String> {
    let body = abgleich_text(&melden_json, &sperren)?;
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/dispo/{plan_id}/links", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    Ok(text)
}

// ---- Verfügbarkeit anfragen (W4) --------------------------------------------

/// Höchstens so viele Anfragen je Aufruf (wie der Server).
const ANFRAGEN_ABGLEICH_MAX: usize = 100;

/// Genau die Felder, die je Anfrage an den Server gehen (wie ANFRAGE_MELDUNG
/// in stufen.js). WARUM hier noch einmal fest: Was nicht in dieser Liste
/// steht, lässt serde beim Einlesen fallen – auch wenn eine kaputte Oberfläche
/// mehr mitschicken wollte.
#[derive(Deserialize, Serialize, Debug)]
struct AnfrageMelden {
    anfrage_id: String,
    von_datum: String,
    bis_datum: String,
    frist: String,
    halbtage: bool,
    personen: Vec<String>,
    ansprech_id: String,
}

fn datum_form_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10 && b[4] == b'-' && b[7] == b'-' && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

/// Baut den Text für den Server – nur aus den erlaubten Feldern.
fn anfragen_text(melden_json: &str, entfernen: &[String]) -> Result<String, String> {
    let melden: Vec<AnfrageMelden> = serde_json::from_str(melden_json).map_err(|_| "Die Anfragen-Liste ist kaputt.".to_string())?;
    if melden.len() + entfernen.len() > ANFRAGEN_ABGLEICH_MAX {
        return Err("Zu viele Anfragen auf einmal.".into());
    }
    for a in &melden {
        let kennungen_ok = plan_id_ok(&a.anfrage_id)
            && a.personen.iter().all(|p| plan_id_ok(p))
            && (a.ansprech_id.is_empty() || plan_id_ok(&a.ansprech_id));
        if !kennungen_ok || ![&a.von_datum, &a.bis_datum, &a.frist].iter().all(|d| datum_form_ok(d)) {
            return Err("Eine Anfrage ist unvollständig – nichts gesendet.".into());
        }
    }
    if entfernen.iter().any(|id| !plan_id_ok(id)) {
        return Err("Ungültige Anfrage-Kennung – nichts gesendet.".into());
    }
    serde_json::to_string(&serde_json::json!({ "melden": melden, "entfernen": entfernen })).map_err(|e| e.to_string())
}

/// Anfragen anmelden/ändern und entfernen (ein Aufruf). Antwort roh (JSON:
/// ergebnisse[{anfrage_id, ergebnis}]).
#[tauri::command]
pub async fn anfragen_abgleichen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String, melden_json: String, entfernen: Vec<String>) -> Result<String, String> {
    let body = anfragen_text(&melden_json, &entfernen)?;
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/dispo/{plan_id}/anfragen", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    Ok(text)
}

// ---- Terminvorschläge (Zusagen einholen, V4) ---------------------------------

/// Höchstens so viele Vorschläge in einem Aufruf (Server: ABGLEICH_MAX).
const VORSCHLAEGE_ABGLEICH_MAX: usize = 100;

/// Genau die Felder, die je Vorschlag an den Server gehen (wie
/// VORSCHLAG_MELDUNG in stufen.js, Wächter-Test in tests/vorschlaege-test.mjs).
/// WARUM hier noch einmal fest: Was nicht in dieser Liste steht, lässt serde
/// beim Einlesen fallen – auch wenn eine kaputte Oberfläche mehr mitschicken
/// wollte (z. B. die interne Notiz).
#[derive(Deserialize, Serialize, Debug)]
struct VorschlagMelden {
    vorschlag_id: String,
    termin_id: String,
    art: String,
    titel: String,
    datum: String,
    von: String,
    bis: String,
    raum_id: String,
    produktion_id: String,
    hinweis: String,
    frist: String,
    personen: Vec<String>,
    ansprech_id: String,
}

/// Baut den Text für den Server – nur aus den erlaubten Feldern.
/// Geprüft wird hier nur die Form der Kennungen und Daten. Inhaltliches
/// (Titel zu lang …) beurteilt der Server je Vorschlag: Ein einzelner
/// abgelehnter Vorschlag soll die anderen nicht aufhalten.
fn vorschlaege_text(melden_json: &str, entfernen: &[String]) -> Result<String, String> {
    let melden: Vec<VorschlagMelden> = serde_json::from_str(melden_json).map_err(|_| "Die Vorschlags-Liste ist kaputt.".to_string())?;
    if melden.len() + entfernen.len() > VORSCHLAEGE_ABGLEICH_MAX {
        return Err("Zu viele Vorschläge auf einmal.".into());
    }
    let leer_oder = |s: &str| s.is_empty() || plan_id_ok(s);
    for v in &melden {
        let kennungen_ok = plan_id_ok(&v.vorschlag_id)
            && plan_id_ok(&v.termin_id)
            && v.personen.iter().all(|p| plan_id_ok(p))
            && leer_oder(&v.raum_id)
            && leer_oder(&v.produktion_id)
            && leer_oder(&v.ansprech_id);
        if !kennungen_ok || !datum_form_ok(&v.datum) || !datum_form_ok(&v.frist) {
            return Err("Ein Vorschlag ist unvollständig – nichts gesendet.".into());
        }
    }
    if entfernen.iter().any(|id| !plan_id_ok(id)) {
        return Err("Ungültige Vorschlags-Kennung – nichts gesendet.".into());
    }
    serde_json::to_string(&serde_json::json!({ "melden": melden, "entfernen": entfernen })).map_err(|e| e.to_string())
}

/// Terminvorschläge anmelden/ändern und entfernen (ein Aufruf). Antwort roh
/// (JSON: ergebnisse[{vorschlag_id, ergebnis}]).
#[tauri::command]
pub async fn vorschlaege_abgleichen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String, melden_json: String, entfernen: Vec<String>) -> Result<String, String> {
    let body = vorschlaege_text(&melden_json, &entfernen)?;
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/dispo/{plan_id}/vorschlaege", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    Ok(text)
}

/// So groß darf die Antwort mit allen Meldungen höchstens sein (Schutz vor
/// einem kaputten Server, der Dispo mit Daten zuschüttet).
const MELDUNGEN_MAX_BYTES: usize = 8 * 1024 * 1024;

/// Antworten der Mitwirkenden abholen (W4b). Antwort roh (JSON:
/// {anfragen: [kennung], meldungen: [{anfrage_id, person_id, antworten, geaendert_am}]}).
/// WARUM roh: Geprüft wird im Frontend gegen die eigene Anfrage (anfragen.js) –
/// nur dort weiß man, welche Tage und Personen gefragt sind.
#[tauri::command]
pub async fn meldungen_holen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String) -> Result<String, String> {
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    holen_begrenzt(&zugang_adresse, &ausweis_pem, &ca_pem, &format!("/api/dispo/{plan_id}/meldungen"), MELDUNGEN_MAX_BYTES).await
}

// ---- Raumbuchungen vom Handy (R4) -----------------------------------------------

/// Höchstens so viele Absagen in einem Aufruf (Server: ABSAGEN_MAX).
const ABSAGEN_MAX: usize = 100;

/// Baut den Text für den Server: nur Kennungen. WARUM kein Grund und kein
/// Text: Der Server soll von der Disposition nichts Freies erfahren.
fn absagen_text(absagen: &[String]) -> Result<String, String> {
    if absagen.is_empty() || absagen.len() > ABSAGEN_MAX {
        return Err("Keine oder zu viele Buchungen – nichts gesendet.".into());
    }
    if absagen.iter().any(|id| !plan_id_ok(id)) {
        return Err("Ungültige Buchungs-Kennung – nichts gesendet.".into());
    }
    serde_json::to_string(&serde_json::json!({ "absagen": absagen })).map_err(|e| e.to_string())
}

/// Raumbuchungen absagen. Antwort roh (JSON: ergebnisse[{buchung_id, ergebnis}],
/// ergebnis = "ok" | "fehlt"). Abgeholt werden Buchungen mit meldungen_holen.
#[tauri::command]
pub async fn buchungen_absagen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String, absagen: Vec<String>) -> Result<String, String> {
    let body = absagen_text(&absagen)?;
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/dispo/{plan_id}/buchungen", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    Ok(text)
}

/// GET über mTLS, Antwort höchstens `max` Byte (stückweise gelesen, Abbruch,
/// sobald es zu viel wird). -> Text der Antwort
async fn holen_begrenzt(zugang_adresse: &str, ausweis_pem: &str, ca_pem: &str, pfad: &str, max: usize) -> Result<String, String> {
    let (status, text) = holen_mit_status(zugang_adresse, ausweis_pem, ca_pem, pfad, max).await?;
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    Ok(text)
}

/// Wie holen_begrenzt, liefert aber jeden Status mit (der Aufrufer
/// entscheidet, was z. B. ein 404 bedeutet). -> (Status, Text)
async fn holen_mit_status(zugang_adresse: &str, ausweis_pem: &str, ca_pem: &str, pfad: &str, max: usize) -> Result<(u16, String), String> {
    let mut r = client_team(ausweis_pem, ca_pem)?
        .get(format!("{}{pfad}", basis_url(zugang_adresse)?))
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    if r.content_length().is_some_and(|n| n as usize > max) {
        return Err("Die Antwort des Servers ist zu groß.".into());
    }
    let mut roh = Vec::new();
    while let Some(stueck) = r.chunk().await.map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))? {
        roh.extend_from_slice(&stueck);
        if roh.len() > max {
            return Err("Die Antwort des Servers ist zu groß.".into());
        }
    }
    Ok((status, String::from_utf8(roh).unwrap_or_default()))
}

// ---- Team-Stand holen (D3b-4) ----------------------------------------------
//
// WARUM: Mehrere Planungsrechner planen gemeinsam. Bevor einer sendet, holt
// er den Stand der anderen und arbeitet ihn ein (teamabgleich.js) – sonst
// würde er ihre Änderungen überschreiben.
//
// Der Server liefert Stufe 3 offen und Stufe 2 als verschlossenen Block. Hier
// wird der Block mit dem Team-Schlüssel geöffnet; der Klartext geht NUR an
// die eigene Oberfläche (team.js), nie zurück ins Netz.

/// Stufe 3 (höchstens 4 MB, PAKET_MAX_BYTES im Server) + Block (höchstens
/// 4 MiB, als base64 ein Drittel mehr) + etwas Rand. Mehr schickt ein echter
/// Server nie.
const STAND_MAX_BYTES: usize = 12 * 1024 * 1024;

#[derive(Deserialize)]
struct StandRoh {
    inhalt: serde_json::Value,
    version: i64,
    #[serde(default)]
    stufe2: Option<String>,
}

/// Antwort des Servers auf GET /stand in genau einen von vier Ausgängen
/// sortieren. WARUM so streng: Nur „geoeffnet“ ist ein echter Team-Stand,
/// den Dispo einarbeiten darf. Alles andere einzuarbeiten hieße, Einträge
/// der anderen für gelöscht zu halten.
///   {art:"nichts"}                          kein Plan auf dem Server (404)
///   {art:"ohne_block", version}             Plan von vor D3b (nur Stufe 3)
///   {art:"geoeffnet", version, stufe3, stufe2}
///   {art:"nicht_zu_oeffnen", version, grund} anderer Schlüssel, kaputt, neueres Format …
/// Netzfehler, 401/403/429 … sind KEIN Ausgang, sondern ein Fehler (Err).
fn stand_auswerten(status: u16, text: &str, s: &teamschluessel::TeamSchluessel, plan_id: &str) -> Result<serde_json::Value, String> {
    use base64::Engine as _;
    use serde_json::json;
    if status == 404 {
        return Ok(json!({ "art": "nichts" }));
    }
    if !(200..300).contains(&status) {
        return Err(status_text(status, text));
    }
    let roh: StandRoh = serde_json::from_str(text).map_err(|_| "Die Antwort des Servers war nicht lesbar.".to_string())?;
    if roh.version < 1 || !roh.inhalt.is_object() {
        return Err("Die Antwort des Servers war nicht lesbar.".into());
    }
    let Some(b64) = roh.stufe2 else {
        return Ok(json!({ "art": "ohne_block", "version": roh.version }));
    };
    let nicht = |grund: String| json!({ "art": "nicht_zu_oeffnen", "version": roh.version, "grund": grund });
    let Ok(block) = base64::engine::general_purpose::STANDARD.decode(b64.as_bytes()) else {
        return Ok(nicht("Der Team-Stand auf dem Server ist beschädigt.".into()));
    };
    match teamschluessel::block_oeffnen(&block, s, plan_id) {
        Ok(paket_json) => match serde_json::from_str::<serde_json::Value>(&paket_json) {
            Ok(p2) => Ok(json!({ "art": "geoeffnet", "version": roh.version, "stufe3": roh.inhalt, "stufe2": p2 })),
            Err(_) => Ok(nicht("Der Team-Stand auf dem Server ist beschädigt.".into())),
        },
        Err(grund) => Ok(nicht(grund)),
    }
}

/// Den ganzen Team-Stand holen und den Block öffnen. Ändert auf dem Server
/// nichts. Antwort: siehe stand_auswerten.
#[tauri::command]
pub async fn plan_holen(
    zugang_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    plan_id: String,
    team_schluessel: teamschluessel::TeamSchluessel,
) -> Result<serde_json::Value, String> {
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    let (status, text) = holen_mit_status(&zugang_adresse, &ausweis_pem, &ca_pem, &format!("/api/dispo/{plan_id}/stand"), STAND_MAX_BYTES).await?;
    if status == 404 {
        // Ein Server von vor D3b-3 kennt /stand gar nicht und antwortet
        // ebenfalls 404. Das darf nicht als „Plan zurückgezogen“ gelten:
        // Dann fragen wir nach dem schlanken Stand. Ist der da, ist der
        // Server einfach alt.
        if plan_abfragen(zugang_adresse, ausweis_pem, ca_pem, plan_id.clone()).await?.is_some() {
            return Err("Der Team-Server ist noch nicht auf dem neuen Stand – der gemeinsame Plan lässt sich nicht holen. Bitte den Server aktualisieren.".into());
        }
    }
    stand_auswerten(status, &text, &team_schluessel, &plan_id)
}

// ---- Abendberichte aus dem Briefkasten (W5-4) --------------------------------
//
// Der Server hält höchstens 1000 Berichte je Plan, jeder höchstens 32 KB
// (dispo_bericht.rs). WARUM die Grenze darum so hoch: Sonst ließe sich ein
// voller Briefkasten nie mehr leeren. Die Berichte bleiben verschlossen –
// geöffnet wird erst danach (briefkasten.rs), mit dem Schlüssel aus dem Tresor.
const BERICHTE_MAX_BYTES: usize = 40 * 1024 * 1024;
/// So viele „abgeholt“-Meldungen höchstens je Aufruf (wie der Server).
const ABGEHOLT_MAX: usize = 200;

/// Noch nicht abgeholte Abendberichte holen. Antwort roh (JSON:
/// {berichte: [{termin_id, person_id, link_id, fassung, enc, text, eingegangen_am}]}).
/// Ändert auf dem Server nichts.
#[tauri::command]
pub async fn berichte_holen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String) -> Result<String, String> {
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    holen_begrenzt(&zugang_adresse, &ausweis_pem, &ca_pem, &format!("/api/dispo/{plan_id}/berichte"), BERICHTE_MAX_BYTES).await
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct AbgeholtEintrag {
    termin_id: String,
    person_id: String,
    fassung: i64,
}

/// Baut den Text für den Server – nur Kennungen und Fassung, nie Inhalt.
fn abgeholt_text(abgeholt_json: &str) -> Result<String, String> {
    let liste: Vec<AbgeholtEintrag> = serde_json::from_str(abgeholt_json).map_err(|_| "Die Abgeholt-Liste ist kaputt – nichts gesendet.".to_string())?;
    if liste.is_empty() || liste.len() > ABGEHOLT_MAX {
        return Err("Leere oder zu lange Abgeholt-Liste – nichts gesendet.".into());
    }
    if liste.iter().any(|e| !plan_id_ok(&e.termin_id) || !plan_id_ok(&e.person_id) || e.fassung < 1) {
        return Err("Eine Abgeholt-Meldung ist unvollständig – nichts gesendet.".into());
    }
    serde_json::to_string(&serde_json::json!({ "abgeholt": liste })).map_err(|e| e.to_string())
}

/// Dem Server sagen: Diese Berichte sind sicher hier (im Tresor). Er leert
/// sie dann, und das Handy löscht seine Kopie. Antwort roh (JSON:
/// {ergebnisse: [{termin_id, person_id, ergebnis: "ok"|"neuer"|"fehler"}]}).
#[tauri::command]
pub async fn berichte_abgeholt(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String, abgeholt_json: String) -> Result<String, String> {
    let body = abgeholt_text(&abgeholt_json)?;
    if !plan_id_ok(&plan_id) {
        return Err("Ungültige Plan-Kennung.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/dispo/{plan_id}/berichte/abgeholt", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    Ok(text)
}

/// Stand auf dem Server: Version oder None (noch nichts geteilt).
#[tauri::command]
pub async fn plan_abfragen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String) -> Result<Option<i64>, String> {
    let r = client_team(&ausweis_pem, &ca_pem)?
        .get(plan_url(&zugang_adresse, &plan_id)?)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    if status == 404 {
        return Ok(None);
    }
    let text = r.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(status_text(status, &text));
    }
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|_| "Antwort nicht lesbar.".to_string())?;
    Ok(v.get("version").and_then(|x| x.as_i64()))
}

/// Plan nicht mehr teilen (vom Server löschen).
#[tauri::command]
pub async fn plan_zurueckziehen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, plan_id: String) -> Result<(), String> {
    let r = client_team(&ausweis_pem, &ca_pem)?
        .delete(plan_url(&zugang_adresse, &plan_id)?)
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    if !(200..300).contains(&status) {
        return Err(status_text(status, ""));
    }
    Ok(())
}

// ---- Ein Konto für alle Programme (K2, CLAUDE.md Grundprinzip 5) ----------

/// Welches Konto, welcher Computer, welche Programme hier verbunden sind
/// (GET /api/konto). Antwort roh (JSON: kennung, name, computer, gruender,
/// programme, app) – geprüft wird sie in konto.js.
#[tauri::command]
pub async fn konto_lesen(zugang_adresse: String, ausweis_pem: String, ca_pem: String) -> Result<String, String> {
    let r = client_team(&ausweis_pem, &ca_pem)?
        .get(format!("{}/api/konto", basis_url(&zugang_adresse)?))
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    match status {
        200..=299 => Ok(text),
        404 => Err("Der Team-Server kennt das gemeinsame Konto noch nicht (er braucht ein Update).".into()),
        s => Err(status_text(s, &text)),
    }
}

/// Programme, für die Dispo einen Code holen darf. Papierkram hat kein Konto.
const PROGRAMME_DAZU: &[&str] = &["antrag", "brainstorm"];

/// Einmal-Code fürs Dazuholen eines anderen Programms auf DIESEM Computer
/// (POST /api/programm-code). Der Code ist keine Vollmacht für Dispo-Daten:
/// Der Server gibt damit nur einen Ausweis für genau dieses Programm aus.
/// Antwort roh (JSON: token, ablauf, service_ca_pem).
#[tauri::command]
pub async fn programm_code(zugang_adresse: String, ausweis_pem: String, ca_pem: String, app: String) -> Result<String, String> {
    if !PROGRAMME_DAZU.contains(&app.as_str()) {
        return Err("Dieses Programm kann nicht ins Team geholt werden.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/programm-code", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(serde_json::json!({ "app": app }).to_string())
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    match status {
        200..=299 => Ok(text),
        403 => Err("Ein Programm dazuholen geht nur auf dem Computer, der das Team gegründet hat, oder mit seiner Zustimmung. Vielleicht ist sie inzwischen abgelaufen.".into()),
        404 => Err("Der Team-Server kennt „Programm dazuholen“ noch nicht (er braucht ein Update).".into()),
        409 => Err("Dieses Programm ist auf diesem Computer schon mit dem Team verbunden.".into()),
        s => Err(status_text(s, &text)),
    }
}

// Anfrage und Zustimmung für Computer, die das Team nicht gegründet haben
// (Server: programm_anfrage.rs). Gesendet werden nur Programm, Kennung und
// Ja/Nein – sonst nichts.

fn anfrage_id_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 200 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// Was eine abgelehnte Bitte rund um Anfragen für Menschen heißt.
fn anfrage_fehler(status: u16, text: &str) -> String {
    match status {
        404 => "Diese Anfrage gibt es nicht mehr. Vielleicht wurde sie zurückgezogen.".into(),
        409 => "Das ist schon erledigt: Die Anfrage wurde bereits beantwortet, oder das Programm ist schon mit dem Team verbunden.".into(),
        s => status_text(s, text),
    }
}

/// Eigene Anfragen und (Gründer-Computer) offene aus dem Team
/// (GET /api/programm-anfragen). None = der Server kennt sie noch nicht.
/// Antwort roh – geprüft wird sie in konto.js.
#[tauri::command]
pub async fn programm_anfragen_lesen(zugang_adresse: String, ausweis_pem: String, ca_pem: String) -> Result<Option<String>, String> {
    let r = client_team(&ausweis_pem, &ca_pem)?
        .get(format!("{}/api/programm-anfragen", basis_url(&zugang_adresse)?))
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    match status {
        200..=299 => Ok(Some(text)),
        404 => Ok(None),
        s => Err(status_text(s, &text)),
    }
}

/// Zustimmung für ein weiteres Programm auf DIESEM Computer anfragen.
#[tauri::command]
pub async fn programm_anfrage_stellen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, app: String) -> Result<(), String> {
    if !PROGRAMME_DAZU.contains(&app.as_str()) {
        return Err("Dieses Programm kann nicht ins Team geholt werden.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .post(format!("{}/api/programm-anfragen", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(serde_json::json!({ "app": app }).to_string())
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        200..=299 => Ok(()),
        404 => Err("Der Team-Server kennt Anfragen noch nicht (er braucht ein Update).".into()),
        s => Err(anfrage_fehler(s, "")),
    }
}

/// Eigene Anfrage zurückziehen.
#[tauri::command]
pub async fn programm_anfrage_zurueckziehen(zugang_adresse: String, ausweis_pem: String, ca_pem: String, id: String) -> Result<(), String> {
    if !anfrage_id_ok(&id) {
        return Err("Ungültige Anfrage.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .delete(format!("{}/api/programm-anfragen/{id}", basis_url(&zugang_adresse)?))
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        200..=299 | 404 => Ok(()), // 404: schon weg – genau das war der Wunsch
        s => Err(anfrage_fehler(s, "")),
    }
}

/// Gründer-Computer: einer Anfrage zustimmen oder sie ablehnen.
#[tauri::command]
pub async fn programm_anfrage_entscheiden(zugang_adresse: String, ausweis_pem: String, ca_pem: String, id: String, zustimmen: bool) -> Result<(), String> {
    if !anfrage_id_ok(&id) {
        return Err("Ungültige Anfrage.".into());
    }
    let r = client_team(&ausweis_pem, &ca_pem)?
        .put(format!("{}/api/programm-anfragen/{id}", basis_url(&zugang_adresse)?))
        .header("content-type", "application/json")
        .body(serde_json::json!({ "zustimmen": zustimmen }).to_string())
        .send()
        .await
        .map_err(|e| format!("Server nicht erreichbar: {}", fehler_kette(&e)))?;
    match r.status().as_u16() {
        200..=299 => Ok(()),
        403 => Err("Zustimmen geht nur auf dem Computer, der das Team gegründet hat.".into()),
        s => Err(anfrage_fehler(s, "")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anfrage_kennung_und_texte() {
        assert!(anfrage_id_ok("ABC234"));
        for boese in ["", "../konto", "a/b", "a b", "ä"] {
            assert!(!anfrage_id_ok(boese), "{boese}");
        }
        assert!(anfrage_fehler(404, "").contains("zurückgezogen"));
        assert!(anfrage_fehler(409, "").contains("schon erledigt"));
        assert!(!anfrage_fehler(409, "").contains("Team-Schlüssel"));
    }

    #[test]
    fn gruenden_zeigt_den_satz_des_servers() {
        let satz = "Neue Teams sind zurzeit nur auf Einladung möglich.";
        assert_eq!(gruenden_fehler(503, satz), satz);
        assert_eq!(gruenden_fehler(401, " Der Gründungs-Code ist ungültig.\n"), "Der Gründungs-Code ist ungültig.");
        // Heutiger Server (leer) und Wartungs-Antwort (JSON): eigener Satz.
        for text in ["", r#"{"wartung":true}"#, "<html>"] {
            assert!(gruenden_fehler(503, text).starts_with("Der Server kann gerade keine neuen Teams"), "{text}");
        }
        assert_eq!(gruenden_fehler(500, "Interna"), "Der Server antwortete mit 500.");
    }

    #[test]
    fn abgeholt_nur_kennungen_und_fassung() {
        let t = abgeholt_text(r#"[{"termin_id":"t1","person_id":"p1","fassung":2}]"#).unwrap();
        let v: serde_json::Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v, serde_json::json!({ "abgeholt": [{ "termin_id": "t1", "person_id": "p1", "fassung": 2 }] }));
        // Zusätzliche Felder (z. B. Inhalt) werden abgelehnt, nicht still mitgeschickt.
        assert!(abgeholt_text(r#"[{"termin_id":"t1","person_id":"p1","fassung":2,"zuschauer":88}]"#).is_err());
        assert!(abgeholt_text("[]").is_err(), "leer");
        assert!(abgeholt_text(r#"[{"termin_id":"t 1","person_id":"p1","fassung":2}]"#).is_err(), "kaputte Kennung");
        assert!(abgeholt_text(r#"[{"termin_id":"t1","person_id":"p1","fassung":0}]"#).is_err(), "Fassung 0");
        let viele: Vec<String> = (0..=ABGEHOLT_MAX).map(|i| format!(r#"{{"termin_id":"t{i}","person_id":"p","fassung":1}}"#)).collect();
        assert!(abgeholt_text(&format!("[{}]", viele.join(","))).is_err(), "zu viele");
    }

    #[test]
    fn adressen() {
        assert_eq!(basis_url("team.antrag3000.de:8443").unwrap(), "https://team.antrag3000.de:8443");
        assert_eq!(basis_url(" https://sync.antrag3000.de/ ").unwrap(), "https://sync.antrag3000.de");
        assert_eq!(basis_url("http://127.0.0.1:18080").unwrap(), "http://127.0.0.1:18080");
        assert!(basis_url("http://localhost:8080").is_ok());
        for boese in ["", "http://team.antrag3000.de", "http://127.0.0.1.evil.example", "ftp://x", "https://a@b.de", "https://b.de/?x", "https://b.de/#x"] {
            assert!(basis_url(boese).is_err(), "{boese}");
        }
    }

    #[test]
    fn zertifikat_aus_text() {
        let text = "Kommentar\n-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----\nmehr\n-----BEGIN CERTIFICATE-----\nZWEI\n-----END CERTIFICATE-----";
        assert_eq!(erstes_zertifikat(text).unwrap(), "-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----\n");
        assert_eq!(erstes_zertifikat("nur Text"), None);
        // Markierungen mitten im Satz (Anleitung in server-wurzel.txt) zählen nicht.
        assert_eq!(erstes_zertifikat("Block von -----BEGIN CERTIFICATE----- bis\n-----END CERTIFICATE----- unter"), None);
        // Mitgelieferte Wurzel (selbst betriebener Server) geht vor.
        assert_eq!(wurzel(text).unwrap(), erstes_zertifikat(text).unwrap());
    }

    #[test]
    fn ohne_server_wurzel_kein_verbinden() {
        // Echte Wurzel (mitgeliefert, wie bei selbst betriebenen Servern): ok.
        let echt = rcgen::generate_simple_self_signed(vec!["team.example".into()]).unwrap().cert.pem();
        assert!(vorab_pruefen("Laptop", &echt).is_ok());
        assert!(vorab_pruefen("  ", &echt).is_err(), "Gerätename fehlt");
        // Kaputt eingefügt: wird vor dem Netz erkannt.
        let kaputt = "-----BEGIN CERTIFICATE-----\n%%%\n-----END CERTIFICATE-----";
        assert!(vorab_pruefen("Laptop", kaputt).is_err());
        // Ohne mitgelieferte Wurzel gilt die eingebaute (server-wurzel.txt):
        // Fehlt sie dort, darf Dispo gar nicht erst verbinden.
        assert_eq!(vorab_pruefen("Laptop", "").is_ok(), erstes_zertifikat(SERVER_WURZEL).is_some());
    }

    #[test]
    fn nur_dispo_zugaenge_werden_gespeichert() {
        let ant = |app: &str| AusweisAntwort { ausweis_pem: "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n".into(), app: app.into() };
        let z = zugang_bauen(ant("dispo"), "SCHLUESSEL\n", "Laptop", " team.antrag3000.de:8443 ", "").unwrap();
        assert_eq!(z.adresse, "team.antrag3000.de:8443");
        assert!(z.ausweis_pem.starts_with("SCHLUESSEL\n-----BEGIN CERTIFICATE-----"));
        // Alter Server ohne App-Angabe oder als Antrag-Gerät angelegt: nicht speichern.
        assert!(zugang_bauen(ant(""), "S", "L", "a", "").unwrap_err().contains("zu alt"));
        assert!(zugang_bauen(ant("antrag"), "S", "L", "a", "").is_err());
        let leer = AusweisAntwort { ausweis_pem: String::new(), app: "dispo".into() };
        assert!(zugang_bauen(leer, "S", "L", "a", "").is_err());
    }

    #[test]
    fn einladungen() {
        let gut = r#"{"typ":"antrag3000-einladung","enroll_url":"https://sync.antrag3000.de","sync_adresse":"team.antrag3000.de:8443","token":"abc","ablauf":"2026-12-01"}"#;
        assert_eq!(einladung_pruefen(gut).unwrap().token, "abc");
        assert!(einladung_pruefen(&gut.replace("antrag3000-einladung", "etwas")).is_err());
        assert!(einladung_pruefen(&gut.replace("\"abc\"", "\"  \"")).is_err());
        assert!(einladung_pruefen(&gut.replace("https://sync.antrag3000.de", "http://evil.example")).is_err());
        assert!(einladung_pruefen("kein json").is_err());
        // Plan-Kennung: aus Dispo-Einladungen übernommen, sonst leer; nie Pfade.
        assert_eq!(einladung_pruefen(gut).unwrap().plan_id, "");
        let mit = gut.replace("\"ablauf\"", "\"plan_id\":\"plan-0123456789abcdef01234567\",\"ablauf\"");
        assert_eq!(einladung_pruefen(&mit).unwrap().plan_id, "plan-0123456789abcdef01234567");
        assert!(einladung_pruefen(&mit.replace("plan-0123456789abcdef01234567", "../x")).is_err());
        // Ohne Plan-Kennung schreibt Dispo das Feld gar nicht (wie Antrag).
        let e = einladung_pruefen(gut).unwrap();
        assert!(!serde_json::to_string(&e).unwrap().contains("plan_id"));
    }

    #[test]
    fn links_nur_mit_fingerabdruecken() {
        let fp = |c: char| c.to_string().repeat(64);
        let gut = format!(r#"[{{"link_id":"wl-1","person_id":"lea","seite_hash":"{}","kalender_hash":"{}","gueltig_bis":"2027-07-31"}}]"#, fp('a'), fp('b'));
        let t = abgleich_text(&gut, &["wl-2".into()]).unwrap();
        let v: serde_json::Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v["melden"][0]["seite_hash"], fp('a'));
        assert_eq!(v["sperren"][0], "wl-2");
        // Ein echter Schlüssel statt Fingerabdruck: gar nichts geht raus.
        let schluessel = gut.replace(&fp('a'), "SRJ2tv1VEy3h_MQ_4qHckQ");
        assert!(abgleich_text(&schluessel, &[]).is_err());
        assert!(abgleich_text(&gut, &["../x".into()]).is_err());
        assert!(abgleich_text("kaputt", &[]).is_err());
        assert!(abgleich_text("[]", &vec!["x".to_string(); ABGLEICH_MAX + 1]).is_err());
    }

    #[test]
    fn anfragen_nur_erlaubte_felder() {
        let gut = r#"[{"anfrage_id":"an1","von_datum":"2027-01-01","bis_datum":"2027-01-31","frist":"2026-12-15","halbtage":true,"personen":["lea"],"ansprech_id":"","grund":"GEHEIM","sperrtermine":[{"grund":"GEHEIM"}]}]"#;
        let t = anfragen_text(gut, &["an0".into()]).unwrap();
        assert!(!t.contains("GEHEIM") && !t.contains("grund") && !t.contains("sperrtermine"), "{t}");
        let v: serde_json::Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v["melden"][0]["halbtage"], true);
        assert_eq!(v["entfernen"][0], "an0");
        assert!(anfragen_text(&gut.replace("\"lea\"", "\"../x\""), &[]).is_err());
        assert!(anfragen_text(&gut.replace("2026-12-15", "15.12.2026"), &[]).is_err());
        assert!(anfragen_text(gut, &["a b".into()]).is_err());
        assert!(anfragen_text("kaputt", &[]).is_err());
        assert!(anfragen_text("[]", &vec!["x".to_string(); ANFRAGEN_ABGLEICH_MAX + 1]).is_err());
    }

    #[test]
    fn vorschlaege_nur_erlaubte_felder() {
        let gut = r#"[{"vorschlag_id":"vs1","termin_id":"t1","art":"probe","titel":"Szene 3","datum":"2026-12-20","von":"10:00","bis":"14:00","raum_id":"","produktion_id":"p1","hinweis":"","frist":"2026-12-12","personen":["lea"],"ansprech_id":"","notiz":"GEHEIM","beteiligte":[{"grund":"GEHEIM"}]}]"#;
        let t = vorschlaege_text(gut, &["vs0".into()]).unwrap();
        assert!(!t.contains("GEHEIM") && !t.contains("notiz") && !t.contains("beteiligte"), "{t}");
        let v: serde_json::Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v["melden"][0]["titel"], "Szene 3");
        assert_eq!(v["entfernen"][0], "vs0");
        // Ein zu langer Titel geht trotzdem raus – das beurteilt der Server je Vorschlag.
        assert!(vorschlaege_text(&gut.replace("Szene 3", &"x".repeat(5000)), &[]).is_ok());
        assert!(vorschlaege_text(&gut.replace("\"lea\"", "\"../x\""), &[]).is_err());
        assert!(vorschlaege_text(&gut.replace("\"p1\"", "\"a b\""), &[]).is_err());
        assert!(vorschlaege_text(&gut.replace("2026-12-12", "12.12.2026"), &[]).is_err());
        assert!(vorschlaege_text(&gut.replace(",\"ansprech_id\":\"\"", ""), &[]).is_err(), "fehlendes Feld");
        assert!(vorschlaege_text(gut, &["a b".into()]).is_err());
        assert!(vorschlaege_text("kaputt", &[]).is_err());
        assert!(vorschlaege_text("[]", &vec!["x".to_string(); VORSCHLAEGE_ABGLEICH_MAX + 1]).is_err());
    }

    #[test]
    fn absagen_nur_kennungen() {
        // So vergibt der Server die Kennung: lower(hex(randomblob(16))).
        let id = "0f3a9c7e5b2d4816a0c1e2f394857667";
        let v: serde_json::Value = serde_json::from_str(&absagen_text(&[id.into()]).unwrap()).unwrap();
        assert_eq!(v, serde_json::json!({ "absagen": [id] }));
        assert!(absagen_text(&[]).is_err(), "leer");
        assert!(absagen_text(&["../plan".into()]).is_err());
        assert!(absagen_text(&["krank, sorry".into()]).is_err(), "kein Freitext");
        assert!(absagen_text(&vec!["x".to_string(); ABSAGEN_MAX + 1]).is_err());
        assert!(absagen_text(&vec!["x".to_string(); ABSAGEN_MAX]).is_ok());
    }

    #[test]
    fn nur_stufe3_pakete_gehen_raus() {
        let s = teamschluessel::neu();
        let block = stufe2_verschliessen(&s, "plan-1", r#"{"format":"dispo-stufe2","version":1,"termine":[{"titel":"GEHEIM-ENTWURF"}]}"#).unwrap();
        let t = sendetext(r#"{"format":"dispo-stufe3","version":1,"termine":[]}"#, Some(3), &block).unwrap();
        // Stufe 2 nur verschlossen: kein Klartext im Sendetext, auch nicht in base64.
        assert!(!t.contains("GEHEIM") && !t.contains("dispo-stufe2"), "Stufe 2 im Klartext gesendet");
        use base64::Engine as _;
        let roh = base64::engine::general_purpose::STANDARD.decode(serde_json::from_str::<serde_json::Value>(&t).unwrap()["stufe2"].as_str().unwrap()).unwrap();
        assert!(!String::from_utf8_lossy(&roh).contains("GEHEIM"));
        assert_eq!(teamschluessel::block_oeffnen(&roh, &s, "plan-1").unwrap().contains("GEHEIM-ENTWURF"), true);
        // Unverschlossenes oder falsches Paket geht nie raus.
        assert!(sendetext(r#"{"format":"dispo-stufe3","version":1}"#, None, br#"{"format":"dispo-stufe2"}"#).is_err());
        assert!(stufe2_verschliessen(&s, "plan-1", r#"{"format":"dispo-organisation"}"#).is_err());
        // Alter Server ohne Marke -> Fehler statt „geteilt“.
        assert!(pruefe_stufe2_marke(r#"{"version":2,"konflikt":false,"aktuell":null}"#).is_err());
        assert!(pruefe_stufe2_marke(r#"{"version":2,"konflikt":false,"aktuell":null,"stufe2":true}"#).is_ok());
        let v: serde_json::Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v["basis_version"], 3);
        assert_eq!(v["inhalt"]["format"], "dispo-stufe3");
        // Die ganze Organisation (mit Honoraren usw.) wird abgewiesen.
        assert!(sendetext(r#"{"format":"dispo-organisation","honorare":[]}"#, None, &block).is_err());
        assert!(sendetext("kaputt", None, &block).is_err());
        assert!(plan_url("team.antrag3000.de:8443", "../x").is_err());
        assert_eq!(plan_url("team.antrag3000.de:8443", "a1-B_2").unwrap(), "https://team.antrag3000.de:8443/api/dispo/a1-B_2/stufe3");
    }

    /// Antwort von GET /stand, wie der Server sie baut.
    fn stand_text(version: i64, block: Option<&[u8]>) -> String {
        use base64::Engine as _;
        serde_json::json!({
            "inhalt": { "format": "dispo-stufe3", "version": 1, "termine": [] },
            "version": version,
            "geaendert_am": "2026-12-05 10:00:00",
            "stufe2": block.map(|b| base64::engine::general_purpose::STANDARD.encode(b)),
        })
        .to_string()
    }

    #[test]
    fn team_stand_hat_genau_vier_ausgaenge() {
        let s = teamschluessel::neu();
        let p2 = r#"{"format":"dispo-stufe2","version":1,"termine":[{"id":"x","titel":"ENTWURF"}]}"#;
        let block = stufe2_verschliessen(&s, "plan-1", p2).unwrap();

        // 1. nichts (404)
        assert_eq!(stand_auswerten(404, "", &s, "plan-1").unwrap()["art"], "nichts");
        // 2. Alt-Zeile ohne Block
        let v = stand_auswerten(200, &stand_text(4, None), &s, "plan-1").unwrap();
        assert_eq!((v["art"].as_str(), v["version"].as_i64()), (Some("ohne_block"), Some(4)));
        assert!(v.get("stufe3").is_none(), "ohne Block wird nichts eingearbeitet");
        // 3. geöffnet: Stufe 3 + Stufe 2 aus derselben Version
        let v = stand_auswerten(200, &stand_text(5, Some(&block)), &s, "plan-1").unwrap();
        assert_eq!((v["art"].as_str(), v["version"].as_i64()), (Some("geoeffnet"), Some(5)));
        assert_eq!(v["stufe2"]["termine"][0]["titel"], "ENTWURF");
        assert_eq!(v["stufe3"]["format"], "dispo-stufe3");
        // 4. nicht zu öffnen: fremder Schlüssel, anderer Plan, kaputter Block, kein base64
        let fremd = teamschluessel::neu();
        for (text, plan, wort) in [
            (stand_text(5, Some(&block)), "plan-1", "anderen Team-Schlüssel"),
            (stand_text(5, Some(&block)), "plan-2", "anderen Plan"),
            (stand_text(5, Some(&block[..block.len() - 3])), "plan-1", "beschädigt"),
            (stand_text(5, None).replace("\"stufe2\":null", "\"stufe2\":\"###\""), "plan-1", "beschädigt"),
        ] {
            let schl = if wort == "anderen Team-Schlüssel" { &fremd } else { &s };
            let v = stand_auswerten(200, &text, schl, plan).unwrap();
            assert_eq!(v["art"], "nicht_zu_oeffnen", "{wort}");
            assert!(v["grund"].as_str().unwrap().contains(wort), "{wort}: {}", v["grund"]);
            assert!(v.get("stufe2").is_none() && v.get("stufe3").is_none());
        }
        // Kein Ausgang, sondern Fehler: gesperrt, zu schnell, kaputte Antwort.
        assert!(stand_auswerten(403, "", &s, "plan-1").is_err());
        assert!(stand_auswerten(429, "", &s, "plan-1").is_err());
        assert!(stand_auswerten(500, "", &s, "plan-1").is_err());
        assert!(stand_auswerten(200, "kaputt", &s, "plan-1").is_err());
        assert!(stand_auswerten(200, &stand_text(0, None), &s, "plan-1").is_err());
    }
}
