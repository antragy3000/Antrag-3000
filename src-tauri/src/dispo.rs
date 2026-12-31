// ============================================================
// Verbindung zu Dispo 3000 (Theaterdisposition) – Phase D5.
//
// WAS: Antrag 3000 und Dispo 3000 tauschen auf DEMSELBEN Computer
// verschlüsselte Nachrichten über zwei Ordner („Postfächer“) aus:
//   - das Postfach von Dispo  (…\com.antrag3000.dispo\postfach):
//     dort liegt Dispos Kopplungs-Angebot; wir legen die Bestätigung und
//     den Projekte-Stand hinein (Format „antrag3000-projekte“, D5-1).
//   - unser eigenes Postfach  (…\com.antrag3000.app\postfach):
//     dort legt Dispo später die Zahlen für den Sachbericht ab (D5-7/8).
//
// WARUM ein Ordner und kein Netz: CLAUDE.md Prinzip 1 – sensible Daten
// verlassen das Gerät nie. Ein Ordner auf der eigenen Platte braucht keinen
// offenen Netzwerk-Anschluss. Was dort liegt, ist verschlüsselt (AES-256-GCM)
// mit einem zufälligen Schlüssel, den nur die beiden Tresore kennen.
// Ausgetauscht wird er EINMAL beim Koppeln: Dispo legt ein Angebot ab,
// verschlüsselt mit einem 12-Zeichen-Code; den tippt der Mensch hier ein.
//
// Das Dateiformat steht NICHT hier, sondern in der gemeinsamen Datei
// papierkram-app/src-tauri/src/uebergabe.rs (eingebunden über papierkram.rs).
// Die bleibt unverändert – wir benutzen nur ihre fertigen Bausteine.
//
// Reihenfolge beim Koppeln (wie bei Papierkram, damit nie eine Seite einen
// Schlüssel hat, den die andere nicht kennt): annehmen (nur lesen) ->
// Fenster speichert den Schlüssel im Tresor -> bestätigen (eigenes Postfach
// anlegen, Bestätigung ablegen, Angebot löschen).
//
// Regeln (Bauplan §3.2):
//   - Das Postfach von Dispo legen wir NIE an. Fehlt Dispo hier, gibt es
//     eine verständliche Meldung.
//   - Wir nehmen nur Dispos Formate an (hier: „dispo3000-zahlen“). Eine
//     zurückgespiegelte eigene Nachricht wird abgelehnt.
//   - Dateien einer fremden Kopplung (oder fremde Dateien überhaupt)
//     werden nie gelesen und nie gelöscht.
// ============================================================

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::papierkram::uebergabe;

/// Ordnername der Dispo-Daten (= Tauri-„identifier“ von Dispo 3000).
pub const DISPO_KENNUNG: &str = "com.antrag3000.dispo";
/// Unser eigener Ordnername (= „identifier“ in tauri.conf.json). Dispo
/// rechnet später genauso: Datenordner + dieser Name + „postfach“.
pub const ANTRAG_KENNUNG: &str = "com.antrag3000.app";

/// Formate (Bauplan §4). Nur diese drei gehen hinaus bzw. herein.
const FORMAT_ANGEBOT: &str = "dispo3000-kopplung";
const FORMAT_OK: &str = "antrag3000-dispo-ok";
const FORMAT_PROJEKTE: &str = "antrag3000-projekte";
/// Das einzige Format, das wir aus unserem Postfach öffnen.
const FORMAT_VON_DISPO: &[&str] = &["dispo3000-zahlen"];

/// Dateiname-Teil des Projekte-Stands: Eine neue Nachricht ersetzt die
/// noch nicht abgeholte (gleicher Name).
const TEIL_PROJEKTE: &str = "projekte";

/// Höchstens so viele Angebote probieren – jedes kostet wegen der absichtlich
/// teuren Code-Rechnung einen Moment. Normal liegt genau eins da.
const MAX_ANGEBOTE_PRUEFEN: usize = 5;

const DISPO_FEHLT: &str = "Dispo 3000 ist auf diesem Computer nicht eingerichtet \
     (oder wurde noch nie gestartet).";

/// Nur für Tests (Debug-Bau): Eine Umgebungsvariable ersetzt den Ordner.
/// Im fertigen Programm gibt es das nicht.
fn test_ordner(_variable: &str) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    {
        std::env::var_os(_variable).map(PathBuf::from)
    }
    #[cfg(not(debug_assertions))]
    {
        None
    }
}

fn datenordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().data_dir().map_err(|e| format!("Datenordner nicht ermittelbar: {e}"))
}

/// Das Postfach von Dispo – oder None, wenn Dispo hier noch nie gestartet
/// wurde. WARUM wir es nie anlegen: Ein Ordner im Namen einer fremden App
/// würde vortäuschen, sie sei da.
fn dispo_ordner(app: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    if let Some(p) = test_ordner("DISPO_POSTFACH") {
        return Ok(p.is_dir().then_some(p));
    }
    let dispo = datenordner(app)?.join(DISPO_KENNUNG);
    if !dispo.is_dir() {
        return Ok(None);
    }
    Ok(Some(dispo.join(uebergabe::POSTFACH_ORDNER)))
}

fn dispo_pflicht(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    dispo_ordner(app)?.ok_or_else(|| DISPO_FEHLT.to_string())
}

/// Unser eigenes Postfach (wird erst beim Koppeln angelegt).
fn eigener_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = test_ordner("ANTRAG_POSTFACH") {
        return Ok(p);
    }
    Ok(datenordner(app)?.join(ANTRAG_KENNUNG).join(uebergabe::POSTFACH_ORDNER))
}

/// Gibt es Dispo (und damit sein Postfach) auf diesem Computer?
#[tauri::command]
pub fn dispo_da(app: tauri::AppHandle) -> bool {
    matches!(dispo_ordner(&app), Ok(Some(_)))
}

// ---------- Koppeln ----------

/// Was beim Annehmen herauskommt. Der Schlüssel geht ans Fenster, damit es
/// ihn im Tresor speichert – sonst nirgendwohin.
#[derive(Serialize, Debug)]
pub struct DispoKopplung {
    pub kopplung_id: String,
    pub schluessel: String,
    /// Name der Organisation in Dispo (nur zur Anzeige).
    pub organisation: String,
}

/// Inhalt eines geöffneten Angebots prüfen. `id` = Kennung aus dem Dateinamen.
fn angebot_lesen(json: &str, id: &[u8; uebergabe::KOPPLUNG_ID_LAENGE]) -> Result<DispoKopplung, String> {
    let kaputt = || "Das Kopplungs-Angebot von Dispo ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(json).map_err(|_| kaputt())?;
    if v["format"] != FORMAT_ANGEBOT {
        return Err(kaputt());
    }
    match v["version"].as_u64() {
        Some(1) => {}
        Some(n) if n > 1 => {
            return Err("Dieses Kopplungs-Angebot stammt aus einer neueren Dispo-Version. Bitte aktualisiere Antrag 3000.".into())
        }
        _ => return Err(kaputt()),
    }
    let kid = v["kopplung_id"].as_str().ok_or_else(kaputt)?;
    if uebergabe::id_aus_hex(kid)? != *id {
        return Err(kaputt());
    }
    let schluessel = v["schluessel"].as_str().ok_or_else(kaputt)?;
    uebergabe::schluessel_aus_hex(schluessel)?;
    Ok(DispoKopplung {
        kopplung_id: uebergabe::hex(id),
        schluessel: schluessel.to_string(),
        organisation: v["organisation"].as_str().unwrap_or("").chars().take(200).collect(),
    })
}

/// Sucht im Postfach von Dispo das Angebot, das zu diesem Code passt
/// (nur lesen – legt nichts an, löscht nichts).
fn angebot_suchen(ordner: &Path, code: &str) -> Result<DispoKopplung, String> {
    // Tippfehler im Aufbau sofort melden (ohne die teure Rechnung).
    uebergabe::code_normalisieren(code)?;
    let angebote: Vec<_> = uebergabe::postfach_auflisten(ordner)?
        .into_iter()
        .filter_map(|e| match e.datei {
            uebergabe::PostfachDatei::Angebot { id } => Some((e.name, id)),
            _ => None,
        })
        .take(MAX_ANGEBOTE_PRUEFEN)
        .collect();
    if angebote.is_empty() {
        return Err("Dispo hat gerade kein Kopplungs-Angebot bereitgelegt. Klicke in Dispo unter \
                    „Einstellungen“ → „Verbindungen“ auf „Mit Antrag 3000 koppeln“ – dort erscheint der Code."
            .into());
    }
    for (name, id) in angebote {
        let Ok(bytes) = uebergabe::postfach_lesen(ordner, &name) else { continue };
        let Ok(json) = uebergabe::angebot_auspacken(&bytes, code) else { continue };
        return angebot_lesen(&json, &id);
    }
    Err("Der Code passt nicht. Bitte noch einmal genau abtippen – oder in Dispo einen neuen Code anzeigen lassen.".into())
}

/// Koppeln, Schritt 1: Angebot mit dem Code öffnen. Legt noch NICHTS ab.
/// `async`: die Code-Rechnung dauert absichtlich etwas.
#[tauri::command]
pub async fn dispo_kopplung_annehmen(app: tauri::AppHandle, code: String) -> Result<DispoKopplung, String> {
    angebot_suchen(&dispo_pflicht(&app)?, &code)
}

/// Kurzer Text aus einem JSON-Wert (fehlt er: leer).
fn kurz(v: &serde_json::Value, max: usize) -> String {
    v.as_str().unwrap_or("").chars().take(max).collect()
}

/// Bestätigung ablegen, eigenes Postfach anlegen und das Angebot löschen.
fn bestaetigung_ablegen(
    dispo: &Path,
    eigen: &Path,
    kopplung_id: &str,
    schluessel: &str,
    organisation: &serde_json::Value,
    app_version: &str,
    jetzt: &str,
) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    // Unser Postfach gleich mit anlegen: Dispo sieht daran später, dass
    // Antrag 3000 hier eingerichtet ist (für die Zahlen, D5-7).
    std::fs::create_dir_all(eigen).map_err(|e| format!("Das Postfach von Antrag 3000 ließ sich nicht anlegen: {e}"))?;
    let manifest = serde_json::json!({
        "format": FORMAT_OK,
        "version": 1,
        "kopplung_id": uebergabe::hex(&id),
        "organisation": { "id": kurz(&organisation["id"], 200), "name": kurz(&organisation["name"], 200) },
        "app": { "name": "Antrag 3000", "version": app_version.chars().take(40).collect::<String>() },
        "erstellt_am": jetzt.chars().take(40).collect::<String>(),
        "dateien": [],
    })
    .to_string();
    let paket = uebergabe::post_verpacken(&id, &key, &manifest, &[])?;
    uebergabe::postfach_schreiben(dispo, &uebergabe::nachricht_dateiname(&id, uebergabe::TEIL_OK)?, &paket)?;
    // Das Angebot ist verbraucht. Klappt das Löschen nicht, ist das harmlos:
    // Dispo räumt es nach der Bestätigung selbst weg.
    let _ = uebergabe::postfach_entfernen(dispo, &uebergabe::angebot_dateiname(&id));
    Ok(())
}

/// Koppeln, Schritt 2 – erst NACHDEM der Schlüssel im Tresor gespeichert ist.
#[tauri::command]
pub fn dispo_kopplung_bestaetigen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    organisation: serde_json::Value,
    app_version: String,
    jetzt: String,
) -> Result<(), String> {
    bestaetigung_ablegen(
        &dispo_pflicht(&app)?,
        &eigener_ordner(&app)?,
        &kopplung_id,
        &schluessel,
        &organisation,
        &app_version,
        &jetzt,
    )
}

// ---------- Senden: Projekte-Stand (Weg 1 + 2) ----------

/// Prüft, dass wirklich nur ein Projekte-Stand hinausgeht. WARUM in Rust
/// noch einmal: Dieser Befehl soll für nichts anderes taugen – auch nicht
/// aus Versehen für ein anderes Manifest mit sensiblen Daten.
fn projekte_pruefen(manifest: &str) -> Result<(), String> {
    let kaputt = || "Interner Fehler: Der Projekte-Stand für Dispo ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(manifest).map_err(|_| kaputt())?;
    if v["format"] != FORMAT_PROJEKTE || v["version"].as_u64() != Some(1) || !v["projekte"].is_array() {
        return Err(kaputt());
    }
    // Keine Dateien: der Projekte-Stand ist reiner Text.
    if v["dateien"].as_array().map(|d| d.is_empty()) != Some(true) {
        return Err(kaputt());
    }
    Ok(())
}

/// Projekte-Stand verschlüsselt ins Postfach von Dispo legen.
fn projekte_ablegen(dispo: &Path, kopplung_id: &str, schluessel: &str, manifest: &str) -> Result<String, String> {
    projekte_pruefen(manifest)?;
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let paket = uebergabe::post_verpacken(&id, &key, manifest, &[])?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_PROJEKTE)?;
    uebergabe::postfach_schreiben(dispo, &name, &paket)?;
    Ok(name)
}

/// Projekte-Stand senden (automatisch, siehe D5-4). Gibt den Dateinamen zurück.
#[tauri::command]
pub fn dispo_projekte_senden(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    manifest: String,
) -> Result<String, String> {
    projekte_ablegen(&dispo_pflicht(&app)?, &kopplung_id, &schluessel, &manifest)
}

// ---------- Empfangen: unser eigenes Postfach ----------

/// Eine Nachricht von Dispo in unserem Postfach (nur Angaben aus dem
/// Dateinamen – noch nicht geöffnet).
#[derive(Serialize, Debug)]
pub struct DispoPost {
    pub name: String,
    /// Teil des Dateinamens (bei Zahlen: aus der Antrag-Projekt-Kennung).
    pub teil: String,
    pub groesse: u64,
    /// Sekunden seit 1970, 0 wenn unbekannt.
    pub geaendert: u64,
}

/// Nachrichten DIESER Kopplung in unserem Postfach, neueste zuerst.
/// Fehlt der Ordner, ist die Liste leer. Alles andere wird übergangen.
fn post_liste(eigen: &Path, kopplung_id: &str) -> Result<Vec<DispoPost>, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    Ok(uebergabe::postfach_auflisten(eigen)?
        .into_iter()
        .filter_map(|e| match e.datei {
            uebergabe::PostfachDatei::Nachricht { id: nid, teil } if nid == id && teil != uebergabe::TEIL_OK && teil != TEIL_KONTO => {
                Some(DispoPost { name: e.name, teil, groesse: e.groesse, geaendert: e.geaendert })
            }
            _ => None,
        })
        .collect())
}

/// Gehört dieser Dateiname zu einer Nachricht DIESER Kopplung?
fn eigene_nachricht(name: &str, id: &[u8; uebergabe::KOPPLUNG_ID_LAENGE]) -> Result<(), String> {
    match uebergabe::postfach_name_lesen(name) {
        Some(uebergabe::PostfachDatei::Nachricht { id: nid, teil }) if nid == *id && teil != uebergabe::TEIL_OK => Ok(()),
        _ => Err("Diese Datei gehört nicht zur Kopplung mit Dispo.".into()),
    }
}

/// Eine Nachricht öffnen -> Manifest (JSON-Text). Genau geprüft wird der
/// Inhalt danach im Fenster (D5-8); hier nur: richtige Kopplung, richtiger
/// Schlüssel, ein Format von Dispo, keine Dateien.
fn post_oeffnen(eigen: &Path, kopplung_id: &str, schluessel: &str, name: &str) -> Result<String, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    eigene_nachricht(name, &id)?;
    let bytes = uebergabe::postfach_lesen(eigen, name)?;
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err("Diese Datei gehört nicht zur Kopplung mit Dispo.".into());
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &key)?;
    let kaputt = || "Die Nachricht von Dispo ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(&manifest).map_err(|_| kaputt())?;
    let format = v["format"].as_str().unwrap_or("");
    if !FORMAT_VON_DISPO.contains(&format) {
        return Err("Diese Nachricht ist nicht von Dispo 3000 (unbekanntes Format).".into());
    }
    match v["version"].as_u64() {
        Some(1) => {}
        Some(n) if n > 1 => {
            return Err("Diese Nachricht stammt aus einer neueren Dispo-Version. Bitte beide Programme aktualisieren.".into())
        }
        _ => return Err(kaputt()),
    }
    if !dateien.is_empty() {
        return Err(kaputt());
    }
    Ok(manifest)
}

/// Nachricht löschen – nur, wenn sie zu DIESER Kopplung gehört.
fn post_entfernen(eigen: &Path, kopplung_id: &str, name: &str) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    eigene_nachricht(name, &id)?;
    uebergabe::postfach_entfernen(eigen, name)
}

#[tauri::command]
pub fn dispo_postfach_liste(app: tauri::AppHandle, kopplung_id: String) -> Result<Vec<DispoPost>, String> {
    post_liste(&eigener_ordner(&app)?, &kopplung_id)
}

#[tauri::command]
pub fn dispo_postfach_oeffnen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    name: String,
) -> Result<String, String> {
    post_oeffnen(&eigener_ordner(&app)?, &kopplung_id, &schluessel, &name)
}

#[tauri::command]
pub fn dispo_postfach_entfernen(app: tauri::AppHandle, kopplung_id: String, name: String) -> Result<(), String> {
    post_entfernen(&eigener_ordner(&app)?, &kopplung_id, &name)
}

// ---------- Vorschlag „Auch mit dem Team verbinden?“ (K2b) ----------
//
// Dispo kann Antrag 3000 in dasselbe Team holen (CLAUDE.md Grundprinzip 5) und
// legt dafür einen Einmal-Code in unser Postfach. Hier wird er nur gelesen und
// streng geprüft. Ins Netz geht er erst nach dem Klick auf „Verbinden“, und
// zwar in sync.rs (team_beitreten). Vorbild: brainstorm-app postfach.rs.

/// Dateiname-Teil des Codes. Die Zahlen-Abholung übergeht ihn (post_liste).
const TEIL_KONTO: &str = "konto";
const FORMAT_KONTO_CODE: &str = "konto-programm-code";
/// Mehr braucht ein Code nicht (das Größte darin ist ein Zertifikat).
const KONTO_CODE_MAX: u64 = 64 * 1024;
const KONTO_TEXT_MAX: usize = 200;
const KONTO_KAPUTT: &str = "Der Vorschlag von Dispo fürs Team ist fehlerhaft aufgebaut.";

/// Inhalt der Datei: GENAU diese Felder (Dispo: postfach.rs konto_code_pruefen).
/// Fremde Felder lehnen wir ab, damit nie etwas anderes mitreist.
#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct KontoCode {
    pub format: String,
    pub version: u64,
    pub fuer_app: String,
    pub von_app: String,
    /// Der Einmal-Code. Bleibt im Rust-Teil, das Fenster bekommt ihn nie.
    pub token: String,
    pub ablauf: String,
    pub service_ca_pem: String,
    pub server: String,
    pub adresse: String,
    pub konto_kennung: String,
    pub team_name: String,
    pub geraet_name: String,
    pub erstellt_am: String,
    pub dateien: Vec<serde_json::Value>,
}

impl KontoCode {
    /// Name dieses Computers im Team, so wie Dispo ihn nennt.
    pub fn computer(&self) -> &str {
        let n = self.geraet_name.trim();
        if n.is_empty() { "Antrag-Computer" } else { n }
    }
}

fn konto_code_pruefen(json: &str) -> Result<KontoCode, String> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|_| KONTO_KAPUTT)?;
    if v["format"] == FORMAT_KONTO_CODE && v["version"].as_u64().is_some_and(|n| n > 1) {
        return Err("Der Vorschlag fürs Team stammt aus einer neueren Dispo-Version. Bitte aktualisiere Antrag 3000.".into());
    }
    let c: KontoCode = serde_json::from_value(v).map_err(|_| KONTO_KAPUTT)?;
    let kurz_genug = [&c.ablauf, &c.server, &c.adresse, &c.konto_kennung, &c.team_name, &c.geraet_name, &c.erstellt_am]
        .iter()
        .all(|t| t.chars().count() <= KONTO_TEXT_MAX);
    let token_ok = !c.token.is_empty() && c.token.len() <= 200 && c.token.chars().all(|z| z.is_ascii_alphanumeric());
    if c.format != FORMAT_KONTO_CODE
        || c.version != 1
        || c.fuer_app != "antrag"
        || c.von_app != "dispo"
        || !c.dateien.is_empty()
        || !kurz_genug
        || !token_ok
        || c.konto_kennung.is_empty()
        || !c.service_ca_pem.contains("BEGIN CERTIFICATE")
        || json.contains("PRIVATE KEY")
    {
        return Err(KONTO_KAPUTT.into());
    }
    Ok(c)
}

/// Liegt ein Code für diese Kopplung bereit? Nur lesen.
fn konto_code_lesen(eigen: &Path, kopplung_id: &str, schluessel: &str) -> Result<Option<KontoCode>, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_KONTO)?;
    let Ok(meta) = std::fs::metadata(eigen.join(&name)) else { return Ok(None) };
    if meta.len() > KONTO_CODE_MAX {
        return Err(KONTO_KAPUTT.into());
    }
    let bytes = uebergabe::postfach_lesen(eigen, &name)?;
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err(KONTO_KAPUTT.into());
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &key)?;
    if !dateien.is_empty() {
        return Err(KONTO_KAPUTT.into());
    }
    konto_code_pruefen(&manifest).map(Some)
}

/// Für sync.rs (team_beitreten): der Code aus unserem Postfach.
pub(crate) fn konto_code(app: &tauri::AppHandle, kopplung_id: &str, schluessel: &str) -> Result<Option<KontoCode>, String> {
    konto_code_lesen(&eigener_ordner(app)?, kopplung_id, schluessel)
}

/// Was das Fenster vom Vorschlag sieht: alles zum Anzeigen, NICHT den Code.
#[derive(Serialize, Debug, PartialEq)]
pub struct TeamVorschlag {
    pub team_name: String,
    pub konto_kennung: String,
    pub computer: String,
    pub server: String,
    /// UTC, „JJJJ-MM-TT hh:mm:ss“ (so schreibt es der Server).
    pub ablauf: String,
    pub erstellt_am: String,
}

fn als_vorschlag(c: KontoCode) -> TeamVorschlag {
    TeamVorschlag {
        computer: c.computer().to_string(),
        team_name: c.team_name,
        konto_kennung: c.konto_kennung,
        server: c.server,
        ablauf: c.ablauf,
        erstellt_am: c.erstellt_am,
    }
}

/// Schlägt Dispo vor, Antrag 3000 auch mit dem Team zu verbinden? Nur
/// nachsehen, nichts geht ins Netz.
#[tauri::command]
pub fn team_vorschlag_lesen(app: tauri::AppHandle, kopplung_id: String, schluessel: String) -> Result<Option<TeamVorschlag>, String> {
    Ok(konto_code(&app, &kopplung_id, &schluessel)?.map(als_vorschlag))
}

/// Vorschlag weglegen: abgelehnt oder eingelöst.
#[tauri::command]
pub fn team_vorschlag_entfernen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    let name = uebergabe::nachricht_dateiname(&uebergabe::id_aus_hex(&kopplung_id)?, TEIL_KONTO)?;
    uebergabe::postfach_entfernen(&eigener_ordner(&app)?, &name)
}

// ------------------------------------------------------------
// Tests (alle Daten erfunden, alles in eigenen Testordnern)
//
// WARUM so wenige Codes: Die Code-Rechnung (Argon2, 64 MB) ist im
// Testmodus langsam. Darum EIN Kreislauf-Test mit allem Wichtigen.
// ------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// Leerer Ordner nur für diesen Test (wird am Ende entfernt).
    fn testordner(name: &str) -> PathBuf {
        let z = uebergabe::kopplung_erzeugen().id; // nur als Zufallsname
        let p = std::env::temp_dir().join(format!("a3k-dispo-{name}-{}", uebergabe::hex(&z[..6])));
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    /// Legt ein Angebot ab – so, wie Dispo es tun wird (Bauplan §3.3).
    fn angebot_wie_dispo(ordner: &Path, format: &str) -> (uebergabe::Kopplung, String) {
        let k = uebergabe::kopplung_erzeugen();
        let code = uebergabe::code_erzeugen();
        let json = serde_json::json!({
            "format": format, "version": 1,
            "kopplung_id": uebergabe::hex(&k.id), "schluessel": uebergabe::hex(k.schluessel.as_ref()),
            "organisation": "Freie Bühne Nord e. V.", "erstellt_am": "2026-12-05T10:00:00.000Z",
        })
        .to_string();
        let bytes = uebergabe::angebot_verpacken(&json, &code).unwrap();
        uebergabe::postfach_schreiben(ordner, &uebergabe::angebot_dateiname(&k.id), &bytes).unwrap();
        (k, code)
    }

    /// Nachricht von „Dispo“ in unser Postfach legen.
    fn post_wie_dispo(ordner: &Path, k: &uebergabe::Kopplung, teil: &str, manifest: &serde_json::Value, dateien: &[Vec<u8>]) -> String {
        let paket = uebergabe::post_verpacken(&k.id, &k.schluessel, &manifest.to_string(), dateien).unwrap();
        let name = uebergabe::nachricht_dateiname(&k.id, teil).unwrap();
        uebergabe::postfach_schreiben(ordner, &name, &paket).unwrap();
        name
    }

    fn projekte(n: u32) -> String {
        serde_json::json!({
            "format": "antrag3000-projekte", "version": 1, "uebergabe_id": format!("u{n}"),
            "organisation": { "id": "org-1", "name": "Freie Bühne Nord e. V." },
            "projekte": [{ "id": "proj-1", "name": format!("Hafenklang {n}"), "fristen": [] }],
            "dateien": [],
        })
        .to_string()
    }

    fn namen(ordner: &Path) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(ordner)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().into_string().unwrap())
            .collect();
        v.sort();
        v
    }

    /// Der ganze Weg: Angebot -> annehmen -> bestätigen -> senden -> in
    /// „Dispo“ öffnen; dazu Zahlen von „Dispo“ empfangen. Fremde Dateien
    /// bleiben in beiden Ordnern liegen.
    #[test]
    fn kreislauf_mit_dispo() {
        let dispo = testordner("fach");
        let basis = testordner("eigen");
        let eigen = basis.join("postfach"); // gibt es noch nicht

        // Noch kein Angebot da.
        assert!(angebot_suchen(&dispo, "2345-6789-ABCD").unwrap_err().contains("kein Kopplungs-Angebot"));

        // Fremdes: Angebot einer anderen Kopplung (Papierkram-Format),
        // Nachricht einer fremden Kopplung, eine beliebige Textdatei.
        let (fremd, _fremd_code) = angebot_wie_dispo(&dispo, "antrag3000-kopplung");
        let fremd_post = post_wie_dispo(&dispo, &fremd, "projekte", &serde_json::json!({"dateien": []}), &[]);
        std::fs::write(dispo.join("notiz.txt"), b"bleibt").unwrap();

        let (k, code) = angebot_wie_dispo(&dispo, "dispo3000-kopplung");
        let angebot = uebergabe::angebot_dateiname(&k.id);

        // Falscher Code (beide Angebote probiert, keins passt).
        assert!(angebot_suchen(&dispo, "kaputt").is_err(), "falsches Format");
        let falsch = if code.starts_with('2') { code.replacen('2', "3", 1) } else { format!("2{}", &code[1..]) };
        assert!(angebot_suchen(&dispo, &falsch).unwrap_err().contains("passt nicht"));

        // Annehmen liest nur: Angebot bleibt, nichts wird angelegt.
        let a = angebot_suchen(&dispo, &code.to_lowercase()).unwrap();
        assert_eq!(a.kopplung_id, uebergabe::hex(&k.id));
        assert_eq!(a.schluessel, uebergabe::hex(k.schluessel.as_ref()));
        assert_eq!(a.organisation, "Freie Bühne Nord e. V.");
        assert!(dispo.join(&angebot).exists());
        assert!(!eigen.exists(), "Annehmen legt noch nichts an");

        // Bestätigen: eigener Ordner da, Bestätigung lesbar, Angebot weg.
        let org = serde_json::json!({ "id": "org-1", "name": "Freie Bühne Nord e. V.", "iban": "GEHEIM" });
        bestaetigung_ablegen(&dispo, &eigen, &a.kopplung_id, &a.schluessel, &org, "0.8.0", "2026-12-05T10:05:00Z").unwrap();
        assert!(eigen.is_dir(), "eigenes Postfach angelegt");
        assert!(!dispo.join(&angebot).exists(), "Angebot verbraucht");
        let ok_name = uebergabe::nachricht_dateiname(&k.id, uebergabe::TEIL_OK).unwrap();
        let (m, d) = uebergabe::post_auspacken(&uebergabe::postfach_lesen(&dispo, &ok_name).unwrap(), &k.schluessel).unwrap();
        let mv: serde_json::Value = serde_json::from_str(&m).unwrap();
        assert_eq!(mv["format"], "antrag3000-dispo-ok");
        assert_eq!(mv["kopplung_id"], a.kopplung_id);
        assert_eq!(mv["organisation"], serde_json::json!({ "id": "org-1", "name": "Freie Bühne Nord e. V." }));
        assert_eq!(mv["dateien"], serde_json::json!([]));
        assert!(!m.contains("GEHEIM"), "nur id + name der Organisation");
        assert!(d.is_empty());

        // Senden: zweimal = eine Datei (die neuere), mit dem Schlüssel lesbar.
        let n1 = projekte_ablegen(&dispo, &a.kopplung_id, &a.schluessel, &projekte(1)).unwrap();
        let n2 = projekte_ablegen(&dispo, &a.kopplung_id, &a.schluessel, &projekte(2)).unwrap();
        assert_eq!(n1, n2);
        assert_eq!(n2, format!("{}-projekte.a3kpost", a.kopplung_id));
        let (m, _) = uebergabe::post_auspacken(&uebergabe::postfach_lesen(&dispo, &n2).unwrap(), &k.schluessel).unwrap();
        assert_eq!(m, projekte(2));
        assert!(uebergabe::post_auspacken(&uebergabe::postfach_lesen(&dispo, &n2).unwrap(), &fremd.schluessel).is_err());

        // Nur ein Projekte-Stand darf hinaus.
        let anderes = r#"{"format":"antrag3000-uebergabe","version":1,"projekte":[],"dateien":[]}"#;
        assert!(projekte_ablegen(&dispo, &a.kopplung_id, &a.schluessel, anderes).is_err());
        let mit_datei = r#"{"format":"antrag3000-projekte","version":1,"projekte":[],"dateien":[{"groesse":1}]}"#;
        assert!(projekte_ablegen(&dispo, &a.kopplung_id, &a.schluessel, mit_datei).is_err());
        assert!(projekte_ablegen(&dispo, &a.kopplung_id, &a.schluessel, "kein json").is_err());
        assert!(projekte_ablegen(&dispo, "zz", &a.schluessel, &projekte(3)).is_err());
        assert!(projekte_ablegen(&dispo, &a.kopplung_id, "zz", &projekte(3)).is_err());

        // Im Dispo-Postfach: fremde Dateien unverändert da.
        assert_eq!(
            namen(&dispo),
            {
                let mut v = vec![
                    uebergabe::angebot_dateiname(&fremd.id),
                    fremd_post.clone(),
                    "notiz.txt".to_string(),
                    ok_name.clone(),
                    n2.clone(),
                ];
                v.sort();
                v
            }
        );

        // ---- Empfangen in unserem Postfach ----
        let zahlen = serde_json::json!({
            "format": "dispo3000-zahlen", "version": 1, "projekt_id": "proj-1", "dateien": [] });
        let n_zahlen = post_wie_dispo(&eigen, &k, &uebergabe::teil_aus_projekt_id("proj-1"), &zahlen, &[]);
        // Zurückgespiegelte eigene Nachricht, neuere Version, mit Datei:
        let n_spiegel = post_wie_dispo(&eigen, &k, "proj-2", &serde_json::json!({
            "format": "antrag3000-projekte", "version": 1, "dateien": [] }), &[]);
        let n_neu = post_wie_dispo(&eigen, &k, "proj-3", &serde_json::json!({
            "format": "dispo3000-zahlen", "version": 2, "dateien": [] }), &[]);
        let n_datei = post_wie_dispo(&eigen, &k, "proj-4", &serde_json::json!({
            "format": "dispo3000-zahlen", "version": 1, "dateien": [{ "groesse": 2 }] }), &[b"hi".to_vec()]);
        // Fremde Kopplung, Bestätigung und Textdatei im eigenen Ordner.
        let n_fremd = post_wie_dispo(&eigen, &fremd, "proj-1", &zahlen, &[]);
        let n_ok = post_wie_dispo(&eigen, &k, uebergabe::TEIL_OK, &serde_json::json!({ "dateien": [] }), &[]);
        std::fs::write(eigen.join("notiz.txt"), b"bleibt").unwrap();

        let liste: Vec<String> = post_liste(&eigen, &a.kopplung_id).unwrap().into_iter().map(|p| p.name).collect();
        let mut erwartet = vec![n_zahlen.clone(), n_spiegel.clone(), n_neu.clone(), n_datei.clone()];
        let mut l2 = liste.clone();
        l2.sort();
        erwartet.sort();
        assert_eq!(l2, erwartet, "nur Nachrichten dieser Kopplung, ohne Bestätigung");
        assert_eq!(post_liste(&eigen, &uebergabe::hex(&fremd.id)).unwrap().len(), 1);

        let m = post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &n_zahlen).unwrap();
        assert_eq!(serde_json::from_str::<serde_json::Value>(&m).unwrap(), zahlen);
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &n_spiegel).unwrap_err().contains("nicht von Dispo"));
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &n_neu).unwrap_err().contains("neueren"));
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &n_datei).is_err());
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &n_fremd).unwrap_err().contains("nicht zur Kopplung"));
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &n_ok).is_err());
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, "notiz.txt").is_err());
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &uebergabe::hex(fremd.schluessel.as_ref()), &n_zahlen).is_err());
        // Umbenannte fremde Datei (Kopf sagt fremde Kopplung) wird erkannt.
        let getarnt = uebergabe::nachricht_dateiname(&k.id, "getarnt").unwrap();
        std::fs::copy(eigen.join(&n_fremd), eigen.join(&getarnt)).unwrap();
        assert!(post_oeffnen(&eigen, &a.kopplung_id, &a.schluessel, &getarnt).unwrap_err().contains("nicht zur Kopplung"));

        // Entfernen: nur eigene Nachrichten.
        assert!(post_entfernen(&eigen, &a.kopplung_id, &n_fremd).is_err());
        assert!(post_entfernen(&eigen, &a.kopplung_id, &n_ok).is_err());
        assert!(post_entfernen(&eigen, &a.kopplung_id, "notiz.txt").is_err());
        post_entfernen(&eigen, &a.kopplung_id, &n_zahlen).unwrap();
        post_entfernen(&eigen, &a.kopplung_id, &n_zahlen).unwrap(); // schon weg = in Ordnung
        assert!(!eigen.join(&n_zahlen).exists());
        assert!(eigen.join(&n_fremd).exists() && eigen.join(&n_ok).exists() && eigen.join("notiz.txt").exists());

        // Fehlender Ordner = leere Liste.
        assert!(post_liste(&basis.join("gibt-es-nicht"), &a.kopplung_id).unwrap().is_empty());

        std::fs::remove_dir_all(&dispo).ok();
        std::fs::remove_dir_all(&basis).ok();
    }

    /// K2b: der Vorschlag fürs Team. Dieselben Felder wie in Dispo
    /// (postfach.rs dort, Test konto_code_an_antrag).
    #[test]
    fn vorschlag_fuers_team_wird_streng_geprueft() {
        let eigen = testordner("konto");
        let k = uebergabe::kopplung_erzeugen();
        let (kid, key) = (uebergabe::hex(&k.id), uebergabe::hex(k.schluessel.as_ref()));
        assert!(konto_code_lesen(&eigen, &kid, &key).unwrap().is_none(), "noch nichts da");
        let gut = || {
            serde_json::json!({ "format": "konto-programm-code", "version": 1, "fuer_app": "antrag",
                "von_app": "dispo", "token": "ABCDEFGH2345", "ablauf": "2026-12-27 18:00:00",
                "service_ca_pem": "-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n",
                "server": "https://sync.antrag3000.de", "adresse": "team.antrag3000.de:8443", "konto_kennung": "K1",
                "team_name": "Freie Bühne", "geraet_name": "Laptop Büro", "erstellt_am": "2026-12-26T10:00:00Z", "dateien": [] })
        };
        let ablegen = |m: &serde_json::Value| post_wie_dispo(&eigen, &k, TEIL_KONTO, m, &[]);
        let name = ablegen(&gut());
        let c = konto_code_lesen(&eigen, &kid, &key).unwrap().unwrap();
        assert_eq!(c.token, "ABCDEFGH2345");
        // Das Fenster bekommt den Code nicht.
        let v = als_vorschlag(c);
        assert_eq!((v.team_name.as_str(), v.computer.as_str()), ("Freie Bühne", "Laptop Büro"));
        assert!(!serde_json::to_string(&v).unwrap().contains("ABCDEFGH2345"));
        // Die Zahlen-Abholung sieht ihn nicht und kann ihn auch nicht öffnen.
        assert!(post_liste(&eigen, &kid).unwrap().is_empty());
        assert!(post_oeffnen(&eigen, &kid, &key, &name).unwrap_err().contains("unbekanntes Format"));
        // Falscher Schlüssel, andere Kopplung
        let fremd = uebergabe::kopplung_erzeugen();
        assert!(konto_code_lesen(&eigen, &kid, &uebergabe::hex(fremd.schluessel.as_ref())).is_err());
        assert!(konto_code_lesen(&eigen, &uebergabe::hex(&fremd.id), &key).unwrap().is_none());
        // Fremde Felder, anderes Programm, privater Schlüssel, zu lange Texte …
        for (feld, wert) in [
            ("team_schluessel", serde_json::json!("x")),
            ("fuer_app", serde_json::json!("brainstorm")),
            ("von_app", serde_json::json!("papierkram")),
            ("format", serde_json::json!("dispo3000-zahlen")),
            ("token", serde_json::json!("a/b")),
            ("token", serde_json::json!("")),
            ("konto_kennung", serde_json::json!("")),
            ("service_ca_pem", serde_json::json!("-----BEGIN PRIVATE KEY-----")),
            ("team_name", serde_json::json!("x".repeat(201))),
            ("dateien", serde_json::json!([{ "name": "x" }])),
        ] {
            let mut m = gut();
            m[feld] = wert;
            assert!(konto_code_pruefen(&m.to_string()).unwrap_err().contains("fehlerhaft"), "{feld}");
        }
        let mut m = gut();
        m.as_object_mut().unwrap().remove("server");
        ablegen(&m);
        assert!(konto_code_lesen(&eigen, &kid, &key).is_err(), "Feld fehlt");
        let mut m = gut();
        m["version"] = 2.into();
        ablegen(&m);
        assert!(konto_code_lesen(&eigen, &kid, &key).unwrap_err().contains("neueren"));
        let _ = std::fs::remove_dir_all(&eigen);
    }

    #[test]
    fn angebot_inhalt_wird_geprueft() {
        let id = [7u8; uebergabe::KOPPLUNG_ID_LAENGE];
        let gut = serde_json::json!({ "format": "dispo3000-kopplung", "version": 1,
            "kopplung_id": uebergabe::hex(&id), "schluessel": "ab".repeat(32), "organisation": "x".repeat(500) });
        assert_eq!(angebot_lesen(&gut.to_string(), &id).unwrap().organisation.chars().count(), 200);
        let mut v = gut.clone();
        v["format"] = serde_json::Value::from("antrag3000-kopplung");
        assert!(angebot_lesen(&v.to_string(), &id).is_err(), "Papierkram-Angebot ist kein Dispo-Angebot");
        let mut v = gut.clone();
        v["kopplung_id"] = serde_json::Value::from("08".repeat(16));
        assert!(angebot_lesen(&v.to_string(), &id).is_err(), "Kennung passt nicht zum Dateinamen");
        let mut v = gut.clone();
        v["version"] = serde_json::Value::from(2);
        assert!(angebot_lesen(&v.to_string(), &id).unwrap_err().contains("neueren"));
        let mut v = gut.clone();
        v["schluessel"] = serde_json::Value::from("kurz");
        assert!(angebot_lesen(&v.to_string(), &id).is_err());
        assert!(angebot_lesen("kein json", &id).is_err());
    }

    /// B6a (21.12.2026): Dispo legt auch Angebote für Brainstorm 3000 in sein
    /// Postfach. Antrag 3000 nimmt nur GENAU „dispo3000-kopplung“ an und lässt
    /// das Brainstorm-Angebot liegen.
    #[test]
    fn brainstorm_angebot_wird_nicht_angenommen() {
        let dispo = testordner("bs-angebot");
        let eigen = testordner("bs-eigen");
        let (k_bs, code_bs) = angebot_wie_dispo(&dispo, "dispo3000-kopplung-brainstorm");
        let (k_antrag, code_antrag) = angebot_wie_dispo(&dispo, FORMAT_ANGEBOT);
        assert!(angebot_suchen(&dispo, &code_bs).is_err(), "Brainstorm-Code darf hier nicht koppeln");
        let k = angebot_suchen(&dispo, &code_antrag).unwrap();
        assert_eq!(k.kopplung_id, uebergabe::hex(&k_antrag.id));
        let org = serde_json::json!({ "id": "o1", "name": "Org" });
        bestaetigung_ablegen(&dispo, &eigen, &k.kopplung_id, &k.schluessel, &org, "0.7.1", "2026-12-21T10:00:00Z").unwrap();
        // Das Brainstorm-Angebot liegt unberührt da; nur unser eigenes ist verbraucht.
        let namen: Vec<String> = uebergabe::postfach_auflisten(&dispo).unwrap().into_iter().map(|e| e.name).collect();
        assert!(namen.contains(&uebergabe::angebot_dateiname(&k_bs.id)));
        assert!(!namen.contains(&uebergabe::angebot_dateiname(&k_antrag.id)));
        let _ = std::fs::remove_dir_all(&dispo);
        let _ = std::fs::remove_dir_all(&eigen);
    }

    #[test]
    fn projekte_pruefung() {
        assert!(projekte_pruefen(&projekte(1)).is_ok());
        assert!(projekte_pruefen(r#"{"format":"antrag3000-projekte","version":2,"projekte":[],"dateien":[]}"#).is_err());
        assert!(projekte_pruefen(r#"{"format":"antrag3000-projekte","version":1,"dateien":[]}"#).is_err());
        assert!(projekte_pruefen(r#"{"format":"antrag3000-projekte","version":1,"projekte":[]}"#).is_err());
    }
}
