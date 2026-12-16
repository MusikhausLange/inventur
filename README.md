# Inventur

Inventur-App fürs Handy, läuft im Browser, ohne Installation aus dem App Store.

**App öffnen:** https://musikhauslange.github.io/inventur/

## Funktionen

- **Live-Kamera-Scanner** (EAN-13, EAN-8, UPC, Code 128, Code 39, ITF, QR), mit Taschenlampe, wenn das Handy eine hat
  - Wahlweise **automatisch** (sobald ein Barcode im Rahmen ist) oder **beim Antippen** des Kamerabilds, wie bei ScanTouch. Beim Antippen zählt jedes Tippen +1, auch wenn derselbe Artikel im Bild bleibt.
- **Bluetooth-/USB-Handscanner** funktionieren auch: einfach koppeln und scannen
- Zählen **je Lagerort**, wahlweise +1 pro Scan oder Menge eingeben, Rückgängig, Korrektur mit +/−
- **Artikelstamm** als CSV laden (z. B. ShopMaster-Export), Spalten werden automatisch erkannt
- **Auswertung**: Soll/Ist, Abweichungen, nicht gezählte Artikel, unbekannte Barcodes
- **ShopMaster-Export** `stocktaking.csv` im selben Format wie bisher ScanTouch (Pos, BelegNr, Filiale, Erfasser, Lager, Risiko, Barcode_EAN, …)
- Weitere Exporte als CSV für Excel (Summe je Artikel, je Lagerort)
- Läuft nach dem ersten Öffnen **auch ohne Internet**

## Ablauf einer Inventur mit mehreren Handys

1. Jedes Handy öffnet die App. Am besten im Browser-Menü „Zum Startbildschirm hinzufügen“ wählen.
2. *Einstellungen*: Erfasser-Nr. eintragen (wie bei ScanTouch, z. B. `019`). Filiale, Risiko und nächste Belegnummer prüfen.
3. *Artikelstamm* (optional): CSV-Export aus der Warenwirtschaft laden, dann zeigt die App Artikelnamen und Soll/Ist. Für den ShopMaster-Export nicht nötig.
4. *Zählen*: Lager-Nr. eintragen (z. B. `401`), „Kamera-Scanner starten“, Artikel scannen.
5. Am Ende tippt jedes Handy unter *Auswertung & Export* auf **„Meine Zählung senden“** und schickt die Datei an ein Gerät, z. B. per Mail an den PC.
6. Dort die App öffnen und unter *Auswertung & Export* alle Dateien bei „Zählungen der anderen Handys zusammenführen“ auswählen. Eine Datei doppelt einzulesen zählt nicht doppelt.
7. **„ShopMaster-Datei (stocktaking.csv)“** exportieren und wie bisher in ShopMaster einlesen. Jede Kombination aus Erfasser und Lager wird ein eigener Beleg. Die Belegnummern beginnen bei der eingestellten Nummer und zählen danach automatisch weiter.

## Hinweise

- Alle Zähldaten bleiben auf dem jeweiligen Gerät, bis sie exportiert werden. Nichts geht an einen Server.
- Wird der Browserverlauf bzw. werden die Websitedaten gelöscht, sind die Zählungen weg, deshalb zwischendurch exportieren.
- Die Kamera funktioniert nur über https (also über den Link oben), nicht als lokal geöffnete Datei.

## Technik

Reines HTML/JavaScript ohne Build-Schritt (`index.html`, `app.js`, Service Worker `sw.js`).
Barcode-Erkennung: eingebauter `BarcodeDetector` des Browsers (Android/Chrome), sonst [ZXing](https://github.com/zxing-js/library) (`lib/zxing.min.js`, MIT-Lizenz, Version 0.21.3).
Logo: `lange-logo-weiss.svg`, Original aus dem Design System „Musikhaus Lange“ (nicht verändern, Seitenverhältnis 116,55 : 67,41).
Schriften: Archivo und Vollkorn (`fonts/`, SIL Open Font License), Farben im Musikhaus-Lange-Design (Anthrazit #212121, Gold #D5A73B, Weiß).
Nach Änderungen an den Dateien in `sw.js` die Versionsnummer in `CACHE` erhöhen, damit die Handys die neue Version laden.
