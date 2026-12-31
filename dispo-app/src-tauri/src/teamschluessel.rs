// ============================================================
// Dispo 3000 – Team-Schlüssel (D3b-2): gemeinsam planen, Stufe 2
// ============================================================
//
// WAS: Alle Planungsrechner eines Teams teilen EINEN geheimen Schlüssel
// (32 Byte Zufall, AES-256-GCM). Damit verschließen sie den Team-Stand
// (Stufe 2, CLAUDE.md Punkt 4), bevor er auf den Server geht. Der Server
// sieht nur Zeichensalat – und die Kennung des Schlüssels (16 Byte Zufall,
// kein Geheimnis), damit er Blöcke mit einem falschen Schlüssel abweisen kann.
//
// WIE der Schlüssel auf einen neuen Rechner kommt: in der Einladungs-Datei,
// verschlossen mit einem 12-stelligen Einmal-Code (Argon2id + AES-256-GCM).
// Den Code zeigt Dispo beim Einladen EINMAL an; er geht auf einem anderen Weg
// zum neuen Rechner (Telefon, persönlich) als die Datei.
//
// WARUM keine eigene Kryptografie: Wir benutzen die geprüfte Übergabe-Datei
// aus Papierkram (uebergabe.rs, unverändert per #[path] eingebunden):
//   - Einladung  = dort „Kopplungs-Angebot“ (Art 0x03, Code-geschützt)
//   - Team-Block = dort „Postfach-Nachricht“ (Art 0x02, Schlüssel-geschützt)
// Im verschlossenen Inhalt steht zusätzlich, WOFÜR er gedacht ist („zweck“)
// und für welchen Plan. So lässt sich nichts vertauschen: kein Antrag- oder
// Papierkram-Paket gilt hier als Einladung, kein Block eines anderen Plans
// als unserer.

use crate::team::{einladung_pruefen, plan_id_ok, Einladung};
use crate::uebergabe;
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

const EINLADUNG_ZWECK: &str = "dispo-einladung";
const BLOCK_ZWECK: &str = "dispo-stufe2";
/// Aufbau-Nummer des verschlossenen Inhalts. Höher = neuere Dispo-Version.
const FORMAT: u64 = 1;
/// Obergrenze für einen Team-Block (der Server nimmt nicht mehr an).
pub const MAX_BLOCK: usize = 4 * 1024 * 1024;
/// Org-Name in der Einladung (nur Vorschlag für den Namen der neuen Organisation).
const MAX_ORG_NAME: usize = 100;

/// Der Team-Schlüssel, wie ihn die Oberfläche im Tresor ablegt (Hex-Text).
/// Stufe 1: steht in keinem Paket, das den Rechner verlässt (Wächter-Test).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct TeamSchluessel {
    pub id: String,
    pub wert: String,
}

/// Hex-Text -> Bytes, mit Dispo-Wortlaut im Fehlerfall.
pub(crate) fn bytes_aus(s: &TeamSchluessel) -> Result<([u8; uebergabe::KOPPLUNG_ID_LAENGE], Zeroizing<[u8; 32]>), String> {
    let kaputt = || "Der Team-Schlüssel dieser Planung ist beschädigt. Bitte lass dich neu einladen.".to_string();
    let id = uebergabe::id_aus_hex(&s.id).map_err(|_| kaputt())?;
    let wert = uebergabe::schluessel_aus_hex(&s.wert).map_err(|_| kaputt())?;
    Ok((id, wert))
}

/// Neuer Team-Schlüssel (Zufall vom Betriebssystem).
pub fn neu() -> TeamSchluessel {
    let k = uebergabe::kopplung_erzeugen();
    TeamSchluessel { id: uebergabe::hex(&k.id), wert: uebergabe::hex(k.schluessel.as_ref()) }
}

/// Befehl für die Oberfläche: neuen Team-Schlüssel anlegen. Er geht nur an
/// die eigene Oberfläche, die ihn im verschlüsselten Tresor speichert.
#[tauri::command]
pub fn team_schluessel_neu() -> TeamSchluessel {
    neu()
}

// ---------- Team-Block (Stufe 2) ----------
// Verschlossen wird in plan_teilen, geöffnet in plan_holen (team.rs).

/// Stufe-2-Paket (JSON-Text aus stufen.js) verschließen. -> Bytes für den Server
pub fn block_verschliessen(s: &TeamSchluessel, plan_id: &str, paket_json: &str) -> Result<Vec<u8>, String> {
    if !plan_id_ok(plan_id) {
        return Err("Die Plan-Kennung ist ungültig.".into());
    }
    let paket: serde_json::Value = serde_json::from_str(paket_json).map_err(|_| "Interner Fehler: Das Team-Paket ist kein gültiges JSON.".to_string())?;
    if !paket.is_object() {
        return Err("Interner Fehler: Das Team-Paket ist kein Objekt.".into());
    }
    // "dateien": [] verlangt das Übergabe-Format (dort hängen sonst Belege an).
    let inhalt = serde_json::json!({ "zweck": BLOCK_ZWECK, "format": FORMAT, "plan_id": plan_id, "paket": paket, "dateien": [] }).to_string();
    if inhalt.len() > MAX_BLOCK - 1024 {
        return Err("Der Plan ist zu groß zum Teilen (mehr als 4 MB).".into());
    }
    let (id, wert) = bytes_aus(s)?;
    uebergabe::post_verpacken(&id, &wert, &inhalt, &[])
}

/// Ist das ein verschlossener Block (Kopf stimmt)? Letzte Kontrolle vor dem Senden.
pub fn ist_block(bytes: &[u8]) -> bool {
    block_schluessel_id(bytes).is_ok()
}

/// Kennung des Schlüssels, mit dem ein Block verschlossen ist (ohne Öffnen).
pub fn block_schluessel_id(bytes: &[u8]) -> Result<String, String> {
    uebergabe::post_kopplung_id(bytes).map(|id| uebergabe::hex(&id)).map_err(|_| "Der Team-Stand auf dem Server ist beschädigt.".to_string())
}

/// Block vom Server öffnen. -> Stufe-2-Paket als JSON-Text
pub fn block_oeffnen(bytes: &[u8], s: &TeamSchluessel, plan_id: &str) -> Result<String, String> {
    let beschaedigt = || "Der Team-Stand auf dem Server ist beschädigt.".to_string();
    if bytes.len() > MAX_BLOCK {
        return Err("Der Team-Stand auf dem Server ist zu groß.".into());
    }
    let (id, wert) = bytes_aus(s)?;
    // Erst die Kennung vergleichen: Ein anderer Schlüssel ist kein „beschädigt“.
    if block_schluessel_id(bytes)? != uebergabe::hex(&id) {
        return Err("Der Team-Stand auf dem Server ist mit einem anderen Team-Schlüssel verschlossen. Bitte lass dich neu einladen.".into());
    }
    let (inhalt, dateien) = uebergabe::post_auspacken(bytes, &wert).map_err(|_| beschaedigt())?;
    if !dateien.is_empty() {
        return Err(beschaedigt());
    }
    let mut v: serde_json::Value = serde_json::from_str(&inhalt).map_err(|_| beschaedigt())?;
    if v["zweck"] != BLOCK_ZWECK {
        return Err(beschaedigt());
    }
    match v["format"].as_u64() {
        Some(FORMAT) => {}
        Some(n) if n > FORMAT => return Err("Der Team-Stand stammt aus einer neueren Dispo-Version. Bitte Dispo aktualisieren.".into()),
        _ => return Err(beschaedigt()),
    }
    if v["plan_id"] != plan_id {
        return Err("Dieser Team-Stand gehört zu einem anderen Plan.".into());
    }
    let paket = v.get_mut("paket").map(serde_json::Value::take).filter(|p| p.is_object()).ok_or_else(beschaedigt)?;
    Ok(paket.to_string())
}

// ---------- Eigener Schlüssel für Brainstorm 3000 (Teilen ohne Einladung) ----------
//
// WAS: Alle Brainstorm-Rechner eines Teams brauchen einen gemeinsamen
// Schlüssel. Statt ihn mit einer Datei herumzureichen, rechnet ihn jedes Dispo
// aus dem Team-Schlüssel aus, den es schon hat – überall kommt dasselbe heraus.
//
// WARUM nicht der Team-Schlüssel selbst: Der öffnet den ganzen Plan und bleibt
// in Dispo (CLAUDE.md, Grundprinzip 5). HKDF-SHA256 (Standardverfahren) ist
// eine Einbahnstraße: Aus dem Ergebnis lässt sich der Team-Schlüssel nicht
// zurückrechnen. Die Angaben unten halten den Zweck fest; sie sind mit
// Brainstorm vereinbart und dürfen sich nie ändern, sonst passen die Rechner
// eines Teams nicht mehr zusammen.

const BRAINSTORM_SALZ: &[u8] = b"brainstorm-team-1";
const BRAINSTORM_WERT: &[u8] = b"a3k/brainstorm-team/1/wert";
const BRAINSTORM_ID: &[u8] = b"a3k/brainstorm-team/1/id";
/// Längste Konto-Kennung, in Zeichen.
const MAX_KONTO_KENNUNG: usize = 200;

/// Wie viele Bytes HKDF liefern soll.
struct Laenge(usize);
impl ring::hkdf::KeyType for Laenge {
    fn len(&self) -> usize {
        self.0
    }
}

/// Der abgeleitete Schlüssel als Hex-Text. Absichtlich ohne Debug und ohne
/// Serialize: So gerät er weder in eine Meldung noch ins Fenster.
pub(crate) struct BrainstormSchluessel {
    pub id: String,
    pub wert: Zeroizing<String>,
}

pub(crate) fn brainstorm_ableiten(s: &TeamSchluessel, konto_kennung: &str) -> Result<BrainstormSchluessel, String> {
    if konto_kennung.is_empty() || konto_kennung.chars().count() > MAX_KONTO_KENNUNG {
        return Err("Die Kennung des Teams ist ungültig.".into());
    }
    let (_, team) = bytes_aus(s)?;
    let kern = ring::hkdf::Salt::new(ring::hkdf::HKDF_SHA256, BRAINSTORM_SALZ).extract(team.as_ref());
    let rechnen = |angabe: &[u8], ziel: &mut [u8]| {
        kern.expand(&[angabe, b"\0", konto_kennung.as_bytes()], Laenge(ziel.len()))
            .and_then(|k| k.fill(ziel))
            .map_err(|_| "Der Schlüssel für Brainstorm 3000 ließ sich nicht berechnen.".to_string())
    };
    let mut wert = Zeroizing::new([0u8; 32]);
    let mut id = [0u8; uebergabe::KOPPLUNG_ID_LAENGE];
    rechnen(BRAINSTORM_WERT, wert.as_mut())?;
    rechnen(BRAINSTORM_ID, &mut id)?;
    Ok(BrainstormSchluessel { id: uebergabe::hex(&id), wert: Zeroizing::new(uebergabe::hex(wert.as_ref())) })
}

// ---------- Einladung mit Code ----------

/// Inhalt einer verschlossenen Einladung (an die Oberfläche).
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct VersiegelteEinladung {
    pub einladung: Einladung,
    pub org_name: String,
    pub team_schluessel: TeamSchluessel,
}

/// Einladung + Team-Schlüssel mit dem Code verschließen.
pub fn einladung_versiegeln(e: &VersiegelteEinladung, code: &str) -> Result<Vec<u8>, String> {
    bytes_aus(&e.team_schluessel)?;
    if !plan_id_ok(&e.einladung.plan_id) {
        return Err("Die Plan-Kennung ist ungültig.".into());
    }
    let org_name: String = e.org_name.trim().chars().take(MAX_ORG_NAME).collect();
    let inhalt = serde_json::json!({
        "zweck": EINLADUNG_ZWECK,
        "format": FORMAT,
        "einladung": e.einladung,
        "org_name": org_name,
        "team_schluessel": e.team_schluessel,
    })
    .to_string();
    if inhalt.len() > uebergabe::MAX_ANGEBOT {
        return Err("Die Einladung wird zu groß (Server-Zertifikat zu lang).".into());
    }
    uebergabe::angebot_verpacken(&inhalt, code)
}

/// Ist das eine verschlossene Einladung (statt der alten Klartext-Datei)?
pub fn ist_versiegelt(bytes: &[u8]) -> bool {
    bytes.starts_with(b"A3KUEB")
}

/// Einladung mit dem Code öffnen und alles prüfen, was ohne Netz geht.
pub fn einladung_entsiegeln(bytes: &[u8], code: &str) -> Result<VersiegelteEinladung, String> {
    let keine = || "Das ist keine Einladung aus Dispo 3000.".to_string();
    let kaputt = || "Die Einladung ist beschädigt. Bitte lass dir eine neue erstellen.".to_string();
    if !ist_versiegelt(bytes) {
        return Err(keine());
    }
    if !bytes.starts_with(b"A3KUEB01") {
        return Err("Diese Einladung stammt aus einer neueren Dispo-Version. Bitte Dispo aktualisieren.".into());
    }
    if bytes.len() < 9 || bytes[8] != 0x03 {
        return Err(keine());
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
        Some(n) if n > FORMAT => return Err("Diese Einladung stammt aus einer neueren Dispo-Version. Bitte Dispo aktualisieren.".into()),
        _ => return Err(kaputt()),
    }
    let einladung = einladung_pruefen(&v["einladung"].to_string())?;
    if einladung.plan_id.is_empty() {
        return Err(kaputt());
    }
    let team_schluessel: TeamSchluessel = serde_json::from_value(v["team_schluessel"].clone()).map_err(|_| kaputt())?;
    bytes_aus(&team_schluessel).map_err(|_| kaputt())?;
    let org_name = v["org_name"].as_str().unwrap_or("").trim().chars().take(MAX_ORG_NAME).collect();
    Ok(VersiegelteEinladung { einladung, org_name, team_schluessel })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn einladung() -> Einladung {
        Einladung {
            typ: "antrag3000-einladung".into(),
            enroll_url: "https://sync.antrag3000.de".into(),
            sync_adresse: "team.antrag3000.de:8443".into(),
            token: "EINMAL-TOKEN-123".into(),
            ablauf: "2026-12-11".into(),
            ca_pem: String::new(),
            plan_id: "plan-0123456789abcdef01234567".into(),
        }
    }
    const PLAN: &str = "plan-0123456789abcdef01234567";

    /// Mit Brainstorm vereinbarter Prüfwert: Beide Programme müssen genau das
    /// ausrechnen. Ändert er sich, passen die Rechner eines Teams nicht mehr zusammen.
    #[test]
    fn brainstorm_schluessel_wie_vereinbart() {
        let team = TeamSchluessel { id: "77".repeat(16), wert: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f".into() };
        let konto = "0123456789abcdef-Prüfkonto";
        let b = brainstorm_ableiten(&team, konto).unwrap();
        assert_eq!(b.wert.as_str(), "fce368225fba9af26637829273aeba30b89f3c083b1e7b48efa52097d64f2b65");
        assert_eq!(b.id, "e0c29eb0464c688ff585729332c19695");
        // Nur Schlüssel und Konto zählen: Jedes Konto und jedes Team bekommt etwas anderes.
        let anders = brainstorm_ableiten(&team, "anderes-konto").unwrap();
        assert!(anders.wert != b.wert && anders.id != b.id);
        let fremd = brainstorm_ableiten(&neu(), konto).unwrap();
        assert!(fremd.wert != b.wert && fremd.id != b.id);
        // Grenzen: 200 Zeichen gehen, leer, länger oder ein kaputter Schlüssel nicht.
        assert!(brainstorm_ableiten(&team, &"ü".repeat(200)).is_ok());
        assert!(brainstorm_ableiten(&team, &"ü".repeat(201)).is_err());
        assert!(brainstorm_ableiten(&team, "").is_err());
        assert!(brainstorm_ableiten(&TeamSchluessel { id: team.id.clone(), wert: "zz".into() }, konto).is_err());
    }

    fn enthaelt(heu: &[u8], nadel: &str) -> bool {
        heu.windows(nadel.len()).any(|w| w == nadel.as_bytes())
    }

    #[test]
    fn schluessel_sind_zufaellig_und_lesbar() {
        let a = neu();
        let b = neu();
        assert_ne!(a, b);
        assert_eq!(a.id.len(), 32);
        assert_eq!(a.wert.len(), 64);
        assert!(bytes_aus(&a).is_ok());
        assert!(bytes_aus(&TeamSchluessel { id: a.id.clone(), wert: "zz".into() }).is_err());
    }

    #[test]
    fn block_hin_und_zurueck_ohne_klartext() {
        let k = neu();
        let paket = r#"{"format":"dispo-stufe2","personen":[{"id":"p1","telefon":"0171-GEHEIM-4711"}]}"#;
        let block = block_verschliessen(&k, PLAN, paket).unwrap();
        // Der Server sieht nichts vom Inhalt – nur Zeichensalat.
        for nadel in ["GEHEIM", "telefon", "personen", PLAN, "dispo-stufe2", &k.wert] {
            assert!(!enthaelt(&block, nadel), "Klartext im Block: {nadel}");
        }
        // Die Schlüssel-Kennung steht (absichtlich) im Kopf.
        assert_eq!(block_schluessel_id(&block).unwrap(), k.id);
        let zurueck: serde_json::Value = serde_json::from_str(&block_oeffnen(&block, &k, PLAN).unwrap()).unwrap();
        assert_eq!(zurueck, serde_json::from_str::<serde_json::Value>(paket).unwrap());
    }

    #[test]
    fn block_nur_mit_richtigem_schluessel_und_plan() {
        let k = neu();
        let block = block_verschliessen(&k, PLAN, "{}").unwrap();
        // anderer Schlüssel
        let fremd = neu();
        assert!(block_oeffnen(&block, &fremd, PLAN).unwrap_err().contains("anderen Team-Schlüssel"));
        // gleiche Kennung, falscher Wert (z. B. beschädigter Tresor)
        let falsch = TeamSchluessel { id: k.id.clone(), wert: fremd.wert.clone() };
        assert!(block_oeffnen(&block, &falsch, PLAN).unwrap_err().contains("beschädigt"));
        // anderer Plan
        assert!(block_oeffnen(&block, &k, "plan-ffffffffffffffffffffffff").unwrap_err().contains("anderen Plan"));
        // ein Byte verändert
        let mut kaputt = block.clone();
        let n = kaputt.len() - 20;
        kaputt[n] ^= 1;
        assert!(block_oeffnen(&kaputt, &k, PLAN).is_err());
        // Müll
        assert!(block_oeffnen(b"kein block", &k, PLAN).is_err());
    }

    #[test]
    fn block_mit_anderem_zweck_gilt_nicht() {
        // Eine Papierkram-Postfach-Nachricht mit demselben Schlüssel ist kein Team-Stand.
        let k = neu();
        let (id, wert) = bytes_aus(&k).unwrap();
        let fremd = uebergabe::post_verpacken(&id, &wert, r#"{"dateien":[],"plan_id":"plan-0123456789abcdef01234567","paket":{}}"#, &[]).unwrap();
        assert!(block_oeffnen(&fremd, &k, PLAN).is_err());
        let neuer = uebergabe::post_verpacken(&id, &wert, r#"{"dateien":[],"zweck":"dispo-stufe2","format":2,"plan_id":"plan-0123456789abcdef01234567","paket":{}}"#, &[]).unwrap();
        assert!(block_oeffnen(&neuer, &k, PLAN).unwrap_err().contains("neueren Dispo-Version"));
    }

    #[test]
    fn block_grenzen() {
        let k = neu();
        assert!(block_verschliessen(&k, "../x", "{}").is_err());
        assert!(block_verschliessen(&k, PLAN, "[1]").is_err());
        assert!(block_verschliessen(&k, PLAN, "kein json").is_err());
        let gross = format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_BLOCK));
        assert!(block_verschliessen(&k, PLAN, &gross).unwrap_err().contains("zu groß"));
    }

    #[test]
    fn einladung_hin_und_zurueck_ohne_klartext() {
        let e = VersiegelteEinladung { einladung: einladung(), org_name: "  Theater Blau  ".into(), team_schluessel: neu() };
        let code = uebergabe::code_erzeugen();
        let datei = einladung_versiegeln(&e, &code).unwrap();
        assert!(ist_versiegelt(&datei));
        for nadel in ["EINMAL-TOKEN", "Theater Blau", &e.team_schluessel.wert, "plan-0123", "sync.antrag3000"] {
            assert!(!enthaelt(&datei, nadel), "Klartext in der Einladung: {nadel}");
        }
        // Code darf klein und ohne Striche getippt werden.
        let getippt = code.replace('-', " ").to_lowercase();
        let zurueck = einladung_entsiegeln(&datei, &getippt).unwrap();
        assert_eq!(zurueck.einladung, e.einladung);
        assert_eq!(zurueck.team_schluessel, e.team_schluessel);
        assert_eq!(zurueck.org_name, "Theater Blau");
    }

    #[test]
    fn einladung_falscher_code_und_fremde_dateien() {
        let e = VersiegelteEinladung { einladung: einladung(), org_name: "X".into(), team_schluessel: neu() };
        let code = uebergabe::code_erzeugen();
        let datei = einladung_versiegeln(&e, &code).unwrap();
        let anderer = uebergabe::code_erzeugen();
        assert!(einladung_entsiegeln(&datei, &anderer).unwrap_err().contains("Code passt nicht"));
        assert!(einladung_entsiegeln(&datei, "zu kurz").unwrap_err().contains("Format"));
        // Alte Klartext-Einladung ist keine versiegelte.
        assert!(!ist_versiegelt(br#"{"typ":"antrag3000-einladung"}"#));
        assert!(einladung_entsiegeln(br#"{"typ":"antrag3000-einladung"}"#, &code).is_err());
        // Ein Kopplungs-Angebot aus Antrag/Papierkram (gleiches Format, anderer
        // Zweck) gilt hier nicht als Einladung – auch mit dem richtigen Code.
        let angebot = uebergabe::angebot_verpacken(r#"{"format":"antrag3000-kopplung","version":1,"kopplung_id":"00","schluessel":"00"}"#, &code).unwrap();
        assert!(einladung_entsiegeln(&angebot, &code).unwrap_err().contains("keine Einladung"));
        // Eine Postfach-Nachricht ebenso wenig.
        let k = neu();
        let block = block_verschliessen(&k, PLAN, "{}").unwrap();
        assert!(einladung_entsiegeln(&block, &code).unwrap_err().contains("keine Einladung"));
    }

    #[test]
    fn einladung_wird_geprueft() {
        let code = uebergabe::code_erzeugen();
        // Ohne Plan-Kennung (z. B. aus Antrag) wird nichts versiegelt.
        let mut ohne = einladung();
        ohne.plan_id = String::new();
        assert!(einladung_versiegeln(&VersiegelteEinladung { einladung: ohne, org_name: "X".into(), team_schluessel: neu() }, &code).is_err());
        // Fremder Server-Typ im Inneren wird beim Öffnen abgewiesen.
        let mut fremd = einladung();
        fremd.enroll_url = "http://evil.example".into();
        let inhalt = serde_json::json!({ "zweck": EINLADUNG_ZWECK, "format": 1, "einladung": fremd, "org_name": "X", "team_schluessel": neu() }).to_string();
        let datei = uebergabe::angebot_verpacken(&inhalt, &code).unwrap();
        assert!(einladung_entsiegeln(&datei, &code).is_err());
        // Kaputter Schlüssel im Inneren.
        let inhalt = serde_json::json!({ "zweck": EINLADUNG_ZWECK, "format": 1, "einladung": einladung(), "org_name": "X", "team_schluessel": { "id": "00", "wert": "11" } }).to_string();
        let datei = uebergabe::angebot_verpacken(&inhalt, &code).unwrap();
        assert!(einladung_entsiegeln(&datei, &code).unwrap_err().contains("beschädigt"));
        // Neuere Version.
        let inhalt = serde_json::json!({ "zweck": EINLADUNG_ZWECK, "format": 2 }).to_string();
        let datei = uebergabe::angebot_verpacken(&inhalt, &code).unwrap();
        assert!(einladung_entsiegeln(&datei, &code).unwrap_err().contains("neueren"));
        // Langer Org-Name wird gekürzt.
        let e = VersiegelteEinladung { einladung: einladung(), org_name: "ä".repeat(500), team_schluessel: neu() };
        let datei = einladung_versiegeln(&e, &code).unwrap();
        assert_eq!(einladung_entsiegeln(&datei, &code).unwrap().org_name.chars().count(), MAX_ORG_NAME);
    }
}
