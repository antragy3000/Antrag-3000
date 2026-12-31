<script>
  // Die Tafel: unendliche Fläche mit Karten, Pfeilen und Zeichnungen.
  //
  // - Was darauf liegt, steht in tafel.js (dort auch Rückgängig). Während des
  //   Ziehens bewegen sich nur die Elemente im Fenster; geschrieben wird einmal
  //   beim Loslassen. So bleibt es flüssig und ist ein einziger Schritt zurück.
  // - Alles geht auch mit der Tastatur (Liste im Fenster „Bedienung“).
  // - KEIN will-change auf der Welt: In der Probe B0a fiel es damit von 60 auf
  //   9 Bilder je Sekunde.
  import Unlesbar from "./Unlesbar.svelte";
  import { tick, untrack } from "svelte";
  import Festhalten from "./Festhalten.svelte";
  import Karte from "./Karte.svelte";
  import LiveZeiger from "./LiveZeiger.svelte";
  import TafelBlatt from "./TafelBlatt.svelte";
  import { nachweise } from "./festhalten.js";
  import Symbol from "./Symbol.svelte";
  import TafelHilfe from "./TafelHilfe.svelte";
  import PhaseFenster from "./PhaseFenster.svelte";
  import { ARTEN, FARBEN, STRICHFARBEN, FORMEN, MIN_B, MIN_H } from "./tafel.js";
  import { zoomFaktor } from "./zoomgeste.js";
  import * as geo from "./geometrie.js";
  import { einlagern } from "./bildlager.js";

  // eintrag kommt aus offeneTafeln.js: {doc, sicht, farbe, hin}
  // bilder: {adresse(id), ablegen(blob)}, siehe bildlager.js
  // plan: {liste: [{id, name}], vorschlag(text, id), eintragen(phase, id), ueber(id | null)}, siehe SeiteProjekt
  // leute: [{nr, name, farbe, zeiger}] gerade auch auf dieser Tafel; zeiger(ort | null): eigener Mausort für sie
  // gast: Seite für Gäste im Browser (ohne „Als Bild oder PDF“, das braucht das Programm); nurLesen: nichts ändern
  let { eintrag, name, projekt = "", bilder, plan = null, leute = [], zeiger = () => {}, gast = false, nurLesen = false } = $props();
  const tafel = untrack(() => eintrag.doc);

  const WERKZEUGE = [["auswahl", "Auswahl"], ["zettel", "Zettel"], ["text", "Text"], ["bild", "Bild"], ["form", "Form"], ["pfeil", "Pfeil"], ["stift", "Stift"], ["rahmen", "Rahmen"]];
  const DICKEN = [[4, "dünn"], [9, "dick"]];
  const ZWISCHENABLAGE = "application/x-brainstorm-3000";

  // ---- Stand der Tafel ----
  let karten = $state.raw(tafel.karten());
  let pfeile = $state.raw(tafel.pfeile());
  let unlesbar = $state(tafel.unlesbar());
  let kannZurueck = $state(tafel.kannZurueck());
  let kannVor = $state(tafel.kannVor());
  function auffrischen() {
    karten = tafel.karten();
    pfeile = tafel.pfeile();
    unlesbar = tafel.unlesbar();
    kannZurueck = tafel.kannZurueck();
    kannVor = tafel.kannVor();
    if ([...wahl].some((id) => !tafel.karte(id))) wahl = new Set([...wahl].filter((id) => tafel.karte(id)));
    if (pfeilWahl && !pfeile.some((p) => p.id === pfeilWahl)) pfeilWahl = null;
    if (pfeilVon && !tafel.karte(pfeilVon)) pfeilVon = null;
  }
  $effect(() => tafel.beobachten(auffrischen));

  let rahmen = $derived(karten.filter((k) => k.art === "rahmen"));
  let uebrige = $derived(karten.filter((k) => k.art !== "rahmen"));

  // ---- Auswahl und Werkzeug ----
  let werkzeug = $state("auswahl");
  let wahl = $state.raw(new Set());
  let pfeilWahl = $state(null);
  let pfeilVon = $state(null);
  let tippt = $state(null); // Kennung der Karte, in der gerade getippt wird
  let stiftFarbe = $state(0);
  let dicke = $state(4);
  let hilfe = $state(false);
  let festhalten = $state(false); // Fenster „Als Bild oder PDF“
  // Was festgehalten wird: alles oder die Auswahl samt Rahmen-Inhalt, unterste zuerst.
  const festKarten = (nur) => (nur ? ((ids) => karten.filter((k) => ids.has(k.id)))(new Set(geo.mitInhalt(karten, wahl))) : karten);
  let gewaehlt = $derived(karten.filter((k) => wahl.has(k.id)));
  let einzige = $derived(gewaehlt.length === 1 ? gewaehlt[0] : null);

  let meldung = $state("");
  let meldUhr;
  function melde(t) {
    meldung = t;
    clearTimeout(meldUhr);
    meldUhr = setTimeout(() => (meldung = ""), 4500);
  }

  // ---- Sicht ----
  let flaeche = $state(null);
  let welt = $state(null);
  let leiste = $state(null);
  let breite = $state(0);
  let hoehe = $state(0);
  let sicht = $state.raw(untrack(() => eintrag.sicht) ?? { x: 100, y: 80, z: 1 });
  $effect(() => {
    eintrag.sicht = sicht;
  });
  // Ränder und Griffe sollen bei jedem Zoom gleich dick aussehen (--z). Das rechnet
  // der Browser für jede Karte neu, darum erst, wenn das Zoomen zur Ruhe kommt.
  let ruhigZ = $state(untrack(() => sicht.z));
  $effect(() => {
    const z = sicht.z;
    const uhr = setTimeout(() => (ruhigZ = z), 120);
    return () => clearTimeout(uhr);
  });
  const RAND = { links: 110, oben: 84, rechts: 30, unten: 40 };
  const alles = () => (sicht = geo.allesZeigen(geo.grenzen(karten), flaeche.clientWidth, flaeche.clientHeight, RAND));
  $effect(() => {
    if (flaeche && !untrack(() => eintrag.gezeigt)) {
      eintrag.gezeigt = true;
      untrack(alles);
    }
    // Gerade vom Moodboard hierher gelegt: auswählen und zeigen.
    const neu = flaeche && untrack(() => tafel.karte(eintrag.hin));
    if (!neu) return;
    eintrag.hin = null;
    untrack(() => {
      wahl = new Set([neu.id]);
      zeigen(neu);
      melde("Liegt jetzt auf der Tafel.");
    });
    fokus(neu.id);
  });
  const zoom = (f, px = flaeche.clientWidth / 2, py = flaeche.clientHeight / 2) => (sicht = geo.zoomen(sicht, f, px, py));

  function ort(e) {
    const r = flaeche.getBoundingClientRect();
    return [(e.clientX - r.left - sicht.x) / sicht.z, (e.clientY - r.top - sicht.y) / sicht.z];
  }
  const mitte = () => [(flaeche.clientWidth / 2 - sicht.x) / sicht.z, (flaeche.clientHeight / 2 - sicht.y) / sicht.z];
  const element = (id) => welt?.querySelector(`[data-k="${id}"]`);
  const fokus = (id) => tick().then(() => (id && element(id) ? element(id) : flaeche)?.focus({ preventScroll: true }));

  /** Ansicht so schieben, dass die Karte zu sehen ist (z. B. beim Springen mit Tab). */
  function zeigen(k) {
    const l = k.x * sicht.z + sicht.x, o = k.y * sicht.z + sicht.y, r = l + k.b * sicht.z, u = o + k.h * sicht.z;
    const w = flaeche.clientWidth - RAND.rechts, h = flaeche.clientHeight - RAND.unten;
    const dx = l < RAND.links ? RAND.links - l : r > w ? Math.max(w - r, RAND.links - l) : 0;
    const dy = o < RAND.oben ? RAND.oben - o : u > h ? Math.max(h - u, RAND.oben - o) : 0;
    if (dx || dy) sicht = { ...sicht, x: sicht.x + dx, y: sicht.y + dy };
  }

  // Mausrad zoomt. Von Hand angemeldet, weil nur so preventDefault erlaubt ist.
  function rad(el) {
    const fn = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoom(e.ctrlKey ? zoomFaktor(e) : Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0013)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", fn, { passive: false });
    return { destroy: () => el.removeEventListener("wheel", fn) };
  }

  // ---- Anlegen und Tippen ----
  function werkzeugWaehlen(w) {
    pfeilVon = null;
    if (w === "bild") return bildWahl.click();
    if (["zettel", "text", "form", "rahmen"].includes(w)) return neueKarte(w, ...mitte());
    werkzeug = w;
    faden = null;
    meldung = "";
    wahl = new Set();
    pfeilWahl = null;
    if (w === "pfeil") melde("Erst die eine Karte anklicken, dann die andere.");
    if (w === "stift") melde("Mit gedrückter Maustaste zeichnen. Zurück mit „Auswahl“ oder Esc.");
  }

  function neueKarte(art, x, y) {
    const { b, h } = ARTEN[art];
    let l = Math.round(x - b / 2), o = Math.round(y - h / 2);
    // Nicht genau auf eine andere legen, sonst sähe man sie nicht.
    while (karten.some((k) => Math.abs(k.x - l) < 12 && Math.abs(k.y - o) < 12)) (l += 24), (o += 24);
    const mehr = { text: art === "rahmen" ? "Neuer Rahmen" : "" };
    if (art === "zettel") mehr.f = eintrag.farbe;
    const id = tafel.anlegen(art, l, o, mehr);
    werkzeug = "auswahl";
    wahl = new Set([id]);
    pfeilWahl = null;
    tippen(id, true);
  }

  let tippNeu = false; // gehört das Tippen noch zum Anlegen (ein Schritt zurück)?
  function tippen(id, neu = false) {
    if (nurLesen || !tafel.karte(id) || tafel.karte(id).art === "strich") return;
    tippNeu = neu;
    tippt = id;
    wahl = new Set([id]);
  }
  function schreiben(id, text) {
    tafel.text(id, text, tippNeu);
    tippNeu = true; // der Rest des Tippens gehört zum selben Schritt
    tick().then(() => messen(id));
  }
  function fertig(id, zurueckZurKarte) {
    if (tippt !== id) return;
    tippt = null;
    const k = tafel.karte(id);
    if (k?.art === "text" && !k.text.trim()) {
      tafel.loeschen([id], true); // leere Überschrift sähe man nicht mehr
      return zurueckZurKarte && fokus(null);
    }
    if (zurueckZurKarte) fokus(id);
  }
  /** Passt der Text nicht mehr, die Karte mitwachsen lassen (wichtig für Pfeile und Rahmen). */
  function messen(id) {
    const k = tafel.karte(id), el = element(id);
    if (!k || !el || (k.art !== "zettel" && k.art !== "text")) return;
    if (Math.abs(el.offsetHeight - k.h) > 1) tafel.aendern({ [id]: { h: el.offsetHeight } }, true);
  }

  // ---- Maus und Stift ----
  let griff = null; // was gerade gezogen wird (kein $state: ändert sich bei jeder Bewegung)
  let zieht = $state(false);
  let versatz = $state.raw(null); // {ids, dx, dy} während Karten gezogen werden
  let groesse = $state.raw(null); // {id, b, h} während die Größe gezogen wird
  let lasso = $state.raw(null); // {x, y, b, h} in der Welt
  let strich = $state.raw(null); // Punkte des entstehenden Strichs
  let faden = $state.raw(null); // Mausort beim Pfeilziehen

  function runter(e) {
    if (e.target.closest("textarea") || griff) return;
    if (e.button === 1) {
      e.preventDefault();
      return greifen(e, { art: "sicht" });
    }
    if (e.button) return;
    const id = e.target.closest("[data-k]")?.dataset.k;
    const pf = e.target.closest("[data-pfeil]")?.dataset.pfeil;
    if (werkzeug === "stift") {
      strich = ort(e);
      return greifen(e, { art: "stift" });
    }
    if (werkzeug === "pfeil") {
      if (id) pfeilKlick(id);
      else pfeilVon = null;
      if (pfeilVon) greifen(e, { art: "pfeil" });
      return;
    }
    if (nurLesen) {
      wahl = new Set(id ? [id] : []);
      return greifen(e, { art: "sicht" });
    }
    if (e.target.closest("[data-ecke]")) {
      const k = tafel.karte(id);
      return greifen(e, { art: "groesse", k, x: e.clientX, y: e.clientY });
    }
    pfeilWahl = null;
    if (id) {
      const dazu = e.shiftKey || e.ctrlKey || e.metaKey;
      if (dazu) return umschalten(id);
      const schon = wahl.has(id);
      if (!schon) wahl = new Set([id]);
      return greifen(e, { art: "karten", id, schon, x: e.clientX, y: e.clientY });
    }
    if (pf) {
      wahl = new Set();
      pfeilWahl = pf;
      return;
    }
    if (e.shiftKey) {
      const [x, y] = ort(e);
      return greifen(e, { art: "lasso", x, y, vorher: wahl });
    }
    wahl = new Set();
    greifen(e, { art: "sicht" });
  }
  function greifen(e, g) {
    griff = { ...g, px: e.clientX, py: e.clientY, weit: 0 };
    flaeche.setPointerCapture(e.pointerId);
  }

  function bewegen(e) {
    if (leute.length) {
      const [x, y] = ort(e);
      zeiger({ x: Math.round(x), y: Math.round(y) });
    }
    if (werkzeug === "pfeil" && pfeilVon) faden = ort(e);
    if (!griff) return;
    const g = griff;
    g.weit += Math.abs(e.clientX - g.px) + Math.abs(e.clientY - g.py);
    if (g.art === "stift") {
      const neu = [];
      for (const c of e.getCoalescedEvents?.() ?? [e]) {
        const [x, y] = ort(c), n = strich.length + neu.length;
        const [lx, ly] = neu.length ? neu.slice(-2) : strich.slice(n - 2);
        if (Math.hypot(x - lx, y - ly) * sicht.z >= 2) neu.push(x, y);
      }
      if (neu.length) strich = [...strich, ...neu];
    } else if (g.art === "sicht") {
      zieht = true;
      sicht = { ...sicht, x: sicht.x + e.clientX - g.px, y: sicht.y + e.clientY - g.py };
    } else if (g.weit < 4) {
      return; // Zittern beim Klicken ist kein Ziehen
    } else if (g.art === "karten") {
      if (!g.ids) {
        g.ids = geo.mitInhalt(karten, wahl);
        g.elemente = [...g.ids].map(element).filter(Boolean);
        zieht = true;
      }
      const dx = (e.clientX - g.x) / sicht.z, dy = (e.clientY - g.y) / sicht.z;
      versatz = { ids: g.ids, dx, dy };
      for (const el of g.elemente) el.style.translate = `${dx}px ${dy}px`;
      g.reiter = reiterUnter(e, g);
      plan?.ueber(g.reiter);
    } else if (g.art === "groesse") {
      zieht = true;
      groesse = { id: g.k.id, ...neueGroesse(g.k, (e.clientX - g.x) / sicht.z, (e.clientY - g.y) / sicht.z) };
    } else if (g.art === "lasso") {
      const [x, y] = ort(e);
      lasso = { x: Math.min(x, g.x), y: Math.min(y, g.y), b: Math.abs(x - g.x), h: Math.abs(y - g.y) };
      wahl = new Set([...g.vorher, ...geo.inRechteck(karten, lasso).map((k) => k.id)]);
    }
    g.px = e.clientX;
    g.py = e.clientY;
  }

  /** Um (db, dh) größer; Bilder behalten ihr Seitenverhältnis. */
  function neueGroesse(k, db, dh) {
    if (k.art !== "bild") return { b: Math.max(MIN_B, Math.round(k.b + db)), h: Math.max(MIN_H, Math.round(k.h + dh)) };
    const q = Math.max(MIN_B / k.b, 1 + (Math.abs(db / k.b) > Math.abs(dh / k.h) ? db / k.b : dh / k.h));
    return { b: Math.round(k.b * q), h: Math.max(1, Math.round(k.h * q)) };
  }

  function hoch(e) {
    const g = griff;
    griff = null;
    if (!g) return;
    zieht = false;
    if (g.art === "karten") {
      if (g.ids) {
        if (g.reiter) inZeitplan([...g.ids][0], g.reiter); // Karte bleibt, wo sie war
        else tafel.verschieben(g.ids, versatz.dx, versatz.dy);
        plan?.ueber(null);
        for (const el of g.elemente) el.style.translate = "";
        versatz = null;
      } else if (g.schon && wahl.size > 1) wahl = new Set([g.id]);
    } else if (g.art === "groesse" && groesse) {
      const { id, b, h } = groesse;
      tafel.aendern({ [id]: { b, h } });
      groesse = null;
      tick().then(() => messen(id));
    } else if (g.art === "stift") {
      const { x, y, ...rest } = geo.strichKarte(strich, dicke);
      tafel.anlegen("strich", x, y, { ...rest, dicke, f: stiftFarbe });
      strich = null;
    } else if (g.art === "pfeil") {
      const id = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-k]")?.dataset.k;
      if (id && id !== pfeilVon) pfeilKlick(id);
    } else if (g.art === "lasso") lasso = null;
  }
  function abbruch() {
    for (const el of griff?.elemente ?? []) el.style.translate = "";
    plan?.ueber(null);
    griff = versatz = groesse = lasso = strich = null;
    zieht = false;
  }

  function doppelklick(e) {
    if (nurLesen || werkzeug !== "auswahl" || e.target.closest("textarea")) return;
    // Das Greifen lenkt Klicks auf die Fläche um, darum selbst nachsehen.
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-k]")?.dataset.k;
    if (id) tippen(id);
    else neueKarte("zettel", ...ort(e));
  }
  function rechtsklick(e) {
    const id = e.target.closest("[data-k]")?.dataset.k;
    if (nurLesen || !id || e.target.closest("textarea")) return;
    e.preventDefault();
    if (!wahl.has(id)) wahl = new Set([id]);
    tick().then(() => leiste?.querySelector("button")?.focus());
  }

  function pfeilKlick(id) {
    if (!pfeilVon) {
      pfeilVon = id;
      faden = null;
      return melde(`Start: ${ansage(id)}. Jetzt die zweite Karte wählen.`);
    }
    if (pfeilVon === id) return;
    const neu = tafel.verbinden(pfeilVon, id);
    melde(neu ? `Pfeil zu ${ansage(id)} gezogen.` : "Diesen Pfeil gibt es schon.");
    pfeilVon = faden = null;
    werkzeug = "auswahl";
  }
  const ansage = (id) => {
    const k = tafel.karte(id);
    return k ? `${ARTEN[k.art].name}${k.text ? ` „${k.text.slice(0, 40)}“` : ""}` : "";
  };
  function umschalten(id) {
    const n = new Set(wahl);
    if (!n.delete(id)) n.add(id);
    wahl = n;
    pfeilWahl = null;
  }

  // ---- Handlungen aus Leiste und Tastatur ----
  function weg() {
    if (pfeilWahl) tafel.pfeilLoeschen(pfeilWahl);
    else if (wahl.size) tafel.loeschen(wahl);
    else return;
    melde("Gelöscht. Strg+Z holt es zurück.");
    fokus(null);
  }
  function verdoppeln() {
    if (!wahl.size) return;
    wahl = tafel.einfuegen(tafel.ausschnitt(wahl));
    fokus([...wahl][0]);
  }
  function faerben(f) {
    if (einzige?.art === "zettel") eintrag.farbe = f;
    tafel.aendern(Object.fromEntries(gewaehlt.filter((k) => k.f !== undefined).map((k) => [k.id, { f }])));
  }
  function zurueck() {
    if (tafel.zurueck()) melde("Rückgängig gemacht.");
  }
  function vor() {
    if (tafel.vor()) melde("Wiederholt.");
  }
  function ausrichten(wie) {
    tafel.aendern(geo.ausrichtenMitInhalt(karten, wahl, wie));
  }
  function verbindenAb() {
    const id = einzige.id;
    werkzeug = "pfeil";
    pfeilVon = null;
    pfeilKlick(id);
    fokus(id);
  }

  // ---- In den Zeitplan ----
  const WIRD_PHASE = ["zettel", "text", "form"];
  let phaseAus = $state.raw(null); // {phase, planId}: Fenster „In den Zeitplan“ ist offen
  function inZeitplan(id, planId = plan?.liste[0]?.id ?? null) {
    phaseAus = { phase: plan.vorschlag(tafel.karte(id).text, planId), planId };
  }
  /** Reiter eines Zeitplans unter der Maus, wenn gerade genau eine beschriftbare Karte gezogen wird. */
  function reiterUnter(e, g) {
    if (!plan || g.ids?.size !== 1 || !WIRD_PHASE.includes(tafel.karte([...g.ids][0])?.art)) return null;
    return document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-zeitplan]")?.dataset.zeitplan ?? null;
  }

  // ---- Tastatur ----
  let letzteTaste = { art: "", uhr: 0 };
  /** Mehrmals hintereinander dieselbe Pfeiltaste ist ein Schritt zurück. */
  function nochmal(art) {
    const jetzt = Date.now(), ja = letzteTaste.art === art && jetzt - letzteTaste.uhr < 900;
    letzteTaste = { art, uhr: jetzt };
    return ja;
  }
  function taste(e) {
    if (e.defaultPrevented || hilfe || document.querySelector(".schleier") || e.target.closest?.("input,textarea,select")) return;
    const strg = e.ctrlKey || e.metaKey, t = e.key.toLowerCase();
    if (strg) {
      const tun = {
        z: () => (e.shiftKey ? vor() : zurueck()),
        y: vor,
        a: () => (wahl = new Set(karten.map((k) => k.id))),
        d: verdoppeln,
        f: () => suche?.focus(),
        "+": () => zoom(1.25),
        "=": () => zoom(1.25),
        "-": () => zoom(0.8),
        0: alles,
      }[t];
      if (!tun || (nurLesen && "zyd".includes(t))) return;
      e.preventDefault();
      return tun();
    }
    if (t === "escape") {
      if (griff) abbruch();
      else if (werkzeug !== "auswahl") werkzeugWaehlen("auswahl");
      else if (e.target.closest?.(".kartenleiste")) fokus([...wahl][0]);
      else (wahl = new Set()), (pfeilWahl = null);
      return;
    }
    if (e.target.closest?.(".bedienung")) return; // Knöpfe behalten ihre Tasten
    const id = e.target.closest?.("[data-k]")?.dataset.k;
    const pf = e.target.closest?.("[data-pfeil]")?.dataset.pfeil;
    if (t === "enter" || t === " ") {
      if (!id && !pf) return;
      e.preventDefault();
      if (pf) (pfeilWahl = pf), (wahl = new Set());
      else if (werkzeug === "pfeil") pfeilKlick(id);
      else if (t === "enter") tippen(id);
      else umschalten(id);
      return;
    }
    if (t === "delete" || t === "backspace") {
      if (nurLesen) return;
      if (id && !wahl.has(id)) wahl = new Set([id]);
      if (pf) pfeilWahl = pf;
      if (!wahl.size && !pfeilWahl) return;
      e.preventDefault();
      return weg();
    }
    const r = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[t];
    if (!r) return;
    e.preventDefault();
    if (id && !wahl.has(id)) wahl = new Set([id]);
    if (!wahl.size || nurLesen) return void (sicht = { ...sicht, x: sicht.x - r[0] * 60, y: sicht.y - r[1] * 60 });
    if (e.shiftKey) {
      const weiter = nochmal("groesse");
      tafel.aendern(Object.fromEntries(gewaehlt.filter((k) => k.art !== "strich").map((k) => [k.id, neueGroesse(k, r[0] * 10, r[1] * 10)])), weiter);
      const ids = [...wahl];
      tick().then(() => ids.forEach(messen));
    } else {
      tafel.verschieben(geo.mitInhalt(karten, wahl), r[0] * (e.altKey ? 1 : 10), r[1] * (e.altKey ? 1 : 10), nochmal("ort"));
      if (einzige) zeigen(tafel.karte(einzige.id));
    }
  }
  function angesprungen(e) {
    const k = tafel.karte(e.target.dataset?.k);
    if (k && e.target.matches(":focus-visible")) zeigen(k);
  }

  // ---- Zwischenablage ----
  const woanders = () => hilfe || tippt || document.querySelector(".schleier") || document.activeElement?.closest?.("input,textarea,select");
  function kopieren(e) {
    if (woanders() || !wahl.size || !getSelection().isCollapsed) return;
    e.preventDefault();
    const s = tafel.ausschnitt(wahl);
    e.clipboardData.setData("text/plain", s.karten.map((k) => k.text).filter(Boolean).join("\n"));
    e.clipboardData.setData(ZWISCHENABLAGE, JSON.stringify({ ...s, org: bilder.org }));
    if (e.type === "cut" && !nurLesen) weg();
    else melde(s.karten.length === 1 ? "Kopiert." : `${s.karten.length} Karten kopiert.`);
  }
  function einfuegen(e) {
    if (nurLesen || woanders()) return;
    // Nur Bilddateien ohne Text: Aus Word oder Excel kommt zum Text auch ein Bild davon mit.
    const dateien = [...e.clipboardData.files];
    const eigen = e.clipboardData.getData(ZWISCHENABLAGE), text = e.clipboardData.getData("text/plain").trim();
    const [x, y] = mitte();
    if (!eigen && !text && dateien.length) {
      e.preventDefault();
      return void bilderDazu(dateien, x, y);
    }
    if (!eigen && !text) return;
    e.preventDefault();
    if (eigen) {
      let s = null;
      try {
        s = JSON.parse(eigen);
      } catch {
        // unlesbar: wie leer behandeln
      }
      // Bilddateien gehören zu einer Organisation, anderswo fehlten sie.
      if (s?.org !== bilder.org && Array.isArray(s?.karten)) {
        const ohne = s.karten.filter((k) => k?.art !== "bild");
        if (ohne.length < s.karten.length) melde("Bilder lassen sich nicht in eine andere Organisation kopieren. Füge dort die Bilddatei ein.");
        s.karten = ohne;
      }
      const g = s?.karten?.length ? geo.grenzen(s.karten) : null;
      const da = g && g.x * sicht.z + sicht.x < flaeche.clientWidth && (g.x + g.b) * sicht.z + sicht.x > 0 && g.y * sicht.z + sicht.y < flaeche.clientHeight && (g.y + g.h) * sicht.z + sicht.y > 0;
      const neu = tafel.einfuegen(s, g && !da ? { x: x - g.b / 2, y: y - g.h / 2 } : null);
      if (neu.size) (wahl = neu), fokus([...neu][0]);
      return;
    }
    const { b, h } = ARTEN.zettel;
    const id = tafel.anlegen("zettel", x - b / 2, y - h / 2, { text: text.replace(/\r\n?/g, "\n"), f: eintrag.farbe });
    wahl = new Set([id]);
    tick().then(() => messen(id));
    fokus(id);
  }

  // ---- Bilder ----
  let bildWahl = $state(null); // unsichtbares Datei-Feld hinter dem Werkzeug „Bild“
  const BILD_GROESSE = 360; // längste Seite auf der Tafel

  /** Bilddateien auf die Tafel legen, nebeneinander um (x, y); alles zusammen ist ein Schritt zurück. */
  async function bilderDazu(dateien, x, y) {
    const n = dateien.length;
    melde(n === 1 ? "Bild wird eingefügt …" : `${n} Bilder werden eingefügt …`);
    const { fertige: roh, fehler } = await einlagern(dateien, bilder);
    const fertige = roh.map(({ bild, b, h }) => {
      const breit = Math.max(MIN_B, Math.round(b * Math.min(1, BILD_GROESSE / Math.max(b, h))));
      return { bild, b: breit, h: Math.max(1, Math.round((h * breit) / b)) };
    });
    if (fertige.length) {
      const spalten = Math.ceil(Math.sqrt(fertige.length)), neu = [];
      const feld = BILD_GROESSE + 30;
      fertige.forEach((f, i) => {
        const mx = x + ((i % spalten) - (spalten - 1) / 2) * feld, my = y + (Math.floor(i / spalten) - (Math.ceil(fertige.length / spalten) - 1) / 2) * feld;
        neu.push(tafel.anlegen("bild", mx - f.b / 2, my - f.h / 2, f, i > 0));
      });
      wahl = new Set(neu);
      pfeilWahl = null;
      fokus(neu[0]);
    }
    melde(fehler || (n === 1 ? "Bild eingefügt." : `${n} Bilder eingefügt.`));
  }
  function gewaehlteDateien(e) {
    const dateien = [...e.currentTarget.files];
    e.currentTarget.value = ""; // dieselbe Datei darf man noch einmal wählen
    if (dateien.length) bilderDazu(dateien, ...mitte());
  }
  function abgelegt(e) {
    if (e.target.closest("textarea")) return; // Text in ein Feld ziehen bleibt möglich
    e.preventDefault();
    if (nurLesen) return;
    const dateien = [...e.dataTransfer.files];
    if (dateien.length) return bilderDazu(dateien, ...ort(e));
    // Aus dem Browser kommt oft nur eine Adresse. Die laden wir nicht: Das
    // Programm geht nicht ins Netz.
    melde("Hier kam keine Bilddatei an. Kopiere das Bild mit Rechtsklick und füge es mit Strg+V ein.");
  }

  // ---- Suche ----
  let suche = $state(null);
  let suchtext = $state("");
  let treffer = $derived.by(() => {
    const t = suchtext.trim().toLocaleLowerCase("de");
    return t ? karten.filter((k) => k.text.toLocaleLowerCase("de").includes(t)) : [];
  });
  let trefferNr = $state(0);
  function springen(n) {
    if (!treffer.length) return;
    trefferNr = (n + treffer.length) % treffer.length;
    const k = treffer[trefferNr];
    wahl = new Set([k.id]);
    pfeilWahl = null;
    const z = Math.max(sicht.z, 0.6);
    sicht = { z, x: flaeche.clientWidth / 2 - (k.x + k.b / 2) * z, y: flaeche.clientHeight / 2 - (k.y + k.h / 2) * z };
  }

  // ---- Zeichnen der Linien und der Leiste ----
  const geschoben = (k) => {
    if (versatz?.ids.has(k.id)) return { ...k, x: k.x + versatz.dx, y: k.y + versatz.dy };
    return groesse?.id === k.id ? { ...k, ...groesse } : k;
  };
  let nach = $derived(new Map(karten.map((k) => [k.id, k])));
  let linien = $derived(pfeile.map((p) => {
    const a = nach.get(p.von), b = nach.get(p.nach);
    return a && b ? { ...p, d: geo.kante(a, b) } : null;
  }).filter(Boolean));
  // Während des Ziehens nur die Pfeile an den bewegten Karten neu rechnen.
  let lose = $derived.by(() => {
    if (!versatz && !groesse) return null;
    const m = new Map(), dabei = (id) => versatz?.ids.has(id) || groesse?.id === id;
    for (const p of pfeile) if (dabei(p.von) || dabei(p.nach)) m.set(p.id, geo.kante(geschoben(nach.get(p.von)), geschoben(nach.get(p.nach))));
    return m;
  });
  let fadenlinie = $derived(pfeilVon && faden && nach.get(pfeilVon) ? geo.kante(nach.get(pfeilVon), { x: faden[0], y: faden[1], b: 0, h: 0 }) : "");

  let leisteZeigen = $derived(!nurLesen && !zieht && !tippt && werkzeug === "auswahl" && (gewaehlt.length > 0 || !!pfeilWahl));
  let leisteB = $state(0);
  let leisteH = $state(0);
  let leisteOrt = $derived.by(() => {
    let g = geo.grenzen(gewaehlt);
    if (pfeilWahl) {
      const p = pfeile.find((x) => x.id === pfeilWahl), a = nach.get(p?.von), b = nach.get(p?.nach);
      if (a && b) g = { x: (a.x + a.b / 2 + b.x + b.b / 2) / 2, y: (a.y + a.h / 2 + b.y + b.h / 2) / 2, b: 0, h: 0 };
    }
    if (!g) return "";
    const titel = gewaehlt.some((k) => k.art === "rahmen" && k.y === g.y) ? 34 * sicht.z : 0;
    const oben = g.y * sicht.z + sicht.y - titel - leisteH - 14;
    const y = oben >= 8 ? oben : Math.min(hoehe - leisteH - 8, Math.max(8, (g.y + g.h) * sicht.z + sicht.y + 14));
    const x = (g.x + g.b / 2) * sicht.z + sicht.x - leisteB / 2;
    return `left:${Math.max(8, Math.min(breite - leisteB - 8, x))}px;top:${y}px`;
  });
  let farbig = $derived(gewaehlt.length > 0 && gewaehlt.every((k) => k.art === "zettel" || k.art === "form") ? FARBEN : gewaehlt.length > 0 && gewaehlt.every((k) => k.art === "strich") ? STRICHFARBEN : null);
  let punktgroesse = $derived(Math.max(14, 28 * sicht.z));
</script>

<svelte:window onkeydown={taste} oncopy={kopieren} oncut={kopieren} onpaste={einfuegen} />

<div class="tafel" bind:clientWidth={breite} bind:clientHeight={hoehe}>
  {#if !nurLesen}
    <div class="werkzeuge bedienung" role="toolbar" aria-label="Werkzeuge" aria-orientation="vertical">
      {#each WERKZEUGE as [w, t] (w)}
        <button aria-pressed={["auswahl", "pfeil", "stift"].includes(w) ? werkzeug === w : undefined} onclick={() => werkzeugWaehlen(w)}><Symbol name={w} />{t}</button>
      {/each}
    </div>
  {/if}

  <input type="file" accept="image/*" multiple hidden aria-label="Bilddateien wählen" bind:this={bildWahl} onchange={gewaehlteDateien} />

  {#if werkzeug === "stift"}
    <div class="stiftleiste schwebt bedienung" role="toolbar" aria-label="Stift einstellen">
      {#each STRICHFARBEN as [n, f], i (n)}<button class="farbe" style="background:{f}" aria-label={`Farbe ${n}`} aria-pressed={stiftFarbe === i} onclick={() => (stiftFarbe = i)}></button>{/each}
      <span class="teiler"></span>
      {#each DICKEN as [d, n] (d)}<button class="tk" aria-pressed={dicke === d} onclick={() => (dicke = d)}>{n}</button>{/each}
    </div>
  {/if}

  <div class="zoom schwebt bedienung" role="group" aria-label="Ansicht und Suche">
    {#if !nurLesen}
      <button disabled={!kannZurueck} onclick={zurueck} title="Strg+Z">Rückgängig</button>
      <button disabled={!kannVor} onclick={vor} title="Strg+Y">Wiederholen</button>
      <span class="teiler"></span>
    {/if}
    <button aria-label="Kleiner" onclick={() => zoom(0.8)}>−</button>
    <button aria-label={`Zoom ${Math.round(sicht.z * 100)} Prozent, auf 100 Prozent stellen`} class="prozent" onclick={() => zoom(1 / sicht.z)}>{Math.round(sicht.z * 100)} %</button>
    <button aria-label="Größer" onclick={() => zoom(1.25)}>+</button>
    <button onclick={alles}>Alles zeigen</button>
    <span class="teiler"></span>
    <input
      bind:this={suche}
      type="search"
      aria-label="Auf der Tafel suchen"
      placeholder="Suchen"
      bind:value={suchtext}
      oninput={() => (trefferNr = -1)}
      onkeydown={(e) => {
        if (e.key === "Enter") springen(trefferNr + (e.shiftKey ? -1 : 1));
        if (e.key === "Escape") (suchtext = ""), fokus([...wahl][0]);
      }}
    />
    <span class="zahl" aria-live="polite">{suchtext.trim() ? (treffer.length ? `${Math.max(1, trefferNr + 1)} von ${treffer.length}` : "nichts gefunden") : ""}</span>
    <button onclick={() => (hilfe = true)}>Bedienung</button>
    {#if !gast}<button onclick={() => (festhalten = true)} disabled={!karten.length}>Als Bild oder PDF …</button>{/if}
  </div>

  <!-- role="application": Vorleseprogramme reichen die Pfeiltasten an uns weiter. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="flaeche {werkzeug}"
    class:zieht
    class:fern={sicht.z < 0.35}
    bind:this={flaeche}
    use:rad
    role="application"
    aria-label={`Tafel „${name}“, ${karten.length === 1 ? "1 Karte" : `${karten.length} Karten`}. Mit Tab von Karte zu Karte. Alle Tasten stehen unter „Bedienung“.`}
    tabindex="0"
    style:--z={ruhigZ}
    style="background-size:{punktgroesse}px {punktgroesse}px;background-position:{sicht.x}px {sicht.y}px"
    onpointerdown={runter}
    onpointermove={bewegen}
    onpointerup={hoch}
    onpointercancel={abbruch}
    onpointerleave={() => zeiger(null)}
    ondblclick={doppelklick}
    oncontextmenu={rechtsklick}
    ondragover={(e) => e.target.closest("textarea") || e.preventDefault()}
    ondrop={abgelegt}
    onfocusin={angesprungen}
  >
    <div class="welt" bind:this={welt} style="transform:translate({sicht.x}px,{sicht.y}px) scale({sicht.z})">
      {#snippet karte(k)}
        <Karte
          {k}
          bildAdresse={bilder.adresse}
          an={wahl.has(k.id)}
          start={pfeilVon === k.id}
          tippt={tippt === k.id}
          groesse={groesse?.id === k.id ? groesse : null}
          ecke={einzige?.id === k.id && !nurLesen && k.art !== "strich" && tippt !== k.id && werkzeug === "auswahl"}
          schreiben={(t) => schreiben(k.id, t)}
          fertig={(zk) => fertig(k.id, zk)}
        />
      {/snippet}
      {#each rahmen as k (k.id)}{@render karte(k)}{/each}
      <svg class="linien" aria-label="Pfeile" role="group">
        <defs><marker id="spitze" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker></defs>
        {#each linien as p (p.id)}
          <g data-pfeil={p.id} class:an={pfeilWahl === p.id} tabindex="0" role="button" aria-pressed={pfeilWahl === p.id} aria-label={`Pfeil von ${ansage(p.von)} zu ${ansage(p.nach)}`}>
            <path class="breit" d={lose?.get(p.id) ?? p.d} /><path class="linie" d={lose?.get(p.id) ?? p.d} marker-end="url(#spitze)" />
          </g>
        {/each}
        {#if fadenlinie}<path class="linie faden" d={fadenlinie} />{/if}
      </svg>
      {#each uebrige as k (k.id)}{@render karte(k)}{/each}
      {#if strich}<svg class="linien" aria-hidden="true"><path d={geo.strichPfad(strich, dicke)} fill={STRICHFARBEN[stiftFarbe][1]} /></svg>{/if}
      {#if lasso}<div class="lasso" style="left:{lasso.x}px;top:{lasso.y}px;width:{lasso.b}px;height:{lasso.h}px"></div>{/if}
    </div>
  </div>

  {#if leute.length}<LiveZeiger {leute} {sicht} />{/if}

  {#if !karten.length && !strich}
    <div class="leer"><strong>Noch leer</strong><span hidden={nurLesen}>Doppelklick legt einen Zettel an.<br />Bilder kannst du hineinziehen oder mit Strg+V einfügen.</span></div>
  {/if}

  <Unlesbar anzahl={unlesbar} />

  {#if leisteZeigen}
    <div class="kartenleiste schwebt bedienung" role="toolbar" aria-label={pfeilWahl ? "Ausgewählter Pfeil" : gewaehlt.length > 1 ? `${gewaehlt.length} ausgewählte Karten` : "Ausgewählte Karte"} bind:this={leiste} bind:offsetWidth={leisteB} bind:offsetHeight={leisteH} style={leisteOrt}>
      {#if pfeilWahl}
        <button class="tk" onclick={() => tafel.pfeilUmdrehen(pfeilWahl)}>Umdrehen</button>
      {:else}
        {#if farbig}
          {#each farbig as [n, f], i (n)}<button class="farbe" style="background:{f}" aria-label={`Farbe ${n}`} aria-pressed={gewaehlt.every((k) => k.f === i)} onclick={() => faerben(i)}></button>{/each}
          <span class="teiler"></span>
        {/if}
        {#if einzige?.art === "form"}
          {#each FORMEN as [w, n] (w)}<button class="tk" aria-pressed={einzige.form === w} onclick={() => tafel.aendern({ [einzige.id]: { form: w } })}>{n}</button>{/each}
          <span class="teiler"></span>
        {/if}
        {#if einzige && einzige.art !== "strich"}
          <button class="tk" onclick={() => tippen(einzige.id)}>{einzige.art === "rahmen" ? "Name ändern" : einzige.art === "bild" ? "Beschreiben" : "Text ändern"}</button>
        {/if}
        {#if einzige}<button class="tk" onclick={verbindenAb}>Verbinden</button>{/if}
        {#if plan && einzige && WIRD_PHASE.includes(einzige.art)}<button class="tk" onclick={() => inZeitplan(einzige.id)}>In den Zeitplan …</button>{/if}
        {#if gewaehlt.length > 1}
          <label class="ausrichten"><span class="nur-vorleser">Ausrichten</span>
            <select onchange={(e) => { ausrichten(e.currentTarget.value); e.currentTarget.value = ""; }}>
              <option value="">Ausrichten …</option>
              <option value="links">linke Kanten</option>
              <option value="mitte">Mitten untereinander</option>
              <option value="oben">obere Kanten</option>
              <option value="verteilen">nebeneinander, gleicher Abstand</option>
              <option value="untereinander">untereinander, gleicher Abstand</option>
            </select>
          </label>
        {/if}
        {#if gewaehlt.some((k) => k.art !== "rahmen")}<button class="tk" onclick={() => tafel.nachVorn(wahl)}>Nach vorn</button>{/if}
        <button class="tk" onclick={verdoppeln}>Verdoppeln</button>
      {/if}
      <button class="tk" onclick={weg}>Löschen</button>
    </div>
  {/if}

  <div class="meldung" class:da={meldung} role="status">{meldung}</div>
</div>

{#if hilfe}<TafelHilfe schliessen={() => (hilfe = false)} />{/if}
{#if festhalten}
  <Festhalten wort="Tafel" blatt={name} {projekt} auswahl={wahl.size} nachweiseFuer={(nur) => nachweise(festKarten(nur))} fertig={(pfad) => ((festhalten = false), melde(`Gespeichert: ${pfad}`))} schliessen={() => (festhalten = false)}>
    {#snippet inhalt(o)}<TafelBlatt karten={festKarten(o.nur)} {pfeile} bildAdresse={bilder.adresse} nachweise={o.nachweise} />{/snippet}
  </Festhalten>
{/if}
{#if phaseAus}<PhaseFenster titel="In den Zeitplan" knopf="Eintragen" phase={phaseAus.phase} plaene={plan.liste} planId={phaseAus.planId} speichern={plan.eintragen} schliessen={() => (phaseAus = null)} />{/if}

<style>
  .tafel{flex:1;min-height:0;position:relative;overflow:clip}
  /* overflow:clip statt hidden: Sonst scrollt der Browser die Fläche heimlich, sobald eine Karte außerhalb den Fokus bekommt. */
  .flaeche{position:absolute;inset:0;overflow:clip;background-color:#f3f7f6;background-image:radial-gradient(#c9d6d4 1.2px,transparent 1.3px);cursor:grab;touch-action:none;user-select:none}
  .flaeche:focus-visible{outline-offset:-3px}
  .flaeche.zieht{cursor:grabbing}
  .flaeche.stift,.flaeche.pfeil{cursor:crosshair}
  .stift :global(.k),.pfeil :global(.k){cursor:crosshair}
  .pfeil :global(.rahmen){pointer-events:auto}
  .welt{position:absolute;left:0;top:0;transform-origin:0 0}
  /* Weit weg kosten Schatten viel Zeit und man sieht sie nicht (Probe B0a). */
  .fern :global(.zettel){box-shadow:none}
  .linien{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}
  .linien .breit{fill:none;stroke:transparent;stroke-width:18;pointer-events:stroke;cursor:pointer}
  .linien .linie{fill:none;stroke:var(--n-text-2);stroke-width:3}
  .linien marker path{fill:context-stroke}
  .linien g:focus{outline:none}
  .linien g:focus-visible .linie{stroke:var(--marke-ziegel);stroke-width:6}
  .linien g.an .linie{stroke:var(--marke-ziegel);stroke-width:4}
  .linien .faden{stroke-dasharray:8 6;stroke:var(--marke-ziegel)}
  .lasso{position:absolute;border:calc(1.5px / var(--z)) solid var(--marke-ziegel);background:rgb(184 66 15/.08)}
  .schwebt{position:absolute;z-index:6;display:flex;align-items:center;gap:4px;background:#fff;border:1px solid var(--n-rand);border-radius:10px;padding:5px 7px;box-shadow:var(--schatten-3);font-size:var(--fs-sm)}
  .teiler{width:1px;align-self:stretch;background:var(--n-rand);margin:2px 3px}
  button{font:inherit;color:var(--n-text);border:0;background:none;border-radius:6px;cursor:pointer}
  button:hover:not(:disabled){background:var(--n-flaeche-2)}
  button:disabled{color:var(--n-muted);opacity:.65;cursor:default}
  .werkzeuge{position:absolute;z-index:5;left:14px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:2px;background:#fff;border:1px solid var(--n-rand);border-radius:12px;padding:5px;box-shadow:var(--schatten-3);max-height:calc(100% - 16px);overflow-y:auto}
  .werkzeuge button{padding:6px 9px 4px;min-width:62px;display:flex;flex-direction:column;align-items:center;gap:1px;font-size:12px;color:var(--n-text-2)}
  .werkzeuge :global(svg){width:22px;height:22px}
  button[aria-pressed="true"]:not(.farbe){background:var(--marke-ziegel-tint);color:var(--marke-ziegel-dunkel);font-weight:600}
  .stiftleiste{left:14px;bottom:14px}
  .zoom{right:14px;top:14px;max-width:calc(100% - 28px);flex-wrap:wrap;gap:2px}
  .zoom button{padding:5px 10px;min-width:34px}
  .zoom .prozent{min-width:58px;font-variant-numeric:tabular-nums}
  .zoom input{width:130px;font:inherit;color:var(--n-text);border:1px solid var(--n-muted);border-radius:6px;padding:4px 8px;background:#fff}
  .zahl{color:var(--n-text-2);font-size:var(--fs-xs);padding:0 4px}
  .zahl:empty{display:none}
  .farbe{width:26px;height:26px;border-radius:50%;border:1px solid var(--n-muted);padding:0;flex:none}
  .farbe:hover:not(:disabled){filter:brightness(.95)}
  .farbe[aria-pressed="true"]{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--marke-ziegel)}
  .kartenleiste{white-space:nowrap;max-width:calc(100% - 16px);flex-wrap:wrap}
  .tk{padding:5px 8px;font-weight:600;color:var(--marke-ziegel-dunkel)}
  .tk:hover:not(:disabled){background:var(--marke-ziegel-tint)}
  select{font:inherit;font-weight:600;color:var(--marke-ziegel-dunkel);border:1px solid var(--n-muted);border-radius:6px;padding:4px 6px;background:#fff}
  .leer{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;color:var(--n-text-2);pointer-events:none}
  .leer strong{font-size:var(--fs-lg);color:var(--n-text)}
  @media (prefers-reduced-motion:reduce){.meldung{transition:none}}
</style>
