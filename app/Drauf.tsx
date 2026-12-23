/** Schalter an einem Mod: sitzt er schon auf dem Item, oder ist er noch ein Wunsch? */
export function Drauf({ name, an, setzen }: { name: string; an: boolean; setzen: (an: boolean) => void }) {
  return <button type="button" className="drauf" aria-pressed={an} aria-label={`${name} ist schon drauf`} onClick={() => setzen(!an)}>{an ? '✓ schon drauf' : 'schon drauf?'}</button>;
}
