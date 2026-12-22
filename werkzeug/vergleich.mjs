// Vergleicht: Restkosten laut laufendem Plan gegen eine frische Rechnung ab demselben Item.
//   node werkzeug/vergleich.mjs
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ORT = join(import.meta.dirname, '..');
globalThis.fetch = async (a) => new Response(await readFile(join(ORT, 'kern/data/patches/1.0.0', `${/(mods|base_items)/.exec(String(a))?.[1] ?? 'prices'}.json`)));
const vite = await createServer({ configFile: join(ORT, 'vite.config.ts'), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const lade = (p) => vite.ssrLoadModule(join(ORT, p).replaceAll('\\', '/'));
const L = await lade('app/logik.ts');
const E = await lade('kern/src/lib/engine.ts');
const { runSolve } = await lade('kern/src/lib/solve.ts');
const eng = await E.loadEngine();
const item = (...m) => L.liesItem(eng, `Item Class: Boots\nRarity: Rare\nStorm Pace\nBronze Greaves\n--------\nItem Level: 81\n--------\n30% increased Movement Speed\n+38% to Fire Resistance\n${m.join('\n')}\n`);
const start = item();
const ziele = [...L.zieleAus(start.item), { modId: 'Boots_str/ColdResistance', tier: 3 }];
if (!L.modVon(eng, start.item, ziele[2].modId)) ziele[2] = { modId: L.waehlbar(eng, start.item, ziele.slice(0, 2), 'suffix').find((m) => /to Cold Resistance/.test(m.text)).id, tier: 3 };
const loese = (i, stufe) => runSolve(eng, L.auftrag(eng, i, ziele, 1, stufe)).markov;
const plan = loese(start.item, 'normal');
console.log('Start', plan.expectedCost.toFixed(1), plan.bound);
for (const [was, mods] of [['Stärke', ['+31 to Strength']], ['Kälte 44', ['+44% to Cold Resistance']], ['Kälte 38', ['+38% to Cold Resistance']], ['Kälte 12', ['+12% to Cold Resistance']]]) {
  const l = item(...mods);
  const wo = E.locateItem(eng, plan, L.alsItem(l.item));
  const n = wo.ok ? E.stepFor(eng, plan, wo.key).nodes[0] : null;
  console.log(was, l.item.mods.at(-1), eng.data.mods.get(l.item.mods.at(-1).modId)?.source, l.item.hinweise, '| im Plan:', n ? `${n.expectedCost.toFixed(1)} ${n.action ?? 'Ziel'} ${n.isGoal}` : wo.reason);
  if (ziele.every((z) => L.erfuellt(l.item, z))) continue;
  for (const s of ['kurz', 'normal']) { const m = loese(l.item, s); console.log('   frisch', s, m.expectedCost.toFixed(1), m.bound, m.withoutBones ?? '', m.stoppedEarly ?? '', m.nodes.find((k) => k.isStart)?.action); }
}
await vite.close();
