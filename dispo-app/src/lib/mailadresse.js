// Brauchbare Mailadresse? Eigene kleine Datei, weil Personengruppen
// (Verteileradresse) und Versand dieselbe Regel brauchen.

/**
 * Strenger als die Prüfung im Personen-Formular: Hier geht die Adresse in den
 * Kopf einer Mail. Darum keine Leer- oder Steuerzeichen und keins der Zeichen
 * , ; < > " ( ) [ ] \ – mit denen man sonst eine zweite Adresse oder eine
 * ganze Kopfzeile einschleusen könnte.
 */
// Nur einfache Zeichen (ASCII): Adressen mit Umlauten bräuchten eine
// Sonder-Kodierung, die nicht jedes Mail-Programm kann – wie in versand.rs.
export function mailOk(s) {
  if (typeof s !== "string" || s.length > 254) return false;
  if (/[^\x21-\x7e]/.test(s)) return false;
  if (/[\s,;<>"()[\]\\\u0000-\u001f\u007f]/.test(s)) return false;
  return /^[^@]+@[^@]+\.[^@.]+$/.test(s) && !s.startsWith(".") && !s.includes("..");
}
