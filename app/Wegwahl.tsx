import { kosten, type Kurse } from './deutsch.ts';

/** Zwei Wege zum selben Wunsch: der günstigste füllt freie Plätze mit irgendetwas, der andere lässt sie leer. */
export function Wegwahl({ genau, setzen, guenstig, passend, frei, kurse, rechnet }: {
  genau: boolean; setzen: (genau: boolean) => void; guenstig: number | null; passend: number | null;
  frei: { readonly prefixes: number; readonly suffixes: number }; kurse: Kurse | undefined; rechnet: boolean;
}) {
  const plaetze = [frei.prefixes && (frei.prefixes === 1 ? '1 Präfix' : `${frei.prefixes} Präfixe`), frei.suffixes && (frei.suffixes === 1 ? '1 Suffix' : `${frei.suffixes} Suffixe`)].filter(Boolean).join(' und ');
  const preis = (p: number | null, an: boolean): string => (p !== null ? `rund ${kosten(p, kurse)}` : an && rechnet ? 'rechnet …' : an ? 'noch kein Preis' : 'Preis folgt');
  const knopf = (wert: boolean, name: string, p: number | null, was: string) => (
    <button type="button" aria-pressed={genau === wert} onClick={() => setzen(wert)}>
      <b>{name}</b><em>{preis(p, genau === wert)}</em><small>{was}</small>
    </button>
  );
  return (
    <div className="wegwahl" role="group" aria-label="Welcher Weg?">
      {knopf(false, 'Günstigster Weg', guenstig, `Deine Mods sind drauf. Zusätzlich darf irgendetwas auf die freien Plätze: ${plaetze}.`)}
      {knopf(true, 'Genau mein Item', passend, `Nur deine Mods. Frei bleiben: ${plaetze}.`)}
    </div>
  );
}
