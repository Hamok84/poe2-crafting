/// <reference lib="webworker" />
import { loadEngine } from '../kern/src/lib/engine.ts';
import type { SolveRequest, SolveResult } from '../kern/src/lib/solve.ts';
import { loese } from './loesen.ts';

export type Antwort =
  | { readonly art: 'bereit' }
  | { readonly art: 'fortschritt'; readonly anteil: number }
  | { readonly art: 'fertig'; readonly ergebnis: SolveResult; readonly ohneForgemarks: boolean }
  | { readonly art: 'fehler'; readonly text: string };

const senden = (a: Antwort): void => (self as unknown as DedicatedWorkerGlobalScope).postMessage(a);
void loadEngine().catch(() => undefined);

self.onmessage = async (e: MessageEvent<SolveRequest>): Promise<void> => {
  try {
    let gemeldet = 0;
    const loesung = loese(await loadEngine(), e.data, (p) => {
      if (p.fraction - gemeldet < 0.02) return;
      gemeldet = p.fraction;
      senden({ art: 'fortschritt', anteil: p.fraction });
    });
    senden({ art: 'fertig', ...loesung });
  } catch (fehler) {
    senden({ art: 'fehler', text: fehler instanceof Error ? fehler.message : String(fehler) });
  }
};

// Die öffentliche Fassung wartet beim Laden auf die Preisadresse. Eine Nachricht, die vorher kommt,
// ginge verloren, deshalb schickt die Seite ihren Auftrag erst nach diesem Zeichen.
senden({ art: 'bereit' });
