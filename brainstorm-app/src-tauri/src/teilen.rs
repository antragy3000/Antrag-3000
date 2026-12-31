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
// - Brainstorm-Team-Schlüssel: Ihn berechnet Dispo 3000 auf demselben Computer
//   aus seinem Team-Schlüssel (postfach.rs); alle Brainstorm-Rechner des Teams
//   kommen so auf denselben. Es ist NICHT der Schlüssel von Dispo, und der lässt
//   sich daraus nicht zurückrechnen (CLAUDE.md, „Teilen ohne Einladung“). Ist ein
//   Projekt mit „Alle im Team“ geteilt, liegt dessen Projekt-Schlüssel damit
//   verschlossen auf dem Server.
// - Schlüsselpaar je Computer (geraeteschluessel.rs): Bei „Bestimmte Geräte“ ist
//   der Projekt-Schlüssel für jeden gewählten Computer einzeln verschlossen, und
//   das Ganze noch einmal mit dem Brainstorm-Team-Schlüssel.
//
// WARUM keine eigene Kryptografie: Wie Dispo 3000 benutzen wir die geprüfte
// Übergabe-Datei aus Papierkram (uebergabe.rs, unverändert eingebunden):
// Alles, was hinausgeht, ist dort eine „Postfach-Nachricht“.
// Im verschlossenen Inhalt steht zusätzlich, WOFÜR er gedacht ist („zweck“)
// und zu welchem Projekt er gehört. So lässt sich nichts vertauschen: Kein
// Dispo-Plan und kein Paket eines anderen Projekts gilt hier als unseres.

use crate::geraeteschluessel::{self as gs, Bekannt, Bindung, Geraet};
use crate::uebergabe;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

const PAKET_ZWECK: &str = "brainstorm-projekt";
const SCHLUESSEL_ZWECK: &str = "brainstorm-projektschluessel";
const GERAETE_ZWECK: &str = "brainstorm-projekt-geraete";
/// Aufbau-Nummer des verschlossenen Inhalts. Höher = neuere Brainstorm-Version.
const FORMAT: u64 = 1;
/// Obergrenze für ein Paket mit dem Stand eines Projekts (Blätter, Personen).
pub const MAX_STAND: usize = 4 * 1024 * 1024;
/// Obergrenze für ein Paket mit einem Bild (Bilder sind schon auf 2048 Punkte verkleinert).
pub const MAX_BILD: usize = 8 * 1024 * 1024;
/// Obergrenze für eine Live-Nachricht (wie server/api: brainstorm_live.rs).
pub const MAX_LIVE: usize = 256 * 1024;
/// Obergrenze für den verschlossenen Projekt-Schlüssel (wie server/api: brainstorm.rs).
pub const MAX_SCHLUESSEL: usize = 64 * 1024;
/// Obergrenze für einen Eintrag der Geräteliste.
const MAX_GERAET: usize = 4 * 1024;
/// So viele Computer je Projekt höchstens bei „Bestimmte Geräte“ (passt sicher in 64 KB).
pub const GERAETE_MAX: usize = 150;
/// Fortlaufende Nummern bleiben so klein, dass auch JavaScript genau damit rechnet.
const NUMMER_MAX: u64 = 1 << 52;
/// Feste Kennung der Geräteliste auf dem Server. Kein Projekt kann so heißen (kennung.js: 16 Zeichen).
pub const VERZEICHNIS: &str = "geraeteverzeichnis";
/// Länge eines Computernamens in der Geräteliste.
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
    /// Ein Computer in der Geräteliste: Name und öffentlicher Schlüssel.
    Geraet,
}

impl Art {
    fn wort(self) -> &'static str {
        match self {
            Art::Stand => "stand",
            Art::Bild => "bild",
            Art::Live => "live",
            Art::Geraet => "geraet",
        }
    }
    fn grenze(self) -> usize {
        match self {
            Art::Stand => MAX_STAND,
            Art::Bild => MAX_BILD,
            Art::Live => MAX_LIVE,
            Art::Geraet => MAX_GERAET,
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
fn oeffnen(bytes: &[u8], s: &Schluessel, zwecke: &[&str], projekt: &str, grenze: usize) -> Result<(serde_json::Value, Vec<Vec<u8>>), String> {
    let beschaedigt = || "Ein Paket dieses geteilten Projekts ist beschädigt.".to_string();
    if bytes.len() > grenze {
        return Err(beschaedigt());
    }
    let (id, wert) = bytes_aus(s)?;
    // Erst die Kennung vergleichen: Ein anderer Schlüssel ist kein „beschädigt“.
    if schluessel_id(bytes)? != uebergabe::hex(&id) {
        return Err("Dieses Paket ist mit einem anderen Schlüssel verschlossen. Vielleicht wurde das Projekt inzwischen neu verschlossen.".into());
    }
    let (inhalt, teile) = uebergabe::post_auspacken(bytes, &wert).map_err(|_| beschaedigt())?;
    let v: serde_json::Value = serde_json::from_str(&inhalt).map_err(|_| beschaedigt())?;
    if !zwecke.iter().any(|z| v["zweck"] == *z) {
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
    let (mut v, teile) = oeffnen(bytes, s, &[PAKET_ZWECK], projekt, art.grenze())?;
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

// ---------- Projekt-Schlüssel: für alle im Team oder für bestimmte Geräte ----------

/// Für wen der Projekt-Schlüssel verschlossen wird, so wie geteilt.js es angibt.
#[derive(Deserialize)]
pub struct Fuer {
    /// Kennung des Teams beim Server.
    pub konto: String,
    /// Steigt mit jeder Änderung. Daran erkennen die anderen einen alten Stand.
    pub nummer: u64,
    pub ich: Geraet,
    pub team: Schluessel,
    /// None = alle im Team, sonst genau diese Computer (dieser hier gehört dazu).
    pub empfaenger: Option<Vec<Bekannt>>,
}

#[derive(Serialize, Deserialize)]
struct Paeckchen {
    geraet: String,
    enc: String,
    text: String,
}

/// Auf diese Größen (Bytes) wird jedes Schlüsselpaket aufgefüllt. WARUM: Sonst
/// ließe sich an der Größe ablesen, ob „alle im Team“ oder „bestimmte Geräte“
/// gewählt ist und wie viele. Bis etwa 8 Geräte sieht alles gleich aus.
const STUFEN: [usize; 6] = [2048, 4096, 8192, 16 * 1024, 32 * 1024, MAX_SCHLUESSEL - 1024];

fn aufgefuellt_verschliessen(team: &Schluessel, mut inhalt: serde_json::Value) -> Result<Vec<u8>, String> {
    // „dateien“ setzt verschliessen() ein; hier schon, damit die Länge stimmt.
    inhalt["dateien"] = serde_json::json!([]);
    inhalt["fuellung"] = "".into();
    let laenge = inhalt.to_string().len();
    if let Some(stufe) = STUFEN.iter().find(|s| **s >= laenge) {
        inhalt["fuellung"] = "0".repeat(stufe - laenge).into();
    }
    verschliessen(team, &inhalt, &[], MAX_SCHLUESSEL)
}

/// Projekt-Schlüssel so verschließen, wie er auf den Server darf.
pub fn schluessel_verschliessen(f: &Fuer, projekt: &str, s: &Schluessel) -> Result<Vec<u8>, String> {
    if !kennung_ok(projekt) || f.konto.is_empty() || f.nummer == 0 || f.nummer > NUMMER_MAX {
        return Err("Interner Fehler: Die Angaben zum Teilen sind ungültig.".into());
    }
    let (_, wert) = bytes_aus(s)?;
    let ich = f.ich.bekannt()?;
    let mut inhalt = serde_json::json!({ "format": FORMAT, "projekt": projekt, "nummer": f.nummer, "absender": ich.id });
    let Some(empfaenger) = &f.empfaenger else {
        inhalt["zweck"] = SCHLUESSEL_ZWECK.into();
        inhalt["schluessel"] = serde_json::json!(s);
        return aufgefuellt_verschliessen(&f.team, inhalt);
    };
    let mut alle: Vec<&Bekannt> = empfaenger.iter().collect();
    alle.sort_by(|a, b| a.id.cmp(&b.id));
    alle.dedup_by(|a, b| a.id == b.id);
    if alle.len() > GERAETE_MAX {
        return Err(format!("Ein Projekt lässt sich mit höchstens {GERAETE_MAX} einzelnen Computern teilen."));
    }
    if !alle.iter().any(|g| **g == ich) {
        return Err("Interner Fehler: Dieser Computer fehlt in der Auswahl.".into());
    }
    let ids: Vec<String> = alle.iter().map(|g| g.id.clone()).collect();
    let paeckchen = alle
        .iter()
        .map(|g| {
            let b = Bindung { konto: &f.konto, projekt, schluessel_id: &s.id, nummer: f.nummer, absender: &ich.id, empfaenger: &g.id, alle: &ids };
            let (enc, text) = gs::verschliessen(&f.ich, g, &b, wert.as_ref())?;
            Ok(Paeckchen { geraet: g.id.clone(), enc: B64.encode(enc), text: B64.encode(text) })
        })
        .collect::<Result<Vec<_>, String>>()?;
    inhalt["zweck"] = GERAETE_ZWECK.into();
    inhalt["schluessel_id"] = s.id.clone().into();
    inhalt["paeckchen"] = serde_json::json!(paeckchen);
    aufgefuellt_verschliessen(&f.team, inhalt)
}

/// Was im verschlossenen Projekt-Schlüssel steht. Ob man ihm folgt, entscheidet geteilt.js.
#[derive(Serialize, Debug, PartialEq)]
pub struct Offen {
    /// „team“ oder „geraete“
    pub art: String,
    pub schluessel_id: String,
    pub nummer: u64,
    /// Kennung des Computers, der es verschlossen hat. BEWIESEN nur, wenn
    /// art = „geraete“ und `schluessel` da ist.
    pub absender: String,
    pub geraete: Vec<String>,
    pub schluessel: Option<Schluessel>,
    /// Warum kein Schlüssel dabei ist: „nicht_dabei“ oder „absender_unbekannt“.
    pub grund: String,
}

/// Wer beim Öffnen mitredet: dieser Computer und die, die er kennt.
#[derive(Deserialize)]
pub struct Leser {
    pub konto: String,
    pub ich: Geraet,
    pub team: Schluessel,
    pub bekannt: Vec<Bekannt>,
}

pub fn schluessel_oeffnen(bytes: &[u8], l: &Leser, projekt: &str) -> Result<Offen, String> {
    let kaputt = || "Der Schlüssel dieses geteilten Projekts ist beschädigt.".to_string();
    let (v, teile) = oeffnen(bytes, &l.team, &[SCHLUESSEL_ZWECK, GERAETE_ZWECK], projekt, MAX_SCHLUESSEL)?;
    let nummer = v["nummer"].as_u64().filter(|n| (1..=NUMMER_MAX).contains(n)).ok_or_else(kaputt)?;
    let absender = v["absender"].as_str().filter(|a| gs::kennung_ok(a)).ok_or_else(kaputt)?.to_string();
    if !teile.is_empty() {
        return Err(kaputt());
    }
    if v["zweck"] == SCHLUESSEL_ZWECK {
        let s: Schluessel = serde_json::from_value(v["schluessel"].clone()).map_err(|_| kaputt())?;
        bytes_aus(&s)?;
        return Ok(Offen { art: "team".into(), schluessel_id: s.id.clone(), nummer, absender, geraete: vec![], schluessel: Some(s), grund: String::new() });
    }
    let schluessel_id = v["schluessel_id"].as_str().ok_or_else(kaputt)?.to_string();
    uebergabe::id_aus_hex(&schluessel_id).map_err(|_| kaputt())?;
    let paeckchen: Vec<Paeckchen> = serde_json::from_value(v["paeckchen"].clone()).map_err(|_| kaputt())?;
    let geraete: Vec<String> = paeckchen.iter().map(|p| p.geraet.clone()).collect();
    // Aufsteigend und ohne Doppelte: So gibt es für jede Auswahl nur eine Schreibweise.
    if geraete.is_empty() || geraete.len() > GERAETE_MAX || !geraete.iter().all(|g| gs::kennung_ok(g)) || !geraete.windows(2).all(|w| w[0] < w[1]) {
        return Err(kaputt());
    }
    let mut offen = Offen { art: "geraete".into(), schluessel_id, nummer, absender, geraete, schluessel: None, grund: String::new() };
    let Some(meins) = paeckchen.iter().find(|p| p.geraet == l.ich.id) else {
        offen.grund = "nicht_dabei".into();
        return Ok(offen);
    };
    let ich = l.ich.bekannt()?;
    let Some(von) = std::iter::once(&ich).chain(&l.bekannt).find(|b| b.id == offen.absender) else {
        offen.grund = "absender_unbekannt".into();
        return Ok(offen);
    };
    let b = Bindung { konto: &l.konto, projekt, schluessel_id: &offen.schluessel_id, nummer, absender: &offen.absender, empfaenger: &ich.id, alle: &offen.geraete };
    let bytes = |t: &str| B64.decode(t).map_err(|_| kaputt());
    let wert = gs::oeffnen(&l.ich, von, &b, &bytes(&meins.enc)?, &bytes(&meins.text)?)?;
    let s = Schluessel { id: offen.schluessel_id.clone(), wert: uebergabe::hex(&wert) };
    bytes_aus(&s)?;
    offen.schluessel = Some(s);
    Ok(offen)
}

// ---------- Geräteliste ----------

/// Ein Computer in der Geräteliste des Teams.
#[derive(Serialize, Debug, PartialEq)]
pub struct Eintrag {
    pub id: String,
    pub name: String,
    pub oeffentlich: String,
}

/// Unsichtbare Zeichen und solche, die die Schreibrichtung umdrehen, fallen weg:
/// Damit ließe sich ein Name vortäuschen.
fn name_sauber(name: &str) -> String {
    let weg = |c: char| c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{ad}');
    name.chars().filter(|c| !weg(*c)).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_NAME).collect()
}

/// Eintrag für diesen Computer, verschlossen mit dem Brainstorm-Team-Schlüssel.
pub fn eintrag_verschliessen(team: &Schluessel, ich: &Geraet, name: &str) -> Result<Vec<u8>, String> {
    let b = ich.bekannt()?;
    let kopf = serde_json::json!({ "id": b.id, "name": name_sauber(name), "oeffentlich": b.oeffentlich }).to_string();
    paket_verschliessen(team, VERZEICHNIS, Art::Geraet, &kopf, &[])
}

pub fn eintrag_oeffnen(bytes: &[u8], team: &Schluessel) -> Result<Eintrag, String> {
    let kaputt = || "Ein Eintrag in der Geräteliste deines Teams ist beschädigt.".to_string();
    let (kopf, teile) = paket_oeffnen(bytes, team, VERZEICHNIS, Art::Geraet)?;
    let v: serde_json::Value = serde_json::from_str(&kopf).map_err(|_| kaputt())?;
    let feld = |f: &str| v[f].as_str().unwrap_or("").to_string();
    let e = Eintrag { id: feld("id"), name: name_sauber(&feld("name")), oeffentlich: feld("oeffentlich") };
    // Die Kennung muss der Fingerabdruck des Schlüssels sein.
    if !teile.is_empty() || e.name.is_empty() || gs::kennung(&e.oeffentlich).map_err(|_| kaputt())? != e.id {
        return Err(kaputt());
    }
    Ok(e)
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
        let a = gs::geraet_neu().unwrap();
        let sk = schluessel_verschliessen(&fuer(&s, &a, 1, None), P, &neu()).unwrap();
        assert!(paket_oeffnen(&sk, &s, P, Art::Stand).is_err());
        assert!(schluessel_oeffnen(&b, &leser(&s, &a, &[]), P).is_err());
        // Und ein Eintrag der Geräteliste ist keins von beiden.
        let e = eintrag_verschliessen(&s, &a, "Laptop").unwrap();
        assert!(paket_oeffnen(&e, &s, VERZEICHNIS, Art::Stand).is_err() && schluessel_oeffnen(&e, &leser(&s, &a, &[]), VERZEICHNIS).is_err());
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

    fn fuer(team: &Schluessel, ich: &Geraet, nummer: u64, an: Option<&[&Geraet]>) -> Fuer {
        Fuer { konto: "K".into(), nummer, ich: ich.clone(), team: team.clone(), empfaenger: an.map(|l| l.iter().map(|g| g.bekannt().unwrap()).collect()) }
    }
    fn leser(team: &Schluessel, ich: &Geraet, bekannt: &[&Geraet]) -> Leser {
        Leser { konto: "K".into(), ich: ich.clone(), team: team.clone(), bekannt: bekannt.iter().map(|g| g.bekannt().unwrap()).collect() }
    }

    #[test]
    fn projekt_schluessel_fuer_alle_im_team() {
        let (team, ps, a) = (neu(), neu(), gs::geraet_neu().unwrap());
        let b = schluessel_verschliessen(&fuer(&team, &a, 5, None), P, &ps).unwrap();
        assert!(!enthaelt(&b, ps.wert.as_bytes()) && !enthaelt(&b, a.id.as_bytes()));
        let o = schluessel_oeffnen(&b, &leser(&team, &a, &[]), P).unwrap();
        assert_eq!((o.art.as_str(), o.nummer, o.absender.as_str(), o.schluessel), ("team", 5, a.id.as_str(), Some(ps.clone())));
        assert!(schluessel_oeffnen(&b, &leser(&neu(), &a, &[]), P).is_err(), "fremdes Team");
        assert!(schluessel_oeffnen(&b, &leser(&team, &a, &[]), "anderesprojekt00").is_err());
        assert!(schluessel_verschliessen(&fuer(&team, &a, 0, None), P, &ps).is_err());
    }

    #[test]
    fn projekt_schluessel_fuer_bestimmte_geraete() {
        let g: Vec<Geraet> = (0..4).map(|_| gs::geraet_neu().unwrap()).collect();
        let (a, b, c, d) = (&g[0], &g[1], &g[2], &g[3]);
        let (team, ps) = (neu(), neu());
        let paket = schluessel_verschliessen(&fuer(&team, a, 9, Some(&[b, a, b])), P, &ps).unwrap();
        for x in [&ps.wert, &a.id, &b.id, &a.privat] {
            assert!(!enthaelt(&paket, x.as_bytes()), "der Server sieht weder Schlüssel noch Auswahl");
        }
        let o = schluessel_oeffnen(&paket, &leser(&team, b, &[a, c]), P).unwrap();
        assert_eq!((o.nummer, o.schluessel.as_ref(), o.geraete.len()), (9, Some(&ps), 2));
        assert_eq!(schluessel_oeffnen(&paket, &leser(&team, a, &[]), P).unwrap().schluessel, Some(ps.clone()), "auch der Absender selbst");
        // Nicht ausgewählt: kein Schlüssel. Absender unbekannt: auch nicht.
        let o = schluessel_oeffnen(&paket, &leser(&team, c, &[a, b]), P).unwrap();
        assert_eq!((o.schluessel, o.grund.as_str()), (None, "nicht_dabei"));
        let o = schluessel_oeffnen(&paket, &leser(&team, b, &[c]), P).unwrap();
        assert_eq!((o.schluessel, o.grund.as_str()), (None, "absender_unbekannt"));
        assert!(schluessel_oeffnen(&paket, &Leser { konto: "X".into(), ..leser(&team, b, &[a]) }, P).is_err(), "anderes Konto");

        // C kennt den Team-Schlüssel und bastelt am Inhalt: Jede Änderung fällt auf.
        let (inhalt, _) = oeffnen(&paket, &team, &[GERAETE_ZWECK], P, MAX_SCHLUESSEL).unwrap();
        let basteln = |fn_: &dyn Fn(&mut serde_json::Value)| {
            let mut v = inhalt.clone();
            fn_(&mut v);
            schluessel_oeffnen(&verschliessen(&team, &v, &[], MAX_SCHLUESSEL).unwrap(), &leser(&team, b, &[a, c, d]), P)
        };
        assert!(basteln(&|_| {}).is_ok());
        assert!(basteln(&|v| v["nummer"] = 10.into()).is_err(), "Nummer hochgesetzt");
        assert!(basteln(&|v| v["absender"] = c.id.clone().into()).is_err(), "falscher Absender");
        assert!(basteln(&|v| v["schluessel_id"] = "ab".repeat(16).into()).is_err(), "andere Schlüssel-Kennung");
        assert!(basteln(&|v| {
            let mut l: Vec<serde_json::Value> = v["paeckchen"].as_array().unwrap().clone();
            l.push(serde_json::json!({ "geraet": c.id, "enc": "", "text": "" }));
            l.sort_by_key(|p| p["geraet"].as_str().unwrap().to_string());
            v["paeckchen"] = l.into();
        })
        .is_err(), "sich selbst dazugeschrieben");
        assert!(basteln(&|v| v["paeckchen"].as_array_mut().unwrap().reverse()).is_err());

        // Dieser Computer muss dabei sein; zu viele gehen nicht.
        assert!(schluessel_verschliessen(&fuer(&team, a, 1, Some(&[b])), P, &ps).is_err());
        let vertauscht = Bekannt { id: c.id.clone(), oeffentlich: d.oeffentlich.clone() };
        let mut f = fuer(&team, a, 1, Some(&[a]));
        f.empfaenger.as_mut().unwrap().push(vertauscht);
        assert!(schluessel_verschliessen(&f, P, &ps).is_err(), "vertauschter Geräteschlüssel");
    }

    #[test]
    fn so_viele_geraete_passen_wirklich() {
        let g: Vec<Geraet> = (0..=GERAETE_MAX).map(|_| gs::geraet_neu().unwrap()).collect();
        let alle: Vec<&Geraet> = g.iter().collect();
        let team = neu();
        assert!(schluessel_verschliessen(&fuer(&team, &g[0], 1, Some(&alle[..GERAETE_MAX])), P, &neu()).unwrap().len() <= MAX_SCHLUESSEL);
        assert!(schluessel_verschliessen(&fuer(&team, &g[0], 1, Some(&alle)), P, &neu()).is_err());
    }

    /// Die Größe verrät weder die Art noch die genaue Zahl der Computer.
    #[test]
    fn groesse_verraet_die_auswahl_nicht() {
        let g: Vec<Geraet> = (0..GERAETE_MAX).map(|_| gs::geraet_neu().unwrap()).collect();
        let alle: Vec<&Geraet> = g.iter().collect();
        let team = neu();
        let laenge = |nummer, wer: Option<&[&Geraet]>| schluessel_verschliessen(&fuer(&team, &g[0], nummer, wer), P, &neu()).unwrap().len();
        let klein = laenge(1, None);
        assert_eq!(laenge(NUMMER_MAX, None), klein, "auch die Nummer nicht");
        for n in 1..=8 {
            assert_eq!(laenge(3, Some(&alle[..n])), klein, "{n} Geräte");
        }
        let mut alle_laengen: Vec<usize> = (1..=GERAETE_MAX).step_by(7).chain([GERAETE_MAX]).map(|n| laenge(3, Some(&alle[..n]))).collect();
        assert!(alle_laengen.windows(2).all(|w| w[0] <= w[1]));
        alle_laengen.dedup();
        assert!(alle_laengen.len() <= STUFEN.len());
        // Aufgefüllt geht es genauso auf.
        let s = neu();
        let paket = schluessel_verschliessen(&fuer(&team, &g[0], 3, Some(&alle[..20])), P, &s).unwrap();
        assert_eq!(schluessel_oeffnen(&paket, &leser(&team, &g[19], &[&g[0]]), P).unwrap().schluessel, Some(s));
    }

    #[test]
    fn geraeteliste_nur_mit_passendem_schluessel() {
        let (team, a, b) = (neu(), gs::geraet_neu().unwrap(), gs::geraet_neu().unwrap());
        let p = eintrag_verschliessen(&team, &a, "  Laptop\u{202e} Bühne\n ").unwrap();
        assert!(!enthaelt(&p, "Laptop".as_bytes()) && !enthaelt(&p, a.oeffentlich.as_bytes()) && !enthaelt(&p, a.privat.as_bytes()));
        let e = eintrag_oeffnen(&p, &team).unwrap();
        assert_eq!((e.id.as_str(), e.name.as_str(), e.oeffentlich.as_str()), (a.id.as_str(), "Laptop Bühne", a.oeffentlich.as_str()));
        assert!(eintrag_oeffnen(&p, &neu()).is_err(), "fremdes Team");
        // Bekannte Kennung, anderer Schlüssel: abgelehnt. Ebenso ohne Namen.
        for k in [serde_json::json!({ "id": a.id, "name": "Laptop", "oeffentlich": b.oeffentlich }), serde_json::json!({ "id": a.id, "name": " ", "oeffentlich": a.oeffentlich })] {
            assert!(eintrag_oeffnen(&paket_verschliessen(&team, VERZEICHNIS, Art::Geraet, &k.to_string(), &[]).unwrap(), &team).is_err());
        }
    }
}
