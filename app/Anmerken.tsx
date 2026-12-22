import { useEffect, useRef, useState } from 'react';

const ENTWURF = 'poe2-crafting.anmerkung';
const lies = (): string => { try { return localStorage.getItem(ENTWURF) ?? ''; } catch { return ''; } };
const ART = { fehler: 'Etwas stimmt nicht', wunsch: 'Etwas soll anders sein' } as const;
type Art = keyof typeof ART;

/**
 * Anmerkung oder Änderungswunsch. Die Seite verschickt selbst nichts: Der Text geht
 * über Teilen, Zwischenablage oder ein vorausgefülltes GitHub-Formular hinaus.
 */
export function Anmerken({ anhang, quelltext, schliessen }: { anhang: string; quelltext: string; schliessen: () => void }) {
  const [art, setArt] = useState<Art>('fehler');
  const [text, setText] = useState(lies);
  const [mit, setMit] = useState(true);
  const [stand, setStand] = useState<string | null>(null);
  const feld = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { feld.current?.focus(); }, []);
  useEffect(() => { try { localStorage.setItem(ENTWURF, text); } catch { /* voller Speicher: dann eben ohne */ } }, [text]);

  const koerper = `${text.trim()}${mit && anhang ? `\n\n---\n${anhang}` : ''}`;
  const ganz = `PoE 2 Crafting, ${ART[art]}:\n${koerper}`;
  const titel = `${art === 'fehler' ? 'Fehler' : 'Wunsch'}: ${text.trim().split('\n')[0]!.slice(0, 70)}`;
  const github = `${quelltext}/issues/new?title=${encodeURIComponent(titel)}&body=${encodeURIComponent(koerper.slice(0, 3000))}`;
  const leer = !text.trim();

  const kopieren = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(ganz); setStand('Kopiert. Jetzt im Discord einfügen.'); }
    catch { setStand('Das Kopieren ging nicht. Nimm den Weg über GitHub.'); }
  };
  const teilen = async (): Promise<void> => {
    try { await navigator.share({ text: ganz }); setStand('Zum Teilen übergeben.'); }
    catch (e) { if ((e as Error).name !== 'AbortError') await kopieren(); }
  };
  const kannTeilen = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;

  return (
    <div className="auswahl" onClick={(e) => { if (e.target === e.currentTarget) schliessen(); }} onKeyDown={(e) => { if (e.key === 'Escape') schliessen(); }}>
      <form className="blatt anmerken" role="dialog" aria-modal="true" aria-label="Anmerken" onSubmit={(e) => { e.preventDefault(); void (kannTeilen ? teilen() : kopieren()); }}>
        <h2>Was möchtest du anmerken?</h2>
        <div className="arten" role="radiogroup" aria-label="Art der Anmerkung">
          {(Object.keys(ART) as Art[]).map((a) => (
            <label key={a}><input type="radio" name="art" checked={art === a} onChange={() => setArt(a)} />{ART[a]}</label>
          ))}
        </div>
        <textarea ref={feld} id="anmerkung" aria-label="Deine Anmerkung" rows={5} value={text}
          placeholder={art === 'fehler' ? 'Was hast du gesehen, was hättest du erwartet?' : 'Was soll anders sein?'}
          onChange={(e) => { setText(e.target.value); setStand(null); }} />
        {anhang && (
          <>
            <label className="mit"><input type="checkbox" checked={mit} onChange={(e) => setMit(e.target.checked)} />Item und angezeigten Schritt mitschicken</label>
            {mit && <details><summary>Ansehen, was mitgeht</summary><pre>{anhang}</pre></details>}
          </>
        )}
        <div className="wege">
          <button className="haupt" disabled={leer}>{kannTeilen ? 'Teilen' : 'Kopieren'}</button>
          {kannTeilen && <button type="button" className="klein" disabled={leer} onClick={() => void kopieren()}>Kopieren</button>}
          {!leer && <a href={github} target="_blank" rel="noreferrer">Auf GitHub melden</a>}
        </div>
        <p className="leise" role="status">{stand ?? 'Schick den Text dorthin, wo du den Link herhast, zum Beispiel in den Discord. GitHub braucht ein Konto, und die Meldung ist dort öffentlich.'}</p>
      </form>
    </div>
  );
}
