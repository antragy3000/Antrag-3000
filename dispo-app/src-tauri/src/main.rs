// ============================================================
// Dispo 3000 – Rust-Teil (so klein wie moeglich)
// ============================================================
//
// Die Oberflaeche (Svelte) erledigt fast alles. Rust macht nur, was das
// Fenster nicht sicher selbst kann: Verschluesselung und Dateizugriff.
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

// Nicht alle Tresor-Funktionen werden schon gebraucht (z. B. "merken",
// Passwort aendern) – das ist gewollt, darum keine Warnungen dafuer.
#[allow(dead_code)]
#[path = "../../../src-tauri/src/tresor.rs"]
mod tresor;

fn main() {
    tauri::Builder::default()
        .manage(tresor::TresorZustand::default())
        .invoke_handler(tauri::generate_handler![
            tresor::tresor_status,
            tresor::tresor_erstellen,
            tresor::tresor_entsperren,
            tresor::tresor_speichern,
            tresor::tresor_sperren,
            tresor::tresor_liste,
            // Passwort vergessen: Tresor-Dateien beiseitelegen, nie loeschen.
            tresor::tresor_neu_aufsetzen,
        ])
        .run(tauri::generate_context!())
        .expect("Dispo 3000 konnte nicht gestartet werden");
}
