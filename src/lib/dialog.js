// Gemeinsamer Baustein für alle Dialog-Fenster der App.
//
// Gebrauch: auf das Fenster-Element (nicht den grauen Schleier dahinter)
//   <div class="schleier">
//     <div class="dialog" use:alsDialog={{ schliessen }}> … </div>
//   </div>
//
// Was er tut – damit Dialoge auch mit Tastatur und Vorleseprogramm
// (Screenreader) gut bedienbar sind:
// - Das Fenster heißt für Screenreader „Dialog“ und trägt den Namen seiner
//   Überschrift (oder `name`, falls keine Überschrift da ist).
// - Beim Öffnen springt der Fokus hinein: auf ein Feld mit `autofocus`,
//   sonst auf ein Textfeld ganz oben, sonst aufs Fenster selbst. Nie auf einen
//   Knopf – sonst würde Enter z. B. sofort „Löschen“ auslösen.
// - Tab bleibt im Fenster (springt nicht in die Seite dahinter).
// - Escape und ein Klick auf den Schleier rufen `schliessen` auf. Ist
//   `schliessen` gerade null (z. B. während etwas lädt), passiert nichts.
// - Beim Schließen kehrt der Fokus zum Knopf zurück, der den Dialog
//   geöffnet hat – oder, wenn der in einem inzwischen geschlossenen Menü
//   lag, zum Knopf, der dieses Menü öffnet.
// Liegen mehrere Dialoge übereinander, reagiert nur der oberste.

/** @type {HTMLElement[]} */
const stapel = [];

const FOKUSSIERBAR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// Felder, in die man beim Öffnen direkt tippen kann. Auswahllisten und
// Datumsfelder gehören nicht dazu (dort fängt Escape die Liste ab, s. u.).
const TEXTARTEN = /^(|text|search|email|url|tel|password|number)$/;
/** @param {Element} el */
const textfeld = (el) =>
  el instanceof HTMLTextAreaElement
    ? !el.disabled && !el.readOnly
    : el instanceof HTMLInputElement && !el.disabled && !el.readOnly && TEXTARTEN.test(el.type);

const AUFKLAPPBAR = /^(date|datetime-local|month|week|time|color)$/;

/** @param {Element} el */
const sichtbar = (el) => el.getClientRects().length > 0;

// Zuletzt benutztes Element merken (per Fokus oder Klick): Schließt ein Menü
// im selben Moment, in dem der Dialog aufgeht, steht der Fokus sonst schon
// auf <body>. Dazu gleich den Knopf merken, der das Menü öffnet – solange das
// Menü noch in der Seite hängt, lässt er sich finden; danach nicht mehr.
/** @param {Element | null} el */
const menueKnopf = (el) =>
  /** @type {HTMLElement | null} */ (el?.closest('[role="menu"]')?.parentElement?.querySelector("[aria-haspopup]") ?? null);
/** @type {Element | null} */
let zuletzt = null;
/** @type {HTMLElement | null} */
let zuletztMenueKnopf = null;
/** @param {Event} e */
function merken(e) {
  const el = e.target instanceof Element ? e.target.closest(FOKUSSIERBAR) : null;
  if (!el) return;
  zuletzt = el;
  zuletztMenueKnopf = menueKnopf(el);
}
if (typeof document !== "undefined") {
  document.addEventListener("focusin", merken, true);
  document.addEventListener("click", merken, true);
}

let zaehler = 0;

/**
 * @param {HTMLElement} node
 * @param {{ schliessen?: (() => void) | null, name?: string | null }} [optionen]
 */
export function alsDialog(node, optionen = {}) {
  let schliessen = optionen.schliessen ?? null;
  let name = optionen.name ?? null;
  const aktivBeimOeffnen = document.activeElement;
  const vorher = /** @type {HTMLElement | null} */ (
    aktivBeimOeffnen && aktivBeimOeffnen !== document.body ? aktivBeimOeffnen : zuletzt
  );
  const ersatz = vorher === zuletzt ? zuletztMenueKnopf : menueKnopf(vorher);
  const schleier = node.parentElement;
  const oben = () => stapel[stapel.length - 1] === node;

  node.setAttribute("role", "dialog");
  node.setAttribute("aria-modal", "true");
  node.setAttribute("tabindex", "-1");
  node.style.outline = "none";
  stapel.push(node);

  // Name für Screenreader; Überschriften wechseln in mehrstufigen Dialogen,
  // deshalb bei jeder Änderung im Fenster neu nachsehen.
  function benennen() {
    if (name) {
      node.setAttribute("aria-label", name);
      node.removeAttribute("aria-labelledby");
      return;
    }
    const titel = node.querySelector("h1, h2, h3");
    if (!titel) return;
    if (!titel.id) titel.id = `dialog-titel-${++zaehler}`;
    if (node.getAttribute("aria-labelledby") !== titel.id) node.setAttribute("aria-labelledby", titel.id);
  }

  // Bei einem Schrittwechsel verschwindet oft der gerade gedrückte Knopf –
  // der Fokus fiele dann auf <body>. In dem Fall zurück ins Fenster holen.
  function beiAenderung() {
    benennen();
    const aktiv = document.activeElement;
    if (oben() && (!aktiv || aktiv === document.body)) node.focus({ preventScroll: true });
  }
  benennen();
  const beobachter = new MutationObserver(beiAenderung);
  beobachter.observe(node, { childList: true, subtree: true });

  // Erst nach dem Aufbau fokussieren: ein vorhandenes `autofocus` hat Vorrang.
  const zeitgeber = setTimeout(() => {
    if (!oben() || node.contains(document.activeElement)) return;
    // Ein Textfeld nur, wenn es ganz oben steht (z. B. „Name des Projekts“) –
    // ein Feld weiter unten würde das Fenster beim Öffnen wegscrollen.
    const erstes = [...node.querySelectorAll(FOKUSSIERBAR)].find(sichtbar);
    const ziel =
      /** @type {HTMLElement | null} */ (node.querySelector("[autofocus]")) ??
      (erstes && textfeld(erstes) ? /** @type {HTMLElement} */ (erstes) : node);
    ziel.focus({ preventScroll: ziel === node });
  }, 0);

  /** @param {KeyboardEvent} e */
  function taste(e) {
    if (!oben() || e.defaultPrevented || e.isComposing) return;
    if (e.key === "Escape") {
      // In Auswahllisten und Datumsfeldern schließt Escape zuerst deren
      // aufgeklappte Liste bzw. Kalender – dort den Dialog nicht mitschließen,
      // sonst gehen Eingaben verloren.
      if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && AUFKLAPPBAR.test(e.target.type))) return;
      if (schliessen) {
        e.preventDefault();
        schliessen();
      }
      return;
    }
    if (e.key !== "Tab") return;
    const liste = /** @type {HTMLElement[]} */ ([...node.querySelectorAll(FOKUSSIERBAR)].filter(sichtbar));
    const aktiv = document.activeElement;
    if (!liste.length) {
      e.preventDefault();
      node.focus();
      return;
    }
    const erstes = liste[0];
    const letztes = liste[liste.length - 1];
    const drinnen = node.contains(aktiv);
    if (e.shiftKey && (!drinnen || aktiv === erstes || aktiv === node)) {
      e.preventDefault();
      letztes.focus();
    } else if (!e.shiftKey && (!drinnen || aktiv === letztes)) {
      e.preventDefault();
      erstes.focus();
    }
  }

  // Falls der Fokus doch hinausgerät (z. B. Klick auf den Schleier): zurückholen.
  /** @param {FocusEvent} e */
  function fokusHinein(e) {
    if (oben() && e.target instanceof Node && !node.contains(e.target)) node.focus({ preventScroll: true });
  }

  // Schleier-Klick schließt nur, wenn der Klick auch dort begonnen hat –
  // wer im Fenster Text markiert und die Maus draußen loslässt, verliert
  // so nicht seine Eingaben.
  let startDraussen = false;
  /** @param {MouseEvent} e */
  const runter = (e) => (startDraussen = e.target === schleier);
  /** @param {MouseEvent} e */
  function klick(e) {
    if (e.target === schleier && startDraussen && oben() && schliessen) schliessen();
    startDraussen = false;
  }

  document.addEventListener("keydown", taste);
  document.addEventListener("focusin", fokusHinein);
  schleier?.addEventListener("mousedown", runter);
  schleier?.addEventListener("click", klick);

  return {
    /** @param {{ schliessen?: (() => void) | null, name?: string | null }} [neu] */
    update(neu = {}) {
      schliessen = neu.schliessen ?? null;
      name = neu.name ?? null;
      benennen();
    },
    destroy() {
      clearTimeout(zeitgeber);
      beobachter.disconnect();
      document.removeEventListener("keydown", taste);
      document.removeEventListener("focusin", fokusHinein);
      schleier?.removeEventListener("mousedown", runter);
      schleier?.removeEventListener("click", klick);
      const i = stapel.indexOf(node);
      const warOben = i === stapel.length - 1;
      if (i >= 0) stapel.splice(i, 1);
      if (!warOben) return;
      // Fokus zurück zum Auslöser – oder zum Menü-Knopf, wenn der Auslöser
      // mit seinem Menü verschwunden ist.
      const ziel = vorher?.isConnected ? vorher : ersatz?.isConnected ? ersatz : null;
      if (!ziel || typeof ziel.focus !== "function") return;
      // Als „zuletzt benutzt" merken, auch wenn der Fokus gerade nicht
      // ankommt (z. B. Knopf kurz gesperrt): Öffnet der Knopf im Fenster
      // gleich ein Folgefenster („Trotzdem erstellen" → Vorschau), kehrt der
      // Fokus nach dessen Schließen hierher zurück statt ins Leere.
      zuletzt = ziel;
      zuletztMenueKnopf = null;
      ziel.focus({ preventScroll: true });
    },
  };
}
