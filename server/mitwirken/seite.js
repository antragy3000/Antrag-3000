// Handy-Seite „Meine Termine“ (Dispo 3000, W3; Abendbericht W5) – füllt index.html.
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

// Als App auf den Startbildschirm (W3 Schritt 2): App-Beschreibung nur dort,
// wo sie den Link nicht verliert – nicht auf iPhone/iPad (Begründung in logik.js).
if (L.mitManifest(navigator)) {
  const m = document.createElement("link");
  m.rel = "manifest";
  m.href = "manifest.json";
  document.head.append(m);
}
// Helfer für das Öffnen ohne Netz (sw.js): merkt nur die festen Dateien der
// Seite, nie Termine oder den Link. updateViaCache "none": Eine neue Fassung
// des Helfers kommt sofort an. Kann der Browser das nicht: Seite geht trotzdem.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" }).catch(() => {});
}
const alsApp = () => {
  let medien = false;
  try {
    medien = window.matchMedia("(display-mode: standalone)").matches;
  } catch {
    // ältere Browser: dann eben nur navigator.standalone
  }
  return L.alsAppGeoeffnet(medien, navigator.standalone);
};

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
  if (!ids.includes("termine")) $("anfragen").hidden = $("berichte").hidden = true;
  // Installations-Hinweis nur zu den eigenen Terminen und nicht in der schon installierten App.
  $("als-app").hidden = !ids.includes("termine") || alsApp();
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
  $("kopiert").textContent = "";
  if (!a) return;
  $("webcal").href = a.webcal;
  $("kopie-feld").value = a.https;
  // In der installierten App die Adresse immer offen zeigen: Dort öffnet
  // „Kalender abonnieren“ nicht auf jedem Handy den Kalender, und Kopieren
  // muss auch von Hand gehen (Nutzerwunsch 05.12.2026).
  const app = alsApp();
  $("kopie-box").hidden = !app;
  // Installierte App: Dort reicht das Handy die Kalender-Adresse nicht an den
  // Kalender weiter (Handy-Test Android 05.12.2026: webcal, neues Fenster und
  // Chromes Intent-Adresse – nichts davon ging). Darum dort kein „Kalender abonnieren“, sondern
  // der Hinweis „einmal im Browser abonnieren oder Adresse kopieren“ (#abo-app).
  $("webcal").hidden = app;
  $("abo-app").hidden = !app;
  $("abo-browser").hidden = app;
  $("kopieren").onclick = async () => {
    try {
      await navigator.clipboard.writeText(a.https);
      $("kopiert").textContent = "Kalender-Adresse kopiert – jetzt im Kalender einfügen.";
    } catch {
      // Zwischenablage gesperrt: Adresse markiert zeigen.
      $("kopie-box").hidden = false;
      $("kopie-feld").focus();
      $("kopie-feld").select();
      $("kopiert").textContent = "Automatisch kopieren ging nicht – die Adresse ist markiert: gedrückt halten und „Kopieren“ wählen.";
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

// ---- Abendbericht (W5) -------------------------------------------------------------
//
// Nur für Abende, die DU leitest. Jede Eingabe wird sofort auf dem Handy
// gemerkt (Entwurf). „Senden“ verschließt den Bericht HIER (briefkasten.js,
// erst dann geladen) und wirft nur Zeichensalat ein. Die Kopie bleibt, bis
// Dispo den Bericht abgeholt hat – dann löscht das Handy sie.

let gezeigteBerichte = "";

function berichtEintrag(s, id) {
  return speicherHolen().links[s]?.berichte?.[id] ?? null;
}
function berichtMerken(s, id, eintrag) {
  const sp = speicherHolen();
  if (!sp.links[s]) return;
  const e = L.berichtEintragLesen(eintrag);
  if (e) sp.links[s].berichte[id] = e;
  else delete sp.links[s].berichte[id];
  speicherSchreiben(sp);
}

async function sha256Hex(text) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verschließen und einwerfen. -> { status, daten } | { fehler: true } | { verschluesseln: true } */
async function berichtEinwerfen(link, t, wert) {
  let verschlossen;
  try {
    const B = await import("./briefkasten.js");
    const bindung = B.bindungText(t.id, await sha256Hex(link.s));
    verschlossen = await B.verschliessen(link.b, L.berichtInhalt(t.id, wert, new Date().toISOString()), bindung);
  } catch {
    return { verschluesseln: true };
  }
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), WARTEN_MS);
  try {
    const r = await fetch("bericht", {
      method: "POST",
      headers: { "X-Dispo-Link": link.s, "Content-Type": "application/json" },
      body: JSON.stringify({ termin_id: t.id, enc: verschlossen.enc, text: verschlossen.text }),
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

const FELD_TEXT = { einlass: "Einlass", beginn: "Beginn", pause_von: "Pause von", pause_bis: "Pause bis", ende: "Ende", zuschauer: "Zuschauer:innen", rollstuhl: "davon im Rollstuhl" };

function berichtKarte(t, link, heute, server) {
  const s = link.s;
  const nr = t.id.replace(/[^A-Za-z0-9_-]/g, "");
  const offen = L.berichtOffen(t, heute);
  let eintrag = berichtEintrag(s, t.id);
  // Formular: Entwurf, sonst die gesendete Kopie, sonst leer mit Zeiten aus dem Plan.
  let felder = eintrag?.felder ?? eintrag?.gesendet?.felder ?? L.berichtLeer(t);

  const box = el("section", "karte bericht");
  box.setAttribute("aria-labelledby", `ber-${nr}`);
  const kopf = el("h2", null, "Abendbericht");
  kopf.id = `ber-${nr}`;
  box.append(kopf);
  box.append(el("p", "zeitraum", `${L.tagKurz(t.datum)}${t.datum.slice(0, 4)} · ${L.titelText(t)} · ${L.zeitText(t)}`));

  const stand = el("p", "stand");
  stand.setAttribute("role", "status");
  const klappKnopf = el("button", "knopf-2");
  klappKnopf.type = "button";
  const inhalt = el("div", "bericht-inhalt");
  inhalt.id = `ber-${nr}-inhalt`;
  klappKnopf.setAttribute("aria-controls", inhalt.id);
  box.append(stand, klappKnopf, inhalt);

  inhalt.append(
    el("p", "klein leise", "Wird verschlüsselt gesendet: Lesen kann ihn nur der Planungsrechner deines Theaters – der Server nicht."),
  );
  if (!link.b && offen) {
    inhalt.append(el("p", "warnung", "Dein Link ist zu alt für Abendberichte. Bitte lass ihn dir von der Disposition nochmal schicken – erst der neu kopierte Link enthält den Briefkasten. Deine Eingaben bleiben so lange auf diesem Handy."));
  }

  // Felder
  const eingaben = {};
  const fehlerText = {};
  const raster = el("div", "bericht-raster");
  for (const k of ["einlass", "beginn", "pause_von", "pause_bis", "ende", "zuschauer", "rollstuhl"]) {
    const feld = el("div", "feld");
    const id = `ber-${nr}-${k}`;
    const lab = el("label", null, FELD_TEXT[k]);
    lab.htmlFor = id;
    const inp = el("input");
    inp.id = id;
    if (k === "zuschauer" || k === "rollstuhl") {
      inp.type = "text";
      inp.inputMode = "numeric";
      inp.autocomplete = "off";
    } else inp.type = "time";
    inp.value = felder[k] ?? "";
    const fe = el("p", "fehlertext");
    fe.id = `${id}-fehler`;
    fe.hidden = true;
    inp.setAttribute("aria-describedby", fe.id);
    feld.append(lab, inp, fe);
    raster.append(feld);
    eingaben[k] = inp;
    fehlerText[k] = fe;
  }
  inhalt.append(raster);

  const keineZeile = el("div", "haken");
  const keine = el("input");
  keine.type = "checkbox";
  keine.id = `ber-${nr}-keine`;
  keine.checked = felder.keine_vorkommnisse === true;
  const keineLab = el("label", null, "Keine besonderen Vorkommnisse");
  keineLab.htmlFor = keine.id;
  keineZeile.append(keine, keineLab);
  inhalt.append(keineZeile);

  const vkFeld = el("div", "feld");
  const vkId = `ber-${nr}-vorkommnisse`;
  const vkLab = el("label", null, "Vorkommnisse");
  vkLab.htmlFor = vkId;
  const vk = el("textarea");
  vk.id = vkId;
  vk.rows = 5;
  vk.maxLength = L.VORKOMMNISSE_MAX;
  vk.value = felder.vorkommnisse ?? "";
  const vkHilfe = el("p", "klein leise", "Was war besonders? Technik, Publikum, Unfälle, Verspätungen … Bitte keine Gesundheitsdaten oder Gründe, warum jemand fehlte.");
  vkHilfe.id = `${vkId}-hilfe`;
  const vkFehler = el("p", "fehlertext");
  vkFehler.id = `${vkId}-fehler`;
  vkFehler.hidden = true;
  vk.setAttribute("aria-describedby", `${vkHilfe.id} ${vkFehler.id}`);
  vkFeld.append(vkLab, vkHilfe, vk, vkFehler);
  inhalt.append(vkFeld);
  eingaben.vorkommnisse = vk;
  fehlerText.vorkommnisse = vkFehler;

  const sendeKnopf = el("button", "knopf", "Bericht senden");
  sendeKnopf.type = "button";
  const sendeMeldung = el("p", "sende-meldung");
  sendeMeldung.setAttribute("role", "status");
  const unten = el("div", "senden-zeile");
  unten.append(el("p", "stand", offen ? `Senden und korrigieren bis ${L.datumKurz(L.tagPlus(t.datum, L.BERICHT_TAGE))}.` : "Die Frist für diesen Abend ist vorbei."), sendeKnopf);
  inhalt.append(unten);
  box.append(sendeMeldung);

  function lesen() {
    const f = {};
    for (const [k, inp] of Object.entries(eingaben)) f[k] = inp.value;
    f.keine_vorkommnisse = keine.checked;
    return L.felderLesen(f);
  }
  function fehlerZeigen(fehler) {
    for (const [k, fe] of Object.entries(fehlerText)) {
      fe.textContent = fehler[k] ?? "";
      fe.hidden = !fehler[k];
      if (fehler[k]) eingaben[k].setAttribute("aria-invalid", "true");
      else eingaben[k].removeAttribute("aria-invalid");
    }
  }

  // Eingeklappt, solange nichts Ungesendetes wartet (neu, gesendet, abgeholt).
  let zu = L.berichtZustand(eintrag, server).zustand !== "entwurf";
  const ZU_TEXT = { neu: "Abendbericht schreiben", entwurf: "Entwurf weiterschreiben", gesendet: "Bericht ansehen oder korrigieren", abgeholt: "Korrektur schreiben", fremd: "Neuen Bericht schreiben" };
  function zeigen() {
    const z = L.berichtZustand(eintrag, server);
    stand.textContent = z.text;
    stand.hidden = !z.text;
    stand.classList.toggle("offen", z.zustand === "entwurf");
    klappKnopf.textContent = zu ? ZU_TEXT[z.zustand] : "Einklappen";
    klappKnopf.setAttribute("aria-expanded", String(!zu));
    // Frist vorbei und nichts zu sehen: kein Knopf.
    klappKnopf.hidden = zu && !offen && (z.zustand === "neu" || z.zustand === "abgeholt");
    inhalt.hidden = zu;
    for (const inp of Object.values(eingaben)) inp.readOnly = !offen;
    keine.disabled = !offen;
    vk.disabled = keine.checked;
    sendeKnopf.disabled = !offen || !link.b || z.zustand === "gesendet" || z.zustand === "abgeholt";
  }

  function geaendert() {
    const f = lesen();
    const basis = eintrag?.gesendet?.felder ?? null;
    eintrag = { ...(eintrag ?? {}), felder: basis && L.felderGleich(f, basis) ? null : f };
    berichtMerken(s, t.id, eintrag);
    sendeMeldung.textContent = "";
    zeigen();
  }
  for (const inp of Object.values(eingaben)) inp.addEventListener("input", geaendert);
  keine.addEventListener("change", () => {
    geaendert();
    if (!keine.checked) vk.focus();
  });

  klappKnopf.addEventListener("click", () => {
    zu = !zu;
    // Korrektur nach dem Abholen: Das Formular beginnt leer (die Kopie ist gelöscht).
    zeigen();
    if (!zu) eingaben.einlass.focus();
  });

  sendeKnopf.addEventListener("click", async () => {
    const f = lesen();
    const { fehler, wert } = L.berichtPruefen(f);
    fehlerZeigen(fehler);
    const erstes = Object.keys(eingaben).find((k) => fehler[k]);
    if (erstes) {
      sendeMeldung.textContent = "Bitte die markierten Felder prüfen.";
      eingaben[erstes].focus();
      return;
    }
    sendeKnopf.disabled = true;
    sendeMeldung.textContent = "Wird verschlüsselt und gesendet …";
    const erg = await berichtEinwerfen(link, t, wert);
    if (erg.verschluesseln) {
      sendeMeldung.textContent = "Dieses Handy konnte den Bericht nicht verschlüsseln (Browser zu alt?). Nichts wurde gesendet – dein Bericht bleibt auf diesem Handy.";
      zeigen();
      return;
    }
    const e = L.berichtSendeErgebnis(erg);
    sendeMeldung.textContent = e.text;
    if (e.ok) {
      eintrag = { felder: null, gesendet: { felder: f, fassung: erg.daten?.fassung ?? 1, eingegangen_am: erg.daten?.eingegangen_am ?? "" }, abgeholt_fassung: 0 };
      berichtMerken(s, t.id, eintrag);
      server = null; // gilt bis zum nächsten Laden als „liegt im Briefkasten“
      zu = true;
      zeigen();
      klappKnopf.focus();
      return;
    }
    zeigen();
    if (e.neuLaden) {
      gezeigteBerichte = "";
      setTimeout(() => laden(), 2500);
    }
  });

  zeigen();
  return box;
}

function berichteZeigen(daten, link, heute) {
  const sp = speicherHolen();
  const l = sp.links[link.s];
  // Abgleich: Was Dispo abgeholt hat, braucht keine Kopie mehr auf dem Handy.
  const server = new Map(L.berichteVon(daten).map((b) => [b.termin_id, b]));
  if (l) {
    let geaendert = false;
    for (const [id, e] of Object.entries(l.berichte)) {
      const neu = L.berichtAbgleichen(e, server.get(id));
      if (neu !== e) {
        l.berichte[id] = neu;
        geaendert = true;
      }
    }
    const a = L.berichteAufraeumen(l.berichte, daten, heute);
    if (a.geaendert) {
      l.berichte = a.eintraege;
      geaendert = true;
    }
    if (geaendert) speicherSchreiben(sp);
  }
  const abende = L.berichtAbende(daten, l?.berichte ?? {}, heute);
  const kennung = JSON.stringify([link.s, link.b, heute, abende.map((t) => [t.id, t.datum, t.von, t.bis, t.titel, t.produktion]), [...server.values()]]);
  $("berichte").hidden = !abende.length;
  if (kennung === gezeigteBerichte) return; // nichts Neues: nicht neu bauen (Eingaben und Fokus bleiben)
  gezeigteBerichte = kennung;
  fuellen($("berichte-liste"), ...abende.map((t) => berichtKarte(t, link, heute, server.get(t.id) ?? null)));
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
      const name = d ? [d.theater, d.rufname].filter(Boolean).join(" · ") : `Gespeicherter Link (${l.s.slice(0, 4)} …)`;
      const b = el("button", "knopf-2 oeffnen", name);
      b.type = "button";
      b.onclick = () => (location.hash = L.fragmentVon(l));
      // Entfernen direkt hier, ohne den Link erst zu öffnen (Handy-Test 05.12.2026).
      const weg = el("button", "knopf-2 entfernen", "Entfernen");
      weg.type = "button";
      weg.setAttribute("aria-label", `„${name}“ von diesem Handy entfernen`);
      weg.onclick = () => linkVergessen(l.s);
      li.append(b, weg);
      return li;
    }),
  );
}

/** Einen Link samt Kopie, Entwürfen und Berichten von diesem Gerät löschen (nach Rückfrage). */
function linkVergessen(s) {
  // Auf dem iPhone steckt der Link auch im App-Symbol (Entscheidung 1A) – das kann die Seite nicht selbst löschen.
  const symbol = L.istApple(navigator) ? " Hast du die Seite als App auf dem Home-Bildschirm: bitte auch das Symbol „Dispo“ löschen – es enthält deinen Link." : "";
  if (!confirm(`Link und gespeicherte Termine auf diesem Gerät löschen – auch noch nicht gesendete Antworten und Berichte? Öffnen kannst du die Seite danach nur wieder mit dem Link.${symbol}`)) return;
  const sp = speicherHolen();
  delete sp.links[s];
  speicherSchreiben(sp);
  if (aktuell?.s === s) aktuell = null;
  history.replaceState(null, "", location.pathname);
  $("datenschutz").open = false;
  laden().then(() => meldung("Link auf diesem Gerät vergessen."));
}

/** Einen Zustand (aus logik.zustandNach) anzeigen. */
function anzeigen(z, link, wirdAktualisiert = false) {
  const heute = L.heuteLokal();
  if (z.zustand === "aktuell") {
    zeigeNur("termine");
    termineZeigen(z.daten, heute);
    anfragenZeigen(z.daten, link, heute);
    berichteZeigen(z.daten, link, heute);
    kalenderZeigen(link.k);
    meldung(`Stand: ${L.standText(new Date().toISOString())}. Dein Link gilt bis ${L.datumKurz(z.daten.gueltig_bis)}.`);
  } else if (z.zustand === "kopie" && wirdAktualisiert) {
    // Gespeicherte Kopie sofort zeigen, während im Hintergrund neu geholt wird.
    zeigeNur("termine");
    termineZeigen(z.daten, heute);
    anfragenZeigen(z.daten, link, heute);
    berichteZeigen(z.daten, link, heute);
    kalenderZeigen(link.k);
    meldung(`Stand vom ${L.standText(z.geholt_am)} – wird aktualisiert …`);
  } else if (z.zustand === "kopie") {
    zeigeNur("termine", "warnung", "nochmal-zeile");
    termineZeigen(z.daten, heute);
    anfragenZeigen(z.daten, link, heute);
    berichteZeigen(z.daten, link, heute);
    kalenderZeigen(link.k);
    warnung(`Gerade keine Verbindung. Du siehst den Stand vom ${L.standText(z.geholt_am)} – spätere Änderungen fehlen.`);
    meldung("");
  } else if (z.zustand === "zu-alt") {
    zeigeNur("warnung", "nochmal-zeile");
    $("unter").textContent = "";
    warnung(
      `Gerade keine Verbindung. Der gespeicherte Stand vom ${L.standText(z.geholt_am)} ist zu alt, um ihn noch zu zeigen (älter als ${L.KOPIE_TAGE} Tage, oder dein Link ist abgelaufen). Bitte mit Netz nochmal öffnen.`,
    );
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
  sp.links[link.s] = { s: link.s, k: link.k, b: link.b, kopie: alt?.kopie ?? null, entwuerfe: alt?.entwuerfe ?? {}, berichte: alt?.berichte ?? {} };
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
  if (aktuell) linkVergessen(aktuell.s);
});

$("nochmal").addEventListener("click", () => laden());
// Kalender-Adresse: Antippen markiert sie ganz (dann nur noch „Kopieren“ wählen).
$("kopie-feld").addEventListener("focus", (e) => e.target.select());
window.addEventListener("hashchange", () => laden());
// Wieder sichtbar (Handy aus der Tasche) und länger als 5 Minuten her: neu holen.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && aktuell && Date.now() - zuletzt > 5 * 60 * 1000) laden();
});

laden();
