// Einstiegspunkt des Rust-Kerns. Hier wird beim Start registriert,
// welche Befehle das JS-Frontend aufrufen darf (invoke_handler) und
// welcher Zustand im Speicher verwaltet wird (manage).

mod backup;
mod beleg;
// Verbindung zu Dispo 3000 (Postfach auf demselben Computer), Phase D5.
mod dispo;
mod dokument;
mod excel;
// Klartext-Gedächtnis des Fensters leeren (alle Programme gemeinsam).
mod formularspeicher;
mod katalog;
mod logo;
mod ordner;
// Übergabe an Papierkram 3000 (Abrechnung -> Buchhaltung), seit 0.6.x.
mod papierkram;
mod pdf;
mod sync;
mod tresor;
mod weitergabe;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Früher Getipptes, das sich das Fenster im Klartext gemerkt hat, löschen.
        .plugin(formularspeicher::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // Etappe 5: signiertes Selbstupdate + Neustart nach dem Update.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Zwischenablage (nur SCHREIBEN, siehe capabilities/default.json):
        // Formular-Texte für CryptPad kopieren. Nativ über das Betriebs-
        // system – der Browser-Weg (navigator.clipboard) war im Fenster
        // unzuverlässig. Lesen ist bewusst NICHT erlaubt.
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(tresor::TresorZustand::default())
        .invoke_handler(tauri::generate_handler![
            tresor::tresor_status,
            tresor::tresor_erstellen,
            tresor::tresor_entsperren,
            tresor::tresor_speichern,
            tresor::tresor_sperren,
            tresor::tresor_liste,
            tresor::tresor_passwort_pruefen,
            tresor::tresor_entfernen,
            tresor::tresor_gesperrte_neu_aufsetzen,
            tresor::tresor_neu_aufsetzen,
            tresor::tresor_passwort_aendern,
            tresor::tresor_passwort_neu_setzen,
            tresor::tresor_ueber_merken,
            tresor::merken_moeglich,
            tresor::merken_status,
            tresor::merken_anlegen,
            tresor::merken_entsperren,
            tresor::merken_vergessen,
            tresor::merken_liste,
            ordner::ordner_oeffnen,
            ordner::ordner_umbenennen,
            ordner::org_ordner_anlegen,
            ordner::org_ordner_umbenennen,
            ordner::org_ordner_umziehen,
            ordner::temp_aufraeumen,
            dokument::formular_word_erzeugen,
            dokument::dokument_hochladen,
            dokument::verwendungsnachweis_word,
            dokument::handbuch_oeffnen,
            pdf::verwendungsnachweis_pdf,
            beleg::beleg_datei_hinzufuegen,
            beleg::beleg_datei_oeffnen,
            beleg::beleg_datei_entfernen,
            beleg::beleg_ordner_oeffnen,
            papierkram::papierkram_uebergeben,
            papierkram::papierkram_postfach_da,
            papierkram::papierkram_kopplung_annehmen,
            papierkram::papierkram_kopplung_bestaetigen,
            papierkram::papierkram_postfach_senden,
            dispo::dispo_da,
            dispo::dispo_kopplung_annehmen,
            dispo::dispo_kopplung_bestaetigen,
            dispo::dispo_projekte_senden,
            dispo::dispo_postfach_liste,
            dispo::dispo_postfach_oeffnen,
            dispo::dispo_postfach_entfernen,
            dispo::team_vorschlag_lesen,
            dispo::team_vorschlag_entfernen,
            pdf::antrags_pdf_vorschau,
            pdf::antrags_pdf_speichern,
            sync::zugangspaket_pruefen,
            sync::sync_health,
            sync::sync_get_board,
            sync::sync_put_board,
            sync::sync_delete_board,
            sync::sync_trockenlauf,
            sync::sync_katalog_holen,
            sync::katalog_oeffentlich_holen,
            sync::sync_logo_holen,
            sync::logo_oeffentlich_holen,
            sync::mac_update_pruefen,
            sync::ist_macos,
            logo::logo_herunterladen,
            sync::sync_meldung_senden,
            sync::sync_foerderer_holen,
            sync::sync_foerderer_senden,
            sync::sync_foerderer_loeschen,
            // Gehostetes Modell (Schritt 4): kopiersicheres Enrollment.
            sync::enroll_annehmen,
            sync::ausweis_erneuern,
            sync::ausweis_grace_erneuern,
            sync::einladung_erstellen,
            sync::einladung_lesen,
            sync::mitglieder_holen,
            sync::mitglied_status_setzen,
            sync::team_erstellen,
            sync::team_schluessel_neu,
            sync::team_beitreten,
            sync::konto_lesen,
            excel::kfp_excel_schreiben,
            katalog::katalog_laden,
            katalog::katalog_speichern,
            katalog::katalog_kandidat_lesen,
            katalog::katalog_zuruecksetzen,
            backup::tresor_backup_erstellen,
            backup::tresor_backup_einspielen,
            backup::sicherung_art,
            backup::sicherung_erstellen,
            backup::sicherung_pruefen,
            backup::sicherung_einspielen,
            weitergabe::org_weitergeben,
            weitergabe::weitergabe_pruefen,
            weitergabe::weitergabe_dateien_einspielen
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten der Anwendung");
}
