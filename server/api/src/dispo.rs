//! Dispo 3000 – Server-Teil für Stufe 3 (D3).
//!
//! WAS: Ein Planungsrechner legt hier das „Stufe-3-Paket“ eines Dispoplans ab
//! (feste Termine, Orte, Rufnamen, Rollen, öffentliche Barrierefreiheit) und
//! holt es wieder ab. Daraus entstehen später Web-Link und Kalender-Abo.
//!
//! WER: Nur Geräte mit gültigem Geräte-Ausweis (mTLS über Caddy :8443), die
//! über DISPO verbunden sind (geraet.app = 'dispo'), alle gleichberechtigt.
//! Ein Team kann auch Antrag nutzen – dessen Geräte sehen den Dispoplan nicht,
//! und Dispo-Geräte nicht das Antrag-Board (Nutzer-Entscheidung 29.11.2026).
//! Jedes Team (Konto) sieht nur seine eigenen Pläne.
//! Die öffentliche Seite (:443) leitet diese Adressen NICHT weiter – Caddy
//! gibt dort nur eine feste Liste frei.
//!
//! WARUM eine zweite Prüfung hier: Dispo baut das Paket schon nach einer
//! Positivliste (dispo-app/src/lib/stufen.js). Der Server prüft trotzdem jedes
//! Paket noch einmal gegen GENAU dieselbe Liste (dispo_stufe3_schema.json) und
//! lehnt alles ab, was dort nicht steht – auch Entwürfe statt fester Termine.
//! So kann selbst eine fehlerhafte oder alte App keine Stufe-1/2-Angaben
//! (Honorare, Kontakte, Notizen …) auf dem Server ablegen. Ein Test in Dispo
//! sorgt dafür, dass beide Listen gleich bleiben. Nach einer Änderung an
//! stufen.js die Server-Kopie neu erzeugen (im Ordner dispo-app):
//!   npm run stufe3-schema   (schreibt auch testdaten/dispo_stufe3_beispiel.json)
//!
//! Stufe-2-Angaben (team-verschlüsselt) kommen erst in einem späteren Schritt
//! und nur als verschlüsselter Block – nie über diese Adresse.

use std::sync::OnceLock;

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::sqlite::SqlitePool;

use crate::{abo_gate_ok, dispo_geraet, tempo_ok, AppState};

/// Die Positivliste (aus Dispo erzeugt, siehe stufen.js: STUFE3_SCHEMA).
const SCHEMA_TEXT: &str = include_str!("dispo_stufe3_schema.json");
pub const FORMAT: &str = "dispo-stufe3";
pub const PAKET_VERSION: i64 = 1;
/// Größe eines Pakets höchstens (eine volle Spielzeit braucht weit weniger).
pub const PAKET_MAX_BYTES: usize = 2_000_000;
/// Längster erlaubter Text in einem Feld (Zeichen).
const TEXT_MAX_ZEICHEN: usize = 3000;
/// Längste erlaubte Liste.
const LISTE_MAX: usize = 20_000;
/// Kennung eines Plans: nur Buchstaben, Ziffern, - und _.
const PLAN_ID_MAX: usize = 64;
/// Höchstens so viele Pläne je Team (ein Plan je Dispo-Organisation; die
/// Grenze verhindert, dass ein Gerät den Server mit Paketen vollschreibt).
pub const PLAENE_MAX: i64 = 20;

fn schema() -> &'static Value {
    static S: OnceLock<Value> = OnceLock::new();
    S.get_or_init(|| serde_json::from_str(SCHEMA_TEXT).expect("dispo_stufe3_schema.json ist kein gültiges JSON"))
}

/// Tabelle anlegen (idempotent). Ein Eintrag je Team und Plan.
pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_plan (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            stufe3_json TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            geaendert_von_geraet INTEGER REFERENCES geraet(id),
            PRIMARY KEY (konto_id, plan_id)
        )",
    )
    .execute(pool)
    .await?;
    Ok(())
}

pub fn plan_id_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= PLAN_ID_MAX && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

// ---- Prüfung gegen die Positivliste -------------------------------------------
//
// Schema-Sprache wie in stufen.js:
//   true      -> einfacher Wert (Text, Zahl, ja/nein, leer) oder Liste davon
//   { … }     -> Unterobjekt mit nur diesen Feldern
//   [{ … }]   -> Liste von solchen Objekten
// Die Fehlermeldung nennt nur den PFAD, nie den Inhalt (der könnte geheim sein).

/// Prüft ein ganzes Paket. Err = kurzer Satz mit dem Pfad des Verstoßes.
pub fn paket_pruefen(paket: &Value) -> Result<(), String> {
    let obj = paket.as_object().ok_or("Das Paket ist kein Objekt.")?;
    if obj.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err("Falsches Format (erwartet dispo-stufe3).".into());
    }
    if obj.get("version").and_then(Value::as_i64) != Some(PAKET_VERSION) {
        return Err("Unbekannte Paket-Version.".into());
    }
    objekt_pruefen(paket, schema(), "")?;
    // Nur feste Termine sind Stufe 3 – Entwürfe und Abgesagtes sind Stufe 2.
    if let Some(termine) = obj.get("termine").and_then(Value::as_array) {
        for t in termine {
            if t.get("status").and_then(Value::as_str) != Some("fest") {
                return Err("termine[].status: nur feste Termine erlaubt.".into());
            }
        }
    }
    Ok(())
}

fn objekt_pruefen(wert: &Value, regel: &Value, pfad: &str) -> Result<(), String> {
    let feld_pfad = |k: &str| if pfad.is_empty() { k.to_string() } else { format!("{pfad}.{k}") };
    let obj = wert.as_object().ok_or_else(|| format!("{}: Objekt erwartet.", if pfad.is_empty() { "Paket" } else { pfad }))?;
    let regeln = regel.as_object().ok_or("Positivliste kaputt.")?;
    for (k, v) in obj {
        let p = feld_pfad(k);
        let r = regeln.get(k).ok_or_else(|| format!("{p}: Feld ist nicht freigegeben."))?;
        match r {
            Value::Bool(true) => einfach_pruefen(v, &p)?,
            Value::Array(a) => {
                let unter = a.first().ok_or("Positivliste kaputt.")?;
                let liste = v.as_array().ok_or_else(|| format!("{p}: Liste erwartet."))?;
                if liste.len() > LISTE_MAX {
                    return Err(format!("{p}: Liste zu lang."));
                }
                let lp = format!("{p}[]");
                for x in liste {
                    objekt_pruefen(x, unter, &lp)?;
                }
            }
            Value::Object(_) => objekt_pruefen(v, r, &p)?,
            _ => return Err("Positivliste kaputt.".into()),
        }
    }
    Ok(())
}

fn einfach_pruefen(v: &Value, p: &str) -> Result<(), String> {
    let wert_ok = |x: &Value| match x {
        Value::Null | Value::Bool(_) | Value::Number(_) => true,
        Value::String(s) => s.chars().count() <= TEXT_MAX_ZEICHEN,
        _ => false,
    };
    match v {
        Value::Array(a) if a.len() <= LISTE_MAX && a.iter().all(wert_ok) => Ok(()),
        Value::Array(_) => Err(format!("{p}: nur einfache Werte erlaubt.")),
        Value::Object(_) => Err(format!("{p}: nur einfache Werte erlaubt.")),
        x if wert_ok(x) => Ok(()),
        _ => Err(format!("{p}: Text zu lang.")),
    }
}

// ---- Endpunkte ------------------------------------------------------------------

#[derive(Serialize, Debug)]
pub struct PlanAntwort {
    pub inhalt: Value,
    pub version: i64,
    pub geaendert_am: String,
}

/// GET /api/dispo/:plan_id/stufe3 – den abgelegten Stand holen (404 = noch nichts da).
pub async fn stufe3_lesen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
) -> Result<Json<PlanAntwort>, StatusCode> {
    let (konto_id, _) = dispo_geraet(&st.pool, &headers).await?;
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let zeile = sqlx::query_as::<_, (String, i64, String)>(
        "SELECT stufe3_json, version, geaendert_am FROM dispo_plan WHERE konto_id = ? AND plan_id = ?",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .fetch_optional(&st.pool)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;
    Ok(Json(PlanAntwort {
        inhalt: serde_json::from_str(&zeile.0).unwrap_or(Value::Null),
        version: zeile.1,
        geaendert_am: zeile.2,
    }))
}

#[derive(Deserialize)]
pub struct Stufe3Schreiben {
    pub inhalt: Value,
    /// Version, auf der die Änderung beruht (Konflikt-Erkennung wie beim Board).
    pub basis_version: Option<i64>,
}

#[derive(Serialize, Debug)]
pub struct Stufe3Antwort {
    pub version: i64,
    pub konflikt: bool,
    /// Bei Konflikt: der aktuelle Server-Stand.
    pub aktuell: Option<Value>,
}

/// PUT /api/dispo/:plan_id/stufe3 – Stufe-3-Paket ablegen.
/// 422 mit kurzem Satz, wenn das Paket nicht zur Positivliste passt.
pub async fn stufe3_schreiben(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
    Json(body): Json<Stufe3Schreiben>,
) -> Result<Json<Stufe3Antwort>, (StatusCode, String)> {
    let fehler = |s: StatusCode| (s, String::new());
    let (konto_id, geraet_id) = dispo_geraet(&st.pool, &headers).await.map_err(fehler)?;
    if !abo_gate_ok(&st.pool, konto_id, 0).await {
        return Err(fehler(StatusCode::PAYMENT_REQUIRED));
    }
    if !tempo_ok(&st, geraet_id) {
        return Err(fehler(StatusCode::TOO_MANY_REQUESTS));
    }
    if !plan_id_ok(&plan_id) {
        return Err(fehler(StatusCode::BAD_REQUEST));
    }
    let text = serde_json::to_string(&body.inhalt).map_err(|_| fehler(StatusCode::BAD_REQUEST))?;
    if text.len() > PAKET_MAX_BYTES {
        return Err(fehler(StatusCode::PAYLOAD_TOO_LARGE));
    }
    paket_pruefen(&body.inhalt).map_err(|satz| (StatusCode::UNPROCESSABLE_ENTITY, satz))?;

    let aktuell = sqlx::query_as::<_, (i64, String)>(
        "SELECT version, stufe3_json FROM dispo_plan WHERE konto_id = ? AND plan_id = ?",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .fetch_optional(&st.pool)
    .await
    .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;

    if let (Some(basis), Some((akt_ver, akt_json))) = (body.basis_version, &aktuell) {
        if basis != *akt_ver {
            return Ok(Json(Stufe3Antwort {
                version: *akt_ver,
                konflikt: true,
                aktuell: serde_json::from_str(akt_json).ok(),
            }));
        }
    }
    if aktuell.is_none() {
        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_plan WHERE konto_id = ?")
            .bind(konto_id)
            .fetch_one(&st.pool)
            .await
            .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
        if anzahl >= PLAENE_MAX {
            return Err((StatusCode::FORBIDDEN, "Zu viele Pläne in diesem Team.".into()));
        }
    }
    let neue_version = aktuell.as_ref().map(|(v, _)| v + 1).unwrap_or(1);
    sqlx::query(
        "INSERT INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am, geaendert_von_geraet)
         VALUES (?, ?, ?, ?, datetime('now'), ?)
         ON CONFLICT(konto_id, plan_id) DO UPDATE SET
            stufe3_json = excluded.stufe3_json,
            version = excluded.version,
            geaendert_am = excluded.geaendert_am,
            geaendert_von_geraet = excluded.geaendert_von_geraet",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .bind(&text)
    .bind(neue_version)
    .bind(geraet_id)
    .execute(&st.pool)
    .await
    .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    // Antworten von Personen, die nicht mehr im Plan stehen, fallen weg (W4).
    crate::dispo_anfrage::personen_aufraeumen(&st.pool, konto_id, &plan_id, &body.inhalt)
        .await
        .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;

    Ok(Json(Stufe3Antwort { version: neue_version, konflikt: false, aktuell: None }))
}

/// DELETE /api/dispo/:plan_id/stufe3 – Plan nicht mehr teilen (alles weg).
pub async fn stufe3_loeschen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let (konto_id, geraet_id) = dispo_geraet(&st.pool, &headers).await?;
    if !tempo_ok(&st, geraet_id) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    sqlx::query("DELETE FROM dispo_plan WHERE konto_id = ? AND plan_id = ?")
        .bind(konto_id)
        .bind(&plan_id)
        .execute(&st.pool)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    // Verfügbarkeits-Anfragen und alle Antworten dazu ebenfalls (W4).
    crate::dispo_anfrage::plan_loeschen(&st.pool, konto_id, &plan_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    // Abendberichte (W5-2): auch nicht abgeholte – ohne Plan gibt es keinen Weg zu Dispo.
    crate::dispo_bericht::plan_loeschen(&st.pool, konto_id, &plan_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Test-Helfer, die auch dispo_link.rs braucht.
#[cfg(test)]
pub(crate) mod tests_gemeinsam {
    use crate::AppState;
    use axum::http::HeaderMap;
    use sha2::{Digest, Sha256};
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use std::collections::HashMap;
    use std::str::FromStr;
    use std::sync::{Arc, Mutex};

    pub async fn zustand() -> AppState {
        let opts = SqliteConnectOptions::from_str("sqlite::memory:").unwrap();
        let pool = SqlitePoolOptions::new().max_connections(1).connect_with(opts).await.unwrap();
        crate::schema_anlegen(&pool).await.unwrap();
        AppState {
            pool,
            schreib: Arc::new(Mutex::new(HashMap::new())),
            fehlversuche: Arc::new(Mutex::new(HashMap::new())),
            sitzungen: Arc::new(Mutex::new(HashMap::new())),
            service_ca: Arc::new(None),
            foerderer_ca: Arc::new(None),
        }
    }

    pub fn fp(der: &[u8]) -> String {
        let mut h = Sha256::new();
        h.update(der);
        hex::encode(h.finalize())
    }
    pub fn kopf(der: &[u8]) -> HeaderMap {
        use base64::Engine as _;
        let mut h = HeaderMap::new();
        h.insert("x-client-cert-der", base64::engine::general_purpose::STANDARD.encode(der).parse().unwrap());
        h
    }
    /// Gerät in Team 1 und ein Gerät in einem fremden Team 2.
    pub async fn zwei_teams() -> AppState {
        let st = zustand().await;
        for s in [
            "INSERT INTO konto (id, name) VALUES (2, 'Fremd')",
            "INSERT INTO nutzer (id, konto_id, anzeigename) VALUES (2, 2, 'Fremd')",
        ] {
            sqlx::query(s).execute(&st.pool).await.unwrap();
        }
        for (nutzer, der) in [(1, b"team-1".as_slice()), (2, b"team-2".as_slice())] {
            sqlx::query("INSERT INTO geraet (nutzer_id, bezeichnung, cert_fingerprint, status, app) VALUES (?, 'x', ?, 'aktiv', 'dispo')")
                .bind(nutzer)
                .bind(fp(der))
                .execute(&st.pool)
                .await
                .unwrap();
        }
        st
    }
}

#[cfg(test)]
mod tests {
    use super::tests_gemeinsam::{fp, kopf, zwei_teams};
    use super::*;

    /// Ein echtes Paket, wie Dispo es baut (aus stufen.js erzeugt).
    const BEISPIEL: &str = include_str!("testdaten/dispo_stufe3_beispiel.json");
    fn beispiel() -> Value {
        serde_json::from_str(BEISPIEL).unwrap()
    }

    #[test]
    fn echtes_paket_aus_dispo_passt() {
        assert_eq!(paket_pruefen(&beispiel()), Ok(()));
    }

    #[test]
    fn unbekannte_felder_werden_abgelehnt_in_jeder_tiefe() {
        // Stufe-2- und Stufe-1-Felder, die eine kaputte App mitschicken könnte.
        let faelle: [(&str, fn(&mut Value)); 7] = [
            ("honorare", |p| { p["honorare"] = serde_json::json!([]); }),
            ("personen[].name", |p| { p["personen"][0]["name"] = "Lea Muster".into(); }),
            ("personen[].kontakt", |p| { p["personen"][0]["kontakt"] = serde_json::json!({"email": "x@y.de"}); }),
            ("termine[].notiz", |p| { p["termine"][0]["notiz"] = "intern".into(); }),
            ("spielstaetten[].vor_ort", |p| { p["spielstaetten"][0]["vor_ort"] = serde_json::json!({}); }),
            ("spielstaetten[].raeume[].neu", |p| { p["spielstaetten"][0]["raeume"][0]["neu"] = 1.into(); }),
            ("termine[].beteiligte[].neu", |p| { p["termine"][0]["beteiligte"][0]["neu"] = "x".into(); }),
        ];
        for (pfad, aendern) in faelle {
            let mut p = beispiel();
            aendern(&mut p);
            let fehler = paket_pruefen(&p).expect_err(pfad);
            assert!(fehler.starts_with(pfad), "{pfad}: {fehler}");
            assert!(!fehler.contains("Lea Muster") && !fehler.contains("intern"), "Inhalt in der Meldung: {fehler}");
        }
    }

    #[test]
    fn nur_feste_termine_und_richtige_form() {
        let mut p = beispiel();
        p["termine"][0]["status"] = "entwurf".into();
        assert!(paket_pruefen(&p).unwrap_err().contains("feste Termine"));

        let mut p = beispiel();
        p["format"] = "dispo-organisation".into();
        assert!(paket_pruefen(&p).is_err());

        let mut p = beispiel();
        p["version"] = 2.into();
        assert!(paket_pruefen(&p).is_err());

        // Objekt, wo ein einfacher Wert stehen muss (Versteck für Geheimes).
        let mut p = beispiel();
        p["personen"][0]["rufname"] = serde_json::json!({"versteckt": "x"});
        assert!(paket_pruefen(&p).unwrap_err().starts_with("personen[].rufname"));
        let mut p = beispiel();
        p["personen"][0]["abteilungen"] = serde_json::json!([{"x": 1}]);
        assert!(paket_pruefen(&p).is_err());

        // Liste statt Objekt und umgekehrt.
        let mut p = beispiel();
        p["personen"] = serde_json::json!({});
        assert!(paket_pruefen(&p).is_err());

        // Zu langer Text.
        let mut p = beispiel();
        p["termine"][0]["hinweis"] = "x".repeat(TEXT_MAX_ZEICHEN + 1).into();
        assert!(paket_pruefen(&p).is_err());
    }

    #[test]
    fn plan_kennung() {
        assert!(plan_id_ok("a1-B_2"));
        for x in ["", "../x", "a b", "ä", &"x".repeat(65)] {
            assert!(!plan_id_ok(x), "{x}");
        }
    }

    fn schreiben(inhalt: Value, basis: Option<i64>) -> Json<Stufe3Schreiben> {
        Json(Stufe3Schreiben { inhalt, basis_version: basis })
    }

    #[tokio::test]
    async fn ablegen_lesen_konflikt_loeschen() {
        let st = zwei_teams().await;
        let k = kopf(b"team-1");
        let plan = || Path("plan-1".to_string());

        // Noch nichts da.
        assert_eq!(stufe3_lesen(State(st.clone()), k.clone(), plan()).await.unwrap_err(), StatusCode::NOT_FOUND);

        let a = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), None)).await.unwrap();
        assert_eq!((a.0.version, a.0.konflikt), (1, false));
        let gelesen = stufe3_lesen(State(st.clone()), k.clone(), plan()).await.unwrap();
        assert_eq!(gelesen.0.inhalt, beispiel());
        assert_eq!(gelesen.0.version, 1);

        // Auf veraltetem Stand schreiben -> Konflikt mit aktuellem Stand.
        let b = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), Some(1))).await.unwrap();
        assert_eq!(b.0.version, 2);
        let c = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), Some(1))).await.unwrap();
        assert!(c.0.konflikt);
        assert_eq!(c.0.version, 2);
        assert!(c.0.aktuell.is_some());

        // Abgelehntes Paket ändert nichts.
        let mut schlecht = beispiel();
        schlecht["termine"][0]["notiz"] = "intern".into();
        let (code, satz) = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(schlecht, None)).await.unwrap_err();
        assert_eq!(code, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(satz.contains("termine[].notiz"));
        assert_eq!(stufe3_lesen(State(st.clone()), k.clone(), plan()).await.unwrap().0.version, 2);

        // Löschen.
        assert_eq!(stufe3_loeschen(State(st.clone()), k.clone(), plan()).await.unwrap(), StatusCode::NO_CONTENT);
        assert_eq!(stufe3_lesen(State(st.clone()), k.clone(), plan()).await.unwrap_err(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn hoechstens_zwanzig_plaene_je_team() {
        let st = zwei_teams().await;
        for i in 0..PLAENE_MAX {
            // Eigene Bremse je Durchlauf umgehen: Tempo-Liste leeren.
            st.schreib.lock().unwrap().clear();
            let _ = stufe3_schreiben(State(st.clone()), kopf(b"team-1"), Path(format!("p{i}")), schreiben(beispiel(), None)).await.unwrap();
        }
        st.schreib.lock().unwrap().clear();
        let (code, _) = stufe3_schreiben(State(st.clone()), kopf(b"team-1"), Path("noch-einer".into()), schreiben(beispiel(), None)).await.unwrap_err();
        assert_eq!(code, StatusCode::FORBIDDEN);
        // Einen bestehenden Plan aktualisieren geht weiter; ein anderes Team ist nicht betroffen.
        assert!(stufe3_schreiben(State(st.clone()), kopf(b"team-1"), Path("p0".into()), schreiben(beispiel(), None)).await.is_ok());
        assert!(stufe3_schreiben(State(st.clone()), kopf(b"team-2"), Path("p0".into()), schreiben(beispiel(), None)).await.is_ok());
    }

    #[tokio::test]
    async fn unbekanntes_geraet_wird_hier_nie_angelegt() {
        // Auch wenn Auto-Enroll an ist (Standard ohne ENV): Ein unbekannter
        // Ausweis bekommt an der Dispo-Adresse 403 und es entsteht KEIN Gerät.
        let st = zwei_teams().await;
        let vorher: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM geraet").fetch_one(&st.pool).await.unwrap();
        assert_eq!(stufe3_lesen(State(st.clone()), kopf(b"unbekannt"), Path("p".into())).await.unwrap_err(), StatusCode::FORBIDDEN);
        let nachher: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM geraet").fetch_one(&st.pool).await.unwrap();
        assert_eq!(vorher, nachher);
    }

    #[tokio::test]
    async fn fremdes_team_sieht_nichts_und_ohne_ausweis_geht_nichts() {
        let st = zwei_teams().await;
        let plan = || Path("plan-1".to_string());
        let _ = stufe3_schreiben(State(st.clone()), kopf(b"team-1"), plan(), schreiben(beispiel(), None)).await.unwrap();

        // Gerät aus Team 2: gleicher Plan-Name, aber nichts zu sehen.
        assert_eq!(stufe3_lesen(State(st.clone()), kopf(b"team-2"), plan()).await.unwrap_err(), StatusCode::NOT_FOUND);
        // Team 2 löscht „seinen“ Plan – der von Team 1 bleibt.
        stufe3_loeschen(State(st.clone()), kopf(b"team-2"), plan()).await.unwrap();
        assert!(stufe3_lesen(State(st.clone()), kopf(b"team-1"), plan()).await.is_ok());

        // Ohne Geräte-Ausweis.
        assert_eq!(stufe3_lesen(State(st.clone()), HeaderMap::new(), plan()).await.unwrap_err(), StatusCode::UNAUTHORIZED);

        // Gesperrtes Gerät.
        sqlx::query("UPDATE geraet SET status = 'gesperrt' WHERE cert_fingerprint = ?")
            .bind(fp(b"team-1"))
            .execute(&st.pool)
            .await
            .unwrap();
        assert_eq!(stufe3_lesen(State(st.clone()), kopf(b"team-1"), plan()).await.unwrap_err(), StatusCode::FORBIDDEN);

        // Ungültige Plan-Kennung.
        assert_eq!(stufe3_lesen(State(st.clone()), kopf(b"team-2"), Path("../x".into())).await.unwrap_err(), StatusCode::BAD_REQUEST);
    }
}
