import type { Engine } from '../kern/src/lib/engine.ts';
import daten from '../daten/methoden.json';
import { kosten, type Kurse } from './deutsch.ts';

type Methode = (typeof daten.methoden)[number] & { readonly nurWenn?: string };
const QUELLEN = daten.quellen as Record<string, string>;
const BELEG: Record<string, string> = { spiel: 'aus den Spieldaten', geschaetzt: 'Chance geschätzt', offen: 'keine Zahl bekannt' };

/** Alle Methoden aus `daten/methoden.json`: was der Rechner benutzt, was nicht, und worauf die Chance beruht. */
export function Methoden({ eng, kurse }: { eng: Engine; kurse: Kurse | undefined }) {
  const preis = (m: Methode): string => {
    // Forgemarks haben je Material und Stärke einen eigenen Preis.
    const l = m.name === 'Forgemarks' ? Object.values(eng.prices.forgemarks ?? {}) : m.preis.map((k) => eng.prices.omens[k] ?? eng.prices.currency[k]).filter((p) => p !== undefined);
    if (l.length === 0) return '';
    const [von, bis] = [kosten(Math.min(...l), kurse), kosten(Math.max(...l), kurse)];
    return von === bis ? von : `${von} bis ${bis}`;
  };
  const gruppe = (name: string, liste: readonly Methode[]) => (
    <>
      <h3>{name}</h3>
      <ul className="methoden">
        {liste.map((m) => (
          <li key={m.name}>
            <b>{m.name}</b><em>{preis(m)}</em>
            <p>{m.wirkung}</p>
            <p className="leise">{BELEG[m.beleg]}: {m.chance}{m.nurWenn ? ` ${m.nurWenn}` : ''}</p>
            <p className="quellen">{m.quelle.map((q, i) => (
              <a key={q} href={QUELLEN[q]} target="_blank" rel="noreferrer">{i === 0 ? 'Quelle' : `Quelle ${i + 1}`}</a>
            ))}</p>
          </li>
        ))}
      </ul>
    </>
  );
  const alle = daten.methoden as readonly Methode[];
  const mit = alle.filter((m) => m.gerechnet);
  const ohne = alle.filter((m) => !m.gerechnet);
  return (
    <details className="anderes">
      <summary>Welche Methoden gerechnet werden ({mit.length} ja, {ohne.length} nein)</summary>
      <p className="leise">„Günstigster Weg“ heißt: der günstigste mit den Methoden der ersten Liste. Stand {new Date(daten.stand).toLocaleDateString('de-DE')}, Patch {daten.spielversion}.</p>
      {gruppe('Wird gerechnet', mit)}
      {gruppe('Wird nicht gerechnet', ohne)}
    </details>
  );
}
