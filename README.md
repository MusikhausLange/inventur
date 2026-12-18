# Inventur

Inventur-App fürs Handy, läuft im Browser, ohne Installation aus dem App Store.

**App öffnen:** https://musikhauslange.github.io/inventur/

## Funktionen

- **Live-Kamera-Scanner** (EAN-13, EAN-8, UPC, Code 128, Code 39, Code 93, Codabar, ITF) mit Taschenlampe, 2×-Zoom und Laserlinie. Die Kamera startet beim Öffnen von selbst, wenn sie zuletzt an war.
  - Liest standardmäßig **nur unsere eigenen Etiketten** (Code 39 / Code 128). Hersteller-Barcodes (EAN, UPC) werden ignoriert. Umschaltbar unter *Einstellungen → Scanner*. Handscanner und Eintippen sind davon nicht betroffen.
  - Zählbildschirm wie bei ScanTouch: oben Lager, Erfasser und Menge (antippen zum Ändern), darunter die Liste mit − und +
  - Tipp fürs iPhone: 2× antippen und das Handy etwa 25 cm vom Barcode weg halten. Die Hauptkamera wird bei unter 15–20 cm unscharf.
  - Standard ist **beim Antippen** des Kamerabilds: jedes Tippen zählt genau 1, ohne Tippen zählt nichts. Wahlweise **automatisch** (sobald ein Barcode auf der Linie ist); dort kann ein wackelndes Etikett doppelt oder ein schnell folgendes gleiches Teil gar nicht gezählt werden.
- **Bluetooth-/USB-Handscanner** funktionieren auch: einfach koppeln und scannen
- Zählen **je Lagerort**, wahlweise +1 pro Scan oder Menge eingeben, Rückgängig, Korrektur mit +/−
- **Artikelstamm** als CSV laden (z. B. ShopMaster-Export), Spalten werden automatisch erkannt
- **Auswertung**: Soll/Ist, Abweichungen, nicht gezählte Artikel, unbekannte Barcodes
- **ShopMaster-Export** `stocktaking.csv` im selben Format wie bisher ScanTouch (Pos, BelegNr, Filiale, Erfasser, Lager, Risiko, Barcode_EAN, …)
- Weitere Exporte als CSV für Excel (Summe je Artikel, je Lagerort)
- Läuft nach dem ersten Öffnen **auch ohne Internet**

## Sicherheit am Inventurtag

- **Artikelstamm laden:** Ist er geladen, fragt die App bei jedem Barcode, den es bei uns nicht gibt (Fehllesung, fremdes Etikett), ob er wirklich gezählt werden soll. Solche Zeilen sind rot.
- **Fehllesungen:** Code 39, Codabar und ITF haben keine Prüfziffer. Sie zählen erst, wenn zwei Kamerabilder hintereinander dasselbe lesen. Sonderzeichen werden nie angenommen.
- **Zwischenstand senden:** Oben steht, wann zuletzt gesichert wurde. Nach 30 Minuten ohne Sicherung erscheint ein roter Hinweis. Ein Tippen darauf schickt die eigene Zählung (wie „Meine Zählung senden“).
- Die App bittet den Browser, ihre Daten nicht von selbst zu löschen.

## Ablauf einer Inventur mit mehreren Handys

1. Jedes Handy öffnet die App. Am besten im Browser-Menü „Zum Startbildschirm hinzufügen“ wählen.
2. *Einstellungen*: Erfasser-Nr. eintragen (wie bei ScanTouch, z. B. `019`). Filiale, Risiko und nächste Belegnummer prüfen.
3. Den Artikelstamm braucht es auf den Handys nicht (ScanTouch hat auch keinen).
4. *Zählen*: Lager-Nr. eintragen (z. B. `401`), „Kamera-Scanner starten“, Artikel scannen.
5. Zwischendurch (die App erinnert alle 30 Minuten) und am Ende tippt jedes Handy auf **„Meine Zählung senden“** und schickt die Datei per Mail an den PC. Der Dateiname enthält Erfasser, Datum und Uhrzeit.
6. Am PC die Anhänge speichern, die App öffnen und unter *Auswertung & Export* alle Dateien auf einmal bei „Zählungen der anderen Handys zusammenführen“ auswählen. Von jedem Handy zählt automatisch nur der neueste Stand, ältere Zwischenstände und doppelte Dateien werden übersprungen.
6a. Empfohlen: Am PC unter *Einstellungen → Artikelstamm* den ShopMaster-Artikelstamm laden und in der Auswertung den Filter „Unbekannte Barcodes“ prüfen. Was dort steht, ist eine Fehllesung oder ein fremdes Etikett und wird nachgezählt.
7. **„ShopMaster-Datei (stocktaking.csv)“** exportieren und wie bisher in ShopMaster einlesen. Jede Kombination aus Erfasser und Lager wird ein eigener Beleg. Die Belegnummern beginnen bei der eingestellten Nummer und zählen danach automatisch weiter.

## Hinweise

- Alle Zähldaten bleiben auf dem jeweiligen Gerät, bis sie exportiert werden. Nichts geht an einen Server.
- Wird der Browserverlauf bzw. werden die Websitedaten gelöscht, sind die Zählungen weg, deshalb zwischendurch exportieren.
- Die Kamera funktioniert nur über https (also über den Link oben), nicht als lokal geöffnete Datei.

## Technik

Reines HTML/JavaScript ohne Build-Schritt (`index.html`, `app.js`, Service Worker `sw.js`).
Barcode-Erkennung: eingebauter `BarcodeDetector` des Browsers (Android/Chrome), sonst (iPhone) [zxing-cpp als WebAssembly](https://github.com/Sec-ant/zxing-wasm) (`lib/zxing-wasm-reader.js`, `lib/zxing_reader.wasm`, MIT-Lizenz, Version 3.1.8). Als letzte Reserve [ZXing-JS](https://github.com/zxing-js/library) (`lib/zxing.min.js`, MIT-Lizenz, Version 0.21.3).
Logo: `lange-logo-weiss.svg`, Original aus dem Design System „Musikhaus Lange“ (nicht verändern, Seitenverhältnis 116,55 : 67,41).
Schriften: Archivo und Vollkorn (`fonts/`, SIL Open Font License), Farben im Musikhaus-Lange-Design (Anthrazit #212121, Gold #D5A73B, Weiß).
Nach Änderungen an den Dateien in `sw.js` die Versionsnummer in `CACHE` erhöhen, damit die Handys die neue Version laden.
