//! Grenzen für den Speicherplatz und für große Anfragen.
//!
//! WARUM: Der Server ist klein und teilt sich eine Platte zwischen allen Teams,
//! den Updates und den Handy-Seiten. Ein einzelnes Team oder eine Häufung
//! großer Anfragen darf die übrigen nicht ausbremsen.
//!
//! WAS geprüft wird, bevor etwas dazukommt:
//!   1. Platz je Team. Teams, die es vor dieser Prüfung schon gab
//!      (konto.platz_mb leer), haben mehr; neue beginnen kleiner. Der
//!      Betreiber kann ein Team mit `team-platz` hochsetzen.
//!   2. Platz aller geteilten Brainstorm-Projekte zusammen. Rechnung dazu mit den
//!      nächtlichen Sicherungen: docker-compose.netcup.yml.
//!   3. Freier Platz auf der Platte. Große Ablagen (Brainstorm) hören früher
//!      auf als kleine (Dispo-Plan, Antrags-Board): So bleibt für die
//!      laufende Arbeit immer eine Reserve.
//! Ersetzt ein Gerät etwas Altes durch etwas gleich Großes oder Kleineres, geht
//! das immer. Lesen und Löschen gehen ebenfalls immer.

use std::collections::HashMap;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex, OnceLock};
use std::task::{Context, Poll};
use std::time::Duration;

use axum::{
    body::{Body, Bytes, HttpBody},
    extract::Request,
    http::StatusCode,
    middleware::Next,
    response::{IntoResponse, Response},
};
use sqlx::sqlite::SqlitePool;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

const MB: i64 = 1024 * 1024;

pub const TEAM_VOLL: &str = "Der Platz für geteilte Projekte dieses Teams ist voll.";
pub const SERVER_VOLL: &str = "Auf dem Team-Server ist gerade kein Platz für weitere Daten. Es geht nichts verloren, alles bleibt auf deinem Computer.";

/// Alle Angaben in Bytes. Einstellbar in der .env (in MB), siehe docker-compose.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Grenzen {
    /// Bestehende Teams (konto.platz_mb leer).
    pub team: i64,
    /// Startwert für neue Teams.
    pub neues_team: i64,
    /// Alle geteilten Brainstorm-Projekte zusammen.
    pub gesamt: i64,
    /// So viel muss frei bleiben, damit große Ablagen noch wachsen dürfen.
    pub frei_gross: i64,
    /// … und so viel für kleine (Dispo-Plan, Board).
    pub frei_klein: i64,
}

impl Grenzen {
    fn aus(lesen: impl Fn(&str) -> Option<String>) -> Self {
        let mb = |name: &str, standard: i64| {
            let text = lesen(name).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let wert = match text {
                None => standard,
                Some(t) => match t.parse::<i64>() {
                    Ok(n) if (1..=100_000_000).contains(&n) => n,
                    _ => {
                        eprintln!("WARNUNG: {name} ist keine Zahl in MB – es gilt {standard}.");
                        standard
                    }
                },
            };
            wert * MB
        };
        Grenzen {
            team: mb("PLATZ_TEAM_MB", 512),
            neues_team: mb("PLATZ_NEUES_TEAM_MB", 200),
            gesamt: mb("PLATZ_GESAMT_MB", 1024),
            frei_gross: mb("PLATZ_FREI_MB", 6144),
            frei_klein: mb("PLATZ_RESERVE_MB", 1024),
        }
    }
}

pub fn grenzen() -> &'static Grenzen {
    static G: OnceLock<Grenzen> = OnceLock::new();
    G.get_or_init(|| Grenzen::aus(|n| std::env::var(n).ok()))
}

/// Startwert für neue Teams in MB (Spalte konto.platz_mb).
pub fn neues_team_mb() -> i64 {
    grenzen().neues_team / MB
}

/// Freier Platz dort, wo die Datenbank liegt. None = nicht feststellbar; dann
/// gelten nur die übrigen Grenzen (der Server soll deshalb nicht stehen bleiben).
pub fn freier_platz() -> Option<i64> {
    // Tests sollen nicht davon abhängen, wie voll der Computer gerade ist.
    if cfg!(test) {
        return None;
    }
    static ORDNER: OnceLock<PathBuf> = OnceLock::new();
    let ordner = ORDNER.get_or_init(|| {
        let db = PathBuf::from(std::env::var("DB_PFAD").unwrap_or_default());
        db.parent().filter(|p| !p.as_os_str().is_empty()).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
    });
    fs4::available_space(ordner).ok().map(|b| i64::try_from(b).unwrap_or(i64::MAX))
}

/// Beim Start: Grenzen und freien Platz ins Protokoll (nur Zahlen).
pub fn melden() {
    let g = grenzen();
    let frei = freier_platz().map_or("unbekannt".into(), |b| format!("{} MB", b / MB));
    println!(
        "Platz: frei {frei}; Team {} MB, neues Team {} MB, geteilte Projekte gesamt {} MB, Stopp unter {} MB / {} MB.",
        g.team / MB,
        g.neues_team / MB,
        g.gesamt / MB,
        g.frei_gross / MB,
        g.frei_klein / MB
    );
}

/// Reine Entscheidung (ohne Datenbank, darum leicht zu prüfen).
/// `mehr` = so viele Bytes kommen dazu (0 oder weniger geht immer).
fn entscheiden(g: &Grenzen, team_grenze: i64, belegt_team: i64, belegt_gesamt: i64, frei: Option<i64>, mehr: i64) -> Result<(), &'static str> {
    if mehr <= 0 {
        return Ok(());
    }
    if belegt_team + mehr > team_grenze {
        return Err(TEAM_VOLL);
    }
    if belegt_gesamt + mehr > g.gesamt || frei.is_some_and(|f| f - mehr < g.frei_gross) {
        return Err(SERVER_VOLL);
    }
    Ok(())
}

type Fehler = (StatusCode, String);
fn intern<E>(_: E) -> Fehler {
    (StatusCode::INTERNAL_SERVER_ERROR, String::new())
}
fn voll(satz: &str) -> Fehler {
    (StatusCode::INSUFFICIENT_STORAGE, satz.into())
}

/// Spalte für die Grenze je Team. Leer = Team von früher, es gilt PLATZ_TEAM_MB.
pub async fn schema_anlegen(pool: &SqlitePool) {
    let _ = sqlx::query("ALTER TABLE konto ADD COLUMN platz_mb INTEGER").execute(pool).await;
}

/// Grenze dieses Teams in Bytes.
pub async fn team_grenze(pool: &SqlitePool, konto_id: i64) -> Result<i64, Fehler> {
    let mb: Option<i64> = sqlx::query_scalar("SELECT platz_mb FROM konto WHERE id = ?")
        .bind(konto_id)
        .fetch_optional(pool)
        .await
        .map_err(intern)?
        .flatten();
    Ok(mb.map_or(grenzen().team, |m| m.saturating_mul(MB)))
}

/// Darf dieses Team `mehr` Bytes in der Brainstorm-Ablage dazulegen? Sonst 507 mit Satz.
pub async fn brainstorm_platz(pool: &SqlitePool, konto_id: i64, belegt_team: i64, mehr: i64) -> Result<(), Fehler> {
    if mehr <= 0 {
        return Ok(());
    }
    let belegt_gesamt: i64 = sqlx::query_scalar(
        "SELECT COALESCE((SELECT SUM(groesse) FROM brainstorm_stand), 0) + COALESCE((SELECT SUM(groesse) FROM brainstorm_bild), 0)
              + COALESCE((SELECT SUM(groesse) FROM brainstorm_gast_stand), 0)",
    )
    .fetch_one(pool)
    .await
    .map_err(intern)?;
    let grenze = team_grenze(pool, konto_id).await?;
    entscheiden(grenzen(), grenze, belegt_team, belegt_gesamt, freier_platz(), mehr).map_err(voll)
}

/// Kleine Ablagen (Dispo-Plan, Board): nur die Reserve auf der Platte zählt.
pub fn reserve_ok(mehr: i64) -> bool {
    mehr <= 0 || freier_platz().is_none_or(|f| f - mehr >= grenzen().frei_klein)
}

// ---- Große Anfragen: wie viele gleichzeitig? ------------------------------------
//
// WARUM: Ein Stand oder Bild liegt beim Annehmen und Ausliefern mehrfach im
// Arbeitsspeicher (Text, entpackt, Antwort). Ohne Obergrenze könnten viele
// solche Anfragen zugleich den Speicher des ganzen Servers aufbrauchen. Dispo
// und Brainstorm haben getrennte Plätze: Eines hält das andere nie auf.
//
// AUSGENOMMEN ist alles, was kein Tor hat: Es gilt nur für die Wege, an denen in
// main.rs ausdrücklich `tor_dispo` oder `tor_brainstorm` steht. Lange offene
// Leitungen und ihre kleinen Nachrichten gehören NICHT hinter ein Tor: Sie
// würden die drei Plätze ihres Geräts dauerhaft belegen und nach DAUER
// abgebrochen. Solche Wege zählen und begrenzen ihre Leitungen selbst.

/// Gleichzeitig je Programm / je Gerät.
const PLAETZE: usize = 8;
const JE_GERAET: usize = 3;
/// So lange wartet eine Anfrage auf einen freien Platz.
const WARTEN: Duration = Duration::from_secs(20);
/// So lange darf das Annehmen und Bearbeiten dauern (11 MB brauchen bei
/// 0,5 MBit/s etwa 3 Minuten).
const DAUER: Duration = Duration::from_secs(300);

type Zaehler = Arc<Mutex<HashMap<String, usize>>>;

struct Tor {
    plaetze: Arc<Semaphore>,
    geraete: Zaehler,
}

impl Tor {
    fn neu(plaetze: usize) -> Self {
        Tor { plaetze: Arc::new(Semaphore::new(plaetze)), geraete: Zaehler::default() }
    }

    async fn eintreten(&self, geraet: &str, warten: Duration) -> Option<Platz> {
        let geraet = GeraetePlatz::nehmen(&self.geraete, geraet)?;
        let platz = tokio::time::timeout(warten, self.plaetze.clone().acquire_owned()).await.ok()?.ok()?;
        Some(Platz { _platz: platz, _geraet: geraet })
    }
}

struct GeraetePlatz {
    zaehler: Zaehler,
    geraet: String,
}

impl GeraetePlatz {
    fn nehmen(zaehler: &Zaehler, geraet: &str) -> Option<Self> {
        let mut m = zaehler.lock().unwrap();
        let n = m.entry(geraet.to_string()).or_insert(0);
        if *n >= JE_GERAET {
            return None;
        }
        *n += 1;
        Some(GeraetePlatz { zaehler: zaehler.clone(), geraet: geraet.to_string() })
    }
}

impl Drop for GeraetePlatz {
    fn drop(&mut self) {
        let mut m = self.zaehler.lock().unwrap();
        if let Some(n) = m.get_mut(&self.geraet) {
            *n -= 1;
            if *n == 0 {
                m.remove(&self.geraet);
            }
        }
    }
}

/// Ein belegter Platz; er wird frei, sobald das hier wegfällt.
struct Platz {
    _platz: OwnedSemaphorePermit,
    _geraet: GeraetePlatz,
}

/// Antwort, die ihren Platz behält, bis sie ganz verschickt ist.
struct MitPlatz {
    innen: Body,
    _platz: Platz,
}

impl HttpBody for MitPlatz {
    type Data = Bytes;
    type Error = axum::Error;
    fn poll_frame(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<http_body::Frame<Bytes>, axum::Error>>> {
        Pin::new(&mut self.innen).poll_frame(cx)
    }
    fn is_end_stream(&self) -> bool {
        self.innen.is_end_stream()
    }
    fn size_hint(&self) -> http_body::SizeHint {
        self.innen.size_hint()
    }
}

async fn durch(tor: &'static Tor, req: Request, next: Next) -> Response {
    // Ohne Ausweis gar nicht erst den Inhalt annehmen.
    let Some(geraet) = crate::fingerprint(req.headers()) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    durch_als(tor, &geraet, req, next).await
}

async fn durch_als(tor: &'static Tor, wer: &str, req: Request, next: Next) -> Response {
    let Some(platz) = tor.eintreten(wer, WARTEN).await else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    match tokio::time::timeout(DAUER, next.run(req)).await {
        Ok(antwort) => antwort.map(|innen| Body::new(MitPlatz { innen, _platz: platz })),
        Err(_) => StatusCode::REQUEST_TIMEOUT.into_response(),
    }
}

pub async fn tor_dispo(req: Request, next: Next) -> Response {
    static T: OnceLock<Tor> = OnceLock::new();
    durch(T.get_or_init(|| Tor::neu(PLAETZE)), req, next).await
}

pub async fn tor_brainstorm(req: Request, next: Next) -> Response {
    static T: OnceLock<Tor> = OnceLock::new();
    durch(T.get_or_init(|| Tor::neu(PLAETZE)), req, next).await
}

/// Gäste ohne Programm (brainstorm_gast.rs): eigene, wenige Plätze, damit sie nie
/// das Team aufhalten. `link` ist da schon geprüft.
const PLAETZE_GAESTE: usize = 4;
pub async fn tor_gast(link: &str, req: Request, next: Next) -> Response {
    static T: OnceLock<Tor> = OnceLock::new();
    durch_als(T.get_or_init(|| Tor::neu(PLAETZE_GAESTE)), link, req, next).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn g() -> Grenzen {
        Grenzen { team: 2000, neues_team: 500, gesamt: 5000, frei_gross: 1000, frei_klein: 100 }
    }

    #[test]
    fn entscheidung_je_team_gesamt_und_platte() {
        let g = g();
        assert_eq!(entscheiden(&g, 500, 400, 400, Some(9000), 100), Ok(()), "genau voll ist erlaubt");
        assert_eq!(entscheiden(&g, 500, 400, 400, Some(9000), 101), Err(TEAM_VOLL));
        assert_eq!(entscheiden(&g, 2000, 0, 4950, Some(9000), 50), Ok(()));
        assert_eq!(entscheiden(&g, 2000, 0, 4950, Some(9000), 51), Err(SERVER_VOLL));
        assert_eq!(entscheiden(&g, 2000, 0, 0, Some(1050), 51), Err(SERVER_VOLL));
        assert_eq!(entscheiden(&g, 2000, 0, 0, None, 51), Ok(()), "Platz unbekannt: weiterarbeiten");
        // Gleich groß oder kleiner geht auch, wenn alles voll ist.
        assert_eq!(entscheiden(&g, 500, 9999, 9999, Some(0), 0), Ok(()));
    }

    #[test]
    fn einstellbar_mit_standard() {
        let s = Grenzen::aus(|_| None);
        assert_eq!((s.team, s.neues_team), (512 * MB, 200 * MB));
        let e = Grenzen::aus(|n| match n {
            "PLATZ_NEUES_TEAM_MB" => Some(" 50 ".into()),
            "PLATZ_GESAMT_MB" => Some("viel".into()),
            "PLATZ_TEAM_MB" => Some(String::new()),
            _ => None,
        });
        assert_eq!((e.neues_team, e.gesamt, e.team), (50 * MB, s.gesamt, s.team));
    }

    #[tokio::test]
    async fn plaetze_je_geraet_und_gesamt() {
        let tor = Tor::neu(4);
        let kurz = Duration::from_millis(10);
        let mut a = Vec::new();
        for _ in 0..JE_GERAET {
            a.push(tor.eintreten("a", kurz).await.expect("frei"));
        }
        assert!(tor.eintreten("a", kurz).await.is_none(), "ein Gerät belegt nicht alles");
        let b = tor.eintreten("b", kurz).await.expect("das andere kommt noch dran");
        assert!(tor.eintreten("c", kurz).await.is_none(), "alle Plätze belegt");
        assert!(!tor.geraete.lock().unwrap().contains_key("c"), "Fehlversuch bleibt nicht hängen");
        a.pop();
        assert!(tor.eintreten("c", kurz).await.is_some(), "frei geworden");
        drop((a, b));
        assert!(tor.geraete.lock().unwrap().is_empty());
        assert_eq!(tor.plaetze.available_permits(), 4);
    }
}
