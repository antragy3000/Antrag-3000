// ============================================================
// Eigenes Logo als Briefkopf (Nutzer 26.12.2026, wie in Antrag 3000).
//
// WARUM eine eigene Datei: Den Zeichen-Code (pdf.rs) teilen wir mit
// Papierkram 3000, das keine Bilder braucht. pdf.rs lässt darum nur eine
// Stelle am Anfang frei (erzeugen_mit); das Bild setzen wir hier ein.
//
// Hochformat: links oben auf der ersten Seite, über der Überschrift – wie in
// Antrag 3000. Querformat (Wochendispo, Probeplan, Honorare): rechts NEBEN der
// Überschrift, damit der Aushang einer Woche nicht wegen des Logos eine
// zweite Seite braucht. Ist die Überschrift dafür zu lang, steht es darüber.
// Ein kaputtes Logo verhindert das PDF nie: Dann entsteht es ohne.
// ============================================================

use crate::pdf;
use base64::Engine as _;
use genpdf::{elements, style, Element, Mm, Position};
use image::GenericImageView;

/// Obergrenzen (Zeichen, Bildpunkte je Seite): Die Oberfläche verkleinert auf
/// 700 Punkte (logo.js) – mehr kommt nur aus fremden oder kaputten Dateien.
const ZEICHEN_MAX: usize = 3_000_000;
const KANTE_MAX: u32 = 4000;
const BREITE_MM: f64 = 55.0;
const HOEHE_MM: f64 = 28.0;
/// So hoch sind Überschrift und Zeile darunter – das Kleingedruckte danach bleibt frei.
const HOEHE_QUER_MM: f64 = 15.0;
/// Luft zwischen Text und Logo.
const ABSTAND_MM: f64 = 6.0;

/// Data-URL -> Bild ohne Durchsichtigkeit (die kann genpdf nicht; sie wird weiß).
fn lesen(logo: &str) -> Option<image::DynamicImage> {
    if logo.len() > ZEICHEN_MAX {
        return None;
    }
    let (_, b64) = logo.split_once(";base64,")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
    // Erst nur die Größe lesen: Ein winziges Bild kann ausgepackt riesig sein.
    let leser = || image::io::Reader::new(std::io::Cursor::new(&bytes)).with_guessed_format().ok();
    let (w, h) = leser()?.into_dimensions().ok()?;
    if w == 0 || h == 0 || w > KANTE_MAX || h > KANTE_MAX {
        return None;
    }
    let rgba = leser()?.decode().ok()?.to_rgba8();
    let mut rgb = image::RgbImage::new(w, h);
    for (x, y, p) in rgba.enumerate_pixels() {
        let a = p[3] as f32 / 255.0;
        let misch = |c: u8| (c as f32 * a + 255.0 * (1.0 - a)).round() as u8;
        rgb.put_pixel(x, y, image::Rgb([misch(p[0]), misch(p[1]), misch(p[2])]));
    }
    Some(image::DynamicImage::ImageRgb8(rgb))
}

/// Auflösung, mit der das Bild in die Fläche passt (mehr = kleiner).
fn dpi(w: u32, h: u32, quer: bool) -> f64 {
    let hoehe = if quer { HOEHE_QUER_MM } else { HOEHE_MM };
    (w as f64 * 25.4 / BREITE_MM).max(h as f64 * 25.4 / hoehe)
}

struct Logo {
    bild: elements::Image,
    breite: f64, // mm
    /// Querformat: Texte links vom Logo mit ihrer Schrift (Größen wie in
    /// pdf.rs). Leer = das Logo bekommt immer eine eigene Zeile.
    daneben: Vec<(String, style::Style)>,
}

impl Element for Logo {
    fn render(&mut self, context: &genpdf::Context, area: genpdf::render::Area<'_>, stil: style::Style) -> Result<genpdf::RenderResult, genpdf::error::Error> {
        let seite: f64 = area.size().width.into();
        let platz = Mm::from(seite - self.breite - ABSTAND_MM);
        if !self.daneben.is_empty() && self.daneben.iter().all(|(t, s)| stil.and(*s).str_width(&context.font_cache, t) <= platz) {
            // Feste Stelle: verbraucht keine Höhe, die Überschrift rückt nicht.
            self.bild.set_position(Position::new(seite - self.breite, 0));
            return self.bild.render(context, area, stil);
        }
        let mut r = self.bild.render(context, area, stil)?;
        r.size.height += Mm::from(4.0);
        Ok(r)
    }
}

fn bauen(dok: &str, logo: &str) -> Option<Logo> {
    let bild = lesen(logo)?;
    let (w, h) = bild.dimensions();
    let d: serde_json::Value = serde_json::from_str(dok).ok()?;
    let quer = d["quer"].as_bool().unwrap_or(false);
    let text = |i: usize, art: &str| d["bloecke"].get(i).filter(|b| b["art"] == art).and_then(|b| b["text"].as_str()).map(String::from);
    let mut daneben = Vec::new();
    if quer {
        // Nur beim üblichen Anfang (Überschrift, eine Textzeile) ist darunter genug Platz.
        if let (Some(u), Some(t)) = (text(0, "ueberschrift"), text(1, "text")) {
            daneben = vec![(u, style::Style::new().bold().with_font_size(17)), (t, style::Style::new().with_font_size(10))];
        }
    }
    let aufloesung = dpi(w, h, quer);
    let bild = elements::Image::from_dynamic_image(bild).ok()?.with_dpi(aufloesung);
    Some(Logo { bild, breite: w as f64 * 25.4 / aufloesung, daneben })
}

/// Wie pdf::erzeugen, mit dem Logo (falls vorhanden) als Briefkopf.
pub fn pdf_erzeugen(dok: &str, logo: Option<&str>) -> Result<Vec<u8>, String> {
    let logo = logo.and_then(|l| bauen(dok, l));
    pdf::erzeugen_mit(dok, |doc| {
        if let Some(l) = logo {
            doc.push(l);
        }
    })
}

/// „Als PDF speichern“: zeichnen, dann fragen, wohin (ausgabe.rs).
/// Liefert den Pfad – oder None, wenn abgebrochen wurde.
#[tauri::command]
pub async fn pdf_mit_logo_speichern(app: tauri::AppHandle, dok: String, logo: Option<String>, name: String) -> Result<Option<String>, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || pdf_erzeugen(&dok, logo.as_deref()))
        .await
        .map_err(|e| format!("PDF-Erzeugung abgebrochen: {e}"))??;
    crate::ausgabe::pdf_ablegen(&app, bytes, &name)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOK: &str = r#"{"titel":"T","kopfzeile":"K","bloecke":[{"art":"ueberschrift","text":"Hallo"}]}"#;

    fn png(w: u32, h: u32) -> String {
        let bild = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(w, h, image::Rgba([200, 0, 0, 0])));
        let mut aus = Vec::new();
        bild.write_to(&mut aus, image::ImageOutputFormat::Png).unwrap();
        format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(aus))
    }

    /// Wie dispo_probe_pdf (ausgabe.rs), dazu DISPO_PDF_LOGO = Datei mit der Data-URL.
    #[test]
    #[ignore]
    fn logo_probe_pdf() {
        let lies = |v: &str| std::fs::read_to_string(std::env::var(v).unwrap()).unwrap();
        let bytes = pdf_erzeugen(&lies("DISPO_PDF_JSON"), Some(&lies("DISPO_PDF_LOGO"))).unwrap();
        std::fs::write(std::env::var("DISPO_PDF_AUS").unwrap(), bytes).unwrap();
    }

    #[test]
    fn logo_kommt_ins_pdf() {
        let ohne = pdf_erzeugen(DOK, None).unwrap();
        let mit = pdf_erzeugen(DOK, Some(&png(200, 100))).unwrap();
        let hat_bild = |p: &[u8]| p.windows(6).any(|w| w == b"/Image");
        assert!(!hat_bild(&ohne));
        assert!(hat_bild(&mit));
    }

    #[test]
    fn durchsichtiges_wird_weiss() {
        assert_eq!(lesen(&png(2, 2)).unwrap().to_rgb8().get_pixel(0, 0).0, [255, 255, 255]);
    }

    #[test]
    fn passt_in_die_flaeche() {
        let mm = |px: u32, d: f64| px as f64 * 25.4 / d;
        for (w, h) in [(1000, 100), (100, 1000), (500, 500)] {
            for (quer, max) in [(false, HOEHE_MM), (true, HOEHE_QUER_MM)] {
                let d = dpi(w, h, quer);
                assert!(mm(w, d) <= BREITE_MM + 0.01 && mm(h, d) <= max + 0.01);
            }
        }
    }

    #[test]
    fn kaputtes_oder_riesiges_logo_verhindert_das_pdf_nicht() {
        let riesig = png(KANTE_MAX + 1, 1);
        for l in ["", "data:image/png;base64,", "data:image/png;base64,AAAA", "kein bild", riesig.as_str()] {
            assert!(lesen(l).is_none());
            assert!(pdf_erzeugen(DOK, Some(l)).unwrap().starts_with(b"%PDF"));
        }
    }
}
