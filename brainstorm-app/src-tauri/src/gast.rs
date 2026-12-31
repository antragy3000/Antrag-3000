// ============================================================
// Brainstorm 3000 – Gäste ohne Programm (Schritt B9): Gastraum und Links
// ============================================================
//
// WAS: Meldet beim Team-Server einen Gastraum an und die Links dafür. Der
// Inhalt des Gastraums läuft über dieselben Befehle wie ein geteiltes Projekt
// (ablage.rs), nur mit eigener Kennung und eigenem Schlüssel; was hineindarf,
// legt gastgeber.js fest.
//
// WAS DER SERVER ÜBER EINEN LINK ERFÄHRT, steht vollständig in `Link`:
// Kennung, zwei Prüfwerte (SHA-256), Recht und Ablauf. Nie den Link, den Code,
// den Schlüssel oder den Namen des Gasts (CLAUDE.md, Grundprinzip 6). Darum
// nimmt der Befehl nur genau diese Felder an und prüft ihre Form.

use crate::ablage::{projekt_pfad, senden, Sendung, Zugang};
use crate::team::wurzel;
use crate::teilen::{kennung_ok, Schluessel};
use reqwest::Method;
use serde::{Deserialize, Serialize};

/// Die Seite für Gäste (feste Dateien aus brainstorm-app/gast), auf einer eigenen
/// Adresse, getrennt von allem anderen auf dem Server.
const SEITE: &str = "https://gast.antrag3000.de/";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Link {
    id: String,
    fingerabdruck: String,
    pruefwert: String,
    recht: String,
    /// Ablauf als Zeitpunkt, z. B. 2027-01-09T10:00:00.000Z
    bis: String,
}

fn hex(s: &str, n: usize) -> bool {
    s.len() == n && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl Link {
    pub(crate) fn pruefen(&self) -> Result<(), String> {
        let bis = self.bis.len() == 24 && self.bis.bytes().all(|b| b.is_ascii_digit() || b"-:.TZ".contains(&b));
        if hex(&self.id, 16) && hex(&self.fingerabdruck, 64) && hex(&self.pruefwert, 64) && ["ansehen", "bearbeiten"].contains(&self.recht.as_str()) && bis {
            return Ok(());
        }
        Err("Interner Fehler: Die Angaben zum Link stimmen nicht. Es wurde nichts gesendet.".into())
    }
}

/// Gastraum anmelden. „Teilen beenden“ beim Projekt löscht ihn beim Server mit.
#[tauri::command]
pub async fn gast_raum_setzen(zugang: Zugang, raum: String, projekt: String, schluessel: Schluessel) -> Result<(), String> {
    if !kennung_ok(&projekt) {
        return Err("Die Projekt-Kennung ist ungültig.".into());
    }
    senden(&zugang, &wurzel()?, Method::PUT, &projekt_pfad(&raum, "")?, Sendung::GastRaum { schluessel_id: &schluessel.id, gehoert_zu: &projekt }).await.map(drop)
}

/// Link anmelden. -> Adresse der Gast-Seite; den Rest hinter dem „#“ setzt das Fenster dazu.
#[tauri::command]
pub async fn gast_link_setzen(zugang: Zugang, raum: String, link: Link) -> Result<String, String> {
    link.pruefen()?;
    senden(&zugang, &wurzel()?, Method::PUT, &projekt_pfad(&raum, &format!("/links/{}", link.id))?, Sendung::GastLink(&link)).await?;
    Ok(SEITE.into())
}

/// Links des Gastraums beim Server (JSON): Fehlversuche, gesperrt, zuletzt benutzt.
#[tauri::command]
pub async fn gast_links(zugang: Zugang, raum: String) -> Result<String, String> {
    senden(&zugang, &wurzel()?, Method::GET, &projekt_pfad(&raum, "/links")?, Sendung::Nichts).await
}

/// Link sofort sperren; offene Leitungen damit enden.
#[tauri::command]
pub async fn gast_link_sperren(zugang: Zugang, raum: String, link_id: String) -> Result<(), String> {
    if !hex(&link_id, 16) {
        return Err("Die Link-Kennung ist ungültig.".into());
    }
    senden(&zugang, &wurzel()?, Method::DELETE, &projekt_pfad(&raum, &format!("/links/{link_id}"))?, Sendung::Nichts).await.map(drop)
}

/// Alle Stände und Bilder des Gastraums beim Server wegwerfen (ein Blatt wurde abgewählt).
#[tauri::command]
pub async fn gast_leeren(zugang: Zugang, raum: String) -> Result<(), String> {
    senden(&zugang, &wurzel()?, Method::DELETE, &projekt_pfad(&raum, "/inhalt")?, Sendung::Nichts).await.map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::teilen::{self, Art};
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
    use serde_json::{json, Value};

    #[test]
    fn nur_pruefwerte_zum_link_gehen_hinaus() {
        let gut = json!({ "id": "0123456789abcdef", "fingerabdruck": "a".repeat(64), "pruefwert": "b".repeat(64), "recht": "ansehen", "bis": "2027-01-09T10:00:00.000Z" });
        let lesen = |v: Value| serde_json::from_value::<Link>(v).map_err(|e| e.to_string()).and_then(|l| l.pruefen());
        lesen(gut.clone()).unwrap();
        for (feld, wert) in [("id", "0123"), ("fingerabdruck", "geheim"), ("pruefwert", "K7Q-F3M"), ("recht", "alles"), ("bis", "Mira aus Bern, Tel. 12345")] {
            let mut v = gut.clone();
            v[feld] = json!(wert);
            assert!(lesen(v).is_err(), "{feld}");
        }
        for feld in ["name", "code", "link", "schluessel"] {
            let mut v = gut.clone();
            v[feld] = json!("x");
            assert!(lesen(v).is_err(), "{feld} darf nicht mitreisen");
        }
    }

    /// Die Befehle dieser Datei gegen den ECHTEN Server-Code auf diesem Rechner.
    #[test]
    #[ignore = "braucht den lokalen Probe-Server: node tests/gastserver-probe.mjs --rust"]
    fn probe_gast_mit_lokalem_server() {
        let lies = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} fehlt"));
        assert_eq!(std::io::stdin().lines().next().expect("Startwort fehlt").unwrap(), "los");
        let (w, adresse) = (lies("PROBE_WURZEL"), lies("PROBE_A"));
        assert!(adresse.starts_with("http://127.0.0.1:"));
        let k = rcgen::generate_simple_self_signed(vec!["x".into()]).unwrap();
        let z = Zugang { adresse, ausweis_pem: format!("{}{}", k.key_pair.serialize_pem(), k.cert.pem()) };
        let (p, r, s) = ("probeprojekt1", "proberaum0001", teilen::neu());
        tauri::async_runtime::block_on(async {
            let raum = || an(&z, &w, Method::PUT, projekt_pfad(r, "").unwrap(), Sendung::GastRaum { schluessel_id: &s.id, gehoert_zu: p });
            raum().await.unwrap_err(); // Projekt noch nicht geteilt
            let ps = teilen::neu();
            an(&z, &w, Method::PUT, projekt_pfad(p, "").unwrap(), Sendung::Projekt { schluessel_id: &ps.id, schluessel_paket: None }).await.unwrap();
            raum().await.unwrap();
            raum().await.unwrap(); // noch einmal: in Ordnung
            let bis = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() / 86_400 + 10;
            let l = Link { id: "0123456789abcdef".into(), fingerabdruck: "a".repeat(64), pruefwert: "b".repeat(64), recht: "ansehen".into(), bis: tag(bis as i64) };
            let links = |m: &str| projekt_pfad(r, &format!("/links{m}")).unwrap();
            an(&z, &w, Method::PUT, links("/0123456789abcdef"), Sendung::GastLink(&l)).await.unwrap();
            let v: Value = serde_json::from_str(&an(&z, &w, Method::GET, links(""), Sendung::Nichts).await.unwrap()).unwrap();
            assert_eq!(v, json!({ "links": [{ "id": "0123456789abcdef", "gesperrt": false, "fehlversuche": 0, "zuletzt": "" }] }));
            an(&z, &w, Method::DELETE, projekt_pfad(r, "/inhalt").unwrap(), Sendung::Nichts).await.unwrap();
            an(&z, &w, Method::DELETE, links("/0123456789abcdef"), Sendung::Nichts).await.unwrap();
            assert_eq!(an(&z, &w, Method::GET, links(""), Sendung::Nichts).await.unwrap_err(), crate::ablage::NICHT_GETEILT, "ohne gültigen Link ist der Raum weg");
        });
    }

    async fn an(z: &Zugang, w: &str, art: Method, pfad: String, was: Sendung<'_>) -> Result<String, String> {
        senden(z, w, art, &pfad, was).await
    }

    /// Tag seit 1970 als Zeitpunkt (Kalender nach Howard Hinnant, „civil_from_days“).
    fn tag(t: i64) -> String {
        let z = t + 719_468;
        let (era, doe) = (z / 146_097, z % 146_097);
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let m = if mp < 10 { mp + 3 } else { mp - 9 };
        format!("{:04}-{m:02}-{:02}T10:00:00.000Z", yoe + era * 400 + (m <= 2) as i64, doy - (153 * mp + 2) / 5 + 1)
    }

    /// Browser und Programm lesen dieselben Pakete: tests/gastpakete.json enthält
    /// welche von beiden Seiten; hier öffnet Rust die aus dem Browser.
    #[test]
    fn pakete_aus_dem_browser() {
        let v: Value = serde_json::from_str(include_str!("../../tests/gastpakete.json")).unwrap();
        let (s, raum, bild) = (serde_json::from_value::<Schluessel>(v["schluessel"].clone()).unwrap(), v["raum"].as_str().unwrap(), v["bild"].as_str().unwrap());
        let b = |x: &str| B64.decode(v["browser"][x].as_str().unwrap()).unwrap();
        for art in [Art::Stand, Art::Live] {
            let (kopf, teile) = teilen::paket_oeffnen(&b(if art == Art::Stand { "stand" } else { "live" }), &s, raum, art).unwrap();
            assert_eq!(serde_json::from_str::<Value>(&kopf).unwrap(), json!({ "was": "Grüße" }));
            assert_eq!(teile, [vec![1, 2, 3], vec![], vec![255]]);
        }
        assert_eq!(teilen::bild_oeffnen(&b("bild"), &s, raum, bild).unwrap(), b"\x89PNG\r\n\x1a\nbild");
    }

    /// Neue Pakete für tests/gastpakete.json: cargo test pakete_schreiben -- --ignored --nocapture
    #[test]
    #[ignore = "nur zum Erzeugen der Vergleichsdatei"]
    fn pakete_schreiben() {
        let s = teilen::neu();
        let (raum, bild) = ("gastraum0123", "0123456789abcdef");
        let teile = [vec![1, 2, 3], vec![], vec![255]];
        let p = |art| B64.encode(teilen::paket_verschliessen(&s, raum, art, r#"{"was":"Grüße"}"#, &teile).unwrap());
        let b = B64.encode(teilen::bild_verschliessen(&s, raum, bild, b"\x89PNG\r\n\x1a\nbild".to_vec()).unwrap());
        println!("PAKETE{}", json!({ "schluessel": s, "raum": raum, "bild": bild, "rust": { "stand": p(Art::Stand), "live": p(Art::Live), "bild": b } }));
    }
}
