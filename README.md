# Zenmode

Lokaler Fokus-Timer für macOS. Du schreibst auf, woran du gerade arbeitest, und Zenmode hält die Aufgabe sichtbar, bis du sie abschließt.

- Aufgabe mit Timer als kleines Overlay auf jedem Bildschirm
- Bildschirme schwärzen, die du gerade nicht brauchst
- „Bist du noch da?“ nach fünf Minuten ohne Eingabe, sonst automatische Pause
- Alle 15 Minuten Fokuszeit die Frage, ob du noch an der Aufgabe bist
- Stundenschlag und Historie aller Aufgaben
- Optionale Chrome-Erweiterung (`browser-extension/`): blendet YouTube Shorts aus und sperrt im Arbeitsmodus YouTube, Instagram und TikTok. Sie spricht nur mit der App auf `127.0.0.1`.

Alle Daten bleiben auf deinem Rechner.

## Starten

```bash
npm install
npm start
```

App bauen: `npm run dist` (Ausgabe in `release/`).

## Lizenz

MIT
