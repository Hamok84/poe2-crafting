// Prüft die Schadensrechnung an einem echten Build gegen zwei unabhängige Zahlen: den Schaden, den Path of Building selbst
// gespeichert hat, und eine volle Neuberechnung eines Builds, in dem der Mod schon steht (nicht der Schnellrechner aus schaden.lua).
//   node werkzeug/schaden-pruefen.mjs [<build.txt>]           PoB-Code als Datei, sonst ein öffentlicher von pobb.in
//   node werkzeug/schaden-pruefen.mjs [<build.txt>] --eichen  verfälscht die Gegenzahl um 1 %, muss scheitern (Code 1)
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { codeVonLink, codeZuXml, schaden } from './schaden.mjs';

const BEISPIEL = 'https://pobb.in/1iq_L7gme9g7';
const EICHEN = process.argv.includes('--eichen');
const datei = process.argv.slice(2).find((a) => !a.startsWith('--'));
const POB = process.env.POB_ORT ?? join(process.env.APPDATA, 'Path of Building Community (PoE2)');
let schlecht = 0;
const pruefe = (name, gut, mehr = '') => { if (!gut) schlecht++; console.log(`${gut ? 'ok    ' : 'FEHLER'} ${name}${mehr ? `: ${mehr}` : ''}`); };
const gleich = (a, b) => Math.abs(a / (EICHEN ? b * 1.01 : b) - 1) < 1e-6;

const code = datei ? await readFile(datei, 'utf8') : await codeVonLink(BEISPIEL);
const xml = codeZuXml(code);
const gespeichert = Number(/PlayerStat stat="CombinedDPS" value="([^"]+)"/.exec(xml)[1]);
const haupt = Number(/mainSocketGroup="(\d+)"/.exec(xml)[1]);

// Derselbe Build, nur steht der Mod schon auf dem Ring. Fire Damage, weil der Testbuild Flameblast benutzt.
const ZEILE = '25% increased Fire Damage';
const id = /<Slot\b[^>]*itemId="(\d+)"[^>]*name="Ring 1"/.exec(xml)[1];
const anfang = xml.indexOf(`<Item id="${id}"`);
const ende = Math.min(...['<ModRange', '</Item>'].map((m) => xml.indexOf(m, anfang)).filter((n) => n > 0));
const mitMod = deflateSync(Buffer.from(`${xml.slice(0, ende).trimEnd()}\n${ZEILE}\n${xml.slice(ende)}`)).toString('base64');

const versuche = [
  { nr: 0, platz: 'Ring 1', weg: [], dazu: [ZEILE], leer: false }, { nr: 1, platz: 'Ring 1', weg: [], dazu: [], leer: false },
  { nr: 2, platz: 'Ring 1', weg: ['gibt es nicht'], dazu: [], leer: false }, { nr: 3, platz: 'Ring 1', weg: [], dazu: ['Unsinn der nichts heißt'], leer: false },
];
const s = await schaden(POB, code, { versuche });
const [h, v] = await Promise.all([schaden(POB, code, { gruppe: haupt, versuche: [] }), schaden(POB, mitMod, { gruppe: s.gruppe, versuche: [] })]);
// Vergleichbar nur, wenn der Build mit derselben Fassung von Path of Building gespeichert wurde. Der öffentliche ist älter (vor 0.27).
if (datei) pruefe('Schaden wie in Path of Building gespeichert', gleich(h.jetzt.schaden, gespeichert), `${h.jetzt.schaden} gegen ${gespeichert}`);
else console.log(`–      Gespeicherter Schaden nicht verglichen, der öffentliche Build stammt aus einer älteren Fassung: ${h.jetzt.schaden} gegen ${gespeichert}`);
pruefe('Schnellrechner wie die volle Neuberechnung', gleich(s.ergebnisse[0].schaden, v.jetzt.schaden), `${s.ergebnisse[0].schaden} gegen ${v.jetzt.schaden}`);
pruefe('Der Mod bringt wirklich mehr Schaden', s.ergebnisse[0].schaden > s.jetzt.schaden * 1.01, `${s.jetzt.schaden.toFixed(1)} vorher`);
pruefe('Ein unverändertes Item ändert nichts', Math.abs(s.ergebnisse[1].schaden / s.jetzt.schaden - 1) < 1e-9);
pruefe('Fehlende Zeile wird gemeldet', !!s.ergebnisse[2].fehler);
pruefe('Unbekannter Mod wird als unbekannt gemeldet', s.ergebnisse[3].unbekannt === true);
pruefe('Kaputter Code wird abgelehnt', await schaden(POB, 'abc', {}).then(() => false, (e) => /vollständig/.test(e.message)));
pruefe('Fremder Link wird nicht abgerufen', await codeVonLink('http://127.0.0.1:8830/stand').then(() => false, (e) => /kenne ich nicht/.test(e.message)));
console.log(schlecht ? `${schlecht} Prüfungen gescheitert` : 'alle Prüfungen bestanden');
process.exit(schlecht ? 1 : 0);
