//! Dispo 3000 – Meldungen aufs Handy der Mitwirkenden, Teil 1: Push-Adresse
//! speichern (Push B1a, Plan docs-intern/dispo-push-bauplan.md).
//!
//! WAS: Eine Mitwirkende tippt auf ihrer Handy-Seite „Benachrichtigungen
//! einschalten“. Ihr Handy holt sich beim Push-Dienst (Google, Apple, Mozilla
//! oder Microsoft) eine Push-Adresse und schickt sie hierher. Der Server merkt
//! sie sich JE LINK und schickt später (B1b/B1c) eine kurze Meldung dorthin,
//! wenn die Disposition etwas Neues für diese Person hat.
//!
//! WAS gespeichert wird (Stufe 3, freigegeben vom Nutzer am 07.12.2026,
//! CLAUDE.md Punkt 4 „Push-Adresse je Link“): die Push-Adresse (eine lange
//! https-Adresse beim Push-Dienst) und zwei ÖFFENTLICHE Schlüssel des Handys
//! (p256dh, auth – damit verschlüsselt der Server die Meldung so, dass nur
//! dieses Handy sie lesen kann). Dazu Link, Plan, Person – nie den Link-
//! Schlüssel selbst.
//!
//! WANN sie verschwindet (aufraeumen / personen_aufraeumen):
//!   - Person schaltet aus;
//!   - Link gesperrt oder abgelaufen, oder einer anderen Person/einem anderen
//!     Plan zugeordnet;
//!   - Plan zurückgezogen;
//!   - Person nicht mehr im geteilten Plan (oder archiviert);
//!   - (B1c) der Push-Dienst meldet „diese Adresse gibt es nicht mehr“.
//!
//! WARUM nur bekannte Push-Dienste: Die Adresse kommt vom Handy, also von
//! außen. Ließe der Server jede Adresse zu, könnte jemand mit einem Link den
//! Server dazu bringen, beliebige Rechner anzusprechen (auch solche im
//! eigenen Netz). Darum nur https und nur die Rechner der vier großen
//! Push-Dienste.
//!
//! WER: öffentlich über Caddy (POST /mitwirken/push) mit dem Seiten-Schlüssel
//! in der Kopfzeile X-Dispo-Link – wie die Zu-/Absagen.

use axum::{
    body::Bytes,
    extract::State,
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::Value;
use sqlx::sqlite::SqlitePool;

use crate::dispo_oeffentlich::{self as oe, Art};
use crate::AppState;

/// So viele Geräte darf EIN Link angemeldet haben (Handy + Tablet …). Ein
/// weiteres verdrängt das älteste – z. B. nach Neuinstallation der Seite.
pub const GERAETE_JE_LINK: i64 = 3;
/// So groß darf eine Anmeldung höchstens sein (Caddy: 4 KB).
pub const PUSH_MAX_BYTES: usize = 2 * 1024;
/// Längste Push-Adresse (die üblichen sind 150–500 Zeichen).
pub const ADRESSE_MAX: usize = 1024;
/// So oft darf EIN Link im Bremsen-Fenster ein-/ausschalten (danach 429).
pub const SCHALTEN_MAX: usize = 20;

/// Rechner der Push-Dienste (der Name selbst oder ein Unter-Name davon):
/// Chrome/Android, Firefox, Safari/iPhone, Edge.
const DIENSTE: [&str; 4] = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    // Ein Handy hat EINE Push-Adresse für die ganze Handy-Seite – auch wenn es
    // Links von zwei Theatern kennt. Darum gehört die Adresse zum Schlüssel.
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_push (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            link_id TEXT NOT NULL,
            plan_id TEXT NOT NULL,
            person_id TEXT NOT NULL,
            adresse TEXT NOT NULL,
            p256dh TEXT NOT NULL,
            auth TEXT NOT NULL,
            angelegt_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, link_id, adresse)
        )",
    )
    .execute(pool)
    .await?;
    aufraeumen(pool, &oe::heute()).await?;
    Ok(())
}

/// Ist das eine Adresse bei einem der bekannten Push-Dienste? Nur https, kein
/// eigener Port, keine Anmeldedaten in der Adresse, nur druckbare ASCII-Zeichen.
pub fn adresse_ok(s: &str) -> bool {
    if s.len() > ADRESSE_MAX || !s.bytes().all(|b| (0x21..0x7f).contains(&b)) {
        return false;
    }
    let Some(rest) = s.strip_prefix("https://") else {
        return false;
    };
    let rechner = rest.split(['/', '?', '#']).next().unwrap_or("");
    if rechner.is_empty() || rechner.contains(['@', ':', '\\', '%']) || rest.len() == rechner.len() {
        return false;
    }
    let rechner = rechner.to_ascii_lowercase();
    DIENSTE.iter().any(|d| rechner == *d || rechner.ends_with(&format!(".{d}")))
}

/// base64url ohne Füllzeichen, genau `laenge` Bytes.
fn schluessel_ok(s: &str, laenge: usize) -> Option<Vec<u8>> {
    use base64::Engine as _;
    let b = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s).ok()?;
    (b.len() == laenge).then_some(b)
}

/// p256dh: öffentlicher Schlüssel (P-256, unkomprimiert: 65 Byte, beginnt mit 4).
pub fn p256dh_ok(s: &str) -> bool {
    schluessel_ok(s, 65).is_some_and(|b| b[0] == 4)
}

/// auth: 16 zufällige Byte des Handys.
pub fn auth_ok(s: &str) -> bool {
    schluessel_ok(s, 16).is_some()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Schalten {
    an: bool,
    adresse: String,
    #[serde(default)]
    p256dh: String,
    #[serde(default)]
    auth: String,
}

/// POST /api/dispo-oeffentlich/push (über Caddy: POST /mitwirken/push).
/// Erst der Link (sonst immer dieselbe 404), dann genauere Antworten:
///   204 gespeichert bzw. gelöscht · 413 zu groß · 415 kein JSON ·
///   422 Adresse/Schlüssel passen nicht · 429 zu oft
pub async fn push_schalten(State(st): State<AppState>, headers: HeaderMap, body: Bytes) -> Response {
    schalten(&st, &headers, &body, &oe::heute()).await
}

pub async fn schalten(st: &AppState, headers: &HeaderMap, body: &[u8], heute: &str) -> Response {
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

    // Bremse je Link (eigener Topf).
    let topf = format!("push:{}", oe::fingerabdruck(schluessel));
    if oe::zu_oft(st, &topf, SCHALTEN_MAX) {
        return status(StatusCode::TOO_MANY_REQUESTS);
    }
    oe::merken(st, &topf);
    if body.len() > PUSH_MAX_BYTES {
        return status(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let json_kopf = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json"));
    if !json_kopf {
        return status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let Ok(s) = serde_json::from_slice::<Schalten>(body) else {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    };
    if !adresse_ok(&s.adresse) {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    }

    let ergebnis = if s.an {
        if !p256dh_ok(&s.p256dh) || !auth_ok(&s.auth) {
            return status(StatusCode::UNPROCESSABLE_ENTITY);
        }
        anmelden(&st.pool, &g, &s).await
    } else {
        sqlx::query("DELETE FROM dispo_push WHERE konto_id = ? AND link_id = ? AND adresse = ?")
            .bind(g.konto_id)
            .bind(&g.link_id)
            .bind(&s.adresse)
            .execute(&st.pool)
            .await
            .map(|_| ())
    };
    match ergebnis {
        Ok(()) => status(StatusCode::NO_CONTENT),
        Err(_) => status(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

async fn anmelden(pool: &SqlitePool, g: &oe::Gefunden, s: &Schalten) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "INSERT INTO dispo_push (konto_id, link_id, plan_id, person_id, adresse, p256dh, auth, angelegt_am)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(konto_id, link_id, adresse) DO UPDATE SET
            plan_id = excluded.plan_id, person_id = excluded.person_id,
            p256dh = excluded.p256dh, auth = excluded.auth, angelegt_am = excluded.angelegt_am",
    )
    .bind(g.konto_id)
    .bind(&g.link_id)
    .bind(&g.plan_id)
    .bind(&g.person_id)
    .bind(&s.adresse)
    .bind(&s.p256dh)
    .bind(&s.auth)
    .execute(&mut *tx)
    .await?;
    // Mehr als GERAETE_JE_LINK? Die ältesten fallen weg (die neue bleibt).
    sqlx::query(
        "DELETE FROM dispo_push WHERE konto_id = ? AND link_id = ? AND adresse NOT IN (
            SELECT adresse FROM dispo_push WHERE konto_id = ? AND link_id = ?
            ORDER BY angelegt_am DESC, rowid DESC LIMIT ?)",
    )
    .bind(g.konto_id)
    .bind(&g.link_id)
    .bind(g.konto_id)
    .bind(&g.link_id)
    .bind(GERAETE_JE_LINK)
    .execute(&mut *tx)
    .await?;
    tx.commit().await
}

/// Push-Adressen, deren Link nicht mehr gilt, fallen weg – für ALLE Teams:
/// Link gesperrt, abgelaufen, anderer Person oder anderem Plan zugeordnet,
/// oder der Plan ist nicht (mehr) geteilt. Läuft beim Start, nach jedem
/// Link-Abgleich, beim Zurückziehen und beim Teilen.
pub async fn aufraeumen(pool: &SqlitePool, heute: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "DELETE FROM dispo_push WHERE NOT EXISTS (
            SELECT 1 FROM dispo_link l JOIN dispo_plan p ON p.konto_id = l.konto_id AND p.plan_id = l.plan_id
            WHERE l.konto_id = dispo_push.konto_id AND l.link_id = dispo_push.link_id
              AND l.gesperrt_am IS NULL AND l.gueltig_bis >= ?
              AND l.person_id = dispo_push.person_id AND l.plan_id = dispo_push.plan_id)",
    )
    .bind(heute)
    .execute(pool)
    .await?;
    Ok(())
}

/// Neues Plan-Paket geteilt: Push-Adressen von Personen, die nicht mehr im
/// Plan stehen (oder archiviert sind), fallen weg – wie ihre Antworten.
pub async fn personen_aufraeumen(pool: &SqlitePool, konto_id: i64, plan_id: &str, paket: &Value) -> Result<(), sqlx::Error> {
    let da: Vec<String> = sqlx::query_scalar("SELECT DISTINCT person_id FROM dispo_push WHERE konto_id = ? AND plan_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await?;
    for p in da.iter().filter(|p| !oe::person_im_plan(paket, p)) {
        sqlx::query("DELETE FROM dispo_push WHERE konto_id = ? AND plan_id = ? AND person_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(p)
            .execute(pool)
            .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::zwei_teams;
    use serde_json::json;

    const HEUTE: &str = "2026-12-11";
    const LEA: &str = "AAAAAAAAAAAAAAAAAAAAAA";
    const MAX: &str = "CCCCCCCCCCCCCCCCCCCCCC";
    const ADR_1: &str = "https://fcm.googleapis.com/fcm/send/abc123";
    const ADR_2: &str = "https://web.push.apple.com/QGxW-abc";
    /// Ein gültiger öffentlicher Schlüssel (65 Byte, 0x04 vorn) und auth (16 Byte).
    fn p256dh() -> String {
        use base64::Engine as _;
        let mut b = vec![4u8];
        b.extend([7u8; 64]);
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
    }
    const AUTH: &str = "AAECAwQFBgcICQoLDA0ODw";

    fn paket(personen: &[(&str, bool)]) -> Value {
        let p: Vec<Value> = personen
            .iter()
            .map(|(id, archiviert)| json!({"id": id, "rufname": id, "abteilungen": [], "archiviert": archiviert}))
            .collect();
        json!({"format": "dispo-stufe3", "version": 1, "name": "Freie Bühne", "personen": p, "termine": []})
    }

    async fn plan_setzen(st: &AppState, konto: i64, plan: &str, p: &Value) {
        sqlx::query("INSERT OR REPLACE INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am) VALUES (?, ?, ?, 1, '2026-12-10 10:00:00')")
            .bind(konto)
            .bind(plan)
            .bind(p.to_string())
            .execute(&st.pool)
            .await
            .unwrap();
    }

    async fn bereit() -> AppState {
        let st = zwei_teams().await;
        plan_setzen(&st, 1, "plan-a", &paket(&[("lea", false), ("max", false)])).await;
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

    fn kopf_mit(s: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(oe::SCHLUESSEL_KOPF, s.parse().unwrap());
        h.insert("x-real-ip", "203.0.113.9".parse().unwrap());
        h.insert(header::CONTENT_TYPE, "application/json".parse().unwrap());
        h
    }

    async fn senden(st: &AppState, s: &str, body: Value) -> StatusCode {
        schalten(st, &kopf_mit(s), body.to_string().as_bytes(), HEUTE).await.status()
    }

    fn an(adresse: &str) -> Value {
        json!({"an": true, "adresse": adresse, "p256dh": p256dh(), "auth": AUTH})
    }

    async fn zeilen(st: &AppState) -> Vec<(String, String, String)> {
        sqlx::query_as("SELECT link_id, person_id, adresse FROM dispo_push ORDER BY link_id, adresse")
            .fetch_all(&st.pool)
            .await
            .unwrap()
    }

    #[test]
    fn nur_adressen_der_push_dienste() {
        for gut in [
            ADR_1,
            ADR_2,
            "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
            "https://wns2-par02p.notify.windows.com/w/?token=BQYAAA",
            "https://FCM.googleapis.com/fcm/send/x",
        ] {
            assert!(adresse_ok(gut), "{gut}");
        }
        for schlecht in [
            "http://fcm.googleapis.com/fcm/send/x",
            "https://fcm.googleapis.com",
            "https://fcm.googleapis.com:8443/x",
            "https://user@fcm.googleapis.com/x",
            "https://evilfcm.googleapis.com.example.org/x",
            "https://fcm.googleapis.com.example.org/x",
            "https://notfcm.googleapis.com.evil/x",
            "https://127.0.0.1/x",
            "https://api:8080/x",
            "https://example.org/fcm.googleapis.com/x",
            "https://fcm.googleapis.com/x y",
            "https://fcm%2egoogleapis.com/x",
        ] {
            assert!(!adresse_ok(schlecht), "{schlecht}");
        }
        assert!(!adresse_ok(&format!("https://fcm.googleapis.com/{}", "a".repeat(ADRESSE_MAX))));
    }

    #[test]
    fn schluessel_pruefen() {
        assert!(p256dh_ok(&p256dh()));
        assert!(auth_ok(AUTH));
        assert!(!p256dh_ok(AUTH), "zu kurz");
        assert!(!auth_ok(&p256dh()), "zu lang");
        assert!(!auth_ok("AAECAwQFBgcICQoLDA0ODw=="), "mit Füllzeichen");
        use base64::Engine as _;
        let ohne_vier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode([2u8; 65]);
        assert!(!p256dh_ok(&ohne_vier), "nicht unkomprimiert");
    }

    #[tokio::test]
    async fn einschalten_ausschalten() {
        let st = bereit().await;
        assert_eq!(senden(&st, LEA, an(ADR_1)).await, StatusCode::NO_CONTENT);
        assert_eq!(senden(&st, LEA, an(ADR_1)).await, StatusCode::NO_CONTENT, "nochmal = ersetzen");
        assert_eq!(senden(&st, MAX, an(ADR_1)).await, StatusCode::NO_CONTENT, "dasselbe Handy, anderer Link");
        assert_eq!(
            zeilen(&st).await,
            vec![("wl-1".into(), "lea".into(), ADR_1.into()), ("wl-2".into(), "max".into(), ADR_1.into())]
        );
        assert_eq!(senden(&st, LEA, json!({"an": false, "adresse": ADR_1})).await, StatusCode::NO_CONTENT);
        assert_eq!(zeilen(&st).await, vec![("wl-2".into(), "max".into(), ADR_1.into())], "nur Leas Link aus");
        assert_eq!(senden(&st, LEA, json!({"an": false, "adresse": ADR_2})).await, StatusCode::NO_CONTENT, "unbekannt: trotzdem ok");
    }

    #[tokio::test]
    async fn link_zuerst_sonst_immer_dieselbe_404() {
        let st = bereit().await;
        assert_eq!(senden(&st, "ZZZZZZZZZZZZZZZZZZZZZZ", an(ADR_1)).await, StatusCode::NOT_FOUND);
        assert_eq!(senden(&st, "ZZZZZZZZZZZZZZZZZZZZZZ", json!("Unsinn")).await, StatusCode::NOT_FOUND);
        assert!(zeilen(&st).await.is_empty());
    }

    #[tokio::test]
    async fn falsche_anmeldungen() {
        let st = bereit().await;
        assert_eq!(senden(&st, LEA, an("https://example.org/x")).await, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            senden(&st, LEA, json!({"an": true, "adresse": ADR_1, "p256dh": AUTH, "auth": AUTH})).await,
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(senden(&st, LEA, json!({"an": true, "adresse": ADR_1})).await, StatusCode::UNPROCESSABLE_ENTITY, "ohne Schlüssel");
        let mut extra = an(ADR_1);
        extra["name"] = json!("Lea");
        assert_eq!(senden(&st, LEA, extra).await, StatusCode::UNPROCESSABLE_ENTITY, "unbekanntes Feld");
        let mut h = kopf_mit(LEA);
        h.insert(header::CONTENT_TYPE, "text/plain".parse().unwrap());
        assert_eq!(schalten(&st, &h, an(ADR_1).to_string().as_bytes(), HEUTE).await.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        let gross = vec![b' '; PUSH_MAX_BYTES + 1];
        assert_eq!(schalten(&st, &kopf_mit(LEA), &gross, HEUTE).await.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert!(zeilen(&st).await.is_empty());
    }

    #[tokio::test]
    async fn hoechstens_drei_geraete_je_link() {
        let st = bereit().await;
        for i in 0..5 {
            assert_eq!(senden(&st, LEA, an(&format!("{ADR_1}-{i}"))).await, StatusCode::NO_CONTENT);
        }
        let da: Vec<String> = zeilen(&st).await.into_iter().map(|z| z.2).collect();
        assert_eq!(da, vec![format!("{ADR_1}-2"), format!("{ADR_1}-3"), format!("{ADR_1}-4")], "die neuesten bleiben");
    }

    #[tokio::test]
    async fn bremse_je_link() {
        let st = bereit().await;
        for _ in 0..SCHALTEN_MAX {
            senden(&st, LEA, an(ADR_1)).await;
        }
        assert_eq!(senden(&st, LEA, an(ADR_1)).await, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(senden(&st, MAX, an(ADR_1)).await, StatusCode::NO_CONTENT, "anderer Link nicht gebremst");
    }

    #[tokio::test]
    async fn verschwindet_mit_link_plan_und_person() {
        let st = bereit().await;
        senden(&st, LEA, an(ADR_1)).await;
        senden(&st, MAX, an(ADR_2)).await;
        // Fremdes Team mit gleichen Kennungen bleibt unberührt.
        plan_setzen(&st, 2, "plan-a", &paket(&[("lea", false)])).await;
        sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (2, 'wl-1', 'plan-a', 'lea', 'x1', 'x2', '2027-07-31')")
            .execute(&st.pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO dispo_push (konto_id, link_id, plan_id, person_id, adresse, p256dh, auth) VALUES (2, 'wl-1', 'plan-a', 'lea', ?, 'p', 'a')")
            .bind(ADR_1)
            .execute(&st.pool)
            .await
            .unwrap();
        let anzahl = |st: &AppState| {
            let pool = st.pool.clone();
            async move { sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM dispo_push").fetch_one(&pool).await.unwrap() }
        };
        assert_eq!(anzahl(&st).await, 3);

        // Abgelaufen: am Tag nach „gültig bis“ weg (Team 2 läuft genauso ab).
        aufraeumen(&st.pool, "2027-07-31").await.unwrap();
        assert_eq!(anzahl(&st).await, 3, "letzter Tag zählt noch");

        // Max archiviert -> seine Adresse weg.
        personen_aufraeumen(&st.pool, 1, "plan-a", &paket(&[("lea", false), ("max", true)])).await.unwrap();
        assert_eq!(zeilen(&st).await.iter().filter(|z| z.1 == "max").count(), 0);
        assert_eq!(anzahl(&st).await, 2);

        // Link einer anderen Person zugeordnet -> weg.
        sqlx::query("UPDATE dispo_link SET person_id = 'max' WHERE konto_id = 1 AND link_id = 'wl-1'").execute(&st.pool).await.unwrap();
        aufraeumen(&st.pool, HEUTE).await.unwrap();
        assert_eq!(anzahl(&st).await, 1, "nur noch Team 2");

        // Team 2: Link gesperrt -> weg.
        sqlx::query("UPDATE dispo_link SET gesperrt_am = date('now'), seite_hash = NULL WHERE konto_id = 2").execute(&st.pool).await.unwrap();
        aufraeumen(&st.pool, HEUTE).await.unwrap();
        assert_eq!(anzahl(&st).await, 0);
    }

    #[tokio::test]
    async fn plan_zurueckgezogen_oder_abgelaufen() {
        let st = bereit().await;
        senden(&st, LEA, an(ADR_1)).await;
        aufraeumen(&st.pool, "2027-08-01").await.unwrap();
        assert!(zeilen(&st).await.is_empty(), "Link abgelaufen");

        senden(&st, LEA, an(ADR_1)).await;
        sqlx::query("DELETE FROM dispo_plan WHERE konto_id = 1").execute(&st.pool).await.unwrap();
        aufraeumen(&st.pool, HEUTE).await.unwrap();
        assert!(zeilen(&st).await.is_empty(), "Plan zurückgezogen");
    }
}
