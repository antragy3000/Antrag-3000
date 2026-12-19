//! Dispo 3000 – öffentliche Lesewege für die Links für Mitwirkende (W2b).
//!
//! WAS: Eine Mitwirkende öffnet ihren persönlichen Link am Handy. Die Seite
//! fragt hier ihre festen Termine ab – OHNE Geräte-Ausweis, nur mit dem
//! Schlüssel aus dem Link. Ihr Kalender holt sich die Termine als Abo
//! (.ics, gebaut in dispo_ics.rs) mit einem ZWEITEN, eigenen Schlüssel: Gerät
//! der Kalender-Link in fremde Hände (er liegt z. B. bei Google), öffnet er
//! trotzdem nicht die Handy-Seite.
//!
//! WIE der Schlüssel geprüft wird: Der Server kennt nur den Fingerabdruck
//! (SHA-256) jedes Schlüssels (dispo_link.rs). Er bildet den Fingerabdruck des
//! mitgeschickten Schlüssels und sucht ihn. Gültig ist ein Link nur, wenn
//!   - er nicht gesperrt ist,
//!   - „gültig bis“ noch nicht vorbei ist (der letzte Tag zählt noch),
//!   - der Plan geteilt ist (nach „Plan zurückziehen“ zeigen alle Links nichts),
//!   - die Person im geteilten Plan steht und nicht archiviert ist.
//!
//! WARUM immer dieselbe Antwort bei Fehlern: Ob ein Schlüssel nie existierte,
//! gesperrt, abgelaufen oder der Plan zurückgezogen ist – die Antwort ist
//! jedes Mal Byte für Byte gleich (404, leer). So verrät der Server nichts
//! darüber, welche Links es gibt.
//!
//! WARUM die Antwort Feld für Feld neu gebaut wird: Das gespeicherte Paket
//! enthält Termine ALLER Personen, andere Rufnamen und z. B. die
//! Ansprechperson für Barrierefreiheit. Die Person bekommt nur ihre eigenen
//! Termine mit Titel, Zeit, Ort und Hinweis – sonst nichts. Bei einer Probe
//! mit freigegebenem Ablauf dazu ihre eigenen Blöcke und ihre Anwesenheitszeit.
//!
//! WARUM die Bremse nur Fehlversuche zählt: Ein Schlüssel hat 128 Bit, Raten
//! ist aussichtslos. Die Bremse hält trotzdem Dauerfeuer ab – zählt aber nur
//! FEHLGESCHLAGENE Abrufe je Adresse, damit ein ganzes Ensemble im selben
//! Theater-WLAN seine Seiten normal laden kann.
//!
//! Protokolle: Die api führt kein Zugriffs-Log, Caddy hat kein `log`
//! (kein Zugriffs-Log). Ob Caddy bei Fehlern (z. B. api kurz weg) die
//! Adresse samt Kalender-Schlüssel ins Fehler-Log schreibt, ist vor dem
//! Deploy noch zu prüfen.

use std::time::Instant;

use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::sqlite::SqlitePool;

use crate::{abo_gate_ok, AppState};

/// Länge eines Link-Schlüssels (16 Byte als base64url, siehe weblinks.js).
pub const SCHLUESSEL_LAENGE: usize = 22;
/// Fehlversuche je Adresse im Fenster, danach 429. Großzügig: Gesperrte
/// Kalender-Abos fragen weiter nach, und ein Ensemble teilt eine Adresse.
pub const FEHLVERSUCHE_MAX: usize = 60;
pub const FEHLVERSUCHE_FENSTER_S: u64 = 600;
/// So viele Adressen merkt sich die Bremse höchstens (danach wird aufgeräumt).
const ADRESSEN_MAX: usize = 20_000;
/// Termine ab so vielen Tagen vor heute (ältere braucht niemand mehr).
pub const TAGE_ZURUECK: i64 = 30;
/// Name des Kopfzeilen-Felds, in dem die Handy-Seite den Schlüssel schickt
/// (nicht im Pfad: so landet er nirgends in Verläufen oder Protokollen).
pub const SCHLUESSEL_KOPF: &str = "x-dispo-link";

pub fn schluessel_ok(s: &str) -> bool {
    s.len() == SCHLUESSEL_LAENGE && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// SHA-256 als Hex-Text – genau wie team.js (sha256Hex) in Dispo.
pub fn fingerabdruck(schluessel: &str) -> String {
    hex::encode(Sha256::digest(schluessel.as_bytes()))
}

/// Heutiges Datum (UTC) als JJJJ-MM-TT. UTC statt Ortszeit: Ein Link gilt
/// dadurch am letzten Tag höchstens ein, zwei Stunden länger – unkritisch.
pub fn heute() -> String {
    let d = time::OffsetDateTime::now_utc().date();
    format!("{:04}-{:02}-{:02}", d.year(), u8::from(d.month()), d.day())
}

/// JJJJ-MM-TT -> Datum (nur echte Kalendertage).
pub fn datum_lesen(s: &str) -> Option<time::Date> {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let j: i32 = s.get(0..4)?.parse().ok()?;
    let m: u8 = s.get(5..7)?.parse().ok()?;
    let t: u8 = s.get(8..10)?.parse().ok()?;
    time::Date::from_calendar_date(j, time::Month::try_from(m).ok()?, t).ok()
}

pub fn datum_text(d: time::Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), u8::from(d.month()), d.day())
}

/// "" (keine Uhrzeit) oder HH:MM -> Some((h, m)) bzw. None bei Unsinn.
pub fn zeit_lesen(s: &str) -> Option<Option<(u8, u8)>> {
    if s.is_empty() {
        return Some(None);
    }
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' {
        return None;
    }
    let h: u8 = s.get(0..2)?.parse().ok()?;
    let m: u8 = s.get(3..5)?.parse().ok()?;
    (h < 24 && m < 60).then_some(Some((h, m)))
}

// ---- Nachschlagen ---------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Art {
    Seite,
    Kalender,
}

/// Ein gültiger Link mit dem geteilten Plan.
pub struct Gefunden {
    pub konto_id: i64,
    /// Kennung des Links (W5: an ihr erkennt Dispo, mit welchem Link ein
    /// Abendbericht kam, und rechnet dessen Bindung selbst nach).
    pub link_id: String,
    pub plan_id: String,
    pub person_id: String,
    pub gueltig_bis: String,
    pub paket: Value,
    /// Version dieses Pakets. Sie steigt bei jedem Teilen, auch über „Plan
    /// zurückziehen“ hinweg (dispo_plan_zaehler) – gleiche Nummer heißt also:
    /// Der Plan ist noch derselbe (Raumbuchung, dispo_buchung.rs).
    pub version: i64,
    /// Wann der Plan zuletzt geteilt wurde (UTC, "JJJJ-MM-TT HH:MM:SS").
    pub stand: String,
}

/// Schlüssel nachschlagen. None bei JEDEM Grund (siehe Kopf der Datei).
pub async fn finden(pool: &SqlitePool, art: Art, schluessel: &str, heute: &str) -> Option<Gefunden> {
    if !schluessel_ok(schluessel) {
        return None;
    }
    // Zwei feste Abfragen statt zusammengesetztem SQL.
    let sql = match art {
        Art::Seite => "SELECT konto_id, link_id, plan_id, person_id, gueltig_bis FROM dispo_link WHERE seite_hash = ? AND gesperrt_am IS NULL",
        Art::Kalender => "SELECT konto_id, link_id, plan_id, person_id, gueltig_bis FROM dispo_link WHERE kalender_hash = ? AND gesperrt_am IS NULL",
    };
    let (konto_id, link_id, plan_id, person_id, gueltig_bis) = sqlx::query_as::<_, (i64, String, String, String, String)>(sql)
        .bind(fingerabdruck(schluessel))
        .fetch_optional(pool)
        .await
        .ok()??;
    // „gültig bis“ ist JJJJ-MM-TT (beim Anmelden geprüft): Textvergleich genügt.
    if datum_lesen(&gueltig_bis).is_none() || gueltig_bis.as_str() < heute {
        return None;
    }
    if !abo_gate_ok(pool, konto_id, 0).await {
        return None;
    }
    // Der Plan MUSS zum Team des Links gehören (konto_id aus der Link-Zeile).
    let (json, version, stand) = sqlx::query_as::<_, (String, i64, String)>(
        "SELECT stufe3_json, version, geaendert_am FROM dispo_plan WHERE konto_id = ? AND plan_id = ?",
    )
    .bind(konto_id)
    .bind(&plan_id)
    .fetch_optional(pool)
    .await
    .ok()??;
    let paket: Value = serde_json::from_str(&json).ok()?;
    person_von(&paket, &person_id)?;
    Some(Gefunden { konto_id, link_id, plan_id, person_id, gueltig_bis, paket, version, stand })
}

fn text(v: &Value) -> String {
    v.as_str().unwrap_or("").to_string()
}

fn liste(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// Rufname einer (nicht archivierten) Person im Paket – leer, wenn es sie nicht gibt.
pub fn rufname_von(paket: &Value, person_id: &str) -> String {
    if person_id.is_empty() {
        return String::new();
    }
    person_von(paket, person_id).map(|p| text(&p["rufname"])).unwrap_or_default()
}

/// Steht die Person im Paket und ist nicht archiviert? (Push B1a)
pub fn person_im_plan(paket: &Value, person_id: &str) -> bool {
    person_von(paket, person_id).is_some()
}

/// Die Person im Paket – nur, wenn sie dort steht und nicht archiviert ist.
fn person_von<'a>(paket: &'a Value, person_id: &str) -> Option<&'a Value> {
    liste(&paket["personen"])
        .iter()
        .find(|p| p["id"].as_str() == Some(person_id))
        .filter(|p| p["archiviert"].as_bool() != Some(true))
}

// ---- Antwort für die Handy-Seite ----------------------------------------------

#[derive(Serialize, Debug, PartialEq)]
pub struct Seite {
    pub format: &'static str,
    pub version: i64,
    /// Name der Organisation (z. B. „Freie Bühne“).
    pub theater: String,
    pub rufname: String,
    pub gueltig_bis: String,
    pub stand: String,
    pub termine: Vec<TerminOeffentlich>,
    /// Offene Verfügbarkeits-Anfragen an diese Person (W4, dispo_anfrage.rs).
    pub anfragen: Vec<crate::dispo_anfrage::AnfrageOeffentlich>,
    /// Eigene Abendberichte im Briefkasten – nur Stand, nie Inhalt (W5-2,
    /// dispo_bericht.rs). Das Handy wirft seine Kopie erst bei „abgeholt“ weg.
    pub berichte: Vec<crate::dispo_bericht::BerichtStand>,
    /// Laufende Terminvorschläge an diese Person samt eigener Zu-/Absage
    /// (dispo_vorschlag.rs).
    pub vorschlaege: Vec<crate::dispo_vorschlag::VorschlagOeffentlich>,
    /// Eigene Raumbuchungen ab heute (dispo_buchung.rs). Die Belegung der
    /// Räume steht bewusst NICHT hier – sie hat eine eigene Adresse.
    pub buchungen: Vec<crate::dispo_buchung::EigeneBuchung>,
    /// Gibt es Räume, die am Handy buchbar sind?
    pub raum_buchen: bool,
    /// Öffentlicher Schlüssel des Servers für Meldungen aufs Handy (Push
    /// B1c, base64url). "" = Meldungen sind auf diesem Server aus.
    pub push_schluessel: String,
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct TerminOeffentlich {
    pub id: String,
    pub art: String,
    pub titel: String,
    pub datum: String,
    pub von: String,
    pub bis: String,
    pub hinweis: String,
    pub produktion: String,
    pub ort: Option<Ort>,
    /// Leitet DIESE Person den Abend (Abendspielleitung, nur Vorstellungen)?
    pub abendspielleitung: bool,
    /// Rufname der Abendspielleitung (für alle Beteiligten des Abends,
    /// Nutzer 30.11.2026) – nur der Rufname, sonst "" .
    pub abendspielleitung_name: String,
    /// Freigegebener Ablauf einer Probe aus Sicht DIESER Person (PP8). Fehlt
    /// er, gilt die ganze Probe – die Antwort sieht dann aus wie vor PP8.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ablauf: Option<AblaufOeffentlich>,
}

/// Wann muss EINE Person bei einer Probe da sein und was macht sie dort
/// (CLAUDE.md Punkt 4 „Probeplan“)? Nur ihre eigenen Blöcke – nie, dass es
/// andere gibt, und nie, wer sonst noch dabei ist.
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct AblaufOeffentlich {
    /// Anwesenheitszeit: Beginn des ersten bis Ende des letzten eigenen Blocks.
    pub von: String,
    pub bis: String,
    /// Beginnt sie erst nach Mitternacht (Probe 22:00–02:00, Block 00:30)?
    pub folgetag: bool,
    /// Ist sie die ganze Probe da?
    pub ganz: bool,
    /// Eigene Blöcke und die Pausen, die in die Anwesenheitszeit fallen
    /// (eine Pause gilt für alle), der Zeit nach.
    pub bloecke: Vec<BlockOeffentlich>,
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct BlockOeffentlich {
    /// "block" oder "pause"
    pub art: &'static str,
    pub von: String,
    pub bis: String,
    /// Namen der Szenen
    pub szenen: Vec<String>,
    /// Kennungen dazu – nur für den Vergleich der Meldungen (dispo_push.rs),
    /// gehen nie ans Handy.
    #[serde(skip)]
    pub szenen_ids: Vec<String>,
    pub inhalt: String,
    pub hinweis: String,
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Ort {
    pub spielstaette: String,
    pub raum: String,
    pub adresse: String,
}

pub const SEITE_FORMAT: &str = "dispo-mitwirken";

/// Nur Proben haben einen Ablauf (wie istProbe in probeplan.js).
pub fn ist_probe(t: &Value) -> bool {
    matches!(t["art"].as_str(), Some("probe" | "endprobe"))
}

/// Ablauf eines Termins aus Sicht EINER Person – None: keiner freigegeben,
/// die Person kommt darin nicht vor, oder eine Uhrzeit ist kaputt. Dann gilt
/// die ganze Probe: lieber zu früh da als zu einer falschen Zeit.
///
/// Gerechnet wie abruf() in probeplan.js; ein Test vergleicht beide
/// (testdaten/dispo_ablauf_erwartet.json).
fn ablauf_von(t: &Value, person_id: &str) -> Option<AblaufOeffentlich> {
    let a = t["ablauf"].as_object()?;
    if !ist_probe(t) {
        return None;
    }
    let minuten = |v: &Value| -> Option<i32> {
        let (h, m) = zeit_lesen(v.as_str()?)??;
        Some(i32::from(h) * 60 + i32::from(m))
    };
    const TAG: i32 = 24 * 60;
    // Minuten seit Mitternacht des Probentags; nach Mitternacht über 1440.
    let probe_von = minuten(&t["von"])?;
    let mut probe_bis = minuten(&t["bis"])?;
    let ueber_nacht = probe_bis <= probe_von;
    if ueber_nacht {
        probe_bis += TAG;
    }
    let steht_in = |v: &Value| liste(v).iter().any(|p| p.as_str() == Some(person_id));
    let ganz = a.get("ganz").is_some_and(|g| steht_in(g));
    let mut spanne: Option<(i32, i32)> = ganz.then_some((probe_von, probe_bis));
    let mut bloecke: Vec<(i32, i32, BlockOeffentlich)> = Vec::new();
    for b in a.get("bloecke").map(liste).unwrap_or(&[]) {
        let mut von = minuten(&b["von"])?;
        let mut bis = minuten(&b["bis"])?;
        if von < probe_von && ueber_nacht {
            von += TAG;
        }
        while bis <= von {
            bis += TAG;
        }
        let pause = b["art"].as_str() == Some("pause");
        if !pause {
            if !steht_in(&b["personen"]) {
                continue;
            }
            spanne = Some(spanne.map_or((von, bis), |(v, e)| (v.min(von), e.max(bis))));
        }
        bloecke.push((
            von,
            bis,
            BlockOeffentlich {
                art: if pause { "pause" } else { "block" },
                von: text(&b["von"]),
                bis: text(&b["bis"]),
                szenen: liste(&b["szenen"]).iter().map(|s| text(&s["name"])).collect(),
                szenen_ids: liste(&b["szenen"]).iter().map(|s| text(&s["id"])).collect(),
                inhalt: text(&b["inhalt"]),
                hinweis: text(&b["hinweis"]),
            },
        ));
    }
    let (von, bis) = spanne?;
    // Eine Pause vor dem eigenen Beginn oder nach dem eigenen Ende geht die
    // Person nichts an.
    bloecke.retain(|(v, e, b)| b.art != "pause" || (*v >= von && *e <= bis));
    bloecke.sort_by_key(|(v, e, _)| (*v, *e));
    let hhmm = |m: i32| format!("{:02}:{:02}", m.rem_euclid(TAG) / 60, m.rem_euclid(TAG) % 60);
    Some(AblaufOeffentlich { von: hhmm(von), bis: hhmm(bis), folgetag: von >= TAG, ganz, bloecke: bloecke.into_iter().map(|(_, _, b)| b).collect() })
}

/// Die Termine EINER Person, Feld für Feld neu gebaut, ab heute minus
/// TAGE_ZURUECK, sortiert. Termine mit kaputten Angaben werden übersprungen.
pub fn termine_von(paket: &Value, person_id: &str, heute: &str) -> Vec<TerminOeffentlich> {
    let ab = datum_lesen(heute)
        .and_then(|d| d.checked_sub(time::Duration::days(TAGE_ZURUECK)))
        .map(datum_text)
        .unwrap_or_default();
    let mut raus: Vec<TerminOeffentlich> = liste(&paket["termine"])
        .iter()
        .filter(|t| t["status"].as_str() == Some("fest"))
        .filter(|t| liste(&t["personen"]).iter().any(|p| p.as_str() == Some(person_id)))
        .filter_map(|t| {
            let datum = text(&t["datum"]);
            let von = text(&t["von"]);
            let bis = text(&t["bis"]);
            let id = text(&t["id"]);
            if id.is_empty() {
                return None; // ohne Kennung keine feste UID im Kalender
            }
            datum_lesen(&datum)?;
            zeit_lesen(&von)?;
            zeit_lesen(&bis)?;
            if datum < ab {
                return None;
            }
            Some(TerminOeffentlich {
                id,
                art: text(&t["art"]),
                titel: text(&t["titel"]),
                datum,
                von,
                bis,
                hinweis: text(&t["hinweis"]),
                produktion: produktion_titel(paket, t["produktion_id"].as_str()),
                ort: ort_von(paket, t["raum_id"].as_str()),
                abendspielleitung: t["art"].as_str() == Some("vorstellung") && t["abendspielleitung_id"].as_str() == Some(person_id),
                abendspielleitung_name: if t["art"].as_str() == Some("vorstellung") { rufname(paket, t["abendspielleitung_id"].as_str()) } else { String::new() },
                ablauf: ablauf_von(t, person_id),
            })
        })
        .collect();
    raus.sort_by(|a, b| (&a.datum, &a.von, &a.id).cmp(&(&b.datum, &b.von, &b.id)));
    raus
}

fn rufname(paket: &Value, id: Option<&str>) -> String {
    let Some(id) = id else { return String::new() };
    liste(&paket["personen"])
        .iter()
        .find(|p| p["id"].as_str() == Some(id))
        .map(|p| text(&p["rufname"]))
        .unwrap_or_default()
}

pub(crate) fn produktion_titel(paket: &Value, id: Option<&str>) -> String {
    let Some(id) = id else { return String::new() };
    liste(&paket["produktionen"])
        .iter()
        .find(|p| p["id"].as_str() == Some(id))
        .map(|p| text(&p["titel"]))
        .unwrap_or_default()
}

pub(crate) fn ort_von(paket: &Value, raum_id: Option<&str>) -> Option<Ort> {
    let raum_id = raum_id?;
    liste(&paket["spielstaetten"]).iter().find_map(|s| {
        liste(&s["raeume"]).iter().find(|r| r["id"].as_str() == Some(raum_id)).map(|r| {
            let (spielstaette, raum) = (text(&s["name"]), text(&r["name"]));
            // Proberaum an einem eigenen Ort: Raum und Ort heißen gleich – nur einmal nennen.
            Ort { raum: if raum == spielstaette { String::new() } else { raum }, spielstaette, adresse: text(&s["adresse"]) }
        })
    })
}

pub fn seite_bauen(g: &Gefunden, heute: &str) -> Seite {
    Seite {
        format: SEITE_FORMAT,
        version: 1,
        theater: text(&g.paket["name"]),
        rufname: person_von(&g.paket, &g.person_id).map(|p| text(&p["rufname"])).unwrap_or_default(),
        gueltig_bis: g.gueltig_bis.clone(),
        stand: g.stand.clone(),
        termine: termine_von(&g.paket, &g.person_id, heute),
        anfragen: Vec::new(),
        berichte: Vec::new(),
        vorschlaege: Vec::new(),
        buchungen: Vec::new(),
        raum_buchen: crate::dispo_buchung::gibt_es_buchbare(&g.paket),
        push_schluessel: crate::dispo_push::oeffentlicher_schluessel(),
    }
}

// ---- Bremse -------------------------------------------------------------------

/// Adresse der Anfrage: Caddy setzt X-Real-IP (siehe Caddyfile.netcup). Fehlt
/// sie, landen alle in einem gemeinsamen Topf.
pub fn adresse_von(headers: &HeaderMap) -> String {
    headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.chars().take(64).collect())
        .unwrap_or_else(|| "unbekannt".into())
}

/// true = diese Adresse hat zu viele Fehlversuche (zählt nichts dazu).
pub fn gebremst(st: &AppState, adresse: &str) -> bool {
    zu_oft(st, adresse, FEHLVERSUCHE_MAX)
}

/// true = in diesem Topf stehen schon `max` Einträge im Fenster. Töpfe sind
/// Adressen (Fehlversuche) oder „speichern:<Fingerabdruck>“ (W4: wie oft ein
/// Link Antworten gespeichert hat) – dieselbe Liste im Arbeitsspeicher.
pub fn zu_oft(st: &AppState, topf: &str, max: usize) -> bool {
    let jetzt = Instant::now();
    let mut map = st.fehlversuche.lock().unwrap();
    match map.get_mut(topf) {
        Some(l) => {
            l.retain(|t| jetzt.duration_since(*t).as_secs() < FEHLVERSUCHE_FENSTER_S);
            l.len() >= max
        }
        None => false,
    }
}

pub fn fehlversuch_merken(st: &AppState, adresse: &str) {
    merken(st, adresse)
}

/// Einen Eintrag in einen Topf legen (siehe zu_oft).
pub fn merken(st: &AppState, topf: &str) {
    let jetzt = Instant::now();
    let mut map = st.fehlversuche.lock().unwrap();
    if map.len() >= ADRESSEN_MAX {
        map.retain(|_, l| {
            l.retain(|t| jetzt.duration_since(*t).as_secs() < FEHLVERSUCHE_FENSTER_S);
            !l.is_empty()
        });
        if map.len() >= ADRESSEN_MAX {
            map.clear();
        }
    }
    map.entry(topf.to_string()).or_default().push(jetzt);
}

// ---- Antworten ------------------------------------------------------------------

/// Kopfzeilen für JEDE Antwort dieser Wege: nicht zwischenspeichern, keine
/// Herkunft weitergeben, nicht in Suchmaschinen.
pub fn schuetzen(mut r: Response) -> Response {
    let h = r.headers_mut();
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    h.insert("x-robots-tag", HeaderValue::from_static("noindex, nofollow"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    r
}

/// Die EINE Antwort für alle Fehlschläge.
pub fn nicht_gefunden() -> Response {
    schuetzen(StatusCode::NOT_FOUND.into_response())
}

fn zu_viele() -> Response {
    schuetzen(StatusCode::TOO_MANY_REQUESTS.into_response())
}

/// GET /api/dispo-oeffentlich/seite – Schlüssel in der Kopfzeile X-Dispo-Link.
/// Öffentlich über Caddy: GET /mitwirken/daten.
pub async fn seite_lesen(State(st): State<AppState>, headers: HeaderMap) -> Response {
    seite_antwort(&st, &headers, &heute()).await
}

pub async fn seite_antwort(st: &AppState, headers: &HeaderMap, heute: &str) -> Response {
    let adresse = adresse_von(headers);
    if gebremst(st, &adresse) {
        return zu_viele();
    }
    let schluessel = headers.get(SCHLUESSEL_KOPF).and_then(|v| v.to_str().ok()).unwrap_or("");
    match finden(&st.pool, Art::Seite, schluessel, heute).await {
        Some(g) => {
            let mut seite = seite_bauen(&g, heute);
            seite.anfragen = crate::dispo_anfrage::fuer_person(&st.pool, &g, heute).await;
            seite.berichte = crate::dispo_bericht::fuer_person(&st.pool, &g).await;
            seite.vorschlaege = crate::dispo_vorschlag::fuer_person(&st.pool, &g, heute).await;
            seite.buchungen = crate::dispo_buchung::fuer_person(&st.pool, &g, heute).await;
            let json = serde_json::to_string(&seite).unwrap_or_default();
            schuetzen(([(header::CONTENT_TYPE, "application/json; charset=utf-8")], json).into_response())
        }
        None => {
            fehlversuch_merken(st, &adresse);
            nicht_gefunden()
        }
    }
}

/// GET /api/dispo-oeffentlich/kalender/<schlüssel>.ics – Kalender-Abo.
/// Öffentlich über Caddy: GET /kalender/<schlüssel>.ics. (Kalender-Programme
/// können keine Kopfzeilen setzen – darum steht dieser Schlüssel im Pfad.
/// api und Caddy führen kein Zugriffs-Log – siehe Kopf der Datei.)
pub async fn kalender_lesen(State(st): State<AppState>, headers: HeaderMap, Path(datei): Path<String>) -> Response {
    kalender_antwort(&st, &headers, &datei, &heute()).await
}

pub async fn kalender_antwort(st: &AppState, headers: &HeaderMap, datei: &str, heute: &str) -> Response {
    let adresse = adresse_von(headers);
    if gebremst(st, &adresse) {
        return zu_viele();
    }
    let schluessel = datei.strip_suffix(".ics").unwrap_or("");
    match finden(&st.pool, Art::Kalender, schluessel, heute).await {
        Some(g) => {
            let s = seite_bauen(&g, heute);
            // Laufende Vorschläge „vorläufig“ dazu – nicht, wenn abgesagt (E2).
            let vorlaeufig = crate::dispo_vorschlag::fuer_kalender(crate::dispo_vorschlag::fuer_person(&st.pool, &g, heute).await);
            // Eigene Raumbuchungen dazu, ohne den Anlass (R3).
            let gebucht = crate::dispo_buchung::fuer_kalender(&st.pool, &g, heute).await;
            let ics = crate::dispo_ics::kalender(&s.theater, &s.rufname, &s.termine, &vorlaeufig, &gebucht, &g.plan_id, &g.stand);
            schuetzen(([(header::CONTENT_TYPE, "text/calendar; charset=utf-8")], ics).into_response())
        }
        None => {
            fehlversuch_merken(st, &adresse);
            nicht_gefunden()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo::tests_gemeinsam::zwei_teams;
    use axum::body::to_bytes;
    use serde_json::json;

    const HEUTE: &str = "2026-11-29";
    const LEA: &str = "AAAAAAAAAAAAAAAAAAAAAA"; // Seite
    const LEA_KAL: &str = "BBBBBBBBBBBBBBBBBBBBBB"; // Kalender

    fn paket() -> Value {
        // Wie dispo_stufe3_beispiel.json aufgebaut – mit allem, was die Person
        // NICHT sehen darf (andere Personen, Kontakt für Barrierefreiheit …).
        json!({
            "format": "dispo-stufe3", "version": 1, "name": "Freie Bühne",
            "personen": [
                {"id": "lea", "rufname": "Lea", "abteilungen": ["ensemble"], "archiviert": false},
                {"id": "max", "rufname": "Max-GEHEIM", "abteilungen": [], "archiviert": false},
                {"id": "alt", "rufname": "Alt", "abteilungen": [], "archiviert": true}
            ],
            "spielstaetten": [{"id": "s1", "name": "Haupthaus", "adresse": "Theaterplatz 1", "archiviert": false,
                "raeume": [{"id": "r1", "name": "Probebühne", "kapazitaet": 80, "rollstuhl": 2, "begleitung": true, "merkmale": [], "archiviert": false}],
                "barrierefrei": {"merkmale": [], "anfahrt": "", "kontakt": {"name": "KONTAKT-GEHEIM", "telefon": "0170", "email": "k@x.de"}}}],
            "produktionen": [{"id": "p1", "titel": "Die Möwe", "dauer_min": 120, "pause_min": 20, "ticketlink": "", "archiviert": false,
                "inhaltshinweise": [], "besetzung": [{"id": "b", "art": "rolle", "rolle": "Nina", "person_id": "lea"}], "gruppen": []}],
            "termine": [
                {"id": "t2", "art": "vorstellung", "titel": "", "datum": "2027-01-20", "von": "19:30", "bis": "22:00", "status": "fest",
                 "produktion_id": "p1", "raum_id": "r1", "gastspiel_id": null, "abendspielleitung_id": "lea", "hinweis": "Maske 18:00", "oeffentlich": true,
                 "beteiligte": [{"typ": "produktion", "produktion_id": "p1", "gruppe_id": null, "abteilung": null, "person_id": null}],
                 "barrierefrei": {"angebote": [], "sprachen": [], "uebertitel": false, "tastfuehrung": false}, "personen": ["lea", "max"]},
                {"id": "t1", "art": "probe", "titel": "Szene 4", "datum": "2027-01-12", "von": "10:00", "bis": "14:00", "status": "fest",
                 "produktion_id": "p1", "raum_id": "r1", "hinweis": "", "abendspielleitung_id": "lea", "personen": ["lea"]},
                {"id": "nur-max", "art": "probe", "titel": "MAX-GEHEIM", "datum": "2027-01-13", "von": "10:00", "bis": "14:00", "status": "fest", "personen": ["max"]},
                {"id": "alt", "art": "probe", "titel": "zu alt", "datum": "2026-10-01", "von": "", "bis": "", "status": "fest", "personen": ["lea"]},
                {"id": "kaputt1", "art": "probe", "titel": "x", "datum": "2027-02-30", "von": "", "bis": "", "status": "fest", "personen": ["lea"]},
                {"id": "kaputt2", "art": "probe", "titel": "x", "datum": "2027-02-01", "von": "25:00", "bis": "", "status": "fest", "personen": ["lea"]},
                {"id": "kaputt3", "art": "probe", "titel": "x", "datum": "2027-02-01", "von": "", "bis": "", "status": "fest"},
                {"id": "", "art": "probe", "titel": "ohne Kennung", "datum": "2027-02-01", "von": "", "bis": "", "status": "fest", "personen": ["lea"]}
            ]
        })
    }

    async fn plan(st: &AppState, konto: i64, plan_id: &str, p: &Value) {
        sqlx::query("INSERT OR REPLACE INTO dispo_plan (konto_id, plan_id, stufe3_json, version, geaendert_am) VALUES (?, ?, ?, 1, '2026-11-29 10:00:00')")
            .bind(konto)
            .bind(plan_id)
            .bind(p.to_string())
            .execute(&st.pool)
            .await
            .unwrap();
    }

    async fn link(st: &AppState, konto: i64, id: &str, person: &str, seite: &str, kal: &str, bis: &str) {
        sqlx::query("INSERT INTO dispo_link (konto_id, link_id, plan_id, person_id, seite_hash, kalender_hash, gueltig_bis) VALUES (?, ?, 'plan-a', ?, ?, ?, ?)")
            .bind(konto)
            .bind(id)
            .bind(person)
            .bind(fingerabdruck(seite))
            .bind(fingerabdruck(kal))
            .bind(bis)
            .execute(&st.pool)
            .await
            .unwrap();
    }

    async fn bereit() -> AppState {
        let st = zwei_teams().await;
        plan(&st, 1, "plan-a", &paket()).await;
        link(&st, 1, "wl-1", "lea", LEA, LEA_KAL, "2027-07-31").await;
        st
    }

    fn mit_schluessel(s: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(SCHLUESSEL_KOPF, s.parse().unwrap());
        h.insert("x-real-ip", "203.0.113.7".parse().unwrap());
        h
    }

    async fn roh(r: Response) -> (StatusCode, Vec<(String, String)>, Vec<u8>) {
        let status = r.status();
        let mut k: Vec<(String, String)> = r.headers().iter().map(|(a, b)| (a.to_string(), b.to_str().unwrap().to_string())).collect();
        k.sort();
        (status, k, to_bytes(r.into_body(), 1 << 20).await.unwrap().to_vec())
    }

    #[test]
    fn fingerabdruck_wie_in_dispo() {
        // Bekannte SHA-256-Antwort für "abc" (dieselbe prüft team-test.mjs).
        assert_eq!(fingerabdruck("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert!(schluessel_ok(LEA));
        assert!(!schluessel_ok("AAAA"));
        assert!(!schluessel_ok("AAAAAAAAAAAAAAAAAAAAA/"));
        assert!(!schluessel_ok("AAAAAAAAAAAAAAAAAAAAAÄ"));
    }

    /// Ein Proberaum an einem eigenen Ort heißt wie sein Ort – der Name steht
    /// auf Handy-Seite und im Kalender nur einmal.
    #[test]
    fn eigener_ort_nennt_den_namen_einmal() {
        let mut p = paket();
        p["spielstaetten"][0]["name"] = "Proberaum Süd".into();
        p["spielstaetten"][0]["raeume"][0]["name"] = "Proberaum Süd".into();
        let o = ort_von(&p, Some("r1")).unwrap();
        assert_eq!((o.spielstaette.as_str(), o.raum.as_str(), o.adresse.as_str()), ("Proberaum Süd", "", "Theaterplatz 1"));
    }

    #[tokio::test]
    async fn seite_nur_eigene_termine_feld_fuer_feld() {
        let st = bereit().await;
        let (status, kopf, body) = roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await;
        assert_eq!(status, StatusCode::OK);
        assert!(kopf.contains(&("cache-control".into(), "no-store".into())));
        assert!(kopf.contains(&("referrer-policy".into(), "no-referrer".into())));
        assert!(kopf.contains(&("x-robots-tag".into(), "noindex, nofollow".into())));
        let text = String::from_utf8(body).unwrap();
        for geheim in ["GEHEIM", "max", "0170", "k@x.de", "beteiligte", "personen", "Nina", "kapazitaet", "wl-1", "plan-a"] {
            assert!(!text.contains(geheim), "in der Antwort: {geheim}\n{text}");
        }
        let v: Value = serde_json::from_str(&text).unwrap();
        let schluessel: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(
            schluessel,
            ["anfragen", "berichte", "buchungen", "format", "gueltig_bis", "push_schluessel", "raum_buchen", "rufname", "stand", "termine", "theater", "version", "vorschlaege"]
        );
        assert_eq!(v["raum_buchen"], false, "kein Raum freigegeben");
        assert_eq!(v["push_schluessel"], "", "ohne DISPO_VAPID_SCHLUESSEL: Meldungen aus");
        assert_eq!(v["rufname"], "Lea");
        assert_eq!(v["theater"], "Freie Bühne");
        let ids: Vec<&str> = v["termine"].as_array().unwrap().iter().map(|t| t["id"].as_str().unwrap()).collect();
        assert_eq!(ids, ["t1", "t2"], "sortiert, ohne alte, fremde und kaputte Termine");
        assert_eq!(v["termine"][1]["ort"], json!({"spielstaette": "Haupthaus", "raum": "Probebühne", "adresse": "Theaterplatz 1"}));
        assert_eq!(v["termine"][1]["produktion"], "Die Möwe");
        // Abendspielleitung: ja/nein und der Rufname, nie die Kennung.
        assert_eq!(v["termine"][1]["abendspielleitung"], true);
        assert_eq!(v["termine"][1]["abendspielleitung_name"], "Lea");
        assert_eq!(v["termine"][0]["abendspielleitung_name"], "", "Probe: keine Abendspielleitung");
        assert_eq!(v["termine"][0]["abendspielleitung"], false, "Probe: nie Abendspielleitung");
        assert!(!text.contains("abendspielleitung_id"));
    }

    /// Beispielpaket aus Dispo (tools/stufe3-schema.mjs) mit zwei Abläufen.
    fn mit_ablauf() -> Value {
        serde_json::from_str(include_str!("testdaten/dispo_stufe3_beispiel.json")).unwrap()
    }
    fn ablauf(p: &Value, termin: &str, person: &str) -> Option<AblaufOeffentlich> {
        termine_von(p, person, HEUTE).into_iter().find(|t| t.id == termin).unwrap().ablauf
    }

    /// Dispo (JavaScript) und Server (Rust) rechnen die Anwesenheitszeit je
    /// für sich. Hier steht, was Dispo ausrechnet – beides muss gleich sein,
    /// sonst zeigt der Aushang eine andere Zeit als das Handy.
    #[test]
    fn anwesenheitszeiten_wie_in_dispo() {
        let erwartet: Value = serde_json::from_str(include_str!("testdaten/dispo_ablauf_erwartet.json")).unwrap();
        let mut geprueft = 0;
        for (termin, leute) in erwartet.as_object().unwrap() {
            for (person, soll) in leute.as_object().unwrap() {
                let a = ablauf(&mit_ablauf(), termin, person).unwrap();
                let bloecke: Vec<String> = a.bloecke.iter().filter(|b| b.art != "pause").map(|b| format!("{}–{}", b.von, b.bis)).collect();
                assert_eq!(json!({"von": a.von, "bis": a.bis, "ganz": a.ganz, "bloecke": bloecke}), *soll, "{termin} / {person}");
                geprueft += 1;
            }
        }
        assert_eq!(geprueft, 7);
        assert!(ablauf(&mit_ablauf(), "n", "lea").unwrap().folgetag, "Block nach Mitternacht");
        assert!(!ablauf(&mit_ablauf(), "n", "max").unwrap().folgetag);
    }

    /// CLAUDE.md: „Jede Person sieht … nur ihre EIGENEN Blöcke und ihre
    /// Abrufzeit, nie die Blöcke oder Namen anderer.“ – Seite UND Kalender.
    #[tokio::test]
    async fn ablauf_nur_eigene_bloecke_nie_fremde() {
        let st = zwei_teams().await;
        let mut p = mit_ablauf();
        // Alles am fremden Block markieren.
        let fremd = &mut p["termine"][0]["ablauf"]["bloecke"][0];
        assert_eq!(fremd["personen"], json!(["max"]));
        fremd["inhalt"] = "FREMD-Inhalt".into();
        fremd["hinweis"] = "FREMD-Hinweis".into();
        fremd["szenen"] = json!([{"id": "FREMD-Id", "name": "FREMD-Szene"}]);
        plan(&st, 1, "plan-a", &p).await;
        let personen = [("lea", "A", "B"), ("max", "C", "D"), ("kim", "E", "F"), ("ole", "G", "H")];
        for (person, seite, kal) in personen {
            let (seite, kal) = (seite.repeat(22), kal.repeat(22));
            link(&st, 1, &format!("wl-{person}"), person, &seite, &kal, "2027-07-31").await;
            let (_, _, body) = roh(seite_antwort(&st, &mit_schluessel(&seite), HEUTE).await).await;
            let antwort = String::from_utf8(body).unwrap();
            let (_, _, body) = roh(kalender_antwort(&st, &mit_schluessel(""), &format!("{kal}.ics"), HEUTE).await).await;
            let kalender = String::from_utf8(body).unwrap().replace("\r\n ", "");
            for (wo, text) in [("Seite", &antwort), ("Kalender", &kalender)] {
                assert_eq!(text.contains("FREMD-Inhalt"), person == "max", "{wo} {person}");
                for geheim in ["personen", "FREMD-Id", "sz1", "k1", "Max", "Kim", "Ole"].into_iter().filter(|g| !(person == g.to_lowercase())) {
                    assert!(!text.contains(geheim), "{wo} von {person}: {geheim}\n{text}");
                }
            }
            let v: Value = serde_json::from_str(&antwort).unwrap();
            let t = v["termine"].as_array().unwrap().iter().find(|t| t["id"] == "a").unwrap();
            assert_eq!(t["von"], "10:00", "die Zeit der ganzen Probe bleibt stehen");
            let a = &t["ablauf"];
            assert_eq!(a.as_object().unwrap().keys().collect::<Vec<_>>(), ["bis", "bloecke", "folgetag", "ganz", "von"]);
            if person == "lea" {
                assert_eq!(a["bloecke"], json!([
                    {"art": "block", "von": "12:45", "bis": "13:15", "szenen": ["Am Hafen"], "inhalt": "", "hinweis": "Kostüm"},
                    {"art": "pause", "von": "13:15", "bis": "13:30", "szenen": [], "inhalt": "", "hinweis": ""},
                    {"art": "block", "von": "13:30", "bis": "14:00", "szenen": [], "inhalt": "Lied", "hinweis": ""}
                ]), "eigene Blöcke und nur die Pause dazwischen");
            }
            if person == "kim" || person == "ole" {
                assert_eq!(a["ganz"], true);
                assert!(a["bloecke"].as_array().unwrap().iter().all(|b| b["art"] == "pause"), "ganze Probe: keine fremden Blöcke");
            }
        }
    }

    #[test]
    fn ohne_ablauf_oder_mit_kaputtem_gilt_die_ganze_probe() {
        // Älteres Paket: in der Antwort steht das Feld gar nicht.
        let alt = serde_json::to_string(&termine_von(&paket(), "lea", HEUTE)).unwrap();
        assert!(!alt.contains("ablauf"));
        let aendern = |f: fn(&mut Value)| {
            let mut p = mit_ablauf();
            f(&mut p["termine"][0]);
            p
        };
        assert!(ablauf(&mit_ablauf(), "a", "lea").is_some());
        for (warum, p) in [
            ("kaputte Uhrzeit in einem Block", aendern(|t| t["ablauf"]["bloecke"][3]["von"] = "25:00".into())),
            ("leere Uhrzeit", aendern(|t| t["ablauf"]["bloecke"][0]["bis"] = "".into())),
            ("Probe ohne Ende", aendern(|t| t["bis"] = "".into())),
            ("keine Probe", aendern(|t| t["art"] = "vorstellung".into())),
            ("kein Objekt", aendern(|t| t["ablauf"] = json!([1]))),
            ("kommt nicht vor", aendern(|t| t["ablauf"] = json!({"ganz": ["kim"], "bloecke": []}))),
        ] {
            assert_eq!(ablauf(&p, "a", "lea"), None, "{warum}");
        }
        // Nicht (mehr) bei der Probe: der Termin fehlt ganz, auch wenn sie im Block steht.
        let p = aendern(|t| t["personen"] = json!(["max"]));
        assert!(!termine_von(&p, "lea", HEUTE).iter().any(|t| t.id == "a"));
    }

    #[test]
    fn abendspielleitung_nur_fuer_die_leitende_person() {
        let von = |person: &str| -> Vec<(String, bool, String)> { termine_von(&paket(), person, HEUTE).into_iter().map(|t| (t.id, t.abendspielleitung, t.abendspielleitung_name)).collect() };
        let z = |id: &str, ich: bool, name: &str| (id.to_string(), ich, name.to_string());
        assert_eq!(von("lea"), [z("t1", false, ""), z("t2", true, "Lea")]);
        // Andere Beteiligte sehen den Rufnamen, leiten aber nicht.
        assert_eq!(von("max"), [z("nur-max", false, ""), z("t2", false, "Lea")]);
        // Kennung ohne Person (z. B. gelöscht): kein Name.
        let mut p = paket();
        p["termine"][0]["abendspielleitung_id"] = json!("weg");
        assert_eq!(termine_von(&p, "max", HEUTE)[1].abendspielleitung_name, "");
    }

    #[tokio::test]
    async fn jeder_fehler_ist_dieselbe_antwort() {
        let st = bereit().await;
        // Vergleichswert: ein Schlüssel, den es nie gab.
        let nie = roh(seite_antwort(&st, &mit_schluessel("ZZZZZZZZZZZZZZZZZZZZZZ"), HEUTE).await).await;
        assert_eq!(nie.0, StatusCode::NOT_FOUND);
        assert!(nie.2.is_empty());
        let gleich = |r: &(StatusCode, Vec<(String, String)>, Vec<u8>), warum: &str| assert_eq!(r, &nie, "{warum}");

        // Kalender-Schlüssel auf der Seite.
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA_KAL), HEUTE).await).await, "Kalender-Schlüssel");
        // Ohne/kaputter Schlüssel.
        gleich(&roh(seite_antwort(&st, &HeaderMap::new(), HEUTE).await).await, "ohne Schlüssel");
        gleich(&roh(seite_antwort(&st, &mit_schluessel("kurz"), HEUTE).await).await, "kaputt");
        // Abgelaufen – der letzte Tag gilt noch.
        assert_eq!(seite_antwort(&st, &mit_schluessel(LEA), "2027-07-31").await.status(), StatusCode::OK);
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA), "2027-08-01").await).await, "abgelaufen");
        // Person archiviert bzw. nicht im Plan.
        let mut p = paket();
        p["personen"][0]["archiviert"] = json!(true);
        plan(&st, 1, "plan-a", &p).await;
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await, "archiviert");
        p["personen"] = json!([]);
        plan(&st, 1, "plan-a", &p).await;
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await, "nicht im Plan");
        // Plan zurückgezogen.
        plan(&st, 1, "plan-a", &paket()).await;
        sqlx::query("DELETE FROM dispo_plan").execute(&st.pool).await.unwrap();
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await, "Plan zurückgezogen");
        // Gesperrt.
        plan(&st, 1, "plan-a", &paket()).await;
        assert_eq!(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await.status(), StatusCode::OK);
        sqlx::query("UPDATE dispo_link SET seite_hash = NULL, kalender_hash = NULL, gesperrt_am = '2026-11-29'").execute(&st.pool).await.unwrap();
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await, "gesperrt");
        // Kaputtes Paket: kein 500.
        sqlx::query("UPDATE dispo_plan SET stufe3_json = '{kaputt'").execute(&st.pool).await.unwrap();
        gleich(&roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await, "kaputtes Paket");
    }

    #[tokio::test]
    async fn kalender_schluessel_nur_fuer_den_kalender() {
        let st = bereit().await;
        assert!(finden(&st.pool, Art::Kalender, LEA_KAL, HEUTE).await.is_some());
        assert!(finden(&st.pool, Art::Kalender, LEA, HEUTE).await.is_none(), "Seiten-Schlüssel öffnet keinen Kalender");
        assert!(finden(&st.pool, Art::Seite, LEA_KAL, HEUTE).await.is_none());
        let g = finden(&st.pool, Art::Seite, LEA, HEUTE).await.unwrap();
        assert_eq!((g.plan_id.as_str(), g.person_id.as_str()), ("plan-a", "lea"));
    }

    #[tokio::test]
    async fn kalender_abo_nur_mit_kalender_schluessel() {
        let st = bereit().await;
        let h = mit_schluessel("");
        let r = kalender_antwort(&st, &h, &format!("{LEA_KAL}.ics"), HEUTE).await;
        assert_eq!(r.status(), StatusCode::OK);
        let (_, kopf, body) = roh(r).await;
        assert!(kopf.contains(&("content-type".into(), "text/calendar; charset=utf-8".into())));
        assert!(kopf.contains(&("cache-control".into(), "no-store".into())));
        let text = String::from_utf8(body).unwrap();
        assert!(text.starts_with("BEGIN:VCALENDAR\r\n"));
        assert_eq!(text.matches("BEGIN:VEVENT").count(), 2, "nur Leas zwei Termine");
        for geheim in ["GEHEIM", "0170", "plan-a", "wl-1", LEA, LEA_KAL] {
            assert!(!text.contains(geheim), "im Kalender: {geheim}");
        }
        assert!(text.contains("X-WR-CALNAME:Freie Bühne – Lea\r\n"));
        // Seiten-Schlüssel, ohne .ics, Unsinn: dieselbe leere 404 wie überall.
        let nie = roh(seite_antwort(&st, &mit_schluessel("ZZZZZZZZZZZZZZZZZZZZZZ"), HEUTE).await).await;
        for datei in [format!("{LEA}.ics"), LEA_KAL.to_string(), format!("{LEA_KAL}.ICS"), "x.ics".into(), String::new()] {
            assert_eq!(roh(kalender_antwort(&st, &h, &datei, HEUTE).await).await, nie, "{datei}");
        }
        // Gesperrt: auch das Abo ist leer.
        sqlx::query("UPDATE dispo_link SET seite_hash = NULL, kalender_hash = NULL, gesperrt_am = '2026-11-29'").execute(&st.pool).await.unwrap();
        assert_eq!(roh(kalender_antwort(&st, &h, &format!("{LEA_KAL}.ics"), HEUTE).await).await, nie);
    }

    #[tokio::test]
    async fn fremdes_team_mit_gleichem_plan_bleibt_unsichtbar() {
        let st = bereit().await;
        // Team 2 hat einen Plan mit gleicher Kennung und gleicher Person – aber
        // der Link gehört zu Team 1 und darf nur dessen Plan zeigen.
        let mut fremd = paket();
        fremd["name"] = json!("FREMDES-THEATER");
        plan(&st, 2, "plan-a", &fremd).await;
        let (_, _, body) = roh(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await).await;
        assert!(!String::from_utf8(body).unwrap().contains("FREMDES"));
        // Ohne eigenen Plan in Team 1: nichts – auch wenn Team 2 einen hat.
        sqlx::query("DELETE FROM dispo_plan WHERE konto_id = 1").execute(&st.pool).await.unwrap();
        assert_eq!(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn bremse_zaehlt_nur_fehlversuche_je_adresse() {
        let st = bereit().await;
        // Viele gute Abrufe aus demselben WLAN: nie gebremst.
        for _ in 0..(FEHLVERSUCHE_MAX + 5) {
            assert_eq!(seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await.status(), StatusCode::OK);
        }
        // Fehlversuche bis zur Grenze …
        for _ in 0..FEHLVERSUCHE_MAX {
            assert_eq!(seite_antwort(&st, &mit_schluessel("ZZZZZZZZZZZZZZZZZZZZZZ"), HEUTE).await.status(), StatusCode::NOT_FOUND);
        }
        // … dann ist diese Adresse gebremst – auch für echte Schlüssel.
        let r = seite_antwort(&st, &mit_schluessel(LEA), HEUTE).await;
        assert_eq!(r.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(r.headers().get("cache-control").unwrap(), "no-store");
        // Andere Adresse: unberührt.
        let mut h = mit_schluessel(LEA);
        h.insert("x-real-ip", "198.51.100.1".parse().unwrap());
        assert_eq!(seite_antwort(&st, &h, HEUTE).await.status(), StatusCode::OK);
    }

    #[test]
    fn datum_und_zeit() {
        assert!(datum_lesen("2027-02-29").is_none());
        assert!(datum_lesen("2028-02-29").is_some());
        assert!(datum_lesen("2027-1-01").is_none());
        assert_eq!(zeit_lesen(""), Some(None));
        assert_eq!(zeit_lesen("09:05"), Some(Some((9, 5))));
        assert_eq!(zeit_lesen("24:00"), None);
        assert_eq!(zeit_lesen("9:05"), None);
    }
}
