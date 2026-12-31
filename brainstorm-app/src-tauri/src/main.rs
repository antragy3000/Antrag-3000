// ============================================================
// Brainstorm 3000 – Rust-Teil (so klein wie möglich)
// ============================================================
//
// Die Oberfläche (Svelte) erledigt fast alles. Rust macht nur, was das
// Fenster nicht sicher selbst kann: Verschlüsselung, Dateizugriff, PDF und
// (seit B7c) die Anmeldung beim Team-Server. Ins Netz gehen nur team.rs (nur
// nach einem Klick) und aktualisierung.rs (sieht nach einer neuen Version).
//
// Der Tresor ist DERSELBE Code wie in Antrag 3000 (src-tauri/src/tresor.rs),
// Papierkram 3000 und Dispo 3000. WARUM geteilt statt kopiert: Er ist im
// Sicherheits-Audit geprüft; jede Verbesserung dort gilt so automatisch auch
// hier. Jede Organisation ist eine eigene, verschlüsselte Datei unter
// %APPDATA%\com.antrag3000.brainstorm\ – getrennt von den anderen Programmen.

// Unter Windows im fertigen Programm kein schwarzes Konsolenfenster zeigen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Nicht alle Tresor-Funktionen werden hier gebraucht – das ist gewollt,
// darum keine Warnungen dafür.
#[allow(dead_code)]
#[path = "../../../src-tauri/src/tresor.rs"]
mod tresor;

// Bilder: jedes als eigene, verschlüsselte Datei.
mod bilder;
// Sicherung: eine Organisation samt Bildern in eine Datei, und zurück.
mod sicherung;

// PDF (seit B5): DERSELBE Code wie in Papierkram 3000 und Dispo 3000. Die
// Oberfläche beschreibt das Blatt (Überschriften, Tabellen), Rust zeichnet es
// und schreibt die Datei an den Ort, den man im „Speichern unter“-Fenster
// wählt. Nicht jede Funktion dort wird hier gebraucht, darum keine Warnungen.
#[allow(dead_code)]
#[path = "../../../papierkram-app/src-tauri/src/pdf.rs"]
mod pdf;
#[allow(dead_code)]
#[path = "../../../dispo-app/src-tauri/src/ausgabe.rs"]
mod ausgabe;
// Tafel und Moodboard als Bild oder PDF, so wie sie auf dem Bildschirm aussehen.
mod aufnahme;

// Teilen (seit B7a): Projekte verschlossen als Pakete, mit Schlüsseln nur für
// das Projekt. Die Verschlüsselung ist DIESELBE geprüfte Übergabe-Datei wie in
// Papierkram 3000 und Dispo 3000 (unverändert eingebunden). Ins Netz geht das
// nur über ablage.rs. Brainstorm benutzt nicht alles aus der gemeinsamen Datei, darum keine Warnungen.
#[allow(dead_code)]
#[path = "../../../papierkram-app/src-tauri/src/uebergabe.rs"]
mod uebergabe;
#[allow(dead_code)]
mod teilen;
// Kopplung mit Dispo 3000 über Postfach-Ordner auf diesem Computer (seit B6a).
mod postfach;
// Anmeldung beim Team-Server (seit B7c): der einzige Weg ins Netz für Daten.
mod team;
// Ausdrücklich geteilte Projekte verschlossen ablegen und abholen (seit B7d).
mod ablage;
// Schlüsselpaar dieses Computers, für „Bestimmte Geräte“.
mod geraeteschluessel;
// Stehende Leitung zum gleichzeitigen Arbeiten (L2), sendet über ablage.rs.
mod gast;
mod leitung;
// Neue Versionen suchen, laden, installieren.
mod aktualisierung;

fn main() {
    tauri::Builder::default()
        // Nur Rust öffnet damit „Speichern unter“ und „Öffnen“. Das Fenster
        // selbst bekommt kein Recht dafür (capabilities/default.json).
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(tresor::TresorZustand::default())
        .manage(aufnahme::Aufnahme::default())
        .manage(aktualisierung::Geladen::default())
        .manage(leitung::Leitung::default())
        .invoke_handler(tauri::generate_handler![
            tresor::tresor_erstellen,
            tresor::tresor_entsperren,
            tresor::tresor_speichern,
            tresor::tresor_sperren,
            tresor::tresor_liste,
            // Mehrere Organisationen: „dasselbe Passwort“ kontrollieren,
            // eine entfernen (beiseitelegen, nicht löschen).
            tresor::tresor_passwort_pruefen,
            tresor::tresor_passwort_aendern,
            tresor::tresor_entfernen,
            // Passwort vergessen: Tresor-Dateien beiseitelegen, nie löschen.
            tresor::tresor_neu_aufsetzen,
            tresor::tresor_gesperrte_neu_aufsetzen,
            // „Auf diesem Computer merken“: Schlüssel an das Windows-Konto
            // gebunden ablegen (DPAPI), dann öffnet es ohne Passwort.
            tresor::merken_moeglich,
            tresor::merken_liste,
            tresor::merken_anlegen,
            tresor::merken_entsperren,
            tresor::merken_vergessen,
            bilder::bild_ablegen,
            bilder::bild_lesen,
            bilder::bilder_aufraeumen,
            bilder::bilder_da,
            sicherung::sicherung_speichern,
            sicherung::sicherung_alle_speichern,
            sicherung::sicherung_waehlen,
            sicherung::sicherung_lesen,
            sicherung::sicherung_einlesen,
            ausgabe::pdf_speichern,
            aufnahme::aufnahme_machen,
            aufnahme::aufnahme_speichern,
            // Kopplung mit Dispo 3000 (B6a)
            postfach::dispo_da,
            postfach::dispo_kopplung_annehmen,
            postfach::dispo_kopplung_bestaetigen,
            postfach::dispo_leute_lesen,
            // Mit dem Team verbinden (B7c)
            postfach::team_vorschlag_lesen,
            postfach::team_vorschlag_entfernen,
            team::team_schluessel_neu,
            team::team_beitreten,
            team::konto_lesen,
            team::ausweis_erneuern,
            // Geteilte Projekte (B7d)
            postfach::teamschluessel_lesen,
            postfach::teamschluessel_entfernen,
            geraeteschluessel::geraet_neu,
            ablage::geraet_melden,
            ablage::geraete_holen,
            ablage::teilen_schluessel_neu,
            ablage::teilen_schluessel_oeffnen,
            ablage::teilen_team_lesen,
            ablage::teilen_team_festhalten,
            ablage::teilen_liste,
            ablage::teilen_projekt_setzen,
            ablage::teilen_beenden,
            ablage::teilen_stand_senden,
            ablage::teilen_staende_holen,
            ablage::teilen_bilder_liste,
            ablage::teilen_bild_senden,
            ablage::teilen_bild_holen,
            gast::gast_raum_setzen,
            gast::gast_link_setzen,
            gast::gast_links,
            gast::gast_link_sperren,
            gast::gast_leeren,
            leitung::live_verbinden,
            leitung::live_trennen,
            leitung::live_senden,
            aktualisierung::update_suchen,
            aktualisierung::update_laden,
            aktualisierung::update_installieren,
        ])
        .run(tauri::generate_context!())
        .expect("Brainstorm 3000 konnte nicht gestartet werden");
}
