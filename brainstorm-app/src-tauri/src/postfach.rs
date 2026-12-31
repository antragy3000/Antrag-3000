// ============================================================
// Brainstorm 3000 – Kopplung mit Dispo 3000 (Schritt B6a)
// ============================================================
//
// WAS: Brainstorm und Dispo tauschen auf DEMSELBEN Computer verschlüsselte
// Nachrichten über Ordner aus („Postfächer“), genau wie Antrag 3000 und Dispo:
//   Dispo:      …\com.antrag3000.dispo\postfach
//   Brainstorm: …\com.antrag3000.brainstorm\postfach
// In Dispo klickt man „Mit Brainstorm 3000 koppeln“. Dispo legt dann ein
// Angebot in SEIN Postfach, verschlossen mit einem 12-stelligen Code. Den
// tippt man hier ein; Brainstorm öffnet das Angebot, merkt sich den
// Kopplungs-Schlüssel im Tresor und legt eine Bestätigung in Dispos Postfach.
//
// WOFÜR: Dispo schickt darüber Personen und Räume (B6b) und den Code,
// mit dem Brainstorm ins gemeinsame Konto kommt (K2). Diese Nachrichten legt
// Dispo in UNSER Postfach; es wird darum hier beim Koppeln angelegt.
//
// WARUM ein Ordner und kein Netz: CLAUDE.md Grundprinzip 1 – nichts davon geht
// übers Netz. Der Kopplungs-Schlüssel ist Stufe 1 und steht nur in den beiden
// Tresoren. Der Code wird nirgends gespeichert.
//
// Das Dateiformat ist die gemeinsame Datei uebergabe.rs (unverändert). Damit
// ein Code für Brainstorm nie in Antrag 3000 passt und umgekehrt, hat das
// Angebot ein eigenes Format („dispo3000-kopplung-brainstorm“).
//
// Regeln (wie Antrag 3000, src-tauri/src/dispo.rs):
//   - Dispos Ordner legen wir nie an: Das täuschte vor, Dispo sei da.
//   - Im Ordner von Dispo lesen wir nur Angebote und legen nur unsere
//     Bestätigung ab; andere Dateien fassen wir nicht an.
// ============================================================

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::uebergabe;

/// Ordnername von Dispo (= „identifier“ in dessen tauri.conf.json).
pub const DISPO_KENNUNG: &str = "com.antrag3000.dispo";
/// Unser Ordnername.
pub const BRAINSTORM_KENNUNG: &str = "com.antrag3000.brainstorm";

/// Angebot von Dispo – NUR für Brainstorm (Antrag 3000 nimmt es nicht an).
const FORMAT_ANGEBOT: &str = "dispo3000-kopplung-brainstorm";
/// Das Angebot für Antrag 3000 (nur, um einen verwechselten Code zu erklären).
const FORMAT_ANGEBOT_ANTRAG: &str = "dispo3000-kopplung";
/// Unsere Bestätigung in Dispos Postfach.
const FORMAT_OK: &str = "brainstorm3000-dispo-ok";

/// Höchstens so viele Angebote probieren – jedes kostet wegen der absichtlich
/// teuren Code-Rechnung einen Moment. Normal liegen eins oder zwei da.
const MAX_ANGEBOTE_PRUEFEN: usize = 5;

const DISPO_FEHLT: &str = "Dispo 3000 ist auf diesem Computer nicht eingerichtet (oder wurde noch nie gestartet).";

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

/// Das Postfach von Dispo – oder None, wenn Dispo hier noch nie gestartet wurde.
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

/// Unser eigenes Postfach (wird beim Koppeln angelegt).
pub fn eigener_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = test_ordner("BRAINSTORM_POSTFACH") {
        return Ok(p);
    }
    Ok(datenordner(app)?.join(BRAINSTORM_KENNUNG).join(uebergabe::POSTFACH_ORDNER))
}

/// Gibt es Dispo (und damit sein Postfach) auf diesem Computer?
#[tauri::command]
pub fn dispo_da(app: tauri::AppHandle) -> bool {
    matches!(dispo_ordner(&app), Ok(Some(_)))
}

// ---------- Koppeln ----------

/// Was beim Annehmen herauskommt. Der Schlüssel geht ans Fenster, damit es
/// ihn im Tresor speichert – sonst nirgendwohin.
#[derive(Serialize, Debug, PartialEq)]
pub struct DispoKopplung {
    pub kopplung_id: String,
    pub schluessel: String,
    /// Name der Planung in Dispo (nur zur Anzeige).
    pub organisation: String,
    /// In welches Team Dispo Brainstorm holen würde. Fehlt bei älterem Dispo
    /// und bei Planungen ohne Team.
    pub team: Option<AngebotTeam>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct AngebotTeam {
    pub konto_kennung: String,
    pub name: String,
    /// true: Dieser Computer hat das Team gegründet, es braucht keine Zustimmung.
    pub sofort: bool,
}

/// Falsch aufgebaute Angaben zählen wie keine: Koppeln geht trotzdem, das Team
/// kommt dann wie bisher in einem zweiten Schritt. Unbekannte Felder überlesen.
fn angebot_team(v: &serde_json::Value) -> Option<AngebotTeam> {
    let text = |f: &str| v[f].as_str().filter(|t| t.chars().count() <= KONTO_TEXT_MAX).map(str::to_string);
    Some(AngebotTeam { konto_kennung: text("konto_kennung").filter(|k| !k.is_empty())?, name: text("name")?, sofort: v["sofort"].as_bool()? })
}

/// Inhalt eines geöffneten Angebots prüfen. `id` = Kennung aus dem Dateinamen.
fn angebot_lesen(json: &str, id: &[u8; uebergabe::KOPPLUNG_ID_LAENGE]) -> Result<DispoKopplung, String> {
    let kaputt = || "Das Kopplungs-Angebot von Dispo ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(json).map_err(|_| kaputt())?;
    if v["format"] == FORMAT_ANGEBOT_ANTRAG {
        return Err("Dieser Code ist für Antrag 3000. Klicke in Dispo auf „Mit Brainstorm 3000 koppeln“ und nimm den Code von dort.".into());
    }
    if v["format"] != FORMAT_ANGEBOT {
        return Err(kaputt());
    }
    match v["version"].as_u64() {
        Some(1) => {}
        Some(n) if n > 1 => return Err("Dieses Kopplungs-Angebot stammt aus einer neueren Dispo-Version. Bitte aktualisiere Brainstorm 3000.".into()),
        _ => return Err(kaputt()),
    }
    let kid = v["kopplung_id"].as_str().ok_or_else(kaputt)?;
    if uebergabe::id_aus_hex(kid).map_err(|_| kaputt())? != *id {
        return Err(kaputt());
    }
    let schluessel = v["schluessel"].as_str().ok_or_else(kaputt)?;
    uebergabe::schluessel_aus_hex(schluessel).map_err(|_| kaputt())?;
    Ok(DispoKopplung {
        kopplung_id: uebergabe::hex(id),
        schluessel: schluessel.to_string(),
        organisation: v["organisation"].as_str().unwrap_or("").chars().take(200).collect(),
        team: angebot_team(&v["team"]),
    })
}

/// Sucht im Postfach von Dispo das Angebot, das zu diesem Code passt
/// (nur lesen – legt nichts an, löscht nichts).
fn angebot_suchen(ordner: &std::path::Path, code: &str) -> Result<DispoKopplung, String> {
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
        return Err("Dispo hat gerade kein Kopplungs-Angebot bereitgelegt. Klicke in Dispo unter „Einstellungen“ → „Verbindungen“ auf „Mit Brainstorm 3000 koppeln“ – dort erscheint der Code.".into());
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

fn kurz(v: &serde_json::Value, max: usize) -> String {
    v.as_str().unwrap_or("").chars().take(max).collect()
}

/// Bestätigung ablegen, eigenes Postfach anlegen und das Angebot löschen.
/// `team`: Beim Koppeln wurde zugestimmt, dass Dispo Brainstorm gleich ins Team holt.
#[allow(clippy::too_many_arguments)]
fn bestaetigung_ablegen(
    dispo: &std::path::Path,
    eigen: &std::path::Path,
    kopplung_id: &str,
    schluessel: &str,
    organisation: &serde_json::Value,
    app_version: &str,
    jetzt: &str,
    team: bool,
) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    // Unser Postfach gleich mit anlegen: Dorthin schickt Dispo später
    // Personen und Räume (B6b) und den Code fürs gemeinsame Konto (K2).
    std::fs::create_dir_all(eigen).map_err(|e| format!("Das Postfach von Brainstorm 3000 ließ sich nicht anlegen: {e}"))?;
    let mut manifest = serde_json::json!({
        "format": FORMAT_OK,
        "version": 1,
        "kopplung_id": uebergabe::hex(&id),
        "organisation": { "id": kurz(&organisation["id"], 200), "name": kurz(&organisation["name"], 200) },
        "app": { "name": "Brainstorm 3000", "version": app_version.chars().take(40).collect::<String>() },
        "erstellt_am": jetzt.chars().take(40).collect::<String>(),
        "dateien": [],
    });
    if team {
        manifest["team"] = true.into(); // Älteres Dispo überliest das Feld.
    }
    let paket = uebergabe::post_verpacken(&id, &key, &manifest.to_string(), &[])?;
    uebergabe::postfach_schreiben(dispo, &uebergabe::nachricht_dateiname(&id, uebergabe::TEIL_OK)?, &paket)?;
    // Das Angebot ist verbraucht. Klappt das Löschen nicht, ist das harmlos:
    // Dispo räumt es nach der Bestätigung selbst weg.
    let _ = uebergabe::postfach_entfernen(dispo, &uebergabe::angebot_dateiname(&id));
    Ok(())
}

/// Koppeln, Schritt 2 – erst NACHDEM der Schlüssel im Tresor gespeichert ist.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn dispo_kopplung_bestaetigen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    organisation: serde_json::Value,
    app_version: String,
    jetzt: String,
    team: bool,
) -> Result<(), String> {
    bestaetigung_ablegen(&dispo_pflicht(&app)?, &eigener_ordner(&app)?, &kopplung_id, &schluessel, &organisation, &app_version, &jetzt, team)
}

// ---------- Personen und Räume aus Dispo (B6b) ----------
//
// Dispo legt nach jedem Speichern still eine aktuelle Liste in UNSER Postfach:
// `<kopplung_id>-leute.a3kpost`, verschlüsselt mit dem Kopplungs-Schlüssel.
// Eine neue ersetzt die alte. Wir lesen sie nur (löschen nichts), darum
// genügt es, nach dem Änderungs-Zeitpunkt zu fragen.
// Die genaue Prüfung der Felder macht das Fenster (dispoLeute.js); hier nur:
// richtige Kopplung, richtiger Schlüssel, richtiges Format, keine Dateien.

const FORMAT_LEUTE: &str = "dispo3000-leute";
const TEIL_LEUTE: &str = "leute";
/// Mehr braucht eine Liste mit 2000 Personen nicht.
const LEUTE_MAX: u64 = 4 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct DispoPost {
    /// Millisekunden seit 1970, wann Dispo die Datei geschrieben hat.
    pub geaendert: u64,
    /// Manifest (JSON-Text)
    pub manifest: String,
}

fn leute_lesen(ordner: &std::path::Path, kopplung_id: &str, schluessel: &str, seit: u64) -> Result<Option<DispoPost>, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_LEUTE)?;
    let Ok(meta) = std::fs::metadata(ordner.join(&name)) else { return Ok(None) };
    let geaendert = meta
        .modified()
        .ok()
        .and_then(|z| z.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    if geaendert != 0 && geaendert <= seit {
        return Ok(None);
    }
    let kaputt = || "Die Liste mit Personen und Räumen aus Dispo ist fehlerhaft aufgebaut.".to_string();
    if meta.len() > LEUTE_MAX {
        return Err(kaputt());
    }
    let bytes = uebergabe::postfach_lesen(ordner, &name)?;
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err(kaputt());
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &key)?;
    let v: serde_json::Value = serde_json::from_str(&manifest).map_err(|_| kaputt())?;
    if v["format"] != FORMAT_LEUTE || !dateien.is_empty() {
        return Err(kaputt());
    }
    Ok(Some(DispoPost { geaendert, manifest }))
}

/// Neue Liste mit Personen und Räumen von Dispo – oder null, wenn es seit
/// `seit` (Millisekunden) keine neuere gibt.
#[tauri::command]
pub fn dispo_leute_lesen(app: tauri::AppHandle, kopplung_id: String, schluessel: String, seit: u64) -> Result<Option<DispoPost>, String> {
    leute_lesen(&eigener_ordner(&app)?, &kopplung_id, &schluessel, seit)
}

// ---------- Code fürs gemeinsame Konto (K2 in Dispo, B7c hier) ----------
//
// Klickt man in Dispo auf „Brainstorm 3000 auch ins Team holen“, legt Dispo
// einen Einmal-Code in UNSER Postfach: `<kopplung_id>-konto.a3kpost`,
// verschlüsselt mit dem Kopplungs-Schlüssel. Gesendet wird damit erst etwas,
// wenn man hier zustimmt (team.rs). Danach löschen wir die Datei.

const FORMAT_KONTO_CODE: &str = "konto-programm-code";
const TEIL_KONTO: &str = "konto";
/// Mehr braucht ein Code nicht (das Größte darin ist ein Zertifikat).
const KONTO_CODE_MAX: usize = 64 * 1024;
const KONTO_TEXT_MAX: usize = 200;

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
        if n.is_empty() { "Brainstorm-Computer" } else { n }
    }
}

fn konto_code_pruefen(json: &str) -> Result<KontoCode, String> {
    let kaputt = || "Der Vorschlag von Dispo fürs Team ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(json).map_err(|_| kaputt())?;
    if v["format"] == FORMAT_KONTO_CODE && v["version"].as_u64().is_some_and(|n| n > 1) {
        return Err("Der Vorschlag fürs Team stammt aus einer neueren Dispo-Version. Bitte aktualisiere Brainstorm 3000.".into());
    }
    let c: KontoCode = serde_json::from_value(v).map_err(|_| kaputt())?;
    let kurz_genug = [&c.ablauf, &c.server, &c.adresse, &c.konto_kennung, &c.team_name, &c.geraet_name, &c.erstellt_am]
        .iter()
        .all(|t| t.chars().count() <= KONTO_TEXT_MAX);
    let token_ok = !c.token.is_empty() && c.token.len() <= 200 && c.token.chars().all(|z| z.is_ascii_alphanumeric());
    if c.format != FORMAT_KONTO_CODE
        || c.version != 1
        || c.fuer_app != "brainstorm"
        || c.von_app != "dispo"
        || !c.dateien.is_empty()
        || !kurz_genug
        || !token_ok
        || c.konto_kennung.is_empty()
        || !c.service_ca_pem.contains("BEGIN CERTIFICATE")
        || json.contains("PRIVATE KEY")
    {
        return Err(kaputt());
    }
    Ok(c)
}

/// Liegt ein Code für diese Kopplung bereit? Nur lesen.
pub fn konto_code_lesen(ordner: &std::path::Path, kopplung_id: &str, schluessel: &str) -> Result<Option<KontoCode>, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_KONTO)?;
    let Ok(meta) = std::fs::metadata(ordner.join(&name)) else { return Ok(None) };
    let kaputt = || "Der Vorschlag von Dispo fürs Team ist fehlerhaft aufgebaut.".to_string();
    if meta.len() > KONTO_CODE_MAX as u64 {
        return Err(kaputt());
    }
    let bytes = uebergabe::postfach_lesen(ordner, &name)?;
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err(kaputt());
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &key)?;
    if !dateien.is_empty() {
        return Err(kaputt());
    }
    konto_code_pruefen(&manifest).map(Some)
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
    TeamVorschlag { computer: c.computer().to_string(), team_name: c.team_name, konto_kennung: c.konto_kennung, server: c.server, ablauf: c.ablauf, erstellt_am: c.erstellt_am }
}

/// Schlägt Dispo vor, Brainstorm auch mit dem Team zu verbinden? Nur nachsehen,
/// nichts geht ins Netz.
#[tauri::command]
pub fn team_vorschlag_lesen(app: tauri::AppHandle, kopplung_id: String, schluessel: String) -> Result<Option<TeamVorschlag>, String> {
    Ok(konto_code_lesen(&eigener_ordner(&app)?, &kopplung_id, &schluessel)?.map(als_vorschlag))
}

/// Vorschlag weglegen: abgelehnt oder eingelöst.
#[tauri::command]
pub fn team_vorschlag_entfernen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    let name = uebergabe::nachricht_dateiname(&uebergabe::id_aus_hex(&kopplung_id)?, TEIL_KONTO)?;
    uebergabe::postfach_entfernen(&eigener_ordner(&app)?, &name)
}

// ---------- Schlüssel fürs Teilen mit dem Team ----------
//
// Dispo berechnet aus seinem Team-Schlüssel einen eigenen Schlüssel für
// Brainstorm und legt ihn in UNSER Postfach: `<kopplung_id>-teamschluessel.a3kpost`
// (CLAUDE.md, „Teilen ohne Einladung“). Er geht nur diesen Weg, nie übers Netz.
// Erst wenn er im Tresor steht, legen wir die Datei weg.

const FORMAT_TEAMSCHLUESSEL: &str = "dispo3000-brainstorm-teamschluessel";
const TEIL_TEAMSCHLUESSEL: &str = "teamschluessel";
const TEAMSCHLUESSEL_MAX: u64 = 16 * 1024;

/// GENAU diese Felder; fremde lehnen wir ab, damit nie etwas anderes mitreist.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TeamschluesselManifest {
    format: String,
    version: u64,
    kopplung_id: String,
    konto_kennung: String,
    schluessel_id: String,
    schluessel: String,
    erstellt_am: String,
    dateien: Vec<serde_json::Value>,
}

/// Absichtlich ohne `Debug`, damit der Schlüssel nie in einer Meldung landet.
#[derive(Serialize)]
pub struct Teamschluessel {
    pub konto_kennung: String,
    pub schluessel: crate::teilen::Schluessel,
}

fn teamschluessel_suchen(ordner: &std::path::Path, kopplung_id: &str, schluessel: &str) -> Result<Option<Teamschluessel>, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_TEAMSCHLUESSEL)?;
    let Ok(meta) = std::fs::metadata(ordner.join(&name)) else { return Ok(None) };
    let kaputt = || "Der Team-Schlüssel von Dispo ist fehlerhaft aufgebaut.".to_string();
    if meta.len() > TEAMSCHLUESSEL_MAX {
        return Err(kaputt());
    }
    let bytes = uebergabe::postfach_lesen(ordner, &name)?;
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err(kaputt());
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &key)?;
    let v: serde_json::Value = serde_json::from_str(&manifest).map_err(|_| kaputt())?;
    if v["format"] == FORMAT_TEAMSCHLUESSEL && v["version"].as_u64().is_some_and(|n| n > 1) {
        return Err("Der Team-Schlüssel stammt aus einer neueren Dispo-Version. Bitte aktualisiere Brainstorm 3000.".into());
    }
    let m: TeamschluesselManifest = serde_json::from_value(v).map_err(|_| kaputt())?;
    let hex_ok = |s: &str| s.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c));
    if m.format != FORMAT_TEAMSCHLUESSEL
        || m.version != 1
        || uebergabe::id_aus_hex(&m.kopplung_id).map_err(|_| kaputt())? != id
        || m.konto_kennung.is_empty()
        || m.konto_kennung.chars().count() > KONTO_TEXT_MAX
        || m.erstellt_am.chars().count() > KONTO_TEXT_MAX
        || !(hex_ok(&m.schluessel_id) && hex_ok(&m.schluessel))
        || uebergabe::id_aus_hex(&m.schluessel_id).is_err()
        || uebergabe::schluessel_aus_hex(&m.schluessel).is_err()
        || !m.dateien.is_empty()
        || !dateien.is_empty()
    {
        return Err(kaputt());
    }
    Ok(Some(Teamschluessel { konto_kennung: m.konto_kennung, schluessel: crate::teilen::Schluessel { id: m.schluessel_id, wert: m.schluessel } }))
}

/// Hat Dispo einen Schlüssel fürs Teilen bereitgelegt? Nur lesen; was damit
/// geschieht, entscheidet geraete.js.
#[tauri::command]
pub fn teamschluessel_lesen(app: tauri::AppHandle, kopplung_id: String, schluessel: String) -> Result<Option<Teamschluessel>, String> {
    teamschluessel_suchen(&eigener_ordner(&app)?, &kopplung_id, &schluessel)
}

/// Weglegen, NACHDEM er im Tresor steht. `schluessel_id`: Hat Dispo inzwischen
/// einen anderen hingelegt, bleibt der liegen. Ohne Angabe (Kopplung wird
/// gelöst) kommt die Datei in jedem Fall weg.
#[tauri::command]
pub fn teamschluessel_entfernen(app: tauri::AppHandle, kopplung_id: String, schluessel: String, schluessel_id: Option<String>) -> Result<(), String> {
    teamschluessel_weglegen(&eigener_ordner(&app)?, &kopplung_id, &schluessel, schluessel_id.as_deref())
}

fn teamschluessel_weglegen(ordner: &std::path::Path, kopplung_id: &str, schluessel: &str, schluessel_id: Option<&str>) -> Result<(), String> {
    if let Some(id) = schluessel_id {
        if teamschluessel_suchen(ordner, kopplung_id, schluessel)?.is_none_or(|t| t.schluessel.id != id) {
            return Ok(());
        }
    }
    uebergabe::postfach_entfernen(ordner, &uebergabe::nachricht_dateiname(&uebergabe::id_aus_hex(kopplung_id)?, TEIL_TEAMSCHLUESSEL)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn testordner(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("brainstorm-postfach-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    /// Ein Angebot, wie Dispo es ablegt (postfach.rs dort: angebot_ablegen).
    fn angebot_wie_dispo(ordner: &std::path::Path, format: &str) -> (String, String, String) {
        let k = uebergabe::kopplung_erzeugen();
        let json = serde_json::json!({
            "format": format, "version": 1,
            "kopplung_id": uebergabe::hex(&k.id), "schluessel": uebergabe::hex(k.schluessel.as_ref()),
            "organisation": "Freie Bühne", "erstellt_am": "2026-12-21T10:00:00Z",
        })
        .to_string();
        let code = uebergabe::code_erzeugen();
        let bytes = uebergabe::angebot_verpacken(&json, &code).unwrap();
        uebergabe::postfach_schreiben(ordner, &uebergabe::angebot_dateiname(&k.id), &bytes).unwrap();
        (code, uebergabe::hex(&k.id), uebergabe::hex(k.schluessel.as_ref()))
    }

    #[test]
    fn kreislauf_mit_dispo() {
        let dispo = testordner("dispo");
        let eigen = testordner("eigen").join("postfach");
        // Dispo hat zwei Angebote bereitgelegt: für Antrag 3000 und für uns.
        let (code_antrag, _, _) = angebot_wie_dispo(&dispo, FORMAT_ANGEBOT_ANTRAG);
        let (code, kid, schluessel) = angebot_wie_dispo(&dispo, FORMAT_ANGEBOT);

        // Falscher Code, Code für Antrag 3000, Tippfehler
        assert!(angebot_suchen(&dispo, &uebergabe::code_erzeugen()).unwrap_err().contains("passt nicht"));
        assert!(angebot_suchen(&dispo, &code_antrag).unwrap_err().contains("für Antrag 3000"));
        assert!(angebot_suchen(&dispo, "zu-kurz").is_err());

        let k = angebot_suchen(&dispo, &code).unwrap();
        assert_eq!(k, DispoKopplung { kopplung_id: kid.clone(), schluessel: schluessel.clone(), organisation: "Freie Bühne".into(), team: None });

        let org = serde_json::json!({ "id": "org1", "name": "Kollektiv Nord" });
        bestaetigung_ablegen(&dispo, &eigen, &kid, &schluessel, &org, "0.1.0", "2026-12-21T10:01:00Z", false).unwrap();
        assert!(eigen.is_dir(), "unser Postfach ist angelegt");
        // Unser Angebot ist weg, das für Antrag 3000 liegt noch da; die Bestätigung ist da.
        let id = uebergabe::id_aus_hex(&kid).unwrap();
        let namen: Vec<String> = uebergabe::postfach_auflisten(&dispo).unwrap().into_iter().map(|e| e.name).collect();
        assert!(!namen.contains(&uebergabe::angebot_dateiname(&id)));
        assert_eq!(namen.iter().filter(|n| n.starts_with("angebot-")).count(), 1);
        let ok_name = uebergabe::nachricht_dateiname(&id, uebergabe::TEIL_OK).unwrap();
        assert!(namen.contains(&ok_name));
        // So liest Dispo die Bestätigung: mit dem gemeinsamen Schlüssel.
        let bytes = uebergabe::postfach_lesen(&dispo, &ok_name).unwrap();
        let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &uebergabe::schluessel_aus_hex(&schluessel).unwrap()).unwrap();
        assert!(dateien.is_empty());
        let m: serde_json::Value = serde_json::from_str(&manifest).unwrap();
        assert_eq!(m["format"], FORMAT_OK);
        assert_eq!(m["kopplung_id"], kid.as_str());
        assert_eq!(m["organisation"]["name"], "Kollektiv Nord");
        assert!(m.get("team").is_none(), "ohne Häkchen steht nichts vom Team darin");
        // Mit Häkchen genau ein Feld mehr.
        bestaetigung_ablegen(&dispo, &eigen, &kid, &schluessel, &org, "0.1.0", "2026-12-21T10:01:00Z", true).unwrap();
        let bytes = uebergabe::postfach_lesen(&dispo, &ok_name).unwrap();
        let (manifest, _) = uebergabe::post_auspacken(&bytes, &uebergabe::schluessel_aus_hex(&schluessel).unwrap()).unwrap();
        let mut mit: serde_json::Value = serde_json::from_str(&manifest).unwrap();
        assert_eq!(mit.as_object_mut().unwrap().remove("team"), Some(true.into()));
        assert_eq!(mit, m);
        // Der Schlüssel steht nicht lesbar in der Datei.
        assert!(!bytes.windows(schluessel.len()).any(|w| w == schluessel.as_bytes()));
        let _ = std::fs::remove_dir_all(&dispo);
        let _ = std::fs::remove_dir_all(eigen.parent().unwrap());
    }

    #[test]
    fn angebot_nennt_das_team() {
        let k = uebergabe::kopplung_erzeugen();
        let lesen = |team: serde_json::Value| {
            let mut v = serde_json::json!({ "format": FORMAT_ANGEBOT, "version": 1, "kopplung_id": uebergabe::hex(&k.id),
                "schluessel": uebergabe::hex(k.schluessel.as_ref()), "organisation": "Freie Bühne" });
            v["team"] = team;
            angebot_lesen(&v.to_string(), &k.id).unwrap().team
        };
        let gut = || serde_json::json!({ "konto_kennung": "K1", "name": "Freie Bühne", "sofort": true, "spaeter_neu": 1 });
        assert_eq!(lesen(gut()), Some(AngebotTeam { konto_kennung: "K1".into(), name: "Freie Bühne".into(), sofort: true }));
        // Falsch aufgebaut = kein Team; das Koppeln selbst geht weiter.
        assert_eq!(lesen(serde_json::json!(null)), None);
        assert_eq!(lesen(serde_json::json!("K1")), None);
        for (feld, wert) in [
            ("konto_kennung", serde_json::json!("")),
            ("konto_kennung", serde_json::json!(7)),
            ("konto_kennung", serde_json::json!("x".repeat(201))),
            ("name", serde_json::json!(null)),
            ("name", serde_json::json!("x".repeat(201))),
            ("sofort", serde_json::json!("true")),
            ("sofort", serde_json::json!(null)),
        ] {
            let mut t = gut();
            t[feld] = wert;
            assert_eq!(lesen(t), None, "{feld}");
        }
        let mut t = gut();
        t["name"] = "".into();
        t["sofort"] = false.into();
        assert_eq!(lesen(t), Some(AngebotTeam { konto_kennung: "K1".into(), name: String::new(), sofort: false }));
    }

    #[test]
    fn leute_von_dispo_lesen() {
        let eigen = testordner("leute");
        let k = uebergabe::kopplung_erzeugen();
        let kid = uebergabe::hex(&k.id);
        let key = uebergabe::hex(k.schluessel.as_ref());
        assert_eq!(leute_lesen(&eigen, &kid, &key, 0).unwrap(), None, "noch nichts da");
        // So legt Dispo die Liste ab.
        let ablegen = |format: &str| {
            let m = serde_json::json!({ "format": format, "version": 1, "kopplung_id": kid, "personen": [], "raeume": [], "dateien": [] }).to_string();
            let p = uebergabe::post_verpacken(&k.id, &k.schluessel, &m, &[]).unwrap();
            uebergabe::postfach_schreiben(&eigen, &uebergabe::nachricht_dateiname(&k.id, TEIL_LEUTE).unwrap(), &p).unwrap();
        };
        ablegen(FORMAT_LEUTE);
        let p = leute_lesen(&eigen, &kid, &key, 0).unwrap().unwrap();
        assert!(p.manifest.contains("dispo3000-leute"));
        assert_eq!(leute_lesen(&eigen, &kid, &key, p.geaendert).unwrap(), None, "nichts Neues");
        // Falscher Schlüssel, fremde Kopplung, falsches Format
        let fremd = uebergabe::kopplung_erzeugen();
        assert!(leute_lesen(&eigen, &kid, &uebergabe::hex(fremd.schluessel.as_ref()), 0).is_err());
        assert_eq!(leute_lesen(&eigen, &uebergabe::hex(&fremd.id), &key, 0).unwrap(), None);
        ablegen("dispo3000-zahlen");
        assert!(leute_lesen(&eigen, &kid, &key, 0).unwrap_err().contains("fehlerhaft"));
        let _ = std::fs::remove_dir_all(&eigen);
    }

    #[test]
    fn code_fuers_team_lesen() {
        let eigen = testordner("konto");
        let k = uebergabe::kopplung_erzeugen();
        let (kid, key) = (uebergabe::hex(&k.id), uebergabe::hex(k.schluessel.as_ref()));
        assert!(konto_code_lesen(&eigen, &kid, &key).unwrap().is_none(), "noch nichts da");
        // Dieselben Felder wie in Dispo (postfach.rs dort, Test konto_code_an_antrag).
        let gut = || {
            serde_json::json!({ "format": "konto-programm-code", "version": 1, "fuer_app": "brainstorm",
                "von_app": "dispo", "token": "ABCDEFGH2345", "ablauf": "2026-12-27 18:00:00",
                "service_ca_pem": "-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n",
                "server": "https://sync.antrag3000.de", "adresse": "team.antrag3000.de:8443", "konto_kennung": "K1",
                "team_name": "Freie Bühne", "geraet_name": "Laptop Büro", "erstellt_am": "2026-12-26T10:00:00Z", "dateien": [] })
        };
        let ablegen = |m: &serde_json::Value| {
            let p = uebergabe::post_verpacken(&k.id, &k.schluessel, &m.to_string(), &[]).unwrap();
            uebergabe::postfach_schreiben(&eigen, &uebergabe::nachricht_dateiname(&k.id, TEIL_KONTO).unwrap(), &p).unwrap();
        };
        ablegen(&gut());
        let c = konto_code_lesen(&eigen, &kid, &key).unwrap().unwrap();
        assert_eq!(c.token, "ABCDEFGH2345");
        // Das Fenster bekommt den Code nicht.
        let v = als_vorschlag(c);
        assert_eq!((v.team_name.as_str(), v.computer.as_str()), ("Freie Bühne", "Laptop Büro"));
        assert!(!serde_json::to_string(&v).unwrap().contains("ABCDEFGH2345"));
        // Falscher Schlüssel, andere Kopplung
        let fremd = uebergabe::kopplung_erzeugen();
        assert!(konto_code_lesen(&eigen, &kid, &uebergabe::hex(fremd.schluessel.as_ref())).is_err());
        assert!(konto_code_lesen(&eigen, &uebergabe::hex(&fremd.id), &key).unwrap().is_none());
        // Fremde Felder, anderes Programm, privater Schlüssel, zu lange Texte …
        for (feld, wert) in [
            ("team_schluessel", serde_json::json!("x")),
            ("fuer_app", serde_json::json!("antrag")),
            ("von_app", serde_json::json!("papierkram")),
            ("format", serde_json::json!("dispo3000-leute")),
            ("token", serde_json::json!("a/b")),
            ("token", serde_json::json!("")),
            ("konto_kennung", serde_json::json!("")),
            ("service_ca_pem", serde_json::json!("-----BEGIN PRIVATE KEY-----")),
            ("team_name", serde_json::json!("x".repeat(201))),
        ] {
            let mut m = gut();
            m[feld] = wert;
            ablegen(&m);
            assert!(konto_code_lesen(&eigen, &kid, &key).unwrap_err().contains("fehlerhaft"), "{feld}");
        }
        // Angehängte Dateien gehören nicht dazu
        let mut m = gut();
        m["dateien"] = serde_json::json!([{ "name": "x" }]);
        assert!(konto_code_pruefen(&m.to_string()).is_err());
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
    fn leeres_postfach_und_kaputte_angebote() {
        let dispo = testordner("leer");
        assert!(angebot_suchen(&dispo, &uebergabe::code_erzeugen()).unwrap_err().contains("kein Kopplungs-Angebot"));
        let id = [3u8; uebergabe::KOPPLUNG_ID_LAENGE];
        assert!(angebot_lesen(r#"{"format":"dispo3000-kopplung-brainstorm","version":2}"#, &id).unwrap_err().contains("neueren"));
        assert!(angebot_lesen(r#"{"format":"etwas-anderes","version":1}"#, &id).unwrap_err().contains("fehlerhaft"));
        let fremde_id = serde_json::json!({ "format": FORMAT_ANGEBOT, "version": 1, "kopplung_id": uebergabe::hex(&[4u8; 16]), "schluessel": "00".repeat(32) }).to_string();
        assert!(angebot_lesen(&fremde_id, &id).unwrap_err().contains("fehlerhaft"));
        let _ = std::fs::remove_dir_all(&dispo);
    }

    // Gemeinsamer Prüfvektor mit Dispo 3000 (erfundener Team-Schlüssel 00 01 … 1f).
    const PRUEF_KONTO: &str = "0123456789abcdef-Prüfkonto";
    const PRUEF_WERT: &str = "fce368225fba9af26637829273aeba30b89f3c083b1e7b48efa52097d64f2b65";
    const PRUEF_ID: &str = "e0c29eb0464c688ff585729332c19695";

    #[test]
    fn teamschluessel_pruefvektor() {
        // Rechnen tut das nur Dispo; hier steht es noch einmal unabhängig, damit
        // beide Programme nie auseinanderlaufen.
        struct L(usize);
        impl ring::hkdf::KeyType for L {
            fn len(&self) -> usize {
                self.0
            }
        }
        let eingabe: Vec<u8> = (0..32).collect();
        let prk = ring::hkdf::Salt::new(ring::hkdf::HKDF_SHA256, b"brainstorm-team-1").extract(&eingabe);
        let aus = |angabe: &[u8], n: usize| {
            let mut b = vec![0u8; n];
            prk.expand(&[angabe, b"\0", PRUEF_KONTO.as_bytes()], L(n)).unwrap().fill(&mut b).unwrap();
            uebergabe::hex(&b)
        };
        assert_eq!((aus(b"a3k/brainstorm-team/1/wert", 32).as_str(), aus(b"a3k/brainstorm-team/1/id", 16).as_str()), (PRUEF_WERT, PRUEF_ID));
    }

    #[test]
    fn teamschluessel_nur_genau_so_und_weglegen_nur_den_gelesenen() {
        let o = testordner("teamschluessel");
        let k = uebergabe::kopplung_erzeugen();
        let (kid, ks) = (uebergabe::hex(&k.id), uebergabe::hex(k.schluessel.as_ref()));
        let name = uebergabe::nachricht_dateiname(&k.id, TEIL_TEAMSCHLUESSEL).unwrap();
        assert_eq!(name, format!("{kid}-teamschluessel.a3kpost"));
        assert!(teamschluessel_suchen(&o, &kid, &ks).unwrap().is_none());
        let gut = serde_json::json!({ "format": FORMAT_TEAMSCHLUESSEL, "version": 1, "kopplung_id": kid, "konto_kennung": PRUEF_KONTO, "schluessel_id": PRUEF_ID, "schluessel": PRUEF_WERT, "erstellt_am": "2026-12-28T18:00:00Z", "dateien": [] });
        let legen = |v: &serde_json::Value| uebergabe::postfach_schreiben(&o, &name, &uebergabe::post_verpacken(&k.id, &k.schluessel, &v.to_string(), &[]).unwrap()).unwrap();
        legen(&gut);
        let t = teamschluessel_suchen(&o, &kid, &ks).unwrap().unwrap();
        assert_eq!((t.konto_kennung.as_str(), t.schluessel.id.as_str(), t.schluessel.wert.as_str()), (PRUEF_KONTO, PRUEF_ID, PRUEF_WERT));
        // Falscher Kopplungs-Schlüssel
        assert!(teamschluessel_suchen(&o, &kid, &"ab".repeat(32)).is_err());
        // Inzwischen liegt ein anderer da: nicht weglegen.
        teamschluessel_weglegen(&o, &kid, &ks, Some(&"ab".repeat(16))).unwrap();
        assert!(o.join(&name).exists());
        for (feld, wert) in [("version", serde_json::json!(2)), ("format", "x".into()), ("zusatz", 1.into()), ("kopplung_id", "ab".repeat(16).into()), ("konto_kennung", "".into()), ("schluessel", "00".into()), ("schluessel", PRUEF_WERT.to_uppercase().into()), ("schluessel_id", "zz".into())] {
            let mut v = gut.clone();
            v[feld] = wert;
            legen(&v);
            let e = teamschluessel_suchen(&o, &kid, &ks).err().unwrap_or_else(|| panic!("{feld} angenommen"));
            assert_eq!(e.contains("neueren"), feld == "version", "{feld}: {e}");
            assert!(o.join(&name).exists(), "die Datei bleibt liegen");
        }
        legen(&gut);
        teamschluessel_weglegen(&o, &kid, &ks, Some(PRUEF_ID)).unwrap();
        assert!(!o.join(&name).exists());
        // Kopplung gelöst: Auch eine unlesbare Datei kommt weg. Zweimal schadet nicht.
        std::fs::write(o.join(&name), b"kaputt").unwrap();
        for _ in 0..2 {
            teamschluessel_weglegen(&o, &kid, &ks, None).unwrap();
            assert!(!o.join(&name).exists());
        }
        let _ = std::fs::remove_dir_all(&o);
    }

    /// Das Postfach, wie es der ECHTE Dispo-Code gefüllt hat (dort derselbe Prüfvektor).
    #[test]
    #[ignore = "braucht einen Ordner mit einer Datei aus Dispo: PROBE_POSTFACH, PROBE_KOPPLUNG, PROBE_SCHLUESSEL"]
    fn probe_teamschluessel_aus_dispo() {
        let e = |n| std::env::var(n).unwrap();
        let (o, k, s) = (std::path::PathBuf::from(e("PROBE_POSTFACH")), e("PROBE_KOPPLUNG"), e("PROBE_SCHLUESSEL"));
        let t = teamschluessel_suchen(&o, &k, &s).unwrap().expect("keine Datei von Dispo");
        assert_eq!((t.konto_kennung.as_str(), t.schluessel.id.as_str(), t.schluessel.wert.as_str()), (PRUEF_KONTO, PRUEF_ID, PRUEF_WERT));
        teamschluessel_weglegen(&o, &k, &s, Some(PRUEF_ID)).unwrap();
        assert_eq!(std::fs::read_dir(&o).unwrap().count(), 0);
    }
}
