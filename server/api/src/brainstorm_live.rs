//! Brainstorm 3000 – stehende Leitung für geteilte Projekte (Schritt L1).
//!
//! WAS: Wer ein geteiltes Projekt offen hat, hält eine Leitung hierher. Schickt
//! jemand eine Änderung oder seinen Mauszeiger, reicht der Server das
//! VERSCHLOSSENE Paket sofort an alle anderen im selben Raum (= Projekt)
//! weiter. Er kann es nicht öffnen und speichert es nicht: Was gilt, steht
//! weiter in den Ständen (brainstorm.rs). Fällt die Leitung aus, geht nichts
//! verloren, es dauert nur bis zum nächsten Abgleich.
//!
//! WIE: Server -> Gerät als „Server-Sent Events“ (eine Antwort, die nie endet),
//! Gerät -> Server als gewöhnliche POST-Anfragen. WARUM kein WebSocket: Das
//! hier ist einfaches HTTPS, braucht keine neue Bibliothek und kommt eher durch
//! Virenscanner und Firmennetze.
//!
//! WAS DER SERVER SIEHT: welches Gerät wann verbunden ist, wann und wie viel es
//! schickt. Alles nur im Arbeitsspeicher.

use axum::{
    body::{Body, Bytes},
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::Response,
    Json,
};
use futures_core::Stream;
use serde::Deserialize;
use std::{
    collections::{HashMap, VecDeque},
    convert::Infallible,
    pin::Pin,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    task::{Context, Poll, Waker},
    time::{Duration, Instant},
};

use crate::{
    abo_gate_ok,
    brainstorm::{b64_lesen, intern, kennung_ok, nur, paket_pruefen, passt_zum_projekt, projekt_schluessel, Fehler, Paket},
    brainstorm_geraet, fingerprint, AppState,
};

/// Eine Nachricht höchstens. Größeres kommt über den nächsten Stand.
pub const NACHRICHT_MAX_BYTES: usize = 256 * 1024;
pub const NACHRICHT_SENDUNG_MAX: usize = NACHRICHT_MAX_BYTES / 3 * 4 + 4 * 1024;
const JE_RAUM: usize = 20;
const JE_TEAM: usize = 60;
const INSGESAMT: usize = 500;
/// Gäste ohne Programm (brainstorm_gast.rs): je Link so viele Tabs, dann ersetzt
/// die neue Leitung die älteste. Die übrigen Grenzen lassen dem Team immer Platz.
const JE_LINK: usize = 3;
const GAESTE_JE_RAUM: usize = 15;
const GAESTE_JE_TEAM: usize = 30;
const GAESTE_INSGESAMT: usize = 300;
/// So viele Nachrichten dürfen auf ein langsames Gerät warten, dann wird getrennt.
/// Es verbindet sich neu und holt den Rest aus den Ständen.
const WARTESCHLANGE: usize = 64;
/// … und so viele Bytes: je Leitung, und für alle Leitungen des Servers zusammen.
/// WARUM: 64 große Nachrichten je Leitung wären bei 500 Leitungen mehrere GB,
/// der ganze Server hat eines. Wird es insgesamt zu viel, fällt zuerst die
/// Leitung weg, auf die am meisten wartet.
const WARTEND_JE_LEITUNG: usize = 4 * 1024 * 1024;
const WARTEND_INSGESAMT: usize = 32 * 1024 * 1024;
/// So viele Antworten darf ein Gerät je Raum noch offen haben, auch schon getrennte,
/// die nicht zu Ende gelesen wurden. Sonst hielte ein Gerät beliebig viele fest.
const ANTWORTEN_JE_GERAET: usize = 10;
/// Bremse je Leitung: Mauszeiger etwa 10 je Sekunde, dazu Änderungen.
const FENSTER: Duration = Duration::from_secs(10);
const NACHRICHTEN_JE_FENSTER: u32 = 300;
const BYTES_JE_FENSTER: usize = 4 * 1024 * 1024;
/// Lebenszeichen. Im selben Takt wird geprüft, ob jede Leitung noch sein darf.
const TAKT: Duration = Duration::from_secs(20);

type Raum = (i64, String); // Team, Projekt

/// Was auf ein Gerät wartet. WARUM selbst und nicht ein fertiger Kanal: Beim
/// Trennen muss das Wartende SOFORT weg sein. Ein fertiger Kanal behielte es, bis
/// das langsame Gerät liest, und genau dann ist es zu viel.
struct Kanal {
    innen: Mutex<Wartend>,
    gesamt: Arc<AtomicUsize>,
}
#[derive(Default)]
struct Wartend {
    liste: VecDeque<Bytes>,
    bytes: usize,
    zu: bool,
    wecker: Option<Waker>,
}

impl Kanal {
    fn neu(gesamt: Arc<AtomicUsize>) -> Arc<Self> {
        Arc::new(Kanal { innen: Mutex::default(), gesamt })
    }
    /// false = zu oder zu voll.
    fn legen(&self, was: Bytes) -> bool {
        let wecker = {
            let mut w = self.innen.lock().unwrap();
            if w.zu || w.liste.len() >= WARTESCHLANGE || w.bytes + was.len() > WARTEND_JE_LEITUNG {
                return false;
            }
            w.bytes += was.len();
            self.gesamt.fetch_add(was.len(), Ordering::Relaxed);
            w.liste.push_back(was);
            w.wecker.take()
        };
        if let Some(w) = wecker {
            w.wake();
        }
        true
    }
    fn wartend(&self) -> usize {
        self.innen.lock().unwrap().bytes
    }
    fn schliessen(&self) {
        let wecker = {
            let mut w = self.innen.lock().unwrap();
            w.zu = true;
            self.gesamt.fetch_sub(w.bytes, Ordering::Relaxed);
            w.bytes = 0;
            w.liste = VecDeque::new();
            w.wecker.take()
        };
        if let Some(w) = wecker {
            w.wake();
        }
    }
    fn lesen(&self, cx: &mut Context<'_>) -> Poll<Option<Bytes>> {
        let mut w = self.innen.lock().unwrap();
        if let Some(b) = w.liste.pop_front() {
            w.bytes -= b.len();
            self.gesamt.fetch_sub(b.len(), Ordering::Relaxed);
            return Poll::Ready(Some(b));
        }
        if w.zu {
            return Poll::Ready(None);
        }
        w.wecker = Some(cx.waker().clone());
        Poll::Pending
    }
}

/// Wem eine Leitung gehört.
#[derive(Clone, PartialEq)]
pub enum Wer {
    Geraet(i64),
    Gast { link: String, bearbeiten: bool },
}

impl Wer {
    fn ist_gast(&self) -> bool {
        matches!(self, Wer::Gast { .. })
    }
    /// Darf nur zusehen: kann nichts schicken, auch nicht den eigenen Namen. Darum sagt
    /// der Server den anderen, dass jemand zusieht. Heimlich mitlesen soll niemand.
    fn sieht_zu(&self) -> bool {
        matches!(self, Wer::Gast { bearbeiten: false, .. })
    }
    /// So viele Leitungen je Raum gleichzeitig; eine mehr ersetzt die älteste.
    fn hoechstens(&self) -> usize {
        if self.ist_gast() { JE_LINK } else { 1 }
    }
}

struct Leitung {
    raum: Raum,
    wer: Wer,
    /// Fingerabdruck des Ausweises; bei Gästen Kennung und Prüfwerte ihres Links.
    ausweis: String,
    schluessel_id: String,
    kanal: Arc<Kanal>,
    fenster: (Instant, u32, usize),
}

/// Fällt die Leitung weg, auf welchem Weg auch immer, endet damit die Antwort.
impl Drop for Leitung {
    fn drop(&mut self) {
        self.kanal.schliessen();
    }
}

#[derive(Default)]
struct Innen {
    letzte: u64,
    leitungen: HashMap<u64, Leitung>,
    /// Antworten, die der Webserver noch hält, auch schon getrennte: Raum und wer.
    antworten: HashMap<u64, (Raum, Wer)>,
    wartend: Arc<AtomicUsize>,
}

/// Alle offenen Leitungen.
#[derive(Default)]
pub struct Verteiler(Mutex<Innen>);

fn ereignis(art: &str, daten: serde_json::Value) -> Bytes {
    Bytes::from(format!("event: {art}\ndata: {daten}\n\n"))
}

impl Innen {
    fn raum(&self, raum: &Raum) -> Vec<u64> {
        let mut r: Vec<u64> = self.leitungen.iter().filter(|(_, l)| l.raum == *raum).map(|(nr, _)| *nr).collect();
        r.sort_unstable();
        r
    }

    /// An alle im Raum außer `von`. Wer nicht nachkommt, wird getrennt.
    fn verteilen(&mut self, raum: &Raum, von: u64, was: Bytes) {
        let mut zu_langsam = vec![];
        for (nr, l) in self.leitungen.iter().filter(|(nr, l)| **nr != von && l.raum == *raum) {
            if !l.kanal.legen(was.clone()) {
                zu_langsam.push(*nr);
            }
        }
        for nr in zu_langsam {
            self.trennen(nr);
        }
        while self.wartend.load(Ordering::Relaxed) > WARTEND_INSGESAMT {
            let Some((nr, _)) = self.leitungen.iter().map(|(nr, l)| (*nr, l.kanal.wartend())).max_by_key(|(_, b)| *b).filter(|(_, b)| *b > 0) else {
                break;
            };
            self.trennen(nr);
        }
    }

    /// Leitung beenden und es den anderen sagen.
    fn trennen(&mut self, nr: u64) {
        if let Some(l) = self.leitungen.remove(&nr) {
            l.kanal.schliessen(); // zuerst Platz schaffen
            self.verteilen(&l.raum, nr, ereignis("weg", serde_json::json!({ "leitung": nr })));
        }
    }
}

impl Verteiler {
    pub fn oeffnen(self: &Arc<Self>, raum: Raum, wer: Wer, ausweis: String, schluessel_id: String) -> Result<Strom, Fehler> {
        let mut i = self.0.lock().unwrap();
        // Dasselbe Gerät noch einmal: Seine alte Leitung ist abgerissen, ohne
        // dass der Server es gemerkt hat (WLAN weg). Die neue ersetzt sie.
        let mut alt: Vec<u64> = i.leitungen.iter().filter(|(_, l)| l.raum == raum && l.wer == wer).map(|(nr, _)| *nr).collect();
        alt.sort_unstable();
        let zu_viele = (alt.len() + 1).saturating_sub(wer.hoechstens());
        for nr in alt.into_iter().take(zu_viele) {
            i.trennen(nr);
        }
        if i.antworten.values().filter(|(r, w)| *r == raum && *w == wer).count() >= ANTWORTEN_JE_GERAET {
            return Err(nur(StatusCode::TOO_MANY_REQUESTS));
        }
        let andere = i.raum(&raum);
        let zuschauer: Vec<u64> = andere.iter().copied().filter(|nr| i.leitungen[nr].wer.sieht_zu()).collect();
        let team = i.leitungen.values().filter(|l| l.raum.0 == raum.0).count();
        if wer.ist_gast() {
            let gaeste = |f: &dyn Fn(&Leitung) -> bool| i.leitungen.values().filter(|l| l.wer.ist_gast() && f(l)).count();
            if gaeste(&|l| l.raum == raum) >= GAESTE_JE_RAUM || gaeste(&|l| l.raum.0 == raum.0) >= GAESTE_JE_TEAM || gaeste(&|_| true) >= GAESTE_INSGESAMT {
                return Err(nur(StatusCode::SERVICE_UNAVAILABLE));
            }
        }
        if andere.len() >= JE_RAUM || team >= JE_TEAM || i.leitungen.len() >= INSGESAMT {
            return Err((StatusCode::SERVICE_UNAVAILABLE, "Hier sind gerade zu viele gleichzeitig verbunden.".into()));
        }
        i.letzte += 1;
        let nr = i.letzte;
        let kanal = Kanal::neu(i.wartend.clone());
        kanal.legen(ereignis("hallo", serde_json::json!({ "leitung": nr, "andere": andere, "zuschauer": zuschauer })));
        i.verteilen(&raum, nr, ereignis("da", serde_json::json!({ "leitung": nr, "zuschauer": wer.sieht_zu() })));
        i.leitungen.insert(nr, Leitung { raum: raum.clone(), wer: wer.clone(), ausweis, schluessel_id, kanal: kanal.clone(), fenster: (Instant::now(), 0, 0) });
        i.antworten.insert(nr, (raum, wer));
        drop(i);
        Ok(Strom { nr, kanal, verteiler: self.clone() })
    }

    /// Nachricht einer Leitung weiterreichen. `projekt`: None bei Gästen, ihr Link gehört zu genau einem Raum.
    pub fn senden(&self, nr: u64, ausweis: &str, projekt: Option<&str>, paket: &str) -> Result<(), Fehler> {
        let bytes = b64_lesen(paket, NACHRICHT_MAX_BYTES)?;
        let mit = paket_pruefen(&bytes, NACHRICHT_MAX_BYTES)?;
        let mut i = self.0.lock().unwrap();
        // Ausweis gleich wie beim Öffnen = dasselbe Gerät. Gesperrte Geräte
        // verlieren ihre Leitung im nächsten Takt; so braucht nicht jeder
        // Mauszeiger eine Abfrage der Datenbank.
        let l = i.leitungen.get_mut(&nr).filter(|l| l.ausweis == ausweis && projekt.is_none_or(|p| l.raum.1 == p)).ok_or_else(|| nur(StatusCode::GONE))?;
        if l.wer.sieht_zu() {
            return Err(nur(StatusCode::FORBIDDEN));
        }
        if l.schluessel_id != mit {
            return Err(nur(StatusCode::CONFLICT));
        }
        if l.fenster.0.elapsed() >= FENSTER {
            l.fenster = (Instant::now(), 0, 0);
        }
        l.fenster.1 += 1;
        l.fenster.2 += bytes.len();
        if l.fenster.1 > NACHRICHTEN_JE_FENSTER || l.fenster.2 > BYTES_JE_FENSTER {
            return Err(nur(StatusCode::TOO_MANY_REQUESTS));
        }
        let raum = l.raum.clone();
        i.verteilen(&raum, nr, ereignis("paket", serde_json::json!({ "von": nr, "paket": paket })));
        Ok(())
    }

    /// Gehört diese Leitung dem, der sich so ausweist?
    pub fn gehoert(&self, nr: u64, ausweis: &str) -> bool {
        self.0.lock().unwrap().leitungen.get(&nr).is_some_and(|l| l.ausweis == ausweis)
    }

    /// Link gesperrt: seine Leitungen sofort trennen.
    pub fn link_trennen(&self, link: &str) {
        let mut i = self.0.lock().unwrap();
        let weg: Vec<u64> = i.leitungen.iter().filter(|(_, l)| matches!(&l.wer, Wer::Gast { link: x, .. } if x == link)).map(|(nr, _)| *nr).collect();
        for nr in weg {
            i.trennen(nr);
        }
    }

    /// „Teilen beenden“ oder neu verschlossen: alle Leitungen dieses Projekts sofort trennen.
    pub fn raum_schliessen(&self, konto_id: i64, projekt: &str) {
        self.0.lock().unwrap().leitungen.retain(|_, l| l.raum.0 != konto_id || l.raum.1 != projekt);
    }
}

/// Die nie endende Antwort. Legt das Gerät auf, räumt `Drop` die Leitung weg.
pub struct Strom {
    nr: u64,
    kanal: Arc<Kanal>,
    verteiler: Arc<Verteiler>,
}

impl Stream for Strom {
    type Item = Result<Bytes, Infallible>;
    fn poll_next(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        self.kanal.lesen(cx).map(|b| b.map(Ok))
    }
}

impl Drop for Strom {
    fn drop(&mut self) {
        let mut i = self.verteiler.0.lock().unwrap();
        i.antworten.remove(&self.nr);
        i.trennen(self.nr);
    }
}

#[derive(Deserialize)]
pub struct Oeffnen {
    pub schluessel_id: String,
}

/// GET /api/brainstorm/projekte/:projekt/live?schluessel_id=… – Leitung öffnen.
pub async fn oeffnen(State(st): State<AppState>, headers: HeaderMap, Path(projekt): Path<String>, Query(q): Query<Oeffnen>) -> Result<Response, Fehler> {
    let (konto_id, geraet_id) = brainstorm_geraet(&st.pool, &headers).await.map_err(nur)?;
    if !abo_gate_ok(&st.pool, konto_id, 0).await {
        return Err(nur(StatusCode::PAYMENT_REQUIRED));
    }
    if !kennung_ok(&projekt) {
        return Err(nur(StatusCode::BAD_REQUEST));
    }
    passt_zum_projekt(&st.pool, konto_id, &projekt, &q.schluessel_id).await?;
    let fp = fingerprint(&headers).ok_or_else(|| nur(StatusCode::UNAUTHORIZED))?;
    let strom = st.leitungen.oeffnen((konto_id, projekt), Wer::Geraet(geraet_id), fp, q.schluessel_id)?;
    antwort(strom)
}

pub fn antwort(strom: Strom) -> Result<Response, Fehler> {
    Response::builder()
        .header(header::CONTENT_TYPE, "text/event-stream") // Caddy reicht das ohne Zwischenspeichern durch
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from_stream(strom))
        .map_err(intern)
}

/// POST /api/brainstorm/projekte/:projekt/live/:leitung – verschlossene Nachricht an alle anderen.
pub async fn senden(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((projekt, leitung)): Path<(String, u64)>,
    Json(body): Json<Paket>,
) -> Result<StatusCode, Fehler> {
    let fp = fingerprint(&headers).ok_or_else(|| nur(StatusCode::UNAUTHORIZED))?;
    st.leitungen.senden(leitung, &fp, Some(&projekt), &body.paket)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Läuft, solange der Server läuft: Lebenszeichen und Nachprüfung.
pub async fn waechter(st: AppState) {
    loop {
        tokio::time::sleep(TAKT).await;
        nachpruefen(&st).await;
    }
}

async fn geraet_gilt(pool: &sqlx::sqlite::SqlitePool, konto: i64, geraet: i64) -> bool {
    let n: Result<i64, _> =
        sqlx::query_scalar("SELECT COUNT(*) FROM geraet g JOIN nutzer n ON n.id = g.nutzer_id WHERE g.id = ? AND g.status = 'aktiv' AND n.konto_id = ?")
            .bind(geraet)
            .bind(konto)
            .fetch_one(pool)
            .await;
    matches!(n, Ok(1))
}

pub(crate) async fn nachpruefen(st: &AppState) {
    let offen: Vec<(u64, Wer, Raum, String)> =
        st.leitungen.0.lock().unwrap().leitungen.iter().map(|(nr, l)| (*nr, l.wer.clone(), l.raum.clone(), l.schluessel_id.clone())).collect();
    for (nr, wer, (konto, projekt), schluessel_id) in offen {
        // Gerät noch aktiv und noch in diesem Team? Link noch gültig? Bei einem
        // Fehler der Datenbank lieber trennen: Wer darf, verbindet sich neu.
        let darf = match &wer {
            Wer::Geraet(g) => geraet_gilt(&st.pool, konto, *g).await,
            Wer::Gast { link, .. } => crate::brainstorm_gast::link_gilt(&st.pool, konto, &projekt, link).await,
        };
        let gilt = matches!(projekt_schluessel(&st.pool, konto, &projekt).await, Ok(Some(s)) if s == schluessel_id);
        let mut i = st.leitungen.0.lock().unwrap();
        let lebt = i.leitungen.get(&nr).is_some_and(|l| l.kanal.legen(Bytes::from_static(b": lebt\n\n")));
        if !lebt || !gilt || !darf {
            i.trennen(nr);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brainstorm::tests_gemeinsam::{paket, sid, teams, teilen, P};
    use crate::dispo::tests_gemeinsam::kopf;
    use base64::Engine as _;

    fn b64(b: &[u8]) -> String {
        base64::engine::general_purpose::STANDARD.encode(b)
    }
    async fn auf(st: &AppState, wer: &[u8], schluessel: u8) -> Result<axum::body::BodyDataStream, StatusCode> {
        oeffnen(State(st.clone()), kopf(wer), Path(P.into()), Query(Oeffnen { schluessel_id: sid(schluessel) })).await.map(|r| r.into_body().into_data_stream()).map_err(|e| e.0)
    }
    async fn schick(st: &AppState, wer: &[u8], leitung: u64, p: &[u8]) -> StatusCode {
        senden(State(st.clone()), kopf(wer), Path((P.into(), leitung)), Json(Paket { paket: b64(p) })).await.unwrap_or_else(|e| e.0)
    }
    /// Nächstes Ereignis; None = Leitung zu; "still" = gerade nichts da.
    async fn lies(s: &mut axum::body::BodyDataStream) -> Option<String> {
        let naechstes = std::future::poll_fn(|cx| Pin::new(&mut *s).poll_next(cx));
        match tokio::time::timeout(Duration::from_millis(30), naechstes).await {
            Err(_) => Some("still".into()),
            Ok(b) => b.map(|b| String::from_utf8(b.unwrap().to_vec()).unwrap()),
        }
    }

    #[tokio::test]
    async fn weiterreichen_an_alle_anderen() {
        let st = teams().await;
        teilen(&st, b"bs-a", 1).await;
        let mut a = auf(&st, b"bs-a", 1).await.unwrap();
        assert_eq!(lies(&mut a).await.unwrap(), "event: hallo\ndata: {\"andere\":[],\"leitung\":1,\"zuschauer\":[]}\n\n");
        let mut b = auf(&st, b"bs-b", 1).await.unwrap();
        assert_eq!(lies(&mut b).await.unwrap(), "event: hallo\ndata: {\"andere\":[1],\"leitung\":2,\"zuschauer\":[]}\n\n");
        assert_eq!(lies(&mut a).await.unwrap(), "event: da\ndata: {\"leitung\":2,\"zuschauer\":false}\n\n");
        let p = paket(1, 200);
        assert_eq!(schick(&st, b"bs-a", 1, &p).await, StatusCode::NO_CONTENT);
        let kam = lies(&mut b).await.unwrap();
        assert!(kam.starts_with("event: paket\n") && kam.contains(&b64(&p)) && kam.contains("\"von\":1"));
        assert_eq!(lies(&mut a).await.unwrap(), "still", "nichts zurück an den Absender");
        drop(b);
        assert_eq!(lies(&mut a).await.unwrap(), "event: weg\ndata: {\"leitung\":2}\n\n");
        // Neu verbunden ersetzt die alte Leitung desselben Geräts.
        let mut neu = auf(&st, b"bs-a", 1).await.unwrap();
        assert!(lies(&mut a).await.is_none());
        assert!(lies(&mut neu).await.unwrap().contains("\"leitung\":3"));
    }

    #[tokio::test]
    async fn nur_wer_darf() {
        let st = teams().await;
        assert_eq!(auf(&st, b"bs-a", 1).await.err(), Some(StatusCode::NOT_FOUND), "nicht geteilt");
        teilen(&st, b"bs-a", 1).await;
        for (wer, s) in [(b"dispo".as_slice(), StatusCode::FORBIDDEN), (b"unbekannt", StatusCode::FORBIDDEN), (b"fremd", StatusCode::NOT_FOUND)] {
            assert_eq!(auf(&st, wer, 1).await.err(), Some(s));
        }
        assert_eq!(auf(&st, b"bs-a", 2).await.err(), Some(StatusCode::CONFLICT), "alter Schlüssel");
        let _a = auf(&st, b"bs-a", 1).await.unwrap();
        // Über eine fremde Leitung sprechen, unverschlossen, falscher Schlüssel, zu groß
        assert_eq!(schick(&st, b"bs-b", 1, &paket(1, 100)).await, StatusCode::GONE);
        assert_eq!(schick(&st, b"fremd", 1, &paket(1, 100)).await, StatusCode::GONE);
        assert_eq!(schick(&st, b"bs-a", 9, &paket(1, 100)).await, StatusCode::GONE);
        assert_eq!(schick(&st, b"bs-a", 1, b"Hamlet").await, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(schick(&st, b"bs-a", 1, &paket(2, 100)).await, StatusCode::CONFLICT);
        assert_eq!(schick(&st, b"bs-a", 1, &paket(1, NACHRICHT_MAX_BYTES + 1)).await, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(schick(&st, b"bs-a", 1, &paket(1, NACHRICHT_MAX_BYTES)).await, StatusCode::NO_CONTENT);
    }

    #[tokio::test]
    async fn beenden_neu_verschliessen_und_sperren_trennen() {
        let st = teams().await;
        teilen(&st, b"bs-a", 1).await;
        let mut b = auf(&st, b"bs-b", 1).await.unwrap();
        lies(&mut b).await;
        teilen(&st, b"bs-a", 1).await;
        assert_eq!(lies(&mut b).await.unwrap(), "still", "derselbe Schlüssel trennt nicht");
        teilen(&st, b"bs-a", 2).await;
        assert!(lies(&mut b).await.is_none(), "neu verschlossen");
        let mut b = auf(&st, b"bs-b", 2).await.unwrap();
        lies(&mut b).await;
        crate::brainstorm::projekt_loeschen(State(st.clone()), kopf(b"bs-a"), Path(P.into())).await.unwrap();
        assert!(lies(&mut b).await.is_none(), "Teilen beendet");
        teilen(&st, b"bs-a", 1).await;
        let mut a = auf(&st, b"bs-a", 1).await.unwrap();
        let mut b = auf(&st, b"bs-b", 1).await.unwrap();
        for s in [&mut a, &mut b] {
            lies(s).await;
        }
        lies(&mut a).await; // „da“
        sqlx::query("UPDATE geraet SET status = 'gesperrt' WHERE bezeichnung = 'x' AND cert_fingerprint = ?").bind(crate::dispo::tests_gemeinsam::fp(b"bs-b")).execute(&st.pool).await.unwrap();
        nachpruefen(&st).await;
        let rest = [lies(&mut b).await, lies(&mut b).await];
        assert!(rest.contains(&None), "gesperrtes Gerät: {rest:?}");
        let mut kam = String::new();
        while let Some(t) = lies(&mut a).await.filter(|t| t != "still") {
            kam += &t;
        }
        assert!(kam.contains(": lebt") && kam.contains("event: weg"), "{kam}");
        assert_eq!(schick(&st, b"bs-b", 4, &paket(1, 100)).await, StatusCode::GONE);
    }

    #[tokio::test]
    async fn obergrenzen_und_bremse() {
        let v = Arc::new(Verteiler::default());
        let neu = |konto: i64, raum: usize, geraet: i64| v.oeffnen((konto, format!("p{raum}")), Wer::Geraet(geraet), "fp".into(), sid(1));
        let mut offen: Vec<Strom> = (0..JE_RAUM as i64).map(|g| neu(1, 0, g).unwrap()).collect();
        assert_eq!(neu(1, 0, 99).err().unwrap().0, StatusCode::SERVICE_UNAVAILABLE);
        offen.extend((JE_RAUM..JE_TEAM).map(|n| neu(1, n, 0).unwrap()));
        assert!(neu(1, 98, 0).is_err(), "Team voll");
        offen.push(neu(2, 0, 0).expect("anderes Team"));
        offen.clear();
        assert!(v.0.lock().unwrap().leitungen.is_empty(), "alles aufgeräumt");
        // Ein Gerät, das nicht liest, wird getrennt und hält niemanden auf.
        let a = neu(1, 0, 1).unwrap();
        let _traege = neu(1, 0, 2).unwrap();
        let p = b64(&paket(1, 100));
        for n in 0..NACHRICHTEN_JE_FENSTER {
            assert!(v.senden(a.nr, "fp", Some("p0"), &p).is_ok(), "{n}");
        }
        assert_eq!(v.senden(a.nr, "fp", Some("p0"), &p).unwrap_err().0, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(v.0.lock().unwrap().leitungen.len(), 1);
    }

    #[test]
    fn wartendes_hat_eine_grenze_je_leitung_und_insgesamt() {
        let v = Arc::new(Verteiler::default());
        let auf = |raum: usize, geraet: i64| v.oeffnen((raum as i64, "p".into()), Wer::Geraet(geraet), "fp".into(), sid(1)).unwrap();
        let wartend = || v.0.lock().unwrap().wartend.load(Ordering::Relaxed);
        let offen = |s: &Strom| v.0.lock().unwrap().leitungen.contains_key(&s.nr);
        let gross = b64(&paket(1, NACHRICHT_MAX_BYTES));
        // Eine Leitung, die nicht liest: getrennt, und ihr Speicher ist SOFORT frei.
        let (a, traege) = (auf(0, 1), auf(0, 2));
        let mut n = 0;
        while offen(&traege) {
            v.senden(a.nr, "fp", Some("p"), &gross).unwrap();
            n += 1;
            assert!(n < WARTESCHLANGE, "die Bytes zählen, nicht nur die Anzahl");
        }
        assert!(wartend() < 1024, "nur noch kleine Hinweise: {}", wartend());
        drop((a, traege));
        assert_eq!(wartend(), 0);
        // Viele träge Leitungen zugleich: zusammen nie über der Grenze; die vollste fällt zuerst weg.
        let paare: Vec<(Strom, Strom)> = (0..12).map(|r| (auf(r, 1), auf(r, 2))).collect();
        for (a, _) in &paare {
            for _ in 0..10 {
                v.senden(a.nr, "fp", Some("p"), &gross).unwrap();
                assert!(wartend() <= WARTEND_INSGESAMT);
            }
        }
        assert!(paare.iter().any(|(_, t)| !offen(t)) && paare.iter().all(|(a, _)| offen(a)), "wer wenig warten lässt, bleibt");
        drop(paare);
        assert_eq!(wartend(), 0);
        // Getrennte, aber nie zu Ende gelesene Antworten zählen weiter mit.
        let mut haengen: Vec<Strom> = (0..ANTWORTEN_JE_GERAET).map(|_| auf(99, 1)).collect();
        assert_eq!(v.0.lock().unwrap().leitungen.len(), 1);
        let noch = || v.oeffnen((99, "p".into()), Wer::Geraet(1), "fp".into(), sid(1));
        assert_eq!(noch().err().unwrap().0, StatusCode::TOO_MANY_REQUESTS);
        haengen.clear();
        assert!(noch().is_ok());
    }
}
