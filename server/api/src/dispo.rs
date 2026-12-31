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
//! STUFE 2 (D3b-3, gemeinsam planen): Mit jedem Stufe-3-Paket kommt ein
//! verschlossener Block (Team-Schlüssel, AES-256-GCM, Format „A3KUEB01“ Art
//! 0x02 aus papierkram-app/src-tauri/src/uebergabe.rs). Der Server kann ihn
//! NICHT öffnen – er prüft nur den Kopf, liest daraus die Kennung des
//! Schlüssels (steht dort offen) und lehnt einen Block mit einem ANDEREN
//! Schlüssel als bisher ab (409). WARUM: Sonst könnte ein Rechner mit einem
//! falschen Schlüssel den Stand aller anderen unlesbar machen.
//! Stufe 3 und Block bilden zusammen EINE Version (ein PUT, eine Zeile).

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
/// Neueste Paket-Version. 2 = Räume mit Art oder „buchbar“ (13.12.2026); Pakete ohne beides bleiben 1.
/// 3 = mit freigegebenem Probenablauf (PP8, 18.12.2026).
pub const PAKET_VERSION: i64 = 3;
/// Ab dieser Version darf ein Ablauf (termine[].ablauf) im Paket stehen.
const ABLAUF_VERSION: i64 = 3;
/// Größe eines Pakets höchstens. Eine Spielzeit ohne Abläufe braucht weit unter
/// 1 MB; 200 freigegebene Probenabläufe eines größeren Hauses gut 2 MB (Labor
/// PP10, 19.12.2026 – vorher war die Grenze 2 MB, der ganze Plan wäre abgelehnt
/// worden). Wer das erhöht: STAND_MAX_BYTES in Dispo (team.rs) muss mitwachsen.
pub const PAKET_MAX_BYTES: usize = 4_000_000;
/// Längster erlaubter Text in einem Feld (Zeichen).
const TEXT_MAX_ZEICHEN: usize = 3000;
/// Längste erlaubte Liste.
const LISTE_MAX: usize = 20_000;
/// Kennung eines Plans: nur Buchstaben, Ziffern, - und _.
const PLAN_ID_MAX: usize = 64;
/// Höchstens so viele Pläne je Team (ein Plan je Dispo-Organisation; die
/// Grenze verhindert, dass ein Gerät den Server mit Paketen vollschreibt).
pub const PLAENE_MAX: i64 = 20;
/// Verschlossener Stufe-2-Block höchstens (wie Dispo: teamschluessel.rs MAX_BLOCK).
pub const BLOCK_MAX_BYTES: usize = 4 * 1024 * 1024;
/// So groß darf eine ganze Sendung sein: Stufe 3 + Block in base64 (+ Rand).
/// WARUM eigens: axum nimmt ohne Angabe nur etwa 2 MB an.
pub const SENDUNG_MAX_BYTES: usize = PAKET_MAX_BYTES + BLOCK_MAX_BYTES / 3 * 4 + 64 * 1024;
/// Kopf eines verschlossenen Blocks: Kennung, Art, Schlüssel-Kennung, Nonce, Siegel.
const BLOCK_KENNUNG: &[u8; 8] = b"A3KUEB01";
const BLOCK_ART: u8 = 0x02;
const BLOCK_ID_LAENGE: usize = 16;
const BLOCK_MIN_BYTES: usize = 8 + 1 + BLOCK_ID_LAENGE + 12 + 16;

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
    // D3b-3: verschlossener Stufe-2-Block und die Kennung seines Schlüssels.
    // Fehler „gibt es schon“ beim zweiten Start ist gewollt (wie in main.rs).
    let _ = sqlx::query("ALTER TABLE dispo_plan ADD COLUMN stufe2 BLOB").execute(pool).await;
    let _ = sqlx::query("ALTER TABLE dispo_plan ADD COLUMN schluessel_id TEXT").execute(pool).await;
    // Letzte Versionsnummer eines zurückgezogenen Plans. WARUM: Wird er neu
    // geteilt, zählt er weiter statt wieder bei 1 – sonst hielten die anderen
    // Rechner den neuen Stand für veraltet (teamabgleich.js lehnt kleinere
    // Nummern ab).
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_plan_zaehler (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            letzte_version INTEGER NOT NULL,
            PRIMARY KEY (konto_id, plan_id)
        )",
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Prüft den Kopf eines verschlossenen Blocks. -> Kennung des Schlüssels (32 Hex).
/// Öffnen kann der Server ihn nicht – das ist Absicht.
pub fn block_pruefen(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > BLOCK_MAX_BYTES {
        return Err("Der Team-Block ist zu groß.".into());
    }
    if bytes.len() < BLOCK_MIN_BYTES || &bytes[..8] != BLOCK_KENNUNG || bytes[8] != BLOCK_ART {
        return Err("Der Team-Block ist nicht verschlossen oder hat ein unbekanntes Format.".into());
    }
    Ok(hex::encode(&bytes[9..9 + BLOCK_ID_LAENGE]))
}

/// Hat dieses Team den Plan geteilt? Terminvorschläge und Anfragen nimmt der
/// Server nur dafür an. WARUM: Deren Obergrenzen gelten je Plan – ohne diese
/// Prüfung könnte ein Gerät über erfundene Plan-Kennungen beliebig viel
/// ablegen. Pläne je Team sind begrenzt (PLAENE_MAX). Gefunden im
/// Einbruchtest V5 (06.12.2026).
pub async fn plan_geteilt(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<bool, sqlx::Error> {
    let da: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_plan WHERE konto_id = ? AND plan_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_optional(pool)
        .await?;
    Ok(da.is_some())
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
    if !obj.get("version").and_then(Value::as_i64).is_some_and(|v| (1..=PAKET_VERSION).contains(&v)) {
        return Err("Unbekannte Paket-Version.".into());
    }
    objekt_pruefen(paket, schema(), "")?;
    // Nur feste Termine sind Stufe 3 – Entwürfe und Abgesagtes sind Stufe 2.
    if let Some(termine) = obj.get("termine").and_then(Value::as_array) {
        for t in termine {
            if t.get("status").and_then(Value::as_str) != Some("fest") {
                return Err("termine[].status: nur feste Termine erlaubt.".into());
            }
            // Probenablauf (PP8): nur an Proben, und nur ab Version 3. WARUM die
            // Version: Eine ältere Dispo im Team nähme ein Paket mit kleinerer
            // Nummer an, ließe den Ablauf weg und löschte ihn beim nächsten
            // Senden für alle.
            if t.get("ablauf").is_some() {
                if !crate::dispo_oeffentlich::ist_probe(t) {
                    return Err("termine[].ablauf: nur für Proben erlaubt.".into());
                }
                if obj.get("version").and_then(Value::as_i64).unwrap_or(0) < ABLAUF_VERSION {
                    return Err("termine[].ablauf: erst ab Paket-Version 3 erlaubt.".into());
                }
            }
        }
    }
    // Raumsperren sind nur für Räume Stufe 3, die am Handy buchbar sind (R1).
    let buchbar: std::collections::HashSet<&str> = liste(&paket["spielstaetten"])
        .iter()
        .flat_map(|s| liste(&s["raeume"]))
        .filter(|r| r["buchbar"].as_bool() == Some(true))
        .filter_map(|r| r["id"].as_str())
        .collect();
    if liste(&paket["raumsperren"]).iter().any(|s| !s["raum_id"].as_str().is_some_and(|r| buchbar.contains(r))) {
        return Err("raumsperren[].raum_id: nur für buchbare Räume erlaubt.".into());
    }
    Ok(())
}

fn liste(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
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
/// Schlank (ohne Block): Dispo fragt hier oft nur die Version ab.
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

#[derive(Serialize, Debug)]
pub struct StandAntwort {
    pub inhalt: Value,
    pub version: i64,
    pub geaendert_am: String,
    /// Verschlossener Stufe-2-Block (base64) – null bei Plänen von vor D3b.
    pub stufe2: Option<String>,
}

/// GET /api/dispo/:plan_id/stand – der GANZE Stand zum Einarbeiten (D3b):
/// Stufe 3 und der verschlossene Block, beide aus derselben Version.
pub async fn stand_lesen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
) -> Result<Json<StandAntwort>, StatusCode> {
    let (konto_id, _) = dispo_geraet(&st.pool, &headers).await?;
    if !plan_id_ok(&plan_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let zeile = sqlx::query_as::<_, (String, i64, String, Option<Vec<u8>>)>(
        "SELECT stufe3_json, version, geaendert_am, stufe2 FROM dispo_plan WHERE konto_id = ? AND plan_id = ?",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .fetch_optional(&st.pool)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::NOT_FOUND)?;
    use base64::Engine as _;
    Ok(Json(StandAntwort {
        inhalt: serde_json::from_str(&zeile.0).unwrap_or(Value::Null),
        version: zeile.1,
        geaendert_am: zeile.2,
        stufe2: zeile.3.map(|b| base64::engine::general_purpose::STANDARD.encode(b)),
    }))
}

#[derive(Deserialize)]
pub struct Stufe3Schreiben {
    pub inhalt: Value,
    /// Version, auf der die Änderung beruht (Konflikt-Erkennung wie beim Board).
    pub basis_version: Option<i64>,
    /// Verschlossener Stufe-2-Block (base64). Pflicht seit D3b-3.
    #[serde(default)]
    pub stufe2: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Stufe3Antwort {
    pub version: i64,
    pub konflikt: bool,
    /// Bei Konflikt: der aktuelle Server-Stand.
    pub aktuell: Option<Value>,
    /// Immer true: „Dieser Server speichert den Stufe-2-Block.“ WARUM: Ein
    /// älterer Server würde das Feld stufe2 still übergehen – Dispo erkennt
    /// am Fehlen dieser Marke, dass der Team-Stand NICHT angekommen ist.
    pub stufe2: bool,
}

/// PUT /api/dispo/:plan_id/stufe3 – Stufe-3-Paket + verschlossenen Block ablegen.
/// 422 mit kurzem Satz, wenn das Paket nicht zur Positivliste passt oder der
/// Block fehlt/kaputt ist; 409, wenn der Block einen anderen Schlüssel hat.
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

    // Der verschlossene Block (Stufe 2).
    let b64 = body
        .stufe2
        .as_deref()
        .ok_or((StatusCode::UNPROCESSABLE_ENTITY, "Der Team-Block fehlt – bitte Dispo 3000 aktualisieren.".to_string()))?;
    if b64.len() > BLOCK_MAX_BYTES / 3 * 4 + 4 {
        return Err(fehler(StatusCode::PAYLOAD_TOO_LARGE));
    }
    use base64::Engine as _;
    let block = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|_| (StatusCode::UNPROCESSABLE_ENTITY, "Der Team-Block ist nicht lesbar.".to_string()))?;
    let schluessel_id = block_pruefen(&block).map_err(|satz| (StatusCode::UNPROCESSABLE_ENTITY, satz))?;

    let aktuell = sqlx::query_as::<_, (i64, String, Option<String>)>(
        "SELECT version, stufe3_json, schluessel_id FROM dispo_plan WHERE konto_id = ? AND plan_id = ?",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .fetch_optional(&st.pool)
    .await
    .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;

    // Anderer Schlüssel als bisher -> nie überschreiben (vor dem Versions-Vergleich:
    // mit falschem Schlüssel hilft auch ein neuer Versuch nichts).
    if let Some((_, _, Some(bisher))) = &aktuell {
        if *bisher != schluessel_id {
            return Err((
                StatusCode::CONFLICT,
                "Der Plan auf dem Server ist mit einem anderen Team-Schlüssel verschlossen.".into(),
            ));
        }
    }
    match (body.basis_version, &aktuell) {
        (Some(basis), Some((akt_ver, akt_json, _))) if basis != *akt_ver => {
            return Ok(Json(Stufe3Antwort {
                version: *akt_ver,
                konflikt: true,
                aktuell: serde_json::from_str(akt_json).ok(),
                stufe2: true,
            }));
        }
        // Das Gerät kennt eine Version, aber der Plan ist nicht (mehr) da:
        // Er wurde inzwischen zurückgezogen. WARUM nicht einfach neu anlegen:
        // Ein anderer Planungsrechner, der den Stand kurz vorher geholt hat,
        // brächte den Plan sonst still zurück – das Zurückziehen wäre umsonst.
        // Neu anlegen geht nur ohne basis_version (bewusst „Plan teilen“).
        (Some(_), None) => {
            return Ok(Json(Stufe3Antwort { version: 0, konflikt: true, aktuell: None, stufe2: true }));
        }
        _ => {}
    }
    let neue_version = match &aktuell {
        Some((v, _, _)) => v + 1,
        None => {
            let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_plan WHERE konto_id = ?")
                .bind(konto_id)
                .fetch_one(&st.pool)
                .await
                .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
            if anzahl >= PLAENE_MAX {
                return Err((StatusCode::FORBIDDEN, "Zu viele Pläne in diesem Team.".into()));
            }
            let zuletzt: Option<i64> =
                sqlx::query_scalar("SELECT letzte_version FROM dispo_plan_zaehler WHERE konto_id = ? AND plan_id = ?")
                    .bind(konto_id)
                    .bind(&plan_id)
                    .fetch_optional(&st.pool)
                    .await
                    .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
            zuletzt.unwrap_or(0) + 1
        }
    };
    // Platz auf der Platte (grenzen.rs): Ein Plan, der nicht wächst, geht immer.
    let bisher: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(LENGTH(CAST(stufe3_json AS BLOB)) + COALESCE(LENGTH(stufe2), 0)), 0) FROM dispo_plan WHERE konto_id = ? AND plan_id = ?",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .fetch_one(&st.pool)
    .await
    .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    if !crate::grenzen::reserve_ok((text.len() + block.len()) as i64 - bisher) {
        return Err((StatusCode::INSUFFICIENT_STORAGE, crate::grenzen::SERVER_VOLL.into()));
    }
    sqlx::query(
        "INSERT INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am, geaendert_von_geraet, stufe2, schluessel_id)
         VALUES (?, ?, ?, ?, datetime('now'), ?, ?, ?)
         ON CONFLICT(konto_id, plan_id) DO UPDATE SET
            stufe3_json = excluded.stufe3_json,
            version = excluded.version,
            geaendert_am = excluded.geaendert_am,
            geaendert_von_geraet = excluded.geaendert_von_geraet,
            stufe2 = excluded.stufe2,
            schluessel_id = excluded.schluessel_id",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .bind(&text)
    .bind(neue_version)
    .bind(geraet_id)
    .bind(&block)
    .bind(&schluessel_id)
    .execute(&st.pool)
    .await
    .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    // Antworten von Personen, die nicht mehr im Plan stehen, fallen weg (W4).
    crate::dispo_anfrage::personen_aufraeumen(&st.pool, konto_id, &plan_id, &body.inhalt)
        .await
        .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    crate::dispo_vorschlag::personen_aufraeumen(&st.pool, konto_id, &plan_id, &body.inhalt)
        .await
        .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    // Push-Adressen ebenso (Push B1a) – und die von Links, die inzwischen
    // abgelaufen sind (Labor-Befund P-01: ohne Server-Schlüssel läuft kein
    // Minutentakt, der das sonst erledigt).
    crate::dispo_push::personen_aufraeumen(&st.pool, konto_id, &plan_id, &body.inhalt)
        .await
        .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    let heute = crate::dispo_oeffentlich::heute();
    crate::dispo_push::aufraeumen(&st.pool, &heute)
        .await
        .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    // Raumbuchungen: Person weg -> gelöscht, Raum weg -> abgesagt (R1). Erst
    // nach dem Aufräumen der Push-Adressen, damit niemand umsonst vorgemerkt wird.
    crate::dispo_buchung::nach_teilen(&st.pool, konto_id, &plan_id, &body.inhalt, &heute)
        .await
        .map_err(|_| fehler(StatusCode::INTERNAL_SERVER_ERROR))?;
    // Meldungen aufs Handy vormerken (Push B1b): feste Termine alt/neu je
    // Person. Ein Fehler hier lässt das Teilen nie scheitern.
    if let Some((_, alt_json, _)) = &aktuell {
        if let Ok(alt) = serde_json::from_str::<Value>(alt_json) {
            let _ = crate::dispo_push::plan_geteilt(&st.pool, konto_id, &plan_id, &alt, &body.inhalt, &heute).await;
        }
    }

    Ok(Json(Stufe3Antwort { version: neue_version, konflikt: false, aktuell: None, stufe2: true }))
}

/// DELETE /api/dispo/:plan_id/stufe3 – Plan nicht mehr teilen (alles weg).
/// Nur die letzte Versionsnummer bleibt (dispo_plan_zaehler, keine Inhalte).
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
    sqlx::query(
        "INSERT INTO dispo_plan_zaehler (konto_id, plan_id, letzte_version)
         SELECT konto_id, plan_id, version FROM dispo_plan WHERE konto_id = ? AND plan_id = ?
         ON CONFLICT(konto_id, plan_id) DO UPDATE SET
            letzte_version = MAX(dispo_plan_zaehler.letzte_version, excluded.letzte_version)",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .execute(&st.pool)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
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
    // Terminvorschläge und Zusagen ebenfalls.
    crate::dispo_vorschlag::plan_loeschen(&st.pool, konto_id, &plan_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    // Raumbuchungen ebenfalls (R1).
    crate::dispo_buchung::plan_loeschen(&st.pool, konto_id, &plan_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    // Abendberichte (W5-2): auch nicht abgeholte – ohne Plan gibt es keinen Weg zu Dispo.
    crate::dispo_bericht::plan_loeschen(&st.pool, konto_id, &plan_id)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    // Push-Adressen der Links dieses Plans (Push B1a).
    crate::dispo_push::aufraeumen(&st.pool, &crate::dispo_oeffentlich::heute())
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
            leitungen: Default::default(),
            gast_bremse: Default::default(),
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

        // Ältere Pakete (Version 1 und 2, ohne Ablauf) gehen weiter.
        for (version, gut) in [(0, false), (1, true), (2, true), (3, true), (4, false)] {
            let mut p = beispiel();
            for t in p["termine"].as_array_mut().unwrap() {
                t.as_object_mut().unwrap().remove("ablauf");
            }
            p["version"] = version.into();
            assert_eq!(paket_pruefen(&p).is_ok(), gut, "Version {version}");
        }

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

    /// Raumbuchung (R1): Eine Sperre steht nur für einen freigegebenen Raum
    /// auf dem Server – und nie mit ihrem Grund.
    #[test]
    fn raumsperren_nur_fuer_buchbare_raeume_und_ohne_grund() {
        assert_eq!(beispiel()["raumsperren"][0]["raum_id"], "r1", "Beispiel enthält eine Sperre");
        let mut p = beispiel();
        p["spielstaetten"][0]["raeume"][0]["buchbar"] = false.into();
        assert!(paket_pruefen(&p).unwrap_err().starts_with("raumsperren[].raum_id"));
        p["spielstaetten"][0]["raeume"][0]["buchbar"] = "ja".into();
        assert!(paket_pruefen(&p).is_err(), "nur echtes true zählt");
        p.as_object_mut().unwrap().remove("raumsperren");
        assert_eq!(paket_pruefen(&p), Ok(()), "ohne Sperren geht es");
        let mut p = beispiel();
        p["raumsperren"][0]["grund"] = "Boden wird erneuert".into();
        let fehler = paket_pruefen(&p).unwrap_err();
        assert!(fehler.starts_with("raumsperren[].grund") && !fehler.contains("Boden"), "{fehler}");
        let mut p = beispiel();
        p["raumsperren"][0]["raum_id"] = serde_json::Value::Null;
        assert!(paket_pruefen(&p).is_err());
    }

    /// Probenablauf (PP8): nur an Proben, nur ab Version 3, nie mit Notiz
    /// oder unbekannten Feldern.
    #[test]
    fn ablauf_nur_an_proben_ab_version_3_und_ohne_notiz() {
        assert_eq!(beispiel()["termine"][0]["ablauf"]["bloecke"][0]["id"], "k1", "Beispiel enthält einen Ablauf");
        assert_eq!(beispiel()["version"], 3);
        let mut p = beispiel();
        p["version"] = 2.into();
        assert!(paket_pruefen(&p).unwrap_err().contains("ab Paket-Version 3"));
        for art in ["vorstellung", "sonstiges", ""] {
            let mut p = beispiel();
            p["termine"][0]["art"] = art.into();
            assert!(paket_pruefen(&p).unwrap_err().contains("nur für Proben"), "{art}");
        }
        let mut p = beispiel();
        p["termine"][0]["art"] = "endprobe".into();
        assert_eq!(paket_pruefen(&p), Ok(()));
        let faelle: [(&str, fn(&mut Value)); 4] = [
            ("termine[].ablauf.bloecke[].notiz", |a| { a["bloecke"][0]["notiz"] = "intern".into(); }),
            ("termine[].ablauf.bloecke[].szenen[].seiten", |a| { a["bloecke"][3]["szenen"][0]["seiten"] = "12-18".into(); }),
            ("termine[].ablauf.freigegeben_am", |a| { a["freigegeben_am"] = "2026-12-18".into(); }),
            ("termine[].ablauf", |a| { *a = serde_json::Value::Null; }),
        ];
        for (pfad, aendern) in faelle {
            let mut p = beispiel();
            aendern(&mut p["termine"][0]["ablauf"]);
            let fehler = paket_pruefen(&p).expect_err(pfad);
            assert!(fehler.starts_with(pfad) && !fehler.contains("intern"), "{pfad}: {fehler}");
        }
    }

    #[test]
    fn plan_kennung() {
        assert!(plan_id_ok("a1-B_2"));
        for x in ["", "../x", "a b", "ä", &"x".repeat(65)] {
            assert!(!plan_id_ok(x), "{x}");
        }
    }

    /// Ein „verschlossener“ Block, wie Dispo ihn sendet: Kopf echt, der Rest
    /// Zeichensalat (öffnen kann der Server ihn ohnehin nicht).
    fn block(schluessel: u8, laenge: usize) -> Vec<u8> {
        let mut b = b"A3KUEB01".to_vec();
        b.push(0x02);
        b.extend([schluessel; 16]);
        b.resize(laenge.max(BLOCK_MIN_BYTES), 0x5a);
        b
    }
    fn b64(b: &[u8]) -> String {
        use base64::Engine as _;
        base64::engine::general_purpose::STANDARD.encode(b)
    }
    fn schreiben_mit(inhalt: Value, basis: Option<i64>, stufe2: Option<String>) -> Json<Stufe3Schreiben> {
        Json(Stufe3Schreiben { inhalt, basis_version: basis, stufe2 })
    }
    fn schreiben(inhalt: Value, basis: Option<i64>) -> Json<Stufe3Schreiben> {
        schreiben_mit(inhalt, basis, Some(b64(&block(0xaa, 200))))
    }

    #[test]
    fn block_kopf_wird_geprueft() {
        assert_eq!(block_pruefen(&block(0xab, 100)).unwrap(), "ab".repeat(16));
        // Klartext statt verschlossen, falsche Art, zu kurz, zu groß.
        assert!(block_pruefen(br#"{"format":"dispo-stufe2","termine":[]}"#).is_err());
        let mut art = block(0xab, 100);
        art[8] = 0x01;
        assert!(block_pruefen(&art).is_err());
        assert!(block_pruefen(&block(0xab, 100)[..BLOCK_MIN_BYTES - 1]).is_err());
        assert!(block_pruefen(&block(0xab, BLOCK_MAX_BYTES + 1)).is_err());
        assert!(block_pruefen(&block(0xab, BLOCK_MAX_BYTES)).is_ok());
        // Eine volle Sendung (Stufe 3 + Block in base64) passt durch die Grenze.
        assert!(SENDUNG_MAX_BYTES > PAKET_MAX_BYTES + b64(&block(0xab, BLOCK_MAX_BYTES)).len() + 100);
    }

    /// Push B1b: Teilen merkt Meldungen vor – aber nicht bei einem Konflikt.
    #[tokio::test]
    async fn teilen_merkt_meldungen_vor_nur_ohne_konflikt() {
        let st = zwei_teams().await;
        let k = kopf(b"team-1");
        let plan = || Path("plan-1".to_string());
        let teilen = |inhalt: Value, basis: Option<i64>| {
            st.schreib.lock().unwrap().clear();
            stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(inhalt, basis))
        };
        assert!(!teilen(beispiel(), None).await.unwrap().0.konflikt);
        for sql in [
            "INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (1, 'wl-1', 'plan-1', 'lea', 'x1', 'x2', '2099-12-31')",
            "INSERT INTO dispo_push (konto_id, link_id, plan_id, person_id, adresse, p256dh, auth) VALUES (1, 'wl-1', 'plan-1', 'lea', 'https://fcm.googleapis.com/x', 'p', 'a')",
        ] {
            sqlx::query(sql).execute(&st.pool).await.unwrap();
        }
        let arten = || async {
            sqlx::query_scalar::<_, String>("SELECT arten FROM dispo_push_stand WHERE konto_id = 1 AND plan_id = 'plan-1' AND person_id = 'lea'")
                .fetch_optional(&st.pool)
                .await
                .unwrap()
                .unwrap_or_default()
        };
        let mit_termin = |p: &Value, id: &str| {
            let mut p = p.clone();
            let mut t = p["termine"][0].clone();
            t["id"] = id.into();
            t["datum"] = "2099-06-01".into();
            p["termine"].as_array_mut().unwrap().push(t);
            p
        };

        let neu = mit_termin(&beispiel(), "neu");
        assert!(!teilen(neu.clone(), Some(1)).await.unwrap().0.konflikt);
        assert_eq!(arten().await, "termin_neu");
        assert!(!teilen(neu.clone(), Some(2)).await.unwrap().0.konflikt);
        assert_eq!(arten().await, "termin_neu", "gleich nochmal geteilt: nichts dazu");

        // Konflikt (alte Basis): nichts gespeichert, also auch nichts vorgemerkt.
        sqlx::query("UPDATE dispo_push_stand SET arten = ''").execute(&st.pool).await.unwrap();
        assert!(teilen(mit_termin(&neu, "noch"), Some(1)).await.unwrap().0.konflikt);
        assert_eq!(arten().await, "");
    }

    /// Labor-Befund P-01: Beim Teilen fällt auch die Push-Adresse eines
    /// abgelaufenen Links weg – die eines gültigen bleibt.
    #[tokio::test]
    async fn teilen_loescht_push_adressen_abgelaufener_links() {
        let st = zwei_teams().await;
        let k = kopf(b"team-1");
        let teilen = |basis: Option<i64>| {
            st.schreib.lock().unwrap().clear();
            stufe3_schreiben(State(st.clone()), k.clone(), Path("plan-1".to_string()), schreiben(beispiel(), basis))
        };
        assert!(!teilen(None).await.unwrap().0.konflikt);
        for (link, bis) in [("wl-alt", "2020-01-01"), ("wl-neu", "2099-12-31")] {
            sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (1, ?1, 'plan-1', 'lea', ?1 || '-s', ?1 || '-k', ?2)")
                .bind(link)
                .bind(bis)
                .execute(&st.pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO dispo_push (konto_id, link_id, plan_id, person_id, adresse, p256dh, auth) VALUES (1, ?, 'plan-1', 'lea', 'https://fcm.googleapis.com/x', 'p', 'a')")
                .bind(link)
                .execute(&st.pool)
                .await
                .unwrap();
        }
        assert!(!teilen(Some(1)).await.unwrap().0.konflikt);
        let da: Vec<String> = sqlx::query_scalar("SELECT link_id FROM dispo_push").fetch_all(&st.pool).await.unwrap();
        assert_eq!(da, vec!["wl-neu".to_string()]);
    }

    #[tokio::test]
    async fn block_pflicht_schluessel_bleibt_stand_mit_block_lesen() {
        let st = zwei_teams().await;
        let k = kopf(b"team-1");
        let plan = || Path("plan-1".to_string());
        let lesen = || async { stufe3_lesen(State(st.clone()), kopf(b"team-1"), Path("plan-1".to_string())).await };

        // Ohne Block, mit Klartext, mit kaputtem base64: abgelehnt, nichts gespeichert.
        for (stufe2, wort) in [
            (None, "fehlt"),
            (Some(b64(br#"{"format":"dispo-stufe2","geheim":"Lea"}"#)), "nicht verschlossen"),
            (Some("kein base64!".to_string()), "nicht lesbar"),
        ] {
            st.schreib.lock().unwrap().clear();
            let (code, satz) = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), None, stufe2)).await.unwrap_err();
            assert_eq!(code, StatusCode::UNPROCESSABLE_ENTITY, "{wort}");
            assert!(satz.contains(wort), "{wort}: {satz}");
            assert!(!satz.contains("Lea"));
        }
        assert_eq!(lesen().await.unwrap_err(), StatusCode::NOT_FOUND);

        // Zu groß.
        st.schreib.lock().unwrap().clear();
        let gross = Some(b64(&block(0xaa, BLOCK_MAX_BYTES + 10)));
        let (code, _) = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), None, gross)).await.unwrap_err();
        assert_eq!(code, StatusCode::PAYLOAD_TOO_LARGE);

        // Richtig: gespeichert, Marke stufe2 = true, Block kommt über /stand genauso zurück.
        st.schreib.lock().unwrap().clear();
        let a = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), None, Some(b64(&block(0xaa, 300))))).await.unwrap();
        assert_eq!((a.0.version, a.0.konflikt, a.0.stufe2), (1, false, true));
        let stand = stand_lesen(State(st.clone()), k.clone(), plan()).await.unwrap();
        assert_eq!(stand.0.version, 1);
        assert_eq!(stand.0.inhalt, beispiel());
        assert_eq!(stand.0.stufe2.as_deref(), Some(b64(&block(0xaa, 300)).as_str()));

        // Anderer Schlüssel: 409, Stand bleibt – auch mit „richtiger“ Version.
        st.schreib.lock().unwrap().clear();
        let fremd = Some(b64(&block(0xbb, 300)));
        let (code, satz) = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), Some(1), fremd)).await.unwrap_err();
        assert_eq!(code, StatusCode::CONFLICT);
        assert!(satz.contains("anderen Team-Schlüssel"));
        assert_eq!(stand_lesen(State(st.clone()), k.clone(), plan()).await.unwrap().0.stufe2.as_deref(), Some(b64(&block(0xaa, 300)).as_str()));

        // Fremdes Team sieht den Block nicht.
        assert_eq!(stand_lesen(State(st.clone()), kopf(b"team-2"), plan()).await.unwrap_err(), StatusCode::NOT_FOUND);
        // Konflikt-Antwort trägt die Marke ebenfalls.
        st.schreib.lock().unwrap().clear();
        let _ = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), Some(1))).await.unwrap();
        st.schreib.lock().unwrap().clear();
        let c = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), Some(1))).await.unwrap();
        assert!(c.0.konflikt && c.0.stufe2);
    }

    /// Der Plan auf dem VPS stammt von vor D3b-3: Zeile da, aber stufe2 und
    /// schluessel_id leer (die Spalten kamen per ALTER TABLE dazu).
    #[tokio::test]
    async fn alter_plan_ohne_block_nimmt_den_ersten_block_an() {
        let st = zwei_teams().await;
        let k = kopf(b"team-1");
        let plan = || Path("plan-1".to_string());
        let _ = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), None)).await.unwrap();
        sqlx::query("UPDATE dispo_plan SET stufe2 = NULL, schluessel_id = NULL").execute(&st.pool).await.unwrap();

        // Holen geht, nur ohne Block.
        let stand = stand_lesen(State(st.clone()), k.clone(), plan()).await.unwrap();
        assert_eq!((stand.0.version, stand.0.stufe2), (1, None));
        // Erste Sendung mit Block: angenommen (kein 409), Schlüssel wird festgelegt.
        st.schreib.lock().unwrap().clear();
        let a = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), Some(1), Some(b64(&block(0xbb, 120))))).await.unwrap();
        assert_eq!((a.0.version, a.0.konflikt), (2, false));
        // Danach gilt dieser Schlüssel.
        st.schreib.lock().unwrap().clear();
        let (code, _) = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), Some(2), Some(b64(&block(0xcc, 120))))).await.unwrap_err();
        assert_eq!(code, StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn nach_zurueckziehen_zaehlt_die_version_weiter() {
        let st = zwei_teams().await;
        let k = kopf(b"team-1");
        let plan = || Path("plan-1".to_string());
        for basis in [None, Some(1), Some(2)] {
            st.schreib.lock().unwrap().clear();
            let _ = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), basis)).await.unwrap();
        }
        st.schreib.lock().unwrap().clear();
        stufe3_loeschen(State(st.clone()), k.clone(), plan()).await.unwrap();
        assert_eq!(stand_lesen(State(st.clone()), k.clone(), plan()).await.unwrap_err(), StatusCode::NOT_FOUND);
        // Ein anderer Planungsrechner sendet noch auf seiner alten Version:
        // Konflikt, NICHTS angelegt – das Zurückziehen bleibt bestehen.
        st.schreib.lock().unwrap().clear();
        let alt = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), Some(3))).await.unwrap();
        assert_eq!((alt.0.konflikt, alt.0.version, alt.0.aktuell.is_none()), (true, 0, true));
        assert_eq!(stand_lesen(State(st.clone()), k.clone(), plan()).await.unwrap_err(), StatusCode::NOT_FOUND);
        // Neu geteilt (auch mit neuem Schlüssel erlaubt – der alte Stand ist weg): Version 4, nicht 1.
        st.schreib.lock().unwrap().clear();
        let neu = stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben_mit(beispiel(), None, Some(b64(&block(0xcc, 100))))).await.unwrap();
        assert_eq!(neu.0.version, 4);
        // Zweimal zurückziehen senkt den Zähler nie.
        st.schreib.lock().unwrap().clear();
        stufe3_loeschen(State(st.clone()), k.clone(), plan()).await.unwrap();
        st.schreib.lock().unwrap().clear();
        stufe3_loeschen(State(st.clone()), k.clone(), plan()).await.unwrap();
        st.schreib.lock().unwrap().clear();
        assert_eq!(stufe3_schreiben(State(st.clone()), k.clone(), plan(), schreiben(beispiel(), None)).await.unwrap().0.version, 5);
        // Anderes Team: eigener Zähler.
        assert_eq!(stufe3_schreiben(State(st.clone()), kopf(b"team-2"), plan(), schreiben(beispiel(), None)).await.unwrap().0.version, 1);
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
