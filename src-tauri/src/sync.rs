// ============================================================
// Team-Synchronisation, Client-Seite (Phase 2 / Etappe 4).
//
// - zugangspaket_pruefen: liest ein .a3kpaket (JSON), prueft Zertifikat
//   und privaten Schluessel und liest den Geraetenamen (CN) aus dem
//   Zertifikat. WAS gespeichert wird, entscheidet das Frontend (legt es
//   verschluesselt in den Tresor).
// - sync_health / sync_get / sync_put: mTLS-HTTP-Aufrufe zum Sync-Server
//   (laut CLAUDE.md ist der mTLS-HTTP-Client eine Rust-Aufgabe). Der
//   Geraete-Ausweis (PEM mit Schluessel+Zertifikat) wird je Aufruf
//   uebergeben.
// ============================================================

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::dispo::{self, KontoCode};

/// Wurzel, mit der sich der gehostete Team-Server ausweist (oeffentliches
/// Zertifikat, kein Geheimnis). Dieselbe Datei benutzen Dispo und Brainstorm.
const SERVER_WURZEL: &str = include_str!("../../dispo-app/src-tauri/server-wurzel.txt");

/// Das erste PEM-Zertifikat aus einem Text; nur ganze Zeilen zaehlen, denn die
/// Anleitung in server-wurzel.txt erwaehnt die Markierungen auch im Satz.
fn erstes_zertifikat(text: &str) -> Option<String> {
    let zeilen: Vec<&str> = text.lines().map(str::trim).collect();
    let von = zeilen.iter().position(|z| *z == "-----BEGIN CERTIFICATE-----")?;
    let bis = von + zeilen[von..].iter().position(|z| *z == "-----END CERTIFICATE-----")?;
    Some(zeilen[von..=bis].join("\n") + "\n")
}

fn eingebaute_wurzel() -> Result<String, String> {
    erstes_zertifikat(SERVER_WURZEL).ok_or_else(|| {
        "In diesem Antrag 3000 fehlt das Server-Zertifikat. Ohne es laesst sich der Team-Server nicht sicher erkennen.".to_string()
    })
}

#[derive(Deserialize)]
struct Paket {
    #[serde(default)]
    typ: String,
    #[serde(default)]
    adresse: String,
    #[serde(default)]
    ausweis_pem: String,
    // Oeffentliches Team-CA-Zertifikat, damit die App auch dem
    // Server-Zertifikat (von derselben CA signiert) vertraut. Optional,
    // damit aeltere Pakete weiter funktionieren.
    #[serde(default)]
    ca_pem: String,
}

#[derive(Serialize)]
pub struct ZugangsInfo {
    pub adresse: String,
    pub geraet_name: String,
    pub ausweis_pem: String,
    pub ca_pem: String,
}

/// Liest und prueft ein Zugangs-Paket (.a3kpaket).
#[tauri::command]
pub fn zugangspaket_pruefen(pfad: String) -> Result<ZugangsInfo, String> {
    // Größenlimit (Audit E2): ein Zugangs-Paket ist nur ein paar KB (Adresse +
    // Zertifikat + Schlüssel als PEM). So kann eine riesige Datei nicht den
    // Speicher fluten.
    if let Ok(meta) = std::fs::metadata(&pfad) {
        if meta.len() > 256 * 1024 {
            return Err("Die Datei ist zu groß für ein Zugangs-Paket.".into());
        }
    }
    let roh = std::fs::read_to_string(&pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    let paket: Paket = serde_json::from_str(&roh)
        .map_err(|_| "Das ist kein gueltiges Zugangs-Paket.".to_string())?;
    if paket.typ != "antrag3000-zugangspaket" {
        return Err("Das ist kein Antrag-3000-Zugangs-Paket.".into());
    }
    let adresse = paket.adresse.trim().to_string();
    if adresse.is_empty() {
        return Err("Im Paket fehlt die Team-Adresse.".into());
    }

    let geraet_name = geraet_name_aus_pem(&paket.ausweis_pem)?;

    // Privater Schluessel muss vorhanden sein.
    let mut leser = std::io::BufReader::new(paket.ausweis_pem.as_bytes());
    let hat_key = rustls_pemfile::private_key(&mut leser)
        .map_err(|_| "Privater Schluessel im Paket nicht lesbar.".to_string())?
        .is_some();
    if !hat_key {
        return Err("Im Paket fehlt der private Schluessel.".into());
    }

    Ok(ZugangsInfo {
        adresse,
        geraet_name,
        ausweis_pem: paket.ausweis_pem,
        ca_pem: paket.ca_pem,
    })
}

/// Liest den Common Name (Geraetenamen) aus dem ersten Zertifikat im PEM.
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
        .unwrap_or_else(|| "Unbenanntes Geraet".to_string());
    Ok(name)
}

// --- mTLS-HTTP -----------------------------------------------------------

fn client_mit_ausweis(ausweis_pem: &str, ca_pem: &str) -> Result<reqwest::Client, String> {
    let id = reqwest::Identity::from_pem(ausweis_pem.as_bytes())
        .map_err(|e| format!("Ausweis ungueltig: {e}"))?;
    let mut builder = reqwest::Client::builder()
        .identity(id)
        .timeout(std::time::Duration::from_secs(12));
    // Wenn ein Team-CA-Zertifikat vorliegt, ihm auch fuer die Server-Seite
    // vertrauen (das Server-Zertifikat ist von derselben CA signiert) – und
    // dann AUSSCHLIESSLICH ihr: die oeffentlichen Wurzeln (Let's Encrypt &
    // Co.) UND die des Betriebssystem-Speichers (rustls-tls-native-roots,
    // dort liegen z. B. Virenschutz-Wurzeln) werden abgeschaltet, damit nur
    // unser eigener Server akzeptiert wird (Audit E1; 24.10.2026 gegen den
    // echten Server mit Norton-HTTPS-Scan geprueft: abgelehnt). Ohne Team-CA
    // (aeltere Pakete) gelten die normalen Wurzeln weiter.
    let ca = ca_pem.trim();
    if !ca.is_empty() {
        let root = reqwest::Certificate::from_pem(ca.as_bytes())
            .map_err(|e| format!("Team-CA-Zertifikat ungueltig: {e}"))?;
        builder = builder
            .add_root_certificate(root)
            .tls_built_in_root_certs(false);
    } else {
        // Zugaenge ohne eigene CA: Ein in der App gegruendetes Team bekommt
        // keine mit, der gehostete Server weist sich aber mit unserer Team-CA
        // aus. Darum kommt sie zu den normalen Wurzeln dazu.
        let root = reqwest::Certificate::from_pem(eingebaute_wurzel()?.as_bytes())
            .map_err(|e| format!("Server-Zertifikat ungueltig: {e}"))?;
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

/// Feste Meldung bei einer kurzen Server-Wartung. Das Frontend erkennt sie am
/// Wortlaut (WARTUNG_TEXT in src/lib/netzBefehle.js, `npm run sicherheit`
/// vergleicht beide). Der Text steht hier fest und kommt nie vom Server.
const WARTUNG_TEXT: &str =
    "Der Server wird gerade aktualisiert. Bitte versuche es in einer Minute noch einmal.";

/// Wird der Server gerade neu gebaut, antwortet sein Eingang (Caddy) ein paar
/// Sekunden lang mit 503 und der Kopfzeile X-A3K-Wartung. Beides zusammen ist
/// noetig: ein 503 allein meldet auch der Server selbst (z. B. beim Ausstellen
/// von Ausweisen) und heisst dann etwas anderes.
fn ist_wartung(r: &reqwest::Response) -> bool {
    r.status().as_u16() == 503
        && r.headers().get("x-a3k-wartung").is_some_and(|w| w.as_bytes() == b"1")
}

/// Schickt eine Anfrage an den Server – der EINE Weg fuer alle Netz-Befehle,
/// damit die Wartung ueberall erkannt wird. `vorsatz` sagt, was scheiterte.
async fn senden(anfrage: reqwest::RequestBuilder, vorsatz: &str) -> Result<reqwest::Response, String> {
    let r = anfrage
        .send()
        .await
        .map_err(|e| format!("{vorsatz}: {}", fehler_kette(&e)))?;
    if ist_wartung(&r) {
        return Err(WARTUNG_TEXT.into());
    }
    Ok(r)
}

fn basis_url(adresse: &str) -> String {
    let a = adresse.trim().trim_end_matches('/');
    if a.starts_with("http://") || a.starts_with("https://") {
        a.to_string()
    } else {
        format!("https://{a}")
    }
}

/// Verbindungstest: GET /api/health mit Geraete-Ausweis.
#[tauri::command]
pub async fn sync_health(adresse: String, ausweis_pem: String, ca_pem: String) -> Result<bool, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/health", basis_url(&adresse));
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Nicht erreichbar").await?;
    Ok(r.status().is_success())
}

/// Holt alle Board-Projekte des Teams (GET /api/board). Gibt die rohe
/// JSON-Antwort als Text zurueck; das Frontend wertet sie aus.
#[tauri::command]
pub async fn sync_get_board(adresse: String, ausweis_pem: String, ca_pem: String) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/board", basis_url(&adresse));
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Schreibt/aktualisiert ein Board-Projekt (PUT /api/board/{id}). Body
/// wird vom Frontend gebaut (inhalt + basis_version). Gibt die rohe
/// JSON-Antwort zurueck.
#[tauri::command]
pub async fn sync_put_board(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    projekt_id: String,
    body_json: String,
) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/board/{}", basis_url(&adresse), projekt_id);
    let anfrage = client
        .put(&url)
        .header("content-type", "application/json")
        .body(body_json);
    let r = senden(anfrage, "Senden fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Entfernt ein Board-Projekt vom Team-Server (DELETE /api/board/{id}).
/// Wird genutzt, wenn ein Projekt lokal geloescht wurde – damit es nicht
/// als Leiche auf dem Team-Board stehen bleibt.
#[tauri::command]
pub async fn sync_delete_board(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    projekt_id: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/board/{}", basis_url(&adresse), projekt_id);
    let anfrage = client.delete(&url);
    let r = senden(anfrage, "Loeschen fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    Ok(())
}

/// Transparenz-Werkzeug ("Trockenlauf"): sendet die EXAKTEN Sende-Koerper,
/// die der echte Sync hochladen wuerde, an einen lokalen Mitschnitt-Server
/// (z. B. http://127.0.0.1:8099). So kann man UNABHAENGIG von der App und
/// ohne NAS nachpruefen, welche Felder die App ins Netz geben wuerde.
/// Nutzt bewusst KEINEN Ausweis und KEIN TLS – reiner Test gegen localhost.
#[tauri::command]
pub async fn sync_trockenlauf(ziel_url: String, koerper: Vec<String>) -> Result<usize, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|e| format!("Client-Fehler: {e}"))?;
    let basis = basis_url(&ziel_url);

    // SICHERHEIT: Dieser Transparenz-Befehl darf AUSSCHLIESSLICH an localhost
    // senden. Sonst waere er ein Egress-Kanal, ueber den (z. B. via XSS) ein
    // beliebiger Koerper an ein fremdes Netzwerkziel geschickt werden koennte.
    let url = reqwest::Url::parse(&basis).map_err(|_| "Ungueltige Ziel-Adresse.".to_string())?;
    let host = url.host_str().unwrap_or("").trim_start_matches('[').trim_end_matches(']');
    let ist_loopback = host == "localhost"
        || host
            .parse::<std::net::IpAddr>()
            .map(|ip| ip.is_loopback())
            .unwrap_or(false);
    if !ist_loopback {
        return Err("Der Trockenlauf darf nur an localhost (127.0.0.1) senden.".into());
    }

    let mut gesendet = 0;
    for body in &koerper {
        client
            .post(format!("{}/api/board/trockenlauf", basis))
            .header("content-type", "application/json")
            .body(body.clone())
            .send()
            .await
            .map_err(|e| format!("Senden an den Mitschnitt fehlgeschlagen: {}", fehler_kette(&e)))?;
        gesendet += 1;
    }
    Ok(gesendet)
}

/// Holt den aktuellen Förder-Katalog vom Team-Server (mTLS GET
/// /api/katalog). Gibt das rohe JSON zurück; Pruefung/Anwendung macht
/// das Frontend (gleiche Logik wie beim Update aus einer Datei).
#[tauri::command]
pub async fn sync_katalog_holen(adresse: String, ausweis_pem: String, ca_pem: String) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/katalog", basis_url(&adresse));
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Einzelplatz-Modus: Katalog OHNE Zertifikat ueber den offenen Kanal holen
/// (GET <basis>/katalog, in der Regel http://<nas>:8445/katalog). Reine
/// HTTP-Anfrage, kein Geraete-Ausweis. Der Katalog ist unkritisch.
#[tauri::command]
pub async fn katalog_oeffentlich_holen(adresse: String) -> Result<String, String> {
    let a = adresse.trim().trim_end_matches('/');
    let basis = if a.starts_with("http://") || a.starts_with("https://") {
        a.to_string()
    } else {
        // Der Einzelplatz-Kanal laeuft ueber http (im Tailscale verschluesselt).
        format!("http://{a}")
    };
    let url = format!("{basis}/katalog");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Client-Fehler: {e}"))?;
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Holt ein volles Förderer-Logo (Data-URL) vom Team-Server (mTLS GET
/// /api/logos/{id}). Ok(None), wenn (noch) kein Logo hinterlegt ist (404).
/// Genutzt für die Danksagung/Credits; die kleine Kachel-Vorschau steckt schon
/// im Katalog.
#[tauri::command]
pub async fn sync_logo_holen(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    logo_id: String,
) -> Result<Option<String>, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/logos/{}", basis_url(&adresse), logo_id);
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    match r.status().as_u16() {
        404 => Ok(None),
        s if !(200..300).contains(&s) => Err(format!("Server antwortete mit {s}")),
        _ => Ok(Some(
            r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?,
        )),
    }
}

/// Einzelplatz-Modus: volles Förderer-Logo OHNE Zertifikat holen
/// (GET <basis>/logos/{id}, i. d. R. http://<nas>:8445/logos/{id}).
#[tauri::command]
pub async fn logo_oeffentlich_holen(
    adresse: String,
    logo_id: String,
) -> Result<Option<String>, String> {
    let a = adresse.trim().trim_end_matches('/');
    let basis = if a.starts_with("http://") || a.starts_with("https://") {
        a.to_string()
    } else {
        format!("http://{a}")
    };
    let url = format!("{basis}/logos/{logo_id}");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Client-Fehler: {e}"))?;
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    match r.status().as_u16() {
        404 => Ok(None),
        s if !(200..300).contains(&s) => Err(format!("Server antwortete mit {s}")),
        _ => Ok(Some(
            r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))?,
        )),
    }
}

/// Sendet EINE Katalog-Meldung an den Team-Server (mTLS PUT
/// /api/meldung/{id}). Der Server macht Upsert per id; der Body
/// (foerderungId/Name/Art/Text) wird vom Frontend gebaut. Bei einer
/// Spam-Bremse (429) o. Ä. kommt ein klarer Fehler zurück, den der
/// Sync-Takt einfach beim nächsten Mal erneut versucht.
#[tauri::command]
pub async fn sync_meldung_senden(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    meldung_id: String,
    body_json: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/meldung/{}", basis_url(&adresse), meldung_id);
    let anfrage = client
        .put(&url)
        .header("content-type", "application/json")
        .body(body_json);
    let r = senden(anfrage, "Senden fehlgeschlagen").await?;
    if r.status().as_u16() == 429 {
        return Err("Zu viele Anfragen – wird später erneut versucht.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    Ok(())
}

/// Holt die vom Team geteilten eigenen Förderer (mTLS GET
/// /api/foerderer). Gibt die rohe JSON-Liste zurück; das Frontend
/// wandelt sie in Katalog-Form um.
#[tauri::command]
pub async fn sync_foerderer_holen(adresse: String, ausweis_pem: String, ca_pem: String) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/foerderer", basis_url(&adresse));
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Teilt/aktualisiert EINEN eigenen Förderer (mTLS PUT
/// /api/foerderer/{id}). Der Body (nur öffentliche Felder) wird vom
/// Frontend gebaut; Upsert per id auf dem Server.
#[tauri::command]
pub async fn sync_foerderer_senden(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    foerderer_id: String,
    body_json: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/foerderer/{}", basis_url(&adresse), foerderer_id);
    let anfrage = client
        .put(&url)
        .header("content-type", "application/json")
        .body(body_json);
    let r = senden(anfrage, "Senden fehlgeschlagen").await?;
    if r.status().as_u16() == 429 {
        return Err("Zu viele Anfragen – wird später erneut versucht.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    Ok(())
}

/// Zieht einen geteilten eigenen Förderer zurück (mTLS DELETE
/// /api/foerderer/{id}).
#[tauri::command]
pub async fn sync_foerderer_loeschen(
    adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    foerderer_id: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/foerderer/{}", basis_url(&adresse), foerderer_id);
    let anfrage = client.delete(&url);
    let r = senden(anfrage, "Loeschen fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    Ok(())
}

// ============================================================
// Gehostetes Modell (Schritt 4): kopiersicheres Enrollment, Client-Seite.
//
// Anders als das alte Datei-Paket (das den privaten Schlüssel MITSCHICKTE)
// erzeugt das neue Gerät sein Schlüsselpaar hier LOKAL und sendet nur den
// öffentlichen Teil an den Server. Der Server signiert (Service-CA) und gibt
// nur das Zertifikat zurück; erst hier setzen wir Schlüssel + Zertifikat zum
// vollen Ausweis zusammen. Der private Schlüssel verlässt das Gerät nie.
//
// Server-Trust-Naht: Welche CA das neue Gerät dem SERVER-Zertifikat glaubt,
// steht in der Einladung (`ca_pem`) – der Einladende kennt sie bereits. So
// braucht es dafür keine Server-Änderung, und die bestehende (self-hosted)
// Installation bleibt unberührt.
// ============================================================

// ---------------- macOS-Update-HINWEIS -----------------------
// Leichtgewichtiger Update-HINWEIS fuer macOS (KEIN Auto-Update). Der macOS-
// Pilot ist unsigniert und ohne Updater-Artefakte; echtes Selbstupdate laeuft
// nur unter Windows. Hier fragen wir ueber die TLS-verifizierte Verbindung
// eine kleine mac.json ab und melden, ob eine neuere Version vorliegt –
// installiert wird dann von Hand (Download-Link + Pruefsumme im Frontend).

const MAC_UPDATE_URL: &str = "https://sync.antrag3000.de/updates/mac.json";
/// Einziger erlaubter Ort fuer den macOS-Download (dorthin laedt die CI).
const MAC_DOWNLOAD_HOST: &str = "sync.antrag3000.de";
const MAC_DOWNLOAD_PFAD: &str = "/updates/mac/";

/// Darf der Download-Link aus der mac.json angezeigt/geoeffnet werden?
/// Nur `https://sync.antrag3000.de/updates/mac/<datei>.dmg` – ohne Port,
/// Zugangsdaten, Query oder Fragment. Die URL wird geparst (und dabei
/// normalisiert), damit Tricks wie `sync.antrag3000.de@fremd.de`,
/// `sync.antrag3000.de.fremd.de` oder `../` nicht durchrutschen. Hintergrund:
/// macOS-Builds sind unsigniert; ein manipuliertes Manifest duerfte sonst auf
/// einen fremden Installer zeigen (Sicherheitsbefund D-04, 09/2026).
fn mac_download_url_erlaubt(url: &str) -> bool {
    let Ok(u) = reqwest::Url::parse(url) else {
        return false;
    };
    u.scheme() == "https"
        && u.host_str() == Some(MAC_DOWNLOAD_HOST)
        && u.port().is_none()
        && u.username().is_empty()
        && u.password().is_none()
        && u.query().is_none()
        && u.fragment().is_none()
        && u.path().starts_with(MAC_DOWNLOAD_PFAD)
        && u.path().len() > MAC_DOWNLOAD_PFAD.len()
        && !u.path()[MAC_DOWNLOAD_PFAD.len()..].contains('/')
        && u.path().to_ascii_lowercase().ends_with(".dmg")
}

/// Pruefsumme muss leer oder genau 64 Hex-Zeichen (SHA-256) sein.
fn sha256_format_ok(s: &str) -> bool {
    s.is_empty() || (s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit()))
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct MacUpdate {
    pub version: String,
    pub url: String,
    #[serde(default)]
    pub sha256: String,
    #[serde(default)]
    pub notes: String,
}

/// Vergleicht zwei Versionen "a.b.c" numerisch: true, wenn `neu` > `alt`.
fn version_neuer(neu: &str, alt: &str) -> bool {
    fn teile(s: &str) -> Vec<u64> {
        s.split(|c: char| c == '.' || c == '-' || c == '+')
            .map(|t| {
                t.chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect::<String>()
                    .parse::<u64>()
                    .unwrap_or(0)
            })
            .collect()
    }
    let (n, a) = (teile(neu), teile(alt));
    for i in 0..n.len().max(a.len()) {
        let x = n.get(i).copied().unwrap_or(0);
        let y = a.get(i).copied().unwrap_or(0);
        if x != y {
            return x > y;
        }
    }
    false
}

/// Prueft (nur auf macOS) ueber den oeffentlichen Update-Server, ob eine
/// neuere Version vorliegt. Some(info) nur, wenn die Server-Version neuer als
/// die laufende ist. Auf anderen Plattformen (Windows: echtes Auto-Update)
/// und bei Netz-/Parse-Fehlern still None – kein stoerendes Fehler-Popup.
#[tauri::command]
pub async fn mac_update_pruefen() -> Result<Option<MacUpdate>, String> {
    if !cfg!(target_os = "macos") {
        return Ok(None);
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Client-Fehler: {e}"))?;
    // Netz-/Serverfehler als Fehler melden (nicht als "kein Update"): sonst
    // hiesse es beim Klick "neueste Version", obwohl der Server gar nicht
    // erreichbar war – und das Verbindungsprotokoll zeigte ein falsches ✓.
    let anfrage = client.get(MAC_UPDATE_URL);
    let resp = senden(anfrage, "Abruf fehlgeschlagen").await?;
    if !resp.status().is_success() {
        return Err(format!("Server antwortete mit {}", resp.status()));
    }
    let body = match resp.text().await {
        Ok(t) => t,
        Err(_) => return Ok(None),
    };
    let mut info: MacUpdate = match serde_json::from_str(&body) {
        Ok(i) => i,
        Err(_) => return Ok(None),
    };
    // Verdaechtiges Manifest (fremder Download-Ort, kaputte Pruefsumme) still
    // verwerfen – lieber kein Hinweis als ein Hinweis auf einen fremden Installer.
    if !mac_download_url_erlaubt(&info.url) || !sha256_format_ok(&info.sha256) {
        return Ok(None);
    }
    info.notes = info.notes.chars().take(2000).collect();
    if version_neuer(&info.version, env!("CARGO_PKG_VERSION")) {
        Ok(Some(info))
    } else {
        Ok(None)
    }
}

/// true, wenn die App auf macOS laeuft. Das Frontend nutzt das, um dort NICHT
/// den (Windows-only) Tauri-Selbstupdater aufzurufen, sondern den macOS-Hinweis.
#[tauri::command]
pub fn ist_macos() -> bool {
    cfg!(target_os = "macos")
}

#[cfg(test)]
mod mac_update_tests {
    use super::{mac_download_url_erlaubt, sha256_format_ok, version_neuer};
    #[test]
    fn versionen_vergleichen() {
        assert!(version_neuer("0.4.15", "0.4.14"));
        assert!(version_neuer("0.5.0", "0.4.14"));
        assert!(version_neuer("1.0.0", "0.9.9"));
        assert!(!version_neuer("0.4.14", "0.4.14"));
        assert!(!version_neuer("0.4.13", "0.4.14"));
    }

    // Sicherheitsbefund D-04: nur der eigene Download-Ort ist erlaubt.
    #[test]
    fn mac_download_nur_eigene_domain() {
        // So legt die CI den Installer ab -> erlaubt.
        assert!(mac_download_url_erlaubt(
            "https://sync.antrag3000.de/updates/mac/Antrag-3000_0.4.18_universal.dmg"
        ));
        // Alles andere -> abgelehnt.
        for boese in [
            "http://sync.antrag3000.de/updates/mac/a.dmg",          // kein TLS
            "https://evil.example/updates/mac/a.dmg",               // fremde Domain
            "https://sync.antrag3000.de.evil.example/updates/mac/a.dmg", // Subdomain-Trick
            "https://sync.antrag3000.de@evil.example/updates/mac/a.dmg", // Zugangsdaten-Trick
            "https://x@sync.antrag3000.de/updates/mac/a.dmg",       // Zugangsdaten
            "https://sync.antrag3000.de:8443/updates/mac/a.dmg",    // anderer Port
            "https://sync.antrag3000.de/updates/mac/../../api/a.dmg", // Pfad-Ausbruch
            "https://sync.antrag3000.de/updates/mac/sub/a.dmg",     // Unterordner
            "https://sync.antrag3000.de/updates/mac/a.dmg?x=1",     // Query
            "https://sync.antrag3000.de/updates/mac/a.dmg#x",       // Fragment
            "https://sync.antrag3000.de/updates/mac/a.pkg",         // kein .dmg
            "https://sync.antrag3000.de/updates/mac/",              // kein Dateiname
            "javascript:alert(1)",
            "",
        ] {
            assert!(!mac_download_url_erlaubt(boese), "haette abgelehnt werden muessen: {boese}");
        }
    }

    #[test]
    fn sha256_format() {
        assert!(sha256_format_ok(""));
        assert!(sha256_format_ok(&"a".repeat(64)));
        assert!(!sha256_format_ok(&"a".repeat(63)));
        assert!(!sha256_format_ok(&"g".repeat(64)));
        assert!(!sha256_format_ok("Bitte hier klicken: https://evil.example"));
    }
}

/// HTTP-Client für den ÖFFENTLICHEN Enroll-Kanal (das neue Gerät hat noch
/// keinen Ausweis). Vertraut den öffentlichen Wurzeln (Let's Encrypt) UND –
/// falls mitgegeben – zusätzlich der Einladungs-CA (für self-hosted Server mit
/// eigener Wurzel). Kein Client-Zertifikat: der Token ist die Berechtigung.
fn client_oeffentlich(ca_pem: &str) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(15));
    let ca = ca_pem.trim();
    if !ca.is_empty() {
        if let Ok(root) = reqwest::Certificate::from_pem(ca.as_bytes()) {
            builder = builder.add_root_certificate(root);
        }
    }
    builder
        .build()
        .map_err(|e| format!("Verbindungs-Client nicht erstellbar: {e}"))
}

/// Nimmt eine Einladung an: erzeugt das Schlüsselpaar lokal, löst den Token am
/// öffentlichen Enroll-Kanal ein und gibt einen fertigen Zugang zurück (den das
/// Frontend wie ein Zugangs-Paket verschlüsselt in den Tresor legt).
#[tauri::command]
pub async fn enroll_annehmen(
    enroll_url: String,
    sync_adresse: String,
    ca_pem: String,
    token: String,
    geraet_name: String,
) -> Result<ZugangsInfo, String> {
    let name = geraet_name.trim();
    if name.is_empty() {
        return Err("Bitte einen Geraetenamen angeben.".into());
    }
    if token.trim().is_empty() {
        return Err("Es fehlt der Einladungs-Code.".into());
    }

    // Schlüsselpaar LOKAL erzeugen – nur der öffentliche Teil wird gesendet.
    let key = rcgen::KeyPair::generate().map_err(|e| format!("Schluessel nicht erzeugbar: {e}"))?;
    let pubkey_pem = key.public_key_pem();

    let client = client_oeffentlich(&ca_pem)?;
    let url = format!("{}/api/enroll", basis_url(&enroll_url));
    let body = serde_json::json!({
        "token": token.trim(),
        "pubkeyPem": pubkey_pem,
        "name": name,
    })
    .to_string();
    let anfrage = client
        .post(&url)
        .header("content-type", "application/json")
        .body(body);
    let r = senden(anfrage, "Verbinden fehlgeschlagen").await?;
    let status = r.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 => "Der Einladungs-Code ist ungueltig.".to_string(),
            402 => "Fuer dieses Team ist kein aktives Abo hinterlegt.".to_string(),
            409 => "Diese Einladung wurde bereits mit einem anderen Geraet eingeloest.".to_string(),
            410 => "Der Einladungs-Code ist abgelaufen.".to_string(),
            503 => "Der Server kann derzeit keine Ausweise ausstellen.".to_string(),
            s => format!("Server antwortete mit {s}"),
        });
    }

    #[derive(Deserialize)]
    struct EnrollAntwort {
        #[serde(default)]
        ausweis_pem: String,
    }
    let antwort: EnrollAntwort = r
        .json()
        .await
        .map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if !antwort.ausweis_pem.contains("CERTIFICATE") {
        return Err("Der Server hat keinen gueltigen Ausweis geliefert.".into());
    }

    // Lokalen Schlüssel + ausgestelltes Zertifikat zum vollen Ausweis fügen.
    let ausweis_pem = format!("{}{}", key.serialize_pem(), antwort.ausweis_pem);
    let geraet_name = geraet_name_aus_pem(&ausweis_pem).unwrap_or_else(|_| name.to_string());

    Ok(ZugangsInfo {
        adresse: sync_adresse.trim().to_string(),
        geraet_name,
        ausweis_pem,
        ca_pem,
    })
}

/// Erneuert den Geräte-Ausweis über die bestehende mTLS-Verbindung (Roadmap 10:
/// kurzlebige Ausweise). Erzeugt LOKAL ein frisches Schlüsselpaar, schickt nur
/// den öffentlichen Teil und setzt den neuen Ausweis (privater Schlüssel +
/// frisches Zertifikat) zusammen. Gibt den neuen Ausweis-PEM zurück; das Frontend
/// speichert ihn im Tresor. Der Server hält den bisherigen Fingerabdruck kurz
/// mit gültig, sodass ein Fehlschlag beim Speichern das Gerät nicht aussperrt.
#[tauri::command]
pub async fn ausweis_erneuern(
    sync_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
) -> Result<String, String> {
    let key = rcgen::KeyPair::generate().map_err(|e| format!("Schluessel nicht erzeugbar: {e}"))?;
    let pubkey_pem = key.public_key_pem();

    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/ausweis/erneuern", basis_url(&sync_adresse));
    let body = serde_json::json!({ "pubkeyPem": pubkey_pem }).to_string();
    let anfrage = client
        .post(&url)
        .header("content-type", "application/json")
        .body(body);
    let r = senden(anfrage, "Erneuerung fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status().as_u16()));
    }

    #[derive(Deserialize)]
    struct ErneuernAntwort {
        #[serde(default)]
        ausweis_pem: String,
    }
    let antwort: ErneuernAntwort = r
        .json()
        .await
        .map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if !antwort.ausweis_pem.contains("CERTIFICATE") {
        return Err("Der Server hat keinen gueltigen Ausweis geliefert.".into());
    }
    Ok(format!("{}{}", key.serialize_pem(), antwort.ausweis_pem))
}

/// Grace-Wiederanmeldung (Roadmap 10): heilt den Fall, dass der kurzlebige
/// Ausweis abgelaufen ist (Gerät war länger offline als die Gültigkeit) und daher
/// nicht mehr durch den mTLS-Kanal kommt. Läuft über den ÖFFENTLICHEN Kanal: die
/// App legt ihren alten Ausweis (Zertifikatteil) + einen frischen Schlüssel + einen
/// Besitznachweis vor (Signatur über den neuen Schlüssel mit dem ALTEN privaten
/// Schlüssel). Gibt den neuen Ausweis zurück; das Frontend speichert ihn.
#[tauri::command]
pub async fn ausweis_grace_erneuern(
    public_url: String,
    ausweis_pem: String,
    ca_pem: String,
) -> Result<String, String> {
    use p256::ecdsa::{signature::Signer, Signature, SigningKey};
    use p256::pkcs8::DecodePrivateKey;

    // Alten Ausweis trennen: privater Schlüssel (Teil VOR dem Zertifikat) und
    // Zertifikat (ab BEGIN CERTIFICATE).
    let cert_start = ausweis_pem
        .find("-----BEGIN CERTIFICATE-----")
        .ok_or_else(|| "Kein Zertifikat im Ausweis.".to_string())?;
    let alt_schluessel_pem = &ausweis_pem[..cert_start];
    let alt_cert_pem = ausweis_pem[cert_start..].to_string();

    let sk = SigningKey::from_pkcs8_pem(alt_schluessel_pem)
        .map_err(|e| format!("Alter Schluessel unlesbar: {e}"))?;

    // Frisches Schlüsselpaar; Besitznachweis = Signatur über den neuen pubkey.
    let neu_key = rcgen::KeyPair::generate().map_err(|e| format!("Schluessel nicht erzeugbar: {e}"))?;
    let neu_pub = neu_key.public_key_pem();
    let sig: Signature = sk.sign(neu_pub.as_bytes());
    let proof: Vec<u8> = sig.to_der().as_bytes().to_vec();

    let client = client_oeffentlich(&ca_pem)?;
    let url = format!("{}/api/ausweis/grace", basis_url(&public_url));
    let body = serde_json::json!({
        "ausweisPem": alt_cert_pem,
        "pubkeyPem": neu_pub,
        "proof": proof,
    })
    .to_string();
    let anfrage = client
        .post(&url)
        .header("content-type", "application/json")
        .body(body);
    let r = senden(anfrage, "Wiederanmeldung fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status().as_u16()));
    }

    #[derive(Deserialize)]
    struct GraceAntwort {
        #[serde(default)]
        ausweis_pem: String,
    }
    let antwort: GraceAntwort = r
        .json()
        .await
        .map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if !antwort.ausweis_pem.contains("CERTIFICATE") {
        return Err("Der Server hat keinen gueltigen Ausweis geliefert.".into());
    }
    Ok(format!("{}{}", neu_key.serialize_pem(), antwort.ausweis_pem))
}

/// Warum das Gruenden nicht ging. Der Server schickt einen Satz mit („Neue Teams
/// sind zurzeit nur auf Einladung möglich …“); den zeigt die App. Aeltere Server
/// und die Wartungs-Antwort (JSON) schicken keinen – dann gilt ein eigener.
/// Gleich wie in Dispo (dispo-app team.rs gruenden_fehler).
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

/// Erstellt ein NEUES Team (gehostet, ohne Konto/E-Mail): erzeugt das
/// Schlüsselpaar lokal, ruft den öffentlichen Team-Endpunkt und wird dadurch
/// Eigentümer des neuen Kontos. Rückgabe wie ein Zugangs-Paket (Frontend legt
/// es verschlüsselt in den Tresor). Der Gründungs-Code kommt vom Betreiber des
/// Servers; ein Server, der keinen verlangt, übergeht ihn.
#[tauri::command]
pub async fn team_erstellen(
    team_url: String,
    sync_adresse: String,
    ca_pem: String,
    team_name: String,
    geraet_name: String,
    gruendungs_code: Option<String>,
) -> Result<ZugangsInfo, String> {
    let name = geraet_name.trim();
    if name.is_empty() {
        return Err("Bitte einen Geraetenamen angeben.".into());
    }

    let key = rcgen::KeyPair::generate().map_err(|e| format!("Schluessel nicht erzeugbar: {e}"))?;
    let pubkey_pem = key.public_key_pem();

    let client = client_oeffentlich(&ca_pem)?;
    let url = format!("{}/api/team", basis_url(&team_url));
    let mut body = serde_json::json!({
        "pubkeyPem": pubkey_pem,
        "name": name,
        "team_name": team_name.trim(),
    });
    if let Some(code) = gruendungs_code.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
        body["gruendungsCode"] = code.into();
    }
    let anfrage = client
        .post(&url)
        .header("content-type", "application/json")
        .body(body.to_string());
    let r = senden(anfrage, "Team erstellen fehlgeschlagen").await?;
    let status = r.status();
    if !status.is_success() {
        return Err(gruenden_fehler(status.as_u16(), &r.text().await.unwrap_or_default()));
    }

    #[derive(Deserialize)]
    struct TeamAntwort {
        #[serde(default)]
        ausweis_pem: String,
    }
    let antwort: TeamAntwort = r
        .json()
        .await
        .map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if !antwort.ausweis_pem.contains("CERTIFICATE") {
        return Err("Der Server hat keinen gueltigen Ausweis geliefert.".into());
    }

    let ausweis_pem = format!("{}{}", key.serialize_pem(), antwort.ausweis_pem);
    let geraet_name = geraet_name_aus_pem(&ausweis_pem).unwrap_or_else(|_| name.to_string());
    Ok(ZugangsInfo {
        adresse: sync_adresse.trim().to_string(),
        geraet_name,
        ausweis_pem,
        ca_pem,
    })
}

// --- „Auch mit dem Team verbinden?“ (K2b) --------------------------------
//
// Dispo 3000 hat einen Einmal-Code in unser Postfach gelegt (dispo.rs). Nach
// dem Klick auf „Verbinden“ holt Antrag 3000 damit einen EIGENEN Ausweis.
// Gesendet werden nur: Einmal-Code, Computername, der ÖFFENTLICHE Teil eines
// neuen Schlüssels und das Wort „antrag“ (Test: beitritt_sendet_genau_vier_angaben).
//
// WARUM der Schlüssel VOR dem Senden entsteht und gespeichert wird
// (team_schluessel_neu, src/lib/teamKonto.js): Geht die Antwort verloren (WLAN
// weg, Absturz), ist der Code verbraucht. Der Server gibt den Ausweis dann nur
// demselben Schlüssel noch einmal. Wäre der weg, käme Antrag 3000 auf diesem
// Computer nicht mehr ins Team.
//
// `service_ca_pem` aus dem Code nehmen wir NICHT als Server-Wurzel: Damit
// unterschreibt der Server die Ausweise der Geräte, nicht seinen eigenen.

/// So heißen wir beim Server (server/api: APPS).
const APP: &str = "antrag";

/// Adresse -> Basis-URL, streng: https ist Pflicht; http nur für den eigenen
/// Rechner (Probelauf mit einem lokalen Server).
fn strenge_url(adresse: &str) -> Result<String, String> {
    let url = basis_url(adresse);
    // Rechnername und (falls angegeben) eine echte Port-Nummer.
    let rechner = |rest: &str| {
        let kopf = rest.split('/').next().unwrap_or("");
        let (name, port) = kopf.split_once(':').unwrap_or((kopf, "443"));
        (!name.is_empty() && port.parse::<u16>().is_ok()).then(|| name.to_string())
    };
    let host_ok = match url.strip_prefix("http://") {
        Some(rest) => matches!(rechner(rest).as_deref(), Some("localhost" | "127.0.0.1")),
        None => url.strip_prefix("https://").and_then(rechner).is_some(),
    };
    if !host_ok || url.contains(['@', '?', '#', '\\']) || url.chars().any(char::is_whitespace) {
        return Err("Die Server-Adresse im Vorschlag von Dispo ist ungültig.".into());
    }
    Ok(url)
}

/// Neuer geheimer Schlüssel für den Ausweis. Er entsteht hier auf dem Computer
/// und verlässt ihn nie; das Fenster legt ihn in den Tresor.
#[tauri::command]
pub fn team_schluessel_neu() -> Result<String, String> {
    Ok(rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?.serialize_pem())
}

/// Warum das Verbinden nicht klappte. `grund` steht nur bei endgültigen Absagen
/// da (teamKonto.js, ABSAGE): Derselbe Vorschlag klappt dann nie mehr. Ohne
/// `grund` darf man es einfach noch einmal versuchen.
#[derive(Serialize, Debug)]
pub struct Beitrittsfehler {
    pub message: String,
    pub grund: Option<&'static str>,
}

impl<T: Into<String>> From<T> for Beitrittsfehler {
    fn from(t: T) -> Self {
        Self { message: t.into(), grund: None }
    }
}

fn beitritt_fehler(status: u16) -> Beitrittsfehler {
    let grund = match status {
        401 | 403 => Some("ungueltig"),
        409 => Some("belegt"),
        410 => Some("abgelaufen"),
        _ => None,
    };
    let message = match status {
        401 | 403 => "Der Vorschlag von Dispo gilt nicht mehr.".into(),
        402 => "Für dieses Team ist kein aktives Abo hinterlegt.".into(),
        409 => "Der Vorschlag von Dispo wurde schon benutzt.".into(),
        410 => "Der Vorschlag von Dispo ist abgelaufen.".into(),
        429 => "Zu viele Versuche. Bitte warte kurz.".into(),
        503 => "Der Team-Server kann gerade keine Ausweise ausstellen. Bitte versuch es später noch einmal.".into(),
        s => format!("Der Team-Server antwortete mit {s}."),
    };
    Beitrittsfehler { message, grund }
}

#[derive(Deserialize)]
struct BeitrittAntwort {
    #[serde(default)]
    ausweis_pem: String,
    #[serde(default)]
    app: String,
}

/// Prüft die Antwort und setzt den Zugang zusammen.
fn zugang_bauen(a: BeitrittAntwort, schluessel_pem: &str, code: &KontoCode) -> Result<ZugangsInfo, String> {
    if !a.ausweis_pem.contains("BEGIN CERTIFICATE") || a.ausweis_pem.contains("PRIVATE KEY") {
        return Err("Der Team-Server hat keinen gültigen Ausweis geliefert.".into());
    }
    // Ein Ausweis für ein anderes Programm sähe dessen Daten. Nie annehmen.
    if a.app != APP {
        return Err("Der Team-Server hat einen Ausweis für ein anderes Programm geliefert. Er wird nicht benutzt.".into());
    }
    Ok(ZugangsInfo {
        adresse: code.adresse.trim().to_string(),
        geraet_name: code.computer().to_string(),
        ausweis_pem: format!("{}\n{}", schluessel_pem.trim_end(), a.ausweis_pem),
        ca_pem: eingebaute_wurzel()?,
    })
}

async fn beitreten(code: &KontoCode, schluessel_pem: &str) -> Result<ZugangsInfo, Beitrittsfehler> {
    // Alles prüfen, was ohne Netz geht, BEVOR der Code verbraucht wird.
    let url = format!("{}/api/enroll", strenge_url(&code.server)?);
    strenge_url(&code.adresse)?;
    eingebaute_wurzel()?;
    let schluessel = rcgen::KeyPair::from_pem(schluessel_pem).map_err(|_| "Der vorbereitete Schlüssel ist beschädigt.")?;
    // Keine Weiterleitungen: Der Code soll nie bei einer anderen Adresse landen
    // als der, die im Vorschlag steht.
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("Verbindungs-Client nicht erstellbar: {e}"))?;
    // GENAU das wird gesendet.
    let body = serde_json::json!({
        "token": code.token,
        "pubkeyPem": schluessel.public_key_pem(),
        "name": code.computer(),
        "app": APP,
    })
    .to_string();
    let r = senden(client.post(url).header("content-type", "application/json").body(body), "Verbinden fehlgeschlagen").await?;
    if !r.status().is_success() {
        return Err(beitritt_fehler(r.status().as_u16()));
    }
    let a = r.json().await.map_err(|_| "Die Antwort des Team-Servers war nicht lesbar.")?;
    Ok(zugang_bauen(a, schluessel_pem, code)?)
}

/// „Verbinden“: Code aus dem Postfach einlösen. `enroll_url`, `konto_kennung`
/// und `erstellt_am` sagen, WELCHEM Vorschlag die Person zugestimmt hat. Liegt
/// inzwischen ein anderer da, wird nichts gesendet.
#[tauri::command]
pub async fn team_beitreten(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    enroll_url: String,
    konto_kennung: String,
    erstellt_am: String,
    schluessel_pem: String,
) -> Result<ZugangsInfo, Beitrittsfehler> {
    let schluessel_pem = Zeroizing::new(schluessel_pem);
    let code = dispo::konto_code(&app, &kopplung_id, &schluessel)?
        .ok_or("Der Vorschlag von Dispo ist nicht mehr da. Hol Antrag 3000 in Dispo noch einmal ins Team.")?;
    if code.konto_kennung != konto_kennung || code.erstellt_am != erstellt_am || code.server != enroll_url {
        return Err("Dispo hat inzwischen einen neuen Vorschlag geschickt. Bitte sieh ihn dir noch einmal an.".into());
    }
    beitreten(&code, &schluessel_pem).await
}

/// In welchem Konto bin ich? Antwort roh (JSON), geprüft wird sie in
/// teamKonto.js. Leer = der Server kennt die Frage noch nicht (eigener,
/// älterer Server).
#[tauri::command]
pub async fn konto_lesen(adresse: String, ausweis_pem: String, ca_pem: String) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let r = senden(client.get(format!("{}/api/konto", basis_url(&adresse))), "Nicht erreichbar").await?;
    match r.status().as_u16() {
        200..=299 => r.text().await.map_err(|_| "Die Antwort des Team-Servers war nicht lesbar.".into()),
        401 | 403 => Err("Der Team-Server erkennt den Ausweis von Antrag 3000 nicht (mehr) an. Vielleicht wurde dieser Computer gesperrt oder der Ausweis ist abgelaufen.".into()),
        404 => Ok(String::new()),
        s => Err(format!("Der Team-Server antwortete mit {s}.")),
    }
}

#[derive(Serialize)]
pub struct EinladungErgebnis {
    pub token: String,
    pub ablauf: String,
    /// Fertiges Einladungs-Paket (JSON) zum Weitergeben an das neue Gerät.
    pub paket_json: String,
}

/// Erstellt eine Einladung (nur der Eigentümer, per mTLS): fragt am Server einen
/// Einmal-Token an und baut daraus ein Einladungs-Paket, das die Server-Adressen
/// und die Server-Trust-CA mitführt. Ist `ziel` gesetzt, wird das Paket dort als
/// Datei gespeichert (offline weiterzugeben).
#[tauri::command]
pub async fn einladung_erstellen(
    sync_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    enroll_url: String,
    geraet_name: String,
    ziel: Option<String>,
) -> Result<EinladungErgebnis, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/einladung", basis_url(&sync_adresse));
    let body = serde_json::json!({ "name": geraet_name.trim() }).to_string();
    let anfrage = client
        .post(&url)
        .header("content-type", "application/json")
        .body(body);
    let r = senden(anfrage, "Einladung fehlgeschlagen").await?;
    let status = r.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => "Nur der Team-Eigentuemer darf einladen.".to_string(),
            402 => "Zum Einladen ist ein aktives Abo noetig.".to_string(),
            503 => "Der Server kann derzeit keine Einladungen ausstellen.".to_string(),
            s => format!("Server antwortete mit {s}"),
        });
    }

    #[derive(Deserialize)]
    struct Ant {
        #[serde(default)]
        token: String,
        #[serde(default)]
        ablauf: String,
    }
    let a: Ant = r
        .json()
        .await
        .map_err(|e| format!("Antwort nicht lesbar: {e}"))?;
    if a.token.trim().is_empty() {
        return Err("Der Server lieferte keinen Einladungs-Code.".into());
    }

    let paket_json = serde_json::to_string_pretty(&serde_json::json!({
        "typ": "antrag3000-einladung",
        "version": 1,
        "enroll_url": enroll_url.trim(),
        "sync_adresse": sync_adresse.trim(),
        "token": a.token,
        "ablauf": a.ablauf,
        // Server-Trust-CA fürs neue Gerät (Schritt-4-Naht): der Einladende kennt sie.
        "ca_pem": ca_pem,
    }))
    .unwrap_or_default();

    // Optional als Datei speichern (offline weitergeben).
    if let Some(pfad) = ziel.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        std::fs::write(pfad, &paket_json)
            .map_err(|e| format!("Einladung nicht speicherbar: {e}"))?;
    }

    Ok(EinladungErgebnis {
        token: a.token,
        ablauf: a.ablauf,
        paket_json,
    })
}

#[derive(Serialize, Deserialize)]
pub struct EinladungInhalt {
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
}

/// Liest ein Einladungs-Paket (.a3keinladung / JSON) und gibt seine Felder
/// zurück; das Frontend ruft danach `enroll_annehmen` auf.
#[tauri::command]
pub fn einladung_lesen(pfad: String) -> Result<EinladungInhalt, String> {
    if let Ok(meta) = std::fs::metadata(&pfad) {
        if meta.len() > 256 * 1024 {
            return Err("Die Datei ist zu groß für eine Einladung.".into());
        }
    }
    let roh = std::fs::read_to_string(&pfad).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    let inhalt: EinladungInhalt =
        serde_json::from_str(&roh).map_err(|_| "Das ist keine gueltige Einladung.".to_string())?;
    if inhalt.typ != "antrag3000-einladung" {
        return Err("Das ist keine Antrag-3000-Einladung.".into());
    }
    if inhalt.token.trim().is_empty() {
        return Err("In der Einladung fehlt der Code.".into());
    }
    Ok(inhalt)
}

/// Holt die Geräte-Liste des eigenen Teams (mTLS GET /api/mitglieder). Nur der
/// Eigentümer erhält sie; die rohe JSON-Liste wertet das Frontend aus.
#[tauri::command]
pub async fn mitglieder_holen(
    sync_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
) -> Result<String, String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/mitglieder", basis_url(&sync_adresse));
    let anfrage = client.get(&url);
    let r = senden(anfrage, "Abruf fehlgeschlagen").await?;
    if r.status().as_u16() == 403 {
        return Err("Nur der Team-Eigentuemer sieht die Mitglieder.".into());
    }
    if !r.status().is_success() {
        return Err(format!("Server antwortete mit {}", r.status()));
    }
    r.text().await.map_err(|e| format!("Antwort nicht lesbar: {e}"))
}

/// Sperrt/entsperrt ein Team-Gerät (mTLS PUT /api/mitglieder/{id}). Nur der
/// Eigentümer; das eigene Gerät lässt sich nicht sperren.
#[tauri::command]
pub async fn mitglied_status_setzen(
    sync_adresse: String,
    ausweis_pem: String,
    ca_pem: String,
    geraet_id: i64,
    status: String,
) -> Result<(), String> {
    let client = client_mit_ausweis(&ausweis_pem, &ca_pem)?;
    let url = format!("{}/api/mitglieder/{}", basis_url(&sync_adresse), geraet_id);
    let body = serde_json::json!({ "status": status }).to_string();
    let anfrage = client
        .put(&url)
        .header("content-type", "application/json")
        .body(body);
    let r = senden(anfrage, "Aenderung fehlgeschlagen").await?;
    match r.status().as_u16() {
        409 => Err("Du kannst dieses Geraet nicht selbst sperren.".into()),
        403 => Err("Nur der Team-Eigentuemer darf das.".into()),
        404 => Err("Geraet nicht gefunden.".into()),
        s if (200..300).contains(&s) => Ok(()),
        s => Err(format!("Server antwortete mit {s}")),
    }
}

#[cfg(test)]
mod team_tests {
    use super::*;
    use std::io::{Read, Write};

    fn code(server: &str) -> KontoCode {
        serde_json::from_value(serde_json::json!({
            "format": "konto-programm-code", "version": 1, "fuer_app": "antrag", "von_app": "dispo",
            "token": "ABCDEFGH2345", "ablauf": "2026-12-27 10:00:00", "service_ca_pem": "-----BEGIN CERTIFICATE-----",
            "server": server, "adresse": "team.antrag3000.de:8443", "konto_kennung": "Konto-Kennung-1",
            "team_name": "Freie Bühne", "geraet_name": "Laptop Büro", "erstellt_am": "2026-12-26T10:00:00Z", "dateien": [],
        }))
        .unwrap()
    }

    /// Server-Attrappe auf diesem Rechner: beantwortet EINE Anfrage und gibt
    /// zurück, was wirklich angekommen ist.
    fn attrappe(status: &'static str, kopf: &'static str, antwort: String) -> (String, std::thread::JoinHandle<String>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", l.local_addr().unwrap());
        let faden = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let (mut da, mut puffer) = (Vec::new(), [0u8; 4096]);
            loop {
                let n = s.read(&mut puffer).unwrap();
                da.extend_from_slice(&puffer[..n]);
                let text = String::from_utf8_lossy(&da);
                if let Some((k, rest)) = text.split_once("\r\n\r\n") {
                    let laenge = k
                        .lines()
                        .find_map(|z| z.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    if rest.len() >= laenge {
                        break;
                    }
                }
                assert!(n > 0, "Anfrage abgebrochen");
            }
            write!(s, "HTTP/1.1 {status}\r\n{kopf}content-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{antwort}", antwort.len()).unwrap();
            String::from_utf8(da).unwrap()
        });
        (url, faden)
    }

    fn laufen<T>(f: impl std::future::Future<Output = T>) -> T {
        tauri::async_runtime::block_on(f)
    }

    fn felder(gesendet: &str) -> (serde_json::Value, Vec<String>) {
        let v: serde_json::Value = serde_json::from_str(gesendet.split_once("\r\n\r\n").unwrap().1).unwrap();
        let mut f: Vec<_> = v.as_object().unwrap().keys().cloned().collect();
        f.sort();
        (v, f)
    }

    #[test]
    fn beitritt_sendet_genau_vier_angaben() {
        let zert = "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n";
        let (url, faden) = attrappe("200 OK", "", serde_json::json!({ "ausweis_pem": zert, "service_ca_pem": "egal", "app": "antrag" }).to_string());
        let pem = team_schluessel_neu().unwrap();
        let z = laufen(beitreten(&code(&url), &pem)).unwrap();
        assert_eq!((z.adresse.as_str(), z.geraet_name.as_str()), ("team.antrag3000.de:8443", "Laptop Büro"));
        assert!(z.ausweis_pem.starts_with("-----BEGIN PRIVATE KEY-----") && z.ausweis_pem.ends_with(zert));
        assert_eq!(z.ca_pem, eingebaute_wurzel().unwrap());

        let gesendet = faden.join().unwrap();
        assert!(gesendet.starts_with("POST /api/enroll HTTP/1.1"), "{gesendet}");
        let (v, f) = felder(&gesendet);
        assert_eq!(f, ["app", "name", "pubkeyPem", "token"]);
        assert_eq!((v["app"].as_str(), v["token"].as_str(), v["name"].as_str()), (Some("antrag"), Some("ABCDEFGH2345"), Some("Laptop Büro")));
        assert!(v["pubkeyPem"].as_str().unwrap().contains("BEGIN PUBLIC KEY"));
        let geheim: String = pem.lines().filter(|z| !z.starts_with("---")).collect();
        for x in ["PRIVATE", geheim.as_str(), "Freie Bühne", "Konto-Kennung-1"] {
            assert!(!gesendet.contains(x), "{x} wurde gesendet");
        }
    }

    #[test]
    fn beitritt_fehler_und_fremde_ausweise() {
        let pem = team_schluessel_neu().unwrap();
        for (status, teil, grund) in [
            ("401 Unauthorized", "gilt nicht mehr", Some("ungueltig")),
            ("403 Forbidden", "gilt nicht mehr", Some("ungueltig")),
            ("409 Conflict", "schon benutzt", Some("belegt")),
            ("410 Gone", "abgelaufen", Some("abgelaufen")),
            ("429 Too Many Requests", "warte kurz", None),
            ("500 Internal Server Error", "500", None),
            ("503 Service Unavailable", "später noch einmal", None),
        ] {
            let (url, faden) = attrappe(status, "", String::new());
            let e = laufen(beitreten(&code(&url), &pem)).err().unwrap();
            assert!(e.message.contains(teil) && e.grund == grund, "{status}: {e:?}");
            faden.join().unwrap();
        }
        // Kurze Wartung: der feste Satz, kein endgültiger Grund.
        let (url, faden) = attrappe("503 Service Unavailable", "x-a3k-wartung: 1\r\n", String::new());
        let e = laufen(beitreten(&code(&url), &pem)).err().unwrap();
        assert!(e.message == WARTUNG_TEXT && e.grund.is_none());
        faden.join().unwrap();
        // Weiterleitung: Der Code geht nirgends sonst hin.
        let (url, faden) = attrappe("307 Temporary Redirect", "location: http://127.0.0.1:1/api/enroll\r\n", String::new());
        assert!(laufen(beitreten(&code(&url), &pem)).err().unwrap().message.contains("307"));
        faden.join().unwrap();
        // Ausweis für ein anderes Programm oder ein alter Server ohne App-Angabe.
        let ant = |app: &str, p: &str| BeitrittAntwort { ausweis_pem: p.into(), app: app.into() };
        for a in [ant("dispo", "BEGIN CERTIFICATE"), ant("", "BEGIN CERTIFICATE"), ant("antrag", ""), ant("antrag", "BEGIN CERTIFICATE PRIVATE KEY")] {
            assert!(zugang_bauen(a, &pem, &code("x")).is_err());
        }
        // Kaputter Schlüssel: gar nicht erst senden (die Adresse gibt es nicht).
        assert!(laufen(beitreten(&code("http://127.0.0.1:1"), "kaputt")).err().unwrap().message.contains("beschädigt"));
    }

    #[test]
    fn gruendungs_code_geht_mit_und_der_server_erklaert_sich() {
        let satz = "Neue Teams sind zurzeit nur auf Einladung möglich.";
        for (eingabe, erwartet) in [(None, vec!["name", "pubkeyPem", "team_name"]), (Some("  ".to_string()), vec!["name", "pubkeyPem", "team_name"]), (Some(" ABC ".to_string()), vec!["gruendungsCode", "name", "pubkeyPem", "team_name"])] {
            let (url, faden) = attrappe("503 Service Unavailable", "", satz.into());
            let e = laufen(team_erstellen(url, "x".into(), "".into(), "Team".into(), "Laptop".into(), eingabe)).err().unwrap();
            assert_eq!(e, satz);
            let (v, f) = felder(&faden.join().unwrap());
            assert_eq!(f, erwartet);
            if f.len() == 4 {
                assert_eq!(v["gruendungsCode"], "ABC");
            }
        }
        assert_eq!(gruenden_fehler(401, " Der Gründungs-Code ist ungültig.\n"), "Der Gründungs-Code ist ungültig.");
        // Aelterer Server (leer) und Wartungs-Antwort (JSON): eigener Satz.
        for text in ["", r#"{"wartung":true}"#, "<html>"] {
            assert!(gruenden_fehler(503, text).starts_with("Der Server kann gerade keine neuen Teams"), "{text}");
        }
        assert_eq!(gruenden_fehler(500, "Interna"), "Der Server antwortete mit 500.");
    }

    #[test]
    fn adressen_und_wurzel() {
        assert_eq!(strenge_url("team.antrag3000.de:8443").unwrap(), "https://team.antrag3000.de:8443");
        assert_eq!(strenge_url(" https://sync.antrag3000.de/ ").unwrap(), "https://sync.antrag3000.de");
        for boese in ["", "https://", "https://:8443", "https://b.de:x", "https://https://b.de", "http://team.antrag3000.de", "http://127.0.0.1.evil.example", "ftp://x", "https://a@b.de", "https://b.de/?x", "https://b.de/#x", "a b.de"] {
            assert!(strenge_url(boese).is_err(), "{boese}");
        }
        let w = eingebaute_wurzel().unwrap();
        assert!(w.starts_with("-----BEGIN CERTIFICATE-----\n") && w.ends_with("-----END CERTIFICATE-----\n"));
        // Laesst sich die eingebaute Wurzel wirklich benutzen (mit und ohne eigene CA)?
        let k = rcgen::generate_simple_self_signed(vec!["x".into()]).unwrap();
        let ausweis = format!("{}{}", k.key_pair.serialize_pem(), k.cert.pem());
        client_mit_ausweis(&ausweis, &w).unwrap();
        client_mit_ausweis(&ausweis, "").unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Baut ein Test-Zugangspaket zur LAUFZEIT: frischer Schluessel + passendes
    /// Zertifikat. Frueher stand hier ein fest eingetragener Ausweis samt
    /// privatem Schluessel im Quellcode (Wegwerf-CA, nicht die echte Team-CA) -
    /// im oeffentlichen Repo trotzdem schlechte Praxis und fuer Scanner ein
    /// Fehlalarm (Befund D-01, Delta-Pentest 09/2026). Der Schluessel wird
    /// bewusst im aelteren SEC1-Format ("EC PRIVATE KEY") ausgegeben, wie ihn das
    /// fruehere Einrichtungs-Skript erzeugt hat: bestehende Tresore koennen
    /// Ausweise in diesem Format enthalten, der mTLS-Client muss sie weiter lesen.
    fn test_paket() -> String {
        use p256::pkcs8::DecodePrivateKey;
        let key = rcgen::KeyPair::generate().unwrap(); // ECDSA P-256
        let geheim = p256::SecretKey::from_pkcs8_der(&key.serialize_der()).unwrap();
        let sec1_pem = geheim.to_sec1_pem(p256::pkcs8::LineEnding::LF).unwrap();

        let mut p = rcgen::CertificateParams::new(Vec::<String>::new()).unwrap();
        p.distinguished_name.push(rcgen::DnType::CommonName, "Laptop-Test");
        p.distinguished_name
            .push(rcgen::DnType::OrganizationName, "Antrag 3000 Team");
        let cert_pem = p.self_signed(&key).unwrap().pem();

        serde_json::json!({
            "typ": "antrag3000-zugangspaket",
            "version": 1,
            "adresse": "demoteam.synology.me",
            "ausweis_pem": format!("{}{}", sec1_pem.as_str(), cert_pem),
        })
        .to_string()
    }

    #[test]
    fn paket_pruefen_liest_name_und_adresse() {
        let pfad = std::env::temp_dir().join("a3000-test-paket.a3kpaket");
        std::fs::write(&pfad, test_paket()).unwrap();
        let info = zugangspaket_pruefen(pfad.to_string_lossy().to_string()).unwrap();
        assert_eq!(info.adresse, "demoteam.synology.me");
        assert_eq!(info.geraet_name, "Laptop-Test");
        assert!(info.ausweis_pem.contains("BEGIN CERTIFICATE"));
        let _ = std::fs::remove_file(&pfad);
    }

    #[test]
    fn reqwest_akzeptiert_den_ausweis() {
        // Stellt sicher, dass das EC-PEM-Format des Skripts vom mTLS-Client
        // angenommen wird (ohne Netzwerk).
        let paket: serde_json::Value = serde_json::from_str(&test_paket()).unwrap();
        let pem = paket["ausweis_pem"].as_str().unwrap();
        assert!(pem.contains("BEGIN EC PRIVATE KEY"), "Test muss das alte SEC1-Format pruefen");
        client_mit_ausweis(pem, "").expect("Client sollte mit dem Ausweis baubar sein");
    }

    /// Kleiner Server auf diesem Rechner, der genau EINE feste Antwort gibt.
    fn antwort_server(antwort: &'static str) -> String {
        use std::io::{Read, Write};
        let lauscher = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let adresse = format!("http://{}", lauscher.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut s, _) = lauscher.accept().unwrap();
            let _ = s.read(&mut [0u8; 4096]);
            let _ = s.write_all(antwort.as_bytes());
        });
        adresse
    }

    /// Kurze Wartung wird NUR an 503 + eigener Kopfzeile erkannt.
    #[test]
    fn wartung_wird_erkannt() {
        let holen = |antwort| {
            tauri::async_runtime::block_on(katalog_oeffentlich_holen(antwort_server(antwort)))
        };
        let wartung = "HTTP/1.1 503 Service Unavailable\r\nX-A3K-Wartung: 1\r\nContent-Length: 16\r\nConnection: close\r\n\r\n{\"wartung\":true}";
        assert_eq!(holen(wartung).unwrap_err(), WARTUNG_TEXT);
        let nur_503 = "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        assert!(holen(nur_503).unwrap_err().contains("503"));
        let gut = "HTTP/1.1 200 OK\r\nX-A3K-Wartung: 1\r\nContent-Length: 2\r\nConnection: close\r\n\r\n[]";
        assert_eq!(holen(gut).unwrap(), "[]");
    }

    /// Kopiersicheres Enrollment (Client-Seite): ein lokal erzeugter Schlüssel
    /// + das (hier ersatzweise selbstsignierte) Zertifikat ergeben zusammen
    /// einen Ausweis, den der mTLS-Client annimmt – genau die Zusammensetzung,
    /// die `enroll_annehmen` nach der Server-Antwort vornimmt.
    #[test]
    fn lokaler_schluessel_plus_zertifikat_ergibt_ausweis() {
        let key = rcgen::KeyPair::generate().unwrap();
        // Nur der öffentliche Teil würde an den Server gehen.
        assert!(key.public_key_pem().contains("PUBLIC KEY"));

        // Server-Ersatz: ein Zertifikat für genau diesen Schlüssel.
        let mut p = rcgen::CertificateParams::new(Vec::<String>::new()).unwrap();
        p.distinguished_name
            .push(rcgen::DnType::CommonName, "Neues-Geraet");
        let cert_pem = p.self_signed(&key).unwrap().pem();

        // Wie in enroll_annehmen: lokaler Schlüssel + Zertifikat.
        let ausweis_pem = format!("{}{}", key.serialize_pem(), cert_pem);
        assert_eq!(geraet_name_aus_pem(&ausweis_pem).unwrap(), "Neues-Geraet");
        client_mit_ausweis(&ausweis_pem, "")
            .expect("zusammengesetzter Ausweis muss vom mTLS-Client angenommen werden");
    }

    /// Ein Einladungs-Paket (wie es `einladung_erstellen` baut) wird von
    /// `einladung_lesen` mit allen Feldern wieder eingelesen; falscher Typ und
    /// fehlender Code werden abgewiesen.
    #[test]
    fn einladung_rundlauf() {
        let paket = serde_json::json!({
            "typ": "antrag3000-einladung",
            "version": 1,
            "enroll_url": "sync.example",
            "sync_adresse": "team.example:8443",
            "token": "ABC123",
            "ablauf": "2026-07-12 10:00:00",
            "ca_pem": "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n",
        });
        let pfad = std::env::temp_dir().join("a3000-einladung-test.a3keinladung");
        std::fs::write(&pfad, paket.to_string()).unwrap();

        let gelesen = einladung_lesen(pfad.to_string_lossy().to_string()).unwrap();
        assert_eq!(gelesen.token, "ABC123");
        assert_eq!(gelesen.sync_adresse, "team.example:8443");
        assert_eq!(gelesen.enroll_url, "sync.example");
        assert!(gelesen.ca_pem.contains("BEGIN CERTIFICATE"));
        let _ = std::fs::remove_file(&pfad);

        // Falscher Typ → Fehler.
        let falsch = std::env::temp_dir().join("a3000-einladung-falsch.json");
        std::fs::write(&falsch, r#"{"typ":"etwas-anderes","token":"x"}"#).unwrap();
        assert!(einladung_lesen(falsch.to_string_lossy().to_string()).is_err());
        let _ = std::fs::remove_file(&falsch);
    }
}
