// Prüft Einlesen, Rechnen, Mitlaufen und deutsche Texte am echten Rechenkern.
//   node werkzeug/pruefen.mjs             alle Teile nebeneinander
//   node werkzeug/pruefen.mjs --teil 3     nur dieser
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { spawn } from 'node:child_process';

import { ergaenzt } from './zusatzpreise.mjs';

const ORT = join(import.meta.dirname, '..');
const TEILE = 5;
const TEIL = Number(process.argv[process.argv.indexOf('--teil') + 1]) || 0;
if (!TEIL) {
  const laeufe = await Promise.all(Array.from({ length: TEILE }, (_, i) => new Promise((ende) => {
    const k = spawn(process.execPath, [import.meta.filename, '--teil', String(i + 1)], { windowsHide: true });
    let aus = '';
    for (const x of [k.stdout, k.stderr]) x.setEncoding('utf8').on('data', (d) => { aus += d; });
    k.on('close', (code) => { console.log(`── Teil ${i + 1}, ${(performance.now() / 1000).toFixed(0)} s\n${aus.trimEnd()}`); ende({ code, gut: aus.match(/^ok /gm)?.length ?? 0 }); });
  })));
  const kaputt = laeufe.filter((x) => x.code !== 0).length;
  console.log(kaputt ? `\n${kaputt} von ${TEILE} Teilen gescheitert.` : `\nAlle ${laeufe.reduce((n, x) => n + x.gut, 0)} Prüfungen bestanden.`);
  process.exit(kaputt ? 1 : 0);
}
globalThis.fetch = async (adresse) => {
  const name = /(mods|base_items|prices|preise)\.json/.exec(String(adresse))[1];
  const text = await readFile(join(ORT, 'kern/data/patches/1.0.0', `${name === 'preise' ? 'prices' : name}.json`), 'utf8');
  return new Response(/^pr/.test(name) ? JSON.stringify(ergaenzt(JSON.parse(text), JSON.parse(await readFile(join(ORT, 'daten/zusatzpreise.json'), 'utf8')))) : text);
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
  const P = await lade('kern/packages/optimizer/src/cost.ts');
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
  const handel = JSON.parse(await readFile(join(ORT, 'kern/data/trade/gear-stats.json'), 'utf8'));
  const S = await lade('app/suche.ts');
  const alle = S.basen(eng);
  const W = await lade('app/start.ts');
  const ringBasis = alle.find((x) => x.art === 'Rings');
  const ring = L.liesItem(eng, S.basisText(ringBasis, 82)).item;
  const ringPool = E.listMods(eng.data, ring.baseId);
  const vom = (seite, muster) => ({ modId: ringPool[seite].find((m) => muster.test(m.text) && m.source === 'normal').id, tier: 3 });
  const [leben, rfeuer, rkalt] = [vom('prefixes', /maximum Life/), vom('suffixes', /Fire Res/), vom('suffixes', /Cold Res/)];
  const wunsch3 = [leben, rfeuer, rkalt];
  const H = await lade('app/eigen.ts');
  const FM = await lade('app/fragen.ts');
  const goldring = L.liesItem(eng, S.basisText(alle.find((x) => x.name === 'Gold Ring'), 82)).item;
  const vier = [leben, vom('suffixes', /to Strength$/), vom('prefixes', /Rarity of Items/), rfeuer];
  const weiss = L.liesItem(eng, kopf('Normal', [name]));
  if (TEIL === 1) {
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

  {
  // Die Methoden-Datenbank: Was als gerechnet gilt, muss einen Preis haben, und jede Quelle muss es geben.
  const db = JSON.parse(await readFile(join(ORT, 'daten/methoden.json'), 'utf8'));
  const ohnePreis = db.methoden.filter((x) => x.gerechnet).flatMap((x) => x.preis.filter((k) => !((eng.prices.omens[k] ?? eng.prices.currency[k]) > 0)));
  const falsch = db.methoden.filter((x) => !db.beleg[x.beleg] || x.quelle.some((q) => !db.quellen[q]) || (x.beleg === 'offen') === x.gerechnet);
  pruefe('Methoden-Datenbank vollständig', db.methoden.length > 20 && ohnePreis.length === 0 && falsch.length === 0, [...ohnePreis, ...falsch.map((x) => x.name)].join(', '));

  // Flux: mit drei erlaubten Resistenzen billiger als mit einer, und nur, wenn genau eine gewünscht ist.
  const F = await lade('app/flux.ts');
  const fluxRing = { baseId: 'Rings', name: '', basis: 'Rings', level: 82, seltenheit: 'normal', mods: [], hinweise: [] };
  const ringPools = E.listMods(eng.data, 'Rings');
  const rm = (s, re, tier) => ({ modId: ringPools[s].find((x) => re.test(x.text) && x.source === 'normal').id, tier });
  const kalt1 = [rm('prefixes', /maximum Life/, 1), rm('suffixes', /Cold Resistance/, 1)];
  const fl = F.fluxFuer(eng, fluxRing, kalt1);
  const mitF = fl && runSolve(eng, F.fluxAuftrag(eng, fluxRing, kalt1, fl, 1, 'normal', false)).markov;
  const ohneF = loese(fluxRing, kalt1).m;
  pruefe('Flux am Ende ist billiger', fl?.name === 'Chilling Flux' && !!mitF.routes && mitF.expectedCost + fl.preis < ohneF.expectedCost, fl ? `${ohneF.expectedCost.toFixed(0)} ohne, ${mitF.expectedCost.toFixed(0)} + ${fl.preis} mit` : 'kein Flux gefunden');
  const kommtAn = (re) => { const x = E.locateItem(eng, mitF, L.alsItem({ ...fluxRing, seltenheit: 'rare', mods: [{ ...kalt1[0], seite: 'prefix' }, { ...rm('suffixes', re, 1), seite: 'suffix' }] })); return x.ok && E.stepFor(eng, mitF, x.key).nodes[0].isGoal; };
  pruefe('Flux: Fire und Cold zählen als Ziel, Chaos nicht', kommtAn(/Fire Resistance/) && kommtAn(/Cold Resistance/) && !kommtAn(/Chaos Resistance/));
  // Fire sitzt schon drauf, Cold ist gewünscht: Es fehlt nur noch der Flux. Ist Cold selbst schon drauf, gibt es keinen.
  const mitFire = { ...fluxRing, seltenheit: 'rare', mods: [{ ...kalt1[0], seite: 'prefix' }, { ...rm('suffixes', /Fire Resistance/, 1), seite: 'suffix' }] };
  const fl2 = F.fluxFuer(eng, mitFire, kalt1);
  const zuTief2 = { ...mitFire, mods: mitFire.mods.map((m) => (m.seite === 'suffix' ? { ...m, tier: 5 } : m)) };
  pruefe('Flux auf eine schon vorhandene andere Resistenz', fl?.nurNoch === false && fl2?.nurNoch === true && F.fluxFuer(eng, zuTief2, kalt1)?.nurNoch === false);
  pruefe('Flux nicht, wenn die gewünschte schon in schlechter Stufe drauf ist', F.fluxFuer(eng, { ...fluxRing, seltenheit: 'rare', mods: [{ ...rm('suffixes', /Cold Resistance/, 5), seite: 'suffix' }] }, kalt1) === undefined);
  pruefe('Flux nicht bei zwei Resistenzen', F.fluxFuer(eng, fluxRing, [...kalt1, rm('suffixes', /Fire Resistance/, 1)]) === undefined);
  }

  }

  if (TEIL === 2) {
  const w = L.waehlbar(eng, l.item, ziele, 'suffix');
  pruefe('Auswahl ohne schon gewählte Familien', w.length > 5 && !w.some((m) => m.id === kaelte.id || m.id === feuer.id), `${w.length} Suffixe`);
  const link = L.handelsLink(eng, handel, l.item, ziele, 'Conquerors of Wraeclast').url;
  const frage = JSON.parse(new URL(link).searchParams.get('q'));
  pruefe('Handelslink sucht drei Mods', frage.query.stats[0].filters.length + frage.query.stats.length - 1 >= 3);

  // Der Handelsknopf an den Vorschlägen: neue Mods, Schaden von jetzt, tragbar. Zahlen wie im Spiel: (92+212)/2 + (1+40)/2 mal 2,09.
  const H = await lade('app/handel.ts');
  const dolchText = 'Item Class: Daggers\nRarity: Rare\nProbe\nParrying Dagger\n--------\nItem Level: 80\n--------\n83% increased Physical Damage\n16% increased Attack Speed';
  const dolch = { platz: 'Waffe', slot: 'Weapon 1', name: 'Probe', basis: 'Parrying Dagger', text: dolchText, seltenheit: 'rare', werte: [['Dagger', ''], ['Physical Damage', '92-212'], ['Lightning Damage', '1-40'], ['Attacks per Second', '2.09']].slice(1) };
  pruefe('DPS der Waffe aus den Grundwerten', H.waffenDps(dolch.werte) === 360 && H.waffenDps([['Evasion Rating', '628']]) === null && H.waffenDps(undefined) === null, String(H.waffenDps(dolch.werte)));
  const wl = JSON.parse(new URL(H.waffenLink(eng, dolch, 80, 'x')).searchParams.get('q')).query.filters;
  pruefe('Handel: Waffe mit mehr DPS, die der Charakter tragen kann', wl.type_filters.filters.category.option === 'weapon.dagger' && wl.equipment_filters.filters.dps.min === 361 && wl.req_filters.filters.lvl.max === 80 && H.waffenLink(eng, { ...dolch, werte: undefined }, 80, 'x') === null);
  const di = L.liesItem(eng, dolchText).item;
  const krit = (await lade('app/fragen.ts')).alleMods(eng, di.baseId).find((m) => /increased Critical Hit Chance$/.test(m.text));
  const bl = (neu, werte) => JSON.parse(new URL(H.besserLink(eng, handel, { nr: 0, platz: 'Waffe', slot: 'Weapon 1', text: dolchText, item: di, mods: [{ mod: krit, tier: 3 }], neu }, { ...dolch, werte }, 80, 'x', 'schaden').url).searchParams.get('q')).query;
  const gruppen = (q) => q.stats.filter((g) => g.filters.length).reduce((n, g) => n + (g.type === 'and' ? g.filters.length : 1), 0);
  pruefe('Handel: der neue Mod ist Pflicht, der Schaden ersetzt die alten Schadensmods', gruppen(bl(true, dolch.werte)) === 1 && gruppen(bl(false, dolch.werte)) === 1 && bl(false, dolch.werte).filters.equipment_filters.filters.dps.min === 360 && !bl(false, undefined).filters.equipment_filters, `${gruppen(bl(false, dolch.werte))} Mod`);

  // Suche: deutsch wie englisch, und jede angebotene Basis muss der Leser wiedererkennen.
  const kalt = pools.suffixes.filter((m) => S.passt('kälteres', m.text)).map((m) => m.text);
  pruefe('deutsche Modsuche', kalt.length > 0 && kalt.every((x) => /cold/i.test(x) && /resist/i.test(x)), kalt.join(' | '));
  pruefe('Umschrift und Englisch', S.passt('kaelte', '+#% to Cold Resistance') && S.passt('cold res', '+#% to Cold Resistance') && !S.passt('feuer', '+#% to Cold Resistance'));
  const kaputt = alle.filter((x) => { const y = L.liesItem(eng, S.basisText(x, 82)); return !y.ok || y.item.basis !== x.name || y.item.seltenheit !== 'normal' || y.item.level !== 82; });
  pruefe('jede Basis lässt sich lesen', alle.length > 300 && kaputt.length === 0, `${alle.length} Basen${kaputt.length ? `, ${kaputt.length} nicht: ${kaputt.slice(0, 4).map((x) => `${x.name} (${L.liesItem(eng, S.basisText(x, 82)).fehler ?? 'anders gelesen'})`).join(', ')}` : ''}`);
  const stiefel = alle.filter((x) => S.passt('stiefel', `${x.name} ${x.art}`));
  pruefe('„stiefel“ findet Stiefel', stiefel.length > 5 && stiefel.every((x) => x.art === 'Boots'), `${stiefel.length}`);

  // Einkaufsliste: aus denselben gewürfelten Crafts, deren Mittel oben gegen die Rechnung geprüft ist.
  for (const [was, item, z] of [['weiß', weiss.item, [{ modId: tempo.id, tier: 3 }, { modId: kaelte.id, tier: 3 }]], ['selten', l.item, [...L.zieleAus(l.item), { modId: kaelte.id, tier: 3 }]]]) {
    const m = runSolve(eng, { ...L.auftrag(eng, item, z, 1, 'normal'), playOut: true }).markov;
    const p = S.einkauf(eng, 'Boots_str', m.replay, [], was === 'weiß' ? 1 : null);
    const summe = m.replay.spendByMove.reduce((s, x) => s + x.spent, 0);
    pruefe(`Einkaufsliste (${was})`, p.length > 0 && p.every((x) => !/Desecrate|unwanted|removes|Exalt \(|^(Exalt|Annul|Chaos)$/.test(x.name)) && Math.abs(summe / m.expectedCost - 1) < 0.1, p.map((x) => `${S.stueck(x.anzahl)} ${x.name}`).join(', '));
    if (was === 'selten') {
      const start = m.nodes.find((n) => n.isStart);
      const mit = 'Desecrate (Sinistral, Omen of Abyssal Echoes)';
      // Aus der geltenden Preisliste, damit der Fall jede neue Liste übersteht: Knochen, Seitenomen und in vier von zehn Fällen Echoes.
      const pr = P.pricesForBase(eng.prices, eng.data.bases.get('Boots_str'));
      const vierzig = pr.currency.desecrate + pr.omens.OmenofSinistralNecromancy + 0.4 * pr.omens.OmenofAbyssalEchoes;
      pruefe('Echoes nur, wenn es gebraucht wird', /Echoes/.test(start.action) && S.schrittFuer(eng, 'Boots_str', start.action, start.actionCost).omen.length === 0 && !p.some((x) => /Echoes/.test(x.name))
        && S.schrittFuer(eng, 'Boots_str', mit, vierzig).omen.length === 2 && Math.abs(S.echoesAnteil(eng, 'Boots_str', mit, vierzig) - 0.4) < 0.001, `${start.action}: Anteil ${S.echoesAnteil(eng, 'Boots_str', start.action, start.actionCost).toFixed(4)}`);
    }
    pruefe(`Weiße Basis nur ab Weiß (${was})`, p.some((x) => x.name === 'Weiße Basis') === (was === 'weiß'));
    const such = S.truhensuche(p.map((x) => x.name).filter((n) => n !== 'Weiße Basis'));
    const muster = new RegExp(such.slice(1, -1), 'i');
    pruefe(`Truhensuche trifft die Liste (${was})`, such.length <= 250 && p.filter((x) => x.name !== 'Weiße Basis').slice(0, 5).every((x) => muster.test(x.name)) && !muster.test('Scroll of Wisdom'), such);
    const alleNamen = [...new Set(m.nodes.map((n) => n.action).filter(Boolean))];
    const englisch = alleNamen.filter((x) => { const h = D.handgriff(x); return !h.wie || /Im Rechenkern|reveal|unwanted|removes/.test(h.wie + h.orb); });
    pruefe(`Schritte übersetzt (${was})`, englisch.length === 0, englisch.length ? englisch.join(' | ') : `${alleNamen.length} Bezeichnungen`);
    const aus = m.edges.map((k) => D.ausgang(m.nodes.find((n) => n.key === k.from), m.nodes.find((n) => n.key === k.to), k));
    pruefe(`Ausgänge lesbar (${was})`, aus.every((x) => x && !/undefined|NaN/.test(x)), `${aus.length} Ausgänge`);
  }

  }

  if (TEIL === 3) {
  // ── Womit anfangen: ein blauer Ring mit zwei Wünschen gegen die weiße Basis ──
  const rm = loese(ring, wunsch3).m;
  const ab = rm.expectedCost + 1;
  const st = W.starts(rm.holdings, wunsch3, ab);
  const blau = st.find((s) => s.seltenheit === 'magic' && s.ziele.length === 2 && s.ziele.includes(leben) && s.ziele.includes(rfeuer));
  pruefe('Blauer Ring mit zwei Wünschen steht zur Wahl', !!blau && st[0].ziele.length === 2 && blau.wert > ab / 2, blau && `ab Weiß ${ab.toFixed(1)}, blau noch ${blau.rest.toFixed(1)}, lohnt bis ${blau.wert.toFixed(1)} Exalted, ${st.length} Zeilen`);
  pruefe('Startliste nur aus gewählten Wünschen und lohnend', st.every((s) => s.wert >= 1 && s.ziele.length < 3 && s.ziele.every((z) => wunsch3.includes(z)) && (s.seltenheit === 'magic' || s.ziele.length > 2)));
  // Unabhängig gerechnet: derselbe Ring als eigenes blaues Item, ohne den Plan ab Weiß.
  const alsBlau = { ...ring, seltenheit: 'magic', mods: [{ ...leben, zeile: '', seite: 'prefix', fest: false, desecrated: false }, { ...rfeuer, zeile: '', seite: 'suffix', fest: false, desecrated: false }] };
  const eigen = loese(alsBlau, wunsch3).m;
  pruefe('Restkosten stimmen mit eigener Rechnung', Math.abs(eigen.expectedCost - blau.rest) / blau.rest < 0.02, `${blau.rest.toFixed(2)} gegen ${eigen.expectedCost.toFixed(2)}`);
  const da = E.locateItem(eng, rm, L.alsItem(alsBlau));
  pruefe('Gekaufter Ring wird im Plan wiedergefunden', da.ok && da.key === blau.ort && !!E.stepFor(eng, rm, blau.ort)?.nodes[0].action);
  const w10 = W.wege(ab, st, (id) => (id === blau.id ? 10 : undefined), 40);
  pruefe('Günstigster Weg kippt mit dem Preis', w10[0].start === blau && Math.abs(w10[0].gesamt - 10 - blau.rest) < 1e-9
    && W.wege(ab, st, () => ab * 2, undefined)[0].art === 'weiss' && W.wege(ab, st, () => ab, 5)[0].art === 'fertig');
  const sl = JSON.parse(new URL(W.startLink(eng, handel, ring, wunsch3, blau, 'Conquerors of Wraeclast').url).searchParams.get('q')).query;
  pruefe('Handelssuche: blau, diese Basis, zwei Mods, Item-Level', sl.type === ringBasis.name && sl.filters.type_filters.filters.rarity.option === 'magic' && sl.stats[0].filters.length + sl.stats.length - 1 === 2 && sl.filters.type_filters.filters.ilvl.min > 1, `Item-Level ab ${sl.filters.type_filters.filters.ilvl.min}`);
  const wurf = runSolve(eng, { ...L.auftrag(eng, ring, wunsch3, 1, 'normal'), playOut: true }).markov.replay;
  const liste3 = S.einkauf(eng, ring.baseId, wurf, [], 1);
  const summe3 = liste3.reduce((s, x) => s + x.summe, 0);
  pruefe('Preisliste ergibt den Preis des Crafts', Math.abs(summe3 / ab - 1) < 0.1 && liste3.every((x) => x.summe >= 0), `${summe3.toFixed(1)} gegen ${ab.toFixed(1)}: ${liste3.slice(0, 4).map((x) => `${x.name} ${x.summe.toFixed(1)}`).join(', ')}`);

  // ── Schon drauf: ein von Hand beschriebenes Item muss genau so gelesen werden, wie es gewählt wurde ──
  const anders = [];
  let gelesen = 0;
  let zwillinge = 0;
  for (const basis of new Map(alle.map((x) => { const i = L.liesItem(eng, S.basisText(x, 100)).item; return [i.baseId, i]; })).values()) {
    for (const m of FM.alleMods(eng, basis.baseId)) for (const t of m.tiers) {
      const r = L.liesItem(eng, H.eigenText(eng, basis, [{ modId: m.id, tier: t.display }]));
      gelesen++;
      const wunsch = { modId: m.id, tier: t.display };
      const genau = r.ok && r.item.mods[0]?.modId === m.id && r.item.mods[0].tier === t.display && !r.item.hinweise.length;
      if (!genau) zwillinge++;
      if (!r.ok || r.item.mods.length !== 1 || !L.erfuellt(r.item, H.angleichen(eng, r.item, [wunsch])[0]) || !H.vonHand(r.item)
        || r.item.seltenheit !== (m.source === 'normal' ? 'magic' : 'rare') || r.item.mods[0].desecrated !== (m.source === 'desecrated')) anders.push(`${basis.baseId} ${m.id} T${t.display}: ${r.fehler ?? JSON.stringify([r.item.mods, r.item.hinweise])}`);
    }
  }
  pruefe('jeder Mod kommt als „schon drauf“ richtig zurück', gelesen > 5000 && zwillinge < 40 && anders.length === 0, `${gelesen} Stufen, ${zwillinge} davon über einen gleichlautenden Mod${anders.length ? `, ${anders.length} anders: ${anders.slice(0, 5).join(' || ')}` : ''}`);
  const beschrieben = L.liesItem(eng, H.eigenText(eng, ring, [leben, rfeuer])).item;
  const zuDritt = L.liesItem(eng, H.eigenText(eng, ring, wunsch3)).item;
  pruefe('Farbe folgt aus den Mods', beschrieben.seltenheit === 'magic' && zuDritt.seltenheit === 'rare' && zuDritt.mods.length === 3 && L.liesItem(eng, H.eigenText(eng, ring, [])).item.seltenheit === 'normal');
  pruefe('kopiertes Item gilt nicht als beschrieben', !H.vonHand(l.item));

  // ── Fractured: Der markierte Mod kommt fest zurück, kein Weg nimmt ihn herunter, und Nachkaufen macht es nie teurer ──
  const fests = [];
  for (const m of FM.alleMods(eng, ring.baseId)) {
    const r = L.liesItem(eng, H.eigenText(eng, ring, [{ modId: m.id, tier: m.tiers[0].display, fest: true }]));
    if (!r.ok || r.item.seltenheit !== 'rare' || r.item.mods.length !== 1 || !r.item.mods[0].fest || !H.vonHand(r.item)) fests.push(m.id);
  }
  pruefe('jeder Mod kommt als „fractured“ fest zurück', fests.length === 0, fests.slice(0, 5).join(', '));
  const festesItem = L.liesItem(eng, H.eigenText(eng, ring, [{ ...leben, fest: true }, rfeuer])).item;
  const losesItem = L.liesItem(eng, H.eigenText(eng, ring, [leben, rfeuer])).item;
  const festPlan = (ersatz) => runSolve(eng, L.auftrag(eng, festesItem, wunsch3, 1, 'normal', false, ersatz)).markov;
  const einzeln = festPlan(undefined);
  const mitErsatz = festPlan(5);
  const verloren = (m) => m.nodes.filter((n) => !n.present.some((p) => /maximum Life/.test(p.text)));
  pruefe('Fractured Mod geht auf keinem Schritt verloren', !!einzeln.routes && einzeln.nodes.length > 1 && verloren(einzeln).length === 0 && verloren(mitErsatz).length === 0, `${einzeln.nodes.length} Zustände`);
  const losePlan = runSolve(eng, L.auftrag(eng, { ...losesItem, seltenheit: 'rare' }, wunsch3, 1, 'normal')).markov;
  pruefe('Fractured macht das Craften billiger als derselbe lose Mod', einzeln.expectedCost < losePlan.expectedCost, `${einzeln.expectedCost.toFixed(1)} gegen ${losePlan.expectedCost.toFixed(1)} Exalted`);
  pruefe('Nachkaufbar ist nie teurer als einmalig', !!mitErsatz.routes && mitErsatz.expectedCost <= einzeln.expectedCost * 1.001, `${mitErsatz.expectedCost.toFixed(1)} gegen ${einzeln.expectedCost.toFixed(1)}`);
  const nurRest = loese(beschrieben, wunsch3).m;
  pruefe('mit „schon drauf“ wird nur der Rest gerechnet', Math.abs(nurRest.expectedCost - blau.rest) / blau.rest < 0.02 && nurRest.expectedCost < ab / 2, `${nurRest.expectedCost.toFixed(1)} statt ${ab.toFixed(1)} Exalted ab Weiß`);

  // Das Beispiel aus dem Gespräch vom 23.12.2026: Ring mit Life und Strength, dazu Rarity und Fire Resistance.
  // Direkt ab Blau wird der Rechner nicht fertig. Die Seite nimmt deshalb den Plan ab Weiß und steigt darin ein.
  const vierPlan = loese(goldring, vier, 'kurz').m;
  const einstieg = [1, 2, 3].map((n) => E.locateItem(eng, vierPlan, L.alsItem(L.liesItem(eng, H.eigenText(eng, goldring, vier.slice(0, n))).item)));
  const reste = einstieg.map((x) => (x.ok && x.level === undefined ? vierPlan.holdings.find((h) => h.key === x.key)?.cost : undefined));
  pruefe('Ringbeispiel: Einstieg mit ein, zwei, drei fertigen Mods', !!vierPlan.routes && reste.every((x) => x > 0) && vierPlan.expectedCost > reste[0] && reste[0] > reste[1] && reste[1] > reste[2]
    && einstieg.every((x) => !!E.stepFor(eng, vierPlan, x.key)?.nodes[0].action), `ab Weiß ${vierPlan.expectedCost.toFixed(0)}, danach ${reste.map((x) => x?.toFixed(0)).join(', ')} Exalted`);

  // ── Gekaufte Basis: ein Desecrated-Mod darauf nähme dem Weg den einen Platz ──
  const kennungen = (z) => { const q = JSON.parse(new URL(W.startLink(eng, handel, ring, wunsch3, { ...blau, ziele: z }, 'Conquerors of Wraeclast').url).searchParams.get('q')); return q.query.stats.flatMap((g) => g.filters.map((f) => f.id)); };
  const gewoehnlich = kennungen([leben, rfeuer]);
  const dunkel = FM.alleMods(eng, ring.baseId).find((m) => m.source === 'desecrated' && kennungen([{ modId: m.id, tier: 1 }]).length);
  pruefe('Basissuche ohne Desecrated-Mods', gewoehnlich.length >= 2 && !gewoehnlich.some((x) => x.startsWith('desecrated.')) && /desecrated\./.test(L.handelsLink(eng, handel, ring, [leben], 'x').url), gewoehnlich.join(', '));
  pruefe('gewünschter Desecrated-Mod bleibt auffindbar', !!dunkel && kennungen([{ modId: dunkel.id, tier: 1 }]).some((x) => x.startsWith('desecrated.')), dunkel?.text);

  const mitArten = (arten) => { const q = JSON.parse(new URL(W.startLink(eng, handel, ring, wunsch3, { ...blau, ziele: [leben, rfeuer] }, 'x', arten).url).searchParams.get('q')).query; return { ids: q.stats.flatMap((g) => g.filters.map((f) => f.id.split('.')[0])), item: q.filters.misc_filters?.filters.fractured_item?.option }; };
  const [beide, keine] = [mitArten({ desecrated: true, fractured: true }), mitArten({ desecrated: false, fractured: false })];
  pruefe('Basissuche: Desecrated und Fractured einzeln schaltbar', ['explicit', 'desecrated', 'fractured'].every((x) => beide.ids.includes(x)) && beide.item === undefined && keine.ids.length >= 2 && keine.ids.every((x) => x === 'explicit') && keine.item === 'false');

  }

  if (TEIL === 4) {
  // ── Fragebogen: jede Art führt zu Basen und Mods, und nichts Unmögliches wird angeboten ──
  const F = await lade('app/fragen.ts');
  const arten = new Set(F.ARTEN.flatMap((x) => x.kategorien));
  const ohne = [...eng.data.bases.values()].filter((x) => !/Tablet/.test(x.category) && !arten.has(x.category));
  pruefe('Fragebogen kennt jede Item-Art', ohne.length === 0, ohne.map((x) => x.id).join(', '));
  const wege = F.ARTEN.flatMap((x) => F.varianten(eng, x).map((v) => ({ x, v, b: F.basenZu(eng, v.id), m: F.alleMods(eng, v.id) })));
  pruefe('jede Variante hat Namen, Basen und Mods', wege.every((w) => w.b.length > 0 && w.m.length > 10) && F.ARTEN.every((x) => { const v = F.varianten(eng, x).map((y) => y.name); return new Set(v).size === v.length; }), `${wege.length} Varianten, ${wege.reduce((s, w) => s + w.b.length, 0)} Basen`);
  const falsch = wege.filter((w) => { const y = L.liesItem(eng, S.basisText(w.b[0], 82)); return !y.ok || y.item.baseId !== w.v.id; });
  pruefe('gewählte Basis trägt genau die gezeigten Mods', falsch.length === 0, falsch.map((w) => w.v.id).join(', '));
  const roh1 = JSON.parse(await readFile(join(ORT, 'kern/data/patches/1.0.0/base_items.json'), 'utf8')).items;
  const verloren = wege.filter((w) => { const p = roh1.find((x) => x.id === w.v.id).pools; const soll = new Set(['normal', 'essence', 'desecrated'].flatMap((k) => [...(p[k]?.prefixes ?? []), ...(p[k]?.suffixes ?? [])])); return soll.size !== new Set(w.m.map((x) => x.id)).size; });
  pruefe('kein Mod der Spieldaten fehlt in der Liste', verloren.length === 0, verloren.map((w) => w.v.id).join(', '));
  const evasion = F.alleMods(eng, 'Boots_dex');
  const res = evasion.filter((m) => m.source === 'normal' && F.themaPasst('Resistenzen', m.text)).map((m) => m.text);
  pruefe('Resistenzen auf Evasion-Stiefeln', res.length === 4 && ['Fire', 'Cold', 'Lightning', 'Chaos'].every((x) => res.some((y) => y.includes(x))), res.join(' | '));
  pruefe('Evasion-Stiefel ohne Energy Shield, Angriffstempo nur anderswo', !evasion.some((m) => m.source === 'normal' && /Energy Shield/.test(m.text)) && !evasion.some((m) => /Attack Speed/.test(m.text)) && F.anderswo(eng, 'Boots_dex', 'angriffstempo').some((x) => x.arten.includes('Handschuhe')));
  const suf = evasion.filter((m) => m.source === 'normal' && m.type === 'suffix');
  const drei = suf.filter((m) => /Resistance/.test(m.text)).slice(0, 3).map((m) => ({ modId: m.id, tier: 3 }));
  const viertes = F.hindernis(evasion, drei, suf.find((m) => /Dexterity/.test(m.text)), 82);
  // Shock und Chill teilen eine Familie. Essence neben gewürfelt erlaubt der Kern dagegen, wie im Spiel.
  const dauer = suf.filter((m) => m.family === 'ReducedAilmentDuration');
  const doppelt = F.hindernis(evasion, [{ modId: dauer[0].id, tier: 1 }], dauer[1], 82);
  const frei = F.hindernis(evasion, drei.slice(0, 2), suf.find((m) => m.id === drei[2].modId), 82);
  pruefe('viertes Suffix und doppelte Familie gesperrt', /vergeben/.test(viertes) && /schließt/.test(doppelt) && frei === null, [viertes, doppelt, frei].join(' | '));
  const top = F.basenZu(eng, 'Boots_dex')[0];
  const frisch = L.liesItem(eng, S.basisText(top, 82)).item;
  const fw = loese(frisch, [{ modId: evasion.find((m) => m.source === 'normal' && /Movement Speed/.test(m.text)).id, tier: 3 }, drei[0]]);
  pruefe('Weg für das Item aus dem Fragebogen', fw.m.feasible && fw.m.expectedCost > 0, `${top.name} (${top.text}), ${D.kosten(fw.m.expectedCost, E.priceBasis(eng).rates)}`);

  // ── Charakter: dieselben Stiefel einmal vom Spiel, einmal aus Path of Building ──
  const C = await lade('app/charakter.ts');
  const mod = (description, flags) => ({ description, ...(flags ? { flags } : {}) });
  const teil = (inventoryId, mehr) => ({ inventoryId, rarity: 'Rare', name: 'Storm Pace', typeLine: name, baseType: name, ilvl: 81, identified: true, explicitMods: [mod('30% increased Movement Speed', { fractured: true }), mod('+12% to [Resistances|Fire Resistance]')], ...mehr });
  const spiel = C.ausSpiel({ name: 'Probe', class: 'Druid1', level: 88, league: 'Standard', equipment: [
    teil('Boots'), teil('Ring', { corrupted: true }), teil('Helm', { rarity: 'Unique' }), teil('Flask', {}), teil('Gloves', { identified: false }), teil('Belt', { duplicated: true }),
  ] }, 1);
  const schuh = L.liesItem(eng, spiel.teile.find((t) => t.platz === 'Stiefel').text);
  pruefe('Charakter vom Spiel gelesen', spiel.klasse === 'Druid' && spiel.teile.length === 5 && schuh.ok && schuh.item.mods.length === 2 && schuh.item.mods[0].fest && schuh.item.hinweise.every((h) => !/Nicht erkannt/.test(h)), spiel.teile.map((t) => `${t.platz}: ${C.befund(eng, t).text}`).join(' | '));
  pruefe('Unveränderbares ist gesperrt', ['Ring 1', 'Helm', 'Handschuhe', 'Gürtel'].every((p) => !C.befund(eng, spiel.teile.find((t) => t.platz === p)).geht) && /4 Plätze frei, 1 schwacher Mod/.test(C.befund(eng, spiel.teile.find((t) => t.platz === 'Stiefel')).text));
  const xml = `<?xml version="1.0"?><PathOfBuilding2><Build level="88" className="Druid" ascendClassName="None"/><Items activeItemSet="2"><Item id="7">\nRarity: RARE\nStorm Pace\n${name}\nUnique ID: abc\nItem Level: 81\nImplicits: 1\n{rune}+10 to maximum Life\n{fractured}30% increased Movement Speed\n{range:0.5}+(10-14)% to Fire Resistance\n<ModRange range="0.5" id="1"/></Item><ItemSet id="1"><Slot name="Boots" itemId="0"/></ItemSet><ItemSet id="2"><Slot itemId="7" name="Boots"/></ItemSet></Items></PathOfBuilding2>`;
  const alsCode = (x) => deflateSync(x).toString('base64').replaceAll('+', '-').replaceAll('/', '_');
  const pob = await C.ausPobCode(alsCode(xml), 1);
  const pobSchuh = L.liesItem(eng, pob.teile[0].text);
  pruefe('Charakter aus Path-of-Building-Code gleich', pobSchuh.ok && JSON.stringify(pobSchuh.item.mods) === JSON.stringify(schuh.item.mods), pob.name);
  const absage = async (x) => C.ausPobCode(x, 1).then(() => '', (e) => e.message);
  pruefe('Falscher Code erklärt', /Exile 1/.test(await absage(alsCode(xml.replaceAll('PathOfBuilding2', 'PathOfBuilding')))) && /Link/.test(await absage('https://pobb.in/abc')) && /vollständig/.test(await absage(alsCode(xml).slice(0, 80))));
  const voll = { mods: [['a', 5], ['b', 1], ['c', 4], ['d', 2], ['e', 6]].map(([modId, tier]) => ({ modId, tier, fest: modId === 'a' })) };
  const alle5 = L.zieleAus(voll).map((z) => (z.modId === 'e' ? { ...z, tier: 3 } : z));
  pruefe('Weniger behalten: Festes, Bestes und der Wunsch', L.wenigerZiele(voll, alle5).map((z) => z.modId).join('') === 'abe' && L.wenigerZiele(voll, alle5.slice(3)) === null);
  const hebe = runSolve(eng, L.auftrag(eng, schuh.item, [L.zieleAus(schuh.item)[0], { modId: feuer.id, tier: L.startStufe(feuer, 81) }], 1, 'normal')).markov;
  pruefe('Schwacher Mod lässt sich anheben', hebe.expectedCost > 0 && Number.isFinite(hebe.expectedCost) && hebe.nodes.some((n) => n.isGoal), `${hebe.expectedCost?.toFixed(0)} Exalted, zuerst ${hebe.nodes.find((n) => n.isStart)?.action}`);

  }

  if (TEIL === 5) {
  const vierPlan = loese(goldring, vier, 'kurz').m;
  // ── Aus dem Gespräch vom 23.12.2026: Amulett, zwei Wege, Katalysatoren ──
  const { loese: mitRueckfall } = await lade('app/loesen.ts');
  const K = await lade('app/katalysator.ts');
  const amulett = L.liesItem(eng, S.basisText(alle.find((x) => x.name === 'Gold Amulet'), 82)).item;
  const aMods = FM.alleMods(eng, amulett.baseId);
  const aw = (...ids) => ids.map((x) => { const m = aMods.find((y) => y.id === `Amulets/${x}`); return { modId: m.id, tier: L.startStufe(m, 82) }; });
  const rechne = (i, z, genau = false, stufe = 'kurz') => { const l = mitRueckfall(eng, L.auftrag(eng, i, z, 1, stufe, genau)); return { m: l.ergebnis.markov, ohne: l.ohneForgemarks }; };
  const attribute = ['Strength', 'Dexterity', 'Intelligence'].map((x) => rechne(amulett, aw(`PerfectEssence_Percentage${x}`)).m);
  pruefe('Amulett mit increased Strength, Dexterity oder Intelligence hat einen Weg', attribute.every((m) => m.routes && m.expectedCost > 0 && Number.isFinite(m.expectedCost)), attribute.map((m) => m.expectedCost.toFixed(1)).join(', '));
  const vierA = aw('BaseSpirit', 'AllAttributes', 'PerfectEssence_PercentageStrength', 'Desecrated_AuraEffect');
  const av = rechne(amulett, vierA), ag = rechne(amulett, vierA, true);
  pruefe('Amulett aus dem Gespräch: Weg über den Rückfall ohne Forgemarks', !!av.m.routes && av.ohne && av.m.expectedCost > 0, `${av.m.expectedCost.toFixed(0)} Exalted`);
  const aStarts = W.starts(av.m.holdings, vierA, av.m.expectedCost + 1);
  pruefe('Amulett: blaue Basis mit Spirit und Attributen wird vorgeschlagen', aStarts.some((s) => s.seltenheit === 'magic' && s.ziele.length === 2 && s.ziele.includes(vierA[0]) && s.ziele.includes(vierA[1])), aStarts.map((s) => `${s.ziele.length} Mods bis ${s.wert.toFixed(0)}`).join(', '));
  const vg = rechne(goldring, vier, true);
  const fremdeAmZiel = (m) => m.nodes.filter((n) => n.isGoal).some((n) => (n.junkPrefixes ?? 0) + (n.junkSuffixes ?? 0) > 0);
  pruefe('„Genau mein Item“ kostet mehr als der günstigste Weg', !!vg.m.routes && vg.m.expectedCost > vierPlan.expectedCost && !!ag.m.routes && ag.m.expectedCost > av.m.expectedCost, `Ring ${vierPlan.expectedCost.toFixed(0)} gegen ${vg.m.expectedCost.toFixed(0)}, Amulett ${av.m.expectedCost.toFixed(0)} gegen ${ag.m.expectedCost.toFixed(0)}`);
  // Dasselbe fertige Item, einmal mit einem fremden Suffix: Nur der günstigste Weg darf dort aufhören.
  const fertigText = H.eigenText(eng, goldring, vier);
  const mitFremdem = L.alsItem(L.liesItem(eng, fertigText).item);
  const fremd3 = { ...mitFremdem, suffixes: [...mitFremdem.suffixes, { modId: vom('suffixes', /to Dexterity$/).modId, tierDisplay: 3 }] };
  const amZiel = (m, i) => { const o = E.locateItem(eng, m, i); return o.ok ? E.stepFor(eng, m, o.key).nodes[0].isGoal : o.reason; };
  pruefe('Fremder Mod: günstig fertig, genau noch nicht', amZiel(vierPlan, fremd3) === true && amZiel(vg.m, fremd3) === false && amZiel(vg.m, mitFremdem) === true && !fremdeAmZiel(vg.m), [amZiel(vierPlan, fremd3), amZiel(vg.m, fremd3), amZiel(vg.m, mitFremdem)].join(', '));
  pruefe('Überzählige Mods gezählt, feste nicht', L.zuViel({ mods: [{ modId: 'a', fest: false }, { modId: 'b', fest: false }, { modId: 'c', fest: true }] }, [{ modId: 'a', tier: 1 }]) === 1);
  // Nur eine Seite frei halten: liegt im Preis dazwischen und lässt auf der anderen Seite einen fremden Mod zu.
  const nur = { prefix: rechne(goldring, vier, 'prefix').m, suffix: rechne(goldring, vier, 'suffix').m };
  const zwischen = (m) => m.routes && m.expectedCost >= vierPlan.expectedCost * 0.98 && m.expectedCost <= vg.m.expectedCost * 1.02;
  pruefe('Nur eine Seite frei: Preis zwischen beiden Wegen', zwischen(nur.prefix) && zwischen(nur.suffix), `Präfixe frei ${nur.prefix.expectedCost.toFixed(0)}, Suffixe frei ${nur.suffix.expectedCost.toFixed(0)}, zwischen ${vierPlan.expectedCost.toFixed(0)} und ${vg.m.expectedCost.toFixed(0)}`);
  pruefe('Nur eine Seite frei: fremder Suffix nur bei „Präfixe frei“ erlaubt', amZiel(nur.prefix, fremd3) === true && amZiel(nur.suffix, fremd3) === false, [amZiel(nur.prefix, fremd3), amZiel(nur.suffix, fremd3)].join(', '));
  const kr = K.katalysatoren(eng, goldring, [leben, rfeuer, rkalt]).map((k) => k.name).sort().join();
  pruefe('Katalysatoren passend zum Ring, keine auf Stiefeln', kr === "Flesh Catalyst,Tul's Catalyst,Xoph's Catalyst" && K.katalysatoren(eng, l.item, ziele).length === 0 && K.katalysatoren(eng, amulett, vierA)[0].name === 'Adaptive Catalyst', kr);
  }
} finally {
  await vite.close();
}
if (schlecht) console.log(`${schlecht} Prüfungen gescheitert.`);
process.exit(schlecht ? 1 : 0);
