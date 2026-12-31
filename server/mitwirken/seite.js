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
    return { ...L.ausAntwort(r), daten };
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
  if (!ids.includes("termine")) $("anfragen").hidden = $("berichte").hidden = $("vorschlaege").hidden = true;
  if (!ids.includes("termine")) raeumeVerstecken();
  // Installations-Hinweis nur zu den eigenen Terminen und nicht in der schon installierten App.
  $("als-app").hidden = !ids.includes("termine") || alsApp();
  // Meldungen: zeigt pushZeigen nur bei frischem Stand vom Server (Schalten braucht Netz).
  if (!ids.includes("termine")) pushVerstecken();
}

/** Zeile oben, vom Vorleseprogramm höflich angesagt. kasten = deutlicher, aber keine Warnung (kurze Wartung). */
function meldung(text, kasten = false) {
  $("meldung").classList.toggle("kasten", kasten);
  $("meldung").textContent = text ?? "";
}

function warnung(text) {
  $("warnung").textContent = text;
  $("warnung").hidden = !text;
}

/** Keine frischen Daten: als Warnung – oder, bei einer kurzen Wartung, als ruhiger Hinweis. */
function stoerung(text, wartungText) {
  warnung(wartungText ? "" : text);
  meldung(wartungText, !!wartungText);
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
      li.append(el("p", "zeit", L.eigeneZeitText(t)));
      const anwesend = L.anwesenheit(t);
      if (anwesend) li.append(el("p", "anwesend", anwesend.text));
      if (anwesend?.gesamt) li.append(el("p", "gesamt", anwesend.gesamt));
      li.append(el("p", "was", L.titelText(t)));
      const leitung = L.leitung(t);
      if (leitung) li.append(el("p", leitung.ich ? "leitung" : "leitung-andere", leitung.text));
      const ort = L.ortText(t.ort);
      if (ort) li.append(el("p", "ort", ort));
      if (String(t.hinweis ?? "").trim()) li.append(el("p", "hinweis", t.hinweis));
      const bloecke = L.ablaufVon(t)?.bloecke ?? [];
      if (bloecke.length) li.append(ablaufListe(bloecke));
      ul.append(li);
    }
    tag.append(ul);
    box.append(tag);
  }
  return box;
}

/** Die eigenen Blöcke einer Probe (PP9) – nur, was der Server dieser Person schickt. */
function ablaufListe(bloecke) {
  const ol = el("ol", "ablauf");
  ol.setAttribute("aria-label", "Dein Ablauf");
  ol.setAttribute("role", "list"); // ohne Punkte davor sagt VoiceOver sonst keine Liste an
  for (const b of bloecke) {
    const li = el("li", b.pause ? "pause" : null);
    const was = el("span", "ablauf-was", b.was);
    if (b.hinweis) was.append(el("span", "ablauf-hinweis", b.hinweis));
    // Leerzeichen: sonst liest das Vorleseprogramm Zeit und Text als ein Wort.
    li.append(el("span", "ablauf-zeit", b.zeit), " ", was);
    ol.append(li);
  }
  return ol;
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
    return { ...L.ausAntwort(r), daten };
  } catch {
    return { fehler: true };
  } finally {
    clearTimeout(uhr);
  }
}

/** Eigene feste Termine an einem Tag – als kurze Hilfe („schon eingeplant“). */
function termineAm(daten, tag) {
  return (daten.termine ?? []).filter((t) => t.datum === tag).map((t) => `${L.eigeneZeitText(t)} ${L.titelText(t)}`);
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

  // Beantwortet: Die ganze Karte steht unten unter „Beantwortete Anfragen“
  // (zugeklappt wie „Frühere Termine“, Nutzerwunsch 05.12.2026). Oben eine
  // Kurzfassung des Gesendeten.
  const inhalt = el("div", "anfrage-inhalt");
  const kurz = el("p", "kurz");
  function klappZeigen() {
    const gesendet = L.antwortListe(a, server).length > 0;
    const zeit = L.standText(L.serverZeit(gespeichertAm));
    kurz.textContent = `${zeit ? `Gesendet am ${zeit}` : "Gesendet"}: ${L.kurzfassung(a, server)}`;
    kurz.hidden = !gesendet;
  }
  box.append(kurz, inhalt);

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
      // Erledigt: wandert nach unten unter „Beantwortete Anfragen“ (zugeklappt).
      // Fokus auf die Überschrift des Bereichs – der Senden-Knopf ist dann weg.
      a.antworten = L.antwortListe(a, karte);
      a.gespeichert_am = gespeichertAm;
      anfragenBauen("anfragen-erledigt-titel", `${e.text} Die Anfrage ${L.anfrageText(a, heute).zeitraum} steht jetzt unter „Beantwortete Anfragen“.`);
      return;
    } else if (erg.status === 410) {
      // Anfrage gibt es nicht mehr: Entwurf verwerfen, nichts mehr wählbar.
      entwurfMerken(s, a.id, null);
      karte = { ...server };
      for (const x of radios) {
        x.r.checked = karte[x.sch] === x.wert;
        x.r.disabled = true;
      }
      alleKann.disabled = true;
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

const anfragenKennung = (s, anfragen, daten) => JSON.stringify([s, anfragen, (daten.termine ?? []).map((t) => [t.datum, L.eigeneZeitText(t), t.titel])]);
let anStand = null; // { daten, link, heute, anfragen } – zum Umsortieren nach dem Senden

/** Offene oben, beantwortete unten (zugeklappt). Danach Fokus und Meldung. */
function anfragenBauen(fokusId, meldungText) {
  if (!anStand) return;
  const { daten, link, heute, anfragen } = anStand;
  const { offen, erledigt } = L.anfragenTeilen(anfragen, speicherHolen().links[link.s]?.entwuerfe ?? {});
  $("anfragen").hidden = !offen.length;
  fuellen($("anfragen-liste"), ...offen.map((a) => anfrageKarte(a, daten, link, heute)));
  fuellen($("anfragen-erledigt"), ...erledigt.map((a) => anfrageKarte(a, daten, link, heute)));
  $("anfragen-erledigt-box").hidden = !erledigt.length;
  $("anfragen-erledigt-titel").textContent = `Beantwortete Anfragen (${erledigt.length})`;
  $("erledigt-meldung").textContent = meldungText ?? "";
  gezeigteAnfragen = anfragenKennung(link.s, anfragen, daten);
  if (fokusId) document.getElementById(fokusId)?.focus();
}

function anfragenZeigen(daten, link, heute) {
  const anfragen = L.anfragenVon(daten);
  if (anfragenKennung(link.s, anfragen, daten) === gezeigteAnfragen) return; // nichts Neues: nicht neu bauen (Fokus bleibt)
  anStand = { daten, link, heute, anfragen };
  anfragenBauen(null, "");
}

// ---- Terminvorschläge: zu- oder absagen ----------------------------------------------
//
// Ein Tipp auf „Ich komme“ / „Ich kann nicht“ wird sofort auf dem Handy
// gemerkt und gleich gesendet. Klappt das Senden nicht (kein Netz), bleibt die
// Antwort gemerkt und „Jetzt senden“ erscheint. Knöpfe statt Radio-Knöpfen:
// Mit den Pfeiltasten durch Radio-Knöpfe zu wandern würde jedes Mal senden.

let gezeigteVorschlaege = "";

function zusageEntwurf(s, id) {
  return speicherHolen().links[s]?.zusagen?.[id] ?? null;
}
function zusageMerken(s, id, e) {
  const sp = speicherHolen();
  if (!sp.links[s]) return;
  if (e) sp.links[s].zusagen[id] = e;
  else delete sp.links[s].zusagen[id];
  speicherSchreiben(sp);
}

async function zusageSenden(s, v, wert) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), WARTEN_MS);
  try {
    const r = await fetch("zusage", {
      method: "POST",
      headers: { "X-Dispo-Link": s, "Content-Type": "application/json" },
      body: JSON.stringify({ vorschlag_id: v.id, fassung: v.fassung, wert }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: abbruch.signal,
    });
    let daten = null;
    if (r.status === 200) daten = await r.json().catch(() => null);
    return { ...L.ausAntwort(r), daten };
  } catch {
    return { fehler: true };
  } finally {
    clearTimeout(uhr);
  }
}

const vorschlaegeKennung = (s, liste) => JSON.stringify([s, liste]);
// Was gerade gezeigt wird – zum Umsortieren nach dem Senden (ohne Neuladen).
let vsStand = null; // { link, heute, liste }

/** Beantwortete Karte: Fokus und Meldung nach dem Umsortieren. */
function vorschlaegeBauen(fokusId, meldungText) {
  if (!vsStand) return;
  const { link, heute, liste } = vsStand;
  const { offen, erledigt } = L.vorschlaegeTeilen(liste, speicherHolen().links[link.s]?.zusagen ?? {});
  $("vorschlaege").hidden = !offen.length;
  fuellen($("vorschlaege-liste"), ...offen.map((v) => vorschlagKarte(v, link, heute)));
  fuellen($("vorschlaege-erledigt"), ...erledigt.map((v) => vorschlagKarte(v, link, heute)));
  $("vorschlaege-erledigt-box").hidden = !erledigt.length;
  $("vorschlaege-erledigt-titel").textContent = `Beantwortete Terminvorschläge (${erledigt.length})`;
  $("erledigt-meldung").textContent = meldungText ?? "";
  gezeigteVorschlaege = vorschlaegeKennung(link.s, liste);
  if (fokusId) document.getElementById(fokusId)?.focus();
}

function vorschlagKarte(v, link, heute) {
  const s = link.s;
  const nr = v.id.replace(/[^A-Za-z0-9_-]/g, "");

  const box = el("section", "karte vorschlag");
  box.setAttribute("aria-labelledby", `vor-${nr}`);
  const kopf = el("h2", null, "Terminvorschlag");
  kopf.id = `vor-${nr}`;
  box.append(kopf);
  const wann = el("p", "zeitraum");
  wann.append(el("b", null, `${L.tagKurz(v.datum)}${v.datum.slice(0, 4)} · ${L.zeitText(v)}`));
  box.append(wann, el("p", "was", L.titelText(v)));
  const ort = L.ortText(v.ort);
  if (ort) box.append(el("p", "ort", ort));
  if (String(v.hinweis ?? "").trim()) box.append(el("p", "hinweis", v.hinweis));
  const wer = String(v.ansprechperson ?? "").trim();
  box.append(el("p", "klein leise", `Noch nicht fest. ${L.vorschlagFristText(v, heute)} Fragen? Bitte direkt bei ${wer || "der Disposition"} melden.`));

  const stand = el("p", "stand");
  const gruppe = el("div", "zusage-wahl");
  gruppe.setAttribute("role", "group");
  gruppe.setAttribute("aria-label", "Deine Antwort");
  const knoepfe = {};
  for (const wert of L.ZUSAGE_WERTE) {
    const k = el("button", `zusage-knopf z-${wert}`, L.ZUSAGE_TEXT[wert]);
    k.type = "button";
    k.id = `vor-${nr}-${wert}`;
    k.addEventListener("click", () => waehlen(wert));
    knoepfe[wert] = k;
    gruppe.append(k);
  }
  const jetztSenden = el("button", "knopf", "Jetzt senden");
  jetztSenden.type = "button";
  const zuruecknehmen = el("button", "knopf-2", "Antwort zurücknehmen");
  zuruecknehmen.type = "button";
  const zeile = el("p", "knoepfe");
  zeile.append(jetztSenden, zuruecknehmen);
  const sendeMeldung = el("p", "sende-meldung");
  sendeMeldung.setAttribute("role", "status");
  box.append(stand, gruppe, zeile, sendeMeldung);

  let laeuft = false;
  function zeigen() {
    const z = L.zusageZustand(v, zusageEntwurf(s, v.id));
    stand.textContent = z.text;
    stand.classList.toggle("offen", z.zustand === "offen" || z.zustand === "geaendert");
    for (const [wert, k] of Object.entries(knoepfe)) k.setAttribute("aria-pressed", String(z.gewaehlt === wert));
    jetztSenden.hidden = z.zustand !== "offen";
    zuruecknehmen.hidden = z.zustand !== "gesendet";
    zeile.hidden = jetztSenden.hidden && zuruecknehmen.hidden;
    box.setAttribute("aria-busy", String(laeuft));
  }

  async function senden(wert, fokusDanach) {
    if (laeuft) return;
    laeuft = true;
    sendeMeldung.textContent = "Wird gesendet …";
    zeigen();
    const erg = await zusageSenden(s, v, wert);
    laeuft = false;
    const e = L.zusageSendeErgebnis(erg, wert);
    if (e.ok) {
      // Gesendet = neuer Server-Stand; Entwurf weg, Kopie auf dem Handy nachziehen.
      v.antwort = wert;
      v.frueher = "";
      v.gespeichert_am = erg.daten?.gespeichert_am ?? "";
      zusageMerken(s, v.id, null);
      const sp = speicherHolen();
      const inKopie = L.vorschlaegeVon(sp.links[s]?.kopie?.daten).find((x) => x.id === v.id);
      if (inKopie) {
        Object.assign(inKopie, { antwort: v.antwort, frueher: "", gespeichert_am: v.gespeichert_am });
        speicherSchreiben(sp);
      }
      // Beantwortet: wandert nach unten in „Beantwortete Terminvorschläge“
      // (zugeklappt). Zurückgenommen: wieder nach oben zu den offenen.
      // Fokus auf die Überschrift des Bereichs bzw. auf „Ich komme“ – nie „im Nichts“.
      const was = `${L.tagKurz(v.datum)} ${L.titelText(v)}`;
      if (wert) vorschlaegeBauen("vorschlaege-erledigt-titel", `${e.text} „${L.ZUSAGE_TEXT[wert]}“ für ${was} – steht jetzt unter „Beantwortete Terminvorschläge“.`);
      else vorschlaegeBauen(`vor-${nr}-komme`, `${e.text} ${was} steht wieder bei den offenen Vorschlägen.`);
      return;
    }
    sendeMeldung.textContent = e.text;
    if (e.verworfen) zusageMerken(s, v.id, null);
    zeigen();
    // Der gedrückte Knopf kann verschwunden sein (Jetzt senden) – Fokus auf die Wahl.
    if (fokusDanach && fokusDanach.hidden) (knoepfe[v.antwort] ?? knoepfe.komme).focus();
    if (e.neuLaden) {
      gezeigteVorschlaege = "";
      setTimeout(() => laden(), 2500);
    }
  }

  function waehlen(wert) {
    if (laeuft) return;
    const z = L.zusageZustand(v, zusageEntwurf(s, v.id));
    if (z.zustand === "gesendet" && z.gewaehlt === wert) {
      sendeMeldung.textContent = "Diese Antwort ist schon gesendet.";
      return;
    }
    zusageMerken(s, v.id, wert === (v.antwort ?? "") ? null : { wert, fassung: v.fassung });
    if (wert === (v.antwort ?? "")) {
      sendeMeldung.textContent = "";
      zeigen();
      return;
    }
    senden(wert, null);
  }

  jetztSenden.addEventListener("click", () => {
    const e = zusageEntwurf(s, v.id);
    if (L.zusageEntwurfGilt(v, e)) senden(e.wert, jetztSenden);
  });
  zuruecknehmen.addEventListener("click", () => {
    if (laeuft) return;
    zusageMerken(s, v.id, { wert: "", fassung: v.fassung });
    senden("", zuruecknehmen);
  });

  zeigen();
  return box;
}

function vorschlaegeZeigen(daten, link, heute, frisch) {
  const liste = L.vorschlaegeVon(daten);
  // Nur mit frischen Daten aufräumen: Eine alte Kopie kennt neue Vorschläge vielleicht nicht.
  if (frisch) {
    const sp = speicherHolen();
    const l = sp.links[link.s];
    const a = l ? L.zusagenAufraeumen(l.zusagen, liste) : null;
    if (a?.geaendert) {
      l.zusagen = a.eintraege;
      speicherSchreiben(sp);
    }
  }
  if (vorschlaegeKennung(link.s, liste) === gezeigteVorschlaege) return; // nichts Neues: nicht neu bauen (Fokus bleibt)
  vsStand = { link, heute, liste };
  vorschlaegeBauen(null, "");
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
    return { ...L.ausAntwort(r), daten };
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

// ---- Räume: eigene Buchungen, buchen, absagen (R3) ------------------------------------
//
// Die Belegung (mit Rufnamen anderer) steht NUR in raumStand und auf dem
// Bildschirm – nie im Handy-Speicher. Sie verschwindet beim Wechsel des Links,
// ohne Netz und sobald die Termine nicht mehr gezeigt werden. Geholt wird sie
// erst, wenn jemand „Raum buchen“ aufklappt.
// Anders als eine Antwort auf eine Anfrage wird eine Buchung nie „für später“
// gemerkt: Stunden später wäre sie eine böse Überraschung.

// Bei schlechtem Empfang kann der Helfer (sw.js) noch die alte index.html
// liefern, zusammen mit diesem neuen Programm: Dann gibt es die Karte nicht,
// und die Termine müssen trotzdem erscheinen.
const raeumeDa = !!$("raeume");
let raeumeS = ""; // Schlüssel des Links, dessen Karte gerade gezeigt wird
let raumStand = null; // { s, r } – die zuletzt geholte Belegung
let raumAbruf = 0; // zählt Abrufe: eine überholte Antwort wird verworfen
let raumSendet = false;
let gezeigteBuchungen = "";
let meldungHalten = false; // „Gebucht: …“ übersteht genau das eine Neuladen danach

async function raumAnfrage(weg, s, inhalt) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), WARTEN_MS);
  try {
    const r = await fetch(weg, {
      method: inhalt ? "POST" : "GET",
      headers: inhalt ? { "X-Dispo-Link": s, "Content-Type": "application/json" } : { "X-Dispo-Link": s },
      body: inhalt ? JSON.stringify(inhalt) : undefined,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: abbruch.signal,
    });
    // 409 nennt den Grund (belegt oder zu viele) im Inhalt.
    const daten = r.status === 200 || r.status === 409 ? await r.json().catch(() => null) : null;
    return { ...L.ausAntwort(r), daten };
  } catch {
    return { fehler: true };
  } finally {
    clearTimeout(uhr);
  }
}

/** Belegung vergessen und die Buchungs-Karte zuklappen. */
function raumVergessen() {
  raumAbruf++;
  raumStand = null;
  $("raum-buchen").open = false;
  $("raum-buchen").hidden = true;
  $("rb-form").hidden = true;
  $("rb-nochmal-zeile").hidden = true;
  for (const id of ["rb-raum", "rb-belegung", "rb-von", "rb-bis", "rb-stand", "rb-meldung", "rb-tag-titel"]) $(id).textContent = "";
  $("rb-tag").value = "";
}

function raeumeVerstecken() {
  if (!raeumeDa) return;
  raumVergessen();
  $("raeume").hidden = true;
  $("buchungen-meldung").textContent = "";
  fuellen($("buchungen-liste"));
  gezeigteBuchungen = raeumeS = "";
}

/** netz: "frisch" = Stand eben vom Server, "holt" = Kopie, wird gerade aktualisiert, "ohne" = keine Verbindung. */
function raeumeZeigen(daten, link, heute, netz) {
  if (!raeumeDa) return;
  if (raeumeS !== link.s) {
    raeumeVerstecken();
    raeumeS = link.s;
  }
  const liste = L.buchungenVon(daten, heute);
  const kennung = JSON.stringify(liste);
  if (kennung !== gezeigteBuchungen) {
    fuellen($("buchungen-liste"), ...liste.map((b) => buchungZeile(b, link.s)));
    gezeigteBuchungen = kennung;
  }
  $("buchungen-box").hidden = !liste.length;
  if (netz !== "holt") {
    if (!meldungHalten) $("buchungen-meldung").textContent = "";
    meldungHalten = false;
    const darf = netz === "frisch" && daten.raum_buchen === true;
    if (!darf) raumVergessen();
    $("raum-buchen").hidden = !darf;
    if (darf && $("raum-buchen").open) raumHolen(link.s);
  }
  // Nutzt das Theater keine Raumbuchung, ist von der ganzen Karte nichts zu sehen.
  $("raeume").hidden = !liste.length && $("raum-buchen").hidden && !$("buchungen-meldung").textContent;
}

function buchungZeile(b, s) {
  const li = el("li", "termin buchung");
  const abgesagt = b.zustand === "abgesagt";
  li.append(el("p", "zeit", L.buchungZeit(b)), el("p", "was", L.raumName(b.ort)));
  if (L.ANLASS_TEXT[b.anlass]) li.append(el("p", "ort", L.ANLASS_TEXT[b.anlass]));
  if (abgesagt) {
    li.classList.add("abgesagt");
    li.append(el("p", "abgesagt-text", "Von der Disposition abgesagt. Fragen? Bitte direkt dort melden."));
    return li;
  }
  const weg = el("button", "knopf-2", "Absagen");
  weg.type = "button";
  weg.setAttribute("aria-label", `Buchung absagen: ${L.buchungZeit(b)}, ${L.raumName(b.ort)}`);
  weg.addEventListener("click", () => buchungAbsagen(b, s));
  li.append(weg);
  return li;
}

/** Eigene Buchungen in der Kopie auf dem Handy ändern (bis der Server neu geantwortet hat). */
function buchungenInKopie(s, aendern) {
  const sp = speicherHolen();
  const d = sp.links[s]?.kopie?.daten;
  if (!d) return;
  d.buchungen = aendern(Array.isArray(d.buchungen) ? d.buchungen : []);
  speicherSchreiben(sp);
}

/** Nach einer Änderung: Meldung oben in der Karte, Liste neu, Stand vom Server holen. */
function buchungenNeu(text) {
  $("buchungen-meldung").textContent = text;
  meldungHalten = true;
  laden();
  $("ra-titel").focus();
}

async function buchungAbsagen(b, s) {
  if (raumSendet) return;
  if (!confirm(`Buchung wirklich absagen?\n${L.buchungZeit(b)}, ${L.raumName(b.ort)}`)) return;
  raumSendet = true;
  $("buchungen-meldung").textContent = "Wird abgesagt …";
  const erg = await raumAnfrage("buchung", s, { aktion: "absagen", buchung_id: b.id });
  raumSendet = false;
  const e = L.absagenErgebnis(erg);
  if (e.weg) buchungenInKopie(s, (l) => l.filter((x) => x?.id !== b.id));
  if (aktuell?.s !== s) return; // inzwischen anderer Link
  if (e.weg) return buchungenNeu(e.text);
  $("buchungen-meldung").textContent = e.text;
  if (e.neu === "seite") setTimeout(() => laden(), 2500);
}

async function raumHolen(s) {
  const nr = ++raumAbruf;
  $("rb-nochmal-zeile").hidden = true;
  if (!raumStand) $("rb-stand").textContent = "Freie Zeiten werden geladen …";
  const erg = await raumAnfrage("raeume", s, null);
  if (nr !== raumAbruf || aktuell?.s !== s) return; // überholt oder anderer Link
  const r = erg.status === 200 ? L.raeumeLesen(erg.daten) : null;
  raumStand = r ? { s, r } : null;
  $("rb-form").hidden = !r?.raeume.length;
  $("rb-nochmal-zeile").hidden = !!r;
  $("rb-stand").textContent = r ? (r.raeume.length ? "" : "Gerade ist kein Raum zum Buchen freigegeben.") : L.raeumeFehlerText(erg);
  if (r?.raeume.length) raumFormular();
}

function wahlFuellen(id, werte, bisher) {
  fuellen(
    $(id),
    ...werte.map(([wert, text]) => {
      const o = el("option", null, text);
      o.value = wert;
      return o;
    }),
  );
  if (werte.some(([wert]) => wert === bisher)) $(id).value = bisher;
}

/** Räume nach ihrer Art gruppiert (als Zwischenüberschrift – im Namen wäre es auf dem Handy zu lang). */
function raumWahlFuellen(raeume) {
  const bisher = $("rb-raum").value;
  wahlFuellen("rb-raum", raeume.map((x) => [x.id, L.raumName(x.ort)]), "");
  const optionen = [...$("rb-raum").options];
  for (const [art, text] of [...Object.entries(L.RAUM_ART_TEXT), ["", "Weitere"]]) {
    const dazu = optionen.filter((o, i) => (L.RAUM_ART_TEXT[raeume[i].art] ? raeume[i].art : "") === art);
    if (!dazu.length) continue;
    const gruppe = el("optgroup");
    gruppe.label = text;
    gruppe.append(...dazu);
    $("rb-raum").append(gruppe);
  }
  $("rb-raum").value = raeume.some((x) => x.id === bisher) ? bisher : $("rb-raum").options[0].value;
}

const gewaehlterRaum = () => raumStand?.r.raeume.find((x) => x.id === $("rb-raum").value);

/** Auswahl neu füllen; was schon gewählt war, bleibt, soweit es noch geht. */
function raumFormular() {
  const { r } = raumStand;
  const tage = L.buchTage(r, L.heuteLokal());
  raumWahlFuellen(r.raeume);
  wahlFuellen("rb-anlass", [["", "Bitte wählen …"], ...r.anlaesse.filter((a) => L.ANLASS_TEXT[a]).map((a) => [a, L.ANLASS_TEXT[a]])], $("rb-anlass").value);
  $("rb-tag").min = tage.von;
  $("rb-tag").max = tage.bis;
  if (!L.buchTagOk(r, $("rb-tag").value, L.heuteLokal())) {
    // Nach Feierabend ist heute nichts mehr zu holen: dann gleich morgen zeigen.
    const heuteFrei = L.vonZeiten(r, gewaehlterRaum(), tage.von).length > 0;
    $("rb-tag").value = heuteFrei || tage.von >= tage.bis ? tage.von : L.tagPlus(tage.von, 1);
  }
  raumTag();
}

/** Den gewählten Tag im gewählten Raum zeigen. */
function raumTag() {
  const raum = gewaehlterRaum();
  if (!raum) return;
  const { r } = raumStand;
  const heute = L.heuteLokal();
  const datum = $("rb-tag").value;
  const tage = L.buchTage(r, heute);
  const ok = L.buchTagOk(r, datum, heute);
  $("rb-tag-titel").textContent = ok ? `${L.datumLang(datum)}: ${L.raumName(raum.ort)}` : "";
  fuellen(
    $("rb-belegung"),
    ...(ok ? L.tagesPlan(r, raum, datum) : []).map((p) => {
      const li = el("li", `b-${p.art}`);
      li.append(el("span", "b-zeit", p.zeit), document.createTextNode(" "), el("span", null, p.text));
      return li;
    }),
  );
  const zeiten = ok ? L.vonZeiten(r, raum, datum) : [];
  const voll = r.offen >= r.offen_max;
  wahlFuellen("rb-von", zeiten.map((z) => [z, z]), $("rb-von").value);
  raumBis();
  $("rb-wahl").hidden = voll || !zeiten.length;
  $("rb-hinweis").textContent = !ok
    ? `Buchen geht vom ${L.datumKurz(tage.von)} bis ${L.datumKurz(tage.bis)}.`
    : voll
      ? `Du hast schon ${r.offen_max} kommende Buchungen, mehr gehen nicht. Sag eine ab, dann kannst du wieder buchen.`
      : zeiten.length
        ? ""
        : "An diesem Tag ist nichts mehr frei.";
  $("rb-zurueck").setAttribute("aria-disabled", String(!L.buchTagOk(r, ok ? L.tagPlus(datum, -1) : "", heute)));
  $("rb-weiter").setAttribute("aria-disabled", String(!L.buchTagOk(r, ok ? L.tagPlus(datum, 1) : "", heute)));
}

function raumBis() {
  const raum = gewaehlterRaum();
  const von = $("rb-von").value;
  const zeiten = raum && von ? L.bisZeiten(raumStand.r, raum, $("rb-tag").value, von) : [];
  // Vorschlag: eine Stunde (oder bis zur nächsten Belegung).
  const bisher = zeiten.includes($("rb-bis").value) ? $("rb-bis").value : (zeiten.find((z) => L.dauerText(von, z) === "1 Std.") ?? zeiten[zeiten.length - 1]);
  wahlFuellen("rb-bis", zeiten.map((z) => [z, `${z} (${L.dauerText(von, z)})`]), bisher);
}

function tagWechseln(n) {
  const neu = L.tagPlus($("rb-tag").value || L.heuteLokal(), n);
  if (!raumStand || !L.buchTagOk(raumStand.r, neu, L.heuteLokal())) return;
  $("rb-tag").value = neu;
  $("rb-meldung").textContent = "";
  raumTag();
}

function anlassFehler(text) {
  $("rb-anlass-fehler").textContent = text;
  $("rb-anlass-fehler").hidden = !text;
  if (text) $("rb-anlass").setAttribute("aria-invalid", "true");
  else $("rb-anlass").removeAttribute("aria-invalid");
}

async function raumBuchen() {
  const raum = gewaehlterRaum();
  if (raumSendet || !raum) return;
  const { s, r } = raumStand;
  const w = { raum_id: raum.id, datum: $("rb-tag").value, von: $("rb-von").value, bis: $("rb-bis").value, anlass: $("rb-anlass").value };
  anlassFehler(w.anlass ? "" : "Bitte wählen, wofür du den Raum brauchst.");
  if (!w.anlass) return $("rb-anlass").focus();
  if (!w.von || !w.bis) return;
  raumSendet = true;
  $("rb-meldung").textContent = "Wird gebucht …";
  const erg = await raumAnfrage("buchung", s, { aktion: "buchen", ...w });
  raumSendet = false;
  const e = L.buchenErgebnis(erg, r.offen_max);
  if (e.ok) {
    const neu = { id: erg.daten.id, ort: raum.ort, datum: w.datum, von: w.von, bis: w.bis, anlass: w.anlass, zustand: "gebucht" };
    buchungenInKopie(s, (l) => [...l.filter((x) => x?.id !== neu.id), neu]);
    if (aktuell?.s !== s) return;
    $("rb-meldung").textContent = "";
    $("rb-anlass").value = "";
    return buchungenNeu(`Gebucht: ${L.buchungZeit(neu)}, ${L.raumName(neu.ort)}.`);
  }
  if (aktuell?.s !== s) return;
  $("rb-meldung").textContent = e.text;
  if (e.neu === "zeiten") raumHolen(s);
  if (e.neu === "seite") setTimeout(() => laden(), 2500);
}

if (raeumeDa) {
  $("raum-buchen").addEventListener("toggle", () => {
    if ($("raum-buchen").open && aktuell) raumHolen(aktuell.s);
  });
  $("rb-nochmal").addEventListener("click", () => aktuell && raumHolen(aktuell.s));
  for (const id of ["rb-raum", "rb-tag"])
    $(id).addEventListener("change", () => {
      $("rb-meldung").textContent = "";
      raumTag();
    });
  $("rb-von").addEventListener("change", () => raumBis());
  $("rb-anlass").addEventListener("change", () => anlassFehler(""));
  $("rb-zurueck").addEventListener("click", () => tagWechseln(-1));
  $("rb-weiter").addEventListener("click", () => tagWechseln(1));
  $("rb-form").addEventListener("submit", (e) => {
    e.preventDefault();
    raumBuchen();
  });
}

// ---- Meldungen aufs Handy (Push B2) -------------------------------------------------
//
// Ein Abo (Push-Adresse) gilt für das ganze Handy, gemeldet wird es je Link.
// Gemerkt wird je Link nur { adresse, am } („an“). Zum Server geht es nur beim
// Schalten und wenn das Handy die Adresse geändert oder die Erlaubnis entzogen
// hat – nie bei jedem Öffnen (der Server bremst nach 20 Mal).

let pushLink = null; // { link, schluessel } – die gerade gezeigte Karte
let pushReg = null; // Anmeldung des Helfers (sw.js), vorab geholt
let pushBeschaeftigt = false;

function pushVerstecken() {
  $("push").hidden = true;
  pushLink = null;
}

const pushGeht = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Der Helfer (sw.js) – höchstens 5 Sekunden warten. */
async function swBereit() {
  if (!("serviceWorker" in navigator)) return null;
  const uhr = new Promise((fertig) => setTimeout(() => fertig(null), 5000));
  try {
    return await Promise.race([navigator.serviceWorker.ready, uhr]);
  } catch {
    return null;
  }
}

async function pushSenden(s, inhalt) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), WARTEN_MS);
  try {
    const r = await fetch("push", {
      method: "POST",
      headers: { "X-Dispo-Link": s, "Content-Type": "application/json" },
      body: JSON.stringify(inhalt),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: abbruch.signal,
    });
    return L.ausAntwort(r);
  } catch {
    return { fehler: true };
  } finally {
    clearTimeout(uhr);
  }
}

function pushMerken(s, eintrag) {
  const sp = speicherHolen();
  if (!sp.links[s]) return;
  sp.links[s].push = eintrag;
  speicherSchreiben(sp);
}

function pushStandZeigen(link) {
  const an = !!speicherHolen().links[link.s]?.push;
  $("push-stand").textContent = an
    ? "An: Dieses Handy bekommt Meldungen zu diesem Link."
    : Notification.permission === "denied"
      ? "Aus. Meldungen sind für diese Seite im Browser gesperrt – erlauben kannst du sie in den Einstellungen des Browsers für diese Seite."
      : "Aus.";
  $("push-knopf").textContent = an ? "Meldungen ausschalten" : "Meldungen einschalten";
  $("push-knopf").disabled = false;
}

async function pushZeigen(daten, link) {
  const schluessel = daten?.push_schluessel;
  if (!L.pushSchluesselOk(schluessel)) return pushVerstecken(); // Meldungen auf diesem Server aus: Karte bleibt weg
  $("push").hidden = false;
  pushLink = { link, schluessel };
  const geht = pushGeht();
  $("push-fehlt").hidden = geht;
  $("push-knopf").hidden = !geht;
  $("push-stand").hidden = !geht;
  if (!geht || pushBeschaeftigt) return;
  pushStandZeigen(link);
  pushReg = await swBereit();
  await pushAbgleichen(link);
  if (pushLink?.link.s === link.s && !pushBeschaeftigt) pushStandZeigen(link);
}

/** Gemerktes „an“ noch richtig? Sonst (nur dann) beim Server nachziehen. */
async function pushAbgleichen(link) {
  const eintrag = speicherHolen().links[link.s]?.push;
  if (!eintrag || !pushReg) return;
  const abo = await pushReg.pushManager.getSubscription().catch(() => null);
  const erlaubt = Notification.permission === "granted";
  if (erlaubt && abo && abo.endpoint === eintrag.adresse) {
    // Wie gemerkt. Einmal am Tag beim Server auffrischen: Er kann die Adresse
    // gelöscht haben (Plan zurückgezogen und neu geteilt, Person kurz nicht im
    // Plan, viertes Gerät) – dann stünde hier sonst „An“, ohne dass etwas kommt.
    const daten = L.pushAuffrischen(eintrag.am, new Date()) ? L.aboAus(abo.toJSON()) : null;
    if (!daten) return;
    const erg = await pushSenden(link.s, { an: true, ...daten });
    if (erg.status === 204) pushMerken(link.s, { adresse: daten.adresse, am: new Date().toISOString() });
    else if (erg.status === 404) pushMerken(link.s, null);
    return;
  }
  if (erlaubt && abo) {
    // Das Handy hat seine Push-Adresse erneuert: neue melden, alte abmelden.
    const neu = L.aboAus(abo.toJSON());
    if (!neu || (await pushSenden(link.s, { an: true, ...neu })).status !== 204) return;
    pushMerken(link.s, { adresse: neu.adresse, am: new Date().toISOString() });
    await pushSenden(link.s, { an: false, adresse: eintrag.adresse });
    return;
  }
  // Erlaubnis entzogen oder Abo weg: beim Server abmelden, hier vergessen.
  const erg = await pushSenden(link.s, { an: false, adresse: eintrag.adresse });
  if (erg.status === 204 || erg.status === 404) pushMerken(link.s, null);
}

async function pushEin(s, schluessel) {
  // Zuerst (noch direkt im Antippen) um Erlaubnis fragen – sonst lehnt das Handy ab.
  let erlaubnis = Notification.permission;
  if (erlaubnis === "default") erlaubnis = await Notification.requestPermission();
  if (erlaubnis !== "granted") return "Nicht eingeschaltet: Das Handy hat Meldungen für diese Seite nicht erlaubt.";
  const reg = pushReg ?? (await swBereit());
  if (!reg) return "Meldungen gehen gerade nicht. Bitte die Seite neu laden und nochmal versuchen.";
  pushReg = reg;
  const schl = L.base64urlBytes(schluessel);
  let abo = await reg.pushManager.getSubscription();
  // Für einen anderen Server-Schlüssel angemeldet: neu anmelden.
  if (abo && abo.options?.applicationServerKey && !L.gleicheBytes(abo.options.applicationServerKey, schl)) {
    await abo.unsubscribe().catch(() => {});
    abo = null;
  }
  const neu = !abo;
  if (!abo) abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: schl });
  const daten = L.aboAus(abo.toJSON());
  const e = daten ? L.pushErgebnis(await pushSenden(s, { an: true, ...daten }), true) : L.pushErgebnis({ status: 422 }, true);
  if (e.ok) pushMerken(s, { adresse: daten.adresse, am: new Date().toISOString() });
  else if (neu && !L.pushAnderswoAn(speicherHolen().links, s)) await abo.unsubscribe().catch(() => {});
  return e.text;
}

/** Das Abo des Handys beenden – nur, wenn kein anderer Link es noch braucht. */
async function aboBeendenWennFrei(s) {
  if (!pushGeht() || L.pushAnderswoAn(speicherHolen().links, s)) return;
  const reg = pushReg ?? (await swBereit());
  const abo = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
  await abo?.unsubscribe().catch(() => {});
}

async function pushAus(s) {
  const eintrag = speicherHolen().links[s]?.push;
  if (eintrag) {
    const erg = await pushSenden(s, { an: false, adresse: eintrag.adresse });
    // 404: Link gilt nicht mehr – dann hat der Server die Adresse schon gelöscht.
    if (erg.status !== 204 && erg.status !== 404) return L.pushErgebnis(erg, false).text;
    pushMerken(s, null);
  }
  await aboBeendenWennFrei(s);
  return "Meldungen sind aus.";
}

$("push-knopf").addEventListener("click", async () => {
  if (!pushLink || pushBeschaeftigt) return;
  const { link, schluessel } = pushLink;
  const an = !!speicherHolen().links[link.s]?.push;
  pushBeschaeftigt = true;
  $("push-knopf").disabled = true;
  $("push-meldung").textContent = an ? "Wird ausgeschaltet …" : "Wird eingeschaltet …";
  try {
    $("push-meldung").textContent = await (an ? pushAus(link.s) : pushEin(link.s, schluessel));
  } catch {
    $("push-meldung").textContent = "Das hat gerade nicht geklappt. Bitte nochmal versuchen.";
  } finally {
    pushBeschaeftigt = false;
    if (pushLink?.link.s === link.s) pushStandZeigen(link);
  }
});

// Meldung angetippt, Seite war schon offen: sw.js sagt, welcher Link (Kürzel).
if ("serviceWorker" in navigator)
  navigator.serviceWorker.addEventListener("message", (e) => {
    const d = e.data;
    if (d && d.art === "dispo-meldung" && L.KUERZEL.test(d.link ?? "")) location.hash = `m=${d.link}`;
  });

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

/** Einen Link samt Kopie, Entwürfen, Berichten und ungesendeten Zusagen von diesem Gerät löschen (nach Rückfrage). */
async function linkVergessen(s) {
  // Auf dem iPhone steckt der Link auch im App-Symbol (Entscheidung 1A) – das kann die Seite nicht selbst löschen.
  const symbol = L.istApple(navigator) ? " Hast du die Seite als App auf dem Home-Bildschirm: bitte auch das Symbol „Dispo“ löschen – es enthält deinen Link." : "";
  if (!confirm(`Link und gespeicherte Termine auf diesem Gerät löschen – auch noch nicht gesendete Antworten und Berichte? Öffnen kannst du die Seite danach nur wieder mit dem Link.${symbol}`)) return;
  // Meldungen an? Erst beim Server abmelden – danach kann sich das Handy dort nicht mehr ausweisen.
  const eintrag = speicherHolen().links[s]?.push;
  if (eintrag) {
    meldung("Meldungen werden abgemeldet …");
    await pushSenden(s, { an: false, adresse: eintrag.adresse });
  }
  const sp = speicherHolen();
  delete sp.links[s];
  speicherSchreiben(sp);
  await aboBeendenWennFrei(s);
  if (aktuell?.s === s) aktuell = null;
  history.replaceState(null, "", location.pathname);
  $("datenschutz").open = false;
  laden().then(() => meldung("Link auf diesem Gerät vergessen."));
}

/** Einen Zustand (aus logik.zustandNach) anzeigen. wartung = der Server wird gerade nur kurz aktualisiert. */
function anzeigen(z, link, wirdAktualisiert = false, wartung = false) {
  const heute = L.heuteLokal();
  const wartungText = wartung ? L.wartungHinweis(z) : "";
  if (z.zustand === "aktuell") {
    zeigeNur("termine");
    termineZeigen(z.daten, heute);
    vorschlaegeZeigen(z.daten, link, heute, true);
    anfragenZeigen(z.daten, link, heute);
    berichteZeigen(z.daten, link, heute);
    raeumeZeigen(z.daten, link, heute, "frisch");
    kalenderZeigen(link.k);
    pushZeigen(z.daten, link).catch(() => {});
    meldung(`Stand: ${L.standText(new Date().toISOString())}. Dein Link gilt bis ${L.datumKurz(z.daten.gueltig_bis)}.`);
  } else if (z.zustand === "kopie" && wirdAktualisiert) {
    // Gespeicherte Kopie sofort zeigen, während im Hintergrund neu geholt wird.
    // Die Meldungs-Karte desselben Links bleibt dabei stehen (kein Springen).
    zeigeNur("termine");
    if (pushLink && pushLink.link.s !== link.s) pushVerstecken();
    termineZeigen(z.daten, heute);
    vorschlaegeZeigen(z.daten, link, heute, false);
    anfragenZeigen(z.daten, link, heute);
    berichteZeigen(z.daten, link, heute);
    raeumeZeigen(z.daten, link, heute, "holt");
    kalenderZeigen(link.k);
    meldung(`Stand vom ${L.standText(z.geholt_am)} – wird aktualisiert …`);
  } else if (z.zustand === "kopie") {
    zeigeNur("termine", "warnung", "nochmal-zeile");
    pushVerstecken(); // ohne Verbindung lässt sich nichts schalten
    termineZeigen(z.daten, heute);
    vorschlaegeZeigen(z.daten, link, heute, false);
    anfragenZeigen(z.daten, link, heute);
    berichteZeigen(z.daten, link, heute);
    raeumeZeigen(z.daten, link, heute, "ohne");
    kalenderZeigen(link.k);
    stoerung(`Gerade keine Verbindung. Du siehst den Stand vom ${L.standText(z.geholt_am)} – spätere Änderungen fehlen.`, wartungText);
  } else if (z.zustand === "zu-alt") {
    zeigeNur("warnung", "nochmal-zeile");
    $("unter").textContent = "";
    stoerung(
      `Gerade keine Verbindung. Der gespeicherte Stand vom ${L.standText(z.geholt_am)} ist zu alt, um ihn noch zu zeigen (älter als ${L.KOPIE_TAGE} Tage, oder dein Link ist abgelaufen). Bitte mit Netz nochmal öffnen.`,
      wartungText,
    );
  } else if (z.zustand === "leer") {
    zeigeNur("warnung");
    $("unter").textContent = "";
    warnung(
      "Dieser Link zeigt gerade keine Termine. Er ist abgelaufen oder gesperrt, oder dein Theater teilt den Plan gerade nicht. Bitte frag bei der Disposition nach.",
    );
    meldung("");
  } else {
    zeigeNur("warnung", "nochmal-zeile");
    stoerung("Keine Verbindung zum Server. Bitte später nochmal versuchen.", wartungText);
  }
}

// Kurze Wartung: Beginn (0 = keine) und der Wecker für den nächsten Versuch.
let wartungSeit = 0;
let wartungUhr = 0;

/** still = Versuch von selbst während einer Wartung: ändert die Anzeige erst, wenn es etwas Neues gibt. */
async function laden(still = false) {
  try {
    await ladenSchritte(still);
  } catch {
    // Unerwarteter Fehler: nie ewig „wird geladen“ stehen lassen.
    zeigeNur("warnung", "nochmal-zeile");
    warnung("Die Seite konnte gerade nicht geladen werden. Bitte nochmal versuchen.");
    meldung("");
  }
}

async function ladenSchritte(still) {
  clearTimeout(wartungUhr);
  const sp = speicherHolen();
  // Aus einer Meldung geöffnet (#m=<Kürzel>): den passenden gemerkten Link nehmen.
  const kuerzel = L.kuerzelAusFragment(location.hash);
  if (kuerzel) {
    const l = await L.linkZumKuerzel(sp.links, kuerzel, sha256Hex);
    history.replaceState(null, "", l ? L.fragmentVon(l) : location.pathname);
  }
  const link = L.linkWaehlen(location.hash, sp);
  aktuell = link;
  $("vergessen").hidden = !link;
  if (!link) return eingebenZeigen(sp);

  // Link merken (auch Kalender-Schlüssel und Briefkasten) und in der Adresse lassen –
  // so bleibt er beim „Zum Home-Bildschirm“ erhalten.
  const alt = sp.links[link.s];
  sp.links[link.s] = { s: link.s, k: link.k, b: link.b, kopie: alt?.kopie ?? null, entwuerfe: alt?.entwuerfe ?? {}, berichte: alt?.berichte ?? {}, zusagen: alt?.zusagen ?? {}, push: alt?.push ?? null };
  speicherSchreiben(sp);
  const frag = L.fragmentVon(link);
  if (location.hash !== frag) history.replaceState(null, "", frag);

  // Erst die gespeicherte Kopie (sofort), dann frisch vom Server.
  const vorher = L.zustandNach({ fehler: true }, sp.links[link.s].kopie);
  if (!still) {
    if (vorher.zustand === "kopie") anzeigen(vorher, link, true);
    else zeigeNur("laden");
  }

  const erg = await abrufen(link.s);
  if (aktuell !== link) return; // inzwischen anderer Link
  zuletzt = Date.now();
  // Speicher NACH dem Warten neu lesen: Während des Abrufs (bis zu 10 s) kann
  // eine Antwort, ein Entwurf oder ein Bericht gemerkt worden sein – mit der
  // alten Kopie von vorhin würde er sonst überschrieben.
  const frisch = speicherHolen();
  const l = frisch.links[link.s];
  if (!l) return; // inzwischen vergessen
  const z = L.zustandNach(erg, l.kopie);
  if (z.zustand === "aktuell") l.kopie = { daten: z.daten, geholt_am: new Date().toISOString() };
  if (!z.kopieBehalten) l.kopie = null;
  speicherSchreiben(frisch);
  if (!erg.wartung) wartungSeit = 0;
  else if (!wartungSeit) wartungSeit = Date.now();
  const wartung = L.wartungGilt(erg, wartungSeit, Date.now());
  if (wartung) wartungUhr = setTimeout(() => laden(true), L.WARTUNG_NOCHMAL_MS);
  if (wartung && still) return; // steht schon da – nicht alle 30 s neu ansagen
  anzeigen(z, link, false, wartung);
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
