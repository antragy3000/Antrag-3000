// Handy-Seite „Meine Termine“ (Dispo 3000, W3) – füllt index.html.
//
// Die Rechenarbeit steckt in logik.js (getestet). Hier: Link aus der Adresse
// lesen, Termine holen, anzeigen, Kopie auf dem Handy merken.
//
// Sicherheit: Alles, was vom Server kommt, wird nur als TEXT eingesetzt
// (textContent) – nie als HTML. So kann ein Termin-Titel keinen Code
// einschleusen. Die Seite lädt nichts von fremden Servern.
import * as L from "./logik.js";

const SPEICHER = "dispo-mitwirken";
const $ = (id) => document.getElementById(id);

function speicherHolen() {
  try {
    return L.speicherLesen(localStorage.getItem(SPEICHER));
  } catch {
    return { links: {} };
  }
}
function speicherSchreiben(sp) {
  try {
    localStorage.setItem(SPEICHER, JSON.stringify(sp));
  } catch {
    // Privater Modus o. Ä.: Seite geht trotzdem, nur ohne Kopie.
  }
}

// Höchstens so lange auf den Server warten (schlechter Empfang hängt sonst
// minutenlang); danach gilt es als „keine Verbindung“.
const WARTEN_MS = 10000;

async function abrufen(s) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), WARTEN_MS);
  try {
    const r = await fetch("daten", { headers: { "X-Dispo-Link": s }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: abbruch.signal });
    let daten = null;
    if (r.status === 200) daten = await r.json().catch(() => null);
    return { status: r.status, daten };
  } catch {
    return { fehler: true };
  } finally {
    clearTimeout(uhr);
  }
}

/** Inhalt eines Elements ersetzen (statt replaceChildren – geht auch auf älteren Handys). */
function fuellen(box, ...kinder) {
  box.textContent = "";
  box.append(...kinder);
}

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text != null) e.textContent = text;
  return e;
}

function zeigeNur(...ids) {
  for (const id of ["laden", "eingeben", "termine", "kalender", "nochmal-zeile", "warnung"]) $(id).hidden = !ids.includes(id);
}

function meldung(text) {
  $("meldung").textContent = text ?? "";
}

function warnung(text) {
  $("warnung").textContent = text;
  $("warnung").hidden = !text;
}

// ---- Termine anzeigen --------------------------------------------------------

function tagListe(gruppen) {
  const box = document.createDocumentFragment();
  for (const g of gruppen) {
    const tag = el("section", "tag");
    tag.append(el("h3", "tag-titel", g.titel));
    const ul = el("ul", "termine");
    for (const t of g.termine) {
      const li = el("li", "termin");
      li.append(el("p", "zeit", L.zeitText(t)));
      li.append(el("p", "was", L.titelText(t)));
      const ort = L.ortText(t.ort);
      if (ort) li.append(el("p", "ort", ort));
      if (String(t.hinweis ?? "").trim()) li.append(el("p", "hinweis", t.hinweis));
      ul.append(li);
    }
    tag.append(ul);
    box.append(tag);
  }
  return box;
}

function termineZeigen(daten, heute) {
  const { kommend, frueher } = L.nachTagen(daten.termine, heute);
  fuellen($("kommend"), kommend.length ? tagListe(kommend) : el("p", "leer", "Gerade keine kommenden festen Termine für dich."));
  fuellen($("frueher"), tagListe(frueher));
  $("frueher-box").hidden = !frueher.length;
  $("unter").textContent = [daten.theater, daten.rufname].filter(Boolean).join(" · ");
  $("ds-theater").textContent = daten.theater ? `„${daten.theater}“` : "deines Theaters";
}

function kalenderZeigen(k) {
  const a = L.kalenderAdressen(location.origin, k);
  $("kalender").hidden = !a;
  $("kopie-box").hidden = true;
  if (!a) return;
  $("webcal").href = a.webcal;
  $("kopieren").onclick = async () => {
    try {
      await navigator.clipboard.writeText(a.https);
      meldung("Kalender-Adresse kopiert.");
    } catch {
      // Zwischenablage gesperrt: Adresse markiert zeigen.
      $("kopie-feld").value = a.https;
      $("kopie-box").hidden = false;
      $("kopie-feld").focus();
      $("kopie-feld").select();
    }
  };
}

// ---- Ablauf ---------------------------------------------------------------------

let aktuell = null; // { s, k }
let zuletzt = 0;

function eingebenZeigen(sp) {
  zeigeNur("eingeben");
  meldung("");
  $("unter").textContent = "";
  const alle = Object.values(sp.links);
  $("auswahl").hidden = !alle.length;
  fuellen(
    $("auswahl-liste"),
    ...alle.map((l) => {
      const li = el("li");
      const d = l.kopie?.daten;
      const b = el("button", "knopf-2", d ? [d.theater, d.rufname].filter(Boolean).join(" · ") : `Gespeicherter Link (${l.s.slice(0, 4)} …)`);
      b.type = "button";
      b.onclick = () => (location.hash = L.fragmentVon(l));
      li.append(b);
      return li;
    }),
  );
}

/** Einen Zustand (aus logik.zustandNach) anzeigen. */
function anzeigen(z, link, wirdAktualisiert = false) {
  const heute = L.heuteLokal();
  if (z.zustand === "aktuell") {
    zeigeNur("termine");
    termineZeigen(z.daten, heute);
    kalenderZeigen(link.k);
    meldung(`Stand: ${L.standText(new Date().toISOString())}. Dein Link gilt bis ${L.datumKurz(z.daten.gueltig_bis)}.`);
  } else if (z.zustand === "kopie" && wirdAktualisiert) {
    // Gespeicherte Kopie sofort zeigen, während im Hintergrund neu geholt wird.
    zeigeNur("termine");
    termineZeigen(z.daten, heute);
    kalenderZeigen(link.k);
    meldung(`Stand vom ${L.standText(z.geholt_am)} – wird aktualisiert …`);
  } else if (z.zustand === "kopie") {
    zeigeNur("termine", "warnung", "nochmal-zeile");
    termineZeigen(z.daten, heute);
    kalenderZeigen(link.k);
    warnung(`Gerade keine Verbindung. Du siehst den Stand vom ${L.standText(z.geholt_am)} – spätere Änderungen fehlen.`);
    meldung("");
  } else if (z.zustand === "leer") {
    zeigeNur("warnung");
    $("unter").textContent = "";
    warnung(
      "Dieser Link zeigt gerade keine Termine. Er ist abgelaufen oder gesperrt, oder dein Theater teilt den Plan gerade nicht. Bitte frag bei der Disposition nach.",
    );
    meldung("");
  } else {
    zeigeNur("warnung", "nochmal-zeile");
    warnung("Keine Verbindung zum Server. Bitte später nochmal versuchen.");
    meldung("");
  }
}

async function laden() {
  try {
    await ladenSchritte();
  } catch {
    // Unerwarteter Fehler: nie ewig „wird geladen“ stehen lassen.
    zeigeNur("warnung", "nochmal-zeile");
    warnung("Die Seite konnte gerade nicht geladen werden. Bitte nochmal versuchen.");
    meldung("");
  }
}

async function ladenSchritte() {
  const sp = speicherHolen();
  const link = L.linkWaehlen(location.hash, sp);
  aktuell = link;
  $("vergessen").hidden = !link;
  if (!link) return eingebenZeigen(sp);

  // Link merken (auch den Kalender-Schlüssel) und in der Adresse lassen –
  // so bleibt er beim „Zum Home-Bildschirm“ erhalten.
  const alt = sp.links[link.s];
  sp.links[link.s] = { s: link.s, k: link.k, kopie: alt?.kopie ?? null };
  speicherSchreiben(sp);
  const frag = L.fragmentVon(link);
  if (location.hash !== frag) history.replaceState(null, "", frag);

  // Erst die gespeicherte Kopie (sofort), dann frisch vom Server.
  const vorher = L.zustandNach({ fehler: true }, sp.links[link.s].kopie);
  if (vorher.zustand === "kopie") anzeigen(vorher, link, true);
  else zeigeNur("laden");

  const erg = await abrufen(link.s);
  if (aktuell !== link) return; // inzwischen anderer Link
  zuletzt = Date.now();
  const z = L.zustandNach(erg, sp.links[link.s].kopie);
  if (z.zustand === "aktuell") sp.links[link.s].kopie = { daten: z.daten, geholt_am: new Date().toISOString() };
  if (!z.kopieBehalten) sp.links[link.s].kopie = null;
  speicherSchreiben(sp);
  anzeigen(z, link);
}

$("eingeben-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const l = L.schluesselAusText($("link-feld").value);
  const f = $("link-fehler");
  if (!l.s) {
    f.textContent = "Das sieht nicht wie ein Dispo-Link aus. Bitte den ganzen Link einfügen (er enthält „#s=“).";
    f.hidden = false;
    $("link-feld").setAttribute("aria-invalid", "true");
    $("link-feld").focus();
    return;
  }
  f.hidden = true;
  $("link-feld").removeAttribute("aria-invalid");
  $("link-feld").value = "";
  location.hash = L.fragmentVon(l);
});

$("vergessen").addEventListener("click", () => {
  if (!aktuell) return;
  if (!confirm("Link und gespeicherte Termine auf diesem Gerät löschen? Öffnen kannst du die Seite danach nur wieder mit dem Link.")) return;
  const sp = speicherHolen();
  delete sp.links[aktuell.s];
  speicherSchreiben(sp);
  aktuell = null;
  history.replaceState(null, "", location.pathname);
  $("datenschutz").open = false;
  laden().then(() => meldung("Link auf diesem Gerät vergessen."));
});

$("nochmal").addEventListener("click", () => laden());
window.addEventListener("hashchange", () => laden());
// Wieder sichtbar (Handy aus der Tasche) und länger als 5 Minuten her: neu holen.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && aktuell && Date.now() - zuletzt > 5 * 60 * 1000) laden();
});

laden();
