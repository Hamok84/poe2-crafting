import { kosten, type Kurse } from './deutsch.ts';
import type { Genau } from './logik.ts';

/** Zwei Wege zum selben Wunsch: der günstigste füllt freie Plätze mit irgendetwas, der andere lässt sie leer. */
export function Wegwahl({ genau, setzen, guenstig, passend, frei, kurse, rechnet }: {
  genau: Genau; setzen: (genau: Genau) => void; guenstig: number | null; passend: number | null;
  frei: { readonly prefixes: number; readonly suffixes: number }; kurse: Kurse | undefined; rechnet: boolean;
}) {
  const pre = frei.prefixes > 0 && (frei.prefixes === 1 ? '1 Präfix' : `${frei.prefixes} Präfixe`);
  const suf = frei.suffixes > 0 && (frei.suffixes === 1 ? '1 Suffix' : `${frei.suffixes} Suffixe`);
  const plaetze = [pre, suf].filter(Boolean).join(' und ');
  const bleibt = genau === 'prefix' ? pre : genau === 'suffix' ? suf : plaetze;
  const an = genau !== false;
  const preis = (p: number | null, gewaehlt: boolean): string => (p !== null ? `rund ${kosten(p, kurse)}` : gewaehlt && rechnet ? 'rechnet …' : gewaehlt ? 'noch kein Preis' : 'Preis folgt');
  const knopf = (wert: boolean, name: string, p: number | null, was: string) => (
    <button type="button" aria-pressed={an === wert} onClick={() => { if (an !== wert) setzen(wert); }}>
      <b>{name}</b><em>{preis(p, an === wert)}</em><small>{was}</small>
    </button>
  );
  return (
    <>
    <div className="wegwahl" role="group" aria-label="Welcher Weg?">
      {knopf(false, 'Günstigster Weg', guenstig, `Deine Mods sind drauf. Zusätzlich darf irgendetwas auf die freien Plätze: ${plaetze}.`)}
      {knopf(true, 'Genau mein Item', passend, typeof genau === 'string' ? `Frei bleibt: ${bleibt}. Auf der anderen Seite darf etwas dazukommen.` : `Nur deine Mods. Frei bleiben: ${bleibt}.`)}
    </div>
    {an && pre && suf && (
      <div className="freiwahl" role="group" aria-label="Was soll frei bleiben?">
        <span>Frei bleiben sollen</span>
        {([[true, 'Beide'], ['prefix', 'Nur Präfixe'], ['suffix', 'Nur Suffixe']] as const).map(([w, name]) => (
          <button key={name} type="button" aria-pressed={genau === w} onClick={() => { if (genau !== w) setzen(w); }}>{name}</button>
        ))}
      </div>
    )}
    </>
  );
}
