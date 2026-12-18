//! Dispo 3000 – Kalender-Abo (.ics) für die Links für Mitwirkende (W2b).
//!
//! WAS: Aus den Terminen EINER Person (dispo_oeffentlich::termine_von) wird
//! eine Kalender-Datei im Standardformat iCalendar (RFC 5545). Handy- und
//! Computer-Kalender (Google, Apple, Outlook, Thunderbird) können sie
//! abonnieren und holen sie regelmäßig neu.
//!
//! WARUM so viele kleine Regeln: Das Format ist alt und streng.
//!  - Zeilen enden mit CR LF (Wagenrücklauf + Zeilenvorschub).
//!  - Eine Zeile hat höchstens 75 Byte; längere werden „gefaltet“ (die
//!    Fortsetzung beginnt mit einem Leerzeichen). Dabei darf kein Umlaut oder
//!    Emoji zerschnitten werden, sonst zeigt der Kalender Zeichensalat.
//!  - In Texten müssen \ ; , und Zeilenumbrüche maskiert werden. Sonst könnte
//!    ein Termin-Titel wie „…\r\nBEGIN:VEVENT“ falsche Termine einschleusen.
//!  - Uhrzeiten stehen als Ortszeit mit Zeitzone (Europe/Berlin, gilt gleich
//!    für Wien und Zürich) – NIE in UTC umgerechnet. So stimmt 19:30 im Juli
//!    wie im Januar, und die Sommerzeit rechnet der Kalender selbst.
//!  - Jeder Termin hat eine feste Kennung (UID). Ändert sich ein Termin,
//!    ersetzt der Kalender ihn, statt ihn doppelt zu zeigen.
//!  - Terminvorschläge (dispo_vorschlag.rs) stehen als „vorläufig“
//!    (STATUS:TENTATIVE) drin – mit DERSELBEN UID wie später der feste
//!    Termin. Macht die Disposition ihn fest, ersetzt der Kalender den
//!    Vorschlag einfach.
//!  - Probe mit freigegebenem Ablauf (PP8): Im Kalender steht die eigene
//!    Anwesenheitszeit statt der ganzen Probe (Nutzer 11.12.2026, F5 a); die
//!    Gesamtzeit und die eigenen Blöcke stehen in der Beschreibung.

use sha2::{Digest, Sha256};

use crate::dispo_oeffentlich::{datum_lesen, zeit_lesen, AblaufOeffentlich, TerminOeffentlich};

pub const ZEITZONE: &str = "Europe/Berlin";

const VTIMEZONE: &[&str] = &[
    "BEGIN:VTIMEZONE",
    "TZID:Europe/Berlin",
    "X-LIC-LOCATION:Europe/Berlin",
    "BEGIN:DAYLIGHT",
    "TZOFFSETFROM:+0100",
    "TZOFFSETTO:+0200",
    "TZNAME:CEST",
    "DTSTART:19700329T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0200",
    "TZOFFSETTO:+0100",
    "TZNAME:CET",
    "DTSTART:19701025T030000",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
    "END:STANDARD",
    "END:VTIMEZONE",
];

/// Termin-Arten wie in Dispo (termine.js, TERMIN_ARTEN).
pub fn art_text(art: &str) -> &str {
    match art {
        "probe" => "Probe",
        "endprobe" => "Endprobe",
        "vorstellung" => "Vorstellung",
        "aufbau" => "Aufbau",
        "abbau" => "Abbau",
        "technik" => "Technik",
        "reise" => "Reise",
        "besprechung" => "Besprechung",
        "sonstiges" => "Sonstiges",
        _ => "Termin",
    }
}

/// Text maskieren (RFC 5545, 3.3.11). Backslash ZUERST, sonst würden die
/// danach eingefügten Backslashes doppelt maskiert.
pub fn maskieren(s: &str) -> String {
    let s = s.replace("\r\n", "\n").replace('\r', "\n");
    let mut raus = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '\\' => raus.push_str("\\\\"),
            ';' => raus.push_str("\\;"),
            ',' => raus.push_str("\\,"),
            '\n' => raus.push_str("\\n"),
            c if c.is_control() => {} // Steuerzeichen haben im Kalender nichts zu suchen
            c => raus.push(c),
        }
    }
    raus
}

/// Eine Zeile auf höchstens 75 Byte falten – Fortsetzungen beginnen mit einem
/// Leerzeichen, das mitzählt. Nie mitten in einem Zeichen trennen.
pub fn falten(zeile: &str) -> String {
    let mut raus = String::with_capacity(zeile.len() + zeile.len() / 70 * 3);
    let mut laenge = 0; // Bytes in der aktuellen Ausgabezeile
    for c in zeile.chars() {
        let n = c.len_utf8();
        if laenge + n > 75 {
            raus.push_str("\r\n ");
            laenge = 1;
        }
        raus.push(c);
        laenge += n;
    }
    raus
}

/// "2027-01-12" -> "20270112"
fn tag(d: time::Date) -> String {
    format!("{:04}{:02}{:02}", d.year(), u8::from(d.month()), d.day())
}

/// Feste Kennung je Plan und Termin, ohne die Plan-Kennung preiszugeben.
pub fn uid(plan_id: &str, termin_id: &str) -> String {
    let h = hex::encode(Sha256::digest(format!("{plan_id}\u{0}{termin_id}").as_bytes()));
    format!("{}@dispo.antrag3000.de", &h[..32])
}

/// "2026-11-29 10:00:00" (SQLite, UTC) -> "20261129T100000Z".
fn zeitstempel(stand: &str) -> String {
    let ziffern: String = stand.chars().filter(|c| c.is_ascii_digit()).collect();
    if ziffern.len() == 14 {
        format!("{}T{}Z", &ziffern[..8], &ziffern[8..])
    } else {
        "20000101T000000Z".into()
    }
}

/// Ein Terminvorschlag für den Kalender: der Termin (id = Termin-Kennung,
/// nicht die des Vorschlags), bis wann geantwortet werden soll, und wann er
/// zuletzt geändert wurde (UTC, für DTSTAMP).
#[derive(Debug, Clone, PartialEq)]
pub struct Vorlaeufig {
    pub termin: TerminOeffentlich,
    pub frist: String,
    pub geaendert_am: String,
}

/// Eine eigene Raumbuchung für den Kalender (dispo_buchung.rs, R3).
/// WARUM kein Anlass: Er ist nur für die Disposition und die Person selbst
/// gedacht, ein Kalender-Abo landet aber oft bei Google oder Apple.
#[derive(Debug, Clone, PartialEq)]
pub struct Gebucht {
    pub id: String,
    pub datum: String,
    pub von: String,
    pub bis: String,
    pub ort: Option<crate::dispo_oeffentlich::Ort>,
    /// UTC, für DTSTAMP
    pub angelegt_am: String,
}

impl Gebucht {
    /// Als Kalender-Termin. „buchung:“ vor der Kennung: Einen Doppelpunkt hat
    /// keine Termin-Kennung, so kann nie ein Termin dieselbe UID bekommen.
    fn als_termin(&self) -> TerminOeffentlich {
        let raum = self.ort.as_ref().map(|o| if o.raum.trim().is_empty() { o.spielstaette.trim() } else { o.raum.trim() }).unwrap_or("");
        TerminOeffentlich {
            id: format!("buchung:{}", self.id),
            art: "sonstiges".into(),
            titel: if raum.is_empty() { "Raum gebucht".into() } else { format!("Raum gebucht: {raum}") },
            datum: self.datum.clone(),
            von: self.von.clone(),
            bis: self.bis.clone(),
            hinweis: String::new(),
            produktion: String::new(),
            ort: self.ort.clone(),
            abendspielleitung: false,
            abendspielleitung_name: String::new(),
            ablauf: None,
        }
    }
}

/// "2026-12-12" -> "12.12.2026"
fn datum_de(s: &str) -> String {
    datum_lesen(s).map(|d| format!("{:02}.{:02}.{:04}", d.day(), u8::from(d.month()), d.year())).unwrap_or_default()
}

/// Text in EINER Zeile (Zeilenumbrüche und doppelte Leerzeichen weg).
fn einzeilig(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Beschreibung einer Probe mit Ablauf: wann die Person da ist, wann die ganze
/// Probe ist, und ihre Blöcke – je Block eine Zeile.
fn ablauf_zeilen(t: &TerminOeffentlich, a: &AblaufOeffentlich) -> Vec<String> {
    let mut raus = Vec::new();
    if a.ganz {
        raus.push(format!("Du bist die ganze Probe da: {}–{}", a.von, a.bis));
    } else {
        raus.push(format!("Deine Anwesenheitszeit: {}–{}", a.von, a.bis));
    }
    if (&a.von, &a.bis) != (&t.von, &t.bis) {
        raus.push(format!("Probe insgesamt: {}–{}", t.von, t.bis));
    }
    for b in &a.bloecke {
        let mut teile: Vec<String> = Vec::new();
        if b.art == "pause" {
            teile.push("Pause".into());
        }
        teile.push(einzeilig(&b.szenen.join(", ")));
        teile.push(einzeilig(&b.inhalt));
        teile.retain(|s| !s.is_empty());
        let mut zeile = format!("{}–{} {}", b.von, b.bis, teile.join(" – "));
        let hinweis = einzeilig(&b.hinweis);
        if !hinweis.is_empty() {
            zeile.push_str(&format!(" ({hinweis})"));
        }
        raus.push(zeile.trim_end().to_string());
    }
    raus
}

/// frist = Some(..): ein Vorschlag (vorläufig), sonst ein fester Termin.
fn termin_zeilen(t: &TerminOeffentlich, plan_id: &str, dtstamp: &str, frist: Option<&str>, z: &mut Vec<String>) -> Option<()> {
    let mut datum = datum_lesen(&t.datum)?;
    let mut von = zeit_lesen(&t.von)?;
    let mut bis = zeit_lesen(&t.bis)?;
    if let Some(a) = &t.ablauf {
        von = zeit_lesen(&a.von)?;
        bis = zeit_lesen(&a.bis)?;
        if a.folgetag {
            datum = datum.next_day()?;
        }
    }
    z.push("BEGIN:VEVENT".into());
    z.push(format!("UID:{}", uid(plan_id, &t.id)));
    z.push(format!("DTSTAMP:{dtstamp}"));
    match von {
        // Ohne Uhrzeit: ganztägig, Ende = Folgetag (ausschließlich).
        None => {
            z.push(format!("DTSTART;VALUE=DATE:{}", tag(datum)));
            z.push(format!("DTEND;VALUE=DATE:{}", tag(datum.next_day()?)));
        }
        Some((vh, vm)) => {
            z.push(format!("DTSTART;TZID={ZEITZONE}:{}T{vh:02}{vm:02}00", tag(datum)));
            if let Some((bh, bm)) = bis {
                // Endet vor dem Beginn (z. B. 22:00–01:00): am Folgetag.
                // Gleich wie der Beginn: kein Ende (das Format verlangt Ende > Beginn).
                if (bh, bm) != (vh, vm) {
                    let ende = if (bh, bm) < (vh, vm) { datum.next_day()? } else { datum };
                    z.push(format!("DTEND;TZID={ZEITZONE}:{}T{bh:02}{bm:02}00", tag(ende)));
                }
            }
        }
    }
    let grund = if t.titel.trim().is_empty() { art_text(&t.art).to_string() } else { t.titel.clone() };
    let titel = if !t.produktion.is_empty() && !grund.contains(&t.produktion) { format!("{grund} – {}", t.produktion) } else { grund };
    let titel = if frist.is_some() { format!("Vorschlag: {titel}") } else { titel };
    z.push(format!("SUMMARY:{}", maskieren(&titel)));
    if let Some(o) = &t.ort {
        let adresse = o.adresse.replace("\r\n", "\n").split('\n').map(str::trim).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
        let ort: Vec<&str> = [o.raum.as_str(), o.spielstaette.as_str(), adresse.as_str()].into_iter().filter(|s| !s.trim().is_empty()).collect();
        if !ort.is_empty() {
            z.push(format!("LOCATION:{}", maskieren(&ort.join(", "))));
        }
    }
    // Beschreibung: zuerst, ob diese Person den Abend leitet bzw. wann sie bei
    // der Probe da ist, dann der Hinweis.
    let mut beschreibung: Vec<&str> = Vec::new();
    let bitte = frist.map(|f| match datum_de(f).as_str() {
        "" => "Vorschlag – noch nicht fest. Bitte auf deiner Dispo-Seite zu- oder absagen.".to_string(),
        d => format!("Vorschlag – noch nicht fest. Bitte bis {d} auf deiner Dispo-Seite zu- oder absagen."),
    });
    if let Some(b) = &bitte {
        beschreibung.push(b);
    }
    let leitung = format!("Abendspielleitung: {}", t.abendspielleitung_name.trim());
    if t.abendspielleitung {
        beschreibung.push("Du leitest diesen Abend (Abendspielleitung).");
    } else if !t.abendspielleitung_name.trim().is_empty() {
        beschreibung.push(&leitung);
    }
    let ablauf = t.ablauf.as_ref().map(|a| ablauf_zeilen(t, a)).unwrap_or_default();
    beschreibung.extend(ablauf.iter().map(String::as_str));
    if !t.hinweis.trim().is_empty() {
        beschreibung.push(&t.hinweis);
    }
    if !beschreibung.is_empty() {
        z.push(format!("DESCRIPTION:{}", maskieren(&beschreibung.join("\n"))));
    }
    z.push(if frist.is_some() { "STATUS:TENTATIVE" } else { "STATUS:CONFIRMED" }.into());
    z.push("END:VEVENT".into());
    Some(())
}

/// Die ganze Kalender-Datei. stand = wann der Plan zuletzt geteilt wurde
/// (macht die Ausgabe bei gleichem Plan Byte für Byte gleich).
pub fn kalender(theater: &str, rufname: &str, termine: &[TerminOeffentlich], vorlaeufig: &[Vorlaeufig], gebucht: &[Gebucht], plan_id: &str, stand: &str) -> String {
    let dtstamp = zeitstempel(stand);
    let mut z: Vec<String> = vec![
        "BEGIN:VCALENDAR".into(),
        "VERSION:2.0".into(),
        "PRODID:-//Dispo 3000//Links fuer Mitwirkende//DE".into(),
        "CALSCALE:GREGORIAN".into(),
        "METHOD:PUBLISH".into(),
        format!("X-WR-CALNAME:{}", maskieren(&format!("{theater} – {rufname}"))),
        format!("X-WR-TIMEZONE:{ZEITZONE}"),
        "REFRESH-INTERVAL;VALUE=DURATION:PT1H".into(),
        "X-PUBLISHED-TTL:PT1H".into(),
    ];
    z.extend(VTIMEZONE.iter().map(|s| s.to_string()));
    for t in termine {
        let mut termin = Vec::new();
        if termin_zeilen(t, plan_id, &dtstamp, None, &mut termin).is_some() {
            z.extend(termin);
        }
    }
    for v in vorlaeufig {
        let mut termin = Vec::new();
        if termin_zeilen(&v.termin, plan_id, &zeitstempel(&v.geaendert_am), Some(&v.frist), &mut termin).is_some() {
            z.extend(termin);
        }
    }
    for g in gebucht {
        let mut termin = Vec::new();
        if termin_zeilen(&g.als_termin(), plan_id, &zeitstempel(&g.angelegt_am), None, &mut termin).is_some() {
            z.extend(termin);
        }
    }
    z.push("END:VCALENDAR".into());
    let mut raus = String::new();
    for zeile in z {
        raus.push_str(&falten(&zeile));
        raus.push_str("\r\n");
    }
    raus
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dispo_oeffentlich::{BlockOeffentlich, Ort};

    fn t(id: &str, datum: &str, von: &str, bis: &str) -> TerminOeffentlich {
        TerminOeffentlich {
            id: id.into(),
            art: "probe".into(),
            titel: "Szene 4".into(),
            datum: datum.into(),
            von: von.into(),
            bis: bis.into(),
            hinweis: String::new(),
            produktion: "Die Möwe".into(),
            ort: Some(Ort { spielstaette: "Haupthaus".into(), raum: "Probebühne".into(), adresse: "Theaterplatz 1\n12345 Stadt".into() }),
            abendspielleitung: false,
            abendspielleitung_name: String::new(),
            ablauf: None,
        }
    }

    #[test]
    fn abendspielleitung_steht_in_der_beschreibung() {
        let mut v = t("v", "2027-01-20", "19:30", "22:00");
        v.art = "vorstellung".into();
        v.abendspielleitung = true;
        let ohne_hinweis = ics(&[v.clone()]);
        assert!(entfaltet(&ohne_hinweis).contains(&"DESCRIPTION:Du leitest diesen Abend (Abendspielleitung).".to_string()));
        v.hinweis = "Maske 18:00".into();
        let mit = ics(&[v]);
        assert!(entfaltet(&mit).contains(&"DESCRIPTION:Du leitest diesen Abend (Abendspielleitung).\\nMaske 18:00".to_string()));
        assert!(!ics(&[t("a", "2027-01-12", "10:00", "14:00")]).contains("DESCRIPTION"), "ohne Hinweis und ohne Leitung: keine Beschreibung");
        // Andere Beteiligte: der Rufname.
        let mut andere = t("v", "2027-01-20", "19:30", "22:00");
        andere.abendspielleitung_name = "Pia".into();
        assert!(entfaltet(&ics(&[andere])).contains(&"DESCRIPTION:Abendspielleitung: Pia".to_string()));
    }

    fn ics(termine: &[TerminOeffentlich]) -> String {
        kalender("Freie Bühne", "Lea", termine, &[], &[], "plan-a", "2026-11-29 10:00:00")
    }

    /// Gefaltete Zeilen wieder zusammensetzen.
    fn entfaltet(s: &str) -> Vec<String> {
        s.replace("\r\n ", "").split("\r\n").map(String::from).collect()
    }

    #[test]
    fn nur_crlf_und_hoechstens_75_byte() {
        let mut lang = t("a", "2027-01-12", "10:00", "14:00");
        lang.hinweis = "Bitte pünktlich 😀🎭 – Kostüm anprobieren, Maske ab 9:30; danach Durchlauf. ".repeat(6);
        let s = ics(&[lang.clone()]);
        assert!(s.ends_with("\r\n"));
        assert!(!s.replace("\r\n", "").contains('\n') && !s.replace("\r\n", "").contains('\r'), "nur CR LF");
        for zeile in s.split("\r\n") {
            assert!(zeile.len() <= 75, "zu lang ({}): {zeile}", zeile.len());
        }
        // Zusammengesetzt ergibt sich der ursprüngliche Text (nichts zerschnitten).
        let d = entfaltet(&s).into_iter().find(|z| z.starts_with("DESCRIPTION:")).unwrap();
        assert_eq!(d, format!("DESCRIPTION:{}", maskieren(&lang.hinweis)));
    }

    #[test]
    fn falten_zaehlt_das_leerzeichen_und_trennt_keine_zeichen() {
        // 4-Byte-Zeichen: jede Ausgabezeile <= 75 Byte, gültiges UTF-8.
        let zeile = format!("SUMMARY:{}", "🎭".repeat(40));
        let f = falten(&zeile);
        for teil in f.split("\r\n") {
            assert!(teil.len() <= 75, "{}", teil.len());
            assert!(std::str::from_utf8(teil.as_bytes()).is_ok());
        }
        assert_eq!(f.replace("\r\n ", ""), zeile);
        // Genau 75 Byte: nicht falten. 76: falten.
        assert_eq!(falten(&"x".repeat(75)), "x".repeat(75));
        assert_eq!(falten(&"x".repeat(76)), format!("{}\r\n x", "x".repeat(75)));
    }

    #[test]
    fn maskieren_verhindert_eingeschleuste_termine() {
        let mut boese = t("a", "2027-01-12", "10:00", "14:00");
        boese.titel = "Probe\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:Falsch; a,b \\ c".into();
        let s = ics(&[boese]);
        assert_eq!(s.matches("\r\nBEGIN:VEVENT\r\n").count(), 1);
        let z = entfaltet(&s).into_iter().find(|z| z.starts_with("SUMMARY:")).unwrap();
        assert_eq!(z, "SUMMARY:Probe\\nEND:VEVENT\\nBEGIN:VEVENT\\nSUMMARY:Falsch\\; a\\,b \\\\ c – Die Möwe");
        assert_eq!(maskieren("a\u{7}b\tc"), "abc", "Steuerzeichen weg");
    }

    #[test]
    fn ortszeit_mit_zeitzone_im_sommer_wie_im_winter() {
        let s = ics(&[t("j", "2027-01-20", "19:30", "22:00"), t("s", "2027-07-20", "19:30", "22:00")]);
        assert!(s.contains("DTSTART;TZID=Europe/Berlin:20270120T193000\r\n"));
        assert!(s.contains("DTEND;TZID=Europe/Berlin:20270120T220000\r\n"));
        assert!(s.contains("DTSTART;TZID=Europe/Berlin:20270720T193000\r\n"), "Juli: keine Umrechnung");
        assert!(s.contains("BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\n"));
        assert!(!entfaltet(&s).iter().any(|z| z.starts_with("DTSTART") && z.ends_with('Z')), "nie UTC");
    }

    #[test]
    fn ende_vor_beginn_ist_am_folgetag() {
        let s = ics(&[t("a", "2027-12-31", "22:00", "01:00"), t("b", "2027-02-28", "23:00", "00:30"), t("c", "2028-02-28", "23:00", "00:30")]);
        assert!(s.contains("DTEND;TZID=Europe/Berlin:20280101T010000\r\n"), "Jahreswechsel");
        assert!(s.contains("DTEND;TZID=Europe/Berlin:20270301T003000\r\n"), "Februar");
        assert!(s.contains("DTEND;TZID=Europe/Berlin:20280229T003000\r\n"), "Schaltjahr");
    }

    #[test]
    fn ganztaegig_und_ohne_ende() {
        let s = ics(&[t("a", "2027-12-31", "", ""), t("b", "2027-01-12", "10:00", "")]);
        assert!(s.contains("DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101\r\n"));
        let b: Vec<String> = entfaltet(&s);
        let i = b.iter().position(|z| z == "DTSTART;TZID=Europe/Berlin:20270112T100000").unwrap();
        assert!(!b[i + 1].starts_with("DTEND"), "ohne Ende keine Endzeit erfinden");
    }

    #[test]
    fn feste_kennungen_und_gleiche_ausgabe() {
        let a = ics(&[t("a", "2027-01-12", "10:00", "14:00")]);
        assert_eq!(a, ics(&[t("a", "2027-01-12", "10:00", "14:00")]), "gleicher Plan, gleiche Datei");
        assert!(a.contains(&format!("UID:{}\r\n", uid("plan-a", "a"))));
        assert!(!a.contains("plan-a"), "Plan-Kennung nicht im Kalender");
        assert_ne!(uid("plan-a", "a"), uid("plan-b", "a"));
        assert!(a.contains("DTSTAMP:20261129T100000Z\r\n"));
        assert!(a.contains("LOCATION:Probebühne\\, Haupthaus\\, Theaterplatz 1\\, 12345 Stadt\r\n"));
    }

    #[test]
    fn gleiches_ende_wie_beginn_ohne_dtend() {
        let s = entfaltet(&ics(&[t("a", "2027-01-12", "10:00", "10:00")]));
        let i = s.iter().position(|z| z == "DTSTART;TZID=Europe/Berlin:20270112T100000").unwrap();
        assert!(!s[i + 1].starts_with("DTEND"));
    }

    /// Beispiel-Datei zum Ausprobieren in einem echten Kalender:
    ///   cargo test muster_kalender_datei -- --ignored
    /// schreibt target/dispo-muster.ics
    #[test]
    #[ignore]
    fn muster_kalender_datei() {
        let mut lang = t("lang", "2027-01-14", "10:00", "13:00");
        lang.titel = "Durchlauf mit Kostüm, Maske & Licht; ÄÖÜ äöü ß 🎭".into();
        lang.hinweis = "Bitte pünktlich: Maske ab 9:00, Kostüm-Anprobe danach.\nBringt eigene Schuhe mit; Garderobe 2, 3. Stock. ".repeat(4);
        let mut ganz = t("ganz", "2027-01-15", "", "");
        ganz.art = "reise".into();
        ganz.titel = String::new();
        ganz.ort = None;
        let mut sommer = t("sommer", "2027-07-20", "19:30", "22:00");
        sommer.art = "vorstellung".into();
        sommer.titel = String::new();
        let nacht = t("nacht", "2027-01-16", "22:00", "01:30");
        let vorschlag = Vorlaeufig { termin: t("vorschlag", "2027-01-13", "10:00", "14:00"), frist: "2027-01-08".into(), geaendert_am: "2026-12-05 09:00:00".into() };
        let s = kalender("Freie Bühne (Muster)", "Lea", &[t("jan", "2027-01-12", "10:00", "14:00"), lang, ganz, nacht, sommer], &[vorschlag], &[gebucht()], "plan-muster", "2026-11-29 10:00:00");
        let ziel = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("dispo-muster.ics");
        std::fs::write(&ziel, s).unwrap();
        println!("geschrieben: {}", ziel.display());
    }

    fn gebucht() -> Gebucht {
        Gebucht {
            id: "a1".into(),
            datum: "2027-01-13".into(),
            von: "16:00".into(),
            bis: "17:30".into(),
            ort: Some(Ort { spielstaette: "Haupthaus".into(), raum: "Sitzungszimmer".into(), adresse: "Theaterplatz 1".into() }),
            angelegt_am: "2026-12-18 09:00:00".into(),
        }
    }

    #[test]
    fn raumbuchung_steht_ohne_anlass_im_kalender() {
        let kal = |g: Gebucht| entfaltet(&kalender("Freie Bühne", "Lea", &[], &[], &[g], "plan-a", "2026-11-29 10:00:00"));
        let s = kal(gebucht());
        for zeile in [
            "SUMMARY:Raum gebucht: Sitzungszimmer",
            "LOCATION:Sitzungszimmer\\, Haupthaus\\, Theaterplatz 1",
            "DTSTART;TZID=Europe/Berlin:20270113T160000",
            "DTEND;TZID=Europe/Berlin:20270113T173000",
            "DTSTAMP:20261218T090000Z",
            "STATUS:CONFIRMED",
        ] {
            assert!(s.contains(&zeile.to_string()), "{zeile}\n{s:#?}");
        }
        assert!(!s.iter().any(|z| z.starts_with("DESCRIPTION")), "keine Beschreibung, also auch kein Anlass");
        assert!(s.contains(&format!("UID:{}", uid("plan-a", "buchung:a1"))) && !s.contains(&format!("UID:{}", uid("plan-a", "a1"))));
        // Eigener Ort: Raum und Haus heißen gleich, der Raumname ist dann leer.
        let mut eigen = gebucht();
        eigen.ort = Some(Ort { spielstaette: "Halle Nord".into(), raum: String::new(), adresse: String::new() });
        assert!(kal(eigen).contains(&"SUMMARY:Raum gebucht: Halle Nord".to_string()));
    }

    #[test]
    fn vorschlag_ist_vorlaeufig_mit_derselben_uid() {
        let v = Vorlaeufig { termin: t("t1", "2027-01-13", "10:00", "14:00"), frist: "2027-01-08".into(), geaendert_am: "2026-12-05 09:00:00".into() };
        let s = entfaltet(&kalender("Freie Bühne", "Lea", &[], &[v], &[], "plan-a", "2026-11-29 10:00:00"));
        assert!(s.contains(&format!("UID:{}", uid("plan-a", "t1"))), "gleiche UID wie der spätere feste Termin");
        assert!(s.contains(&"STATUS:TENTATIVE".to_string()) && !s.contains(&"STATUS:CONFIRMED".to_string()));
        assert!(s.contains(&"SUMMARY:Vorschlag: Szene 4 – Die Möwe".to_string()));
        assert!(s.contains(&"DESCRIPTION:Vorschlag – noch nicht fest. Bitte bis 08.01.2027 auf deiner Dispo-Seite zu- oder absagen.".to_string()));
        assert!(s.contains(&"DTSTAMP:20261205T090000Z".to_string()));
        // Fester Termin bleibt bestätigt.
        assert!(ics(&[t("a", "2027-01-12", "10:00", "14:00")]).contains("STATUS:CONFIRMED\r\n"));
    }

    fn block(art: &'static str, von: &str, bis: &str, szene: &str, inhalt: &str, hinweis: &str) -> BlockOeffentlich {
        let szenen: Vec<String> = [szene].into_iter().filter(|s| !s.is_empty()).map(String::from).collect();
        BlockOeffentlich { art, von: von.into(), bis: bis.into(), szenen, szenen_ids: vec!["KENNUNG".into()], inhalt: inhalt.into(), hinweis: hinweis.into() }
    }

    #[test]
    fn probe_mit_ablauf_steht_mit_der_eigenen_zeit_im_kalender() {
        let mut p = t("a", "2027-01-12", "10:00", "14:00");
        p.hinweis = "Probenkleidung".into();
        p.ablauf = Some(AblaufOeffentlich {
            von: "12:45".into(),
            bis: "14:00".into(),
            folgetag: false,
            ganz: false,
            bloecke: vec![block("block", "12:45", "13:15", "Am Hafen", "stellen,\nlangsam", "mit\nKostüm"), block("pause", "13:15", "13:30", "", "", ""), block("block", "13:30", "14:00", "", "Lied", "")],
        });
        let s = entfaltet(&ics(&[p.clone()]));
        for zeile in [
            "DTSTART;TZID=Europe/Berlin:20270112T124500",
            "DTEND;TZID=Europe/Berlin:20270112T140000",
            "SUMMARY:Szene 4 – Die Möwe",
            "DESCRIPTION:Deine Anwesenheitszeit: 12:45–14:00\\nProbe insgesamt: 10:00–14:00\\n12:45–13:15 Am Hafen – stellen\\, langsam (mit Kostüm)\\n13:15–13:30 Pause\\n13:30–14:00 Lied\\nProbenkleidung",
        ] {
            assert!(s.contains(&zeile.to_string()), "{zeile}\n{s:#?}");
        }
        assert!(s.contains(&format!("UID:{}", uid("plan-a", "a"))), "gleiche Kennung: der Eintrag wird ersetzt, nicht verdoppelt");
        assert!(!s.iter().any(|z| z.contains("KENNUNG")));
        // Die ganze Probe da.
        p.hinweis = String::new();
        p.ablauf = Some(AblaufOeffentlich { von: "10:00".into(), bis: "14:00".into(), folgetag: false, ganz: true, bloecke: vec![] });
        assert!(entfaltet(&ics(&[p])).contains(&"DESCRIPTION:Du bist die ganze Probe da: 10:00–14:00".to_string()));
    }

    #[test]
    fn anwesenheit_ueber_und_nach_mitternacht() {
        let mut p = t("n", "2027-12-31", "22:00", "02:00");
        p.ablauf = Some(AblaufOeffentlich { von: "00:30".into(), bis: "02:00".into(), folgetag: true, ganz: false, bloecke: vec![] });
        let s = ics(&[p.clone()]);
        assert!(s.contains("DTSTART;TZID=Europe/Berlin:20280101T003000\r\nDTEND;TZID=Europe/Berlin:20280101T020000\r\n"), "{s}");
        p.ablauf = Some(AblaufOeffentlich { von: "22:00".into(), bis: "00:30".into(), folgetag: false, ganz: false, bloecke: vec![] });
        assert!(ics(&[p]).contains("DTSTART;TZID=Europe/Berlin:20271231T220000\r\nDTEND;TZID=Europe/Berlin:20280101T003000\r\n"));
    }

    #[test]
    fn kaputte_termine_werden_ausgelassen() {
        let s = ics(&[t("a", "2027-02-30", "10:00", ""), t("b", "2027-02-01", "10:00", "99:00")]);
        assert!(!s.contains("BEGIN:VEVENT"));
        assert!(s.starts_with("BEGIN:VCALENDAR\r\n") && s.ends_with("END:VCALENDAR\r\n"));
    }
}
