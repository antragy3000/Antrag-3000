//! Dispo 3000 – Verfügbarkeit anfragen und melden (Web-App W4a).
//!
//! WAS: Die Planenden fragen für einen Zeitraum an („Bitte bis 15.12. für
//! Januar eintragen“). Mitwirkende antworten auf ihrer Handy-Seite je Tag
//! (oder je Halbtag: Vormittag bis 14 Uhr / ab 14 Uhr) mit „kann“, „kann
//! nicht“ oder „vielleicht“. Dispo holt die Antworten ab und zeigt sie im
//! Eingang; erst dort werden sie in den Plan übernommen (W4b).
//!
//! WAS der Server dafür speichert (Datenstufe 3, lesbar):
//!   - je Anfrage: Zeitraum, Frist, ganze Tage/Halbtage, wer gefragt ist
//!     (Personen-Kennungen) und wer Ansprechperson ist (Kennung);
//!   - je Person und Anfrage: ihre Antworten (Tag, Halbtag, kann/kann nicht/
//!     vielleicht) und wann sie zuletzt gespeichert hat.
//! KEIN Freitext, keine Gründe. Wer etwas erklären will, meldet sich direkt
//! bei der Ansprechperson. Die Sperrtermine aus Dispo kommen nie hierher.
//!
//! WARUM einzeln je Anfrage-Kennung (anmelden/entfernen) statt „die ganze
//! Liste ersetzen“: wie bei den Links (dispo_link.rs) – ein anderes Dispo-
//! Gerät des Teams soll nicht still die Anfragen dieses Geräts löschen.
//!
//! WANN Antworten verschwinden:
//!   - Anfrage entfernt (in Dispo beendet)        -> alle Antworten dazu;
//!   - Person nicht mehr in der Anfrage gefragt   -> ihre Antworten;
//!   - Person nicht mehr im geteilten Plan        -> ihre Antworten (dispo.rs);
//!   - Plan zurückgezogen                         -> alle Anfragen + Antworten;
//!   - Zeitraum seit AUFHEBEN_TAGE vorbei         -> beim Start und bei jedem Abgleich (alle Teams).
//! Ein gesperrter Link löscht nichts: Die Antworten gehören der Person, nicht
//! dem Link; mit einem neuen Link sieht sie ihre Antworten wieder.
//!
//! GRABSTEIN (D3b-5a): Eine entfernte (beendete) Anfrage hinterlässt ihre
//! Kennung in `dispo_anfrage_grab`. Meldet ein Dispo-Gerät dieselbe Kennung
//! danach noch einmal an, legt der Server sie NICHT neu an, sondern antwortet
//! „beendet“. WARUM: Planen mehrere Rechner mit, kann einer noch einen alten
//! Stand haben, in dem die Anfrage läuft – ohne Grabstein brächte er eine
//! beendete Anfrage zurück aufs Handy (wie bei den Links, dispo_link.rs).
//! Der Grabstein enthält nur Kennung, Zeitraum-Ende und Zeitpunkt; er wird
//! aufgeräumt wie die Anfragen (AUFHEBEN_TAGE nach Zeitraum-Ende) und beim
//! Zurückziehen des Plans.
//!
//! WER: anmelden/abholen nur Dispo-Geräte des Teams (mTLS über :8443).
//! Antworten schreiben öffentlich über Caddy (POST /mitwirken/antwort), mit
//! dem Seiten-Schlüssel aus dem Link in der Kopfzeile X-Dispo-Link.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::sqlite::SqlitePool;
use std::collections::HashSet;

use crate::dispo::plan_id_ok;
use crate::dispo_oeffentlich::{self as oe, datum_lesen, datum_text, Art, Gefunden};
use crate::{abo_gate_ok, dispo_geraet, tempo_ok, AppState};

/// Höchstens so viele Anfragen je Plan (offene und beendete zusammen).
pub const ANFRAGEN_MAX: i64 = 50;
/// Längster Zeitraum einer Anfrage in Tagen (etwa ein Quartal).
pub const TAGE_MAX: i64 = 92;
/// Höchstens so viele gefragte Personen je Anfrage.
pub const PERSONEN_MAX: usize = 500;
/// Höchstens so viele Einträge in einem Abgleich-Aufruf.
pub const ABGLEICH_MAX: usize = 100;
/// So groß darf eine Antwort vom Handy höchstens sein (Caddy: gleich).
pub const ANTWORT_MAX_BYTES: usize = 16 * 1024;
/// So oft darf EIN Link im Bremsen-Fenster speichern (danach 429).
pub const SPEICHERN_MAX: usize = 30;
/// Beendete Zeiträume räumt der Server nach so vielen Tagen selbst weg.
pub const AUFHEBEN_TAGE: i64 = 60;
/// Höchstens so viele Grabsteine je Plan (die ältesten fallen zuerst weg).
pub const GRAB_MAX: i64 = 500;

/// Die drei möglichen Antworten.
pub const WERTE: [&str; 3] = ["kann", "kann_nicht", "vielleicht"];
/// Halbtage: "" = ganzer Tag, "v" = Vormittag (bis 14 Uhr), "a" = ab 14 Uhr.
pub const TEILE_HALB: [&str; 2] = ["v", "a"];

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_anfrage (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            anfrage_id TEXT NOT NULL,
            von_datum TEXT NOT NULL,
            bis_datum TEXT NOT NULL,
            frist TEXT NOT NULL,
            halbtage INTEGER NOT NULL DEFAULT 0,
            personen_json TEXT NOT NULL DEFAULT '[]',
            ansprech_id TEXT NOT NULL DEFAULT '',
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, plan_id, anfrage_id)
        )",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_meldung (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            anfrage_id TEXT NOT NULL,
            person_id TEXT NOT NULL,
            antworten_json TEXT NOT NULL,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, plan_id, anfrage_id, person_id)
        )",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_anfrage_grab (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            anfrage_id TEXT NOT NULL,
            bis_datum TEXT NOT NULL,
            beendet_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, plan_id, anfrage_id)
        )",
    )
    .execute(pool)
    .await?;
    // Beim Start einmal aufräumen (danach bei jedem Abgleich irgendeines Teams).
    let mut verbindung = pool.acquire().await?;
    alte_aufraeumen(&mut verbindung, &oe::heute()).await?;
    Ok(())
}

/// Löscht Anfragen (samt Antworten), deren Zeitraum seit mehr als
/// AUFHEBEN_TAGE vorbei ist – für ALLE Teams. WARUM für alle: Ein Team, das
/// Dispo nicht mehr öffnet, soll seine Antworten nicht ewig hier liegen haben.
pub async fn alte_aufraeumen(verbindung: &mut sqlx::SqliteConnection, heute: &str) -> Result<(), sqlx::Error> {
    let Some(grenze) = datum_lesen(heute).and_then(|d| d.checked_sub(time::Duration::days(AUFHEBEN_TAGE))) else {
        return Ok(());
    };
    let grenze = datum_text(grenze);
    sqlx::query(
        "DELETE FROM dispo_meldung WHERE EXISTS (SELECT 1 FROM dispo_anfrage a
            WHERE a.konto_id = dispo_meldung.konto_id AND a.plan_id = dispo_meldung.plan_id
              AND a.anfrage_id = dispo_meldung.anfrage_id AND a.bis_datum < ?)",
    )
    .bind(&grenze)
    .execute(&mut *verbindung)
    .await?;
    sqlx::query("DELETE FROM dispo_anfrage WHERE bis_datum < ?").bind(&grenze).execute(&mut *verbindung).await?;
    sqlx::query("DELETE FROM dispo_anfrage_grab WHERE bis_datum < ?").bind(&grenze).execute(&mut *verbindung).await?;
    Ok(())
}

fn kennung_ok(s: &str) -> bool {
    plan_id_ok(s)
}

fn tage_zwischen(von: time::Date, bis: time::Date) -> i64 {
    (bis - von).whole_days()
}

// ---- Anfragen anmelden (Dispo, mTLS) --------------------------------------------

#[derive(Deserialize, Serialize, Debug, Clone)]
pub struct AnfrageMelden {
    pub anfrage_id: String,
    pub von_datum: String,
    pub bis_datum: String,
    pub frist: String,
    pub halbtage: bool,
    pub personen: Vec<String>,
    #[serde(default)]
    pub ansprech_id: String,
}

impl AnfrageMelden {
    pub fn ok(&self) -> bool {
        let (Some(von), Some(bis), Some(frist)) = (datum_lesen(&self.von_datum), datum_lesen(&self.bis_datum), datum_lesen(&self.frist)) else {
            return false;
        };
        kennung_ok(&self.anfrage_id)
            && von <= bis
            && tage_zwischen(von, bis) < TAGE_MAX
            && frist <= bis
            && !self.personen.is_empty()
            && self.personen.len() <= PERSONEN_MAX
            && self.personen.iter().all(|p| kennung_ok(p))
            && (self.ansprech_id.is_empty() || kennung_ok(&self.ansprech_id))
    }
}

#[derive(Deserialize, Debug)]
pub struct AnfragenAbgleich {
    #[serde(default)]
    pub melden: Vec<AnfrageMelden>,
    #[serde(default)]
    pub entfernen: Vec<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Ergebnis {
    pub anfrage_id: String,
    /// "ok" | "fehler" | "beendet" (Grabstein: wurde schon beendet, nicht neu angelegt)
    pub ergebnis: &'static str,
}

#[derive(Serialize, Debug)]
pub struct AbgleichAntwort {
    pub ergebnisse: Vec<Ergebnis>,
}

/// POST /api/dispo/:plan_id/anfragen – Anfragen anmelden/ändern und entfernen.
pub async fn anfragen_abgleichen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
    Json(body): Json<AnfragenAbgleich>,
) -> Result<Json<AbgleichAntwort>, StatusCode> {
    let (konto_id, geraet_id) = dispo_geraet(&st.pool, &headers).await?;
    if !abo_gate_ok(&st.pool, konto_id, 0).await {
        return Err(StatusCode::PAYMENT_REQUIRED);
    }
    if !tempo_ok(&st, geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    if body.melden.len() + body.entfernen.len() > ABGLEICH_MAX {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    // Nur für einen Plan, den das Team geteilt hat (dispo.rs, plan_geteilt).
    if !crate::dispo::plan_geteilt(&st.pool, konto_id, &plan_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)? {
        return Err(StatusCode::NOT_FOUND);
    }
    abgleichen(&st.pool, konto_id, &plan_id, &body, &oe::heute()).await.map(Json)
}

pub async fn abgleichen(pool: &SqlitePool, konto_id: i64, plan_id: &str, body: &AnfragenAbgleich, heute: &str) -> Result<AbgleichAntwort, StatusCode> {
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let mut tx = pool.begin().await.map_err(fehler500)?;
    let mut ergebnisse = Vec::new();

    // Alte Zeiträume wegräumen – für ALLE Teams, nicht nur dieses: So hängt
    // das Löschen nicht davon ab, ob ein Team Dispo noch benutzt.
    alte_aufraeumen(&mut *tx, heute).await.map_err(fehler500)?;

    for id in &body.entfernen {
        if !kennung_ok(id) {
            ergebnisse.push(Ergebnis { anfrage_id: id.chars().take(64).collect(), ergebnis: "fehler" });
            continue;
        }
        // Grabstein zuerst (mit dem Zeitraum-Ende, damit er mit aufgeräumt
        // wird; kennt der Server die Anfrage nicht: heute). Ein schon
        // vorhandener Grabstein bleibt, wie er ist.
        let bis: Option<String> = sqlx::query_scalar("SELECT bis_datum FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
        sqlx::query("INSERT INTO dispo_anfrage_grab (konto_id, plan_id, anfrage_id, bis_datum) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
            .bind(konto_id)
            .bind(plan_id)
            .bind(id)
            .bind(bis.as_deref().unwrap_or(heute))
            .execute(&mut *tx)
            .await
            .map_err(fehler500)?;
        for sql in [
            "DELETE FROM dispo_meldung WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?",
            "DELETE FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?",
        ] {
            sqlx::query(sql).bind(konto_id).bind(plan_id).bind(id).execute(&mut *tx).await.map_err(fehler500)?;
        }
        ergebnisse.push(Ergebnis { anfrage_id: id.clone(), ergebnis: "ok" });
    }
    if !body.entfernen.is_empty() {
        // Nicht endlos wachsen: die ältesten Grabsteine dieses Plans fallen weg.
        sqlx::query(
            "DELETE FROM dispo_anfrage_grab WHERE konto_id = ? AND plan_id = ? AND anfrage_id NOT IN (
                SELECT anfrage_id FROM dispo_anfrage_grab WHERE konto_id = ? AND plan_id = ?
                ORDER BY beendet_am DESC, anfrage_id DESC LIMIT ?)",
        )
        .bind(konto_id)
        .bind(plan_id)
        .bind(konto_id)
        .bind(plan_id)
        .bind(GRAB_MAX)
        .execute(&mut *tx)
        .await
        .map_err(fehler500)?;
    }

    for a in &body.melden {
        if !a.ok() {
            ergebnisse.push(Ergebnis { anfrage_id: a.anfrage_id.chars().take(64).collect(), ergebnis: "fehler" });
            continue;
        }
        let begraben: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_anfrage_grab WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(&a.anfrage_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
        if begraben.is_some() {
            // Schon beendet (von diesem oder einem anderen Gerät): nie wieder anlegen.
            ergebnisse.push(Ergebnis { anfrage_id: a.anfrage_id.clone(), ergebnis: "beendet" });
            continue;
        }
        let da: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(&a.anfrage_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
        if da.is_none() {
            let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ?")
                .bind(konto_id)
                .bind(plan_id)
                .fetch_one(&mut *tx)
                .await
                .map_err(fehler500)?;
            if n >= ANFRAGEN_MAX {
                ergebnisse.push(Ergebnis { anfrage_id: a.anfrage_id.clone(), ergebnis: "fehler" });
                continue;
            }
        }
        // Gefragte vorher – für die Meldung aufs Handy (Push B1b).
        let vorher: Option<String> = sqlx::query_scalar("SELECT personen_json FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(&a.anfrage_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
        let personen: Vec<&str> = {
            let mut p: Vec<&str> = a.personen.iter().map(String::as_str).collect();
            p.sort_unstable();
            p.dedup();
            p
        };
        sqlx::query(
            "INSERT INTO dispo_anfrage (konto_id, plan_id, anfrage_id, von_datum, bis_datum, frist, halbtage, personen_json, ansprech_id, geaendert_am)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(konto_id, plan_id, anfrage_id) DO UPDATE SET
                von_datum = excluded.von_datum, bis_datum = excluded.bis_datum, frist = excluded.frist,
                halbtage = excluded.halbtage, personen_json = excluded.personen_json,
                ansprech_id = excluded.ansprech_id, geaendert_am = excluded.geaendert_am",
        )
        .bind(konto_id)
        .bind(plan_id)
        .bind(&a.anfrage_id)
        .bind(&a.von_datum)
        .bind(&a.bis_datum)
        .bind(&a.frist)
        .bind(a.halbtage as i64)
        .bind(serde_json::to_string(&personen).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?)
        .bind(&a.ansprech_id)
        .execute(&mut *tx)
        .await
        .map_err(fehler500)?;

        // Antworten, die nicht mehr passen, fallen weg: Person nicht mehr
        // gefragt – oder Tage außerhalb des (geänderten) Zeitraums bzw. die
        // falsche Art (ganze Tage <-> Halbtage).
        let alte = sqlx::query_as::<_, (String, String)>(
            "SELECT person_id, antworten_json FROM dispo_meldung WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ?",
        )
        .bind(konto_id)
        .bind(plan_id)
        .bind(&a.anfrage_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(fehler500)?;
        let gefragt: HashSet<&str> = personen.iter().copied().collect();
        for (person, json) in alte {
            let behalten: Vec<Antwort> = if gefragt.contains(person.as_str()) {
                serde_json::from_str::<Vec<Antwort>>(&json)
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|x| x.passt(&a.von_datum, &a.bis_datum, a.halbtage))
                    .collect()
            } else {
                Vec::new()
            };
            if behalten.is_empty() {
                sqlx::query("DELETE FROM dispo_meldung WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ? AND person_id = ?")
                    .bind(konto_id)
                    .bind(plan_id)
                    .bind(&a.anfrage_id)
                    .bind(&person)
                    .execute(&mut *tx)
                    .await
                    .map_err(fehler500)?;
            } else {
                sqlx::query("UPDATE dispo_meldung SET antworten_json = ? WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ? AND person_id = ?")
                    .bind(serde_json::to_string(&behalten).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?)
                    .bind(konto_id)
                    .bind(plan_id)
                    .bind(&a.anfrage_id)
                    .bind(&person)
                    .execute(&mut *tx)
                    .await
                    .map_err(fehler500)?;
            }
        }
        // Meldung aufs Handy vormerken (Push B1b) – nur, solange die Anfrage
        // noch auf der Seite steht (Zeitraum nicht vorbei). Fehler: egal.
        if a.bis_datum.as_str() >= heute {
            let alt = vorher.map(|json| serde_json::from_str::<Vec<String>>(&json).unwrap_or_default());
            let gefragt: Vec<String> = personen.iter().map(|p| p.to_string()).collect();
            for p in crate::dispo_push::anfrage_vergleichen(alt.as_deref(), &gefragt) {
                let _ = crate::dispo_push::vormerken(&mut *tx, konto_id, plan_id, &p, &["anfrage_neu"]).await;
            }
        }
        ergebnisse.push(Ergebnis { anfrage_id: a.anfrage_id.clone(), ergebnis: "ok" });
    }
    tx.commit().await.map_err(fehler500)?;
    Ok(AbgleichAntwort { ergebnisse })
}

// ---- Antworten abholen (Dispo, mTLS) ----------------------------------------------

#[derive(Serialize, Debug)]
pub struct MeldungAus {
    pub anfrage_id: String,
    pub person_id: String,
    pub antworten: Vec<Antwort>,
    /// UTC, "JJJJ-MM-TT HH:MM:SS"
    pub geaendert_am: String,
}

#[derive(Serialize, Debug)]
pub struct MeldungenAntwort {
    /// Welche Anfragen der Server kennt (für „noch nicht angemeldet“).
    pub anfragen: Vec<String>,
    pub meldungen: Vec<MeldungAus>,
    /// Terminvorschläge, die der Server kennt (dispo_vorschlag.rs).
    pub vorschlaege: Vec<String>,
    /// Zu- und Absagen auf diese Vorschläge.
    pub zusagen: Vec<crate::dispo_vorschlag::ZusageAus>,
    /// Beendete Anfragen (Grabsteine): Dispo soll sie nicht neu anmelden,
    /// sondern als beendet eintragen. Ältere Dispo überliest das Feld.
    pub anfragen_beendet: Vec<String>,
    /// Raumbuchungen vom Handy (dispo_buchung.rs). Ältere Dispo überliest sie.
    pub buchungen: Vec<crate::dispo_buchung::BuchungAus>,
}

/// GET /api/dispo/:plan_id/meldungen – alle Antworten zu den Anfragen des Plans.
pub async fn meldungen_lesen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
) -> Result<Json<MeldungenAntwort>, StatusCode> {
    let (konto_id, geraet_id) = dispo_geraet(&st.pool, &headers).await?;
    if !tempo_ok(&st, geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    meldungen(&st.pool, konto_id, &plan_id).await.map(Json)
}

pub async fn meldungen(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<MeldungenAntwort, StatusCode> {
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let anfragen: Vec<String> = sqlx::query_scalar("SELECT anfrage_id FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ? ORDER BY anfrage_id")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await
        .map_err(fehler500)?;
    let zeilen = sqlx::query_as::<_, (String, String, String, String)>(
        "SELECT anfrage_id, person_id, antworten_json, geaendert_am FROM dispo_meldung
         WHERE konto_id = ? AND plan_id = ? ORDER BY anfrage_id, person_id",
    )
    .bind(konto_id)
    .bind(plan_id)
    .fetch_all(pool)
    .await
    .map_err(fehler500)?;
    let meldungen = zeilen
        .into_iter()
        .map(|(anfrage_id, person_id, json, geaendert_am)| MeldungAus {
            anfrage_id,
            person_id,
            antworten: serde_json::from_str(&json).unwrap_or_default(),
            geaendert_am,
        })
        .collect();
    let (vorschlaege, zusagen) = crate::dispo_vorschlag::fuer_dispo(pool, konto_id, plan_id).await.map_err(fehler500)?;
    let anfragen_beendet: Vec<String> = sqlx::query_scalar("SELECT anfrage_id FROM dispo_anfrage_grab WHERE konto_id = ? AND plan_id = ? ORDER BY anfrage_id")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await
        .map_err(fehler500)?;
    let buchungen = crate::dispo_buchung::fuer_dispo(pool, konto_id, plan_id).await.map_err(fehler500)?;
    Ok(MeldungenAntwort { anfragen, meldungen, vorschlaege, zusagen, anfragen_beendet, buchungen })
}

/// Plan zurückgezogen: alle Anfragen, Antworten und Grabsteine weg (dispo.rs).
/// Die Grabsteine dürfen mit: Teilt der Gründer-Rechner neu, meldet er seine
/// beendeten Anfragen wieder als „entfernen“ – dabei entstehen sie neu.
pub async fn plan_loeschen(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<(), sqlx::Error> {
    for sql in [
        "DELETE FROM dispo_meldung WHERE konto_id = ? AND plan_id = ?",
        "DELETE FROM dispo_anfrage WHERE konto_id = ? AND plan_id = ?",
        "DELETE FROM dispo_anfrage_grab WHERE konto_id = ? AND plan_id = ?",
    ] {
        sqlx::query(sql).bind(konto_id).bind(plan_id).execute(pool).await?;
    }
    Ok(())
}

/// Neues Plan-Paket geteilt: Antworten von Personen, die nicht mehr im Plan
/// stehen, fallen weg (dispo.rs).
pub async fn personen_aufraeumen(pool: &SqlitePool, konto_id: i64, plan_id: &str, paket: &Value) -> Result<(), sqlx::Error> {
    let im_plan: HashSet<&str> = paket["personen"]
        .as_array()
        .map(|l| l.iter().filter_map(|p| p["id"].as_str()).collect())
        .unwrap_or_default();
    let da: Vec<String> = sqlx::query_scalar("SELECT DISTINCT person_id FROM dispo_meldung WHERE konto_id = ? AND plan_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await?;
    for p in da.iter().filter(|p| !im_plan.contains(p.as_str())) {
        sqlx::query("DELETE FROM dispo_meldung WHERE konto_id = ? AND plan_id = ? AND person_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(p)
            .execute(pool)
            .await?;
    }
    Ok(())
}

// ---- Für die Handy-Seite ------------------------------------------------------------

#[derive(Deserialize, Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Antwort {
    pub tag: String,
    /// "" (ganzer Tag) | "v" | "a"
    #[serde(default)]
    pub teil: String,
    pub wert: String,
}

impl Antwort {
    /// Passt diese Antwort zu einer Anfrage mit Zeitraum und Art?
    fn passt(&self, von: &str, bis: &str, halbtage: bool) -> bool {
        datum_lesen(&self.tag).is_some()
            && self.tag.as_str() >= von
            && self.tag.as_str() <= bis
            && (if halbtage { TEILE_HALB.contains(&self.teil.as_str()) } else { self.teil.is_empty() })
            && WERTE.contains(&self.wert.as_str())
    }
}

/// Eine Anfrage, wie EINE Person sie auf ihrer Seite sieht.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct AnfrageOeffentlich {
    pub id: String,
    pub von_datum: String,
    pub bis_datum: String,
    pub frist: String,
    pub halbtage: bool,
    /// Rufname der Ansprechperson („bei ihr melden“) – leer, wenn keine.
    pub ansprechperson: String,
    /// NUR die eigenen Antworten dieser Person.
    pub antworten: Vec<Antwort>,
    /// Wann sie zuletzt gespeichert hat (UTC) – leer = noch nie.
    pub gespeichert_am: String,
}

/// Die offenen Anfragen (Zeitraum noch nicht vorbei), in denen diese Person
/// gefragt ist – samt ihren eigenen Antworten.
pub async fn fuer_person(pool: &SqlitePool, g: &Gefunden, heute: &str) -> Vec<AnfrageOeffentlich> {
    let zeilen = sqlx::query_as::<_, (String, String, String, String, i64, String, String)>(
        "SELECT anfrage_id, von_datum, bis_datum, frist, halbtage, personen_json, ansprech_id FROM dispo_anfrage
         WHERE konto_id = ? AND plan_id = ? AND bis_datum >= ? ORDER BY von_datum, anfrage_id",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(heute)
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    let mut raus = Vec::new();
    for (id, von, bis, frist, halbtage, personen_json, ansprech_id) in zeilen {
        let personen: Vec<String> = serde_json::from_str(&personen_json).unwrap_or_default();
        if !personen.iter().any(|p| p == &g.person_id) {
            continue;
        }
        let eigene = sqlx::query_as::<_, (String, String)>(
            "SELECT antworten_json, geaendert_am FROM dispo_meldung WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ? AND person_id = ?",
        )
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .bind(&id)
        .bind(&g.person_id)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
        let (antworten, gespeichert_am) = match eigene {
            Some((json, am)) => (serde_json::from_str(&json).unwrap_or_default(), am),
            None => (Vec::new(), String::new()),
        };
        raus.push(AnfrageOeffentlich {
            ansprechperson: oe::rufname_von(&g.paket, &ansprech_id),
            id,
            von_datum: von,
            bis_datum: bis,
            frist,
            halbtage: halbtage != 0,
            antworten,
            gespeichert_am,
        });
    }
    raus
}

#[derive(Deserialize)]
struct AntwortSenden {
    anfrage_id: String,
    antworten: Vec<Antwort>,
}

/// Antworten prüfen: jede passt zur Anfrage, kein Tag/Halbtag doppelt.
/// -> sortierte Liste oder None.
fn antworten_pruefen(liste: Vec<Antwort>, von: &str, bis: &str, halbtage: bool) -> Option<Vec<Antwort>> {
    let mut gesehen = HashSet::new();
    for a in &liste {
        if !a.passt(von, bis, halbtage) || !gesehen.insert((a.tag.clone(), a.teil.clone())) {
            return None;
        }
    }
    let mut liste = liste;
    liste.sort_by(|a, b| (&a.tag, &a.teil).cmp(&(&b.tag, &b.teil)));
    Some(liste)
}

#[derive(Serialize)]
struct Gespeichert {
    gespeichert_am: String,
}

/// POST /api/dispo-oeffentlich/antwort – Antworten EINER Person zu EINER
/// Anfrage speichern (ersetzt ihre bisherigen). Öffentlich über Caddy:
/// POST /mitwirken/antwort.
///
/// Reihenfolge: erst der Link (jeder Fehler bis dahin = dieselbe leere 404
/// wie beim Lesen), erst danach genauere Antworten – die verraten nichts mehr,
/// denn wer hier ankommt, hat einen gültigen Link.
///   410 Anfrage beendet/unbekannt · 413 zu groß · 415 kein JSON ·
///   422 Antworten passen nicht · 429 zu oft
pub async fn antwort_schreiben(State(st): State<AppState>, headers: HeaderMap, body: Bytes) -> Response {
    antwort_speichern(&st, &headers, &body, &oe::heute()).await
}

pub async fn antwort_speichern(st: &AppState, headers: &HeaderMap, body: &[u8], heute: &str) -> Response {
    let adresse = oe::adresse_von(headers);
    if oe::gebremst(st, &adresse) {
        return oe::schuetzen(StatusCode::TOO_MANY_REQUESTS.into_response());
    }
    let schluessel = headers.get(oe::SCHLUESSEL_KOPF).and_then(|v| v.to_str().ok()).unwrap_or("");
    let Some(g) = oe::finden(&st.pool, Art::Seite, schluessel, heute).await else {
        oe::fehlversuch_merken(st, &adresse);
        return oe::nicht_gefunden();
    };
    let status = |s: StatusCode| oe::schuetzen(s.into_response());

    // Bremse je Link: auch ein gültiger Link darf nicht im Sekundentakt schreiben.
    let topf = format!("speichern:{}", oe::fingerabdruck(schluessel));
    if oe::zu_oft(st, &topf, SPEICHERN_MAX) {
        return status(StatusCode::TOO_MANY_REQUESTS);
    }
    // Jeder Versuch zählt (auch 415/422/410) – sonst könnte ein Link endlos falsche Anfragen schicken.
    oe::merken(st, &topf);
    if body.len() > ANTWORT_MAX_BYTES {
        return status(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let json_kopf = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json"));
    if !json_kopf {
        return status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let Ok(senden) = serde_json::from_slice::<AntwortSenden>(body) else {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    };
    if !kennung_ok(&senden.anfrage_id) {
        return status(StatusCode::GONE);
    }
    let anfrage = sqlx::query_as::<_, (String, String, i64, String)>(
        "SELECT von_datum, bis_datum, halbtage, personen_json FROM dispo_anfrage
         WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ? AND bis_datum >= ?",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&senden.anfrage_id)
    .bind(heute)
    .fetch_optional(&st.pool)
    .await
    .ok()
    .flatten();
    let Some((von, bis, halbtage, personen_json)) = anfrage else {
        return status(StatusCode::GONE);
    };
    let personen: Vec<String> = serde_json::from_str(&personen_json).unwrap_or_default();
    if !personen.iter().any(|p| p == &g.person_id) {
        return status(StatusCode::GONE);
    }
    let Some(antworten) = antworten_pruefen(senden.antworten, &von, &bis, halbtage != 0) else {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    };

    let ergebnis = if antworten.is_empty() {
        // Alles zurückgenommen: dann gibt es auch keine Meldung mehr.
        sqlx::query("DELETE FROM dispo_meldung WHERE konto_id = ? AND plan_id = ? AND anfrage_id = ? AND person_id = ?")
            .bind(g.konto_id)
            .bind(&g.plan_id)
            .bind(&senden.anfrage_id)
            .bind(&g.person_id)
            .execute(&st.pool)
            .await
            .map(|_| String::new())
    } else {
        let json = serde_json::to_string(&antworten).unwrap_or_else(|_| "[]".into());
        sqlx::query_scalar::<_, String>(
            "INSERT INTO dispo_meldung (konto_id, plan_id, anfrage_id, person_id, antworten_json, geaendert_am)
             VALUES (?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(konto_id, plan_id, anfrage_id, person_id) DO UPDATE SET
                antworten_json = excluded.antworten_json, geaendert_am = excluded.geaendert_am
             RETURNING geaendert_am",
        )
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .bind(&senden.anfrage_id)
        .bind(&g.person_id)
        .bind(json)
        .fetch_one(&st.pool)
        .await
    };
    match ergebnis {
        Ok(gespeichert_am) => {
            let json = serde_json::to_string(&Gespeichert { gespeichert_am }).unwrap_or_default();
            oe::schuetzen(([(header::CONTENT_TYPE, "application/json; charset=utf-8")], json).into_response())
        }
        Err(_) => status(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::{kopf, zwei_teams};
    use axum::body::to_bytes;
    use serde_json::json;

    const HEUTE: &str = "2026-11-29";
    const LEA: &str = "AAAAAAAAAAAAAAAAAAAAAA";
    const MAX: &str = "CCCCCCCCCCCCCCCCCCCCCC";

    fn paket() -> Value {
        json!({
            "format": "dispo-stufe3", "version": 1, "name": "Freie Bühne",
            "personen": [
                {"id": "lea", "rufname": "Lea", "abteilungen": [], "archiviert": false},
                {"id": "max", "rufname": "Max", "abteilungen": [], "archiviert": false},
                {"id": "mia", "rufname": "Mia (Dispo)", "abteilungen": [], "archiviert": false}
            ],
            "spielstaetten": [], "produktionen": [], "termine": []
        })
    }

    async fn bereit() -> AppState {
        let st = zwei_teams().await;
        sqlx::query("INSERT INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am) VALUES (1, 'plan-a', ?, 1, '2026-11-29 10:00:00')")
            .bind(paket().to_string())
            .execute(&st.pool)
            .await
            .unwrap();
        for (id, person, s, k) in [("wl-1", "lea", LEA, "BBBBBBBBBBBBBBBBBBBBBB"), ("wl-2", "max", MAX, "DDDDDDDDDDDDDDDDDDDDDD")] {
            sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (1, ?, 'plan-a', ?, ?, ?, '2027-07-31')")
                .bind(id)
                .bind(person)
                .bind(oe::fingerabdruck(s))
                .bind(oe::fingerabdruck(k))
                .execute(&st.pool)
                .await
                .unwrap();
        }
        st
    }

    fn anfrage(id: &str, halbtage: bool, personen: &[&str]) -> AnfrageMelden {
        AnfrageMelden {
            anfrage_id: id.into(),
            von_datum: "2027-01-01".into(),
            bis_datum: "2027-01-31".into(),
            frist: "2026-12-15".into(),
            halbtage,
            personen: personen.iter().map(|s| s.to_string()).collect(),
            ansprech_id: "mia".into(),
        }
    }

    async fn melden(st: &AppState, melden: Vec<AnfrageMelden>, entfernen: Vec<&str>) -> Vec<&'static str> {
        let body = AnfragenAbgleich { melden, entfernen: entfernen.into_iter().map(String::from).collect() };
        abgleichen(&st.pool, 1, "plan-a", &body, HEUTE).await.unwrap().ergebnisse.into_iter().map(|e| e.ergebnis).collect()
    }

    fn kopf_mit(s: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(oe::SCHLUESSEL_KOPF, s.parse().unwrap());
        h.insert("x-real-ip", "203.0.113.7".parse().unwrap());
        h.insert(header::CONTENT_TYPE, "application/json".parse().unwrap());
        h
    }

    async fn senden(st: &AppState, s: &str, body: Value) -> (StatusCode, Value) {
        let r = antwort_speichern(st, &kopf_mit(s), body.to_string().as_bytes(), HEUTE).await;
        let status = r.status();
        let b = to_bytes(r.into_body(), 1 << 20).await.unwrap();
        (status, serde_json::from_slice(&b).unwrap_or(Value::Null))
    }

    fn a(tag: &str, teil: &str, wert: &str) -> Value {
        json!({"tag": tag, "teil": teil, "wert": wert})
    }

    async fn gespeichert(st: &AppState) -> Vec<(String, String, String)> {
        sqlx::query_as("SELECT anfrage_id, person_id, antworten_json FROM dispo_meldung ORDER BY anfrage_id, person_id")
            .fetch_all(&st.pool)
            .await
            .unwrap()
    }

    #[test]
    fn anfrage_pruefen() {
        assert!(anfrage("an-1", false, &["lea"]).ok());
        let mut x = anfrage("an-1", false, &["lea"]);
        x.bis_datum = "2026-12-31".into();
        assert!(!x.ok(), "Ende vor Anfang");
        let mut x = anfrage("an-1", false, &["lea"]);
        x.bis_datum = "2027-06-30".into();
        assert!(!x.ok(), "zu langer Zeitraum");
        let mut x = anfrage("an-1", false, &["lea"]);
        x.frist = "2027-02-01".into();
        assert!(!x.ok(), "Frist nach dem Zeitraum");
        assert!(!anfrage("an-1", false, &[]).ok(), "niemand gefragt");
        assert!(!anfrage("an-1", false, &["../x"]).ok());
        assert!(!anfrage("a b", false, &["lea"]).ok());
        let mut x = anfrage("an-1", false, &["lea"]);
        x.von_datum = "2027-02-30".into();
        assert!(!x.ok());
    }

    #[tokio::test]
    async fn antworten_speichern_ersetzen_zuruecknehmen() {
        let st = bereit().await;
        assert_eq!(melden(&st, vec![anfrage("an-1", false, &["lea", "max"])], vec![]).await, ["ok"]);
        let (s, v) = senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann_nicht"), a("2027-01-02", "", "kann")]})).await;
        assert_eq!(s, StatusCode::OK);
        assert!(v["gespeichert_am"].as_str().unwrap().starts_with("20"));
        let g = gespeichert(&st).await;
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].1, "lea");
        assert!(g[0].2.find("2027-01-02").unwrap() < g[0].2.find("2027-01-05").unwrap(), "sortiert");
        // Nochmal senden ersetzt (keine zweite Zeile).
        assert_eq!(senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-07", "", "vielleicht")]})).await.0, StatusCode::OK);
        let g = gespeichert(&st).await;
        assert_eq!(g.len(), 1);
        assert!(g[0].2.contains("2027-01-07") && !g[0].2.contains("2027-01-05"));
        // Alles zurückgenommen: Zeile weg.
        assert_eq!(senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": []})).await.0, StatusCode::OK);
        assert!(gespeichert(&st).await.is_empty());
    }

    #[tokio::test]
    async fn nur_passende_antworten() {
        let st = bereit().await;
        melden(&st, vec![anfrage("ganz", false, &["lea"]), anfrage("halb", true, &["lea"])], vec![]).await;
        for (anf, antworten) in [
            ("ganz", json!([a("2026-12-31", "", "kann")])),           // vor dem Zeitraum
            ("ganz", json!([a("2027-02-01", "", "kann")])),           // danach
            ("ganz", json!([a("2027-01-05", "v", "kann")])),          // Halbtag bei ganzen Tagen
            ("ganz", json!([a("2027-01-05", "", "weiss nicht")])),    // unbekannter Wert
            ("ganz", json!([a("2027-01-05", "", "kann"), a("2027-01-05", "", "kann_nicht")])), // doppelt
            ("halb", json!([a("2027-01-05", "", "kann")])),           // ganzer Tag bei Halbtagen
            ("halb", json!([a("2027-01-05", "x", "kann")])),
        ] {
            let (s, _) = senden(&st, LEA, json!({"anfrage_id": anf, "antworten": antworten})).await;
            assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{anf} {antworten}");
        }
        assert!(gespeichert(&st).await.is_empty());
        // Freitext hat keinen Platz: unbekannte Felder werden nie gespeichert.
        let (s, _) = senden(&st, LEA, json!({"anfrage_id": "ganz", "notiz": "GEHEIM", "antworten": [{"tag": "2027-01-05", "wert": "kann", "grund": "Urlaub"}]})).await;
        assert_eq!(s, StatusCode::OK);
        assert!(!gespeichert(&st).await.iter().any(|z| z.2.contains("Urlaub") || z.2.contains("GEHEIM")));
        assert_eq!(senden(&st, LEA, json!({"anfrage_id": "halb", "antworten": [a("2027-01-05", "v", "kann"), a("2027-01-05", "a", "kann_nicht")]})).await.0, StatusCode::OK);
        // Kaputtes JSON / falsche Form
        let r = antwort_speichern(&st, &kopf_mit(LEA), b"{kaputt", HEUTE).await;
        assert_eq!(r.status(), StatusCode::UNPROCESSABLE_ENTITY);
        // Kein JSON-Kopf
        let mut h = kopf_mit(LEA);
        h.insert(header::CONTENT_TYPE, "text/plain".parse().unwrap());
        assert_eq!(antwort_speichern(&st, &h, b"{}", HEUTE).await.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        // Zu groß
        let gross = vec![b' '; ANTWORT_MAX_BYTES + 1];
        assert_eq!(antwort_speichern(&st, &kopf_mit(LEA), &gross, HEUTE).await.status(), StatusCode::PAYLOAD_TOO_LARGE);
    }

    #[tokio::test]
    async fn link_zuerst_sonst_immer_dieselbe_404() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea"])], vec![]).await;
        let gut = json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]});
        for s in ["ZZZZZZZZZZZZZZZZZZZZZZ", "kurz", ""] {
            let r = antwort_speichern(&st, &kopf_mit(s), gut.to_string().as_bytes(), HEUTE).await;
            assert_eq!(r.status(), StatusCode::NOT_FOUND);
            assert!(to_bytes(r.into_body(), 1024).await.unwrap().is_empty());
        }
        // Gültiger Link, aber nicht gefragt / unbekannte / beendete Anfrage: 410.
        assert_eq!(senden(&st, MAX, gut.clone()).await.0, StatusCode::GONE);
        assert_eq!(senden(&st, LEA, json!({"anfrage_id": "gibts-nicht", "antworten": []})).await.0, StatusCode::GONE);
        let spaeter = antwort_speichern(&st, &kopf_mit(LEA), gut.to_string().as_bytes(), "2027-02-01").await;
        assert_eq!(spaeter.status(), StatusCode::GONE, "Zeitraum vorbei");
        assert!(gespeichert(&st).await.is_empty());
    }

    #[tokio::test]
    async fn bremse_je_link_beim_speichern() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea", "max"])], vec![]).await;
        let gut = json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]});
        for _ in 0..SPEICHERN_MAX {
            assert_eq!(senden(&st, LEA, gut.clone()).await.0, StatusCode::OK);
        }
        assert_eq!(senden(&st, LEA, gut.clone()).await.0, StatusCode::TOO_MANY_REQUESTS);
        // Max (gleiches WLAN) ist davon unberührt.
        assert_eq!(senden(&st, MAX, gut).await.0, StatusCode::OK);
        // Lesen geht für Lea weiter.
        assert_eq!(oe::seite_antwort(&st, &kopf_mit(LEA), HEUTE).await.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn seite_zeigt_nur_eigene_anfragen_und_antworten() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", true, &["lea", "max"]), anfrage("nur-max", false, &["max"])], vec![]).await;
        senden(&st, MAX, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-09", "a", "kann_nicht")]})).await;
        senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "v", "vielleicht")]})).await;
        let r = oe::seite_antwort(&st, &kopf_mit(LEA), HEUTE).await;
        let v: Value = serde_json::from_slice(&to_bytes(r.into_body(), 1 << 20).await.unwrap()).unwrap();
        let anf = v["anfragen"].as_array().unwrap();
        assert_eq!(anf.len(), 1, "nur die, in denen Lea gefragt ist");
        assert_eq!(anf[0]["id"], "an-1");
        assert_eq!(anf[0]["halbtage"], true);
        assert_eq!(anf[0]["ansprechperson"], "Mia (Dispo)");
        assert_eq!(anf[0]["antworten"], json!([a("2027-01-05", "v", "vielleicht")]), "nur Leas eigene");
        let text = v.to_string();
        for fremd in ["2027-01-09", "max", "nur-max", "personen"] {
            assert!(!text.contains(fremd), "{fremd} in {text}");
        }
        // Nach dem Zeitraum: keine Anfrage mehr auf der Seite.
        let r = oe::seite_antwort(&st, &kopf_mit(LEA), "2027-02-01").await;
        let v: Value = serde_json::from_slice(&to_bytes(r.into_body(), 1 << 20).await.unwrap()).unwrap();
        assert_eq!(v["anfragen"], json!([]));
    }

    #[tokio::test]
    async fn antworten_verschwinden_wenn_sie_nicht_mehr_passen() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea", "max"]), anfrage("an-2", false, &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann"), a("2027-01-25", "", "kann_nicht")]})).await;
        senden(&st, MAX, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]})).await;
        senden(&st, LEA, json!({"anfrage_id": "an-2", "antworten": [a("2027-01-05", "", "kann")]})).await;
        assert_eq!(gespeichert(&st).await.len(), 3);

        // Max nicht mehr gefragt, Zeitraum kürzer: Max weg, Leas 25.01. weg.
        let mut kuerzer = anfrage("an-1", false, &["lea"]);
        kuerzer.bis_datum = "2027-01-15".into();
        melden(&st, vec![kuerzer], vec![]).await;
        let g = gespeichert(&st).await;
        assert_eq!(g.iter().filter(|z| z.0 == "an-1").count(), 1);
        assert!(!g.iter().any(|z| z.2.contains("2027-01-25")));

        // Auf Halbtage umgestellt: ganze-Tage-Antworten passen nicht mehr.
        melden(&st, vec![anfrage("an-1", true, &["lea"])], vec![]).await;
        assert!(!gespeichert(&st).await.iter().any(|z| z.0 == "an-1"));

        // Anfrage entfernt: ihre Antworten weg.
        assert_eq!(melden(&st, vec![], vec!["an-2"]).await, ["ok"]);
        assert!(gespeichert(&st).await.is_empty());
    }

    #[tokio::test]
    async fn person_aus_dem_plan_und_plan_zurueckgezogen() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea", "max"])], vec![]).await;
        senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]})).await;
        senden(&st, MAX, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]})).await;
        let mut ohne_max = paket();
        ohne_max["personen"].as_array_mut().unwrap().retain(|p| p["id"] != "max");
        personen_aufraeumen(&st.pool, 1, "plan-a", &ohne_max).await.unwrap();
        let g = gespeichert(&st).await;
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].1, "lea");
        plan_loeschen(&st.pool, 1, "plan-a").await.unwrap();
        assert!(gespeichert(&st).await.is_empty());
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_anfrage").fetch_one(&st.pool).await.unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn alte_zeitraeume_raeumt_der_server_weg() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]})).await;
        // 60 Tage nach dem 31.01.2027 ist noch alles da, danach nicht mehr.
        let body = AnfragenAbgleich { melden: vec![], entfernen: vec![] };
        abgleichen(&st.pool, 1, "plan-a", &body, "2027-04-01").await.unwrap();
        assert_eq!(gespeichert(&st).await.len(), 1);
        // Ein ANDERES Team (Konto 2) gleicht ab – das räumt auch für Team 1 auf.
        abgleichen(&st.pool, 2, "plan-x", &body, "2027-04-02").await.unwrap();
        assert!(gespeichert(&st).await.is_empty());
        let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_anfrage").fetch_one(&st.pool).await.unwrap();
        assert_eq!(rest, 0);
        // Und ohne jeden Abgleich: der Server-Start räumt auf.
        melden(&st, vec![anfrage("an-2", false, &["lea"])], vec![]).await;
        sqlx::query("UPDATE dispo_anfrage SET von_datum = '2020-01-01', bis_datum = '2020-01-31', frist = '2020-01-01'")
            .execute(&st.pool)
            .await
            .unwrap();
        schema_anlegen(&st.pool).await.unwrap();
        let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_anfrage").fetch_one(&st.pool).await.unwrap();
        assert_eq!(rest, 0);
    }

    #[tokio::test]
    async fn meldungen_abholen_nur_eigenes_team() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann_nicht")]})).await;
        st.schreib.lock().unwrap().clear();
        let m = meldungen_lesen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into())).await.unwrap().0;
        assert_eq!(m.anfragen, ["an-1"]);
        assert_eq!(m.meldungen.len(), 1);
        assert_eq!(m.meldungen[0].person_id, "lea");
        assert_eq!(m.meldungen[0].antworten, vec![Antwort { tag: "2027-01-05".into(), teil: "".into(), wert: "kann_nicht".into() }]);
        // Fremdes Team: gleicher Plan-Name, nichts zu sehen.
        let f = meldungen_lesen(State(st.clone()), kopf(b"team-2"), Path("plan-a".into())).await.unwrap().0;
        assert!(f.anfragen.is_empty() && f.meldungen.is_empty());
        // Ohne Ausweis: nichts.
        assert!(meldungen_lesen(State(st.clone()), HeaderMap::new(), Path("plan-a".into())).await.is_err());
        // Anmelden ohne Ausweis: nichts.
        let leer = Json(AnfragenAbgleich { melden: vec![anfrage("x", false, &["lea"])], entfernen: vec![] });
        assert!(anfragen_abgleichen(State(st.clone()), HeaderMap::new(), Path("plan-a".into()), leer).await.is_err());
        // Nur für einen geteilten Plan (Einbruchtest V5): fremdes Team und
        // erfundener Plan -> 404, nichts gespeichert; der eigene Plan geht.
        let neu = || Json(AnfragenAbgleich { melden: vec![anfrage("geist", false, &["lea"])], entfernen: vec![] });
        assert_eq!(anfragen_abgleichen(State(st.clone()), kopf(b"team-2"), Path("plan-a".into()), neu()).await.unwrap_err(), StatusCode::NOT_FOUND);
        assert_eq!(anfragen_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-erfunden".into()), neu()).await.unwrap_err(), StatusCode::NOT_FOUND);
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_anfrage WHERE anfrage_id = 'geist'").fetch_one(&st.pool).await.unwrap();
        assert_eq!(n, 0);
        let ok = anfragen_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into()), neu()).await.unwrap().0;
        assert_eq!(ok.ergebnisse.len(), 1);
    }

    #[tokio::test]
    async fn hoechstens_fuenfzig_anfragen_je_plan() {
        let st = bereit().await;
        let viele: Vec<AnfrageMelden> = (0..ANFRAGEN_MAX).map(|i| anfrage(&format!("an-{i}"), false, &["lea"])).collect();
        assert!(melden(&st, viele, vec![]).await.iter().all(|e| *e == "ok"));
        assert_eq!(melden(&st, vec![anfrage("eine-zu-viel", false, &["lea"])], vec![]).await, ["fehler"]);
        // Eine bestehende ändern geht weiter.
        assert_eq!(melden(&st, vec![anfrage("an-3", true, &["lea"])], vec![]).await, ["ok"]);
    }

    async fn grabsteine(st: &AppState) -> Vec<(String, String)> {
        sqlx::query_as("SELECT anfrage_id, bis_datum FROM dispo_anfrage_grab ORDER BY anfrage_id").fetch_all(&st.pool).await.unwrap()
    }

    #[tokio::test]
    async fn beendete_anfrage_kommt_nie_zurueck() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"anfrage_id": "an-1", "antworten": [a("2027-01-05", "", "kann")]})).await;
        // Rechner A beendet sie: weg, aber mit Grabstein (Zeitraum-Ende gemerkt).
        assert_eq!(melden(&st, vec![], vec!["an-1"]).await, ["ok"]);
        assert_eq!(grabsteine(&st).await, [("an-1".to_string(), "2027-01-31".to_string())]);
        // Rechner B (alter Stand) meldet sie noch einmal an: NICHT neu angelegt.
        assert_eq!(melden(&st, vec![anfrage("an-1", false, &["lea"])], vec![]).await, ["beendet"]);
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_anfrage").fetch_one(&st.pool).await.unwrap();
        assert_eq!(n, 0);
        assert!(gespeichert(&st).await.is_empty());
        // Entfernen + Anmelden im selben Aufruf: entfernen zählt.
        assert_eq!(melden(&st, vec![anfrage("an-2", false, &["lea"])], vec!["an-2"]).await, ["ok", "beendet"]);
        // Nochmal entfernen schadet nicht; ein nie gemeldeter Grabstein bekommt „heute“.
        assert_eq!(melden(&st, vec![], vec!["an-1", "an-3"]).await, ["ok", "ok"]);
        assert_eq!(
            grabsteine(&st).await,
            [("an-1".to_string(), "2027-01-31".to_string()), ("an-2".to_string(), HEUTE.to_string()), ("an-3".to_string(), HEUTE.to_string())]
        );
        // Dispo erfährt die beendeten beim Abholen (eine ältere Dispo überliest das Feld).
        let m = meldungen_lesen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into())).await.unwrap().0;
        assert!(m.anfragen.is_empty());
        assert_eq!(m.anfragen_beendet, ["an-1", "an-2", "an-3"]);
        let f = meldungen_lesen(State(st.clone()), kopf(b"team-2"), Path("plan-a".into())).await.unwrap().0;
        assert!(f.anfragen_beendet.is_empty(), "fremdes Team sieht keine Grabsteine");
        // Andere Kennungen gehen weiter ganz normal.
        assert_eq!(melden(&st, vec![anfrage("an-4", false, &["lea"])], vec![]).await, ["ok"]);
    }

    #[tokio::test]
    async fn grabsteine_werden_aufgeraeumt() {
        let st = bereit().await;
        melden(&st, vec![anfrage("an-1", false, &["lea"])], vec!["an-0"]).await;
        melden(&st, vec![], vec!["an-1"]).await;
        assert_eq!(grabsteine(&st).await.len(), 2);
        // 60 Tage nach dem Zeitraum-Ende (31.01.2027) ist der eine weg; „an-0“ (heute = 29.11.2026) schon früher.
        let leer = AnfragenAbgleich { melden: vec![], entfernen: vec![] };
        abgleichen(&st.pool, 1, "plan-a", &leer, "2027-03-01").await.unwrap();
        assert_eq!(grabsteine(&st).await, [("an-1".to_string(), "2027-01-31".to_string())]);
        abgleichen(&st.pool, 1, "plan-a", &leer, "2027-04-02").await.unwrap();
        assert!(grabsteine(&st).await.is_empty());
        // Plan zurückgezogen: Grabsteine mit weg.
        melden(&st, vec![], vec!["an-9"]).await;
        plan_loeschen(&st.pool, 1, "plan-a").await.unwrap();
        assert!(grabsteine(&st).await.is_empty());
        // Höchstens GRAB_MAX je Plan, die ältesten fallen weg.
        for i in 0..GRAB_MAX {
            sqlx::query("INSERT INTO dispo_anfrage_grab (konto_id, plan_id, anfrage_id, bis_datum, beendet_am) VALUES (1, 'plan-a', ?, '2027-01-31', '2026-01-01 00:00:00')")
                .bind(format!("alt-{i:03}"))
                .execute(&st.pool)
                .await
                .unwrap();
        }
        melden(&st, vec![], vec!["neu-1"]).await;
        let g = grabsteine(&st).await;
        assert_eq!(g.len() as i64, GRAB_MAX);
        assert!(g.iter().any(|(id, _)| id == "neu-1"), "der neue bleibt");
    }
}
