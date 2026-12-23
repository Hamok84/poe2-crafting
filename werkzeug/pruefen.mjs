// Prüft Einlesen, Rechnen, Mitlaufen und deutsche Texte am echten Rechenkern.
//   node werkzeug/pruefen.mjs
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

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

  // Suche: deutsch wie englisch, und jede angebotene Basis muss der Leser wiedererkennen.
  const S = await lade('app/suche.ts');
  const kalt = pools.suffixes.filter((m) => S.passt('kälteres', m.text)).map((m) => m.text);
  pruefe('deutsche Modsuche', kalt.length > 0 && kalt.every((x) => /cold/i.test(x) && /resist/i.test(x)), kalt.join(' | '));
  pruefe('Umschrift und Englisch', S.passt('kaelte', '+#% to Cold Resistance') && S.passt('cold res', '+#% to Cold Resistance') && !S.passt('feuer', '+#% to Cold Resistance'));
  const alle = S.basen(eng);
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
      pruefe('Echoes nur, wenn es gebraucht wird', /Echoes/.test(start.action) && S.schrittFuer(eng, 'Boots_str', start.action, start.actionCost).omen.length === 0 && !p.some((x) => /Echoes/.test(x.name))
        && S.schrittFuer(eng, 'Boots_str', mit, 7.342 + 125.4 + 0.4 * 527.4).omen.length === 2 && Math.abs(S.echoesAnteil(eng, 'Boots_str', mit, 7.342 + 125.4 + 0.4 * 527.4) - 0.4) < 0.001, `${start.action}: Anteil ${S.echoesAnteil(eng, 'Boots_str', start.action, start.actionCost).toFixed(4)}`);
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

  // ── Womit anfangen: ein blauer Ring mit zwei Wünschen gegen die weiße Basis ──
  const W = await lade('app/start.ts');
  const ringBasis = alle.find((x) => x.art === 'Rings');
  const ring = L.liesItem(eng, S.basisText(ringBasis, 82)).item;
  const ringPool = E.listMods(eng.data, ring.baseId);
  const vom = (seite, muster) => ({ modId: ringPool[seite].find((m) => muster.test(m.text) && m.source === 'normal').id, tier: 3 });
  const [leben, rfeuer, rkalt] = [vom('prefixes', /maximum Life/), vom('suffixes', /Fire Res/), vom('suffixes', /Cold Res/)];
  const wunsch3 = [leben, rfeuer, rkalt];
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
} finally {
  await vite.close();
}
console.log(schlecht ? `\n${schlecht} Prüfungen gescheitert.` : '\nAlle Prüfungen bestanden.');
process.exit(schlecht ? 1 : 0);
