// Kleiner XML-Leser NUR für die Tests (Node hat keinen DOMParser).
// Erzeugt denselben Baum wie domZuBaum() in src/lib/erechnung.js:
//   { name, attrs, kinder, text } – Namen ohne Präfix.
// Im Programm selbst wird der eingebaute DOMParser des Fensters benutzt.

const ENTITAETEN = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const entschluesseln = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITAETEN[e] ?? `&${e};`);
const ohnePraefix = (n) => n.slice(n.indexOf(":") + 1);

export function xmlLesen(text) {
  const wurzel = { name: "#dokument", attrs: {}, kinder: [], text: "" };
  const stapel = [wurzel];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const oben = stapel.at(-1);
    if (m[1] !== undefined) oben.text += m[1];
    else if (m[2]) {
      if (ohnePraefix(m[2]) !== oben.name) throw new Error(`XML: </${m[2]}> passt nicht zu <${oben.name}>`);
      stapel.pop();
    } else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        if (!a[1].startsWith("xmlns")) attrs[ohnePraefix(a[1])] = entschluesseln(a[2] ?? a[3]);
      }
      const k = { name: ohnePraefix(m[3]), attrs, kinder: [], text: "" };
      oben.kinder.push(k);
      if (!m[5]) stapel.push(k);
    } else if (m[6] !== undefined) oben.text += entschluesseln(m[6]);
  }
  if (stapel.length !== 1) throw new Error("XML: nicht alle Elemente geschlossen");
  return wurzel.kinder[0];
}
