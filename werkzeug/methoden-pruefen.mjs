// Prüft jede selbst eingebaute Methode am Rechenkern: Sie wird künstlich billig gemacht, damit der Plan sie wirklich
// benutzt, dann wird der Plan an echten Item-Verläufen nachgewürfelt. Gewürfelt und gerechnet müssen zusammenpassen.
//   node werkzeug/methoden-pruefen.mjs            alle, nebeneinander
//   node werkzeug/methoden-pruefen.mjs --eichen   würfelt absichtlich mit falschem Qualitätsfaktor, muss scheitern
//   node werkzeug/methoden-pruefen.mjs <name>     nur eine
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ergaenzt } from './zusatzpreise.mjs';

const ORT = join(import.meta.dirname, '..');
const LEBEN = ['prefixes', /maximum Life/]; const MANA = ['prefixes', /maximum Mana/];
const FEUER = ['suffixes', /Fire Resistance/]; const KAELTE = ['suffixes', /Cold Resistance/]; const BLITZ = ['suffixes', /Lightning Resistance/];
const STAERKE = ['suffixes', /to Strength/];
/** halten: Mods auf dem seltenen Startitem mit Stufe. ohne: gesperrte Mittel. preis: künstliche Preise. zeigt: Name, der im Plan vorkommen muss. */
const FAELLE = {
  qualitaet: { basis: 'Rings', halten: [[...LEBEN, 3], [...MANA, 3], [...FEUER, 3]], ziel: [[...LEBEN, 3], [...FEUER, 3], [...KAELTE, 2]], preis: { OmenofCatalysingExaltation: 0.1, 'katalysator:cold': 0.01, annul: 5 }, ohne: ['fracturing'], zeigt: /Catalysing/ },
  greater: { basis: 'Boots_str', halten: [[...LEBEN, 3]], ziel: [[...LEBEN, 3], [...FEUER, 2], [...KAELTE, 2]], preis: { OmenofGreaterExaltation: 0.01, annul: 5 }, ohne: ['fracturing'], zeigt: /Greater Exaltation/ },
  erasure: { basis: 'Boots_str', halten: [[...LEBEN, 2], [...FEUER, 3], [...STAERKE, 3]], ziel: [[...LEBEN, 2], [...FEUER, 3], [...KAELTE, 3]], preis: { OmenofDextralErasure: 0.5, chaos: 0.5 }, ohne: ['fracturing'], zeigt: /Chaos \((Dextral|Sinistral)/ },
  chaosStark: { basis: 'Boots_str', halten: [[...LEBEN, 2], [...STAERKE, 3]], ziel: [[...LEBEN, 2], [...KAELTE, 2]], preis: { chaos_greater: 0.5, chaos_perfect: 0.6 }, ohne: ['fracturing', 'desecrate', 'desecrate_ancient'], zeigt: /Chaos \((Greater|Perfect)/ },
  alchemy: { basis: 'Boots_str', ziel: [[...LEBEN, 4], [...FEUER, 4]], preis: { alchemy: 0.05 }, ohne: ['fracturing'], zeigt: /Alchemy/ },
  fracturing: { basis: 'Boots_str', halten: [[...LEBEN, 2], [...MANA, 4], [...FEUER, 3], [...BLITZ, 5]], ziel: [[...LEBEN, 2], [...KAELTE, 2]], preis: { fracturing: 0.5 }, ohne: ['forgemark', 'forgemark_greater', 'forgemark_perfect'], zeigt: /Fracturing/ },
  fracturingWeiss: { basis: 'Boots_str', ziel: [[...LEBEN, 1], [...FEUER, 1], [...KAELTE, 1]], preis: { fracturing: 0.5 }, ohne: ['forgemark', 'forgemark_greater', 'forgemark_perfect'], zeigt: /Fracturing/ },
};

const eichen = process.argv.includes('--eichen');
const nur = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!nur) {
  // Je Fall ein eigener Prozess, höchstens vier zugleich.
  const warten = eichen ? ['qualitaet'] : Object.keys(FAELLE);
  let schlecht = 0;
  const arbeiter = async () => {
    for (let f = warten.shift(); f; f = warten.shift()) {
      const kind = spawn(process.execPath, [import.meta.filename, f, ...(eichen ? ['--eichen'] : [])], { stdio: ['ignore', 'inherit', 'inherit'] });
      if (await new Promise((r) => { kind.on('exit', r); }) !== 0) schlecht++;
    }
  };
  await Promise.all([1, 2, 3, 4].map(arbeiter));
  console.log(schlecht ? `${schlecht} Methoden gescheitert` : 'alle Methoden bestanden');
  process.exit(schlecht ? 1 : 0);
}

const J = async (p) => JSON.parse(await readFile(join(ORT, p), 'utf8'));
globalThis.fetch = async (a) => {
  const n = /(mods|base_items|prices|preise)\.json/.exec(String(a))[1];
  const j = await J(`kern/data/patches/1.0.0/${n === 'preise' ? 'prices' : n}.json`);
  return new Response(JSON.stringify(/^pr/.test(n) ? ergaenzt(j, await J('daten/zusatzpreise.json')) : j));
};
const { createServer } = await import('vite');
const vite = await createServer({
  configFile: join(ORT, 'vite.config.ts'), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error',
  // Eichung: Der Würfler rechnet mit halbem Faktor, der Plan mit dem richtigen.
  plugins: eichen ? [{ name: 'eichen', enforce: 'pre', transform: (code, id) => (/markovReplay\.ts/.test(id) ? code.replace('? QUALITAET_FAKTOR : 1', '? QUALITAET_FAKTOR / 2 : 1') : null) }] : [],
});
let gut = false;
try {
  const lade = (p) => vite.ssrLoadModule(join(ORT, p).replaceAll('\\', '/'));
  const [L, E, S, D] = [await lade('app/logik.ts'), await lade('kern/src/lib/engine.ts'), await lade('kern/src/lib/solve.ts'), await lade('app/deutsch.ts')];
  const eng = await E.loadEngine();
  const f = FAELLE[nur];
  const pools = E.listMods(eng.data, f.basis);
  const id = ([seite, re]) => pools[seite].find((m) => re.test(m.text) && m.source === 'normal').id;
  const item = {
    baseId: f.basis, name: '', basis: f.basis, level: 82, seltenheit: f.halten ? 'rare' : 'normal', hinweise: [],
    mods: (f.halten ?? []).map((m) => ({ modId: id(m), zeile: '', seite: m[0] === 'prefixes' ? 'prefix' : 'suffix', tier: m[2], fest: false, desecrated: false })),
  };
  const auftrag = L.auftrag(eng, item, f.ziel.map((m) => ({ modId: id(m), tier: m[2] })), 1, 'normal');
  const loese = (preis, excluded) => {
    const p = { ...eng.prices, currency: { ...eng.prices.currency }, omens: { ...eng.prices.omens } };
    for (const [k, v] of Object.entries(preis)) (k.startsWith('Omen') ? p.omens : p.currency)[k] = v;
    return S.runSolve({ ...eng, prices: p }, { ...auftrag, excluded, playOut: true }).markov;
  };
  const m = loese(f.preis, f.ohne);
  const benutzt = (m.replay?.spendByMove ?? []).filter((s) => f.zeigt.test(s.label));
  const abstand = m.replay ? Math.abs(m.replay.meanCost - m.expectedCost) / m.replay.stdErr : Infinity;
  // Die Zustände kennen von unerwünschten Mods nur die Zahl, nicht die Familie. Deshalb gilt neben der Streuung eine Grenze von 5 %.
  const passt = m.replay && (abstand < 4 || Math.abs(m.replay.meanCost / m.expectedCost - 1) < 0.05);
  const ohneText = benutzt.filter((s) => { const h = D.handgriff(s.label); return !h.wie || /quality:|^Exalt\b/.test([h.orb, ...h.omen].join()); });
  gut = benutzt.length > 0 && passt && ohneText.length === 0;
  console.log(`${gut ? 'ok    ' : 'FEHLER'} ${nur}: gerechnet ${m.expectedCost.toFixed(1)} ${m.bound}, gewürfelt ${m.replay ? `${m.replay.meanCost.toFixed(1)} ±${m.replay.stdErr.toFixed(1)}, ${abstand.toFixed(1)} Streuungen` : m.replayReason ?? m.reason}; ${benutzt.length ? benutzt.slice(0, 2).map((s) => `${s.label} ${s.count.toFixed(2)}x`).join(', ') : `Methode nie benutzt: ${(m.replay?.spendByMove ?? []).slice(0, 5).map((s) => s.label).join(' | ')}`}${ohneText.length ? `, ohne Text: ${ohneText[0].label}` : ''}`);
} finally { await vite.close(); }
process.exit(gut ? 0 : 1);
