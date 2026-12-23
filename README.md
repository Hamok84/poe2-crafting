# PoE 2 Crafting

Zeigt zu einem Item aus Path of Exile 2 den günstigsten Crafting-Weg, Schritt für Schritt und auf Deutsch.

**Hier benutzen:** https://hamok84.github.io/poe2-crafting/

## So geht es

1. Im Spiel mit der Maus über das Item fahren und Strg+Alt+C drücken. Das Spiel muss auf Englisch stehen.
2. Den Text auf der Seite einfügen.
3. Antippen, welcher Mod noch drauf soll. Mods, die weg dürfen, auf „egal“ stellen.
4. Die Seite nennt den nächsten Orb samt Omen, die Chance und die Kosten bis zum fertigen Item.
5. Nach jedem Schritt das Item wieder kopieren und einfügen, oder antippen, was passiert ist.

Die Kosten sind Durchschnittswerte. Mit Pech wird es deutlich teurer. Bei teuren Zielen lohnt sich vorher der Blick in den Handel, die Seite verlinkt die passende Suche.

## Zwei Wege

„Günstigster Weg“ lässt auf freien Plätzen irgendeinen Mod zu, „Genau mein Item“ nicht. Beide Preise stehen nebeneinander. Du kannst auch nur die Präfixe oder nur die Suffixe frei halten.

„Craft speichern“ merkt sich Item, Wünsche, Schritte und Ausgaben in deinem Browser, ohne Konto. Bis zu 30 Crafts passen hinein, danach fällt der älteste weg.

Bei Ringen und Amuletten nennt die Seite auch den passenden Katalysator. Dass Qualität mit dem Omen of Catalysing Exaltation die Chancen beim Exalted Orb verschiebt, ist nicht eingerechnet.

## Selbst anfangen oder eine Basis kaufen

Bei einer weißen Basis zeigt die Seite, wie viel eine gekaufte Basis mit fertigen Wunsch-Mods höchstens kosten darf, etwa ein blauer Ring mit zwei passenden Mods. Sie verlinkt die Handelssuche dafür. Ob Basen mit Desecrated- oder Fractured-Mods dabei sind, stellst du ein. Trag den gefundenen Preis ein, dann steht der günstigste Anfang da. Der geschätzte Preis des Crafts nennt jeden Posten zum aktuellen Marktpreis von poe.ninja.

## Ohne Item anfangen

„Wunsch-Item zusammenstellen“ fragt nacheinander Item, Verteidigung, Basis und Mods ab. Angeboten werden nur Mods, die auf die gewählte Basis passen, mit Suche auf Deutsch und Englisch. Danach steht der Weg ab der weißen Basis da.

„Charakter importieren“ liest einen Path-of-Building-Code und zeigt, welche Teile sich verbessern lassen.

## Fehler melden und Änderungen vorschlagen

Auf der Seite gibt es den Knopf „Fehler oder Wunsch anmerken“. Er stellt einen Text mit Item und angezeigtem Schritt zusammen, den du teilst, kopierst oder [hier auf GitHub](https://github.com/Hamok84/poe2-crafting/issues) meldest. Die Seite verschickt selbst nichts. Wer den Code ändern möchte, schickt einen Pull Request.

## Grenzen

- Nur Ausrüstung. Keine Juwelen, Charms, Flasks, Tablets und Uniques.
- Nur englische Item-Texte.
- Eingesetzte Runen, die Regeln ändern, werden nicht mitgerechnet.
- Die Chancen bei Desecration sind geschätzt, das Spiel veröffentlicht sie nicht.
- Moddaten vom Patch 1.0.0.

## Windows-Version, mit automatischem Einlesen

Kopierte Items erscheinen hier von selbst: [PoE2-Crafting-Windows.zip herunterladen](https://github.com/Hamok84/poe2-crafting/releases/latest/download/PoE2-Crafting-Windows.zip), ganz entpacken und „PoE2-Crafting starten.cmd“ doppelklicken. Das Paket ist nicht signiert, Windows kann davor warnen.

Dazu liegt ein kleines Fenster mit dem nächsten Schritt über dem Spiel. Strg+Alt+X blendet es aus und wieder ein. Es braucht Microsoft Edge und das Spiel im randlosen Fenster.

Aus dem Quelltext geht es mit Node.js ab Version 22:

    npm install
    npm run bauen
    npm start

Danach http://127.0.0.1:8830/ öffnen. Das Programm liest die Zwischenablage nur, solange Path of Exile 2 im Vordergrund ist, und schickt nichts ans Spiel.

## Herkunft und Lizenz

Der Rechenkern und die Spieldaten im Ordner `kern/` stammen aus [POE2 HTC](https://github.com/Dboire9/POE2_HTC) von Dboire9, Stand `aaad334` vom 22.12.2026. Geändert ist eine Zeile in `kern/packages/optimizer/src/markovLattice.ts` (23.12.2026, dort markiert), damit Amulette mit Perfect Essence für Attribute einen Weg finden. Oberfläche, Tests, Besucherzählung und Fehlermeldedienst sind weggelassen. Die deutsche Oberfläche in `app/` ist neu, vom 22.12.2026, gebaut mit Claude Code. Die Preise kommen von poe.ninja über POE2 HTC. Grundwerte und Mindeststufen der Basen in `app/grundwerte.json` sind aus [Path of Building für PoE 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) ausgelesen, die Spieldaten darin gehören Grinding Gear Games.

Alles steht unter der AGPL-3.0, siehe `LICENSE`.

Dieses Projekt gehört nicht zu Grinding Gear Games und wird von ihnen nicht unterstützt.
