// ============================================================
// Dispo 3000 – Briefkasten für Abendberichte vom Handy (W5)
// ============================================================
//
// WAS: Die Abendspielleitung schreibt den Abendbericht auf dem Handy. Das
// Handy verschließt ihn (server/mitwirken/briefkasten.js), bevor er
// losgeht; der Server bewahrt nur Zeichensalat auf. Hier, auf dem
// Planungsrechner, wird er wieder geöffnet.
//
// WIE: Standardverfahren HPKE (RFC 9180) – genau dieselbe Einstellung wie auf
// dem Handy: P-256, HKDF-SHA256, AES-256-GCM. Bibliothek „hpke“ 0.15.3
// (rust-hpke, MIT/Apache, sehr verbreitet; bis Dispo 0.5.1 war es 0.13.0).
// Keine eigene Kryptografie: Wir rufen nur „Schlüsselpaar ableiten“ und
// „öffnen“ der Bibliothek auf.
//
// Schlüssel: Ein Paar je Planung auf diesem Computer (src/lib/briefkasten.js
// legt es mit `briefkasten_neu` an). Der ÖFFENTLICHE Teil (65 Byte) kommt
// in die Links der Mitwirkenden (Einwurfschlitz). Der PRIVATE Teil (32 Byte)
// bleibt Stufe 1 im Tresor dieses Computers und verlässt ihn nie.
//
// Ob Handy und Rust zusammenpassen, prüft ein echter Bericht, den die
// Handy-Seite verschlossen hat (testdaten/briefkasten_vektor.json, erzeugt
// von tools/briefkasten-vektor.mjs) – siehe Tests unten. Ob Schlüssel und
// Berichte aus Dispo 0.5.1 und älter weiter aufgehen, prüft ein zweiter fester
// Fall, geschrieben mit hpke 0.13.0 (testdaten/briefkasten_hpke013.json).

use hpke::{aead::AesGcm256, kdf::HkdfSha256, kem::DhP256HkdfSha256, Deserializable, Kem as KemTrait, OpModeR, Serializable};

type Kem = DhP256HkdfSha256;

/// Kennzeichen des Verfahrens – gleich in server/mitwirken/briefkasten.js.
pub const INFO: &[u8] = b"Dispo 3000 Abendbericht v1";

/// Neues Schlüsselpaar aus 32 Byte Zufall des Betriebssystems.
/// -> (privat 32 Byte, öffentlich 65 Byte)
///
/// WARUM „ableiten“ statt „erzeugen“: Das Ableiten aus Zufall ist Teil des
/// Standards (DeriveKeyPair) und braucht keinen eigenen Zufallsgenerator in
/// der Bibliothek – den Zufall liefert getrandom (das Betriebssystem).
pub fn neues_schluesselpaar() -> Result<(Vec<u8>, Vec<u8>), String> {
    let mut ikm = [0u8; 32];
    getrandom::fill(&mut ikm).map_err(|_| "Kein Zufall vom Betriebssystem verfügbar.".to_string())?;
    let paar = schluesselpaar_aus(&ikm);
    zeroize::Zeroize::zeroize(&mut ikm);
    Ok(paar)
}

/// Antwort von `briefkasten_neu` an die Oberfläche (Bytes; die Oberfläche
/// schreibt sie als kurzen Text in den Tresor).
#[derive(serde::Serialize)]
pub struct NeuesPaar {
    privat: Vec<u8>,
    oeffentlich: Vec<u8>,
}

/// Befehl für die Oberfläche (W5-1): neues Briefkasten-Schlüsselpaar.
///
/// WARUM hier in Rust und nicht im Browser-Teil: Das Handy und der Rust-Test
/// prüfen genau dieses Ableiten (DeriveKeyPair aus RFC 9180). So entsteht der
/// Schlüssel mit derselben Bibliothek, die ihn später zum Öffnen benutzt. Der
/// private Teil geht nur an die eigene Oberfläche (im selben Programm) und
/// wird dort im verschlüsselten Tresor gespeichert – nie ins Netz.
#[tauri::command]
pub fn briefkasten_neu() -> Result<NeuesPaar, String> {
    let (privat, oeffentlich) = neues_schluesselpaar()?;
    Ok(NeuesPaar { privat, oeffentlich })
}

/// Schlüsselpaar aus einem Startwert (für neues_schluesselpaar und Tests).
pub fn schluesselpaar_aus(ikm: &[u8]) -> (Vec<u8>, Vec<u8>) {
    let (privat, oeffentlich) = Kem::derive_keypair(ikm);
    (privat.to_bytes().to_vec(), oeffentlich.to_bytes().to_vec())
}

/// Befehl für die Oberfläche (W5-4): einen Bericht aus dem Briefkasten öffnen.
/// Alles kommt als Bytes (die Oberfläche wandelt den base64url-Text um).
/// WARUM die Bindung von der Oberfläche: Sie rechnet sie aus IHREN
/// Unterlagen (Abend + Fingerabdruck des Links), nicht aus dem, was der
/// Server sagt – passt beides nicht zusammen, geht der Bericht nicht auf.
/// -> Klartext (JSON vom Handy, geprüft wird er in der Oberfläche).
#[tauri::command]
pub fn bericht_oeffnen(privat: Vec<u8>, enc: Vec<u8>, text: Vec<u8>, bindung: String) -> Result<String, String> {
    if text.len() > 32 * 1024 {
        return Err("Bericht ist zu groß.".into());
    }
    let mut privat = privat;
    let erg = oeffnen(&privat, &enc, &text, bindung.as_bytes());
    zeroize::Zeroize::zeroize(&mut privat);
    erg
}

/// Einen verschlossenen Bericht öffnen. bindung = Abend + Link (muss genau
/// so sein wie beim Verschließen, sonst Fehler). -> Klartext (UTF-8).
pub fn oeffnen(privat: &[u8], enc: &[u8], text: &[u8], bindung: &[u8]) -> Result<String, String> {
    let schluessel = <Kem as KemTrait>::PrivateKey::from_bytes(privat).map_err(|_| "Briefkasten-Schlüssel ist beschädigt.".to_string())?;
    let einmal = <Kem as KemTrait>::EncappedKey::from_bytes(enc).map_err(|_| "Bericht ist beschädigt.".to_string())?;
    let klar = hpke::single_shot_open::<AesGcm256, HkdfSha256, Kem>(&OpModeR::Base, &schluessel, &einmal, INFO, text, bindung)
        .map_err(|_| "Bericht lässt sich nicht öffnen (falscher Schlüssel, verändert oder für einen anderen Abend).".to_string())?;
    String::from_utf8(klar).map_err(|_| "Bericht ist kein lesbarer Text.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    struct Vektor {
        ikm: Vec<u8>,
        oeffentlich: Vec<u8>,
        enc: Vec<u8>,
        text: Vec<u8>,
        bindung: String,
        inhalt: String,
    }

    fn vektor() -> Vektor {
        let v: serde_json::Value = serde_json::from_str(include_str!("../testdaten/briefkasten_vektor.json")).unwrap();
        let h = |k: &str| hex(v[k].as_str().unwrap());
        Vektor { ikm: h("ikm_hex"), oeffentlich: h("oeffentlich_hex"), enc: h("enc_hex"), text: h("text_hex"), bindung: v["bindung"].as_str().unwrap().into(), inhalt: v["inhalt"].as_str().unwrap().into() }
    }

    #[test]
    fn handy_und_rust_leiten_denselben_schluessel_ab() {
        let v = vektor();
        let (privat, oeffentlich) = schluesselpaar_aus(&v.ikm);
        assert_eq!(privat.len(), 32);
        assert_eq!(oeffentlich, v.oeffentlich, "öffentlicher Teil wie auf dem Handy berechnet");
    }

    #[test]
    fn oeffnet_was_das_handy_verschlossen_hat() {
        let v = vektor();
        let (privat, _) = schluesselpaar_aus(&v.ikm);
        assert_eq!(oeffnen(&privat, &v.enc, &v.text, v.bindung.as_bytes()).unwrap(), v.inhalt);
        assert!(v.inhalt.contains("„Ä Ö Ü ß“ 🎭"), "Umlaute und Zeichen kommen heil an");
    }

    #[test]
    fn falscher_abend_falscher_schluessel_oder_veraendert_geht_nicht() {
        let v = vektor();
        let (privat, _) = schluesselpaar_aus(&v.ikm);
        assert!(oeffnen(&privat, &v.enc, &v.text, b"abendbericht\nvorstellung-2\nab12cd").is_err(), "anderer Abend");
        let (fremd, _) = schluesselpaar_aus(&[7u8; 32]);
        assert!(oeffnen(&fremd, &v.enc, &v.text, v.bindung.as_bytes()).is_err(), "anderer Briefkasten");
        let mut kaputt = v.text.clone();
        kaputt[0] ^= 1;
        assert!(oeffnen(&privat, &v.enc, &kaputt, v.bindung.as_bytes()).is_err(), "verändert");
        assert!(oeffnen(&privat, &v.enc[..10], &v.text, v.bindung.as_bytes()).is_err(), "Einmal-Schlüssel abgeschnitten");
        assert!(oeffnen(&[0u8; 5], &v.enc, &v.text, v.bindung.as_bytes()).is_err(), "kaputter privater Schlüssel");
    }

    /// Schlüsselpaar und Bericht aus der Zeit vor der Umstellung (hpke 0.13.0).
    /// WARUM fest abgelegt: So merkt es jeder künftige Wechsel der Bibliothek
    /// sofort, wenn alte Berichte nicht mehr aufgingen.
    #[test]
    fn schluessel_und_bericht_von_hpke_0_13_gehen_weiter_auf() {
        let v: serde_json::Value = serde_json::from_str(include_str!("../testdaten/briefkasten_hpke013.json")).unwrap();
        let h = |k: &str| hex(v[k].as_str().unwrap());
        let (privat, oeffentlich) = schluesselpaar_aus(&h("ikm_hex"));
        assert_eq!(privat, h("privat_hex"), "gleicher privater Teil");
        assert_eq!(oeffentlich, h("oeffentlich_hex"), "gleicher öffentlicher Teil");
        // Der gespeicherte private Teil wird unverändert geladen und passt weiter
        // zum öffentlichen Teil, der schon in Links steht.
        let geladen = <Kem as KemTrait>::PrivateKey::from_bytes(&h("privat_hex")).unwrap();
        assert_eq!(geladen.to_bytes().to_vec(), h("privat_hex"));
        assert_eq!(Kem::sk_to_pk(&geladen).to_bytes().to_vec(), h("oeffentlich_hex"));
        let klar = oeffnen(&h("privat_hex"), &h("enc_hex"), &h("text_hex"), v["bindung"].as_str().unwrap().as_bytes()).unwrap();
        assert_eq!(klar, v["inhalt"].as_str().unwrap());
    }

    #[test]
    fn neue_schluessel_sind_jedes_mal_anders() {
        let (a, pa) = neues_schluesselpaar().unwrap();
        let (b, _) = neues_schluesselpaar().unwrap();
        assert_ne!(a, b);
        assert_eq!((a.len(), pa.len(), pa[0]), (32, 65, 4));
    }
}
