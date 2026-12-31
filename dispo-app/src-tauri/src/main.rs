// ============================================================
// Dispo 3000 – Rust-Teil (so klein wie moeglich)
// ============================================================
//
// Die Oberflaeche (Svelte) erledigt fast alles. Rust macht nur, was das
// Fenster nicht sicher selbst kann: Verschluesselung, Dateizugriff und (seit
// D3) die verschluesselte Verbindung zum Team-Server.
//
// Der Tresor ist DERSELBE Code wie in Antrag 3000 (src-tauri/src/tresor.rs)
// und Papierkram 3000. WARUM geteilt statt kopiert: Er ist im
// Sicherheits-Audit geprueft; jede Verbesserung dort gilt so automatisch
// auch hier. Seine "Organisationen" sind in Dispo die Gruppen, Haeuser oder
// Festival-Teams – jede eine eigene, verschluesselte Datei unter
// %APPDATA%\com.antrag3000.dispo\. Wegen des eigenen App-Namens liegen sie
// getrennt von Antrag 3000 und Papierkram.

// Unter Windows im fertigen Programm kein schwarzes Konsolenfenster zeigen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Nicht alle Tresor-Funktionen werden schon gebraucht (z. B. Passwort
// aendern) – das ist gewollt, darum keine Warnungen dafuer.
#[allow(dead_code)]
#[path = "../../../src-tauri/src/tresor.rs"]
mod tresor;

// Klartext-Gedächtnis des Fensters leeren (gemeinsam mit Antrag 3000).
#[path = "../../../src-tauri/src/formularspeicher.rs"]
mod formularspeicher;

// Sicherung: Kopie der verschluesselten Tresor-Datei speichern und einlesen.
mod sicherung;

// PDF zeichnen: DERSELBE Code wie in Papierkram 3000 (papierkram-app/
// src-tauri/src/pdf.rs). WARUM geteilt: eigene Tabellen mit sauberem
// Zeilenumbruch, eingebettete Schrift fuer Umlaute – schon erprobt.
// ACHTUNG fuer Aenderungen dort: Dispo baut mit. Den Befehl pdf_erzeugen
// (Vorschau in Papierkram) braucht Dispo noch nicht.
#[allow(dead_code)]
#[path = "../../../papierkram-app/src-tauri/src/pdf.rs"]
mod pdf;

// Tages- und Wochendispo als PDF speichern; Spielplan auch als Webseite/CSV.
mod ausgabe;

// Eigenes Logo als Briefkopf auf allen PDF-Blaettern.
mod logo;

// Pläne verschicken (S2): PDF + Mail-Entwurf in einen Ordner legen und mit
// dem Mail-Programm öffnen. Geht NICHT übers Netz – abschicken tut der
// Mensch in seinem Mail-Programm.
mod versand;

// Verbindung zum Team-Server (D3): Team gruenden/beitreten, einladen,
// Ausweis erneuern, Plan (nur Stufe 3) teilen. Die einzigen Netz-Wege
// für Daten aus der Planung (aktualisierung.rs lädt nur neue Versionen).
mod team;

// Die Übergabe-Datei aus Papierkram, UNVERÄNDERT eingebunden (so wie Antrag
// 3000 sie einbindet). Dispo braucht davon nur den Code-Schutz und das
// Verschließen mit einem Schlüssel (für teamschluessel.rs) – der Rest
// (Belege, Postfach) bleibt ungenutzt, darum keine Warnungen dafür.
// ACHTUNG: Nur die Papierkram-Sitzung ändert diese Datei; Dispo baut mit.
#[allow(dead_code)]
#[path = "../../../papierkram-app/src-tauri/src/uebergabe.rs"]
mod uebergabe;

// Team-Schlüssel (D3b): gemeinsam planen, Stufe 2 nur verschlossen auf den
// Server; Einladungen mit Code.
mod teamschluessel;

// Briefkasten (W5): Abendberichte öffnen, die das Handy verschlossen hat.
// W5-1: Schlüsselpaar anlegen, W5-4: Berichte öffnen.
mod briefkasten;

// Postfach (D5-3): mit Antrag 3000 auf DEMSELBEN Computer koppeln –
// verschlüsselte Nachrichten über einen Ordner, nie übers Netz.
mod postfach;

// Benachrichtigungen (Push A1): Meldungen des Betriebssystems zeigen
// (neue Antworten, Erinnerungen). Geht NICHT ins Netz.
mod benachrichtigung;

// Updates: neue Version suchen, laden (Unterschrift geprüft), installieren.
mod aktualisierung;

fn main() {
    tauri::Builder::default()
        // Früher Getipptes, das sich das Fenster im Klartext gemerkt hat, löschen.
        .plugin(formularspeicher::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // Klick auf eine Meldung: Fenster nach vorn, Seite öffnen (Push A2).
            benachrichtigung::klick_einrichten(app.handle());
            // Alte Dateien aus „Verschicken“ und „Anzeigen“ wegräumen (7 Tage, interne sofort).
            versand::beim_start_aufraeumen(app.handle());
            Ok(())
        })
        .manage(tresor::TresorZustand::default())
        .manage(aktualisierung::Geladen::default())
        .invoke_handler(tauri::generate_handler![
            tresor::tresor_status,
            tresor::tresor_erstellen,
            tresor::tresor_entsperren,
            tresor::tresor_speichern,
            tresor::tresor_sperren,
            tresor::tresor_liste,
            // Mehrere Organisationen: "dasselbe Passwort" kontrollieren,
            // eine entfernen (beiseitelegen, nicht loeschen).
            tresor::tresor_passwort_pruefen,
            tresor::tresor_entfernen,
            // Passwort vergessen: Tresor-Dateien beiseitelegen, nie loeschen.
            tresor::tresor_neu_aufsetzen,
            tresor::tresor_gesperrte_neu_aufsetzen,
            // "Auf diesem Computer merken": Schluessel an das Windows-Konto
            // gebunden ablegen (DPAPI), dann oeffnet es ohne Passwort.
            tresor::merken_moeglich,
            tresor::merken_liste,
            tresor::merken_anlegen,
            tresor::merken_entsperren,
            tresor::merken_vergessen,
            sicherung::sicherung_speichern,
            sicherung::sicherung_alle_speichern,
            sicherung::sicherung_waehlen,
            sicherung::sicherung_lesen,
            logo::pdf_mit_logo_speichern,
            ausgabe::text_speichern,
            versand::mail_entwurf_oeffnen,
            versand::ersatzweg_oeffnen,
            versand::mail_programm,
            versand::pdf_anzeigen,
            team::team_gruenden,
            team::einladung_waehlen,
            team::einladung_ziel_waehlen,
            team::einladung_lesen,
            team::einladung_ist_versiegelt,
            team::einladung_entsiegeln,
            teamschluessel::team_schluessel_neu,
            team::einladung_annehmen,
            team::einladung_erstellen,
            team::ausweis_erneuern,
            team::konto_lesen,
            team::programm_code,
            team::programm_anfragen_lesen,
            team::programm_anfrage_stellen,
            team::programm_anfrage_zurueckziehen,
            team::programm_anfrage_entscheiden,
            team::plan_teilen,
            team::plan_abfragen,
            team::plan_holen,
            team::plan_zurueckziehen,
            team::links_abgleichen,
            team::anfragen_abgleichen,
            team::vorschlaege_abgleichen,
            team::meldungen_holen,
            team::buchungen_absagen,
            team::berichte_holen,
            team::berichte_abgeholt,
            briefkasten::briefkasten_neu,
            briefkasten::bericht_oeffnen,
            postfach::antrag_da,
            postfach::kopplung_neu,
            postfach::antrag_angebot_ablegen,
            postfach::antrag_angebot_entfernen,
            postfach::antrag_kopplung_aufraeumen,
            postfach::antrag_post_liste,
            postfach::antrag_post_oeffnen,
            postfach::antrag_post_entfernen,
            postfach::antrag_zahlen_senden,
            postfach::antrag_konto_code_ablegen,
            postfach::brainstorm_konto_code_ablegen,
            postfach::brainstorm_konto_code_liegt,
            postfach::brainstorm_konto_code_entfernen,
            // Kopplung mit Brainstorm 3000 (B6a)
            postfach::brainstorm_da,
            postfach::brainstorm_angebot_ablegen,
            postfach::brainstorm_angebot_entfernen,
            postfach::brainstorm_kopplung_aufraeumen,
            postfach::brainstorm_post_liste,
            postfach::brainstorm_post_oeffnen,
            postfach::brainstorm_post_entfernen,
            postfach::brainstorm_leute_senden,
            postfach::brainstorm_teamschluessel_ablegen,
            benachrichtigung::benachrichtigung_zeigen,
            benachrichtigung::benachrichtigung_erlaubt,
            aktualisierung::update_suchen,
            aktualisierung::update_laden,
            aktualisierung::update_installieren,
        ])
        .run(tauri::generate_context!())
        .expect("Dispo 3000 konnte nicht gestartet werden");
}
