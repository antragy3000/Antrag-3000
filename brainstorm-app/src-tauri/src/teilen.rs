// ============================================================
// Brainstorm 3000 – Teilen, Teil B7a: Schlüssel und verschlossene Pakete
// ============================================================
//
// WAS: Ein Projekt, das man ausdrücklich teilt, geht nur verschlossen auf den
// Team-Server. Diese Datei macht aus dem Inhalt eines Projekts ein Paket, das
// der Server nicht lesen kann, und öffnet solche Pakete wieder. Ins Netz
// schickt sie selbst nichts; das kommt in einem späteren Schritt dazu.
//
// DREI SCHLÜSSEL (je 32 Byte Zufall, AES-256-GCM):
// - Projekt-Schlüssel: gilt nur für EIN Projekt. Damit wird alles verschlossen,
//   was zum Projekt gehört (Blätter, Personen und Räume, Bilder).
// - Brainstorm-Team-Schlüssel: haben alle Brainstorm-Rechner des Teams. Ist ein
//   Projekt „fürs ganze Team“ geteilt, liegt dessen Projekt-Schlüssel damit
//   verschlossen auf dem Server. Es ist NICHT der Schlüssel von Dispo:
//   Schlüssel wandern nie von Programm zu Programm (CLAUDE.md, Grundprinzip 5).
// - 12-stelliger Einmal-Code: Ist ein Projekt „nur für Eingeladene“, bekommt
//   jede eingeladene Person eine Einladungs-Datei, die mit so einem Code
//   verschlossen ist. Den Code sagt man ihr auf einem anderen Weg.
//
// WARUM keine eigene Kryptografie: Wie Dispo 3000 benutzen wir die geprüfte
// Übergabe-Datei aus Papierkram (uebergabe.rs, unverändert eingebunden):
//   - Paket und Projekt-Schlüssel fürs Team = dort „Postfach-Nachricht“
//   - Einladung zu einem Projekt           = dort „Kopplungs-Angebot“
// Im verschlossenen Inhalt steht zusätzlich, WOFÜR er gedacht ist („zweck“)
// und zu welchem Projekt er gehört. So lässt sich nichts vertauschen: Kein
// Dispo-Plan und kein Paket eines anderen Projekts gilt hier als unseres.

use crate::uebergabe;
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

const PAKET_ZWECK: &str = "brainstorm-projekt";
const SCHLUESSEL_ZWECK: &str = "brainstorm-projektschluessel";
const EINLADUNG_ZWECK: &str = "brainstorm-projekt-einladung";
/// Aufbau-Nummer des verschlossenen Inhalts. Höher = neuere Brainstorm-Version.
const FORMAT: u64 = 1;
/// Obergrenze für ein Paket mit dem Stand eines Projekts (Blätter, Personen).
pub const MAX_STAND: usize = 4 * 1024 * 1024;
/// Obergrenze für ein Paket mit einem Bild (Bilder sind schon auf 2048 Punkte verkleinert).
pub const MAX_BILD: usize = 8 * 1024 * 1024;
/// Obergrenze für eine Live-Nachricht (wie server/api: brainstorm_live.rs).
pub const MAX_LIVE: usize = 256 * 1024;
/// Projekt-Name in der Einladung (nur zur Anzeige beim Annehmen).
const MAX_NAME: usize = 80;

/// Ein Schlüssel als Hex-Text, so wie die Oberfläche ihn im Tresor ablegt.
/// Stufe 1: steht nie im Klartext in einem Paket, das den Rechner verlässt.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Schluessel {
    /// Kennung (16 Byte Zufall, kein Geheimnis): damit erkennt man, mit
    /// welchem Schlüssel ein Paket verschlossen ist, ohne es zu öffnen.
    pub id: String,
    /// Der geheime Wert (32 Byte).
    pub wert: String,
}

/// Was in einem Paket steckt.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Art {
    /// Stand des Projekts: Name, Blätter, Personen und Räume.
    Stand,
    /// Ein Bild des Projekts.
    Bild,
    /// Änderung oder Mauszeiger, sofort weitergereicht und nirgends gespeichert.
    Live,
}

impl Art {
    fn wort(self) -> &'static str {
        match self {
            Art::Stand => "stand",
            Art::Bild => "bild",
            Art::Live => "live",
        }
    }
    fn grenze(self) -> usize {
        match self {
            Art::Stand => MAX_STAND,
            Art::Bild => MAX_BILD,
            Art::Live => MAX_LIVE,
        }
    }
}

/// Neuer Schlüssel (Zufall vom Betriebssystem) – für ein Projekt oder fürs Team.
pub fn neu() -> Schluessel {
    let k = uebergabe::kopplung_erzeugen();
    Schluessel { id: uebergabe::hex(&k.id), wert: uebergabe::hex(k.schluessel.as_ref()) }
}

/// Kennungen von Projekten, Bildern usw.: wie kennung.js sie macht (a–z, 0–9).
pub fn kennung_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

fn bytes_aus(s: &Schluessel) -> Result<([u8; uebergabe::KOPPLUNG_ID_LAENGE], Zeroizing<[u8; 32]>), String> {
    let kaputt = || "Der Schlüssel dieses geteilten Projekts ist beschädigt.".to_string();
    let id = uebergabe::id_aus_hex(&s.id).map_err(|_| kaputt())?;
    let wert = uebergabe::schluessel_aus_hex(&s.wert).map_err(|_| kaputt())?;
    Ok((id, wert))
}

/// Kennung des Schlüssels, mit dem ein Paket verschlossen ist (ohne Öffnen).
pub fn schluessel_id(bytes: &[u8]) -> Result<String, String> {
    uebergabe::post_kopplung_id(bytes).map(|id| uebergabe::hex(&id)).map_err(|_| "Das Paket ist beschädigt.".to_string())
}

/// Ist das ein verschlossenes Paket (Kopf stimmt)? Letzte Kontrolle vor dem
/// Senden: Was das nicht besteht, darf nie ins Netz (Wächter).
pub fn ist_verschlossen(bytes: &[u8]) -> bool {
    schluessel_id(bytes).is_ok()
}

/// Gemeinsamer Teil: JSON-Inhalt mit Schlüssel verschließen.
fn verschliessen(s: &Schluessel, inhalt: &serde_json::Value, teile: &[Vec<u8>], grenze: usize) -> Result<Vec<u8>, String> {
    let (id, wert) = bytes_aus(s)?;
    // Das Übergabe-Format verlangt im Inhalt die Liste „dateien“ mit der
    // Größe jedes angehängten Teils (es schneidet danach wieder auseinander).
    let mut inhalt = inhalt.clone();
    inhalt["dateien"] = teile.iter().map(|t| serde_json::json!({ "groesse": t.len() })).collect();
    let text = inhalt.to_string();
    let gesamt = text.len() + teile.iter().map(Vec::len).sum::<usize>();
    if gesamt > grenze - 1024 {
        return Err(format!("Das ist zu groß zum Teilen (mehr als {} MB).", grenze / 1024 / 1024));
    }
    uebergabe::post_verpacken(&id, &wert, &text, teile)
}

/// Gemeinsamer Teil: Paket öffnen und Zweck, Format und Projekt prüfen.
fn oeffnen(bytes: &[u8], s: &Schluessel, zweck: &str, projekt: &str, grenze: usize) -> Result<(serde_json::Value, Vec<Vec<u8>>), String> {
    let beschaedigt = || "Ein Paket dieses geteilten Projekts ist beschädigt.".to_string();
    if bytes.len() > grenze {
        return Err(beschaedigt());
    }
    let (id, wert) = bytes_aus(s)?;
    // Erst die Kennung vergleichen: Ein anderer Schlüssel ist kein „beschädigt“.
    if schluessel_id(bytes)? != uebergabe::hex(&id) {
        return Err("Dieses Paket ist mit einem anderen Schlüssel verschlossen. Vielleicht wurde das Projekt neu verschlossen; dann brauchst du eine neue Einladung.".into());
    }
    let (inhalt, teile) = uebergabe::post_auspacken(bytes, &wert).map_err(|_| beschaedigt())?;
    let v: serde_json::Value = serde_json::from_str(&inhalt).map_err(|_| beschaedigt())?;
    if v["zweck"] != zweck {
        return Err(beschaedigt());
    }
    match v["format"].as_u64() {
        Some(FORMAT) => {}
        Some(n) if n > FORMAT => return Err("Das stammt aus einer neueren Brainstorm-Version. Bitte Brainstorm 3000 aktualisieren.".into()),
        _ => return Err(beschaedigt()),
    }
    if v["projekt"] != projekt {
        return Err("Dieses Paket gehört zu einem anderen Projekt.".into());
    }
    Ok((v, teile))
}

// ---------- Pakete eines Projekts ----------

/// Paket verschließen. `kopf` = kleine Angaben als JSON-Objekt (welche, legt
/// teilen.js fest), `teile` = angehängte Daten (Yjs-Stände oder ein Bild).
pub fn paket_verschliessen(s: &Schluessel, projekt: &str, art: Art, kopf_json: &str, teile: &[Vec<u8>]) -> Result<Vec<u8>, String> {
    if !kennung_ok(projekt) {
        return Err("Die Projekt-Kennung ist ungültig.".into());
    }
    let kopf: serde_json::Value = serde_json::from_str(kopf_json).map_err(|_| "Interner Fehler: Der Kopf des Pakets ist kein gültiges JSON.".to_string())?;
    if !kopf.is_object() {
        return Err("Interner Fehler: Der Kopf des Pakets ist kein Objekt.".into());
    }
    let inhalt = serde_json::json!({ "zweck": PAKET_ZWECK, "format": FORMAT, "projekt": projekt, "art": art.wort(), "kopf": kopf });
    verschliessen(s, &inhalt, teile, art.grenze())
}

/// Paket öffnen. -> (Kopf als JSON-Text, Teile)
pub fn paket_oeffnen(bytes: &[u8], s: &Schluessel, projekt: &str, art: Art) -> Result<(String, Vec<Vec<u8>>), String> {
    let (mut v, teile) = oeffnen(bytes, s, PAKET_ZWECK, projekt, art.grenze())?;
    if v["art"] != art.wort() {
        return Err("Ein Paket dieses geteilten Projekts ist beschädigt.".into());
    }
    let kopf = v.get_mut("kopf").map(serde_json::Value::take).filter(|k| k.is_object()).ok_or_else(|| "Ein Paket dieses geteilten Projekts ist beschädigt.".to_string())?;
    Ok((kopf.to_string(), teile))
}

// ---------- Bilder ----------
//
// Jedes Bild hat einen EIGENEN Schlüssel, berechnet aus Projekt-Schlüssel,
// Projekt- und Bild-Kennung (HKDF-SHA256, ein Standardverfahren aus ring).
// WARUM: Gäste sollen später nur die Bilder der freigegebenen Blätter öffnen
// können. Sie bekommen dann nur diese Bild-Schlüssel, nie den des Projekts, und
// kein Bild muss ein zweites Mal hochgeladen werden. Zurückrechnen geht nicht.
// Außen steht weiter die Kennung des Projekt-Schlüssels (die prüft der Server).

struct Laenge32;
impl ring::hkdf::KeyType for Laenge32 {
    fn len(&self) -> usize {
        32
    }
}

fn bild_schluessel(s: &Schluessel, projekt: &str, bild: &str) -> Result<Schluessel, String> {
    if !kennung_ok(projekt) || !kennung_ok(bild) {
        return Err("Die Bild-Kennung ist ungültig.".into());
    }
    let (_, wert) = bytes_aus(s)?;
    let mut neu = Zeroizing::new([0u8; 32]);
    ring::hkdf::Salt::new(ring::hkdf::HKDF_SHA256, b"brainstorm-bild-1")
        .extract(wert.as_ref())
        .expand(&[projekt.as_bytes(), b"/", bild.as_bytes()], Laenge32)
        .and_then(|k| k.fill(neu.as_mut()))
        .map_err(|_| "Der Bild-Schlüssel ließ sich nicht berechnen.".to_string())?;
    Ok(Schluessel { id: s.id.clone(), wert: uebergabe::hex(neu.as_ref()) })
}

/// Nur WebP und PNG: So legt Brainstorm Bilder ab (bildlager.js).
fn ist_bild(b: &[u8]) -> bool {
    (b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP")) || b.starts_with(b"\x89PNG\r\n\x1a\n")
}

pub fn bild_verschliessen(s: &Schluessel, projekt: &str, bild: &str, inhalt: Vec<u8>) -> Result<Vec<u8>, String> {
    if !ist_bild(&inhalt) {
        return Err("Ein Bild ist beschädigt und wurde nicht gesendet.".into());
    }
    let kopf = serde_json::json!({ "bild": bild }).to_string();
    paket_verschliessen(&bild_schluessel(s, projekt, bild)?, projekt, Art::Bild, &kopf, &[inhalt])
}

pub fn bild_oeffnen(paket: &[u8], s: &Schluessel, projekt: &str, bild: &str) -> Result<Vec<u8>, String> {
    let kaputt = || "Ein Bild dieses geteilten Projekts ist beschädigt.".to_string();
    let (kopf, mut teile) = paket_oeffnen(paket, &bild_schluessel(s, projekt, bild)?, projekt, Art::Bild)?;
    let kopf: serde_json::Value = serde_json::from_str(&kopf).map_err(|_| kaputt())?;
    match (teile.pop(), teile.is_empty()) {
        (Some(b), true) if kopf["bild"] == bild && ist_bild(&b) => Ok(b),
        _ => Err(kaputt()),
    }
}

// ---------- Projekt-Schlüssel fürs ganze Team ----------

/// Projekt-Schlüssel mit dem Brainstorm-Team-Schlüssel verschließen.
pub fn schluessel_fuers_team(team: &Schluessel, projekt: &str, projekt_schluessel: &Schluessel) -> Result<Vec<u8>, String> {
    if !kennung_ok(projekt) {
        return Err("Die Projekt-Kennung ist ungültig.".into());
    }
    bytes_aus(projekt_schluessel)?;
    let inhalt = serde_json::json!({ "zweck": SCHLUESSEL_ZWECK, "format": FORMAT, "projekt": projekt, "schluessel": projekt_schluessel });
    verschliessen(team, &inhalt, &[], 64 * 1024)
}

/// Projekt-Schlüssel mit dem Brainstorm-Team-Schlüssel öffnen.
pub fn schluessel_vom_team(bytes: &[u8], team: &Schluessel, projekt: &str) -> Result<Schluessel, String> {
    let (v, teile) = oeffnen(bytes, team, SCHLUESSEL_ZWECK, projekt, 64 * 1024)?;
    let kaputt = || "Der Schlüssel dieses geteilten Projekts ist beschädigt.".to_string();
    if !teile.is_empty() {
        return Err(kaputt());
    }
    let s: Schluessel = serde_json::from_value(v["schluessel"].clone()).map_err(|_| kaputt())?;
    bytes_aus(&s)?;
    Ok(s)
}

// ---------- Einladung (zu einem Projekt oder zu allem, was das Team teilt) ----------

pub const FUERS_PROJEKT: &str = "projekt";
pub const FUERS_TEAM: &str = "team";

/// Inhalt einer Einladung: der Schlüssel eines Projekts, oder der
/// Brainstorm-Schlüssel des Teams (dann ist `projekt` leer).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Einladung {
    pub fuer: String,
    /// Kennung des Teams beim Server: Die Einladung gilt nur dort.
    pub konto: String,
    pub projekt: String,
    pub name: String,
    pub schluessel: Schluessel,
}

fn einladung_ok(e: &Einladung) -> bool {
    let konto = !e.konto.is_empty() && e.konto.len() <= 100 && !e.konto.chars().any(char::is_control);
    konto && match e.fuer.as_str() {
        FUERS_PROJEKT => kennung_ok(&e.projekt),
        FUERS_TEAM => e.projekt.is_empty(),
        _ => false,
    }
}

/// Einladung mit dem Einmal-Code verschließen.
pub fn einladung_versiegeln(e: &Einladung, code: &str) -> Result<Vec<u8>, String> {
    if !einladung_ok(e) {
        return Err("Interner Fehler: Die Angaben für die Einladung sind ungültig.".into());
    }
    bytes_aus(&e.schluessel)?;
    let name: String = e.name.trim().chars().take(MAX_NAME).collect();
    let inhalt = serde_json::json!({ "zweck": EINLADUNG_ZWECK, "format": FORMAT, "fuer": e.fuer, "konto": e.konto, "projekt": e.projekt, "name": name, "schluessel": e.schluessel }).to_string();
    uebergabe::angebot_verpacken(&inhalt, code)
}

/// Einladung mit dem Code öffnen und alles prüfen, was ohne Netz geht.
pub fn einladung_entsiegeln(bytes: &[u8], code: &str) -> Result<Einladung, String> {
    let keine = || "Das ist keine Einladung von Brainstorm 3000.".to_string();
    let kaputt = || "Die Einladung ist beschädigt. Bitte lass dir eine neue geben.".to_string();
    if !bytes.starts_with(b"A3KUEB") || bytes.len() < 9 || bytes[8] != 0x03 {
        return Err(keine());
    }
    if !bytes.starts_with(b"A3KUEB01") {
        return Err("Diese Einladung stammt aus einer neueren Version. Bitte Brainstorm 3000 aktualisieren.".into());
    }
    // Tippfehler im Code sofort melden (vor der teuren Rechnung).
    uebergabe::code_normalisieren(code)?;
    let json = uebergabe::angebot_auspacken(bytes, code).map_err(|_| "Der Code passt nicht zu dieser Einladung. Bitte prüfe ihn (Ziffern und Großbuchstaben).".to_string())?;
    let v: serde_json::Value = serde_json::from_str(&json).map_err(|_| kaputt())?;
    if v["zweck"] != EINLADUNG_ZWECK {
        return Err(keine());
    }
    match v["format"].as_u64() {
        Some(FORMAT) => {}
        Some(n) if n > FORMAT => return Err("Diese Einladung stammt aus einer neueren Version. Bitte Brainstorm 3000 aktualisieren.".into()),
        _ => return Err(kaputt()),
    }
    let e: Einladung = serde_json::from_value(v.clone()).map_err(|_| kaputt())?;
    if !einladung_ok(&e) {
        return Err(kaputt());
    }
    bytes_aus(&e.schluessel).map_err(|_| kaputt())?;
    Ok(Einladung { name: e.name.trim().chars().take(MAX_NAME).collect(), ..e })
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: &str = "projekt0123456789";
    // Merkwörter, die in keinem verschlossenen Paket lesbar sein dürfen.
    const GEHEIM: &str = "Hamlet-Probe-Geheimwort";

    fn enthaelt(heuhaufen: &[u8], nadel: &[u8]) -> bool {
        heuhaufen.windows(nadel.len()).any(|w| w == nadel)
    }

    #[test]
    fn paket_hin_und_zurueck_ohne_klartext() {
        let s = neu();
        let kopf = format!(r#"{{"name":"{GEHEIM}"}}"#);
        let teil = format!("Yjs-Stand mit {GEHEIM}").into_bytes();
        let bild = vec![7u8; 5000];
        let b = paket_verschliessen(&s, P, Art::Stand, &kopf, &[teil.clone(), bild.clone()]).unwrap();
        assert!(ist_verschlossen(&b));
        assert_eq!(schluessel_id(&b).unwrap(), s.id);
        // Wächter: weder der Text noch der Zweck noch die Projekt-Kennung stehen lesbar darin.
        for nadel in [GEHEIM, PAKET_ZWECK, P, &s.wert] {
            assert!(!enthaelt(&b, nadel.as_bytes()), "{nadel} steht im Klartext im Paket");
        }
        let (k, teile) = paket_oeffnen(&b, &s, P, Art::Stand).unwrap();
        assert_eq!(serde_json::from_str::<serde_json::Value>(&k).unwrap()["name"], GEHEIM);
        assert_eq!(teile, vec![teil, bild]);
    }

    #[test]
    fn nichts_laesst_sich_vertauschen() {
        let s = neu();
        let b = paket_verschliessen(&s, P, Art::Bild, "{}", &[vec![1, 2, 3]]).unwrap();
        // falsche Art, falsches Projekt, anderer Schlüssel
        assert!(paket_oeffnen(&b, &s, P, Art::Stand).is_err());
        assert!(paket_oeffnen(&b, &s, "anderesprojekt00", Art::Bild).unwrap_err().contains("anderen Projekt"));
        assert!(paket_oeffnen(&b, &neu(), P, Art::Bild).unwrap_err().contains("anderen Schlüssel"));
        // ein verändertes Byte fällt auf
        let mut kaputt = b.clone();
        let mitte = kaputt.len() / 2;
        kaputt[mitte] ^= 1;
        assert!(paket_oeffnen(&kaputt, &s, P, Art::Bild).unwrap_err().contains("beschädigt"));
        // Ein Projekt-Schlüssel-Paket ist kein Projekt-Paket und umgekehrt.
        let sk = schluessel_fuers_team(&s, P, &neu()).unwrap();
        assert!(paket_oeffnen(&sk, &s, P, Art::Stand).is_err());
        assert!(schluessel_vom_team(&b, &s, P).is_err());
        // Ungültige Kennungen und ein Kopf, der kein Objekt ist
        assert!(paket_verschliessen(&s, "../x", Art::Bild, "{}", &[]).is_err());
        assert!(paket_verschliessen(&s, P, Art::Bild, "[1]", &[]).is_err());
        assert!(!ist_verschlossen(b"{\"name\":\"offen\"}"));
    }

    #[test]
    fn bilder_haben_eigene_schluessel() {
        let s = neu();
        let webp = [&b"RIFF\x10\0\0\0WEBP"[..], GEHEIM.as_bytes()].concat();
        let b = bild_verschliessen(&s, P, "00000000000000aa", webp.clone()).unwrap();
        assert!(ist_verschlossen(&b) && !enthaelt(&b, GEHEIM.as_bytes()) && !enthaelt(&b, b"RIFF"));
        assert_eq!(schluessel_id(&b).unwrap(), s.id, "der Server erkennt das Projekt");
        assert_eq!(bild_oeffnen(&b, &s, P, "00000000000000aa").unwrap(), webp);
        // Weder der Projekt-Schlüssel selbst noch der eines anderen Bildes öffnet es.
        assert!(paket_oeffnen(&b, &s, P, Art::Bild).is_err());
        assert!(bild_oeffnen(&b, &s, P, "00000000000000bb").is_err());
        assert!(bild_oeffnen(&b, &s, "anderesprojekt00", "00000000000000aa").is_err());
        assert!(bild_oeffnen(&b, &neu(), P, "00000000000000aa").is_err());
        // Nur echte Bilder, keine beliebigen Dateien
        assert!(bild_verschliessen(&s, P, "00000000000000aa", b"<svg onload=x>".to_vec()).is_err());
        let k = bild_schluessel(&s, P, "00000000000000aa").unwrap();
        let fremd = paket_verschliessen(&k, P, Art::Bild, r#"{"bild":"00000000000000aa"}"#, &[b"MZ-Programm".to_vec()]).unwrap();
        assert!(bild_oeffnen(&fremd, &s, P, "00000000000000aa").is_err());
        // Festgeschrieben: Browser (WebCrypto HKDF) müssen später dasselbe ausrechnen.
        let fest = Schluessel { id: "11".repeat(16), wert: "22".repeat(32) };
        assert_eq!(bild_schluessel(&fest, P, "00000000000000aa").unwrap().wert, HKDF_FEST);
    }
    const HKDF_FEST: &str = "13aae17db81c6d93987be725046fb981b37afc753816d738943bad92c244ec49";

    #[test]
    fn obergrenzen() {
        let s = neu();
        assert!(paket_verschliessen(&s, P, Art::Stand, "{}", &[vec![0; MAX_STAND]]).unwrap_err().contains("4 MB"));
        assert!(paket_verschliessen(&s, P, Art::Bild, "{}", &[vec![0; MAX_STAND]]).is_ok());
        assert!(paket_verschliessen(&s, P, Art::Bild, "{}", &[vec![0; MAX_BILD]]).unwrap_err().contains("8 MB"));
    }

    #[test]
    fn projekt_schluessel_fuers_team() {
        let team = neu();
        let ps = neu();
        let b = schluessel_fuers_team(&team, P, &ps).unwrap();
        assert!(!enthaelt(&b, ps.wert.as_bytes()));
        assert_eq!(schluessel_vom_team(&b, &team, P).unwrap(), ps);
        assert!(schluessel_vom_team(&b, &neu(), P).is_err());
        assert!(schluessel_vom_team(&b, &team, "anderesprojekt00").is_err());
    }

    #[test]
    fn einladung_mit_code() {
        let code = uebergabe::code_erzeugen();
        let e = Einladung { fuer: FUERS_PROJEKT.into(), konto: "K1".into(), projekt: P.into(), name: format!("  {GEHEIM}  "), schluessel: neu() };
        let b = einladung_versiegeln(&e, &code).unwrap();
        assert!(!enthaelt(&b, GEHEIM.as_bytes()));
        assert!(!enthaelt(&b, e.schluessel.wert.as_bytes()));
        let auf = einladung_entsiegeln(&b, &code).unwrap();
        assert_eq!(auf.name, GEHEIM);
        assert_eq!(auf.schluessel, e.schluessel);
        assert!(einladung_entsiegeln(&b, &uebergabe::code_erzeugen()).unwrap_err().contains("Code passt nicht"));
        // Fürs Team: ohne Projekt. Gemischtes und Unbekanntes geht nicht.
        let t = Einladung { fuer: FUERS_TEAM.into(), projekt: String::new(), name: "Team".into(), ..e.clone() };
        assert_eq!(einladung_entsiegeln(&einladung_versiegeln(&t, &code).unwrap(), &code).unwrap(), t);
        for falsch in [Einladung { projekt: P.into(), ..t.clone() }, Einladung { fuer: "alle".into(), ..t.clone() }, Einladung { konto: String::new(), ..t }] {
            assert!(einladung_versiegeln(&falsch, &code).is_err());
        }
        // Ein Paket (Postfach-Nachricht) ist keine Einladung.
        let p = paket_verschliessen(&e.schluessel, P, Art::Bild, "{}", &[]).unwrap();
        assert!(einladung_entsiegeln(&p, &code).unwrap_err().contains("keine Einladung"));
    }
}
