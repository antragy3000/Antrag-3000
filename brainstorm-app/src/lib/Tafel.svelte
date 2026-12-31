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
  import { ARTEN, FARBEN, hatSchriftfarbe, schriftVon, SCHRIFTFARBEN, schlechtLesbar, SEITEN, seiteVon, STRICHFARBEN, FORMEN, MIN_B, MIN_H } from "./tafel.js";
  import { zoomFaktor } from "./zoomgeste.js";
  import * as geo from "./geometrie.js";
  import { Finger } from "./finger.js";
  import { ZUG_KARTEN_MAX } from "./live.js";
  import { einlagern } from "./bildlager.js";

  // eintrag kommt aus offeneTafeln.js: {doc, sicht, farbe, hin}
  // bilder: {adresse(id), ablegen(blob)}, siehe bildlager.js
  // plan: {liste: [{id, name}], vorschlag(text, id), eintragen(phase, id), ueber(id | null)}, siehe SeiteProjekt
  // leute: [{nr, name, farbe, zeiger}] gerade auch auf dieser Tafel; zeiger(ort | null): eigener Mausort für sie,
  // beim Ziehen mit `zug` (live.js), damit die Karten bei ihnen gleich mitwandern
  // gast: Seite für Gäste im Browser (ohne „Als Bild oder PDF“, das braucht das Programm); nurLesen: nichts ändern
  let { eintrag, name, projekt = "", bilder, plan = null, leute = [], zeiger = () => {}, gast = false, nurLesen = false, handy = false } = $props();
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
  // handy: kleiner Bildschirm mit Fingern (nur Gast-Seite). Die Leiste liegt dort neben der Tafel, nicht darüber.
  const RAND = untrack(() => handy) ? { links: 12, oben: 26, rechts: 12, unten: 12 } : { links: 110, oben: 84, rechts: 30, unten: 40 };
  const ZOOM_AB = untrack(() => handy) ? geo.ZOOM_MIN_HANDY : geo.ZOOM_MIN;
  // Bricht die obere Leiste um, ist sie höher als sonst.
  const rand = () => (handy ? RAND : { ...RAND, oben: Math.max(RAND.oben, frei + 18) });
  const alles = () => (sicht = geo.allesZeigen(geo.grenzen(karten), flaeche.clientWidth, flaeche.clientHeight, rand(), ZOOM_AB));
  $effect(() => {
    if (!handy && !ansichtH) return; // die obere Leiste ist noch nicht gemessen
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
  const LESBAR = 0.9; // so groß lässt sich der Text einer Karte am Handy gut lesen
  // Am Handy bleibt die ganze Tafel im Bild, bis man selbst schiebt oder zoomt:
  // auch wenn die Adressleiste verschwindet oder die Karten erst noch kommen.
  // Nach dem Drehen beginnt es von vorn.
  $effect(() => {
    if (!handy || !breite || !hoehe) return;
    const lage = `${breite > hoehe ? "quer" : "hoch"}, ${karten.length ? "Karten" : "leer"}`;
    untrack(() => {
      if (eintrag.lage !== lage) eintrag.selbst = false;
      eintrag.lage = lage;
      if (!eintrag.selbst) alles();
      if (karten.length && !eintrag.erklaert && sicht.z < LESBAR * 0.8) {
        eintrag.erklaert = true;
        melde("Doppelt tippen zeigt eine Stelle groß.");
      }
    });
  });
  const finger = new Finger();
  const stelle = (e, r = flaeche.getBoundingClientRect()) => [e.clientX - r.left, e.clientY - r.top];
  function fingerRunter(e) {
    if (e.button) return;
    flaeche.setPointerCapture(e.pointerId);
    finger.runter(e.pointerId, ...stelle(e), e.timeStamp);
  }
  function fingerBewegen(e) {
    const neu = finger.bewegen(e.pointerId, ...stelle(e), sicht);
    if (neu === sicht) return;
    sicht = neu;
    eintrag.selbst = true;
  }
  function fingerHoch(e) {
    const was = finger.hoch(e.pointerId, e.timeStamp);
    if (!was) return;
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-k]")?.dataset.k;
    wahl = new Set(id ? [id] : []);
    if (was !== "doppelt") return;
    eintrag.selbst = sicht.z < LESBAR * 0.8;
    if (eintrag.selbst) zoom(LESBAR / sicht.z, ...stelle(e));
    else alles();
  }

  const zoom = (f, px = flaeche.clientWidth / 2, py = flaeche.clientHeight / 2) => (sicht = geo.zoomen(sicht, f, px, py, ZOOM_AB));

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
    const ob = rand().oben;
    const dy = o < ob ? ob - o : u > h ? Math.max(h - u, ob - o) : 0;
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
    faden = ueber = null;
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
  let vonAn = $state(null); // Ansatzpunkt am Anfang des entstehenden Pfeils, null = automatisch
  let ueber = $state(null); // Karte unter der Maus beim Pfeilziehen: Dort erscheinen die Ansatzpunkte
  let endZug = $state.raw(null); // {id, ende, lage} während ein Ende des Pfeils gezogen wird
  /** Ansatzpunkt unter der Maus. */
  const lageUnter = (id, [x, y], ueberall = false) => geo.lageBei(tafel.karte(id), x, y, sicht.z, ueberall);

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
      if (id) pfeilKlick(id, lageUnter(id, ort(e)));
      else pfeilVon = null;
      if (pfeilVon) greifen(e, { art: "pfeil" });
      return;
    }
    if (nurLesen) {
      wahl = new Set(id ? [id] : []);
      return greifen(e, { art: "sicht" });
    }
    const ende = e.target.closest("[data-ende]")?.dataset.ende;
    if (ende) return greifen(e, { art: "ende", id: pfeilWahl, ende });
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

  /** Den anderen zeigen, wo die Maus ist und was sie gerade zieht. Gespeichert wird davon nichts. */
  function zeigerMelden(e) {
    if (!leute.length) return;
    const [x, y] = ort(e), z = { x: Math.round(x), y: Math.round(y) };
    if (versatz && versatz.ids.size <= ZUG_KARTEN_MAX) {
      const ids = [...versatz.ids], k = tafel.karte(ids[0]);
      if (k) z.zug = { ids, x: Math.round(k.x + versatz.dx), y: Math.round(k.y + versatz.dy) };
    } else if (groesse) z.zug = { ...groesse };
    zeiger(z);
  }

  function bewegen(e) {
    if (werkzeug === "pfeil") {
      ueber = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-k]")?.dataset.k ?? null;
      if (pfeilVon) faden = ort(e);
    }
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
        for (const el of g.elemente) el.style.transition = ""; // falls eben noch jemand anderes zog
        zieht = true;
      }
      const dx = (e.clientX - g.x) / sicht.z, dy = (e.clientY - g.y) / sicht.z;
      versatz = { ids: g.ids, dx, dy };
      for (const el of g.elemente) el.style.translate = `${dx}px ${dy}px`;
      g.reiter = reiterUnter(e, g);
      plan?.ueber(g.reiter);
    } else if (g.art === "ende") {
      const p = pfeile.find((x) => x.id === g.id);
      if (!p) return;
      zieht = true;
      endZug = { id: g.id, ende: g.ende, lage: lageUnter(p[g.ende], ort(e), true) };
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
      if (id && id !== pfeilVon) pfeilKlick(id, lageUnter(id, ort(e)));
    } else if (g.art === "ende") {
      if (endZug) tafel.pfeilAnsatz(endZug.id, endZug.ende, endZug.lage);
      endZug = null;
    } else if (g.art === "lasso") lasso = null;
  }
  function abbruch() {
    for (const el of griff?.elemente ?? []) el.style.translate = "";
    plan?.ueber(null);
    griff = versatz = groesse = lasso = strich = endZug = null;
    zieht = false;
    zeiger(null); // auch bei den anderen zurück an den alten Platz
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

  function pfeilKlick(id, lage = null) {
    if (!pfeilVon) {
      pfeilVon = id;
      vonAn = lage;
      faden = null;
      return melde(`Start: ${ansage(id)}. Jetzt die zweite Karte wählen.`);
    }
    if (pfeilVon === id) return void (vonAn = lage);
    const neu = tafel.verbinden(pfeilVon, id, vonAn, lage);
    melde(neu ? `Pfeil zu ${ansage(id)} gezogen.` : "Diesen Pfeil gibt es schon.");
    pfeilVon = faden = ueber = null;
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
      else if (farbenOffen) farbenZu();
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
  let trefferNr = $state(-1); // -1: noch keiner angesprungen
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
    if (groesse?.id === k.id) return { ...k, ...groesse };
    const f = fremd.get(k.id);
    return !f ? k : f.b ? { ...k, ...f } : { ...k, x: k.x + f.dx, y: k.y + f.dy };
  };
  let nach = $derived(new Map(karten.map((k) => [k.id, k])));

  // Karten, die andere gerade ziehen, wandern hier mit (nur gezeigt, nicht gespeichert).
  const NICHTS = new Map();
  let fremd = $derived(leute.some((p) => p.zeiger?.zug) ? geo.fremdeZuege(nach, leute, (id) => versatz?.ids.has(id) || groesse?.id === id) : NICHTS);
  const wandern = new Map(); // Kennung -> gespeicherter Ort, von dem aus sie gerade versetzt gezeigt wird
  const RUHIG = matchMedia("(prefers-reduced-motion: reduce)");
  $effect(() => {
    // Weich nachziehen wie der Mauszeiger. Hat sich der gespeicherte Ort geändert
    // (losgelassen), sofort umsetzen: Sonst sähe man die Karte kurz am doppelten Weg.
    const setzen = (id, wohin) => {
      const el = element(id), k = nach.get(id), vorher = wandern.get(id);
      if (!el || versatz?.ids.has(id)) return;
      el.style.transition = RUHIG.matches || (vorher && k && (vorher.x !== k.x || vorher.y !== k.y)) ? "" : "translate .09s linear";
      el.style.translate = wohin;
    };
    for (const id of [...wandern.keys()]) {
      if (fremd.get(id)?.dx !== undefined) continue;
      setzen(id, "");
      wandern.delete(id);
      setTimeout(() => wandern.has(id) || element(id)?.style.removeProperty("transition"), 150);
    }
    for (const [id, f] of fremd) {
      if (f.dx === undefined) continue;
      setzen(id, `${f.dx}px ${f.dy}px`);
      const { x, y } = nach.get(id);
      wandern.set(id, { x, y });
    }
  });
  let linien = $derived(pfeile.map((p) => {
    const a = nach.get(p.von), b = nach.get(p.nach);
    return a && b ? { id: p.id, vonKarte: p.von, nachKarte: p.nach, ...geo.kante(a, b, p.vonAn, p.nachAn) } : null;
  }).filter(Boolean));
  // Während des Ziehens nur die Pfeile an den bewegten Karten neu rechnen.
  let lose = $derived.by(() => {
    if (!versatz && !groesse && !fremd.size && !endZug) return null;
    const m = new Map(), dabei = (id) => versatz?.ids.has(id) || groesse?.id === id || fremd.has(id);
    for (const p of pfeile) {
      const a = nach.get(p.von), b = nach.get(p.nach);
      const lage = endZug?.id === p.id ? { [endZug.ende]: endZug.lage } : {};
      if (a && b && (dabei(p.von) || dabei(p.nach) || endZug?.id === p.id)) m.set(p.id, geo.kante(geschoben(a), geschoben(b), "von" in lage ? lage.von : p.vonAn, "nach" in lage ? lage.nach : p.nachAn));
    }
    return m;
  });
  // Über einer Karte zeigt der entstehende Pfeil schon, wo er ankommen wird.
  let fadenlinie = $derived.by(() => {
    const a = nach.get(pfeilVon), b = ueber !== pfeilVon && nach.get(ueber);
    if (!a || !faden) return null;
    return b ? geo.kante(a, b, vonAn, lageUnter(ueber, faden)) : geo.kante(a, { x: faden[0], y: faden[1], b: 0, h: 0 }, vonAn);
  });
  // Griffe an beiden Enden des gewählten Pfeils und Ansatzpunkte an seinen Karten.
  let pfeilBild = $derived(pfeilWahl && !nurLesen && werkzeug === "auswahl" ? (lose?.get(pfeilWahl) ?? linien.find((p) => p.id === pfeilWahl)) : null);
  let punkte = $derived.by(() => {
    if (sicht.z < 0.35) return []; // zu klein, sie lägen übereinander
    const p = pfeilBild && pfeile.find((x) => x.id === pfeilWahl);
    const ids = werkzeug === "pfeil" ? [ueber] : p ? (endZug ? [p[endZug.ende]] : [p.von, p.nach]) : [];
    return ids.flatMap((id) => (nach.get(id) ? geo.ANSAETZE.map(([, lage]) => geo.randstelle(geschoben(nach.get(id)), lage).p) : []));
  });
  const ENDEN = [["von", "vonAn", "Anfang"], ["nach", "nachAn", "Spitze"]];

  let leisteZeigen = $derived(!nurLesen && !zieht && !tippt && werkzeug === "auswahl" && (gewaehlt.length > 0 || !!pfeilWahl));
  let leisteB = $state(0);
  let leisteH = $state(0);
  // Freier Bereich für die Kartenleiste: rechts neben den Werkzeugen, unter der oberen Leiste.
  let werkzeugeB = $state(0);
  let ansichtH = $state(0);
  let links = $derived(handy || !werkzeugeB ? 8 : 14 + werkzeugeB + 8);
  let frei = $derived(handy || !ansichtH ? 8 : 14 + ansichtH + 8);
  let leisteXY = $derived.by(() => {
    let g = geo.grenzen(gewaehlt);
    if (pfeilWahl) {
      const p = linien.find((x) => x.id === pfeilWahl);
      if (p) g = geo.grenzen([p.von, p.ziel].map(([x, y]) => ({ x, y, b: 0, h: 0 })));
    }
    if (!g) return null;
    const titel = gewaehlt.some((k) => k.art === "rahmen" && k.y === g.y) ? 34 * sicht.z : 0;
    const oben = g.y * sicht.z + sicht.y - titel - leisteH - 14;
    const unten = Math.max(frei, (g.y + g.h) * sicht.z + sicht.y + 14);
    // Ist zu wenig Platz, geht „ganz im Bild“ vor „verdeckt nichts“.
    const y = Math.max(8, Math.min(hoehe - leisteH - 8, oben >= frei ? oben : unten));
    const x = (g.x + g.b / 2) * sicht.z + sicht.x - leisteB / 2;
    return [Math.max(links, Math.min(breite - leisteB - 8, x)), y];
  });
  let leisteOrt = $derived(leisteXY ? `left:${leisteXY[0]}px;top:${leisteXY[1]}px;max-width:${Math.max(0, breite - links - 8)}px` : "");

  // ---- Farben der Karte und der Schrift zum Aufklappen, neben der Leiste statt darin (die dürfte sie abschneiden) ----
  let farbKnoepfe = $state({ karte: null, schrift: null });
  let farbArt = $state("karte"); // welche der beiden offen ist
  let farbKnopf = $derived(farbKnoepfe[farbArt]);
  let farbWahl = $state(null);
  let farbFuer = $state(""); // für diese Karten ist die Auswahl offen
  let farbB = $state(0);
  let farbH = $state(0);
  const gemeinsam = (feld) => (gewaehlt.length && gewaehlt.every((k) => feld(k) === feld(gewaehlt[0])) ? feld(gewaehlt[0]) : -1);
  let farbeDa = $derived(gemeinsam((k) => k.f ?? -1));
  let schriftDa = $derived(gemeinsam((k) => k.schrift ?? 0));
  let schriftTon = $derived(gewaehlt.length ? gemeinsam(schriftVon) : -1);
  let farbenOffen = $derived(!!farbFuer && leisteZeigen && farbFuer === [...wahl].join());
  let farbOrt = $derived.by(() => {
    if (!farbenOffen || !leisteXY || !farbKnopf) return "";
    const [x, y] = leisteXY, unter = y + leisteH + 6, drueber = y - farbH - 6;
    const top = unter + farbH + 8 <= hoehe ? unter : Math.max(8, drueber);
    return `left:${Math.max(8, Math.min(breite - farbB - 8, x + farbKnopf.offsetLeft))}px;top:${top}px`;
  });
  function farbenAuf(art) {
    if (farbenOffen && farbArt === art) return void (farbFuer = "");
    farbArt = art;
    farbFuer = [...wahl].join();
    tick().then(() => (farbWahl?.querySelector('[aria-pressed="true"]') ?? farbWahl?.querySelector("button"))?.focus());
  }
  /** Klick oder Tab woandershin schließt die Auswahl. */
  function farbenDaneben(e) {
    if (farbFuer && ![farbWahl, farbKnoepfe.karte, farbKnoepfe.schrift].some((el) => el?.contains(e.target))) farbFuer = "";
  }
  function farbenZu() {
    farbFuer = "";
    farbKnopf?.focus();
  }
  let farbig = $derived(gewaehlt.length > 0 && gewaehlt.every((k) => k.art === "zettel" || k.art === "form"));
  let gezeichnet = $derived(gewaehlt.length > 0 && gewaehlt.every((k) => k.art === "strich"));
  let beschriftet = $derived(gewaehlt.length > 0 && gewaehlt.every(hatSchriftfarbe));
  let punktgroesse = $derived(Math.max(14, 28 * sicht.z));
</script>

<svelte:window onpointerdowncapture={farbenDaneben} onfocusincapture={farbenDaneben} onkeydown={taste} oncopy={kopieren} oncut={kopieren} onpaste={einfuegen} />

<div class="tafel" class:handy bind:clientWidth={breite} bind:clientHeight={hoehe}>
  {#if !nurLesen}
    <div class="werkzeuge bedienung" role="toolbar" aria-label="Werkzeuge" aria-orientation="vertical" bind:offsetWidth={werkzeugeB}>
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

  {#if handy}
    <div class="handyleiste bedienung" role="group" aria-label="Ansicht">
      <button aria-label="Kleiner" onclick={() => ((eintrag.selbst = true), zoom(0.7))}>−</button>
      <button aria-label="Größer" onclick={() => ((eintrag.selbst = true), zoom(1.4))}>+</button>
      <button onclick={() => ((eintrag.selbst = false), alles())}>Alles zeigen</button>
    </div>
  {:else}
  <div class="zoom schwebt bedienung" role="group" aria-label="Ansicht und Suche" bind:offsetHeight={ansichtH}>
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
        if (e.key === "Enter") springen(e.shiftKey ? (trefferNr < 0 ? -1 : trefferNr - 1) : trefferNr + 1);
        if (e.key === "Escape") (suchtext = ""), fokus([...wahl][0]);
      }}
    />
    <span class="zahl" aria-live="polite">{suchtext.trim() ? (treffer.length ? trefferNr < 0 ? `${treffer.length} gefunden` : `${Math.min(trefferNr + 1, treffer.length)} von ${treffer.length}` : "nichts gefunden") : ""}</span>
    <button onclick={() => (hilfe = true)}>Bedienung</button>
    {#if !gast}<button onclick={() => (festhalten = true)} disabled={!karten.length}>Als Bild oder PDF …</button>{/if}
  </div>
  {/if}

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
    onpointerdown={handy ? fingerRunter : runter}
    onpointermove={handy ? fingerBewegen : (e) => (bewegen(e), zeigerMelden(e))}
    onpointerup={handy ? fingerHoch : (e) => (hoch(e), zeigerMelden(e))}
    onpointercancel={handy ? (e) => finger.weg(e.pointerId) : abbruch}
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
          groesse={groesse?.id === k.id ? groesse : fremd.get(k.id)?.b ? fremd.get(k.id) : null}
          ecke={einzige?.id === k.id && !nurLesen && k.art !== "strich" && tippt !== k.id && werkzeug === "auswahl"}
          schreiben={(t) => schreiben(k.id, t)}
          fertig={(zk) => fertig(k.id, zk)}
        />
      {/snippet}
      {#each rahmen as k (k.id)}{@render karte(k)}{/each}
      <svg class="linien" aria-label="Pfeile" role="group">
        {#each linien as p (p.id)}
          {@const bild = lose?.get(p.id) ?? p}
          <g data-pfeil={p.id} class:an={pfeilWahl === p.id} tabindex="0" role="button" aria-pressed={pfeilWahl === p.id} aria-label={`Pfeil von ${ansage(p.vonKarte)} zu ${ansage(p.nachKarte)}`}>
            <path class="breit" d={`${bild.d}L${bild.ziel.join(" ")}`} /><path class="linie" d={bild.d} /><path class="spitze" d={bild.spitze} />
          </g>
        {/each}
        {#if fadenlinie}<path class="linie faden" d={fadenlinie.d} /><path class="spitze faden" d={fadenlinie.spitze} />{/if}
      </svg>
      {#each uebrige as k (k.id)}{@render karte(k)}{/each}
      {#each punkte as [x, y], i (i)}<span class="ansatz" style="left:{x}px;top:{y}px" aria-hidden="true"></span>{/each}
      {#if pfeilBild}
        <span class="ende" data-ende="von" style="left:{pfeilBild.von[0]}px;top:{pfeilBild.von[1]}px" aria-hidden="true"></span>
        <span class="ende" data-ende="nach" style="left:{pfeilBild.ziel[0]}px;top:{pfeilBild.ziel[1]}px" aria-hidden="true"></span>
      {/if}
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
        {@const p = pfeile.find((x) => x.id === pfeilWahl)}
        {#each ENDEN as [ende, feld, titel] (ende)}
          <label class="ansatzwahl">{titel}
            <select value={p?.[feld] ?? ""} onchange={(e) => tafel.pfeilAnsatz(pfeilWahl, ende, e.currentTarget.value === "" ? null : Number(e.currentTarget.value))}>
              <option value="">automatisch</option>
              {#each geo.ANSAETZE as [n, lage] (lage)}<option value={lage}>{n}</option>{/each}
              {#if p?.[feld] !== undefined && !geo.ANSAETZE.some(([, l]) => l === p[feld])}<option value={p[feld]}>eigene Stelle</option>{/if}
            </select>
          </label>
        {/each}
        <span class="teiler"></span>
        <button class="tk" onclick={() => tafel.pfeilUmdrehen(pfeilWahl)}>Umdrehen</button>
      {:else}
        {#if farbig}
          <button class="schrift" bind:this={farbKnoepfe.karte} title="Farbe der Karte" aria-label={`Farbe der Karte: ${farbeDa < 0 ? "verschieden" : FARBEN[farbeDa][0]}`} aria-haspopup="true" aria-expanded={farbenOffen && farbArt === "karte"} onclick={() => farbenAuf("karte")}><span class="farbe fleck" style:background={farbeDa < 0 ? null : FARBEN[farbeDa][1]}></span><span aria-hidden="true">▾</span></button>
        {/if}
        {#if gezeichnet}
          {#each STRICHFARBEN as [n, f], i (n)}<button class="farbe" style="background:{f}" aria-label={`Farbe ${n}`} aria-pressed={gewaehlt.every((k) => k.f === i)} onclick={() => faerben(i)}></button>{/each}
          <span class="teiler"></span>
        {/if}
        {#if beschriftet}
          <button class="schrift" bind:this={farbKnoepfe.schrift} title="Schriftfarbe" aria-label={`Schriftfarbe: ${schriftDa < 0 ? "verschieden" : SCHRIFTFARBEN[schriftDa][0]}`} aria-haspopup="true" aria-expanded={farbenOffen && farbArt === "schrift"} onclick={() => farbenAuf("schrift")}><span class="a" style="--s:{schriftTon === -1 ? 'transparent' : schriftTon}">A</span><span aria-hidden="true">▾</span></button>
          {#each ["links", "mittig", "rechts"] as bild, i (bild)}<button class="seite" title={`Text ${SEITEN[i + 1][0]}`} aria-label={`Text ${SEITEN[i + 1][0]}`} aria-pressed={gewaehlt.every((k) => seiteVon(k) === i + 1)} onclick={() => tafel.textAusrichten(wahl, i + 1)}><Symbol name={bild} /></button>{/each}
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
      <span class="lesbar" role="status">{#if beschriftet && gewaehlt.some((k) => schlechtLesbar(k, karten))}Diese Schrift ist {gewaehlt.length > 1 ? "auf manchen Karten" : gewaehlt[0].art === "text" ? "an dieser Stelle" : "auf dieser Karte"} schlecht zu lesen.{/if}</span>
    </div>
  {/if}

  {#if farbenOffen}
    <div class="farbwahl schwebt bedienung" role="group" aria-label={farbArt === "karte" ? "Farbe der Karte" : "Schriftfarbe"} class:sechs={farbArt === "karte"} bind:this={farbWahl} bind:offsetWidth={farbB} bind:offsetHeight={farbH} style={farbOrt}>
      {#if farbArt === "karte"}
        {#each FARBEN as [n, f], i (n)}<button class="farbe" style="background:{f}" title={n} aria-label={`Farbe ${n}`} aria-pressed={farbeDa === i} onclick={() => (faerben(i), farbenZu())}></button>{/each}
      {:else}
      {#each SCHRIFTFARBEN as [n, f], i (n)}<button class={i ? "farbe" : "tk auto"} style={i ? `background:${f}` : ""} title={i ? n : null} aria-label={`Schriftfarbe ${n}`} aria-pressed={schriftDa === i} onclick={() => (tafel.schriftFaerben(wahl, i), farbenZu())}>{i ? "" : "Automatisch"}</button>{/each}
      {/if}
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
  .linien .spitze{fill:var(--n-text-2)}
  .linien g:focus-visible .spitze,.linien g.an .spitze,.linien .spitze.faden{fill:var(--marke-ziegel);stroke:var(--marke-ziegel);stroke-width:2;stroke-linejoin:round}
  .linien g:focus{outline:none}
  .linien g:focus-visible .linie{stroke:var(--marke-ziegel);stroke-width:6}
  .linien g.an .linie{stroke:var(--marke-ziegel);stroke-width:4}
  .linien .linie.faden{stroke-dasharray:8 6;stroke:var(--marke-ziegel)}
  .ansatz,.ende{position:absolute;translate:-50% -50%;border-radius:50%;box-sizing:border-box}
  .ansatz{width:calc(9px / var(--z));height:calc(9px / var(--z));background:#fff;border:calc(1.5px / var(--z)) solid var(--marke-ziegel);pointer-events:none}
  .ende{width:calc(18px / var(--z));height:calc(18px / var(--z));background:rgb(255 255 255/.75);border:calc(2.5px / var(--z)) solid var(--marke-ziegel);cursor:grab}
  .zieht .ende{cursor:grabbing}
  .ansatzwahl{display:flex;align-items:center;gap:5px;color:var(--n-text-2);padding-left:4px}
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
  .werkzeuge ~ .zoom{max-width:calc(100% - 128px)} /* bricht um, statt über die Werkzeuge zu laufen */
  .zoom button{padding:5px 10px;min-width:34px}
  .zoom .prozent{min-width:58px;font-variant-numeric:tabular-nums}
  .zoom input{width:130px;font:inherit;color:var(--n-text);border:1px solid var(--n-muted);border-radius:6px;padding:4px 8px;background:#fff}
  .zahl{color:var(--n-text-2);font-size:var(--fs-xs);padding:0 4px}
  .zahl:empty{display:none}
  .farbe{width:26px;height:26px;border-radius:50%;border:1px solid var(--n-muted);padding:0;flex:none}
  .farbe:hover:not(:disabled){filter:brightness(.95)}
  .farbe[aria-pressed="true"]{box-shadow:0 0 0 2px #fff,0 0 0 4px var(--marke-ziegel)}
  .schrift{display:flex;align-items:center;gap:3px;height:30px;padding:0 6px;flex:none}
  .schrift .a{font-weight:700;font-size:16px;line-height:18px;padding:0 3px;border-bottom:5px solid var(--s);box-shadow:0 1px 0 var(--n-muted)}
  .seite{width:30px;height:30px;padding:5px;flex:none;color:var(--n-text-2)}
  .seite :global(svg){display:block;width:20px;height:20px}
  .farbwahl{display:grid;grid-template-columns:repeat(7,26px);gap:9px;padding:10px;z-index:7}
  .farbwahl.sechs{grid-template-columns:repeat(6,26px)}
  .fleck{display:block;width:22px;height:22px}
  .farbwahl .auto{grid-column:1/-1;justify-self:start}
  /* width:0 – der Hinweis soll die Leiste nicht breiter machen, nur eine zweite Zeile füllen. */
  .lesbar{width:0;min-width:100%;padding:2px 6px;color:var(--n-text)}
  .lesbar:empty{display:none}
  /* max-content: Die Breite hängt sonst davon ab, wie weit rechts die Leiste gerade steht. */
  .kartenleiste{white-space:nowrap;width:max-content;flex-wrap:wrap;max-height:calc(100% - 16px);overflow-y:auto}
  .tk{padding:5px 8px;font-weight:600;color:var(--marke-ziegel-dunkel)}
  .tk:hover:not(:disabled){background:var(--marke-ziegel-tint)}
  select{font:inherit;font-weight:600;color:var(--marke-ziegel-dunkel);border:1px solid var(--n-muted);border-radius:6px;padding:4px 6px;background:#fff}
  .leer{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;color:var(--n-text-2);pointer-events:none}
  .leer strong{font-size:var(--fs-lg);color:var(--n-text)}
  /* Handy: Leiste unter der Tafel, quer rechts daneben, damit sie nichts verdeckt. */
  .handy{display:flex;flex-direction:column}
  .handy .flaeche{position:relative;inset:auto;flex:1;min-width:0;min-height:0;-webkit-user-select:none;-webkit-touch-callout:none}
  .handyleiste{order:1;flex:none;z-index:6;display:flex;gap:6px;padding:4px 10px;background:#fff;border-top:1px solid var(--n-rand)}
  .handyleiste button{min-width:52px;min-height:44px;font-weight:600;font-size:16px;background:var(--n-flaeche-2)}
  .handyleiste button:last-child{flex:1}
  .handy .meldung{bottom:66px}
  @media (orientation:landscape){
    .handy{flex-direction:row}
    .handyleiste{flex-direction:column;width:76px;padding:6px;border-top:0;border-left:1px solid var(--n-rand)}
    .handyleiste button:last-child{flex:none;min-height:56px;line-height:1.2}
  }
  @media (prefers-reduced-motion:reduce){.meldung{transition:none}}
</style>
