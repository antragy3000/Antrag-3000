// ============================================================
// PDF zeichnen (seit P4c): Übersicht und Buchungsliste fürs Archiv und
// zum Ausdrucken.
//
// WARUM in Rust: Die Spezifikation sieht PDFs wie in Antrag 3000 vor
// (genpdf + eingebettete Schrift Open Sans, damit Umlaute und € überall
// gleich aussehen – ohne fremdes Programm). Der INHALT entsteht im
// Frontend (berichte.js) als einfache Beschreibung: Überschriften,
// Absätze, Tabellen. Hier wird nur gezeichnet.
//
// Eigene Tabelle und eigener Zeilenumbruch statt genpdf's Bausteine:
// genpdf lässt ein Wort, das breiter als die Spalte ist, stillschweigend
// weg (samt Rest der Zelle). In einer Buchungsliste wäre das ein falscher
// Ausdruck. Darum messen wir jedes Wort selbst und brechen zu lange Wörter
// zeichenweise um. Zeichen, die die Schrift nicht kennt (z. B. Emoji),
// werden zu „?“ – in CSV und JSON bleibt das Original erhalten.
// ============================================================

use genpdf::{fonts, style, Document, Element, Mm, Position, SimplePageDecorator, Size};
use serde::Deserialize;

const FONT_REGULAR: &[u8] = include_bytes!("../../../src-tauri/fonts/OpenSans-Regular.ttf");
const FONT_BOLD: &[u8] = include_bytes!("../../../src-tauri/fonts/OpenSans-Bold.ttf");

/// Obergrenze für die Beschreibung (Schutz vor versehentlich riesigen Daten).
const MAX_EINGABE: usize = 64 * 1024 * 1024;

#[derive(Deserialize)]
pub struct Dok {
    titel: String,
    kopfzeile: String,
    #[serde(default)]
    quer: bool,
    /// Rechnungen (P9a): Kann die Schrift ein Zeichen nicht darstellen, wird
    /// das PDF NICHT erzeugt (statt „?“) – eine Anschrift muss stimmen.
    #[serde(default)]
    streng: bool,
    bloecke: Vec<Block>,
}

#[derive(Deserialize)]
#[serde(tag = "art", rename_all = "lowercase")]
enum Block {
    Ueberschrift { text: String },
    Zwischen { text: String },
    Text { text: String },
    Klein { text: String },
    Abstand,
    Tabelle { spalten: Vec<Spalte>, zeilen: Vec<Zeile> },
    /// Briefkopf einer Rechnung: links Absenderzeile + Anschrift, rechts
    /// Angaben wie Nummer und Datum (je Zeile: Bezeichnung, Wert).
    Adresse { absender: String, links: Vec<String>, rechts: Vec<(String, String)> },
}

#[derive(Deserialize, Clone)]
struct Spalte {
    titel: String,
    breite: f64,
    #[serde(default)]
    rechts: bool,
}

#[derive(Deserialize, Clone)]
struct Zeile {
    zellen: Vec<String>,
    #[serde(default)]
    fett: bool,
    /// Zwischenüberschrift in der Tabelle (eine Zelle über die ganze Breite).
    #[serde(default)]
    gruppe: bool,
}

const GRAU: style::Color = style::Color::Rgb(110, 110, 120);
const LINIE: style::Color = style::Color::Rgb(190, 190, 200);
const LINIE_DUNKEL: style::Color = style::Color::Rgb(60, 60, 70);
const RAND_X: f64 = 1.6; // Innenabstand links/rechts in einer Zelle (mm)
const RAND_Y: f64 = 1.3; // Innenabstand oben/unten (mm)

fn mm(x: Mm) -> f64 {
    x.into()
}

// ---------- Zeichen prüfen und umbrechen ----------

thread_local! {
    /// Zeichen, die beim Zeichnen zu „?“ wurden (für den strengen Modus).
    static FEHLEND: std::cell::RefCell<std::collections::BTreeSet<char>> = std::cell::RefCell::new(std::collections::BTreeSet::new());
}

/// Ersetzt Zeichen, die die Schrift nicht enthält. Pfeile werden zu „->“,
/// Steuerzeichen (Tabulator usw.) zu Leerzeichen, alles andere zu „?“
/// (und merkt es sich in FEHLEND).
fn saeubern(text: &str, st: style::Style, fc: &fonts::FontCache) -> String {
    let font = fc.get_rt_font(st.font(fc));
    let mut aus = String::with_capacity(text.len());
    for c in text.chars() {
        if c == '\n' || c == ' ' {
            aus.push(c);
        } else if c.is_control() {
            aus.push(' ');
        } else if font.glyph(c).id().0 != 0 {
            aus.push(c);
        } else if c == '→' {
            aus.push_str("->");
        } else {
            FEHLEND.with(|f| f.borrow_mut().insert(c));
            aus.push('?');
        }
    }
    aus
}

/// Bricht Text auf die Breite um. Getrennt wird nur an normalen
/// Leerzeichen (das geschützte Leerzeichen in „12,50 €“ hält zusammen).
/// Ein Wort, das allein zu breit ist, wird zeichenweise geteilt.
fn umbrechen(text: &str, breite: f64, st: style::Style, fc: &fonts::FontCache) -> Vec<String> {
    let w = |s: &str| mm(st.str_width(fc, s));
    let mut zeilen = Vec::new();
    for absatz in saeubern(text, st, fc).split('\n') {
        let mut zeile = String::new();
        for wort in absatz.split(' ').filter(|x| !x.is_empty()) {
            let probe = if zeile.is_empty() { wort.to_string() } else { format!("{zeile} {wort}") };
            if w(&probe) <= breite {
                zeile = probe;
                continue;
            }
            if !zeile.is_empty() {
                zeilen.push(std::mem::take(&mut zeile));
            }
            if w(wort) <= breite {
                zeile = wort.to_string();
                continue;
            }
            // Zu langes Wort: Zeichen für Zeichen auffüllen
            for c in wort.chars() {
                let mut probe = zeile.clone();
                probe.push(c);
                if w(&probe) > breite && !zeile.is_empty() {
                    zeilen.push(std::mem::take(&mut zeile));
                    zeile.push(c);
                } else {
                    zeile = probe;
                }
            }
        }
        zeilen.push(zeile);
    }
    zeilen
}

fn schreiben(
    area: &genpdf::render::Area<'_>,
    fc: &fonts::FontCache,
    x: f64,
    y: f64,
    st: style::Style,
    text: &str,
) -> Result<(), genpdf::error::Error> {
    area.print_str(fc, Position::new(x, y), st, text)?;
    Ok(())
}

fn linie(area: &genpdf::render::Area<'_>, x1: f64, x2: f64, y: f64, farbe: style::Color) {
    area.draw_line(vec![Position::new(x1, y), Position::new(x2, y)], style::Style::new().with_color(farbe));
}

// ---------- Absatz (mehrzeilig, über Seiten hinweg) ----------

struct Absatz {
    text: String,
    stil: style::Style,
    abstand_vor: f64,
    abstand_nach: f64,
    zeilen: Option<Vec<String>>,
    idx: usize,
}

impl Absatz {
    fn neu(text: &str, stil: style::Style, abstand_vor: f64, abstand_nach: f64) -> Absatz {
        Absatz { text: text.to_string(), stil, abstand_vor, abstand_nach, zeilen: None, idx: 0 }
    }
}

impl Element for Absatz {
    fn render(
        &mut self,
        context: &genpdf::Context,
        area: genpdf::render::Area<'_>,
        style: style::Style,
    ) -> Result<genpdf::RenderResult, genpdf::error::Error> {
        let fc = &context.font_cache;
        let st = style.and(self.stil);
        let breite = mm(area.size().width);
        let zeilen = self.zeilen.get_or_insert_with(|| umbrechen(&self.text, breite, st, fc));
        let lh = mm(st.line_height(fc));
        let hoehe = mm(area.size().height);
        let mut y = if self.idx == 0 { self.abstand_vor } else { 0.0 };
        let mut result = genpdf::RenderResult::default();
        while self.idx < zeilen.len() {
            if y + lh > hoehe {
                break;
            }
            schreiben(&area, fc, 0.0, y, st, &zeilen[self.idx])?;
            y += lh;
            self.idx += 1;
        }
        result.has_more = self.idx < zeilen.len();
        if !result.has_more {
            y += self.abstand_nach;
        }
        result.size = Size::new(breite, y.min(hoehe));
        Ok(result)
    }
}

// ---------- Briefkopf (Rechnung) ----------

struct Briefkopf {
    absender: String,
    links: Vec<String>,
    rechts: Vec<(String, String)>,
}

impl Element for Briefkopf {
    fn render(
        &mut self,
        context: &genpdf::Context,
        area: genpdf::render::Area<'_>,
        style: style::Style,
    ) -> Result<genpdf::RenderResult, genpdf::error::Error> {
        let fc = &context.font_cache;
        let breite = mm(area.size().width);
        let klein = style.and(style::Style::new().with_font_size(7).with_color(GRAU));
        let normal = style.and(style::Style::new().with_font_size(10));
        let fett = normal.bold();
        let links_b = breite * 0.55;
        let rechts_x = breite * 0.6;
        let label_b = (breite - rechts_x) * 0.45;

        // links: kleine Absenderzeile (unterstrichen), dann die Anschrift
        let mut y = 0.0;
        for z in umbrechen(&self.absender, links_b, klein, fc) {
            schreiben(&area, fc, 0.0, y, klein, &z)?;
            y += mm(klein.line_height(fc));
        }
        linie(&area, 0.0, links_b, y + 0.3, LINIE);
        y += 2.5;
        for (i, zeile) in self.links.iter().enumerate() {
            let st = if i == 0 { fett } else { normal };
            for z in umbrechen(zeile, links_b, st, fc) {
                schreiben(&area, fc, 0.0, y, st, &z)?;
                y += mm(st.line_height(fc));
            }
        }
        // rechts: Bezeichnung (grau) und Wert
        let mut yr = 0.0;
        let grau = normal.with_color(GRAU);
        for (label, wert) in &self.rechts {
            let l = umbrechen(label, label_b - 1.0, grau, fc);
            let w = umbrechen(wert, breite - rechts_x - label_b, normal, fc);
            let lh = mm(normal.line_height(fc));
            for (k, z) in l.iter().enumerate() {
                schreiben(&area, fc, rechts_x, yr + k as f64 * lh, grau, z)?;
            }
            for (k, z) in w.iter().enumerate() {
                schreiben(&area, fc, rechts_x + label_b, yr + k as f64 * lh, normal, z)?;
            }
            yr += lh * l.len().max(w.len()) as f64;
        }
        let mut result = genpdf::RenderResult::default();
        result.size = Size::new(breite, y.max(yr) + 10.0);
        Ok(result)
    }
}

// ---------- Tabelle ----------

/// Tabelle mit Kopfzeile, die auf jeder Folgeseite wiederholt wird. Eine
/// Zeile wird nie über eine Seite geteilt; eine Gruppen-Überschrift bleibt
/// bei der Zeile danach. Der Vorspann (Zwischenüberschrift + Erklärung)
/// steht nie allein am Seitenende, und kleine Tabellen bleiben ganz
/// zusammen (sie wandern dann komplett auf die nächste Seite).
struct Tabelle {
    spalten: Vec<Spalte>,
    zeilen: Vec<Zeile>,
    vorspann: Vec<Vorspann>,
    idx: usize,
    angefangen: bool,
    /// Beim letzten Aufruf passte nichts -> jetzt auf frischer Seite erzwingen.
    erzwingen: bool,
}

/// Text vor einer Tabelle: (Text, Stil, Abstand davor, Abstand danach).
struct Vorspann(String, style::Style, f64, f64);

/// Bis zu dieser Höhe (mm) wird eine Tabelle nicht über Seiten geteilt.
const ZUSAMMENHALTEN: f64 = 140.0;

struct Gesetzt {
    zellen: Vec<Vec<String>>,
    hoehe: f64,
}

impl Tabelle {
    fn breiten(&self, gesamt: f64) -> Vec<f64> {
        let summe: f64 = self.spalten.iter().map(|s| s.breite.max(1.0)).sum();
        self.spalten.iter().map(|s| gesamt * s.breite.max(1.0) / summe).collect()
    }

    fn setzen(&self, zellen: &[String], gruppe: bool, st: style::Style, breiten: &[f64], fc: &fonts::FontCache) -> Gesetzt {
        let lh = mm(st.line_height(fc));
        let gesetzt: Vec<Vec<String>> = if gruppe {
            let gesamt: f64 = breiten.iter().sum();
            vec![umbrechen(zellen.first().map(|s| s.as_str()).unwrap_or(""), gesamt - 2.0 * RAND_X, st, fc)]
        } else {
            breiten
                .iter()
                .enumerate()
                .map(|(i, b)| umbrechen(zellen.get(i).map(|s| s.as_str()).unwrap_or(""), b - 2.0 * RAND_X, st, fc))
                .collect()
        };
        let n = gesetzt.iter().map(|z| z.len()).max().unwrap_or(1).max(1);
        Gesetzt { zellen: gesetzt, hoehe: n as f64 * lh + 2.0 * RAND_Y }
    }

    #[allow(clippy::too_many_arguments)]
    fn zeichnen(
        &self,
        area: &genpdf::render::Area<'_>,
        fc: &fonts::FontCache,
        g: &Gesetzt,
        y: f64,
        st: style::Style,
        breiten: &[f64],
        max_hoehe: f64,
    ) -> Result<(), genpdf::error::Error> {
        let lh = mm(st.line_height(fc));
        let mut x = 0.0;
        let rechts: Vec<bool> = if g.zellen.len() == 1 && breiten.len() > 1 { vec![false] } else { self.spalten.iter().map(|s| s.rechts).collect() };
        let bs: Vec<f64> = if g.zellen.len() == 1 && breiten.len() > 1 { vec![breiten.iter().sum()] } else { breiten.to_vec() };
        for (i, zeilen) in g.zellen.iter().enumerate() {
            let b = bs[i];
            for (k, z) in zeilen.iter().enumerate() {
                let zy = y + RAND_Y + k as f64 * lh;
                if zy + lh > max_hoehe {
                    break; // nur im Notfall (Zeile höher als eine Seite)
                }
                let zx = if rechts[i] { x + b - RAND_X - mm(st.str_width(fc, z)) } else { x + RAND_X };
                schreiben(area, fc, zx, zy, st, z)?;
            }
            x += b;
        }
        Ok(())
    }
}

impl Element for Tabelle {
    fn render(
        &mut self,
        context: &genpdf::Context,
        area: genpdf::render::Area<'_>,
        style: style::Style,
    ) -> Result<genpdf::RenderResult, genpdf::error::Error> {
        let fc = &context.font_cache;
        let breite = mm(area.size().width);
        let hoehe = mm(area.size().height);
        let breiten = self.breiten(breite);
        let normal = style.and(style::Style::new().with_font_size(8));
        let fett = normal.bold();
        let mut result = genpdf::RenderResult::default();

        let kopf_text: Vec<String> = self.spalten.iter().map(|s| s.titel.clone()).collect();
        let mit_kopf = kopf_text.iter().any(|t| !t.is_empty());
        let kopf = self.setzen(&kopf_text, false, fett, &breiten, fc);
        let kopf_h = if mit_kopf { kopf.hoehe } else { 0.0 };

        // Passt Kopf + nächste Zeile (+ Folgezeile bei Gruppe)? Sonst neue Seite.
        let bedarf = |t: &Tabelle, i: usize| -> f64 {
            let z = &t.zeilen[i];
            let st = if z.fett || z.gruppe { fett } else { normal };
            let mut h = t.setzen(&z.zellen, z.gruppe, st, &breiten, fc).hoehe;
            if z.gruppe && i + 1 < t.zeilen.len() {
                let n = &t.zeilen[i + 1];
                h += t.setzen(&n.zellen, n.gruppe, if n.fett { fett } else { normal }, &breiten, fc).hoehe;
            }
            h
        };
        // Vorspann nur vor dem ersten Teil der Tabelle
        let vorspann: Vec<(Vec<String>, style::Style, f64, f64)> = if self.angefangen {
            Vec::new()
        } else {
            self.vorspann.iter().map(|v| { let st = style.and(v.1); (umbrechen(&v.0, breite, st, fc), st, v.2, v.3) }).collect()
        };
        let vorspann_h: f64 = vorspann.iter().map(|(z, st, vor, nach)| vor + z.len() as f64 * mm(st.line_height(fc)) + nach).sum();
        let erster = if self.idx < self.zeilen.len() { bedarf(self, self.idx) } else { 0.0 };
        let mut noetig = vorspann_h + kopf_h + erster;
        if !self.angefangen {
            let gesamt: f64 = vorspann_h + kopf_h + (0..self.zeilen.len()).map(|i| {
                let z = &self.zeilen[i];
                self.setzen(&z.zellen, z.gruppe, if z.fett || z.gruppe { fett } else { normal }, &breiten, fc).hoehe
            }).sum::<f64>();
            if gesamt <= ZUSAMMENHALTEN {
                noetig = gesamt;
            }
        }
        if noetig > hoehe && !self.erzwingen {
            self.erzwingen = true;
            result.has_more = true;
            return Ok(result);
        }
        self.erzwingen = false;

        let mut y = 0.0;
        for (zeilen, st, vor, nach) in &vorspann {
            y += vor;
            for z in zeilen {
                if y + mm(st.line_height(fc)) <= hoehe {
                    schreiben(&area, fc, 0.0, y, *st, z)?;
                }
                y += mm(st.line_height(fc));
            }
            y += nach;
        }
        self.angefangen = true;
        if mit_kopf {
            self.zeichnen(&area, fc, &kopf, y, fett, &breiten, hoehe)?;
            y += kopf_h;
            linie(&area, 0.0, breite, y, LINIE_DUNKEL);
        }
        let mut erste = true;
        while self.idx < self.zeilen.len() {
            let z = self.zeilen[self.idx].clone();
            let st = if z.fett || z.gruppe { fett } else { normal };
            let g = self.setzen(&z.zellen, z.gruppe, st, &breiten, fc);
            if !erste && y + bedarf(self, self.idx) > hoehe {
                break;
            }
            if z.fett && !z.gruppe {
                linie(&area, 0.0, breite, y, LINIE_DUNKEL);
            }
            self.zeichnen(&area, fc, &g, y, st, &breiten, hoehe)?;
            y += g.hoehe.min(hoehe - y);
            linie(&area, 0.0, breite, y, LINIE);
            self.idx += 1;
            erste = false;
        }
        result.has_more = self.idx < self.zeilen.len();
        result.size = Size::new(breite, y + if result.has_more { 0.0 } else { 4.0 });
        Ok(result)
    }
}

// ---------- Dokument ----------

fn schrift(data: &[u8]) -> Result<fonts::FontData, String> {
    fonts::FontData::new(data.to_vec(), None).map_err(|e| format!("Schrift nicht ladbar: {e}"))
}

/// Erzeugt die PDF-Bytes aus der Beschreibung (JSON).
pub fn erzeugen(json: &str) -> Result<Vec<u8>, String> {
    erzeugen_mit(json, |_| {})
}

/// Wie erzeugen(); `anfang` darf vor dem ersten Block etwas einsetzen (Dispo
/// 3000: das Logo als Briefkopf).
pub fn erzeugen_mit(json: &str, anfang: impl FnOnce(&mut Document)) -> Result<Vec<u8>, String> {
    if json.len() > MAX_EINGABE {
        return Err("Zu viele Daten für ein PDF.".into());
    }
    let dok: Dok = serde_json::from_str(json).map_err(|e| format!("Ungueltige PDF-Beschreibung: {e}"))?;
    let streng = dok.streng;
    FEHLEND.with(|f| f.borrow_mut().clear());
    let familie = fonts::FontFamily {
        regular: schrift(FONT_REGULAR)?,
        bold: schrift(FONT_BOLD)?,
        italic: schrift(FONT_REGULAR)?,
        bold_italic: schrift(FONT_BOLD)?,
    };
    let mut doc = Document::new(familie);
    doc.set_title(dok.titel.clone());
    doc.set_font_size(10);
    if dok.quer {
        doc.set_paper_size(Size::new(297, 210));
    }
    let mut deko = SimplePageDecorator::new();
    // Ränder (oben, rechts, unten, links) in mm; links etwas mehr zum Abheften.
    deko.set_margins(if dok.quer { (12, 12, 12, 18) } else { (15, 15, 15, 22) });
    let kopf = dok.kopfzeile.clone();
    deko.set_header(move |seite| {
        Absatz::neu(&format!("{kopf} · Seite {seite}"), style::Style::new().with_font_size(7).with_color(GRAU), 0.0, 4.0)
    });
    doc.set_page_decorator(deko);
    anfang(&mut doc);

    // Zwischenüberschrift und kleiner Text direkt vor einer Tabelle werden
    // ihr Vorspann (damit sie nie allein am Seitenende stehen).
    let mut offen: Vec<Vorspann> = Vec::new();
    let leeren = |doc: &mut Document, offen: &mut Vec<Vorspann>| {
        for v in offen.drain(..) {
            doc.push(Absatz::neu(&v.0, v.1, v.2, v.3));
        }
    };
    for b in dok.bloecke {
        match b {
            Block::Zwischen { text } => offen.push(Vorspann(text, style::Style::new().bold().with_font_size(12), 5.0, 1.0)),
            Block::Klein { text } => offen.push(Vorspann(text, style::Style::new().with_font_size(8).with_color(GRAU), 0.0, 2.0)),
            Block::Tabelle { spalten, zeilen } if !spalten.is_empty() => {
                let vorspann = std::mem::take(&mut offen);
                doc.push(Tabelle { spalten, zeilen, vorspann, idx: 0, angefangen: false, erzwingen: false })
            }
            andere => {
                leeren(&mut doc, &mut offen);
                match andere {
                    Block::Ueberschrift { text } => doc.push(Absatz::neu(&text, style::Style::new().bold().with_font_size(17), 0.0, 2.0)),
                    Block::Text { text } => doc.push(Absatz::neu(&text, style::Style::new().with_font_size(10), 0.0, 2.0)),
                    Block::Abstand => doc.push(genpdf::elements::Break::new(1.0)),
                    Block::Adresse { absender, links, rechts } => doc.push(Briefkopf { absender, links, rechts }),
                    _ => {}
                }
            }
        }
    }
    leeren(&mut doc, &mut offen);
    let mut aus = Vec::new();
    doc.render(&mut aus).map_err(|e| format!("PDF konnte nicht erzeugt werden: {e}"))?;
    let fehlend: String = FEHLEND.with(|f| f.borrow().iter().collect());
    if streng && !fehlend.is_empty() {
        // Feste Kennung vorn, damit die Oberfläche die Zeichen nennen kann.
        return Err(format!("FEHLENDE_ZEICHEN:{fehlend}"));
    }
    Ok(aus)
}

/// PDF erzeugen. Läuft in einem eigenen Arbeits-Thread, damit das Fenster
/// bei langen Buchungslisten nicht hängt.
#[tauri::command]
pub async fn pdf_erzeugen(dok: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || erzeugen(&dok))
        .await
        .map_err(|e| format!("PDF-Erzeugung abgebrochen: {e}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tabelle(zeilen: usize, text: &str) -> String {
        let z: Vec<String> = (1..=zeilen)
            .map(|i| format!(r#"{{"zellen":["{i}","{text}","1.234.567,89 €"]}}"#))
            .collect();
        format!(
            r#"{{"titel":"T","kopfzeile":"Test · Liste","quer":true,"bloecke":[{{"art":"ueberschrift","text":"Liste"}},{{"art":"tabelle","spalten":[{{"titel":"Nr","breite":10,"rechts":true}},{{"titel":"Was","breite":40}},{{"titel":"Betrag","breite":12,"rechts":true}}],"zeilen":[{}]}}]}}"#,
            z.join(",")
        )
    }

    #[test]
    fn erzeugt_pdf_mit_vielen_zeilen() {
        let pdf = erzeugen(&tabelle(400, "Farben Äöü ß € – „Holz“")).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
        assert!(pdf.len() > 5000);
    }

    #[test]
    fn lange_woerter_und_fremde_zeichen_brechen_nicht_ab() {
        let lang = "x".repeat(400);
        let pdf = erzeugen(&tabelle(3, &format!("{lang} 😀 ✓ Bank → Kasse"))).unwrap();
        assert!(pdf.starts_with(b"%PDF"));
    }

    /// Sichtprüfung: PDF_PROBE=<ordner> mit ue.json/li.json -> ue.pdf/li.pdf
    /// (cargo test pdf_probe -- --ignored).
    #[test]
    #[ignore]
    fn pdf_probe() {
        let ordner = std::env::var("PDF_PROBE").expect("PDF_PROBE setzen");
        // Namen der Beschreibungen (ohne .json), z. B. PDF_PROBE_NAMEN=re
        let namen = std::env::var("PDF_PROBE_NAMEN").unwrap_or_else(|_| "ue,li".into());
        for name in namen.split(',') {
            let json = std::fs::read_to_string(format!("{ordner}/{name}.json")).unwrap();
            let start = std::time::Instant::now();
            let pdf = erzeugen(&json).unwrap();
            println!("{name}: {} Bytes in {:?}", pdf.len(), start.elapsed());
            std::fs::write(format!("{ordner}/{name}.pdf"), pdf).unwrap();
        }
    }

    #[test]
    fn rechnung_mit_briefkopf_und_strengem_modus() {
        let gut = r#"{"titel":"R","kopfzeile":"Rechnung 2026-001","streng":true,"bloecke":[{"art":"adresse","absender":"Muster · Weg 1 · 12345 Ort","links":["Theater Beispiel","Bühnenweg 2","54321 Stadt"],"rechts":[["Rechnung Nr.","2026-001"],["Datum","28.11.2026"]]},{"art":"ueberschrift","text":"Rechnung"}]}"#;
        assert!(erzeugen(gut).unwrap().starts_with(b"%PDF"));
        // Emoji kennt Open Sans nicht: streng -> Fehler mit den Zeichen, sonst „?“
        let emoji = gut.replace("Theater Beispiel", "Theater 🎭");
        let fehler = erzeugen(&emoji).unwrap_err();
        assert!(fehler.starts_with("FEHLENDE_ZEICHEN:") && fehler.contains('🎭'), "{fehler}");
        assert!(erzeugen(&emoji.replace(r#""streng":true"#, r#""streng":false"#)).is_ok());
    }

    #[test]
    fn kaputte_beschreibung_wird_abgelehnt() {
        assert!(erzeugen("{}").is_err());
        assert!(erzeugen(r#"{"titel":"T","kopfzeile":"","bloecke":[{"art":"bombe"}]}"#).is_err());
    }
}
