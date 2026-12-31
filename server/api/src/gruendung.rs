//! Neue Teams nur auf Einladung des Betreibers (Gründungs-Code).
//!
//! WARUM: Jedes Team belegt Platz auf dem Server. Solange es keinen Bezahlweg
//! gibt, entscheidet der Betreiber, wer eines anlegt. Bestehende Teams sind
//! nicht betroffen: Weitere Computer lädt das Team selbst ein (/api/einladung,
//! /api/enroll), Programme kommen mit einem Code aus Dispo dazu
//! (/api/programm-code) – beides ohne Gründungs-Code.
//!
//! WIE: Ein Code gilt für genau EIN neues Team und läuft ab. Der Server
//! speichert nur seinen Prüfwert (SHA-256); angezeigt wird der Code einmal,
//! beim Erzeugen. 100 Bit Zufall: nicht zu erraten; Fehlversuche werden je
//! Adresse trotzdem begrenzt.
//!
//! Erzeugen: `docker compose … exec api /antrag3000-server gruendungs-code "Name"`
//! oder per Admin-Sitzung (POST /api/admin/gruendungs-code).
//! TEAM_GRUENDEN_OFFEN=1 stellt das freie Gründen wieder her (eigene Server).

use axum::http::StatusCode;
use sha2::{Digest, Sha256};
use sqlx::{sqlite::SqlitePool, SqliteConnection};

/// Gültigkeit eines Codes.
pub const TAGE: i64 = 7;
/// Zeichen des Codes (base32, je 5 Bit).
const LAENGE: usize = 20;
/// Fehlversuche je Adresse im Zeitfenster (dispo_oeffentlich.rs: 10 Minuten).
pub const VERSUCHE_MAX: usize = 10;

pub const NUR_EINLADUNG: &str = "Neue Teams sind zurzeit nur auf Einladung möglich. Dafür brauchst du einen Gründungs-Code.";

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS gruendungs_code (
            pruefwert TEXT PRIMARY KEY,
            name TEXT NOT NULL DEFAULT '',
            ablauf TEXT NOT NULL,
            benutzt_am TEXT,
            erstellt_am TEXT NOT NULL DEFAULT (datetime('now'))
        )",
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Darf jeder ein Team gründen? Standard: nein.
pub fn offen() -> bool {
    matches!(std::env::var("TEAM_GRUENDEN_OFFEN").ok().as_deref().map(str::trim), Some("1") | Some("ja") | Some("true"))
}

/// Groß/klein, Leerzeichen und Striche sind egal; 0 und 1 gibt es im Code nicht.
fn glaetten(code: &str) -> String {
    code.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| match c.to_ascii_uppercase() {
            '0' => 'O',
            '1' => 'I',
            c => c,
        })
        .collect()
}

fn pruefwert(code: &str) -> String {
    hex::encode(Sha256::digest(glaetten(code).as_bytes()))
}

/// Neuen Code anlegen. -> (Code zum Weitergeben, Ablauf in UTC)
pub async fn erzeugen(pool: &SqlitePool, name: &str) -> Result<(String, String), sqlx::Error> {
    let roh: String = crate::neuer_token().chars().take(LAENGE).collect();
    let code = roh.as_bytes().chunks(5).map(|t| String::from_utf8_lossy(t)).collect::<Vec<_>>().join("-");
    // Alte Einträge braucht niemand mehr.
    sqlx::query("DELETE FROM gruendungs_code WHERE ablauf < datetime('now', '-90 days')").execute(pool).await?;
    let ablauf: String = sqlx::query_scalar(
        "INSERT INTO gruendungs_code (pruefwert, name, ablauf) VALUES (?, ?, datetime('now', ?)) RETURNING ablauf",
    )
    .bind(pruefwert(&code))
    .bind(name)
    .bind(format!("+{TAGE} days"))
    .fetch_one(pool)
    .await?;
    Ok((code, ablauf))
}

/// Code verbrauchen. Läuft in derselben Transaktion wie das Anlegen des Teams:
/// Scheitert das, bleibt der Code gültig. Zwei gleichzeitige Versuche: einer gewinnt.
pub async fn einloesen(tx: &mut SqliteConnection, code: &str) -> Result<(), (StatusCode, String)> {
    let intern = |_| (StatusCode::INTERNAL_SERVER_ERROR, String::new());
    let wert = pruefwert(code);
    let geklappt = sqlx::query(
        "UPDATE gruendungs_code SET benutzt_am = datetime('now') WHERE pruefwert = ? AND benutzt_am IS NULL AND ablauf > datetime('now')",
    )
    .bind(&wert)
    .execute(&mut *tx)
    .await
    .map_err(intern)?
    .rows_affected();
    if geklappt == 1 {
        return Ok(());
    }
    let benutzt: Option<bool> = sqlx::query_scalar("SELECT benutzt_am IS NOT NULL FROM gruendungs_code WHERE pruefwert = ?")
        .bind(&wert)
        .fetch_optional(&mut *tx)
        .await
        .map_err(intern)?;
    Err(match benutzt {
        None => (StatusCode::UNAUTHORIZED, "Der Gründungs-Code ist ungültig.".into()),
        Some(true) => (StatusCode::CONFLICT, "Der Gründungs-Code wurde schon benutzt.".into()),
        Some(false) => (StatusCode::GONE, "Der Gründungs-Code ist abgelaufen.".into()),
    })
}
