// ============================================================
// Pläne verschicken (S2, Plan docs-intern/dispo-plaene-senden-plan.md)
//
// WICHTIG: Dispo schickt hier NICHTS übers Netz. Es legt nur zwei Dateien
// in einen eigenen Ordner auf diesem Rechner (das PDF und einen
// Mail-Entwurf) und bittet Windows, den Entwurf mit dem Mail-Programm zu
// öffnen. Abschicken tut der Mensch – nachdem er die Mail gesehen hat.
//
// WARUM ein Entwurf als Datei (.eml) und nicht ein einfacher Mail-Link:
// Ein Mail-Link (mailto:) kann kein PDF anhängen. Eine .eml-Datei mit der
// Zeile „X-Unsent: 1“ öffnen Thunderbird und Outlook (klassisch) als
// Entwurf MIT Anhang (Probe S0 am 06.12.2026 mit Thunderbird bestanden).
// Für Apple Mail steht zusätzlich „X-Uniform-Type-Identifier“ drin.
//
// Wo das nicht klappt (neues Outlook, Webmail), gibt es den ERSATZWEG:
// Mail-Fenster über einen Mail-Link (ohne Anhang) + der Ordner mit dem
// markierten PDF, das man hineinzieht.
//
// Was die Oberfläche bestimmt (versand.js): Empfänger, Betreff, Text,
// welcher Weg. Rust prüft trotzdem jede Adresse und jeden Text noch einmal
// – eine Kopfzeile darf nie eingeschleust werden.
//
// Die Dateien landen in %LOCALAPPDATA%\com.antrag3000.dispo\versand\ und
// werden nach 7 Tagen gelöscht (beim Start und vor jedem neuen Ordner).
// Derselbe Ordner dient „Anzeigen“ (H2a): ein Blatt ansehen, ohne es zu
// speichern oder zu verschicken. Sie enthalten Mailadressen (Stufe 2) im
// Klartext – das Mail-Programm legt den Entwurf ohnehin selbst ab.
// Interne Übersichten (Honorare, H4) gehen früher: beim nächsten Start, und
// vor jedem neuen Ordner, sobald sie eine Stunde alt sind.
// ============================================================

use crate::ausgabe::dateiname_mit;
use base64::Engine as _;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;

const AUFHEBEN: Duration = Duration::from_secs(7 * 24 * 3600);
/// Endung der Ordner mit internen Übersichten (Honorare = Stufe 1).
const INTERN: &str = "-intern";
const INTERN_AUFHEBEN: Duration = Duration::from_secs(3600);
const BETREFF_MAX: usize = 200;
const TEXT_MAX: usize = 5000;
const ADRESSEN_MAX: usize = 500;
const MAILTO_MAX: usize = 2000;

// ---- Prüfen und Säubern (wie versand.js) -----------------------------------

/// Brauchbare Mailadresse für den Mail-Kopf: keine Leer-/Steuerzeichen und
/// keins der Zeichen , ; < > " ( ) [ ] \ – damit kann man weder eine zweite
/// Adresse noch eine ganze Kopfzeile einschleusen. Nur ASCII: Adressen mit
/// Umlauten bräuchten eine Sonder-Kodierung, die nicht jedes Programm kann.
pub fn adresse_ok(s: &str) -> bool {
    if s.is_empty() || s.len() > 254 || !s.is_ascii() {
        return false;
    }
    if s.chars().any(|c| c.is_ascii_whitespace() || c.is_ascii_control() || ",;<>\"()[]\\".contains(c)) {
        return false;
    }
    let mut teile = s.split('@');
    let (Some(lokal), Some(domain), None) = (teile.next(), teile.next(), teile.next()) else { return false };
    !lokal.is_empty()
        && !lokal.starts_with('.')
        && !s.contains("..")
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
}

/// Betreff: eine Zeile ohne Steuerzeichen, höchstens BETREFF_MAX Zeichen.
pub fn betreff_sauber(s: &str) -> String {
    let eine: String = s.chars().map(|c| if c.is_control() || c == '\u{2028}' || c == '\u{2029}' { ' ' } else { c }).collect();
    eine.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(BETREFF_MAX).collect()
}

/// Text: Zeilenumbrüche werden einheitlich CRLF (so verlangt es das
/// Mail-Format), andere Steuerzeichen fliegen raus.
pub fn text_sauber(s: &str) -> String {
    let einheitlich = s.replace("\r\n", "\n").replace('\r', "\n").replace(['\u{2028}', '\u{2029}'], "\n");
    let ohne: String = einheitlich.chars().filter(|c| *c == '\n' || *c == '\t' || !c.is_control()).take(TEXT_MAX).collect();
    ohne.trim_end().replace('\n', "\r\n")
}

// ---- Mail-Entwurf bauen ------------------------------------------------------

fn b64(daten: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(daten)
}

/// Base64 in Zeilen zu 76 Zeichen (Vorgabe des Mail-Formats).
fn b64_zeilen(daten: &[u8]) -> String {
    let roh = b64(daten);
    roh.as_bytes().chunks(76).map(|z| std::str::from_utf8(z).unwrap_or_default()).collect::<Vec<_>>().join("\r\n")
}

/// Betreff mit Umlauten nach RFC 2047: „=?UTF-8?B?…?=“. Lange Betreffe in
/// mehrere Stücke (je höchstens 45 Bytes Text -> 60 Zeichen kodiert), nie
/// mitten in einem Umlaut geteilt, getrennt durch Zeilenumbruch + Leerzeichen.
fn betreff_kodiert(betreff: &str) -> String {
    if betreff.is_ascii() && !betreff.contains("=?") {
        return betreff.to_string();
    }
    let mut stuecke = Vec::new();
    let mut aktuell = String::new();
    for c in betreff.chars() {
        if aktuell.len() + c.len_utf8() > 45 {
            stuecke.push(std::mem::take(&mut aktuell));
        }
        aktuell.push(c);
    }
    if !aktuell.is_empty() {
        stuecke.push(aktuell);
    }
    stuecke.iter().map(|s| format!("=?UTF-8?B?{}?=", b64(s.as_bytes()))).collect::<Vec<_>>().join("\r\n ")
}

/// Dateiname im Anhang: einfacher Name (Umlaute durch „_“) für alte
/// Programme, dazu der echte Name nach RFC 2231 („filename*“).
fn anhang_kopf(name: &str) -> String {
    let einfach: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || " .-_".contains(c) { c } else { '_' }).collect();
    let echt: String = name
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    format!(
        "Content-Type: application/pdf; name=\"{einfach}\"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename=\"{einfach}\";\r\n filename*=UTF-8''{echt}"
    )
}

/// „Sat, 05 Dec 2026 23:47:56 +0000“ aus Sekunden seit 1970 (UTC). Ohne
/// zusätzliche Bibliothek: Kalender-Rechnung nach H. Hinnant.
fn datum_mail(sekunden: i64) -> String {
    let tage = sekunden.div_euclid(86_400);
    let rest = sekunden.rem_euclid(86_400);
    let (h, m, s) = (rest / 3600, (rest % 3600) / 60, rest % 60);
    let z = tage + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let tag = doy - (153 * mp + 2) / 5 + 1;
    let monat = if mp < 10 { mp + 3 } else { mp - 9 };
    let jahr = yoe + era * 400 + i64::from(monat <= 2);
    const WT: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"]; // 1.1.1970 = Donnerstag
    const MO: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    format!("{}, {:02} {} {} {:02}:{:02}:{:02} +0000", WT[tage.rem_euclid(7) as usize], tag, MO[(monat - 1) as usize], jahr, h, m, s)
}

/// Der ganze Mail-Entwurf. Empfänger NUR in „Bcc“ (niemand sieht die
/// Adressen der anderen), „An“ bleibt leer (Probe S0: Thunderbird erlaubt das).
pub fn eml_bauen(bcc: &[String], betreff: &str, text: &str, pdf_name: &str, pdf: &[u8], jetzt: i64) -> Result<String, String> {
    if bcc.is_empty() {
        return Err("Es ist niemand mit Mailadresse ausgewählt.".into());
    }
    if bcc.len() > ADRESSEN_MAX {
        return Err(format!("Höchstens {ADRESSEN_MAX} Adressen auf einmal."));
    }
    if let Some(schlecht) = bcc.iter().find(|a| !adresse_ok(a)) {
        return Err(format!("Diese Mailadresse ist nicht brauchbar: {}", betreff_sauber(schlecht)));
    }
    // Lange Bcc-Zeile umbrechen: nach jedem Komma eine neue Zeile, die mit
    // einem Leerzeichen beginnt (so bleibt jede Zeile kurz, wie verlangt).
    let bcc_zeile = bcc.join(",\r\n ");
    let grenze = format!("----dispo-{:x}", jetzt);
    let kopf = [
        "X-Unsent: 1".to_string(),
        "X-Uniform-Type-Identifier: com.apple.mail-draft".to_string(),
        "MIME-Version: 1.0".to_string(),
        format!("Date: {}", datum_mail(jetzt)),
        format!("Bcc: {bcc_zeile}"),
        format!("Subject: {}", betreff_kodiert(&betreff_sauber(betreff))),
        format!("Content-Type: multipart/mixed; boundary=\"{grenze}\""),
    ];
    let teile = [
        format!("--{grenze}"),
        "Content-Type: text/plain; charset=UTF-8".to_string(),
        "Content-Transfer-Encoding: base64".to_string(),
        String::new(),
        b64_zeilen(text_sauber(text).as_bytes()),
        format!("--{grenze}"),
        anhang_kopf(pdf_name),
        String::new(),
        b64_zeilen(pdf),
        format!("--{grenze}--"),
        String::new(),
    ];
    Ok(format!("{}\r\n\r\n{}", kopf.join("\r\n"), teile.join("\r\n")))
}

/// Mail-Link prüfen, bevor Windows ihn bekommt: muss mit „mailto:“
/// beginnen, darf keine Leer- oder Steuerzeichen enthalten (alles ist
/// kodiert, siehe versand.js mailLink) und nicht zu lang sein.
pub fn mailto_ok(url: &str) -> bool {
    url.starts_with("mailto:") && url.len() <= MAILTO_MAX && url.is_ascii() && !url.chars().any(|c| c.is_ascii_whitespace() || c.is_ascii_control())
}

// ---- Ordner ------------------------------------------------------------------

fn versand_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let basis = app.path().app_local_data_dir().map_err(|e| format!("Datenordner nicht ermittelbar: {e}"))?;
    Ok(basis.join("versand"))
}

/// Alte Unterordner löschen: älter als 7 Tage, interne schon älter als
/// `intern_ab`. Fehler sind egal (z. B. PDF noch offen) – dann eben beim
/// nächsten Mal.
fn aufraeumen(ordner: &Path, jetzt: SystemTime, intern_ab: Duration) {
    let Ok(eintraege) = std::fs::read_dir(ordner) else { return };
    for e in eintraege.flatten() {
        let grenze = if e.file_name().to_string_lossy().ends_with(INTERN) { intern_ab } else { AUFHEBEN };
        let alt = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| jetzt.duration_since(t).ok()).is_some_and(|d| d > grenze);
        if alt && e.path().is_dir() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

/// Neuer Unterordner je Versand (Zeit + Zufall), damit nichts überschrieben wird.
/// `intern`: interne Übersicht, wird früher gelöscht.
fn neuer_ordner(app: &tauri::AppHandle, intern: bool) -> Result<PathBuf, String> {
    let ordner = versand_ordner(app)?;
    let jetzt = SystemTime::now();
    aufraeumen(&ordner, jetzt, INTERN_AUFHEBEN);
    let mut zufall = [0u8; 4];
    getrandom::fill(&mut zufall).map_err(|_| "Kein Zufall vom Betriebssystem verfügbar.".to_string())?;
    let sek = jetzt.duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let ziel = ordner.join(format!("{sek}-{}{}", zufall.iter().map(|b| format!("{b:02x}")).collect::<String>(), if intern { INTERN } else { "" }));
    std::fs::create_dir_all(&ziel).map_err(|e| format!("Ordner für den Versand nicht anlegbar: {e}"))?;
    Ok(ziel)
}

/// Beim Start: alte Ordner (älter als 7 Tage, interne alle) löschen – auch wenn danach nie
/// wieder etwas verschickt oder angezeigt wird. Im Hintergrund, damit der
/// Start nicht wartet.
pub fn beim_start_aufraeumen(app: &tauri::AppHandle) {
    let Ok(ordner) = versand_ordner(app) else { return };
    std::thread::spawn(move || aufraeumen(&ordner, SystemTime::now(), Duration::ZERO));
}

async fn pdf_zeichnen(dok: String, logo: Option<String>) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || crate::logo::pdf_erzeugen(&dok, logo.as_deref())).await.map_err(|e| format!("PDF-Erzeugung abgebrochen: {e}"))?
}

// ---- Befehle -----------------------------------------------------------------

/// PDF + Mail-Entwurf anlegen und den Entwurf öffnen. Liefert den Pfad des
/// PDFs (für „Ordner zeigen“, falls der Entwurf ohne Anhang aufgeht).
#[tauri::command]
pub async fn mail_entwurf_oeffnen(app: tauri::AppHandle, dok: String, logo: Option<String>, name: String, bcc: Vec<String>, betreff: String, text: String) -> Result<String, String> {
    let pdf = pdf_zeichnen(dok, logo).await?;
    let pdf_name = dateiname_mit(&name, "pdf");
    let jetzt = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let eml = eml_bauen(&bcc, &betreff, &text, &pdf_name, &pdf, jetzt)?;
    let ordner = neuer_ordner(&app, false)?;
    let pdf_pfad = ordner.join(&pdf_name);
    let eml_pfad = ordner.join(dateiname_mit(&name, "eml"));
    std::fs::write(&pdf_pfad, &pdf).map_err(|e| format!("PDF nicht speicherbar: {e}"))?;
    std::fs::write(&eml_pfad, eml.as_bytes()).map_err(|e| format!("Mail-Entwurf nicht speicherbar: {e}"))?;
    tauri_plugin_opener::open_path(&eml_pfad, None::<&str>)
        .map_err(|e| format!("Kein Programm für Mail-Entwürfe gefunden ({e}). Bitte den anderen Weg nehmen."))?;
    Ok(pdf_pfad.display().to_string())
}

/// Ersatzweg: PDF anlegen, im Explorer markiert zeigen und – wenn
/// mitgegeben – den Mail-Link öffnen (Mail-Fenster ohne Anhang).
#[tauri::command]
pub async fn ersatzweg_oeffnen(app: tauri::AppHandle, dok: String, logo: Option<String>, name: String, mailto: Option<String>) -> Result<String, String> {
    if let Some(url) = &mailto {
        if !mailto_ok(url) {
            return Err("Der Mail-Link ist ungültig oder zu lang.".into());
        }
    }
    let pdf = pdf_zeichnen(dok, logo).await?;
    let ordner = neuer_ordner(&app, false)?;
    let pdf_pfad = ordner.join(dateiname_mit(&name, "pdf"));
    std::fs::write(&pdf_pfad, &pdf).map_err(|e| format!("PDF nicht speicherbar: {e}"))?;
    if let Some(url) = mailto {
        tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| format!("Das Mail-Programm ließ sich nicht öffnen ({e})."))?;
    }
    tauri_plugin_opener::reveal_item_in_dir(&pdf_pfad).map_err(|e| format!("Der Ordner ließ sich nicht zeigen ({e})."))?;
    Ok(pdf_pfad.display().to_string())
}

/// „Anzeigen“ (Nutzer 07.12.2026): das Blatt als PDF zeichnen, in einen
/// eigenen Unterordner legen (wird nach 7 Tagen gelöscht) und mit dem
/// Standard-PDF-Programm öffnen. Nichts wird verschickt, und nichts landet
/// dort, wo der Nutzer sonst seine Dateien speichert. `intern` (H4): Honorar-
/// und Zuschauer-Übersicht – die Kopie wird schon beim nächsten Start gelöscht.
#[tauri::command]
pub async fn pdf_anzeigen(app: tauri::AppHandle, dok: String, logo: Option<String>, name: String, intern: bool) -> Result<(), String> {
    let pdf = pdf_zeichnen(dok, logo).await?;
    let ordner = neuer_ordner(&app, intern)?;
    let pfad = ordner.join(dateiname_mit(&name, "pdf"));
    std::fs::write(&pfad, &pdf).map_err(|e| format!("PDF nicht speicherbar: {e}"))?;
    tauri_plugin_opener::open_path(&pfad, None::<&str>).map_err(|e| format!("Kein Programm zum Anzeigen von PDFs gefunden ({e})."))?;
    Ok(())
}

/// Welches Programm öffnet Mail-Entwürfe (.eml) und Mail-Links (mailto:)?
/// Nur LESEN aus der Windows-Registrierung, nichts ändern. Die Oberfläche
/// (versand.js mailWeg) entscheidet daraus den Weg.
#[derive(Serialize)]
pub struct MailProgramm {
    pub system: &'static str,
    pub eml: String,
    pub mailto: String,
}

#[tauri::command]
pub fn mail_programm() -> MailProgramm {
    let system = if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" };
    #[cfg(windows)]
    {
        let eml = registry_text(true, r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.eml\UserChoice", "ProgId")
            .or_else(|| registry_text(false, ".eml", ""))
            .unwrap_or_default();
        let mailto = registry_text(true, r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\mailto\UserChoice", "ProgId").unwrap_or_default();
        MailProgramm { system, eml, mailto }
    }
    #[cfg(not(windows))]
    MailProgramm { system, eml: String::new(), mailto: String::new() }
}

/// Einen Text-Wert aus der Registrierung lesen (benutzer = HKCU, sonst HKCR).
/// `wert` leer = Standardwert. None, wenn es ihn nicht gibt.
#[cfg(windows)]
fn registry_text(benutzer: bool, schluessel: &str, wert: &str) -> Option<String> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let breit = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let pfad = breit(schluessel);
    let name = breit(wert);
    let wurzel = if benutzer { HKEY_CURRENT_USER } else { HKEY_CLASSES_ROOT };
    let mut puffer = vec![0u16; 512];
    let mut groesse = (puffer.len() * 2) as u32;
    // SAFETY: Alle Zeiger zeigen auf eigene, ausreichend große Puffer;
    // RegGetValueW schreibt höchstens `groesse` Bytes und setzt die Länge.
    let fehler = unsafe {
        RegGetValueW(
            wurzel,
            pfad.as_ptr(),
            if wert.is_empty() { std::ptr::null() } else { name.as_ptr() },
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            puffer.as_mut_ptr().cast(),
            &mut groesse,
        )
    };
    if fehler != 0 {
        return None;
    }
    let zeichen = (groesse as usize / 2).min(puffer.len());
    let text = String::from_utf16_lossy(&puffer[..zeichen]);
    let text = text.trim_end_matches('\0').trim().to_string();
    (!text.is_empty()).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bcc() -> Vec<String> {
        vec!["a@example.org".into(), "b@example.org".into()]
    }

    #[test]
    fn adressen_ohne_einschleusen() {
        for gut in ["a@b.de", "vor.name+dispo@theater-x.example.org"] {
            assert!(adresse_ok(gut), "{gut}");
        }
        for schlecht in ["", "a@b", "a b@c.de", "a@b.de\r\nBcc: x@y.de", "a@b.de,c@d.de", "a@b.de;c@d.de", "<a@b.de>", "\"a\"@b.de", "a@@b.de", "a@b..de", ".a@b.de", "a@b.de.", "jürgen@b.de", "a@b.de\0"] {
            assert!(!adresse_ok(schlecht), "{schlecht:?}");
        }
    }

    #[test]
    fn betreff_und_text_saeubern() {
        assert_eq!(betreff_sauber("Woche\r\nBcc: boese@x.de"), "Woche Bcc: boese@x.de");
        assert_eq!(betreff_sauber(&"ä".repeat(500)).chars().count(), BETREFF_MAX);
        assert_eq!(text_sauber("a\nb\rc\u{7}d\r\n\r\n"), "a\r\nb\r\ncd");
    }

    #[test]
    fn entwurf_aufbau() {
        let eml = eml_bauen(&bcc(), "Wochendispo KW 50 – Freie Bühne", "Hallo\nGrüße", "Wochendispo Bühne.pdf", b"%PDF-1.4 test", 1_796_514_476).unwrap();
        let (kopf, rest) = eml.split_once("\r\n\r\n").unwrap();
        assert!(kopf.starts_with("X-Unsent: 1\r\n"));
        assert!(kopf.contains("X-Uniform-Type-Identifier: com.apple.mail-draft"));
        assert!(kopf.contains("Bcc: a@example.org,\r\n b@example.org"));
        assert!(!kopf.contains("\r\nTo:") && !kopf.contains("\r\nCc:"));
        assert!(kopf.contains("Subject: =?UTF-8?B?"));
        assert!(rest.contains(&b64_zeilen("Hallo\r\nGrüße".as_bytes())));
        assert!(rest.contains("filename*=UTF-8''Wochendispo%20B%C3%BChne.pdf"));
        assert!(rest.contains("filename=\"Wochendispo B_hne.pdf\""));
        assert!(rest.contains(&b64(b"%PDF-1.4 test")));
        // Jede Zeile höchstens 998 Zeichen (Vorgabe des Mail-Formats), nur CRLF.
        assert!(eml.split("\r\n").all(|z| z.len() <= 998 && !z.contains('\n') && !z.contains('\r')));
    }

    #[test]
    fn eingeschleuste_kopfzeilen_wirken_nicht() {
        let eml = eml_bauen(&bcc(), "Plan\r\nBcc: dieb@boese.de\r\n", "x", "a.pdf", b"x", 0).unwrap();
        let kopf = eml.split_once("\r\n\r\n").unwrap().0;
        // Der Text bleibt harmlos IM Betreff – er wird keine eigene Kopfzeile.
        assert!(kopf.split("\r\n").any(|z| z == "Subject: Plan Bcc: dieb@boese.de"));
        assert_eq!(kopf.split("\r\n").filter(|z| z.starts_with("Bcc:")).count(), 1);
        assert!(!kopf.split("\r\n").any(|z| z.starts_with("Bcc:") && z.contains("dieb")));
        assert!(eml_bauen(&["a@b.de\r\nTo: x@y.de".into()], "x", "x", "a.pdf", b"x", 0).is_err());
        assert!(eml_bauen(&[], "x", "x", "a.pdf", b"x", 0).is_err());
    }

    #[test]
    fn langer_betreff_in_stuecken_ohne_geteilten_umlaut() {
        let lang = "Ä".repeat(120);
        let k = betreff_kodiert(&lang);
        let stuecke: Vec<&str> = k.split("\r\n ").collect();
        assert!(stuecke.len() > 1);
        let mut zusammen = Vec::new();
        for s in &stuecke {
            assert!(s.starts_with("=?UTF-8?B?") && s.ends_with("?=") && s.len() <= 75, "{s}");
            let roh = base64::engine::general_purpose::STANDARD.decode(&s[10..s.len() - 2]).unwrap();
            assert!(std::str::from_utf8(&roh).is_ok(), "Stück teilt einen Umlaut");
            zusammen.extend(roh);
        }
        assert_eq!(String::from_utf8(zusammen).unwrap(), lang);
        assert_eq!(betreff_kodiert("Plan KW 50"), "Plan KW 50");
    }

    #[test]
    fn viele_adressen_kurze_zeilen() {
        let viele: Vec<String> = (0..300).map(|i| format!("probe{i:03}@example.org")).collect();
        let eml = eml_bauen(&viele, "x", "x", "a.pdf", b"x", 0).unwrap();
        assert!(eml.split("\r\n").all(|z| z.len() <= 78));
        let zu_viele: Vec<String> = (0..501).map(|i| format!("p{i}@example.org")).collect();
        assert!(eml_bauen(&zu_viele, "x", "x", "a.pdf", b"x", 0).is_err());
    }

    #[test]
    fn datum_im_mailformat() {
        assert_eq!(datum_mail(0), "Thu, 01 Jan 1970 00:00:00 +0000");
        assert_eq!(datum_mail(1_796_514_476), "Sat, 05 Dec 2026 23:47:56 +0000");
        assert_eq!(datum_mail(951_782_400), "Tue, 29 Feb 2000 00:00:00 +0000");
    }

    #[test]
    fn mail_link_pruefung() {
        assert!(mailto_ok("mailto:?bcc=a%40b.de&subject=x"));
        assert!(!mailto_ok("https://boese.de"));
        assert!(!mailto_ok("mailto:?subject=a b"));
        assert!(!mailto_ok("mailto:?subject=a\r\nb"));
        assert!(!mailto_ok(&format!("mailto:?{}", "a".repeat(MAILTO_MAX))));
        assert!(!mailto_ok("mailto:?subject=Bühne"));
    }

    /// Muster-Entwurf zum Anschauen im echten Mail-Programm:
    /// DISPO_PDF_JSON=<dok.json> DISPO_EML_AUS=<ziel.eml> cargo test muster_mail_entwurf -- --ignored
    #[test]
    #[ignore]
    fn muster_mail_entwurf() {
        let dok = std::fs::read_to_string(std::env::var("DISPO_PDF_JSON").expect("DISPO_PDF_JSON fehlt")).unwrap();
        let aus = std::env::var("DISPO_EML_AUS").expect("DISPO_EML_AUS fehlt");
        let pdf = crate::pdf::erzeugen(&dok).unwrap();
        let adressen: Vec<String> = (1..=25).map(|i| format!("probe{i:02}@example.org")).collect();
        let jetzt = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
        let eml = eml_bauen(&adressen, "Wochendispo KW 2 (11.–17. Januar 2027) – Freie Bühne", "Hallo zusammen,\n\nanbei die Wochendispo.\n\nViele Grüße\nFreie Bühne", &dateiname_mit("Wochendispo 2027-KW02 Freie Bühne", "pdf"), &pdf, jetzt).unwrap();
        std::fs::write(aus, eml).unwrap();
    }

    #[test]
    fn aufraeumen_loescht_nur_alte_ordner() {
        let basis = std::env::temp_dir().join(format!("dispo-versand-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&basis);
        std::fs::create_dir_all(basis.join("neu")).unwrap();
        std::fs::create_dir_all(basis.join("1-ab-intern")).unwrap();
        std::fs::write(basis.join("datei.txt"), "x").unwrap();
        // „Jetzt“ 8 Tage in der Zukunft: dann ist der Ordner alt.
        aufraeumen(&basis, SystemTime::now(), INTERN_AUFHEBEN);
        assert!(basis.join("neu").exists());
        assert!(basis.join("1-ab-intern").exists(), "eben geöffnet: bleibt");
        // Beim Start (ZERO) gehen interne sofort, die anderen bleiben.
        aufraeumen(&basis, SystemTime::now() + Duration::from_secs(5), Duration::ZERO);
        assert!(!basis.join("1-ab-intern").exists());
        assert!(basis.join("neu").exists());
        aufraeumen(&basis, SystemTime::now() + Duration::from_secs(8 * 24 * 3600), INTERN_AUFHEBEN);
        assert!(!basis.join("neu").exists());
        assert!(basis.join("datei.txt").exists(), "Dateien bleiben, nur Ordner gehen");
        let _ = std::fs::remove_dir_all(&basis);
    }
}
