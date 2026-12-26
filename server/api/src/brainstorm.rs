//! Brainstorm 3000 – Ablage für geteilte Projekte (B7b).
//!
//! WAS: Teilt jemand ein Brainstorm-Projekt, legt sein Rechner hier
//! VERSCHLOSSENE Pakete ab (CLAUDE.md, Grundprinzip 6): den Stand des Projekts
//! (Blätter, Personen und Räume als Yjs-Daten) und die Bilder. Der Server kann
//! sie NICHT öffnen. Er sieht nur Kennungen (Projekt, Bild, Schlüssel), welches
//! Gerät wann wie viel geschickt hat, und die Größe. Es gibt keine Stufe 3:
//! nichts im Klartext, keinen Web-Link, kein Kalender-Abo.
//!
//! WER: Nur Geräte mit Brainstorm-Ausweis (mTLS über Caddy :8443, siehe
//! `brainstorm_geraet`). Jedes Team (Konto) sieht nur seine eigenen Projekte;
//! Antrag- und Dispo-Geräte desselben Teams sehen hier nichts.
//!
//! WIE es zusammenläuft („nacheinander“): Jedes Gerät hat je Projekt EINEN
//! Platz für seinen Stand und überschreibt ihn mit seinem neuesten. Ein Stand
//! enthält immer alles, was das Gerät kennt (auch das schon von anderen
//! Übernommene). Die anderen holen sich die Plätze, die sich seit ihrem letzten
//! Blick geändert haben (fortlaufende Nummer `nr`), und führen sie mit Yjs
//! zusammen. So wächst nichts endlos an, und ein Gerät, das länger weg war,
//! bekommt trotzdem alles.
//!
//! SCHLÜSSEL: Jedes Projekt hat genau EINEN gültigen Projekt-Schlüssel; der
//! Server kennt nur dessen Kennung (steht offen im Kopf jedes Pakets). Pakete
//! mit einem anderen Schlüssel lehnt er ab (409). Wird das Projekt neu
//! verschlossen (jemand wurde herausgenommen), löscht er alle alten Pakete.
//! Ist ein Projekt „mit dem ganzen Team“ geteilt, liegt hier auch der
//! Projekt-Schlüssel – verschlossen mit dem Brainstorm-Team-Schlüssel, dessen
//! Kennung der Server je Team festhält. So legt kein zweiter Rechner aus
//! Versehen einen zweiten Team-Schlüssel an.
//!
//! K4 (Konten zusammenlegen): `konto_id` ist überall eine gewöhnliche Spalte,
//! die man umhängen kann; beim Zusammenlegen wird nichts gelöscht.

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqlitePool;

use crate::{abo_gate_ok, brainstorm_geraet, grenzen, tempo_ok, AppState};

/// Stand eines Projekts höchstens (wie Brainstorm: teilen.rs MAX_STAND).
pub const STAND_MAX_BYTES: usize = 4 * 1024 * 1024;
/// Ein Bild höchstens (wie Brainstorm: teilen.rs MAX_BILD).
pub const BILD_MAX_BYTES: usize = 8 * 1024 * 1024;
/// Verschlossener Projekt-Schlüssel höchstens (wie teilen.rs: 64 KB).
const SCHLUESSEL_MAX_BYTES: usize = 64 * 1024;
/// Geteilte Projekte je Team.
pub const PROJEKTE_MAX: i64 = 200;
/// Bilder je Projekt (wie die Prüfung in Brainstorm: teilen.js).
pub const BILDER_MAX: i64 = 2000;
/// „Stände holen“ in Portionen: so viel höchstens auf einmal (mindestens aber
/// einen Stand). NUR wenn das Gerät mit `portion=1` danach fragt; es liest dann
/// `mehr` und fragt mit der letzten erhaltenen Nummer weiter.
const PORTION_BYTES: i64 = 8 * 1024 * 1024;
/// Ohne `portion=1` kommt immer alles in einem Stück – oder, wenn es mehr als
/// das ist, eine Absage (413). WARUM nicht still kürzen? Das Gerät hielte den
/// Rest sonst für nicht vorhanden. WARUM überhaupt eine Grenze? Alles liegt beim
/// Ausliefern mehrfach im Arbeitsspeicher. Wie viel ein Team ablegen darf: grenzen.rs.
const EIN_STUECK_BYTES: i64 = 16 * 1024 * 1024;
/// So groß darf eine Sendung sein: Paket in base64 (+ Rand). WARUM eigens:
/// axum nimmt ohne Angabe nur etwa 2 MB an.
pub const STAND_SENDUNG_MAX: usize = STAND_MAX_BYTES / 3 * 4 + 64 * 1024;
pub const BILD_SENDUNG_MAX: usize = BILD_MAX_BYTES / 3 * 4 + 64 * 1024;

/// Kopf eines verschlossenen Pakets (uebergabe.rs, „Postfach-Nachricht“):
/// Kennung, Art, Schlüssel-Kennung, Nonce – und am Ende das Siegel.
const KENNUNG: &[u8; 8] = b"A3KUEB01";
const ART: u8 = 0x02;
const ID_LAENGE: usize = 16;
const MIN_BYTES: usize = 8 + 1 + ID_LAENGE + 12 + 16;

/// Tabellen anlegen (idempotent).
pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    for sql in [
        // Kennung des Brainstorm-Team-Schlüssels je Team (der erste gilt).
        "CREATE TABLE IF NOT EXISTS brainstorm_team (
            konto_id INTEGER PRIMARY KEY REFERENCES konto(id),
            team_schluessel_id TEXT NOT NULL,
            angelegt_am TEXT NOT NULL DEFAULT (datetime('now'))
        )",
        // Ein geteiltes Projekt: Kennung des gültigen Projekt-Schlüssels und –
        // nur bei „ganzes Team“ – der damit verschlossene Projekt-Schlüssel.
        "CREATE TABLE IF NOT EXISTS brainstorm_projekt (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            projekt_id TEXT NOT NULL,
            schluessel_id TEXT NOT NULL,
            schluessel_paket BLOB,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, projekt_id)
        )",
        // Je Projekt und Gerät der neueste Stand.
        "CREATE TABLE IF NOT EXISTS brainstorm_stand (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            projekt_id TEXT NOT NULL,
            geraet_id INTEGER NOT NULL REFERENCES geraet(id),
            nr INTEGER NOT NULL,
            paket BLOB NOT NULL,
            groesse INTEGER NOT NULL,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, projekt_id, geraet_id)
        )",
        // Bilder: einmal abgelegt, ändern sie sich nie (neue Kennung = neues Bild).
        "CREATE TABLE IF NOT EXISTS brainstorm_bild (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            projekt_id TEXT NOT NULL,
            bild_id TEXT NOT NULL,
            paket BLOB NOT NULL,
            groesse INTEGER NOT NULL,
            von_geraet INTEGER REFERENCES geraet(id),
            angelegt_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, projekt_id, bild_id)
        )",
        // Fortlaufende Nummer der Stände (für „was ist neu seit …“).
        "CREATE TABLE IF NOT EXISTS brainstorm_zaehler (id INTEGER PRIMARY KEY CHECK (id = 1), nr INTEGER NOT NULL)",
        "INSERT OR IGNORE INTO brainstorm_zaehler (id, nr) VALUES (1, 0)",
        // Belegten Platz zusammenzählen, ohne die Pakete selbst zu lesen.
        "CREATE INDEX IF NOT EXISTS brainstorm_stand_platz ON brainstorm_stand(konto_id, groesse)",
        "CREATE INDEX IF NOT EXISTS brainstorm_bild_platz ON brainstorm_bild(konto_id, groesse)",
    ] {
        sqlx::query(sql).execute(pool).await?;
    }
    Ok(())
}

/// Kennungen von Projekten und Bildern: wie Brainstorm sie macht (a–z, 0–9).
fn kennung_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
}

/// Schlüssel-Kennung: 32 Hex-Zeichen (16 Byte).
fn schluessel_id_ok(id: &str) -> bool {
    id.len() == 2 * ID_LAENGE && id.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

/// Kopf eines verschlossenen Pakets prüfen. -> Kennung des Schlüssels.
/// Öffnen kann der Server es nicht – das ist Absicht.
pub fn paket_pruefen(bytes: &[u8], max: usize) -> Result<String, (StatusCode, String)> {
    if bytes.len() > max {
        return Err((StatusCode::PAYLOAD_TOO_LARGE, String::new()));
    }
    if bytes.len() < MIN_BYTES || &bytes[..8] != KENNUNG || bytes[8] != ART {
        return Err((StatusCode::UNPROCESSABLE_ENTITY, "Das Paket ist nicht verschlossen oder hat ein unbekanntes Format.".into()));
    }
    Ok(hex::encode(&bytes[9..9 + ID_LAENGE]))
}

fn b64_lesen(text: &str, max: usize) -> Result<Vec<u8>, (StatusCode, String)> {
    if text.len() > max / 3 * 4 + 4 {
        return Err((StatusCode::PAYLOAD_TOO_LARGE, String::new()));
    }
    base64::engine::general_purpose::STANDARD
        .decode(text)
        .map_err(|_| (StatusCode::UNPROCESSABLE_ENTITY, "Das Paket ist nicht lesbar.".into()))
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

type Fehler = (StatusCode, String);
fn intern<E>(_: E) -> Fehler {
    (StatusCode::INTERNAL_SERVER_ERROR, String::new())
}
fn nur(s: StatusCode) -> Fehler {
    (s, String::new())
}

/// Gerät prüfen; bei schreibenden Wegen auch Abo und Tempo-Bremse.
async fn geraet(st: &AppState, headers: &HeaderMap, schreibt: bool) -> Result<(i64, i64), Fehler> {
    let (konto_id, geraet_id) = brainstorm_geraet(&st.pool, headers).await.map_err(nur)?;
    if schreibt {
        if !abo_gate_ok(&st.pool, konto_id, 0).await {
            return Err(nur(StatusCode::PAYMENT_REQUIRED));
        }
        if !tempo_ok(st, geraet_id) {
            return Err(nur(StatusCode::TOO_MANY_REQUESTS));
        }
    }
    Ok((konto_id, geraet_id))
}

/// Kennung des gültigen Projekt-Schlüssels (None = Projekt nicht geteilt).
async fn projekt_schluessel(pool: &SqlitePool, konto_id: i64, projekt: &str) -> Result<Option<String>, Fehler> {
    sqlx::query_scalar("SELECT schluessel_id FROM brainstorm_projekt WHERE konto_id = ? AND projekt_id = ?")
        .bind(konto_id)
        .bind(projekt)
        .fetch_optional(pool)
        .await
        .map_err(intern)
}

/// Paket gehört zum Projekt und hat dessen gültigen Schlüssel? Sonst 404 / 409.
async fn passt_zum_projekt(pool: &SqlitePool, konto_id: i64, projekt: &str, schluessel_id: &str) -> Result<(), Fehler> {
    match projekt_schluessel(pool, konto_id, projekt).await? {
        None => Err((StatusCode::NOT_FOUND, "Dieses Projekt ist nicht (mehr) geteilt.".into())),
        Some(s) if s != schluessel_id => Err((
            StatusCode::CONFLICT,
            "Das Projekt ist inzwischen mit einem anderen Schlüssel verschlossen.".into(),
        )),
        Some(_) => Ok(()),
    }
}

/// Belegter Platz des Teams (Stände + Bilder + Schlüssel) in Bytes.
async fn belegt(pool: &SqlitePool, konto_id: i64) -> Result<i64, Fehler> {
    sqlx::query_scalar(
        "SELECT COALESCE((SELECT SUM(groesse) FROM brainstorm_stand WHERE konto_id = ?1), 0)
              + COALESCE((SELECT SUM(groesse) FROM brainstorm_bild WHERE konto_id = ?1), 0)
              + COALESCE((SELECT SUM(LENGTH(schluessel_paket)) FROM brainstorm_projekt WHERE konto_id = ?1), 0)",
    )
    .bind(konto_id)
    .fetch_one(pool)
    .await
    .map_err(intern)
}

// ---------- Team-Schlüssel (nur seine Kennung) ----------

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Team {
    pub team_schluessel_id: Option<String>,
}

/// GET /api/brainstorm/team – Gibt es im Team schon einen Brainstorm-Team-Schlüssel?
/// Wenn ja, braucht ein neuer Rechner eine Einladung, statt einen eigenen anzulegen.
pub async fn team_lesen(State(st): State<AppState>, headers: HeaderMap) -> Result<Json<Team>, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, false).await?;
    let id = sqlx::query_scalar("SELECT team_schluessel_id FROM brainstorm_team WHERE konto_id = ?")
        .bind(konto_id)
        .fetch_optional(&st.pool)
        .await
        .map_err(intern)?;
    Ok(Json(Team { team_schluessel_id: id }))
}

/// PUT /api/brainstorm/team – Kennung des Team-Schlüssels festhalten. Der erste
/// gilt; derselbe noch einmal ist in Ordnung, ein anderer -> 409.
pub async fn team_schreiben(State(st): State<AppState>, headers: HeaderMap, Json(body): Json<Team>) -> Result<Json<Team>, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, true).await?;
    let neu = body.team_schluessel_id.filter(|s| schluessel_id_ok(s)).ok_or_else(|| nur(StatusCode::BAD_REQUEST))?;
    sqlx::query("INSERT OR IGNORE INTO brainstorm_team (konto_id, team_schluessel_id) VALUES (?, ?)")
        .bind(konto_id)
        .bind(&neu)
        .execute(&st.pool)
        .await
        .map_err(intern)?;
    let gilt: String = sqlx::query_scalar("SELECT team_schluessel_id FROM brainstorm_team WHERE konto_id = ?")
        .bind(konto_id)
        .fetch_one(&st.pool)
        .await
        .map_err(intern)?;
    if gilt != neu {
        return Err((StatusCode::CONFLICT, "Im Team gibt es schon einen Brainstorm-Schlüssel. Bitte lass dich einladen.".into()));
    }
    Ok(Json(Team { team_schluessel_id: Some(gilt) }))
}

// ---------- Projekte ----------

#[derive(Serialize, Deserialize, Debug)]
pub struct StandKurz {
    pub nr: i64,
    pub groesse: i64,
    pub eigen: bool,
    pub geaendert_am: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct ProjektKurz {
    pub projekt: String,
    pub schluessel_id: String,
    /// Projekt-Schlüssel, verschlossen mit dem Team-Schlüssel (base64); nur bei „ganzes Team“.
    pub schluessel_paket: Option<String>,
    pub geaendert_am: String,
    pub staende: Vec<StandKurz>,
    pub bilder: i64,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Projekte {
    pub projekte: Vec<ProjektKurz>,
    pub belegt: i64,
    pub grenze: i64,
}

/// GET /api/brainstorm/projekte – alle geteilten Projekte des Teams, ohne Inhalt.
pub async fn projekte_lesen(State(st): State<AppState>, headers: HeaderMap) -> Result<Json<Projekte>, Fehler> {
    let (konto_id, geraet_id) = geraet(&st, &headers, false).await?;
    let zeilen = sqlx::query_as::<_, (String, String, Option<Vec<u8>>, String)>(
        "SELECT projekt_id, schluessel_id, schluessel_paket, geaendert_am FROM brainstorm_projekt WHERE konto_id = ? ORDER BY projekt_id",
    )
    .bind(konto_id)
    .fetch_all(&st.pool)
    .await
    .map_err(intern)?;
    let mut projekte = Vec::with_capacity(zeilen.len());
    for (projekt, schluessel_id, paket, geaendert_am) in zeilen {
        let staende = sqlx::query_as::<_, (i64, i64, i64, String)>(
            "SELECT nr, groesse, geraet_id, geaendert_am FROM brainstorm_stand WHERE konto_id = ? AND projekt_id = ? ORDER BY nr",
        )
        .bind(konto_id)
        .bind(&projekt)
        .fetch_all(&st.pool)
        .await
        .map_err(intern)?
        .into_iter()
        .map(|(nr, groesse, g, geaendert_am)| StandKurz { nr, groesse, eigen: g == geraet_id, geaendert_am })
        .collect();
        let bilder: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM brainstorm_bild WHERE konto_id = ? AND projekt_id = ?")
            .bind(konto_id)
            .bind(&projekt)
            .fetch_one(&st.pool)
            .await
            .map_err(intern)?;
        projekte.push(ProjektKurz { projekt, schluessel_id, schluessel_paket: paket.as_deref().map(b64), geaendert_am, staende, bilder });
    }
    Ok(Json(Projekte { projekte, belegt: belegt(&st.pool, konto_id).await?, grenze: grenzen::team_grenze(&st.pool, konto_id).await? }))
}

#[derive(Deserialize, Debug)]
pub struct ProjektSchreiben {
    pub schluessel_id: String,
    #[serde(default)]
    pub schluessel_paket: Option<String>,
}

/// PUT /api/brainstorm/projekte/:projekt – Projekt teilen, umstellen (ganzes
/// Team / nur Eingeladene) oder neu verschließen. Ein NEUER Schlüssel löscht
/// alle alten Pakete: Sie ließen sich mit dem neuen ohnehin nicht öffnen.
pub async fn projekt_schreiben(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(projekt): Path<String>,
    Json(body): Json<ProjektSchreiben>,
) -> Result<StatusCode, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, true).await?;
    if !kennung_ok(&projekt) || !schluessel_id_ok(&body.schluessel_id) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let paket = match body.schluessel_paket.as_deref() {
        None => None,
        Some(t) => {
            let bytes = b64_lesen(t, SCHLUESSEL_MAX_BYTES)?;
            let mit = paket_pruefen(&bytes, SCHLUESSEL_MAX_BYTES)?;
            // Verschlossen mit dem Team-Schlüssel, den das Team festgehalten hat?
            let team: Option<String> = sqlx::query_scalar("SELECT team_schluessel_id FROM brainstorm_team WHERE konto_id = ?")
                .bind(konto_id)
                .fetch_optional(&st.pool)
                .await
                .map_err(intern)?;
            if team.as_deref() != Some(mit.as_str()) {
                return Err((StatusCode::CONFLICT, "Der Projekt-Schlüssel ist nicht mit dem Team-Schlüssel dieses Teams verschlossen.".into()));
            }
            Some(bytes)
        }
    };
    let bisher = projekt_schluessel(&st.pool, konto_id, &projekt).await?;
    if bisher.is_none() {
        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM brainstorm_projekt WHERE konto_id = ?")
            .bind(konto_id)
            .fetch_one(&st.pool)
            .await
            .map_err(intern)?;
        if anzahl >= PROJEKTE_MAX {
            return Err((StatusCode::INSUFFICIENT_STORAGE, format!("Ein Team kann höchstens {PROJEKTE_MAX} Projekte teilen.")));
        }
    }
    let mut tx = st.pool.begin().await.map_err(intern)?;
    if bisher.as_deref().is_some_and(|b| b != body.schluessel_id) {
        for tabelle in ["brainstorm_stand", "brainstorm_bild"] {
            sqlx::query(&format!("DELETE FROM {tabelle} WHERE konto_id = ? AND projekt_id = ?"))
                .bind(konto_id)
                .bind(&projekt)
                .execute(&mut *tx)
                .await
                .map_err(intern)?;
        }
    }
    sqlx::query(
        "INSERT INTO brainstorm_projekt (konto_id, projekt_id, schluessel_id, schluessel_paket) VALUES (?, ?, ?, ?)
         ON CONFLICT (konto_id, projekt_id) DO UPDATE SET schluessel_id = excluded.schluessel_id,
           schluessel_paket = excluded.schluessel_paket, geaendert_am = datetime('now')",
    )
    .bind(konto_id)
    .bind(&projekt)
    .bind(&body.schluessel_id)
    .bind(paket)
    .execute(&mut *tx)
    .await
    .map_err(intern)?;
    tx.commit().await.map_err(intern)?;
    Ok(if bisher.is_some() { StatusCode::OK } else { StatusCode::CREATED })
}

/// DELETE /api/brainstorm/projekte/:projekt – „Teilen beenden“: alles zu
/// diesem Projekt verschwindet vom Server.
pub async fn projekt_loeschen(State(st): State<AppState>, headers: HeaderMap, Path(projekt): Path<String>) -> Result<StatusCode, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, true).await?;
    if !kennung_ok(&projekt) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let mut tx = st.pool.begin().await.map_err(intern)?;
    let mut weg = 0;
    for tabelle in ["brainstorm_stand", "brainstorm_bild", "brainstorm_projekt"] {
        weg = sqlx::query(&format!("DELETE FROM {tabelle} WHERE konto_id = ? AND projekt_id = ?"))
            .bind(konto_id)
            .bind(&projekt)
            .execute(&mut *tx)
            .await
            .map_err(intern)?
            .rows_affected();
    }
    tx.commit().await.map_err(intern)?;
    Ok(if weg == 0 { StatusCode::NOT_FOUND } else { StatusCode::NO_CONTENT })
}

// ---------- Stände ----------

#[derive(Deserialize, Serialize, Debug)]
pub struct Paket {
    pub paket: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct StandAntwort {
    pub nr: i64,
}

/// PUT /api/brainstorm/projekte/:projekt/stand – eigenen neuesten Stand ablegen.
pub async fn stand_schreiben(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(projekt): Path<String>,
    Json(body): Json<Paket>,
) -> Result<Json<StandAntwort>, Fehler> {
    let (konto_id, geraet_id) = geraet(&st, &headers, true).await?;
    if !kennung_ok(&projekt) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let bytes = b64_lesen(&body.paket, STAND_MAX_BYTES)?;
    let schluessel_id = paket_pruefen(&bytes, STAND_MAX_BYTES)?;
    passt_zum_projekt(&st.pool, konto_id, &projekt, &schluessel_id).await?;
    let alt: i64 = sqlx::query_scalar("SELECT COALESCE(SUM(groesse), 0) FROM brainstorm_stand WHERE konto_id = ? AND projekt_id = ? AND geraet_id = ?")
        .bind(konto_id)
        .bind(&projekt)
        .bind(geraet_id)
        .fetch_one(&st.pool)
        .await
        .map_err(intern)?;
    grenzen::brainstorm_platz(&st.pool, konto_id, belegt(&st.pool, konto_id).await?, bytes.len() as i64 - alt).await?;
    let mut tx = st.pool.begin().await.map_err(intern)?;
    let nr: i64 = sqlx::query_scalar("UPDATE brainstorm_zaehler SET nr = nr + 1 WHERE id = 1 RETURNING nr")
        .fetch_one(&mut *tx)
        .await
        .map_err(intern)?;
    sqlx::query(
        "INSERT INTO brainstorm_stand (konto_id, projekt_id, geraet_id, nr, paket, groesse) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (konto_id, projekt_id, geraet_id) DO UPDATE SET nr = excluded.nr, paket = excluded.paket,
           groesse = excluded.groesse, geaendert_am = datetime('now')",
    )
    .bind(konto_id)
    .bind(&projekt)
    .bind(geraet_id)
    .bind(nr)
    .bind(&bytes)
    .bind(bytes.len() as i64)
    .execute(&mut *tx)
    .await
    .map_err(intern)?;
    tx.commit().await.map_err(intern)?;
    Ok(Json(StandAntwort { nr }))
}

#[derive(Deserialize, Debug, Default)]
pub struct Seit {
    #[serde(default)]
    pub seit: i64,
    /// 1 = in Portionen, sonst alles in einem Stück.
    #[serde(default)]
    pub portion: u8,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Stand {
    pub nr: i64,
    pub paket: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Staende {
    pub staende: Vec<Stand>,
    /// Es gibt noch weitere (nur bei `portion=1`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub mehr: bool,
}

/// GET /api/brainstorm/projekte/:projekt/staende?seit=N – Stände der anderen
/// Geräte, die sich seit Nummer N geändert haben, die ältesten zuerst. Mit
/// `&portion=1` höchstens PORTION_BYTES auf einmal.
pub async fn staende_lesen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(projekt): Path<String>,
    Query(q): Query<Seit>,
) -> Result<Json<Staende>, Fehler> {
    let (konto_id, geraet_id) = geraet(&st, &headers, false).await?;
    if !kennung_ok(&projekt) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    if projekt_schluessel(&st.pool, konto_id, &projekt).await?.is_none() {
        return Err((StatusCode::NOT_FOUND, "Dieses Projekt ist nicht (mehr) geteilt.".into()));
    }
    // Der eigene Stand kommt nicht mit: Den hat das Gerät ja schon.
    let groessen = sqlx::query_as::<_, (i64, i64)>(
        "SELECT nr, groesse FROM brainstorm_stand WHERE konto_id = ? AND projekt_id = ? AND nr > ? AND geraet_id <> ? ORDER BY nr",
    )
    .bind(konto_id)
    .bind(&projekt)
    .bind(q.seit)
    .bind(geraet_id)
    .fetch_all(&st.pool)
    .await
    .map_err(intern)?;
    if q.portion == 0 && groessen.iter().map(|(_, g)| g).sum::<i64>() > EIN_STUECK_BYTES {
        return Err((StatusCode::PAYLOAD_TOO_LARGE, "Dieses Projekt ist zu groß, um es auf einmal zu holen.".into()));
    }
    let mut summe = 0;
    let bis = groessen
        .iter()
        .enumerate()
        .take_while(|(i, (_, g))| {
            summe += g;
            q.portion == 0 || *i == 0 || summe <= PORTION_BYTES
        })
        .last()
        .map_or(q.seit, |(_, (nr, _))| *nr);
    let staende = sqlx::query_as::<_, (i64, Vec<u8>)>(
        "SELECT nr, paket FROM brainstorm_stand WHERE konto_id = ? AND projekt_id = ? AND nr > ? AND nr <= ? AND geraet_id <> ? ORDER BY nr",
    )
    .bind(konto_id)
    .bind(&projekt)
    .bind(q.seit)
    .bind(bis)
    .bind(geraet_id)
    .fetch_all(&st.pool)
    .await
    .map_err(intern)?
    .into_iter()
    .map(|(nr, paket)| Stand { nr, paket: b64(&paket) })
    .collect();
    Ok(Json(Staende { staende, mehr: groessen.last().is_some_and(|(nr, _)| *nr > bis) }))
}

// ---------- Bilder ----------

/// PUT /api/brainstorm/projekte/:projekt/bilder/:bild – Bild ablegen. Ein Bild
/// ändert sich nie: Gibt es die Kennung schon, bleibt das erste (200).
pub async fn bild_schreiben(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((projekt, bild)): Path<(String, String)>,
    Json(body): Json<Paket>,
) -> Result<StatusCode, Fehler> {
    let (konto_id, geraet_id) = geraet(&st, &headers, true).await?;
    if !kennung_ok(&projekt) || !kennung_ok(&bild) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let bytes = b64_lesen(&body.paket, BILD_MAX_BYTES)?;
    let schluessel_id = paket_pruefen(&bytes, BILD_MAX_BYTES)?;
    passt_zum_projekt(&st.pool, konto_id, &projekt, &schluessel_id).await?;
    let (da, anzahl): (i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(bild_id = ?), 0), COUNT(*) FROM brainstorm_bild WHERE konto_id = ? AND projekt_id = ?",
    )
    .bind(&bild)
    .bind(konto_id)
    .bind(&projekt)
    .fetch_one(&st.pool)
    .await
    .map_err(intern)?;
    if da > 0 {
        return Ok(StatusCode::OK);
    }
    if anzahl >= BILDER_MAX {
        return Err((StatusCode::INSUFFICIENT_STORAGE, format!("Ein geteiltes Projekt kann höchstens {BILDER_MAX} Bilder haben.")));
    }
    grenzen::brainstorm_platz(&st.pool, konto_id, belegt(&st.pool, konto_id).await?, bytes.len() as i64).await?;
    sqlx::query("INSERT OR IGNORE INTO brainstorm_bild (konto_id, projekt_id, bild_id, paket, groesse, von_geraet) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(konto_id)
        .bind(&projekt)
        .bind(&bild)
        .bind(&bytes)
        .bind(bytes.len() as i64)
        .bind(geraet_id)
        .execute(&st.pool)
        .await
        .map_err(intern)?;
    Ok(StatusCode::CREATED)
}

#[derive(Serialize, Deserialize, Debug)]
pub struct BildKurz {
    pub bild: String,
    pub groesse: i64,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Bilder {
    pub bilder: Vec<BildKurz>,
}

/// GET /api/brainstorm/projekte/:projekt/bilder – welche Bilder es gibt.
pub async fn bilder_lesen(State(st): State<AppState>, headers: HeaderMap, Path(projekt): Path<String>) -> Result<Json<Bilder>, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, false).await?;
    if !kennung_ok(&projekt) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let bilder = sqlx::query_as::<_, (String, i64)>("SELECT bild_id, groesse FROM brainstorm_bild WHERE konto_id = ? AND projekt_id = ? ORDER BY bild_id")
        .bind(konto_id)
        .bind(&projekt)
        .fetch_all(&st.pool)
        .await
        .map_err(intern)?
        .into_iter()
        .map(|(bild, groesse)| BildKurz { bild, groesse })
        .collect();
    Ok(Json(Bilder { bilder }))
}

/// GET /api/brainstorm/projekte/:projekt/bilder/:bild – ein Bild (verschlossen).
pub async fn bild_lesen(State(st): State<AppState>, headers: HeaderMap, Path((projekt, bild)): Path<(String, String)>) -> Result<Json<Paket>, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, false).await?;
    if !kennung_ok(&projekt) || !kennung_ok(&bild) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let paket: Vec<u8> = sqlx::query_scalar("SELECT paket FROM brainstorm_bild WHERE konto_id = ? AND projekt_id = ? AND bild_id = ?")
        .bind(konto_id)
        .bind(&projekt)
        .bind(&bild)
        .fetch_optional(&st.pool)
        .await
        .map_err(intern)?
        .ok_or_else(|| nur(StatusCode::NOT_FOUND))?;
    Ok(Json(Paket { paket: b64(&paket) }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::{fp, kopf, zustand};

    const P: &str = "projekt0123456789";

    /// Verschlossenes Paket, wie Brainstorm es baut (nur der Kopf zählt hier).
    fn paket(schluessel: u8, groesse: usize) -> Vec<u8> {
        let mut b = Vec::new();
        b.extend_from_slice(KENNUNG);
        b.push(ART);
        b.extend_from_slice(&[schluessel; ID_LAENGE]);
        b.extend_from_slice(&[7u8; 12]);
        b.resize(groesse.max(MIN_BYTES), 0xAB);
        b
    }
    fn sid(schluessel: u8) -> String {
        hex::encode([schluessel; ID_LAENGE])
    }
    fn json(b: &[u8]) -> Json<Paket> {
        Json(Paket { paket: b64(b) })
    }

    /// Team 1: zwei Brainstorm-Geräte (a, b) und ein Dispo-Gerät; Team 2: ein Brainstorm-Gerät.
    async fn teams() -> AppState {
        let st = zustand().await;
        for s in ["INSERT INTO konto (id, name) VALUES (2, 'Fremd')", "INSERT INTO nutzer (id, konto_id, anzeigename) VALUES (2, 2, 'Fremd')"] {
            sqlx::query(s).execute(&st.pool).await.unwrap();
        }
        for (nutzer, der, app) in [(1, b"bs-a".as_slice(), "brainstorm"), (1, b"bs-b", "brainstorm"), (1, b"dispo", "dispo"), (2, b"fremd", "brainstorm")] {
            sqlx::query("INSERT INTO geraet (nutzer_id, bezeichnung, cert_fingerprint, status, app) VALUES (?, 'x', ?, 'aktiv', ?)")
                .bind(nutzer)
                .bind(fp(der))
                .bind(app)
                .execute(&st.pool)
                .await
                .unwrap();
        }
        st
    }

    async fn teilen(st: &AppState, wer: &[u8], schluessel: u8) -> StatusCode {
        projekt_schreiben(State(st.clone()), kopf(wer), Path(P.into()), Json(ProjektSchreiben { schluessel_id: sid(schluessel), schluessel_paket: None }))
            .await
            .unwrap_or_else(|e| e.0)
    }

    #[tokio::test]
    async fn nur_brainstorm_geraete_und_nur_das_eigene_team() {
        let st = teams().await;
        assert_eq!(teilen(&st, b"bs-a", 1).await, StatusCode::CREATED);
        // Dispo-Gerät desselben Teams und unbekannte Ausweise kommen nicht hinein.
        assert_eq!(projekte_lesen(State(st.clone()), kopf(b"dispo")).await.unwrap_err().0, StatusCode::FORBIDDEN);
        assert_eq!(projekte_lesen(State(st.clone()), kopf(b"unbekannt")).await.unwrap_err().0, StatusCode::FORBIDDEN);
        // Das fremde Team sieht das Projekt nicht und kann nichts dazulegen.
        assert!(projekte_lesen(State(st.clone()), kopf(b"fremd")).await.unwrap().0.projekte.is_empty());
        let e = stand_schreiben(State(st.clone()), kopf(b"fremd"), Path(P.into()), json(&paket(1, 100))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::NOT_FOUND);
        assert_eq!(projekt_loeschen(State(st.clone()), kopf(b"fremd"), Path(P.into())).await.unwrap(), StatusCode::NOT_FOUND);
        // Das eigene Team sieht es.
        let l = projekte_lesen(State(st.clone()), kopf(b"bs-b")).await.unwrap().0;
        assert_eq!(l.projekte.len(), 1);
        assert_eq!(l.projekte[0].schluessel_id, sid(1));
    }

    #[tokio::test]
    async fn staende_nacheinander_abholen() {
        let st = teams().await;
        teilen(&st, b"bs-a", 1).await;
        let nr_a = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(1, 500))).await.unwrap().0.nr;
        // b sieht a's Stand, a sieht seinen eigenen nicht noch einmal.
        let b = staende_lesen(State(st.clone()), kopf(b"bs-b"), Path(P.into()), Query(Seit::default())).await.unwrap().0.staende;
        assert_eq!(b.len(), 1);
        assert_eq!(b[0].nr, nr_a);
        assert!(staende_lesen(State(st.clone()), kopf(b"bs-a"), Path(P.into()), Query(Seit::default())).await.unwrap().0.staende.is_empty());
        // Ein neuer Stand von a ERSETZT den alten (ein Platz je Gerät) und hat eine höhere Nummer.
        let nr_a2 = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(1, 800))).await.unwrap().0.nr;
        assert!(nr_a2 > nr_a);
        let neu = staende_lesen(State(st.clone()), kopf(b"bs-b"), Path(P.into()), Query(Seit { seit: nr_a, ..Default::default() })).await.unwrap().0.staende;
        assert_eq!(neu.len(), 1);
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(&neu[0].paket).unwrap().len(), 800);
        assert!(staende_lesen(State(st.clone()), kopf(b"bs-b"), Path(P.into()), Query(Seit { seit: nr_a2, ..Default::default() })).await.unwrap().0.staende.is_empty());
        let l = projekte_lesen(State(st.clone()), kopf(b"bs-a")).await.unwrap().0;
        assert_eq!(l.projekte[0].staende.len(), 1);
        assert!(l.projekte[0].staende[0].eigen);
        assert_eq!(l.belegt, 800);
    }

    #[tokio::test]
    async fn nur_verschlossene_pakete_mit_dem_richtigen_schluessel() {
        let st = teams().await;
        teilen(&st, b"bs-a", 1).await;
        // Klartext statt Paket
        let e = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(br#"{"name":"Hamlet"}"#)).await.unwrap_err();
        assert_eq!(e.0, StatusCode::UNPROCESSABLE_ENTITY);
        // anderer Schlüssel
        let e = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(2, 100))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::CONFLICT);
        let e = bild_schreiben(State(st.clone()), kopf(b"bs-a"), Path((P.into(), "bild1".into())), json(&paket(2, 100))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::CONFLICT);
        // zu groß
        let e = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(1, STAND_MAX_BYTES + 1))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::PAYLOAD_TOO_LARGE);
        assert!(bild_schreiben(State(st.clone()), kopf(b"bs-a"), Path((P.into(), "bild1".into())), json(&paket(1, STAND_MAX_BYTES + 1))).await.is_ok());
        // ungültige Kennungen
        assert_eq!(teilen_mit(&st, "../x").await, StatusCode::BAD_REQUEST);
        let e = bild_schreiben(State(st.clone()), kopf(b"bs-a"), Path((P.into(), "A/B".into())), json(&paket(1, 100))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::BAD_REQUEST);
    }

    async fn teilen_mit(st: &AppState, projekt: &str) -> StatusCode {
        projekt_schreiben(State(st.clone()), kopf(b"bs-a"), Path(projekt.into()), Json(ProjektSchreiben { schluessel_id: sid(1), schluessel_paket: None }))
            .await
            .unwrap_or_else(|e| e.0)
    }

    #[tokio::test]
    async fn bilder_einmal_ablegen_und_holen() {
        let st = teams().await;
        teilen(&st, b"bs-a", 1).await;
        let w = |b: &'static [u8], groesse| {
            let st = st.clone();
            async move { bild_schreiben(State(st), kopf(b), Path((P.into(), "bild1".into())), json(&paket(1, groesse))).await.unwrap() }
        };
        assert_eq!(w(b"bs-a", 300).await, StatusCode::CREATED);
        assert_eq!(w(b"bs-b", 999).await, StatusCode::OK, "zweites Mal: das erste bleibt");
        let l = bilder_lesen(State(st.clone()), kopf(b"bs-b"), Path(P.into())).await.unwrap().0.bilder;
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].groesse, 300);
        let b = bild_lesen(State(st.clone()), kopf(b"bs-b"), Path((P.into(), "bild1".into()))).await.unwrap().0;
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(b.paket).unwrap(), paket(1, 300));
        assert_eq!(bild_lesen(State(st.clone()), kopf(b"fremd"), Path((P.into(), "bild1".into()))).await.unwrap_err().0, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn neu_verschliessen_loescht_alte_pakete_und_teilen_beenden_alles() {
        let st = teams().await;
        teilen(&st, b"bs-a", 1).await;
        let _ = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(1, 100))).await.unwrap();
        bild_schreiben(State(st.clone()), kopf(b"bs-a"), Path((P.into(), "bild1".into())), json(&paket(1, 100))).await.unwrap();
        // Derselbe Schlüssel noch einmal: nichts geht verloren.
        assert_eq!(teilen(&st, b"bs-b", 1).await, StatusCode::OK);
        assert_eq!(projekte_lesen(State(st.clone()), kopf(b"bs-a")).await.unwrap().0.projekte[0].bilder, 1);
        // Neuer Schlüssel: alte Pakete weg, alte Schlüssel abgewiesen.
        assert_eq!(teilen(&st, b"bs-b", 2).await, StatusCode::OK);
        let l = projekte_lesen(State(st.clone()), kopf(b"bs-a")).await.unwrap().0;
        assert!(l.projekte[0].staende.is_empty());
        assert_eq!(l.projekte[0].bilder, 0);
        assert_eq!(l.belegt, 0);
        assert_eq!(stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(1, 100))).await.unwrap_err().0, StatusCode::CONFLICT);
        let _ = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(2, 100))).await.unwrap();
        // Teilen beenden
        assert_eq!(projekt_loeschen(State(st.clone()), kopf(b"bs-b"), Path(P.into())).await.unwrap(), StatusCode::NO_CONTENT);
        for t in ["brainstorm_projekt", "brainstorm_stand", "brainstorm_bild"] {
            let n: i64 = sqlx::query_scalar(&format!("SELECT COUNT(*) FROM {t}")).fetch_one(&st.pool).await.unwrap();
            assert_eq!(n, 0, "{t}");
        }
        assert_eq!(staende_lesen(State(st.clone()), kopf(b"bs-a"), Path(P.into()), Query(Seit::default())).await.unwrap_err().0, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn team_schluessel_der_erste_gilt() {
        let st = teams().await;
        let lies = |wer: &'static [u8]| {
            let st = st.clone();
            async move { team_lesen(State(st), kopf(wer)).await.unwrap().0.team_schluessel_id }
        };
        let setz = |wer: &'static [u8], id: String| {
            let st = st.clone();
            async move { team_schreiben(State(st), kopf(wer), Json(Team { team_schluessel_id: Some(id) })).await.map(|_| ()).map_err(|e| e.0) }
        };
        assert_eq!(lies(b"bs-a").await, None);
        assert_eq!(setz(b"bs-a", sid(9)).await, Ok(()));
        assert_eq!(setz(b"bs-b", sid(9)).await, Ok(()), "derselbe noch einmal");
        assert_eq!(setz(b"bs-b", sid(8)).await, Err(StatusCode::CONFLICT));
        assert_eq!(setz(b"bs-b", "kein-hex".into()).await, Err(StatusCode::BAD_REQUEST));
        assert_eq!(lies(b"bs-b").await, Some(sid(9)));
        assert_eq!(lies(b"fremd").await, None, "anderes Team");

        // „Ganzes Team“: Projekt-Schlüssel nur mit DIESEM Team-Schlüssel verschlossen.
        let mit = |schluessel| Json(ProjektSchreiben { schluessel_id: sid(1), schluessel_paket: Some(b64(&paket(schluessel, 200))) });
        let e = projekt_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), mit(8)).await.unwrap_err();
        assert_eq!(e.0, StatusCode::CONFLICT);
        assert_eq!(projekt_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), mit(9)).await.unwrap(), StatusCode::CREATED);
        let l = projekte_lesen(State(st.clone()), kopf(b"bs-b")).await.unwrap().0;
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(l.projekte[0].schluessel_paket.as_ref().unwrap()).unwrap(), paket(9, 200));
        // Klartext als Schlüssel-Paket geht nie.
        let klar = Json(ProjektSchreiben { schluessel_id: sid(1), schluessel_paket: Some(b64(&[b'x'; 200])) });
        assert_eq!(projekt_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), klar).await.unwrap_err().0, StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[tokio::test]
    async fn obergrenzen_je_team() {
        let st = teams().await;
        // Direkt eintragen: 200-mal teilen hielte die Tempo-Bremse (30 je Minute) auf.
        assert_eq!(teilen_mit(&st, "p0").await, StatusCode::CREATED);
        assert_eq!(teilen_mit(&st, "p1").await, StatusCode::CREATED);
        for i in 2..PROJEKTE_MAX {
            sqlx::query("INSERT INTO brainstorm_projekt (konto_id, projekt_id, schluessel_id) VALUES (1, ?, ?)")
                .bind(format!("p{i}"))
                .bind(sid(1))
                .execute(&st.pool)
                .await
                .unwrap();
        }
        assert_eq!(teilen_mit(&st, "einszuviel").await, StatusCode::INSUFFICIENT_STORAGE);
        // Platz: so tun, als wäre das Team fast voll.
        sqlx::query("INSERT INTO brainstorm_bild (konto_id, projekt_id, bild_id, paket, groesse) VALUES (1, 'p0', 'gross', x'00', ?)")
            .bind(grenzen::grenzen().team - 100)
            .execute(&st.pool)
            .await
            .unwrap();
        let e = bild_schreiben(State(st.clone()), kopf(b"bs-a"), Path(("p1".into(), "b".into())), json(&paket(1, 200))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::INSUFFICIENT_STORAGE);
        let e = stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path("p1".into()), json(&paket(1, 200))).await.unwrap_err();
        assert_eq!(e.0, StatusCode::INSUFFICIENT_STORAGE);
    }

    /// Neue Teams haben ihre eigene, kleinere Grenze; Gleichgroßes geht immer.
    #[tokio::test]
    async fn eigene_grenze_je_team() {
        let st = teams().await;
        assert_eq!(teilen(&st, b"bs-a", 1).await, StatusCode::CREATED);
        sqlx::query("UPDATE konto SET platz_mb = 1 WHERE id = 1").execute(&st.pool).await.unwrap();
        let mb = 1024 * 1024;
        let senden = |n: usize| stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(P.into()), json(&paket(1, n)));
        assert!(senden(mb).await.is_ok());
        assert!(senden(mb).await.is_ok(), "ersetzen, ohne zu wachsen");
        let e = senden(mb + 1).await.unwrap_err();
        assert_eq!(e, (StatusCode::INSUFFICIENT_STORAGE, grenzen::TEAM_VOLL.to_string()));
        let liste = projekte_lesen(State(st.clone()), kopf(b"bs-a")).await.unwrap().0;
        assert_eq!((liste.belegt, liste.grenze), (mb as i64, mb as i64));
    }

    /// Wer Portionen will, bekommt viele große Stände nacheinander: mit der letzten Nummer weiter
    /// gefragt, ist am Ende alles da, ohne Lücke und nichts doppelt.
    #[tokio::test]
    async fn staende_in_portionen() {
        let st = teams().await;
        assert_eq!(teilen(&st, b"bs-a", 1).await, StatusCode::CREATED);
        for i in 0..5i64 {
            sqlx::query("INSERT INTO geraet (id, nutzer_id, bezeichnung, cert_fingerprint, status, app) VALUES (?, 1, 'x', ?, 'aktiv', 'brainstorm')")
                .bind(900 + i)
                .bind(format!("fp{i}"))
                .execute(&st.pool)
                .await
                .unwrap();
            let p = paket(1, 3 * 1024 * 1024);
            sqlx::query("INSERT INTO brainstorm_stand (konto_id, projekt_id, geraet_id, nr, paket, groesse) VALUES (1, ?, ?, ?, ?, ?)")
                .bind(P)
                .bind(900 + i)
                .bind(10 + i)
                .bind(&p)
                .bind(p.len() as i64)
                .execute(&st.pool)
                .await
                .unwrap();
        }
        let holen = |seit, portion| staende_lesen(State(st.clone()), kopf(b"bs-a"), Path(P.into()), Query(Seit { seit, portion }));
        let (mut seit, mut alle, mut runden) = (0, Vec::new(), 0);
        loop {
            let a = holen(seit, 1).await.unwrap().0;
            assert!(a.staende.len() <= 2, "höchstens 8 MB auf einmal");
            seit = a.staende.last().expect("nie leer, solange es mehr gibt").nr;
            alle.extend(a.staende.iter().map(|s| s.nr));
            runden += 1;
            if !a.mehr {
                break;
            }
        }
        assert_eq!((alle, runden), (vec![10, 11, 12, 13, 14], 3));

        // Ohne den Wunsch (heutige Programme): alles in einem Stück, nie still gekürzt.
        let a = holen(0, 0).await.unwrap().0;
        assert_eq!((a.staende.len(), a.mehr), (5, false));
        assert!(!serde_json::to_string(&Staende { staende: vec![], mehr: false }).unwrap().contains("mehr"), "Antwort sieht aus wie bisher");
        sqlx::query("UPDATE brainstorm_stand SET groesse = ? WHERE nr = 14").bind(EIN_STUECK_BYTES).execute(&st.pool).await.unwrap();
        assert_eq!(holen(0, 0).await.unwrap_err().0, StatusCode::PAYLOAD_TOO_LARGE, "zu viel auf einmal: klare Absage");
        assert!(holen(0, 1).await.unwrap().0.mehr);
    }
}
