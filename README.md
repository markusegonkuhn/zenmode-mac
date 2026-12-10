# Zenmode

Lokaler Fokus-Timer für macOS. Du schreibst auf, woran du gerade arbeitest, und Zenmode hält die Aufgabe sichtbar, bis du sie abschließt.

- Aufgabe mit Timer als kleines Overlay auf jedem Bildschirm
- Bildschirme schwärzen, die du gerade nicht brauchst
- „Bist du noch da?“ nach fünf Minuten ohne Eingabe, sonst automatische Pause
- Alle 15 Minuten Fokuszeit die Frage, ob du noch an der Aufgabe bist
- Stundenschlag und Historie aller Aufgaben
- Optional: Aufgaben aus deinem eigenen Aufgabensystem auswählen, die Fokuszeit dorthin zurückmelden und die Aufgabe beim Abschließen gleich mit abhaken
- Optionale Chrome-Erweiterung (`browser-extension/`): blendet YouTube Shorts aus und sperrt im Arbeitsmodus YouTube, Instagram und TikTok. Sie spricht nur mit der App auf `127.0.0.1`.

Alle Daten bleiben auf deinem Rechner.

## Aufgaben aus deinem Aufgabensystem (optional)

Zenmode funktioniert ohne jede Anbindung. Wer will, kann ein eigenes Aufgabensystem anschließen: Dann zeigt das Start-Fenster rechts die offenen Aufgaben zur Auswahl („Heute“ als Liste, „Board“ als Spalten nach Status), und nach dem Abschließen geht die Fokuszeit an die gewählte Aufgabe zurück.

Im Code steht dafür keine feste Adresse. Jede Person bindet ihr eigenes System an, über eine lokale Datei, die nicht im Repository liegt:

`~/Library/Application Support/zenmode-mac/task-source.json`

```json
{
  "baseUrl": "https://example.com/api/tasks",
  "token": "dein-zugangs-token",
  "assignee": "me"
}
```

| Feld | Bedeutung |
|---|---|
| `baseUrl` | Adresse der Aufgaben-Schnittstelle deines Systems |
| `token` | Wird als `Authorization: Bearer …` mitgeschickt. Bleibt im Hauptprozess, kein Fenster bekommt ihn zu sehen |
| `assignee` | Optional. Zeigt nur Aufgaben, bei denen diese Person dran ist (`nextActor`) |

Dein System muss dafür diese Schnittstelle anbieten (eigene Systeme lassen sich mit einem kleinen Adapter anpassen):

- `GET {baseUrl}?dueTo=YYYY-MM-DD&nextActor={assignee}` für „Heute“ (fällig bis heute, also auch Überfälliges)
- `GET {baseUrl}?nextActor={assignee}` für „Board“ (alle offenen)
- Beide liefern `{ "tasks": [{ "ticketId", "id", "title", "status", "dueDate" }] }`. `status` ist einer von `open`, `planning`, `in_progress`, `waiting`, `deferred` (andere Werte bekommen eine eigene Spalte).
- `POST {baseUrl}/{ticketId oder id}/time` mit `{ "minutes", "startedAt", "endedAt", "entryId" }`. `entryId` ist pro Sitzung eindeutig, so kann dein System doppelte Meldungen erkennen.
- `PATCH {baseUrl}/{ticketId oder id}` mit `{ "status": "done" }`, wenn du beim Abschließen „Erledigt, auch im Ticket“ wählst. „Nur Zen beenden“ meldet nur die Zeit, die Aufgabe bleibt offen.

Gezählt wird nur Fokuszeit ohne Pausen, Sitzungen unter einer Minute werden nicht gemeldet. Was nicht gesendet werden konnte, wartet lokal (`task-time-queue.json` im selben Ordner) und geht beim nächsten Start oder Abschluss raus, höchstens 30 Tage lang. Ohne die Datei `task-source.json` bleibt das Start-Fenster wie bisher.

## Starten

```bash
npm install
npm start
```

App bauen: `npm run dist` (Ausgabe in `release/`).

## Lizenz

MIT
