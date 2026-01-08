# Lotto-Checker (6aus49, Spiel 77, Super 6)

Kleine, lokale Webseite (Bootstrap 5 + jQuery), die eigene Tipps speichert (LocalStorage) und Ziehungen über die Lotto.de API abfragt:

`https://www.lotto.de/api/stats/entities.lotto/draws/{timestamp}`

## Nutzung

- Öffne `index.html` im Browser (oder starte einen kleinen lokalen Webserver, z.B. `python -m http.server`).
- Tipps eingeben:
  - **6aus49**: pro Tipp 6 Zahlen (1–49) + **Superzahl** (0–9), mehrere Tipps per Komma
  - **Spiel 77**: 7 Ziffern, mehrere Tipps per Komma
  - **Super 6**: 6 Ziffern, mehrere Tipps per Komma
- Zeitraum wählen (standardmäßig letzte 7 Tage) und Mittwoch/Samstag auswählen.
- "Prüfen" klicken.

## Hinweise

- Die Seite berechnet die **Gewinnklasse** aus den Treffern (6aus49) bzw. den passenden **Endziffern** (Spiel 77/Super 6).
- Der **Gewinnbetrag** wird aus den vom API-Endpoint gelieferten Quoten/Jackpots übernommen, sofern vorhanden.
- Ohne Gewähr.
