// Erzeugt die Zeichen für Papierkram 3000, Dispo 3000 und performing soft
// als SVG (Kachel + reines Zeichen + Wortmarke) und rendert PNG-Größen mit
// Chrome headless (keine npm-Abhängigkeit). Aufruf aus dem Repo-Ordner:
//   node branding/icons/zeichen-bauen.mjs
// Schreibt nach branding/icons/<produkt>/. Antrag, Förderer und Admin fasst
// das Skript NICHT an.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ziel = process.argv[2] || path.dirname(fileURLToPath(import.meta.url));
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const VB = "19.75 9.5 89.5 89.5";

// --- Papierkram 3000: P3 Münzstapel ---
const papierkram = (f) => `
    <rect x="27" y="88" width="34" height="7" rx="3" transform="rotate(1 44 91.5)" fill="${f}"/>
    <rect x="29" y="78.5" width="33" height="7" rx="3" transform="rotate(-2 45 82)" fill="${f}" opacity="0.9"/>
    <rect x="26" y="69" width="34" height="7" rx="3" transform="rotate(1.5 43 72.5)" fill="${f}"/>
    <rect x="28" y="59.5" width="33" height="7" rx="3" transform="rotate(-1 44 63)" fill="${f}" opacity="0.92"/>
    <rect x="68" y="88" width="34" height="7" rx="3" transform="rotate(-1 85 91.5)" fill="${f}"/>
    <rect x="66" y="78.5" width="34" height="7" rx="3" transform="rotate(1.5 83 82)" fill="${f}" opacity="0.92"/>
    <rect x="69" y="69" width="33" height="7" rx="3" transform="rotate(-1.5 85 72.5)" fill="${f}"/>
    <rect x="67" y="59.5" width="34" height="7" rx="3" transform="rotate(2 84 63)" fill="${f}" opacity="0.9"/>
    <rect x="68" y="50" width="33" height="7" rx="3" transform="rotate(-1 84 53.5)" fill="${f}"/>
    <rect x="66" y="40.5" width="34" height="7" rx="3" transform="rotate(1 83 44)" fill="${f}" opacity="0.94"/>
    <rect x="69" y="31" width="33" height="7" rx="3" transform="rotate(-2.5 85 34.5)" fill="${f}"/>
    <rect x="67" y="21.5" width="34" height="7" rx="3" transform="rotate(3 84 25)" fill="${f}"/>`;

// --- Dispo 3000: D15 Schreibtisch kompakt ---
// Der hintere Bildschirm wird per Maske dort ausgespart, wo der vordere steht,
// damit das Zeichen auch ohne Kachel (durchsichtig) sauber getrennt ist.
const dispo = (f, id) => `
    <defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="130" height="110">
      <rect x="0" y="0" width="130" height="110" fill="#fff"/>
      <rect x="28.5" y="30.5" width="42" height="32" rx="4" fill="#000" stroke="#000" stroke-width="14" transform="rotate(-2 49 46)"/>
    </mask></defs>
    <g mask="url(#${id})">
      <rect x="58.5" y="18.5" width="45" height="34" rx="4" fill="none" stroke="${f}" stroke-width="7" transform="rotate(2 81 35)"/>
      <rect x="68" y="26" width="7" height="14" rx="3" fill="${f}"/>
      <rect x="80" y="30" width="7" height="16" rx="3" fill="${f}" opacity="0.9"/>
    </g>
    <rect x="28.5" y="30.5" width="42" height="32" rx="4" fill="none" stroke="${f}" stroke-width="7" transform="rotate(-2 49 46)"/>
    <rect x="35" y="38" width="17" height="6" rx="3" fill="${f}"/>
    <rect x="45" y="48" width="18" height="6" rx="3" fill="${f}" opacity="0.9"/>
    <rect x="46" y="66" width="7" height="9" rx="3" fill="${f}"/>
    <rect x="38" y="73" width="23" height="7" rx="3" fill="${f}"/>
    <rect x="80" y="73" width="22" height="5.5" rx="2.5" transform="rotate(1.5 91 75.7)" fill="${f}"/>
    <rect x="82" y="66.5" width="21" height="5.5" rx="2.5" transform="rotate(-2 92 69.2)" fill="${f}" opacity="0.9"/>
    <rect x="79" y="60" width="22" height="5.5" rx="2.5" transform="rotate(2.5 90 62.7)" fill="${f}"/>
    <rect x="19" y="80" width="91" height="7" rx="3" transform="rotate(-0.5 64 83.5)" fill="${f}"/>`;

// --- performing soft: U2 Treppe (eine Stufe je App) ---
const dach = () => `
    <rect x="24" y="76" width="80" height="12" rx="5" fill="#a3266f" transform="rotate(-1 64 82)"/>
    <rect x="40" y="58" width="62" height="12" rx="5" fill="#7c5cf5" transform="rotate(1.5 71 64)"/>
    <rect x="58" y="40" width="44" height="12" rx="5" fill="#14b7a8" transform="rotate(-2 80 46)"/>`;

const kachel = (farbe, inhalt) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="114" fill="${farbe}"/>
  <svg x="112" y="112" width="288" height="288" viewBox="${VB}">${inhalt}
  </svg>
</svg>
`;
const zeichen = (inhalt, vb = VB) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="120" height="120">${inhalt}
</svg>
`;
const wortmarke = (inhalt, wort, zahl, zahlFarbe, breite, vb = VB) => `<svg xmlns="http://www.w3.org/2000/svg" width="${breite}" height="120" viewBox="0 0 ${breite} 120">
  <svg x="6" y="10" width="100" height="100" viewBox="${vb}">${inhalt}
  </svg>
  <text x="122" y="82" font-family="Georgia, 'Iowan Old Style', 'Times New Roman', serif" font-size="60" fill="#123a5e">${wort}${zahl ? ` <tspan fill="${zahlFarbe}">${zahl}</tspan>` : ""}</text>
</svg>
`;

const produkte = [
  { ordner: "papierkram-3000", farbe: "#7c5cf5", kachelZeichen: papierkram("#ffffff"), reinesZeichen: papierkram("#7c5cf5"),
    wm: wortmarke(papierkram("#7c5cf5"), "Papierkram", "3000", "#5b3cc4", 630) },
  { ordner: "dispo-3000", farbe: "#a3266f", kachelZeichen: dispo("#ffffff", "aus-k"), reinesZeichen: dispo("#a3266f", "aus-z"),
    wm: wortmarke(dispo("#a3266f", "aus-w"), "Dispo", "3000", "#a3266f", 460) },
];

function rendern(svgPfad, pngPfad, groesse) {
  const html = path.join(path.dirname(pngPfad), `_r${groesse}.html`);
  fs.writeFileSync(html, `<!DOCTYPE html><html><body style="margin:0;background:transparent"><img src="${path.basename(svgPfad)}" width="${groesse}" height="${groesse}" style="display:block"></body></html>`);
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--default-background-color=00000000",
    `--screenshot=${pngPfad}`, `--window-size=${groesse},${groesse}`, "file:///" + html.replace(/\\/g, "/")], { stdio: "ignore" });
  fs.unlinkSync(html);
}

for (const p of produkte) {
  const dir = path.join(ziel, p.ordner);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "icon.svg"), kachel(p.farbe, p.kachelZeichen));
  fs.writeFileSync(path.join(dir, "mark.svg"), zeichen(p.reinesZeichen));
  fs.writeFileSync(path.join(dir, "wordmark.svg"), p.wm);
  for (const g of [16, 32, 48, 64, 128, 256, 512, 1024]) rendern(path.join(dir, "icon.svg"), path.join(dir, `icon-${g}.png`), g);
  console.log("fertig:", p.ordner);
}

const dachDir = path.join(ziel, "performing-soft");
fs.mkdirSync(dachDir, { recursive: true });
fs.writeFileSync(path.join(dachDir, "mark.svg"), zeichen(dach(), "20 20 88 88"));
fs.writeFileSync(path.join(dachDir, "wordmark.svg"), wortmarke(dach(), "performing soft", "", "", 590, "20 20 88 88"));
for (const g of [16, 32, 48, 180, 512]) rendern(path.join(dachDir, "mark.svg"), path.join(dachDir, `mark-${g}.png`), g);
console.log("fertig: performing-soft");
