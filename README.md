# Inventur

Inventur-App fürs Handy, läuft im Browser, ohne Installation aus dem App Store.

**App öffnen:** https://musikhauslange.github.io/inventur/

## Funktionen

- **Live-Kamera-Scanner** (EAN-13, EAN-8, UPC, Code 128, Code 39, ITF, QR), mit Taschenlampe, wenn das Handy eine hat
- **Bluetooth-/USB-Handscanner** funktionieren auch: einfach koppeln und scannen
- Zählen **je Lagerort**, wahlweise +1 pro Scan oder Menge eingeben, Rückgängig, Korrektur mit +/−
- **Artikelstamm** als CSV laden (z. B. ShopMaster-Export), Spalten werden automatisch erkannt
- **Auswertung**: Soll/Ist, Abweichungen, nicht gezählte Artikel, unbekannte Barcodes
- **Export** als CSV (Excel-kompatibel, Semikolon, Umlaute korrekt)
- Läuft nach dem ersten Öffnen **auch ohne Internet**

## Ablauf einer Inventur mit mehreren Handys

1. Jedes Handy öffnet die App. Am besten im Browser-Menü „Zum Startbildschirm hinzufügen“ wählen.
2. *Einstellungen*: Namen eintragen.
3. *Artikelstamm*: CSV-Export aus der Warenwirtschaft laden (auf jedem Handy einmal).
4. *Zählen*: Lagerort eintragen, „Kamera-Scanner starten“, Artikel scannen.
5. Am Ende tippt jedes Handy unter *Auswertung & Export* auf **„Meine Zählung senden“** und schickt die Datei an ein Gerät, z. B. per Mail an den PC.
6. Dort die App öffnen und unter *Auswertung & Export* alle Dateien bei „Zählungen der anderen Handys zusammenführen“ auswählen. Eine Datei doppelt einzulesen zählt nicht doppelt.
7. **„CSV: Summe je Artikel“** exportieren und in die Warenwirtschaft übernehmen.

## Hinweise

- Alle Zähldaten bleiben auf dem jeweiligen Gerät, bis sie exportiert werden. Nichts geht an einen Server.
- Wird der Browserverlauf bzw. werden die Websitedaten gelöscht, sind die Zählungen weg, deshalb zwischendurch exportieren.
- Die Kamera funktioniert nur über https (also über den Link oben), nicht als lokal geöffnete Datei.

## Technik

Reines HTML/JavaScript ohne Build-Schritt (`index.html`, `app.js`, Service Worker `sw.js`).
Barcode-Erkennung: eingebauter `BarcodeDetector` des Browsers (Android/Chrome), sonst [ZXing](https://github.com/zxing-js/library) (`lib/zxing.min.js`, MIT-Lizenz, Version 0.21.3).
Nach Änderungen an den Dateien in `sw.js` die Versionsnummer in `CACHE` erhöhen, damit die Handys die neue Version laden.
