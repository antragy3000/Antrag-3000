// ============================================================
// Postfach von Dispo 3000 – Verbindung zu Antrag 3000 (Phase D5-3).
//
// WAS: Dispo und Antrag 3000 tauschen auf DEMSELBEN Computer verschlüsselte
// Nachrichten über Ordner aus („Postfächer“). Dispo hat sein eigenes:
//   …\com.antrag3000.dispo\postfach
// Dort legt Dispo das Kopplungs-Angebot ab („Mit Antrag 3000 koppeln“), und
// dort legt Antrag 3000 die Bestätigung und später den Projekte-Stand hinein.
//
// WARUM ein Ordner und kein Netz: CLAUDE.md Prinzip 1 – nichts davon geht
// übers Netz. Alles Neue hier ist Stufe 1 (nur dieser Rechner). Was im
// Ordner liegt, ist verschlüsselt (AES-256-GCM) mit einem zufälligen
// Schlüssel, den nur die beiden Tresore kennen. Ausgetauscht wird er EINMAL
// beim Koppeln: Das Angebot ist mit einem 12-Zeichen-Code verschlossen, den
// der Mensch in Antrag 3000 eintippt. Der Code wird nirgends gespeichert.
//
// Das Dateiformat steht NICHT hier, sondern in der gemeinsamen Datei
// papierkram-app/src-tauri/src/uebergabe.rs (in main.rs unverändert
// eingebunden). Antrag 3000 benutzt dieselbe Datei (src-tauri/src/dispo.rs).
//
// Regeln (Bauplan docs-intern/dispo-d5-bauplan.md §3.2):
//   - Dispo legt nur SEINEN Ordner an.
//   - Geöffnet werden nur Formate von Antrag 3000; eine zurückgespiegelte
//     eigene Nachricht wird abgelehnt.
//   - Dateien einer fremden Kopplung (z. B. einer anderen, gerade gesperrten
//     Planung) werden nie gelesen und nie gelöscht.
// ============================================================

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::Manager;

use crate::{teamschluessel, uebergabe};

/// Unser Ordnername (= „identifier“ in tauri.conf.json).
const DISPO_KENNUNG: &str = "com.antrag3000.dispo";
/// Ordnername von Antrag 3000 (nur, um zu sehen, ob es hier eingerichtet ist).
const ANTRAG_KENNUNG: &str = "com.antrag3000.app";

/// Format des Angebots, das Antrag 3000 erwartet (Bauplan §3.3).
const FORMAT_ANGEBOT: &str = "dispo3000-kopplung";
/// Formate, die wir von Antrag 3000 annehmen (Bauplan §4.1, §3.3).
const FORMATE_VON_ANTRAG: &[&str] = &["antrag3000-dispo-ok", "antrag3000-projekte"];

// Brainstorm 3000 (B6a, 21.12.2026): eigene Kopplung, eigenes Angebots-Format.
// WARUM ein eigenes Format: Ein Code für Brainstorm darf nie Antrag 3000
// koppeln und umgekehrt (beide prüfen das Format auf genaue Gleichheit).
// Beide Angebote liegen in unserem Postfach; getrennt werden sie über die
// Kopplungs-Kennung im Dateinamen – jeder Befehl fasst nur Dateien SEINER
// Kopplung an.
const BRAINSTORM_KENNUNG: &str = "com.antrag3000.brainstorm";
const FORMAT_ANGEBOT_BRAINSTORM: &str = "dispo3000-kopplung-brainstorm";
/// Von Brainstorm nehmen wir (bisher) nur die Bestätigung an.
const FORMATE_VON_BRAINSTORM: &[&str] = &["brainstorm3000-dispo-ok"];

/// Mit wem eine Nachricht in unserem Postfach ausgetauscht wird.
struct Partner {
    name: &'static str,
    formate: &'static [&'static str],
}
const ANTRAG: Partner = Partner { name: "Antrag 3000", formate: FORMATE_VON_ANTRAG };
const BRAINSTORM: Partner = Partner { name: "Brainstorm 3000", formate: FORMATE_VON_BRAINSTORM };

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

/// Unser Postfach (wird beim ersten Angebot angelegt).
fn eigener_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = test_ordner("DISPO_POSTFACH") {
        return Ok(p);
    }
    Ok(datenordner(app)?.join(DISPO_KENNUNG).join(uebergabe::POSTFACH_ORDNER))
}

/// Ist Antrag 3000 auf diesem Computer eingerichtet? (Nur als Hinweis:
/// Das Angebot geht auch ohne – Antrag 3000 kann später dazukommen.)
#[tauri::command]
pub fn antrag_da(app: tauri::AppHandle) -> bool {
    if test_ordner("DISPO_POSTFACH").is_some() {
        return true;
    }
    datenordner(&app).map(|d| d.join(ANTRAG_KENNUNG).is_dir()).unwrap_or(false)
}

// ---------- Koppeln ----------

/// Neue Kopplung: zufällige Kennung + zufälliger Schlüssel (als Hex). Das
/// Fenster speichert beides ZUERST im Tresor, erst dann wird angeboten –
/// so hat nie Antrag 3000 einen Schlüssel, den Dispo nicht kennt.
#[derive(Serialize, Debug)]
pub struct NeueKopplung {
    pub kopplung_id: String,
    pub schluessel: String,
}

#[tauri::command]
pub fn kopplung_neu() -> NeueKopplung {
    let k = uebergabe::kopplung_erzeugen();
    NeueKopplung { kopplung_id: uebergabe::hex(&k.id), schluessel: uebergabe::hex(k.schluessel.as_ref()) }
}

/// Angebot ablegen (ersetzt ein älteres derselben Kopplung) und den neuen
/// Code zurückgeben. Der Code steht nur im Angebot (als Schloss), nie im
/// Tresor, nie in einer Datei.
fn angebot_ablegen(ordner: &Path, kopplung_id: &str, schluessel: &str, organisation: &str, jetzt: &str) -> Result<String, String> {
    angebot_ablegen_als(ordner, FORMAT_ANGEBOT, kopplung_id, schluessel, organisation, jetzt, None)
}

/// „Auch mit dem Team verbinden“ im Angebot an Brainstorm: welches Team, und ob
/// der Code gleich nach dem Koppeln kommt (sonst wartet er auf Zustimmung).
/// Liegt wie alles im Angebot verschlossen, nie im Klartext.
#[derive(serde::Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct AngebotTeam {
    pub konto_kennung: String,
    pub name: String,
    pub sofort: bool,
}

/// Wie angebot_ablegen, mit dem Format des Partners (Antrag oder Brainstorm).
/// `team` nur bei Brainstorm; ältere Brainstorm-Versionen überlesen das Feld.
fn angebot_ablegen_als(
    ordner: &Path,
    format: &str,
    kopplung_id: &str,
    schluessel: &str,
    organisation: &str,
    jetzt: &str,
    team: Option<&AngebotTeam>,
) -> Result<String, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    std::fs::create_dir_all(ordner).map_err(|e| format!("Das Postfach von Dispo ließ sich nicht anlegen: {e}"))?;
    let mut angebot = serde_json::json!({
        "format": format,
        "version": 1,
        "kopplung_id": uebergabe::hex(&id),
        "schluessel": uebergabe::hex(key.as_ref()),
        "organisation": organisation.chars().take(200).collect::<String>(),
        "erstellt_am": jetzt.chars().take(40).collect::<String>(),
    });
    if let Some(t) = team {
        if t.konto_kennung.is_empty() || t.konto_kennung.chars().count() > 200 {
            return Err("Interner Fehler: Die Angaben zum Team sind fehlerhaft aufgebaut.".into());
        }
        angebot["team"] = serde_json::json!({
            "konto_kennung": t.konto_kennung,
            "name": t.name.chars().take(200).collect::<String>(),
            "sofort": t.sofort,
        });
    }
    let json = angebot.to_string();
    let code = uebergabe::code_erzeugen();
    let bytes = uebergabe::angebot_verpacken(&json, &code)?;
    uebergabe::postfach_schreiben(ordner, &uebergabe::angebot_dateiname(&id), &bytes)?;
    Ok(code)
}

/// „Mit Antrag 3000 koppeln“ bzw. „Neuen Code anzeigen“. `async`: die
/// Code-Rechnung dauert absichtlich etwas.
#[tauri::command]
pub async fn antrag_angebot_ablegen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    organisation: String,
    jetzt: String,
) -> Result<String, String> {
    angebot_ablegen(&eigener_ordner(&app)?, &kopplung_id, &schluessel, &organisation, &jetzt)
}

/// Nur das Angebot dieser Kopplung entfernen (nach dem Koppeln: Antrag 3000
/// löscht es selbst; klappte das dort nicht, räumen wir es hier weg).
fn angebot_entfernen(ordner: &Path, kopplung_id: &str) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    uebergabe::postfach_entfernen(ordner, &uebergabe::angebot_dateiname(&id))
}

#[tauri::command]
pub fn antrag_angebot_entfernen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    angebot_entfernen(&eigener_ordner(&app)?, &kopplung_id)
}

/// Kopplung aufräumen: Angebot und alle Nachrichten DIESER Kopplung aus
/// unserem Postfach entfernen (Abbrechen, Kopplung lösen). Fremdes bleibt.
fn kopplung_aufraeumen(ordner: &Path, kopplung_id: &str) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    for e in uebergabe::postfach_auflisten(ordner)? {
        let unsere = match &e.datei {
            uebergabe::PostfachDatei::Angebot { id: aid } => *aid == id,
            uebergabe::PostfachDatei::Nachricht { id: nid, .. } => *nid == id,
        };
        if unsere {
            uebergabe::postfach_entfernen(ordner, &e.name)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn antrag_kopplung_aufraeumen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    kopplung_aufraeumen(&eigener_ordner(&app)?, &kopplung_id)
}

// ---------- Nachrichten von Antrag 3000 ----------

/// Eine Nachricht in unserem Postfach (nur Angaben aus dem Dateinamen).
#[derive(Serialize, Debug)]
pub struct Post {
    pub name: String,
    /// „ok“ = Bestätigung, „projekte“ = Projekte-Stand.
    pub teil: String,
    pub groesse: u64,
    /// Sekunden seit 1970, 0 wenn unbekannt.
    pub geaendert: u64,
}

/// Nachrichten DIESER Kopplung, neueste zuerst. Fehlt der Ordner: leer.
fn post_liste(ordner: &Path, kopplung_id: &str) -> Result<Vec<Post>, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    Ok(uebergabe::postfach_auflisten(ordner)?
        .into_iter()
        .filter_map(|e| match e.datei {
            uebergabe::PostfachDatei::Nachricht { id: nid, teil } if nid == id => {
                Some(Post { name: e.name, teil, groesse: e.groesse, geaendert: e.geaendert })
            }
            _ => None,
        })
        .collect())
}

/// Gehört dieser Dateiname zu einer Nachricht DIESER Kopplung?
fn unsere_nachricht(name: &str, id: &[u8; uebergabe::KOPPLUNG_ID_LAENGE], p: &Partner) -> Result<(), String> {
    match uebergabe::postfach_name_lesen(name) {
        Some(uebergabe::PostfachDatei::Nachricht { id: nid, .. }) if nid == *id => Ok(()),
        _ => Err(format!("Diese Datei gehört nicht zur Kopplung mit {}.", p.name)),
    }
}

/// Nachricht öffnen -> Manifest (JSON-Text). Den Inhalt prüft danach das
/// Fenster genau (verbindungen.js); hier nur: richtige Kopplung, richtiger
/// Schlüssel, ein Format von Antrag 3000, keine Dateien.
fn post_oeffnen(ordner: &Path, kopplung_id: &str, schluessel: &str, name: &str) -> Result<String, String> {
    post_oeffnen_von(ordner, &ANTRAG, kopplung_id, schluessel, name)
}

fn post_oeffnen_von(ordner: &Path, p: &Partner, kopplung_id: &str, schluessel: &str, name: &str) -> Result<String, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    unsere_nachricht(name, &id, p)?;
    let bytes = uebergabe::postfach_lesen(ordner, name)?;
    if uebergabe::post_kopplung_id(&bytes)? != id {
        return Err(format!("Diese Datei gehört nicht zur Kopplung mit {}.", p.name));
    }
    let (manifest, dateien) = uebergabe::post_auspacken(&bytes, &key)?;
    let kaputt = || format!("Die Nachricht von {} ist fehlerhaft aufgebaut.", p.name);
    let v: serde_json::Value = serde_json::from_str(&manifest).map_err(|_| kaputt())?;
    if !p.formate.contains(&v["format"].as_str().unwrap_or("")) {
        return Err(format!("Diese Nachricht ist nicht von {} (unbekanntes Format).", p.name));
    }
    match v["version"].as_u64() {
        Some(1) => {}
        Some(n) if n > 1 => {
            return Err(format!("Diese Nachricht stammt aus einer neueren Version von {}. Bitte beide Programme aktualisieren.", p.name))
        }
        _ => return Err(kaputt()),
    }
    if !dateien.is_empty() {
        return Err(kaputt());
    }
    Ok(manifest)
}

/// Nachricht löschen – nur, wenn sie zu DIESER Kopplung gehört.
fn post_entfernen(ordner: &Path, kopplung_id: &str, name: &str) -> Result<(), String> {
    post_entfernen_von(ordner, &ANTRAG, kopplung_id, name)
}

fn post_entfernen_von(ordner: &Path, p: &Partner, kopplung_id: &str, name: &str) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    unsere_nachricht(name, &id, p)?;
    uebergabe::postfach_entfernen(ordner, name)
}

#[tauri::command]
pub fn antrag_post_liste(app: tauri::AppHandle, kopplung_id: String) -> Result<Vec<Post>, String> {
    post_liste(&eigener_ordner(&app)?, &kopplung_id)
}

#[tauri::command]
pub fn antrag_post_oeffnen(app: tauri::AppHandle, kopplung_id: String, schluessel: String, name: String) -> Result<String, String> {
    post_oeffnen(&eigener_ordner(&app)?, &kopplung_id, &schluessel, &name)
}

#[tauri::command]
pub fn antrag_post_entfernen(app: tauri::AppHandle, kopplung_id: String, name: String) -> Result<(), String> {
    post_entfernen(&eigener_ordner(&app)?, &kopplung_id, &name)
}

// ---------- Brainstorm 3000 (B6a) ----------
//
// Gleicher Ablauf wie mit Antrag 3000: Dispo legt ein Angebot (mit Code) in
// SEIN Postfach, Brainstorm legt die Bestätigung daneben. Die Befehle hier
// fassen nur Dateien der Brainstorm-Kopplung an (Kennung im Dateinamen).
// In der Oberfläche sichtbar erst mit BRAINSTORM_FREIGESCHALTET (verbindungen.js).

/// Ist Brainstorm 3000 auf diesem Computer eingerichtet? (Nur als Hinweis.)
#[tauri::command]
pub fn brainstorm_da(app: tauri::AppHandle) -> bool {
    if test_ordner("DISPO_POSTFACH").is_some() {
        return true;
    }
    datenordner(&app).map(|d| d.join(BRAINSTORM_KENNUNG).is_dir()).unwrap_or(false)
}

#[tauri::command]
pub async fn brainstorm_angebot_ablegen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    organisation: String,
    jetzt: String,
    team: Option<AngebotTeam>,
) -> Result<String, String> {
    angebot_ablegen_als(&eigener_ordner(&app)?, FORMAT_ANGEBOT_BRAINSTORM, &kopplung_id, &schluessel, &organisation, &jetzt, team.as_ref())
}

#[tauri::command]
pub fn brainstorm_angebot_entfernen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    angebot_entfernen(&eigener_ordner(&app)?, &kopplung_id)
}

#[tauri::command]
pub fn brainstorm_kopplung_aufraeumen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    kopplung_aufraeumen(&eigener_ordner(&app)?, &kopplung_id)
}

#[tauri::command]
pub fn brainstorm_post_liste(app: tauri::AppHandle, kopplung_id: String) -> Result<Vec<Post>, String> {
    post_liste(&eigener_ordner(&app)?, &kopplung_id)
}

#[tauri::command]
pub fn brainstorm_post_oeffnen(app: tauri::AppHandle, kopplung_id: String, schluessel: String, name: String) -> Result<String, String> {
    post_oeffnen_von(&eigener_ordner(&app)?, &BRAINSTORM, &kopplung_id, &schluessel, &name)
}

#[tauri::command]
pub fn brainstorm_post_entfernen(app: tauri::AppHandle, kopplung_id: String, name: String) -> Result<(), String> {
    post_entfernen_von(&eigener_ordner(&app)?, &BRAINSTORM, &kopplung_id, &name)
}

// ---------- Senden: Zahlen für den Sachbericht (Weg 3, D5-7) ----------

/// Format der Zahlen (Bauplan §4.2). Das einzige, was Dispo an Antrag 3000
/// schickt.
const FORMAT_ZAHLEN: &str = "dispo3000-zahlen";

const ANTRAG_FEHLT: &str = "Antrag 3000 ist auf diesem Computer nicht eingerichtet \
     (oder noch nicht mit Dispo gekoppelt).";

/// Das Postfach von Antrag 3000. WARUM wir es nie anlegen: Antrag 3000 legt
/// es selbst beim Koppeln an. Ein Ordner im Namen einer fremden App würde
/// vortäuschen, sie sei da – und die Datei läge dort, wo niemand nachsieht.
fn antrag_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = test_ordner("ANTRAG_POSTFACH") {
        return Ok(p);
    }
    Ok(datenordner(app)?.join(ANTRAG_KENNUNG).join(uebergabe::POSTFACH_ORDNER))
}

/// Prüft, dass wirklich nur Zahlen hinausgehen, und gibt die Antrag-Projekt-
/// Kennung zurück. WARUM in Rust noch einmal (die Positivliste steht in
/// sachberichtZahlen.js): Dieser Befehl soll für nichts anderes taugen –
/// auch nicht aus Versehen für ein Manifest mit Honoraren oder Notizen.
fn zahlen_pruefen(manifest: &str) -> Result<String, String> {
    let kaputt = || "Interner Fehler: Die Zahlen für Antrag 3000 sind fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(manifest).map_err(|_| kaputt())?;
    if v["format"] != FORMAT_ZAHLEN || v["version"].as_u64() != Some(1) {
        return Err(kaputt());
    }
    // Keine Dateien: die Zahlen sind reiner Text.
    if v["dateien"].as_array().map(|d| d.is_empty()) != Some(true) {
        return Err(kaputt());
    }
    // Nur die bekannten Felder ganz oben (Bauplan §4.2).
    const FELDER: &[&str] = &[
        "format", "version", "uebergabe_id", "erstellt_am", "app", "organisation", "projekt_id", "zeitraum",
        "produktionen", "stand", "vorstellungen", "zuschauer", "orte", "barrierefreiheit", "proben", "dateien",
    ];
    let objekt = v.as_object().ok_or_else(kaputt)?;
    if objekt.keys().any(|k| !FELDER.contains(&k.as_str())) {
        return Err(kaputt());
    }
    match v["projekt_id"].as_str() {
        Some(p) if !p.is_empty() && p.chars().count() <= 200 => Ok(p.to_string()),
        _ => Err(kaputt()),
    }
}

/// Zahlen verschlüsselt ins Postfach von Antrag 3000 legen. Dateiname wie
/// Antrag 3000 ihn erwartet: `<Kopplung>-<teil_aus_projekt_id>.a3kpost` –
/// je Projekt eine Datei; neue Zahlen ersetzen noch nicht abgeholte.
fn zahlen_ablegen(antrag: &Path, kopplung_id: &str, schluessel: &str, manifest: &str) -> Result<String, String> {
    let projekt_id = zahlen_pruefen(manifest)?;
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    if !antrag.is_dir() {
        return Err(ANTRAG_FEHLT.into());
    }
    let paket = uebergabe::post_verpacken(&id, &key, manifest, &[])?;
    let name = uebergabe::nachricht_dateiname(&id, &uebergabe::teil_aus_projekt_id(&projekt_id))?;
    uebergabe::postfach_schreiben(antrag, &name, &paket)?;
    Ok(name)
}

/// „Zahlen an Antrag 3000“ → „Senden“. Gibt den Dateinamen zurück.
#[tauri::command]
pub fn antrag_zahlen_senden(app: tauri::AppHandle, kopplung_id: String, schluessel: String, manifest: String) -> Result<String, String> {
    zahlen_ablegen(&antrag_ordner(&app)?, &kopplung_id, &schluessel, &manifest)
}

// ---------- Senden: Code fürs Dazuholen ins Team (K2) ----------

/// Format des Codes (Konto-Konzept §4.1, mit Brainstorm abgestimmt 21.12.2026).
const FORMAT_KONTO_CODE: &str = "konto-programm-code";
/// Dateiname-Teil: Ein neuer Code ersetzt einen noch nicht abgeholten.
const TEIL_KONTO: &str = "konto";

/// Prüft das Manifest: genau die erlaubten Felder, von Dispo an das Programm
/// `fuer` („antrag“ oder „brainstorm“). WARUM so streng: Der Befehl soll nur
/// diesen Code transportieren – nie den Ausweis oder den Team-Schlüssel von
/// Dispo (Grundprinzip 5).
fn konto_code_pruefen(manifest: &str, fuer: &str) -> Result<(), String> {
    let kaputt = || "Interner Fehler: Der Code für das andere Programm ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(manifest).map_err(|_| kaputt())?;
    const FELDER: &[&str] = &[
        "format", "version", "fuer_app", "von_app", "token", "ablauf", "service_ca_pem", "server", "adresse",
        "konto_kennung", "team_name", "geraet_name", "erstellt_am", "dateien",
    ];
    let objekt = v.as_object().ok_or_else(kaputt)?;
    if objekt.keys().any(|k| !FELDER.contains(&k.as_str())) {
        return Err(kaputt());
    }
    if v["format"] != FORMAT_KONTO_CODE || v["version"].as_u64() != Some(1) || v["fuer_app"] != fuer || v["von_app"] != "dispo" {
        return Err(kaputt());
    }
    if v["dateien"].as_array().map(|d| d.is_empty()) != Some(true) {
        return Err(kaputt());
    }
    let token = v["token"].as_str().unwrap_or("");
    if token.is_empty() || token.len() > 200 || !token.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(kaputt());
    }
    // Nie ein privater Schlüssel im Manifest (der Ausweis bleibt in Dispo).
    if manifest.contains("PRIVATE KEY") {
        return Err(kaputt());
    }
    Ok(())
}

/// Code ins Postfach `ziel` des Programms `fuer` legen. `fehlt` = Satz, wenn
/// das Postfach (noch) nicht da ist – wir legen es nie selbst an.
fn konto_code_ablegen(ziel: &Path, fuer: &str, fehlt: &str, kopplung_id: &str, schluessel: &str, manifest: &str) -> Result<String, String> {
    konto_code_pruefen(manifest, fuer)?;
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    if !ziel.is_dir() {
        return Err(fehlt.into());
    }
    let paket = uebergabe::post_verpacken(&id, &key, manifest, &[])?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_KONTO)?;
    uebergabe::postfach_schreiben(ziel, &name, &paket)?;
    Ok(name)
}

/// „Antrag 3000 auch verbinden“: Code verschlüsselt ins Postfach von Antrag 3000.
#[tauri::command]
pub fn antrag_konto_code_ablegen(app: tauri::AppHandle, kopplung_id: String, schluessel: String, manifest: String) -> Result<String, String> {
    konto_code_ablegen(&antrag_ordner(&app)?, "antrag", ANTRAG_FEHLT, &kopplung_id, &schluessel, &manifest)
}

const BRAINSTORM_FEHLT: &str = "Brainstorm 3000 ist auf diesem Computer nicht eingerichtet \
     (oder noch nicht mit Dispo gekoppelt).";

/// Das Postfach von Brainstorm 3000 (legt Brainstorm beim Koppeln selbst an,
/// wir nie – wie bei Antrag 3000).
fn brainstorm_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = test_ordner("BRAINSTORM_POSTFACH") {
        return Ok(p);
    }
    Ok(datenordner(app)?.join(BRAINSTORM_KENNUNG).join(uebergabe::POSTFACH_ORDNER))
}

/// „Brainstorm 3000 auch verbinden“ (K2, sichtbar erst mit
/// BRAINSTORM_FREIGESCHALTET): Code ins Postfach von Brainstorm 3000.
#[tauri::command]
pub fn brainstorm_konto_code_ablegen(app: tauri::AppHandle, kopplung_id: String, schluessel: String, manifest: String) -> Result<String, String> {
    konto_code_ablegen(&brainstorm_ordner(&app)?, "brainstorm", BRAINSTORM_FEHLT, &kopplung_id, &schluessel, &manifest)
}

/// Liegt der Code DIESER Kopplung noch da? Fehlt er, wurde er eingelöst oder
/// abgelehnt – dann legt Dispo keinen neuen nach (teamWunsch.js).
fn konto_code_liegt(ziel: &Path, kopplung_id: &str) -> Result<bool, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let name = uebergabe::nachricht_dateiname(&id, TEIL_KONTO)?;
    Ok(uebergabe::postfach_auflisten(ziel)?.iter().any(|e| e.name == name))
}

/// Den Code DIESER Kopplung wieder wegnehmen (Kopplung lösen). Fehlt er: gut.
fn konto_code_entfernen(ziel: &Path, kopplung_id: &str) -> Result<(), String> {
    if !konto_code_liegt(ziel, kopplung_id)? {
        return Ok(());
    }
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    uebergabe::postfach_entfernen(ziel, &uebergabe::nachricht_dateiname(&id, TEIL_KONTO)?)
}

#[tauri::command]
pub fn brainstorm_konto_code_liegt(app: tauri::AppHandle, kopplung_id: String) -> Result<bool, String> {
    konto_code_liegt(&brainstorm_ordner(&app)?, &kopplung_id)
}

#[tauri::command]
pub fn brainstorm_konto_code_entfernen(app: tauri::AppHandle, kopplung_id: String) -> Result<(), String> {
    konto_code_entfernen(&brainstorm_ordner(&app)?, &kopplung_id)
}

// ---------- Senden: Personen und Räume an Brainstorm 3000 (B6b) ----------
//
// Nach jedem Speichern, solange gekoppelt (leuteFuerBrainstorm.js). Eine neue
// Liste ersetzt die alte (gleicher Dateiname). Brainstorm liest nur.

const FORMAT_LEUTE: &str = "dispo3000-leute";
const TEIL_LEUTE: &str = "leute";

/// WARUM so streng (wie zahlen_pruefen): Dieser Befehl soll nur Rufnamen,
/// Abteilungen, „nicht da“-Tage und Raumnamen transportieren – nie einen
/// vollen Namen, Kontakt, Grund oder sonst etwas aus Stufe 1 (Nutzer 21.12.2026).
fn leute_pruefen(manifest: &str) -> Result<(), String> {
    let kaputt = || "Interner Fehler: Die Liste für Brainstorm 3000 ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(manifest).map_err(|_| kaputt())?;
    let nur = |o: &serde_json::Value, felder: &[&str]| o.as_object().is_some_and(|m| m.keys().all(|k| felder.contains(&k.as_str())));
    let kurz = |w: &serde_json::Value| w.as_str().is_some_and(|t| t.chars().count() <= 200);
    if !nur(&v, &["format", "version", "kopplung_id", "erstellt_am", "personen", "raeume", "dateien"]) {
        return Err(kaputt());
    }
    if v["format"] != FORMAT_LEUTE || v["version"].as_u64() != Some(1) || v["dateien"].as_array().map(|d| d.is_empty()) != Some(true) {
        return Err(kaputt());
    }
    let personen = v["personen"].as_array().ok_or_else(kaputt)?;
    let raeume = v["raeume"].as_array().ok_or_else(kaputt)?;
    if personen.len() > 2000 || raeume.len() > 500 {
        return Err(kaputt());
    }
    for p in personen {
        let weg = p["weg"].as_array().ok_or_else(kaputt)?;
        if !nur(p, &["id", "rufname", "aufgabe", "weg"]) || !kurz(&p["id"]) || !kurz(&p["rufname"]) || !kurz(&p["aufgabe"]) || weg.len() > 200 {
            return Err(kaputt());
        }
        if !weg.iter().all(|w| nur(w, &["von", "bis"]) && w["von"].as_str().is_some_and(|t| t.len() == 10) && w["bis"].as_str().is_some_and(|t| t.len() == 10)) {
            return Err(kaputt());
        }
    }
    if !raeume.iter().all(|r| nur(r, &["id", "name"]) && kurz(&r["id"]) && kurz(&r["name"])) {
        return Err(kaputt());
    }
    Ok(())
}

fn leute_ablegen(brainstorm: &Path, kopplung_id: &str, schluessel: &str, manifest: &str) -> Result<(), String> {
    leute_pruefen(manifest)?;
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let v: serde_json::Value = serde_json::from_str(manifest).map_err(|e| e.to_string())?;
    if v["kopplung_id"] != uebergabe::hex(&id).as_str() {
        return Err("Interner Fehler: Die Liste für Brainstorm 3000 gehört zu einer anderen Kopplung.".into());
    }
    if !brainstorm.is_dir() {
        return Err(BRAINSTORM_FEHLT.into());
    }
    let paket = uebergabe::post_verpacken(&id, &key, manifest, &[])?;
    uebergabe::postfach_schreiben(brainstorm, &uebergabe::nachricht_dateiname(&id, TEIL_LEUTE)?, &paket)
}

#[tauri::command]
pub fn brainstorm_leute_senden(app: tauri::AppHandle, kopplung_id: String, schluessel: String, manifest: String) -> Result<(), String> {
    leute_ablegen(&brainstorm_ordner(&app)?, &kopplung_id, &schluessel, &manifest)
}

// ---------- Senden: Schlüssel fürs Teilen an Brainstorm 3000 ----------
//
// Sind Dispo und Brainstorm auf diesem Computer im selben Team, bekommt
// Brainstorm einen EIGENEN Schlüssel, ausgerechnet aus dem Team-Schlüssel
// (teamschluessel.rs). Damit teilt es Projekte im Team ohne Einladungsdatei.
// Der Team-Schlüssel selbst geht nie mit. Der ausgerechnete Schlüssel bleibt im
// Rust-Teil: Das Fenster bekommt ihn nicht zu sehen.
// Eigene Datei statt eines Felds im Konto-Code: Ältere Brainstorm-Versionen
// lehnen dort Unbekanntes ab, eine fremde Datei übergehen sie.

const FORMAT_TEAMSCHLUESSEL: &str = "dispo3000-brainstorm-teamschluessel";
const TEIL_TEAMSCHLUESSEL: &str = "teamschluessel";

/// Genau diese Felder (mit Brainstorm vereinbart). WARUM ein fester Aufbau
/// statt json!: Der Text entsteht in einem Stück und wird danach gelöscht.
#[derive(Serialize)]
struct TeamschluesselManifest<'a> {
    format: &'a str,
    version: u64,
    kopplung_id: &'a str,
    konto_kennung: &'a str,
    schluessel_id: &'a str,
    schluessel: &'a str,
    erstellt_am: &'a str,
    dateien: [(); 0],
}

fn teamschluessel_ablegen(
    brainstorm: &Path,
    kopplung_id: &str,
    schluessel: &str,
    team_schluessel: &teamschluessel::TeamSchluessel,
    konto_kennung: &str,
    jetzt: &str,
) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let eigener = teamschluessel::brainstorm_ableiten(team_schluessel, konto_kennung)?;
    if !brainstorm.is_dir() {
        return Err(BRAINSTORM_FEHLT.into());
    }
    let zeit: String = jetzt.chars().take(40).collect();
    let manifest = zeroize::Zeroizing::new(
        serde_json::to_string(&TeamschluesselManifest {
            format: FORMAT_TEAMSCHLUESSEL,
            version: 1,
            kopplung_id,
            konto_kennung,
            schluessel_id: &eigener.id,
            schluessel: &eigener.wert,
            erstellt_am: &zeit,
            dateien: [],
        })
        .map_err(|_| "Interner Fehler: Der Schlüssel für Brainstorm 3000 ließ sich nicht verpacken.".to_string())?,
    );
    let paket = uebergabe::post_verpacken(&id, &key, &manifest, &[])?;
    uebergabe::postfach_schreiben(brainstorm, &uebergabe::nachricht_dateiname(&id, TEIL_TEAMSCHLUESSEL)?, &paket)
}

/// Schlüssel fürs Teilen ins Postfach von Brainstorm legen. Ob beide im selben
/// Team sind, prüft vorher teamschluesselFuerBrainstorm.js. Gibt absichtlich
/// nichts zurück.
#[tauri::command]
pub fn brainstorm_teamschluessel_ablegen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    team_schluessel: teamschluessel::TeamSchluessel,
    konto_kennung: String,
    jetzt: String,
) -> Result<(), String> {
    teamschluessel_ablegen(&brainstorm_ordner(&app)?, &kopplung_id, &schluessel, &team_schluessel, &konto_kennung, &jetzt)
}

// ------------------------------------------------------------
// Tests (alle Daten erfunden, alles in eigenen Testordnern)
//
// WARUM nur zwei Code-Rechnungen: Argon2 (64 MB) ist im Testmodus langsam.
// ------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// Teilen ohne Einladung: genau die vereinbarten Felder, verschlossen, und
    /// der Team-Schlüssel steht nirgends darin.
    #[test]
    fn teamschluessel_an_brainstorm() {
        let bs = testordner("bs-teamschluessel");
        let k = kopplung_neu();
        let team = teamschluessel::neu();
        let konto = "0123456789abcdef-Prüfkonto";
        let zeit = "2026-12-28T17:00:00.000Z";
        teamschluessel_ablegen(&bs, &k.kopplung_id, &k.schluessel, &team, konto, zeit).unwrap();
        // Genau eine Datei, keine halbe daneben.
        let dateien: Vec<String> = std::fs::read_dir(&bs).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        assert_eq!(dateien, vec![format!("{}-teamschluessel.a3kpost", k.kopplung_id)]);

        let eigener = teamschluessel::brainstorm_ableiten(&team, konto).unwrap();
        let bytes = uebergabe::postfach_lesen(&bs, &dateien[0]).unwrap();
        let (m, anhang) = uebergabe::post_auspacken(&bytes, &uebergabe::schluessel_aus_hex(&k.schluessel).unwrap()).unwrap();
        assert!(anhang.is_empty());
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&m).unwrap(),
            serde_json::json!({ "format": "dispo3000-brainstorm-teamschluessel", "version": 1, "kopplung_id": k.kopplung_id,
                "konto_kennung": konto, "schluessel_id": eigener.id, "schluessel": eigener.wert.as_str(), "erstellt_am": zeit, "dateien": [] })
        );
        // Wächter: weder Wert noch Kennung des Team-Schlüssels, auch nicht verschlossen im Manifest.
        for geheim in [&team.wert, &team.id, &k.schluessel] {
            assert!(!m.contains(geheim.as_str()), "gehört nicht ins Manifest");
        }
        // Von außen ist auch der ausgerechnete Schlüssel nicht zu sehen.
        assert!(!bytes.windows(64).any(|w| w == eigener.wert.as_bytes()));
        // Mit einer anderen Kopplung geht die Datei nicht auf.
        assert!(uebergabe::post_auspacken(&bytes, &uebergabe::schluessel_aus_hex(&kopplung_neu().schluessel).unwrap()).is_err());

        // Noch einmal ersetzt die alte Datei.
        teamschluessel_ablegen(&bs, &k.kopplung_id, &k.schluessel, &team, konto, zeit).unwrap();
        assert_eq!(std::fs::read_dir(&bs).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&bs);
    }

    /// Fehlt etwas, entsteht keine Datei, und keine Meldung nennt einen Schlüssel.
    #[test]
    fn teamschluessel_nur_wenn_alles_stimmt() {
        let bs = testordner("bs-teamschluessel-fehler");
        let k = kopplung_neu();
        let team = teamschluessel::neu();
        let kaputt = teamschluessel::TeamSchluessel { id: team.id.clone(), wert: team.wert[..60].to_string() };
        let zeit = "2026-12-28T17:00:00.000Z";
        let faelle = [
            teamschluessel_ablegen(&bs, "zz", &k.schluessel, &team, "KONTO", zeit),
            teamschluessel_ablegen(&bs, &k.kopplung_id, &k.schluessel[..60], &team, "KONTO", zeit),
            teamschluessel_ablegen(&bs, &k.kopplung_id, &k.schluessel, &kaputt, "KONTO", zeit),
            teamschluessel_ablegen(&bs, &k.kopplung_id, &k.schluessel, &team, "", zeit),
            teamschluessel_ablegen(&bs, &k.kopplung_id, &k.schluessel, &team, &"x".repeat(201), zeit),
            teamschluessel_ablegen(&bs.join("fehlt"), &k.kopplung_id, &k.schluessel, &team, "KONTO", zeit),
        ];
        for f in faelle {
            let satz = f.unwrap_err();
            for geheim in [&team.wert[..16], &team.id[..16], &k.schluessel[..16]] {
                assert!(!satz.contains(geheim), "Schlüssel in der Meldung");
            }
        }
        assert_eq!(std::fs::read_dir(&bs).unwrap().count(), 0, "keine Datei, kein angelegter Ordner");
        let _ = std::fs::remove_dir_all(&bs);
    }

    /// B6b: Nur Rufname, Aufgabe, „nicht da“ und Raumnamen gehen an Brainstorm.
    #[test]
    fn leute_an_brainstorm() {
        let bs = testordner("bs-leute");
        let k = kopplung_neu();
        let gut = serde_json::json!({ "format": "dispo3000-leute", "version": 1, "kopplung_id": k.kopplung_id, "erstellt_am": "2026-12-21T18:00:00Z",
            "personen": [{ "id": "p1", "rufname": "Lea", "aufgabe": "Bühne", "weg": [{ "von": "2027-01-10", "bis": "2027-01-12" }] }],
            "raeume": [{ "id": "r1", "name": "Theater Nord · Probebühne" }], "dateien": [] });
        leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &gut.to_string()).unwrap();
        let name = uebergabe::nachricht_dateiname(&uebergabe::id_aus_hex(&k.kopplung_id).unwrap(), TEIL_LEUTE).unwrap();
        let bytes = uebergabe::postfach_lesen(&bs, &name).unwrap();
        assert!(!bytes.windows(3).any(|w| w == b"Lea"), "verschlüsselt");
        let (m, _) = uebergabe::post_auspacken(&bytes, &uebergabe::schluessel_aus_hex(&k.schluessel).unwrap()).unwrap();
        assert_eq!(serde_json::from_str::<serde_json::Value>(&m).unwrap(), gut);
        // Nichts anderes darf mit: Grund, voller Name, Kontakt, Notiz, fremdes Format, andere Kopplung.
        let mut v = gut.clone();
        v["personen"][0]["weg"][0]["grund"] = "Urlaub".into();
        assert!(leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &v.to_string()).is_err());
        let mut v = gut.clone();
        v["personen"][0]["name"] = "Lea Müller".into();
        assert!(leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &v.to_string()).is_err());
        let mut v = gut.clone();
        v["personen"][0]["kontakt"] = serde_json::json!({ "email": "lea@example.org" });
        assert!(leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &v.to_string()).is_err());
        let mut v = gut.clone();
        v["raeume"][0]["notiz"] = "Schlüssel beim Hausmeister".into();
        assert!(leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &v.to_string()).is_err());
        let mut v = gut.clone();
        v["honorare"] = serde_json::json!([]);
        assert!(leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &v.to_string()).is_err());
        let mut v = gut.clone();
        v["format"] = "dispo3000-zahlen".into();
        assert!(leute_ablegen(&bs, &k.kopplung_id, &k.schluessel, &v.to_string()).is_err());
        let fremd = kopplung_neu();
        assert!(leute_ablegen(&bs, &fremd.kopplung_id, &fremd.schluessel, &gut.to_string()).unwrap_err().contains("anderen Kopplung"));
        // Ohne Brainstorm-Postfach: nichts anlegen, klare Meldung.
        assert!(leute_ablegen(&bs.join("fehlt"), &k.kopplung_id, &k.schluessel, &gut.to_string()).unwrap_err().contains("nicht eingerichtet"));
        assert!(!bs.join("fehlt").exists());
        let _ = std::fs::remove_dir_all(&bs);
    }

    /// B6a: Liegen die Kopplungen mit Antrag und Brainstorm im selben Postfach,
    /// fasst jede nur ihre eigenen Dateien an – und nimmt nur ihre Formate an.
    #[test]
    fn antrag_und_brainstorm_getrennt() {
        let ordner = testordner("getrennt");
        let a = kopplung_neu();
        let b = kopplung_neu();
        // Angebote: je ein eigenes Format (eine Code-Rechnung je Angebot).
        let code_b = angebot_ablegen_als(&ordner, FORMAT_ANGEBOT_BRAINSTORM, &b.kopplung_id, &b.schluessel, "Freie Bühne", "2026-12-21T10:00:00Z", None).unwrap();
        let id_a = uebergabe::id_aus_hex(&a.kopplung_id).unwrap();
        let id_b = uebergabe::id_aus_hex(&b.kopplung_id).unwrap();
        let bytes = uebergabe::postfach_lesen(&ordner, &uebergabe::angebot_dateiname(&id_b)).unwrap();
        let v: serde_json::Value = serde_json::from_str(&uebergabe::angebot_auspacken(&bytes, &code_b).unwrap()).unwrap();
        assert_eq!(v["format"], FORMAT_ANGEBOT_BRAINSTORM);
        assert!(v.get("team").is_none(), "ohne Häkchen steht vom Team nichts im Angebot");
        // Das Antrag-Angebot ohne Code-Rechnung danebenlegen (nur der Dateiname zählt).
        uebergabe::postfach_schreiben(&ordner, &uebergabe::angebot_dateiname(&id_a), b"angebot").unwrap();

        // Bestätigungen beider Programme
        let post = |id: &[u8; uebergabe::KOPPLUNG_ID_LAENGE], key: &str, format: &str| {
            let m = serde_json::json!({ "format": format, "version": 1, "dateien": [] }).to_string();
            let p = uebergabe::post_verpacken(id, &uebergabe::schluessel_aus_hex(key).unwrap(), &m, &[]).unwrap();
            let name = uebergabe::nachricht_dateiname(id, uebergabe::TEIL_OK).unwrap();
            uebergabe::postfach_schreiben(&ordner, &name, &p).unwrap();
            name
        };
        let ok_a = post(&id_a, &a.schluessel, "antrag3000-dispo-ok");
        let ok_b = post(&id_b, &b.schluessel, "brainstorm3000-dispo-ok");

        // Listen zeigen nur die eigene Kopplung.
        let namen = |l: Vec<Post>| l.into_iter().map(|p| p.name).collect::<Vec<_>>();
        assert_eq!(namen(post_liste(&ordner, &a.kopplung_id).unwrap()), vec![ok_a.clone()]);
        assert_eq!(namen(post_liste(&ordner, &b.kopplung_id).unwrap()), vec![ok_b.clone()]);
        // Öffnen: nur eigene Dateien, nur eigene Formate.
        assert!(post_oeffnen(&ordner, &a.kopplung_id, &a.schluessel, &ok_a).is_ok());
        assert!(post_oeffnen(&ordner, &a.kopplung_id, &a.schluessel, &ok_b).unwrap_err().contains("nicht zur Kopplung mit Antrag"));
        assert!(post_oeffnen_von(&ordner, &BRAINSTORM, &b.kopplung_id, &b.schluessel, &ok_b).is_ok());
        assert!(post_oeffnen_von(&ordner, &BRAINSTORM, &b.kopplung_id, &b.schluessel, &ok_a).unwrap_err().contains("nicht zur Kopplung mit Brainstorm"));
        // Auch mit dem richtigen Schlüssel: ein Antrag-Format von „Brainstorm“ wird abgelehnt und umgekehrt.
        let falsch_b = post(&id_b, &b.schluessel, "antrag3000-projekte");
        assert!(post_oeffnen_von(&ordner, &BRAINSTORM, &b.kopplung_id, &b.schluessel, &falsch_b).unwrap_err().contains("nicht von Brainstorm"));
        let falsch_a = post(&id_a, &a.schluessel, "brainstorm3000-dispo-ok");
        assert!(post_oeffnen(&ordner, &a.kopplung_id, &a.schluessel, &falsch_a).unwrap_err().contains("nicht von Antrag"));
        // Löschen: nur eigene Dateien.
        assert!(post_entfernen(&ordner, &a.kopplung_id, &falsch_b).is_err());
        assert!(post_entfernen_von(&ordner, &BRAINSTORM, &b.kopplung_id, &falsch_a).is_err());
        // Aufräumen und Angebot entfernen für Antrag lassen Brainstorm unberührt.
        angebot_entfernen(&ordner, &a.kopplung_id).unwrap();
        kopplung_aufraeumen(&ordner, &a.kopplung_id).unwrap();
        let rest: Vec<String> = uebergabe::postfach_auflisten(&ordner).unwrap().into_iter().map(|e| e.name).collect();
        assert!(rest.contains(&uebergabe::angebot_dateiname(&id_b)));
        assert!(rest.contains(&falsch_b));
        assert!(!rest.iter().any(|n| n.starts_with(&a.kopplung_id) || *n == uebergabe::angebot_dateiname(&id_a)));
        // … und umgekehrt.
        kopplung_aufraeumen(&ordner, &b.kopplung_id).unwrap();
        assert!(uebergabe::postfach_auflisten(&ordner).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&ordner);
    }

    /// „Auch mit dem Team verbinden“: Das Team steht nur im verschlossenen Teil
    /// des Angebots, der Rest des Angebots ist wie vorher.
    #[test]
    fn angebot_mit_team() {
        let ordner = testordner("team");
        let k = kopplung_neu();
        let id = uebergabe::id_aus_hex(&k.kopplung_id).unwrap();
        let ablegen = |t: &AngebotTeam| {
            angebot_ablegen_als(&ordner, FORMAT_ANGEBOT_BRAINSTORM, &k.kopplung_id, &k.schluessel, "Freie Bühne", "2026-12-30T10:00:00Z", Some(t))
        };
        let team = |kennung: &str, name: &str| AngebotTeam { konto_kennung: kennung.into(), name: name.into(), sofort: true };
        assert!(ablegen(&team("", "x")).is_err());
        assert!(ablegen(&team(&"k".repeat(201), "x")).is_err());
        let code = ablegen(&team("KONTOKENNUNG1", "Kollektiv Sued")).unwrap();
        let bytes = uebergabe::postfach_lesen(&ordner, &uebergabe::angebot_dateiname(&id)).unwrap();
        for klar in ["KONTOKENNUNG1", "Kollektiv Sued", "sofort", "team"] {
            assert!(!bytes.windows(klar.len()).any(|w| w == klar.as_bytes()), "{klar} im Klartext");
        }
        let v: serde_json::Value = serde_json::from_str(&uebergabe::angebot_auspacken(&bytes, &code).unwrap()).unwrap();
        assert_eq!(v["version"], 1);
        assert_eq!(v["schluessel"], k.schluessel.as_str());
        assert_eq!(v["team"], serde_json::json!({ "konto_kennung": "KONTOKENNUNG1", "name": "Kollektiv Sued", "sofort": true }));
        let _ = std::fs::remove_dir_all(&ordner);
    }

    /// Leerer Ordner nur für diesen Test (wird am Ende entfernt).
    fn testordner(name: &str) -> PathBuf {
        let z = uebergabe::kopplung_erzeugen().id; // nur als Zufallsname
        let p = std::env::temp_dir().join(format!("dispo-postfach-{name}-{}", uebergabe::hex(&z[..6])));
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    fn namen(ordner: &Path) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(ordner).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        v.sort();
        v
    }

    /// Nachricht „von Antrag 3000“ ablegen – so wie dispo.rs dort es tut.
    fn post_wie_antrag(ordner: &Path, id: &[u8; 16], key: &[u8; 32], teil: &str, manifest: &serde_json::Value, dateien: &[Vec<u8>]) -> String {
        let paket = uebergabe::post_verpacken(id, key, &manifest.to_string(), dateien).unwrap();
        let name = uebergabe::nachricht_dateiname(id, teil).unwrap();
        uebergabe::postfach_schreiben(ordner, &name, &paket).unwrap();
        name
    }

    /// Angebot ablegen -> Antrag 3000 öffnet es mit dem Code (wie dort
    /// angebot_suchen) -> Bestätigung kommt an -> Dispo öffnet sie. Fremde
    /// Dateien bleiben liegen; Aufräumen nimmt nur die eigene Kopplung.
    #[test]
    fn kreislauf_mit_antrag() {
        let basis = testordner("fach");
        let ordner = basis.join("postfach"); // gibt es noch nicht

        // Neue Kopplung, Angebot ablegen: Ordner entsteht, Code passt.
        let k = kopplung_neu();
        assert_eq!(k.kopplung_id.len(), 32);
        assert_eq!(k.schluessel.len(), 64);
        let code = angebot_ablegen(&ordner, &k.kopplung_id, &k.schluessel, &"Freie Bühne Nord e. V. ".repeat(20), "2026-12-05T10:00:00Z").unwrap();
        assert!(ordner.is_dir(), "eigenes Postfach angelegt");
        let id = uebergabe::id_aus_hex(&k.kopplung_id).unwrap();
        let key = uebergabe::schluessel_aus_hex(&k.schluessel).unwrap();
        let angebot = uebergabe::angebot_dateiname(&id);
        let json = uebergabe::angebot_auspacken(&uebergabe::postfach_lesen(&ordner, &angebot).unwrap(), &code).unwrap();
        let v: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(v["format"], "dispo3000-kopplung");
        assert_eq!(v["version"], 1);
        assert_eq!(v["kopplung_id"], k.kopplung_id);
        assert_eq!(v["schluessel"], k.schluessel);
        assert_eq!(v["organisation"].as_str().unwrap().chars().count(), 200, "Name gekürzt");
        let falsch = if code.starts_with('2') { code.replacen('2', "3", 1) } else { format!("2{}", &code[1..]) };
        assert!(uebergabe::angebot_auspacken(&uebergabe::postfach_lesen(&ordner, &angebot).unwrap(), &falsch).is_err());

        // Fremdes: Angebot einer anderen Kopplung (z. B. einer gerade
        // gesperrten Planung), Nachricht dieser anderen Kopplung, Textdatei.
        let fremd = uebergabe::kopplung_erzeugen();
        std::fs::write(ordner.join(uebergabe::angebot_dateiname(&fremd.id)), b"fremdes Angebot").unwrap();
        let fremd_post = post_wie_antrag(&ordner, &fremd.id, &fremd.schluessel, "projekte", &serde_json::json!({ "format": "antrag3000-projekte", "version": 1, "dateien": [] }), &[]);
        std::fs::write(ordner.join("notiz.txt"), b"bleibt").unwrap();

        // Antrag 3000 bestätigt und schickt Projekte; dazu Störfälle.
        let ok = post_wie_antrag(&ordner, &id, &key, uebergabe::TEIL_OK, &serde_json::json!({
            "format": "antrag3000-dispo-ok", "version": 1, "kopplung_id": k.kopplung_id,
            "organisation": { "id": "org-1", "name": "Freie Bühne Nord e. V." }, "dateien": [] }), &[]);
        let projekte = post_wie_antrag(&ordner, &id, &key, "projekte", &serde_json::json!({
            "format": "antrag3000-projekte", "version": 1, "projekte": [], "dateien": [] }), &[]);
        let spiegel = post_wie_antrag(&ordner, &id, &key, "spiegel", &serde_json::json!({
            "format": "dispo3000-zahlen", "version": 1, "dateien": [] }), &[]);
        let neuer = post_wie_antrag(&ordner, &id, &key, "neuer", &serde_json::json!({
            "format": "antrag3000-projekte", "version": 2, "dateien": [] }), &[]);
        let mit_datei = post_wie_antrag(&ordner, &id, &key, "datei", &serde_json::json!({
            "format": "antrag3000-projekte", "version": 1, "dateien": [{ "groesse": 2 }] }), &[b"hi".to_vec()]);

        let mut liste: Vec<String> = post_liste(&ordner, &k.kopplung_id).unwrap().into_iter().map(|p| p.name).collect();
        liste.sort();
        let mut erwartet = vec![ok.clone(), projekte.clone(), spiegel.clone(), neuer.clone(), mit_datei.clone()];
        erwartet.sort();
        assert_eq!(liste, erwartet, "nur Nachrichten dieser Kopplung");

        let m: serde_json::Value = serde_json::from_str(&post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &ok).unwrap()).unwrap();
        assert_eq!(m["format"], "antrag3000-dispo-ok");
        assert_eq!(m["organisation"]["name"], "Freie Bühne Nord e. V.");
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &projekte).is_ok());
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &spiegel).unwrap_err().contains("nicht von Antrag"));
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &neuer).unwrap_err().contains("neueren"));
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &mit_datei).is_err());
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &fremd_post).unwrap_err().contains("nicht zur Kopplung"));
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, "notiz.txt").is_err());
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &angebot).is_err(), "Angebot ist keine Nachricht");
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &uebergabe::hex(fremd.schluessel.as_ref()), &ok).is_err());
        // Umbenannte fremde Nachricht (Kopf nennt die fremde Kopplung).
        let getarnt = uebergabe::nachricht_dateiname(&id, "getarnt").unwrap();
        std::fs::copy(ordner.join(&fremd_post), ordner.join(&getarnt)).unwrap();
        assert!(post_oeffnen(&ordner, &k.kopplung_id, &k.schluessel, &getarnt).unwrap_err().contains("nicht zur Kopplung"));

        // Entfernen: nur eigene Nachrichten.
        assert!(post_entfernen(&ordner, &k.kopplung_id, &fremd_post).is_err());
        assert!(post_entfernen(&ordner, &k.kopplung_id, "notiz.txt").is_err());
        assert!(post_entfernen(&ordner, &k.kopplung_id, &angebot).is_err());
        post_entfernen(&ordner, &k.kopplung_id, &ok).unwrap();
        post_entfernen(&ordner, &k.kopplung_id, &ok).unwrap(); // schon weg = in Ordnung
        assert!(!ordner.join(&ok).exists());

        // Neuer Code: dasselbe Angebot wird ersetzt, der alte Code passt nicht mehr.
        let code2 = angebot_ablegen(&ordner, &k.kopplung_id, &k.schluessel, "Freie Bühne", "2026-12-05T11:00:00Z").unwrap();
        if code2 != code {
            assert!(uebergabe::angebot_auspacken(&uebergabe::postfach_lesen(&ordner, &angebot).unwrap(), &code).is_err());
        }

        // Nur das Angebot entfernen: Nachrichten bleiben, Fremdes auch.
        angebot_entfernen(&ordner, &k.kopplung_id).unwrap();
        angebot_entfernen(&ordner, &k.kopplung_id).unwrap(); // schon weg = in Ordnung
        assert!(!ordner.join(&angebot).exists());
        assert!(ordner.join(&projekte).exists() && ordner.join(uebergabe::angebot_dateiname(&fremd.id)).exists());

        // Aufräumen: Angebot und alle Nachrichten dieser Kopplung weg, Fremdes bleibt.
        angebot_ablegen(&ordner, &k.kopplung_id, &k.schluessel, "Freie Bühne", "2026-12-05T12:00:00Z").unwrap();
        kopplung_aufraeumen(&ordner, &k.kopplung_id).unwrap();
        assert_eq!(namen(&ordner), {
            let mut v = vec![uebergabe::angebot_dateiname(&fremd.id), fremd_post.clone(), "notiz.txt".to_string()];
            v.sort();
            v
        });
        assert!(post_liste(&ordner, &k.kopplung_id).unwrap().is_empty());
        assert!(post_liste(&basis.join("gibt-es-nicht"), &k.kopplung_id).unwrap().is_empty());

        // Ungültige Kennungen werden abgelehnt.
        assert!(angebot_ablegen(&ordner, "zz", &k.schluessel, "x", "").is_err());
        assert!(angebot_ablegen(&ordner, &k.kopplung_id, "zz", "x", "").is_err());
        assert!(kopplung_aufraeumen(&ordner, "zz").is_err());

        std::fs::remove_dir_all(&basis).ok();
    }

    /// Zahlen an Antrag 3000 (D5-7): Datei liegt unter dem Namen, den
    /// Antrag 3000 erwartet, und lässt sich mit dem Schlüssel öffnen.
    /// Alles andere wird abgelehnt; ein fehlender Ordner wird nie angelegt.
    #[test]
    fn zahlen_an_antrag() {
        let basis = testordner("zahlen");
        let antrag = basis.join("postfach");
        let k = uebergabe::kopplung_erzeugen();
        let kid = uebergabe::hex(&k.id);
        let key = uebergabe::hex(k.schluessel.as_ref());
        let zahlen = |pid: &str| {
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 1, "projekt_id": pid,
                "vorstellungen": { "anzahl": 2 }, "dateien": [] })
            .to_string()
        };

        // Ordner fehlt: klare Meldung, nichts angelegt.
        assert!(zahlen_ablegen(&antrag, &kid, &key, &zahlen("proj-1")).unwrap_err().contains("nicht eingerichtet"));
        assert!(!antrag.exists(), "fremder Ordner wird nie angelegt");

        std::fs::create_dir_all(&antrag).unwrap();
        let name = zahlen_ablegen(&antrag, &kid, &key, &zahlen("proj-1")).unwrap();
        assert_eq!(name, uebergabe::nachricht_dateiname(&k.id, &uebergabe::teil_aus_projekt_id("proj-1")).unwrap());
        let bytes = uebergabe::postfach_lesen(&antrag, &name).unwrap();
        assert_eq!(uebergabe::post_kopplung_id(&bytes).unwrap(), k.id);
        let (m, dateien) = uebergabe::post_auspacken(&bytes, &k.schluessel).unwrap();
        assert_eq!(m, zahlen("proj-1"));
        assert!(dateien.is_empty());
        // Projekt-Kennung mit Sonderzeichen: gültiger Dateiname (wie Antrag 3000 ihn sucht).
        let n2 = zahlen_ablegen(&antrag, &kid, &key, &zahlen("Projekt ä/1")).unwrap();
        assert_eq!(n2, uebergabe::nachricht_dateiname(&k.id, &uebergabe::teil_aus_projekt_id("Projekt ä/1")).unwrap());
        // Neue Zahlen ersetzen die noch nicht abgeholte Datei desselben Projekts.
        zahlen_ablegen(&antrag, &kid, &key, &zahlen("proj-1")).unwrap();
        assert_eq!(namen(&antrag).len(), 2);

        // Abgelehnt: anderes Format, andere Version, Dateien, fremde Felder,
        // fehlende/leere Projekt-Kennung, ungültige Kopplung.
        let falsch = [
            serde_json::json!({ "format": "dispo3000-honorare", "version": 1, "projekt_id": "p", "dateien": [] }),
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 2, "projekt_id": "p", "dateien": [] }),
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 1, "projekt_id": "p", "dateien": [{ "groesse": 2 }] }),
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 1, "projekt_id": "p" }),
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 1, "projekt_id": "p", "dateien": [], "honorare": [] }),
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 1, "dateien": [] }),
            serde_json::json!({ "format": "dispo3000-zahlen", "version": 1, "projekt_id": "", "dateien": [] }),
        ];
        for f in falsch {
            assert!(zahlen_ablegen(&antrag, &kid, &key, &f.to_string()).is_err(), "abgelehnt: {f}");
        }
        assert!(zahlen_ablegen(&antrag, &kid, &key, "kein json").is_err());
        assert!(zahlen_ablegen(&antrag, "zz", &key, &zahlen("p")).is_err());
        assert!(zahlen_ablegen(&antrag, &kid, "zz", &zahlen("p")).is_err());
        assert_eq!(namen(&antrag).len(), 2, "nichts Abgelehntes geschrieben");

        std::fs::remove_dir_all(&basis).ok();
    }

    /// K2: Code fürs Dazuholen von Antrag 3000 – nur genau dieses Format,
    /// nie mit privatem Schlüssel oder fremden Feldern, ersetzt den alten Code.
    #[test]
    fn konto_code_an_antrag() {
        let basis = testordner("konto");
        let antrag = basis.join("postfach");
        let k = uebergabe::kopplung_erzeugen();
        let kid = uebergabe::hex(&k.id);
        let key = uebergabe::hex(k.schluessel.as_ref());
        let gut = || serde_json::json!({ "format": "konto-programm-code", "version": 1, "fuer_app": "antrag",
            "von_app": "dispo", "token": "ABCDEF234567", "ablauf": "2026-12-22 18:00:00",
            "service_ca_pem": "-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n",
            "server": "https://sync.antrag3000.de", "adresse": "team.antrag3000.de:8443", "konto_kennung": "K1",
            "team_name": "Freie Bühne", "geraet_name": "Laptop Büro", "erstellt_am": "2026-12-21T18:00:00Z", "dateien": [] });

        let ablegen = |m: &str| konto_code_ablegen(&antrag, "antrag", ANTRAG_FEHLT, &kid, &key, m);
        assert!(ablegen(&gut().to_string()).unwrap_err().contains("nicht eingerichtet"));
        assert!(!antrag.exists(), "fremder Ordner wird nie angelegt");
        std::fs::create_dir_all(&antrag).unwrap();
        let name = ablegen(&gut().to_string()).unwrap();
        assert_eq!(name, uebergabe::nachricht_dateiname(&k.id, "konto").unwrap());
        let (m, _) = uebergabe::post_auspacken(&uebergabe::postfach_lesen(&antrag, &name).unwrap(), &k.schluessel).unwrap();
        assert_eq!(m, gut().to_string());
        ablegen(&gut().to_string()).unwrap();
        assert_eq!(namen(&antrag).len(), 1, "neuer Code ersetzt den alten");

        let mit = |feld: &str, wert: serde_json::Value| {
            let mut v = gut();
            v[feld] = wert;
            v.to_string()
        };
        let falsch = [
            mit("fuer_app", "papierkram".into()),
            mit("von_app", "antrag".into()),
            mit("version", 2.into()),
            mit("token", "abc/../x".into()),
            mit("token", "".into()),
            mit("ausweis_pem", "-----BEGIN PRIVATE KEY-----".into()),
            mit("team_schluessel", "00".into()),
            mit("team_name", "-----BEGIN PRIVATE KEY-----".into()),
            mit("dateien", serde_json::json!([{ "groesse": 1 }])),
        ];
        for f in falsch {
            assert!(ablegen(&f).is_err(), "abgelehnt: {f}");
        }
        assert_eq!(namen(&antrag).len(), 1, "nichts Abgelehntes geschrieben");

        // Brainstorm: eigener Ordner, nur mit fuer_app „brainstorm“ – ein
        // Code für Antrag geht nie dorthin und umgekehrt.
        let bs = basis.join("bs-postfach");
        let fuer_bs = mit("fuer_app", "brainstorm".into());
        assert!(konto_code_ablegen(&bs, "brainstorm", BRAINSTORM_FEHLT, &kid, &key, &fuer_bs).unwrap_err().contains("Brainstorm"));
        std::fs::create_dir_all(&bs).unwrap();
        assert!(konto_code_ablegen(&bs, "brainstorm", BRAINSTORM_FEHLT, &kid, &key, &gut().to_string()).is_err());
        assert!(ablegen(&fuer_bs).is_err());
        konto_code_ablegen(&bs, "brainstorm", BRAINSTORM_FEHLT, &kid, &key, &fuer_bs).unwrap();
        assert_eq!(namen(&bs).len(), 1);
        // Nachsehen und wegnehmen: nur der Code dieser Kopplung.
        let fremd = uebergabe::hex(&uebergabe::kopplung_erzeugen().id);
        assert!(konto_code_liegt(&bs, &kid).unwrap());
        assert!(!konto_code_liegt(&bs, &fremd).unwrap());
        konto_code_entfernen(&bs, &fremd).unwrap();
        assert!(konto_code_liegt(&bs, &kid).unwrap());
        konto_code_entfernen(&bs, &kid).unwrap();
        konto_code_entfernen(&bs, &kid).unwrap();
        assert!(!konto_code_liegt(&bs, &kid).unwrap());
        assert!(!konto_code_liegt(&basis.join("fehlt"), &kid).unwrap());
        assert!(konto_code_liegt(&bs, "../x").is_err());
        std::fs::remove_dir_all(&basis).ok();
    }

    /// Querprobe für die Papierkram-Sitzung (D5-10, Bauplan §4.3): verpackt
    /// die Beispiel-Honorare (erfundene Daten aus tests/papierkramBruecke-test.mjs)
    /// so, wie sie ab D5-12 im Postfach von Papierkram liegen werden.
    /// Kopplungs-ID und Schlüssel sind NUR für diese Probe (feste Werte, damit
    /// Papierkram sie in seinem Test einsetzen kann) und stehen daneben in
    /// dispo-honorare-beispiel.schluessel.txt. Läuft nur auf Wunsch:
    ///   DISPO_BEISPIEL_ORDNER=<Ordner> cargo test honorare_beispiel -- --ignored
    #[test]
    #[ignore]
    fn honorare_beispiel() {
        const PROBE_ID: &str = "d15b0d15b0d15b0d15b0d15b0d15b0d1";
        const PROBE_SCHLUESSEL: &str = "5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e";
        let ordner = PathBuf::from(std::env::var_os("DISPO_BEISPIEL_ORDNER").expect("DISPO_BEISPIEL_ORDNER setzen"));
        let id = uebergabe::id_aus_hex(PROBE_ID).unwrap();
        let key = uebergabe::schluessel_aus_hex(PROBE_SCHLUESSEL).unwrap();
        let mut notiz = format!(
            "Postfach-Probe Dispo 3000 -> Papierkram 3000 (D5-10), NUR erfundene Daten.\n\
             kopplung_id = {PROBE_ID}\nschluessel  = {PROBE_SCHLUESSEL}\n\n"
        );
        for (json, unterordner) in [("dispo-honorare-beispiel.json", "fassung-1"), ("dispo-honorare-beispiel-2.json", "fassung-2")] {
            let manifest = std::fs::read_to_string(ordner.join(json)).expect("erst den JS-Test mit DISPO_BEISPIEL_ORDNER laufen lassen");
            let ziel = ordner.join("dispo-postfach").join(unterordner);
            std::fs::create_dir_all(&ziel).unwrap();
            let paket = uebergabe::post_verpacken(&id, &key, &manifest, &[]).unwrap();
            let name = uebergabe::nachricht_dateiname(&id, "honorare").unwrap();
            uebergabe::postfach_schreiben(&ziel, &name, &paket).unwrap();
            // Gegenprobe: lässt sich mit genau diesem Schlüssel wieder öffnen.
            let bytes = uebergabe::postfach_lesen(&ziel, &name).unwrap();
            assert_eq!(uebergabe::post_kopplung_id(&bytes).unwrap(), id);
            let (m, dateien) = uebergabe::post_auspacken(&bytes, &key).unwrap();
            assert_eq!(m, manifest);
            assert!(dateien.is_empty());
            notiz.push_str(&format!("{unterordner}: dispo-postfach/{unterordner}/{name} (Inhalt = {json})\n"));
        }
        std::fs::write(ordner.join("dispo-honorare-beispiel.schluessel.txt"), notiz).unwrap();
    }
}
