// Service Worker der Handy-Seite „Meine Termine“ (Dispo 3000, W3 Schritt 2c).
//
// Ein Service Worker ist ein kleiner Helfer, den der Browser für diese Seite
// im Hintergrund bereithält. Seine EINZIGE Aufgabe hier: die festen Dateien
// der Seite (die „Hülle“: Aufbau, Aussehen, Programm, Symbole) auf dem Handy
// merken, damit die Seite auch ohne Netz aufgeht. Den zuletzt geholten Stand
// der Termine zeigt dann seite.js aus dem Handy-Speicher (höchstens 14 Tage).
//
// Bewusst NICHT:
//  - Termine, Antworten, Abendberichte (daten/antwort/bericht), das
//    Kalender-Abo und alles andere: Diese Anfragen fasst er gar nicht an –
//    sie gehen genau wie ohne ihn direkt zum Server. Der Link-Schlüssel
//    (Kopfzeile X-Dispo-Link, Teil hinter #) kommt so nie in seine Nähe, und
//    in seiner Ablage liegen nur öffentliche Dateien, die jeder abrufen kann.
//    Ein gesperrter Link ist darum auch in der installierten App gesperrt:
//    Ob Termine kommen, entscheidet weiter allein der Server.
//  - Keine Hintergrund-Abfragen, keine Statistik, kein eigener Speicher
//    mit Persönlichem.
//
// Meldungen aufs Handy (Push B2, nur wenn auf der Seite eingeschaltet): Der
// Browser reicht eine Meldung vom Server an diesen Helfer weiter. Er zeigt
// nur die ART aus einer festen Liste („Neuer Termin“ …) – nie Text aus der
// Meldung selbst. Beim Antippen öffnet er die Seite mit „#m=<Kürzel>“; welcher
// Link dazu gehört, findet die Seite selbst heraus. Den Link kennt er nicht.
//
// Mit Netz kommt immer die neueste Fassung vom Server (und wird gemerkt).
// Nur wenn der Server nicht (rechtzeitig) antwortet, nimmt er die gemerkte.
//
// Kommt eine Datei in server/mitwirken dazu: in HUELLE eintragen – ein Test
// (dispo-app/tests/mitwirken-test.mjs) vergleicht die Liste mit dem Ordner.
// Bewusst ein einfaches Skript ohne Nachladen anderer Dateien – läuft auch
// auf älteren iPhones.

// Die Zahl hochzählen, wenn sich die Seite ändert: Dann holt das Handy alle
// Dateien auf einmal neu, statt alte und neue zu mischen. (2 = Probenablauf, PP9; 3 = Wartungs-Hinweis; 4 = Datenschutz-Text zum Probenablauf)
const ABLAGE = "dispo-mitwirken-huelle-4";
const HUELLE = [
  "./",
  "stil.css",
  "seite.js",
  "logik.js",
  "briefkasten.js",
  "hpke.js",
  "manifest.json",
  "symbol-192.png",
  "symbol-512.png",
  "apple-touch-icon.png",
];
// So lange auf den Server warten, bevor die gemerkte Fassung genommen wird
// (schlechter Empfang hängt sonst lange).
const WARTEN_MS = 5000;

const basis = () => new URL(self.registration.scope);
const adresseVon = (datei) => new URL(datei, basis()).href;

/**
 * Gehört die Anfrage zur Hülle? Dann die einheitliche Adresse (ohne ? und #),
 * unter der sie gemerkt wird – sonst null (dann mischt er sich nicht ein).
 */
function huellenAdresse(anfrage) {
  if (anfrage.method !== "GET") return null;
  const u = new URL(anfrage.url);
  const b = basis();
  if (u.origin !== b.origin) return null;
  if (u.pathname === b.pathname || u.pathname === b.pathname + "index.html") return adresseVon("./");
  for (const d of HUELLE) if (d !== "./" && u.pathname === b.pathname + d) return adresseVon(d);
  return null;
}

const holenVomServer = (adresse) => fetch(adresse, { cache: "no-cache", credentials: "omit", redirect: "error" });

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(ABLAGE)
      .then((ablage) => Promise.all(HUELLE.map((d) => holenVomServer(adresseVon(d)).then((r) => (r.ok ? ablage.put(adresseVon(d), r) : Promise.reject(new Error(d)))))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  // Ablagen älterer Fassungen dieses Helfers wegräumen.
  e.waitUntil(
    caches
      .keys()
      .then((namen) => Promise.all(namen.filter((n) => n.startsWith("dispo-mitwirken-huelle-") && n !== ABLAGE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const adresse = huellenAdresse(e.request);
  if (!adresse) return; // nicht unsere Sache: Browser macht es wie ohne Helfer
  e.respondWith(antworten(adresse));
});

async function antworten(adresse) {
  const ablage = await caches.open(ABLAGE);
  const netz = holenVomServer(adresse).then(async (r) => {
    if (r.ok) await ablage.put(adresse, r.clone());
    return r;
  });
  const gemerkt = await ablage.match(adresse);
  if (!gemerkt) return netz; // noch nichts gemerkt: wie ohne Helfer auf den Server warten
  netz.catch(() => {}); // kommt der Server zu spät, ist das kein Fehler
  const spaet = new Promise((fertig) => setTimeout(() => fertig(gemerkt), WARTEN_MS));
  return Promise.race([netz.then((r) => (r.ok ? r : gemerkt)), spaet]).catch(() => gemerkt);
}

// ---- Meldungen aufs Handy (Push B2) ---------------------------------------------
//
// Gleiche Liste wie MELDUNG_TEXT in logik.js und ARTEN im Server (Test prüft das).
const MELDUNG_TEXT = {
  termin_neu: "Neuer Termin",
  termin_geaendert: "Termin geändert",
  termin_abgesagt: "Termin abgesagt",
  vorschlag_neu: "Neuer Terminvorschlag",
  vorschlag_geaendert: "Terminvorschlag geändert",
  anfrage_neu: "Neue Anfrage",
  buchung_abgesagt: "Raumbuchung abgesagt",
};
const KUERZEL = /^[0-9a-f]{16}$/;

/** Inhalt der Meldung (vom Browser schon entschlüsselt) -> was angezeigt wird. Kaputt oder leer: neutraler Text. */
function meldungAus(daten) {
  let d = null;
  try {
    d = daten ? daten.json() : null;
  } catch {
    d = null;
  }
  const arten = [];
  if (d && Array.isArray(d.arten)) for (const a of d.arten) if (Object.prototype.hasOwnProperty.call(MELDUNG_TEXT, a) && !arten.includes(a)) arten.push(a);
  const link = d && typeof d.link === "string" && KUERZEL.test(d.link) ? d.link : "";
  return { text: arten.length ? arten.map((a) => MELDUNG_TEXT[a]).join(" · ") : "Neues von deiner Disposition", link };
}

self.addEventListener("push", (e) => {
  // Jede Meldung MUSS etwas zeigen – sonst nimmt der Browser die Erlaubnis zurück.
  const m = meldungAus(e.data);
  e.waitUntil(
    self.registration.showNotification("Dispo 3000", {
      body: `${m.text} – zum Ansehen antippen.`,
      icon: adresseVon("symbol-192.png"),
      tag: `dispo-${m.link || "neu"}`,
      renotify: true,
      data: { link: m.link },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const d = e.notification.data;
  const link = d && typeof d.link === "string" && KUERZEL.test(d.link) ? d.link : "";
  e.waitUntil(seiteOeffnen(link));
});

/** Offene Seite nach vorn holen (und ihr sagen, welcher Link) – sonst neu öffnen. */
async function seiteOeffnen(link) {
  const b = basis().href;
  const fenster = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const offen = fenster.find((c) => c.url.startsWith(b));
  if (offen) {
    await offen.focus().catch(() => {});
    if (link) offen.postMessage({ art: "dispo-meldung", link });
    return;
  }
  await self.clients.openWindow(link ? `${b}#m=${link}` : b);
}
