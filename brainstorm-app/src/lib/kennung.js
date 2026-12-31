/** Neue zufällige Kennung (16 Zeichen, a–z0–9). */
export function neueId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join("");
}
