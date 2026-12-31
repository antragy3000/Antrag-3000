//! Ein weiteres Programm auf einem Computer, der das Team NICHT gegründet hat:
//! Anfrage und Zustimmung (CLAUDE.md Grundprinzip 5, Entscheidung B1).
//!
//! WARUM: Wer das Team gegründet hat, darf Programme sofort dazuholen. Alle
//! anderen brauchen seine Zustimmung. Computer 2 fragt an, der Gründer-Computer
//! stimmt zu oder lehnt ab, danach holt sich Computer 2 wie gewohnt seinen
//! Einmal-Code (POST /api/programm-code).
//!
//! Regeln:
//!   - Eine Zustimmung gilt für EIN Programm auf EINEM Computer, einmal und
//!     sieben Tage. Gründer-Rechte gehen damit nie mit.
//!   - Verbraucht wird sie erst beim EINLÖSEN des Codes (/api/enroll). Läuft der
//!     Code nach 24 Stunden ab, holt Computer 2 einfach einen neuen.
//!   - Sperren löscht Anfragen, Zustimmungen und offene Codes des Computers.
//!
//! RÜCKWEG: Alles liegt in einer eigenen Tabelle, bestehende sind unverändert.
//! Ein älterer Server läuft mit der Datenbank weiter und beachtet sie nur nicht.
//! Was in dieser Zeit passiert (Code eingelöst, Programm gesperrt), kann er hier
//! nicht eintragen. Darum prüft GUELTIG das an der Geräteliste selbst nach.
//!
//! Der Server speichert nur: welcher Computer, welches Programm, wann, und wie
//! entschieden wurde. Keine Texte, keine Schlüssel.

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::{sqlite::SqlitePool, SqliteConnection};

use crate::{app_aus, geraet_pruefen, neuer_token, tempo_ok, AppState};

/// So lange gilt eine Zustimmung (ab dem Zustimmen).
pub const GILT_TAGE: i64 = 7;
/// Danach räumt der Server alte Anfragen weg (auch nie beantwortete).
const WEG_NACH_TAGEN: i64 = 30;

/// Seit der Anfrage wurde auf dem Computer kein Programm gesperrt.
const NICHT_GESPERRT: &str = "(SELECT COUNT(*) FROM geraet g WHERE g.nutzer_id = a.nutzer_id AND g.status <> 'aktiv') <= a.gesperrt_zahl";
/// Die Zustimmung ist noch nicht verbraucht: Seitdem kam das Programm nicht dazu.
const UNVERBRAUCHT: &str = "NOT EXISTS (SELECT 1 FROM geraet g WHERE g.nutzer_id = a.nutzer_id AND g.app = a.app AND g.erstellt_am >= a.entschieden_am)";

/// Bedingung für eine gültige Zustimmung (Tabelle heißt in der Abfrage „a“).
fn gueltig() -> String {
    format!("a.zustand = 'zugestimmt' AND a.gilt_bis > datetime('now') AND {UNVERBRAUCHT} AND {NICHT_GESPERRT}")
}

fn db_fehler(_: sqlx::Error) -> StatusCode {
    StatusCode::INTERNAL_SERVER_ERROR
}

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS programm_anfrage (
            id TEXT PRIMARY KEY,
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            -- Der Computer, auf dem das Programm dazukommen soll.
            nutzer_id INTEGER NOT NULL REFERENCES nutzer(id),
            app TEXT NOT NULL,
            zustand TEXT NOT NULL DEFAULT 'offen', -- offen | zugestimmt | abgelehnt
            -- Gesperrte Programme dieses Computers zur Zeit der Anfrage. Sind es
            -- später mehr, gilt sie nicht mehr.
            gesperrt_zahl INTEGER NOT NULL DEFAULT 0,
            angefragt_am TEXT NOT NULL DEFAULT (datetime('now')),
            entschieden_am TEXT,
            gilt_bis TEXT,
            UNIQUE (nutzer_id, app)
        )",
    )
    .execute(pool)
    .await?;
    aufraeumen(pool).await
}

async fn aufraeumen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM programm_anfrage WHERE COALESCE(entschieden_am, angefragt_am) < datetime('now', ?)")
        .bind(format!("-{WEG_NACH_TAGEN} days"))
        .execute(pool)
        .await?;
    Ok(())
}

/// Bis wann die Zustimmung für dieses Programm auf diesem Computer gilt.
/// None = keine gültige.
pub async fn zustimmung_bis(pool: &SqlitePool, computer: i64, app: &str) -> Result<Option<String>, StatusCode> {
    sqlx::query_scalar(&format!(
        "SELECT a.gilt_bis FROM programm_anfrage a WHERE a.nutzer_id = ? AND a.app = ? AND {}",
        gueltig()
    ))
    .bind(computer)
    .bind(app)
    .fetch_optional(pool)
    .await
    .map_err(db_fehler)
}

/// Zustimmung verbrauchen (beim Einlösen, in derselben Transaktion wie das
/// Anlegen des Geräts). false = es gab keine gültige mehr.
pub async fn verbrauchen(conn: &mut SqliteConnection, computer: i64, app: &str) -> Result<bool, StatusCode> {
    let res = sqlx::query(&format!(
        "DELETE FROM programm_anfrage WHERE id IN
         (SELECT a.id FROM programm_anfrage a WHERE a.nutzer_id = ? AND a.app = ? AND {})",
        gueltig()
    ))
    .bind(computer)
    .bind(app)
    .execute(conn)
    .await
    .map_err(db_fehler)?;
    Ok(res.rows_affected() > 0)
}

/// Ein Programm eines Computers wird gesperrt: Anfragen, Zustimmungen und offene
/// Codes DIESES Computers löschen. Entsperren holt nichts davon zurück.
pub async fn beim_sperren(conn: &mut SqliteConnection, geraet_id: i64) -> Result<(), StatusCode> {
    for sql in [
        "DELETE FROM programm_anfrage WHERE nutzer_id = (SELECT nutzer_id FROM geraet WHERE id = ?)",
        "DELETE FROM einladung WHERE benutzt = 0 AND nutzer_id = (SELECT nutzer_id FROM geraet WHERE id = ?)",
    ] {
        sqlx::query(sql).bind(geraet_id).execute(&mut *conn).await.map_err(db_fehler)?;
    }
    Ok(())
}

/// Der Computer des fragenden Programms. Legt nie ein Gerät an.
struct Fragender {
    konto_id: i64,
    geraet_id: i64,
    app: String,
    computer: i64,
    gruender: bool,
}

async fn fragender(st: &AppState, headers: &HeaderMap) -> Result<Fragender, StatusCode> {
    let (konto_id, geraet_id, app) = geraet_pruefen(&st.pool, headers, false).await?;
    let (computer, eig): (i64, i64) =
        sqlx::query_as("SELECT n.id, n.ist_eigentuemer FROM geraet g JOIN nutzer n ON n.id = g.nutzer_id WHERE g.id = ?")
            .bind(geraet_id)
            .fetch_one(&st.pool)
            .await
            .map_err(db_fehler)?;
    Ok(Fragender { konto_id, geraet_id, app, computer, gruender: eig != 0 })
}

/// Eine Anfrage DIESES Computers.
#[derive(Serialize, Debug)]
pub struct EigeneAnfrage {
    pub id: String,
    pub app: String,
    /// offen | zugestimmt | abgelehnt | abgelaufen
    pub zustand: String,
    pub angefragt_am: String,
    pub gilt_bis: Option<String>,
}

/// Eine offene Anfrage aus dem Team (nur für den Gründer-Computer).
#[derive(Serialize, Debug)]
pub struct TeamAnfrage {
    pub id: String,
    pub app: String,
    /// Name des Computers, wie er im Team steht.
    pub computer: String,
    pub angefragt_am: String,
}

#[derive(Serialize, Debug)]
pub struct Anfragen {
    pub eigene: Vec<EigeneAnfrage>,
    pub team: Vec<TeamAnfrage>,
}

async fn eigene_lesen(pool: &SqlitePool, computer: i64) -> Result<Vec<EigeneAnfrage>, StatusCode> {
    let zeilen = sqlx::query_as::<_, (String, String, String, String, Option<String>)>(&format!(
        "SELECT a.id, a.app,
                CASE WHEN a.zustand = 'zugestimmt' AND a.gilt_bis <= datetime('now') THEN 'abgelaufen' ELSE a.zustand END,
                a.angefragt_am, a.gilt_bis
         FROM programm_anfrage a
         WHERE a.nutzer_id = ? AND {NICHT_GESPERRT}
           AND (a.zustand <> 'zugestimmt' OR {UNVERBRAUCHT})
           AND COALESCE(a.entschieden_am, a.angefragt_am) >= datetime('now', ?)
         ORDER BY a.app"
    ))
    .bind(computer)
    .bind(format!("-{WEG_NACH_TAGEN} days"))
    .fetch_all(pool)
    .await
    .map_err(db_fehler)?;
    Ok(zeilen
        .into_iter()
        .map(|(id, app, zustand, angefragt_am, gilt_bis)| EigeneAnfrage { id, app, zustand, angefragt_am, gilt_bis })
        .collect())
}

/// Eigene Anfragen, beim Gründer-Computer dazu die offenen aus dem Team
/// (GET /api/programm-anfragen, nur über mTLS, jedes Programm). Ohne Ausweis
/// 401, bevor etwas gelesen oder geschrieben wird.
pub async fn lesen(State(st): State<AppState>, headers: HeaderMap) -> Result<Json<Anfragen>, StatusCode> {
    let f = fragender(&st, &headers).await?;
    let eigene = eigene_lesen(&st.pool, f.computer).await?;
    let team = if f.gruender {
        sqlx::query_as::<_, (String, String, String, String)>(&format!(
            "SELECT a.id, a.app, COALESCE(n.anzeigename, ''), a.angefragt_am
             FROM programm_anfrage a JOIN nutzer n ON n.id = a.nutzer_id
             WHERE a.konto_id = ? AND a.zustand = 'offen' AND {NICHT_GESPERRT}
               AND a.angefragt_am >= datetime('now', ?)
             ORDER BY a.angefragt_am, a.id"
        ))
        .bind(f.konto_id)
        .bind(format!("-{WEG_NACH_TAGEN} days"))
        .fetch_all(&st.pool)
        .await
        .map_err(db_fehler)?
        .into_iter()
        .map(|(id, app, computer, angefragt_am)| TeamAnfrage { id, app, computer, angefragt_am })
        .collect()
    } else {
        Vec::new()
    };
    Ok(Json(Anfragen { eigene, team }))
}

#[derive(Deserialize)]
pub struct StellenBody {
    pub app: String,
}

/// Zustimmung anfragen (POST /api/programm-anfragen). Läuft schon eine Anfrage
/// oder gilt eine Zustimmung, kommt diese unverändert zurück.
/// Antworten: 400 unbekanntes/eigenes Programm oder Gründer-Computer (braucht
/// keine Zustimmung), 409 schon verbunden, 429 zu schnell.
pub async fn stellen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<StellenBody>,
) -> Result<Json<EigeneAnfrage>, StatusCode> {
    let f = fragender(&st, &headers).await?;
    let app = app_aus(Some(&body.app))?;
    if app == f.app || f.gruender || body.app.trim().is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    if !tempo_ok(&st, f.geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let schon_da: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM geraet WHERE nutzer_id = ? AND app = ? AND status = 'aktiv'")
        .bind(f.computer)
        .bind(app)
        .fetch_one(&st.pool)
        .await
        .map_err(db_fehler)?;
    if schon_da > 0 {
        return Err(StatusCode::CONFLICT);
    }
    aufraeumen(&st.pool).await.map_err(db_fehler)?;
    let meine = |liste: Vec<EigeneAnfrage>| liste.into_iter().find(|a| a.app == app);
    if let Some(a) = meine(eigene_lesen(&st.pool, f.computer).await?) {
        if a.zustand == "offen" || a.zustand == "zugestimmt" {
            return Ok(Json(a));
        }
    }
    // Neue Kennung: Ein Klick auf eine alte Anfrage trifft nie die neue.
    sqlx::query(
        "INSERT INTO programm_anfrage (id, konto_id, nutzer_id, app, gesperrt_zahl)
         VALUES (?, ?, ?, ?, (SELECT COUNT(*) FROM geraet WHERE nutzer_id = ? AND status <> 'aktiv'))
         ON CONFLICT (nutzer_id, app) DO UPDATE SET
            id = excluded.id, konto_id = excluded.konto_id, zustand = 'offen', gesperrt_zahl = excluded.gesperrt_zahl,
            angefragt_am = datetime('now'), entschieden_am = NULL, gilt_bis = NULL",
    )
    .bind(neuer_token())
    .bind(f.konto_id)
    .bind(f.computer)
    .bind(app)
    .bind(f.computer)
    .execute(&st.pool)
    .await
    .map_err(db_fehler)?;
    meine(eigene_lesen(&st.pool, f.computer).await?).map(Json).ok_or(StatusCode::INTERNAL_SERVER_ERROR)
}

/// Eigene Anfrage zurückziehen (DELETE /api/programm-anfragen/{id}), auch nach
/// der Zustimmung. Ein schon geholter, offener Code gilt dann nicht mehr.
/// 404 = gibt es nicht (mehr) oder gehört einem anderen Computer.
pub async fn zurueckziehen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let f = fragender(&st, &headers).await?;
    if !tempo_ok(&st, f.geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let mut tx = st.pool.begin().await.map_err(db_fehler)?;
    let app: Option<String> = sqlx::query_scalar("DELETE FROM programm_anfrage WHERE id = ? AND nutzer_id = ? RETURNING app")
        .bind(&id)
        .bind(f.computer)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db_fehler)?;
    let Some(app) = app else {
        return Err(StatusCode::NOT_FOUND);
    };
    sqlx::query("DELETE FROM einladung WHERE nutzer_id = ? AND app = ? AND benutzt = 0")
        .bind(f.computer)
        .bind(&app)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    tx.commit().await.map_err(db_fehler)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct EntscheidenBody {
    pub zustimmen: bool,
}

/// Zustimmen oder ablehnen (PUT /api/programm-anfragen/{id}). Nur der
/// Gründer-Computer, nur im eigenen Team, nur solange die Anfrage offen ist.
/// 403 nicht Gründer · 404 zurückgezogen, unbekannt oder durch Sperren
/// hinfällig · 409 schon entschieden.
pub async fn entscheiden(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<EntscheidenBody>,
) -> Result<StatusCode, StatusCode> {
    let f = fragender(&st, &headers).await?;
    if !f.gruender {
        return Err(StatusCode::FORBIDDEN);
    }
    if !tempo_ok(&st, f.geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let res = sqlx::query(&format!(
        "UPDATE programm_anfrage AS a SET entschieden_am = datetime('now'),
                zustand = CASE WHEN ?1 THEN 'zugestimmt' ELSE 'abgelehnt' END,
                gilt_bis = CASE WHEN ?1 THEN datetime('now', ?2) ELSE NULL END
         WHERE a.id = ?3 AND a.konto_id = ?4 AND a.zustand = 'offen' AND {NICHT_GESPERRT}"
    ))
    .bind(body.zustimmen)
    .bind(format!("+{GILT_TAGE} days"))
    .bind(&id)
    .bind(f.konto_id)
    .execute(&st.pool)
    .await
    .map_err(db_fehler)?;
    if res.rows_affected() > 0 {
        return Ok(StatusCode::NO_CONTENT);
    }
    let zustand: Option<String> = sqlx::query_scalar("SELECT zustand FROM programm_anfrage WHERE id = ? AND konto_id = ?")
        .bind(&id)
        .bind(f.konto_id)
        .fetch_optional(&st.pool)
        .await
        .map_err(db_fehler)?;
    Err(match zustand.as_deref() {
        Some("zugestimmt" | "abgelehnt") => StatusCode::CONFLICT,
        _ => StatusCode::NOT_FOUND,
    })
}
