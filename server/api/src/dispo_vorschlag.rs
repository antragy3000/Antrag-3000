//! Dispo 3000 – Termin vorschlagen und Zusagen einholen (V2).
//!
//! WAS: Die Disposition schlägt einen Termin vor (ein Entwurf in Dispo:
//! Datum, Uhrzeit, Ort). Die gefragten Mitwirkenden antworten auf ihrer
//! Handy-Seite mit „Ich komme“ oder „Ich kann nicht“. Dispo holt die
//! Antworten über /meldungen ab (gemeinsam mit den Verfügbarkeits-Antworten,
//! dispo_anfrage.rs). Fest macht den Termin nur die Disposition in Dispo.
//!
//! WAS der Server dafür speichert (Stufe 3, lesbar – freigegeben vom Nutzer
//! am 05.12.2026, CLAUDE.md Punkt 4 „Zusagen einholen“):
//!   - je Vorschlag: genau die Felder aus Dispos Positivliste (stufen.js,
//!     VORSCHLAG_MELDUNG): Kennungen, Art, Titel, Datum, Uhrzeit, Raum,
//!     Produktion, Hinweis für Mitwirkende, Frist, Gefragte, Ansprechperson.
//!     Unbekannte Felder lehnt der Server ab (zweite Prüfung).
//!   - je Person: ihre Antwort, für welche „Fassung“ (Datum|von|bis|Raum)
//!     sie galt, und wann. KEIN Freitext, keine Gründe.
//!
//! WARUM die Fassung an der Antwort hängt: Verschiebt die Disposition den
//! Termin, gilt eine alte Zusage nicht mehr. Der Server löscht sie aber nicht:
//! Dispo zeigt sie noch als „zur alten Zeit: zugesagt“, die Handy-Seite sagt
//! „geändert – bitte neu antworten“.
//!
//! Kalender-Abo (Nutzer-Entscheidung E2): Ein laufender Vorschlag steht bei
//! den Gefragten als „vorläufig“ (STATUS:TENTATIVE) im Kalender – nicht bei
//! denen, die für die aktuelle Fassung abgesagt haben. Er hat dieselbe
//! Kennung (UID) wie später der feste Termin, damit der Kalender ihn beim
//! Festmachen ersetzt statt doppelt zu zeigen.
//!
//! WANN etwas verschwindet:
//!   - Vorschlag entfernt (in Dispo beendet, fest, abgesagt) -> samt Antworten;
//!   - Person nicht mehr gefragt                  -> ihre Antwort;
//!   - Person nicht mehr im geteilten Plan        -> ihre Antworten (dispo.rs);
//!   - Plan zurückgezogen                         -> alles (dispo.rs);
//!   - Termin seit AUFHEBEN_TAGE vorbei           -> bei jedem Abgleich (alle Teams).
//!
//! WER: anmelden nur Dispo-Geräte des Teams (mTLS über :8443). Antworten
//! öffentlich über Caddy (POST /mitwirken/zusage) mit dem Seiten-Schlüssel in
//! der Kopfzeile X-Dispo-Link – wie W4.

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
use crate::dispo_oeffentlich::{self as oe, datum_lesen, datum_text, zeit_lesen, Art, Gefunden, Ort};
use crate::{abo_gate_ok, dispo_geraet, tempo_ok, AppState};

/// Höchstens so viele Vorschläge je Plan (Dispo: VORSCHLAEGE_MAX).
pub const VORSCHLAEGE_MAX: i64 = 100;
/// Höchstens so viele gefragte Personen je Vorschlag.
pub const PERSONEN_MAX: usize = 500;
/// Höchstens so viele Einträge in einem Abgleich-Aufruf.
pub const ABGLEICH_MAX: usize = 100;
/// So groß darf eine Antwort vom Handy höchstens sein (Caddy: 4 KB).
pub const ZUSAGE_MAX_BYTES: usize = 2 * 1024;
/// So oft darf EIN Link im Bremsen-Fenster antworten (danach 429).
pub const SPEICHERN_MAX: usize = 30;
/// Vorbeigegangene Vorschläge räumt der Server nach so vielen Tagen weg.
pub const AUFHEBEN_TAGE: i64 = 60;
/// Längen in Zeichen – sehr großzügig: Dispo begrenzt Titel und Hinweis
/// nicht, ein abgelehnter Vorschlag bliebe dort sonst auf „fehler“ stehen.
pub const TITEL_MAX: usize = 1000;
pub const HINWEIS_MAX: usize = 10_000;

/// Die zwei möglichen Antworten. "" beim Senden = Antwort zurücknehmen.
pub const WERTE: [&str; 2] = ["komme", "kann_nicht"];
/// Termin-Arten wie in Dispo (termine.js, TERMIN_ARTEN).
const ARTEN: [&str; 9] = ["probe", "endprobe", "vorstellung", "aufbau", "abbau", "technik", "reise", "besprechung", "sonstiges"];

pub async fn schema_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_vorschlag (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            vorschlag_id TEXT NOT NULL,
            termin_id TEXT NOT NULL,
            art TEXT NOT NULL,
            titel TEXT NOT NULL DEFAULT '',
            datum TEXT NOT NULL,
            von TEXT NOT NULL DEFAULT '',
            bis TEXT NOT NULL DEFAULT '',
            raum_id TEXT NOT NULL DEFAULT '',
            produktion_id TEXT NOT NULL DEFAULT '',
            hinweis TEXT NOT NULL DEFAULT '',
            frist TEXT NOT NULL,
            personen_json TEXT NOT NULL DEFAULT '[]',
            ansprech_id TEXT NOT NULL DEFAULT '',
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, plan_id, vorschlag_id)
        )",
    )
    .execute(pool)
    .await?;
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_zusage (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            vorschlag_id TEXT NOT NULL,
            person_id TEXT NOT NULL,
            wert TEXT NOT NULL,
            fassung TEXT NOT NULL,
            geaendert_am TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (konto_id, plan_id, vorschlag_id, person_id)
        )",
    )
    .execute(pool)
    .await?;
    let mut verbindung = pool.acquire().await?;
    alte_aufraeumen(&mut verbindung, &oe::heute()).await?;
    Ok(())
}

/// Löscht Vorschläge (samt Antworten), deren Termin seit mehr als
/// AUFHEBEN_TAGE vorbei ist – für ALLE Teams (wie dispo_anfrage.rs).
pub async fn alte_aufraeumen(verbindung: &mut sqlx::SqliteConnection, heute: &str) -> Result<(), sqlx::Error> {
    let Some(grenze) = datum_lesen(heute).and_then(|d| d.checked_sub(time::Duration::days(AUFHEBEN_TAGE))) else {
        return Ok(());
    };
    let grenze = datum_text(grenze);
    sqlx::query(
        "DELETE FROM dispo_zusage WHERE EXISTS (SELECT 1 FROM dispo_vorschlag v
            WHERE v.konto_id = dispo_zusage.konto_id AND v.plan_id = dispo_zusage.plan_id
              AND v.vorschlag_id = dispo_zusage.vorschlag_id AND v.datum < ?)",
    )
    .bind(&grenze)
    .execute(&mut *verbindung)
    .await?;
    sqlx::query("DELETE FROM dispo_vorschlag WHERE datum < ?").bind(&grenze).execute(&mut *verbindung).await?;
    Ok(())
}

fn kennung_ok(s: &str) -> bool {
    plan_id_ok(s)
}
fn leer_oder_kennung(s: &str) -> bool {
    s.is_empty() || kennung_ok(s)
}

/// Fassung = Datum|von|bis|Raum – genau wie Dispo (vorschlaege.js, fassung).
pub fn fassung(datum: &str, von: &str, bis: &str, raum_id: &str) -> String {
    format!("{datum}|{von}|{bis}|{raum_id}")
}

// ---- Vorschläge anmelden (Dispo, mTLS) -------------------------------------------

/// Ein Vorschlag, wie Dispo ihn meldet. deny_unknown_fields: Was nicht in der
/// Positivliste steht, wird abgelehnt – nicht still verworfen.
#[derive(Deserialize, Serialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct VorschlagMelden {
    pub vorschlag_id: String,
    pub termin_id: String,
    pub art: String,
    #[serde(default)]
    pub titel: String,
    pub datum: String,
    #[serde(default)]
    pub von: String,
    #[serde(default)]
    pub bis: String,
    #[serde(default)]
    pub raum_id: String,
    #[serde(default)]
    pub produktion_id: String,
    #[serde(default)]
    pub hinweis: String,
    pub frist: String,
    pub personen: Vec<String>,
    #[serde(default)]
    pub ansprech_id: String,
}

impl VorschlagMelden {
    pub fn ok(&self) -> bool {
        // Die Frist ist nur ein Hinweis („bitte bis …“). Sie darf auch nach dem
        // Termin liegen: Dispo prüft das nur beim Anlegen, nicht beim Verschieben.
        if datum_lesen(&self.datum).is_none() || datum_lesen(&self.frist).is_none() {
            return false;
        }
        kennung_ok(&self.vorschlag_id)
            && kennung_ok(&self.termin_id)
            && ARTEN.contains(&self.art.as_str())
            && zeit_lesen(&self.von).is_some()
            && zeit_lesen(&self.bis).is_some()
            && self.titel.chars().count() <= TITEL_MAX
            && self.hinweis.chars().count() <= HINWEIS_MAX
            && leer_oder_kennung(&self.raum_id)
            && leer_oder_kennung(&self.produktion_id)
            && leer_oder_kennung(&self.ansprech_id)
            && !self.personen.is_empty()
            && self.personen.len() <= PERSONEN_MAX
            && self.personen.iter().all(|p| kennung_ok(p))
    }
    /// (Nur in Tests gebraucht – der Server rechnet die Fassung aus der Tabelle.)
    #[cfg(test)]
    pub fn fassung(&self) -> String {
        fassung(&self.datum, &self.von, &self.bis, &self.raum_id)
    }
}

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct VorschlaegeAbgleich {
    #[serde(default)]
    pub melden: Vec<VorschlagMelden>,
    #[serde(default)]
    pub entfernen: Vec<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Ergebnis {
    pub vorschlag_id: String,
    /// "ok" | "fehler"
    pub ergebnis: &'static str,
}

#[derive(Serialize, Debug)]
pub struct AbgleichAntwort {
    pub ergebnisse: Vec<Ergebnis>,
}

/// POST /api/dispo/:plan_id/vorschlaege – Vorschläge anmelden/ändern und entfernen.
/// (Body als Bytes, damit ein unbekanntes Feld 422 gibt und nicht still durchgeht.)
pub async fn vorschlaege_abgleichen(State(st): State<AppState>, headers: HeaderMap, Path(plan_id): Path<String>, body: Bytes) -> Result<Json<AbgleichAntwort>, StatusCode> {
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
    let body: VorschlaegeAbgleich = serde_json::from_slice(&body).map_err(|_| StatusCode::UNPROCESSABLE_ENTITY)?;
    if body.melden.len() + body.entfernen.len() > ABGLEICH_MAX {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    // Nur für einen Plan, den das Team geteilt hat (dispo.rs, plan_geteilt).
    if !crate::dispo::plan_geteilt(&st.pool, konto_id, &plan_id).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)? {
        return Err(StatusCode::NOT_FOUND);
    }
    abgleichen(&st.pool, konto_id, &plan_id, &body, &oe::heute()).await.map(Json)
}

pub async fn abgleichen(pool: &SqlitePool, konto_id: i64, plan_id: &str, body: &VorschlaegeAbgleich, heute: &str) -> Result<AbgleichAntwort, StatusCode> {
    let fehler500 = |_| StatusCode::INTERNAL_SERVER_ERROR;
    let mut tx = pool.begin().await.map_err(fehler500)?;
    let mut ergebnisse = Vec::new();
    alte_aufraeumen(&mut tx, heute).await.map_err(fehler500)?;

    for id in &body.entfernen {
        if !kennung_ok(id) {
            ergebnisse.push(Ergebnis { vorschlag_id: id.chars().take(64).collect(), ergebnis: "fehler" });
            continue;
        }
        for sql in [
            "DELETE FROM dispo_zusage WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ?",
            "DELETE FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ?",
        ] {
            sqlx::query(sql).bind(konto_id).bind(plan_id).bind(id).execute(&mut *tx).await.map_err(fehler500)?;
        }
        ergebnisse.push(Ergebnis { vorschlag_id: id.clone(), ergebnis: "ok" });
    }

    for v in &body.melden {
        if !v.ok() {
            ergebnisse.push(Ergebnis { vorschlag_id: v.vorschlag_id.chars().take(64).collect(), ergebnis: "fehler" });
            continue;
        }
        let da: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(&v.vorschlag_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(fehler500)?;
        if da.is_none() {
            let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ?")
                .bind(konto_id)
                .bind(plan_id)
                .fetch_one(&mut *tx)
                .await
                .map_err(fehler500)?;
            if n >= VORSCHLAEGE_MAX {
                ergebnisse.push(Ergebnis { vorschlag_id: v.vorschlag_id.clone(), ergebnis: "fehler" });
                continue;
            }
        }
        // Stand vorher – für die Meldung aufs Handy (Push B1b).
        let vorher = sqlx::query_as::<_, (String, String, String, String, String)>(
            "SELECT datum, von, bis, raum_id, personen_json FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ?",
        )
        .bind(konto_id)
        .bind(plan_id)
        .bind(&v.vorschlag_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(fehler500)?;
        let mut personen: Vec<&str> = v.personen.iter().map(String::as_str).collect();
        personen.sort_unstable();
        personen.dedup();
        sqlx::query(
            "INSERT INTO dispo_vorschlag (konto_id, plan_id, vorschlag_id, termin_id, art, titel, datum, von, bis, raum_id, produktion_id, hinweis, frist, personen_json, ansprech_id, geaendert_am)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(konto_id, plan_id, vorschlag_id) DO UPDATE SET
                termin_id = excluded.termin_id, art = excluded.art, titel = excluded.titel, datum = excluded.datum,
                von = excluded.von, bis = excluded.bis, raum_id = excluded.raum_id, produktion_id = excluded.produktion_id,
                hinweis = excluded.hinweis, frist = excluded.frist, personen_json = excluded.personen_json,
                ansprech_id = excluded.ansprech_id, geaendert_am = excluded.geaendert_am",
        )
        .bind(konto_id)
        .bind(plan_id)
        .bind(&v.vorschlag_id)
        .bind(&v.termin_id)
        .bind(&v.art)
        .bind(&v.titel)
        .bind(&v.datum)
        .bind(&v.von)
        .bind(&v.bis)
        .bind(&v.raum_id)
        .bind(&v.produktion_id)
        .bind(&v.hinweis)
        .bind(&v.frist)
        .bind(serde_json::to_string(&personen).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?)
        .bind(&v.ansprech_id)
        .execute(&mut *tx)
        .await
        .map_err(fehler500)?;
        // Antworten von Personen, die nicht mehr gefragt sind, fallen weg.
        // (Antworten zu einer alten Fassung bleiben – siehe Kopf der Datei.)
        let antworten: Vec<String> = sqlx::query_scalar("SELECT person_id FROM dispo_zusage WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(&v.vorschlag_id)
            .fetch_all(&mut *tx)
            .await
            .map_err(fehler500)?;
        let gefragt: HashSet<&str> = personen.iter().copied().collect();
        for p in antworten.iter().filter(|p| !gefragt.contains(p.as_str())) {
            sqlx::query("DELETE FROM dispo_zusage WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ? AND person_id = ?")
                .bind(konto_id)
                .bind(plan_id)
                .bind(&v.vorschlag_id)
                .bind(p)
                .execute(&mut *tx)
                .await
                .map_err(fehler500)?;
        }
        // Meldung aufs Handy vormerken (Push B1b) – nur für einen Vorschlag,
        // den die Person noch sieht (heute oder später). Fehler: egal.
        if v.datum.as_str() >= heute {
            let alt = vorher.as_ref().map(|(d, von, bis, raum, json)| {
                (fassung(d, von, bis, raum), serde_json::from_str::<Vec<String>>(json).unwrap_or_default())
            });
            let gefragt: Vec<String> = personen.iter().map(|p| p.to_string()).collect();
            let jetzt = fassung(&v.datum, &v.von, &v.bis, &v.raum_id);
            for (p, art) in crate::dispo_push::vorschlag_vergleichen(alt.as_ref().map(|(f, l)| (f.as_str(), l.as_slice())), &jetzt, &gefragt) {
                let _ = crate::dispo_push::vormerken(&mut *tx, konto_id, plan_id, &p, &[art]).await;
            }
        }
        ergebnisse.push(Ergebnis { vorschlag_id: v.vorschlag_id.clone(), ergebnis: "ok" });
    }
    tx.commit().await.map_err(fehler500)?;
    Ok(AbgleichAntwort { ergebnisse })
}

// ---- Antworten abholen (Dispo, über /meldungen) ----------------------------------

#[derive(Serialize, Debug, PartialEq)]
pub struct ZusageAus {
    pub vorschlag_id: String,
    pub person_id: String,
    /// "komme" | "kann_nicht"
    pub wert: String,
    /// Für welche Fassung die Antwort galt (Dispo vergleicht mit der eigenen).
    pub fassung: String,
    /// UTC, "JJJJ-MM-TT HH:MM:SS"
    pub geaendert_am: String,
}

/// Für /meldungen: welche Vorschläge der Server kennt, und alle Antworten dazu.
pub async fn fuer_dispo(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<(Vec<String>, Vec<ZusageAus>), sqlx::Error> {
    let ids: Vec<String> = sqlx::query_scalar("SELECT vorschlag_id FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ? ORDER BY vorschlag_id")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await?;
    let zeilen = sqlx::query_as::<_, (String, String, String, String, String)>(
        "SELECT vorschlag_id, person_id, wert, fassung, geaendert_am FROM dispo_zusage
         WHERE konto_id = ? AND plan_id = ? ORDER BY vorschlag_id, person_id",
    )
    .bind(konto_id)
    .bind(plan_id)
    .fetch_all(pool)
    .await?;
    let zusagen = zeilen
        .into_iter()
        .map(|(vorschlag_id, person_id, wert, fassung, geaendert_am)| ZusageAus { vorschlag_id, person_id, wert, fassung, geaendert_am })
        .collect();
    Ok((ids, zusagen))
}

/// Plan zurückgezogen: alle Vorschläge und Antworten weg (dispo.rs).
pub async fn plan_loeschen(pool: &SqlitePool, konto_id: i64, plan_id: &str) -> Result<(), sqlx::Error> {
    for sql in ["DELETE FROM dispo_zusage WHERE konto_id = ? AND plan_id = ?", "DELETE FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ?"] {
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
    let da: Vec<String> = sqlx::query_scalar("SELECT DISTINCT person_id FROM dispo_zusage WHERE konto_id = ? AND plan_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await?;
    for p in da.iter().filter(|p| !im_plan.contains(p.as_str())) {
        sqlx::query("DELETE FROM dispo_zusage WHERE konto_id = ? AND plan_id = ? AND person_id = ?")
            .bind(konto_id)
            .bind(plan_id)
            .bind(p)
            .execute(pool)
            .await?;
    }
    Ok(())
}

// ---- Für die Handy-Seite und das Kalender-Abo ---------------------------------------

/// Ein Vorschlag, wie EINE Person ihn auf ihrer Seite sieht.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct VorschlagOeffentlich {
    pub id: String,
    /// Kennung des Termins – wird der Termin fest, steht er unter derselben
    /// Kennung bei den festen Terminen (die Seite zeigt ihn nie doppelt).
    pub termin_id: String,
    pub art: String,
    pub titel: String,
    pub datum: String,
    pub von: String,
    pub bis: String,
    pub hinweis: String,
    pub produktion: String,
    pub ort: Option<Ort>,
    pub frist: String,
    /// Rufname der Ansprechperson – leer, wenn keine.
    pub ansprechperson: String,
    /// Aktuelle Fassung: geht mit der Antwort zurück (sonst 409 „geändert“).
    pub fassung: String,
    /// Eigene Antwort für DIESE Fassung: "komme" | "kann_nicht" | "".
    pub antwort: String,
    /// Eigene Antwort zu einer früheren Fassung ("" = keine): „geändert – bitte neu antworten“.
    pub frueher: String,
    /// Wann zuletzt geantwortet (UTC) – leer = noch nie.
    pub gespeichert_am: String,
    /// Wann der Vorschlag zuletzt geändert wurde (UTC) – für den Kalender.
    #[serde(skip)]
    pub geaendert_am: String,
}

/// Feste Termine im Paket (Kennungen) – ein Vorschlag, dessen Termin schon
/// fest geteilt ist, wird nicht mehr gezeigt.
pub(crate) fn feste_ids(paket: &Value) -> HashSet<String> {
    paket["termine"]
        .as_array()
        .map(|l| {
            l.iter()
                .filter(|t| t["status"].as_str() == Some("fest"))
                .filter_map(|t| t["id"].as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

/// Die laufenden Vorschläge (Termin heute oder später), in denen diese Person
/// gefragt ist – samt ihrer eigenen Antwort.
pub async fn fuer_person(pool: &SqlitePool, g: &Gefunden, heute: &str) -> Vec<VorschlagOeffentlich> {
    type Zeile = (String, String, String, String, String, String, String, String, String, String, String, String, String, String);
    let zeilen = sqlx::query_as::<_, Zeile>(
        "SELECT vorschlag_id, termin_id, art, titel, datum, von, bis, raum_id, produktion_id, hinweis, frist, personen_json, ansprech_id, geaendert_am
         FROM dispo_vorschlag WHERE konto_id = ? AND plan_id = ? AND datum >= ? ORDER BY datum, von, vorschlag_id",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(heute)
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    let fest = feste_ids(&g.paket);
    let mut raus = Vec::new();
    for (id, termin_id, art, titel, datum, von, bis, raum_id, produktion_id, hinweis, frist, personen_json, ansprech_id, geaendert_am) in zeilen {
        let personen: Vec<String> = serde_json::from_str(&personen_json).unwrap_or_default();
        if !personen.iter().any(|p| p == &g.person_id) || fest.contains(&termin_id) {
            continue;
        }
        let jetzt = fassung(&datum, &von, &bis, &raum_id);
        let eigene = sqlx::query_as::<_, (String, String, String)>(
            "SELECT wert, fassung, geaendert_am FROM dispo_zusage WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ? AND person_id = ?",
        )
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .bind(&id)
        .bind(&g.person_id)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
        let (antwort, frueher, gespeichert_am) = match eigene {
            Some((wert, f, am)) if f == jetzt => (wert, String::new(), am),
            Some((wert, _, am)) => (String::new(), wert, am),
            None => (String::new(), String::new(), String::new()),
        };
        raus.push(VorschlagOeffentlich {
            produktion: oe::produktion_titel(&g.paket, (!produktion_id.is_empty()).then_some(produktion_id.as_str())),
            ort: oe::ort_von(&g.paket, (!raum_id.is_empty()).then_some(raum_id.as_str())),
            ansprechperson: oe::rufname_von(&g.paket, &ansprech_id),
            fassung: jetzt,
            id,
            termin_id,
            art,
            titel,
            datum,
            von,
            bis,
            hinweis,
            frist,
            antwort,
            frueher,
            gespeichert_am,
            geaendert_am,
        });
    }
    raus
}

/// Für das Kalender-Abo (E2): alle laufenden Vorschläge als „vorläufig“ –
/// außer denen, für die die Person zur AKTUELLEN Fassung abgesagt hat. Der
/// Kalender-Eintrag trägt die Termin-Kennung (dieselbe UID wie später fest).
pub fn fuer_kalender(liste: Vec<VorschlagOeffentlich>) -> Vec<crate::dispo_ics::Vorlaeufig> {
    liste
        .into_iter()
        .filter(|v| v.antwort != "kann_nicht")
        .map(|v| crate::dispo_ics::Vorlaeufig {
            termin: oe::TerminOeffentlich {
                id: v.termin_id,
                art: v.art,
                titel: v.titel,
                datum: v.datum,
                von: v.von,
                bis: v.bis,
                hinweis: v.hinweis,
                produktion: v.produktion,
                ort: v.ort,
                abendspielleitung: false,
                abendspielleitung_name: String::new(),
                ablauf: None, // nur feste Proben haben einen
            },
            frist: v.frist,
            geaendert_am: v.geaendert_am,
        })
        .collect()
}

// ---- Antwort vom Handy -------------------------------------------------------------

#[derive(Deserialize)]
struct ZusageSenden {
    vorschlag_id: String,
    fassung: String,
    /// "komme" | "kann_nicht" | "" (zurücknehmen)
    wert: String,
}

#[derive(Serialize)]
struct Gespeichert {
    gespeichert_am: String,
}

/// POST /api/dispo-oeffentlich/zusage – Antwort EINER Person auf EINEN
/// Vorschlag (ersetzt ihre bisherige). Öffentlich über Caddy: POST /mitwirken/zusage.
///
/// Reihenfolge wie W4: erst der Link (jeder Fehler bis dahin = dieselbe leere
/// 404), dann genauere Antworten:
///   409 Vorschlag inzwischen geändert (Seite neu laden) · 410 beendet/unbekannt ·
///   413 zu groß · 415 kein JSON · 422 Antwort passt nicht · 429 zu oft
pub async fn zusage_schreiben(State(st): State<AppState>, headers: HeaderMap, body: Bytes) -> Response {
    zusage_speichern(&st, &headers, &body, &oe::heute()).await
}

pub async fn zusage_speichern(st: &AppState, headers: &HeaderMap, body: &[u8], heute: &str) -> Response {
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

    // Bremse je Link (eigener Topf, damit W4-Antworten nicht mitzählen).
    let topf = format!("zusage:{}", oe::fingerabdruck(schluessel));
    if oe::zu_oft(st, &topf, SPEICHERN_MAX) {
        return status(StatusCode::TOO_MANY_REQUESTS);
    }
    oe::merken(st, &topf); // jeder Versuch zählt
    if body.len() > ZUSAGE_MAX_BYTES {
        return status(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let json_kopf = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json"));
    if !json_kopf {
        return status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let Ok(senden) = serde_json::from_slice::<ZusageSenden>(body) else {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    };
    if !senden.wert.is_empty() && !WERTE.contains(&senden.wert.as_str()) {
        return status(StatusCode::UNPROCESSABLE_ENTITY);
    }
    if !kennung_ok(&senden.vorschlag_id) {
        return status(StatusCode::GONE);
    }
    let zeile = sqlx::query_as::<_, (String, String, String, String, String, String)>(
        "SELECT termin_id, datum, von, bis, raum_id, personen_json FROM dispo_vorschlag
         WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ? AND datum >= ?",
    )
    .bind(g.konto_id)
    .bind(&g.plan_id)
    .bind(&senden.vorschlag_id)
    .bind(heute)
    .fetch_optional(&st.pool)
    .await
    .ok()
    .flatten();
    let Some((termin_id, datum, von, bis, raum_id, personen_json)) = zeile else {
        return status(StatusCode::GONE);
    };
    let personen: Vec<String> = serde_json::from_str(&personen_json).unwrap_or_default();
    if !personen.iter().any(|p| p == &g.person_id) || feste_ids(&g.paket).contains(&termin_id) {
        return status(StatusCode::GONE);
    }
    let jetzt = fassung(&datum, &von, &bis, &raum_id);
    if senden.fassung != jetzt {
        return status(StatusCode::CONFLICT);
    }

    let ergebnis = if senden.wert.is_empty() {
        sqlx::query("DELETE FROM dispo_zusage WHERE konto_id = ? AND plan_id = ? AND vorschlag_id = ? AND person_id = ?")
            .bind(g.konto_id)
            .bind(&g.plan_id)
            .bind(&senden.vorschlag_id)
            .bind(&g.person_id)
            .execute(&st.pool)
            .await
            .map(|_| String::new())
    } else {
        sqlx::query_scalar::<_, String>(
            "INSERT INTO dispo_zusage (konto_id, plan_id, vorschlag_id, person_id, wert, fassung, geaendert_am)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(konto_id, plan_id, vorschlag_id, person_id) DO UPDATE SET
                wert = excluded.wert, fassung = excluded.fassung, geaendert_am = excluded.geaendert_am
             RETURNING geaendert_am",
        )
        .bind(g.konto_id)
        .bind(&g.plan_id)
        .bind(&senden.vorschlag_id)
        .bind(&g.person_id)
        .bind(&senden.wert)
        .bind(&jetzt)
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

    const HEUTE: &str = "2026-12-05";
    const LEA: &str = "AAAAAAAAAAAAAAAAAAAAAA";
    const LEA_KAL: &str = "BBBBBBBBBBBBBBBBBBBBBB";
    const MAX: &str = "CCCCCCCCCCCCCCCCCCCCCC";

    fn paket(fest: &[&str]) -> Value {
        let termine: Vec<Value> = fest
            .iter()
            .map(|id| json!({"id": id, "art": "probe", "titel": "fest", "datum": "2026-12-20", "von": "10:00", "bis": "14:00", "status": "fest", "personen": ["lea"]}))
            .collect();
        json!({
            "format": "dispo-stufe3", "version": 1, "name": "Freie Bühne",
            "personen": [
                {"id": "lea", "rufname": "Lea", "abteilungen": [], "archiviert": false},
                {"id": "max", "rufname": "Max", "abteilungen": [], "archiviert": false},
                {"id": "mia", "rufname": "Mia", "abteilungen": [], "archiviert": false}
            ],
            "spielstaetten": [{"id": "s1", "name": "Halle Nord", "adresse": "Hafenstr. 1", "archiviert": false,
                "raeume": [{"id": "r1", "name": "Probebühne 2", "merkmale": [], "archiviert": false}]}],
            "produktionen": [{"id": "p1", "titel": "Die Möwe", "archiviert": false, "besetzung": [], "gruppen": [], "inhaltshinweise": []}],
            "termine": termine
        })
    }

    async fn bereit() -> AppState {
        let st = zwei_teams().await;
        plan_setzen(&st, &paket(&[])).await;
        for (id, person, s, k) in [("wl-1", "lea", LEA, LEA_KAL), ("wl-2", "max", MAX, "DDDDDDDDDDDDDDDDDDDDDD")] {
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

    async fn plan_setzen(st: &AppState, p: &Value) {
        sqlx::query("INSERT OR REPLACE INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am) VALUES (1, 'plan-a', ?, 1, '2026-12-05 10:00:00')")
            .bind(p.to_string())
            .execute(&st.pool)
            .await
            .unwrap();
    }

    fn vorschlag(id: &str, personen: &[&str]) -> VorschlagMelden {
        VorschlagMelden {
            vorschlag_id: id.into(),
            termin_id: format!("t-{id}"),
            art: "probe".into(),
            titel: "Szene 3".into(),
            datum: "2026-12-20".into(),
            von: "10:00".into(),
            bis: "14:00".into(),
            raum_id: "r1".into(),
            produktion_id: "p1".into(),
            hinweis: "Textbuch mitbringen".into(),
            frist: "2026-12-12".into(),
            personen: personen.iter().map(|s| s.to_string()).collect(),
            ansprech_id: "mia".into(),
        }
    }

    async fn melden(st: &AppState, melden: Vec<VorschlagMelden>, entfernen: Vec<&str>) -> Vec<&'static str> {
        let body = VorschlaegeAbgleich { melden, entfernen: entfernen.into_iter().map(String::from).collect() };
        abgleichen(&st.pool, 1, "plan-a", &body, HEUTE).await.unwrap().ergebnisse.into_iter().map(|e| e.ergebnis).collect()
    }

    fn kopf_mit(s: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(oe::SCHLUESSEL_KOPF, s.parse().unwrap());
        h.insert("x-real-ip", "203.0.113.9".parse().unwrap());
        h.insert(header::CONTENT_TYPE, "application/json".parse().unwrap());
        h
    }

    async fn senden(st: &AppState, s: &str, body: Value) -> (StatusCode, Value) {
        let r = zusage_speichern(st, &kopf_mit(s), body.to_string().as_bytes(), HEUTE).await;
        let status = r.status();
        let b = to_bytes(r.into_body(), 1 << 20).await.unwrap();
        (status, serde_json::from_slice(&b).unwrap_or(Value::Null))
    }

    const F: &str = "2026-12-20|10:00|14:00|r1";

    async fn zusagen(st: &AppState) -> Vec<(String, String, String, String)> {
        sqlx::query_as("SELECT vorschlag_id, person_id, wert, fassung FROM dispo_zusage ORDER BY vorschlag_id, person_id")
            .fetch_all(&st.pool)
            .await
            .unwrap()
    }

    async fn gefunden(st: &AppState, s: &str) -> Gefunden {
        oe::finden(&st.pool, Art::Seite, s, HEUTE).await.unwrap()
    }

    #[test]
    fn vorschlag_pruefen() {
        assert!(vorschlag("v1", &["lea"]).ok());
        let mut x = vorschlag("v1", &["lea"]);
        x.frist = "2026-12-21".into();
        assert!(x.ok(), "Frist nach dem Termin: nur ein Hinweis");
        x.frist = "2026-12-32".into();
        assert!(!x.ok(), "kaputte Frist");
        let mut x = vorschlag("v1", &["lea"]);
        x.art = "party".into();
        assert!(!x.ok(), "unbekannte Art");
        let mut x = vorschlag("v1", &["lea"]);
        x.von = "25:00".into();
        assert!(!x.ok());
        let mut x = vorschlag("v1", &["lea"]);
        x.raum_id = "../r".into();
        assert!(!x.ok());
        let mut x = vorschlag("v1", &["lea"]);
        x.titel = "x".repeat(TITEL_MAX + 1);
        assert!(!x.ok());
        assert!(!vorschlag("v1", &[]).ok(), "niemand gefragt");
        assert!(!vorschlag("a b", &["lea"]).ok());
        let mut x = vorschlag("v1", &["lea"]);
        x.raum_id = String::new();
        x.von = String::new();
        x.bis = String::new();
        assert!(x.ok(), "ohne Raum und Uhrzeit geht");
        assert_eq!(vorschlag("v1", &["lea"]).fassung(), F);
    }

    /// Vertrag mit Dispo: genau diese Ausgabe erzeugt stufen.js
    /// (vorschlagMeldung) – ein Entwurf mit allem, einer ohne Uhrzeit und
    /// Raum, einer zu einem gelöschten Termin. Ändert sich eine Seite, fällt
    /// dieser Test auf (Gegenstück: dispo-app/tests/vorschlaege-test.mjs).
    #[test]
    fn vertrag_mit_dispo() {
        let aus_dispo = r#"{"melden":[{"vorschlag_id":"v-1","termin_id":"t-1","art":"probe","titel":"Szene 3","datum":"2026-12-20","von":"10:00","bis":"14:00","raum_id":"r1","produktion_id":"p1","hinweis":"Textbuch","frist":"2026-12-12","personen":["lea"],"ansprech_id":"mia"},{"vorschlag_id":"v-2","termin_id":"t-2","art":"besprechung","titel":"","datum":"2026-12-21","von":"","bis":"","raum_id":"","produktion_id":"","hinweis":"","frist":"2026-12-12","personen":["max"],"ansprech_id":""}],"entfernen":["v-3"]}"#;
        let a: VorschlaegeAbgleich = serde_json::from_str(aus_dispo).unwrap();
        assert!(a.melden.iter().all(VorschlagMelden::ok));
        assert_eq!(a.entfernen, ["v-3"]);
        // Fassung: gleiche Zeichenkette wie vorschlaege.js (fassung).
        assert_eq!(a.melden[0].fassung(), "2026-12-20|10:00|14:00|r1");
        assert_eq!(a.melden[1].fassung(), "2026-12-21|||");
        // Ergebnis-Wörter, die Dispo (abgleichAnwenden) versteht.
        let e = serde_json::to_value(Ergebnis { vorschlag_id: "v-1".into(), ergebnis: "ok" }).unwrap();
        assert_eq!(e, json!({"vorschlag_id": "v-1", "ergebnis": "ok"}));
    }

    #[test]
    fn unbekannte_felder_werden_abgelehnt() {
        let mut v = serde_json::to_value(vorschlag("v1", &["lea"])).unwrap();
        v["notiz"] = json!("INTERN-GEHEIM");
        assert!(serde_json::from_value::<VorschlagMelden>(v).is_err());
        assert!(serde_json::from_value::<VorschlaegeAbgleich>(json!({"melden": [], "neu": 1})).is_err());
    }

    #[tokio::test]
    async fn abgleich_nur_fuer_das_eigene_team() {
        let st = bereit().await;
        let body = serde_json::to_vec(&json!({"melden": [vorschlag("v1", &["lea"])], "entfernen": []})).unwrap();
        // Fremdes Team: hat plan-a nicht geteilt -> 404, nichts gespeichert
        // (Einbruchtest V5: nur für geteilte Pläne).
        let e = vorschlaege_abgleichen(State(st.clone()), kopf(b"team-2"), Path("plan-a".into()), body.clone().into()).await.unwrap_err();
        assert_eq!(e, StatusCode::NOT_FOUND);
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dispo_vorschlag").fetch_one(&st.pool).await.unwrap();
        assert_eq!(n, 0);
        assert!(fuer_person(&st.pool, &gefunden(&st, LEA).await, HEUTE).await.is_empty(), "Team 1 sieht nichts von Team 2");
        // Eigenes Team, aber ein Plan, den es nicht gibt: ebenso 404.
        let e = vorschlaege_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-erfunden".into()), body.clone().into()).await.unwrap_err();
        assert_eq!(e, StatusCode::NOT_FOUND);
        // Geteilter Plan: angenommen.
        let r = vorschlaege_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into()), body.clone().into()).await.unwrap();
        assert_eq!(r.0.ergebnisse[0].ergebnis, "ok");
        // Ohne Ausweis: 401/403.
        assert!(vorschlaege_abgleichen(State(st.clone()), HeaderMap::new(), Path("plan-a".into()), body.into()).await.is_err());
        // Unbekanntes Feld: 422.
        let kaputt = serde_json::to_vec(&json!({"melden": [{"vorschlag_id": "v1", "notiz": "x"}]})).unwrap();
        assert_eq!(vorschlaege_abgleichen(State(st.clone()), kopf(b"team-1"), Path("plan-a".into()), kaputt.into()).await.unwrap_err(), StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[tokio::test]
    async fn person_sieht_nur_eigene_vorschlaege_mit_namen_statt_kennungen() {
        let st = bereit().await;
        assert_eq!(melden(&st, vec![vorschlag("v1", &["lea"]), vorschlag("v2", &["max"])], vec![]).await, ["ok", "ok"]);
        let l = fuer_person(&st.pool, &gefunden(&st, LEA).await, HEUTE).await;
        assert_eq!(l.len(), 1);
        let v = &l[0];
        assert_eq!((v.id.as_str(), v.produktion.as_str(), v.ansprechperson.as_str(), v.fassung.as_str()), ("v1", "Die Möwe", "Mia", F));
        assert_eq!(v.ort.as_ref().unwrap().raum, "Probebühne 2");
        assert_eq!((v.antwort.as_str(), v.frueher.as_str()), ("", ""));
        let text = serde_json::to_string(&l).unwrap();
        assert!(!text.contains("\"max\"") && !text.contains("personen") && !text.contains("geaendert_am"), "keine anderen Gefragten, kein Zeitstempel: {text}");
    }

    #[tokio::test]
    async fn zusagen_absagen_zuruecknehmen() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea", "max"])], vec![]).await;
        let (s, v) = senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await;
        assert_eq!(s, StatusCode::OK);
        assert!(v["gespeichert_am"].as_str().unwrap().starts_with("20"));
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "kann_nicht"})).await.0, StatusCode::OK);
        assert_eq!(zusagen(&st).await, [("v1".into(), "lea".into(), "kann_nicht".into(), F.into())]);
        assert_eq!(fuer_person(&st.pool, &gefunden(&st, LEA).await, HEUTE).await[0].antwort, "kann_nicht");
        // Zurücknehmen
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": ""})).await.0, StatusCode::OK);
        assert!(zusagen(&st).await.is_empty());
        // Für Dispo
        senden(&st, MAX, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await;
        let (ids, z) = fuer_dispo(&st.pool, 1, "plan-a").await.unwrap();
        assert_eq!(ids, ["v1"]);
        assert_eq!((z[0].person_id.as_str(), z[0].wert.as_str(), z[0].fassung.as_str()), ("max", "komme", F));
    }

    #[tokio::test]
    async fn falsche_antworten() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea"]), vorschlag("nur-max", &["max"])], vec![]).await;
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "vielleicht"})).await.0, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "wert": "komme"})).await.0, StatusCode::UNPROCESSABLE_ENTITY, "ohne Fassung");
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "gibts-nicht", "fassung": F, "wert": "komme"})).await.0, StatusCode::GONE);
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "nur-max", "fassung": F, "wert": "komme"})).await.0, StatusCode::GONE, "nicht gefragt");
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": "alt", "wert": "komme"})).await.0, StatusCode::CONFLICT);
        // Freitext hat keinen Platz.
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme", "grund": "GEHEIM"})).await.0, StatusCode::OK);
        let alles: Vec<(String,)> = sqlx::query_as("SELECT wert || fassung || person_id FROM dispo_zusage").fetch_all(&st.pool).await.unwrap();
        assert!(!alles.iter().any(|z| z.0.contains("GEHEIM")));
        // Kaputt, kein JSON-Kopf, zu groß, falscher Link
        assert_eq!(zusage_speichern(&st, &kopf_mit(LEA), b"{kaputt", HEUTE).await.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let mut h = kopf_mit(LEA);
        h.insert(header::CONTENT_TYPE, "text/plain".parse().unwrap());
        assert_eq!(zusage_speichern(&st, &h, b"{}", HEUTE).await.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(zusage_speichern(&st, &kopf_mit(LEA), &vec![b' '; ZUSAGE_MAX_BYTES + 1], HEUTE).await.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(zusage_speichern(&st, &kopf_mit("ZZZZZZZZZZZZZZZZZZZZZZ"), b"{}", HEUTE).await.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn verschoben_alte_antwort_bleibt_als_frueher() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await;
        let mut neu = vorschlag("v1", &["lea"]);
        neu.von = "11:00".into();
        melden(&st, vec![neu.clone()], vec![]).await;
        let v = &fuer_person(&st.pool, &gefunden(&st, LEA).await, HEUTE).await[0];
        assert_eq!((v.antwort.as_str(), v.frueher.as_str()), ("", "komme"));
        assert_eq!(v.fassung, neu.fassung());
        // Alte Fassung -> 409, neue -> ok
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await.0, StatusCode::CONFLICT);
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": neu.fassung(), "wert": "komme"})).await.0, StatusCode::OK);
        // Titel ändern lässt die Antwort gelten.
        let mut titel = neu.clone();
        titel.titel = "Anders".into();
        melden(&st, vec![titel], vec![]).await;
        assert_eq!(fuer_person(&st.pool, &gefunden(&st, LEA).await, HEUTE).await[0].antwort, "komme");
    }

    #[tokio::test]
    async fn aufraeumen() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea", "max"]), vorschlag("v2", &["lea"])], vec![]).await;
        for s in [LEA, MAX] {
            senden(&st, s, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await;
        }
        senden(&st, LEA, json!({"vorschlag_id": "v2", "fassung": F, "wert": "komme"})).await;
        // Max nicht mehr gefragt
        melden(&st, vec![vorschlag("v1", &["lea"])], vec![]).await;
        assert_eq!(zusagen(&st).await.len(), 2);
        // Entfernt (beendet / fest / abgesagt in Dispo)
        assert_eq!(melden(&st, vec![], vec!["v2"]).await, ["ok"]);
        assert_eq!(zusagen(&st).await.len(), 1);
        // Person nicht mehr im Plan
        let mut p = paket(&[]);
        p["personen"] = json!([{"id": "max", "rufname": "Max", "abteilungen": [], "archiviert": false}]);
        personen_aufraeumen(&st.pool, 1, "plan-a", &p).await.unwrap();
        assert!(zusagen(&st).await.is_empty());
        // Plan zurückgezogen
        melden(&st, vec![vorschlag("v3", &["lea"])], vec![]).await;
        plan_loeschen(&st.pool, 1, "plan-a").await.unwrap();
        assert!(fuer_dispo(&st.pool, 1, "plan-a").await.unwrap().0.is_empty());
        // Lange vorbei (60 Tage nach dem Termin)
        melden(&st, vec![vorschlag("v4", &["lea"])], vec![]).await;
        // (Verbindung je Aufruf wieder abgeben: der Test-Speicher hat nur eine.)
        alte_aufraeumen(&mut *st.pool.acquire().await.unwrap(), "2027-02-18").await.unwrap();
        assert_eq!(fuer_dispo(&st.pool, 1, "plan-a").await.unwrap().0, ["v4"], "genau 60 Tage: bleibt");
        alte_aufraeumen(&mut *st.pool.acquire().await.unwrap(), "2027-02-19").await.unwrap();
        assert!(fuer_dispo(&st.pool, 1, "plan-a").await.unwrap().0.is_empty());
    }

    #[tokio::test]
    async fn schon_fest_oder_vorbei_wird_nicht_mehr_gezeigt() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea"])], vec![]).await;
        // Termin schon fest geteilt (Dispo hat den Vorschlag noch nicht entfernt)
        plan_setzen(&st, &paket(&["t-v1"])).await;
        assert!(fuer_person(&st.pool, &gefunden(&st, LEA).await, HEUTE).await.is_empty());
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await.0, StatusCode::GONE);
        plan_setzen(&st, &paket(&[])).await;
        // Vorbei
        let g = gefunden(&st, LEA).await;
        assert!(fuer_person(&st.pool, &g, "2026-12-21").await.is_empty());
        assert_eq!(fuer_person(&st.pool, &g, "2026-12-20").await.len(), 1, "am Termintag noch");
    }

    #[tokio::test]
    async fn handy_seite_und_kalender_abo() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea"]), vorschlag("v2", &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"vorschlag_id": "v2", "fassung": F, "wert": "kann_nicht"})).await;
        // Handy-Seite: beide, mit eigener Antwort.
        let r = oe::seite_antwort(&st, &kopf_mit(LEA), HEUTE).await;
        let b = to_bytes(r.into_body(), 1 << 20).await.unwrap();
        let seite: Value = serde_json::from_slice(&b).unwrap();
        let l = seite["vorschlaege"].as_array().unwrap();
        assert_eq!(l.len(), 2);
        assert_eq!((l[1]["id"].as_str(), l[1]["antwort"].as_str()), (Some("v2"), Some("kann_nicht")));
        // Kalender: nur v1 (v2 abgesagt), vorläufig, UID des Termins.
        let r = oe::kalender_antwort(&st, &HeaderMap::new(), &format!("{LEA_KAL}.ics"), HEUTE).await;
        let ics = String::from_utf8(to_bytes(r.into_body(), 1 << 20).await.unwrap().to_vec()).unwrap();
        assert_eq!(ics.matches("BEGIN:VEVENT").count(), 1);
        assert!(ics.contains(&format!("UID:{}\r\n", crate::dispo_ics::uid("plan-a", "t-v1"))));
        assert!(ics.contains("STATUS:TENTATIVE\r\n"));
        assert!(ics.replace("\r\n ", "").contains("Bitte bis 12.12.2026"));
        // Max sieht nichts davon.
        let r = oe::seite_antwort(&st, &kopf_mit(MAX), HEUTE).await;
        let b = to_bytes(r.into_body(), 1 << 20).await.unwrap();
        assert!(serde_json::from_slice::<Value>(&b).unwrap()["vorschlaege"].as_array().unwrap().is_empty());
    }

    #[tokio::test]
    async fn meldungen_enthalten_zusagen() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea"])], vec![]).await;
        senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await;
        let m = crate::dispo_anfrage::meldungen(&st.pool, 1, "plan-a").await.unwrap();
        assert_eq!(m.vorschlaege, ["v1"]);
        assert_eq!(m.zusagen.len(), 1);
        let fremd = crate::dispo_anfrage::meldungen(&st.pool, 2, "plan-a").await.unwrap();
        assert!(fremd.vorschlaege.is_empty() && fremd.zusagen.is_empty());
    }

    #[tokio::test]
    async fn bremse_je_link() {
        let st = bereit().await;
        melden(&st, vec![vorschlag("v1", &["lea"])], vec![]).await;
        for _ in 0..SPEICHERN_MAX {
            senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await;
        }
        assert_eq!(senden(&st, LEA, json!({"vorschlag_id": "v1", "fassung": F, "wert": "komme"})).await.0, StatusCode::TOO_MANY_REQUESTS);
    }
}
