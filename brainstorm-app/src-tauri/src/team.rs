// ============================================================
// Brainstorm 3000 – Anmeldung beim Team-Server (Schritt B7c)
// ============================================================
//
// WAS: Der EINZIGE Weg, auf dem Brainstorm zum Team-Server geht. Nur nach
// einem Klick:
//   - team_beitreten: löst den Einmal-Code ein, den Dispo 3000 in unser
//     Postfach gelegt hat, und holt damit einen EIGENEN Ausweis
//     (POST /api/enroll).
//   - konto_lesen: fragt mit diesem Ausweis „In welchem Konto bin ich?“
//     (GET /api/konto) und beweist so, dass er funktioniert.
// Von selbst, aber nur solange man mit einem Team verbunden ist (B7d-2):
//   - ausweis_erneuern: Ausweise gelten 90 Tage, damit ein geklauter verfällt.
//     Rechtzeitig vorher holt Brainstorm einen neuen (POST /api/ausweis/erneuern).
//     War der Computer länger aus, geht das nicht mehr mit dem alten Ausweis.
//     Dann beweist eine Unterschrift mit dem alten Schlüssel, dass wir es sind
//     (POST /api/ausweis/grace, bis 90 Tage nach Ablauf).
// Geteilte Projekte laufen NICHT hierüber (siehe Schritt B7d).
//
// WAS GESENDET WIRD (anmelde_text, mit Test): Einmal-Code, Computername, der
// ÖFFENTLICHE Teil eines neuen Schlüssels und das Wort „brainstorm“. Sonst nichts.
//
// WARUM in Rust: Das Fenster selbst darf gar nicht ins Netz (CSP in
// tauri.conf.json). Den Einmal-Code bekommt es nie zu sehen.
//
// WARUM der Schlüssel VOR dem Senden entsteht und gespeichert wird: Geht die
// Antwort des Servers verloren (WLAN weg, Absturz), ist der Code verbraucht.
// Der Server gibt den Ausweis dann nur demselben Schlüssel noch einmal. Wäre
// der weg, käme Brainstorm auf diesem Computer nicht mehr ins Team.
//
// WOMIT SICH DER SERVER AUSWEIST: nur mit der fest eingebauten Wurzel, die
// auch Dispo benutzt (dieselbe Datei). `service_ca_pem` aus dem Code nehmen
// wir dafür NICHT: Damit unterschreibt der Server die Ausweise der Geräte,
// nicht seinen eigenen.
//
// Vorbild: dispo-app/src-tauri/src/team.rs (gleiche Bibliotheken, gleicher Server).

use crate::postfach::{self, KontoCode};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

const SERVER_WURZEL: &str = include_str!("../../../dispo-app/src-tauri/server-wurzel.txt");
/// So heißen wir beim Server (server/api: APPS).
const APP: &str = "brainstorm";

/// Das erste PEM-Zertifikat aus einem Text; nur ganze Zeilen zählen, denn die
/// Anleitung in server-wurzel.txt erwähnt die Markierungen auch im Satz.
fn erstes_zertifikat(text: &str) -> Option<String> {
    let zeilen: Vec<&str> = text.lines().map(str::trim).collect();
    let von = zeilen.iter().position(|z| *z == "-----BEGIN CERTIFICATE-----")?;
    let bis = von + zeilen[von..].iter().position(|z| *z == "-----END CERTIFICATE-----")?;
    Some(zeilen[von..=bis].join("\n") + "\n")
}

pub(crate) fn wurzel() -> Result<String, String> {
    erstes_zertifikat(SERVER_WURZEL).ok_or_else(|| "In diesem Brainstorm fehlt das Server-Zertifikat. Ohne es lässt sich der Team-Server nicht sicher erkennen.".to_string())
}

/// Adresse -> Basis-URL. https ist Pflicht; http nur für den eigenen Rechner
/// (Probelauf mit einem lokalen Server).
pub(crate) fn basis_url(adresse: &str) -> Result<String, String> {
    let a = adresse.trim();
    let url = if a.contains("://") { a.to_string() } else { format!("https://{a}") };
    let host_ok = match url.strip_prefix("http://") {
        Some(rest) => matches!(rest.split(['/', ':']).next(), Some("localhost" | "127.0.0.1")),
        None => url.strip_prefix("https://").is_some_and(|rest| !rest.trim_matches('/').is_empty()),
    };
    if !host_ok || url.contains(['@', '?', '#', '\\']) || url.chars().any(char::is_whitespace) {
        return Err("Die Server-Adresse im Vorschlag von Dispo ist ungültig.".into());
    }
    Ok(url.trim_end_matches('/').to_string())
}

/// Verständlicher Satz mit nächstem Schritt statt der technischen Meldung.
pub(crate) fn nicht_erreichbar(e: reqwest::Error) -> String {
    let mut s = e.to_string();
    let mut grund = std::error::Error::source(&e);
    while let Some(g) = grund {
        s.push_str(&format!(" {g}"));
        grund = g.source();
    }
    erreichbar_satz(&s).into()
}

/// `kette`: alle Ursachen hintereinander (reqwest versteckt den TLS-Grund in `source`).
fn erreichbar_satz(kette: &str) -> &'static str {
    let k = kette.to_lowercase();
    if ["certificate", "zertifikat", "handshake"].iter().any(|w| k.contains(w)) {
        return "Zum Team-Server kommt keine sichere Verbindung zustande. Prüfe, ob Datum und Uhrzeit stimmen und ob ein Virenscanner oder das Netzwerk hier die Verbindung prüft, und versuche es dann noch einmal.";
    }
    "Der Team-Server ist gerade nicht erreichbar. Prüfe deine Internetverbindung und versuche es in ein paar Minuten noch einmal."
}

/// Gemeinsame Einstellungen. Keine Weiterleitungen: Der Code soll nie bei
/// einer anderen Adresse landen als der, die im Vorschlag steht.
fn grundlage() -> reqwest::ClientBuilder {
    reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none())
}

fn nicht_aufbaubar(_: reqwest::Error) -> String {
    "Die Verbindung zum Team-Server ließ sich nicht vorbereiten. Starte Brainstorm neu und versuche es noch einmal.".into()
}

/// Team-Seite (mTLS = beide Seiten zeigen ein Zertifikat): eigener Ausweis,
/// und als Server gilt NUR die angegebene Wurzel.
pub(crate) fn client_team(ausweis_pem: &str, wurzel_pem: &str) -> Result<reqwest::Client, String> {
    let id = reqwest::Identity::from_pem(ausweis_pem.as_bytes()).map_err(|e| format!("Der Ausweis ist ungültig: {e}"))?;
    let root = reqwest::Certificate::from_pem(wurzel_pem.as_bytes()).map_err(|e| format!("Server-Zertifikat ungültig: {e}"))?;
    grundlage().identity(id).add_root_certificate(root).tls_built_in_root_certs(false).build().map_err(nicht_aufbaubar)
}

/// Wie `client_team`, aber für die stehende Leitung (leitung.rs): Sie darf
/// beliebig lange offen sein. Der Server meldet sich alle 20 Sekunden; bleibt es
/// 50 Sekunden still, ist die Leitung tot (z. B. WLAN weg).
pub(crate) fn client_leitung(ausweis_pem: &str, wurzel_pem: &str) -> Result<reqwest::Client, String> {
    let sek = std::time::Duration::from_secs;
    let id = reqwest::Identity::from_pem(ausweis_pem.as_bytes()).map_err(|e| format!("Der Ausweis ist ungültig: {e}"))?;
    let root = reqwest::Certificate::from_pem(wurzel_pem.as_bytes()).map_err(|e| format!("Server-Zertifikat ungültig: {e}"))?;
    reqwest::Client::builder()
        .connect_timeout(sek(15))
        .read_timeout(sek(50))
        .redirect(reqwest::redirect::Policy::none())
        .identity(id)
        .add_root_certificate(root)
        .tls_built_in_root_certs(false)
        .build()
        .map_err(nicht_aufbaubar)
}

/// Neuer geheimer Schlüssel für den Ausweis. Er entsteht hier auf dem Computer
/// und verlässt ihn nie (Stufe 1); das Fenster legt ihn in den Tresor.
#[tauri::command]
pub fn team_schluessel_neu() -> Result<String, String> {
    Ok(rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?.serialize_pem())
}

/// Was beim Verbinden herauskommt. Gehört in den Tresor, nirgends sonst hin.
#[derive(Serialize, Debug, PartialEq)]
pub struct Zugang {
    pub adresse: String,
    /// Öffentliche Adresse; nur zum Nachholen eines abgelaufenen Ausweises.
    pub server: String,
    pub geraet_name: String,
    /// Privater Schlüssel + Zertifikat.
    pub ausweis_pem: String,
}

#[derive(Deserialize)]
struct AusweisAntwort {
    #[serde(default)]
    ausweis_pem: String,
    #[serde(default)]
    app: String,
}

/// GENAU das wird bei der Anmeldung gesendet.
fn anmelde_text(code: &KontoCode, oeffentlich_pem: &str) -> String {
    serde_json::json!({ "token": code.token, "pubkeyPem": oeffentlich_pem, "name": code.computer(), "app": APP }).to_string()
}

/// Warum das Verbinden nicht klappte. `grund` steht nur bei endgültigen Absagen
/// da (team.js, ABSAGE): Derselbe Vorschlag klappt dann nie mehr. Ohne `grund`
/// darf man es einfach noch einmal versuchen.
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

fn anmelde_fehler(status: u16) -> Beitrittsfehler {
    let grund = match status {
        401 | 403 => Some("ungueltig"),
        409 => Some("belegt"),
        410 => Some("abgelaufen"),
        _ => None,
    };
    let message = match status {
        400 => "Der Team-Server kennt Brainstorm 3000 noch nicht. Er braucht erst ein Update.".into(),
        401 | 403 => "Der Vorschlag von Dispo gilt nicht mehr. Hol Brainstorm in Dispo noch einmal ins Team.".into(),
        402 => "Für dieses Team ist kein aktives Abo hinterlegt.".into(),
        409 => "Brainstorm 3000 ist auf diesem Computer schon mit dem Team verbunden, zum Beispiel über eine andere Organisation.".into(),
        410 => "Der Vorschlag von Dispo ist abgelaufen. Hol Brainstorm in Dispo noch einmal ins Team.".into(),
        429 => "Zu viele Versuche. Bitte warte kurz.".into(),
        503 => "Der Team-Server kann gerade keine Ausweise ausstellen. Bitte versuch es später noch einmal.".into(),
        s => format!("Der Team-Server antwortete mit {s}."),
    };
    Beitrittsfehler { message, grund }
}

/// Prüft die Antwort und setzt den Ausweis zusammen.
fn zugang_bauen(a: AusweisAntwort, schluessel_pem: &str, code: &KontoCode) -> Result<Zugang, String> {
    if !a.ausweis_pem.contains("BEGIN CERTIFICATE") || a.ausweis_pem.contains("PRIVATE KEY") {
        return Err("Der Team-Server hat keinen gültigen Ausweis geliefert.".into());
    }
    // Ein Ausweis für ein anderes Programm sähe dessen Daten. Nie annehmen.
    if a.app != APP {
        return Err("Der Team-Server hat einen Ausweis für ein anderes Programm geliefert. Er wird nicht benutzt.".into());
    }
    Ok(Zugang {
        adresse: code.adresse.trim().to_string(),
        server: code.server.trim().to_string(),
        geraet_name: code.computer().to_string(),
        ausweis_pem: format!("{}\n{}", schluessel_pem.trim_end(), a.ausweis_pem),
    })
}

async fn anmelden(code: &KontoCode, schluessel_pem: &str) -> Result<Zugang, Beitrittsfehler> {
    // Alles prüfen, was ohne Netz geht, BEVOR der Code verbraucht wird.
    let url = format!("{}/api/enroll", basis_url(&code.server)?);
    basis_url(&code.adresse)?;
    wurzel()?;
    let schluessel = rcgen::KeyPair::from_pem(schluessel_pem).map_err(|_| "Der vorbereitete Schlüssel ist beschädigt.".to_string())?;
    let r = grundlage()
        .build()
        .map_err(nicht_aufbaubar)?
        .post(url)
        .header("content-type", "application/json")
        .body(anmelde_text(code, &schluessel.public_key_pem()))
        .send()
        .await
        .map_err(nicht_erreichbar)?;
    if !r.status().is_success() {
        return Err(anmelde_fehler(r.status().as_u16()));
    }
    let a = r.json().await.map_err(|_| "Die Antwort des Team-Servers war nicht lesbar.".to_string())?;
    Ok(zugang_bauen(a, schluessel_pem, code)?)
}

/// „Verbinden“: Code aus dem Postfach einlösen. `konto_kennung` und
/// `erstellt_am` sagen, WELCHEM Vorschlag die Person zugestimmt hat. Liegt
/// inzwischen ein anderer da, wird nichts gesendet.
#[tauri::command]
pub async fn team_beitreten(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    konto_kennung: String,
    erstellt_am: String,
    schluessel_pem: String,
) -> Result<Zugang, Beitrittsfehler> {
    let schluessel_pem = Zeroizing::new(schluessel_pem);
    let code = postfach::konto_code_lesen(&postfach::eigener_ordner(&app)?, &kopplung_id, &schluessel)?
        .ok_or("Der Vorschlag von Dispo ist nicht mehr da. Hol Brainstorm in Dispo noch einmal ins Team.")?;
    if code.konto_kennung != konto_kennung || code.erstellt_am != erstellt_am {
        return Err("Dispo hat inzwischen einen neuen Vorschlag geschickt. Bitte sieh ihn dir noch einmal an.".into());
    }
    anmelden(&code, &schluessel_pem).await
}

// ---------- Ausweis erneuern (B7d-2) ----------

/// Besitznachweis: Unterschrift des ALTEN Schlüssels unter den neuen
/// öffentlichen Schlüssel. `ring` steckt schon in rcgen und reqwest.
fn besitznachweis(alt: &rcgen::KeyPair, neu_oeffentlich: &str) -> Result<Vec<u8>, String> {
    use ring::{rand::SystemRandom, signature};
    let kaputt = || "Der Schlüssel des alten Ausweises ist beschädigt.".to_string();
    let zufall = SystemRandom::new();
    let k = signature::EcdsaKeyPair::from_pkcs8(&signature::ECDSA_P256_SHA256_ASN1_SIGNING, &alt.serialize_der(), &zufall).map_err(|_| kaputt())?;
    Ok(k.sign(&zufall, neu_oeffentlich.as_bytes()).map_err(|_| kaputt())?.as_ref().to_vec())
}

fn erneuern_fehler(status: u16) -> String {
    match status {
        401 | 403 => "Der Team-Server erneuert den Ausweis von Brainstorm nicht. Vielleicht wurde dieser Computer gesperrt oder der Ausweis ist schon zu lange abgelaufen.".into(),
        429 => "Zu viele Versuche. Bitte warte kurz.".into(),
        503 => "Der Team-Server kann gerade keine Ausweise ausstellen.".into(),
        s => format!("Der Team-Server antwortete mit {s}."),
    }
}

/// Neuer Schlüssel, neuer Ausweis. Der alte bleibt beim Server als „vorheriger“
/// gültig: Geht die Antwort verloren, klappt es mit ihm einfach noch einmal.
async fn erneuern(adresse: &str, server: &str, ausweis_pem: &str, wurzel_pem: &str, nachholen: bool) -> Result<String, String> {
    let ab = ausweis_pem.find("-----BEGIN CERTIFICATE-----").ok_or("Der Ausweis ist ungültig.")?;
    let (alt_schluessel, alt_zertifikat) = ausweis_pem.split_at(ab);
    let neu = rcgen::KeyPair::generate().map_err(|e| format!("Schlüssel nicht erzeugbar: {e}"))?;
    let oeffentlich = neu.public_key_pem();
    let (client, url, text) = if nachholen {
        let alt = rcgen::KeyPair::from_pem(alt_schluessel).map_err(|_| "Der Schlüssel des alten Ausweises ist beschädigt.".to_string())?;
        let beweis = besitznachweis(&alt, &oeffentlich)?;
        let text = serde_json::json!({ "ausweisPem": alt_zertifikat, "pubkeyPem": oeffentlich, "proof": beweis });
        (grundlage().build().map_err(nicht_aufbaubar)?, format!("{}/api/ausweis/grace", basis_url(server)?), text)
    } else {
        (client_team(ausweis_pem, wurzel_pem)?, format!("{}/api/ausweis/erneuern", basis_url(adresse)?), serde_json::json!({ "pubkeyPem": oeffentlich }))
    };
    let r = client.post(url).header("content-type", "application/json").body(text.to_string()).send().await.map_err(nicht_erreichbar)?;
    if !r.status().is_success() {
        return Err(erneuern_fehler(r.status().as_u16()));
    }
    let a: AusweisAntwort = r.json().await.map_err(|_| "Die Antwort des Team-Servers war nicht lesbar.".to_string())?;
    if !a.ausweis_pem.contains("BEGIN CERTIFICATE") || a.ausweis_pem.contains("PRIVATE KEY") {
        return Err("Der Team-Server hat keinen gültigen Ausweis geliefert.".into());
    }
    Ok(format!("{}\n{}", neu.serialize_pem().trim_end(), a.ausweis_pem))
}

/// Neuen Ausweis holen. `nachholen`: Der alte ist schon abgelaufen (team.js).
#[tauri::command]
pub async fn ausweis_erneuern(adresse: String, server: String, ausweis_pem: String, nachholen: bool) -> Result<String, String> {
    erneuern(&adresse, &server, &Zeroizing::new(ausweis_pem), &wurzel()?, nachholen).await
}

async fn konto_fragen(adresse: &str, ausweis_pem: &str, wurzel_pem: &str) -> Result<String, String> {
    let r = client_team(ausweis_pem, wurzel_pem)?.get(format!("{}/api/konto", basis_url(adresse)?)).send().await.map_err(nicht_erreichbar)?;
    match r.status().as_u16() {
        200..=299 => r.text().await.map_err(|_| "Die Antwort des Team-Servers war nicht lesbar.".into()),
        401 | 403 => Err("Der Team-Server erkennt den Ausweis von Brainstorm nicht (mehr) an. Vielleicht wurde dieser Computer gesperrt oder der Ausweis ist abgelaufen.".into()),
        404 => Err("Der Team-Server kennt das gemeinsame Konto noch nicht. Er braucht erst ein Update.".into()),
        s => Err(format!("Der Team-Server antwortete mit {s}.")),
    }
}

/// In welchem Konto bin ich? Antwort roh (JSON), geprüft wird sie in team.js.
#[tauri::command]
pub async fn konto_lesen(adresse: String, ausweis_pem: String) -> Result<String, String> {
    konto_fragen(&adresse, &ausweis_pem, &wurzel()?).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn ohne_verbindung_ein_verstaendlicher_satz() {
        // Port 1 nimmt nichts an: so sieht „kein Netz“ aus.
        let e = tauri::async_runtime::block_on(reqwest::Client::new().get("http://127.0.0.1:1").send()).unwrap_err();
        let s = nicht_erreichbar(e);
        assert!(s.starts_with("Der Team-Server ist gerade nicht erreichbar. Prüfe"), "{s}");
        for technisch in ["error", "127.0.0.1", "http", "10061"] {
            assert!(!s.contains(technisch), "{s}");
        }
        assert!(erreichbar_satz("client error (Connect) invalid peer certificate: UnknownIssuer").contains("sichere Verbindung"));
    }

    fn code(server: &str) -> KontoCode {
        KontoCode {
            format: "konto-programm-code".into(),
            version: 1,
            fuer_app: "brainstorm".into(),
            von_app: "dispo".into(),
            token: "ABCDEFGH2345".into(),
            ablauf: "2026-12-27 10:00:00".into(),
            service_ca_pem: "-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----\n".into(),
            server: server.into(),
            adresse: "team.antrag3000.de:8443".into(),
            konto_kennung: "Konto-Kennung-1".into(),
            team_name: "Freie Bühne".into(),
            geraet_name: "Laptop Büro".into(),
            erstellt_am: "2026-12-26T10:00:00Z".into(),
            dateien: vec![],
        }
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
                    let laenge = k.lines().find_map(|z| z.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap())).unwrap_or(0);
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

    #[test]
    fn anmeldung_sendet_genau_vier_angaben() {
        let zert = "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n";
        let (url, faden) = attrappe("200 OK", "", serde_json::json!({ "ausweis_pem": zert, "service_ca_pem": "egal", "app": "brainstorm" }).to_string());
        let pem = team_schluessel_neu().unwrap();
        let z = laufen(anmelden(&code(&url), &pem)).unwrap();
        assert_eq!((z.adresse.as_str(), z.geraet_name.as_str()), ("team.antrag3000.de:8443", "Laptop Büro"));
        assert!(z.ausweis_pem.starts_with("-----BEGIN PRIVATE KEY-----") && z.ausweis_pem.ends_with(zert));

        let gesendet = faden.join().unwrap();
        assert!(gesendet.starts_with("POST /api/enroll HTTP/1.1"), "{gesendet}");
        let v: serde_json::Value = serde_json::from_str(gesendet.split_once("\r\n\r\n").unwrap().1).unwrap();
        let mut felder: Vec<_> = v.as_object().unwrap().keys().cloned().collect();
        felder.sort();
        assert_eq!(felder, ["app", "name", "pubkeyPem", "token"]);
        assert_eq!((v["app"].as_str(), v["token"].as_str(), v["name"].as_str()), (Some("brainstorm"), Some("ABCDEFGH2345"), Some("Laptop Büro")));
        assert!(v["pubkeyPem"].as_str().unwrap().contains("BEGIN PUBLIC KEY"));
        let geheim: String = pem.lines().filter(|z| !z.starts_with("---")).collect();
        for x in ["PRIVATE", geheim.as_str(), "Freie Bühne", "Konto-Kennung-1"] {
            assert!(!gesendet.contains(x), "{x} wurde gesendet");
        }
    }

    #[test]
    fn fehler_und_fremde_ausweise() {
        let pem = team_schluessel_neu().unwrap();
        for (status, teil, grund) in [
            ("400 Bad Request", "Update", None),
            ("401 Unauthorized", "gilt nicht mehr", Some("ungueltig")),
            ("403 Forbidden", "gilt nicht mehr", Some("ungueltig")),
            ("409 Conflict", "schon mit dem Team", Some("belegt")),
            ("410 Gone", "abgelaufen", Some("abgelaufen")),
            ("429 Too Many Requests", "warte kurz", None),
            ("503 Service Unavailable", "später noch einmal", None),
        ] {
            let (url, faden) = attrappe(status, "", String::new());
            let e = laufen(anmelden(&code(&url), &pem)).unwrap_err();
            assert!(e.message.contains(teil) && e.grund == grund, "{status}: {e:?}");
            faden.join().unwrap();
        }
        // Ausweis für ein anderes Programm oder ein alter Server ohne App-Angabe.
        let ant = |app: &str, p: &str| AusweisAntwort { ausweis_pem: p.into(), app: app.into() };
        assert!(zugang_bauen(ant("dispo", "BEGIN CERTIFICATE"), &pem, &code("x")).is_err());
        assert!(zugang_bauen(ant("", "BEGIN CERTIFICATE"), &pem, &code("x")).is_err());
        assert!(zugang_bauen(ant("brainstorm", ""), &pem, &code("x")).is_err());
        // Kaputter Schlüssel: gar nicht erst senden (die Adresse gibt es nicht).
        assert!(laufen(anmelden(&code("http://127.0.0.1:1"), "kaputt")).unwrap_err().message.contains("beschädigt"));
    }

    #[test]
    fn erneuern_sendet_nur_den_oeffentlichen_schluessel() {
        let zert = "-----BEGIN CERTIFICATE-----\nNEU\n-----END CERTIFICATE-----\n";
        let k = rcgen::generate_simple_self_signed(vec!["x".into()]).unwrap();
        let alt = format!("{}{}", k.key_pair.serialize_pem(), k.cert.pem());
        let geheim: String = k.key_pair.serialize_pem().lines().filter(|z| !z.starts_with("---")).collect();
        // (Der Anfang ist bei allen Schlüsseln gleich, darum ein Stück aus der Mitte.)
        let felder = |text: &str| {
            let v: serde_json::Value = serde_json::from_str(text.split_once("\r\n\r\n").unwrap().1).unwrap();
            let mut f: Vec<_> = v.as_object().unwrap().keys().cloned().collect();
            f.sort();
            (v, f)
        };
        for nachholen in [false, true] {
            let (url, faden) = attrappe("200 OK", "", serde_json::json!({ "ausweis_pem": zert }).to_string());
            // Der jeweils andere Weg zeigt auf eine Adresse, die es nicht gibt.
            let (a, s) = if nachholen { ("http://127.0.0.1:1", url.as_str()) } else { (url.as_str(), "http://127.0.0.1:1") };
            let neu = laufen(erneuern(a, s, &alt, &wurzel().unwrap(), nachholen)).unwrap();
            assert!(neu.starts_with("-----BEGIN PRIVATE KEY-----") && neu.ends_with(zert) && !neu.contains(&geheim[60..100]));
            let gesendet = faden.join().unwrap();
            let (v, f) = felder(&gesendet);
            assert!(!gesendet.contains("PRIVATE") && !gesendet.contains(&geheim[60..100]));
            if nachholen {
                assert!(gesendet.starts_with("POST /api/ausweis/grace HTTP/1.1"));
                assert_eq!(f, ["ausweisPem", "proof", "pubkeyPem"]);
                // Prüfen wie der Server: Unterschrift des alten Schlüssels unter dem neuen.
                let beweis: Vec<u8> = serde_json::from_value(v["proof"].clone()).unwrap();
                let pruefer = ring::signature::UnparsedPublicKey::new(&ring::signature::ECDSA_P256_SHA256_ASN1, k.key_pair.public_key_raw());
                pruefer.verify(v["pubkeyPem"].as_str().unwrap().as_bytes(), &beweis).unwrap();
            } else {
                assert!(gesendet.starts_with("POST /api/ausweis/erneuern HTTP/1.1"));
                assert_eq!(f, ["pubkeyPem"]);
            }
        }
        // Absage und Unsinn: Fehler, nie ein halber Ausweis.
        for (status, antwort) in [("403 Forbidden", String::new()), ("200 OK", "{}".to_string())] {
            let (url, faden) = attrappe(status, "", antwort);
            assert!(laufen(erneuern(&url, &url, &alt, &wurzel().unwrap(), false)).is_err());
            faden.join().unwrap();
        }
        assert!(laufen(erneuern("x", "x", "kaputt", &wurzel().unwrap(), true)).is_err());
    }

    #[test]
    fn weiterleitung_wird_nicht_befolgt() {
        let (url, faden) = attrappe("307 Temporary Redirect", "location: http://127.0.0.1:1/api/enroll\r\n", String::new());
        assert!(laufen(anmelden(&code(&url), &team_schluessel_neu().unwrap())).unwrap_err().message.contains("307"));
        faden.join().unwrap();
    }

    #[test]
    fn adressen_und_wurzel() {
        assert_eq!(basis_url("team.antrag3000.de:8443").unwrap(), "https://team.antrag3000.de:8443");
        assert_eq!(basis_url(" https://sync.antrag3000.de/ ").unwrap(), "https://sync.antrag3000.de");
        for boese in ["", "https://", "http://team.antrag3000.de", "http://127.0.0.1.evil.example", "ftp://x", "https://a@b.de", "https://b.de/?x", "https://b.de/#x", "a b.de"] {
            assert!(basis_url(boese).is_err(), "{boese}");
        }
        let w = wurzel().unwrap();
        assert!(w.starts_with("-----BEGIN CERTIFICATE-----\n") && w.ends_with("-----END CERTIFICATE-----\n"));
        // Lässt sich die eingebaute Wurzel wirklich benutzen?
        let k = rcgen::generate_simple_self_signed(vec!["x".into()]).unwrap();
        client_team(&format!("{}{}", k.key_pair.serialize_pem(), k.cert.pem()), &w).unwrap();
    }

    /// Durchlauf gegen den ECHTEN Server-Code auf diesem Rechner (nie gegen den
    /// im Netz): tests/teamserver-probe.mjs startet ihn und ruft diesen Test auf.
    #[test]
    #[ignore = "braucht den lokalen Probe-Server: node tests/teamserver-probe.mjs"]
    fn probe_mit_lokalem_server() {
        let lies = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} fehlt"));
        let server = lies("PROBE_SERVER");
        assert!(server.starts_with("http://127.0.0.1:"));
        let mut c = code(&server);
        // Über die Standardeingabe statt als Umgebungsvariable: Unter Windows
        // startete hier vor dem Test kurz ein zweiter Prozess mit denselben
        // Vorgaben (vermutlich die Vorab-Prüfung des Virenschutzes) und
        // verbrauchte den Einmal-Code. Die Standardeingabe bekommt er nicht.
        c.token = std::io::stdin().lines().next().expect("Code fehlt").unwrap();
        c.adresse = lies("PROBE_ADRESSE");
        let pem = team_schluessel_neu().unwrap();
        let erst = laufen(anmelden(&c, &pem)).unwrap();
        // Antwort verloren? Derselbe Schlüssel bekommt denselben Ausweis noch einmal.
        assert_eq!(laufen(anmelden(&c, &pem)).unwrap(), erst);
        // Ein anderer Schlüssel nicht.
        let e = laufen(anmelden(&c, &team_schluessel_neu().unwrap())).unwrap_err();
        assert_eq!(e.grund, Some("belegt"), "{e:?}");
        // Unbekannter und abgelaufener Code (die Probe hat ihn in der Datenbank ablaufen lassen).
        for (token, grund) in [("GIBTESNICHT1".to_string(), "ungueltig"), (lies("PROBE_ABGELAUFEN"), "abgelaufen")] {
            let mut x = code(&server);
            x.token = token;
            assert_eq!(laufen(anmelden(&x, &team_schluessel_neu().unwrap())).unwrap_err().grund, Some(grund));
        }
        // Mit dem Ausweis: dasselbe Konto wie Dispo (über mTLS, wenn kein Virenscanner dazwischensitzt).
        let k: serde_json::Value = serde_json::from_str(&laufen(konto_fragen(&erst.adresse, &erst.ausweis_pem, &lies("PROBE_WURZEL"))).unwrap()).unwrap();
        assert_eq!(k["kennung"], lies("PROBE_KENNUNG").as_str());
        assert_eq!(k["app"], "brainstorm");
        assert_eq!(k["programme"], serde_json::json!(["brainstorm", "dispo"]));
        // Erneuern (B7d-2): der neue Ausweis gilt, das Konto bleibt dasselbe. Danach
        // dasselbe über den Nachholweg; dort prüft der Server die Unterschrift.
        let w = lies("PROBE_WURZEL");
        let mut pem = erst.ausweis_pem.clone();
        for nachholen in [false, true] {
            let neu = laufen(erneuern(&erst.adresse, &erst.server, &pem, &w, nachholen)).unwrap();
            assert_ne!(neu, pem);
            let k: serde_json::Value = serde_json::from_str(&laufen(konto_fragen(&erst.adresse, &neu, &w)).unwrap()).unwrap();
            assert_eq!(k["kennung"], lies("PROBE_KENNUNG").as_str());
            pem = neu;
        }
        // Mit fremdem Schlüssel gibt es nichts.
        let fremd = format!("{}{}", team_schluessel_neu().unwrap(), &pem[pem.find("-----BEGIN CERTIFICATE-----").unwrap()..]);
        assert!(laufen(erneuern(&erst.adresse, &erst.server, &fremd, &w, true)).unwrap_err().contains("erneuert den Ausweis"));
        // Ein Server mit fremdem Zertifikat wird nicht akzeptiert (eingebaute Wurzel).
        assert!(laufen(konto_fragen(&lies("PROBE_TOR"), &erst.ausweis_pem, &wurzel().unwrap())).unwrap_err().contains("keine sichere Verbindung"));
    }
}
