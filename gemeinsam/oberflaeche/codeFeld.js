// Eingabefeld für einen Code, den ein anderes Gerät anzeigt: Es sieht beim
// Tippen genauso aus wie die Anzeige – Großbuchstaben und Bindestriche kommen
// von selbst (Wunsch des Nutzers 30.12.2026).
//
//   <input bind:value={code} use:codeFeld={EINMAL_CODE} />
//
// Weggelassen werden nur Leerzeichen und Striche. WARUM nichts sonst: Ein
// falsches Zeichen (z. B. „O“ statt „Q“) oder eines zu viel soll stehen bleiben,
// damit man den Fehler sieht. Still entfernt, entstünde ein anderer Code.
//
// Nicht verwenden, wo Groß- und Kleinschreibung zählt (Passwörter, Links).

/** Einladung, Kopplung, Übergabe: K7QF-3MXA-9TPR (uebergabe.rs code_erzeugen). */
export const EINMAL_CODE = [4, 4, 4];
/** Gründungs-Code: ABCDE-FGHIJ-KLMNO-PQRST (server/api/src/gruendung.rs). */
export const GRUENDUNGS_CODE = [5, 5, 5, 5];

// Leerzeichen aller Art, unsichtbare Zeichen aus Mails/Word und alle Striche.
const TRENNER = /[\s\u00AD\u200B-\u200D\u2060\u2010-\u2015\u2212\uFE58\uFE63\uFF0D-]/g;
const istTrenner = (z) => z !== undefined && z.replace(TRENNER, "") === "";

/** Nur die Zeichen des Codes, a–z groß. Alles andere bleibt, wie es ist. */
const kern = (text) => text.replace(TRENNER, "").replace(/[a-z]/g, (z) => z.toUpperCase());

/** Stellen, vor denen ein Bindestrich steht, z. B. [4, 8]. Nach der letzten Gruppe kommt keiner. */
const grenzen = (gruppen) => gruppen.slice(0, -1).map((_, i) => gruppen.slice(0, i + 1).reduce((a, b) => a + b, 0));

/** Code in Gruppen schreiben. Zeichen über die Länge hinaus bleiben hinten stehen. */
export function codeFormen(text, gruppen) {
  const k = kern(String(text ?? ""));
  const g = grenzen(gruppen);
  let aus = "";
  for (let i = 0; i < k.length; i++) aus += (g.includes(i) ? "-" : "") + k[i];
  return aus;
}

/**
 * Was nach einer Eingabe im Feld stehen soll. roh/stelle = Feld und Cursor
 * danach, vorher = was davor dastand, art = InputEvent.inputType.
 * -> { wert, stelle }
 */
export function codeEingabe(roh, stelle, vorher, gruppen, art = "") {
  const g = grenzen(gruppen);
  let k = kern(roh);
  let n = kern(roh.slice(0, stelle)).length; // Zeichen des Codes vor dem Cursor
  const loeschen = art.startsWith("delete") && art !== "deleteByCut";
  if (loeschen && codeFormen(k, gruppen) === vorher) {
    // Nur der Bindestrich wurde gelöscht. WARUM das Zeichen daneben mitnehmen:
    // Der Strich kommt sofort wieder – die Taste täte sonst gar nichts.
    if (art.endsWith("Forward")) k = k.slice(0, n) + k.slice(n + 1);
    else if (n > 0) k = k.slice(0, --n) + k.slice(n + 1);
  }
  let wert = codeFormen(k, gruppen);
  const nachStrich = istTrenner(roh[stelle - 1]);
  // Tippt jemand den Strich am Ende einer Gruppe selbst, bleibt er stehen.
  if (!loeschen && nachStrich && stelle === roh.length && g.includes(k.length)) wert += "-";
  let neu = n + g.filter((x) => x < n).length;
  if (nachStrich && wert[neu] === "-") neu++;
  return { wert, stelle: neu };
}

// Kennzeichen der eigenen Meldung nach Strg+Z.
const EIGEN = "codeFeldSchritt";

/** Svelte-Action für ein <input>. Verträgt sich mit bind:value. */
export function codeFeld(feld, gruppen) {
  // Eigenes Strg+Z / Strg+Y. WARUM: Der Browser merkt sich die Schritte vor dem
  // Umschreiben und setzt sie danach an falscher Stelle ein (doppelter Code).
  const stand = () => ({ wert: feld.value, stelle: feld.selectionStart ?? feld.value.length });
  let jetzt = stand();
  let zurueck = [];
  let vor = [];

  function setzen({ wert, stelle }) {
    // Nur bei einem Unterschied schreiben: Schreiben setzt den Cursor ans Ende.
    if (feld.value !== wert) {
      feld.value = wert;
      feld.setSelectionRange(stelle, stelle);
    }
    jetzt = { wert, stelle };
  }
  function anpassen(e) {
    // Während einer Zeichen-Zusammensetzung (z. B. Akzent-Taste) nicht stören.
    // EIGEN: die eigene Meldung aus schritt() – da steht schon alles richtig.
    if (e.isComposing || e.inputType === EIGEN) return;
    const vorher = jetzt;
    setzen(codeEingabe(feld.value, stand().stelle, vorher.wert, gruppen, e.inputType ?? ""));
    if (jetzt.wert !== vorher.wert) {
      zurueck.push(vorher);
      vor = [];
    }
  }
  function schritt(von, nach) {
    const ziel = von.pop();
    if (!ziel) return;
    nach.push(jetzt);
    setzen(ziel);
    feld.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: EIGEN })); // für bind:value
  }
  function taste(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const t = e.key.toLowerCase();
    if (t !== "z" && t !== "y") return;
    e.preventDefault();
    merken();
    if (t === "z" && !e.shiftKey) schritt(zurueck, vor);
    else schritt(vor, zurueck);
  }
  // Das Programm kann das Feld selbst leeren oder füllen: Dann gilt das Alte
  // nicht mehr. Sonst nur die Cursor-Stelle merken, für Strg+Z.
  function merken() {
    if (feld.value !== jetzt.wert) {
      zurueck = [];
      vor = [];
    }
    jetzt = stand();
  }
  function vorEingabe(e) {
    // „Rückgängig“ aus dem Menü der rechten Maustaste.
    if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
      e.preventDefault();
      merken();
      if (e.inputType === "historyUndo") schritt(zurueck, vor);
      else schritt(vor, zurueck);
    } else if (!e.isComposing) merken();
  }
  // capture: VOR bind:value, damit dort schon der fertige Text ankommt.
  const hoerer = [["input", anpassen, true], ["compositionend", anpassen, true], ["beforeinput", vorEingabe, false], ["keydown", taste, false]];
  for (const h of hoerer) feld.addEventListener(...h);
  return {
    update: (neu) => (gruppen = neu),
    destroy: () => hoerer.forEach((h) => feld.removeEventListener(...h)),
  };
}
