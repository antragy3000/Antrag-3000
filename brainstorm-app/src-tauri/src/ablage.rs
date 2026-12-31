// ============================================================
// Brainstorm 3000 – geteilte Projekte beim Team-Server (Schritt B7d-3)
// ============================================================
//
// WAS: Legt den Stand eines AUSDRÜCKLICH geteilten Projekts verschlossen auf
// den Team-Server und holt die Stände der anderen. Wann das passiert,
// entscheidet geteilt.js; was hineindarf, legt teilen.js fest.
//
// WARUM das Verschließen hier mit dem Senden zusammenhängt: Kein Befehl nimmt
// ein fertiges Paket entgegen. Das Fenster gibt den Inhalt und den Schlüssel
// herein, verschlossen wird hier, und `senden` prüft vor jedem Paket noch
// einmal, ob es wirklich verschlossen ist. So gibt es keinen Weg, auf dem
// etwas im Klartext hinausgeht (CLAUDE.md, Grundprinzip 6).
//
// WAS DER SERVER SIEHT: Kennung von Projekt und Schlüssel, Größe, Zeitpunkt
// und welches Gerät. Nie Titel, Namen oder Inhalte.

use crate::bilder;
use crate::team::{basis_url, client_team, nicht_erreichbar, wurzel};
use crate::teilen::{self, Art, Schluessel};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};

/// Zugang zum Server, so wie er im Tresor liegt (team.js).
#[derive(Deserialize)]
pub struct Zugang {
    pub(crate) adresse: String,
    pub(crate) ausweis_pem: String,
}

/// Feste Wörter für Fälle, auf die geteilt.js reagiert statt nur zu melden.
pub const NICHT_GETEILT: &str = "nicht_geteilt";
pub const ANDERER_SCHLUESSEL: &str = "anderer_schluessel";

fn fehler(status: u16) -> String {
    match status {
        404 => NICHT_GETEILT.into(),
        409 => ANDERER_SCHLUESSEL.into(),
        401 | 403 => "Der Team-Server erkennt den Ausweis von Brainstorm nicht an.".into(),
        402 => "Für dieses Team ist kein aktives Abo hinterlegt.".into(),
        410 => "Die Leitung zum Team-Server ist abgerissen.".into(),
        413 => "Das Projekt ist zu groß zum Teilen.".into(),
        429 => "Der Team-Server ist gerade sehr beschäftigt. Brainstorm versucht es gleich noch einmal.".into(),
        503 => "Hier sind gerade zu viele gleichzeitig verbunden.".into(),
        507 => "Der Platz für geteilte Projekte dieses Teams ist voll.".into(),
        s => format!("Der Team-Server antwortete mit {s}."),
    }
}

/// Kein Platz: Der Server sagt in einem Satz, woran es liegt (Team voll, zu viele
/// Bilder, Server voll). Zu lang oder unlesbar: unser eigener Satz.
async fn platz_fehler(mut r: reqwest::Response) -> String {
    let mut satz = Vec::new();
    while let Ok(Some(b)) = r.chunk().await {
        satz.extend_from_slice(&b);
        if satz.len() > 300 {
            return fehler(507);
        }
    }
    match String::from_utf8(satz) {
        Ok(s) if !s.trim().is_empty() && !s.trim().chars().any(|c| c.is_control() || c == '<') => s.trim().into(),
        _ => fehler(507),
    }
}

/// Alles, was hinausgeht. Pakete lassen sich nur verschlossen hineingeben.
pub(crate) enum Sendung<'a> {
    Nichts,
    /// Nur Kennungen, nichts Geheimes.
    TeamSchluesselId(&'a str),
    Projekt { schluessel_id: &'a str, schluessel_paket: Option<&'a [u8]> },
    /// Gastraum zu einem Projekt und Link für einen Gast: nur Kennungen und Prüfwerte (gast.rs).
    GastRaum { schluessel_id: &'a str, gehoert_zu: &'a str },
    GastLink(&'a crate::gast::Link),
    Stand(&'a [u8]),
    Bild(&'a [u8]),
    /// Änderung oder Mauszeiger für die, die gerade dabei sind (leitung.rs).
    Live(&'a [u8]),
}

fn verschlossen(b: &[u8]) -> Result<String, String> {
    if !teilen::ist_verschlossen(b) {
        return Err("Interner Fehler: Das Paket ist nicht verschlossen. Es wurde nichts gesendet.".into());
    }
    Ok(B64.encode(b))
}

fn text(s: &Sendung) -> Result<Option<String>, String> {
    Ok(match s {
        Sendung::Nichts => None,
        Sendung::TeamSchluesselId(id) => Some(serde_json::json!({ "team_schluessel_id": id })),
        Sendung::Projekt { schluessel_id, schluessel_paket } => {
            Some(serde_json::json!({ "schluessel_id": schluessel_id, "schluessel_paket": schluessel_paket.map(verschlossen).transpose()? }))
        }
        Sendung::GastRaum { schluessel_id, gehoert_zu } => Some(serde_json::json!({ "schluessel_id": schluessel_id, "schluessel_paket": null, "gastraum_zu": gehoert_zu })),
        Sendung::GastLink(l) => {
            l.pruefen()?;
            Some(serde_json::json!(l))
        }
        Sendung::Stand(b) | Sendung::Bild(b) | Sendung::Live(b) => Some(serde_json::json!({ "paket": verschlossen(b)? })),
    }
    .map(|v| v.to_string()))
}

pub(crate) async fn senden(z: &Zugang, wurzel_pem: &str, art: reqwest::Method, pfad: &str, s: Sendung<'_>) -> Result<String, String> {
    anfrage(&client_team(&z.ausweis_pem, wurzel_pem)?, &z.adresse, art, pfad, s, None).await?.text().await.map_err(|_| unlesbar())
}

/// Der EINZIGE Weg zu den geteilten Projekten auf dem Server. `frist` in
/// Sekunden, falls der Client selbst keine hat (stehende Leitung).
pub(crate) async fn anfrage(client: &reqwest::Client, adresse: &str, art: reqwest::Method, pfad: &str, s: Sendung<'_>, frist: Option<u64>) -> Result<reqwest::Response, String> {
    let koerper = text(&s)?;
    let mut r = client.request(art, format!("{}/api/brainstorm/{pfad}", basis_url(adresse)?));
    if let Some(sek) = frist {
        r = r.timeout(std::time::Duration::from_secs(sek));
    }
    if let Some(k) = koerper {
        r = r.header("content-type", "application/json").body(k);
    }
    let r = r.send().await.map_err(nicht_erreichbar)?;
    match r.status().as_u16() {
        200..=299 => Ok(r),
        507 => Err(platz_fehler(r).await),
        s => Err(fehler(s)),
    }
}

fn unlesbar() -> String {
    "Die Antwort des Team-Servers war nicht lesbar.".into()
}

pub(crate) fn projekt_pfad(projekt: &str, rest: &str) -> Result<String, String> {
    if !teilen::kennung_ok(projekt) {
        return Err("Die Projekt-Kennung ist ungültig.".into());
    }
    Ok(format!("projekte/{projekt}{rest}"))
}

// ---------- Schlüssel ----------

/// Neuer Schlüssel für ein Projekt oder fürs Team. Gehört in den Tresor.
#[tauri::command]
pub fn teilen_schluessel_neu() -> Schluessel {
    teilen::neu()
}

/// Projekt-Schlüssel öffnen, der fürs ganze Team auf dem Server liegt.
#[tauri::command]
pub fn teilen_schluessel_oeffnen(paket: String, team_schluessel: Schluessel, projekt: String) -> Result<Schluessel, String> {
    teilen::schluessel_vom_team(&B64.decode(paket).map_err(|_| unlesbar())?, &team_schluessel, &projekt)
}

/// Welchen Team-Schlüssel (nur die Kennung) hat das Team? JSON vom Server.
#[tauri::command]
pub async fn teilen_team_lesen(zugang: Zugang) -> Result<String, String> {
    senden(&zugang, &wurzel()?, reqwest::Method::GET, "team", Sendung::Nichts).await
}

/// Kennung des Team-Schlüssels festhalten. Der erste gilt, sonst `anderer_schluessel`.
#[tauri::command]
pub async fn teilen_team_festhalten(zugang: Zugang, schluessel_id: String) -> Result<(), String> {
    senden(&zugang, &wurzel()?, reqwest::Method::PUT, "team", Sendung::TeamSchluesselId(&schluessel_id)).await.map(drop)
}

// ---------- Projekte ----------

/// Geteilte Projekte des Teams (nur Kennungen und Nummern). JSON vom Server.
#[tauri::command]
pub async fn teilen_liste(zugang: Zugang) -> Result<String, String> {
    senden(&zugang, &wurzel()?, reqwest::Method::GET, "projekte", Sendung::Nichts).await
}

/// Projekt beim Server anmelden. Mit `team_schluessel` darf es das ganze Team öffnen.
#[tauri::command]
pub async fn teilen_projekt_setzen(zugang: Zugang, projekt: String, schluessel: Schluessel, team_schluessel: Option<Schluessel>) -> Result<(), String> {
    projekt_setzen(&zugang, &wurzel()?, &projekt, &schluessel, team_schluessel.as_ref()).await
}

async fn projekt_setzen(z: &Zugang, w: &str, projekt: &str, s: &Schluessel, team: Option<&Schluessel>) -> Result<(), String> {
    let paket = team.map(|t| teilen::schluessel_fuers_team(t, projekt, s)).transpose()?;
    senden(z, w, reqwest::Method::PUT, &projekt_pfad(projekt, "")?, Sendung::Projekt { schluessel_id: &s.id, schluessel_paket: paket.as_deref() }).await.map(drop)
}

/// „Teilen beenden“: alles zu diesem Projekt verschwindet vom Server.
#[tauri::command]
pub async fn teilen_beenden(zugang: Zugang, projekt: String) -> Result<(), String> {
    match senden(&zugang, &wurzel()?, reqwest::Method::DELETE, &projekt_pfad(&projekt, "")?, Sendung::Nichts).await {
        Err(e) if e != NICHT_GETEILT => Err(e),
        _ => Ok(()),
    }
}

/// Eigenen Stand verschließen und ablegen. `teile` = Yjs-Stände in base64.
#[tauri::command]
pub async fn teilen_stand_senden(zugang: Zugang, projekt: String, schluessel: Schluessel, kopf: String, teile: Vec<String>) -> Result<(), String> {
    stand_senden(&zugang, &wurzel()?, &projekt, &schluessel, &kopf, &teile).await
}

async fn stand_senden(z: &Zugang, w: &str, projekt: &str, s: &Schluessel, kopf: &str, teile: &[String]) -> Result<(), String> {
    let teile = teile.iter().map(|t| B64.decode(t)).collect::<Result<Vec<_>, _>>().map_err(|_| "Interner Fehler: Ein Blatt ist nicht lesbar.".to_string())?;
    let paket = teilen::paket_verschliessen(s, projekt, Art::Stand, kopf, &teile)?;
    senden(z, w, reqwest::Method::PUT, &projekt_pfad(projekt, "/stand")?, Sendung::Stand(&paket)).await.map(drop)
}

/// Ein fremder Stand: geöffnet, oder der Grund, warum es nicht ging. Ein
/// kaputtes Paket hält so die übrigen nicht auf.
#[derive(Serialize, Debug)]
pub struct Stand {
    nr: i64,
    kopf: String,
    teile: Vec<String>,
    fehler: String,
}

/// `portion=1`: Der Server schickt viele große Stände nacheinander statt gar
/// nicht (über 16 MB). Die Schleife dazu steht in geteilt.js (staendeHolen).
fn staende_pfad(projekt: &str, seit: i64) -> Result<String, String> {
    projekt_pfad(projekt, &format!("/staende?seit={seit}&portion=1"))
}

/// „Zu groß zum Teilen“ passt nur beim Senden; hier ist das Projekt ja schon geteilt.
fn beim_holen(e: String) -> String {
    if e == fehler(413) {
        return "Dieses geteilte Projekt ist zu groß, um es auf einmal zu holen. Auf diesem Computer geht nichts verloren. Schau nach, ob es ein Update für Brainstorm gibt.".into();
    }
    e
}

/// Neue Stände der anderen holen und öffnen.
#[tauri::command]
pub async fn teilen_staende_holen(zugang: Zugang, projekt: String, schluessel: Schluessel, seit: i64) -> Result<Vec<Stand>, String> {
    staende_holen(&zugang, &wurzel()?, &projekt, &schluessel, seit).await
}

async fn staende_holen(z: &Zugang, w: &str, projekt: &str, s: &Schluessel, seit: i64) -> Result<Vec<Stand>, String> {
    #[derive(Deserialize)]
    struct Roh {
        nr: i64,
        paket: String,
    }
    #[derive(Deserialize)]
    struct Antwort {
        staende: Vec<Roh>,
    }
    let t = senden(z, w, reqwest::Method::GET, &staende_pfad(projekt, seit)?, Sendung::Nichts).await.map_err(beim_holen)?;
    let a: Antwort = serde_json::from_str(&t).map_err(|_| unlesbar())?;
    Ok(a.staende
        .into_iter()
        .map(|r| {
            let auf = B64.decode(&r.paket).map_err(|_| unlesbar()).and_then(|b| teilen::paket_oeffnen(&b, s, projekt, Art::Stand));
            match auf {
                Ok((kopf, teile)) => Stand { nr: r.nr, kopf, teile: teile.iter().map(|t| B64.encode(t)).collect(), fehler: String::new() },
                Err(fehler) => Stand { nr: r.nr, kopf: String::new(), teile: vec![], fehler },
            }
        })
        .collect())
}

// ---------- Bilder (B7e) ----------
//
// Die Bilder laufen nicht durchs Fenster: gelesen, verschlossen und gesendet
// wird hier, beim Holen umgekehrt. Auf der Platte liegt jedes Bild mit dem
// Bild-Schlüssel der Organisation verschlüsselt (bilder.rs).

fn bild_pfad(projekt: &str, bild: &str) -> Result<String, String> {
    if !teilen::kennung_ok(bild) {
        return Err("Die Bild-Kennung ist ungültig.".into());
    }
    projekt_pfad(projekt, &format!("/bilder/{bild}"))
}

/// Kennungen der Bilder, die beim Server liegen.
#[tauri::command]
pub async fn teilen_bilder_liste(zugang: Zugang, projekt: String) -> Result<Vec<String>, String> {
    bilder_liste(&zugang, &wurzel()?, &projekt).await
}

async fn bilder_liste(z: &Zugang, w: &str, projekt: &str) -> Result<Vec<String>, String> {
    #[derive(Deserialize)]
    struct Kurz {
        bild: String,
    }
    #[derive(Deserialize)]
    struct Antwort {
        bilder: Vec<Kurz>,
    }
    let t = senden(z, w, reqwest::Method::GET, &projekt_pfad(projekt, "/bilder")?, Sendung::Nichts).await?;
    let a: Antwort = serde_json::from_str(&t).map_err(|_| unlesbar())?;
    Ok(a.bilder.into_iter().map(|b| b.bild).collect())
}

/// Ein Bild von diesem Computer verschlossen ablegen.
#[tauri::command]
pub async fn teilen_bild_senden(app: tauri::AppHandle, zugang: Zugang, projekt: String, schluessel: Schluessel, bild: String, org: String, bildschluessel: String) -> Result<(), String> {
    let inhalt = bilder::holen(&app, &org, &bild, &bildschluessel)?;
    bild_senden(&zugang, &wurzel()?, &projekt, &schluessel, &bild, inhalt).await
}

async fn bild_senden(z: &Zugang, w: &str, projekt: &str, s: &Schluessel, bild: &str, inhalt: Vec<u8>) -> Result<(), String> {
    let paket = teilen::bild_verschliessen(s, projekt, bild, inhalt)?;
    senden(z, w, reqwest::Method::PUT, &bild_pfad(projekt, bild)?, Sendung::Bild(&paket)).await.map(drop)
}

/// Ein Bild der anderen holen und auf diesem Computer ablegen.
#[tauri::command]
pub async fn teilen_bild_holen(app: tauri::AppHandle, zugang: Zugang, projekt: String, schluessel: Schluessel, bild: String, org: String, bildschluessel: String) -> Result<(), String> {
    let inhalt = bild_holen(&zugang, &wurzel()?, &projekt, &schluessel, &bild).await?;
    bilder::dazulegen(&app, &org, &bild, &bildschluessel, &inhalt)
}

async fn bild_holen(z: &Zugang, w: &str, projekt: &str, s: &Schluessel, bild: &str) -> Result<Vec<u8>, String> {
    #[derive(Deserialize)]
    struct Antwort {
        paket: String,
    }
    let t = senden(z, w, reqwest::Method::GET, &bild_pfad(projekt, bild)?, Sendung::Nichts).await?;
    let a: Antwort = serde_json::from_str(&t).map_err(|_| unlesbar())?;
    teilen::bild_oeffnen(&B64.decode(a.paket).map_err(|_| unlesbar())?, s, projekt, bild)
}

/// Für die Probe der stehenden Leitung (leitung.rs): Projekt anmelden und beenden.
#[cfg(test)]
pub(crate) async fn probe_projekt_setzen(adresse: &str, pem: &str, w: &str, projekt: &str, s: &Schluessel) {
    projekt_setzen(&Zugang { adresse: adresse.into(), ausweis_pem: pem.into() }, w, projekt, s, None).await.unwrap();
}
#[cfg(test)]
pub(crate) async fn probe_beenden(adresse: &str, pem: &str, w: &str, projekt: &str) {
    let z = Zugang { adresse: adresse.into(), ausweis_pem: pem.into() };
    senden(&z, w, reqwest::Method::DELETE, &projekt_pfad(projekt, "").unwrap(), Sendung::Nichts).await.unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: &str = "projekt0123456789";

    fn laufen<T>(f: impl std::future::Future<Output = T>) -> T {
        tauri::async_runtime::block_on(f)
    }

    #[test]
    fn nur_verschlossenes_geht_hinaus() {
        // Wächter: offener Inhalt kommt nicht durch, egal an welcher Stelle.
        assert!(text(&Sendung::Stand(b"{\"name\":\"offen\"}")).unwrap_err().contains("nicht verschlossen"));
        assert!(text(&Sendung::Live(b"{\"was\":\"zeiger\"}")).unwrap_err().contains("nicht verschlossen"));
        assert!(text(&Sendung::Bild(b"RIFF....WEBP offen")).unwrap_err().contains("nicht verschlossen"));
        assert!(text(&Sendung::Projekt { schluessel_id: "x", schluessel_paket: Some(b"offen") }).unwrap_err().contains("nicht verschlossen"));
        let s = teilen::neu();
        let b = teilen::paket_verschliessen(&s, P, Art::Stand, r#"{"name":"Geheimwort"}"#, &[b"Geheimwort".to_vec()]).unwrap();
        let t = text(&Sendung::Stand(&b)).unwrap().unwrap();
        let v: serde_json::Value = serde_json::from_str(&t).unwrap();
        assert_eq!(v.as_object().unwrap().len(), 1);
        let gesendet = B64.decode(v["paket"].as_str().unwrap()).unwrap();
        for x in ["Geheimwort", P, s.wert.as_str()] {
            assert!(!gesendet.windows(x.len()).any(|w| w == x.as_bytes()) && !t.contains(x), "{x}");
        }
        // Beim Anmelden: nur die Kennung des Schlüssels, der Wert höchstens verschlossen.
        let team = teilen::neu();
        let sp = teilen::schluessel_fuers_team(&team, P, &s).unwrap();
        let t = text(&Sendung::Projekt { schluessel_id: &s.id, schluessel_paket: Some(&sp) }).unwrap().unwrap();
        assert!(t.contains(&s.id) && !t.contains(&s.wert) && !t.contains(&team.wert));
        assert_eq!(teilen_schluessel_oeffnen(B64.encode(&sp), team, P.into()).unwrap(), s);
    }

    #[test]
    fn staende_kommen_in_portionen_und_zu_gross_heisst_beim_holen_anders() {
        assert_eq!(staende_pfad(P, 7).unwrap(), format!("projekte/{P}/staende?seit=7&portion=1"));
        assert!(beim_holen(fehler(413)).contains("zu holen"));
        assert_eq!(beim_holen(fehler(404)), NICHT_GETEILT, "andere Meldungen bleiben");
    }

    #[test]
    fn kennungen_kommen_nicht_ungeprueft_in_die_adresse() {
        assert_eq!(projekt_pfad(P, "/stand").unwrap(), format!("projekte/{P}/stand"));
        for boese in ["", "../team", "a/b", "A", "a?x", "a#"] {
            assert!(projekt_pfad(boese, "").is_err(), "{boese}");
            assert!(bild_pfad(P, boese).is_err(), "{boese}");
        }
    }

    #[test]
    fn kein_platz_zeigt_den_satz_des_servers() {
        use std::io::{Read, Write};
        let lang = "x".repeat(400);
        for (satz, erwartet) in [("Der Server hat gerade keinen Platz.", "Der Server hat gerade keinen Platz."), ("", "dieses Teams ist voll"), ("<html>", "dieses Teams ist voll"), (lang.as_str(), "dieses Teams ist voll")] {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let adresse = format!("http://{}", l.local_addr().unwrap());
            let antwort = format!("HTTP/1.1 507 Insufficient Storage\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{satz}", satz.len());
            let faden = std::thread::spawn(move || {
                let (mut s, _) = l.accept().unwrap();
                let _ = s.read(&mut [0u8; 4096]).unwrap();
                s.write_all(antwort.as_bytes()).unwrap();
            });
            let e = laufen(anfrage(&reqwest::Client::new(), &adresse, reqwest::Method::GET, "projekte", Sendung::Nichts, None)).unwrap_err();
            assert!(e.contains(erwartet), "{satz}: {e}");
            faden.join().unwrap();
        }
    }

    /// Zwei Brainstorm-Rechner desselben Teams gegen den ECHTEN Server-Code auf
    /// diesem Rechner (tests/teamserver-probe.mjs startet ihn).
    #[test]
    #[ignore = "braucht den lokalen Probe-Server: node tests/teamserver-probe.mjs"]
    fn probe_teilen_mit_lokalem_server() {
        let lies = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} fehlt"));
        // Startwort über die Standardeingabe, Grund siehe team.rs (Probe dort).
        assert_eq!(std::io::stdin().lines().next().expect("Startwort fehlt").unwrap(), "los");
        let w = lies("PROBE_WURZEL");
        let z = |n: &str| {
            let adresse = lies(n);
            assert!(adresse.starts_with("http://127.0.0.1:"));
            // Der Umweg setzt den Ausweis ein; hier genügt irgendein gültiger.
            let k = rcgen::generate_simple_self_signed(vec!["x".into()]).unwrap();
            Zugang { adresse, ausweis_pem: format!("{}{}", k.key_pair.serialize_pem(), k.cert.pem()) }
        };
        let (a, b) = (z("PROBE_A"), z("PROBE_B"));
        laufen(async {
            let team = teilen::neu();
            let s = teilen::neu();
            let id = |t: &Schluessel| t.id.clone();
            senden(&a, &w, reqwest::Method::PUT, "team", Sendung::TeamSchluesselId(&id(&team))).await.unwrap();
            // Ein zweiter Team-Schlüssel wird abgelehnt.
            assert_eq!(senden(&b, &w, reqwest::Method::PUT, "team", Sendung::TeamSchluesselId(&id(&teilen::neu()))).await.unwrap_err(), ANDERER_SCHLUESSEL);
            // Erst anmelden, dann senden.
            let teile = [B64.encode(b"Inhalt")];
            assert_eq!(stand_senden(&a, &w, P, &s, "{}", &teile).await.unwrap_err(), NICHT_GETEILT);
            projekt_setzen(&a, &w, P, &s, Some(&team)).await.unwrap();
            stand_senden(&a, &w, P, &s, r#"{"x":1}"#, &teile).await.unwrap();
            // B findet das Projekt, öffnet den Schlüssel und den Stand.
            let l: serde_json::Value = serde_json::from_str(&senden(&b, &w, reqwest::Method::GET, "projekte", Sendung::Nichts).await.unwrap()).unwrap();
            let p = &l["projekte"][0];
            assert_eq!(p["projekt"], P);
            let auf = teilen_schluessel_oeffnen(p["schluessel_paket"].as_str().unwrap().into(), team, P.into()).unwrap();
            assert_eq!(auf, s);
            let st = staende_holen(&b, &w, P, &auf, 0).await.unwrap();
            assert_eq!((st.len(), st[0].kopf.as_str(), st[0].teile[0].as_str(), st[0].fehler.as_str()), (1, r#"{"x":1}"#, teile[0].as_str(), ""));
            assert!(staende_holen(&b, &w, P, &auf, st[0].nr).await.unwrap().is_empty());
            assert!(staende_holen(&a, &w, P, &s, 0).await.unwrap().is_empty(), "der eigene kommt nicht zurück");
            // Bilder: A legt eins ab, B findet, holt und öffnet es.
            let bild = "00000000000000aa";
            let webp = b"RIFF\x04\0\0\0WEBP-Probe".to_vec();
            bild_senden(&a, &w, P, &s, bild, webp.clone()).await.unwrap();
            assert_eq!(bilder_liste(&b, &w, P).await.unwrap(), [bild]);
            assert_eq!(bild_holen(&b, &w, P, &auf, bild).await.unwrap(), webp);
            assert_eq!(bild_holen(&b, &w, P, &auf, "00000000000000bb").await.unwrap_err(), NICHT_GETEILT);
            assert_eq!(bild_senden(&b, &w, P, &teilen::neu(), "00000000000000bb", webp).await.unwrap_err(), ANDERER_SCHLUESSEL);
            // Mit anderem Schlüssel: Senden abgelehnt, Öffnen meldet den Grund je Paket.
            assert_eq!(stand_senden(&b, &w, P, &teilen::neu(), "{}", &teile).await.unwrap_err(), ANDERER_SCHLUESSEL);
            assert!(staende_holen(&b, &w, P, &teilen::neu(), 0).await.unwrap()[0].fehler.contains("anderen Schlüssel"));
            // Beenden löscht alles.
            senden(&a, &w, reqwest::Method::DELETE, &projekt_pfad(P, "").unwrap(), Sendung::Nichts).await.unwrap();
            assert_eq!(staende_holen(&b, &w, P, &s, 0).await.unwrap_err(), NICHT_GETEILT);
        });
    }
}
