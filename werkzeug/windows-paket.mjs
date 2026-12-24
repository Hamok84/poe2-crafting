// Packt die Windows-Fassung: entpacken, starten, fertig. Node liegt bei.
//   node werkzeug/windows-paket.mjs   schreibt dist-windows/PoE2-Crafting-Windows.zip
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUS = join(ORT, 'dist-windows');
const NAME = `PoE2-Crafting-${Date.now()}`;
const INHALT = join(AUS, NAME, 'PoE2-Crafting');
const ZIP = join(AUS, 'PoE2-Crafting-Windows.zip');

execFileSync(process.execPath, [join(ORT, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: ORT, stdio: 'inherit' });
mkdirSync(INHALT, { recursive: true });
for (const d of ['server.mjs', 'zwischenablage.ps1', 'LICENSE', 'dist', 'kern/data/patches/1.0.0/prices.json', 'daten/zusatzpreise.json', 'werkzeug/zusatzpreise.mjs', 'werkzeug/schaden.mjs', 'werkzeug/schaden.lua', 'werkzeug/charakter.lua']) {
  mkdirSync(dirname(join(INHALT, d)), { recursive: true });
  cpSync(join(ORT, d), join(INHALT, d), { recursive: true });
}
cpSync(process.execPath, join(INHALT, 'node.exe'));
const nodeLizenz = join(dirname(process.execPath), 'LICENSE');
if (existsSync(nodeLizenz)) cpSync(nodeLizenz, join(INHALT, 'LICENSE-node.txt'));
else writeFileSync(join(INHALT, 'LICENSE-node.txt'), `node.exe ist Node.js ${process.version}, Lizenz: https://github.com/nodejs/node/blob/${process.version}/LICENSE\r\n`);

writeFileSync(join(INHALT, 'PoE2-Crafting starten.cmd'), [
  '@echo off', 'title PoE2-Crafting', 'cd /d "%~dp0"', 'set BROWSER_OEFFNEN=1',
  'echo PoE2-Crafting laeuft. Dieses Fenster offen lassen, Schliessen beendet es.', '"%~dp0node.exe" server.mjs', 'pause', '',
].join('\r\n'));
writeFileSync(join(INHALT, 'LIESMICH.txt'), `\ufeff${[
  'PoE 2 Crafting für Windows', '',
  '1. Die ZIP-Datei ganz entpacken, nicht aus der ZIP heraus starten.',
  '2. "PoE2-Crafting starten.cmd" doppelklicken. Die Seite öffnet sich im Browser.',
  '   Windows kann vor einem unbekannten Herausgeber warnen, weil das Paket nicht signiert ist.',
  '3. Im Spiel (auf Englisch) mit der Maus über ein Item fahren und Strg+Alt+C drücken.',
  '   Das Item erscheint von selbst auf der Seite und in einem kleinen Fenster über dem Spiel.',
  '   Strg+Alt+X blendet das kleine Fenster aus und wieder ein. Es braucht Microsoft Edge und',
  '   das Spiel im randlosen Fenster (Windowed Fullscreen).',
  '4. Antippen, was noch drauf soll, und dem angezeigten Schritt folgen. Danach das Item wieder kopieren.', '',
  'Noch kein Item? "Wunsch-Item zusammenstellen" fragt Item, Basis und Mods ab und zeigt den Weg.',
  '"Anfänge vergleichen" zeigt, wann sich eine gekaufte Basis mit fertigen Mods lohnt.',
  '"Charakter importieren" zeigt deine Ausrüstung wie im Spiel und welche Teile sich verbessern lassen.', '',
  'Beenden: das schwarze Fenster schließen. Löschen: den Ordner löschen, sonst bleibt nur der',
  'gespeicherte Stand der Seite im Browser.', '',
  'Das Programm liest die Zwischenablage nur, solange Path of Exile 2 im Vordergrund ist, und schickt',
  'nichts ans Spiel. Ist Path of Building für PoE 2 installiert, liest es den dort zuletzt importierten',
  'Charakter mit, nie die Anmeldung. Er bleibt auf diesem PC im Ordner "lauf".',
  'Ins Internet geht es nur für die Preise von GitHub und poe.ninja beim Öffnen der Seite, für die Bilder',
  'deiner Items vom Server des Spiels und für Builds, deren Link du selbst einfügst.',
  'Kein Werkzeug von Dritten kann versprechen, dass Grinding Gear Games es duldet.', '',
  'Rechenkern: POE2 HTC, https://github.com/Dboire9/POE2_HTC',
  'Quelltext: https://github.com/Hamok84/poe2-crafting',
  'Lizenz: AGPL-3.0, siehe LICENSE. Node.js liegt unter eigener Lizenz bei.',
  'Gehört nicht zu Grinding Gear Games.', '',
].join('\r\n')}`);

execFileSync('C:\\Windows\\System32\\tar.exe', ['-a', '-cf', ZIP, '-C', join(AUS, NAME), 'PoE2-Crafting']);
console.log(`${ZIP}: ${(statSync(ZIP).size / 1e6).toFixed(0)} MB`);
