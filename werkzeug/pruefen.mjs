// Prüft Einlesen, Rechnen, Mitlaufen und deutsche Texte am echten Rechenkern.
//   node werkzeug/pruefen.mjs
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ORT = join(import.meta.dirname, '..');
globalThis.fetch = async (adresse) => {
  const name = /(mods|base_items|prices|preise)\.json/.exec(String(adresse))[1];
  return new Response(await readFile(join(ORT, 'kern/data/patches/1.0.0', `${name === 'preise' ? 'prices' : name}.json`)));
};

const vite = await createServer({ configFile: join(ORT, 'vite.config.ts'), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const lade = (p) => vite.ssrLoadModule(join(ORT, p).replaceAll('\\', '/'));
let schlecht = 0;
const pruefe = (name, gut, mehr = '') => { if (!gut) schlecht++; console.log(`${gut ? 'ok    ' : 'FEHLER'} ${name}${mehr ? `: ${mehr}` : ''}`); };

try {
  const L = await lade('app/logik.ts');
  const D = await lade('app/deutsch.ts');
  const E = await lade('kern/src/lib/engine.ts');
  const { runSolve } = await lade('kern/src/lib/solve.ts');
  const { mainLine } = await lade('kern/src/lib/policyPath.ts');
  const eng = await E.loadEngine();

  const kopf = (seltenheit, namen, level = 81) => `Item Class: Boots\r\nRarity: ${seltenheit}\r\n${namen.join('\r\n')}\r\n--------\r\nItem Level: ${level}\r\n`;
  const pools = E.listMods(eng.data, 'Boots_str');
  const finde = (seite, muster) => pools[seite].find((m) => muster.test(m.text) && m.source === 'normal');
  const tempo = finde('prefixes', /Movement Speed/);
  const feuer = finde('suffixes', /Fire Resistance/);
  const kaelte = finde('suffixes', /Cold Resistance/);

  const basisName = [...eng.data.bases.values()].find((b) => b.id === 'Boots_str');
  const spielBasis = JSON.parse(await readFile(join(ORT, 'kern/data/patches/1.0.0/base_items.json'), 'utf8'));
  const text0 = JSON.stringify(spielBasis);
  const name = /"([A-Z][a-z]+ (?:Greaves|Sabatons))"/.exec(text0)?.[1] ?? 'Rough Greaves';
  pruefe('Basis in den Daten', !!basisName, name);

  const selten = `${kopf('Rare', ['Storm Pace', name])}--------\r\n30% increased Movement Speed\r\n+38% to Fire Resistance\r\n`;
  const l = L.liesItem(eng, selten);
  pruefe('seltenes Item gelesen', l.ok && l.item.mods.length === 2, l.ok ? l.item.mods.map((m) => `${m.zeile} T${m.tier}`).join(', ') : l.fehler);

  pruefe('Kauderwelsch abgelehnt', !L.liesItem(eng, 'hallo').ok);
  pruefe('Unique abgelehnt', !L.liesItem(eng, selten.replace('Rare', 'Unique')).ok);
  pruefe('corrupted abgelehnt', /corrupted/.test(L.liesItem(eng, `${selten}--------\r\nCorrupted\r\n`).fehler ?? ''));
  pruefe('unbekannte Zeile gemeldet', L.liesItem(eng, `${selten}9% increased Unsinn\r\n`).item?.hinweise.some((h) => /Unsinn/.test(h)));

  // Ziel: beides behalten, Kälteresistenz dazu.
  const ziele = [...L.zieleAus(l.item), { modId: kaelte.id, tier: 5 }];
  const loese = (item, z, stufe = 'normal') => {
    const t = Date.now();
    const r = runSolve(eng, L.auftrag(eng, item, z, 1, stufe));
    return { m: r.markov, r, ms: Date.now() - t };
  };
  const a = loese(l.item, ziele);
  pruefe('Weg für seltenes Item', a.m.feasible && a.m.expectedCost > 0 && !!a.m.routes, `${D.kosten(a.m.expectedCost, E.priceBasis(eng).rates)}, ${a.m.bound}, ${a.ms} ms`);
  // Gegenprobe: derselbe Plan an echten Item-Verläufen gewürfelt, muss im Mittel dasselbe kosten.
  for (const [was, item, z] of [['selten', l.item, ziele]]) {
    const p = runSolve(eng, { ...L.auftrag(eng, item, z, 1, 'normal'), playOut: true }).markov;
    const ab = p.replay ? Math.abs(p.replay.meanCost - p.expectedCost) / p.replay.stdErr : Infinity;
    pruefe(`gewürfelt wie gerechnet (${was})`, ab < 4, p.replay ? `${p.expectedCost.toFixed(1)} gerechnet, ${p.replay.meanCost.toFixed(1)} gewürfelt in ${p.replay.runs} Crafts, Hälfte unter ${p.replay.costPercentiles[50].toFixed(1)} Exalted` : p.replayReason);
    if (p.replay) console.log('       ' + p.replay.spendByMove.slice(0, 5).map((s) => `${s.label} ${s.count.toFixed(1)}x = ${s.spent.toFixed(0)}`).join(', '));
  }
  const schritte = mainLine(a.m).steps;
  pruefe('Erster Schritt benannt', schritte.length > 0, schritte.map((s) => { const h = D.handgriff(s.action); return [h.orb, ...h.omen].join(' + '); }).join(' → '));

  // Mitlaufen: nach dem Treffer kopiert, muss der Plan „fertig“ sagen. Nach einem Fehlschlag darf er es nicht.
  const treffer = L.liesItem(eng, `${selten}+40% to Cold Resistance\r\n`);
  const wo = E.locateItem(eng, a.m, L.alsItem(treffer.item));
  pruefe('Treffer erkannt als fertig', wo.ok && E.stepFor(eng, a.m, wo.key).nodes[0].isGoal);
  const daneben = L.liesItem(eng, `${selten}+31 to Strength\r\n`);
  const wo2 = E.locateItem(eng, a.m, L.alsItem(daneben.item));
  const n2 = wo2.ok ? E.stepFor(eng, a.m, wo2.key).nodes[0] : null;
  pruefe('Fehlschlag ist nicht fertig', n2 !== null && !n2.isGoal && !!n2.action, n2?.action ?? wo2.reason);

  // Weiße Basis und magisches Item.
  const weiss = L.liesItem(eng, kopf('Normal', [name]));
  pruefe('weiße Basis gelesen', weiss.ok && weiss.item.seltenheit === 'normal', weiss.fehler);
  const b = loese(weiss.item, [{ modId: tempo.id, tier: 3 }, { modId: feuer.id, tier: 5 }]);
  pruefe('Weg ab weißer Basis', b.m.feasible && b.m.expectedCost > 0, `${D.kosten(b.m.expectedCost, E.priceBasis(eng).rates)}, ${b.ms} ms`);
  // Stufe 1 gegen Stufe 3 und 5. Kleinere Abstände können gleich teuer sein: Greater Orbs lassen
  // niedrige Stufen gar nicht erst zu, der Wunsch „T3 oder besser“ ist dann schon „T2 oder besser“.
  const hoch = L.liesItem(eng, kopf('Normal', [name], 82));
  const teurer = loese(hoch.item, [{ modId: tempo.id, tier: 1 }, { modId: feuer.id, tier: 1 }], 'normal');
  for (const [n, x] of [['T3/T5', b], ['T1/T1', teurer]]) console.log(`       ${n}: ${x.m.expectedCost.toFixed(3)} ${x.m.bound}, Neustarts möglich: ${x.m.restartCost}, erster Schritt ${x.m.nodes.find((k) => k.isStart)?.action}`);
  console.log('       Feuer', feuer.tiers.map((q) => `T${q.display} ilvl${q.ilvl}`).join(' | '));
  console.log('       Tempo', tempo.tiers.map((q) => `T${q.display} ilvl${q.ilvl} ${q.range}`).join(' | '));
  const zuTief = loese(weiss.item, [{ modId: tempo.id, tier: 1 }]);
  pruefe('Stufe 1 auf Item-Level 81 geht nicht', !Number.isFinite(zuTief.m.expectedCost), `${zuTief.m.reason} → ${D.grund(zuTief.m.reason)}`);
  pruefe('höhere Stufen kosten mehr', Number.isFinite(teurer.m.expectedCost) && teurer.m.expectedCost > b.m.expectedCost, D.kosten(teurer.m.expectedCost, E.priceBasis(eng).rates));

  // Jede Bezeichnung, die in den Plänen vorkommt, muss übersetzt sein.
  const namen = new Set([a, b, teurer].flatMap(({ m }) => [...m.nodes.map((x) => x.action), ...m.edges.map((x) => x.action)]).filter(Boolean));
  const roh = [...namen].filter((x) => { const h = D.handgriff(x); return !h.wie || /^(Exalt|Annul|Chaos|Regal|Augment|Transmute|Desecrate)\b(?! Orb)/.test(h.orb); });
  pruefe('alle Schritte haben deutsche Erklärung', roh.length === 0, `${namen.size} Bezeichnungen${roh.length ? `, offen: ${roh.join(' | ')}` : ''}`);
  const omen = [...namen].flatMap((x) => D.handgriff(x).omen);
  const bekannt = new Set(Object.keys(JSON.parse(await readFile(join(ORT, 'kern/data/patches/1.0.0/prices.json'), 'utf8')).omens));
  const fremd = omen.filter((o) => !bekannt.has(o.replaceAll(' ', '')));
  pruefe('alle Omen heißen wie im Spiel', fremd.length === 0, fremd.join(', '));

  const texte = a.m.edges.slice(0, 200).map((k) => D.ausgang(a.m.nodes.find((n) => n.key === k.from), a.m.nodes.find((n) => n.key === k.to), k));
  pruefe('Ausgänge haben Text', texte.every((t) => t && !/undefined|NaN/.test(t)), texte[0]);

  const w = L.waehlbar(eng, l.item, ziele, 'suffix');
  pruefe('Auswahl ohne schon gewählte Familien', w.length > 5 && !w.some((m) => m.id === kaelte.id || m.id === feuer.id), `${w.length} Suffixe`);
  const handel = JSON.parse(await readFile(join(ORT, 'kern/data/trade/gear-stats.json'), 'utf8'));
  const link = L.handelsLink(eng, handel, l.item, ziele, 'Conquerors of Wraeclast').url;
  const frage = JSON.parse(new URL(link).searchParams.get('q'));
  pruefe('Handelslink sucht drei Mods', frage.query.stats[0].filters.length + frage.query.stats.length - 1 >= 3);
} finally {
  await vite.close();
}
console.log(schlecht ? `\n${schlecht} Prüfungen gescheitert.` : '\nAlle Prüfungen bestanden.');
process.exit(schlecht ? 1 : 0);
