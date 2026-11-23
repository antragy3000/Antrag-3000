// ============================================================
// KSK-Helfer im Kostenplan: Honorar-Positionen markieren, und die
// Künstlersozialabgabe rechnet sich als eigene Position selbst aus.
//
// Datenmodell (Kosten-Posten im Tresor):
//   ksk: true             Honorar an selbstständige Künstler:innen. Fehlt
//                         sonst ganz (nie ksk: false), damit An und wieder
//                         Aus genau den alten Stand ergibt – sonst meldet
//                         der Kostenplan „ungespeichert“, obwohl nichts ist.
//   kskAbgabe: { jahr }   die Abgabe-Position; jahr = Jahr, in dem die
//                         Honorare GEZAHLT werden (§ 25 KSVG), null = noch
//                         zu wählen.
//
// WARUM eine ganz normale Position: Betrag (Text) und Kennung sind wie bei
// jeder anderen Ausgabe. Darum laufen Excel, Word/PDF, Teile und Belege
// ohne jede Änderung weiter; Belege einer KSK-Zahlung hängen an der Kennung.
//
// Nur die ERSTE Position mit kskAbgabe rechnet automatisch. Gezählt werden
// nur Positionen mit ksk === true (fremde Dateien, Einbruchtest O7), nie die
// Abgabe-Position selbst.
//
// Reine Logik ohne Svelte – getestet mit `npm run ksk`.
// ============================================================

import { formelAuswerten, betragFormat } from "./kfpRechnen.js";
import { kuenstlersozialabgabe, abgabeJahre } from "./ksk.js";

export const KSK_TITEL = "Künstlersozialabgabe (KSK)";

/** @param {any} x */
function istObjekt(x) {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}

/// Ist das die (automatische) Abgabe-Position?
/** @param {any} p */
export function istKskAbgabe(p) {
  return istObjekt(p) && istObjekt(p.kskAbgabe);
}

/// Ist das ein markiertes Honorar? (Die Abgabe selbst nie.)
/** @param {any} p */
export function istKskHonorar(p) {
  return istObjekt(p) && p.ksk === true && !istKskAbgabe(p);
}

/// Alle Kosten-Posten mit ihrer Nummer wie im Plan („2.3“).
/** @param {any} kfp */
function allePosten(kfp) {
  const liste = [];
  const kosten = Array.isArray(kfp?.kosten) ? kfp.kosten : [];
  kosten.forEach((/** @type {any} */ k, ki) => {
    const posten = Array.isArray(k?.posten) ? k.posten : [];
    posten.forEach((/** @type {any} */ p, pi) => {
      if (istObjekt(p)) liste.push({ posten: p, nummer: `${ki + 1}.${pi + 1}` });
    });
  });
  return liste;
}

/// Zahlungsjahr einer Abgabe-Position oder null.
/** @param {any} posten */
export function kskJahrVon(posten) {
  const jahr = Number(posten?.kskAbgabe?.jahr);
  return Number.isInteger(jahr) && jahr > 0 ? jahr : null;
}

const BETRAG_TEXT = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SATZ_TEXT = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 3 });

/// Alles, was der Kostenplan über die KSK-Abgabe wissen muss.
/// soll = { betrag, erlaeuterung } wie sie in der Abgabe-Position stehen
/// sollen, oder null, wenn (noch) nicht gerechnet werden kann – dann bleibt
/// der Betrag stehen und `fehler` sagt, warum.
/** @param {any} kfp */
export function kskStand(kfp) {
  const eintraege = allePosten(kfp);
  const abgabe = eintraege.find((e) => istKskAbgabe(e.posten)) ?? null;
  const honorare = eintraege.filter((e) => istKskHonorar(e.posten));

  let summe = 0;
  /** @type {string[]} */
  const fehlerhaft = [];
  for (const e of honorare) {
    const { wert, fehler } = formelAuswerten(e.posten.betrag);
    if (fehler || !Number.isFinite(wert)) fehlerhaft.push(e.nummer);
    else summe += wert;
  }
  // Weitere Positionen, die nach KSK-Abgabe aussehen: Gefahr doppelter Kosten.
  const aehnlich = eintraege
    .filter((e) => e !== abgabe && !istKskHonorar(e.posten))
    .filter(
      (e) =>
        istKskAbgabe(e.posten) ||
        /\bKSK\b|künstlersozial|kuenstlersozial/i.test(`${e.posten.bezeichnung ?? ""} ${e.posten.erlaeuterung ?? ""}`)
    )
    .map((e) => e.nummer);

  const stand = {
    vorhanden: abgabe !== null,
    /** @type {any} */ posten: abgabe?.posten ?? null,
    nummer: abgabe?.nummer ?? null,
    /** @type {number | null} */ jahr: null,
    anzahl: honorare.length,
    summe,
    fehlerhaft,
    aehnlich,
    /** @type {any} */ ergebnis: null,
    /** @type {{ betrag: string, erlaeuterung: string } | null} */ soll: null,
    /** @type {string | null} */ fehler: null,
  };
  if (!abgabe) return stand;

  const jahr = kskJahrVon(abgabe.posten);
  stand.jahr = jahr;
  if (jahr === null) {
    stand.fehler = "Bitte wähle das Jahr, in dem die Honorare gezahlt werden – danach richtet sich der Satz.";
    return stand;
  }
  if (fehlerhaft.length) {
    stand.fehler =
      `${fehlerhaft.length === 1 ? "In Position" : "In den Positionen"} ${fehlerhaft.join(", ")} steht eine ` +
      "Rechnung, die nicht aufgeht. Bis sie korrigiert ist, bleibt der Betrag der Abgabe unverändert.";
    return stand;
  }
  /** @type {any} */
  const ergebnis = kuenstlersozialabgabe({
    zahlungsjahr: jahr,
    entgelte: Math.max(0, Math.round(summe * 100) / 100),
  });
  if (!ergebnis.ok) {
    stand.fehler = `${ergebnis.fehler} Wähle ein anderes Jahr oder führe die Position von Hand weiter.`;
    return stand;
  }
  stand.ergebnis = ergebnis;
  stand.soll = {
    betrag: BETRAG_TEXT.format(ergebnis.abgabe),
    erlaeuterung: `${SATZ_TEXT.format(ergebnis.satz)} % auf ${betragFormat(ergebnis.grundlage)} Honorare (Satz ${jahr})`,
  };
  return stand;
}

/// Bringt Betrag und Erläuterung der Abgabe-Position auf den gerechneten
/// Stand. Schreibt NUR bei einer echten Änderung – wichtig, damit der
/// Kostenplan nicht grundlos „ungespeichert“ meldet und Svelte nicht im
/// Kreis rechnet. Liefert true, wenn sich etwas geändert hat.
/** @param {any} kfp */
export function kskAbgleichen(kfp) {
  const stand = kskStand(kfp);
  if (!stand.soll) return false;
  const p = stand.posten;
  let geaendert = false;
  if (p.betrag !== stand.soll.betrag) {
    p.betrag = stand.soll.betrag;
    geaendert = true;
  }
  if (p.erlaeuterung !== stand.soll.erlaeuterung) {
    p.erlaeuterung = stand.soll.erlaeuterung;
    geaendert = true;
  }
  return geaendert;
}

/// Legt die Abgabe-Position an, falls es noch keine gibt: in der Kategorie
/// für Abgaben (Name enthält „KSK“ oder „Abgabe“), sonst in einer neuen
/// Kategorie „Abgaben“. Ohne Teil-Zuordnung = gemeinsame Kosten, weil sie
/// auf die Honorare aller Teile fällt. Liefert true, wenn neu angelegt.
/** @param {any} kfp @param {{ id: string, jahr?: number | null }} angaben */
export function kskEinrechnen(kfp, { id, jahr = null }) {
  if (kskStand(kfp).vorhanden) return false;
  const posten = { id, bezeichnung: KSK_TITEL, erlaeuterung: "", betrag: "", kskAbgabe: { jahr: jahr ?? null } };
  const kategorie = kfp.kosten.find((/** @type {any} */ k) => /KSK|Abgabe/i.test(String(k?.name ?? "")));
  // Erst fertig bauen, dann einhängen (Svelte verfolgt nur, was über den
  // Plan selbst geändert wird).
  if (kategorie && Array.isArray(kategorie.posten)) kategorie.posten.push(posten);
  else kfp.kosten.push({ name: "Abgaben", posten: [posten] });
  return true;
}

/// „Von Hand weiterführen“: Die Position bleibt mit Betrag und Kennung (Belege
/// hängen daran), wird aber nicht mehr automatisch gerechnet.
/** @param {any} posten */
export function kskLoesen(posten) {
  if (istObjekt(posten)) delete posten.kskAbgabe;
}

/// Honorar-Markierung an/aus. Entfernt das Feld, statt false zu setzen.
/** @param {any} posten */
export function kskUmschalten(posten) {
  if (!istObjekt(posten) || istKskAbgabe(posten)) return;
  if (posten.ksk === true) delete posten.ksk;
  else posten.ksk = true;
}

/// Zahlungsjahr der Abgabe setzen ("" = noch offen).
/** @param {any} posten @param {any} wert */
export function kskJahrSetzen(posten, wert) {
  if (!istKskAbgabe(posten)) return;
  const jahr = Number(wert);
  posten.kskAbgabe.jahr = wert !== "" && Number.isInteger(jahr) ? jahr : null;
}

/// Zahlungsjahr vorschlagen: nur, wenn der Zeitraum des Projekts genau EIN
/// Jahr nennt, für das Werte hinterlegt sind. Sonst null – dann wählt man
/// selbst (lieber fragen als still falsch rechnen).
/** @param {any} zeitraum */
export function kskJahrVorschlag(zeitraum) {
  const jahre = [...new Set(String(zeitraum ?? "").match(/\b20\d{2}\b/g) ?? [])].map(Number);
  return jahre.length === 1 && abgabeJahre().includes(jahre[0]) ? jahre[0] : null;
}
