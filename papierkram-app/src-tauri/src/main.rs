// ============================================================
// Papierkram 3000 – Rust-Teil (so klein wie moeglich)
// ============================================================
//
// Die Oberflaeche (Svelte) erledigt fast alles. Rust macht nur, was das
// Fenster nicht sicher selbst kann: Verschluesselung und Dateizugriff.
//
// Der Tresor ist DERSELBE Code wie in Antrag 3000 (src-tauri/src/tresor.rs).
// WARUM geteilt statt kopiert: Er ist im Sicherheits-Audit geprueft; jede
// Verbesserung dort gilt so automatisch auch hier. Seine "Organisationen"
// sind in Papierkram die einzelnen BUCHHALTUNGEN – jede eine eigene,
// verschluesselte Datei unter %APPDATA%\com.antrag3000.papierkram\.
// Wegen des eigenen App-Namens liegen sie getrennt von Antrag 3000.

// Unter Windows im fertigen Programm kein schwarzes Konsolenfenster zeigen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Nicht alle Tresor-Funktionen werden schon gebraucht (z. B. "merken",
// Passwort aendern) – das ist gewollt, darum keine Warnungen dafuer.
#[allow(dead_code)]
#[path = "../../../src-tauri/src/tresor.rs"]
mod tresor;

// Klartext-Gedächtnis des Fensters leeren (gemeinsam mit Antrag 3000).
#[path = "../../../src-tauri/src/formularspeicher.rs"]
mod formularspeicher;

// Belege verschluesselt ablegen und lesen (eigener Teil von Papierkram).
mod belege;

// Archivpaket auf einen Datentraeger schreiben (seit P4).
mod archiv;

// Übersicht und Buchungsliste als PDF zeichnen (seit P4c).
mod pdf;

// Übergabe-Datei aus Antrag 3000 öffnen (seit P6). Dieselbe Datei bindet
// Antrag 3000 zum Verpacken ein – darum liegt das Format nur an EINER Stelle.
// Papierkram braucht davon nur das Auspacken (Verpacken ist für Antrag 3000).
#[allow(dead_code)]
mod uebergabe;
// Postfach für Übergaben aus Antrag 3000 auf demselben Computer (Stufe 2).
mod postfach;

/// Übergabe entschlüsseln. Die Datei-Bytes kommen roh (wie bei den
/// Belegen), der Einmal-Code in der Kopfzeile "code". Zurück geht der
/// entschlüsselte Inhalt in derselben Form wie in der Datei:
/// [4 Byte Länge][Manifest][Datei 1][Datei 2]… – das Fenster (uebergabe.js)
/// schneidet ihn auseinander. Auf die Platte kommt dabei nichts.
#[tauri::command]
fn uebergabe_oeffnen(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(daten) = request.body() else {
        return Err("Die Datei kam nicht an.".into());
    };
    let code = request
        .headers()
        .get("code")
        .and_then(|v| v.to_str().ok())
        .ok_or("Bitte den Code eingeben.")?;
    let (manifest, dateien) = uebergabe::auspacken_mit_code(daten, code)?;
    let gesamt = 4 + manifest.len() + dateien.iter().map(|d| d.len()).sum::<usize>();
    let mut aus = Vec::with_capacity(gesamt);
    aus.extend_from_slice(&(manifest.len() as u32).to_be_bytes());
    aus.extend_from_slice(manifest.as_bytes());
    for d in &dateien {
        aus.extend_from_slice(d);
    }
    Ok(tauri::ipc::Response::new(aus))
}

fn main() {
    tauri::Builder::default()
        // Früher Getipptes, das sich das Fenster im Klartext gemerkt hat, löschen.
        .plugin(formularspeicher::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(tresor::TresorZustand::default())
        .manage(archiv::ArchivZustand::default())
        .invoke_handler(tauri::generate_handler![
            tresor::tresor_status,
            tresor::tresor_erstellen,
            tresor::tresor_entsperren,
            tresor::tresor_speichern,
            tresor::tresor_sperren,
            tresor::tresor_liste,
            // Prueft beim Anlegen einer weiteren Buchhaltung mit "demselben
            // Passwort", dass man sich nicht vertippt hat.
            tresor::tresor_passwort_pruefen,
            // Passwort vergessen (seit P4c): Tresor-Dateien beiseitelegen,
            // nie loeschen. Danach "Archiv einlesen".
            tresor::tresor_neu_aufsetzen,
            tresor::tresor_gesperrte_neu_aufsetzen,
            belege::beleg_schluessel_erzeugen,
            belege::beleg_ablegen,
            belege::beleg_lesen,
            archiv::archiv_ordner_waehlen,
            archiv::archiv_beginnen,
            archiv::archiv_datei,
            archiv::archiv_abschliessen,
            archiv::archiv_lesen,
            pdf::pdf_erzeugen,
            uebergabe_oeffnen,
            postfach::postfach_kopplung_erzeugen,
            postfach::postfach_angebot_ablegen,
            postfach::postfach_angebot_entfernen,
            postfach::postfach_liste,
            postfach::postfach_oeffnen,
            postfach::postfach_entfernen,
        ])
        .run(tauri::generate_context!())
        .expect("Papierkram 3000 konnte nicht gestartet werden");
}
