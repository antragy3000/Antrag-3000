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
// WOFÜR: Später schickt Dispo darüber Personen und Räume (B6b) und den Code,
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

use serde::Serialize;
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
fn bestaetigung_ablegen(
    dispo: &std::path::Path,
    eigen: &std::path::Path,
    kopplung_id: &str,
    schluessel: &str,
    organisation: &serde_json::Value,
    app_version: &str,
    jetzt: &str,
) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    // Unser Postfach gleich mit anlegen: Dorthin schickt Dispo später
    // Personen und Räume (B6b) und den Code fürs gemeinsame Konto (K2).
    std::fs::create_dir_all(eigen).map_err(|e| format!("Das Postfach von Brainstorm 3000 ließ sich nicht anlegen: {e}"))?;
    let manifest = serde_json::json!({
        "format": FORMAT_OK,
        "version": 1,
        "kopplung_id": uebergabe::hex(&id),
        "organisation": { "id": kurz(&organisation["id"], 200), "name": kurz(&organisation["name"], 200) },
        "app": { "name": "Brainstorm 3000", "version": app_version.chars().take(40).collect::<String>() },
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
    bestaetigung_ablegen(&dispo_pflicht(&app)?, &eigener_ordner(&app)?, &kopplung_id, &schluessel, &organisation, &app_version, &jetzt)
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
        assert_eq!(k, DispoKopplung { kopplung_id: kid.clone(), schluessel: schluessel.clone(), organisation: "Freie Bühne".into() });

        let org = serde_json::json!({ "id": "org1", "name": "Kollektiv Nord" });
        bestaetigung_ablegen(&dispo, &eigen, &kid, &schluessel, &org, "0.1.0", "2026-12-21T10:01:00Z").unwrap();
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
        // Der Schlüssel steht nicht lesbar in der Datei.
        assert!(!bytes.windows(schluessel.len()).any(|w| w == schluessel.as_bytes()));
        let _ = std::fs::remove_dir_all(&dispo);
        let _ = std::fs::remove_dir_all(eigen.parent().unwrap());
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
}
