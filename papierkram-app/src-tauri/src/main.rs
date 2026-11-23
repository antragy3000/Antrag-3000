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

// Belege verschluesselt ablegen und lesen (eigener Teil von Papierkram).
mod belege;

// Archivpaket auf einen Datentraeger schreiben (seit P4).
mod archiv;

// Übersicht und Buchungsliste als PDF zeichnen (seit P4c).
mod pdf;

// Übergabe-Datei aus Antrag 3000 öffnen (seit P6). Dieselbe Datei bindet
// Antrag 3000 zum Verpacken ein – darum liegt das Format nur an EINER Stelle.
// Bis "Übergabe öffnen" (S3) gebaut ist, wird sie noch nicht aufgerufen.
#[allow(dead_code)]
mod uebergabe;

fn main() {
    tauri::Builder::default()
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
        ])
        .run(tauri::generate_context!())
        .expect("Papierkram 3000 konnte nicht gestartet werden");
}
