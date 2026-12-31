// ============================================================
// Geldbeträge: Eingabe lesen und anzeigen. Intern IMMER ganze Cent.
//
// WARUM Cent: Kommazahlen rechnen im Computer ungenau (0,1 + 0,2 ist
// nicht genau 0,3). In der Buchhaltung muss jeder Cent stimmen, darum
// wird nur mit ganzen Zahlen gerechnet – wie in ksk.js und kfpRechnen.js.
//
// Das Lesen folgt betragParsen() aus Antrag 3000 (kfpRechnen.js), ist
// aber strenger: Was nicht eindeutig ein Betrag ist, gilt als Fehler
// (null) statt still als 0 – in der Buchhaltung darf nichts geraten werden.
// ============================================================

/**
 * "1.234,56" | "1234,56" | "1234.56" | "2.500" | "12 €" -> Cent (Ganzzahl).
 * Leer, negativ, mehr als 2 Nachkommastellen oder kein Betrag -> null.
 */
export function centLesen(text) {
  let s = String(text ?? "").trim().replace(/[€\s]/g, "");
  if (s === "") return null;
  if (s.includes(",")) {
    // Deutsches Format: Punkt = Tausender, Komma = Dezimal.
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/.test(s)) return null;
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ""); // reine Tausendergruppen: 2.500
  } else if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    return null;
  }
  const [euro, nachkomma = ""] = s.split(".");
  return Number(euro) * 100 + Number((nachkomma + "00").slice(0, 2));
}

const FORMAT = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 123456 -> "1.234,56 €". Mit vorzeichen=true: "+1.234,56 €" / "−1.234,56 €". */
export function euro(cent, vorzeichen = false) {
  const betrag = FORMAT.format(Math.abs(cent) / 100) + " €";
  if (cent < 0) return "−" + betrag;
  return vorzeichen && cent > 0 ? "+" + betrag : betrag;
}

/** Cent -> Text fürs Eingabefeld, z. B. 123456 -> "1.234,56". */
export function eingabeText(cent) {
  return FORMAT.format(Math.abs(cent) / 100);
}

/** "2026-11-23" -> "23.11.2026" */
export function datumDE(iso) {
  if (!iso) return "";
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
}

/** Heutiges Datum als "JJJJ-MM-TT" (Ortszeit, nicht UTC). */
export function heute(jetzt = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}`;
}
