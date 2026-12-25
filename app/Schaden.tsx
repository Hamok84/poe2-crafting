import { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine } from '../kern/src/lib/engine.ts';
import type { Charakter } from './charakter.ts';
import { kosten, kurzname, type Kurse } from './deutsch.ts';
import type { GearTrade } from '../kern/src/lib/gearTrade.ts';
import { besserLink, waffenLink } from './handel.ts';
import type { Antwort as Gerechnet } from './rechner.worker.ts';
import { auswahl, gewinne, ideen, kostenAuftrag, neueItems, rang, verluste, versuche, zeilen, zieleFuer, type Antwort, type Bewertet, type Idee, type Messwert, type Preis, type Schritt, type Versuch } from './schaden.ts';
import type { Ziel } from './logik.ts';

interface Stand { readonly art: 'pob' | 'kosten' | 'fertig' | 'fehler'; readonly antwort?: Antwort; readonly schritte: readonly Bewertet[]; readonly offen: number; readonly ausgelassen: readonly string[]; readonly text?: string; /** So viele Schritte brächten mehr, haben aber keinen Weg. */ readonly ohneWeg?: number }
/** Was Path of Building zu einem Teil oder zur ganzen Ausrüstung gerechnet hat. Schaden und Überleben kommen aus demselben Lauf. */
interface Gemessen { readonly alle: readonly Idee[]; readonly a: Antwort; readonly neue: readonly Idee[]; readonly b: Antwort; readonly ausgelassen: readonly string[] }

/** Beides bleibt stehen, solange die Seite offen ist: Wer aus einem Craft zurückkommt, soll nicht neu rechnen müssen. */
const gemessen = new Map<string, Promise<Gemessen>>();
const gemerkt = new Map<string, Stand>();
const ARBEITER = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));

/** Der Skill, nach dem gerechnet wird, je Charakter. Ohne Wahl gilt der stärkste. */
const SKILLS = 'poe2-crafting.skill';
const skillLesen = (name: string): string | undefined => { try { return (JSON.parse(localStorage.getItem(SKILLS) ?? '{}') as Record<string, string>)[name]; } catch { return undefined; } };
const skillMerken = (name: string, skill: string): void => { try { localStorage.setItem(SKILLS, JSON.stringify({ ...JSON.parse(localStorage.getItem(SKILLS) ?? '{}') as object, [name]: skill })); } catch { /* gilt dann nur jetzt */ } };

async function fragen(name: string, skill: string | undefined, liste: readonly Versuch[]): Promise<Antwort> {
  const r = await fetch('/schaden', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, skill, versuche: liste }) });
  const d = await r.json().catch(() => null) as (Antwort & { fehler?: string }) | null;
  if (!r.ok || !d) throw new Error(d?.fehler ?? 'Der PC antwortet nicht.');
  return d;
}

function messen(eng: Engine, c: Charakter, slot: string | undefined, skill: string | undefined): Promise<Gemessen> {
  const k = JSON.stringify([c.name, c.zeit, slot, skill]);
  const da = gemessen.get(k);
  if (da) return da;
  const neu = (async (): Promise<Gemessen> => {
    const { ideen: alle, ausgelassen } = ideen(eng, c, slot);
    const a = await fragen(c.name, skill, versuche(alle));
    const s = neueItems(alle, a, alle.length);
    const neue = [...s, ...neueItems(alle, a, alle.length + s.length, 'ehp')];
    return { alle, a, neue, b: neue.length ? await fragen(c.name, skill, versuche(neue)) : a, ausgelassen };
  })();
  gemessen.set(k, neu);
  neu.catch(() => gemessen.delete(k));
  return neu;
}

/** Rechnet die Kosten nebeneinander und meldet jeden Preis, sobald er da ist. */
function preiseHolen(eng: Engine, liste: readonly Schritt[], melden: (s: Schritt, p: Preis | null) => void, halt: AbortSignal): void {
  const warten = [...liste];
  for (let n = 0; n < Math.min(ARBEITER, liste.length); n++) {
    const w = new Worker(new URL('./rechner.worker.ts', import.meta.url), { type: 'module' });
    halt.addEventListener('abort', () => w.terminate());
    let dran: Schritt | undefined;
    const weiter = (): void => { dran = warten.shift(); if (dran) w.postMessage(kostenAuftrag(eng, dran)); else w.terminate(); };
    w.onmessage = (e: MessageEvent<Gerechnet>) => {
      const a = e.data;
      if (a.art === 'fortschritt') return;
      if (a.art !== 'bereit' && dran) {
        const m = a.art === 'fertig' && a.ergebnis.kind !== 'method' ? a.ergebnis.markov : null;
        melden(dran, m && Number.isFinite(m.expectedCost) && m.expectedCost > 0 ? { ex: m.expectedCost, mindestens: !m.routes } : null);
      }
      weiter();
    };
    w.onerror = () => { if (dran) melden(dran, null); weiter(); };
  }
}

const zahl = (x: number): string => Math.round(x).toLocaleString('de-DE');
const mehr = (x: number): string => `+${(x * 100).toLocaleString('de-DE', { maximumFractionDigits: x < 0.1 ? 1 : 0 })} %`;

/** Vorschläge für ein Teil (`slot`), das gleich losrechnet, oder auf Knopfdruck für die ganze Ausrüstung. */
export function Schaden({ eng, c, slot, kurse, handel, liga, waehlen }: { eng: Engine; c: Charakter; slot?: string | undefined; kurse: Kurse | undefined; handel: GearTrade | null; liga: string | undefined; waehlen: (text: string, ziele: readonly Ziel[]) => void }) {
  const [messwert, setMesswert] = useState<Messwert>('schaden');
  const [skill, setSkill] = useState(() => skillLesen(c.name));
  const schluessel = (m: Messwert, s: string | undefined): string => JSON.stringify([c.name, c.zeit, slot, s, m]);
  const [stand, setStand] = useState<Stand | null>(() => gemerkt.get(schluessel('schaden', skill)) ?? null);
  const halt = useRef<AbortController | null>(null);

  const los = async (m: Messwert, s: string | undefined): Promise<void> => {
    halt.current?.abort();
    const h = new AbortController();
    halt.current = h;
    const k = schluessel(m, s);
    const fertig = gemerkt.get(k);
    if (fertig) { setStand(fertig); return; }
    const zeigen = (x: Stand): void => { if (h.signal.aborted) return; setStand(x); if (x.art === 'fertig') gemerkt.set(k, x); };
    zeigen({ art: 'pob', schritte: [], offen: 0, ausgelassen: [], ...(stand?.antwort ? { antwort: stand.antwort } : {}) });
    try {
      const g = await messen(eng, c, slot, s);
      if (h.signal.aborted) return;
      const { a, ausgelassen } = g;
      const liste = auswahl([...gewinne(g.alle.filter((i) => !i.neu), a, m), ...gewinne(g.neue, g.b, m)]);
      let schritte: Bewertet[] = [];
      let offen = liste.length;
      let ohneWeg = 0;
      zeigen({ art: offen ? 'kosten' : 'fertig', antwort: a, schritte, offen, ausgelassen });
      preiseHolen(eng, liste, (x, preis) => {
        offen--;
        if (preis) schritte = rang([...schritte, { ...x, preis }]); else ohneWeg++;
        zeigen({ art: offen ? 'kosten' : 'fertig', antwort: a, schritte, offen, ausgelassen, ohneWeg });
      }, h.signal);
    } catch (e) {
      zeigen({ art: 'fehler', schritte: [], offen: 0, ausgelassen: [], text: (e as Error).message });
    }
  };
  useEffect(() => {
    const s = skillLesen(c.name);
    setSkill(s); setMesswert('schaden'); setStand(gemerkt.get(schluessel('schaden', s)) ?? null);
    if (slot) void los('schaden', s);
    return () => halt.current?.abort();
    // Nicht an c selbst hängen: Der Server schickt die Liste öfter neu, das darf keine laufende Rechnung abbrechen.
  }, [c.name, c.zeit, slot]);

  const a = stand?.antwort;
  const laeuft = stand?.art === 'pob' || stand?.art === 'kosten';
  const wort = messwert === 'schaden' ? 'Schaden' : 'Überleben';
  // Je Teil steht der beste Schritt da, der Rest klappt auf. Bei einem einzelnen Teil stehen die besten drei da.
  const { vorn, hinten } = useMemo(() => {
    const gesehen = new Set<string>();
    const v: Bewertet[] = []; const r: Bewertet[] = [];
    for (const s of stand?.schritte ?? []) { if (s.preis?.mindestens || (slot ? v.length === 3 : gesehen.has(s.slot))) r.push(s); else { gesehen.add(s.slot); v.push(s); } }
    return { vorn: v, hinten: r };
  }, [stand, slot]);

  const mehrDps = slot && liga && messwert === 'schaden' && stand?.art === 'fertig' && vorn.length === 0 ? waffenLink(eng, c.teile.find((t) => t.slot === slot), c.level, liga) : null;

  const karte = (s: Bewertet, erster: boolean) => {
    const weg = verluste(a!.jetzt, s.nachher, messwert);
    const art = s.neu ? 'neues Item, ersetzt deins' : s.statt ? 'Mod tauschen' : 'freier Platz';
    const kaufen = handel && liga ? besserLink(eng, handel, s, c.teile.find((t) => t.slot === s.slot), c.level, liga, messwert) : null;
    return (
      <li key={`${s.neu}${s.nr}`}>
        <button className={erster ? 'erster' : ''} onClick={() => waehlen(s.text, zieleFuer(s))}>
          <small>{erster ? 'Am meisten fürs Geld: ' : ''}{slot ? art : `${s.platz}, ${art}`}</small>
          <b>{mehr(s.mehr)} {wort} für {s.preis!.mindestens ? 'mindestens ' : 'rund '}{kosten(s.preis!.ex, kurse)}</b>
          <span>{s.mods.map((m) => zeilen(m.mod, m.tier).join(' und ')).join(', dazu ')}</span>
          {s.statt && <span>Dafür geht: {kurzname(s.statt.zeile)}</span>}
          {weg.length > 0 && <span className="verlust">Du verlierst {weg.join(', ')}</span>}
        </button>
        {kaufen && <a className="neben" href={kaufen.url} target="_blank" rel="noreferrer" title={kaufen.ungenau ? 'Ein Mod lässt sich nicht genau suchen, sieh dir die Treffer an.' : undefined}>Im Handel suchen</a>}
      </li>
    );
  };

  return (
    <section className="schaden">
      <h2>{slot ? 'Was dieses Teil besser macht' : 'Günstigste Verbesserung'}</h2>
      {!stand && !slot && <p>Probiert jeden Mod auf jedem Teil durch und zeigt, was fürs Geld am meisten bringt.</p>}
      {(stand || slot) && (
        <div className="umschalter" role="group" aria-label="Was soll besser werden?">
          {(['schaden', 'ehp'] as const).map((m) => <button key={m} aria-pressed={messwert === m} onClick={() => { setMesswert(m); void los(m, skill); }}>{m === 'schaden' ? 'Mehr Schaden' : 'Mehr Überleben'}</button>)}
        </div>
      )}
      {a && a.gruppen.length > 0 && messwert === 'schaden' && (
        <label className="zeile">Gerechnet für den Skill
          <select value={a.gruppe} disabled={laeuft} onChange={(e) => { const s = a.gruppen.find((g) => g.nr === Number(e.target.value))!.name; skillMerken(c.name, s); setSkill(s); void los(messwert, s); }}>
            {a.gruppen.map((g) => <option key={g.nr} value={g.nr}>{g.name}, {zahl(g.schaden)} DPS</option>)}
          </select>
        </label>
      )}
      {!stand && !slot && <button className="haupt" onClick={() => void los(messwert, skill)}>Verbesserung finden</button>}
      {laeuft && <p className="rechnet" role="status">{stand!.art === 'pob' ? `Path of Building probiert alle Mods durch, rund ${slot ? 10 : 15} Sekunden …` : `Rechnet die Kosten, noch ${stand!.offen} …`}</p>}
      {stand?.art === 'fehler' && <><p className="warnung" role="alert">{stand.text}</p><button className="klein" onClick={() => void los(messwert, skill)}>Noch einmal versuchen</button></>}
      {stand?.art === 'fertig' && vorn.length === 0 && <p>{messwert === 'schaden' && !a?.gruppen.length ? 'Path of Building findet in diesem Build keinen Skill, der Schaden macht.' : hinten.length > 0 ? `Einen günstigen Weg zu mehr ${wort} gibt es hier nicht.` : stand.ohneWeg ? `Bessere Mods gäbe es, aber keinen sicheren Weg dorthin. Was drauf ist, könnte dabei verloren gehen.` : `Kein einzelner Schritt bringt hier spürbar mehr ${wort}.`}</p>}
      {mehrDps && <a className="neben" href={mehrDps} target="_blank" rel="noreferrer">Waffe mit mehr DPS im Handel suchen</a>}
      {vorn.length > 0 && <ul className="teile">{vorn.map((s, i) => karte(s, i === 0))}</ul>}
      {hinten.length > 0 && <details key={messwert}><summary>Weitere Schritte ({hinten.length})</summary><ul className="teile">{hinten.map((s) => karte(s, false))}</ul></details>}
      {vorn.length > 0 && (
        <details><summary>Wie das gerechnet ist</summary>
          <p className="leise">{messwert === 'schaden' ? 'Schaden' : 'Überleben heißt: so viel Schaden hältst du aus (Effective HP). Beides kommt'} aus Path of Building mit den Einstellungen deines Builds, gerechnet mit mittleren Würfen. Die Kosten sind Durchschnittswerte und können höher ausfallen.
            Runen, Juwelen, Gems und der Baum werden nicht verändert.{stand!.ausgelassen.length > 0 && ` Nicht oder nur teilweise gerechnet: ${stand!.ausgelassen.join(' ')}`}</p>
        </details>
      )}
    </section>
  );
}
