// Rückfragen und Hinweise als eigenes Fenster in der Seite.
//
// WARUM nicht confirm() und alert(): Im Programm ersetzt das Dialog-Paket sie
// durch Fassungen, die nicht warten. confirm() zeigte gar kein Fenster, und
// `if (!confirm(…)) return;` lief immer weiter, als hätte man „Ja“ geklickt.
// Darum überall:  if (!(await fragen("Beleg löschen?", "Löschen"))) return;
// Der Aufruf ist derselbe wie in Antrag 3000 (src/lib/frage.js).
//
// Diese Datei gibt es zweimal gleich: in admin-app/ui und foerderer-app/ui.
// `npm run rueckfragen` prüft, dass beide gleich bleiben und niemand
// confirm()/alert() benutzt.

/** Überschrift und Rest: bis zum ersten „?“, sonst die erste Zeile. */
function aufteilen(text) {
  const m = String(text).match(/^([^\n?]{1,160}\?)\s*([\s\S]*)$/) ?? String(text).match(/^([^\n]{1,160})\n+([\s\S]+)$/);
  return m ? { titel: m[1].trim(), rest: m[2].trim() } : { titel: "Hinweis", rest: String(text).trim() };
}

// Fragen kommen nacheinander, nie übereinander.
let fragenReihe = Promise.resolve();

/** Frage stellen. Antwort true nur beim Klick auf den Ja-Knopf; Abbrechen,
 *  Escape und Klick daneben heißen Nein. Ohne `ja` ist es ein Hinweis mit OK. */
function fragen(text, ja) {
  const { titel, rest } = aufteilen(text);
  const antwort = fragenReihe.then(() => new Promise((fertig) => {
    // <dialog> hält den Fokus im Fenster und sperrt die Seite dahinter.
    const d = document.createElement("dialog");
    d.className = "frage";
    d.tabIndex = -1;
    d.setAttribute("aria-labelledby", "frage-titel");
    const h = document.createElement("h2");
    h.id = "frage-titel";
    h.textContent = titel;
    d.append(h);
    if (rest) {
      const p = document.createElement("p");
      p.id = "frage-text";
      p.textContent = rest;
      d.setAttribute("aria-describedby", p.id);
      d.append(p);
    }
    const reihe = document.createElement("div");
    reihe.className = "frage-knoepfe";
    const knopf = (name, klasse, wert) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.className = klasse;
      b.onclick = () => d.close(wert);
      reihe.append(b);
    };
    if (ja) knopf("Abbrechen", "zweit", "");
    knopf(ja || "OK", "primaer", ja ? "ja" : "");
    d.append(reihe);
    // Nur ein Druck, der auf dem Schleier beginnt, schließt: Wer im Fenster
    // Text markiert und daneben loslässt, soll nicht aus Versehen abbrechen.
    d.onpointerdown = (e) => {
      const r = d.getBoundingClientRect();
      const drin = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (e.target === d && !drin) { e.preventDefault(); d.close(""); }
    };
    // Escape gilt nur diesem Fenster, nicht auch dem darunter.
    d.onkeydown = (e) => { if (e.key === "Escape") e.stopPropagation(); };
    d.onclose = () => { d.remove(); fertig(d.returnValue === "ja"); };
    document.body.append(d);
    d.showModal();
    // Der Fokus steht zuerst auf dem Fenster selbst: Enter löst nichts aus,
    // der erste Tab-Schritt führt zu „Abbrechen“.
    d.focus();
  }));
  fragenReihe = antwort;
  return antwort;
}

/** Hinweis mit OK. */
function melden(text) {
  return fragen(text, "");
}
