# Gemeinsamer Rahmen der performing-soft-Programme

Hier liegen die Teile der Oberfläche, die in **allen** Programmen gleich aussehen und gleich funktionieren
(Entscheidung des Nutzers 20.12.2026, Vorbild ist Antrag 3000):

| Datei | Was |
|---|---|
| `Kopfleiste.svelte` | Leiste oben: Logo, Organisation, Verbindungs-Anzeige, „Sperren“ rechts |
| `OrgAuswahl.svelte` | Organisation wechseln, hinzufügen, umbenennen (für die Kopfleiste) |
| `LeisteFuss.svelte` | unten in der Seitenleiste: Einstellungen, Sicherung, Handbuch, „Version · Update suchen“ |
| `Zahl.svelte` | die kleine Zahl „hier wartet etwas“ (Seitenleiste und Überschriften) |
| `Symbol.svelte` | die gezeichneten Symbole dazu |
| `codeFeld.js` | Eingabefeld für einen Code: Großbuchstaben und Bindestriche von selbst, wie der Code angezeigt wird |

**Warum ein gemeinsamer Ordner:** Ein Fehler wird einmal behoben und ist in allen Programmen weg. `npm run barrierefrei`
prüft diesen Ordner mit.

**Farben:** Die Teile benutzen die gemeinsamen Farben aus `design/tokens.css`. Die Farbe des Programms kommt aus drei
Werten, die jedes Programm selbst setzt:

```css
:root {
  --prog-akzent: var(--marke-beere);       /* „3000“ im Logo, Rand beim Darüberfahren */
  --prog-tint: var(--marke-beere-tint);    /* Fläche „Du bist hier“ */
  --prog-dunkel: var(--marke-beere-dunkel);/* Schrift auf der Fläche (mind. 4,5 : 1) */
}
```

**Einbinden:** Im `vite.config.js` des Programms den Ordner in `server.fs.allow` eintragen und
`resolve.dedupe: ["svelte"]` setzen (sonst lädt ein Programm mit eigenem `node_modules` Svelte zweimal).
