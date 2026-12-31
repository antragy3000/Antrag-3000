// Farben aus Bildern und Namen für Farben – reine Logik, mit `npm test` prüfbar.

export const istFarbe = (f) => typeof f === "string" && /^#[0-9a-f]{6}$/.test(f);
export const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
/** Kontrast zweier Farben, 1 bis 21 (WCAG). Für gut lesbare Schrift sollten es mindestens 4,5 sein. */
export function kontrast(f, g) {
  const [a, b] = [f, g].map((x) => rgb(x).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const rgb = (f) => [1, 3, 5].map((i) => parseInt(f.slice(i, i + 2), 16));
/** Wahrgenommene Helligkeit, 0 bis 255. */
const helligkeit = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * Farbe in Worten, zum Beispiel „dunkles Grün“. WARUM: Ein Vorleseprogramm
 * kann mit „#34462a“ wenig anfangen, und wer Farben schlecht unterscheidet auch.
 */
export function farbname(f) {
  if (!istFarbe(f)) return "unbekannte Farbe";
  const [r, g, b] = rgb(f), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = helligkeit([r, g, b]);
  if (max < 28) return "Schwarz";
  if (d < 14 || d / max < 0.09) return l > 243 ? "Weiß" : l > 190 ? "helles Grau" : l > 85 ? "Grau" : "dunkles Grau";
  const t = ((max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) % 360;
  const satt = d / max;
  const warm = t < 48 || t >= 345;
  let n = t < 14 || t >= 345 ? "Rot" : t < 40 ? "Orange" : t < 68 ? "Gelb" : t < 165 ? "Grün" : t < 195 ? "Türkis" : t < 255 ? "Blau" : t < 290 ? "Violett" : "Rosa";
  const kraeftig = max > 150 && satt > 0.85; // Ziegel ist kein Braun
  if (warm && t >= 10 && l < 135 && !kraeftig) n = "Braun";
  else if (warm && l > 185 && satt < 0.3) n = "Beige";
  else if (n === "Rot" && l > 150) n = "Rosa";
  return l > 190 ? `helles ${n}` : l < 85 ? `dunkles ${n}` : n;
}

/**
 * Die wichtigsten Farben eines Bildes, hell nach dunkel. Ähnliche Farben zählen
 * zusammen; was den schon gewählten zu nahe ist, wird ausgelassen.
 * @param {Uint8ClampedArray} punkte RGBA eines (stark verkleinerten) Bildes
 */
export function wichtigste(punkte, n = 5) {
  const topf = new Map();
  for (let i = 0; i < punkte.length; i += 4) {
    if (punkte[i + 3] < 128) continue; // durchsichtig
    const [r, g, b] = [punkte[i], punkte[i + 1], punkte[i + 2]];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const t = topf.get(key) ?? [0, 0, 0, 0];
    t[0] += r;
    t[1] += g;
    t[2] += b;
    t[3]++;
    topf.set(key, t);
  }
  // Kräftige Farben zählen etwas mehr, sonst gewinnt immer der graue Hintergrund.
  const liste = [...topf.values()]
    .map(([r, g, b, z]) => ({ c: [r / z, g / z, b / z], z }))
    .map((e) => ({ ...e, z: e.z * (1 + (Math.max(...e.c) - Math.min(...e.c)) / 128) }))
    .sort((a, b) => b.z - a.z);
  const abstand = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const gut = [];
  for (const e of liste) {
    if (gut.length === n) break;
    if (gut.every((g) => abstand(g, e.c) > 48)) gut.push(e.c);
  }
  return gut.sort((a, b) => helligkeit(b) - helligkeit(a)).map((c) => hex(...c));
}

/** Mittlere Farbe von ein paar Bildpunkten (Pipette: ein einzelner Punkt rauscht zu sehr). */
export function mittel(punkte) {
  const s = [0, 0, 0];
  let z = 0;
  for (let i = 0; i < punkte.length; i += 4) {
    if (punkte[i + 3] < 128) continue;
    for (let j = 0; j < 3; j++) s[j] += punkte[i + j];
    z++;
  }
  return z ? hex(...s.map((v) => v / z)) : null;
}
