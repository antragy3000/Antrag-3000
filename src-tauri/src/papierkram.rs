// ============================================================
// Übergabe an Papierkram 3000 (Knopf „An Papierkram übergeben“ auf der
// Seite „Belege“ im Abrechnungs-Modus).
//
// WAS: Die Belege und Geldquellen EINES Projekts werden in eine
// verschlüsselte Datei (.a3kuebergabe) gepackt. Papierkram 3000 (die
// Buchhaltungs-App) öffnet sie mit einem Einmal-Code, den wir hier erzeugen
// und nur einmal anzeigen.
//
// WARUM eine Datei statt einer Verbindung: CLAUDE.md Prinzip 1 – sensible
// Daten gehen nie übers Netz. Die Datei gibt der Mensch selbst weiter
// (Stick, Mail an die Kassenwart:in), den Code getrennt davon.
//
// Das Dateiformat (Verschlüsselung, Aufbau) steht NICHT hier, sondern in
// der gemeinsamen Datei papierkram-app/src-tauri/src/uebergabe.rs, die
// Papierkram genauso benutzt. So können beide Seiten nicht auseinander-
// laufen. Diese Datei NICHT hier kopieren oder ändern – Änderungen am
// Format nur dort (Absprache: docs-intern/buchhaltung/Uebergabe-Format.md).
//
// Was hinein kommt (das „Manifest“), baut das Fenster in
// src/lib/uebergabe.js. Rust liest nur die Belegdateien von der Platte,
// trägt ihre echte Größe ein, verpackt und speichert.
// ============================================================

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

use crate::beleg;

// Die gemeinsame Datei aus Papierkram. Davon brauchen wir das Verpacken und
// das Postfach; das Auspacken ist für Papierkram – darum keine Warnungen für
// Unbenutztes. `pub(crate)`: auch dispo.rs (Verbindung zu Dispo 3000) nutzt
// es – so wird die Datei nur EINMAL eingebunden.
#[allow(dead_code)]
#[path = "../../papierkram-app/src-tauri/src/uebergabe.rs"]
pub(crate) mod uebergabe;

/// Eine Datei aus dem Belegordner, die mitkommt. `beleg` ist nur für die
/// Fehlermeldung („Beleg 1.2.1: Datei fehlt“).
#[derive(Deserialize)]
pub struct UebergabeDatei {
    pub name: String,
    pub beleg: String,
}

/// Ergebnis für das Fenster: wohin gespeichert wurde und der Code zum
/// Anzeigen. Der Code wird nirgends gespeichert und nicht protokolliert.
#[derive(Serialize)]
pub struct UebergabeErgebnis {
    pub pfad: String,
    pub code: String,
}

/// Trägt die tatsächlichen Dateigrößen ins Manifest ein (dateien[i].groesse).
/// WARUM: Im Tresor steht die Größe vom Hochladen; zählt aber, was jetzt
/// auf der Platte liegt – danach schneidet Papierkram die Dateien auseinander.
fn groessen_eintragen(manifest: &str, laengen: &[usize]) -> Result<String, String> {
    let mut wert: serde_json::Value =
        serde_json::from_str(manifest).map_err(|_| "Interner Fehler: Beleg-Liste ist kein JSON.".to_string())?;
    let liste = wert
        .get_mut("dateien")
        .and_then(|d| d.as_array_mut())
        .ok_or_else(|| "Interner Fehler: Beleg-Liste ohne „dateien“.".to_string())?;
    if liste.len() != laengen.len() {
        return Err("Interner Fehler: Beleg-Liste und Dateien passen nicht zusammen.".into());
    }
    for (eintrag, l) in liste.iter_mut().zip(laengen) {
        let obj = eintrag
            .as_object_mut()
            .ok_or_else(|| "Interner Fehler: Dateieintrag ist kein Objekt.".to_string())?;
        obj.insert("groesse".into(), serde_json::Value::from(*l as u64));
    }
    serde_json::to_string_pretty(&wert).map_err(|e| format!("Interner Fehler: {e}"))
}

/// Liest alle Belegdateien und trägt ihre echten Größen ins Manifest ein.
/// Fehlt eine Datei, brechen wir ab – lieber gar keine Übergabe als eine halbe.
fn belege_lesen(
    app: &tauri::AppHandle,
    org_ordner: &str,
    projekt: &str,
    manifest: &str,
    dateien: &[UebergabeDatei],
) -> Result<(String, Vec<Vec<u8>>), String> {
    let ordner = beleg::belegordner(app, org_ordner, projekt)?;
    let mut inhalte: Vec<Vec<u8>> = Vec::with_capacity(dateien.len());
    for d in dateien {
        let name = beleg::pruefe_name(&d.name).map_err(|e| format!("{}: {e}", d.beleg))?;
        let bytes = std::fs::read(ordner.join(name)).map_err(|_| {
            format!(
                "{}: Die Datei „{}“ fehlt im Belegordner (oder lässt sich nicht lesen). \
                 Bitte die Datei am Beleg neu hinzufügen oder entfernen.",
                d.beleg, d.name
            )
        })?;
        inhalte.push(bytes);
    }
    let laengen: Vec<usize> = inhalte.iter().map(|b| b.len()).collect();
    Ok((groessen_eintragen(manifest, &laengen)?, inhalte))
}

/// Übergabe bauen und über einen Speichern-Dialog ablegen.
/// Gibt None zurück, wenn der Dialog abgebrochen wurde.
///
/// `async`, WARUM: Lesen großer Belege und die absichtlich teure
/// Schlüssel-Rechnung sollen das Fenster nicht einfrieren, und der
/// Speichern-Dialog darf so warten, ohne den Haupt-Faden zu blockieren.
#[tauri::command]
pub async fn papierkram_uebergeben(
    app: tauri::AppHandle,
    org_ordner: String,
    projekt: String,
    manifest: String,
    dateien: Vec<UebergabeDatei>,
    dateiname: String,
) -> Result<Option<UebergabeErgebnis>, String> {
    // 1. Alle Belegdateien lesen, echte Größen eintragen.
    let (manifest, inhalte) = belege_lesen(&app, &org_ordner, &projekt, &manifest, &dateien)?;

    // 2. Code erzeugen, verschlüsseln (alles im Speicher – im Klartext
    //    landet nichts auf der Platte).
    let code = uebergabe::code_erzeugen();
    let paket = uebergabe::verpacken_mit_code(&manifest, &inhalte, &code)?;
    drop(inhalte);

    // 3. Wohin? Der Mensch wählt (z. B. USB-Stick).
    let ziel = app
        .dialog()
        .file()
        .set_title("Übergabe für Papierkram speichern")
        .set_file_name(&dateiname)
        .add_filter("Übergabe für Papierkram", &["a3kuebergabe"])
        .blocking_save_file();
    let Some(fp) = ziel else { return Ok(None) };
    let pfad = fp.into_path().map_err(|e| format!("Pfad ungültig: {e}"))?;
    std::fs::write(&pfad, &paket).map_err(|e| format!("Die Datei ließ sich nicht speichern: {e}"))?;

    Ok(Some(UebergabeErgebnis { pfad: pfad.to_string_lossy().to_string(), code }))
}

// ============================================================
// Stufe 2: Postfach mit Kopplung (Papierkram auf DEMSELBEN Computer)
//
// WAS: Statt Datei + Code legt Antrag 3000 die Übergabe direkt in einen
// Ordner von Papierkram („Postfach“). Papierkram sieht sie beim nächsten
// Öffnen der App von selbst.
//
// WARUM das sicher ist: Die Datei bleibt verschlüsselt – mit einem
// zufälligen Schlüssel, den nur die beiden Tresore kennen. Ausgetauscht
// wird er EINMAL beim Koppeln: Papierkram legt ein „Angebot“ ins Postfach,
// verschlüsselt mit einem Einmal-Code; den tippt der Mensch hier ein. Es
// geht nichts übers Netz (Prinzip 1) – nur ein Ordner auf der eigenen Platte.
//
// Reihenfolge (damit nie eine Seite einen Schlüssel hat, den die andere
// nicht kennt): annehmen (nur lesen) -> Fenster speichert den Schlüssel im
// Tresor -> bestätigen (Bestätigung ablegen, Angebot löschen).
// ============================================================

/// Höchstens so viele Angebote probieren – jedes kostet wegen der absichtlich
/// teuren Code-Rechnung einen Moment. Normal liegt genau eins da.
const MAX_ANGEBOTE_PRUEFEN: usize = 5;

const PAPIERKRAM_FEHLT: &str = "Papierkram 3000 ist auf diesem Computer nicht eingerichtet \
     (oder wurde noch nie gestartet). Übergib die Belege dann als Datei.";

/// Das Postfach von Papierkram auf diesem Computer – oder None, wenn
/// Papierkram hier noch nie gestartet wurde. Der Ordner liegt im
/// Datenordner von Papierkram (unter Windows: AppData\Roaming\
/// com.antrag3000.papierkram\postfach).
fn postfach_ordner(app: &tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    let pfad = match uebergabe::postfach_test_ordner() {
        Some(p) => p,
        None => {
            let pk = app
                .path()
                .data_dir()
                .map_err(|e| format!("Datenordner nicht ermittelbar: {e}"))?
                .join(uebergabe::PAPIERKRAM_KENNUNG);
            if !pk.is_dir() {
                return Ok(None);
            }
            pk.join(uebergabe::POSTFACH_ORDNER)
        }
    };
    std::fs::create_dir_all(&pfad).map_err(|e| format!("Das Postfach von Papierkram ließ sich nicht anlegen: {e}"))?;
    Ok(Some(pfad))
}

fn postfach_pflicht(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    postfach_ordner(app)?.ok_or_else(|| PAPIERKRAM_FEHLT.to_string())
}

/// Gibt es Papierkram (und damit ein Postfach) auf diesem Computer?
#[tauri::command]
pub fn papierkram_postfach_da(app: tauri::AppHandle) -> bool {
    matches!(postfach_ordner(&app), Ok(Some(_)))
}

/// Was beim Annehmen herauskommt. Der Schlüssel geht ans Fenster, damit es
/// ihn im Tresor speichert – sonst nirgendwohin.
#[derive(Serialize, Debug)]
pub struct KopplungAngenommen {
    pub kopplung_id: String,
    pub schluessel: String,
    /// Name der Buchhaltung in Papierkram (nur zur Anzeige).
    pub buchhaltung: String,
}

/// Inhalt eines geöffneten Angebots prüfen. `id` = Kennung aus dem Dateinamen.
fn angebot_lesen(json: &str, id: &[u8; uebergabe::KOPPLUNG_ID_LAENGE]) -> Result<KopplungAngenommen, String> {
    let kaputt = || "Das Kopplungs-Angebot von Papierkram ist fehlerhaft aufgebaut.".to_string();
    let v: serde_json::Value = serde_json::from_str(json).map_err(|_| kaputt())?;
    if v["format"] != "antrag3000-kopplung" {
        return Err(kaputt());
    }
    match v["version"].as_u64() {
        Some(1) => {}
        Some(n) if n > 1 => {
            return Err("Dieses Kopplungs-Angebot stammt aus einer neueren Papierkram-Version. Bitte aktualisiere Antrag 3000.".into())
        }
        _ => return Err(kaputt()),
    }
    let kid = v["kopplung_id"].as_str().ok_or_else(kaputt)?;
    if uebergabe::id_aus_hex(kid)? != *id {
        return Err(kaputt());
    }
    let schluessel = v["schluessel"].as_str().ok_or_else(kaputt)?;
    uebergabe::schluessel_aus_hex(schluessel)?;
    Ok(KopplungAngenommen {
        kopplung_id: uebergabe::hex(id),
        schluessel: schluessel.to_string(),
        buchhaltung: v["buchhaltung"].as_str().unwrap_or("").chars().take(200).collect(),
    })
}

/// Sucht im Postfach das Angebot, das zu diesem Code passt (nur lesen).
fn angebot_suchen(ordner: &std::path::Path, code: &str) -> Result<KopplungAngenommen, String> {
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
        return Err("Papierkram hat gerade kein Kopplungs-Angebot bereitgelegt. Klicke in Papierkram \
                    unter „Übergaben“ auf „Mit Antrag 3000 koppeln“ – dort erscheint der Code."
            .into());
    }
    for (name, id) in angebote {
        let Ok(bytes) = uebergabe::postfach_lesen(ordner, &name) else { continue };
        let Ok(json) = uebergabe::angebot_auspacken(&bytes, code) else { continue };
        return angebot_lesen(&json, &id);
    }
    Err("Der Code passt nicht. Bitte noch einmal genau abtippen – oder in Papierkram \
         „Neuen Code anzeigen“ wählen."
        .into())
}

/// Koppeln, Schritt 1: Angebot mit dem Code öffnen. Legt noch NICHTS ab.
/// `async`: die Code-Rechnung dauert absichtlich etwas.
#[tauri::command]
pub async fn papierkram_kopplung_annehmen(app: tauri::AppHandle, code: String) -> Result<KopplungAngenommen, String> {
    angebot_suchen(&postfach_pflicht(&app)?, &code)
}

/// Bestätigung („Kopplung angenommen“) ablegen und das Angebot löschen.
fn bestaetigung_ablegen(
    ordner: &std::path::Path,
    kopplung_id: &str,
    schluessel: &str,
    organisation: &serde_json::Value,
    app_version: &str,
    jetzt: &str,
) -> Result<(), String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let text = |v: &serde_json::Value| v.as_str().unwrap_or("").chars().take(200).collect::<String>();
    let manifest = serde_json::json!({
        "format": "antrag3000-kopplung-ok",
        "version": 1,
        "kopplung_id": uebergabe::hex(&id),
        "organisation": { "id": text(&organisation["id"]), "name": text(&organisation["name"]) },
        "app": { "name": "Antrag 3000", "version": app_version.chars().take(40).collect::<String>() },
        "erstellt_am": jetzt.chars().take(40).collect::<String>(),
        "dateien": [],
    })
    .to_string();
    let paket = uebergabe::post_verpacken(&id, &key, &manifest, &[])?;
    uebergabe::postfach_schreiben(ordner, &uebergabe::nachricht_dateiname(&id, uebergabe::TEIL_OK)?, &paket)?;
    // Das Angebot ist verbraucht. Klappt das Löschen nicht, ist das harmlos:
    // Papierkram räumt es nach der Bestätigung selbst weg.
    let _ = uebergabe::postfach_entfernen(ordner, &uebergabe::angebot_dateiname(&id));
    Ok(())
}

/// Koppeln, Schritt 2 – erst NACHDEM der Schlüssel im Tresor gespeichert ist.
#[tauri::command]
pub fn papierkram_kopplung_bestaetigen(
    app: tauri::AppHandle,
    kopplung_id: String,
    schluessel: String,
    organisation: serde_json::Value,
    app_version: String,
    jetzt: String,
) -> Result<(), String> {
    bestaetigung_ablegen(&postfach_pflicht(&app)?, &kopplung_id, &schluessel, &organisation, &app_version, &jetzt)
}

/// Übergabe verschlüsselt ins Postfach legen. Gleiches Projekt = gleicher
/// Dateiname: Eine neue Übergabe ersetzt eine noch nicht abgeholte.
fn post_ablegen(
    ordner: &std::path::Path,
    kopplung_id: &str,
    schluessel: &str,
    projekt_id: &str,
    manifest: &str,
    inhalte: &[Vec<u8>],
) -> Result<String, String> {
    let id = uebergabe::id_aus_hex(kopplung_id)?;
    let key = uebergabe::schluessel_aus_hex(schluessel)?;
    let paket = uebergabe::post_verpacken(&id, &key, manifest, inhalte)?;
    let name = uebergabe::nachricht_dateiname(&id, &uebergabe::teil_aus_projekt_id(projekt_id))?;
    uebergabe::postfach_schreiben(ordner, &name, &paket)?;
    Ok(name)
}

/// Knopf „In Papierkram ablegen“ (nur wenn gekoppelt).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn papierkram_postfach_senden(
    app: tauri::AppHandle,
    org_ordner: String,
    projekt: String,
    projekt_id: String,
    manifest: String,
    dateien: Vec<UebergabeDatei>,
    kopplung_id: String,
    schluessel: String,
) -> Result<String, String> {
    let ordner = postfach_pflicht(&app)?;
    let (manifest, inhalte) = belege_lesen(&app, &org_ordner, &projekt, &manifest, &dateien)?;
    post_ablegen(&ordner, &kopplung_id, &schluessel, &projekt_id, &manifest, &inhalte)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groessen_werden_ersetzt() {
        let m = r#"{"format":"antrag3000-uebergabe","dateien":[{"name":"a.pdf","groesse":1,"typ":"application/pdf"},{"name":"b.png","groesse":0,"typ":"image/png"}]}"#;
        let neu = groessen_eintragen(m, &[1234, 5]).unwrap();
        let v: serde_json::Value = serde_json::from_str(&neu).unwrap();
        assert_eq!(v["dateien"][0]["groesse"], 1234);
        assert_eq!(v["dateien"][1]["groesse"], 5);
        assert_eq!(v["dateien"][0]["name"], "a.pdf");
        assert_eq!(v["format"], "antrag3000-uebergabe");
    }

    #[test]
    fn groessen_falsche_anzahl() {
        let m = r#"{"dateien":[{"groesse":1}]}"#;
        assert!(groessen_eintragen(m, &[]).is_err());
        assert!(groessen_eintragen("{}", &[]).is_err());
        assert!(groessen_eintragen("kaputt", &[]).is_err());
        assert!(groessen_eintragen(r#"{"dateien":[]}"#, &[]).is_ok());
    }

    /// Das gemeinsame Modul funktioniert auch hier eingebunden:
    /// verpacken in Antrag 3000, auspacken wie Papierkram.
    #[test]
    fn gemeinsames_format_hin_und_zurueck() {
        let m = groessen_eintragen(r#"{"dateien":[{"name":"x.pdf","groesse":0}]}"#, &[3]).unwrap();
        let code = uebergabe::code_erzeugen();
        let paket = uebergabe::verpacken_mit_code(&m, &[b"abc".to_vec()], &code).unwrap();
        let (m2, d) = uebergabe::auspacken_mit_code(&paket, &code).unwrap();
        assert_eq!(m2, m);
        assert_eq!(d, vec![b"abc".to_vec()]);
    }

    /// Leerer Ordner nur für diesen Test (wird am Ende entfernt).
    fn testordner(name: &str) -> PathBuf {
        let z = uebergabe::kopplung_erzeugen().id; // nur als Zufallsname
        let p = std::env::temp_dir().join(format!("a3k-postfach-{name}-{}", uebergabe::hex(&z[..6])));
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    /// Legt ein Angebot ab – so, wie Papierkram es tut (postfach.rs dort).
    fn angebot_wie_papierkram(ordner: &std::path::Path) -> (uebergabe::Kopplung, String) {
        let k = uebergabe::kopplung_erzeugen();
        let code = uebergabe::code_erzeugen();
        let json = serde_json::json!({
            "format": "antrag3000-kopplung", "version": 1,
            "kopplung_id": uebergabe::hex(&k.id), "schluessel": uebergabe::hex(k.schluessel.as_ref()),
            "buchhaltung": "Testverein e. V.", "erstellt_am": "2026-11-23T10:00:00.000Z",
        })
        .to_string();
        let bytes = uebergabe::angebot_verpacken(&json, &code).unwrap();
        uebergabe::postfach_schreiben(ordner, &uebergabe::angebot_dateiname(&k.id), &bytes).unwrap();
        (k, code)
    }

    /// Der ganze Weg: Angebot -> annehmen -> bestätigen -> senden -> öffnen.
    #[test]
    fn postfach_kreislauf() {
        let ordner = testordner("kreislauf");
        assert!(angebot_suchen(&ordner, "2345-6789-ABCD").unwrap_err().contains("kein Kopplungs-Angebot"));

        let (k, code) = angebot_wie_papierkram(&ordner);
        assert!(angebot_suchen(&ordner, "kaputt").is_err(), "falsches Format");
        let falsch = if code.starts_with('2') { code.replacen('2', "3", 1) } else { format!("2{}", &code[1..]) };
        assert!(angebot_suchen(&ordner, &falsch).unwrap_err().contains("passt nicht"));

        // Annehmen liest nur – das Angebot bleibt liegen.
        let a = angebot_suchen(&ordner, &code.to_lowercase()).unwrap();
        assert_eq!(a.kopplung_id, uebergabe::hex(&k.id));
        assert_eq!(a.schluessel, uebergabe::hex(k.schluessel.as_ref()));
        assert_eq!(a.buchhaltung, "Testverein e. V.");
        assert!(ordner.join(uebergabe::angebot_dateiname(&k.id)).exists());

        // Bestätigen: Bestätigung liegt da, Angebot ist weg.
        let org = serde_json::json!({ "id": "org-1", "name": "Freie Bühne Nord e. V." });
        bestaetigung_ablegen(&ordner, &a.kopplung_id, &a.schluessel, &org, "0.6.0", "2026-11-23T10:05:00Z").unwrap();
        assert!(!ordner.join(uebergabe::angebot_dateiname(&k.id)).exists());
        let ok_name = uebergabe::nachricht_dateiname(&k.id, uebergabe::TEIL_OK).unwrap();
        let (m, d) = uebergabe::post_auspacken(&uebergabe::postfach_lesen(&ordner, &ok_name).unwrap(), &k.schluessel).unwrap();
        let mv: serde_json::Value = serde_json::from_str(&m).unwrap();
        assert_eq!(mv["format"], "antrag3000-kopplung-ok");
        assert_eq!(mv["kopplung_id"], a.kopplung_id);
        assert_eq!(mv["organisation"]["name"], "Freie Bühne Nord e. V.");
        assert!(d.is_empty());

        // Senden: zweimal dasselbe Projekt = eine Datei (die neuere).
        let m1 = groessen_eintragen(r#"{"dateien":[{"name":"a.pdf","groesse":0}],"n":1}"#, &[3]).unwrap();
        let n1 = post_ablegen(&ordner, &a.kopplung_id, &a.schluessel, "proj-1", &m1, &[b"abc".to_vec()]).unwrap();
        let m2 = groessen_eintragen(r#"{"dateien":[],"n":2}"#, &[]).unwrap();
        let n2 = post_ablegen(&ordner, &a.kopplung_id, &a.schluessel, "proj-1", &m2, &[]).unwrap();
        assert_eq!(n1, n2);
        let posts: Vec<_> = uebergabe::postfach_auflisten(&ordner).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(posts.len(), 2, "Bestätigung + eine Übergabe: {posts:?}");
        let (m, _) = uebergabe::post_auspacken(&uebergabe::postfach_lesen(&ordner, &n2).unwrap(), &k.schluessel).unwrap();
        assert_eq!(m, m2);
        // Mit einem anderen Schlüssel lässt sie sich nicht öffnen.
        let fremd = uebergabe::kopplung_erzeugen();
        assert!(uebergabe::post_auspacken(&uebergabe::postfach_lesen(&ordner, &n2).unwrap(), &fremd.schluessel).is_err());
        // Ungültige Kennungen werden abgelehnt.
        assert!(post_ablegen(&ordner, "zz", &a.schluessel, "p", &m2, &[]).is_err());
        assert!(post_ablegen(&ordner, &a.kopplung_id, "zz", "p", &m2, &[]).is_err());

        std::fs::remove_dir_all(&ordner).ok();
    }

    #[test]
    fn angebot_inhalt_wird_geprueft() {
        let id = [7u8; uebergabe::KOPPLUNG_ID_LAENGE];
        let gut = serde_json::json!({ "format": "antrag3000-kopplung", "version": 1,
            "kopplung_id": uebergabe::hex(&id), "schluessel": "ab".repeat(32), "buchhaltung": "x".repeat(500) });
        assert_eq!(angebot_lesen(&gut.to_string(), &id).unwrap().buchhaltung.chars().count(), 200);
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

    /// Spielt Antrag 3000 gegen ein echtes Papierkram-Postfach (Testkopie):
    /// Angebot mit dem Code annehmen, bestätigen und eine Beispiel-Übergabe
    /// (aus a3k-beispiel.manifest.json, erfundene Daten) ablegen.
    ///   POSTFACH_BEISPIEL_ORDNER=<Postfach> POSTFACH_BEISPIEL_CODE=<Code>
    ///   UEBERGABE_BEISPIEL_ORDNER=<Ordner mit Manifest> cargo test postfach_beispiel -- --ignored
    #[test]
    #[ignore]
    fn postfach_beispiel() {
        let (Ok(fach), Ok(code)) = (std::env::var("POSTFACH_BEISPIEL_ORDNER"), std::env::var("POSTFACH_BEISPIEL_CODE")) else {
            return;
        };
        let fach = PathBuf::from(fach);
        let a = angebot_suchen(&fach, &code).unwrap();
        let org = serde_json::json!({ "id": "org-beispiel", "name": "Freie Bühne Nord e. V. (erfunden)" });
        bestaetigung_ablegen(&fach, &a.kopplung_id, &a.schluessel, &org, "0.6.0", "2026-11-23T12:00:00.000Z").unwrap();
        if let Ok(ordner) = std::env::var("UEBERGABE_BEISPIEL_ORDNER") {
            let manifest = std::fs::read_to_string(PathBuf::from(ordner).join("a3k-beispiel.manifest.json")).unwrap();
            let v: serde_json::Value = serde_json::from_str(&manifest).unwrap();
            let dateien: Vec<Vec<u8>> = v["dateien"]
                .as_array()
                .unwrap()
                .iter()
                .enumerate()
                .map(|(i, d)| format!("%PDF-1.4\n% erfundene Beispieldatei {i}: {}\n%%EOF\n", d["name"]).into_bytes())
                .collect();
            let laengen: Vec<usize> = dateien.iter().map(|d| d.len()).collect();
            let m = groessen_eintragen(&manifest, &laengen).unwrap();
            let pid = v["projekt"]["id"].as_str().unwrap_or("beispiel");
            post_ablegen(&fach, &a.kopplung_id, &a.schluessel, pid, &m, &dateien).unwrap();
        }
    }

    /// Erzeugt die Gegenprobe-Datei mit erfundenen Daten über DENSELBEN Weg
    /// wie der Knopf (Manifest-Größen eintragen + verpacken).
    ///   UEBERGABE_BEISPIEL_ORDNER=<Ordner> cargo test a3k_beispiel -- --ignored
    #[test]
    #[ignore]
    fn a3k_beispiel() {
        let Ok(ordner) = std::env::var("UEBERGABE_BEISPIEL_ORDNER") else { return };
        let ordner = std::path::PathBuf::from(ordner);
        let manifest = std::fs::read_to_string(ordner.join("a3k-beispiel.manifest.json"))
            .expect("a3k-beispiel.manifest.json fehlt (UEBERGABE_BEISPIEL_ORDNER=… npm run uebergabe)");
        let v: serde_json::Value = serde_json::from_str(&manifest).unwrap();
        let mut dateien = Vec::new();
        for (i, d) in v["dateien"].as_array().unwrap().iter().enumerate() {
            let name = d["name"].as_str().unwrap();
            dateien.push(format!("%PDF-1.4\n% erfundene Beispieldatei {i}: {name}\n%%EOF\n").into_bytes());
        }
        let laengen: Vec<usize> = dateien.iter().map(|d| d.len()).collect();
        let m = groessen_eintragen(&manifest, &laengen).unwrap();
        let code = uebergabe::code_erzeugen();
        let paket = uebergabe::verpacken_mit_code(&m, &dateien, &code).unwrap();
        std::fs::write(ordner.join("a3k-beispiel.a3kuebergabe"), &paket).unwrap();
        std::fs::write(ordner.join("a3k-beispiel.code.txt"), format!("{code}\n")).unwrap();
        let (m2, _) = uebergabe::auspacken_mit_code(&paket, &code).unwrap();
        assert_eq!(m2, m);
    }
}
