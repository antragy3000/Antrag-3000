//! Dispo 3000 – Räume am Handy buchen (R1, 13.12.2026).
//!
//! WAS: Die Disposition gibt einzelne Räume frei (Häkchen „buchbar“ in Dispo,
//! kommt mit dem Stufe-3-Paket). Mitwirkende mit gültigem Link sehen, wann
//! ein solcher Raum frei ist, und buchen ihn selbst – sofort gültig, wenn er
//! frei ist. Absagen kann die Person selbst oder die Disposition.
//!
//! WAS der Server dafür speichert (Stufe 3, lesbar – freigegeben vom Nutzer
//! am 13.12.2026, CLAUDE.md Punkt 4 „Raumbuchung“): je Buchung Kennung, Raum,
//! Datum, Uhrzeit, Person (nur Kennungen), Anlass aus einer festen Liste,
//! Zeitpunkt, Zustand. KEIN Freitext. Darum vergibt der Server auch die
//! Kennung selbst: Eine vom Handy gewählte wäre ein Feld für beliebigen Text.
//!
//! WANN ein Raum „belegt“ ist (vier Quellen):
//!   - feste Termine (auch solche, die am Vorabend beginnen),
//!   - laufende Terminvorschläge,
//!   - Raumsperren (kommen ohne Grund, dispo.rs prüft das),
//!   - andere Buchungen.
//! Termin-ENTWÜRFE kennt der Server nicht (Stufe 2). Bucht jemand darüber,
//! warnt Dispo – die Disposition entscheidet (Nutzer-Entscheidung C1).
//!
//! WAS andere Mitwirkende sehen: bei einer Buchung Uhrzeit und Rufnamen (D2),
//! nie den Anlass (E2). Alles andere ist nur „belegt“ mit Uhrzeit; ob dahinter
//! ein Termin, ein Vorschlag oder eine Sperre steckt, verrät die Antwort nicht.
//!
//! WARUM die Belegung eine eigene Adresse hat und nicht in der Seite steckt:
//! Die Seite merkt sich das Handy bis zu 14 Tage für unterwegs. Rufnamen
//! anderer sollen dort nicht liegen – und „frei“ von gestern hilft niemandem.
//!
//! WANN etwas verschwindet:
//!   - Person sagt ab                         -> gelöscht;
//!   - Disposition sagt ab                    -> Zustand „abgesagt“ (die Person soll es sehen);
//!   - Raum ganz aus dem Plan gelöscht        -> kommende Buchungen „abgesagt“;
//!   - Häkchen „buchbar“ aus, Raum archiviert -> Buchungen bleiben, neue gehen nicht;
//!   - Person nicht mehr im Plan / archiviert -> gelöscht;
//!   - Plan zurückgezogen                     -> gelöscht;
//!   - AUFHEBEN_TAGE nach dem Tag             -> gelöscht (alle Teams).
//!
//! Nur ihr Link gesperrt: Die Buchung bleibt, bis die Disposition absagt.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::sqlite::SqlitePool;
use std::collections::{HashMap, HashSet};

use crate::dispo::plan_id_ok;
use crate::dispo_oeffentlich::{self as oe, datum_lesen, datum_text, zeit_lesen, Art, Gefunden, Ort};
use crate::{abo_gate_ok, dispo_geraet, tempo_ok, AppState};

/// Buchen geht von 8 bis 22 Uhr (Minuten seit Mitternacht) …
pub const TAG_VON: i64 = 8 * 60;
pub const TAG_BIS: i64 = 22 * 60;
/// … in Viertelstunden, höchstens vier Stunden am Stück,
pub const SCHRITT: i64 = 15;
pub const DAUER_MAX: i64 = 4 * 60;
/// höchstens acht Wochen im Voraus,
pub const TAGE_VORAUS: i64 = 56;
/// höchstens drei offene Buchungen je Person (ab heute, ohne abgesagte).
pub const OFFEN_MAX: i64 = 3;
/// Alte Buchungen räumt der Server nach so vielen Tagen weg.
pub const AUFHEBEN_TAGE: i64 = 30;
/// So groß darf eine Buchung vom Handy höchstens sein (Caddy: 4 KB).
pub const BUCHUNG_MAX_BYTES: usize = 2 * 1024;
/// So oft darf EIN Link im Bremsen-Fenster buchen/absagen (danach 429).
pub const SPEICHERN_MAX: usize = 30;
/// Höchstens so viele Absagen in einem Aufruf von Dispo.
pub const ABSAGEN_MAX: usize = 100;
/// Wofür (feste Liste, E2). Sieht nur die Disposition und die Person selbst.
pub const ANLAESSE: [&str; 4] = ["besprechung", "einzelprobe", "vorsprechen", "sonstiges"];

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_buchung (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            buchung_id TEXT NOT NULL,
            raum_id TEXT NOT NULL,
            datum TEXT NOT NULL,
            von TEXT NOT NULL,
            bis TEXT NOT NULL,
            person_id TEXT NOT NULL,
            anlass TEXT NOT NULL,
            zustand TEXT NOT NULL DEFAULT 'gebucht',
            angelegt_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, plan_id, buchung_id)
        )",
    )
    .execute(pool)
    .await?;
    alte_aufraeumen(pool, &oe::heute()).await
}

fn tage_spaeter(datum: &str, tage: i64) -> Option<String> {
    datum_lesen(datum)?.checked_add(time::Duration::days(tage)).map(datum_text)
}

/// Löscht Buchungen, deren Tag mehr als AUFHEBEN_TAGE vorbei ist – alle Teams.
pub async fn alte_aufraeumen(pool: &SqlitePool, heute: &str) -> Result<(), sqlx::Error> {
    let Some(grenze) = tage_spaeter(heute, -AUFHEBEN_TAGE) else { return Ok(()) };
    sqlx::query("DELETE FROM dispo_buchung WHERE datum < ?").bind(grenze).execute(pool).await?;
    Ok(())
}

// ---- Zeiten rechnen ----------------------------------------------------------------
//
// Eine Spanne ist (Beginn, Ende) in Minuten seit einem festen Tag, als
// Wandzeit – genau wie termine.js (zeitspanne, sperrSpanne) in Dispo.

type Spanne = (i64, i64);

fn tag_minuten(datum: &str) -> Option<i64> {
    datum_lesen(datum).map(|d| i64::from(d.to_julian_day()) * 1440)
}

fn minuten(zeit: (u8, u8)) -> i64 {
    i64::from(zeit.0) * 60 + i64::from(zeit.1)
}

fn hhmm(m: i64) -> String {
    format!("{:02}:{:02}", m / 60, m % 60)
}

/// Termin oder Vorschlag. Ohne Beginn zählt der ganze Tag, ohne Ende der Rest
/// des Tages (lieber „belegt“ als doppelt gebucht); Ende vor Beginn = Folgetag.
fn termin_spanne(datum: &str, von: &str, bis: &str) -> Option<Spanne> {
    let tag = tag_minuten(datum)?;
    let Some(von) = zeit_lesen(von)?.map(minuten) else {
        return Some((tag, tag + 1440));
    };
    Some(match zeit_lesen(bis)?.map(minuten) {
        None => (tag + von, tag + 1440),
        Some(bis) if bis <= von => (tag + von, tag + bis + 1440),
        Some(bis) => (tag + von, tag + bis),
    })
}

/// Raumsperre: ganze Tage oder vom Beginn am ersten bis zum Ende am letzten Tag.
fn sperr_spanne(s: &Value) -> Option<Spanne> {
    let a = tag_minuten(s["von_datum"].as_str()?)?;
    let e = tag_minuten(s["bis_datum"].as_str()?)?;
    let spanne = if s["ganztags"].as_bool() == Some(false) {
        (a + minuten(zeit_lesen(s["von"].as_str()?)??), e + minuten(zeit_lesen(s["bis"].as_str()?)??))
    } else {
        (a, e + 1440)
    };
    (spanne.0 < spanne.1).then_some(spanne)
}

/// Überschneiden sich zwei Spannen? Direkt hintereinander ist frei.
fn ueberschneidet(a: Spanne, b: Spanne) -> bool {
    a.0 < b.1 && b.0 < a.1
}

/// Überlappende und aneinanderstoßende Spannen zusammenfassen. WARUM: So
/// sieht man von außen nicht, wie viele Einträge hinter „belegt“ stecken.
fn zusammenfassen(mut l: Vec<Spanne>) -> Vec<Spanne> {
    l.sort_unstable();
    let mut raus: Vec<Spanne> = Vec::new();
    for s in l {
        match raus.last_mut() {
            Some(letzte) if s.0 <= letzte.1 => letzte.1 = letzte.1.max(s.1),
            _ => raus.push(s),
        }
    }
    raus
}

// ---- Welche Räume, und wann sind sie belegt? ------------------------------------------

fn liste(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// Freigegebene Räume im Paket: Häkchen „buchbar“, weder Raum noch Haus archiviert.
fn buchbare(paket: &Value) -> Vec<&Value> {
    liste(&paket["spielstaetten"])
        .iter()
        .filter(|s| s["archiviert"].as_bool() != Some(true))
        .flat_map(|s| liste(&s["raeume"]))
        .filter(|r| r["buchbar"].as_bool() == Some(true) && r["archiviert"].as_bool() != Some(true) && r["id"].as_str().is_some())
        .collect()
}

pub fn gibt_es_buchbare(paket: &Value) -> bool {
    !buchbare(paket).is_empty()
}

/// Was die DISPOSITION belegt (feste Termine, laufende Vorschläge, Sperren),
/// je Raum, ab dem Vortag von `ab` (Termine über Mitternacht).
async fn plan_belegung(pool: &SqlitePool, g: &Gefunden, raeume: &HashSet<&str>, ab: &str) -> Result<HashMap<String, Vec<Spanne>>, sqlx::Error> {
    // Ein Vorschlag, dessen Termin schon fest geteilt ist, zählt nur einmal.
    let fest = crate::dispo_vorschlag::feste_ids(&g.paket);
    let vorschlaege = sqlx::query_as::<_, (String, String, String, String, String)>(
        "SELECT termin_id, raum_id, datum, von, bis FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ? AND raum_id <> '' AND datum >= ?",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(tage_spaeter(ab, -1).unwrap_or_default())
    .fetch_all(pool)
    .await?;

    let mut je: HashMap<String, Vec<Spanne>> = HashMap::new();
    let mut dazu = |raum: Option<&str>, s: Option<Spanne>| {
        if let (Some(r), Some(s)) = (raum.filter(|r| raeume.contains(r)), s) {
            je.entry(r.to_string()).or_default().push(s);
        }
    };
    for t in liste(&g.paket["termine"]).iter().filter(|t| t["status"].as_str() == Some("fest")) {
        let z = |f: &str| t[f].as_str().unwrap_or("");
        dazu(t["raum_id"].as_str(), termin_spanne(z("datum"), z("von"), z("bis")));
    }
    for s in liste(&g.paket["raumsperren"]) {
        dazu(s["raum_id"].as_str(), sperr_spanne(s));
    }
    for (termin_id, raum_id, datum, von, bis) in &vorschlaege {
        if !fest.contains(termin_id) {
            dazu(Some(raum_id), termin_spanne(datum, von, bis));
        }
    }
    Ok(je)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Belegt {
    pub datum: String,
    pub von: String,
    pub bis: String,
    /// Rufname, wenn jemand den Raum gebucht hat; "" = „belegt“ (ohne Näheres).
    pub rufname: String,
    /// Die eigene Buchung der Person, die hier liest?
    pub eigene: bool,
}

#[derive(Serialize, Debug)]
pub struct RaumOeffentlich {
    pub id: String,
    pub ort: Option<Ort>,
    pub art: String,
    pub belegt: Vec<Belegt>,
}

/// Antwort auf „Welche Räume sind wann frei?“. Die Grenzen kommen mit, damit
/// die Seite sie nicht noch einmal festlegt.
#[derive(Serialize, Debug)]
pub struct Raeume {
    pub format: &'static str,
    pub version: i64,
    pub erster_tag: String,
    pub letzter_tag: String,
    pub von: String,
    pub bis: String,
    pub schritt_min: i64,
    pub dauer_max_min: i64,
    pub offen: i64,
    pub offen_max: i64,
    pub anlaesse: [&'static str; 4],
    pub raeume: Vec<RaumOeffentlich>,
}

/// „Belegt“ aus dem Plan auf Tage und Buchungszeit (8–22 Uhr) zuschneiden.
/// Was nachts läuft, geht niemanden etwas an und stört keine Buchung.
fn tage_schneiden(spannen: Vec<Spanne>, erster: &str) -> Vec<Belegt> {
    let mut raus = Vec::new();
    let spannen = zusammenfassen(spannen);
    for n in 0..=TAGE_VORAUS {
        let Some(datum) = tage_spaeter(erster, n) else { break };
        let Some(tag) = tag_minuten(&datum) else { break };
        for s in &spannen {
            let (a, e) = ((s.0 - tag).max(TAG_VON), (s.1 - tag).min(TAG_BIS));
            if a < e {
                raus.push(Belegt { datum: datum.clone(), von: hhmm(a), bis: hhmm(e), rufname: String::new(), eigene: false });
            }
        }
    }
    raus
}

pub async fn raeume_fuer(pool: &SqlitePool, g: &Gefunden, heute: &str) -> Result<Raeume, sqlx::Error> {
    let letzter = tage_spaeter(heute, TAGE_VORAUS).unwrap_or_default();
    let raeume = buchbare(&g.paket);
    let ids: HashSet<&str> = raeume.iter().filter_map(|r| r["id"].as_str()).collect();
    let mut plan = plan_belegung(pool, g, &ids, heute).await?;
    let buchungen = sqlx::query_as::<_, (String, String, String, String, String)>(
        "SELECT raum_id, datum, von, bis, person_id FROM dispo_buchung
         WHERE konto_id = ? AND plan_id = ? AND zustand = 'gebucht' AND datum >= ? AND datum <= ?",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(heute)
    .bind(&letzter)
    .fetch_all(pool)
    .await?;
    let raus = raeume
        .iter()
        .map(|r| {
            let id = r["id"].as_str().unwrap_or_default();
            let mut belegt = tage_schneiden(plan.remove(id).unwrap_or_default(), heute);
            belegt.extend(buchungen.iter().filter(|b| b.0 == id).map(|(_, datum, von, bis, person)| Belegt {
                datum: datum.clone(),
                von: von.clone(),
                bis: bis.clone(),
                rufname: oe::rufname_von(&g.paket, person),
                eigene: *person == g.person_id,
            }));
            belegt.sort_by(|a, b| (&a.datum, &a.von).cmp(&(&b.datum, &b.von)));
            RaumOeffentlich {
                id: id.to_string(),
                ort: oe::ort_von(&g.paket, Some(id)),
                art: r["art"].as_str().unwrap_or("").to_string(),
                belegt,
            }
        })
        .collect();
    Ok(Raeume {
        format: "dispo-raeume",
        version: 1,
        erster_tag: heute.to_string(),
        letzter_tag: letzter,
        von: hhmm(TAG_VON),
        bis: hhmm(TAG_BIS),
        schritt_min: SCHRITT,
        dauer_max_min: DAUER_MAX,
        offen: offene(pool, g, heute).await?,
        offen_max: OFFEN_MAX,
        anlaesse: ANLAESSE,
        raeume: raus,
    })
}

async fn offene(pool: &SqlitePool, g: &Gefunden, heute: &str) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("SELECT COUNT(*) FROM dispo_buchung WHERE konto_id = ? AND plan_id = ? AND person_id = ? AND zustand = 'gebucht' AND datum >= ?")
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .bind(&g.person_id)
        .bind(heute)
        .fetch_one(pool)
        .await
}

/// Eine EIGENE Buchung auf der Handy-Seite (ab heute, auch abgesagte).
#[derive(Serialize, Debug, PartialEq)]
pub struct EigeneBuchung {
    pub id: String,
    /// None = den Raum gibt es im Plan nicht mehr.
    pub ort: Option<Ort>,
    pub datum: String,
    pub von: String,
    pub bis: String,
    pub anlass: String,
    /// "gebucht" | "abgesagt" (von der Disposition)
    pub zustand: String,
}

pub async fn fuer_person(pool: &SqlitePool, g: &Gefunden, heute: &str) -> Vec<EigeneBuchung> {
    sqlx::query_as::<_, (String, String, String, String, String, String, String)>(
        "SELECT buchung_id, raum_id, datum, von, bis, anlass, zustand FROM dispo_buchung
         WHERE konto_id = ? AND plan_id = ? AND person_id = ? AND datum >= ? ORDER BY datum, von, buchung_id",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&g.person_id)
    .bind(heute)
    .fetch_all(pool)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|(id, raum_id, datum, von, bis, anlass, zustand)| EigeneBuchung { id, ort: oe::ort_von(&g.paket, Some(&raum_id)), datum, von, bis, anlass, zustand })
    .collect()
}

/// Eigene Buchungen fürs Kalender-Abo: wie die Termine auch die letzten 30
/// Tage, aber ohne abgesagte und ohne den Anlass (der wird gar nicht gelesen).
pub async fn fuer_kalender(pool: &SqlitePool, g: &Gefunden, heute: &str) -> Vec<crate::dispo_ics::Gebucht> {
    sqlx::query_as::<_, (String, String, String, String, String, String)>(
        "SELECT buchung_id, raum_id, datum, von, bis, angelegt_am FROM dispo_buchung
         WHERE konto_id = ? AND plan_id = ? AND person_id = ? AND zustand = 'gebucht' AND datum >= ? ORDER BY datum, von, buchung_id",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&g.person_id)
    .bind(tage_spaeter(heute, -oe::TAGE_ZURUECK).unwrap_or_default())
    .fetch_all(pool)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|(id, raum_id, datum, von, bis, angelegt_am)| crate::dispo_ics::Gebucht { id, ort: oe::ort_von(&g.paket, Some(&raum_id)), datum, von, bis, angelegt_am })
    .collect()
}

// ---- Vom Handy: ansehen, buchen, absagen -------------------------------------------------

fn json_antwort(s: StatusCode, wert: &impl Serialize) -> Response {
    let text = serde_json::to_string(wert).unwrap_or_default();
    oe::schuetzen((s, [(header::CONTENT_TYPE, "application/json; charset=utf-8")], text).into_response())
}

/// GET /api/dispo-oeffentlich/raeume – welche Räume sind wann belegt?
/// Öffentlich über Caddy: GET /mitwirken/raeume, Schlüssel in X-Dispo-Link.
pub async fn raeume_lesen(State(st): State<AppState>, headers: HeaderMap) -> Response {
    raeume_antwort(&st, &headers, &oe::heute()).await
}

pub async fn raeume_antwort(st: &AppState, headers: &HeaderMap, heute: &str) -> Response {
    let adresse = oe::adresse_von(headers);
    if oe::gebremst(st, &adresse) {
        return oe::schuetzen(StatusCode::TOO_MANY_REQUESTS.into_response());
    }
    let schluessel = headers.get(oe::SCHLUESSEL_KOPF).and_then(|v| v.to_str().ok()).unwrap_or("");
    let Some(g) = oe::finden(&st.pool, Art::Seite, schluessel, heute).await else {
        oe::fehlversuch_merken(st, &adresse);
        return oe::nicht_gefunden();
    };
    match raeume_fuer(&st.pool, &g, heute).await {
        Ok(r) => json_antwort(StatusCode::OK, &r),
        Err(_) => oe::schuetzen(StatusCode::INTERNAL_SERVER_ERROR.into_response()),
    }
}

/// Was das Handy schickt. deny_unknown_fields: Ein Feld für freien Text gibt
/// es nicht – auch kein überzähliges, das still durchginge.
#[derive(Deserialize, Debug)]
#[serde(tag = "aktion", rename_all = "lowercase", deny_unknown_fields)]
enum Auftrag {
    Buchen { raum_id: String, datum: String, von: String, bis: String, anlass: String },
    Absagen { buchung_id: String },
}

/// "HH:MM" auf einer Viertelstunde innerhalb der Buchungszeit -> Minuten.
fn buchungszeit(s: &str) -> Option<i64> {
    let m = minuten(zeit_lesen(s)??);
    // Genau diese Schreibweise (kein „+8:00“): Sie wird gespeichert und verglichen.
    (hhmm(m) == s && (TAG_VON..=TAG_BIS).contains(&m) && m % SCHRITT == 0).then_some(m)
}

/// POST /api/dispo-oeffentlich/buchung – buchen oder die eigene Buchung absagen.
/// Öffentlich über Caddy: POST /mitwirken/buchung.
///
/// Erst der Link (jeder Fehler bis dahin = dieselbe leere 404), dann:
///   409 {"grund": "belegt" | "zu_viele"} · 410 Raum nicht (mehr) buchbar bzw.
///   Buchung gibt es nicht (mehr) · 413 zu groß · 415 kein JSON ·
///   422 Angaben passen nicht · 429 zu oft · 503 Plan ändert sich gerade dauernd
pub async fn buchung_schreiben(State(st): State<AppState>, headers: HeaderMap, body: Bytes) -> Response {
    buchung_bearbeiten(&st, &headers, &body, &oe::heute()).await
}

pub async fn buchung_bearbeiten(st: &AppState, headers: &HeaderMap, body: &[u8], heute: &str) -> Response {
    let status = |s: StatusCode| oe::schuetzen(s.into_response());
    let adresse = oe::adresse_von(headers);
    if oe::gebremst(st, &adresse) {
        return status(StatusCode::TOO_MANY_REQUESTS);
    }
    let schluessel = headers.get(oe::SCHLUESSEL_KOPF).and_then(|v| v.to_str().ok()).unwrap_or("");
    let Some(g) = oe::finden(&st.pool, Art::Seite, schluessel, heute).await else {
        oe::fehlversuch_merken(st, &adresse);
        return oe::nicht_gefunden();
    };
    let topf = format!("buchung:{}", oe::fingerabdruck(schluessel));
    if oe::zu_oft(st, &topf, SPEICHERN_MAX) {
        return status(StatusCode::TOO_MANY_REQUESTS);
    }
    oe::merken(st, &topf); // jeder Versuch zählt
    if body.len() > BUCHUNG_MAX_BYTES {
        return status(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let json_kopf = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json"));
    if !json_kopf {
        return status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let ergebnis = match serde_json::from_slice::<Auftrag>(body) {
        Err(_) => return status(StatusCode::UNPROCESSABLE_ENTITY),
        Ok(Auftrag::Absagen { buchung_id }) => selbst_absagen(&st.pool, &g, &buchung_id, heute).await,
        Ok(Auftrag::Buchen { raum_id, datum, von, bis, anlass }) => {
            let w = Wunsch { raum_id, datum, von, bis, anlass };
            match buchen_am_aktuellen_plan(&st.pool, g, schluessel, &w, heute).await {
                Ok(None) => return oe::nicht_gefunden(),
                Ok(Some(a)) => Ok(a),
                Err(e) => Err(e),
            }
        }
    };
    match ergebnis {
        Ok(Ausgang::Gebucht(id)) => json_antwort(StatusCode::OK, &json!({ "id": id })),
        Ok(Ausgang::Abgesagt) => json_antwort(StatusCode::OK, &json!({})),
        Ok(Ausgang::Belegt) => json_antwort(StatusCode::CONFLICT, &json!({ "grund": "belegt" })),
        Ok(Ausgang::ZuViele) => json_antwort(StatusCode::CONFLICT, &json!({ "grund": "zu_viele" })),
        Ok(Ausgang::Weg) => status(StatusCode::GONE),
        Ok(Ausgang::PasstNicht) => status(StatusCode::UNPROCESSABLE_ENTITY),
        Ok(Ausgang::Veraltet) => status(StatusCode::SERVICE_UNAVAILABLE),
        Err(_) => status(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

#[derive(Clone, Debug)]
pub struct Wunsch {
    pub raum_id: String,
    pub datum: String,
    pub von: String,
    pub bis: String,
    pub anlass: String,
}

#[derive(Debug, PartialEq)]
pub enum Ausgang {
    Gebucht(String),
    Abgesagt,
    Belegt,
    ZuViele,
    /// Raum nicht (mehr) buchbar, Buchung nicht (mehr) da, Plan gerade zurückgezogen.
    Weg,
    PasstNicht,
    /// Der Plan wurde neu geteilt, während geprüft wurde. Nichts eingetragen.
    Veraltet,
}

/// Darf an diesem Tag gebucht werden (heute bis in acht Wochen)?
/// Nur auf den TAG geprüft: „heute“ ist auf dem Server UTC, eine Uhrzeit ließe
/// sich hier nicht sicher vergleichen. Vergangene Stunden von heute bietet die
/// Seite nicht an; schaden würde so eine Buchung niemandem.
fn tag_ok(datum: &str, heute: &str) -> bool {
    let sauber = datum_lesen(datum).map(datum_text).is_some_and(|d| d == datum);
    sauber && datum >= heute && tage_spaeter(heute, TAGE_VORAUS).is_some_and(|l| datum <= l.as_str())
}

/// So oft wird neu geprüft, wenn der Plan dazwischen neu geteilt wurde. Mehr als
/// einmal kommt praktisch nie vor; die Grenze verhindert nur eine Endlosschleife.
const VERSUCHE_MAX: usize = 5;

/// Buchen; wurde der Plan währenddessen neu geteilt, mit dem neuen Plan noch
/// einmal von vorn. WARUM (Labor-Befund R-01): Sonst würde gegen einen Plan
/// geprüft, der nicht mehr gilt. Wer gerade entfernt wurde, hinterließe eine
/// Buchung, die das Aufräumen (nach_teilen) schon verpasst hat – und ein gerade
/// geteilter Termin oder ein weggenommenes Häkchen würde übersehen.
/// -> None: Der Link gilt inzwischen nicht mehr (Antwort: die übliche 404).
async fn buchen_am_aktuellen_plan(pool: &SqlitePool, mut g: Gefunden, schluessel: &str, w: &Wunsch, heute: &str) -> Result<Option<Ausgang>, sqlx::Error> {
    for _ in 0..VERSUCHE_MAX {
        match buchen(pool, &g, w, heute).await? {
            Ausgang::Veraltet => match oe::finden(pool, Art::Seite, schluessel, heute).await {
                Some(neu) => g = neu,
                None => return Ok(None),
            },
            a => return Ok(Some(a)),
        }
    }
    Ok(Some(Ausgang::Veraltet))
}

/// Ein Versuch, geprüft gegen genau das Paket in `g`.
async fn buchen(pool: &SqlitePool, g: &Gefunden, w: &Wunsch, heute: &str) -> Result<Ausgang, sqlx::Error> {
    let (Some(von), Some(bis), Some(tag)) = (buchungszeit(&w.von), buchungszeit(&w.bis), tag_minuten(&w.datum)) else {
        return Ok(Ausgang::PasstNicht);
    };
    if von >= bis || bis - von > DAUER_MAX || !tag_ok(&w.datum, heute) || !ANLAESSE.contains(&w.anlass.as_str()) {
        return Ok(Ausgang::PasstNicht);
    }
    if !buchbare(&g.paket).iter().any(|r| r["id"].as_str() == Some(&w.raum_id)) {
        return Ok(Ausgang::Weg);
    }
    alte_aufraeumen(pool, heute).await?;
    // Schon genau so gebucht (Antwort ging im Funkloch verloren, zweimal
    // getippt): dieselbe Buchung zurückgeben statt „belegt“ durch sich selbst.
    let schon: Option<String> = sqlx::query_scalar(
        "SELECT buchung_id FROM dispo_buchung WHERE konto_id = ? AND plan_id = ? AND person_id = ? AND raum_id = ?
           AND datum = ? AND von = ? AND bis = ? AND zustand = 'gebucht'",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&g.person_id)
    .bind(&w.raum_id)
    .bind(&w.datum)
    .bind(&w.von)
    .bind(&w.bis)
    .fetch_optional(pool)
    .await?;
    if let Some(id) = schon {
        return Ok(Ausgang::Gebucht(id));
    }
    let raum = HashSet::from([w.raum_id.as_str()]);
    let plan = plan_belegung(pool, g, &raum, &w.datum).await?;
    if plan.values().flatten().any(|s| ueberschneidet(*s, (tag + von, tag + bis))) {
        return Ok(Ausgang::Belegt);
    }
    // Prüfen und Eintragen in EINER Anweisung. WARUM: Buchen zwei gleichzeitig,
    // darf nur die erste durchkommen – zwischen „nachsehen“ und „eintragen“
    // darf nichts passen. SQLite führt eine Anweisung ganz oder gar nicht aus
    // und lässt immer nur eine schreiben. Auch die Version des Plans gehört
    // hinein (R-01): Geprüft wurde oben gegen g.paket, also muss genau dieses
    // Paket noch gelten. Wird erst danach neu geteilt, räumt nach_teilen auf.
    let id: Option<String> = sqlx::query_scalar(
        "INSERT INTO dispo_buchung (konto_id, plan_id, buchung_id, raum_id, datum, von, bis, person_id, anlass)
         SELECT ?1, ?2, lower(hex(randomblob(16))), ?3, ?4, ?5, ?6, ?7, ?8
         WHERE EXISTS (SELECT 1 FROM dispo_plan WHERE konto_id = ?1 AND plan_id = ?2 AND version = ?11)
           AND NOT EXISTS (SELECT 1 FROM dispo_buchung WHERE konto_id = ?1 AND plan_id = ?2 AND raum_id = ?3
                             AND datum = ?4 AND zustand = 'gebucht' AND von < ?6 AND bis > ?5)
           AND (SELECT COUNT(*) FROM dispo_buchung WHERE konto_id = ?1 AND plan_id = ?2 AND person_id = ?7
                             AND zustand = 'gebucht' AND datum >= ?9) < ?10
         RETURNING buchung_id",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&w.raum_id)
    .bind(&w.datum)
    .bind(&w.von)
    .bind(&w.bis)
    .bind(&g.person_id)
    .bind(&w.anlass)
    .bind(heute)
    .bind(OFFEN_MAX)
    .bind(g.version)
    .fetch_optional(pool)
    .await?;
    if let Some(id) = id {
        return Ok(Ausgang::Gebucht(id));
    }
    // Nicht eingetragen – warum?
    let version: Option<i64> = sqlx::query_scalar("SELECT version FROM dispo_plan WHERE konto_id = ? AND plan_id = ?")
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .fetch_optional(pool)
        .await?;
    match version {
        None => return Ok(Ausgang::Weg),
        Some(v) if v != g.version => return Ok(Ausgang::Veraltet),
        _ => {}
    }
    Ok(if offene(pool, g, heute).await? >= OFFEN_MAX { Ausgang::ZuViele } else { Ausgang::Belegt })
}

/// Eigene, kommende Buchung absagen: Sie wird gelöscht, der Raum ist wieder frei.
async fn selbst_absagen(pool: &SqlitePool, g: &Gefunden, buchung_id: &str, heute: &str) -> Result<Ausgang, sqlx::Error> {
    let n = sqlx::query(
        "DELETE FROM dispo_buchung WHERE konto_id = ? AND plan_id = ? AND buchung_id = ? AND person_id = ? AND zustand = 'gebucht' AND datum >= ?",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(buchung_id)
    .bind(&g.person_id)
    .bind(heute)
    .execute(pool)
    .await?
    .rows_affected();
    Ok(if n > 0 { Ausgang::Abgesagt } else { Ausgang::Weg })
}

// ---- Für Dispo (mTLS): abholen (über /meldungen) und absagen -----------------------------

#[derive(Serialize, Debug, PartialEq)]
pub struct BuchungAus {
    pub buchung_id: String,
    pub raum_id: String,
    pub datum: String,
    pub von: String,
    pub bis: String,
    pub person_id: String,
    pub anlass: String,
    /// "gebucht" | "abgesagt"
    pub zustand: String,
    /// UTC, "JJJJ-MM-TT HH:MM:SS"
    pub angelegt_am: String,
}

pub async fn fuer_dispo(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<Vec<BuchungAus>, sqlx::Error> {
    let zeilen = sqlx::query_as::<_, (String, String, String, String, String, String, String, String, String)>(
        "SELECT buchung_id, raum_id, datum, von, bis, person_id, anlass, zustand, angelegt_am FROM dispo_buchung
         WHERE konto_id = ? AND plan_id = ? ORDER BY datum, von, buchung_id",
    )
    .bind(konto_id)
    .bind(plan_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(|(buchung_id, raum_id, datum, von, bis, person_id, anlass, zustand, angelegt_am)| BuchungAus {
            buchung_id,
            raum_id,
            datum,
            von,
            bis,
            person_id,
            anlass,
            zustand,
            angelegt_am,
        })
        .collect())
}

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct BuchungenAbsagen {
    pub absagen: Vec<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Ergebnis {
    pub buchung_id: String,
    /// "ok" | "fehlt" (inzwischen von der Person abgesagt oder unbekannt)
    pub ergebnis: &'static str,
}

#[derive(Serialize, Debug)]
pub struct AbsagenAntwort {
    pub ergebnisse: Vec<Ergebnis>,
}

/// POST /api/dispo/:plan_id/buchungen – die Disposition sagt Buchungen ab.
pub async fn buchungen_absagen(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(plan_id): Path<String>,
    body: Bytes,
) -> Result<Json<AbsagenAntwort>, StatusCode> {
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
    let body: BuchungenAbsagen = serde_json::from_slice(&body).map_err(|_| StatusCode::UNPROCESSABLE_ENTITY)?;
    if body.absagen.len() > ABSAGEN_MAX {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    if !crate::dispo::plan_geteilt(&st.pool, konto_id, &plan_id).await.map_err(fehler500)? {
        return Err(StatusCode::NOT_FOUND);
    }
    let heute = oe::heute();
    let mut ergebnisse = Vec::new();
    for id in &body.absagen {
        let ok = absagen(&st.pool, konto_id, &plan_id, id, &heute).await.map_err(fehler500)?;
        ergebnisse.push(Ergebnis { buchung_id: id.chars().take(64).collect(), ergebnis: if ok { "ok" } else { "fehlt" } });
    }
    Ok(Json(AbsagenAntwort { ergebnisse }))
}

/// Auf „abgesagt“ setzen. false = gibt es nicht. Nochmal absagen schadet nicht
/// und meldet sich beim Handy kein zweites Mal.
async fn absagen(pool: &SqlitePool, konto_id: i64, plan_id: &str, buchung_id: &str, heute: &str) -> Result<bool, sqlx::Error> {
    let neu: Option<(String, String)> = sqlx::query_as(
        "UPDATE dispo_buchung SET zustand = 'abgesagt'
         WHERE konto_id = ? AND plan_id = ? AND buchung_id = ? AND zustand = 'gebucht' RETURNING person_id, datum",
    )
    .bind(konto_id)
    .bind(plan_id)
    .bind(buchung_id)
    .fetch_optional(pool)
    .await?;
    if let Some((person_id, datum)) = neu {
        // Meldung aufs Handy vormerken – nur die Art, ohne Raum und Uhrzeit. Fehler: egal.
        if datum.as_str() >= heute {
            if let Ok(mut v) = pool.acquire().await {
                let _ = crate::dispo_push::vormerken(&mut v, konto_id, plan_id, &person_id, &["buchung_abgesagt"]).await;
            }
        }
        return Ok(true);
    }
    let da: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_buchung WHERE konto_id = ? AND plan_id = ? AND buchung_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .bind(buchung_id)
        .fetch_optional(pool)
        .await?;
    Ok(da.is_some())
}

// ---- Aufräumen --------------------------------------------------------------------------

/// Plan zurückgezogen: alle Buchungen weg (dispo.rs).
pub async fn plan_loeschen(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM dispo_buchung WHERE konto_id = ? AND plan_id = ?").bind(konto_id).bind(plan_id).execute(pool).await?;
    Ok(())
}

/// Neues Plan-Paket geteilt (dispo.rs): Buchungen von Personen, die nicht mehr
/// im Plan stehen oder archiviert sind, fallen weg. Gibt es einen RAUM nicht
/// mehr, sind seine kommenden Buchungen abgesagt – die Person soll es erfahren.
pub async fn nach_teilen(pool: &SqlitePool, konto_id: i64, plan_id: &str, paket: &Value, heute: &str) -> Result<(), sqlx::Error> {
    alte_aufraeumen(pool, heute).await?;
    let raeume: HashSet<&str> = liste(&paket["spielstaetten"]).iter().flat_map(|s| liste(&s["raeume"])).filter_map(|r| r["id"].as_str()).collect();
    for b in fuer_dispo(pool, konto_id, plan_id).await? {
        if !oe::person_im_plan(paket, &b.person_id) {
            sqlx::query("DELETE FROM dispo_buchung WHERE konto_id = ? AND plan_id = ? AND buchung_id = ?")
                .bind(konto_id)
                .bind(plan_id)
                .bind(&b.buchung_id)
                .execute(pool)
                .await?;
        } else if b.zustand == "gebucht" && b.datum.as_str() >= heute && !raeume.contains(b.raum_id.as_str()) {
            absagen(pool, konto_id, plan_id, &b.buchung_id, heute).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::{kopf, zwei_teams};
    use axum::body::to_bytes;

    const HEUTE: &str = "2027-01-04"; // ein Montag
    const LEA: &str = "AAAAAAAAAAAAAAAAAAAAAA";
    const MAX: &str = "CCCCCCCCCCCCCCCCCCCCCC";

    fn termin(id: &str, raum: &str, datum: &str, von: &str, bis: &str) -> Value {
        json!({"id": id, "art": "probe", "titel": "GEHEIMER-TITEL", "hinweis": "GEHEIMER-HINWEIS", "datum": datum, "von": von, "bis": bis, "status": "fest", "raum_id": raum, "personen": ["mia"]})
    }

    /// sz = Sitzungszimmer (buchbar), pb = Probebühne (buchbar), gb = Große
    /// Bühne (nicht freigegeben), alt = buchbar, aber archiviert.
    fn paket() -> Value {
        let r = |id: &str, name: &str, buchbar: bool, archiviert: bool| json!({"id": id, "name": name, "art": "besprechung", "buchbar": buchbar, "kapazitaet": 10, "merkmale": [], "archiviert": archiviert});
        json!({
            "format": "dispo-stufe3", "version": 2, "name": "Freie Bühne",
            "personen": [
                {"id": "lea", "rufname": "Lea", "abteilungen": [], "archiviert": false},
                {"id": "max", "rufname": "Max", "abteilungen": [], "archiviert": false},
                {"id": "mia", "rufname": "Mia", "abteilungen": [], "archiviert": false}
            ],
            "spielstaetten": [
                {"id": "s1", "name": "Haupthaus", "adresse": "Theaterplatz 1", "archiviert": false,
                 "raeume": [r("sz", "Sitzungszimmer", true, false), r("pb", "Probebühne", true, false), r("gb", "Große Bühne", false, false), r("alt", "Alter Saal", true, true)]},
                {"id": "s2", "name": "Altes Haus", "adresse": "", "archiviert": true, "raeume": [r("zu", "Keller", true, false)]}
            ],
            "produktionen": [],
            "termine": [
                termin("t1", "sz", "2027-01-05", "10:00", "12:00"),
                termin("t2", "gb", "2027-01-05", "14:00", "16:00"),
                termin("t3", "pb", "2027-01-05", "21:00", "09:30")
            ],
            "raumsperren": [
                {"id": "rs1", "raum_id": "pb", "von_datum": "2027-01-11", "bis_datum": "2027-01-12", "ganztags": true, "von": "", "bis": ""},
                {"id": "rs2", "raum_id": "pb", "von_datum": "2027-01-13", "bis_datum": "2027-01-14", "ganztags": false, "von": "18:00", "bis": "10:00"}
            ]
        })
    }

    async fn plan_setzen(pool: &SqlitePool, p: &Value) {
        sqlx::query("INSERT OR REPLACE INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am) VALUES (1, 'plan-a', ?, 1, '2027-01-04 10:00:00')")
            .bind(p.to_string())
            .execute(pool)
            .await
            .unwrap();
    }

    async fn links_setzen(pool: &SqlitePool) {
        for (id, person, s) in [("wl-1", "lea", LEA), ("wl-2", "max", MAX)] {
            sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (1, ?1, 'plan-a', ?2, ?3, ?1 || '-k', '2027-07-31')")
                .bind(id)
                .bind(person)
                .bind(oe::fingerabdruck(s))
                .execute(pool)
                .await
                .unwrap();
        }
    }

    async fn bereit() -> AppState {
        let st = zwei_teams().await;
        plan_setzen(&st.pool, &paket()).await;
        links_setzen(&st.pool).await;
        st
    }

    async fn vorschlag(st: &AppState, termin_id: &str, raum: &str, datum: &str, von: &str, bis: &str) {
        sqlx::query("INSERT INTO dispo_vorschlag (konto_id, plan_id, vorschlag_id, termin_id, art, titel, datum, von, bis, raum_id, frist, personen_json) VALUES (1, 'plan-a', 'v-' || ?1, ?1, 'probe', 'GEHEIMER-VORSCHLAG', ?3, ?4, ?5, ?2, '2027-01-04', '[\"mia\"]')")
            .bind(termin_id)
            .bind(raum)
            .bind(datum)
            .bind(von)
            .bind(bis)
            .execute(&st.pool)
            .await
            .unwrap();
    }

    fn kopf_mit(s: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(oe::SCHLUESSEL_KOPF, s.parse().unwrap());
        h.insert("x-real-ip", "203.0.113.9".parse().unwrap());
        h.insert(header::CONTENT_TYPE, "application/json".parse().unwrap());
        h
    }

    async fn lesen(r: Response) -> (StatusCode, Value, String) {
        let s = r.status();
        assert_eq!(r.headers()[header::CACHE_CONTROL], "no-store");
        let b = to_bytes(r.into_body(), 1 << 22).await.unwrap();
        (s, serde_json::from_slice(&b).unwrap_or(Value::Null), String::from_utf8_lossy(&b).to_string())
    }

    fn auftrag(raum: &str, datum: &str, von: &str, bis: &str) -> Value {
        json!({"aktion": "buchen", "raum_id": raum, "datum": datum, "von": von, "bis": bis, "anlass": "vorsprechen"})
    }

    async fn senden(st: &AppState, s: &str, body: &Value) -> (StatusCode, Value) {
        st.fehlversuche.lock().unwrap().clear(); // die Bremse hat einen eigenen Test
        let (s, v, _) = lesen(buchung_bearbeiten(st, &kopf_mit(s), body.to_string().as_bytes(), HEUTE).await).await;
        (s, v)
    }

    async fn raeume(st: &AppState, s: &str) -> (Value, String) {
        let (status, v, text) = lesen(raeume_antwort(st, &kopf_mit(s), HEUTE).await).await;
        assert_eq!(status, StatusCode::OK);
        (v, text)
    }

    #[tokio::test]
    async fn kalender_abo_zeigt_nur_die_eigenen_gueltigen_buchungen() {
        let st = bereit().await;
        for (wer, von, bis) in [(LEA, "14:00", "15:00"), (LEA, "16:00", "17:00"), (MAX, "18:00", "19:00")] {
            assert_eq!(senden(&st, wer, &auftrag("sz", "2027-01-05", von, bis)).await.0, StatusCode::OK);
        }
        sqlx::query("UPDATE dispo_buchung SET zustand = 'abgesagt' WHERE von = '16:00'").execute(&st.pool).await.unwrap();
        // Kalender-Schlüssel eintragen (links_setzen legt nur Platzhalter an).
        let (lea_kal, max_kal) = ("LLLLLLLLLLLLLLLLLLLLLL", "KKKKKKKKKKKKKKKKKKKKKK");
        for (id, k) in [("wl-1", lea_kal), ("wl-2", max_kal)] {
            sqlx::query("UPDATE dispo_link SET kalender_hash = ? WHERE link_id = ?").bind(oe::fingerabdruck(k)).bind(id).execute(&st.pool).await.unwrap();
        }
        async fn ics(st: &AppState, k: &str, heute: &str) -> String {
            let r = oe::kalender_antwort(st, &HeaderMap::new(), &format!("{k}.ics"), heute).await;
            String::from_utf8(to_bytes(r.into_body(), 1 << 20).await.unwrap().to_vec()).unwrap()
        }
        let lea = ics(&st, lea_kal, HEUTE).await;
        assert_eq!(lea.matches("SUMMARY:Raum gebucht: Sitzungszimmer\r\n").count(), 1, "{lea}");
        assert!(lea.contains("DTSTART;TZID=Europe/Berlin:20270105T140000\r\n"));
        assert!(!lea.contains("T160000"), "von der Disposition abgesagt");
        assert!(!lea.contains("T180000") && !lea.contains("Max"), "Buchung von Max");
        assert!(!lea.to_lowercase().contains("vorsprechen"), "nie der Anlass");
        let max = ics(&st, max_kal, HEUTE).await;
        assert!(max.contains("T180000") && !max.contains("T140000"));
        // Bleibt wie ein Termin noch 30 Tage stehen.
        assert!(ics(&st, lea_kal, "2027-02-04").await.contains("T140000"));
        assert!(!ics(&st, lea_kal, "2027-02-05").await.contains("T140000"));
    }

    /// "05. 10:00-12:00 Rufname" je Eintrag eines Raums.
    fn belegt(v: &Value, raum: &str) -> Vec<String> {
        let r = v["raeume"].as_array().unwrap().iter().find(|r| r["id"] == raum).unwrap();
        let t = |x: &Value| x.as_str().unwrap().to_string();
        r["belegt"].as_array().unwrap().iter().map(|b| format!("{} {}-{} {}", &t(&b["datum"])[5..], t(&b["von"]), t(&b["bis"]), t(&b["rufname"])).trim().to_string()).collect()
    }

    async fn anzahl(st: &AppState) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM dispo_buchung").fetch_one(&st.pool).await.unwrap()
    }

    #[test]
    fn spannen() {
        assert_eq!(buchungszeit("08:00"), Some(480));
        assert_eq!(buchungszeit("22:00"), Some(1320));
        for x in ["07:45", "22:15", "10:05", "+8:00", "8:00", "", "10:00 ", "24:00"] {
            assert_eq!(buchungszeit(x), None, "{x}");
        }
        assert_eq!(zusammenfassen(vec![(5, 7), (1, 3), (3, 4), (6, 9)]), [(1, 4), (5, 9)]);
        assert!(!ueberschneidet((1, 3), (3, 5)), "direkt hintereinander ist frei");
        let t = tag_minuten("2027-01-05").unwrap();
        assert_eq!(termin_spanne("2027-01-05", "20:00", "00:30"), Some((t + 1200, t + 1470)));
        assert_eq!(termin_spanne("2027-01-05", "", ""), Some((t, t + 1440)), "ohne Uhrzeit: ganzer Tag");
        assert_eq!(termin_spanne("2027-01-05", "20:00", ""), Some((t + 1200, t + 1440)));
        assert_eq!(termin_spanne("kaputt", "20:00", "21:00"), None);
        // Sperre, die rückwärts läuft oder keine Zeiten hat: zählt nicht, kein Absturz.
        assert_eq!(sperr_spanne(&json!({"von_datum": "2027-01-06", "bis_datum": "2027-01-05", "ganztags": true})), None);
        assert_eq!(sperr_spanne(&json!({"von_datum": "2027-01-06", "bis_datum": "2027-01-06", "ganztags": false, "von": "", "bis": ""})), None);
        assert_eq!(sperr_spanne(&json!({})), None);
    }

    #[tokio::test]
    async fn belegung_aus_allen_vier_quellen() {
        let st = bereit().await;
        vorschlag(&st, "v1", "sz", "2027-01-05", "11:00", "13:00").await;
        vorschlag(&st, "t1", "sz", "2027-01-06", "08:00", "20:00").await; // Termin t1 ist schon fest
        vorschlag(&st, "v2", "sz", "2027-01-07", "", "").await; // ohne Uhrzeit
        assert_eq!(senden(&st, MAX, &auftrag("sz", "2027-01-05", "15:00", "16:30")).await.0, StatusCode::OK);
        let (v, text) = raeume(&st, LEA).await;
        // Nur freigegebene, nicht archivierte Räume in nicht archivierten Häusern.
        let ids: Vec<&str> = v["raeume"].as_array().unwrap().iter().map(|r| r["id"].as_str().unwrap()).collect();
        assert_eq!(ids, ["sz", "pb"]);
        // Termin und Vorschlag überlappen: EIN „belegt“. Buchung mit Rufnamen.
        assert_eq!(belegt(&v, "sz"), ["01-05 10:00-13:00", "01-05 15:00-16:30 Max", "01-07 08:00-22:00"]);
        // Über Mitternacht (21:00–09:30), ganztägige Sperre, Sperre mit Uhrzeiten – auf 8–22 Uhr geschnitten.
        assert_eq!(
            belegt(&v, "pb"),
            ["01-05 21:00-22:00", "01-06 08:00-09:30", "01-11 08:00-22:00", "01-12 08:00-22:00", "01-13 18:00-22:00", "01-14 08:00-10:00"]
        );
        // Nichts Näheres: kein Titel, keine Kennungen, kein Anlass, nicht, was dahintersteckt.
        for g in ["GEHEIM", "\"anlass\"", "\"max\"", "\"mia\"", "\"t1\"", "\"v1\"", "\"rs1\"", "person", "sperre", "kapazitaet", "Große Bühne", "Keller"] {
            assert!(!text.contains(g), "{g}: {text}");
        }
        assert_eq!((v["offen"].as_i64(), v["offen_max"].as_i64()), (Some(0), Some(3)));
        assert_eq!((v["erster_tag"].as_str(), v["letzter_tag"].as_str()), (Some("2027-01-04"), Some("2027-03-01")));
        assert_eq!(v["raeume"][0]["ort"]["raum"], "Sitzungszimmer");
        // Max sieht dieselbe Buchung als seine eigene.
        let (v, _) = raeume(&st, MAX).await;
        assert_eq!(v["raeume"][0]["belegt"][1]["eigene"], true);
        assert_eq!(v["offen"], 1);
    }

    #[tokio::test]
    async fn anlass_sieht_nur_die_person_und_die_disposition() {
        let st = bereit().await;
        senden(&st, LEA, &auftrag("sz", "2027-01-05", "15:00", "16:00")).await;
        let seite = |s: &'static str| {
            let st = st.clone();
            async move { lesen(oe::seite_antwort(&st, &kopf_mit(s), HEUTE).await).await }
        };
        let (_, v, _) = seite(LEA).await;
        let b = &v["buchungen"][0];
        assert_eq!((b["anlass"].as_str(), b["zustand"].as_str(), b["ort"]["raum"].as_str()), (Some("vorsprechen"), Some("gebucht"), Some("Sitzungszimmer")));
        assert_eq!(v["raum_buchen"], true);
        let (_, v, text) = seite(MAX).await;
        assert!(v["buchungen"].as_array().unwrap().is_empty() && !text.contains("vorsprechen") && !text.contains("\"Lea\""), "{text}");
        // In der Belegung steht „vorsprechen“ nur in der festen Auswahl-Liste.
        let (_, text) = raeume(&st, MAX).await;
        assert_eq!(text.matches("vorsprechen").count(), 1);
        // Dispo bekommt alles, ein fremdes Team nichts.
        let m = crate::dispo_anfrage::meldungen(&st.pool, 1, "plan-a").await.unwrap();
        assert_eq!((m.buchungen[0].person_id.as_str(), m.buchungen[0].anlass.as_str(), m.buchungen[0].raum_id.as_str()), ("lea", "vorsprechen", "sz"));
        assert!(crate::dispo_anfrage::meldungen(&st.pool, 2, "plan-a").await.unwrap().buchungen.is_empty());
    }

    #[tokio::test]
    async fn belegte_zeiten_lassen_sich_nicht_buchen() {
        let st = bereit().await;
        vorschlag(&st, "v1", "sz", "2027-01-07", "10:00", "12:00").await;
        senden(&st, MAX, &auftrag("sz", "2027-01-08", "10:00", "12:00")).await;
        let nein = [
            ("sz", "2027-01-05", "11:45", "12:30"), // fester Termin
            ("sz", "2027-01-05", "09:00", "13:00"), // umschließt ihn
            ("pb", "2027-01-06", "09:00", "10:00"), // Termin vom Vorabend
            ("sz", "2027-01-07", "09:00", "10:15"), // Vorschlag
            ("pb", "2027-01-12", "10:00", "11:00"), // Sperre ganztägig
            ("pb", "2027-01-14", "09:45", "10:45"), // Sperre mit Uhrzeiten
            ("sz", "2027-01-08", "11:45", "12:15"), // andere Buchung
        ];
        for (r, d, v, b) in nein {
            let (s, w) = senden(&st, LEA, &auftrag(r, d, v, b)).await;
            assert_eq!((s, w["grund"].as_str()), (StatusCode::CONFLICT, Some("belegt")), "{r} {d} {v}");
        }
        assert_eq!(anzahl(&st).await, 1);
        // Direkt davor und danach geht.
        for (r, d, v, b) in [("sz", "2027-01-05", "12:00", "13:00"), ("pb", "2027-01-06", "09:30", "10:00"), ("sz", "2027-01-08", "08:00", "10:00")] {
            assert_eq!(senden(&st, LEA, &auftrag(r, d, v, b)).await.0, StatusCode::OK, "{r} {d} {v}");
        }
    }

    #[tokio::test]
    async fn grenzen_und_kaputte_angaben() {
        let st = bereit().await;
        let passt_nicht = [
            auftrag("sz", "2027-01-05", "07:45", "09:00"),
            auftrag("sz", "2027-01-05", "20:00", "22:15"),
            auftrag("sz", "2027-01-05", "13:10", "14:00"),
            auftrag("sz", "2027-01-05", "14:00", "14:00"),
            auftrag("sz", "2027-01-05", "16:00", "15:00"),
            auftrag("sz", "2027-01-05", "13:00", "17:15"), // mehr als vier Stunden
            auftrag("sz", "2027-01-03", "13:00", "14:00"), // gestern
            auftrag("sz", "2027-03-02", "13:00", "14:00"), // nach acht Wochen
            auftrag("sz", "2027-02-30", "13:00", "14:00"),
            auftrag("sz", "", "13:00", "14:00"),
            json!({"aktion": "buchen", "raum_id": "sz", "datum": "2027-01-05", "von": "13:00", "bis": "14:00", "anlass": "Geburtstag von Kim"}),
            json!({"aktion": "buchen", "raum_id": "sz", "datum": "2027-01-05", "von": "13:00", "bis": "14:00"}),
            json!({"aktion": "buchen", "raum_id": "sz", "datum": "2027-01-05", "von": "13:00", "bis": "14:00", "anlass": "sonstiges", "notiz": "FREITEXT"}),
            json!({"aktion": "absagen", "buchung_id": "x", "grund": "FREITEXT"}),
            json!({"aktion": "loeschen"}),
            json!({}),
        ];
        for a in &passt_nicht {
            assert_eq!(senden(&st, LEA, a).await.0, StatusCode::UNPROCESSABLE_ENTITY, "{a}");
        }
        // Raum nicht freigegeben, archiviert, im archivierten Haus, erfunden.
        for r in ["gb", "alt", "zu", "gibts-nicht"] {
            assert_eq!(senden(&st, LEA, &auftrag(r, "2027-01-20", "13:00", "14:00")).await.0, StatusCode::GONE, "{r}");
        }
        assert_eq!(anzahl(&st).await, 0);
        // Genau an den Grenzen geht es.
        for (d, v, b) in [("2027-01-04", "08:00", "12:00"), ("2027-03-01", "18:00", "22:00")] {
            assert_eq!(senden(&st, LEA, &auftrag("sz", d, v, b)).await.0, StatusCode::OK, "{d}");
        }
        // Kopf und Größe
        let mut h = kopf_mit(LEA);
        assert_eq!(buchung_bearbeiten(&st, &h, &vec![b' '; BUCHUNG_MAX_BYTES + 1], HEUTE).await.status(), StatusCode::PAYLOAD_TOO_LARGE);
        h.insert(header::CONTENT_TYPE, "text/plain".parse().unwrap());
        assert_eq!(buchung_bearbeiten(&st, &h, b"{}", HEUTE).await.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }

    #[tokio::test]
    async fn hoechstens_drei_offene_und_doppelt_getippt() {
        let st = bereit().await;
        let a = auftrag("sz", "2027-01-18", "10:00", "11:00");
        let (_, eins) = senden(&st, LEA, &a).await;
        let id = eins["id"].as_str().unwrap().to_string();
        assert_eq!(id.len(), 32);
        // Nochmal genau dasselbe: dieselbe Buchung, kein „belegt“ durch sich selbst.
        assert_eq!(senden(&st, LEA, &a).await, (StatusCode::OK, eins));
        assert_eq!(anzahl(&st).await, 1);
        for d in ["2027-01-19", "2027-01-20"] {
            assert_eq!(senden(&st, LEA, &auftrag("sz", d, "10:00", "11:00")).await.0, StatusCode::OK);
        }
        let (s, v) = senden(&st, LEA, &auftrag("sz", "2027-01-21", "10:00", "11:00")).await;
        assert_eq!((s, v["grund"].as_str()), (StatusCode::CONFLICT, Some("zu_viele")));
        // Max darf noch; Lea nach einer Absage wieder.
        assert_eq!(senden(&st, MAX, &auftrag("sz", "2027-01-21", "10:00", "11:00")).await.0, StatusCode::OK);
        assert_eq!(senden(&st, LEA, &json!({"aktion": "absagen", "buchung_id": id})).await.0, StatusCode::OK);
        assert_eq!(senden(&st, LEA, &auftrag("sz", "2027-01-22", "10:00", "11:00")).await.0, StatusCode::OK);
    }

    #[tokio::test]
    async fn absagen_nur_die_eigene_und_nur_kommende() {
        let st = bereit().await;
        let (_, v) = senden(&st, LEA, &auftrag("sz", "2027-01-05", "15:00", "16:00")).await;
        let weg = json!({"aktion": "absagen", "buchung_id": v["id"]});
        assert_eq!(senden(&st, MAX, &weg).await.0, StatusCode::GONE, "fremde Buchung");
        // Am Tag danach nicht mehr.
        assert_eq!(buchung_bearbeiten(&st, &kopf_mit(LEA), weg.to_string().as_bytes(), "2027-01-06").await.status(), StatusCode::GONE);
        assert_eq!(anzahl(&st).await, 1);
        assert_eq!(senden(&st, LEA, &weg).await.0, StatusCode::OK);
        assert_eq!(senden(&st, LEA, &weg).await.0, StatusCode::GONE, "schon weg");
        assert_eq!(senden(&st, MAX, &auftrag("sz", "2027-01-05", "15:00", "16:00")).await.0, StatusCode::OK, "wieder frei");
    }

    #[tokio::test]
    async fn disposition_sagt_ab() {
        let st = bereit().await;
        let heute = oe::heute();
        let spaeter = tage_spaeter(&heute, 10).unwrap();
        // (buchungen_absagen nimmt das echte Heute – die Buchung liegt darum in der Zukunft.)
        let g = oe::finden(&st.pool, Art::Seite, LEA, HEUTE).await.unwrap();
        let w = Wunsch { raum_id: "sz".into(), datum: spaeter.clone(), von: "15:00".into(), bis: "16:00".into(), anlass: "sonstiges".into() };
        let Ausgang::Gebucht(id) = buchen(&st.pool, &g, &w, &heute).await.unwrap() else { panic!() };
        sqlx::query("INSERT INTO dispo_push (konto_id, link_id, plan_id, person_id, adresse, p256dh, auth) VALUES (1, 'wl-1', 'plan-a', 'lea', 'https://fcm.googleapis.com/x', 'p', 'a')")
            .execute(&st.pool)
            .await
            .unwrap();
        let rufen = |k: &'static [u8], plan: &'static str, ids: Value| {
            let st = st.clone();
            async move {
                st.schreib.lock().unwrap().clear();
                buchungen_absagen(State(st.clone()), kopf(k), Path(plan.into()), ids.to_string().into()).await
            }
        };
        // Fremdes Team, erfundener Plan, ohne Ausweis, unbekanntes Feld.
        assert_eq!(rufen(b"team-2", "plan-a", json!({"absagen": [id]})).await.unwrap_err(), StatusCode::NOT_FOUND);
        assert_eq!(rufen(b"team-1", "plan-x", json!({"absagen": [id]})).await.unwrap_err(), StatusCode::NOT_FOUND);
        assert!(buchungen_absagen(State(st.clone()), HeaderMap::new(), Path("plan-a".into()), "{}".into()).await.is_err());
        assert_eq!(rufen(b"team-1", "plan-a", json!({"absagen": [id], "grund": "x"})).await.unwrap_err(), StatusCode::UNPROCESSABLE_ENTITY);
        let arten = || async { sqlx::query_scalar::<_, String>("SELECT arten FROM dispo_push_stand").fetch_optional(&st.pool).await.unwrap().unwrap_or_default() };
        assert_eq!(arten().await, "");

        let r = rufen(b"team-1", "plan-a", json!({"absagen": [id, "gibts-nicht"]})).await.unwrap().0;
        assert_eq!(r.ergebnisse.iter().map(|e| e.ergebnis).collect::<Vec<_>>(), ["ok", "fehlt"]);
        assert_eq!(arten().await, "buchung_abgesagt");
        // Die Person sieht „abgesagt“, der Raum ist frei, die Grenze zählt sie nicht.
        let l = fuer_person(&st.pool, &g, &heute).await;
        assert_eq!((l.len(), l[0].zustand.as_str()), (1, "abgesagt"));
        assert_eq!(offene(&st.pool, &g, &heute).await.unwrap(), 0);
        assert!(raeume_fuer(&st.pool, &g, &heute).await.unwrap().raeume[0].belegt.iter().all(|b| b.rufname.is_empty()));
        // Nochmal absagen: ok, aber keine zweite Meldung.
        sqlx::query("UPDATE dispo_push_stand SET arten = ''").execute(&st.pool).await.unwrap();
        assert_eq!(rufen(b"team-1", "plan-a", json!({"absagen": [id]})).await.unwrap().0.ergebnisse[0].ergebnis, "ok");
        assert_eq!(arten().await, "");
        // Wieder buchen geht (neue Kennung, nicht die abgesagte).
        assert!(matches!(buchen(&st.pool, &g, &w, &heute).await.unwrap(), Ausgang::Gebucht(neu) if neu != id));
    }

    #[tokio::test]
    async fn aufraeumen() {
        let st = bereit().await;
        for (s, raum) in [(LEA, "sz"), (MAX, "sz"), (LEA, "pb")] {
            let bis = if s == LEA { ("10:00", "11:00") } else { ("11:00", "12:00") };
            assert_eq!(senden(&st, s, &auftrag(raum, "2027-01-20", bis.0, bis.1)).await.0, StatusCode::OK);
        }
        let stand = || async { fuer_dispo(&st.pool, 1, "plan-a").await.unwrap().into_iter().map(|b| format!("{} {} {}", b.person_id, b.raum_id, b.zustand)).collect::<HashSet<_>>() };
        // Häkchen aus oder archiviert: Buchungen bleiben.
        let mut p = paket();
        p["spielstaetten"][0]["raeume"][0]["buchbar"] = false.into();
        p["spielstaetten"][0]["raeume"][1]["archiviert"] = true.into();
        nach_teilen(&st.pool, 1, "plan-a", &p, HEUTE).await.unwrap();
        assert_eq!(stand().await.len(), 3);
        assert!(stand().await.iter().all(|s| s.ends_with("gebucht")));
        // Max archiviert: seine weg. Probebühne gelöscht: Leas Buchung dort abgesagt.
        p["personen"][1]["archiviert"] = true.into();
        p["spielstaetten"][0]["raeume"].as_array_mut().unwrap().remove(1);
        // … ein fremder Plan bleibt davon unberührt.
        nach_teilen(&st.pool, 2, "plan-a", &p, HEUTE).await.unwrap();
        assert_eq!(stand().await.len(), 3);
        nach_teilen(&st.pool, 1, "plan-a", &p, HEUTE).await.unwrap();
        assert_eq!(stand().await, HashSet::from(["lea sz gebucht".to_string(), "lea pb abgesagt".to_string()]));
        // Genau 30 Tage: bleibt; einen Tag später: weg.
        alte_aufraeumen(&st.pool, "2027-02-19").await.unwrap();
        assert_eq!(anzahl(&st).await, 2);
        alte_aufraeumen(&st.pool, "2027-02-20").await.unwrap();
        assert_eq!(anzahl(&st).await, 0);
        // Plan zurückgezogen (über den echten Weg).
        senden(&st, LEA, &auftrag("sz", "2027-01-20", "10:00", "11:00")).await;
        crate::dispo::stufe3_loeschen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into())).await.unwrap();
        assert_eq!(anzahl(&st).await, 0);
        assert_eq!(senden(&st, LEA, &auftrag("sz", "2027-01-20", "10:00", "11:00")).await.0, StatusCode::NOT_FOUND);
    }

    /// Labor-Befund R-01: Das Handy bucht, und zwischen „Plan gelesen“ und
    /// „eintragen“ wird neu geteilt. Hier in fester Reihenfolge nachgestellt –
    /// im Labor traf der Wettlauf nur jedes achte Mal.
    #[tokio::test]
    async fn neu_geteilt_waehrend_jemand_bucht() {
        /// Lea hat den alten Plan schon gelesen, dann teilt Dispo `neu`.
        async fn danach_buchen(st: &AppState, neu: &Value) -> (Ausgang, Option<Ausgang>) {
            plan_setzen(&st.pool, &paket()).await;
            sqlx::query("DELETE FROM dispo_buchung").execute(&st.pool).await.unwrap();
            let alt = || async { oe::finden(&st.pool, Art::Seite, LEA, HEUTE).await.unwrap() };
            let (g1, g2) = (alt().await, alt().await);
            sqlx::query("UPDATE dispo_plan SET stufe3_json = ?, version = version + 1 WHERE plan_id = 'plan-a'").bind(neu.to_string()).execute(&st.pool).await.unwrap();
            nach_teilen(&st.pool, 1, "plan-a", neu, HEUTE).await.unwrap();
            let w = Wunsch { raum_id: "sz".into(), datum: "2027-01-20".into(), von: "10:00".into(), bis: "11:00".into(), anlass: "sonstiges".into() };
            let einmal = buchen(&st.pool, &g1, &w, HEUTE).await.unwrap();
            assert_eq!(anzahl(st).await, 0, "gegen einen alten Plan wird nie eingetragen");
            (einmal, buchen_am_aktuellen_plan(&st.pool, g2, LEA, &w, HEUTE).await.unwrap())
        }
        let st = bereit().await;
        // Lea aus dem Plan genommen bzw. archiviert: nichts bleibt zurück.
        let mut p = paket();
        p["personen"].as_array_mut().unwrap().remove(0);
        assert_eq!(danach_buchen(&st, &p).await, (Ausgang::Veraltet, None));
        assert_eq!(anzahl(&st).await, 0);
        let mut p = paket();
        p["personen"][0]["archiviert"] = true.into();
        assert_eq!(danach_buchen(&st, &p).await, (Ausgang::Veraltet, None));
        assert_eq!(anzahl(&st).await, 0);
        // Neuer fester Termin zur selben Zeit, Häkchen weggenommen.
        let mut p = paket();
        p["termine"].as_array_mut().unwrap().push(termin("neu", "sz", "2027-01-20", "10:30", "12:00"));
        assert_eq!(danach_buchen(&st, &p).await, (Ausgang::Veraltet, Some(Ausgang::Belegt)));
        let mut p = paket();
        p["spielstaetten"][0]["raeume"][0]["buchbar"] = false.into();
        assert_eq!(danach_buchen(&st, &p).await, (Ausgang::Veraltet, Some(Ausgang::Weg)));
        assert_eq!(anzahl(&st).await, 0);
        // Eine Änderung, die nichts mit der Buchung zu tun hat: Lea merkt nichts.
        let mut p = paket();
        p["name"] = "Neuer Name".into();
        let (einmal, dann) = danach_buchen(&st, &p).await;
        assert_eq!(einmal, Ausgang::Veraltet);
        assert!(matches!(dann, Some(Ausgang::Gebucht(_))), "{dann:?}");
        assert_eq!(anzahl(&st).await, 1);
    }

    #[tokio::test]
    async fn ohne_gueltigen_link_immer_dieselbe_404_und_bremse() {
        let st = bereit().await;
        sqlx::query("UPDATE dispo_link SET gesperrt_am = '2027-01-01' WHERE link_id = 'wl-2'").execute(&st.pool).await.unwrap();
        for s in ["ZZZZZZZZZZZZZZZZZZZZZZ", "kurz", MAX] {
            for r in [raeume_antwort(&st, &kopf_mit(s), HEUTE).await, buchung_bearbeiten(&st, &kopf_mit(s), b"{}", HEUTE).await] {
                let (status, _, text) = lesen(r).await;
                assert_eq!((status, text.as_str()), (StatusCode::NOT_FOUND, ""), "{s}");
            }
        }
        // Auch ohne Kopfzeile.
        assert_eq!(raeume_antwort(&st, &HeaderMap::new(), HEUTE).await.status(), StatusCode::NOT_FOUND);
        // Bremse je Link: jeder Versuch zählt.
        for _ in 0..SPEICHERN_MAX {
            assert_eq!(buchung_bearbeiten(&st, &kopf_mit(LEA), b"{}", HEUTE).await.status(), StatusCode::UNPROCESSABLE_ENTITY);
        }
        assert_eq!(buchung_bearbeiten(&st, &kopf_mit(LEA), b"{}", HEUTE).await.status(), StatusCode::TOO_MANY_REQUESTS);
    }

    /// Wie auf dem echten Server: eine Datei, fünf Verbindungen, WAL. Viele
    /// buchen im selben Moment – genau eine kommt durch, keine bekommt einen
    /// Server-Fehler. (Der übliche Test-Speicher hat nur EINE Verbindung und
    /// könnte das nicht zeigen.)
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn gleichzeitig_buchen_nur_eine_gewinnt() {
        use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
        let ordner = std::env::temp_dir().join(format!("dispo-buchung-test-{}", std::process::id()));
        std::fs::create_dir_all(&ordner).unwrap();
        let opts = SqliteConnectOptions::new()
            .filename(ordner.join("t.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .busy_timeout(std::time::Duration::from_secs(5));
        let pool = SqlitePoolOptions::new().max_connections(5).connect_with(opts).await.unwrap();
        crate::schema_anlegen(&pool).await.unwrap();
        let p = paket();
        plan_setzen(&pool, &p).await;

        for runde in 0..5 {
            let datum = format!("2027-02-{:02}", runde + 1);
            let mut laeufe = Vec::new();
            for i in 0..40 {
                let (pool, paket, datum) = (pool.clone(), p.clone(), datum.clone());
                laeufe.push(tokio::spawn(async move {
                    let g = Gefunden { konto_id: 1, link_id: "x".into(), plan_id: "plan-a".into(), person_id: format!("r{runde}-p{i}"), gueltig_bis: "2027-07-31".into(), paket, version: 1, stand: String::new() };
                    // Alle überschneiden sich, aber nicht alle sind gleich.
                    let (von, bis) = [("10:00", "12:00"), ("11:00", "13:00"), ("09:00", "11:15")][i % 3];
                    let w = Wunsch { raum_id: "sz".into(), datum, von: von.into(), bis: bis.into(), anlass: "sonstiges".into() };
                    buchen(&pool, &g, &w, HEUTE).await
                }));
            }
            let mut gebucht = 0;
            for l in laeufe {
                match l.await.unwrap() {
                    Ok(Ausgang::Gebucht(_)) => gebucht += 1,
                    Ok(Ausgang::Belegt) => {}
                    x => panic!("unerwartet: {x:?}"),
                }
            }
            // Alle drei Zeiten enthalten 11:00–11:15.
            assert_eq!(gebucht, 1, "Runde {runde}");
        }
        // Eine Person schickt zehn Buchungen auf einmal: höchstens drei gelten.
        let mut laeufe = Vec::new();
        for i in 0..10 {
            let (pool, paket) = (pool.clone(), p.clone());
            laeufe.push(tokio::spawn(async move {
                let g = Gefunden { konto_id: 1, link_id: "x".into(), plan_id: "plan-a".into(), person_id: "eilig".into(), gueltig_bis: "2027-07-31".into(), paket, version: 1, stand: String::new() };
                let w = Wunsch { raum_id: "pb".into(), datum: format!("2027-02-{:02}", i + 10), von: "15:00".into(), bis: "16:00".into(), anlass: "sonstiges".into() };
                buchen(&pool, &g, &w, HEUTE).await.unwrap()
            }));
        }
        for l in laeufe {
            assert!(matches!(l.await.unwrap(), Ausgang::Gebucht(_) | Ausgang::ZuViele));
        }
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_buchung WHERE person_id = 'eilig' AND zustand = 'gebucht'").fetch_one(&pool).await.unwrap();
        assert_eq!(n, OFFEN_MAX);
        pool.close().await;
        let _ = std::fs::remove_dir_all(&ordner);
    }
}
