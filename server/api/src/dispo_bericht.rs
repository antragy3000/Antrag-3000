//! Dispo 3000 – Briefkasten für Abendberichte vom Handy (W5-2).
//!
//! WAS: Die Abendspielleitung schreibt den Abendbericht auf dem Handy. Das
//! Handy verschließt ihn VORHER (server/mitwirken/briefkasten.js, HPKE) mit
//! dem öffentlichen Briefkasten-Schlüssel der Planung. Hier liegt er nur als
//! Zeichensalat, bis Dispo ihn abholt. Öffnen kann ihn nur der Planungsrechner
//! (CLAUDE.md, Grundprinzip 4, Ergänzung „Briefkasten“).
//!
//! WAS der Server dabei sieht (und speichert): welcher Abend (termin_id und
//! Datum), welche Person, über welchen Link, wann und wie groß. NICHT den
//! Inhalt – den kann er nicht lesen und versucht es auch nicht (er prüft nur
//! die äußere Form: Länge und erlaubte Zeichen).
//!
//! WER darf einwerfen: nur, wer im geteilten Plan als Abendspielleitung dieser
//! Vorstellung eingetragen ist – mit seinem gültigen Link –, und nur vom
//! Vorstellungstag bis EINSCHLIESSLICH 7 Tage danach (EINWURF_TAGE).
//! Eine Korrektur ersetzt die vorige Fassung (eine Zeile je Abend und Person).
//!
//! Abholen (Dispo, mTLS): lesen ändert nichts. Erst wenn Dispo meldet „Fassung
//! N ist sicher bei mir“, leert der Server die Zeile (Zeichensalat weg) und
//! merkt sich nur „abgeholt am“. WARUM eine Fassungs-Nummer statt Uhrzeit:
//! Zwei Fassungen in derselben Sekunde hätten dieselbe Uhrzeit – dann könnte
//! „abgeholt“ für die alte die neue Korrektur löschen. WARUM „abgeholt“
//! merken statt löschen: Das Handy hält bis dahin eine Kopie und soll sie erst
//! wegwerfen, wenn sicher ist, dass Dispo den Bericht HAT – nicht schon, wenn
//! er aus anderem Grund fehlt.
//!
//! WANN Berichte verschwinden:
//!   - Plan zurückgezogen                             -> alle (dispo.rs);
//!   - Vorstellung länger als AUFHEBEN_TAGE her        -> beim Start und bei jedem Abholen (alle Teams).
//! Ein gesperrter Link oder eine Person, die aus dem Plan fällt, löscht NICHTS:
//! Der Bericht gehört zum Abend. Dispo kennt den Fingerabdruck auch gesperrter
//! Links (W5-1) und kann ihn noch öffnen.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqlitePool;

use crate::dispo::plan_id_ok;
use crate::dispo_oeffentlich::{self as oe, datum_lesen, datum_text, Art, Gefunden};
use crate::{dispo_geraet, tempo_ok, AppState};

/// Einwerfen geht vom Vorstellungstag bis einschließlich so viele Tage danach.
pub const EINWURF_TAGE: i64 = 7;
/// Nicht abgeholte (und abgeholte) Einträge räumt der Server so viele Tage
/// nach der Vorstellung selbst weg.
pub const AUFHEBEN_TAGE: i64 = 60;
/// So groß darf eine Sendung vom Handy höchstens sein (Caddy: gleich).
pub const BERICHT_MAX_BYTES: usize = 32 * 1024;
/// Versiegelter Inhalt (base64url): mindestens das Siegel (16 Byte), höchstens
/// knapp unter der Sendungsgröße.
const TEXT_MIN_ZEICHEN: usize = 22;
const TEXT_MAX_ZEICHEN: usize = 30 * 1024;
/// So oft darf EIN Link im Bremsen-Fenster einwerfen (danach 429).
pub const EINWERFEN_MAX: usize = 30;
/// Höchstens so viele Berichte je Plan (gegen Vollschreiben).
pub const BERICHTE_MAX: i64 = 1000;
/// Höchstens so viele Bestätigungen in einem Aufruf.
pub const ABGEHOLT_MAX: usize = 200;

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_bericht (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            termin_id TEXT NOT NULL,
            person_id TEXT NOT NULL,
            termin_datum TEXT NOT NULL,
            link_id TEXT NOT NULL,
            fassung INTEGER NOT NULL DEFAULT 1,
            enc TEXT,
            inhalt TEXT,
            eingegangen_am TEXT NOT NULL DEFAULT (datetime('now')),
            abgeholt_am TEXT,
            PRIMARY KEY (konto_id, plan_id, termin_id, person_id)
        )",
    )
    .execute(pool)
    .await?;
    let mut verbindung = pool.acquire().await?;
    alte_aufraeumen(&mut verbindung, &oe::heute()).await?;
    Ok(())
}

/// Löscht Einträge, deren Vorstellung länger als AUFHEBEN_TAGE her ist – für
/// ALLE Teams (wie dispo_anfrage.rs: auch Teams, die Dispo nicht mehr öffnen).
pub async fn alte_aufraeumen(verbindung: &mut sqlx::SqliteConnection, heute: &str) -> Result<(), sqlx::Error> {
    let Some(grenze) = datum_lesen(heute).and_then(|d| d.checked_sub(time::Duration::days(AUFHEBEN_TAGE))) else {
        return Ok(());
    };
    sqlx::query("DELETE FROM dispo_bericht WHERE termin_datum < ?").bind(datum_text(grenze)).execute(&mut *verbindung).await?;
    Ok(())
}

/// Darf diese Person (Link) für diesen Abend heute einwerfen? -> Datum des Abends.
/// Gleiche Bedingung wie die Anzeige auf dem Handy (dispo_oeffentlich.rs,
/// TerminOeffentlich.abendspielleitung): Vorstellung + als Leitung eingetragen.
fn darf_einwerfen(g: &Gefunden, termin_id: &str, heute: &str) -> Option<String> {
    if !plan_id_ok(termin_id) {
        return None;
    }
    let t = g.paket["termine"].as_array()?.iter().find(|t| t["id"].as_str() == Some(termin_id))?;
    if t["art"].as_str() != Some("vorstellung") || t["abendspielleitung_id"].as_str() != Some(g.person_id.as_str()) {
        return None;
    }
    let datum = datum_lesen(t["datum"].as_str()?)?;
    let heute = datum_lesen(heute)?;
    let ende = datum.checked_add(time::Duration::days(EINWURF_TAGE))?;
    (datum <= heute && heute <= ende).then(|| datum_text(datum))
}

/// Nur base64url-Zeichen?
fn b64u(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Einmal-Schlüssel des Handys: P-256 unkomprimiert, 65 Byte = 87 Zeichen, „B…“.
fn enc_ok(s: &str) -> bool {
    s.len() == 87 && s.starts_with('B') && b64u(s)
}

fn inhalt_ok(s: &str) -> bool {
    (TEXT_MIN_ZEICHEN..=TEXT_MAX_ZEICHEN).contains(&s.len()) && b64u(s)
}

// ---- Einwerfen (Handy, öffentlich) -----------------------------------------------

#[derive(Deserialize)]
struct Einwurf {
    termin_id: String,
    enc: String,
    /// Versiegelter Inhalt (base64url). Heißt auf dem Handy „text“.
    text: String,
}

#[derive(Serialize)]
struct Eingeworfen {
    fassung: i64,
    eingegangen_am: String,
}

/// POST /api/dispo-oeffentlich/bericht – öffentlich über Caddy:
/// POST /mitwirken/bericht. Schlüssel wieder nur in der Kopfzeile X-Dispo-Link.
///
/// Reihenfolge wie bei den Antworten (dispo_anfrage.rs): erst der Link (jeder
/// Fehler bis dahin = dieselbe leere 404), dann die Bremse je Link.
///   410 Abend unbekannt / nicht deine Leitung / außerhalb der Frist (immer
///       dieselbe Antwort) · 413 zu groß · 415 kein JSON · 422 falsche Form ·
///   429 zu oft · 507 Briefkasten des Plans voll
pub async fn bericht_einwerfen(State(st): State<AppState>, headers: HeaderMap, body: Bytes) -> Response {
    einwerfen(&st, &headers, &body, &oe::heute()).await
}

pub async fn einwerfen(st: &AppState, headers: &HeaderMap, body: &[u8], heute: &str) -> Response {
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

    let topf = format!("bericht:{}", oe::fingerabdruck(schluessel));
    if oe::zu_oft(st, &topf, EINWERFEN_MAX) {
        return status(StatusCode::TOO_MANY_REQUESTS);
    }
    oe::merken(st, &topf); // jeder Versuch zählt
    if body.len() > BERICHT_MAX_BYTES {
        return status(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let json_kopf = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json"));
    if !json_kopf {
        return status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let Ok(e) = serde_json::from_slice::<Einwurf>(body) else {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    };
    let Some(termin_datum) = darf_einwerfen(&g, &e.termin_id, heute) else {
        return status(StatusCode::GONE);
    };
    if !enc_ok(&e.enc) || !inhalt_ok(&e.text) {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    }

    let fehler500 = |_| status(StatusCode::INTERNAL_SERVER_ERROR);
    let Ok(mut tx) = st.pool.begin().await else {
        return status(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let da: Option<i64> = match sqlx::query_scalar("SELECT 1 FROM dispo_bericht WHERE konto_id = ? AND plan_id = ? AND termin_id = ? AND person_id = ?")
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .bind(&e.termin_id)
        .bind(&g.person_id)
        .fetch_optional(&mut *tx)
        .await
    {
        Ok(x) => x,
        Err(x) => return fehler500(x),
    };
    if da.is_none() {
        let n: i64 = match sqlx::query_scalar("SELECT COUNT(*) FROM dispo_bericht WHERE konto_id = ? AND plan_id = ?")
            .bind(g.konto_id)
            .bind(&g.plan_id)
            .fetch_one(&mut *tx)
            .await
        {
            Ok(n) => n,
            Err(x) => return fehler500(x),
        };
        if n >= BERICHTE_MAX {
            return status(StatusCode::INSUFFICIENT_STORAGE);
        }
    }
    // Korrektur: ersetzt Inhalt UND Link (kam sie über einen erneuerten Link,
    // muss Dispo mit DESSEN Fingerabdruck öffnen), Fassung + 1, „abgeholt“ weg.
    let erg = sqlx::query_as::<_, (i64, String)>(
        "INSERT INTO dispo_bericht (konto_id, plan_id, termin_id, person_id, termin_datum, link_id, fassung, enc, inhalt, eingegangen_am, abgeholt_am)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, datetime('now'), NULL)
         ON CONFLICT(konto_id, plan_id, termin_id, person_id) DO UPDATE SET
            termin_datum = excluded.termin_datum, link_id = excluded.link_id,
            fassung = dispo_bericht.fassung + 1, enc = excluded.enc, inhalt = excluded.inhalt,
            eingegangen_am = excluded.eingegangen_am, abgeholt_am = NULL
         RETURNING fassung, eingegangen_am",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&e.termin_id)
    .bind(&g.person_id)
    .bind(&termin_datum)
    .bind(&g.link_id)
    .bind(&e.enc)
    .bind(&e.text)
    .fetch_one(&mut *tx)
    .await;
    let (fassung, eingegangen_am) = match erg {
        Ok(x) => x,
        Err(x) => return fehler500(x),
    };
    if let Err(x) = tx.commit().await {
        return fehler500(x);
    }
    let json = serde_json::to_string(&Eingeworfen { fassung, eingegangen_am }).unwrap_or_default();
    oe::schuetzen(([(header::CONTENT_TYPE, "application/json; charset=utf-8")], json).into_response())
}

// ---- Stand für die Handy-Seite -----------------------------------------------------

/// Was das Handy über SEINE Berichte erfährt (für „Kopie wegwerfen?“).
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct BerichtStand {
    pub termin_id: String,
    pub fassung: i64,
    pub eingegangen_am: String,
    /// Leer = liegt noch hier; sonst: Dispo hat ihn (UTC).
    pub abgeholt_am: String,
}

/// Die Berichte dieser Person in diesem Plan (ohne Inhalt).
pub async fn fuer_person(pool: &SqlitePool, g: &Gefunden) -> Vec<BerichtStand> {
    sqlx::query_as::<_, (String, i64, String, Option<String>)>(
        "SELECT termin_id, fassung, eingegangen_am, abgeholt_am FROM dispo_bericht
         WHERE konto_id = ? AND plan_id = ? AND person_id = ? ORDER BY termin_datum, termin_id",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&g.person_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|(termin_id, fassung, eingegangen_am, abgeholt_am)| BerichtStand { termin_id, fassung, eingegangen_am, abgeholt_am: abgeholt_am.unwrap_or_default() })
    .collect()
}

// ---- Abholen (Dispo, mTLS) ---------------------------------------------------------

#[derive(Serialize, Debug)]
pub struct BerichtAus {
    pub termin_id: String,
    pub person_id: String,
    /// Mit welchem Link er kam – Dispo nimmt dafür SEINEN gemerkten Fingerabdruck.
    pub link_id: String,
    pub fassung: i64,
    pub enc: String,
    pub text: String,
    pub eingegangen_am: String,
}

#[derive(Serialize, Debug)]
pub struct BerichteAntwort {
    pub berichte: Vec<BerichtAus>,
}

/// GET /api/dispo/:plan_id/berichte – alle noch nicht abgeholten Berichte.
/// Ändert nichts (auch ein zweites Dispo-Gerät kann nachsehen).
pub async fn berichte_lesen(State(st): State<AppState>, headers: HeaderMap, Path(plan_id): Path<String>) -> Result<Json<BerichteAntwort>, StatusCode> {
    let (konto_id, geraet_id) = dispo_geraet(&st.pool, &headers).await?;
    if !tempo_ok(&st, geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    berichte(&st.pool, konto_id, &plan_id, &oe::heute()).await.map(Json)
}

pub async fn berichte(pool: &SqlitePool, konto_id: i64, plan_id: &str, heute: &str) -> Result<BerichteAntwort, StatusCode> {
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let mut verbindung = pool.acquire().await.map_err(fehler500)?;
    alte_aufraeumen(&mut verbindung, heute).await.map_err(fehler500)?;
    let zeilen = sqlx::query_as::<_, (String, String, String, i64, String, String, String)>(
        "SELECT termin_id, person_id, link_id, fassung, enc, inhalt, eingegangen_am FROM dispo_bericht
         WHERE konto_id = ? AND plan_id = ? AND abgeholt_am IS NULL AND enc IS NOT NULL AND inhalt IS NOT NULL
         ORDER BY termin_datum, termin_id, person_id",
    )
    .bind(konto_id)
    .bind(plan_id)
    .fetch_all(&mut *verbindung)
    .await
    .map_err(fehler500)?;
    let berichte = zeilen
        .into_iter()
        .map(|(termin_id, person_id, link_id, fassung, enc, text, eingegangen_am)| BerichtAus { termin_id, person_id, link_id, fassung, enc, text, eingegangen_am })
        .collect();
    Ok(BerichteAntwort { berichte })
}

#[derive(Deserialize, Debug)]
pub struct Abgeholt {
    pub termin_id: String,
    pub person_id: String,
    pub fassung: i64,
}

#[derive(Deserialize, Debug)]
pub struct AbgeholtMeldung {
    pub abgeholt: Vec<Abgeholt>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct AbgeholtErgebnis {
    pub termin_id: String,
    pub person_id: String,
    /// "ok" | "neuer" (inzwischen kam eine Korrektur – die bleibt liegen) | "fehler"
    pub ergebnis: &'static str,
}

#[derive(Serialize, Debug)]
pub struct AbgeholtAntwort {
    pub ergebnisse: Vec<AbgeholtErgebnis>,
}

/// POST /api/dispo/:plan_id/berichte/abgeholt – „diese Fassungen sind sicher
/// bei mir“. Leert nur genau diese Fassung; eine neuere Korrektur bleibt.
/// Dispo ruft das erst NACH dem Öffnen und Speichern im Tresor auf (W5-4).
pub async fn berichte_abgeholt(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
    Json(body): Json<AbgeholtMeldung>,
) -> Result<Json<AbgeholtAntwort>, StatusCode> {
    let (konto_id, geraet_id) = dispo_geraet(&st.pool, &headers).await?;
    if !tempo_ok(&st, geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    if body.abgeholt.len() > ABGEHOLT_MAX {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    abgeholt(&st.pool, konto_id, &plan_id, &body).await.map(Json)
}

pub async fn abgeholt(pool: &SqlitePool, konto_id: i64, plan_id: &str, body: &AbgeholtMeldung) -> Result<AbgeholtAntwort, StatusCode> {
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let mut tx = pool.begin().await.map_err(fehler500)?;
    let mut ergebnisse = Vec::new();
    for a in &body.abgeholt {
        let kurz = |s: &str| s.chars().take(64).collect::<String>();
        if !plan_id_ok(&a.termin_id) || !plan_id_ok(&a.person_id) {
            ergebnisse.push(AbgeholtErgebnis { termin_id: kurz(&a.termin_id), person_id: kurz(&a.person_id), ergebnis: "fehler" });
            continue;
        }
        let geaendert = sqlx::query(
            "UPDATE dispo_bericht SET enc = NULL, inhalt = NULL, abgeholt_am = datetime('now')
             WHERE konto_id = ? AND plan_id = ? AND termin_id = ? AND person_id = ? AND fassung = ? AND abgeholt_am IS NULL",
        )
        .bind(konto_id)
        .bind(plan_id)
        .bind(&a.termin_id)
        .bind(&a.person_id)
        .bind(a.fassung)
        .execute(&mut *tx)
        .await
        .map_err(fehler500)?
        .rows_affected();
        let ergebnis = if geaendert == 1 {
            "ok"
        } else {
            // Schon abgeholt (z. B. zweimal gemeldet) = ok; neuere Fassung da = "neuer".
            let jetzt: Option<(i64, Option<String>)> = sqlx::query_as(
                "SELECT fassung, abgeholt_am FROM dispo_bericht WHERE konto_id = ? AND plan_id = ? AND termin_id = ? AND person_id = ?",
            )
            .bind(konto_id)
            .bind(plan_id)
            .bind(&a.termin_id)
            .bind(&a.person_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
            match jetzt {
                Some((f, Some(_))) if f == a.fassung => "ok",
                Some((f, _)) if f > a.fassung => "neuer",
                _ => "fehler",
            }
        };
        ergebnisse.push(AbgeholtErgebnis { termin_id: a.termin_id.clone(), person_id: a.person_id.clone(), ergebnis });
    }
    tx.commit().await.map_err(fehler500)?;
    Ok(AbgeholtAntwort { ergebnisse })
}

/// Plan zurückgezogen: alle Berichte weg (dispo.rs).
pub async fn plan_loeschen(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM dispo_bericht WHERE konto_id = ? AND plan_id = ?").bind(konto_id).bind(plan_id).execute(pool).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::{kopf, zwei_teams};
    use axum::body::to_bytes;
    use serde_json::{json, Value};

    const LEA: &str = "AAAAAAAAAAAAAAAAAAAAAA";
    const MAX: &str = "CCCCCCCCCCCCCCCCCCCCCC";
    const LEA_NEU: &str = "EEEEEEEEEEEEEEEEEEEEEE";
    const VORSTELLUNG: &str = "2027-01-20";
    /// Form wie vom Handy (für den Server ohnehin nur Zeichensalat).
    const SALAT: &str = "ZeichensalatZeichensalat01";

    fn paket() -> Value {
        json!({
            "format": "dispo-stufe3", "version": 1, "name": "Freie Bühne",
            "personen": [
                {"id": "lea", "rufname": "Lea", "abteilungen": [], "archiviert": false},
                {"id": "max", "rufname": "Max", "abteilungen": [], "archiviert": false}
            ],
            "spielstaetten": [], "produktionen": [],
            "termine": [
                {"id": "vor1", "art": "vorstellung", "datum": VORSTELLUNG, "von": "19:30", "bis": "22:00", "status": "fest", "abendspielleitung_id": "lea", "personen": ["lea", "max"]},
                {"id": "probe1", "art": "probe", "datum": VORSTELLUNG, "von": "10:00", "bis": "14:00", "status": "fest", "abendspielleitung_id": "lea", "personen": ["lea"]},
                {"id": "vor2", "art": "vorstellung", "datum": VORSTELLUNG, "von": "19:30", "bis": "22:00", "status": "fest", "abendspielleitung_id": "max", "personen": ["lea", "max"]}
            ]
        })
    }

    async fn link_anlegen(st: &AppState, id: &str, person: &str, s: &str, k: &str) {
        sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (1, ?, 'plan-a', ?, ?, ?, '2027-07-31')")
            .bind(id)
            .bind(person)
            .bind(oe::fingerabdruck(s))
            .bind(oe::fingerabdruck(k))
            .execute(&st.pool)
            .await
            .unwrap();
    }

    async fn bereit() -> AppState {
        let st = zwei_teams().await;
        sqlx::query("INSERT INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am) VALUES (1, 'plan-a', ?, 1, '2027-01-20 10:00:00')")
            .bind(paket().to_string())
            .execute(&st.pool)
            .await
            .unwrap();
        link_anlegen(&st, "wl-1", "lea", LEA, "BBBBBBBBBBBBBBBBBBBBBB").await;
        link_anlegen(&st, "wl-2", "max", MAX, "DDDDDDDDDDDDDDDDDDDDDD").await;
        st
    }

    fn kopf_mit(s: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(oe::SCHLUESSEL_KOPF, s.parse().unwrap());
        h.insert("x-real-ip", "203.0.113.7".parse().unwrap());
        h.insert(header::CONTENT_TYPE, "application/json".parse().unwrap());
        h
    }

    fn einwurf(termin: &str, inhalt: &str) -> Value {
        json!({"termin_id": termin, "enc": format!("B{}", "q".repeat(86)), "text": inhalt})
    }

    async fn senden_am(st: &AppState, s: &str, body: Value, heute: &str) -> (StatusCode, Value) {
        let r = einwerfen(st, &kopf_mit(s), body.to_string().as_bytes(), heute).await;
        let status = r.status();
        let b = to_bytes(r.into_body(), 1 << 20).await.unwrap();
        (status, serde_json::from_slice(&b).unwrap_or(Value::Null))
    }
    async fn senden(st: &AppState, s: &str, body: Value) -> (StatusCode, Value) {
        senden_am(st, s, body, VORSTELLUNG).await
    }

    type Zeile = (String, String, String, i64, Option<String>, Option<String>);
    async fn zeilen(st: &AppState) -> Vec<Zeile> {
        sqlx::query_as("SELECT termin_id, person_id, link_id, fassung, inhalt, abgeholt_am FROM dispo_bericht ORDER BY termin_id, person_id")
            .fetch_all(&st.pool)
            .await
            .unwrap()
    }

    fn melde(fassung: i64) -> AbgeholtMeldung {
        AbgeholtMeldung { abgeholt: vec![Abgeholt { termin_id: "vor1".into(), person_id: "lea".into(), fassung }] }
    }

    #[tokio::test]
    async fn einwerfen_und_korrigieren() {
        let st = bereit().await;
        let (s, v) = senden(&st, LEA, einwurf("vor1", SALAT)).await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(v["fassung"], 1);
        assert!(v["eingegangen_am"].as_str().unwrap().starts_with("20"));
        // Korrektur ersetzt (eine Zeile), Fassung zählt hoch.
        let (s, v) = senden(&st, LEA, einwurf("vor1", "KorrekturKorrekturKorr02")).await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(v["fassung"], 2);
        let z = zeilen(&st).await;
        assert_eq!(z.len(), 1);
        assert_eq!((z[0].0.as_str(), z[0].1.as_str(), z[0].2.as_str(), z[0].3), ("vor1", "lea", "wl-1", 2));
        assert_eq!(z[0].4.as_deref(), Some("KorrekturKorrekturKorr02"));
    }

    #[tokio::test]
    async fn nur_die_abendspielleitung_dieser_vorstellung() {
        let st = bereit().await;
        // Max ist bei vor1 dabei, aber nicht Leitung. probe1 hat eine Leitung
        // eingetragen, ist aber keine Vorstellung. Dazu: unbekannt, fremd, Unsinn.
        for (wer, termin) in [(MAX, "vor1"), (LEA, "probe1"), (LEA, "gibts-nicht"), (LEA, "vor2"), (LEA, "../x")] {
            assert_eq!(senden(&st, wer, einwurf(termin, SALAT)).await.0, StatusCode::GONE, "{termin}");
        }
        assert!(zeilen(&st).await.is_empty());
        assert_eq!(senden(&st, MAX, einwurf("vor2", SALAT)).await.0, StatusCode::OK, "Max leitet vor2");
    }

    #[tokio::test]
    async fn nur_vom_vorstellungstag_bis_sieben_tage_danach() {
        let st = bereit().await;
        for (heute, erwartet) in [("2027-01-19", StatusCode::GONE), ("2027-01-20", StatusCode::OK), ("2027-01-27", StatusCode::OK), ("2027-01-28", StatusCode::GONE)] {
            assert_eq!(senden_am(&st, LEA, einwurf("vor1", SALAT), heute).await.0, erwartet, "{heute}");
        }
    }

    #[tokio::test]
    async fn link_zuerst_dann_form() {
        let st = bereit().await;
        for s in ["ZZZZZZZZZZZZZZZZZZZZZZ", "kurz", ""] {
            let r = einwerfen(&st, &kopf_mit(s), einwurf("vor1", SALAT).to_string().as_bytes(), VORSTELLUNG).await;
            assert_eq!(r.status(), StatusCode::NOT_FOUND);
            assert!(to_bytes(r.into_body(), 1024).await.unwrap().is_empty());
        }
        let enc_gut = format!("B{}", "q".repeat(86));
        for kaputt in [
            json!({"termin_id": "vor1", "enc": "A".repeat(87), "text": SALAT}),
            json!({"termin_id": "vor1", "enc": format!("B{}", "q".repeat(85)), "text": SALAT}),
            json!({"termin_id": "vor1", "enc": enc_gut, "text": "kurz"}),
            json!({"termin_id": "vor1", "enc": enc_gut, "text": "Zeichen salat mit Leer"}),
            json!({"termin_id": "vor1", "enc": enc_gut, "text": "x".repeat(TEXT_MAX_ZEICHEN + 1)}),
            json!({"termin_id": "vor1", "enc": enc_gut}),
        ] {
            let (s, _) = senden(&st, LEA, kaputt.clone()).await;
            assert!(s == StatusCode::UNPROCESSABLE_ENTITY || s == StatusCode::PAYLOAD_TOO_LARGE, "{s} {kaputt}");
        }
        let mut h = kopf_mit(LEA);
        h.insert(header::CONTENT_TYPE, "text/plain".parse().unwrap());
        assert_eq!(einwerfen(&st, &h, b"{}", VORSTELLUNG).await.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        let gross = vec![b' '; BERICHT_MAX_BYTES + 1];
        assert_eq!(einwerfen(&st, &kopf_mit(LEA), &gross, VORSTELLUNG).await.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert!(zeilen(&st).await.is_empty());
        // Unbekannte Felder (z. B. Klartext) werden nie gespeichert.
        let mut mit_klartext = einwurf("vor1", SALAT);
        mit_klartext["vorkommnisse"] = json!("GEHEIM");
        assert_eq!(senden(&st, LEA, mit_klartext).await.0, StatusCode::OK);
        let alles: String = sqlx::query_scalar("SELECT termin_id || person_id || link_id || enc || inhalt FROM dispo_bericht").fetch_one(&st.pool).await.unwrap();
        assert!(!alles.contains("GEHEIM"));
    }

    #[tokio::test]
    async fn bremse_je_link() {
        let st = bereit().await;
        for _ in 0..EINWERFEN_MAX {
            assert_eq!(senden(&st, LEA, einwurf("vor1", SALAT)).await.0, StatusCode::OK);
        }
        assert_eq!(senden(&st, LEA, einwurf("vor1", SALAT)).await.0, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(senden(&st, MAX, einwurf("vor2", SALAT)).await.0, StatusCode::OK, "anderer Link unberührt");
    }

    #[tokio::test]
    async fn korrektur_ueber_neuen_link_nimmt_dessen_kennung() {
        let st = bereit().await;
        senden(&st, LEA, einwurf("vor1", SALAT)).await;
        sqlx::query("UPDATE dispo_link SET gesperrt_am = '2027-01-21', seite_hash = NULL, kalender_hash = NULL WHERE link_id = 'wl-1'")
            .execute(&st.pool)
            .await
            .unwrap();
        // Alter Link gesperrt: Einwerfen geht nicht mehr – der Bericht bleibt.
        assert_eq!(senden(&st, LEA, einwurf("vor1", SALAT)).await.0, StatusCode::NOT_FOUND);
        assert_eq!(zeilen(&st).await.len(), 1);
        link_anlegen(&st, "wl-3", "lea", LEA_NEU, "FFFFFFFFFFFFFFFFFFFFFF").await;
        assert_eq!(senden(&st, LEA_NEU, einwurf("vor1", "UeberNeuenLinkUeberNeu03")).await.0, StatusCode::OK);
        let z = zeilen(&st).await;
        assert_eq!((z[0].2.as_str(), z[0].3), ("wl-3", 2));
    }

    #[tokio::test]
    async fn abholen_und_bestaetigen() {
        let st = bereit().await;
        senden(&st, LEA, einwurf("vor1", SALAT)).await;
        st.schreib.lock().unwrap().clear();
        let b = berichte_lesen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into())).await.unwrap().0;
        assert_eq!(b.berichte.len(), 1);
        let x = &b.berichte[0];
        assert_eq!((x.termin_id.as_str(), x.person_id.as_str(), x.link_id.as_str(), x.fassung, x.text.as_str()), ("vor1", "lea", "wl-1", 1, SALAT));
        // Lesen ändert nichts.
        assert_eq!(berichte(&st.pool, 1, "plan-a", VORSTELLUNG).await.unwrap().berichte.len(), 1);

        // Inzwischen kam eine Korrektur: Bestätigung für Fassung 1 lässt Fassung 2 liegen.
        senden(&st, LEA, einwurf("vor1", "KorrekturKorrekturKorr02")).await;
        assert_eq!(abgeholt(&st.pool, 1, "plan-a", &melde(1)).await.unwrap().ergebnisse[0].ergebnis, "neuer");
        assert_eq!(zeilen(&st).await[0].4.as_deref(), Some("KorrekturKorrekturKorr02"));

        // Fassung 2 bestätigt: Zeichensalat weg, „abgeholt“ gemerkt; zweimal = ok.
        assert_eq!(abgeholt(&st.pool, 1, "plan-a", &melde(2)).await.unwrap().ergebnisse[0].ergebnis, "ok");
        assert_eq!(abgeholt(&st.pool, 1, "plan-a", &melde(2)).await.unwrap().ergebnisse[0].ergebnis, "ok");
        let z = zeilen(&st).await;
        assert_eq!(z[0].4, None);
        assert!(z[0].5.is_some());
        let enc: Option<String> = sqlx::query_scalar("SELECT enc FROM dispo_bericht").fetch_one(&st.pool).await.unwrap();
        assert_eq!(enc, None);
        assert!(berichte(&st.pool, 1, "plan-a", VORSTELLUNG).await.unwrap().berichte.is_empty());

        // Neue Korrektur nach dem Abholen: liegt wieder bereit (Fassung 3).
        senden(&st, LEA, einwurf("vor1", "NochEineKorrekturNochE04")).await;
        let b = berichte(&st.pool, 1, "plan-a", VORSTELLUNG).await.unwrap().berichte;
        assert_eq!((b.len(), b[0].fassung), (1, 3));
    }

    #[tokio::test]
    async fn fremdes_team_sieht_und_loescht_nichts() {
        let st = bereit().await;
        senden(&st, LEA, einwurf("vor1", SALAT)).await;
        st.schreib.lock().unwrap().clear();
        let f = berichte_lesen(State(st.clone()), kopf(b"team-2"), Path("plan-a".into())).await.unwrap().0;
        assert!(f.berichte.is_empty());
        let e = berichte_abgeholt(State(st.clone()), kopf(b"team-2"), Path("plan-a".into()), Json(melde(1))).await.unwrap().0;
        assert_eq!(e.ergebnisse[0].ergebnis, "fehler");
        assert_eq!(zeilen(&st).await[0].4.as_deref(), Some(SALAT));
        assert!(berichte_lesen(State(st.clone()), HeaderMap::new(), Path("plan-a".into())).await.is_err(), "ohne Ausweis");
    }

    #[tokio::test]
    async fn handy_sieht_nur_den_stand_seiner_berichte() {
        let st = bereit().await;
        senden(&st, LEA, einwurf("vor1", SALAT)).await;
        senden(&st, MAX, einwurf("vor2", SALAT)).await;
        let lesen = || async {
            let r = oe::seite_antwort(&st, &kopf_mit(LEA), VORSTELLUNG).await;
            serde_json::from_slice::<Value>(&to_bytes(r.into_body(), 1 << 20).await.unwrap()).unwrap()
        };
        let v = lesen().await;
        let b = v["berichte"].as_array().unwrap();
        assert_eq!(b.len(), 1, "nur Leas eigener");
        assert_eq!((b[0]["termin_id"].as_str(), b[0]["fassung"].as_i64(), b[0]["abgeholt_am"].as_str()), (Some("vor1"), Some(1), Some("")));
        assert!(!v.to_string().contains(SALAT), "nie der Inhalt");
        abgeholt(&st.pool, 1, "plan-a", &melde(1)).await.unwrap();
        assert!(lesen().await["berichte"][0]["abgeholt_am"].as_str().unwrap().starts_with("20"));
    }

    #[tokio::test]
    async fn aufraeumen_und_plan_zurueckgezogen() {
        let st = bereit().await;
        senden(&st, LEA, einwurf("vor1", SALAT)).await;
        // 60 Tage nach dem 20.01.2027 noch da, danach weg – für alle Teams.
        berichte(&st.pool, 1, "plan-a", "2027-03-21").await.unwrap();
        assert_eq!(zeilen(&st).await.len(), 1);
        berichte(&st.pool, 2, "plan-x", "2027-03-22").await.unwrap();
        assert!(zeilen(&st).await.is_empty());
        // Plan zurückgezogen: alles weg.
        senden(&st, LEA, einwurf("vor1", SALAT)).await;
        plan_loeschen(&st.pool, 1, "plan-a").await.unwrap();
        assert!(zeilen(&st).await.is_empty());
    }
}

