// ============================================================
// KSK: Künstlersozialabgabe und Beiträge der Versicherten – reine
// Rechenregeln.
//
// „KSK-Beitrag“ meint zweierlei:
//  1. Künstlersozialabgabe (Auftraggeber-Seite): Wer selbstständigen
//     Künstler:innen oder Publizist:innen Honorare zahlt (z. B. als
//     Veranstalter:in), zahlt darauf einen Prozentsatz an die KSK.
//     Grundlage sind die im Kalenderjahr GEZAHLTEN Entgelte (§ 25 KSVG),
//     es zählt also das Jahr der Zahlung, nicht das Jahr der Planung.
//  2. Versichertenbeitrag (eigene Versicherung): Wer selbst über die KSK
//     versichert ist, zahlt ungefähr die Hälfte der Renten-, Kranken- und
//     Pflegeversicherung auf das GESCHÄTZTE Jahreseinkommen. Die andere
//     Hälfte trägt die KSK (aus Abgabe und Bundeszuschuss).
//
// WARUM eine eigene Datei: reine Rechnung ohne App-Bezug, damit
// tools/ksk-test.mjs sie ohne die App prüfen kann (wie kfpRechnen.js).
//
// Datenschutz (Grundprinzip 1): Die Werte stehen fest im Code. Es gibt
// keinen Abruf aus dem Netz, und hier wird nichts gespeichert.
//
// Gerechnet wird in ganzen Cent, Sätze in Tausendstel-Prozent
// (9,3 % = 9300). So entstehen keine Kommafehler. Gerundet wird
// kaufmännisch (ab einem halben Cent auf).
//
// Das Ergebnis ist eine Schätzung. Verbindlich ist der Bescheid der KSK.
// Pflege: Jedes Jahr die neuen Werte unten ergänzen, mit Quelle und
// Stand. Für ein Jahr ohne Werte melden die Funktionen das ausdrücklich
// und rechnen nicht still mit einem anderen Jahr.
// ============================================================

import { betragParsen } from "./kfpRechnen.js";

/// Wann die Werte unten zuletzt geprüft wurden.
export const WERTE_STAND = "22.11.2026";

// ---------- 1. Künstlersozialabgabe (Auftraggeber) ----------

/// Abgabesatz in Prozent und Grenzbetrag in Euro je Kalenderjahr.
/// Grenzbetrag: Wer KEIN typischer Verwerter ist (z. B. Eigenwerbung,
/// Generalklausel), ist erst abgabepflichtig, wenn alle Honorare des
/// Jahres zusammen darüber liegen. Für typische Verwerter (Veranstalter,
/// Theater, Galerien, Verlage …) gilt die Grenze nicht.
export const ABGABE_WERTE = {
  2024: { satz: 5.0, grenzbetrag: 450 },
  2025: { satz: 5.0, grenzbetrag: 700 },
  2026: { satz: 4.9, grenzbetrag: 1000 },
  2027: { satz: 5.0, grenzbetrag: 1000 },
};
export const ABGABE_QUELLE =
  "Künstlersozialkasse, kuenstlersozialkasse.de › Unternehmen und Verwerter › " +
  "Künstlersozialabgabe und › Wer ist abgabepflichtig (abgerufen 22.11.2026)";

/// Was zur Grundlage der Abgabe zählt und was nicht (§ 25 KSVG, KSK).
export const ABGABE_ZAEHLT_MIT =
  "Grundlage sind alle Honorare, die im Jahr der Zahlung an selbstständige Künstler:innen und " +
  "Publizist:innen gehen – auch an Menschen, die selbst nicht über die KSK versichert sind, und an " +
  "Künstler:innen aus dem Ausland. Nebenkosten und Auslagen, die du ihnen erstattest, zählen mit.";
export const ABGABE_ZAEHLT_NICHT =
  "Nicht dazu zählen: gesondert ausgewiesene Umsatzsteuer, Zahlungen an GmbH, e. V. und andere " +
  "juristische Personen, Zahlungen an Verwertungsgesellschaften (z. B. GEMA), Löhne von Angestellten, " +
  "steuerfreie Reisekosten und Aufwandsentschädigungen (z. B. Übungsleiter- und Ehrenamtspauschale).";

/// Unter diesem Monatsbetrag entfällt die Vorauszahlung (§ 27 Abs. 3 KSVG:
/// „40 Euro nicht übersteigt“).
export const VORAUSZAHLUNG_GRENZE = 40;

// ---------- 2. Beiträge der Versicherten ----------

/// Sätze in Prozent (ganzer Satz, nicht der halbe Anteil), Grenzen in
/// Euro pro Jahr.
///  geringfuegig      bis zu diesem Jahreseinkommen in der Regel keine
///                    Versicherungspflicht (§ 3 KSVG)
///  rvMindestJahr     Rente: mindestens nach diesem Einkommen gerechnet
///  kvMindestJahr     Kranken/Pflege: mindestens nach diesem Einkommen
///  rvGrenzeJahr      Beitragsbemessungsgrenze Rente (Deckel)
///  kvGrenzeJahr      Beitragsbemessungsgrenze Krankenversicherung (Deckel)
///  pvGrenzeJahr      Beitragsbemessungsgrenze Pflegeversicherung (Deckel);
///                    bis 2026 gleich der Kranken-Grenze, ab 2027 nicht mehr
///  vorlaeufig        Werte, die noch nicht amtlich feststehen – mit Grund.
///                    Der Hinweis erscheint nur, wenn der Wert in die
///                    Rechnung eingeht.
export const VERSICHERTE_WERTE = {
  2026: {
    quelle:
      "Künstlersozialkasse, Merkblatt „Aktuelle Werte in der Sozialversicherung für 2026“ (Stand 12.2025)",
    rv: 18.6,
    kv: 14.6,
    zusatzDurchschnitt: 2.9,
    pv: 3.6,
    pvZuschlagKinderlos: 0.6,
    pvAbschlagJeKind: 0.25,
    geringfuegig: 3900,
    rvMindestJahr: 3900,
    kvMindestJahr: 7910,
    rvGrenzeJahr: 101400,
    kvGrenzeJahr: 69750,
    pvGrenzeJahr: 69750,
    vorlaeufig: {},
  },
  2027: {
    quelle:
      "Noch kein KSK-Merkblatt für 2027. Grenzen: Sozialversicherungs-Rechengrößenverordnung 2027 " +
      "(Bezugsgröße 4.130 €/Monat); Rentensatz: Rentenversicherungsbericht 2026 der Bundesregierung; " +
      "Zusatzbeitrag: GKV-Schätzerkreis (Oktober 2026)",
    rv: 18.6,
    kv: 14.6,
    zusatzDurchschnitt: 2.9,
    pv: 3.6,
    pvZuschlagKinderlos: 0.6,
    pvAbschlagJeKind: 0.25,
    geringfuegig: 3900,
    rvMindestJahr: 3900,
    kvMindestJahr: 8260,
    rvGrenzeJahr: 106200,
    kvGrenzeJahr: 76500,
    pvGrenzeJahr: 72900,
    vorlaeufig: {
      pvGrenzeJahr:
        "Die Höchstgrenze der Pflegeversicherung 2027 (72.900 €) ist selbst abgeleitet: Das Gesetz " +
        "(§ 55 Abs. 2 SGB XI) knüpft sie an die Jahresarbeitsentgeltgrenze nach § 6 Abs. 7 SGB V. " +
        "Die Grenze der Krankenversicherung wurde 2027 dagegen zusätzlich auf 76.500 € angehoben. " +
        "Noch nicht von der KSK bestätigt.",
      zusatzDurchschnitt:
        "Der durchschnittliche Zusatzbeitrag 2027 (2,9 %) ist die Schätzung des GKV-Schätzerkreises vom Oktober 2026.",
      pvZuschlagKinderlos:
        "Pflege für Kinderlose: gerechnet mit dem geltenden Zuschlag von 0,6 Prozentpunkten. " +
        "Ein Gesetzentwurf (Kabinett 30.09.2026) sieht ab 2027 0,9 Punkte vor; dann stiege dein " +
        "Pflege-Anteil von 2,4 % auf 2,7 % des Einkommens.",
      kvMindestJahr:
        "Das Mindesteinkommen für Kranken- und Pflegeversicherung 2027 (8.260 €) ist selbst abgeleitet " +
        "(2 × Bezugsgröße 4.130 €, wie 2026: 2 × 3.955 € = 7.910 €). Die KSK hat ihre Werte für 2027 noch nicht veröffentlicht.",
    },
  },
};

/// Was diese Rechnung bewusst NICHT abdeckt (für die Anzeige).
export const NICHT_BERUECKSICHTIGT = [
  "Privat Krankenversicherte: Die KSK zahlt dann einen Zuschuss statt des Krankenkassen-Beitrags.",
  "Sonderregel Sachsen in der Pflegeversicherung.",
  "Einkommen aus einer Anstellung oder nicht-künstlerischer Selbstständigkeit neben der KSK-Versicherung.",
  "Befreiung von der Krankenversicherungspflicht für Höherverdienende.",
];

// ---------- Rechen-Helfer (ganze Cent, Tausendstel-Prozent) ----------

/// Liest eine Zahl aus einer Eingabe ("12.345,67", "12345.67 €", bei
/// Prozent auch "2,9 %"). Was keine Zahl ist ("abc"), ergibt NaN – und
/// wird damit abgelehnt, statt still als 0 gerechnet zu werden
/// (betragParsen allein macht aus Unlesbarem 0).
function zahl(wert, { prozent = false } = {}) {
  if (typeof wert === "number") return Number.isFinite(wert) ? wert : NaN;
  if (typeof wert !== "string") return NaN;
  let s = wert.replace(/€/g, "").trim();
  if (prozent) s = s.replace(/%$/, "").trim();
  s = s.replace(/\s/g, "");
  if (!/^-?\d+([.,]\d+)*$/.test(s)) return NaN;
  const n = betragParsen(s);
  return Number.isFinite(n) ? n : NaN;
}
function cent(euro) {
  return Math.round(euro * 100);
}
function einheiten(prozent) {
  return Math.round(prozent * 1000); // 9,3 % -> 9300
}
/// round(zaehler / nenner) kaufmännisch, nur für Werte >= 0 und ganze Zahlen.
function teilenGerundet(zaehler, nenner) {
  return Math.floor((2 * zaehler + nenner) / (2 * nenner));
}
function euro(centWert) {
  return centWert / 100;
}
function betragText(e) {
  return (
    new Intl.NumberFormat("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(e) + " €"
  );
}
function prozentText(p) {
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 }).format(p) + " %";
}
function jahreListe(tabelle) {
  return Object.keys(tabelle).map(Number).sort((a, b) => a - b);
}
function keineWerte(jahr, tabelle) {
  const jahre = jahreListe(tabelle);
  return {
    ok: false,
    fehler:
      `Für ${jahr} sind noch keine KSK-Werte hinterlegt ` +
      `(vorhanden: ${jahre[0]}–${jahre[jahre.length - 1]}).`,
  };
}

/// Jahre mit hinterlegten Werten (z. B. für eine Auswahlliste).
export function abgabeJahre() {
  return jahreListe(ABGABE_WERTE);
}
export function versichertenJahre() {
  return jahreListe(VERSICHERTE_WERTE);
}

// ---------- Fristen ----------

/// Fristen für Auftraggeber, bezogen auf das Jahr der Zahlung.
export function abgabeFristen(jahrEingabe) {
  const zahlungsjahr = Number(jahrEingabe);
  return [
    {
      was: "Monatliche Vorauszahlung (wenn die KSK eine festgesetzt hat)",
      wann: "jeweils bis zum 10. des Folgemonats",
      folge: "Bei verspäteter Zahlung: Säumniszuschlag von 1 % des Rückstands pro Monat.",
      grundlage: "§ 27 Abs. 2 KSVG",
    },
    {
      was: `Jahresmeldung aller ${zahlungsjahr} gezahlten Honorare an die KSK`,
      wann: `bis 31.03.${zahlungsjahr + 1}`,
      datum: `${zahlungsjahr + 1}-03-31`,
      folge: "Ohne Meldung schätzt die KSK die Summe; die Verletzung der Meldepflicht kann ein Bußgeld nach sich ziehen.",
      grundlage: "§ 27 Abs. 1 KSVG",
    },
  ];
}

/// Fristen für Versicherte im Jahr `jahr`.
export function versichertenFristen(jahrEingabe) {
  const jahr = Number(jahrEingabe);
  return [
    {
      was: "Monatsbeitrag (dein Anteil)",
      wann: "jeweils am 5. des Folgemonats",
      grundlage: "§§ 15, 16, 16a KSVG",
    },
    {
      was: `Einkommensschätzung für ${jahr + 1} an die KSK melden`,
      wann: `bis 01.12.${jahr}`,
      datum: `${jahr}-12-01`,
      folge: "Ohne Meldung schätzt die KSK dein Einkommen selbst.",
      grundlage: "§ 12 Abs. 1 KSVG",
    },
    {
      was: "Schätzung ändern, wenn sich dein Einkommen deutlich ändert",
      wann: "jederzeit; gilt ab dem 1. des Monats nach Eingang bei der KSK, nicht rückwirkend",
      grundlage: "§ 12 Abs. 3 KSVG",
    },
  ];
}

// ---------- 1. Künstlersozialabgabe berechnen ----------

/// Künstlersozialabgabe auf Honorare.
///  zahlungsjahr  Jahr, in dem die Honorare GEZAHLT werden (nicht das
///                Jahr der Planung oder der Aufführung).
///  entgelte      Summe der Honorare an selbstständige Künstler:innen und
///                Publizist:innen in Euro (Zahl oder Text wie "12.000,00").
/** @param {{ zahlungsjahr?: any, entgelte?: any }} [eingabe] */
export function kuenstlersozialabgabe({ zahlungsjahr: jahrEingabe, entgelte } = {}) {
  // Auch "2026" als Text ist ein gültiges Jahr (sonst würde "2026" + 1 zu "20261").
  const zahlungsjahr = Number(jahrEingabe);
  const w = ABGABE_WERTE[zahlungsjahr];
  if (!w) return keineWerte(zahlungsjahr, ABGABE_WERTE);
  const betrag = zahl(entgelte);
  if (!(betrag >= 0)) {
    return { ok: false, fehler: "Bitte die Summe der Honorare als Betrag ab 0 € eingeben." };
  }
  const grundlageCent = cent(betrag);
  const abgabeCent = teilenGerundet(grundlageCent * einheiten(w.satz), 100000);
  const unterGrenzbetrag = grundlageCent <= cent(w.grenzbetrag);

  const hinweise = [
    ABGABE_ZAEHLT_MIT,
    ABGABE_ZAEHLT_NICHT,
    `Grenzbetrag ${zahlungsjahr}: ${betragText(w.grenzbetrag)}. Er gilt für alle Honorare des Jahres ` +
      "zusammen (über alle Projekte) und nur, wenn du kein typischer Verwerter bist. Typische Verwerter " +
      "(Veranstalter, Theater, Galerien, Verlage …) zahlen ab dem ersten Euro.",
  ];
  if (unterGrenzbetrag) {
    hinweise.push(
      "Dieser Betrag liegt nicht über dem Grenzbetrag. Prüfe, ob du überhaupt abgabepflichtig bist – " +
        "das hängt auch von deinen anderen Projekten im selben Jahr ab."
    );
  }
  hinweise.push("Schätzung. Verbindlich ist der Bescheid der KSK.");

  return {
    ok: true,
    zahlungsjahr,
    satz: w.satz,
    grundlage: euro(grundlageCent),
    abgabe: euro(abgabeCent),
    grenzbetrag: w.grenzbetrag,
    unterGrenzbetrag,
    hinweise,
    fristen: abgabeFristen(zahlungsjahr),
    quelle: ABGABE_QUELLE,
  };
}

/// Monatliche Vorauszahlung, die die KSK für das Jahr `jahr` festsetzt:
/// ein Zwölftel der Honorare des Vorjahres × Abgabesatz von `jahr`
/// (§ 27 Abs. 3 KSVG). Bis 40 € im Monat entfällt sie.
/** @param {{ jahr?: any, vorjahresEntgelte?: any }} [eingabe] */
export function vorauszahlung({ jahr: jahrEingabe, vorjahresEntgelte } = {}) {
  const jahr = Number(jahrEingabe);
  const w = ABGABE_WERTE[jahr];
  if (!w) return keineWerte(jahr, ABGABE_WERTE);
  const betrag = zahl(vorjahresEntgelte);
  if (!(betrag >= 0)) {
    return { ok: false, fehler: "Bitte die Honorare des Vorjahres als Betrag ab 0 € eingeben." };
  }
  const monatCent = teilenGerundet(cent(betrag) * einheiten(w.satz), 100000 * 12);
  const pflicht = monatCent > cent(VORAUSZAHLUNG_GRENZE);
  const hinweise = pflicht
    ? [
        `Fällig jeweils bis zum 10. des Folgemonats. Die KSK setzt den Betrag per Bescheid fest; ` +
          `er gilt in der Regel von März ${jahr} bis Februar ${jahr + 1}.`,
        "Zahlst du im laufenden Jahr deutlich weniger Honorare, kannst du bei der KSK beantragen, " +
          "die Vorauszahlung zu senken.",
      ]
    : [
        `Höchstens ${betragText(VORAUSZAHLUNG_GRENZE)} im Monat: Es ist keine Vorauszahlung nötig. ` +
          "Die Abgabe wird nach der Jahresmeldung abgerechnet.",
      ];
  return {
    ok: true,
    jahr,
    satz: w.satz,
    monatlich: euro(monatCent),
    pflicht,
    hinweise,
    quelle: ABGABE_QUELLE,
  };
}

// ---------- 2. Versichertenbeitrag berechnen ----------

/// Monatlicher Beitrag einer über die KSK versicherten Person.
///  jahr                Beitragsjahr
///  einkommen           voraussichtliches Jahresarbeitseinkommen in Euro =
///                      Gewinn (Einnahmen minus Betriebsausgaben) aus der
///                      künstlerischen/publizistischen Arbeit
///  zusatzbeitrag       Zusatzbeitrag der eigenen Krankenkasse in Prozent
///                      (ganzer Satz, z. B. 2,69); leer = Durchschnitt
///  eltern              Hat oder hatte Kinder (auch wenn sie älter sind)
///  kinderUnter25       Anzahl der Kinder unter 25 Jahren
///  ab23                Älter als 23 (sonst kein Kinderlosen-Zuschlag)
///  trotzdemVersichert  Versichert trotz Einkommen bis 3.900 €: in den
///                      ersten drei Jahren der Tätigkeit oder höchstens
///                      zum zweiten Mal in sechs Jahren darunter (§ 3 KSVG)
/**
 * @param {{ jahr?: any, einkommen?: any, zusatzbeitrag?: any, eltern?: boolean,
 *   kinderUnter25?: any, ab23?: boolean, trotzdemVersichert?: boolean }} [eingabe]
 */
export function versichertenBeitrag({
  jahr: jahrEingabe,
  einkommen,
  zusatzbeitrag = null,
  eltern = false,
  kinderUnter25 = 0,
  ab23 = true,
  trotzdemVersichert = false,
} = {}) {
  const jahr = Number(jahrEingabe);
  const w = VERSICHERTE_WERTE[jahr];
  if (!w) return keineWerte(jahr, VERSICHERTE_WERTE);
  const e = zahl(einkommen);
  if (!Number.isFinite(e)) {
    return { ok: false, fehler: "Bitte das geschätzte Jahreseinkommen als Betrag eingeben." };
  }
  const eigenerZusatz = zusatzbeitrag !== null && zusatzbeitrag !== undefined && zusatzbeitrag !== "";
  const zusatz = eigenerZusatz ? zahl(zusatzbeitrag, { prozent: true }) : w.zusatzDurchschnitt;
  if (!(zusatz >= 0)) {
    return { ok: false, fehler: "Bitte den Zusatzbeitrag der Krankenkasse als Prozentsatz ab 0 eingeben." };
  }
  const anzahlKinder = Math.max(0, Math.floor(zahl(kinderUnter25) || 0));
  const istElternteil = Boolean(eltern) || anzahlKinder > 0;

  const hinweise = [];
  const vorlaeufigHinweis = (feld) => {
    if (w.vorlaeufig[feld]) hinweise.push(w.vorlaeufig[feld]);
  };
  const fristen = versichertenFristen(jahr);

  // Bis zur Geringfügigkeitsgrenze: in der Regel nicht versichert.
  if (e <= w.geringfuegig && !trotzdemVersichert) {
    hinweise.push(
      `Bei einem Jahreseinkommen bis ${betragText(w.geringfuegig)} besteht in der Regel keine ` +
        "Versicherungspflicht über die KSK. Ausnahmen: in den ersten drei Jahren nach Beginn der " +
        "Tätigkeit (Berufsanfänger:innen) und wenn das Einkommen höchstens zum zweiten Mal innerhalb " +
        "von sechs Jahren so niedrig ist (§ 3 KSVG)."
    );
    return {
      ok: true,
      jahr,
      status: "versicherungsfrei",
      monatlich: null,
      jaehrlich: null,
      hinweise,
      fristen,
      quelle: w.quelle,
    };
  }

  const eCent = cent(Math.max(0, e));
  const begrenzt = (wert, min, max) => Math.min(Math.max(wert, cent(min)), cent(max));
  const rvBasisCent = begrenzt(eCent, w.rvMindestJahr, w.rvGrenzeJahr);
  const kvBasisCent = begrenzt(eCent, w.kvMindestJahr, w.kvGrenzeJahr);
  // Pflege: gleiches Minimum wie Kranken, aber eigene Höchstgrenze.
  const pvBasisCent = begrenzt(eCent, w.kvMindestJahr, w.pvGrenzeJahr);

  // Pflege: halber Satz, dazu der Kinderlosen-Zuschlag (trägt die
  // versicherte Person allein) bzw. Abschläge ab dem 2. bis 5. Kind unter 25.
  const zuschlag = !istElternteil && ab23 ? w.pvZuschlagKinderlos : 0;
  const abschlaege = istElternteil ? Math.min(Math.max(anzahlKinder - 1, 0), 4) : 0;
  // „Doppelte“ Einheiten, damit auch halbe Sätze ganze Zahlen bleiben.
  const pvDoppelt =
    einheiten(w.pv) + 2 * einheiten(zuschlag) - 2 * abschlaege * einheiten(w.pvAbschlagJeKind);

  const NENNER = 100000 * 12 * 2; // Prozent-Einheiten × Monate × halber Anteil
  const rvCent = teilenGerundet(rvBasisCent * einheiten(w.rv), NENNER);
  const kvCent = teilenGerundet(kvBasisCent * einheiten(w.kv), NENNER);
  const zusatzCent = teilenGerundet(kvBasisCent * einheiten(zusatz), NENNER);
  const pvCent = teilenGerundet(pvBasisCent * pvDoppelt, NENNER);
  const summeCent = rvCent + kvCent + zusatzCent + pvCent;

  const status = eCent < cent(w.kvMindestJahr) ? "mindestbeitrag" : "versichert";

  if (eCent < cent(w.rvMindestJahr)) {
    hinweise.push(
      `Rente: Bei weniger als ${betragText(w.rvMindestJahr)} im Jahr wird mit diesem Mindesteinkommen gerechnet.`
    );
  }
  if (status === "mindestbeitrag") {
    hinweise.push(
      `Kranken- und Pflegeversicherung werden mindestens nach ${betragText(w.kvMindestJahr)} im Jahr ` +
        "berechnet (Mindestbeitrag)."
    );
    vorlaeufigHinweis("kvMindestJahr");
  }
  if (eCent > cent(w.rvGrenzeJahr)) {
    hinweise.push(`Rente: Über ${betragText(w.rvGrenzeJahr)} im Jahr steigt der Beitrag nicht weiter (Höchstbeitrag).`);
  }
  if (w.kvGrenzeJahr === w.pvGrenzeJahr) {
    if (eCent > cent(w.kvGrenzeJahr)) {
      hinweise.push(
        `Kranken- und Pflegeversicherung: Über ${betragText(w.kvGrenzeJahr)} im Jahr steigt der Beitrag nicht weiter.`
      );
    }
  } else {
    if (eCent > cent(w.kvGrenzeJahr)) {
      hinweise.push(`Krankenversicherung: Über ${betragText(w.kvGrenzeJahr)} im Jahr steigt der Beitrag nicht weiter.`);
    }
    if (eCent > cent(w.pvGrenzeJahr)) {
      hinweise.push(`Pflegeversicherung: Über ${betragText(w.pvGrenzeJahr)} im Jahr steigt der Beitrag nicht weiter.`);
    }
  }
  if (eCent > cent(w.pvGrenzeJahr)) vorlaeufigHinweis("pvGrenzeJahr");
  if (!eigenerZusatz) {
    hinweise.push(
      `Gerechnet mit dem durchschnittlichen Zusatzbeitrag von ${prozentText(w.zusatzDurchschnitt)}. ` +
        "Trag den Satz deiner Krankenkasse ein, dann wird es genauer."
    );
    vorlaeufigHinweis("zusatzDurchschnitt");
  }
  if (zuschlag > 0) vorlaeufigHinweis("pvZuschlagKinderlos");
  if (trotzdemVersichert && e <= w.geringfuegig) {
    hinweise.push("Gerechnet als versichert trotz geringen Einkommens (Berufsanfänger:in oder Ausnahme nach § 3 KSVG).");
  }
  hinweise.push(
    "Die Beiträge richten sich nach deiner Schätzung, nicht nach dem späteren tatsächlichen Einkommen. " +
      "Schätzung. Verbindlich ist der Bescheid der KSK."
  );

  return {
    ok: true,
    jahr,
    status,
    // Monatliches Einkommen, nach dem gerechnet wird (nach Mindest-/Höchstgrenze).
    grundlageMonat: {
      rente: euro(Math.round(rvBasisCent / 12)),
      kranken: euro(Math.round(kvBasisCent / 12)),
      pflege: euro(Math.round(pvBasisCent / 12)),
    },
    // Anteile der versicherten Person in Prozent.
    saetze: {
      rente: w.rv / 2,
      kranken: w.kv / 2,
      zusatz: zusatz / 2,
      pflege: pvDoppelt / 2000,
    },
    monatlich: {
      rente: euro(rvCent),
      kranken: euro(kvCent),
      zusatz: euro(zusatzCent),
      pflege: euro(pvCent),
      summe: euro(summeCent),
    },
    jaehrlich: { summe: euro(summeCent * 12) },
    hinweise,
    fristen,
    quelle: w.quelle,
  };
}
