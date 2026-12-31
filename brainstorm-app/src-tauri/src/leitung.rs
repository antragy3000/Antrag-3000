// ============================================================
// Brainstorm 3000 – stehende Leitung zum Live-Arbeiten (Schritt L2)
// ============================================================
//
// WAS: Solange ein geteiltes Projekt offen ist, hält das Programm eine Leitung
// zum Team-Server. Änderungen und Mauszeiger gehen damit sofort zu allen
// anderen, die das Projekt gerade offen haben. Der Server reicht nur weiter
// (server/api/src/brainstorm_live.rs), öffnen kann er nichts.
//
// WIE: Der Server antwortet auf EINE Anfrage und hört nicht auf zu antworten:
// Jede Nachricht ist ein weiteres Stück dieser Antwort. Gesendet wird mit
// gewöhnlichen Anfragen über ablage.rs, dem einzigen Weg dorthin. Auch hier
// gilt: Das Fenster gibt Inhalt herein, verschlossen wird in Rust.
//
// Es gibt höchstens ZWEI Leitungen: die des geöffneten Projekts und die in
// dessen Gastraum (gast.rs). Reißt eine ab, sagt das hier nur Bescheid; neu
// verbindet live.js.

use crate::ablage::{anfrage, projekt_pfad, Sendung, Zugang};
use crate::team::{client_leitung, wurzel};
use crate::teilen::{self, Art, Schluessel};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{async_runtime::JoinHandle, ipc::Channel};

/// Ein Ereignis des Servers höchstens (Nachricht 256 KB in base64, mit Rand).
const EREIGNIS_MAX: usize = 400 * 1024;

#[derive(Clone)]
struct Ziel {
    client: reqwest::Client,
    adresse: String,
    projekt: String,
    schluessel: Schluessel,
}

struct Offen {
    nr: u32,
    ziel: Ziel,
    aufgabe: JoinHandle<()>,
}

#[derive(Default)]
pub struct Leitung(Mutex<(u32, Vec<Offen>)>);

const LEITUNGEN_MAX: usize = 2;

/// Zerlegt die Antwort in Ereignisse. Ein Stück aus dem Netz kann mitten in
/// einem Ereignis aufhören, darum wird der Rest aufgehoben.
#[derive(Default)]
struct Zerleger(Vec<u8>);

impl Zerleger {
    fn dazu(&mut self, stueck: &[u8]) -> Result<Vec<(String, Value)>, String> {
        self.0.extend_from_slice(stueck);
        let mut fertig = vec![];
        while let Some(i) = self.0.windows(2).position(|w| w == b"\n\n") {
            let ereignis: Vec<u8> = self.0.drain(..i + 2).collect();
            let text = String::from_utf8_lossy(&ereignis);
            let feld = |name: &str| text.lines().find_map(|z| z.strip_prefix(name)).map(str::trim);
            // Zeilen mit „:“ am Anfang sind nur Lebenszeichen.
            if let (Some(art), Some(daten)) = (feld("event:"), feld("data:")) {
                fertig.push((art.to_string(), serde_json::from_str(daten).map_err(|_| "Die Leitung zum Team-Server ist gestört.".to_string())?));
            }
        }
        if self.0.len() > EREIGNIS_MAX {
            return Err("Die Leitung zum Team-Server ist gestört.".into());
        }
        Ok(fertig)
    }
}

/// Ereignis des Servers -> was das Fenster bekommt. None = nicht für uns.
fn uebersetzen(art: &str, d: &Value, projekt: &str, s: &Schluessel) -> Option<Value> {
    match art {
        "hallo" => Some(json!({ "art": "hallo", "leitung": d["leitung"].as_u64()?, "andere": d["andere"].as_array()?.iter().filter_map(Value::as_u64).collect::<Vec<_>>(), "zuschauer": d["zuschauer"].as_array().map(|z| z.iter().filter_map(Value::as_u64).collect::<Vec<_>>()).unwrap_or_default() })),
        "da" | "weg" => Some(json!({ "art": art, "leitung": d["leitung"].as_u64()?, "zuschauer": d["zuschauer"].as_bool().unwrap_or(false) })),
        "paket" => {
            // Was sich nicht öffnen lässt, wird übergangen: Der nächste Abgleich bringt es ohnehin.
            let bytes = B64.decode(d["paket"].as_str()?).ok()?;
            let (kopf, teile) = teilen::paket_oeffnen(&bytes, s, projekt, Art::Live).ok()?;
            Some(json!({ "art": "nachricht", "von": d["von"].as_u64()?, "kopf": kopf, "teile": teile.iter().map(|t| B64.encode(t)).collect::<Vec<_>>() }))
        }
        _ => None,
    }
}

/// Leitung öffnen und lesen, bis sie endet. -> Grund
async fn lesen(z: &Ziel, melden: impl Fn(Value)) -> String {
    let pfad = match projekt_pfad(&z.projekt, &format!("/live?schluessel_id={}", z.schluessel.id)) {
        Ok(p) => p,
        Err(e) => return e,
    };
    let mut antwort = match anfrage(&z.client, &z.adresse, reqwest::Method::GET, &pfad, Sendung::Nichts, None).await {
        Ok(a) => a,
        Err(e) => return e,
    };
    let mut zerleger = Zerleger::default();
    loop {
        match antwort.chunk().await {
            Ok(Some(b)) => match zerleger.dazu(&b) {
                Ok(liste) => liste.iter().filter_map(|(art, d)| uebersetzen(art, d, &z.projekt, &z.schluessel)).for_each(&melden),
                Err(e) => return e,
            },
            _ => return "Die Leitung zum Team-Server ist abgerissen.".into(),
        }
    }
}

async fn schicken(z: &Ziel, leitung: u64, kopf: &str, teile: &[String]) -> Result<(), String> {
    let teile = teile.iter().map(|t| B64.decode(t).map_err(|_| "Interner Fehler: Ein Teil der Nachricht ist kein base64.".to_string())).collect::<Result<Vec<_>, _>>()?;
    let paket = teilen::paket_verschliessen(&z.schluessel, &z.projekt, Art::Live, kopf, &teile)?;
    let pfad = projekt_pfad(&z.projekt, &format!("/live/{leitung}"))?;
    anfrage(&z.client, &z.adresse, reqwest::Method::POST, &pfad, Sendung::Live(&paket), Some(15)).await.map(drop)
}

/// Leitung für ein geteiltes Projekt oder einen Gastraum öffnen; eine frühere
/// dorthin wird beendet, und die älteste, wenn es zu viele würden.
/// -> Nummer, mit der man sie wieder schließt. Alles Weitere kommt über `kanal`.
#[tauri::command]
pub fn live_verbinden(zustand: tauri::State<'_, Leitung>, zugang: Zugang, projekt: String, schluessel: Schluessel, kanal: Channel<Value>) -> Result<u32, String> {
    let ziel = Ziel { client: client_leitung(&zugang.ausweis_pem, &wurzel()?)?, adresse: zugang.adresse, projekt, schluessel };
    let mut z = zustand.0.lock().unwrap();
    while let Some(i) = z.1.iter().position(|o| o.ziel.projekt == ziel.projekt).or((z.1.len() >= LEITUNGEN_MAX).then_some(0)) {
        z.1.remove(i).aufgabe.abort();
    }
    z.0 += 1;
    let nr = z.0;
    let z2 = ziel.clone();
    let aufgabe = tauri::async_runtime::spawn(async move {
        let grund = lesen(&z2, |v| drop(kanal.send(v))).await;
        let _ = kanal.send(json!({ "art": "zu", "grund": grund }));
    });
    z.1.push(Offen { nr, ziel, aufgabe });
    Ok(nr)
}

/// Leitung schließen. Gibt es sie nicht mehr, passiert nichts.
#[tauri::command]
pub fn live_trennen(zustand: tauri::State<'_, Leitung>, nr: u32) {
    let mut z = zustand.0.lock().unwrap();
    if let Some(i) = z.1.iter().position(|o| o.nr == nr) {
        z.1.remove(i).aufgabe.abort();
    }
}

/// Nachricht an alle anderen im Projekt. `kopf` = JSON (live.js), `teile` = Yjs-Änderungen in base64.
#[tauri::command]
pub async fn live_senden(zustand: tauri::State<'_, Leitung>, nr: u32, leitung: u64, kopf: String, teile: Vec<String>) -> Result<(), String> {
    let ziel = {
        let z = zustand.0.lock().unwrap();
        z.1.iter().find(|o| o.nr == nr).map(|o| o.ziel.clone()).ok_or("Die Leitung ist nicht mehr offen.")?
    };
    schicken(&ziel, leitung, &kopf, &teile).await
}

#[cfg(test)]
mod tests {
    use super::*;
    const P: &str = "projekt0123456789";

    #[test]
    fn zerlegen_auch_mitten_im_ereignis() {
        let mut z = Zerleger::default();
        let alles = b"event: hallo\ndata: {\"leitung\":2,\"andere\":[1]}\n\n: lebt\n\nevent: weg\ndata: {\"leitung\":1}\n\n";
        let mut kam = vec![];
        for b in alles {
            kam.extend(z.dazu(&[*b]).unwrap());
        }
        assert_eq!(kam.iter().map(|(a, _)| a.as_str()).collect::<Vec<_>>(), ["hallo", "weg"]);
        assert_eq!(z.dazu(alles).unwrap().len(), 2);
        assert!(z.dazu(b"event: x\ndata: kein json\n\n").is_err());
        assert!(Zerleger::default().dazu(&vec![b'x'; EREIGNIS_MAX + 1]).is_err(), "wächst nicht endlos");
    }

    /// Nachgebaut aus der Meldung RUSTSEC-2026-0650: Ein interner Name von
    /// serde_json hebt die Grenze für ineinander geschachtelte Listen auf. Bis
    /// 1.0.156 stürzt das ganze Programm daran ab. Tauri schaltet die Funktion
    /// ein, darum trifft es jede Stelle, die fremdes JSON liest.
    fn geschachtelt(lagen: usize) -> String {
        (0..lagen).fold("1".to_string(), |innen, _| {
            let text = format!("{}{innen}{}", "[".repeat(120), "]".repeat(120)).replace('\\', "\\u005c").replace('"', "\\u0022");
            format!(r#"{{"$serde_json::private::RawValue":"{text}"}}"#)
        })
    }

    #[test]
    fn tiefe_schachtelung_wird_abgelehnt() {
        // Erst zwei Lagen: Eine alte Fassung fällt schon hier auf, ohne Absturz.
        for lagen in [2, 100, 400] {
            let boese = geschachtelt(lagen);
            assert!(serde_json::from_str::<Value>(&boese).is_err(), "{lagen} Lagen");
            // Als Ereignis des Servers
            assert!(Zerleger::default().dazu(format!("event: paket\ndata: {boese}\n\n").as_bytes()).is_err(), "{lagen} Lagen");
            // Als Kopf eines Pakets
            assert!(teilen::paket_verschliessen(&teilen::neu(), P, Art::Live, &format!(r#"{{"a":{boese}}}"#), &[]).is_err(), "{lagen} Lagen");
        }
    }

    #[test]
    fn nur_echte_nachrichten_kommen_durch() {
        let s = teilen::neu();
        let paket = |s: &Schluessel, projekt: &str, art| json!({ "von": 3, "paket": B64.encode(teilen::paket_verschliessen(s, projekt, art, r#"{"was":"zeiger"}"#, &[]).unwrap()) });
        let v = uebersetzen("paket", &paket(&s, P, Art::Live), P, &s).unwrap();
        assert_eq!((v["von"].as_u64(), v["kopf"].as_str()), (Some(3), Some(r#"{"was":"zeiger"}"#)));
        // Anderer Schlüssel, anderes Projekt, ein Stand als Live-Nachricht untergeschoben
        for d in [paket(&teilen::neu(), P, Art::Live), paket(&s, "anderesprojekt00", Art::Live), paket(&s, P, Art::Stand), json!({ "von": 3, "paket": "x" }), json!({})] {
            assert!(uebersetzen("paket", &d, P, &s).is_none());
        }
        assert!(uebersetzen("befehl", &json!({ "leitung": 1 }), P, &s).is_none());
    }

    /// Mit dem echten Server-Code auf diesem Rechner (tests/teamserver-probe.mjs).
    #[test]
    #[ignore]
    fn probe_live_mit_lokalem_server() {
        use std::{sync::mpsc, time::{Duration, Instant}};
        let lies = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} fehlt"));
        assert_eq!(std::io::stdin().lines().next().expect("Startwort fehlt").unwrap(), "los");
        let w = lies("PROBE_WURZEL");
        let k = rcgen::generate_simple_self_signed(vec!["x".into()]).unwrap();
        let pem = format!("{}{}", k.key_pair.serialize_pem(), k.cert.pem());
        let s = teilen::neu();
        let ziel = |n: &str| {
            let adresse = lies(n);
            assert!(adresse.starts_with("http://127.0.0.1:"));
            Ziel { client: client_leitung(&pem, &w).unwrap(), adresse, projekt: "probelive".into(), schluessel: s.clone() }
        };
        let (a, b) = (ziel("PROBE_A"), ziel("PROBE_B"));
        let auf = |z: &Ziel| {
            let (tx, rx) = mpsc::channel();
            let z = z.clone();
            let h = tauri::async_runtime::spawn(async move {
                let tx2 = tx.clone();
                let grund = lesen(&z, move |v| drop(tx.send(v))).await;
                let _ = tx2.send(json!({ "art": "zu", "grund": grund }));
            });
            (h, rx)
        };
        let warte = |rx: &mpsc::Receiver<Value>| rx.recv_timeout(Duration::from_secs(5)).expect("nichts angekommen");
        let laufen = |f| tauri::async_runtime::block_on::<_>(f);
        // Noch nicht geteilt
        assert_eq!(warte(&auf(&a).1)["grund"], crate::ablage::NICHT_GETEILT);
        laufen(Box::pin(crate::ablage::probe_projekt_setzen(&a.adresse, &pem, &w, "probelive", &s)) as std::pin::Pin<Box<dyn std::future::Future<Output = ()>>>);
        let (_ha, ra) = auf(&a);
        let la = warte(&ra)["leitung"].as_u64().unwrap();
        let (hb, rb) = auf(&b);
        assert_eq!(warte(&rb)["andere"], json!([la]));
        assert_eq!(warte(&ra)["art"], "da");
        let start = Instant::now();
        laufen(Box::pin(async { schicken(&a, la, r#"{"was":"aenderung","blatt":"b1"}"#, &[B64.encode(b"yjs")]).await.unwrap() }));
        let n = warte(&rb);
        println!("Laufzeit einer Änderung: {:?}", start.elapsed());
        assert_eq!((n["art"].as_str(), n["von"].as_u64(), n["teile"][0].as_str()), (Some("nachricht"), Some(la), Some(B64.encode(b"yjs").as_str())));
        // B legt auf: A erfährt es. „Teilen beenden“: A's Leitung endet sofort.
        hb.abort();
        assert_eq!(warte(&ra)["art"], "weg");
        laufen(Box::pin(crate::ablage::probe_beenden(&a.adresse, &pem, &w, "probelive")));
        assert_eq!(warte(&ra)["art"], "zu");
    }
}
