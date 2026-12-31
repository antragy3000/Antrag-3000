// Bilder holen und ablegen. Die Dateien liegen verschlüsselt beim Rust-Teil
// (src-tauri/src/bilder.rs); hier werden sie fürs Fenster bereitgehalten.

import { wichtigste } from "./farben.js";

/** Längste Seite, auf die Bilder verkleinert werden. Reicht für einen Ausdruck in A4. */
export const KANTE_MAX = 2048;

/** Maße nach dem Verkleinern; kleine Bilder bleiben, wie sie sind. */
export function masse(b, h, max = KANTE_MAX) {
  const q = Math.min(1, max / Math.max(b, h));
  return { b: Math.max(1, Math.round(b * q)), h: Math.max(1, Math.round(h * q)) };
}

/**
 * Bild fürs Ablegen vorbereiten: verkleinern und neu speichern.
 * WARUM immer neu, auch wenn es klein ist: Handyfotos tragen unsichtbar Ort,
 * Uhrzeit und Gerät in sich. Beim Neu-Speichern fällt das weg, es kann also
 * später auch nicht versehentlich mit geteilt werden.
 * @param {Blob} datei
 * @returns {Promise<{blob: Blob, b: number, h: number}>}
 */
export async function vorbereiten(datei) {
  let bild;
  try {
    bild = await createImageBitmap(datei);
  } catch {
    throw new Error(`${datei.name ? `„${datei.name}“` : "Das"} lässt sich nicht als Bild öffnen. Geeignet sind JPG, PNG, WebP und GIF.`);
  }
  const { b, h } = masse(bild.width, bild.height);
  const flaeche = document.createElement("canvas");
  flaeche.width = b;
  flaeche.height = h;
  const stift = flaeche.getContext("2d");
  stift.imageSmoothingQuality = "high";
  stift.drawImage(bild, 0, 0, b, h);
  bild.close();
  // WebP kann durchsichtig sein und ist klein. Kann das Fenster es nicht
  // schreiben (Mac), kommt von selbst PNG heraus.
  const blob = await new Promise((r) => flaeche.toBlob(r, "image/webp", 0.88));
  if (!blob) throw new Error("Das Bild ist zu groß für dieses Programm.");
  return { blob, b, h };
}

/**
 * Mehrere Bilddateien vorbereiten und verschlüsselt ablegen. Was nicht geht,
 * hält die übrigen nicht auf.
 * @returns {Promise<{fertige: {bild: string, b: number, h: number}[], fehler: string}>}
 */
export async function einlagern(dateien, bilder) {
  const fertige = [], fehler = [];
  for (const d of dateien) {
    try {
      const { blob, b, h } = await vorbereiten(d);
      fertige.push({ bild: await bilder.ablegen(blob), b, h });
    } catch (e) {
      fehler.push(e?.message ?? String(e));
    }
  }
  return { fertige, fehler: fehler.length > 1 ? `${fehler.length} Dateien ließen sich nicht einfügen. ${fehler[0]}` : (fehler[0] ?? "") };
}

/** Ein Bild auf eine (neue) Zeichenfläche malen, höchstens `max` Punkte lang. -> Stift zum Auslesen */
export async function aufFlaeche(adresse, max, flaeche = document.createElement("canvas")) {
  const bild = new Image();
  bild.src = adresse;
  await bild.decode();
  const { b, h } = masse(bild.naturalWidth, bild.naturalHeight, max);
  flaeche.width = b;
  flaeche.height = h;
  const stift = flaeche.getContext("2d", { willReadFrequently: true });
  stift.drawImage(bild, 0, 0, b, h);
  return stift;
}

/** Die wichtigsten Farben eines Bildes (Adresse fürs <img>). */
export async function farbenAus(adresse) {
  const stift = await aufFlaeche(adresse, 96);
  return wichtigste(stift.getImageData(0, 0, stift.canvas.width, stift.canvas.height).data);
}

/** Hält geöffnete Bilder bereit, damit jedes nur einmal gelesen wird. */
export class Bildlager {
  #offen = new Map(); // "org/id" -> Promise<Adresse>
  #lesen;
  #ablegen;
  #adresse;
  #freigeben;

  /**
   * @param {(org: string, id: string) => Promise<ArrayBuffer>} lesen
   * @param {(org: string, bytes: Uint8Array) => Promise<string>} ablegen -> Kennung
   */
  constructor(lesen, ablegen, { adresse = (b) => URL.createObjectURL(new Blob([b])), freigeben = (u) => URL.revokeObjectURL(u) } = {}) {
    this.#lesen = lesen;
    this.#ablegen = ablegen;
    this.#adresse = adresse;
    this.#freigeben = freigeben;
  }

  /** Adresse fürs <img>, gilt nur in diesem Fenster. Wirft, wenn das Bild fehlt. */
  adresse(org, id) {
    const key = `${org}/${id}`;
    let p = this.#offen.get(key);
    if (!p) {
      p = this.#lesen(org, id).then(this.#adresse);
      p.catch(() => this.#offen.delete(key)); // beim nächsten Mal neu versuchen
      this.#offen.set(key, p);
    }
    return p;
  }

  /** Vorbereitetes Bild verschlüsselt ablegen. -> Kennung */
  async ablegen(org, blob) {
    const bytes = await blob.arrayBuffer();
    const id = await this.#ablegen(org, new Uint8Array(bytes));
    this.#offen.set(`${org}/${id}`, Promise.resolve(this.#adresse(bytes)));
    return id;
  }

  /** Beim Sperren oder Entfernen: aus dem Arbeitsspeicher nehmen. */
  vergessen(org = null) {
    for (const [key, p] of this.#offen) {
      if (org && !key.startsWith(`${org}/`)) continue;
      this.#offen.delete(key);
      p.then(this.#freigeben, () => {});
    }
  }
}
