// Preise, die in der Liste von POE2 HTC fehlen: Katalysatoren, Fracturing Orb, Fluxe, Hinekora's Lock und
// die Omen, die erst dieses Werkzeug rechnet. Quelle ist die Marktübersicht von poe.ninja.
//   node werkzeug/zusatzpreise.mjs     schreibt daten/zusatzpreise.json neu
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ADRESSE = 'https://poe.ninja/poe2/api/economy/exchange/current/overview';

/** Name bei poe.ninja → Schlüssel im Rechenkern. Katalysatoren heißen dort nach dem Merkmal, das sie verstärken. */
const WAEHRUNG = {
  'Fracturing Orb': 'fracturing', "Hinekora's Lock": 'hinekora', 'Orb of Alchemy': 'alchemy', 'Vaal Orb': 'vaal',
  'Blazing Flux': 'flux:fire', 'Chilling Flux': 'flux:cold', 'Crackling Flux': 'flux:lightning', 'Void Flux': 'flux:chaos',
  'Flesh Catalyst': 'katalysator:life', 'Neural Catalyst': 'katalysator:mana', 'Carapace Catalyst': 'katalysator:defences',
  "Uul-Netol's Catalyst": 'katalysator:physical', "Xoph's Catalyst": 'katalysator:fire', "Tul's Catalyst": 'katalysator:cold',
  "Esh's Catalyst": 'katalysator:lightning', "Chayula's Catalyst": 'katalysator:chaos', 'Reaver Catalyst': 'katalysator:attack',
  'Sibilant Catalyst': 'katalysator:caster', 'Skittering Catalyst': 'katalysator:speed', 'Adaptive Catalyst': 'katalysator:attribute',
  'Necrotic Catalyst': 'katalysator:minion',
};

/** Alle Preise in Exalted. Wirft, wenn eine Gruppe fehlt oder unbrauchbar ist: dann gelten die alten weiter. */
export async function zusatzHolen(liga) {
  const prices = {};
  const omens = {};
  for (const art of ['Currency', 'Breach', 'Expedition', 'Ritual']) {
    const r = await fetch(`${ADRESSE}?league=${encodeURIComponent(liga)}&type=${art}`, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`poe.ninja ${art}: HTTP ${r.status}`);
    const d = await r.json();
    const kurs = d.core?.rates?.exalted;
    if (d.core?.primary !== 'divine' || !(kurs > 0) || !d.lines?.length) throw new Error(`poe.ninja ${art}: unerwartete Form`);
    const namen = new Map(d.items.map((i) => [i.id, i.name]));
    for (const z of d.lines) {
      const name = namen.get(z.id) ?? '';
      if (!(z.primaryValue > 0)) continue;
      const wert = Number((z.primaryValue * kurs).toPrecision(4));
      if (WAEHRUNG[name]) prices[WAEHRUNG[name]] = wert;
      else if (art === 'Ritual' && name.startsWith('Omen of ')) omens[name.replaceAll(' ', '')] = wert;
    }
  }
  return { quelle: 'poe.ninja', liga, geholt: new Date().toISOString(), einheit: 'Exalted Orb', prices, omens };
}

/** Die Liste von POE2 HTC hat Vorrang, ergänzt wird nur, was dort fehlt. Eine andere Liga ergänzt nichts. */
export const ergaenzt = (liste, zusatz) => (zusatz?.liga !== liste.league ? liste
  : { ...liste, prices: { ...zusatz.prices, ...liste.prices }, omens: { ...zusatz.omens, ...liste.omens } });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ort = join(import.meta.dirname, '..');
  const { league } = JSON.parse(await readFile(join(ort, 'kern/data/patches/1.0.0/prices.json'), 'utf8'));
  const neu = await zusatzHolen(league);
  await writeFile(join(ort, 'daten/zusatzpreise.json'), `${JSON.stringify(neu, null, 1)}\n`);
  console.log(`${Object.keys(neu.prices).length} Mittel und ${Object.keys(neu.omens).length} Omen, Stand ${neu.geholt}`);
}
