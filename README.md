# FeelGood 7.0

Mobile Trainings-App für GitHub Pages. Ohne Build-Schritt. Die fünf Ansichten sind Routinen, Training, Verlauf, Skills und Setup.

## Routinen

Einmal „Erledigt“ entspricht einem Durchgang. Weitere Durchgänge und Korrekturen sind über die Zähler möglich. „Pause“ zählt weder als Durchgang noch als aktiver Tag. Wochen beginnen montags. Die Tagesauswahl erlaubt Nachträge. „P“ in der Wochenübersicht steht für Pause. Eigene Routinen lassen sich hinzufügen, archivieren und wiederherstellen. Die Liste enthält Beispiele ohne Vorgaben für Häufigkeit oder Belastung.

## Daten

Die Routinen liegen lokal unter `sf_habits` und sind im JSON-Export enthalten. Ältere Backups ohne dieses Feld lassen die Routinen unverändert. Die früheren Tagesbilanzen und Planmarkierungen bleiben in den Bestandsdaten und im Export. Die zugehörigen Ansichten, die Zielberechnung und der CSV/TCX-Import entfallen. Trainingseinheiten behalten die Verbrauchsschätzung und die Bluetooth-Pulsfunktion.

## Tests

`node --test tests/regression.test.cjs` (Node 20+). Für den optionalen Browser-Test Playwright und Chromium installieren und `CHROMIUM_PATH=/pfad/zu/chromium node tests/browser-smoke.cjs` ausführen.

## Design

Unter Setup → Design lässt sich jederzeit zwischen Studio, Sport und Swiss wechseln. Die Auswahl wird sofort übernommen und pro Browser unter `sf_design` gespeichert. Sie bleibt bei einem Profilimport erhalten. Studio ist die Standardeinstellung.
