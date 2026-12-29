# FeelGood 7.1

Mobile Trainings-App für GitHub Pages. Ohne Build-Schritt. Die fünf Ansichten sind Routinen, Training, Verlauf, Skills und Setup.

## Routinen

Je Routine kann die Einheit Dauer (Sekunden), Wiederholungen oder Erledigt gewählt und später geändert werden. Jeder Eintrag zählt als Durchgang. Der Minus-Button entfernt den letzten Eintrag des gewählten Tages. Frühere Durchgänge ohne Mengen bleiben unverändert; eine Einheitenänderung rechnet frühere Werte nicht um. „Pause“ zählt weder als Durchgang noch als aktiver Tag. Wochen beginnen montags. Die Tagesauswahl erlaubt Nachträge. „P“ in der Wochenübersicht steht für Pause. Eigene Routinen lassen sich hinzufügen, archivieren, wiederherstellen und nach Bestätigung endgültig löschen. Die Liste enthält Beispiele ohne Vorgaben für Häufigkeit oder Belastung.

## Daten

Die Routinen liegen lokal unter `sf_habits` und sind im JSON-Export enthalten. Ältere Backups ohne dieses Feld lassen die Routinen unverändert. Die früheren Tagesbilanzen und Planmarkierungen bleiben in den Bestandsdaten und im Export. Die zugehörigen Ansichten, die Zielberechnung und der CSV/TCX-Import entfallen. Vorherige Verbrauchsschätzungen bleiben im Verlauf erhalten und sind als solche gekennzeichnet. Neue Trainings speichern aktive Kalorien ausschließlich aus empfangenen BLE-Pulsdaten und dem Trainingsprofil. Die pulsbasierte Formel zieht den rechnerischen Ruheverbrauch ab. Nur Zeitintervalle zwischen zwei gültigen Messungen bis maximal 15 Sekunden zählen; es gibt keinen MET-Ersatz oder Hochrechnung fehlender Zeiten. Ohne solche Intervalle wird kein Kalorienwert gespeichert. Auch pulsbasierte Kalorien sind Näherungswerte, keine direkte Messung.

## Tests

`node --test tests/regression.test.cjs` (Node 20+). Für den optionalen Browser-Test Playwright und Chromium installieren und `CHROMIUM_PATH=/pfad/zu/chromium node tests/browser-smoke.cjs` ausführen.

## Design

Unter Setup → Design lässt sich jederzeit zwischen Studio, Sport und Swiss wechseln. Die Auswahl wird sofort übernommen und pro Browser unter `sf_design` gespeichert. Sie bleibt bei einem Profilimport erhalten. Studio ist die Standardeinstellung.
