//! Dispo 3000 – Links für Mitwirkende, Server-Teil (D3, Web-App W2a).
//!
//! WAS: Ein Dispo-Planungsrechner meldet hier die persönlichen Links seiner
//! Mitwirkenden an (und sperrt sie wieder). Gespeichert wird je Link nur:
//! Kennung, Person, Plan, „gültig bis“ und zwei FINGERABDRÜCKE (SHA-256) der
//! Schlüssel – nie die Schlüssel selbst. Wer die Datenbank liest, kann damit
//! keinen Link nachbauen. Die öffentlichen Lesewege für Handy-Seite und
//! Kalender-Abo stehen in dispo_oeffentlich.rs.
//!
//! WARUM einzeln je Link-Kennung statt „die ganze Liste ersetzen“: Alle
//! Dispo-Geräte eines Teams teilen denselben Plan, aber nur das Gerät, das
//! einen Link angelegt hat, kennt dessen Schlüssel. Würde jedes Teilen die
//! Liste ersetzen, löschte ein anderes Gerät alle Links. Darum: anmelden und
//! sperren je Kennung; ein gesperrter Link bleibt als „Grabstein“ stehen und
//! lässt sich NIE wieder anmelden (auch nicht aus einer alten Sicherung).
//!
//! WER: nur Dispo-Geräte des Teams (mTLS über :8443, `dispo_geraet`).

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqlitePool;

use crate::dispo::plan_id_ok;
use crate::{abo_gate_ok, dispo_geraet, tempo_ok, AppState};

/// Höchstens so viele Links (inkl. gesperrter) je Team.
pub const LINKS_MAX: i64 = 3000;
/// Höchstens so viele Einträge in einem Aufruf.
pub const ABGLEICH_MAX: usize = 500;

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    // seite_hash/kalender_hash sind NULL, sobald der Link gesperrt ist.
    // UNIQUE: ein Fingerabdruck gehört genau zu einem Link (SQLite erlaubt
    // dabei beliebig viele NULL).
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_link (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            link_id TEXT NOT NULL,
            plan_id TEXT NOT NULL,
            person_id TEXT NOT NULL DEFAULT '',
            seite_hash TEXT UNIQUE,
            kalender_hash TEXT UNIQUE,
            gueltig_bis TEXT NOT NULL DEFAULT '',
            gesperrt_am TEXT,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, link_id)
        )",
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Kennungen (Link, Person): wie Plan-Kennungen.
fn kennung_ok(s: &str) -> bool {
    plan_id_ok(s)
}

/// Genau 64 Kleinbuchstaben-Hex-Zeichen = ein SHA-256-Fingerabdruck. So kann
/// nicht aus Versehen ein echter Schlüssel (22 Zeichen) gespeichert werden.
pub fn fingerabdruck_ok(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn datum_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

#[derive(Deserialize, Debug, Clone)]
pub struct LinkMelden {
    pub link_id: String,
    pub person_id: String,
    pub seite_hash: String,
    pub kalender_hash: String,
    pub gueltig_bis: String,
}

impl LinkMelden {
    fn ok(&self) -> bool {
        kennung_ok(&self.link_id)
            && kennung_ok(&self.person_id)
            && fingerabdruck_ok(&self.seite_hash)
            && fingerabdruck_ok(&self.kalender_hash)
            && self.seite_hash != self.kalender_hash
            && datum_ok(&self.gueltig_bis)
    }
}

#[derive(Deserialize, Debug)]
pub struct Abgleich {
    #[serde(default)]
    pub melden: Vec<LinkMelden>,
    #[serde(default)]
    pub sperren: Vec<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Ergebnis {
    pub link_id: String,
    /// "ok" | "gesperrt" (war schon gesperrt – nie wieder anmeldbar) | "fehler"
    pub ergebnis: &'static str,
}

#[derive(Serialize, Debug)]
pub struct AbgleichAntwort {
    pub ergebnisse: Vec<Ergebnis>,
}

/// POST /api/dispo/:plan_id/links – Links anmelden/ändern und sperren, alles
/// in EINEM Aufruf (die Tempo-Bremse zählt ihn einmal).
pub async fn links_abgleichen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
    Json(body): Json<Abgleich>,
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
    if body.melden.len() + body.sperren.len() > ABGLEICH_MAX {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let mut tx = st.pool.begin().await.map_err(fehler500)?;
    let mut ergebnisse = Vec::new();

    // Erst sperren (Sicherheit geht vor), dann anmelden.
    for id in &body.sperren {
        if !kennung_ok(id) {
            ergebnisse.push(Ergebnis { link_id: id.chars().take(64).collect(), ergebnis: "fehler" });
            continue;
        }
        let da: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_link WHERE konto_id = ? AND link_id = ?")
            .bind(konto_id)
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
        if da.is_some() {
            sqlx::query(
                "UPDATE dispo_link SET seite_hash = NULL, kalender_hash = NULL,
                    gesperrt_am = COALESCE(gesperrt_am, date('now')), geaendert_am = datetime('now')
                 WHERE konto_id = ? AND link_id = ?",
            )
            .bind(konto_id)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(fehler500)?;
        } else {
            // Unbekannt: trotzdem einen Grabstein setzen – so kann diese
            // Kennung später nie angemeldet werden.
            if !platz_frei(&mut tx, konto_id).await? {
                ergebnisse.push(Ergebnis { link_id: id.clone(), ergebnis: "fehler" });
                continue;
            }
            sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, gesperrt_am) VALUES (?, ?, ?, date('now'))")
                .bind(konto_id)
                .bind(id)
                .bind(&plan_id)
                .execute(&mut *tx)
                .await
                .map_err(fehler500)?;
        }
        ergebnisse.push(Ergebnis { link_id: id.clone(), ergebnis: "ok" });
    }

    for m in &body.melden {
        if !m.ok() {
            ergebnisse.push(Ergebnis { link_id: m.link_id.chars().take(64).collect(), ergebnis: "fehler" });
            continue;
        }
        let alt = sqlx::query_as::<_, (Option<String>, Option<String>, Option<String>)>(
            "SELECT seite_hash, kalender_hash, gesperrt_am FROM dispo_link WHERE konto_id = ? AND link_id = ?",
        )
        .bind(konto_id)
        .bind(&m.link_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(fehler500)?;
        let ergebnis = match alt {
            Some((_, _, Some(_))) => "gesperrt",
            // Gleicher Link: nur „gültig bis“ (und Plan) dürfen sich ändern.
            Some((Some(s), Some(k), None)) if s == m.seite_hash && k == m.kalender_hash => {
                sqlx::query(
                    "UPDATE dispo_link SET gueltig_bis = ?, plan_id = ?, person_id = ?, geaendert_am = datetime('now')
                     WHERE konto_id = ? AND link_id = ?",
                )
                .bind(&m.gueltig_bis)
                .bind(&plan_id)
                .bind(&m.person_id)
                .bind(konto_id)
                .bind(&m.link_id)
                .execute(&mut *tx)
                .await
                .map_err(fehler500)?;
                "ok"
            }
            // Gleiche Kennung, andere Schlüssel: nie still ersetzen.
            Some(_) => "fehler",
            None => {
                if !platz_frei(&mut tx, konto_id).await? {
                    "fehler"
                } else {
                    // Fingerabdruck schon vergeben (auch in einem anderen
                    // Team): UNIQUE schlägt an -> fehler, nichts überschrieben.
                    let r = sqlx::query(
                        "INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis)
                         VALUES (?, ?, ?, ?, ?, ?, ?)",
                    )
                    .bind(konto_id)
                    .bind(&m.link_id)
                    .bind(&plan_id)
                    .bind(&m.person_id)
                    .bind(&m.seite_hash)
                    .bind(&m.kalender_hash)
                    .bind(&m.gueltig_bis)
                    .execute(&mut *tx)
                    .await;
                    if r.is_ok() { "ok" } else { "fehler" }
                }
            }
        };
        ergebnisse.push(Ergebnis { link_id: m.link_id.clone(), ergebnis });
    }
    tx.commit().await.map_err(fehler500)?;
    // Gesperrte (oder einer anderen Person zugeordnete) Links: Push-Adressen weg (Push B1a).
    crate::dispo_push::aufraeumen(&st.pool, &crate::dispo_oeffentlich::heute()).await.map_err(fehler500)?;
    Ok(Json(AbgleichAntwort { ergebnisse }))
}

async fn platz_frei(tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>, konto_id: i64) -> Result<bool, StatusCode> {
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_link WHERE konto_id = ?")
        .bind(konto_id)
        .fetch_one(&mut **tx)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(n < LINKS_MAX)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::{kopf, zwei_teams};

    fn fp(c: char) -> String {
        c.to_string().repeat(64)
    }
    fn link(id: &str, s: char, k: char, bis: &str) -> LinkMelden {
        LinkMelden { link_id: id.into(), person_id: "lea".into(), seite_hash: fp(s), kalender_hash: fp(k), gueltig_bis: bis.into() }
    }
    async fn abgleichen(st: &AppState, team: &[u8], melden: Vec<LinkMelden>, sperren: Vec<&str>) -> Vec<(String, &'static str)> {
        st.schreib.lock().unwrap().clear();
        let a = links_abgleichen(
            State(st.clone()),
            kopf(team),
            Path("plan-1".into()),
            Json(Abgleich { melden, sperren: sperren.into_iter().map(String::from).collect() }),
        )
        .await
        .unwrap();
        a.0.ergebnisse.into_iter().map(|e| (e.link_id, e.ergebnis)).collect()
    }
    async fn zeile(st: &AppState, id: &str) -> Option<(Option<String>, Option<String>, String, Option<String>)> {
        sqlx::query_as("SELECT seite_hash, kalender_hash, gueltig_bis, gesperrt_am FROM dispo_link WHERE link_id = ?")
            .bind(id)
            .fetch_optional(&st.pool)
            .await
            .unwrap()
    }

    #[test]
    fn nur_fingerabdruecke_werden_angenommen() {
        assert!(fingerabdruck_ok(&fp('a')));
        // Ein echter Link-Schlüssel (22 Zeichen Base64url) ist KEIN Fingerabdruck.
        assert!(!fingerabdruck_ok("SRJ2tv1VEy3h_MQ_4qHckQ"));
        assert!(!fingerabdruck_ok(&fp('A')));
        assert!(!fingerabdruck_ok(&"a".repeat(63)));
        assert!(!link("wl-1", 'a', 'a', "2027-07-31").ok(), "beide gleich");
        assert!(!link("wl-1", 'a', 'b', "31.07.2027").ok());
        assert!(!link("../x", 'a', 'b', "2027-07-31").ok());
        assert!(link("wl-1", 'a', 'b', "2027-07-31").ok());
    }

    #[tokio::test]
    async fn anmelden_verlaengern_sperren_nie_wieder() {
        let st = zwei_teams().await;
        let t = b"team-1";
        assert_eq!(abgleichen(&st, t, vec![link("wl-1", 'a', 'b', "2027-07-31")], vec![]).await, vec![("wl-1".into(), "ok")]);
        // Verlängern: gleicher Link, neues Datum.
        assert_eq!(abgleichen(&st, t, vec![link("wl-1", 'a', 'b', "2027-12-31")], vec![]).await[0].1, "ok");
        assert_eq!(zeile(&st, "wl-1").await.unwrap().2, "2027-12-31");
        // Gleiche Kennung mit anderen Schlüsseln: abgelehnt, nichts ersetzt.
        assert_eq!(abgleichen(&st, t, vec![link("wl-1", 'c', 'd', "2027-12-31")], vec![]).await[0].1, "fehler");
        assert_eq!(zeile(&st, "wl-1").await.unwrap().0, Some(fp('a')));
        // Sperren: Fingerabdrücke weg, Grabstein bleibt.
        assert_eq!(abgleichen(&st, t, vec![], vec!["wl-1"]).await[0].1, "ok");
        let z = zeile(&st, "wl-1").await.unwrap();
        assert_eq!((z.0, z.1), (None, None));
        assert!(z.3.is_some());
        // Nie wieder anmelden (z. B. aus einer alten Sicherung).
        assert_eq!(abgleichen(&st, t, vec![link("wl-1", 'a', 'b', "2027-07-31")], vec![]).await[0].1, "gesperrt");
        assert_eq!(zeile(&st, "wl-1").await.unwrap().0, None);
        // Sperren einer unbekannten Kennung: Grabstein, danach nicht anmeldbar.
        assert_eq!(abgleichen(&st, t, vec![], vec!["wl-2"]).await[0].1, "ok");
        assert_eq!(abgleichen(&st, t, vec![link("wl-2", 'e', 'f', "2027-07-31")], vec![]).await[0].1, "gesperrt");
        // Im selben Aufruf sperren und anmelden: Sperre gewinnt.
        let r = abgleichen(&st, t, vec![link("wl-3", '1', '2', "2027-07-31")], vec!["wl-3"]).await;
        assert_eq!(r, vec![("wl-3".into(), "ok"), ("wl-3".into(), "gesperrt")]);
    }

    #[tokio::test]
    async fn sperren_loescht_die_push_adresse() {
        let st = zwei_teams().await;
        let t = b"team-1";
        let paket = serde_json::json!({"personen": [{"id": "lea", "rufname": "Lea", "archiviert": false}]});
        sqlx::query("INSERT INTO dispo_plan (konto_id, plan_id, stufe3_json, version) VALUES (1, 'plan-1', ?, 1)")
            .bind(paket.to_string())
            .execute(&st.pool)
            .await
            .unwrap();
        abgleichen(&st, t, vec![link("wl-1", 'a', 'b', "2099-12-31")], vec![]).await;
        sqlx::query("INSERT INTO dispo_push (konto_id, link_id, plan_id, person_id, adresse, p256dh, auth) VALUES (1, 'wl-1', 'plan-1', 'lea', 'https://fcm.googleapis.com/x', 'p', 'a')")
            .execute(&st.pool)
            .await
            .unwrap();
        let anzahl = || async { sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM dispo_push").fetch_one(&st.pool).await.unwrap() };
        abgleichen(&st, t, vec![link("wl-1", 'a', 'b', "2099-12-31")], vec![]).await;
        assert_eq!(anzahl().await, 1, "Verlängern lässt sie stehen");
        abgleichen(&st, t, vec![], vec!["wl-1"]).await;
        assert_eq!(anzahl().await, 0, "Sperren nimmt sie mit");
    }

    #[tokio::test]
    async fn teams_getrennt_und_fingerabdruck_einmalig() {
        let st = zwei_teams().await;
        assert_eq!(abgleichen(&st, b"team-1", vec![link("wl-1", 'a', 'b', "2027-07-31")], vec![]).await[0].1, "ok");
        // Team 2 kann den Link von Team 1 weder sperren noch übernehmen.
        assert_eq!(abgleichen(&st, b"team-2", vec![], vec!["wl-1"]).await[0].1, "ok"); // eigener Grabstein in Team 2
        assert_eq!(zeile_team(&st, 1, "wl-1").await.0, Some(fp('a')), "Team 1 unberührt");
        // Derselbe Fingerabdruck in einem anderen Team: abgelehnt.
        assert_eq!(abgleichen(&st, b"team-2", vec![link("wl-9", 'a', 'c', "2027-07-31")], vec![]).await[0].1, "fehler");
    }
    async fn zeile_team(st: &AppState, konto: i64, id: &str) -> (Option<String>,) {
        sqlx::query_as("SELECT seite_hash FROM dispo_link WHERE konto_id = ? AND link_id = ?")
            .bind(konto)
            .bind(id)
            .fetch_one(&st.pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn ohne_dispo_ausweis_nichts_und_grenzen() {
        let st = zwei_teams().await;
        let leer = || Json(Abgleich { melden: vec![], sperren: vec![] });
        assert_eq!(
            links_abgleichen(State(st.clone()), HeaderMap::new(), Path("plan-1".into()), leer()).await.unwrap_err(),
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            links_abgleichen(State(st.clone()), kopf(b"team-1"), Path("../x".into()), leer()).await.unwrap_err(),
            StatusCode::BAD_REQUEST
        );
        let viele = Json(Abgleich { melden: vec![], sperren: vec!["x".into(); ABGLEICH_MAX + 1] });
        assert_eq!(
            links_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-1".into()), viele).await.unwrap_err(),
            StatusCode::PAYLOAD_TOO_LARGE
        );
        // Antrag-Gerät desselben Teams: kein Zugriff.
        sqlx::query("UPDATE geraet SET app = 'antrag' WHERE nutzer_id = 1").execute(&st.pool).await.unwrap();
        assert_eq!(
            links_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-1".into()), leer()).await.unwrap_err(),
            StatusCode::FORBIDDEN
        );
    }
}
