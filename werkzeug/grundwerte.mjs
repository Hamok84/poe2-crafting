// Holt Grundwerte und Mindeststufe der Basen aus dem installierten Path of Building (PoE2)
// und legt sie als app/grundwerte.json ab. Nach einem Spielpatch neu laufen lassen.
//   node werkzeug/grundwerte.mjs [Ordner Data/Bases]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ORT = join(import.meta.dirname, '..');
const QUELLE = process.argv[2] ?? join(process.env.APPDATA ?? '', 'Path of Building Community (PoE2)/Data/Bases');
const gebraucht = new Set(JSON.parse(readFileSync(join(ORT, 'kern/data/patches/1.0.0/base_items.json'), 'utf8')).items
  .filter((b) => !/Tablet/.test(b.category)).flatMap((b) => b.bases ?? []));

const aus = {};
for (const datei of readdirSync(QUELLE).filter((d) => d.endsWith('.lua'))) {
  for (const block of readFileSync(join(QUELLE, datei), 'utf8').split(/^itemBases\[/m).slice(1)) {
    const name = /^\tname = "(.+)",/m.exec(block)?.[1];
    if (!name || !gebraucht.has(name)) continue;
    const feld = (art) => Object.fromEntries([...(new RegExp(`^\\t${art} = \\{(.*)\\},`, 'm').exec(block)?.[1] ?? '').matchAll(/(\w+) = ([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
    const a = feld('armour');
    const w = feld('weapon');
    const schaden = Object.keys(w).filter((k) => /M(in|ax)$/.test(k)).reduce((s, k) => s + w[k] / 2, 0) * (w.AttackRateBase ?? 0);
    const teile = [
      a.Armour && `${a.Armour} Armour`, a.Evasion && `${a.Evasion} Evasion`, a.EnergyShield && `${a.EnergyShield} Energy Shield`,
      schaden && `${Math.round(schaden)} Schaden je Sekunde`,
      /^\timplicit = "(.+)",/m.exec(block)?.[1].replaceAll('\\n', ', '),
    ].filter(Boolean);
    aus[name] = { stufe: feld('req').level ?? 1, wert: Math.round((a.Armour ?? 0) + (a.Evasion ?? 0) + (a.EnergyShield ?? 0) + schaden), text: teile.join(', ') };
  }
}
const sortiert = Object.fromEntries(Object.entries(aus).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(join(ORT, 'app/grundwerte.json'), `${JSON.stringify(sortiert, null, 0).replaceAll('},', '},\n')}\n`);
const fehlt = [...gebraucht].filter((n) => !aus[n]);
console.log(`${Object.keys(aus).length} von ${gebraucht.size} Basen${fehlt.length ? `, ohne Werte: ${fehlt.slice(0, 15).join(', ')}` : ''}`);
