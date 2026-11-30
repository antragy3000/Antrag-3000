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
  if (!ids.includes("termine")) $("anfragen").hidden = true;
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
      const leitung = L.leitung(t);
      if (leitung) li.append(el("p", leitung.ich ? "leitung" : "leitung-andere", leitung.text));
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

// ---- Anfragen: Verfügbarkeit melden (W4) -------------------------------------------
//
// Jede Antwort wird sofort auf dem Handy gemerkt (Entwurf) – erst „Antworten
// senden“ schickt sie an den Server. So geht bei schlechter Verbindung nichts
// verloren, und „gesendet“ steht erst da, wenn der Server es bestätigt hat.

let gezeigteAnfragen = ""; // was zuletzt angezeigt wurde (nicht unnötig neu bauen)

function entwurfVon(s, id) {
  return speicherHolen().links[s]?.entwuerfe?.[id]?.karte ?? null;
}
function entwurfMerken(s, id, karte) {
  const sp = speicherHolen();
  if (!sp.links[s]) return;
  if (karte) sp.links[s].entwuerfe[id] = { karte };
  else delete sp.links[s].entwuerfe[id];
  speicherSchreiben(sp);
}

async function antwortSenden(s, a, karte) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), WARTEN_MS);
  try {
    const r = await fetch("antwort", {
      method: "POST",
      headers: { "X-Dispo-Link": s, "Content-Type": "application/json" },
      body: JSON.stringify({ anfrage_id: a.id, antworten: L.antwortListe(a, karte) }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: abbruch.signal,
    });
    let daten = null;
    if (r.status === 200) daten = await r.json().catch(() => null);
    return { status: r.status, daten };
  } catch {
    return { fehler: true };
  } finally {
    clearTimeout(uhr);
  }
}

/** Eigene feste Termine an einem Tag – als kurze Hilfe („schon eingeplant“). */
function termineAm(daten, tag) {
  return (daten.termine ?? []).filter((t) => t.datum === tag).map((t) => `${L.zeitText(t)} ${L.titelText(t)}`);
}

function anfrageKarte(a, daten, link, heute) {
  const s = link.s;
  const server = L.antwortKarte(a, a.antworten);
  let karte = entwurfVon(s, a.id) ?? { ...server };
  let gespeichertAm = a.gespeichert_am;
  const nr = a.id.replace(/[^A-Za-z0-9_-]/g, "");

  const box = el("section", "karte anfrage");
  box.setAttribute("aria-labelledby", `anf-${nr}`);
  const kopf = el("h2", null, "Wann kannst du?");
  kopf.id = `anf-${nr}`;
  box.append(kopf);
  const t = L.anfrageText(a, heute);
  const zeile = el("p", "zeitraum");
  zeile.append(el("b", null, t.zeitraum), document.createTextNode(` · ${t.frist}`));
  box.append(zeile);

  // Nach dem Senden eingeklappt: nur die Kurzfassung und ein Knopf zum Aufklappen.
  const inhalt = el("div", "anfrage-inhalt");
  inhalt.id = `anf-${nr}-inhalt`;
  const kurz = el("p", "kurz");
  const klappKnopf = el("button", "knopf-2");
  klappKnopf.type = "button";
  klappKnopf.setAttribute("aria-controls", inhalt.id);
  let zu = L.eingeklappt(a, karte, server);
  function klappZeigen() {
    const gesendet = L.antwortListe(a, server).length > 0;
    const zeit = L.standText(L.serverZeit(gespeichertAm));
    kurz.textContent = `${zeit ? `Gesendet am ${zeit}` : "Gesendet"}: ${L.kurzfassung(a, server)}`;
    kurz.hidden = !zu;
    inhalt.hidden = zu;
    klappKnopf.hidden = !gesendet;
    klappKnopf.textContent = zu ? "Antworten ansehen oder ändern" : "Einklappen";
    klappKnopf.setAttribute("aria-expanded", String(!zu));
  }
  klappKnopf.addEventListener("click", () => {
    zu = !zu;
    klappZeigen();
  });
  box.append(kurz, klappKnopf, inhalt);

  inhalt.append(
    el(
      "p",
      "klein leise",
      `Tippe je ${a.halbtage ? "Halbtag" : "Tag"} an, ob du kannst. Etwas erklären? Bitte direkt bei ${a.ansprechperson ? a.ansprechperson : "der Disposition"} melden.`,
    ),
  );

  const stand = el("p", "stand");
  const sendeMeldung = el("p", "sende-meldung");
  sendeMeldung.setAttribute("role", "status");
  const sendeKnopf = el("button", "knopf", "Antworten senden");
  sendeKnopf.type = "button";

  function standZeigen() {
    const f = L.fortschritt(a, karte);
    const offen = !L.karteGleich(a, karte, server);
    const zeit = L.standText(L.serverZeit(gespeichertAm));
    stand.textContent =
      `${f.fertig} von ${f.alle} beantwortet · ` +
      (offen ? "Noch nicht gesendet (auf diesem Handy gemerkt)" : zeit ? `Gesendet am ${zeit}` : "Noch nichts gesendet");
    stand.classList.toggle("offen", offen);
    sendeKnopf.disabled = !offen;
  }

  const alleKann = el("button", "knopf-2", `Alle leeren ${a.halbtage ? "Halbtage" : "Tage"}: kann`);
  alleKann.type = "button";
  const knoepfe = el("p", "knoepfe");
  knoepfe.append(alleKann);
  inhalt.append(knoepfe);

  const liste = el("div", "tage");
  const radios = [];
  for (const tag of L.tageVon(a)) {
    const block = el("div", "tag-block");
    const schon = termineAm(daten, tag);
    for (const teil of L.teileVon(a)) {
      const fs = el("fieldset", "tag-antwort");
      const sch = L.antwortSchluessel(tag, teil);
      fs.append(el("legend", null, teil ? `${L.tagKurz(tag)} · ${L.TEIL_TEXT[teil]}` : L.tagKurz(tag)));
      const wahl = el("div", "wahl");
      for (const wert of L.WERTE) {
        const lab = el("label", `wahl-knopf w-${wert}`);
        const r = el("input");
        r.type = "radio";
        r.name = `anf-${nr}-${sch}`;
        r.value = wert;
        r.checked = karte[sch] === wert;
        r.addEventListener("change", () => {
          karte = { ...karte, [sch]: wert };
          entwurfMerken(s, a.id, L.karteGleich(a, karte, server) ? null : karte);
          sendeMeldung.textContent = "";
          standZeigen();
        });
        radios.push({ r, sch, wert });
        lab.append(r, el("span", null, L.WERT_TEXT[wert]));
        wahl.append(lab);
      }
      fs.append(wahl);
      block.append(fs);
    }
    if (schon.length) block.append(el("p", "schon klein", `Schon eingeplant: ${schon.join(" · ")}`));
    liste.append(block);
  }
  inhalt.append(liste);

  alleKann.addEventListener("click", () => {
    karte = L.leereSetzen(a, karte, "kann");
    for (const x of radios) x.r.checked = karte[x.sch] === x.wert;
    entwurfMerken(s, a.id, L.karteGleich(a, karte, server) ? null : karte);
    standZeigen();
  });

  sendeKnopf.addEventListener("click", async () => {
    sendeKnopf.disabled = true;
    sendeMeldung.textContent = "Wird gesendet …";
    const erg = await antwortSenden(s, a, karte);
    const e = L.sendeErgebnis(erg);
    sendeMeldung.textContent = e.text;
    if (e.ok) {
      gespeichertAm = erg.daten?.gespeichert_am ?? "";
      // Gesendeter Stand = neuer Server-Stand; Entwurf weg, Kopie aktualisieren.
      for (const k of Object.keys(server)) delete server[k];
      Object.assign(server, karte);
      entwurfMerken(s, a.id, null);
      const sp = speicherHolen();
      const kopie = sp.links[s]?.kopie;
      const inKopie = kopie && L.anfragenVon(kopie.daten).find((x) => x.id === a.id);
      if (inKopie) {
        inKopie.antworten = L.antwortListe(a, karte);
        inKopie.gespeichert_am = gespeichertAm;
        speicherSchreiben(sp);
      }
      // Erledigt: einklappen. Der Senden-Knopf verschwindet dabei – darum
      // den Fokus auf den Aufklapp-Knopf setzen (sonst wäre er „im Nichts“).
      zu = true;
      klappZeigen();
      klappKnopf.focus();
    } else if (erg.status === 410) {
      // Anfrage gibt es nicht mehr: Entwurf verwerfen, nichts mehr wählbar.
      entwurfMerken(s, a.id, null);
      karte = { ...server };
      for (const x of radios) {
        x.r.checked = karte[x.sch] === x.wert;
        x.r.disabled = true;
      }
      alleKann.disabled = true;
      zu = false;
      klappZeigen();
    }
    standZeigen();
    if (e.neuLaden) {
      sendeKnopf.disabled = true;
      gezeigteAnfragen = ""; // beim Neuladen sicher neu bauen
      setTimeout(() => laden(), 2500);
    }
  });

  const unten = el("div", "senden-zeile");
  unten.append(stand, sendeKnopf);
  inhalt.append(unten);
  box.append(sendeMeldung);
  standZeigen();
  klappZeigen();
  return box;
}

function anfragenZeigen(daten, link, heute) {
  const anfragen = L.anfragenVon(daten);
  const kennung = JSON.stringify([link.s, anfragen, (daten.termine ?? []).map((t) => [t.datum, t.von, t.bis, t.titel])]);
  $("anfragen").hidden = !anfragen.length;
  if (kennung === gezeigteAnfragen) return; // nichts Neues: nicht neu bauen (Fokus bleibt)
  gezeigteAnfragen = kennung;
  fuellen($("anfragen-liste"), ...anfragen.map((a) => anfrageKarte(a, daten, link, heute)));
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
    anfragenZeigen(z.daten, link, heute);
    kalenderZeigen(link.k);
    meldung(`Stand: ${L.standText(new Date().toISOString())}. Dein Link gilt bis ${L.datumKurz(z.daten.gueltig_bis)}.`);
  } else if (z.zustand === "kopie" && wirdAktualisiert) {
    // Gespeicherte Kopie sofort zeigen, während im Hintergrund neu geholt wird.
    zeigeNur("termine");
    termineZeigen(z.daten, heute);
    anfragenZeigen(z.daten, link, heute);
    kalenderZeigen(link.k);
    meldung(`Stand vom ${L.standText(z.geholt_am)} – wird aktualisiert …`);
  } else if (z.zustand === "kopie") {
    zeigeNur("termine", "warnung", "nochmal-zeile");
    termineZeigen(z.daten, heute);
    anfragenZeigen(z.daten, link, heute);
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

  // Link merken (auch Kalender-Schlüssel und Briefkasten) und in der Adresse lassen –
  // so bleibt er beim „Zum Home-Bildschirm“ erhalten.
  const alt = sp.links[link.s];
  sp.links[link.s] = { s: link.s, k: link.k, b: link.b, kopie: alt?.kopie ?? null, entwuerfe: alt?.entwuerfe ?? {} };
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
