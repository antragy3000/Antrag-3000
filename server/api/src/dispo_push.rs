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
    schema_sammeln_anlegen(pool).await?;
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
    // Gesammeltes (B1b) nur für Personen, die noch eine Push-Adresse haben.
    sqlx::query(
        "DELETE FROM dispo_push_stand WHERE NOT EXISTS (
            SELECT 1 FROM dispo_push p WHERE p.konto_id = dispo_push_stand.konto_id
              AND p.plan_id = dispo_push_stand.plan_id AND p.person_id = dispo_push_stand.person_id)",
    )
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
        for sql in [
            "DELETE FROM dispo_push WHERE konto_id = ? AND plan_id = ? AND person_id = ?",
            "DELETE FROM dispo_push_stand WHERE konto_id = ? AND plan_id = ? AND person_id = ?",
        ] {
            sqlx::query(sql).bind(konto_id).bind(plan_id).bind(p).execute(pool).await?;
        }
    }
    Ok(())
}

// ---- Teil 2 (Push B1b): erkennen, was für wen neu ist, und sammeln -------------
//
// WAS eine Meldung auslöst (Nutzer 07.12.2026, PB2 = a + b), immer nur für
// das, was die Person auf ihrer Handy-Seite auch SIEHT:
//   - fester Termin neu / geändert / weg („abgesagt“) – beim Teilen des Plans,
//     alter und neuer Stand mit derselben Sicht (termine_von, gleiches „heute“);
//   - Terminvorschlag neu (oder Person neu gefragt) / verschoben (andere
//     Fassung: Datum, Uhrzeit, Raum);
//   - Verfügbarkeits-Anfrage neu (oder Person neu gefragt);
//   - eigene Raumbuchung von der Disposition abgesagt (dispo_buchung.rs).
// Was in der Meldung steht, ist nur die ART (Codes in ARTEN) – das Handy
// macht daraus den Text („Neuer Termin“ …). Nie Titel, Datum, Ort, Namen.
//
// WARUM sammeln: Dispo teilt oft mehrmals hintereinander (jede Änderung).
// Eine Meldung geht frühestens RUHE_S nach dem ersten Neuen raus und
// höchstens eine je Person alle ABSTAND_S – alles dazwischen kommt in DIE
// eine Meldung („Neuer Termin · Neue Anfrage“).
//
// Vorgemerkt wird nur für Personen, die Meldungen eingeschaltet haben.
// Fehler beim Vormerken lassen das Teilen nie scheitern.

/// Arten einer Meldung, in dieser Reihenfolge (das Handy baut den Text, B2).
pub const ARTEN: [&str; 7] = ["termin_neu", "termin_geaendert", "termin_abgesagt", "vorschlag_neu", "vorschlag_geaendert", "anfrage_neu", "buchung_abgesagt"];
/// So lange nach dem ersten Neuen wartet der Server, ob noch mehr kommt.
pub const RUHE_S: i64 = 120;
/// Höchstens eine Meldung je Person in so vielen Sekunden (Plan: 10 Minuten).
pub const ABSTAND_S: i64 = 600;
/// Offenes, das länger liegt (Versand war aus), wird nicht mehr gemeldet.
pub const LIEGEN_S: i64 = 24 * 60 * 60;
/// So viele Zeichen des Link-Fingerabdrucks stehen in der Meldung.
pub const LINK_ZEICHEN: usize = 16;

pub async fn schema_sammeln_anlegen(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    // arten: Komma-Liste aus ARTEN ("" = nichts offen). erstes_am: wann das
    // erste noch offene Neue kam. zuletzt_am: wann zuletzt gemeldet.
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS dispo_push_stand (
            konto_id INTEGER NOT NULL REFERENCES konto(id),
            plan_id TEXT NOT NULL,
            person_id TEXT NOT NULL,
            arten TEXT NOT NULL DEFAULT '',
            erstes_am TEXT,
            zuletzt_am TEXT,
            PRIMARY KEY (konto_id, plan_id, person_id)
        )",
    )
    .execute(pool)
    .await?;
    Ok(())
}

/// Das, was an einem festen Termin für die Person zählt. Nicht dabei: der
/// Titel der Produktion und der Name der Abendspielleitung – deren Umbenennen
/// soll nicht bei allen Beteiligten eine Meldung auslösen. Der Ort zählt mit
/// (so, wie die Seite ihn zeigt): Auch eine neue Adresse der Spielstätte ist
/// für die Person eine Änderung.
/// Probenablauf (PP8): Es zählt, was sie selbst davon sieht – ihre Zeit und
/// ihre Blöcke, auch das erste Freigeben. Ändert sich nur ein Block anderer,
/// bekommt sie nichts. Szenen zählen über ihre Kennung: Umbenennen weckt
/// niemanden. Wer die ganze Probe da ist und keinen eigenen Block hat, für den
/// ändert ein Ablauf nichts – er zählt dann wie „kein Ablauf“.
fn kern(t: &oe::TerminOeffentlich) -> impl PartialEq + '_ {
    let ablauf = t.ablauf.as_ref().filter(|a| !a.ganz || a.bloecke.iter().any(|b| b.art != "pause")).map(|a| {
        let bloecke: Vec<_> = a.bloecke.iter().map(|b| (b.art, &b.von, &b.bis, &b.szenen_ids, &b.inhalt, &b.hinweis)).collect();
        (&a.von, &a.bis, a.ganz, bloecke)
    });
    (&t.art, &t.titel, &t.datum, &t.von, &t.bis, &t.hinweis, &t.ort, t.abendspielleitung, ablauf)
}

/// Feste Termine EINER Person vorher/nachher: welche Arten sind neu?
/// Ein Termin, der aus ihrer Sicht verschwindet (abgesagt, gelöscht oder sie
/// ist nicht mehr dabei), zählt als „termin_abgesagt“.
/// Nur Termine ab heute: Wer einen vergangenen Termin nachträgt oder
/// berichtigt, soll niemanden wecken.
pub fn termine_vergleichen(alt: &Value, neu: &Value, person_id: &str, heute: &str) -> Vec<&'static str> {
    let ab_heute = |p: &Value| -> Vec<oe::TerminOeffentlich> {
        oe::termine_von(p, person_id, heute).into_iter().filter(|t| t.datum.as_str() >= heute).collect()
    };
    let vorher = ab_heute(alt);
    let nachher = ab_heute(neu);
    let mut arten = Vec::new();
    for t in &nachher {
        match vorher.iter().find(|a| a.id == t.id) {
            None => arten.push("termin_neu"),
            Some(a) if kern(a) != kern(t) => arten.push("termin_geaendert"),
            Some(_) => {}
        }
    }
    if vorher.iter().any(|a| !nachher.iter().any(|t| t.id == a.id)) {
        arten.push("termin_abgesagt");
    }
    arten
}

/// Ein Vorschlag vorher (Fassung + Gefragte, None = neu) und nachher: wer
/// bekommt welche Art? Wer nicht mehr gefragt ist, bekommt nichts.
pub fn vorschlag_vergleichen(alt: Option<(&str, &[String])>, fassung: &str, personen: &[String]) -> Vec<(String, &'static str)> {
    personen
        .iter()
        .filter_map(|p| match alt {
            Some((alt_fassung, alt_personen)) if alt_personen.contains(p) => {
                (alt_fassung != fassung).then(|| (p.clone(), "vorschlag_geaendert"))
            }
            _ => Some((p.clone(), "vorschlag_neu")),
        })
        .collect()
}

/// Eine Anfrage vorher (Gefragte, None = neu) und nachher: wer ist neu gefragt?
pub fn anfrage_vergleichen(alt: Option<&[String]>, personen: &[String]) -> Vec<String> {
    personen.iter().filter(|p| !alt.is_some_and(|a| a.contains(p))).cloned().collect()
}

/// Arten zusammenführen: jede höchstens einmal, in der Reihenfolge von ARTEN.
fn arten_vereinen(bisher: &str, dazu: &[&str]) -> String {
    ARTEN
        .iter()
        .filter(|a| bisher.split(',').any(|b| b == **a) || dazu.contains(a))
        .copied()
        .collect::<Vec<_>>()
        .join(",")
}

/// Für eine Person Arten vormerken – nur, wenn sie Meldungen eingeschaltet hat.
pub async fn vormerken(
    verbindung: &mut sqlx::SqliteConnection,
    konto_id: i64,
    plan_id: &str,
    person_id: &str,
    arten: &[&str],
) -> Result<(), sqlx::Error> {
    if arten.is_empty() {
        return Ok(());
    }
    let an: Option<i64> = sqlx::query_scalar("SELECT 1 FROM dispo_push WHERE konto_id = ? AND plan_id = ? AND person_id = ? LIMIT 1")
        .bind(konto_id)
        .bind(plan_id)
        .bind(person_id)
        .fetch_optional(&mut *verbindung)
        .await?;
    if an.is_none() {
        return Ok(());
    }
    let bisher: Option<String> = sqlx::query_scalar("SELECT arten FROM dispo_push_stand WHERE konto_id = ? AND plan_id = ? AND person_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .bind(person_id)
        .fetch_optional(&mut *verbindung)
        .await?;
    let neu = arten_vereinen(bisher.as_deref().unwrap_or(""), arten);
    sqlx::query(
        "INSERT INTO dispo_push_stand (konto_id, plan_id, person_id, arten, erstes_am) VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(konto_id, plan_id, person_id) DO UPDATE SET
            arten = excluded.arten,
            erstes_am = CASE WHEN dispo_push_stand.arten = '' THEN excluded.erstes_am ELSE dispo_push_stand.erstes_am END",
    )
    .bind(konto_id)
    .bind(plan_id)
    .bind(person_id)
    .bind(&neu)
    .execute(&mut *verbindung)
    .await?;
    Ok(())
}

/// Plan geteilt (dispo.rs): feste Termine aller Personen mit Meldungen
/// vergleichen. Ohne alten Stand (erstes Teilen) gibt es nichts zu melden.
pub async fn plan_geteilt(pool: &SqlitePool, konto_id: i64, plan_id: &str, alt: &Value, neu: &Value, heute: &str) -> Result<(), sqlx::Error> {
    let personen: Vec<String> = sqlx::query_scalar("SELECT DISTINCT person_id FROM dispo_push WHERE konto_id = ? AND plan_id = ?")
        .bind(konto_id)
        .bind(plan_id)
        .fetch_all(pool)
        .await?;
    if personen.is_empty() {
        return Ok(());
    }
    let mut verbindung = pool.acquire().await?;
    for p in personen {
        let arten = termine_vergleichen(alt, neu, &p, heute);
        vormerken(&mut verbindung, konto_id, plan_id, &p, &arten).await?;
    }
    Ok(())
}

/// Eine Zustellung beim Push-Dienst ging …
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Zustellung {
    /// … durch (oder ist unterwegs).
    Ok,
    /// … ins Leere: Diese Push-Adresse gibt es nicht mehr (404/410) -> löschen.
    Weg,
    /// … schief (Netz, Dienst gestört) – die Meldung fällt aus, die Adresse bleibt.
    Fehler(Grund),
}

/// Warum eine Zustellung schiefging – nur fürs Protokoll.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Clone, Copy)]
pub enum Grund {
    /// Der Push-Dienst hat abgelehnt: seine HTTP-Nummer (z. B. 403, 429, 500).
    Http(u16),
    /// Keine Antwort in der Zeitgrenze.
    Zeit,
    /// Push-Dienst nicht erreicht (Netz, Name, Zertifikat).
    Netz,
    /// Verschlüsseln/Ausweisen ging auf diesem Server schief.
    Intern,
}

/// Was ein Durchlauf zugestellt hat – nur Zahlen.
#[derive(Debug, Default, PartialEq)]
pub struct Bericht {
    /// Vom Push-Dienst angenommen.
    pub ok: usize,
    /// Push-Adresse gab es nicht mehr (gelöscht).
    pub weg: usize,
    pub fehler: std::collections::BTreeMap<Grund, usize>,
}

impl Bericht {
    fn zaehlen(&mut self, z: Zustellung) {
        match z {
            Zustellung::Ok => self.ok += 1,
            Zustellung::Weg => self.weg += 1,
            Zustellung::Fehler(g) => *self.fehler.entry(g).or_default() += 1,
        }
    }

    /// Eine Zeile fürs Server-Protokoll; None, wenn nichts zu verschicken war.
    /// WARUM: Kommt eine Meldung nicht an, sieht man sonst nicht, ob der
    /// Server sie verschickt hat und was der Push-Dienst dazu sagt.
    /// Es stehen NUR Zahlen darin: nie Push-Adresse, Link, Person, Team, Plan
    /// oder Art – auch nicht der Fehlertext von reqwest (der nennt die Adresse).
    pub fn zeile(&self) -> Option<String> {
        if *self == Bericht::default() {
            return None;
        }
        let fehler: usize = self.fehler.values().sum();
        let mut s = format!("Dispo-Meldungen: {} angenommen, {} Adressen ungültig (gelöscht), {fehler} fehlgeschlagen", self.ok, self.weg);
        if fehler > 0 {
            let gruende: Vec<String> = self
                .fehler
                .iter()
                .map(|(g, n)| match g {
                    Grund::Http(nr) => format!("HTTP {nr}: {n}"),
                    Grund::Zeit => format!("keine Antwort: {n}"),
                    Grund::Netz => format!("nicht erreicht: {n}"),
                    Grund::Intern => format!("Fehler im Server: {n}"),
                })
                .collect();
            s += &format!(" ({})", gruende.join(", "));
        }
        Some(s + ".")
    }
}

/// Wohin und womit: eine gespeicherte Push-Adresse samt Handy-Schlüsseln.
#[derive(Debug, Clone)]
pub struct Ziel {
    pub adresse: String,
    pub p256dh: String,
    pub auth: String,
}

/// Wer Meldungen tatsächlich zustellt. In B1c: verschlüsselt (RFC 8291) beim
/// Push-Dienst abliefern. In den Tests: eine Attrappe, die nur mitschreibt.
pub trait Versand {
    fn senden(&self, ziel: &Ziel, nutzlast: &[u8]) -> impl std::future::Future<Output = Zustellung> + Send;
}

/// Was im verschlüsselten Inhalt steht: welcher Link (das Handy kann Links
/// mehrerer Theater kennen) und welche Arten. Mehr nicht.
/// `link` = die ersten LINK_ZEICHEN Zeichen des Fingerabdrucks (SHA-256) des
/// Seiten-Schlüssels: Das Handy rechnet ihn aus seinem Link nach. Die interne
/// Link-Kennung kennt das Handy nicht (die Seite verrät sie bewusst nicht).
#[derive(serde::Serialize)]
struct Nutzlast<'a> {
    v: u8,
    link: &'a str,
    arten: Vec<&'a str>,
}

/// Ein Durchlauf (B1c: jede Minute): fällige Meldungen bauen und zustellen.
/// `jetzt` wie SQLite: "JJJJ-MM-TT HH:MM:SS" (UTC). Gibt zurück, wie viele
/// Zustellungen geklappt haben und wie viele nicht.
pub async fn durchlauf<V: Versand>(pool: &SqlitePool, versand: &V, jetzt: &str) -> Result<Bericht, sqlx::Error> {
    aufraeumen(pool, jetzt.get(..10).unwrap_or(jetzt)).await?;
    // Was länger als LIEGEN_S offen ist (z. B. weil der Versand eine Weile aus
    // war), ist keine Neuigkeit mehr: verwerfen statt alles auf einmal melden.
    sqlx::query("UPDATE dispo_push_stand SET arten = '', erstes_am = NULL WHERE arten != '' AND erstes_am < datetime(?, ?)")
        .bind(jetzt)
        .bind(format!("-{LIEGEN_S} seconds"))
        .execute(pool)
        .await?;
    let faellig = sqlx::query_as::<_, (i64, String, String, String)>(
        "SELECT konto_id, plan_id, person_id, arten FROM dispo_push_stand
         WHERE arten != '' AND erstes_am <= datetime(?, ?)
           AND (zuletzt_am IS NULL OR zuletzt_am <= datetime(?, ?))",
    )
    .bind(jetzt)
    .bind(format!("-{RUHE_S} seconds"))
    .bind(jetzt)
    .bind(format!("-{ABSTAND_S} seconds"))
    .fetch_all(pool)
    .await?;
    let mut bericht = Bericht::default();
    for (konto_id, plan_id, person_id, arten) in faellig {
        // Erst als gemeldet eintragen: Was während des Zustellens neu
        // dazukommt, wartet dann richtig auf die nächste Meldung.
        sqlx::query("UPDATE dispo_push_stand SET arten = '', erstes_am = NULL, zuletzt_am = ? WHERE konto_id = ? AND plan_id = ? AND person_id = ?")
            .bind(jetzt)
            .bind(konto_id)
            .bind(&plan_id)
            .bind(&person_id)
            .execute(pool)
            .await?;
        let ziele = sqlx::query_as::<_, (String, String, String, String, String)>(
            "SELECT p.link_id, p.adresse, p.p256dh, p.auth, l.seite_hash FROM dispo_push p
             JOIN dispo_link l ON l.konto_id = p.konto_id AND l.link_id = p.link_id
             WHERE p.konto_id = ? AND p.plan_id = ? AND p.person_id = ? AND l.seite_hash IS NOT NULL",
        )
        .bind(konto_id)
        .bind(&plan_id)
        .bind(&person_id)
        .fetch_all(pool)
        .await?;
        for (link_id, adresse, p256dh, auth, seite_hash) in ziele {
            let inhalt = Nutzlast { v: 1, link: seite_hash.get(..LINK_ZEICHEN).unwrap_or(""), arten: arten.split(',').filter(|a| ARTEN.contains(a)).collect() };
            let Ok(nutzlast) = serde_json::to_vec(&inhalt) else { continue };
            let z = versand.senden(&Ziel { adresse: adresse.clone(), p256dh, auth }, &nutzlast).await;
            bericht.zaehlen(z);
            if z == Zustellung::Weg {
                sqlx::query("DELETE FROM dispo_push WHERE konto_id = ? AND link_id = ? AND adresse = ?")
                    .bind(konto_id)
                    .bind(&link_id)
                    .bind(&adresse)
                    .execute(pool)
                    .await?;
            }
        }
    }
    Ok(bericht)
}

// ---- Teil 3 (Push B1c): verschlüsseln und zustellen -----------------------------
//
// WIE eine Meldung aufs Handy kommt:
//   1. Der Server verschlüsselt den kleinen Inhalt ({"v":1,"link":…,"arten":[…]})
//      mit den zwei öffentlichen Schlüsseln des Handys (RFC 8291). Lesen kann
//      ihn danach nur dieses Handy – nicht der Push-Dienst.
//   2. Er weist sich beim Push-Dienst mit SEINEM Schlüssel aus (VAPID, RFC
//      8292). Das Handy hat beim Einschalten den öffentlichen Teil davon
//      bekommen und nimmt nur Meldungen an, die damit unterschrieben sind.
//   3. Er schickt das Ganze per HTTPS an die Push-Adresse (Google, Apple,
//      Mozilla oder Microsoft); die stellen es dem Handy zu.
//
// Der Server-Schlüssel steht in der .env (DISPO_VAPID_SCHLUESSEL, erzeugt mit
// `server vapid`). Fehlt er, ist das Ganze aus: kein Durchlauf, die Handy-Seite
// bekommt keinen öffentlichen Schlüssel und bietet das Einschalten nicht an.
// WICHTIG: Den Schlüssel nie wechseln – sonst nehmen die Handys keine
// Meldungen mehr an, bis jede Person neu einschaltet.

/// Wer sich beim Push-Dienst ausweist (Pflicht bei Apple): die Adresse des
/// Dienstes, nie eine private E-Mail. Überschreibbar mit DISPO_VAPID_KONTAKT.
pub const KONTAKT_STANDARD: &str = "https://sync.antrag3000.de";
/// So lange darf der Push-Dienst eine Meldung aufheben, wenn das Handy aus ist.
const AUFHEBEN: std::time::Duration = std::time::Duration::from_secs(12 * 60 * 60);
/// Längste Wartezeit auf einen Push-Dienst.
const ZEITLIMIT: std::time::Duration = std::time::Duration::from_secs(10);
/// Größter Inhalt einer Meldung (Push-Dienste: 4 KB samt Verschlüsselung).
const NUTZLAST_MAX: usize = 3000;
/// Alle so viele Sekunden ein Durchlauf.
const TAKT_S: u64 = 60;

use web_push_native::jwt_simple::algorithms::{ECDSAP256PublicKeyLike as _, ES256KeyPair};

/// Der Schlüssel, mit dem sich der Server beim Push-Dienst ausweist.
pub struct ServerSchluessel {
    paar: ES256KeyPair,
    /// Öffentlicher Teil (base64url, 65 Byte) – den bekommt die Handy-Seite.
    oeffentlich: String,
}

fn b64u(b: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

/// Aus dem Text in der .env (base64url, 32 Byte). None bei allem anderen.
pub fn schluessel_lesen(text: &str) -> Option<ServerSchluessel> {
    let roh = schluessel_ok(text.trim(), 32)?;
    let paar = ES256KeyPair::from_bytes(&roh).ok()?;
    let oeffentlich = b64u(&paar.public_key().public_key().to_bytes_uncompressed());
    Some(ServerSchluessel { paar, oeffentlich })
}

/// Neuen Schlüssel erzeugen (`server vapid`): (für die .env, öffentlicher Teil).
pub fn schluessel_erzeugen() -> (String, String) {
    let paar = ES256KeyPair::generate();
    let privat = b64u(&paar.to_bytes());
    let oeffentlich = b64u(&paar.public_key().public_key().to_bytes_uncompressed());
    (privat, oeffentlich)
}

static SCHLUESSEL: std::sync::OnceLock<Option<ServerSchluessel>> = std::sync::OnceLock::new();

/// Der Schlüssel aus DISPO_VAPID_SCHLUESSEL (einmal gelesen). None = aus.
pub fn server_schluessel() -> Option<&'static ServerSchluessel> {
    SCHLUESSEL
        .get_or_init(|| std::env::var("DISPO_VAPID_SCHLUESSEL").ok().and_then(|s| schluessel_lesen(&s)))
        .as_ref()
}

/// Öffentlicher Teil für die Handy-Seite ("" = Meldungen sind aus).
pub fn oeffentlicher_schluessel() -> String {
    server_schluessel().map(|s| s.oeffentlich.clone()).unwrap_or_default()
}

/// Der echte Versand: verschlüsseln, ausweisen, per HTTPS abliefern.
pub struct PushVersand {
    client: reqwest::Client,
    schluessel: &'static ServerSchluessel,
    kontakt: String,
}

impl PushVersand {
    pub fn neu(schluessel: &'static ServerSchluessel, kontakt: String) -> Result<Self, reqwest::Error> {
        // Keine Weiterleitungen (die Adresse wurde geprüft – eine Weiterleitung
        // könnte woandershin führen), nur https, kurze Zeitgrenzen.
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .https_only(true)
            .connect_timeout(ZEITLIMIT)
            .timeout(ZEITLIMIT)
            .build()?;
        Ok(PushVersand { client, schluessel, kontakt })
    }

    /// Die fertige (verschlüsselte, unterschriebene) Anfrage.
    /// Err(Weg): Die gespeicherte Push-Adresse ist unbrauchbar (Adresse oder
    /// Handy-Schlüssel kaputt) – sie darf weg.
    /// Err(Fehler): Verschlüsseln/Ausweisen ging auf DIESER Seite schief –
    /// dann bleibt jede Adresse stehen (sonst löschte ein Server-Fehler alle).
    pub fn bauen(&self, ziel: &Ziel, nutzlast: &[u8]) -> Result<axum::http::Request<Vec<u8>>, Zustellung> {
        use web_push_native::{p256::PublicKey, WebPushBuilder};
        // Noch einmal prüfen, auch wenn es beim Speichern schon geprüft wurde.
        // Push-Dienste nehmen höchstens 4 KB an; unser Inhalt ist winzig.
        if nutzlast.len() > NUTZLAST_MAX {
            return Err(Zustellung::Fehler(Grund::Intern));
        }
        if !adresse_ok(&ziel.adresse) {
            return Err(Zustellung::Weg);
        }
        let uri: axum::http::Uri = ziel.adresse.parse().map_err(|_| Zustellung::Weg)?;
        let handy = PublicKey::from_sec1_bytes(&schluessel_ok(&ziel.p256dh, 65).ok_or(Zustellung::Weg)?).map_err(|_| Zustellung::Weg)?;
        let auth: [u8; 16] = schluessel_ok(&ziel.auth, 16).ok_or(Zustellung::Weg)?.try_into().map_err(|_| Zustellung::Weg)?;
        WebPushBuilder::new(uri, handy, auth)
            .with_valid_duration(AUFHEBEN)
            .with_vapid(&self.schluessel.paar, &self.kontakt)
            .build(nutzlast.to_vec())
            .map_err(|_| Zustellung::Fehler(Grund::Intern))
    }
}

impl Versand for PushVersand {
    fn senden(&self, ziel: &Ziel, nutzlast: &[u8]) -> impl std::future::Future<Output = Zustellung> + Send {
        let anfrage = self.bauen(ziel, nutzlast);
        let client = self.client.clone();
        async move {
            match anfrage {
                Ok(anfrage) => zustellen(&client, anfrage).await,
                Err(z) => z,
            }
        }
    }
}

/// Die fertige Anfrage abschicken und die Antwort des Push-Dienstes deuten:
/// 2xx angenommen · 404/410 „diese Adresse gibt es nicht mehr“ · alles
/// andere (auch Weiterleitungen, die nicht befolgt werden) ein Fehler.
async fn zustellen(client: &reqwest::Client, anfrage: axum::http::Request<Vec<u8>>) -> Zustellung {
    let (mut teile, inhalt) = anfrage.into_parts();
    // Die Länge setzt reqwest selbst aus dem Inhalt.
    teile.headers.remove(axum::http::header::CONTENT_LENGTH);
    let antwort = client.post(teile.uri.to_string()).headers(teile.headers).body(inhalt).send().await;
    match antwort.map(|a| a.status().as_u16()) {
        Ok(200..=299) => Zustellung::Ok,
        Ok(404 | 410) => Zustellung::Weg,
        Ok(nr) => Zustellung::Fehler(Grund::Http(nr)),
        Err(e) if e.is_timeout() => Zustellung::Fehler(Grund::Zeit),
        Err(_) => Zustellung::Fehler(Grund::Netz),
    }
}

/// Beim Start (main.rs): jede Minute ein Durchlauf – nur mit Server-Schlüssel.
pub fn versand_starten(pool: SqlitePool) {
    let Some(schluessel) = server_schluessel() else {
        println!("Dispo-Meldungen aufs Handy: aus (DISPO_VAPID_SCHLUESSEL fehlt oder ist ungültig).");
        return;
    };
    let kontakt = std::env::var("DISPO_VAPID_KONTAKT")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("https://") || s.starts_with("mailto:"))
        .unwrap_or_else(|| KONTAKT_STANDARD.to_string());
    let versand = match PushVersand::neu(schluessel, kontakt) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("Dispo-Meldungen aufs Handy: aus ({e}).");
            return;
        }
    };
    println!("Dispo-Meldungen aufs Handy: an.");
    tokio::spawn(async move {
        let mut takt = tokio::time::interval(std::time::Duration::from_secs(TAKT_S));
        loop {
            takt.tick().await;
            let jetzt: Result<String, _> = sqlx::query_scalar("SELECT datetime('now')").fetch_one(&pool).await;
            let ergebnis = match jetzt {
                Ok(jetzt) => durchlauf(&pool, &versand, &jetzt).await,
                Err(e) => Err(e),
            };
            // Nur Zahlen bzw. die Art des Fehlers, nie Adressen oder Inhalte.
            match ergebnis {
                Ok(bericht) => {
                    if let Some(zeile) = bericht.zeile() {
                        println!("{zeile}");
                    }
                }
                Err(e) => eprintln!("Dispo-Meldungen: Durchlauf fehlgeschlagen ({e})."),
            }
        }
    });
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

    // ---- B1b ----

    fn termin(id: &str, datum: &str, von: &str, status: &str, personen: &[&str]) -> Value {
        json!({"id": id, "art": "probe", "titel": "Szene 3", "datum": datum, "von": von, "bis": "14:00",
               "status": status, "personen": personen, "produktion_id": "p1"})
    }
    fn mit_terminen(termine: Vec<Value>, produktion: &str) -> Value {
        let mut p = paket(&[("lea", false), ("max", false)]);
        p["termine"] = json!(termine);
        p["produktionen"] = json!([{"id": "p1", "titel": produktion, "archiviert": false}]);
        p
    }

    #[test]
    fn feste_termine_vergleichen() {
        let alt = mit_terminen(
            vec![
                termin("t1", "2026-12-20", "10:00", "fest", &["lea"]),
                termin("t2", "2026-12-21", "10:00", "fest", &["lea", "max"]),
                termin("t3", "2026-12-22", "10:00", "fest", &["max"]),
                termin("t4", "2026-12-23", "10:00", "entwurf", &["lea"]),
            ],
            "Die Möwe",
        );
        assert!(termine_vergleichen(&alt, &alt, "lea", HEUTE).is_empty(), "nichts geändert");
        let umbenannt = mit_terminen(alt["termine"].as_array().unwrap().clone(), "Möwe (neu)");
        assert!(termine_vergleichen(&alt, &umbenannt, "lea", HEUTE).is_empty(), "Produktion umbenannt: keine Meldung");

        let neu = mit_terminen(
            vec![
                termin("t1", "2026-12-20", "11:00", "fest", &["lea"]),     // verschoben
                termin("t2", "2026-12-21", "10:00", "fest", &["max"]),     // Lea nicht mehr dabei
                termin("t3", "2026-12-22", "10:00", "abgesagt", &["max"]), // abgesagt (nur Max)
                termin("t4", "2026-12-23", "10:00", "entwurf", &["lea"]),  // Entwurf bleibt unsichtbar
                termin("t5", "2026-12-24", "10:00", "fest", &["lea"]),     // neu
            ],
            "Die Möwe",
        );
        assert_eq!(termine_vergleichen(&alt, &neu, "lea", HEUTE), vec!["termin_geaendert", "termin_neu", "termin_abgesagt"]);
        assert_eq!(termine_vergleichen(&alt, &neu, "max", HEUTE), vec!["termin_abgesagt"]);
        // Entwurf wird fest -> „neu“ (Vorschlag festgemacht).
        let fest = mit_terminen(vec![termin("t4", "2026-12-23", "10:00", "fest", &["lea"])], "Die Möwe");
        let entwurf = mit_terminen(vec![termin("t4", "2026-12-23", "10:00", "entwurf", &["lea"])], "Die Möwe");
        assert_eq!(termine_vergleichen(&entwurf, &fest, "lea", HEUTE), vec!["termin_neu"]);
        // Vergangene Termine zählen nicht – auch nicht die von letzter Woche,
        // die die Seite noch zeigt (nachgetragen, berichtigt, gelöscht).
        let leer = mit_terminen(vec![], "Die Möwe");
        for datum in ["2026-01-05", "2026-12-04", "2026-12-10"] {
            let vorbei = mit_terminen(vec![termin("t0", datum, "10:00", "fest", &["lea"])], "Die Möwe");
            let berichtigt = mit_terminen(vec![termin("t0", datum, "09:00", "fest", &["lea"])], "Die Möwe");
            assert!(termine_vergleichen(&vorbei, &leer, "lea", HEUTE).is_empty(), "{datum} gelöscht");
            assert!(termine_vergleichen(&leer, &vorbei, "lea", HEUTE).is_empty(), "{datum} nachgetragen");
            assert!(termine_vergleichen(&vorbei, &berichtigt, "lea", HEUTE).is_empty(), "{datum} berichtigt");
        }
        // Heute zählt noch.
        let heute_t = mit_terminen(vec![termin("t0", HEUTE, "10:00", "fest", &["lea"])], "Die Möwe");
        assert_eq!(termine_vergleichen(&leer, &heute_t, "lea", HEUTE), vec!["termin_neu"]);
    }

    #[test]
    fn vorschlaege_und_anfragen_vergleichen() {
        let s = |l: &[&str]| l.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            vorschlag_vergleichen(None, "f1", &s(&["lea", "max"])),
            vec![("lea".into(), "vorschlag_neu"), ("max".into(), "vorschlag_neu")]
        );
        let alt = s(&["lea", "max"]);
        assert!(vorschlag_vergleichen(Some(("f1", &alt)), "f1", &s(&["lea", "max"])).is_empty(), "gleich: nichts");
        assert_eq!(
            vorschlag_vergleichen(Some(("f1", &alt)), "f2", &s(&["lea", "mia"])),
            vec![("lea".into(), "vorschlag_geaendert"), ("mia".into(), "vorschlag_neu")],
            "Max nicht mehr gefragt: nichts"
        );
        assert_eq!(anfrage_vergleichen(None, &s(&["lea"])), s(&["lea"]));
        assert_eq!(anfrage_vergleichen(Some(&alt), &s(&["lea", "max", "mia"])), s(&["mia"]));
        assert_eq!(arten_vereinen("anfrage_neu,termin_neu", &["termin_abgesagt", "termin_neu"]), "termin_neu,termin_abgesagt,anfrage_neu");
        assert_eq!(arten_vereinen("", &["Unsinn"]), "");
    }

    /// Schreibt nur mit, was zugestellt würde.
    struct Attrappe {
        antwort: Zustellung,
        gesendet: std::sync::Mutex<Vec<(String, Value)>>,
    }
    impl Attrappe {
        fn neu(antwort: Zustellung) -> Self {
            Attrappe { antwort, gesendet: std::sync::Mutex::new(Vec::new()) }
        }
        fn liste(&self) -> Vec<(String, Value)> {
            self.gesendet.lock().unwrap().clone()
        }
    }
    impl Versand for Attrappe {
        fn senden(&self, ziel: &Ziel, nutzlast: &[u8]) -> impl std::future::Future<Output = Zustellung> + Send {
            self.gesendet.lock().unwrap().push((ziel.adresse.clone(), serde_json::from_slice(nutzlast).unwrap()));
            let a = self.antwort;
            async move { a }
        }
    }

    /// Zeitpunkt relativ zu jetzt, wie SQLite ihn schreibt.
    async fn zeit(st: &AppState, verschiebung: &str) -> String {
        sqlx::query_scalar("SELECT datetime('now', ?)").bind(verschiebung).fetch_one(&st.pool).await.unwrap()
    }

    async fn merken(st: &AppState, person: &str, arten: &[&str]) {
        vormerken(&mut st.pool.acquire().await.unwrap(), 1, "plan-a", person, arten).await.unwrap();
    }

    async fn offen(st: &AppState) -> Vec<(String, String)> {
        sqlx::query_as("SELECT person_id, arten FROM dispo_push_stand ORDER BY person_id").fetch_all(&st.pool).await.unwrap()
    }

    #[tokio::test]
    async fn vormerken_nur_mit_eingeschalteten_meldungen() {
        let st = bereit().await;
        merken(&st, "lea", &["termin_neu"]).await;
        assert!(offen(&st).await.is_empty(), "Lea hat Meldungen nicht an");
        senden(&st, LEA, an(ADR_1)).await;
        merken(&st, "lea", &["anfrage_neu"]).await;
        merken(&st, "lea", &["termin_neu", "anfrage_neu"]).await;
        assert_eq!(offen(&st).await, vec![("lea".into(), "termin_neu,anfrage_neu".into())]);
        // Ausschalten -> beim Aufräumen fällt auch das Gesammelte weg.
        senden(&st, LEA, json!({"an": false, "adresse": ADR_1})).await;
        aufraeumen(&st.pool, HEUTE).await.unwrap();
        assert!(offen(&st).await.is_empty());
    }

    #[tokio::test]
    async fn sammeln_ruhe_und_abstand() {
        let st = bereit().await;
        senden(&st, LEA, an(ADR_1)).await;
        senden(&st, LEA, an(ADR_2)).await;
        merken(&st, "lea", &["termin_geaendert"]).await;
        let v = Attrappe::neu(Zustellung::Ok);

        assert_eq!(durchlauf(&st.pool, &v, &zeit(&st, "+60 seconds").await).await.unwrap().ok, 0, "noch in der Ruhezeit");
        let t1 = zeit(&st, "+3 minutes").await;
        assert_eq!(durchlauf(&st.pool, &v, &t1).await.unwrap().ok, 2, "beide Geräte");
        let erste = v.liste();
        assert_eq!(erste[0].1, json!({"v": 1, "link": &oe::fingerabdruck(LEA)[..LINK_ZEICHEN], "arten": ["termin_geaendert"]}), "nur Link-Kürzel und Art");
        assert!(offen(&st).await[0].1.is_empty());

        // Gleich danach Neues: wartet den Abstand (10 Minuten) ab.
        merken(&st, "lea", &["anfrage_neu"]).await;
        merken(&st, "lea", &["termin_neu"]).await;
        assert_eq!(durchlauf(&st.pool, &v, &zeit(&st, "+6 minutes").await).await.unwrap().ok, 0, "zu kurz nach der letzten");
        assert_eq!(durchlauf(&st.pool, &v, &zeit(&st, "+14 minutes").await).await.unwrap().ok, 2);
        assert_eq!(v.liste()[2].1["arten"], json!(["termin_neu", "anfrage_neu"]), "eine Meldung für beides");
        assert_eq!(durchlauf(&st.pool, &v, &zeit(&st, "+30 minutes").await).await.unwrap().ok, 0, "nichts mehr offen");
    }

    #[tokio::test]
    async fn adresse_weg_wird_geloescht() {
        let st = bereit().await;
        senden(&st, LEA, an(ADR_1)).await;
        merken(&st, "lea", &["termin_neu"]).await;
        let v = Attrappe::neu(Zustellung::Weg);
        let b = durchlauf(&st.pool, &v, &zeit(&st, "+3 minutes").await).await.unwrap();
        assert_eq!((b.ok, b.weg, b.fehler.len()), (0, 1, 0));
        assert!(zeilen(&st).await.is_empty(), "Push-Dienst kennt die Adresse nicht mehr");
        // Fehler (Netz): Adresse bleibt.
        senden(&st, LEA, an(ADR_1)).await;
        merken(&st, "lea", &["termin_neu"]).await;
        let v = Attrappe::neu(Zustellung::Fehler(Grund::Netz));
        let b = durchlauf(&st.pool, &v, &zeit(&st, "+20 minutes").await).await.unwrap();
        assert_eq!((b.ok, b.weg, b.fehler), (0, 0, [(Grund::Netz, 1)].into()));
        assert_eq!(zeilen(&st).await.len(), 1);
    }

    #[tokio::test]
    async fn teilen_vorschlaege_und_anfragen_merken_vor() {
        let st = bereit().await;
        senden(&st, LEA, an(ADR_1)).await;
        let heute = oe::heute();
        let morgen: String = sqlx::query_scalar("SELECT date('now', '+1 day')").fetch_one(&st.pool).await.unwrap();

        // Plan geteilt: Leas fester Termin neu.
        let alt = mit_terminen(vec![], "Die Möwe");
        let neu = mit_terminen(vec![termin("t1", &morgen, "10:00", "fest", &["lea", "max"])], "Die Möwe");
        plan_geteilt(&st.pool, 1, "plan-a", &alt, &neu, &heute).await.unwrap();
        assert_eq!(offen(&st).await, vec![("lea".into(), "termin_neu".into())], "Max hat Meldungen nicht an");

        // Vorschlag an Lea: neu, dann unverändert nochmal (nichts Neues).
        let v = crate::dispo_vorschlag::VorschlagMelden {
            vorschlag_id: "v1".into(),
            termin_id: "t-v1".into(),
            art: "probe".into(),
            titel: "Szene 3".into(),
            datum: morgen.clone(),
            von: "10:00".into(),
            bis: "14:00".into(),
            raum_id: String::new(),
            produktion_id: String::new(),
            hinweis: String::new(),
            frist: morgen.clone(),
            personen: vec!["lea".into(), "max".into()],
            ansprech_id: String::new(),
        };
        let body = crate::dispo_vorschlag::VorschlaegeAbgleich { melden: vec![v.clone()], entfernen: vec![] };
        crate::dispo_vorschlag::abgleichen(&st.pool, 1, "plan-a", &body, &heute).await.unwrap();
        assert_eq!(offen(&st).await[0].1, "termin_neu,vorschlag_neu");
        sqlx::query("UPDATE dispo_push_stand SET arten = ''").execute(&st.pool).await.unwrap();
        crate::dispo_vorschlag::abgleichen(&st.pool, 1, "plan-a", &body, &heute).await.unwrap();
        assert_eq!(offen(&st).await[0].1, "", "unverändert: nichts");
        let mut spaeter = v;
        spaeter.von = "11:00".into();
        let body = crate::dispo_vorschlag::VorschlaegeAbgleich { melden: vec![spaeter], entfernen: vec![] };
        crate::dispo_vorschlag::abgleichen(&st.pool, 1, "plan-a", &body, &heute).await.unwrap();
        assert_eq!(offen(&st).await[0].1, "vorschlag_geaendert");

        // Anfrage an Lea: neu; nochmal gemeldet: nichts dazu.
        let a = crate::dispo_anfrage::AnfrageMelden {
            anfrage_id: "a1".into(),
            von_datum: morgen.clone(),
            bis_datum: morgen.clone(),
            frist: morgen.clone(),
            halbtage: false,
            personen: vec!["lea".into()],
            ansprech_id: String::new(),
        };
        let body = crate::dispo_anfrage::AnfragenAbgleich { melden: vec![a], entfernen: vec![] };
        crate::dispo_anfrage::abgleichen(&st.pool, 1, "plan-a", &body, &heute).await.unwrap();
        assert_eq!(offen(&st).await[0].1, "vorschlag_geaendert,anfrage_neu");
        sqlx::query("UPDATE dispo_push_stand SET arten = ''").execute(&st.pool).await.unwrap();
        crate::dispo_anfrage::abgleichen(&st.pool, 1, "plan-a", &body, &heute).await.unwrap();
        assert_eq!(offen(&st).await[0].1, "");
    }

    #[tokio::test]
    async fn liegen_gebliebenes_wird_nicht_mehr_gemeldet() {
        let st = bereit().await;
        senden(&st, LEA, an(ADR_1)).await;
        merken(&st, "lea", &["termin_neu"]).await;
        let v = Attrappe::neu(Zustellung::Ok);
        assert_eq!(durchlauf(&st.pool, &v, &zeit(&st, "+2 days").await).await.unwrap().ok, 0, "Versand war zu lange aus");
        assert!(offen(&st).await[0].1.is_empty());
    }

    #[test]
    fn protokollzeile_nur_zahlen() {
        assert_eq!(Bericht::default().zeile(), None, "nichts zu verschicken: keine Zeile");
        let mut b = Bericht::default();
        b.zaehlen(Zustellung::Ok);
        assert_eq!(b.zeile().unwrap(), "Dispo-Meldungen: 1 angenommen, 0 Adressen ungültig (gelöscht), 0 fehlgeschlagen.");
        for z in [
            Zustellung::Ok,
            Zustellung::Weg,
            Zustellung::Fehler(Grund::Netz),
            Zustellung::Fehler(Grund::Http(403)),
            Zustellung::Fehler(Grund::Http(403)),
            Zustellung::Fehler(Grund::Zeit),
            Zustellung::Fehler(Grund::Intern),
        ] {
            b.zaehlen(z);
        }
        assert_eq!(
            b.zeile().unwrap(),
            "Dispo-Meldungen: 2 angenommen, 1 Adressen ungültig (gelöscht), 5 fehlgeschlagen (HTTP 403: 2, keine Antwort: 1, nicht erreicht: 1, Fehler im Server: 1)."
        );
    }

    // ---- B1c ----

    #[test]
    fn server_schluessel_erzeugen_und_lesen() {
        let (privat, oeffentlich) = schluessel_erzeugen();
        let s = schluessel_lesen(&privat).unwrap();
        assert_eq!(s.oeffentlich, oeffentlich);
        assert!(p256dh_ok(&oeffentlich), "65 Byte, unkomprimiert – so will es pushManager.subscribe");
        assert!(schluessel_lesen(&format!("  {privat}\n")).is_some(), "Leerzeichen aus der .env stören nicht");
        assert!(schluessel_lesen("").is_none());
        assert!(schluessel_lesen(&oeffentlich).is_none(), "öffentlicher Teil ist kein privater Schlüssel");
        assert!(schluessel_lesen("kein Schlüssel").is_none());
    }

    /// Ein Handy-Schlüsselpaar wie im Browser (pushManager.subscribe).
    fn handy() -> (web_push_native::p256::SecretKey, Ziel, [u8; 16]) {
        use web_push_native::p256::elliptic_curve::{sec1::ToSec1Point as _, Generate as _};
        let geheim = web_push_native::p256::SecretKey::generate();
        let p256dh = b64u(geheim.public_key().as_affine().to_sec1_point(false).as_bytes());
        let auth = [9u8; 16];
        (geheim, Ziel { adresse: ADR_1.into(), p256dh, auth: b64u(&auth) }, auth)
    }

    fn versand() -> PushVersand {
        let (privat, _) = schluessel_erzeugen();
        let s: &'static ServerSchluessel = Box::leak(Box::new(schluessel_lesen(&privat).unwrap()));
        PushVersand::neu(s, KONTAKT_STANDARD.into()).unwrap()
    }

    #[test]
    fn nur_das_handy_kann_die_meldung_lesen() {
        let v = versand();
        let (geheim, ziel, auth) = handy();
        let nutzlast = br#"{"v":1,"link":"wl-1","arten":["termin_neu"]}"#;
        let anfrage = v.bauen(&ziel, nutzlast).unwrap();
        assert_eq!(anfrage.uri().to_string(), ADR_1);
        assert_eq!(anfrage.method(), "POST");
        let kopf = |k: &str| anfrage.headers().get(k).and_then(|x| x.to_str().ok()).unwrap_or("").to_string();
        assert_eq!(kopf("content-encoding"), "aes128gcm");
        assert_eq!(kopf("ttl"), "43200");
        assert!(kopf("authorization").starts_with("vapid t="), "Server weist sich aus");
        assert!(kopf("authorization").contains(&format!("k={}", v.schluessel.oeffentlich)));
        // Unterwegs nur Zeichensalat …
        let inhalt = anfrage.body().clone();
        assert!(!String::from_utf8_lossy(&inhalt).contains("termin_neu"));
        // … das Handy macht daraus wieder den Inhalt.
        assert_eq!(web_push_native::decrypt(inhalt.clone(), &geheim, &auth).unwrap(), nutzlast);
        // Ein anderes Handy kann es nicht.
        let (fremd, _, _) = handy();
        assert!(web_push_native::decrypt(inhalt, &fremd, &auth).is_err());
    }

    #[test]
    fn unbrauchbare_ziele_werden_nicht_gebaut() {
        let v = versand();
        let (_, ziel, _) = handy();
        let weg = |x: &Ziel| v.bauen(x, b"{}").err();
        let mut x = ziel.clone();
        x.adresse = "https://example.org/x".into();
        assert_eq!(weg(&x), Some(Zustellung::Weg), "fremder Rechner");
        let mut x = ziel.clone();
        x.p256dh = AUTH.into();
        assert_eq!(weg(&x), Some(Zustellung::Weg), "Handy-Schlüssel kaputt");
        let mut x = ziel.clone();
        x.p256dh = p256dh(); // 0x04 + 64 x 7: kein Punkt auf der Kurve
        assert_eq!(weg(&x), Some(Zustellung::Weg));
        let mut x = ziel.clone();
        x.auth = "AAAA".into();
        assert_eq!(weg(&x), Some(Zustellung::Weg));
        // Zu großer Inhalt: Fehler auf DIESER Seite -> die Adresse bleibt.
        assert_eq!(v.bauen(&ziel, &vec![b'x'; NUTZLAST_MAX + 1]).err(), Some(Zustellung::Fehler(Grund::Intern)));
    }

    /// Ein Mini-Push-Dienst auf 127.0.0.1: nimmt EINE Anfrage an, antwortet
    /// mit `status` (bei 302 mit einer Weiterleitung nach `weiter`) und gibt
    /// zurück, was angekommen ist.
    async fn mini_dienst(status: &'static str, weiter: String) -> (String, tokio::task::JoinHandle<Vec<u8>>) {
        use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let adresse = format!("http://{}/push/abc", l.local_addr().unwrap());
        let h = tokio::spawn(async move {
            let (mut s, _) = l.accept().await.unwrap();
            let mut roh = Vec::new();
            let mut puffer = [0u8; 4096];
            loop {
                let n = s.read(&mut puffer).await.unwrap();
                if n == 0 {
                    break;
                }
                roh.extend_from_slice(&puffer[..n]);
                if let Some(ende) = roh.windows(4).position(|w| w == b"\r\n\r\n") {
                    let kopf = String::from_utf8_lossy(&roh[..ende]).to_lowercase();
                    let laenge = kopf
                        .lines()
                        .find_map(|z| z.strip_prefix("content-length:"))
                        .and_then(|v| v.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    if roh.len() >= ende + 4 + laenge {
                        break;
                    }
                }
            }
            let antwort = format!("HTTP/1.1 {status}\r\nLocation: {weiter}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            s.write_all(antwort.as_bytes()).await.unwrap();
            roh
        });
        (adresse, h)
    }

    #[tokio::test]
    async fn zustellen_ueber_das_netz() {
        let v = versand();
        let (geheim, ziel, auth) = handy();
        // Wie der echte Client, nur ohne „nur https“ (hier spricht er mit 127.0.0.1).
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(ZEITLIMIT)
            .build()
            .unwrap();
        // Ziel einer Weiterleitung: darf NIE angesprochen werden.
        let falle = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let weiter = format!("http://{}/anderswo", falle.local_addr().unwrap());
        for (status, erwartet) in [
            ("201 Created", Zustellung::Ok),
            ("410 Gone", Zustellung::Weg),
            ("404 Not Found", Zustellung::Weg),
            ("500 Internal Server Error", Zustellung::Fehler(Grund::Http(500))),
            ("429 Too Many Requests", Zustellung::Fehler(Grund::Http(429))),
            ("302 Found", Zustellung::Fehler(Grund::Http(302))),
        ] {
            let (adresse, dienst) = mini_dienst(status, weiter.clone()).await;
            let mut anfrage = v.bauen(&ziel, br#"{"v":1}"#).unwrap();
            *anfrage.uri_mut() = adresse.parse().unwrap();
            assert_eq!(zustellen(&client, anfrage).await, erwartet, "{status}");
            let roh = dienst.await.unwrap();
            let ende = roh.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
            let kopf = String::from_utf8_lossy(&roh[..ende]).to_lowercase();
            assert!(kopf.starts_with("post /push/abc http/1.1"), "{kopf}");
            for k in ["authorization: vapid t=", "ttl: 43200", "content-encoding: aes128gcm", "content-type: application/octet-stream"] {
                assert!(kopf.contains(k), "{k}\n{kopf}");
            }
            assert_eq!(kopf.matches("content-length:").count(), 1, "Länge genau einmal");
            assert_eq!(web_push_native::decrypt(roh[ende + 4..].to_vec(), &geheim, &auth).unwrap(), br#"{"v":1}"#);
        }
        let angesprochen = tokio::time::timeout(std::time::Duration::from_millis(300), falle.accept()).await;
        assert!(angesprochen.is_err(), "Weiterleitung wurde befolgt");
    }

    /// Probenablauf (PP8): Meldung nur für die, deren EIGENE Sicht sich ändert.
    #[test]
    fn ablauf_aendern_meldet_nur_wen_es_angeht() {
        let mit: Value = serde_json::from_str(include_str!("testdaten/dispo_stufe3_beispiel.json")).unwrap();
        let melden = |alt: &Value, neu: &Value| -> Vec<&str> {
            ["lea", "max", "kim", "ole"].into_iter().filter(|p| termine_vergleichen(alt, neu, p, "2026-12-18") == ["termin_geaendert"]).collect()
        };
        assert!(melden(&mit, &mit).is_empty());
        let um = |f: fn(&mut Value)| {
            let mut p = mit.clone();
            f(&mut p["termine"][0]["ablauf"]["bloecke"]);
            p
        };
        assert_eq!(melden(&mit, &um(|b| b[0]["inhalt"] = "neu".into())), ["max"], "Block von Max");
        assert_eq!(melden(&mit, &um(|b| b[3]["von"] = "12:30".into())), ["lea"], "Lea muss früher da sein");
        assert!(melden(&mit, &um(|b| b[3]["szenen"][0]["name"] = "Umbenannt".into())).is_empty(), "Szene umbenannt: niemand");
        assert_eq!(melden(&mit, &um(|b| b[3]["szenen"] = serde_json::json!([]))), ["lea"], "andere Szene");
        // Kim steht ab jetzt nur noch in einem Block: Das ist neu für sie.
        let mut kuerzer = mit.clone();
        kuerzer["termine"][0]["ablauf"]["ganz"] = serde_json::json!(["ole"]);
        kuerzer["termine"][0]["ablauf"]["bloecke"][5]["personen"] = serde_json::json!(["lea", "max", "kim"]);
        assert_eq!(melden(&mit, &kuerzer), ["kim"]);
        // Erstes Freigeben und Zurückziehen: alle mit eigenen Blöcken. Kim und
        // Ole sind so oder so die ganze Probe da – keine Meldung.
        let mut ohne = mit.clone();
        ohne["termine"][0].as_object_mut().unwrap().remove("ablauf");
        assert_eq!(melden(&ohne, &mit), ["lea", "max"]);
        assert_eq!(melden(&mit, &ohne), ["lea", "max"]);
    }
}
