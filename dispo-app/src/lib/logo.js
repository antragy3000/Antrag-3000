// Eigenes Logo als Briefkopf auf allen PDF-Blättern (Nutzer 26.12.2026, wie in
// Antrag 3000).
//
// Das Bild steht als Text (Data-URL) in der verschlüsselten Planung, Feld
// „logo“. Es ist Stufe 1: Es steht nicht in der Positivliste (stufen.js) und
// geht darum nie an den Team-Server; jeder Planungsrechner hat sein eigenes.
// Fehlt das Feld, gibt es kein Logo.
//
// Alle PDF-Befehle (tresor.js, versandBefehle.js) verlangen die Planung und
// holen das Logo selbst – so kann es auf keinem Blatt vergessen werden.
// Gezeichnet wird es in src-tauri/src/logo.rs.

/** Längste Seite in Bildpunkten: scharf im Druck, aber klein genug für Mail und Planung. */
export const KANTE_MAX = 700;
const DATEI_MAX = 20 * 1024 * 1024;
const LAENGE_MAX = 3_000_000; // Zeichen; auch in logo.rs

/** Das Logo dieser Planung oder null. Unbrauchbares (kaputte Sicherung) zählt als keins. */
export function logoVon(daten) {
  const l = daten?.logo;
  return typeof l === "string" && l.length <= LAENGE_MAX && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(l) ? l : null;
}

/** Neue Planung mit diesem Logo; null entfernt es. */
export function logoSetzen(daten, logo) {
  const { logo: _alt, ...rest } = daten;
  if (logo === null) return rest;
  if (!logoVon({ logo })) throw new Error("Dieses Bild lässt sich nicht als Logo verwenden.");
  return { ...rest, logo };
}

/** Zielgröße: nie größer als das Original, Seitenverhältnis bleibt. */
export function zielGroesse(breite, hoehe, kante = KANTE_MAX) {
  const f = Math.min(1, kante / Math.max(breite, hoehe));
  return { breite: Math.max(1, Math.round(breite * f)), hoehe: Math.max(1, Math.round(hoehe * f)) };
}

/** Fehlertext zur gewählten Datei, sonst "". */
export function dateiPruefen(datei) {
  if (!/^image\/(png|jpeg)$/.test(datei?.type ?? "")) return "Bitte ein PNG- oder JPG-Bild wählen.";
  return datei.size > DATEI_MAX ? "Das Bild ist zu groß (höchstens 20 MB)." : "";
}

/**
 * Gewählte Datei -> Data-URL. Das Bild wird neu gezeichnet: Es wird dabei
 * verkleinert, Handy-Fotos stehen richtig herum, und versteckte Angaben im
 * Bild (z. B. der Aufnahmeort) fallen weg.
 */
export async function logoAusDatei(datei) {
  const fehler = dateiPruefen(datei);
  if (fehler) throw new Error(fehler);
  let bild;
  try {
    bild = await createImageBitmap(datei);
  } catch {
    throw new Error("Das Bild konnte nicht gelesen werden. Vielleicht ist die Datei beschädigt.");
  }
  const { breite, hoehe } = zielGroesse(bild.width, bild.height);
  const flaeche = document.createElement("canvas");
  flaeche.width = breite;
  flaeche.height = hoehe;
  const stift = flaeche.getContext("2d");
  stift.imageSmoothingQuality = "high";
  stift.drawImage(bild, 0, 0, breite, hoehe);
  bild.close();
  return flaeche.toDataURL(datei.type, 0.92);
}
