// Rechnen auf der Tafel – reine Logik, mit `npm test` prüfbar.
//
// Zwei Maßsysteme: Die WELT ist die unendliche Fläche, dort liegen die Karten.
// Die SICHT {x, y, z} sagt, welcher Ausschnitt zu sehen ist:
// Punkt im Fenster = Punkt der Welt * z + (x, y).
import { getStroke } from "perfect-freehand";

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 3;

/** Rechteck um alle Karten: {x, y, b, h} oder null, wenn es keine gibt. */
export function grenzen(karten) {
  if (!karten.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of karten) {
    x0 = Math.min(x0, k.x);
    y0 = Math.min(y0, k.y);
    x1 = Math.max(x1, k.x + k.b);
    y1 = Math.max(y1, k.y + k.h);
  }
  return { x: x0, y: y0, b: x1 - x0, h: y1 - y0 };
}

const drin = (a, r) => a.x >= r.x && a.y >= r.y && a.x + a.b <= r.x + r.b && a.y + a.h <= r.y + r.h;

/** Karten, die ganz in einem Rechteck liegen (Auswahl mit aufgezogenem Rahmen). */
export const inRechteck = (karten, r) => karten.filter((k) => drin(k, r));

/** Kennungen samt allem, was in ausgewählten Rahmen liegt (zieht mit um). */
export function mitInhalt(karten, ids) {
  const alle = new Set(ids);
  for (const r of karten) {
    if (r.art === "rahmen" && alle.has(r.id)) for (const k of karten) if (k !== r && drin(k, r)) alle.add(k.id);
  }
  return alle;
}

/** Geschwungene Linie von Karte a zu Karte b, beginnt und endet am Rand. */
export function kante(a, b) {
  const ax = a.x + a.b / 2, ay = a.y + a.h / 2, bx = b.x + b.b / 2, by = b.y + b.h / 2;
  const quer = Math.abs(bx - ax) > Math.abs(by - ay);
  const s = (quer ? bx - ax : by - ay) < 0 ? -1 : 1;
  const [x1, y1, x2, y2] = quer
    ? [ax + s * (a.b / 2 + 6), ay, bx - s * (b.b / 2 + 8), by]
    : [ax, ay + s * (a.h / 2 + 6), bx, by - s * (b.h / 2 + 8)];
  const m = (s * Math.max(40, Math.abs(quer ? x2 - x1 : y2 - y1))) / 2;
  return quer ? `M${x1} ${y1}C${x1 + m} ${y1} ${x2 - m} ${y2} ${x2} ${y2}` : `M${x1} ${y1}C${x1} ${y1 + m} ${x2} ${y2 - m} ${x2} ${y2}`;
}

const begrenzt = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** Um den Punkt (px, py) im Fenster zoomen: Was dort liegt, bleibt dort. */
export function zoomen(sicht, faktor, px, py) {
  const z = begrenzt(sicht.z * faktor);
  const q = z / sicht.z;
  return { x: px - (px - sicht.x) * q, y: py - (py - sicht.y) * q, z };
}

/** Sicht, in der alles Platz hat. rand = {links, oben, rechts, unten} in Pixeln. */
export function allesZeigen(g, breite, hoehe, rand) {
  if (!g) return { x: rand.links, y: rand.oben, z: 1 };
  const b = Math.max(50, breite - rand.links - rand.rechts);
  const h = Math.max(50, hoehe - rand.oben - rand.unten);
  const z = begrenzt(Math.min(1.2, b / Math.max(1, g.b), h / Math.max(1, g.h)));
  return { x: rand.links + (b - g.b * z) / 2 - g.x * z, y: rand.oben + (h - g.h * z) / 2 - g.y * z, z };
}

/** Ausrichten: neue Orte je Kennung. wie = links | mitte | oben | verteilen | untereinander */
export function ausrichten(karten, wie) {
  const g = grenzen(karten);
  const neu = {};
  if (!g) return neu;
  if (wie === "verteilen" || wie === "untereinander") {
    // Nebeneinander bzw. untereinander mit gleichem Abstand, erste und letzte bleiben.
    const [o, l] = wie === "verteilen" ? ["x", "b"] : ["y", "h"];
    const reihe = [...karten].sort((a, b) => a[o] - b[o]);
    const platz = g[l] - reihe.reduce((s, k) => s + k[l], 0);
    const luecke = Math.max(16, platz / Math.max(1, reihe.length - 1));
    let p = g[o];
    for (const k of reihe) {
      neu[k.id] = { x: k.x, y: k.y, [o]: Math.round(p) };
      p += k[l] + luecke;
    }
    return neu;
  }
  for (const k of karten) {
    neu[k.id] = { x: k.x, y: k.y };
    if (wie === "links") neu[k.id].x = g.x;
    if (wie === "mitte") neu[k.id].x = Math.round(g.x + (g.b - k.b) / 2);
    if (wie === "oben") neu[k.id].y = g.y;
  }
  return neu;
}

/**
 * Ausgewählte Karten ausrichten; Rahmen nehmen ihren Inhalt mit. Was schon in
 * einem ausgewählten Rahmen liegt, zählt nicht einzeln, sonst zöge es die
 * Ausrichtung aus seinem Rahmen heraus. -> {Kennung: {x, y}}
 */
export function ausrichtenMitInhalt(karten, ids, wie) {
  const inhalt = new Set();
  for (const r of karten) if (r.art === "rahmen" && ids.has(r.id)) for (const id of mitInhalt(karten, [r.id])) if (id !== r.id) inhalt.add(id);
  const neu = ausrichten(karten.filter((k) => ids.has(k.id) && !inhalt.has(k.id)), wie);
  const nach = new Map(karten.map((k) => [k.id, k]));
  for (const id of Object.keys(neu)) {
    const r = nach.get(id);
    if (r.art !== "rahmen") continue;
    for (const kind of mitInhalt(karten, [id])) if (!neu[kind]) neu[kind] = { x: nach.get(kind).x + neu[id].x - r.x, y: nach.get(kind).y + neu[id].y - r.y };
  }
  return neu;
}

/** Gezeichnete Punkte [x, y, x, y, …] als gefüllte Form mit weichen Enden. */
export function strichPfad(punkte, dicke) {
  const p = [];
  for (let i = 0; i + 1 < punkte.length; i += 2) p.push([punkte[i], punkte[i + 1]]);
  const u = getStroke(p, { size: dicke, thinning: 0.35, smoothing: 0.5, streamline: 0.35, last: true });
  if (u.length < 2) return "";
  const r = (n) => Math.round(n * 10) / 10;
  let d = `M${r(u[0][0])} ${r(u[0][1])}Q`;
  for (let i = 0; i < u.length; i++) {
    const [x0, y0] = u[i], [x1, y1] = u[(i + 1) % u.length];
    d += `${r(x0)} ${r(y0)} ${r((x0 + x1) / 2)} ${r((y0 + y1) / 2)} `;
  }
  return `${d}Z`;
}

/** Aus Punkten in der Welt eine Strich-Karte machen (Ort plus Punkte relativ dazu). */
export function strichKarte(welt, dicke) {
  const xs = welt.filter((_, i) => i % 2 === 0), ys = welt.filter((_, i) => i % 2);
  const x = Math.floor(Math.min(...xs) - dicke), y = Math.floor(Math.min(...ys) - dicke);
  return {
    x, y,
    b: Math.ceil(Math.max(...xs) + dicke) - x,
    h: Math.ceil(Math.max(...ys) + dicke) - y,
    punkte: welt.map((v, i) => Math.round((v - (i % 2 ? y : x)) * 10) / 10),
  };
}
