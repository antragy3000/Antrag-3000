// ============================================================
// Brainstorm 3000 – Schlüsselpaar dieses Computers
// ============================================================
//
// WAS: Teilt man ein Projekt nur mit „Bestimmten Geräten“, wird der
// Projekt-Schlüssel für jeden gewählten Computer EINZELN verschlossen. Dafür
// hat jedes Brainstorm ein eigenes Schlüsselpaar: Der öffentliche Teil steht in
// der (verschlossenen) Geräteliste des Teams, der private bleibt im Tresor
// dieses Computers (Stufe 1) und verlässt ihn nie.
//
// WIE: Standardverfahren HPKE (RFC 9180) mit derselben Bibliothek und
// Einstellung wie der Briefkasten in Dispo 3000: P-256, HKDF-SHA256,
// AES-256-GCM. Keine eigene Kryptografie. Hier im „Auth“-Modus: Ein Päckchen
// geht nur auf, wenn es WIRKLICH vom genannten Absender stammt.
//
// BINDUNG: Team, Projekt, Schlüssel-Kennung, Nummer, Absender, Empfänger und
// die Liste aller Beteiligten gehen fest in die Rechnung ein. Ändert jemand
// eines davon, geht das Päckchen nicht mehr auf.
//
// KENNUNG: Die Kennung eines Computers ist der Fingerabdruck seines
// öffentlichen Schlüssels. So kann niemand unter einer bekannten Kennung einen
// anderen Schlüssel unterschieben.

use std::convert::Infallible;

use hpke::rand_core::{TryCryptoRng, TryRng};
use hpke::{aead::AesGcm256, kdf::HkdfSha256, kem::DhP256HkdfSha256, Deserializable, Kem as KemTrait, OpModeR, OpModeS, Serializable};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::uebergabe::hex;

type Kem = DhP256HkdfSha256;
type Privat = <Kem as KemTrait>::PrivateKey;
type Oeffentlich = <Kem as KemTrait>::PublicKey;

/// Kennzeichen des Verfahrens, steht vorn in jeder Bindung.
const VERFAHREN: &str = "a3k/brainstorm-geraet/1";

/// Dieser Computer, so wie er im Tresor liegt (Hex). Absichtlich ohne `Debug`:
/// Der private Teil soll nie in einer Meldung landen.
#[derive(Serialize, Deserialize, Clone)]
pub struct Geraet {
    pub id: String,
    pub oeffentlich: String,
    pub privat: String,
}

/// Ein anderer Computer: nur Öffentliches.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Bekannt {
    pub id: String,
    pub oeffentlich: String,
}

fn kaputt() -> String {
    "Der Schlüssel eines Computers ist beschädigt.".into()
}

fn aus_hex(s: &str, laenge: usize) -> Result<Zeroizing<Vec<u8>>, String> {
    if s.len() != 2 * laenge || !s.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) {
        return Err(kaputt());
    }
    (0..laenge).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).map_err(|_| kaputt())).collect::<Result<Vec<_>, _>>().map(Zeroizing::new)
}

/// Öffentlichen Schlüssel lesen und prüfen (liegt er wirklich auf der Kurve?).
fn oeffentlich_lesen(s: &str) -> Result<(Oeffentlich, Zeroizing<Vec<u8>>), String> {
    let b = aus_hex(s, 65)?;
    Ok((Oeffentlich::from_bytes(&b).map_err(|_| kaputt())?, b))
}

/// Kennung zu einem öffentlichen Schlüssel: die ersten 16 Byte von SHA-256.
pub fn kennung(oeffentlich: &str) -> Result<String, String> {
    let (_, b) = oeffentlich_lesen(oeffentlich)?;
    Ok(hex(&ring::digest::digest(&ring::digest::SHA256, &b).as_ref()[..16]))
}

pub fn kennung_ok(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

impl Bekannt {
    fn lesen(&self) -> Result<Oeffentlich, String> {
        if kennung(&self.oeffentlich)? != self.id {
            return Err(kaputt());
        }
        Ok(oeffentlich_lesen(&self.oeffentlich)?.0)
    }
}

impl Geraet {
    fn paar(&self) -> Result<(Privat, Oeffentlich), String> {
        let privat = Privat::from_bytes(&aus_hex(&self.privat, 32)?).map_err(|_| kaputt())?;
        let oeffentlich = Kem::sk_to_pk(&privat);
        // Passen die Teile zusammen? Sonst wüssten die anderen einen falschen.
        if hex(&oeffentlich.to_bytes()) != self.oeffentlich || kennung(&self.oeffentlich)? != self.id {
            return Err(kaputt());
        }
        Ok((privat, oeffentlich))
    }
    /// Der öffentliche Teil, geprüft.
    pub fn bekannt(&self) -> Result<Bekannt, String> {
        self.paar()?;
        Ok(Bekannt { id: self.id.clone(), oeffentlich: self.oeffentlich.clone() })
    }
}

/// Neues Paar für diesen Computer (Zufall vom Betriebssystem). Gehört in den Tresor.
#[tauri::command]
pub fn geraet_neu() -> Result<Geraet, String> {
    let mut ikm = Zeroizing::new([0u8; 32]);
    getrandom::fill(ikm.as_mut()).map_err(|_| "Kein Zufall vom Betriebssystem verfügbar.".to_string())?;
    let (privat, oeffentlich) = Kem::derive_keypair(ikm.as_ref());
    let oeffentlich = hex(&oeffentlich.to_bytes());
    let privat = Zeroizing::new(privat.to_bytes().to_vec());
    Ok(Geraet { id: kennung(&oeffentlich)?, oeffentlich, privat: hex(&privat) })
}

/// Wozu ein Päckchen gehört. Beide Seiten rechnen das aus IHREN Unterlagen.
pub struct Bindung<'a> {
    pub konto: &'a str,
    pub projekt: &'a str,
    pub schluessel_id: &'a str,
    pub nummer: u64,
    pub absender: &'a str,
    pub empfaenger: &'a str,
    pub alle: &'a [String],
}

impl Bindung<'_> {
    /// Als JSON-Liste: So kann kein Feld in das nächste hineinragen.
    fn bytes(&self) -> Vec<u8> {
        serde_json::json!([VERFAHREN, self.konto, self.projekt, self.schluessel_id, self.nummer, self.absender, self.empfaenger, self.alle]).to_string().into_bytes()
    }
}

/// Zufall vom Betriebssystem für die Bibliothek. Fällt er aus, merken wir es
/// uns; das Päckchen wird dann weggeworfen statt verschickt.
struct Zufall {
    fehlt: bool,
}
impl TryRng for Zufall {
    type Error = Infallible;
    fn try_next_u32(&mut self) -> Result<u32, Infallible> {
        let mut b = [0; 4];
        self.try_fill_bytes(&mut b)?;
        Ok(u32::from_le_bytes(b))
    }
    fn try_next_u64(&mut self) -> Result<u64, Infallible> {
        let mut b = [0; 8];
        self.try_fill_bytes(&mut b)?;
        Ok(u64::from_le_bytes(b))
    }
    fn try_fill_bytes(&mut self, ziel: &mut [u8]) -> Result<(), Infallible> {
        if getrandom::fill(ziel).is_err() {
            self.fehlt = true;
        }
        Ok(())
    }
}
impl TryCryptoRng for Zufall {}

/// Für EINEN Empfänger verschließen. -> (Einmal-Schlüssel, Päckchen)
pub fn verschliessen(ich: &Geraet, fuer: &Bekannt, b: &Bindung, klar: &[u8]) -> Result<(Vec<u8>, Vec<u8>), String> {
    let mut zufall = Zufall { fehlt: false };
    let (enc, text) = hpke::single_shot_seal_with_rng::<AesGcm256, HkdfSha256, Kem>(&OpModeS::Auth(ich.paar()?), &fuer.lesen()?, &b.bytes(), klar, b"", &mut zufall)
        .map_err(|_| "Der Projekt-Schlüssel ließ sich nicht verschließen.".to_string())?;
    if zufall.fehlt {
        return Err("Kein Zufall vom Betriebssystem verfügbar.".into());
    }
    Ok((enc.to_bytes().to_vec(), text))
}

/// Päckchen an diesen Computer öffnen. Geht nur auf, wenn `von` es verschlossen hat.
pub fn oeffnen(ich: &Geraet, von: &Bekannt, b: &Bindung, enc: &[u8], text: &[u8]) -> Result<Zeroizing<Vec<u8>>, String> {
    let falsch = || "Der Schlüssel dieses Projekts stammt nicht von dem Computer, der als Absender dabeisteht, oder er ist beschädigt.".to_string();
    let enc = <Kem as KemTrait>::EncappedKey::from_bytes(enc).map_err(|_| falsch())?;
    hpke::single_shot_open::<AesGcm256, HkdfSha256, Kem>(&OpModeR::Auth(von.lesen()?), &ich.paar()?.0, &enc, &b.bytes(), text, b"").map(Zeroizing::new).map_err(|_| falsch())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nur_der_empfaenger_und_nur_vom_absender() {
        let (a, b, c) = (geraet_neu().unwrap(), geraet_neu().unwrap(), geraet_neu().unwrap());
        assert_eq!((a.privat.len(), a.oeffentlich.len(), a.id.len()), (64, 130, 32));
        assert_ne!(a.privat, b.privat);
        let alle = vec![a.id.clone(), b.id.clone()];
        let bindung = |nummer, konto| Bindung { konto, projekt: "p1", schluessel_id: "s", nummer, absender: &a.id, empfaenger: &b.id, alle: &alle };
        let (ab, bb, cb) = (a.bekannt().unwrap(), b.bekannt().unwrap(), c.bekannt().unwrap());
        let (enc, text) = verschliessen(&a, &bb, &bindung(7, "K"), b"geheim").unwrap();
        assert_eq!(oeffnen(&b, &ab, &bindung(7, "K"), &enc, &text).unwrap().as_slice(), b"geheim");
        assert!(oeffnen(&c, &ab, &bindung(7, "K"), &enc, &text).is_err(), "anderer Computer");
        assert!(oeffnen(&b, &cb, &bindung(7, "K"), &enc, &text).is_err(), "anderer Absender");
        assert!(oeffnen(&b, &ab, &bindung(8, "K"), &enc, &text).is_err(), "andere Nummer");
        assert!(oeffnen(&b, &ab, &bindung(7, "X"), &enc, &text).is_err(), "anderes Team");
        // C schreibt A als Absender hin: ohne As privaten Schlüssel geht es nicht auf.
        let (enc, text) = verschliessen(&c, &bb, &bindung(7, "K"), b"falsch").unwrap();
        assert!(oeffnen(&b, &ab, &bindung(7, "K"), &enc, &text).is_err(), "gefälschter Absender");
        // Zweimal dasselbe sieht jedes Mal anders aus.
        assert_ne!(verschliessen(&a, &bb, &bindung(7, "K"), b"x").unwrap(), verschliessen(&a, &bb, &bindung(7, "K"), b"x").unwrap());
    }

    #[test]
    fn die_kennung_haengt_am_schluessel() {
        let (a, b) = (geraet_neu().unwrap(), geraet_neu().unwrap());
        let vertauscht = Bekannt { id: a.id.clone(), oeffentlich: b.oeffentlich.clone() };
        let bindung = Bindung { konto: "K", projekt: "p", schluessel_id: "s", nummer: 1, absender: &a.id, empfaenger: &a.id, alle: &[] };
        assert!(verschliessen(&a, &vertauscht, &bindung, b"x").is_err());
        assert!(Geraet { privat: b.privat.clone(), ..a.clone() }.bekannt().is_err(), "Teile verschiedener Paare");
        // Kein Punkt auf der Kurve, falsche Länge, Großbuchstaben
        for x in [format!("04{}", "11".repeat(64)), "04".into(), a.oeffentlich.to_uppercase()] {
            assert!(kennung(&x).is_err());
        }
    }

    // Prüfwerte aus RFC 9180 (test-vectors.json der CFRG, Commit 5f503c5) für
    // genau unser Verfahren: Auth-Modus, P-256, HKDF-SHA256, AES-256-GCM.
    const RFC_INFO: &str = "4f6465206f6e2061204772656369616e2055726e";
    const RFC_IKMR: &str = "3c56756948f1c27aed3eb27a923c891dc073eccf94bb6c1b64a8bfaa95f1f8f7";
    const RFC_IKMS: &str = "0f3def8cc45967f86c566f2c2a7decedff0d5f8b20a34ab65318144c80cb6b2b";
    const RFC_IKME: &str = "d6c49e442aad90bcc1bc0d166e5c4d3df845c803ba08b8a4d891af2eeae4f97e";
    const RFC_SKRM: &str = "d9f10996a02cd6c9dbda1d1f225f18f781ea3c893b8c2a6cb2e266e59f3cd9a9";
    const RFC_SKSM: &str = "6e7b14befe49443dc501def1cc2f0f293d9c5cfa045a23e9a2e0e7703b42705d";
    const RFC_PKRM: &str = "04cd38ef80923e26f157e06c9887f80177c97e1005a41104127271237f946df22eda13d40801bce6184f1a631c44b0807a1a5e8d039975ed0f6079fcbd2dfe6652";
    const RFC_PKSM: &str = "04ece9b48cc98ee03ba742fe1218a3fbec960cc34b6e1defdcd3285276f39028e95b90f9526607565888766a1101f429dc3ec87364b5c8c613f0a081881950427f";
    const RFC_ENC: &str = "04a7aeac79fda402674ef247c12d6f5fdfd21498d896b67ff04ec181382d4516b7662be32b4a2ae817c2d57104ecb6fcaa527438939810612d1b3d0af36ffc66ce";
    const RFC_AAD: &str = "436f756e742d30";
    const RFC_CT: &str = "59b9890aabf94c1d502c39d8d356989ab0880ed43e984255db7b32a8d7b0ad5beba799a4ec326a0ddca3dd5e5d";
    const RFC_PT: &str = "4265617574792069732074727574682c20747275746820626561757479";

    fn bytes(s: &str) -> Vec<u8> {
        (0..s.len() / 2).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap()).collect()
    }

    /// Schlüssel aus dem Anfangswert ableiten und das Päckchen aus dem RFC öffnen.
    #[test]
    fn pruefwerte_aus_rfc_9180() {
        for (ikm, sk, pk) in [(RFC_IKMR, RFC_SKRM, RFC_PKRM), (RFC_IKMS, RFC_SKSM, RFC_PKSM)] {
            let (privat, oeffentlich) = Kem::derive_keypair(&bytes(ikm));
            assert_eq!((hex(&privat.to_bytes()), hex(&oeffentlich.to_bytes())), (sk.to_string(), pk.to_string()));
        }
        let enc = <Kem as KemTrait>::EncappedKey::from_bytes(&bytes(RFC_ENC)).unwrap();
        let privat = Privat::from_bytes(&bytes(RFC_SKRM)).unwrap();
        let auf = |von: &str| hpke::single_shot_open::<AesGcm256, HkdfSha256, Kem>(&OpModeR::Auth(oeffentlich_lesen(von).unwrap().0), &privat, &enc, &bytes(RFC_INFO), &bytes(RFC_CT), &bytes(RFC_AAD));
        assert_eq!(hex(&auf(RFC_PKSM).unwrap()), RFC_PT);
        assert!(auf(RFC_PKRM).is_err(), "falscher Absender");

        // Verschließen mit dem „Zufall“ aus dem RFC: Byte für Byte dasselbe.
        struct Fest;
        impl TryRng for Fest {
            type Error = Infallible;
            fn try_next_u32(&mut self) -> Result<u32, Infallible> {
                unreachable!()
            }
            fn try_next_u64(&mut self) -> Result<u64, Infallible> {
                unreachable!()
            }
            fn try_fill_bytes(&mut self, ziel: &mut [u8]) -> Result<(), Infallible> {
                ziel.copy_from_slice(&bytes(RFC_IKME));
                Ok(())
            }
        }
        impl TryCryptoRng for Fest {}
        let absender = (Privat::from_bytes(&bytes(RFC_SKSM)).unwrap(), oeffentlich_lesen(RFC_PKSM).unwrap().0);
        let (enc, ct) = hpke::single_shot_seal_with_rng::<AesGcm256, HkdfSha256, Kem>(&OpModeS::Auth(absender), &oeffentlich_lesen(RFC_PKRM).unwrap().0, &bytes(RFC_INFO), &bytes(RFC_PT), &bytes(RFC_AAD), &mut Fest).unwrap();
        assert_eq!((hex(&enc.to_bytes()), hex(&ct)), (RFC_ENC.to_string(), RFC_CT.to_string()));
    }

    /// Austausch zwischen zwei Fassungen der Bibliothek über eine Datei.
    #[derive(Serialize, Deserialize)]
    struct Probe {
        a: Geraet,
        b: Geraet,
        nummer: u64,
        enc: String,
        text: String,
        klar: String,
    }
    fn probe_bindung(p: &Probe) -> (Vec<String>, u64) {
        (vec![p.a.id.clone(), p.b.id.clone()], p.nummer)
    }
    fn probe_pruefen(p: &Probe) {
        let (alle, nummer) = probe_bindung(p);
        let b = |nummer| Bindung { konto: "K-ü", projekt: "projekt1", schluessel_id: "5a", nummer, absender: &p.a.id, empfaenger: &p.b.id, alle: &alle };
        let (enc, text) = (bytes(&p.enc), bytes(&p.text));
        let (von, falsch) = (p.a.bekannt().unwrap(), p.b.bekannt().unwrap());
        assert_eq!(hex(&oeffnen(&p.b, &von, &b(nummer), &enc, &text).unwrap()), p.klar);
        assert!(oeffnen(&p.b, &falsch, &b(nummer), &enc, &text).is_err(), "falscher Absender");
        assert!(oeffnen(&p.b, &von, &b(nummer + 1), &enc, &text).is_err(), "andere Nummer");
    }

    #[test]
    #[ignore = "schreibt Päckchen nach PROBE_TAUSCH, zum Öffnen mit einer anderen Fassung der Bibliothek"]
    fn probe_tausch_schreiben() {
        let alle: Vec<Probe> = (1..=20)
            .map(|nummer| {
                let mut p = Probe { a: geraet_neu().unwrap(), b: geraet_neu().unwrap(), nummer, enc: String::new(), text: String::new(), klar: hex(&[nummer as u8; 32]) };
                let (liste, _) = probe_bindung(&p);
                let b = Bindung { konto: "K-ü", projekt: "projekt1", schluessel_id: "5a", nummer, absender: &p.a.id, empfaenger: &p.b.id, alle: &liste };
                let (enc, text) = verschliessen(&p.a, &p.b.bekannt().unwrap(), &b, &bytes(&p.klar)).unwrap();
                (p.enc, p.text) = (hex(&enc), hex(&text));
                p
            })
            .collect();
        std::fs::write(std::env::var("PROBE_TAUSCH").unwrap(), serde_json::to_string(&alle).unwrap()).unwrap();
    }

    #[test]
    #[ignore = "öffnet Päckchen aus PROBE_TAUSCH, geschrieben mit einer anderen Fassung der Bibliothek"]
    fn probe_tausch_lesen() {
        let alle: Vec<Probe> = serde_json::from_str(&std::fs::read_to_string(std::env::var("PROBE_TAUSCH").unwrap()).unwrap()).unwrap();
        assert_eq!(alle.len(), 20);
        alle.iter().for_each(probe_pruefen);
    }
}
