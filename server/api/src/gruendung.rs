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
//! oder in „performing soft Admin“ (POST /api/admin/gruendungs-code). Dort
//! stehen auch alle Codes mit ihrem Stand (GET) und lassen sich zurückziehen
//! (DELETE …/:kennung). Der Code selbst ist auch dort nicht mehr zu sehen.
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
    // Zurückziehen (31.12.2026): Spalte nachziehen, Fehler = gibt es schon.
    let _ = sqlx::query("ALTER TABLE gruendungs_code ADD COLUMN zurueckgezogen_am TEXT").execute(pool).await;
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

/// Ein Code in der Übersicht der Admin-App. `kennung` ist der Prüfwert: Aus ihm
/// lässt sich der Code (100 Bit Zufall) nicht zurückrechnen. Zeiten in UTC.
#[derive(serde::Serialize, Debug)]
pub struct Eintrag {
    pub kennung: String,
    pub name: String,
    /// offen | benutzt | zurueckgezogen | abgelaufen
    pub stand: String,
    pub erstellt_am: String,
    pub ablauf: String,
    pub benutzt_am: Option<String>,
    pub zurueckgezogen_am: Option<String>,
}

/// Alle Codes, offene zuerst, sonst die neuesten oben. Alte räumt erzeugen() weg.
pub async fn auflisten(pool: &SqlitePool) -> Result<Vec<Eintrag>, sqlx::Error> {
    let zeilen: Vec<(String, String, String, String, Option<String>, Option<String>, String)> = sqlx::query_as(
        "SELECT pruefwert, name, erstellt_am, ablauf, benutzt_am, zurueckgezogen_am,
                CASE WHEN benutzt_am IS NOT NULL THEN 'benutzt'
                     WHEN zurueckgezogen_am IS NOT NULL THEN 'zurueckgezogen'
                     WHEN ablauf <= datetime('now') THEN 'abgelaufen'
                     ELSE 'offen' END AS stand
           FROM gruendungs_code
          ORDER BY stand <> 'offen', erstellt_am DESC, rowid DESC
          LIMIT 500",
    )
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(|(kennung, name, erstellt_am, ablauf, benutzt_am, zurueckgezogen_am, stand)| Eintrag {
            kennung,
            name,
            stand,
            erstellt_am,
            ablauf,
            benutzt_am,
            zurueckgezogen_am,
        })
        .collect())
}

/// Offenen Code zurückziehen. -> false, wenn er nicht (mehr) offen ist.
/// WARUM auch der Ablauf auf jetzt gesetzt wird: So lehnt ihn auch ein älterer
/// Server ab, falls das Update einmal zurückgenommen wird.
pub async fn zurueckziehen(pool: &SqlitePool, kennung: &str) -> Result<bool, sqlx::Error> {
    let n = sqlx::query(
        "UPDATE gruendungs_code SET zurueckgezogen_am = datetime('now'), ablauf = datetime('now')
          WHERE pruefwert = ? AND benutzt_am IS NULL AND zurueckgezogen_am IS NULL AND ablauf > datetime('now')",
    )
    .bind(kennung)
    .execute(pool)
    .await?
    .rows_affected();
    Ok(n == 1)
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
    let stand: Option<(bool, bool)> = sqlx::query_as("SELECT benutzt_am IS NOT NULL, zurueckgezogen_am IS NOT NULL FROM gruendungs_code WHERE pruefwert = ?")
        .bind(&wert)
        .fetch_optional(&mut *tx)
        .await
        .map_err(intern)?;
    Err(match stand {
        None => (StatusCode::UNAUTHORIZED, "Der Gründungs-Code ist ungültig.".into()),
        Some((true, _)) => (StatusCode::CONFLICT, "Der Gründungs-Code wurde schon benutzt.".into()),
        Some((_, true)) => (StatusCode::GONE, "Der Gründungs-Code wurde zurückgezogen.".into()),
        Some(_) => (StatusCode::GONE, "Der Gründungs-Code ist abgelaufen.".into()),
    })
}
