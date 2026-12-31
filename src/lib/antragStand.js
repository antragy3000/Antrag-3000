// ============================================================
// Antrags-Seite: die Regeln hinter „Was fehlt noch?", dem Geld-Auszug
// und der Abrechnungs-Karte nach einer Zusage.
//   - wasFehlt:     offene Punkte EINES Antrags (aus vorhandenen Daten)
//   - geldStand:    beantragter Betrag, Anteil, Bilanz – nur gelesen,
//                   bearbeitet wird im Kostenplan (eine Quelle)
//   - nachweisStand: Soll, Zugeordnetes und Nachweis-Frist der Geldquelle
//
// Reine Logik ohne Svelte – darum mit `npm run antragstand` testbar.
// Speichert nichts und legt keine neuen Felder an.
// ============================================================

import { seitenSumme, differenz } from "./kfpRechnen.js";
import { abdeckungVon, teilKostenSumme, teilAntragHinweise } from "./teilantrag.js";
import { antragBeantragt } from "./gruppenUebersicht.js";
import { quelleSoll, zugeordnetJeQuelle } from "./abrechnung.js";
import { tageBis } from "./termine.js";
import { tageText, FRIST_NOCH_OFFEN } from "./uebersicht.js";
import { ANTRAG_STANDARD } from "./status.js";

const ISO_TAG_RE = /^\d{4}-\d{2}-\d{2}$/;

/// Bei diesen Status wird am Antrag noch gearbeitet. Abgeschickt, Zusage und
/// Absage haben eigene Karten; dort zählt nur noch, was angefragt werden muss
/// (z. B. eine nachzureichende Unterlage) – genau wie auf der Übersicht.
export const IN_ARBEIT = ["in_bearbeitung", "nachbessern", "anderer"];

/** @param {string} iso */
function datumText(iso) {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
}

/// „a, b, c und 2 weitere"
/** @param {string[]} namen */
function namenListe(namen, max = 3) {
  const n = namen.map((x) => (x || "").trim() || "(ohne Namen)");
  if (n.length <= max) return n.join(", ");
  return `${n.slice(0, max).join(", ")} und ${n.length - max} weitere`;
}

/** @param {number} n @param {string} eins @param {string} mehr */
function zahlWort(n, eins, mehr) {
  return n === 1 ? `1 ${eins}` : `${n} ${mehr}`;
}

/** @param {number} x */
function euro(x) {
  return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(Math.round(Math.abs(x))) + " €";
}

/// Die nächste noch kommende Frist des Antrags (offiziell oder eigene).
/// Liefert { titel, datum, tage } oder null.
/**
 * @param {any} antrag
 * @param {Date} heute
 */
export function naechsteFrist(antrag, heute = new Date()) {
  const kandidaten = [];
  for (const d of antrag?.offizielleFristen ?? []) {
    if (typeof d === "string" && ISO_TAG_RE.test(d)) kandidaten.push({ titel: "Einreichfrist", datum: d });
  }
  for (const e of antrag?.eigeneFristen ?? []) {
    const datum = typeof e === "string" ? e : e?.datum;
    const titel = typeof e === "string" ? "" : e?.titel;
    if (typeof datum === "string" && ISO_TAG_RE.test(datum)) kandidaten.push({ titel: titel || "Eigene Frist", datum });
  }
  const kommend = kandidaten
    .map((k) => ({ ...k, tage: tageBis(k.datum, heute) }))
    .filter((k) => k.tage >= 0)
    .sort((a, b) => a.tage - b.tage);
  return kommend[0] ?? null;
}

/// Was fehlt noch an diesem Antrag? Liste von { art, text, ziel }.
///   art:  "status" | "frist" | "unterlagen" | "datei" | "anfragen" | "kostenplan" | "abdeckung"
///   ziel: wohin der Link springt – "unterlagen" | "kostenplan" | "geld" | null
/// Alles, was die Übersicht unter „Als Nächstes" zu diesem Antrag zeigt
/// (nachbessern, „muss angefragt werden", Frist), steht hier ebenfalls –
/// beide Stellen können sich darum nie widersprechen.
/**
 * @param {{ antrag: any, kfp?: any, foerderId: string, bausteine?: any[], heute?: Date }} p
 */
export function wasFehlt({ antrag, kfp = null, foerderId, bausteine = [], heute = new Date() }) {
  const status = antrag?.status ?? ANTRAG_STANDARD;
  /** @type {any[]} */
  const check = Array.isArray(antrag?.checkliste) ? antrag.checkliste : [];
  const anfragen = check.filter((p) => p?.status === "anfragen");
  /** @type {{ art: string, text: string, ziel: string | null }[]} */
  const liste = [];
  const anfragenPunkt = () => {
    if (anfragen.length) {
      liste.push({ art: "anfragen", text: `Noch anzufragen: ${namenListe(anfragen.map((p) => p.text))}`, ziel: "unterlagen" });
    }
  };
  if (!IN_ARBEIT.includes(status)) {
    anfragenPunkt();
    return liste;
  }

  if (status === "nachbessern") {
    liste.push({ art: "status", text: "Der Förderer möchte Nachbesserungen – Antrag überarbeiten und neu einreichen", ziel: null });
  }
  if (FRIST_NOCH_OFFEN.includes(status)) {
    const f = naechsteFrist(antrag, heute);
    if (f) liste.push({ art: "frist", text: `${f.titel} ${tageText(f.tage)} (${datumText(f.datum)})`, ziel: null });
  }

  if (check.length === 0) {
    liste.push({ art: "unterlagen", text: "Noch keine Unterlagen eingetragen", ziel: "unterlagen" });
  } else {
    const offen = check.filter((p) => p?.status !== "abgeschlossen" && p?.status !== "anfragen");
    const ohneDatei = check.filter((p) => p?.status === "abgeschlossen" && !(p?.datei || "").trim());
    anfragenPunkt();
    if (offen.length) {
      liste.push({
        art: "unterlagen",
        text: `${zahlWort(offen.length, "Unterlage", "Unterlagen")} noch nicht fertig: ${namenListe(offen.map((p) => p.text))}`,
        ziel: "unterlagen",
      });
    }
    if (ohneDatei.length) {
      liste.push({
        art: "datei",
        text: `${zahlWort(ohneDatei.length, "fertige Unterlage", "fertige Unterlagen")} ohne Datei (fürs Antrags-PDF nötig): ${namenListe(ohneDatei.map((p) => p.text))}`,
        ziel: "unterlagen",
      });
    }
  }

  const g = geldStand({ kfp, foerderId, antrag, bausteine });
  if (g.leer) {
    liste.push({ art: "kostenplan", text: "Noch kein Kostenplan angelegt", ziel: "kostenplan" });
  } else {
    if (g.nichtsAbgedeckt) {
      liste.push({ art: "abdeckung", text: "Kein Teil gewählt, den dieser Antrag abdeckt", ziel: "geld" });
    }
    if (!g.verknuepft) {
      liste.push({ art: "kostenplan", text: "Im Kostenplan steht noch keine Zeile für diesen Förderer", ziel: "kostenplan" });
    }
    if (g.bilanz !== null && Math.abs(g.bilanz) >= 0.005) {
      const was = g.bilanz < 0 ? `${euro(g.bilanz)} Fehlbedarf` : `${euro(g.bilanz)} Überdeckung`;
      liste.push({ art: "kostenplan", text: `Kostenplan nicht ausgeglichen: ${was}`, ziel: "kostenplan" });
    }
  }
  return liste;
}

/// Geld-Auszug für die Antrags-Seite (nur lesen).
///   leer:        noch kein Kostenplan (keine Kosten, keine Finanzierung)
///   kosten:      Kosten, die dieser Antrag abdeckt (ganzes Projekt oder Teile)
///   gesamt:      Gesamtkosten des Projekts
///   beantragt:   eingeplanter Betrag für diesen Förderer (ohne Zeile: der
///                Fehlbetrag, den auch das Antrags-PDF einsetzt)
///   verknuepft:  gibt es im Kostenplan eine Zeile für diesen Förderer?
///   anteil:      beantragt / kosten (0…1) oder null
///   bilanz:      Finanzierung − Kosten des ganzen Plans (null ohne Plan)
///   teile:       abgedeckte Teile (null = ganzes Projekt)
/**
 * @param {{ kfp?: any, foerderId: string, antrag?: any, bausteine?: any[] }} p
 */
export function geldStand({ kfp = null, foerderId, antrag = null, bausteine = [] }) {
  const kostenListe = kfp?.kosten ?? [];
  const finanzListe = kfp?.finanzierung ?? [];
  const gesamt = seitenSumme(kostenListe);
  const leer = !kfp || (gesamt === 0 && seitenSumme(finanzListe) === 0);
  const teile = abdeckungVon(antrag, bausteine);
  const kosten = teile === null ? gesamt : teilKostenSumme(kostenListe, teile, bausteine);
  const verknuepft = finanzListe.some((/** @type {any} */ k) =>
    (k.posten ?? []).some((/** @type {any} */ p) => (p.foerderId || "") === foerderId)
  );
  const beantragt = leer ? 0 : antragBeantragt(kfp, foerderId, antrag, bausteine);
  const hinweise = kfp && teile !== null ? teilAntragHinweise(kfp, teile, bausteine) : null;
  return {
    leer,
    kosten,
    gesamt,
    beantragt,
    verknuepft,
    anteil: kosten > 0 ? beantragt / kosten : null,
    bilanz: leer ? null : differenz(kfp),
    teile,
    nichtsAbgedeckt: !!hinweise?.nichtsAbgedeckt,
  };
}

/// Stand der Abrechnung für einen Förderer nach der Zusage: die Geldquelle
/// mit seiner foerderId. null, wenn es (noch) keine gibt.
/**
 * @param {{ abrechnung?: any, foerderId: string, heute?: Date }} p
 */
export function nachweisStand({ abrechnung = null, foerderId, heute = new Date() }) {
  const q = (abrechnung?.quellen ?? []).find((/** @type {any} */ x) => x?.foerderId === foerderId);
  if (!q) return null;
  const frist = typeof q.nachweisFrist === "string" && ISO_TAG_RE.test(q.nachweisFrist) ? q.nachweisFrist : "";
  return {
    quelleId: q.id,
    name: q.name || "",
    soll: quelleSoll(q),
    zugeordnet: zugeordnetJeQuelle(abrechnung?.belege ?? []).get(q.id) ?? 0,
    nachweisFrist: frist,
    fristText: frist ? `${datumText(frist)} (${tageText(tageBis(frist, heute))})` : "",
  };
}
