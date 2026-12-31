//! Brainstorm 3000 – Gäste ohne Programm (Schritt G1): Gasträume und Links.
//!
//! WAS: Für ein geteiltes Projekt kann der Gastgeber Leute von außen einladen,
//! die im Browser mitarbeiten (CLAUDE.md, Grundprinzip 6, „Zusammenarbeits-
//! Link“). Was sie sehen dürfen, legt sein Computer in einen eigenen GASTRAUM.
//! Das ist hier ein gewöhnlicher Eintrag in `brainstorm_projekt` mit eigener
//! Kennung, eigenem Schlüssel und einem Vermerk, zu welchem Projekt er gehört.
//! Ein Link öffnet immer nur einen Gastraum, nie ein Projekt.
//!
//! WAS DER SERVER WEISS: je Link Kennung, zwei Prüfwerte (SHA-256), Recht,
//! Ablauf, gesperrt ja/nein, Fehlversuche, zuletzt benutzt. Nie Link, Code,
//! Schlüssel oder Namen: Unbekannte Felder weist er ab. Internet-Adressen
//! stehen nur kurz im Arbeitsspeicher (Bremse), nie in Datenbank oder Protokoll.
//!
//! WIE SICH EIN GAST AUSWEIST: Kopfzeile `X-Gast: <Link>.<Zugang>.<Codewert>`.
//! Zugang (256 Bit, steht im Link) und Codewert (aus Code UND Schlüssel
//! abgeleitet) sind schon lang und zufällig; hier liegt nur ihr SHA-256.
//! Verglichen werden immer die SHA-256-Werte; wie lange das dauert, verrät
//! darum nichts Brauchbares.
//!
//! REIHENFOLGE je Anfrage (`eingang`): Form der Kopfzeile, Bremse je Adresse,
//! Link gültig (sonst immer dieselbe 410), Code (401), Bremse je Link. Erst
//! danach nimmt der Server überhaupt einen Inhalt an.

use axum::{
    extract::{DefaultBodyLimit, Extension, Path, Query, Request, State},
    http::{HeaderMap, StatusCode},
    middleware::{from_fn, from_fn_with_state, map_response, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqlitePool;
use std::{
    collections::HashMap,
    net::Ipv6Addr,
    sync::Mutex,
    time::{Duration, Instant},
};

use crate::{
    abo_gate_ok,
    brainstorm::{
        b64_lesen, belegt, geraet, intern, kennung_ok, nur, paket_pruefen, staende_ab, Fehler, Paket, BILDER_MAX, BILD_MAX_BYTES, BILD_SENDUNG_MAX,
        STAND_MAX_BYTES, STAND_SENDUNG_MAX,
    },
    brainstorm_live::{Wer, NACHRICHT_SENDUNG_MAX},
    dispo_oeffentlich::{adresse_von, fingerabdruck, schuetzen},
    grenzen, AppState,
};

/// Falsche Codes je Link, über seine GANZE Laufzeit. Nie zurücksetzen: Sonst
/// könnte jemand mit dem Link weiterraten, solange der echte Gast arbeitet.
const FEHLVERSUCHE_MAX: i64 = 10;
/// Gültige Links je Gastraum, und wie viele insgesamt aufgehoben werden.
const LINKS_GUELTIG: i64 = 20;
const LINKS_INSGESAMT: i64 = 200;
/// Gasträume je Projekt: Jeder Computer des Teams kann selbst Gäste einladen.
const RAEUME_JE_PROJEKT: i64 = 5;
const BILDER_JE_LINK: i64 = 200;
/// Bilder der Gäste je Gastraum: höchstens dieser Teil der Team-Grenze. So kann
/// kein Gast den Platz des Teams füllen.
const BILDER_ANTEIL: i64 = 4;

const MINUTE: Duration = Duration::from_secs(60);
/// Bremsen: (höchstens, in diesem Zeitraum). Die Seite fragt alle 10 Sekunden
/// nach und speichert beim Schreiben etwa alle 3.
const FEHLER_JE_ADRESSE: (u32, Duration) = (30, Duration::from_secs(600));
const LESEN_JE_LINK: (u32, Duration) = (240, MINUTE);
const SCHREIBEN_JE_LINK: (u32, Duration) = (60, MINUTE);
const BILDER_JE_MINUTE: (u32, Duration) = (120, MINUTE);

pub const GAST_BILDER_VOLL: &str = "Der Platz für Bilder von Gästen ist voll. Texte der Gäste kommen weiter an.";

/// Bedingung „dieser Link gilt“ (Tabelle brainstorm_gast_link). Zeitpunkte sind
/// überall Text der Form 2027-01-09T10:00:00.000Z und lassen sich so vergleichen.
const JETZT: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
fn gueltig(vor: &str) -> String {
    format!("{vor}gesperrt = 0 AND {vor}fehlversuche < {FEHLVERSUCHE_MAX} AND {vor}bis > {JETZT}")
}

/// Tabellen anlegen (idempotent). Nach brainstorm::schema_anlegen.
pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    // Zusätzliche Spalten; gibt es sie schon, meldet SQLite einen Fehler, der nichts bedeutet.
    for sql in ["ALTER TABLE brainstorm_projekt ADD COLUMN gastraum_zu TEXT", "ALTER TABLE brainstorm_bild ADD COLUMN von_link TEXT"] {
        let _ = sqlx::query(sql).execute(pool).await;
    }
    for sql in [
        // `projekt_id` ist hier immer die Kennung des GASTRAUMS.
        "CREATE TABLE IF NOT EXISTS brainstorm_gast_link (
            link_id TEXT PRIMARY KEY,
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            projekt_id TEXT NOT NULL,
            fingerabdruck TEXT NOT NULL,
            pruefwert TEXT NOT NULL,
            recht TEXT NOT NULL,
            bis TEXT NOT NULL,
            gesperrt INTEGER NOT NULL DEFAULT 0,
            fehlversuche INTEGER NOT NULL DEFAULT 0,
            zuletzt_am TEXT NOT NULL DEFAULT ''
        )",
        "CREATE INDEX IF NOT EXISTS brainstorm_gast_link_raum ON brainstorm_gast_link(konto_id, projekt_id)",
        // WARUM nicht in brainstorm_stand: Dort gehört jeder Stand zu einem Gerät mit Ausweis.
        "CREATE TABLE IF NOT EXISTS brainstorm_gast_stand (
            link_id TEXT PRIMARY KEY,
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            projekt_id TEXT NOT NULL,
            nr INTEGER NOT NULL,
            paket BLOB NOT NULL,
            groesse INTEGER NOT NULL,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now'))
        )",
        "CREATE INDEX IF NOT EXISTS brainstorm_gast_stand_platz ON brainstorm_gast_stand(konto_id, groesse)",
        // Stände von Computern und Gästen in einer Liste (geraet_id 0 = Gast, link_id '' = Computer).
        "CREATE VIEW IF NOT EXISTS brainstorm_alle_staende AS
            SELECT konto_id, projekt_id, nr, geraet_id, '' AS link_id, groesse, geaendert_am, paket FROM brainstorm_stand
            UNION ALL
            SELECT konto_id, projekt_id, nr, 0, link_id, groesse, geaendert_am, paket FROM brainstorm_gast_stand",
    ] {
        sqlx::query(sql).execute(pool).await?;
    }
    Ok(())
}

// ---------- Bremse ----------

/// Zähler je Adresse und je Link, nur im Arbeitsspeicher. WARUM ein eigener und
/// nicht der von Dispo: Ein Ansturm hier soll die Handy-Seiten dort nicht treffen.
#[derive(Default)]
pub struct Bremse(Mutex<HashMap<String, (Instant, u32)>>);

impl Bremse {
    const MERKEN: usize = 20_000;
    fn stand(&self, topf: &str, zeitraum: Duration, dazu: u32) -> u32 {
        let mut m = self.0.lock().unwrap();
        if dazu > 0 && m.len() >= Self::MERKEN && !m.contains_key(topf) {
            m.retain(|_, (bis, _)| *bis > Instant::now());
            if m.len() >= Self::MERKEN {
                m.clear();
            }
        }
        match m.get_mut(topf) {
            Some(e) if e.0 > Instant::now() => {
                e.1 = e.1.saturating_add(dazu);
                e.1
            }
            _ if dazu > 0 => {
                m.insert(topf.into(), (Instant::now() + zeitraum, dazu));
                dazu
            }
            _ => 0,
        }
    }
    /// Zählt mit. false = zu oft.
    fn darf(&self, topf: &str, (max, zeitraum): (u32, Duration)) -> bool {
        self.stand(topf, zeitraum, 1) <= max
    }
}

/// Topf für die Adresse. Bei IPv6 zählt der ganze Anschluss (die vordere
/// Hälfte): Dahinter hat jeder Haushalt beliebig viele Adressen.
fn adress_topf(headers: &HeaderMap) -> String {
    let a = adresse_von(headers);
    match a.parse::<Ipv6Addr>() {
        Ok(v6) if v6.to_ipv4_mapped().is_none() => format!("adresse:{:x?}", &v6.segments()[..4]),
        _ => format!("adresse:{a}"),
    }
}

// ---------- Wer ist das? ----------

/// Ein Gast, dessen Link und Code stimmen.
#[derive(Clone)]
pub struct Gast {
    konto_id: i64,
    raum: String,
    link: String,
    bearbeiten: bool,
    bis: String,
    schluessel_id: String,
    ausweis: String,
}

fn hex(s: &str, n: usize) -> bool {
    s.len() == n && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Kopfzeile zerlegen. -> (Link-Kennung, Prüfwert des Zugangs, Prüfwert des Codes)
fn kopf_lesen(headers: &HeaderMap) -> Option<(String, String, String)> {
    let mut t = headers.get("x-gast")?.to_str().ok()?.split('.');
    let (link, zugang, code) = (t.next()?, t.next()?, t.next()?);
    (t.next().is_none() && hex(link, 16) && hex(zugang, 64) && hex(code, 64)).then(|| (link.into(), fingerabdruck(zugang), fingerabdruck(code)))
}
/// So weist sich eine offene Leitung aus.
fn ausweis((link, zugang, code): &(String, String, String)) -> String {
    format!("{link}.{zugang}.{code}")
}

async fn gast(st: &AppState, headers: &HeaderMap) -> Result<Gast, Fehler> {
    // Unbekannt, falscher Zugang, abgelaufen, gesperrt: von außen nicht zu unterscheiden.
    let weg = || nur(StatusCode::GONE);
    let topf = adress_topf(headers);
    if st.gast_bremse.stand(&topf, FEHLER_JE_ADRESSE.1, 0) >= FEHLER_JE_ADRESSE.0 {
        return Err(nur(StatusCode::TOO_MANY_REQUESTS));
    }
    let falsch = || st.gast_bremse.stand(&topf, FEHLER_JE_ADRESSE.1, 1);
    let Some(kopf) = kopf_lesen(headers) else {
        falsch();
        return Err(weg());
    };
    let ausweis = ausweis(&kopf);
    let (link, zugang, code) = kopf;
    // Prüfen und Zählen in EINEM Schritt: So rutscht auch bei tausend
    // gleichzeitigen Versuchen keiner am Zähler vorbei.
    let zeile: Option<(i64, String, String, String, i64, bool)> = sqlx::query_as(&format!(
        "UPDATE brainstorm_gast_link SET fehlversuche = fehlversuche + (pruefwert <> ?3),
           zuletzt_am = CASE WHEN pruefwert = ?3 THEN {JETZT} ELSE zuletzt_am END
         WHERE link_id = ?1 AND fingerabdruck = ?2 AND {}
         RETURNING konto_id, projekt_id, recht, bis, fehlversuche, pruefwert = ?3",
        gueltig("")
    ))
    .bind(&link)
    .bind(&zugang)
    .bind(&code)
    .fetch_optional(&st.pool)
    .await
    .map_err(intern)?;
    let Some((konto_id, raum, recht, bis, fehlversuche, richtig)) = zeile else {
        falsch();
        return Err(weg());
    };
    if !richtig {
        falsch();
        if fehlversuche >= FEHLVERSUCHE_MAX {
            st.leitungen.link_trennen(&link);
            leeren_raum_loeschen(st, konto_id, &raum).await?;
            return Err(weg());
        }
        return Err((StatusCode::UNAUTHORIZED, serde_json::json!({ "uebrig": FEHLVERSUCHE_MAX - fehlversuche }).to_string()));
    }
    let schluessel_id: String =
        sqlx::query_scalar("SELECT schluessel_id FROM brainstorm_projekt WHERE konto_id = ? AND projekt_id = ? AND gastraum_zu IS NOT NULL")
            .bind(konto_id)
            .bind(&raum)
            .fetch_optional(&st.pool)
            .await
            .map_err(intern)?
            .ok_or_else(weg)?;
    if !abo_gate_ok(&st.pool, konto_id, 0).await {
        return Err(nur(StatusCode::PAYMENT_REQUIRED));
    }
    Ok(Gast { konto_id, raum, link, bearbeiten: recht == "bearbeiten", bis, schluessel_id, ausweis })
}

/// Vor JEDEM öffentlichen Weg außer den Live-Nachrichten.
async fn eingang(State(st): State<AppState>, mut req: Request, next: Next) -> Response {
    let g = match gast(&st, req.headers()).await {
        Ok(g) => g,
        Err(e) => return e.into_response(),
    };
    let (was, grenze) = if req.uri().path().contains("/bilder/") {
        ("bilder", BILDER_JE_MINUTE)
    } else if req.method() == axum::http::Method::PUT {
        ("schreiben", SCHREIBEN_JE_LINK)
    } else {
        ("lesen", LESEN_JE_LINK)
    };
    if !st.gast_bremse.darf(&format!("{was}:{}", g.link), grenze) {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    if req.method() == axum::http::Method::PUT && !g.bearbeiten {
        return StatusCode::FORBIDDEN.into_response();
    }
    req.extensions_mut().insert(g);
    next.run(req).await
}

/// Vor den Live-Nachrichten. Mauszeiger kommen etwa zehnmal je Sekunde; wer sich
/// genauso ausweist wie beim Öffnen der Leitung, darf ohne Datenbank durch.
/// Alles andere geht durch die volle Prüfung und zählt als Fehlversuch. WARUM:
/// Sonst ließe sich hier der Code ausprobieren, ohne dass es jemand zählt.
async fn eingang_live(State(st): State<AppState>, req: Request, next: Next) -> Response {
    let nr = req.uri().path().rsplit('/').next().and_then(|n| n.parse::<u64>().ok());
    if let (Some(nr), Some(kopf)) = (nr, kopf_lesen(req.headers())) {
        if st.leitungen.gehoert(nr, &ausweis(&kopf)) {
            return next.run(req).await;
        }
    }
    match gast(&st, req.headers()).await {
        Ok(_) => StatusCode::GONE.into_response(), // richtiger Gast, aber diese Leitung gibt es nicht mehr
        Err(e) => e.into_response(),
    }
}

async fn tor(Extension(g): Extension<Gast>, req: Request, next: Next) -> Response {
    grenzen::tor_gast(&g.link, req, next).await
}

/// Öffentliche Wege; nach außen nur über gast.antrag3000.de (Caddy).
pub fn oeffentlich(st: AppState) -> Router<AppState> {
    let live = Router::new()
        .route("/api/brainstorm-gast/live/:leitung", post(live_senden).layer(DefaultBodyLimit::max(NACHRICHT_SENDUNG_MAX)))
        .route_layer(from_fn_with_state(st.clone(), eingang_live));
    Router::new()
        .route("/api/brainstorm-gast/raum", get(raum_lesen))
        .route("/api/brainstorm-gast/staende", get(staende_lesen).layer(from_fn(tor)))
        .route("/api/brainstorm-gast/stand", put(stand_schreiben).layer(DefaultBodyLimit::max(STAND_SENDUNG_MAX)).layer(from_fn(tor)))
        .route(
            "/api/brainstorm-gast/bilder/:bild",
            get(bild_lesen).put(bild_schreiben).layer(DefaultBodyLimit::max(BILD_SENDUNG_MAX)).layer(from_fn(tor)),
        )
        .route("/api/brainstorm-gast/live", get(live_oeffnen))
        .route_layer(from_fn_with_state(st, eingang))
        .merge(live)
        .layer(map_response(|r: Response| async { schuetzen(r) }))
}

/// Wege für Brainstorm (mit Ausweis).
pub fn fuer_brainstorm() -> Router<AppState> {
    Router::new()
        .route("/api/brainstorm/projekte/:projekt/links", get(links_lesen))
        .route("/api/brainstorm/projekte/:projekt/links/:link", put(link_schreiben).delete(link_sperren))
        .route("/api/brainstorm/projekte/:projekt/inhalt", delete(inhalt_loeschen))
}

// ---------- Gast: Blätter und Bilder ----------

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct StandKurz {
    pub nr: i64,
    pub eigen: bool,
    pub gast: bool,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Raum {
    pub raum: String,
    pub recht: String,
    pub bis: String,
    pub staende: Vec<StandKurz>,
}

async fn raum_lesen(State(st): State<AppState>, Extension(g): Extension<Gast>) -> Result<Json<Raum>, Fehler> {
    let staende = sqlx::query_as::<_, (i64, String)>("SELECT nr, link_id FROM brainstorm_alle_staende WHERE konto_id = ? AND projekt_id = ? ORDER BY nr")
        .bind(g.konto_id)
        .bind(&g.raum)
        .fetch_all(&st.pool)
        .await
        .map_err(intern)?
        .into_iter()
        .map(|(nr, link)| StandKurz { nr, eigen: link == g.link, gast: !link.is_empty() })
        .collect();
    Ok(Json(Raum { raum: g.raum, recht: if g.bearbeiten { "bearbeiten" } else { "ansehen" }.into(), bis: g.bis, staende }))
}

#[derive(Deserialize, Debug, Default)]
pub struct Seit {
    #[serde(default)]
    pub seit: i64,
    /// Nummer des eigenen Stands, den die Seite schon hat.
    #[serde(default)]
    pub ohne: i64,
    #[serde(default)]
    pub portion: u8,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Stand {
    pub nr: i64,
    pub eigen: bool,
    pub gast: bool,
    pub paket: String,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Staende {
    pub staende: Vec<Stand>,
    pub mehr: bool,
}

/// Auch der eigene Stand kommt mit: Nach dem Neuladen hat die Seite sonst nichts mehr davon.
async fn staende_lesen(State(st): State<AppState>, Extension(g): Extension<Gast>, Query(q): Query<Seit>) -> Result<Json<Staende>, Fehler> {
    let (liste, mehr) = staende_ab(&st.pool, g.konto_id, &g.raum, q.seit, (-1, q.ohne), q.portion != 0).await?;
    let staende = liste.into_iter().map(|(nr, link, paket)| Stand { nr, eigen: link == g.link, gast: !link.is_empty(), paket }).collect();
    Ok(Json(Staende { staende, mehr }))
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct StandSchreiben {
    pub paket: String,
    /// Nummer des eigenen Stands, den dieser ersetzt (0 = noch keiner).
    pub auf: i64,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Nummer {
    pub nr: i64,
}

/// Gilt der Link noch, und hat der Raum noch diesen Schlüssel? Für die letzte
/// Prüfung beim Speichern: Dazwischen kann gesperrt oder gelöscht worden sein.
fn noch_da() -> String {
    format!(
        "EXISTS (SELECT 1 FROM brainstorm_gast_link l JOIN brainstorm_projekt p ON p.konto_id = l.konto_id AND p.projekt_id = l.projekt_id
          WHERE l.link_id = ? AND {} AND p.gastraum_zu IS NOT NULL AND p.schluessel_id = ?)",
        gueltig("l.")
    )
}

async fn stand_schreiben(State(st): State<AppState>, Extension(g): Extension<Gast>, Json(body): Json<StandSchreiben>) -> Result<Json<Nummer>, Fehler> {
    let bytes = b64_lesen(&body.paket, STAND_MAX_BYTES)?;
    if paket_pruefen(&bytes, STAND_MAX_BYTES)? != g.schluessel_id {
        return Err(nur(StatusCode::CONFLICT));
    }
    let alt: i64 = sqlx::query_scalar("SELECT COALESCE(SUM(groesse), 0) FROM brainstorm_gast_stand WHERE link_id = ?")
        .bind(&g.link)
        .fetch_one(&st.pool)
        .await
        .map_err(intern)?;
    grenzen::brainstorm_platz(&st.pool, g.konto_id, belegt(&st.pool, g.konto_id).await?, bytes.len() as i64 - alt).await?;
    // Die neue Nummer zuerst: Ab diesem Schreiben gehört die Datenbank uns, und
    // zwei Tabs mit demselben Link können sich nicht mehr überholen.
    let mut tx = st.pool.begin().await.map_err(intern)?;
    let nr: i64 = sqlx::query_scalar("UPDATE brainstorm_zaehler SET nr = nr + 1 WHERE id = 1 RETURNING nr").fetch_one(&mut *tx).await.map_err(intern)?;
    let da: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(nr), 0) FROM brainstorm_gast_stand WHERE link_id = ?")
        .bind(&g.link)
        .fetch_one(&mut *tx)
        .await
        .map_err(intern)?;
    if da != body.auf {
        return Err(nur(StatusCode::PRECONDITION_FAILED)); // tx fällt weg = zurückgerollt
    }
    let neu = sqlx::query(&format!(
        "INSERT INTO brainstorm_gast_stand (link_id, konto_id, projekt_id, nr, paket, groesse) SELECT ?, ?, ?, ?, ?, ? WHERE {}
         ON CONFLICT (link_id) DO UPDATE SET nr = excluded.nr, paket = excluded.paket, groesse = excluded.groesse, geaendert_am = datetime('now')",
        noch_da()
    ))
    .bind(&g.link)
    .bind(g.konto_id)
    .bind(&g.raum)
    .bind(nr)
    .bind(&bytes)
    .bind(bytes.len() as i64)
    .bind(&g.link)
    .bind(&g.schluessel_id)
    .execute(&mut *tx)
    .await
    .map_err(intern)?
    .rows_affected();
    if neu == 0 {
        return Err(nur(StatusCode::GONE));
    }
    tx.commit().await.map_err(intern)?;
    Ok(Json(Nummer { nr }))
}

async fn bild_lesen(State(st): State<AppState>, Extension(g): Extension<Gast>, Path(bild): Path<String>) -> Result<Json<Paket>, Fehler> {
    crate::brainstorm::bild_holen(&st.pool, g.konto_id, &g.raum, &bild).await
}

/// Wie bei den Computern: Ein Bild ändert sich nie, das erste bleibt (200).
async fn bild_schreiben(State(st): State<AppState>, Extension(g): Extension<Gast>, Path(bild): Path<String>, Json(body): Json<Paket>) -> Result<StatusCode, Fehler> {
    if !kennung_ok(&bild) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    let bytes = b64_lesen(&body.paket, BILD_MAX_BYTES)?;
    if paket_pruefen(&bytes, BILD_MAX_BYTES)? != g.schluessel_id {
        return Err(nur(StatusCode::CONFLICT));
    }
    let (da, alle, eigene, gast_bytes): (i64, i64, i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(bild_id = ?), 0), COUNT(*), COALESCE(SUM(von_link = ?), 0), COALESCE(SUM(CASE WHEN von_link IS NULL THEN 0 ELSE groesse END), 0)
         FROM brainstorm_bild WHERE konto_id = ? AND projekt_id = ?",
    )
    .bind(&bild)
    .bind(&g.link)
    .bind(g.konto_id)
    .bind(&g.raum)
    .fetch_one(&st.pool)
    .await
    .map_err(intern)?;
    if da > 0 {
        return Ok(StatusCode::OK);
    }
    let anteil = grenzen::team_grenze(&st.pool, g.konto_id).await? / BILDER_ANTEIL;
    if alle >= BILDER_MAX || eigene >= BILDER_JE_LINK || gast_bytes + bytes.len() as i64 > anteil {
        return Err((StatusCode::INSUFFICIENT_STORAGE, GAST_BILDER_VOLL.into()));
    }
    grenzen::brainstorm_platz(&st.pool, g.konto_id, belegt(&st.pool, g.konto_id).await?, bytes.len() as i64).await?;
    let neu = sqlx::query(&format!(
        "INSERT OR IGNORE INTO brainstorm_bild (konto_id, projekt_id, bild_id, paket, groesse, von_link) SELECT ?, ?, ?, ?, ?, ? WHERE {}",
        noch_da()
    ))
    .bind(g.konto_id)
    .bind(&g.raum)
    .bind(&bild)
    .bind(&bytes)
    .bind(bytes.len() as i64)
    .bind(&g.link)
    .bind(&g.link)
    .bind(&g.schluessel_id)
    .execute(&st.pool)
    .await
    .map_err(intern)?
    .rows_affected();
    // 0 heißt: gerade gesperrt, oder dasselbe Bild kam im selben Augenblick zweimal.
    Ok(if neu == 0 { StatusCode::OK } else { StatusCode::CREATED })
}

// ---------- Gast: live ----------

async fn live_oeffnen(State(st): State<AppState>, Extension(g): Extension<Gast>) -> Result<Response, Fehler> {
    let strom = st.leitungen.oeffnen((g.konto_id, g.raum), Wer::Gast { link: g.link, bearbeiten: g.bearbeiten }, g.ausweis, g.schluessel_id)?;
    crate::brainstorm_live::antwort(strom)
}

/// Dass die Leitung diesem Gast gehört, hat `eingang_live` geprüft.
async fn live_senden(State(st): State<AppState>, headers: HeaderMap, Path(leitung): Path<u64>, Json(body): Json<Paket>) -> Result<StatusCode, Fehler> {
    let kopf = kopf_lesen(&headers).ok_or_else(|| nur(StatusCode::GONE))?;
    st.leitungen.senden(leitung, &ausweis(&kopf), None, &body.paket)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Darf diese Leitung noch offen sein? (Wächter in brainstorm_live.rs)
pub async fn link_gilt(pool: &SqlitePool, konto_id: i64, raum: &str, link: &str) -> bool {
    let n: Result<i64, _> =
        sqlx::query_scalar(&format!("SELECT COUNT(*) FROM brainstorm_gast_link WHERE link_id = ? AND konto_id = ? AND projekt_id = ? AND {}", gueltig("")))
            .bind(link)
            .bind(konto_id)
            .bind(raum)
            .fetch_one(pool)
            .await;
    matches!(n, Ok(1))
}

// ---------- Gastgeber: Raum und Links ----------

/// Beim Anmelden eines Projekts oder Gastraums (brainstorm.rs): Passt die Angabe `gastraum_zu`?
pub async fn raum_pruefen(pool: &SqlitePool, konto_id: i64, id: &str, gastraum_zu: Option<&str>) -> Result<(), Fehler> {
    let bisher: Option<Option<String>> = sqlx::query_scalar("SELECT gastraum_zu FROM brainstorm_projekt WHERE konto_id = ? AND projekt_id = ?")
        .bind(konto_id)
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(intern)?;
    if let Some(b) = bisher {
        // Aus einem Projekt wird nie ein Gastraum (sonst ließe sich ein Link darauf legen), und umgekehrt.
        return if b.as_deref() == gastraum_zu { Ok(()) } else { Err(nur(StatusCode::BAD_REQUEST)) };
    }
    let Some(zu) = gastraum_zu else { return Ok(()) };
    let (projekt, raeume): (i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(projekt_id = ?1 AND gastraum_zu IS NULL), 0), COALESCE(SUM(gastraum_zu = ?1), 0) FROM brainstorm_projekt WHERE konto_id = ?2",
    )
    .bind(zu)
    .bind(konto_id)
    .fetch_one(pool)
    .await
    .map_err(intern)?;
    if projekt == 0 {
        return Err((StatusCode::NOT_FOUND, "Dieses Projekt ist nicht (mehr) geteilt.".into()));
    }
    if raeume >= RAEUME_JE_PROJEKT {
        return Err((StatusCode::INSUFFICIENT_STORAGE, format!("Zu einem Projekt können höchstens {RAEUME_JE_PROJEKT} Computer gleichzeitig Gäste einladen.")));
    }
    Ok(())
}

async fn ist_raum(pool: &SqlitePool, konto_id: i64, id: &str) -> Result<(), Fehler> {
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM brainstorm_projekt WHERE konto_id = ? AND projekt_id = ? AND gastraum_zu IS NOT NULL")
        .bind(konto_id)
        .bind(id)
        .fetch_one(pool)
        .await
        .map_err(intern)?;
    if n == 0 {
        return Err(nur(StatusCode::NOT_FOUND));
    }
    Ok(())
}

/// Was ein Programm über einen Link schickt. Mehr nimmt der Server nicht an.
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct LinkSchreiben {
    pub id: String,
    pub fingerabdruck: String,
    pub pruefwert: String,
    pub recht: String,
    pub bis: String,
}

/// Genau 2027-01-09T10:00:00.000Z; nur so stimmt der Vergleich als Text.
fn zeitpunkt_ok(t: &str) -> bool {
    t.len() == 24 && t.bytes().zip(b"0000-00-00T00:00:00.000Z").all(|(b, m)| if *m == b'0' { b.is_ascii_digit() } else { b == *m })
}

/// PUT …/links/:link – Link anmelden. Dasselbe noch einmal ist in Ordnung (Antwort
/// ging unterwegs verloren). Eine vergebene Kennung ändert sich nie: Sonst ließe
/// sich damit der Zähler der Fehlversuche zurücksetzen.
pub async fn link_schreiben(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((raum, link)): Path<(String, String)>,
    Json(l): Json<LinkSchreiben>,
) -> Result<StatusCode, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, true).await?;
    let form = hex(&l.id, 16) && l.id == link && hex(&l.fingerabdruck, 64) && hex(&l.pruefwert, 64) && ["ansehen", "bearbeiten"].contains(&l.recht.as_str());
    if !form || !zeitpunkt_ok(&l.bis) || !kennung_ok(&raum) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    ist_raum(&st.pool, konto_id, &raum).await?;
    let da: Option<(i64, String, String, String, String, String)> =
        sqlx::query_as("SELECT konto_id, projekt_id, fingerabdruck, pruefwert, recht, bis FROM brainstorm_gast_link WHERE link_id = ?")
            .bind(&link)
            .fetch_optional(&st.pool)
            .await
            .map_err(intern)?;
    if let Some(d) = da {
        let gleich = d == (konto_id, raum, l.fingerabdruck, l.pruefwert, l.recht, l.bis);
        return if gleich { Ok(StatusCode::OK) } else { Err(nur(StatusCode::BAD_REQUEST)) };
    }
    let (gelten, alle): (i64, i64) =
        sqlx::query_as(&format!("SELECT COALESCE(SUM({}), 0), COUNT(*) FROM brainstorm_gast_link WHERE konto_id = ? AND projekt_id = ?", gueltig("")))
            .bind(konto_id)
            .bind(&raum)
            .fetch_one(&st.pool)
            .await
            .map_err(intern)?;
    if gelten >= LINKS_GUELTIG || alle >= LINKS_INSGESAMT {
        return Err((StatusCode::INSUFFICIENT_STORAGE, format!("Mehr als {LINKS_GUELTIG} gültige Links gleichzeitig gehen nicht. Sperre zuerst einen.")));
    }
    // 14 Tage, dazu ein Tag Luft für falsch gehende Uhren. Den Raum prüft dieselbe
    // Anweisung noch einmal: Er kann gerade gelöscht worden sein.
    let neu = sqlx::query(&format!(
        "INSERT OR IGNORE INTO brainstorm_gast_link (link_id, konto_id, projekt_id, fingerabdruck, pruefwert, recht, bis)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ?7 > {JETZT} AND ?7 <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+15 days')
           AND EXISTS (SELECT 1 FROM brainstorm_projekt WHERE konto_id = ?2 AND projekt_id = ?3 AND gastraum_zu IS NOT NULL)"
    ))
    .bind(&link)
    .bind(konto_id)
    .bind(&raum)
    .bind(&l.fingerabdruck)
    .bind(&l.pruefwert)
    .bind(&l.recht)
    .bind(&l.bis)
    .execute(&st.pool)
    .await
    .map_err(intern)?
    .rows_affected();
    if neu == 0 {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    Ok(StatusCode::CREATED)
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct LinkKurz {
    pub id: String,
    pub gesperrt: bool,
    pub fehlversuche: i64,
    pub zuletzt: String,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Links {
    pub links: Vec<LinkKurz>,
}

pub async fn links_lesen(State(st): State<AppState>, headers: HeaderMap, Path(raum): Path<String>) -> Result<Json<Links>, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, false).await?;
    ist_raum(&st.pool, konto_id, &raum).await?;
    let links = sqlx::query_as::<_, (String, bool, i64, String)>(
        "SELECT link_id, gesperrt, fehlversuche, zuletzt_am FROM brainstorm_gast_link WHERE konto_id = ? AND projekt_id = ? ORDER BY link_id",
    )
    .bind(konto_id)
    .bind(&raum)
    .fetch_all(&st.pool)
    .await
    .map_err(intern)?
    .into_iter()
    .map(|(id, zu, fehlversuche, zuletzt)| LinkKurz { id, gesperrt: zu || fehlversuche >= FEHLVERSUCHE_MAX, fehlversuche, zuletzt })
    .collect();
    Ok(Json(Links { links }))
}

/// DELETE …/links/:link – sofort sperren. War es der letzte gültige, geht der Gastraum mit.
pub async fn link_sperren(State(st): State<AppState>, headers: HeaderMap, Path((raum, link)): Path<(String, String)>) -> Result<StatusCode, Fehler> {
    // Ohne Tempo-Bremse: Sperren muss immer gehen.
    let (konto_id, _) = geraet(&st, &headers, false).await?;
    let n = sqlx::query("UPDATE brainstorm_gast_link SET gesperrt = 1 WHERE link_id = ? AND konto_id = ? AND projekt_id = ?")
        .bind(&link)
        .bind(konto_id)
        .bind(&raum)
        .execute(&st.pool)
        .await
        .map_err(intern)?
        .rows_affected();
    if n == 0 {
        return Err(nur(StatusCode::NOT_FOUND));
    }
    st.leitungen.link_trennen(&link);
    leeren_raum_loeschen(&st, konto_id, &raum).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE …/inhalt – alle Stände und Bilder des Gastraums weg, die Links bleiben
/// (ein Blatt wurde abgewählt; auch die Stände der Gäste enthalten es noch).
pub async fn inhalt_loeschen(State(st): State<AppState>, headers: HeaderMap, Path(raum): Path<String>) -> Result<StatusCode, Fehler> {
    let (konto_id, _) = geraet(&st, &headers, true).await?;
    ist_raum(&st.pool, konto_id, &raum).await?;
    let mut tx = st.pool.begin().await.map_err(intern)?;
    for tabelle in crate::brainstorm::INHALT {
        sqlx::query(&format!("DELETE FROM {tabelle} WHERE konto_id = ? AND projekt_id = ?")).bind(konto_id).bind(&raum).execute(&mut *tx).await.map_err(intern)?;
    }
    tx.commit().await.map_err(intern)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------- Aufräumen ----------

/// Gastraum löschen, wenn kein Link mehr gilt.
async fn leeren_raum_loeschen(st: &AppState, konto_id: i64, raum: &str) -> Result<(), Fehler> {
    let mut tx = st.pool.begin().await.map_err(intern)?;
    // Prüfen und Löschen in einer Anweisung: Kommt gerade ein neuer Link dazu, bleibt der Raum.
    let weg = sqlx::query(&format!(
        "DELETE FROM brainstorm_projekt WHERE konto_id = ?1 AND projekt_id = ?2 AND gastraum_zu IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM brainstorm_gast_link l WHERE l.konto_id = ?1 AND l.projekt_id = ?2 AND {})",
        gueltig("l.")
    ))
    .bind(konto_id)
    .bind(raum)
    .execute(&mut *tx)
    .await
    .map_err(intern)?
    .rows_affected();
    if weg == 0 {
        return Ok(());
    }
    crate::brainstorm::anhang_loeschen(&mut tx, konto_id, raum).await?;
    tx.commit().await.map_err(intern)?;
    st.leitungen.raum_schliessen(konto_id, raum);
    Ok(())
}

/// Beim Start und stündlich: abgelaufene Gasträume löschen. Dazu solche, zu denen
/// nach einem Tag noch kein Link kam oder deren Projekt es nicht mehr gibt.
pub async fn aufraeumen_waechter(st: AppState) {
    match crate::brainstorm::reste_loeschen(&st.pool).await {
        Ok(0) => {}
        Ok(n) => println!("Brainstorm: {n} übrig gebliebene Pakete ohne geteiltes Projekt gelöscht."),
        Err(_) => eprintln!("Brainstorm: Das Aufräumen übrig gebliebener Pakete ging nicht."),
    }
    loop {
        aufraeumen(&st).await;
        tokio::time::sleep(Duration::from_secs(3600)).await;
    }
}

async fn aufraeumen(st: &AppState) {
    let raeume: Vec<(i64, String, bool)> = sqlx::query_as(
        "SELECT p.konto_id, p.projekt_id, NOT EXISTS (SELECT 1 FROM brainstorm_projekt x WHERE x.konto_id = p.konto_id AND x.projekt_id = p.gastraum_zu)
         FROM brainstorm_projekt p WHERE p.gastraum_zu IS NOT NULL
           AND (p.geaendert_am < datetime('now', '-1 day')
                OR EXISTS (SELECT 1 FROM brainstorm_gast_link l WHERE l.konto_id = p.konto_id AND l.projekt_id = p.projekt_id)
                OR NOT EXISTS (SELECT 1 FROM brainstorm_projekt x WHERE x.konto_id = p.konto_id AND x.projekt_id = p.gastraum_zu))",
    )
    .fetch_all(&st.pool)
    .await
    .unwrap_or_default();
    for (konto_id, raum, verwaist) in raeume {
        if verwaist {
            let _ = sqlx::query("UPDATE brainstorm_gast_link SET gesperrt = 1 WHERE konto_id = ? AND projekt_id = ?").bind(konto_id).bind(&raum).execute(&st.pool).await;
        }
        let _ = leeren_raum_loeschen(st, konto_id, &raum).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brainstorm::tests_gemeinsam::{paket, sid, teams, teilen, P};
    use crate::brainstorm::{projekt_loeschen, projekt_schreiben, projekte_lesen, ProjektSchreiben};
    use crate::dispo::tests_gemeinsam::kopf;
    use axum::{body::Body, http::Method};
    use base64::Engine as _;
    use std::pin::Pin;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const RAUM: &str = "gastraum0123";
    const ZUGANG: &str = "aa";
    const CODE: &str = "bb";

    fn b64(b: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(b)
    }
    fn id(n: usize) -> String {
        format!("{n:016x}")
    }
    /// Kopfzeile eines Gasts; `z` und `c` werden auf 64 Hex-Zeichen verlängert.
    fn x_gast(n: usize, z: &str, c: &str) -> String {
        format!("{}.{}.{}", id(n), z.repeat(32), c.repeat(32))
    }
    async fn eins<T: for<'r> sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite> + Send + Unpin>(st: &AppState, sql: &str) -> T {
        sqlx::query_scalar(sql).fetch_one(&st.pool).await.unwrap()
    }
    async fn tun(st: &AppState, sql: &str) {
        sqlx::query(sql).execute(&st.pool).await.unwrap();
    }
    async fn raum_an(st: &AppState, wer: &[u8], raum: &str, zu: Option<&str>, schluessel: u8) -> StatusCode {
        let b = ProjektSchreiben { schluessel_id: sid(schluessel), gastraum_zu: zu.map(Into::into), ..Default::default() };
        projekt_schreiben(State(st.clone()), kopf(wer), Path(raum.into()), Json(b)).await.unwrap_or_else(|e| e.0)
    }
    async fn link(st: &AppState, n: usize, recht: &str, tage: i64) -> LinkSchreiben {
        let bis: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ? || ' days')").bind(tage).fetch_one(&st.pool).await.unwrap();
        LinkSchreiben { id: id(n), fingerabdruck: fingerabdruck(&ZUGANG.repeat(32)), pruefwert: fingerabdruck(&CODE.repeat(32)), recht: recht.into(), bis }
    }
    async fn link_an(st: &AppState, raum: &str, l: &LinkSchreiben) -> StatusCode {
        st.schreib.lock().unwrap().clear();
        link_schreiben(State(st.clone()), kopf(b"bs-a"), Path((raum.into(), l.id.clone())), Json(l.clone())).await.unwrap_or_else(|e| e.0)
    }
    async fn sperren(st: &AppState, n: usize) -> StatusCode {
        link_sperren(State(st.clone()), kopf(b"bs-b"), Path((RAUM.into(), id(n)))).await.unwrap_or_else(|e| e.0)
    }
    /// Geteiltes Projekt (Schlüssel 1) mit Gastraum (Schlüssel 2) und Link 1 zum Bearbeiten.
    async fn mit_gastraum() -> AppState {
        let st = teams().await;
        assert_eq!(teilen(&st, b"bs-a", 1).await, StatusCode::CREATED);
        assert_eq!(raum_an(&st, b"bs-a", RAUM, Some(P), 2).await, StatusCode::CREATED);
        assert_eq!(link_an(&st, RAUM, &link(&st, 1, "bearbeiten", 14).await).await, StatusCode::CREATED);
        st
    }

    /// Der echte Eingang samt allen Vorprüfungen, über eine Verbindung auf diesem Computer.
    struct Netz(std::net::SocketAddr);
    async fn netz(st: &AppState) -> Netz {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let a = l.local_addr().unwrap();
        let app = oeffentlich(st.clone()).with_state(st.clone());
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        Netz(a)
    }
    impl Netz {
        async fn roh(&self, art: Method, pfad: &str, gast: Option<&str>, ip: &str, inhalt: &str) -> (u16, String, String) {
            let mut s = tokio::net::TcpStream::connect(self.0).await.unwrap();
            let kopf = gast.map(|g| format!("X-Gast: {g}\r\n")).unwrap_or_default();
            let t = format!("{art} /api/brainstorm-gast/{pfad} HTTP/1.1\r\nHost: x\r\nConnection: close\r\nX-Real-IP: {ip}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{kopf}\r\n", inhalt.len());
            // In einem Rutsch: Wer vorab abgewiesen wird, bekommt die Antwort sofort. Käme
            // der Inhalt erst danach an, risse Windows die Verbindung samt Antwort ab.
            let _ = s.write_all(format!("{t}{inhalt}").as_bytes()).await;
            let mut b = Vec::new();
            let _ = s.read_to_end(&mut b).await;
            let a = String::from_utf8_lossy(&b).into_owned();
            let (k, i) = a.split_once("\r\n\r\n").unwrap_or((&a, ""));
            (k.split(' ').nth(1).and_then(|n| n.parse().ok()).unwrap_or(0), k.to_lowercase(), i.into())
        }
        async fn n(&self, art: Method, pfad: &str, gast: &str, inhalt: &str) -> (u16, String) {
            let (s, _, i) = self.roh(art, pfad, Some(gast), "203.0.113.7", inhalt).await;
            (s, i)
        }
        async fn stand(&self, gast: &str, schluessel: u8, auf: i64, groesse: usize) -> (u16, i64) {
            let (s, i) = self.n(Method::PUT, "stand", gast, &serde_json::json!({ "paket": b64(&paket(schluessel, groesse)), "auf": auf }).to_string()).await;
            (s, serde_json::from_str::<Nummer>(&i).map_or(0, |n| n.nr))
        }
        async fn bild(&self, gast: &str, bild: &str, groesse: usize) -> u16 {
            self.n(Method::PUT, &format!("bilder/{bild}"), gast, &serde_json::json!({ "paket": b64(&paket(2, groesse)) }).to_string()).await.0
        }
    }

    #[tokio::test]
    async fn gast_und_gastgeber_tauschen_blaetter_und_bilder() {
        let st = mit_gastraum().await;
        let (n, g) = (netz(&st).await, x_gast(1, ZUGANG, CODE));
        let host = |b: Vec<u8>| crate::brainstorm::stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into()), Json(Paket { paket: b64(&b) }));
        let nr_host = host(paket(2, 300)).await.unwrap().0.nr;
        let (s, i) = n.n(Method::GET, "raum", &g, "").await;
        let r: Raum = serde_json::from_str(&i).unwrap();
        assert_eq!((s, r.raum.as_str(), r.recht.as_str()), (200, RAUM, "bearbeiten"));
        assert_eq!(r.staende, [StandKurz { nr: nr_host, eigen: false, gast: false }]);
        // Eigener Stand: anlegen, ersetzen, und ein zweiter Tab mit alter Nummer überschreibt nichts.
        let (s, nr) = n.stand(&g, 2, 0, 400).await;
        assert!(s == 200 && nr > nr_host);
        assert_eq!(n.stand(&g, 2, 0, 500).await.0, 412);
        let (s, nr2) = n.stand(&g, 2, nr, 500).await;
        assert!(s == 200 && nr2 > nr);
        assert_eq!(eins::<i64>(&st, "SELECT groesse FROM brainstorm_gast_stand").await, 500);
        // Nach dem Neuladen kommt der eigene mit, mit `ohne` nicht.
        let holen = |q: String| { let (n, g) = (&n, &g); async move { serde_json::from_str::<Staende>(&n.n(Method::GET, &format!("staende?{q}&portion=1"), &g, "").await.1).unwrap() } };
        let a = holen("seit=0".into()).await;
        assert_eq!(a.staende.iter().map(|s| (s.nr, s.eigen, s.gast)).collect::<Vec<_>>(), [(nr_host, false, false), (nr2, true, true)]);
        assert_eq!(a.staende[1].paket, b64(&paket(2, 500)));
        assert_eq!(holen(format!("seit=0&ohne={nr2}")).await.staende.len(), 1);
        // Der Gastgeber bekommt ihn über denselben Weg wie von einem Computer.
        let l = crate::brainstorm::staende_lesen(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into()), Query(crate::brainstorm::Seit { seit: 0, portion: 1 })).await.unwrap().0;
        assert_eq!(l.staende.iter().map(|s| s.nr).collect::<Vec<_>>(), [nr2]);
        // Bilder in beide Richtungen; das erste bleibt.
        assert_eq!((n.bild(&g, "bild1", 200).await, n.bild(&g, "bild1", 999).await), (201, 200));
        let b = crate::brainstorm::bild_lesen(State(st.clone()), kopf(b"bs-a"), Path((RAUM.into(), "bild1".into()))).await.unwrap().0;
        assert_eq!(b.paket, b64(&paket(2, 200)));
        assert_eq!(n.n(Method::GET, "bilder/bild1", &g, "").await.0, 200);
        assert_eq!(n.n(Method::GET, "bilder/fehlt", &g, "").await.0, 404);
        // Unverschlossen, falscher Schlüssel, unbekanntes Feld
        assert_eq!(n.n(Method::PUT, "stand", &g, &serde_json::json!({ "paket": b64(b"Hamlet"), "auf": nr2 }).to_string()).await.0, 422);
        assert_eq!(n.stand(&g, 1, nr2, 100).await.0, 409, "auch nicht mit dem Schlüssel des Projekts");
        assert_eq!(n.n(Method::PUT, "stand", &g, &serde_json::json!({ "paket": b64(&paket(2, 99)), "auf": nr2, "name": "Mira" }).to_string()).await.0, 422);
        // Der Gastraum steht gekennzeichnet in der Liste.
        let l = projekte_lesen(State(st.clone()), kopf(b"bs-b")).await.unwrap().0;
        let r = l.projekte.iter().find(|p| p.projekt == RAUM).unwrap();
        assert_eq!((r.gastraum_zu.as_deref(), r.staende.iter().map(|s| s.gast).collect::<Vec<_>>()), (Some(P), vec![false, true]));
    }

    #[tokio::test]
    async fn falscher_code_zaehlt_ueber_die_ganze_laufzeit_und_schliesst_den_raum() {
        let st = mit_gastraum().await;
        let (n, g) = (netz(&st).await, x_gast(1, ZUGANG, CODE));
        for i in 1..=9 {
            let (s, inhalt) = n.n(Method::GET, "raum", &x_gast(1, ZUGANG, "cc"), "").await;
            assert_eq!((s, inhalt), (401, format!("{{\"uebrig\":{}}}", 10 - i)));
            assert_eq!(n.n(Method::GET, "raum", &g, "").await.0, 200, "der echte Gast arbeitet weiter, setzt den Zähler aber nicht zurück");
        }
        assert_eq!(n.n(Method::GET, "raum", &x_gast(1, ZUGANG, "cc"), "").await.0, 410);
        assert_eq!(n.n(Method::GET, "raum", &g, "").await.0, 410);
        assert_eq!(eins::<i64>(&st, "SELECT COUNT(*) FROM brainstorm_projekt WHERE gastraum_zu IS NOT NULL").await, 0, "kein gültiger Link übrig");
        // Viele zugleich: höchstens zehn werden überhaupt geprüft.
        let st = mit_gastraum().await;
        let versuche: Vec<_> = (0..60)
            .map(|i| {
                let st = st.clone();
                tokio::spawn(async move {
                    let mut h = HeaderMap::new();
                    h.insert("x-gast", x_gast(1, ZUGANG, &format!("{i:02x}")).parse().unwrap());
                    h.insert("x-real-ip", format!("198.51.100.{i}").parse().unwrap());
                    gast(&st, &h).await.err().unwrap().0
                })
            })
            .collect();
        let mut gezaehlt = 0;
        for v in versuche {
            gezaehlt += (v.await.unwrap() == StatusCode::UNAUTHORIZED) as i32;
        }
        assert_eq!(gezaehlt, 9);
    }

    #[tokio::test]
    async fn ohne_gueltigen_link_immer_dieselbe_antwort() {
        let st = mit_gastraum().await;
        for (nr, tage) in [(2, 14), (3, 14)] {
            assert_eq!(link_an(&st, RAUM, &link(&st, nr, "bearbeiten", tage).await).await, StatusCode::CREATED);
        }
        assert_eq!(sperren(&st, 2).await, StatusCode::NO_CONTENT);
        tun(&st, "UPDATE brainstorm_gast_link SET bis = '2020-01-01T00:00:00.000Z' WHERE link_id LIKE '%3'").await;
        let n = netz(&st).await;
        let gut = x_gast(1, ZUGANG, CODE);
        let mut antworten = vec![];
        for g in [x_gast(9, ZUGANG, CODE), x_gast(1, "cc", CODE), x_gast(2, ZUGANG, CODE), x_gast(3, ZUGANG, CODE), "quatsch".into(), format!("{gut}.x"), gut.to_uppercase()] {
            antworten.push(n.roh(Method::GET, "raum", Some(&g), "198.51.100.1", "").await);
        }
        antworten.push(n.roh(Method::GET, "raum", None, "198.51.100.1", "").await);
        let ohne_zeit = |k: &str| k.lines().filter(|z| !z.starts_with("date:")).collect::<Vec<_>>().join("\n");
        for a in &antworten {
            assert_eq!((a.0, ohne_zeit(&a.1), a.2.as_str()), (410, ohne_zeit(&antworten[0].1), ""));
        }
        assert!(antworten[0].1.contains("cache-control: no-store"));
        // Falscher Zugang verrät nicht, dass es den Link gibt, und kostet ihn keinen Versuch.
        assert_eq!(eins::<i64>(&st, "SELECT SUM(fehlversuche) FROM brainstorm_gast_link").await, 0);
        assert_eq!(n.n(Method::GET, "raum", &gut, "").await.0, 200);
        // Mit einem Link kommt man an kein Projekt und an keinen anderen Weg.
        assert_eq!(n.n(Method::GET, "projekte", &gut, "").await.0, 404);
    }

    #[tokio::test]
    async fn bremse_je_adresse_und_je_link() {
        let st = mit_gastraum().await;
        let n = netz(&st).await;
        for i in 0..FEHLER_JE_ADRESSE.0 {
            // IPv6: derselbe Anschluss, immer andere hintere Hälfte
            assert_eq!(n.roh(Method::GET, "raum", Some("x"), &format!("2001:db8:1:2::{i:x}"), "").await.0, 410);
        }
        let g = x_gast(1, ZUGANG, CODE);
        assert_eq!(n.roh(Method::GET, "raum", Some(&g), "2001:db8:1:2:ffff::1", "").await.0, 429);
        assert_eq!(n.roh(Method::GET, "raum", Some(&g), "2001:db8:1:3::1", "").await.0, 200);
        let b = Bremse::default();
        assert!((0..5).all(|_| b.darf("a", (5, MINUTE))));
        assert!(!b.darf("a", (5, MINUTE)) && b.darf("b", (5, MINUTE)));
        assert!(b.darf("c", (1, Duration::ZERO)) && b.darf("c", (1, Duration::ZERO)), "Zeit um: neu zählen");
        assert!(st.fehlversuche.lock().unwrap().is_empty(), "Dispo merkt davon nichts");
    }

    #[tokio::test]
    async fn nur_ansehen() {
        let st = mit_gastraum().await;
        assert_eq!(link_an(&st, RAUM, &link(&st, 2, "ansehen", 14).await).await, StatusCode::CREATED);
        let (n, g) = (netz(&st).await, x_gast(2, ZUGANG, CODE));
        assert_eq!(n.n(Method::GET, "raum", &g, "").await.0, 200);
        assert_eq!((n.stand(&g, 2, 0, 100).await.0, n.bild(&g, "b", 100).await), (403, 403));
        let mut h = HeaderMap::new();
        h.insert("x-gast", g.parse().unwrap());
        let gast = gast(&st, &h).await.unwrap();
        let _auf = live_oeffnen(State(st.clone()), Extension(gast)).await.unwrap();
        // Die anderen erfahren, dass jemand zusieht: wer schon da ist und wer danach kommt.
        let mut a = leitung(&st, 1).await.unwrap();
        assert!(lies(&mut a).await.unwrap().contains("\"andere\":[1],\"leitung\":2,\"zuschauer\":[1]"));
        let _zweiter_tab = leitung(&st, 2).await.unwrap();
        assert!(lies(&mut a).await.unwrap().contains("\"leitung\":3,\"zuschauer\":true"));
        // Schicken darf er trotzdem nichts, auch nicht über die Leitung eines anderen.
        let p = serde_json::json!({ "paket": b64(&paket(2, 99)) }).to_string();
        assert_eq!(n.n(Method::POST, "live/1", &g, &p).await.0, 403);
        assert_eq!(n.n(Method::POST, "live/2", &g, &p).await.0, 410);
        assert_eq!(lies(&mut a).await.unwrap(), "still");
    }

    /// Nächstes Ereignis; None = Leitung zu; "still" = gerade nichts da.
    async fn lies(s: &mut axum::body::BodyDataStream) -> Option<String> {
        use futures_core::Stream;
        let naechstes = std::future::poll_fn(|cx| Pin::new(&mut *s).poll_next(cx));
        match tokio::time::timeout(Duration::from_millis(30), naechstes).await {
            Err(_) => Some("still".into()),
            Ok(b) => b.map(|b| String::from_utf8(b.unwrap().to_vec()).unwrap()),
        }
    }
    async fn leitung(st: &AppState, n: usize) -> Result<axum::body::BodyDataStream, StatusCode> {
        let mut h = HeaderMap::new();
        h.insert("x-gast", x_gast(n, ZUGANG, CODE).parse().unwrap());
        let g = gast(st, &h).await.map_err(|e| e.0)?;
        live_oeffnen(State(st.clone()), Extension(g)).await.map(|r| Body::into_data_stream(r.into_body())).map_err(|e| e.0)
    }

    #[tokio::test]
    async fn live_mit_dem_gastgeber_und_sperren_trennt_sofort() {
        let st = mit_gastraum().await;
        assert_eq!(link_an(&st, RAUM, &link(&st, 2, "bearbeiten", 14).await).await, StatusCode::CREATED);
        let n = netz(&st).await;
        let host = crate::brainstorm_live::oeffnen(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into()), Query(crate::brainstorm_live::Oeffnen { schluessel_id: sid(2) }));
        let mut host = host.await.unwrap().into_body().into_data_stream();
        lies(&mut host).await;
        let mut a = leitung(&st, 1).await.unwrap();
        assert!(lies(&mut a).await.unwrap().contains("\"andere\":[1],\"leitung\":2"));
        lies(&mut host).await; // „da“
        let p = serde_json::json!({ "paket": b64(&paket(2, 150)) }).to_string();
        assert_eq!(n.n(Method::POST, "live/2", &x_gast(1, ZUGANG, CODE), &p).await.0, 204);
        assert!(lies(&mut host).await.unwrap().contains(&b64(&paket(2, 150))));
        // Fremde Leitung und falscher Code. Der falsche Code zählt auch hier.
        assert_eq!(n.n(Method::POST, "live/1", &x_gast(1, ZUGANG, CODE), &p).await.0, 410, "Leitung des Gastgebers");
        assert_eq!(n.n(Method::POST, "live/2", &x_gast(2, ZUGANG, CODE), &p).await.0, 410);
        assert_eq!(n.n(Method::POST, "live/2", &x_gast(1, ZUGANG, "cc"), &p).await, (401, "{\"uebrig\":9}".into()));
        assert_eq!(lies(&mut host).await.unwrap(), "still");
        // Sperren trennt nur diesen Link, sofort.
        let mut b = leitung(&st, 2).await.unwrap();
        lies(&mut b).await;
        assert_eq!(sperren(&st, 1).await, StatusCode::NO_CONTENT);
        while lies(&mut a).await.is_some_and(|t| t != "still") {}
        assert!(lies(&mut a).await.is_none());
        assert_eq!(n.n(Method::POST, "live/2", &x_gast(1, ZUGANG, CODE), &p).await.0, 410);
        crate::brainstorm_live::nachpruefen(&st).await;
        assert_ne!(lies(&mut b).await, None, "der andere bleibt");
        // Ablauf fällt beim nächsten Nachsehen auf.
        tun(&st, "UPDATE brainstorm_gast_link SET bis = '2020-01-01T00:00:00.000Z'").await;
        crate::brainstorm_live::nachpruefen(&st).await;
        while lies(&mut b).await.is_some_and(|t| t != "still") {}
        assert!(lies(&mut b).await.is_none());
    }

    #[tokio::test]
    async fn drei_leitungen_je_link_und_platz_fuers_team() {
        let st = mit_gastraum().await;
        let mut l = vec![];
        for _ in 0..4 {
            l.push(leitung(&st, 1).await.unwrap());
        }
        for (i, s) in l.iter_mut().enumerate() {
            while lies(s).await.is_some_and(|t| t != "still") {}
            assert_eq!(lies(s).await.is_none(), i == 0, "die vierte ersetzt nur die älteste");
        }
        for i in 2..=6 {
            assert_eq!(link_an(&st, RAUM, &link(&st, i, "ansehen", 14).await).await, StatusCode::CREATED);
        }
        for i in 2..=5 {
            for _ in 0..3 {
                l.push(leitung(&st, i).await.unwrap());
            }
        }
        assert_eq!(leitung(&st, 6).await.err(), Some(StatusCode::SERVICE_UNAVAILABLE), "15 Gäste");
        let host = crate::brainstorm_live::oeffnen(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into()), Query(crate::brainstorm_live::Oeffnen { schluessel_id: sid(2) })).await;
        assert!(host.is_ok(), "der Gastgeber kommt immer dazu");
    }

    #[tokio::test]
    async fn gaeste_zaehlen_beim_platz_mit() {
        let st = mit_gastraum().await;
        let (n, g) = (netz(&st).await, x_gast(1, ZUGANG, CODE));
        tun(&st, "UPDATE konto SET platz_mb = 1 WHERE id = 1").await;
        let kb = 1024;
        // Bilder von Gästen: höchstens ein Viertel, auch über mehrere Links zusammen.
        assert_eq!(link_an(&st, RAUM, &link(&st, 2, "bearbeiten", 14).await).await, StatusCode::CREATED);
        assert_eq!(n.bild(&g, "b1", 200 * kb).await, 201);
        assert_eq!(n.bild(&x_gast(2, ZUGANG, CODE), "b2", 100 * kb).await, 507);
        assert_eq!(n.bild(&x_gast(2, ZUGANG, CODE), "b2", 56 * kb).await, 201);
        // Der Text geht trotzdem, bis das Team voll ist; ersetzen ohne zu wachsen immer.
        let (s, nr) = n.stand(&g, 2, 0, 700 * kb).await;
        assert_eq!(s, 200);
        assert_eq!(n.stand(&g, 2, nr, 800 * kb).await.0, 507);
        assert_eq!(n.stand(&g, 2, nr, 700 * kb).await.0, 200);
        assert_eq!(belegt(&st.pool, 1).await.unwrap(), (956 * kb) as i64);
        // Und in der Summe aller Teams.
        tun(&st, "UPDATE konto SET platz_mb = 100000 WHERE id = 2").await;
        let frei = grenzen::grenzen().gesamt - 956 * kb as i64;
        assert!(grenzen::brainstorm_platz(&st.pool, 2, 0, frei).await.is_ok());
        assert_eq!(grenzen::brainstorm_platz(&st.pool, 2, 0, frei + 1).await.unwrap_err().1, grenzen::SERVER_VOLL);
    }

    #[tokio::test]
    async fn links_nur_fuer_gastraeume_des_eigenen_teams() {
        let st = mit_gastraum().await;
        let l = link(&st, 5, "bearbeiten", 14).await;
        assert_eq!(link_an(&st, P, &l).await, StatusCode::NOT_FOUND, "nie auf ein Projekt selbst");
        let fremd = link_schreiben(State(st.clone()), kopf(b"fremd"), Path((RAUM.into(), l.id.clone())), Json(l.clone())).await;
        assert_eq!(fremd.unwrap_err().0, StatusCode::NOT_FOUND);
        assert_eq!(links_lesen(State(st.clone()), kopf(b"fremd"), Path(RAUM.into())).await.unwrap_err().0, StatusCode::NOT_FOUND);
        assert_eq!(link_sperren(State(st.clone()), kopf(b"fremd"), Path((RAUM.into(), id(1)))).await.unwrap_err().0, StatusCode::NOT_FOUND);
        assert_eq!(inhalt_loeschen(State(st.clone()), kopf(b"bs-a"), Path(P.into())).await.unwrap_err().0, StatusCode::NOT_FOUND, "leert nie ein Projekt");
        // Form und Ablauf
        for f in [
            |l: &mut LinkSchreiben| l.recht = "alles".into(),
            |l: &mut LinkSchreiben| l.pruefwert = "K7Q-F3M".into(),
            |l: &mut LinkSchreiben| l.bis = "Mira aus Bern, Tel. 1234".into(),
            |l: &mut LinkSchreiben| l.bis = "2020-01-01T00:00:00.000Z".into(),
            |l: &mut LinkSchreiben| l.bis = "2999-01-01T00:00:00.000Z".into(),
        ] {
            let mut x = l.clone();
            f(&mut x);
            assert_eq!(link_an(&st, RAUM, &x).await, StatusCode::BAD_REQUEST, "{x:?}");
        }
        assert!(serde_json::from_value::<LinkSchreiben>(serde_json::json!({ "id": "", "fingerabdruck": "", "pruefwert": "", "recht": "", "bis": "", "name": "Mira" })).is_err());
        // Dasselbe noch einmal: gut. Dieselbe Kennung mit anderem Code: nie, der Zähler bliebe sonst wirkungslos.
        assert_eq!(link_an(&st, RAUM, &l).await, StatusCode::CREATED);
        tun(&st, "UPDATE brainstorm_gast_link SET fehlversuche = 4").await;
        assert_eq!(link_an(&st, RAUM, &l).await, StatusCode::OK);
        assert_eq!(link_an(&st, RAUM, &LinkSchreiben { pruefwert: "c".repeat(64), ..l.clone() }).await, StatusCode::BAD_REQUEST);
        let liste = links_lesen(State(st.clone()), kopf(b"bs-b"), Path(RAUM.into())).await.unwrap().0.links;
        assert_eq!(liste.iter().map(|l| (l.fehlversuche, l.gesperrt)).collect::<Vec<_>>(), [(4, false), (4, false)]);
        for i in 10..28 {
            assert_eq!(link_an(&st, RAUM, &link(&st, i, "ansehen", 14).await).await, StatusCode::CREATED);
        }
        assert_eq!(link_an(&st, RAUM, &link(&st, 99, "ansehen", 14).await).await, StatusCode::INSUFFICIENT_STORAGE);
        // Projekt und Gastraum lassen sich nicht ineinander verwandeln.
        assert_eq!(raum_an(&st, b"bs-a", P, Some(RAUM), 1).await, StatusCode::BAD_REQUEST);
        assert_eq!(raum_an(&st, b"bs-a", RAUM, None, 2).await, StatusCode::BAD_REQUEST);
        assert_eq!(raum_an(&st, b"bs-a", "raum2", Some(RAUM), 2).await, StatusCode::NOT_FOUND, "kein Gastraum im Gastraum");
        assert_eq!(raum_an(&st, b"fremd", "raum2", Some(P), 2).await, StatusCode::NOT_FOUND);
        for i in 2..=5 {
            assert_eq!(raum_an(&st, b"bs-b", &format!("raum{i}"), Some(P), 2).await, StatusCode::CREATED);
        }
        assert_eq!(raum_an(&st, b"bs-b", "raum6", Some(P), 2).await, StatusCode::INSUFFICIENT_STORAGE);
    }

    async fn anzahl(st: &AppState) -> [i64; 5] {
        let mut n = [0; 5];
        for (i, t) in ["brainstorm_projekt", "brainstorm_stand", "brainstorm_bild", "brainstorm_gast_stand", "brainstorm_gast_link"].iter().enumerate() {
            n[i] = eins(st, &format!("SELECT COUNT(*) FROM {t}")).await;
        }
        n
    }

    #[tokio::test]
    async fn beenden_leeren_und_aufraeumen() {
        let st = mit_gastraum().await;
        let (n, g) = (netz(&st).await, x_gast(1, ZUGANG, CODE));
        let voll = |st: AppState| {
            let (n, g) = (&n, &g);
            async move {
                let s = crate::brainstorm::stand_schreiben(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into()), Json(Paket { paket: b64(&paket(2, 99)) })).await;
                assert!(s.is_ok() && n.stand(g, 2, 0, 99).await.0 == 200 && n.bild(g, "b", 99).await == 201);
            }
        };
        voll(st.clone()).await;
        assert_eq!(anzahl(&st).await, [2, 1, 1, 1, 1]);
        // Leeren: Links bleiben, der Gast legt seinen Stand neu hin.
        inhalt_loeschen(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into())).await.unwrap();
        assert_eq!(anzahl(&st).await, [2, 0, 0, 0, 1]);
        voll(st.clone()).await;
        // Neuer Schlüssel für den Raum: Auch die Links sind wertlos.
        assert_eq!(raum_an(&st, b"bs-a", RAUM, Some(P), 3).await, StatusCode::OK);
        assert_eq!(anzahl(&st).await, [2, 0, 0, 0, 0]);
        assert_eq!(n.n(Method::GET, "raum", &g, "").await.0, 410);
        // „Teilen beenden“ beim Projekt nimmt den Gastraum mit, auch offene Leitungen.
        assert_eq!(raum_an(&st, b"bs-a", RAUM, Some(P), 2).await, StatusCode::OK);
        link_an(&st, RAUM, &link(&st, 1, "bearbeiten", 14).await).await;
        voll(st.clone()).await;
        let mut l = leitung(&st, 1).await.unwrap();
        lies(&mut l).await;
        assert_eq!(projekt_loeschen(State(st.clone()), kopf(b"bs-b"), Path(P.into())).await.unwrap(), StatusCode::NO_CONTENT);
        assert_eq!(anzahl(&st).await, [0; 5]);
        assert!(lies(&mut l).await.is_none());
        assert_eq!(n.n(Method::GET, "raum", &g, "").await.0, 410);
        // Den Gastraum allein löschen lässt das Projekt stehen.
        let st = mit_gastraum().await;
        projekt_loeschen(State(st.clone()), kopf(b"bs-a"), Path(RAUM.into())).await.unwrap();
        assert_eq!(anzahl(&st).await, [1, 0, 0, 0, 0]);
        // Stündlich: gültig bleibt, frisch ohne Link bleibt, abgelaufen, alt ohne Link und verwaist gehen.
        let st = mit_gastraum().await;
        assert_eq!(raum_an(&st, b"bs-b", "raum2", Some(P), 2).await, StatusCode::CREATED);
        aufraeumen(&st).await;
        assert_eq!(anzahl(&st).await, [3, 0, 0, 0, 1]);
        tun(&st, "UPDATE brainstorm_projekt SET geaendert_am = datetime('now', '-2 days')").await;
        aufraeumen(&st).await;
        assert_eq!(anzahl(&st).await, [2, 0, 0, 0, 1]);
        tun(&st, "UPDATE brainstorm_gast_link SET bis = '2020-01-01T00:00:00.000Z'").await;
        aufraeumen(&st).await;
        assert_eq!(anzahl(&st).await, [1, 0, 0, 0, 0]);
        let st = mit_gastraum().await;
        tun(&st, "DELETE FROM brainstorm_projekt WHERE gastraum_zu IS NULL").await;
        aufraeumen(&st).await;
        assert_eq!(anzahl(&st).await, [0; 5]);
    }

    /// Gesperrt oder gelöscht, während die Anfrage schon läuft: Es bleibt nichts liegen.
    #[tokio::test]
    async fn sperren_im_letzten_augenblick() {
        let st = mit_gastraum().await;
        let mut h = HeaderMap::new();
        h.insert("x-gast", x_gast(1, ZUGANG, CODE).parse().unwrap());
        let g = gast(&st, &h).await.unwrap();
        sperren(&st, 1).await;
        let e = stand_schreiben(State(st.clone()), Extension(g.clone()), Json(StandSchreiben { paket: b64(&paket(2, 99)), auf: 0 })).await.unwrap_err();
        assert_eq!(e.0, StatusCode::GONE);
        let _ = bild_schreiben(State(st.clone()), Extension(g), Path("b".into()), Json(Paket { paket: b64(&paket(2, 99)) })).await;
        assert_eq!(anzahl(&st).await, [1, 0, 0, 0, 0]);
    }

    #[tokio::test]
    async fn schema_zweimal_und_auf_altem_stand() {
        let st = mit_gastraum().await;
        schema_anlegen(&st.pool).await.unwrap();
        assert_eq!(anzahl(&st).await, [2, 0, 0, 0, 1]);
    }
}
