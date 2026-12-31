// Rechnen auf der Tafel – reine Logik, mit `npm test` prüfbar.
//
// Zwei Maßsysteme: Die WELT ist die unendliche Fläche, dort liegen die Karten.
// Die SICHT {x, y, z} sagt, welcher Ausschnitt zu sehen ist:
// Punkt im Fenster = Punkt der Welt * z + (x, y).
import { getStroke } from "perfect-freehand";

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 3;
/** Am Handy muss auch eine sehr große Tafel ganz auf den kleinen Bildschirm passen. */
export const ZOOM_MIN_HANDY = 0.02;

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

/**
 * Was die anderen gerade ziehen (live.js), umgerechnet auf die Karten hier:
 * Kennung -> {dx, dy} oder {b, h}. Unbekannte Karten und die, die man gerade
 * selbst zieht, bleiben außen vor. Ziehen zwei dieselbe Karte, gilt hier immer
 * derselbe von beiden, damit nichts hin und her springt.
 * @param {Map<string, object>} nach  Karten nach Kennung
 * @param {{zeiger?: object}[]} leute
 * @param {(id: string) => boolean} eigen
 */
export function fremdeZuege(nach, leute, eigen) {
  const m = new Map();
  const frei = (id) => nach.has(id) && !m.has(id) && !eigen(id);
  for (const p of leute) {
    const z = p.zeiger?.zug;
    if (z?.ids) {
      const erste = nach.get(z.ids[0]);
      if (erste) for (const id of z.ids) if (frei(id)) m.set(id, { dx: z.x - erste.x, dy: z.y - erste.y });
    } else if (z?.id && frei(z.id)) m.set(z.id, { b: z.b, h: z.h });
  }
  return m;
}

// ---- Pfeile ----
export const SPITZE = 15; // Länge und Breite der Pfeilspitze
const GERADE = 8; // gerades Stück vor der Spitze, damit Linie und Spitze in dieselbe Richtung zeigen
const LUFT_AB = 6, LUFT_AN = 8; // Abstand zur Karte am Anfang und an der Spitze
const SEITEN = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // oben, rechts, unten, links

const mitte = (k) => [k.x + k.b / 2, k.y + k.h / 2];
const seitenMitte = (k, [nx, ny]) => [k.x + k.b / 2 + (nx * k.b) / 2, k.y + k.h / 2 + (ny * k.h) / 2];
const imKasten = ([x, y], k) => x > k.x && x < k.x + k.b && y > k.y && y < k.y + k.h;
const nachAussen = ([x, y], [nx, ny], n) => [x + nx * n, y + ny * n];

/** Wie weit es von der Kartenmitte in Richtung (dx, dy) bis zum Rand ist, als Anteil von (dx, dy). Kreis und Raute haben ihren eigenen Rand. */
function bisRand(k, dx, dy) {
  const x = Math.abs(dx) / Math.max(1e-6, k.b / 2), y = Math.abs(dy) / Math.max(1e-6, k.h / 2);
  return 1 / Math.max(1e-9, k.form === "kreis" ? Math.hypot(x, y) : k.form === "raute" ? x + y : Math.max(x, y));
}

/**
 * Ansatzpunkte, die man wählen kann: [Name, Lage]. Die Lage ist eine Zahl von 0
 * bis unter 4 und läuft im Uhrzeigersinn um die Karte: 0 bis 1 oben, 1 bis 2
 * rechts, 2 bis 3 unten, 3 bis 4 links. Als Anteil wandert sie mit, wenn die
 * Karte verschoben oder größer wird.
 */
export const ANSAETZE = [
  ["oben links", 0.2], ["oben", 0.5], ["oben rechts", 0.8],
  ["rechts oben", 1.2], ["rechts", 1.5], ["rechts unten", 1.8],
  ["unten rechts", 2.2], ["unten", 2.5], ["unten links", 2.8],
  ["links unten", 3.2], ["links", 3.5], ["links oben", 3.8],
];

/** Stelle am Rand zu einer Lage: {p: [x, y], n: Richtung nach außen}. */
export function randstelle(k, lage) {
  const s = Math.floor(lage), t = lage - s, [mx, my] = mitte(k);
  const x = [k.x + k.b * t, k.x + k.b, k.x + k.b * (1 - t), k.x][s], y = [k.y, k.y + k.h * t, k.y + k.h, k.y + k.h * (1 - t)][s];
  if (k.form !== "kreis" && k.form !== "raute") return { p: [x, y], n: SEITEN[s] };
  const dx = x - mx, dy = y - my, q = bisRand(k, dx, dy), b = k.b / 2, h = k.h / 2;
  const spitz = k.form === "raute" && Math.abs(t - 0.5) < 0.05; // an der Ecke der Raute gerade hinaus
  const [nx, ny] = spitz ? SEITEN[s] : k.form === "kreis" ? [dx / b ** 2, dy / h ** 2] : [Math.sign(dx) / b, Math.sign(dy) / h], l = Math.hypot(nx, ny);
  return { p: [mx + dx * q, my + dy * q], n: [nx / l, ny / l] };
}

/** Lage der Randstelle, die (x, y) am nächsten ist, dazu der Abstand dorthin. */
function naechsteLage(k, x, y) {
  const [mx, my] = mitte(k), rund = k.form === "kreis" || k.form === "raute";
  let px = Math.min(k.x + k.b, Math.max(k.x, x)), py = Math.min(k.y + k.h, Math.max(k.y, y));
  if (rund) {
    const q = 1 / Math.max(1e-6, Math.abs(x - mx) / (k.b / 2), Math.abs(y - my) / (k.h / 2));
    [px, py] = [mx + (x - mx) * q, my + (y - my) * q];
  }
  const w = [py - k.y, k.x + k.b - px, k.y + k.h - py, px - k.x], s = w.indexOf(Math.min(...w));
  const t = [(px - k.x) / k.b, (py - k.y) / k.h, 1 - (px - k.x) / k.b, 1 - (py - k.y) / k.h][s];
  const lage = s + Math.min(0.999, Math.max(0, t)), { p } = randstelle(k, lage);
  return { lage: Math.round(lage * 1000) / 1000, weit: Math.hypot(p[0] - x, p[1] - y) };
}

const inKarte = (k, x, y) => imKasten([x, y], k) && bisRand(k, x - k.x - k.b / 2, y - k.y - k.h / 2) > 1;

/**
 * Welche Lage meint die Maus bei (x, y)? null = automatisch. Nah an einem
 * Ansatzpunkt rastet sie ein. `ueberall`: Auch jede andere Stelle am Rand
 * zählt (beim Ziehen am Griff), nur weit innen in der Karte bleibt es automatisch.
 */
export function lageBei(k, x, y, zoom, ueberall) {
  const klein = Math.min(k.b, k.h);
  let nah = null;
  for (const [, lage] of ANSAETZE) {
    const { p } = randstelle(k, lage), weit = Math.hypot(p[0] - x, p[1] - y);
    if (weit <= Math.min(12 / zoom, klein / 5) && (!nah || weit < nah.weit)) nah = { lage, weit };
  }
  if (nah) return nah.lage;
  if (!ueberall) return null;
  const { lage, weit } = naechsteLage(k, x, y);
  return inKarte(k, x, y) && weit > Math.min(18 / zoom, klein / 4) ? null : lage;
}

const r1 = (n) => Math.round(n * 10) / 10 || 0;
const paar = ([x, y]) => `${r1(x)} ${r1(y)}`;

/** Fertiger Pfeil. bogen(e): Weg (SVG) bis zum Punkt e, an dem das gerade Stück vor der Spitze beginnt. (rx, ry): Richtung der Spitze. */
function gezeichnet(von, ziel, [rx, ry], groesse, gerade, bogen) {
  const fuss = [ziel[0] - rx * groesse, ziel[1] - ry * groesse], b = groesse / 2;
  const vor = [fuss[0] - rx * gerade, fuss[1] - ry * gerade];
  return {
    d: `M${paar(von)}${bogen ? bogen(vor) : ""}L${paar(fuss)}`,
    spitze: `M${paar([fuss[0] - ry * b, fuss[1] + rx * b])}L${paar(ziel)}L${paar([fuss[0] + ry * b, fuss[1] - rx * b])}z`,
    von, ziel,
  };
}

/** Gerader Pfeil. Ist wenig Platz, werden erst die Abstände kleiner, dann die Spitze. */
function geradeaus(von, ziel, luftAb, luftAn) {
  const dx = ziel[0] - von[0], dy = ziel[1] - von[1], l = Math.hypot(dx, dy) || 1, r = [dx / l, dy / l];
  const q = Math.min(1, Math.max(0.2, (l - SPITZE - GERADE) / Math.max(1, luftAb + luftAn)));
  const a = nachAussen(von, r, luftAb * q), z = nachAussen(ziel, r, -luftAn * q);
  return gezeichnet(a, z, r, Math.min(SPITZE, 0.8 * (l - (luftAb + luftAn) * q)), 0, null);
}

/** Geschwungener Pfeil von Punkt p (geht in Richtung n los) nach q (kommt aus Richtung m an). weit(von, e): Länge der beiden Anfasser, oder gleich der ganze Weg. */
function geschwungen(p, n, q, m, weit, luftAn) {
  const von = nachAussen(p, n, LUFT_AB), ziel = nachAussen(q, m, luftAn);
  return gezeichnet(von, ziel, [-m[0], -m[1]], SPITZE, GERADE, (e) => {
    const h = weit(von, e);
    return typeof h === "string" ? h : `C${paar(nachAussen(von, n, h[0]))} ${paar(nachAussen(e, m, h[1]))} ${paar(e)}`;
  });
}

/** Zwischen einem Rahmen und einer Karte darin: gerade vom Rand, auf der Seite mit dem meisten Platz. */
function imRahmen(rahmen, k, hinein) {
  const seiten = SEITEN.map((n) => {
    const p = seitenMitte(k, n), r = seitenMitte(rahmen, n);
    return { p, weit: (r[0] - p[0]) * n[0] + (r[1] - p[1]) * n[1], n };
  }).sort((a, b) => b.weit - a.weit);
  const { p, weit, n } = seiten[0], rand = nachAussen(p, n, weit);
  return weit < 10 ? null : hinein ? geradeaus(rand, p, 0, LUFT_AN) : geradeaus(p, rand, LUFT_AB, 2);
}

/** Schneidet die Strecke p–q den Kasten k (rundum um `rand` größer)? */
function trifft(p, q, k, rand) {
  let von = 0, bis = 1;
  for (const [s, d, min, max] of [[p[0], q[0] - p[0], k.x - rand, k.x + k.b + rand], [p[1], q[1] - p[1], k.y - rand, k.y + k.h + rand]]) {
    if (Math.abs(d) < 1e-9) {
      if (s <= min || s >= max) return false;
      continue;
    }
    const [t1, t2] = [(min - s) / d, (max - s) / d].sort((x, y) => x - y);
    von = Math.max(von, t1);
    bis = Math.min(bis, t2);
  }
  return bis - von > 1e-6;
}

/** Kürzester Weg außen um die Karten herum, mit runden Ecken. -> SVG-Weg oder null, wenn es keinen gibt */
function aussenherum(v, n, e, m, karten) {
  const WEG = 24, ECKE = WEG + LUFT_AB, NAH = 10;
  const hinaus = (p, r) => {
    for (let l = WEG; l < 2000; l += 12) {
      const q = nachAussen(p, r, l);
      if (!karten.some((k) => imKasten(q, { x: k.x - NAH, y: k.y - NAH, b: k.b + 2 * NAH, h: k.h + 2 * NAH }))) return q;
    }
    return null;
  };
  const los = hinaus(v, n), an = hinaus(e, m);
  if (!los || !an) return null;
  const punkte = [los, ...karten.flatMap((k) => [k.x - ECKE, k.x + k.b + ECKE].flatMap((x) => [k.y - ECKE, k.y + k.h + ECKE].map((y) => [x, y]))), an];
  const weite = punkte.map(() => Infinity), vor = [], fertig = new Set();
  weite[0] = 0;
  for (;;) {
    const i = weite.reduce((b, w, j) => (!fertig.has(j) && w < (weite[b] ?? Infinity) ? j : b), -1);
    if (i < 0) return null;
    if (i === punkte.length - 1) break;
    fertig.add(i);
    punkte.forEach((q, j) => {
      const w = weite[i] + Math.hypot(q[0] - punkte[i][0], q[1] - punkte[i][1]) + 20; // lieber wenige Ecken
      if (w < weite[j] && !karten.some((k) => trifft(punkte[i], q, k, NAH))) [weite[j], vor[j]] = [w, i];
    });
  }
  const weg = [e];
  for (let i = punkte.length - 1; i !== undefined; i = vor[i]) weg.unshift(punkte[i]);
  weg.unshift(v);
  let d = "";
  for (let i = 1; i < weg.length - 1; i++) {
    const [p, q, r] = weg.slice(i - 1, i + 2), l1 = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, l2 = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
    const rund = Math.min(WEG, l1 / 2, l2 / 2), zu = (z, l) => [q[0] + ((z[0] - q[0]) / l) * rund, q[1] + ((z[1] - q[1]) / l) * rund];
    d += `L${paar(zu(p, l1))}Q${paar(q)} ${paar(zu(r, l2))}`;
  }
  return `${d}L${paar(e)}`;
}

/** Pfeil, bei dem mindestens ein Ende von Hand gesetzt ist. Das andere sucht sich die Seite, die am besten passt. */
function festeKante(a, b, vonLage, nachLage) {
  const freiesEnde = (k, andere, zu) => {
    let beste = null;
    for (const n of SEITEN) {
      const p = seitenMitte(k, n), dx = zu[0] - p[0], dy = zu[1] - p[1], weit = Math.hypot(dx, dy);
      const w = weit + (n[0] * dx + n[1] * dy < 0 ? 200 : 0) + (imKasten(nachAussen(p, n, LUFT_AN), andere) ? 1e5 : 0);
      if (!beste || w < beste.w) beste = { w, p, n };
    }
    return beste;
  };
  let von = vonLage === null ? null : randstelle(a, vonLage), nach = nachLage === null ? null : randstelle(b, nachLage);
  von ??= freiesEnde(a, b, nach.p);
  nach ??= b.b || b.h ? freiesEnde(b, a, von.p) : { p: [b.x, b.y], n: null };
  // Von einem Rahmen zu einer Karte darin geht es nach innen los.
  const drinnen = (r, k) => r.art === "rahmen" && drin(k, r);
  if (drinnen(a, b)) von = { p: von.p, n: von.n.map((v) => -v) };
  if (drinnen(b, a)) nach = { p: nach.p, n: nach.n.map((v) => -v) };
  const dx = nach.p[0] - von.p[0], dy = nach.p[1] - von.p[1], weit = Math.hypot(dx, dy) || 1;
  if (!nach.n) {
    // Die Spitze folgt der Maus: ankommen, wie es am kürzesten ist.
    nach.n = Math.abs(dx) > Math.abs(dy) ? [-Math.sign(dx), 0] : [0, -Math.sign(dy) || -1];
  }
  const zugewandt = [von.n[0] * dx + von.n[1] * dy, -(nach.n[0] * dx + nach.n[1] * dy)].map((v) => v / weit);
  if (weit < 60 && zugewandt.every((v) => v > 0.3) && weit >= 10) return geradeaus(von.p, nach.p, LUFT_AB, b.b || b.h ? LUFT_AN : 0);
  const karten = [a, b].filter((k) => k.b && !(k.art === "rahmen" && (drinnen(a, b) || drinnen(b, a))));
  return geschwungen(von.p, von.n, nach.p, nach.n, (v, e) => {
    const x = e[0] - v[0], y = e[1] - v[1], l = Math.hypot(x, y);
    const [w1, w2] = [von.n[0] * x + von.n[1] * y, -(nach.n[0] * x + nach.n[1] * y)].map((f) => (f > 0 ? Math.max(f / 2, Math.min(40, l * 0.35)) : Math.min(110, Math.max(30, l * 0.35))));
    // Liefe der Bogen hinter einer der beiden Karten durch, etwas weiter ausholen. Reicht das nicht: außen herum.
    let beste = null;
    for (const q1 of [1, 1.5, 2]) for (const q2 of [1, 1.5, 2]) {
      const c1 = nachAussen(v, von.n, w1 * q1), c2 = nachAussen(e, nach.n, w2 * q2);
      let w = (q1 + q2) * 0.1, verdeckt = 0;
      for (let t = 0.05; t < 1; t += 0.05) {
        const u = 1 - t, p = [0, 1].map((i) => u ** 3 * v[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t ** 3 * e[i]);
        if (karten.some((k) => inKarte(k, ...p))) verdeckt++;
      }
      w += verdeckt;
      if (!beste || w < beste.w) beste = { w, verdeckt, h: [w1 * q1, w2 * q2] };
    }
    return (beste.verdeckt && aussenherum(v, von.n, e, nach.n, karten)) || beste.h;
  }, b.b || b.h ? LUFT_AN : 0);
}

/**
 * Pfeil von Karte a zu Karte b, beginnt und endet am Rand.
 * vonLage, nachLage: von Hand gesetzte Ansatzpunkte (siehe ANSAETZE), null = automatisch.
 * -> {d: Linie bis zum Fuß der Spitze, spitze: die Spitze als Fläche, von, ziel: die beiden Enden [x, y]}
 */
export function kante(a, b, vonLage = null, nachLage = null) {
  if (vonLage !== null || nachLage !== null) return festeKante(a, b, vonLage, nachLage);
  const [ax, ay] = mitte(a), [bx, by] = mitte(b), dx = bx - ax, dy = by - ay;
  const frei = b.b || b.h ? LUFT_AN : 0; // beim Ziehen zeigt die Spitze genau auf die Maus
  // Platz zwischen den Karten, nebeneinander und übereinander. Der Pfeil nimmt die Richtung mit mehr Platz.
  const px = Math.abs(dx) - (a.b + b.b) / 2, py = Math.abs(dy) - (a.h + b.h) / 2, quer = px > py;
  const platz = Math.max(px, py), versatz = Math.abs(quer ? dy : dx);
  const n = quer ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
  if (platz - LUFT_AB - frei - SPITZE - GERADE >= Math.max(12, versatz * 0.45)) {
    return geschwungen(seitenMitte(a, n), n, seitenMitte(b, [-n[0], -n[1]]), [-n[0], -n[1]], (v, e) => {
      const w = Math.abs(quer ? e[0] - v[0] : e[1] - v[1]) / 2;
      return [w, w];
    }, frei);
  }
  // Zu eng für einen Bogen: gerade von Rand zu Rand, auf der Linie zwischen den Mitten.
  const t1 = bisRand(a, dx, dy), t2 = 1 - (b.b || b.h ? bisRand(b, dx, dy) : 0), lang = Math.hypot(dx, dy);
  if ((t2 - t1) * lang >= 10) return geradeaus([ax + dx * t1, ay + dy * t1], [ax + dx * t2, ay + dy * t2], LUFT_AB, frei);
  const innen = a.art === "rahmen" && drin(b, a) ? imRahmen(a, b, true) : b.art === "rahmen" && drin(a, b) ? imRahmen(b, a, false) : null;
  if (innen) return innen;
  // Karten berühren oder überdecken sich: außen herum, auf der Seite, wo beide Enden am besten zu sehen sind.
  let beste = null;
  for (const s of [SEITEN[1], SEITEN[3], SEITEN[2], SEITEN[0]]) {
    const p = seitenMitte(a, s), q = seitenMitte(b, s);
    const w = (imKasten(nachAussen(p, s, LUFT_AB), b) ? 1e5 : 0) + (imKasten(nachAussen(q, s, frei), a) ? 1e5 : 0) + Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!beste || w < beste.w) beste = { w, p, q, s };
  }
  let { p, q, s } = beste;
  // Liegen beide Enden fast aufeinander, etwas auseinanderrücken, damit der Bogen zu sehen ist.
  const querab = [Math.abs(s[1]), Math.abs(s[0])], auseinander = (q[0] - p[0]) * querab[0] + (q[1] - p[1]) * querab[1];
  if (Math.abs(auseinander) < 30) {
    const ruck = (30 - Math.abs(auseinander)) / 2, r = auseinander < 0 ? -1 : 1;
    (p = nachAussen(p, querab, -r * ruck)), (q = nachAussen(q, querab, r * ruck));
  }
  return geschwungen(p, s, q, s, (v, e) => {
    const aussen = Math.max(v[0] * s[0] + v[1] * s[1], e[0] * s[0] + e[1] * s[1]) + 30;
    return [v, e].map(([x, y]) => aussen - (x * s[0] + y * s[1]));
  }, frei);
}

const begrenzt = (z, min = ZOOM_MIN) => Math.min(ZOOM_MAX, Math.max(min, z));

/** Um den Punkt (px, py) im Fenster zoomen: Was dort liegt, bleibt dort. */
export function zoomen(sicht, faktor, px, py, min = ZOOM_MIN) {
  const z = begrenzt(sicht.z * faktor, min);
  const q = z / sicht.z;
  return { x: px - (px - sicht.x) * q, y: py - (py - sicht.y) * q, z };
}

/** Sicht, in der alles Platz hat. rand = {links, oben, rechts, unten} in Pixeln. */
export function allesZeigen(g, breite, hoehe, rand, min = ZOOM_MIN) {
  if (!g) return { x: rand.links, y: rand.oben, z: 1 };
  const b = Math.max(50, breite - rand.links - rand.rechts);
  const h = Math.max(50, hoehe - rand.oben - rand.unten);
  const z = begrenzt(Math.min(1.2, b / Math.max(1, g.b), h / Math.max(1, g.h)), min);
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
